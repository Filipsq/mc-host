package main

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestTrash(t *testing.T) {
	h, a, data := filesAgent(t)
	list := func() (out struct{ Entries []trashEntry }) {
		t.Helper()
		if err := json.Unmarshal(call(t, h, "GET", "/servers/abc12345/trash", nil).Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	read := func(p string) string {
		b, _ := os.ReadFile(filepath.Join(data, filepath.FromSlash(p)))
		return string(b)
	}
	writeFiles(t, data, map[string]string{"plugins/Ess/config.yml": "homes: 3", "world/level.dat": "map", "notes.txt": "x"})

	if rec := call(t, h, "DELETE", "/servers/abc12345/files?trash=1&path="+q("plugins/Ess"), nil); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"trashed":true`) {
		t.Fatalf("to the trash: %d %s", rec.Code, rec.Body)
	}
	if read("plugins/Ess/config.yml") != "" {
		t.Fatal("folder still there")
	}
	got := list().Entries
	if len(got) != 1 || got[0].Path != "plugins/Ess" || got[0].Type != "dir" {
		t.Fatalf("trash: %+v", got)
	}
	if rec := call(t, h, "GET", "/servers/abc12345/files", nil); strings.Contains(rec.Body.String(), trashDir) {
		t.Error("the trash shows among the files")
	}
	if rec := call(t, h, "GET", "/servers/abc12345/files/search?q=config", nil); strings.Contains(rec.Body.String(), trashDir) {
		t.Error("search looks in the trash")
	}

	// Never over something made there since; back once that's gone, with its parent folder.
	writeFiles(t, data, map[string]string{"plugins/Ess/config.yml": "new"})
	back := "/servers/abc12345/trash/" + got[0].ID + "/restore"
	if rec := call(t, h, "POST", back, nil); rec.Code != 409 || read("plugins/Ess/config.yml") != "new" {
		t.Fatalf("restore over a folder: %d", rec.Code)
	}
	os.RemoveAll(filepath.Join(data, "plugins"))
	if rec := call(t, h, "POST", back, nil); rec.Code != 200 || read("plugins/Ess/config.yml") != "homes: 3" {
		t.Fatalf("restore: %d %s", rec.Code, rec.Body)
	}
	if len(list().Entries) != 0 {
		t.Error("restored thing still in the trash")
	}
	if rec := call(t, h, "POST", "/servers/abc12345/trash/"+q("../../world")+"/restore", nil); rec.Code == 200 {
		t.Error("restored a made-up entry")
	}

	// A path the game changed can't put a file outside the server.
	call(t, h, "DELETE", "/servers/abc12345/files?trash=1&path=notes.txt", nil)
	id := list().Entries[0].ID
	os.WriteFile(filepath.Join(data, trashDir, id, "path"), []byte("../../../out.txt"), 0o644)
	call(t, h, "POST", "/servers/abc12345/trash/"+id+"/restore", nil)
	if read("out.txt") != "x" {
		t.Error("restore should stay in the server's files")
	}

	// Without ?trash=1 it's gone for good, and emptying clears the rest.
	call(t, h, "DELETE", "/servers/abc12345/files?path=out.txt", nil)
	if len(list().Entries) != 0 {
		t.Error("a plain delete went to the trash")
	}
	call(t, h, "DELETE", "/servers/abc12345/files?trash=1&path=world", nil)
	if rec := call(t, h, "DELETE", "/servers/abc12345/trash", nil); rec.Code != 200 || len(list().Entries) != 0 {
		t.Fatalf("empty: %d", rec.Code)
	}

	// Gone by itself after trashKeep.
	writeFiles(t, data, map[string]string{"old.txt": "o", "young.txt": "y"})
	s, err := a.openFiles(t.Context(), "abc12345")
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	now := time.Now()
	if s.trash("old.txt", now.Add(-trashKeep-time.Hour)) != nil || s.trash("young.txt", now.Add(-time.Hour)) != nil {
		t.Fatal("trash")
	}
	s.purgeTrash(now)
	if got := list().Entries; len(got) != 1 || got[0].Path != "young.txt" {
		t.Fatalf("after a purge: %+v", got)
	}
}

// The script that packs a backup, run for real on a folder standing in for /data.
func TestBackupLeavesOutTrash(t *testing.T) {
	shells := [][]string{{"sh"}}
	if box, err := exec.LookPath("busybox"); err == nil {
		shells = append(shells, []string{box, "sh"}) // what the helper container has
	}
	pack := func(shell []string, data string) string {
		t.Helper()
		out := filepath.Join(t.TempDir(), "b.tar.gz")
		script := strings.Replace(backupScript, "cd /data", "cd '"+data+"'", 1)
		if b, err := exec.Command(shell[0], append(shell[1:], "-c", script, "sh", out)...).CombinedOutput(); err != nil {
			t.Fatalf("%v: %v %s", shell, err, b)
		}
		list, err := exec.Command("tar", "-tzf", out).Output()
		if err != nil {
			t.Fatal(err)
		}
		lines := strings.Fields(string(list))
		slices.Sort(lines)
		return strings.Join(lines, " ")
	}
	for _, shell := range shells {
		data := t.TempDir()
		writeFiles(t, data, map[string]string{"world/level.dat": "w", ".hidden": "h", "-dash.txt": "d"})
		want := "./ ./-dash.txt ./.hidden ./world/ ./world/level.dat"
		if got := pack(shell, data); got != want {
			t.Errorf("%v without a trash: %q", shell, got)
		}
		writeFiles(t, data, map[string]string{trashDir + "/1/item": "x"})
		if got := "./ " + pack(shell, data); got != want {
			t.Errorf("%v with a trash: %q", shell, got)
		}
	}
}

func TestTrashMakesRoom(t *testing.T) {
	_, a, data := filesAgent(t)
	a.stateDir = t.TempDir()
	if err := a.setDiskLimits(map[string]int64{"abc12345": 3}, true); err != nil {
		t.Fatal(err)
	}
	mb := strings.Repeat("x", 1<<20)
	writeFiles(t, data, map[string]string{"a": mb, "b": mb})
	s, err := a.openFiles(t.Context(), "abc12345")
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if err := s.trash("b", time.Now()); err != nil {
		t.Fatal(err)
	}
	room, err := a.quotaRoom(t.Context(), s, "")
	if err != nil || room < 2<<20-64<<10 {
		t.Fatalf("room %d with 1 MB of files and 1 MB of trash under a 3 MB limit (%v)", room, err)
	}
	if len(s.trashIDs()) != 1 {
		t.Fatal("trash emptied though everything fits")
	}
	writeFiles(t, data, map[string]string{"c": mb, "d": strings.Repeat("x", 900<<10)})
	used, err := a.measureDisk(t.Context(), "abc12345")
	if err != nil || used > 3<<20 || len(s.trashIDs()) != 0 {
		t.Fatalf("over the limit: used %d, trash %v (%v)", used, s.trashIDs(), err)
	}
}

func TestKeptBackup(t *testing.T) {
	gb := int64(1) << 30
	names := func(list []backupInfo) string {
		out := ""
		for _, b := range list {
			out += b.Name
		}
		return out
	}
	list := []backupInfo{{Name: "a", Size: 2 * gb}, {Name: "b", Size: 2 * gb}, {Name: "c", Size: 2 * gb}, {Name: "d", Size: 2 * gb, Kept: true}}
	for _, c := range []struct {
		keep    int
		budget  int64
		protect bool
		drop    string
	}{
		{3, 0, true, "c"},
		{2, 0, true, "bc"},
		{1, 0, true, "bc"}, // making room on a plan with two places
		{1, 0, false, "bcd"},
		{0, 0, false, "abcd"},
		{14, 6 * gb, true, "c"},
		{14, 1 * gb, true, "bc"}, // the newest and the protected one stay over the budget
		{14, 0, true, ""},
	} {
		if got := names(backupsToDrop(list, c.keep, c.budget, c.protect)); got != c.drop {
			t.Errorf("keep %d budget %d GB protect %v: drops %q, want %q", c.keep, c.budget/gb, c.protect, got, c.drop)
		}
	}

	h, a, _ := filesAgent(t)
	a.backupDir = t.TempDir()
	os.MkdirAll(a.backupPath("abc12345"), 0o755)
	first, second := "20261201-100000.tar.gz", "20261202-100000.tar.gz"
	for _, n := range []string{first, second} {
		os.WriteFile(a.backupPath("abc12345", n), []byte("b"), 0o644)
	}
	url := "/servers/abc12345/backups/"
	if rec := call(t, h, "PUT", url+"20261203-100000.tar.gz/keep", nil); rec.Code != 404 {
		t.Fatalf("protect a missing backup: %d", rec.Code)
	}
	if rec := call(t, h, "PUT", url+first+"/keep", nil); rec.Code != 200 || a.keptBackup("abc12345") != first {
		t.Fatalf("protect: %d", rec.Code)
	}
	if l, _ := a.listBackups("abc12345"); len(l) != 2 || l[0].Kept || !l[1].Kept {
		t.Fatalf("list: %+v", l)
	}
	call(t, h, "DELETE", url+second+"/keep", nil) // not the protected one
	if a.keptBackup("abc12345") != first {
		t.Error("protection taken off the wrong backup")
	}
	call(t, h, "DELETE", url+first, nil)
	if a.keptBackup("abc12345") != "" {
		t.Error("a deleted backup is still protected")
	}
}
