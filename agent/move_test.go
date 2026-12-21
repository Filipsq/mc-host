package main

import (
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

func TestImportNeedsSizeAndNoServerHere(t *testing.T) {
	h, a, _ := filesAgent(t)
	a.backupDir = t.TempDir()
	// Streamed without a size, it can't check the disk has room.
	req := strings.NewReader("x")
	rec := call(t, h, http.MethodPut, "/servers/abc12345/import", struct{ *strings.Reader }{req})
	if rec.Code != http.StatusInsufficientStorage {
		t.Fatalf("import without a size: %d %s", rec.Code, rec.Body)
	}
	// Exporting a server this machine has neither a container nor files of.
	if rec := call(t, h, http.MethodGet, "/servers/zzz12345/export", nil); rec.Code != http.StatusNotFound {
		t.Fatalf("export of a missing server: %d %s", rec.Code, rec.Body)
	}
}

func TestBackupUpload(t *testing.T) {
	h, a, _ := filesAgent(t)
	a.backupDir = t.TempDir()
	rec := call(t, h, http.MethodPut, "/servers/abc12345/backups/20261019-120000.tar.gz", strings.NewReader("backup"))
	if rec.Code != http.StatusCreated {
		t.Fatalf("upload: %d %s", rec.Code, rec.Body)
	}
	got, err := os.ReadFile(filepath.Join(a.backupDir, "abc12345", "20261019-120000.tar.gz"))
	if err != nil || string(got) != "backup" {
		t.Fatalf("saved %q, %v", got, err)
	}
	if rec := call(t, h, http.MethodPut, "/servers/abc12345/backups/..%2Fx.tar.gz", strings.NewReader("x")); rec.Code != http.StatusBadRequest {
		t.Fatalf("bad name: %d", rec.Code)
	}
}

func TestImportKeepsOldFilesHere(t *testing.T) {
	h, a, data := filesAgent(t)
	a.backupDir = t.TempDir()
	// A world a move failed to bring away is never overwritten.
	if err := os.MkdirAll(filepath.Join(data, "world"), 0o755); err != nil {
		t.Fatal(err)
	}
	rec := call(t, h, http.MethodPut, "/servers/abc12345/import", strings.NewReader("x"))
	if rec.Code != http.StatusConflict {
		t.Fatalf("import over old files: %d %s", rec.Code, rec.Body)
	}
	if _, err := os.Stat(filepath.Join(data, "world")); err != nil {
		t.Fatalf("old world gone: %v", err)
	}
}

func TestExportWithoutContainerTakesTheVolume(t *testing.T) {
	tmp := t.TempDir()
	sock := filepath.Join(tmp, "docker.sock")
	ln, err := net.Listen("unix", sock)
	if err != nil {
		t.Fatal(err)
	}
	var mu sync.Mutex
	var seen []string
	fake := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		seen = append(seen, r.Method+" "+r.URL.Path)
		mu.Unlock()
		switch {
		case strings.HasSuffix(r.URL.Path, "/containers/mc-abc12345/json"):
			writeError(w, 404, "no such container")
		case strings.HasSuffix(r.URL.Path, "/volumes/mc-abc12345"):
			writeJSON(w, 200, map[string]string{"Mountpoint": tmp})
		default:
			writeError(w, 500, "boom")
		}
	})}
	go fake.Serve(ln)
	t.Cleanup(func() { fake.Close() })
	a := &agent{docker: NewDocker(sock), token: "t", backupDir: t.TempDir(), stateDir: t.TempDir()}
	rec := call(t, a.routes(), http.MethodGet, "/servers/abc12345/export", nil)
	// It went on to pack the volume (which the fake Docker then fails), not "not found".
	if rec.Code == http.StatusNotFound {
		t.Fatalf("export without a container: %d %s", rec.Code, rec.Body)
	}
	mu.Lock()
	defer mu.Unlock()
	for _, s := range seen {
		if strings.Contains(s, "/stop") {
			t.Fatalf("stopped a container that isn't there: %v", seen)
		}
	}
	if !strings.Contains(strings.Join(seen, "\n"), "/volumes/mc-abc12345") {
		t.Fatalf("never looked at the volume: %v", seen)
	}
}

func TestBackupDelete(t *testing.T) {
	h, a, _ := filesAgent(t)
	a.backupDir = t.TempDir()
	os.MkdirAll(a.backupPath("abc12345"), 0o755)
	os.WriteFile(a.backupPath("abc12345", "20261019-120000.tar.gz"), []byte("x"), 0o644)

	unlock := a.lockServer("abc12345")
	rec := call(t, h, http.MethodDelete, "/servers/abc12345/backups/20261019-120000.tar.gz", nil)
	unlock()
	if rec.Code != http.StatusConflict {
		t.Fatalf("delete during a backup: %d %s", rec.Code, rec.Body)
	}
	if rec := call(t, h, http.MethodDelete, "/servers/abc12345/backups/20261019-120000.tar.gz", nil); rec.Code != http.StatusOK {
		t.Fatalf("delete: %d %s", rec.Code, rec.Body)
	}
	if _, err := os.Stat(a.backupPath("abc12345", "20261019-120000.tar.gz")); !os.IsNotExist(err) {
		t.Fatalf("still there: %v", err)
	}
	if rec := call(t, h, http.MethodDelete, "/servers/abc12345/backups/20261019-120000.tar.gz", nil); rec.Code != http.StatusNotFound {
		t.Fatalf("delete again: %d", rec.Code)
	}
	if rec := call(t, h, http.MethodDelete, "/servers/abc12345/backups/notes.txt", nil); rec.Code != http.StatusBadRequest {
		t.Fatalf("bad name: %d", rec.Code)
	}
}

func TestFilesUsageOfFolder(t *testing.T) {
	h, _, data := filesAgent(t)
	os.MkdirAll(filepath.Join(data, "world", "region"), 0o755)
	os.WriteFile(filepath.Join(data, "world", "region", "r.0.0.mca"), make([]byte, 3000), 0o644)
	os.WriteFile(filepath.Join(data, "world", "level.dat"), make([]byte, 10), 0o644)
	rec := call(t, h, http.MethodGet, "/servers/abc12345/usage?path=world", nil)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `{"name":"region","type":"dir","size":3000}`) || !strings.Contains(rec.Body.String(), `"total":3010`) {
		t.Fatalf("usage of world: %d %s", rec.Code, rec.Body)
	}
	if rec := call(t, h, http.MethodGet, "/servers/abc12345/usage?path=world/level.dat", nil); rec.Code == http.StatusOK {
		t.Fatalf("usage of a file: %d", rec.Code)
	}
}
