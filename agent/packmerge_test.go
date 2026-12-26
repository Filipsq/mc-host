package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func packZip(t *testing.T, files map[string]string) []byte {
	t.Helper()
	var b bytes.Buffer
	zw := zip.NewWriter(&b)
	if _, ok := files["pack.mcmeta"]; !ok {
		files["pack.mcmeta"] = `{"pack":{"pack_format":46,"description":"x"}}`
	}
	for name, text := range files {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		io.WriteString(w, text)
	}
	zw.Close()
	return b.Bytes()
}

func mergeForTest(t *testing.T, packs ...map[string]string) (map[string]string, packMergeResult) {
	t.Helper()
	var zips []*zip.Reader
	for _, p := range packs {
		b := packZip(t, p)
		zr, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
		if err != nil {
			t.Fatal(err)
		}
		zips = append(zips, zr)
	}
	var out bytes.Buffer
	var res packMergeResult
	if err := mergePacks(&out, zips, &res); err != nil {
		t.Fatal(err)
	}
	zr, err := zip.NewReader(bytes.NewReader(out.Bytes()), int64(out.Len()))
	if err != nil {
		t.Fatal(err)
	}
	files := map[string]string{}
	for _, f := range zr.File {
		if _, twice := files[f.Name]; twice {
			t.Errorf("%s is in the pack twice", f.Name)
		}
		r, err := f.Open()
		if err != nil {
			t.Fatal(err)
		}
		b, err := io.ReadAll(r) // checks the checksum too
		if err != nil {
			t.Fatal(f.Name, err)
		}
		files[f.Name] = string(b)
	}
	return files, res
}

func sameJSON(t *testing.T, what, got, want string) {
	t.Helper()
	var g, w any
	if err := json.Unmarshal([]byte(got), &g); err != nil {
		t.Fatalf("%s: %v in %q", what, err, got)
	}
	if err := json.Unmarshal([]byte(want), &w); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(g, w) {
		t.Errorf("%s:\n got %s\nwant %s", what, got, want)
	}
}

func TestMergePacksFiles(t *testing.T) {
	const tex = "assets/minecraft/textures/block/"
	files, res := mergeForTest(t,
		map[string]string{tex + "stone.png": "top", tex + "same.png": "s", tex + "a.png": "a", "pack.png": "icon1", tex + "lava.png": "still"},
		map[string]string{tex + "stone.png": "low", tex + "same.png": "s", tex + "b.png": "b", "pack.png": "icon2", tex + "lava.png": "moving", tex + "lava.png.mcmeta": "{}", tex + "b.png.mcmeta": "{}"},
	)
	for name, want := range map[string]string{tex + "stone.png": "top", tex + "a.png": "a", tex + "b.png": "b", tex + "same.png": "s", "pack.png": "icon1", tex + "b.png.mcmeta": "{}"} {
		if files[name] != want {
			t.Errorf("%s = %q, want %q", name, files[name], want)
		}
	}
	if _, ok := files[tex+"lava.png.mcmeta"]; ok {
		t.Error("the lower pack's animation was put on the higher pack's texture")
	}
	if res.Conflicts != 2 || len(res.Examples) != 2 {
		t.Errorf("conflicts = %+v, want stone and lava", res)
	}
}

func TestMergePacksJSON(t *testing.T) {
	const mc = "assets/minecraft/"
	files, res := mergeForTest(t,
		map[string]string{
			mc + "font/default.json":      "\xef\xbb\xbf" + `{"providers":[{"type":"bitmap","file":"minecraft:font/a.png","chars":["\ue000\ue001"]}]}`,
			mc + "lang/pl_pl.json":        `{"a":"top","b":"top"}`,
			mc + "sounds.json":            `{"x":{"sounds":["hi"]},"y":{"replace":true,"sounds":["hi"]}}`,
			mc + "atlases/blocks.json":    `{"sources":[{"type":"single","resource":"hi"}]}`,
			mc + "models/item/stick.json": `{"parent":"p","overrides":[{"predicate":{"custom_model_data":2},"model":"hi2"},{"predicate":{"custom_model_data":5},"model":"hi5"}]}`,
			mc + "items/stick.json":       `{"model":{"type":"range_dispatch","property":"minecraft:custom_model_data","entries":[{"threshold":2,"model":"hi"}],"fallback":"f"}}`,
			mc + "items/bow.json":         `{"model":{"type":"minecraft:select","property":"custom_model_data","cases":[{"when":"a","model":"hi"}]}}`,
			mc + "items/bad.json":         `{"model":{"type":"minecraft:model","model":"hi"}}`,
		},
		map[string]string{
			mc + "font/default.json":      `{"providers":[{"type":"bitmap","file":"font/a.png","chars":["\ue000"]},{"type":"bitmap","file":"font/b.png","chars":["\ue001\ue002"]}]}`,
			mc + "lang/pl_pl.json":        `{"b":"low","c":"low"}`,
			mc + "sounds.json":            `{"x":{"subtitle":"s","sounds":["lo"]},"y":{"sounds":["lo"]},"z":{"sounds":["lo"]}}`,
			mc + "atlases/blocks.json":    `{"sources":[{"type":"single","resource":"lo"}]}`,
			mc + "models/item/stick.json": `{"parent":"q","overrides":[{"predicate":{"custom_model_data":2},"model":"lo2"},{"predicate":{"custom_model_data":3},"model":"lo3"}]}`,
			mc + "items/stick.json":       `{"model":{"type":"minecraft:range_dispatch","property":"custom_model_data","index":0,"entries":[{"threshold":1,"model":"lo1"},{"threshold":2,"model":"lo2"}]}}`,
			mc + "items/bow.json":         `{"model":{"type":"minecraft:select","property":"custom_model_data","cases":[{"when":["a","b"],"model":"lo"}],"fallback":"f"}}`,
			mc + "items/bad.json":         `{"model":{"type":"minecraft:empty"}}`,
		},
	)
	for name, want := range map[string]string{
		"font/default.json":      `{"providers":[{"type":"bitmap","file":"minecraft:font/a.png","chars":["\ue000\ue001"]},{"type":"bitmap","file":"font/a.png","chars":["\ue000"]},{"type":"bitmap","file":"font/b.png","chars":["\ue001\ue002"]}]}`,
		"lang/pl_pl.json":        `{"a":"top","b":"top","c":"low"}`,
		"sounds.json":            `{"x":{"subtitle":"s","sounds":["lo","hi"]},"y":{"replace":true,"sounds":["hi"]},"z":{"sounds":["lo"]}}`,
		"atlases/blocks.json":    `{"sources":[{"type":"single","resource":"lo"},{"type":"single","resource":"hi"}]}`,
		"models/item/stick.json": `{"parent":"p","overrides":[{"predicate":{"custom_model_data":2},"model":"hi2"},{"predicate":{"custom_model_data":3},"model":"lo3"},{"predicate":{"custom_model_data":5},"model":"hi5"}]}`,
		"items/stick.json":       `{"model":{"type":"range_dispatch","property":"minecraft:custom_model_data","entries":[{"threshold":1,"model":"lo1"},{"threshold":2,"model":"hi"}],"fallback":"f"}}`,
		"items/bow.json":         `{"model":{"type":"minecraft:select","property":"custom_model_data","cases":[{"when":"a","model":"hi"},{"when":["b"],"model":"lo"}],"fallback":"f"}}`,
		"items/bad.json":         `{"model":{"type":"minecraft:model","model":"hi"}}`,
	} {
		sameJSON(t, name, files[mc+name], want)
	}
	if res.Conflicts != 1 || res.IconClashes != 1 {
		t.Errorf("%+v, want bad.json to clash and one icon", res)
	}
}

func TestMergePacksOverlays(t *testing.T) {
	const stone, dirt, lang = "assets/minecraft/textures/block/stone.png", "assets/minecraft/textures/block/dirt.png", "assets/minecraft/lang/en_us.json"
	files, _ := mergeForTest(t,
		map[string]string{
			"pack.mcmeta": `{"pack":{"pack_format":34,"supported_formats":[34,46],"description":"top"},"overlays":{"entries":[{"formats":{"min_inclusive":42,"max_inclusive":46},"directory":"new"}]},"language":{"pl":{"name":"P"}}}`,
			stone:         "top", "new/" + dirt: "topnew", lang: `{"a":"top"}`},
		map[string]string{
			"pack.mcmeta":  `{"pack":{"min_format":[69,0],"max_format":75,"description":"low"},"overlays":{"entries":[{"min_format":[75,0],"max_format":75,"directory":"new"}]}}`,
			"new/" + stone: "lownew", "new/" + dirt: "lownew", "new/" + lang: `{"a":"low","b":"low"}`},
	)
	sameJSON(t, "pack.mcmeta", files["pack.mcmeta"], `{"pack":{"description":"top","pack_format":34,"supported_formats":[34,75],"min_format":34,"max_format":75},
		"language":{"pl":{"name":"P"}},
		"overlays":{"entries":[{"directory":"new","min_format":[75,0],"max_format":75,"formats":{"min_inclusive":75,"max_inclusive":75}},
			{"directory":"new_2","min_format":42,"max_format":46,"formats":{"min_inclusive":42,"max_inclusive":46}}]}}`)
	if _, ok := files["new/"+stone]; ok {
		t.Error("a lower pack's overlay came over the higher pack's texture")
	}
	if files["new/"+dirt] != "lownew" || files["new_2/"+dirt] != "topnew" {
		t.Errorf("overlays mixed up: %v", files)
	}
	sameJSON(t, "overlay lang", files["new/"+lang], `{"a":"top","b":"low"}`)

	// Only new formats: the old fields aren't allowed there.
	files, _ = mergeForTest(t,
		map[string]string{"pack.mcmeta": `{"pack":{"min_format":75,"max_format":75,"description":"a"},"overlays":{"entries":[{"min_format":75,"max_format":75,"directory":"o"}]}}`},
		map[string]string{"pack.mcmeta": `{"pack":{"min_format":84,"max_format":84,"description":"b"}}`})
	sameJSON(t, "new pack.mcmeta", files["pack.mcmeta"], `{"pack":{"description":"a","min_format":75,"max_format":84},"overlays":{"entries":[{"directory":"o","min_format":75,"max_format":75}]}}`)
}

func TestPackMergeEndpoint(t *testing.T) {
	h, _, data := filesAgent(t)
	dir := filepath.Join(data, ".resourcepack", "parts")
	os.MkdirAll(dir, 0o755)
	// More files than a plain zip can count.
	many := map[string]string{}
	for i := range 70_000 {
		many[fmt.Sprintf("assets/a/textures/%d.png", i)] = "x"
	}
	os.WriteFile(filepath.Join(dir, "a.zip"), packZip(t, many), 0o644)
	os.WriteFile(filepath.Join(dir, "b.zip"), packZip(t, map[string]string{"assets/b/textures/b.png": "b"}), 0o644)
	os.WriteFile(filepath.Join(dir, "c.zip"), []byte("not a zip"), 0o644)
	merge := func(paths string) (int, packMergeResult) {
		rec := call(t, h, "POST", "/servers/abc12345/resourcepack/merge", strings.NewReader(`{"paths":[`+paths+`]}`))
		var res packMergeResult
		json.Unmarshal(rec.Body.Bytes(), &res)
		return rec.Code, res
	}
	code, res := merge(`".resourcepack/parts/a.zip",".resourcepack/parts/b.zip"`)
	if code != 200 {
		t.Fatal(code)
	}
	zr, err := zip.OpenReader(filepath.Join(data, ".resourcepack", "merged-"+res.SHA1+".zip"))
	if err != nil {
		t.Fatal(err)
	}
	defer zr.Close()
	if len(zr.File) != 70_002 {
		t.Errorf("%d files, want 70002", len(zr.File))
	}
	if _, again := merge(`".resourcepack/parts/a.zip",".resourcepack/parts/b.zip"`); again.SHA1 != res.SHA1 {
		t.Error("the same packs gave another file, so players would download it again")
	}
	for paths, want := range map[string]int{
		`".resourcepack/parts/a.zip"`:                                400,
		`".resourcepack/parts/a.zip",".resourcepack/parts/c.zip"`:    400,
		`".resourcepack/parts/a.zip",".resourcepack/parts/no.zip"`:   404,
		`".resourcepack/parts/a.zip","../../../../../../etc/passwd"`: 404,
	} {
		if code, _ := merge(paths); code != want {
			t.Errorf("%s: %d, want %d", paths, code, want)
		}
	}
	left, _ := filepath.Glob(filepath.Join(data, ".resourcepack", "*tmp*"))
	hidden, _ := filepath.Glob(filepath.Join(data, ".resourcepack", ".*"))
	if len(left)+len(hidden) != 0 {
		t.Errorf("left behind: %v %v", left, hidden)
	}
}
