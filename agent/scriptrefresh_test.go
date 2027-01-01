package main

import (
	"strings"
	"testing"
)

func TestRefreshScripts(t *testing.T) {
	// A container made with today's entrypoints stays as it is.
	for _, ep := range [][]string{loginEntrypoint, packEntrypoint, islandsEntrypoint} {
		cur := withUnfinishedWorldCheck(ep)[2]
		if got := refreshScripts(cur); got != cur {
			t.Errorf("current entrypoint changed:\n%s", got)
		}
	}
	// One made before CurseForge packs removed broken mods gets the new script.
	old := unfinishedWorldScript + "cat >" + loginScriptPath + " <<'MCHOST'\n#!/bin/bash\n" + loginScript +
		"exit 0\nMCHOST\nchmod 755 " + loginScriptPath + "\nexec /image/scripts/start\n"
	got := refreshScripts(old)
	if want := withUnfinishedWorldCheck(loginEntrypoint)[2]; got != want {
		t.Fatalf("refreshed:\n%s\nwant:\n%s", got, want)
	}
	if !strings.Contains(got, ".mchost-pack-removed") {
		t.Error("no removal script")
	}
	// An island server made before the script picked its version.
	old = unfinishedWorldScript + "cat >" + addonsScriptPath + " <<'MCHOST'\n#!/bin/bash\nexit 0\nMCHOST\nchmod 755 " + addonsScriptPath + "\nexec /image/scripts/start\n"
	if got, want := refreshScripts(old), withUnfinishedWorldCheck(islandsEntrypoint)[2]; got != want {
		t.Fatalf("refreshed islands:\n%s\nwant:\n%s", got, want)
	}
	// Other entrypoints have no scripts of ours.
	if s := "exec /image/scripts/start\n"; refreshScripts(s) != s {
		t.Error("changed a plain entrypoint")
	}
}
