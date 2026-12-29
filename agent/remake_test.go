package main

import (
	"context"
	"net"
	"net/http"
	"path/filepath"
	"testing"
)

// The panel replaced the container (Paper, now NeoForge) while a start was
// still looking at the old one: the start must not bring the old one back.
func TestRemakeLeavesAReplacedContainer(t *testing.T) {
	sock := filepath.Join(t.TempDir(), "docker.sock")
	ln, err := net.Listen("unix", sock)
	if err != nil {
		t.Fatal(err)
	}
	created := false
	fake := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodDelete && r.URL.Path != "/containers/old-id":
			w.WriteHeader(204) // by name: this would remove the new one
		case r.Method == http.MethodPost && r.URL.Path == "/containers/create":
			created = true
			writeJSON(w, 201, map[string]string{"Id": "new"})
		default:
			writeError(w, 404, "no such container")
		}
	})}
	go fake.Serve(ln)
	defer fake.Close()
	a := &agent{docker: NewDocker(sock)}
	c := &rawContainer{ID: "old-id", Config: map[string]any{"Env": []any{"TYPE=PAPER"}}}
	if err := a.remake(context.Background(), "abc12345", c); err == nil || created {
		t.Fatalf("remake: err=%v created=%v", err, created)
	}
}
