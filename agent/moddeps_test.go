package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
)

func TestModsWithoutDeps(t *testing.T) {
	log := []string{"[mc-image-helper] 13:18:45.211 ERROR : Invalid parameter provided for 'modrinth' command: No matching files for VersionDependency(versionId=null, projectId=qvIfYCYJ, dependencyType=required) of project 'Spawn Animations': No files are available for the project 'Quilted Fabric API (QFAPI) / Quilt Standard Libraries (QSL)' for loader fabric and Minecraft version 1.21.8"}
	deps := unavailableDeps(log)
	if !slices.Equal(deps, []string{"qvIfYCYJ"}) {
		t.Fatalf("deps %v", deps)
	}
	if got := crashCauseFrom(log, []string{"TYPE=FABRIC"}); got != "mod needs qvIfYCYJ" {
		t.Errorf("cause %q", got)
	}
	mr := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.Contains(r.URL.RawQuery, "1.21.8") {
			t.Errorf("query %s", r.URL.RawQuery)
		}
		switch r.URL.Path {
		case "/v2/project/spawnanim/version":
			w.Write([]byte(`[{"id":"a2","version_type":"alpha","files":[{"url":"https://cdn/a2.jar"}]},
				{"id":"v1","version_type":"release","files":[{"url":"https://cdn/spawn.jar"}],"dependencies":[{"project_id":"qvIfYCYJ","dependency_type":"required"}]}]`))
		case "/v2/project/other/version":
			w.Write([]byte(`[{"id":"o1","version_type":"release","files":[{"url":"https://cdn/other.jar"}],"dependencies":[{"project_id":"P7dR8mSH","dependency_type":"required"}]}]`))
		default:
			w.WriteHeader(404)
		}
	}))
	defer mr.Close()
	old := modrinthAPI
	modrinthAPI = mr.URL
	defer func() { modrinthAPI = old }()
	a := &agent{}
	env := []string{"TYPE=FABRIC", "VERSION=1.21.8", "MODRINTH_PROJECTS=spawnanim?,other?,P7dR8mSH?", betaMods}
	got, moved := a.modsWithoutDeps(context.Background(), "abc12345", env, deps)
	if !slices.Equal(moved, []string{"spawnanim"}) {
		t.Fatalf("moved %v", moved)
	}
	if got[2] != "MODRINTH_PROJECTS=other?,P7dR8mSH?" || got[4] != "MODS=https://cdn/spawn.jar" {
		t.Errorf("env %q", got)
	}
	// Run again on the healed env: nothing more to move.
	if _, moved := a.modsWithoutDeps(context.Background(), "abc12345", got, deps); len(moved) != 0 {
		t.Errorf("moved again %v", moved)
	}
}

// Crystalsmp (Fabric 26.3, 2026-11-30): Zoomify's one jar is for Fabric and
// NeoForge, so it lists NeoForge's Kotlin for Forge, which has no Fabric build.
func TestSkipMissingLibs(t *testing.T) {
	mr := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.Contains(r.URL.RawQuery, "26.3") {
			t.Errorf("query %s", r.URL.RawQuery)
		}
		switch r.URL.Path {
		case "/v2/project/zoomify/version":
			w.Write([]byte(`[{"id":"z1","version_type":"release","files":[{"url":"https://cdn/zoomify.jar"}],"dependencies":[
				{"project_id":"P7dR8mSH","dependency_type":"required"},{"project_id":"1eAoo2KR","dependency_type":"required"},
				{"project_id":"Ha28R6CL","dependency_type":"required"},{"project_id":"1vrSzlao","dependency_type":"required"},
				{"project_id":"mOgUt4GM","dependency_type":"optional"}]}]`))
		case "/v2/project/1vrSzlao/version":
			w.Write([]byte(`[]`))
		case "/v2/project/1eAoo2KR/version", "/v2/project/Ha28R6CL/version":
			w.Write([]byte(`[{"id":"x","version_type":"release","files":[{"url":"https://cdn/x.jar"}]}]`))
		default:
			w.WriteHeader(404)
		}
	}))
	defer mr.Close()
	old := modrinthAPI
	modrinthAPI = mr.URL
	defer func() { modrinthAPI = old }()
	a := &agent{}
	env := []string{"TYPE=FABRIC", "VERSION=26.3", "MODRINTH_PROJECTS=zoomify?,P7dR8mSH?", betaMods}
	got := a.skipMissingLibs("abc12345", env)
	want := []string{"TYPE=FABRIC", "VERSION=26.3", "MODRINTH_PROJECTS=P7dR8mSH?,1eAoo2KR?,Ha28R6CL?", betaMods, "MODS=https://cdn/zoomify.jar"}
	if !slices.Equal(got, want) {
		t.Errorf("env\n got %q\nwant %q", got, want)
	}
	// Nothing missing: unchanged.
	if again := a.skipMissingLibs("abc12345", got); !slices.Equal(again, got) {
		t.Errorf("changed again %q", again)
	}
	// Paper: never looked at.
	paper := []string{"TYPE=PAPER", "VERSION=26.3", "MODRINTH_PROJECTS=zoomify?"}
	if out := a.skipMissingLibs("abc12345", paper); !slices.Equal(out, paper) {
		t.Errorf("paper %q", out)
	}
}

func TestMissingLibs(t *testing.T) {
	log := []string{
		"[mc-image-helper] 08:01:02.000 ERROR : Invalid parameter provided for 'modrinth' command: No matching files for VersionDependency(versionId=null, projectId=1vrSzlao, dependencyType=required) of project 'Zoomify': No files are available for the project 'Kotlin for Forge' for loader fabric and Minecraft version 26.3",
		"[main/ERROR]: Incompatible mods found!",
		" - Mod 'Zoomify' (zoomify) 2.17.1 requires any version of 'YetAnotherConfigLib' (yet_another_config_lib_v3), which is missing!",
		" - Mod 'Spawn Animations' (spawnanimations) 1.0 requires version 1.21.8 of minecraft, which is missing!",
		"Mod ID: 'kotlinforforge', Requested by: 'zoomify', Expected range: '[5,)', Actual version: '[MISSING]'",
	}
	got := missingLibs(log)
	want := []missingLib{{"Zoomify", "Kotlin for Forge"}, {"Zoomify", "YetAnotherConfigLib"}, {"zoomify", "kotlinforforge"}}
	if !slices.Equal(got, want) {
		t.Errorf("got %v", got)
	}
	if got := missingLibs(append(log, "Done (3.2s)! For help")); len(got) != 0 {
		t.Errorf("after Done %v", got)
	}
}
