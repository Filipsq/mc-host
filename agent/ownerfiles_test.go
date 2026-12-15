package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestOwnerFilesSurvivePackInstall(t *testing.T) {
	dir := t.TempDir()
	root, err := os.OpenRoot(dir)
	if err != nil {
		t.Fatal(err)
	}
	s := &serverFiles{root: root, dir: dir, uid: os.Getuid(), gid: os.Getgid()}
	defer s.Close()
	write := func(name, body string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(filepath.Join(dir, name)), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, name), []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	read := func(name string) string {
		b, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil {
			return "<none>"
		}
		return string(b)
	}
	script := "kubejs/server_scripts/startingItems.js"
	install := func() { // what the pack's installer does on every start
		write(script, "pack")
		write("mods/MineMenu-1.20.1.jar", "jar")
		write("config/other.toml", "pack")
	}
	install()

	// Not a pack server yet: nothing is kept.
	write(script, "mine")
	s.keepOwnerEdit(script)
	if _, err := os.Stat(filepath.Join(dir, ownerKeep)); err == nil {
		t.Fatal("kept a file on a server without a pack")
	}

	write(".mchost-pack-removed", "version 1\n")
	write(script, "mine")
	s.keepOwnerEdit(script)
	os.Remove(filepath.Join(dir, "mods/MineMenu-1.20.1.jar"))
	s.noteOwnerDelete("mods/MineMenu-1.20.1.jar")
	s.keepOwnerEdit("server.properties") // not a pack folder
	s.noteOwnerDelete("world")           // nor this

	install()
	cmd := exec.Command("bash", "-c", ownerFilesScript)
	cmd.Dir = dir
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("%v: %s", err, out)
	}
	if got := read(script); got != "mine" {
		t.Errorf("script after start: %q\n%s", got, out)
	}
	if got := read("mods/MineMenu-1.20.1.jar"); got != "<none>" {
		t.Errorf("deleted mod came back\n%s", out)
	}
	if got := read("config/other.toml"); got != "pack" {
		t.Errorf("untouched config changed: %q", got)
	}
	if got := read(ownerDeleted); got != "mods/MineMenu-1.20.1.jar\n" {
		t.Errorf("deleted list: %q", got)
	}

	// Deleting a file the owner had kept, then saving it again.
	s.noteOwnerDelete(script)
	if _, err := os.Stat(filepath.Join(dir, ownerKeep, script)); err == nil {
		t.Error("kept copy outlived the delete")
	}
	write(script, "again")
	s.keepOwnerEdit(script)
	if got := read(ownerDeleted); strings.Contains(got, script) {
		t.Errorf("saved file still on the deleted list: %q", got)
	}
}
