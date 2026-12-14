package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestFilesSearch(t *testing.T) {
	h, _, data := filesAgent(t)
	for _, p := range []string{
		"server.properties",
		"plugins/Essentials/config.yml",
		"plugins/LuckPerms/config.yml",
		"world/datapacks/x/server.properties",
		"logs/latest.log",
	} {
		os.MkdirAll(filepath.Join(data, filepath.Dir(p)), 0o755)
		os.WriteFile(filepath.Join(data, p), []byte("x"), 0o644)
	}
	search := func(query string) []searchHit {
		t.Helper()
		rec := call(t, h, "GET", "/servers/abc12345/files/search?q="+q(query), nil)
		if rec.Code != 200 {
			t.Fatalf("search %q: %d %s", query, rec.Code, rec.Body)
		}
		var res struct{ Hits []searchHit }
		json.Unmarshal(rec.Body.Bytes(), &res)
		return res.Hits
	}
	paths := func(hits []searchHit) []string {
		var out []string
		for _, h := range hits {
			out = append(out, h.Path)
		}
		return out
	}

	got := paths(search("SERVER.prop"))
	if len(got) != 2 || got[0] != "server.properties" || got[1] != "world/datapacks/x/server.properties" {
		t.Errorf("shallow file first: %v", got)
	}
	if got := paths(search("config")); len(got) != 2 {
		t.Errorf("config: %v", got)
	}
	if got := paths(search("essentials/config")); len(got) != 1 || got[0] != "plugins/Essentials/config.yml" {
		t.Errorf("path word: %v", got)
	}
	// "plugins" is a folder: the folder itself, not everything in it.
	if got := search("plugins"); len(got) != 1 || got[0].Type != "dir" {
		t.Errorf("folder: %v", got)
	}
	if got := search("latest log"); len(got) != 1 || got[0].Type != "file" || got[0].Size != 1 {
		t.Errorf("two words: %v", got)
	}
	if got := search("   "); len(got) != 0 {
		t.Errorf("empty query: %v", got)
	}
	if rec := call(t, h, "GET", "/servers/abc12345/files/search?q=x&path="+q("../.."), nil); rec.Code != 200 {
		t.Errorf("path outside the server should stay inside: %d", rec.Code)
	}
}
