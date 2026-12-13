package main

import (
	"net"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"sync"
	"testing"
)

func TestForceStop(t *testing.T) {
	sock := filepath.Join(t.TempDir(), "docker.sock")
	ln, err := net.Listen("unix", sock)
	if err != nil {
		t.Fatal(err)
	}
	var mu sync.Mutex
	var calls []string
	running := true
	fake := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		calls = append(calls, r.URL.Path)
		switch r.URL.Path {
		case "/containers/mc-fs123456/kill":
			if !running {
				writeError(w, http.StatusConflict, "container is not running")
				return
			}
			running = false
			w.WriteHeader(http.StatusNoContent)
		default:
			writeError(w, http.StatusNotFound, "no such container")
		}
	})}
	go fake.Serve(ln)
	t.Cleanup(func() { fake.Close() })
	a := &agent{docker: NewDocker(sock), stateDir: t.TempDir()}

	stop := func() int {
		req := httptest.NewRequest(http.MethodPost, "/servers/fs123456/stop?force=1", nil)
		req.SetPathValue("id", "fs123456")
		rec := httptest.NewRecorder()
		a.stop(rec, req)
		return rec.Code
	}
	// A running server is killed, not asked to save, and counts as stopped by its owner.
	if code := stop(); code != http.StatusOK || len(calls) != 1 || calls[0] != "/containers/mc-fs123456/kill" {
		t.Fatalf("code %d, calls %v", code, calls)
	}
	if !a.hasMarker("fs123456", "stopped") {
		t.Fatal("no stopped marker: auto-repair would start it again")
	}
	// Clicking again once it's off is fine.
	if code := stop(); code != http.StatusOK {
		t.Fatalf("second kill: %d", code)
	}
}
