package main

import (
	"context"
	"os"
	"path/filepath"
	"testing"
)

// The "gram z frankiem" log (Forge 1.21.1, n8, 2026-11-30), shortened.
const forgeMissingLibrary = `[init] Running as uid=1000 gid=1000 with /data as 'minecraft'
[mc-image-helper] 08:01:02.123 INFO  : Forge version 52.1.0 for minecraft version 1.21.1 is already installed
[init] Starting the Minecraft server...
Missing required library: net/minecraftforge/fmlloader/1.21.1-52.1.0/fmlloader-1.21.1-52.1.0.jar
`

// The "Mój serwer" log (Forge 1.20.1, n9).
const forgeNoBootstrap = `[init] Starting the Minecraft server...
Error: Could not find or load main class cpw.mods.bootstraplauncher.BootstrapLauncher
Caused by: java.lang.ClassNotFoundException: cpw.mods.bootstraplauncher.BootstrapLauncher
`

func TestBrokenLoader(t *testing.T) {
	for _, tc := range []struct {
		name string
		log  string
		want bool
	}{
		{"missing library", forgeMissingLibrary, true},
		{"no bootstrap launcher", forgeNoBootstrap, true},
		{"NeoForge", "Error: Could not find or load main class net.neoforged.serverstarterjar.Main", true},
		{"old Forge jar gone", "Error: Unable to access jarfile forge-1.12.2-14.23.5.2860.jar", true},
		{"fixed since", forgeNoBootstrap + "[12:00:00] [Server thread/INFO]: Done (21.3s)! For help, type \"help\"\n", false},
		{"other crash", "java.lang.OutOfMemoryError: Java heap space", false},
	} {
		if got := brokenLoader(splitLines(tc.log)); got != tc.want {
			t.Errorf("%s: got %v, want %v", tc.name, got, tc.want)
		}
	}
}

func TestLoaderNote(t *testing.T) {
	for name, want := range map[string]bool{
		".forge-manifest.json":    true,
		".neoforge-manifest.json": true,
		".forge-installed-47.3.0": true,
		".modrinth-manifest.json": false,
		".paper.manifest.json":    false,
		"forge-manifest.json":     false,
	} {
		if got := loaderNote(name); got != want {
			t.Errorf("%s: got %v, want %v", name, got, want)
		}
	}
}

func brokenForgeFiles(t *testing.T, data string) {
	t.Helper()
	for _, f := range []string{
		".forge-manifest.json",
		".modrinth-manifest.json",
		"libraries/net/minecraftforge/forge/1.21.1-52.1.0/unix_args.txt",
		"libraries/cpw/mods/securejarhandler/3.0.8/securejarhandler-3.0.8.jar",
		"libraries/com/google/guava/guava/32.1.2-jre/guava-32.1.2-jre.jar",
		"mods/jei.jar",
		"world/level.dat",
	} {
		p := filepath.Join(data, f)
		os.MkdirAll(filepath.Dir(p), 0o755)
		os.WriteFile(p, []byte("x"), 0o644)
	}
}

func exists(data, f string) bool {
	_, err := os.Stat(filepath.Join(data, f))
	return err == nil
}

func TestFixBrokenLoaderMakesTheImageInstallForgeAgain(t *testing.T) {
	a, data := paperConfigAgent(t, forgeMissingLibrary)
	a.stateDir = t.TempDir()
	brokenForgeFiles(t, data)
	a.fixBrokenLoader(context.Background(), "abc12345")
	for _, gone := range []string{".forge-manifest.json", "libraries/net/minecraftforge", "libraries/cpw/mods"} {
		if exists(data, gone) {
			t.Errorf("%s still there", gone)
		}
	}
	for _, kept := range []string{".modrinth-manifest.json", "libraries/com/google/guava", "mods/jei.jar", "world/level.dat"} {
		if !exists(data, kept) {
			t.Errorf("%s went too", kept)
		}
	}
}

func TestFixBrokenLoaderLeavesAServerThatStarted(t *testing.T) {
	a, data := paperConfigAgent(t, forgeMissingLibrary+"[12:00:00] [Server thread/INFO]: Done (21.3s)!\n")
	a.stateDir = t.TempDir()
	brokenForgeFiles(t, data)
	a.fixBrokenLoader(context.Background(), "abc12345")
	if !exists(data, ".forge-manifest.json") || !exists(data, "libraries/net/minecraftforge") {
		t.Fatal("removed the install of a server that started fine")
	}
}

func TestFixBrokenLoaderWhenTheOwnerAsks(t *testing.T) {
	a, data := paperConfigAgent(t, "")
	a.stateDir = t.TempDir()
	brokenForgeFiles(t, data)
	a.setMarker("abc12345", "reinstall-loader")
	a.fixBrokenLoader(context.Background(), "abc12345")
	if exists(data, ".forge-manifest.json") || exists(data, "libraries/net/minecraftforge") {
		t.Fatal("the owner asked, but the install stayed")
	}
	if a.hasMarker("abc12345", "reinstall-loader") {
		t.Fatal("the request stays for every later start")
	}
}
