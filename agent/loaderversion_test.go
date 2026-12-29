package main

import (
	"slices"
	"testing"
)

func TestLoaderVersion(t *testing.T) {
	base := createRequest{ID: "abc12345", Name: "Test", Edition: "JAVA", MemoryMb: 2048, CPUs: 1, Port: 25570, MaxPlayers: 10, Hostname: "ekipa.mchost.pl", Version: "1.21.1"}
	a := &agent{}
	env := func(req createRequest) []string {
		t.Helper()
		if err := req.validate(); err != nil {
			t.Fatalf("%s %q: %v", req.Kind, req.LoaderVersion, err)
		}
		return a.containerSpec(req, imageFor(req.Edition, req.Version, req.Kind))["Env"].([]string)
	}

	for kind, want := range map[string]string{"fabric": "FABRIC_LOADER_VERSION=0.16.9", "forge": "FORGE_VERSION=52.0.40", "neoforge": "NEOFORGE_VERSION=21.11.0-beta"} {
		req := base
		req.Kind = kind
		name := loaderVersionEnv[kind] + "="
		if got := env(req); hasPrefix(got, name) {
			t.Errorf("%s without a pick sets %s", kind, name)
		}
		req.LoaderVersion = want[len(name):]
		if got := env(req); !slices.Contains(got, want) {
			t.Errorf("%s: no %s in %v", kind, want, got)
		}
	}

	pack := base
	pack.Kind, pack.ModpackSource, pack.Modpack, pack.ModpackVersion, pack.ModpackLoader = "modpack", "curseforge", "all-the-mods-10", "4248390", "neoforge"
	pack.LoaderVersion = "21.1.77"
	if got := env(pack); !slices.Contains(got, "CF_MOD_LOADER_VERSION=21.1.77") {
		t.Errorf("no CF_MOD_LOADER_VERSION in %v", got)
	}

	for _, bad := range []struct{ kind, version string }{{"neoforge", "latest"}, {"neoforge", "21.1.77 X=1"}, {"neoforge", "21"}, {"vanilla", "21.1.77"}} {
		req := base
		req.Kind, req.LoaderVersion = bad.kind, bad.version
		if req.validate() == nil {
			t.Errorf("%s with loaderVersion %q passed", bad.kind, bad.version)
		}
	}
}
