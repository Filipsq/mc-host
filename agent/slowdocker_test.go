package main

import (
	"context"
	"errors"
	"net"
	"net/http"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestRouterSaysUnavailableWhenTheLookupFails(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	rt := &router{lookup: func(context.Context, string) (*routeTarget, error) { return nil, context.DeadlineExceeded }}
	go rt.serve(ln)
	addr := ln.Addr().String()
	if msg := join(t, addr, "ekipa.mchost.pl"); strings.Contains(msg, "Nie ma takiego") || !strings.Contains(msg, "chwilowo") {
		t.Fatalf("join message = %s", msg)
	}
	if text := ping(t, addr, "ekipa.mchost.pl")["description"].(map[string]any)["text"].(string); !strings.Contains(text, "chwilowo") {
		t.Fatalf("status = %s", text)
	}
}

func TestLookupWithDockerStuck(t *testing.T) {
	sock := filepath.Join(t.TempDir(), "docker.sock")
	ln, err := net.Listen("unix", sock)
	if err != nil {
		t.Fatal(err)
	}
	labels := func(id, port, host string) map[string]string {
		return map[string]string{"mchost.server": id, "mchost.port": port, "mchost.host": host, "mchost.autostop": "true"}
	}
	var stuck atomic.Bool
	fake := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if stuck.Load() {
			<-r.Context().Done()
			return
		}
		switch r.URL.Path {
		case "/containers/json":
			writeJSON(w, 200, []map[string]any{
				{"Id": "running1", "State": "running", "Status": "Up 2 hours", "Labels": labels("running1", "30001", "up.mchost.pl")},
				{"Id": "asleep12", "State": "exited", "Status": "Exited (0) 2 hours ago", "Labels": labels("asleep12", "30002", "asleep.mchost.pl")},
				{"Id": "renamed1", "State": "exited", "Status": "Exited (0) 2 hours ago", "Labels": labels("renamed1", "30003", "old.mchost.pl")},
				{"Id": "deleted1", "State": "exited", "Status": "Exited (0) 2 hours ago", "Labels": labels("deleted1", "30004", "gone.mchost.pl")},
			})
		case "/containers/mc-running1/json":
			writeJSON(w, 200, map[string]any{"State": map[string]any{"Status": "running"}, "Config": map[string]any{"Labels": labels("running1", "30001", "up.mchost.pl")},
				"NetworkSettings": map[string]any{"Networks": map[string]any{"bridge": map[string]any{"IPAddress": "172.17.0.5"}}}})
		case "/containers/mc-renamed1/json":
			writeJSON(w, 200, map[string]any{"State": map[string]any{"Status": "exited"}, "Config": map[string]any{"Labels": labels("renamed1", "30003", "new.mchost.pl")}})
		default:
			writeError(w, 404, "no such container")
		}
	})}
	go fake.Serve(ln)
	t.Cleanup(func() { fake.Close() })
	old := lookupInspectMax
	lookupInspectMax = 100 * time.Millisecond
	t.Cleanup(func() { lookupInspectMax = old })
	a := &agent{docker: NewDocker(sock), stateDir: t.TempDir()}
	lookup := func(host string) (*routeTarget, error) {
		ctx, cancel := context.WithTimeout(context.Background(), time.Second)
		defer cancel()
		return a.lookupByHost(ctx, host)
	}

	if got, err := lookup("up.mchost.pl"); err != nil || got == nil || got.Addr != "172.17.0.5:25565" {
		t.Fatalf("Docker well: %+v, %v", got, err)
	}
	for _, host := range []string{"old.mchost.pl", "gone.mchost.pl"} { // on the last list, not there any more
		if got, err := lookup(host); got != nil || (err != nil && !errors.Is(err, errNotFound)) {
			t.Fatalf("%s: %+v, %v", host, got, err)
		}
	}

	stuck.Store(true)
	a.forgetServerList() // a server was just started or stopped
	if got, err := lookup("up.mchost.pl"); err != nil || got == nil || !got.Running || got.Addr != "127.0.0.1:30001" {
		t.Fatalf("Docker stuck, running: %+v, %v", got, err)
	}
	if got, err := lookup("asleep.mchost.pl"); err != nil || got == nil || got.Running || got.Reason != "sleeping" {
		t.Fatalf("Docker stuck, asleep: %+v, %v", got, err)
	}
	if got, err := lookup("nobody.mchost.pl"); err == nil {
		t.Fatalf("Docker stuck, not on the list: %+v, want an error and not \"no such server\"", got)
	}
}
