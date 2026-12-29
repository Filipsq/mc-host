package main

import (
	"archive/zip"
	"bytes"
	"cmp"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"hash"
	"io"
	"math"
	"net/http"
	"os"
	"path"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"syscall"
)

// Several resource packs on one Java server. server.properties takes a single
// pack, so the panel keeps each uploaded .zip and the agent makes one out of
// them. The result looks like the packs stacked in the game's own list: the
// first one wins where two change the same file. Files the game itself puts
// together from all packs (fonts, languages, sounds, atlases) are merged, and
// so are custom items (custom_model_data) on the same base item.
//
// Files are copied still compressed, so big packs cost little memory or time.

const (
	packDir       = ".resourcepack"
	packsMax      = 10
	packMaxBytes  = 250 << 20 // what Minecraft accepts
	packFilesMax  = 300_000   // in all packs together
	packJSONMax   = 8 << 20   // a bigger JSON isn't merged
	packExamples  = 5
	packOldFormat = 65 // from this format on pack.mcmeta says min_format/max_format instead
)

type packMergeResult struct {
	SHA1        string   `json:"sha1"`
	Size        int64    `json:"size"`
	Conflicts   int      `json:"conflicts"`   // different files under one name: the higher pack's is used
	Examples    []string `json:"examples"`    // a few of them
	IconClashes int      `json:"iconClashes"` // font characters two packs use for different icons
}

// packMerge puts the packs at {"paths": [...]} (the first wins) together as
// .resourcepack/merged-<sha1>.zip.
func (a *agent) packMerge(w http.ResponseWriter, r *http.Request) {
	a.filesChange(w, r, func(s *serverFiles) (any, error) {
		var req struct {
			Paths []string `json:"paths"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&req); err != nil || len(req.Paths) < 2 || len(req.Paths) > packsMax {
			return nil, errBadPath
		}
		var zips []*zip.Reader
		files := 0
		for _, p := range req.Paths {
			name, err := cleanPath(p)
			if err != nil {
				return nil, err
			}
			f, err := s.root.OpenFile(name, os.O_RDONLY|syscall.O_NONBLOCK, 0)
			if err != nil {
				return nil, err
			}
			defer f.Close()
			fi, err := f.Stat()
			if err != nil {
				return nil, err
			}
			if !fi.Mode().IsRegular() {
				return nil, errNotFile
			}
			zr, err := zip.NewReader(f, fi.Size())
			if err != nil {
				return nil, errBadArchive
			}
			if files += len(zr.File); files > packFilesMax {
				return nil, errTooBig
			}
			zips = append(zips, zr)
		}
		room, err := a.quotaRoom(r.Context(), s, "")
		if err != nil {
			return nil, err
		}
		out := &packOutput{hash: sha1.New(), limits: []packLimit{{packMaxBytes, errTooBig}, {room, errQuota}, {a.freeSpace(s), errNoSpace}}}
		pr, pw := io.Pipe()
		out.w = pw
		res := &packMergeResult{Examples: []string{}}
		go func() { pw.CloseWithError(mergePacks(out, zips, res)) }()
		tmp := packDir + "/merged.zip.tmp"
		_, err = s.writeFile(tmp, pr)
		pr.CloseWithError(errors.New("stopped")) // ends the goroutine if writing failed
		if err != nil {
			return nil, err
		}
		res.Size, res.SHA1 = out.n, hex.EncodeToString(out.hash.Sum(nil))
		if err := s.root.Rename(tmp, packDir+"/merged-"+res.SHA1+".zip"); err != nil {
			s.root.Remove(tmp)
			return nil, err
		}
		return res, nil
	})
}

type packLimit struct {
	max int64
	err error
}

// packOutput hashes what's written and stops at the first limit it goes over.
type packOutput struct {
	w      io.Writer
	hash   hash.Hash
	n      int64
	limits []packLimit
}

func (o *packOutput) Write(b []byte) (int, error) {
	for _, l := range o.limits {
		if o.n+int64(len(b)) > l.max {
			return 0, l.err
		}
	}
	n, err := o.w.Write(b)
	o.hash.Write(b[:n])
	o.n += int64(n)
	return n, err
}

type jsonObject = map[string]any

type packOverlay struct {
	entry jsonObject
	files map[string]*zip.File
}

type packContents struct {
	meta     jsonObject
	icon     *zip.File
	base     map[string]*zip.File // by path, from assets/
	overlays []packOverlay        // a later one goes over an earlier one
}

func readPack(zr *zip.Reader) (*packContents, error) {
	p := &packContents{base: map[string]*zip.File{}}
	all := map[string]*zip.File{}
	for _, f := range zr.File {
		if strings.HasSuffix(f.Name, "/") || strings.HasPrefix(f.Name, "/") || strings.Contains(f.Name, `\`) || path.Clean(f.Name) != f.Name || strings.HasPrefix(f.Name, "../") {
			continue // the game doesn't find such names either
		}
		all[f.Name] = f
	}
	meta := all["pack.mcmeta"]
	if meta == nil {
		return nil, errBadArchive
	}
	p.meta, _ = readJSON(meta).(jsonObject)
	if p.meta == nil {
		return nil, errBadArchive
	}
	p.icon = all["pack.png"]
	section, _ := p.meta["overlays"].(jsonObject)
	entries, _ := section["entries"].([]any)
	byDir := map[string][]int{}
	for _, e := range entries {
		entry, _ := e.(jsonObject)
		dir, _ := entry["directory"].(string)
		if dir == "" || dir == "assets" || strings.Contains(dir, "/") {
			continue
		}
		byDir[dir] = append(byDir[dir], len(p.overlays))
		p.overlays = append(p.overlays, packOverlay{entry: entry, files: map[string]*zip.File{}})
	}
	for name, f := range all {
		if strings.HasPrefix(name, "assets/") {
			p.base[name] = f
			continue
		}
		dir, rest, _ := strings.Cut(name, "/")
		if strings.HasPrefix(rest, "assets/") {
			for _, i := range byDir[dir] {
				p.overlays[i].files[rest] = f
			}
		}
	}
	return p, nil
}

// mergePacks writes one pack made of zips, the first of which wins.
func mergePacks(w io.Writer, zips []*zip.Reader, res *packMergeResult) error {
	packs := make([]*packContents, len(zips))
	for i, zr := range zips {
		var err error
		if packs[i], err = readPack(zr); err != nil {
			return err
		}
	}
	zw := zip.NewWriter(w)
	meta, dirs := mergeMeta(packs)
	if err := writeEntry(zw, "pack.mcmeta", meta); err != nil {
		return err
	}
	for _, p := range packs {
		if p.icon != nil {
			if err := copyEntry(zw, "pack.png", p.icon); err != nil {
				return err
			}
			break
		}
	}

	names := map[string]bool{}
	for _, p := range packs {
		for name := range p.base {
			names[name] = true
		}
	}
	for _, name := range packKeys(names) {
		var from []*zip.File
		orphan := false
		for _, p := range packs {
			if f := p.base[name]; f != nil {
				from = append(from, f)
			} else if len(from) == 0 && hidesMeta(p, name) {
				orphan = true
				break
			}
		}
		if orphan {
			continue
		}
		if err := putMerged(zw, name, from, from[0], res); err != nil {
			return err
		}
	}

	// Overlays, from the lowest pack to the highest: a later one goes over. An
	// overlay lies over every pack's plain files here, so what a higher pack
	// changes must not come back from a lower one's overlay.
	for i := len(packs) - 1; i >= 0; i-- {
		for o, overlay := range packs[i].overlays {
			for _, name := range packKeys(overlay.files) {
				own := overlay.files[name]
				var from []*zip.File
				hidden := false
				for j, p := range packs {
					f := p.base[name]
					if j == i {
						f = own
					}
					if f != nil {
						from = append(from, f)
					}
					hidden = hidden || j < i && (f != nil || hidesMeta(p, name))
				}
				if hidden && packFileKind(name) == nil {
					continue
				}
				if packFileKind(name) == nil {
					from = []*zip.File{own}
				}
				if err := putMerged(zw, dirs[i][o]+"/"+name, from, from[0], nil); err != nil {
					return err
				}
			}
		}
	}
	return zw.Close()
}

// hidesMeta reports whether name is the .mcmeta of a texture p replaces: an
// animation belongs to the texture it came with.
func hidesMeta(p *packContents, name string) bool {
	of, ok := strings.CutSuffix(name, ".mcmeta")
	return ok && p.base[of] != nil
}

// putMerged writes one path of the new pack from the packs that have it, the first of which wins.
func putMerged(zw *zip.Writer, name string, from []*zip.File, top *zip.File, res *packMergeResult) error {
	differ := false
	for _, f := range from[1:] {
		differ = differ || f.CRC32 != top.CRC32 || f.UncompressedSize64 != top.UncompressedSize64
	}
	if !differ {
		return copyEntry(zw, name, top)
	}
	inPack := name
	if !strings.HasPrefix(name, "assets/") {
		_, inPack, _ = strings.Cut(name, "/")
	}
	if merge := packFileKind(inPack); merge != nil {
		merged := readJSON(from[len(from)-1])
		ok := merged != nil
		for i := len(from) - 2; i >= 0 && ok; i-- {
			higher, _ := readJSON(from[i]).(jsonObject)
			lower, _ := merged.(jsonObject)
			if ok = higher != nil && lower != nil; ok {
				if res != nil && strings.Contains(inPack, "/font/") {
					res.IconClashes += iconClashes(higher, lower)
				}
				var m jsonObject
				m, ok = merge(higher, lower)
				merged = m
			}
		}
		if ok {
			return writeEntry(zw, name, merged)
		}
	}
	if res != nil {
		res.Conflicts++
		if len(res.Examples) < packExamples {
			res.Examples = append(res.Examples, name)
		}
	}
	return copyEntry(zw, name, top)
}

// copyEntry copies a file as it is, still compressed.
func copyEntry(zw *zip.Writer, name string, f *zip.File) error {
	r, err := f.OpenRaw()
	if err != nil {
		return errBadArchive
	}
	h := f.FileHeader
	h.Name, h.Extra, h.Comment = name, nil, ""
	w, err := zw.CreateRaw(&h)
	if err != nil {
		return err
	}
	_, err = io.Copy(w, r)
	return err
}

func writeEntry(zw *zip.Writer, name string, v any) error {
	w, err := zw.CreateHeader(&zip.FileHeader{Name: name, Method: zip.Deflate})
	if err != nil {
		return err
	}
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	return enc.Encode(v)
}

// readJSON is nil for a file that's too big or isn't plain JSON.
func readJSON(f *zip.File) any {
	if f.UncompressedSize64 > packJSONMax {
		return nil
	}
	r, err := f.Open()
	if err != nil {
		return nil
	}
	defer r.Close()
	b, err := io.ReadAll(io.LimitReader(r, packJSONMax+1))
	if err != nil {
		return nil
	}
	dec := json.NewDecoder(bytes.NewReader(bytes.TrimPrefix(b, []byte("\xef\xbb\xbf"))))
	dec.UseNumber()
	var v any
	if dec.Decode(&v) != nil {
		return nil
	}
	return v
}

func packKeys[V any](m map[string]V) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	slices.Sort(keys)
	return keys
}

// A packMergeFunc puts two packs' versions of a file together; false when they
// can't be, and the higher pack's is used.
type packMergeFunc func(higher, lower jsonObject) (jsonObject, bool)

var packKinds = []struct {
	path  *regexp.Regexp
	merge packMergeFunc
}{
	{regexp.MustCompile(`^assets/[^/]+/lang/[^/]+\.json$`), mergeKeys},
	{regexp.MustCompile(`^assets/[^/]+/sounds\.json$`), mergeSounds},
	{regexp.MustCompile(`^assets/[^/]+/font/.+\.json$`), mergeLists("providers", true)},
	{regexp.MustCompile(`^assets/[^/]+/atlases/.+\.json$`), mergeLists("sources", false)},
	{regexp.MustCompile(`^assets/[^/]+/models/item/.+\.json$`), mergeOverrides},
	{regexp.MustCompile(`^assets/[^/]+/items/.+\.json$`), mergeItems},
}

func packFileKind(name string) packMergeFunc {
	for _, k := range packKinds {
		if k.path.MatchString(name) {
			return k.merge
		}
	}
	return nil
}

func mergeKeys(higher, lower jsonObject) (jsonObject, bool) {
	out := jsonObject{}
	for k, v := range lower {
		out[k] = v
	}
	for k, v := range higher {
		out[k] = v
	}
	return out, true
}

// The game adds a higher pack's sounds to an event unless it says "replace".
func mergeSounds(higher, lower jsonObject) (jsonObject, bool) {
	out, _ := mergeKeys(higher, lower)
	for event, h := range higher {
		hi, ok1 := h.(jsonObject)
		lo, ok2 := lower[event].(jsonObject)
		if replace, _ := hi["replace"].(bool); !ok1 || !ok2 || replace {
			continue
		}
		both, _ := mergeKeys(hi, lo)
		ls, _ := lo["sounds"].([]any)
		hs, _ := hi["sounds"].([]any)
		both["sounds"] = slices.Concat(ls, hs)
		out[event] = both
	}
	return out, true
}

// Fonts use the first provider that has a character; atlases take every source in order.
func mergeLists(key string, higherFirst bool) packMergeFunc {
	return func(higher, lower jsonObject) (jsonObject, bool) {
		hs, ok1 := higher[key].([]any)
		ls, ok2 := lower[key].([]any)
		if !ok1 || !ok2 {
			return nil, false
		}
		out, _ := mergeKeys(higher, lower)
		if higherFirst {
			out[key] = slices.Concat(hs, ls)
		} else {
			out[key] = slices.Concat(ls, hs)
		}
		return out, true
	}
}

// iconClashes counts characters both fonts give an image to, but a different one.
func iconClashes(higher, lower jsonObject) int {
	icons := func(font jsonObject) map[rune]string {
		m := map[rune]string{}
		providers, _ := font["providers"].([]any)
		for _, p := range providers {
			provider, _ := p.(jsonObject)
			file, _ := provider["file"].(string)
			rows, _ := provider["chars"].([]any)
			for y, row := range rows {
				chars, _ := row.(string)
				for x, c := range []rune(chars) {
					if _, ok := m[c]; !ok && c != 0 && c != ' ' {
						m[c] = fmt.Sprintf("%s:%d:%d", strings.TrimPrefix(file, "minecraft:"), x, y)
					}
				}
			}
		}
		return m
	}
	n, hi := 0, icons(higher)
	for c, icon := range icons(lower) {
		if other, ok := hi[c]; ok && other != icon {
			n++
		}
	}
	return n
}

func jsonNumber(v any) float64 {
	n, _ := v.(json.Number)
	f, _ := n.Float64()
	return f
}

// Custom items before 1.21.4 are "overrides" of the base item's model; the
// last one that fits is used, so they're put in order of custom_model_data.
func mergeOverrides(higher, lower jsonObject) (jsonObject, bool) {
	hs, _ := higher["overrides"].([]any)
	ls, _ := lower["overrides"].([]any)
	if len(ls) == 0 {
		return higher, len(hs) > 0
	}
	predicate := func(o any) jsonObject {
		m, _ := o.(jsonObject)
		p, _ := m["predicate"].(jsonObject)
		return p
	}
	all := []any{}
	for _, l := range ls {
		if !slices.ContainsFunc(hs, func(h any) bool { return reflect.DeepEqual(predicate(h), predicate(l)) }) {
			all = append(all, l)
		}
	}
	all = append(all, hs...)
	slices.SortStableFunc(all, func(a, b any) int {
		return cmp.Compare(jsonNumber(predicate(a)["custom_model_data"]), jsonNumber(predicate(b)["custom_model_data"]))
	})
	out := jsonObject{}
	for k, v := range higher {
		out[k] = v
	}
	out["overrides"] = all
	return out, true
}

// Custom items since 1.21.4: assets/<namespace>/items/<item>.json picks a model
// by custom_model_data, from a list of thresholds or of cases.
func mergeItems(higher, lower jsonObject) (jsonObject, bool) {
	hm, _ := higher["model"].(jsonObject)
	lm, _ := lower["model"].(jsonObject)
	if hm == nil || lm == nil {
		return nil, false
	}
	kind := func(m jsonObject) string {
		t, _ := m["type"].(string)
		return strings.TrimPrefix(t, "minecraft:")
	}
	list := map[string]string{"range_dispatch": "entries", "select": "cases"}[kind(hm)]
	if list == "" || kind(lm) != kind(hm) {
		return nil, false
	}
	// Everything that says what is compared must be the same.
	for _, k := range packKeys(allKeys(hm, lm)) {
		if k == "type" || k == list || k == "fallback" {
			continue
		}
		hv, lv := hm[k], lm[k]
		if hs, ok := hv.(string); ok {
			hv = strings.TrimPrefix(hs, "minecraft:")
		}
		if ls, ok := lv.(string); ok {
			lv = strings.TrimPrefix(ls, "minecraft:")
		}
		defaults := map[string]float64{"index": 0, "scale": 1}
		if d, ok := defaults[k]; ok {
			num := func(v any) float64 {
				if v == nil {
					return d
				}
				return jsonNumber(v)
			}
			if num(hv) != num(lv) {
				return nil, false
			}
		} else if !reflect.DeepEqual(hv, lv) {
			return nil, false
		}
	}
	hs, _ := hm[list].([]any)
	ls, _ := lm[list].([]any)
	all := slices.Clone(hs)
	if list == "entries" {
		threshold := func(e any) float64 { m, _ := e.(jsonObject); return jsonNumber(m["threshold"]) }
		for _, l := range ls {
			if !slices.ContainsFunc(hs, func(h any) bool { return threshold(h) == threshold(l) }) {
				all = append(all, l)
			}
		}
		slices.SortStableFunc(all, func(a, b any) int { return cmp.Compare(threshold(a), threshold(b)) })
	} else {
		when := func(c any) []any {
			m, _ := c.(jsonObject)
			if many, ok := m["when"].([]any); ok {
				return many
			}
			return []any{m["when"]}
		}
		var taken []any
		for _, h := range hs {
			taken = append(taken, when(h)...)
		}
		for _, l := range ls {
			// The game refuses a file where two cases have the same value.
			left := []any{}
			for _, v := range when(l) {
				if !slices.ContainsFunc(taken, func(t any) bool { return reflect.DeepEqual(t, v) }) {
					left = append(left, v)
				}
			}
			if len(left) > 0 {
				c, _ := mergeKeys(jsonObject{"when": left}, l.(jsonObject))
				all = append(all, c)
			}
		}
	}
	model, _ := mergeKeys(jsonObject{list: all}, hm)
	if model["fallback"] == nil && lm["fallback"] != nil {
		model["fallback"] = lm["fallback"]
	}
	return mergeKeys(jsonObject{"model": model}, higher)
}

func allKeys(ms ...jsonObject) map[string]bool {
	keys := map[string]bool{}
	for _, m := range ms {
		for k := range m {
			keys[k] = true
		}
	}
	return keys
}

// A formatVersion is a pack format: a whole number, or [major, minor] since 1.21.9.
type formatVersion struct {
	major int
	raw   any
}

func readFormat(v any) (formatVersion, bool) {
	raw := v
	if l, ok := v.([]any); ok && len(l) > 0 {
		v = l[0]
	}
	if _, ok := v.(json.Number); !ok {
		return formatVersion{}, false
	}
	return formatVersion{int(jsonNumber(v)), raw}, true
}

// formatRange reads the formats a pack or an overlay is for: min_format and
// max_format, or the older field (supported_formats, formats).
func formatRange(m jsonObject, older string) (lo, hi formatVersion, ok bool) {
	lo, ok1 := readFormat(m["min_format"])
	hi, ok2 := readFormat(m["max_format"])
	if ok1 && ok2 {
		return lo, hi, true
	}
	whole := func(a, b any) (formatVersion, formatVersion, bool) {
		x, ok1 := readFormat(a)
		y, ok2 := readFormat(b)
		return x, y, ok1 && ok2
	}
	switch v := m[older].(type) {
	case json.Number:
		return whole(v, v)
	case []any:
		if len(v) == 2 {
			return whole(v[0], v[1])
		}
	case jsonObject:
		return whole(v["min_inclusive"], v["max_inclusive"])
	}
	return whole(m["pack_format"], m["pack_format"])
}

// mergeMeta makes the new pack.mcmeta, and the folder each pack's overlays get
// (two packs may use the same name). Formats are written both the old and the
// new way: a game that finds one missing refuses the whole pack.
func mergeMeta(packs []*packContents) (jsonObject, [][]string) {
	out := jsonObject{}
	lo, hi := formatVersion{major: math.MaxInt}, formatVersion{major: -1}
	var newest jsonObject
	format := 0
	for _, p := range packs {
		section, _ := p.meta["pack"].(jsonObject)
		if newest == nil {
			newest = section
		}
		if f, ok := readFormat(section["pack_format"]); ok && format == 0 {
			format = f.major
		}
		l, h, ok := formatRange(section, "supported_formats")
		if !ok {
			continue
		}
		if l.major < lo.major {
			lo = l
		}
		if h.major > hi.major {
			hi = h
		}
	}
	pack := jsonObject{"description": ""}
	if d := newest["description"]; d != nil {
		pack["description"] = d
	}
	if hi.major >= 0 {
		pack["min_format"], pack["max_format"] = lo.raw, hi.raw
		if lo.major < packOldFormat {
			pack["pack_format"] = min(max(format, lo.major), hi.major)
			pack["supported_formats"] = []int{lo.major, hi.major}
		}
	}
	out["pack"] = pack

	languages := jsonObject{}
	var blocked []any
	dirs := make([][]string, len(packs))
	used := map[string]bool{"assets": true}
	type ranged struct {
		dir    string
		lo, hi formatVersion
	}
	var overlays []ranged
	old := false
	for i := len(packs) - 1; i >= 0; i-- {
		p := packs[i]
		if l, ok := p.meta["language"].(jsonObject); ok {
			languages, _ = mergeKeys(l, languages)
		}
		if f, ok := p.meta["filter"].(jsonObject); ok {
			b, _ := f["block"].([]any)
			blocked = append(blocked, b...)
		}
		for _, o := range p.overlays {
			dir := o.entry["directory"].(string)
			for n := 2; used[dir]; n++ {
				dir = fmt.Sprintf("%s_%d", o.entry["directory"], n)
			}
			used[dir] = true
			dirs[i] = append(dirs[i], dir)
			if l, h, ok := formatRange(o.entry, "formats"); ok {
				overlays = append(overlays, ranged{dir, l, h})
				old = old || l.major < packOldFormat
			}
		}
	}
	if len(languages) > 0 {
		out["language"] = languages
	}
	if len(blocked) > 0 {
		out["filter"] = jsonObject{"block": blocked}
	}
	if len(overlays) > 0 {
		entries := []any{}
		for _, o := range overlays {
			e := jsonObject{"directory": o.dir, "min_format": o.lo.raw, "max_format": o.hi.raw}
			if old {
				e["formats"] = jsonObject{"min_inclusive": o.lo.major, "max_inclusive": o.hi.major}
			}
			entries = append(entries, e)
		}
		out["overlays"] = jsonObject{"entries": entries}
	}
	return out, dirs
}
