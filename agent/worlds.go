package main

import (
	"archive/zip"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"io/fs"
	"log"
	"net/http"
	"os"
	"path"
	"regexp"
	"slices"
	"sort"
	"strings"
	"syscall"
	"time"
)

// Worlds are the folders in a server's files that hold a Minecraft world (a
// level.dat). Java keeps them at the top of /data, and Paper keeps a world's
// nether and end beside it as <name>_nether and <name>_the_end; Bedrock keeps
// them in worlds/. The panel lists them, downloads one as a zip a
// single-player game can open, makes one from an uploaded zip, and deletes the
// ones the server isn't running. Which one it runs is the container's level
// (see createRequest.Level).

const (
	defaultJavaLevel    = "world"         // the image's level-name
	defaultBedrockLevel = "Bedrock level" // the Bedrock server's level-name
)

var (
	validWorldName = regexp.MustCompile(`^[\p{L}\p{N}_-][\p{L}\p{N} _.()-]{0,63}$`)
	errWorldActive = errors.New("the server runs this world")
	errNoWorld     = errors.New("no Minecraft world (level.dat) in the archive")
	errBedrockMap  = errors.New("a Bedrock world, which Java can't open")
	errJavaMap     = errors.New("a Java world, which Bedrock can't open")
	errOldMap      = errors.New("a world from before Minecraft 1.2 (McRegion), which today's servers can't open")
)

type worldInfo struct {
	Name     string    `json:"name"`
	Size     int64     `json:"size"`
	Modified time.Time `json:"modified"` // when the world was last saved
	NewGame  bool      `json:"newGame,omitempty"`
	SavedBy  string    `json:"savedBy,omitempty"` // the newest version that ran it (worldversion.go)
}

// savedByNewGame reports whether a Java world was saved by Minecraft 26.1 or
// newer. 26.1 moved the world's seed and dimensions out of level.dat (into
// data/minecraft/world_gen_settings.dat) and its dimensions into dimensions/,
// so 1.21.11 and older can't open it at all ("No key dimensions in MapLike").
// It also keeps players in players/ (older versions use playerdata/), and
// 1.21.11 stops at start on that folder even when the world has no level.dat.
func (s *serverFiles) savedByNewGame(dir string) bool {
	for _, p := range []string{dir + "/data/minecraft/world_gen_settings.dat", dir + "/dimensions/minecraft/overworld", dir + "/players"} {
		if _, err := s.root.Lstat(p); err == nil {
			return true
		}
	}
	return false
}

// worldRequest reads ?edition= and the world's name (from the path, or ?name=).
func worldRequest(r *http.Request) (bedrock bool, name string, err error) {
	switch r.URL.Query().Get("edition") {
	case "", "JAVA":
	case "BEDROCK":
		bedrock = true
	default:
		return false, "", errBadPath
	}
	name = r.PathValue("name")
	if name == "" {
		name = r.URL.Query().Get("name")
	}
	if !validWorldName.MatchString(name) {
		return false, "", errBadPath
	}
	return bedrock, name, nil
}

// worldDir is the folder a world's own files are in.
func worldDir(bedrock bool, name string) string {
	if bedrock {
		return "worlds/" + name
	}
	return name
}

// worldParts are all the folders that belong to a world.
func worldParts(bedrock bool, name string) []string {
	if bedrock {
		return []string{worldDir(true, name)}
	}
	return []string{name, name + "_nether", name + "_the_end"}
}

// isWorld reports whether the folder holds a world.
func (s *serverFiles) isWorld(dir string) bool {
	if fi, err := s.root.Lstat(dir); err != nil || !fi.IsDir() {
		return false
	}
	fi, err := s.root.Lstat(dir + "/level.dat")
	return err == nil && fi.Mode().IsRegular()
}

// isDir reports whether the path is a folder.
func (s *serverFiles) isDir(dir string) bool {
	fi, err := s.root.Lstat(dir)
	return err == nil && fi.IsDir()
}

// size adds up the files in a folder; 0 if it isn't there.
func (s *serverFiles) size(dir string) int64 {
	var total int64
	fs.WalkDir(s.root.FS(), dir, func(_ string, d fs.DirEntry, err error) error {
		if err == nil && d.Type().IsRegular() {
			if fi, err := d.Info(); err == nil {
				total += fi.Size()
			}
		}
		return nil
	})
	return total
}

// worlds lists the server's worlds by name.
func (s *serverFiles) worlds(bedrock bool) ([]worldInfo, error) {
	dir := "."
	if bedrock {
		dir = "worlds"
	}
	f, err := s.root.Open(dir)
	if errors.Is(err, fs.ErrNotExist) {
		return []worldInfo{}, nil
	} else if err != nil {
		return nil, err
	}
	names, err := f.Readdirnames(-1)
	f.Close()
	if err != nil {
		return nil, err
	}
	found := map[string]bool{}
	for _, n := range names {
		// A folder 26.1+ left without a level.dat still stops 1.21.11, so it is
		// listed too and the version guard sees it.
		if validWorldName.MatchString(n) && (s.isWorld(path.Join(dir, n)) || !bedrock && s.isDir(n) && s.savedByNewGame(n)) {
			found[n] = true
		}
	}
	list := []worldInfo{}
	for n := range found {
		// Paper's nether and end of a world are part of it, not worlds of their own.
		if base, ok := strings.CutSuffix(n, "_nether"); ok && found[base] && !bedrock {
			continue
		}
		if base, ok := strings.CutSuffix(n, "_the_end"); ok && found[base] && !bedrock {
			continue
		}
		w := worldInfo{Name: n}
		for _, p := range worldParts(bedrock, n) {
			w.Size += s.size(p)
		}
		if fi, err := s.root.Lstat(worldDir(bedrock, n) + "/level.dat"); err == nil {
			w.Modified = fi.ModTime().UTC().Truncate(time.Second)
		}
		w.NewGame = !bedrock && s.savedByNewGame(n)
		if !bedrock {
			w.SavedBy = s.worldVersion(n)
		}
		list = append(list, w)
	}
	sort.Slice(list, func(i, j int) bool { return strings.ToLower(list[i].Name) < strings.ToLower(list[j].Name) })
	return list, nil
}

// activeWorld is the world the server's container runs.
func (a *agent) activeWorld(r *http.Request, id string, bedrock bool) string {
	if info, err := a.docker.InspectContainer(r.Context(), containerName(id)); err == nil {
		if level := info.Config.Labels["mchost.level"]; level != "" {
			return level
		}
	}
	if bedrock {
		return defaultBedrockLevel
	}
	return defaultJavaLevel
}

func (a *agent) worldsList(w http.ResponseWriter, r *http.Request) {
	id, s, ok := a.filesFrom(w, r)
	if !ok {
		return
	}
	defer s.Close()
	bedrock := r.URL.Query().Get("edition") == "BEDROCK"
	list, err := s.worlds(bedrock)
	if err != nil {
		writeFileError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"worlds": list, "active": a.activeWorld(r, id, bedrock)})
}

// worldDownload sends a world as a zip. A Java world comes as one folder a
// single-player game can open, with Paper's nether and end moved back inside
// it; a Bedrock world comes with its files at the top, as a .mcworld has them.
// A running server holds off saving meanwhile, so the copy is consistent.
func (a *agent) worldDownload(w http.ResponseWriter, r *http.Request) {
	id, s, ok := a.filesFrom(w, r)
	if !ok {
		return
	}
	defer s.Close()
	bedrock, name, err := worldRequest(r)
	if err != nil {
		writeFileError(w, err)
		return
	}
	base := worldDir(bedrock, name)
	if !s.isWorld(base) {
		writeFileError(w, fs.ErrNotExist)
		return
	}
	unlock, ok := a.tryLockServer(id) // not mid-backup or mid-restore
	if !ok {
		writeFileError(w, errBusy)
		return
	}
	defer unlock()
	if info, err := a.docker.InspectContainer(r.Context(), containerName(id)); err == nil && info.State.Status == "running" {
		edition := "JAVA"
		if bedrock {
			edition = "BEDROCK"
		}
		defer a.pauseSaving(r.Context(), containerName(id), edition)()
	}

	w.Header().Set("Content-Type", "application/zip")
	zw := zip.NewWriter(w)
	into := name + "/"
	if bedrock {
		into = ""
	}
	parts := [][2]string{{base, into}}
	if _, err := s.root.Lstat(base + "/DIM-1"); !bedrock && err != nil {
		parts = append(parts, [2]string{name + "_nether/DIM-1", into + "DIM-1/"})
	}
	if _, err := s.root.Lstat(base + "/DIM1"); !bedrock && err != nil {
		parts = append(parts, [2]string{name + "_the_end/DIM1", into + "DIM1/"})
	}
	for _, p := range parts {
		if err := s.zipTree(zw, p[0], p[1], false); err != nil {
			// The response has started, so all that's left is to cut it short.
			log.Printf("world download %s/%s: %v", id, name, err)
			return
		}
	}
	if err := zw.Close(); err != nil {
		log.Printf("world download %s/%s: %v", id, name, err)
	}
}

// worldImport makes the world ?name= from an uploaded zip (?path=), which is
// deleted afterwards. The world may be at the zip's top (a .mcworld) or in a
// folder in it, as single-player saves are usually zipped.
func (a *agent) worldImport(w http.ResponseWriter, r *http.Request) {
	a.filesChange(w, r, func(s *serverFiles) (any, error) {
		bedrock, name, err := worldRequest(r)
		if err != nil {
			return nil, err
		}
		upload, err := cleanPath(r.URL.Query().Get("path"))
		if err != nil || upload == "." {
			return nil, errBadPath
		}
		defer s.root.Remove(upload)
		for _, p := range worldParts(bedrock, name) {
			if _, err := s.root.Lstat(p); err == nil {
				return nil, errExists
			}
		}
		f, err := s.root.OpenFile(upload, os.O_RDONLY|syscall.O_NONBLOCK, 0)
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
		zr, err := a.openArchive(r.Context(), s, f, fi.Size())
		if err != nil {
			return nil, err
		}
		top, found := archiveWorld(zr.File)
		if !found {
			return nil, errNoWorld
		}
		if err := checkWorldKind(zr.File, top, bedrock); err != nil {
			return nil, err
		}

		// Unpacked next to where it goes, then moved there whole.
		suffix := make([]byte, 6)
		_, _ = rand.Read(suffix)
		dest := worldDir(bedrock, name)
		tmp := path.Join(path.Dir(dest), ".import-"+hex.EncodeToString(suffix))
		if err := s.mkdirAll(tmp); err != nil {
			return nil, err
		}
		files := 0
		dims := !bedrock && splitDimensions(zr.File, top)
		for _, zf := range zr.File {
			rel, ok := worldPath(archivePath(zf), top, dims)
			if !ok {
				continue
			}
			if rel == "" || rel == "." {
				continue
			}
			switch mode := zf.Mode(); {
			case mode.IsDir():
				err = s.mkdirAll(path.Join(tmp, rel))
			case mode.IsRegular():
				err = s.extract(zf, path.Join(tmp, rel))
				files++
			}
			if err != nil {
				s.root.RemoveAll(tmp)
				return nil, err
			}
		}
		if err := s.root.Rename(tmp, dest); err != nil {
			s.root.RemoveAll(tmp)
			return nil, err
		}
		return map[string]any{"name": name, "files": files}, nil
	})
}

// archiveWorld is the archive's world: the folder with the level.dat nearest
// the top. Paper keeps one in "world_nether" and "world_the_end" too; those
// count only when the world itself isn't beside them.
func archiveWorld(files []*zip.File) (top string, found bool) {
	depth := -1
	var tops []string
	for _, zf := range files {
		rel := archivePath(zf)
		if path.Base(rel) != "level.dat" || !zf.Mode().IsRegular() {
			continue
		}
		switch d := strings.Count(rel, "/"); {
		case depth < 0 || d < depth:
			depth, tops = d, []string{path.Dir(rel)}
		case d == depth:
			tops = append(tops, path.Dir(rel))
		}
	}
	for _, t := range tops {
		base, nether := strings.CutSuffix(t, "_nether")
		if !nether {
			base, _ = strings.CutSuffix(t, "_the_end")
		}
		if base == t || !slices.Contains(tops, base) {
			return t, true
		}
	}
	return "", false
}

// splitDimensions tells whether the archive is of a Paper or Spigot server that
// keeps the Nether and the End in folders of their own beside the world, with
// none inside it.
func splitDimensions(files []*zip.File, top string) bool {
	if top == "." {
		return false
	}
	for _, zf := range files {
		rel := archivePath(zf)
		if strings.HasPrefix(rel, top+"/DIM-1/") || strings.HasPrefix(rel, top+"/DIM1/") {
			return false
		}
	}
	return true
}

// worldPath is where an archive's file goes in the world being imported from the
// folder top; ok is false for files outside it. With dims, "world_nether/DIM-1"
// and "world_the_end/DIM1" go into the world like in single player: Fabric and
// the rest read them there, and Paper moves them out by itself on its first start.
func worldPath(rel, top string, dims bool) (string, bool) {
	if top == "." {
		return rel, true
	}
	if in, ok := strings.CutPrefix(rel, top+"/"); ok {
		return in, true
	}
	if dims {
		if in, ok := strings.CutPrefix(rel, top+"_nether/DIM-1/"); ok {
			return "DIM-1/" + in, true
		}
		if in, ok := strings.CutPrefix(rel, top+"_the_end/DIM1/"); ok {
			return "DIM1/" + in, true
		}
	}
	return "", false
}

// checkWorldKind refuses a world the server can't open, so the owner is told
// why instead of the server stopping at start. Bedrock keeps chunks in db/,
// Java in .mca region files (.mcr before 1.2: "This world must be opened in an
// older version (like 1.6.4) to be safely converted").
func checkWorldKind(files []*zip.File, top string, bedrock bool) error {
	var db, mca, mcr bool
	for _, zf := range files {
		rel := archivePath(zf)
		if top != "." {
			var ok bool
			if rel, ok = strings.CutPrefix(rel, top+"/"); !ok {
				continue
			}
		}
		switch {
		case strings.HasPrefix(rel, "db/"):
			db = true
		case strings.HasSuffix(rel, ".mca"):
			mca = true
		case strings.HasSuffix(rel, ".mcr"):
			mcr = true
		}
	}
	switch {
	case !bedrock && db && !mca:
		return errBedrockMap
	case !bedrock && mcr && !mca:
		return errOldMap
	case bedrock && !db && (mca || mcr):
		return errJavaMap
	}
	return nil
}

// worldDelete deletes a world, with Paper's nether and end; never the one the server runs.
func (a *agent) worldDelete(w http.ResponseWriter, r *http.Request) {
	a.filesChange(w, r, func(s *serverFiles) (any, error) {
		bedrock, name, err := worldRequest(r)
		if err != nil {
			return nil, err
		}
		if name == a.activeWorld(r, r.PathValue("id"), bedrock) {
			return nil, errWorldActive
		}
		if !s.isWorld(worldDir(bedrock, name)) {
			return nil, fs.ErrNotExist
		}
		for _, p := range worldParts(bedrock, name) {
			if err := s.root.RemoveAll(p); err != nil {
				return nil, err
			}
		}
		return nil, nil
	})
}
