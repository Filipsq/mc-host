package main

import (
	"context"
	"net"
	"strings"
	"sync/atomic"
	"testing"
)

func TestStartStep(t *testing.T) {
	log := []string{
		"[init] Running as uid=1000 gid=1000 with /data as 'drwxr-xr-x'",
		"[mc-image-helper] Downloading Paper 1.21.4",
		"[12:00:01 INFO]: Starting minecraft server version 1.21.4",
		"[12:00:03 INFO]: [EssentialsX] Loading EssentialsX v2.21.0",
	}
	if got := startStep(log); got != 2 {
		t.Fatalf("step = %d, want 2 (plugins)", got)
	}
	// Moves only forward: a download line after plugins started doesn't go back.
	if got := startStep(append(log, "Downloading something late")); got != 2 {
		t.Fatalf("step = %d, want 2", got)
	}
	// A new run of the container starts over.
	again := append(append([]string{}, log...), "[12:00:30 INFO]: Done (25.1s)! For help, type \"help\"", "[init] Changing uid to 1000")
	if got := startStep(again); got != 0 {
		t.Fatalf("step after a new run = %d, want 0", got)
	}
	if got := startStep(nil); got != 0 {
		t.Fatalf("empty log step = %d, want 0", got)
	}
}

func TestStartProgressMOTD(t *testing.T) {
	if got := startProgressMOTD(2, false); !strings.Contains(got, "krok 3/5 (60%)") || !strings.Contains(got, "Ładowanie pluginów") {
		t.Fatalf("motd = %q", got)
	}
	if got := startProgressMOTD(0, true); !strings.Contains(got, "kolejce") {
		t.Fatalf("queued motd = %q", got)
	}
}

func TestRouterShowsStartProgress(t *testing.T) {
	ln, _ := net.Listen("tcp", "127.0.0.1:0")
	closed := ln.Addr().String()
	ln.Close()
	srv, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { srv.Close() })
	var woke atomic.Int32
	targets := map[string]*routeTarget{
		"boot.mchost.pl":  {ID: "s4", Running: true, Addr: closed},
		"queue.mchost.pl": {ID: "s5", Reason: "sleeping", Queued: true},
	}
	rt := &router{
		lookup:   func(_ context.Context, host string) (*routeTarget, error) { return targets[host], nil },
		wake:     func(context.Context, string) error { woke.Add(1); return nil },
		dial:     dialTCP,
		progress: func(context.Context, string) int { return 3 },
	}
	go rt.serve(srv)
	addr := srv.Addr().String()

	desc := ping(t, addr, "boot.mchost.pl")["description"].(map[string]any)["text"].(string)
	if !strings.Contains(desc, "krok 4/5 (80%)") {
		t.Fatalf("starting server description = %q", desc)
	}
	desc = ping(t, addr, "queue.mchost.pl")["description"].(map[string]any)["text"].(string)
	if !strings.Contains(desc, "kolejce") {
		t.Fatalf("queued server description = %q", desc)
	}
	if msg := join(t, addr, "queue.mchost.pl"); !strings.Contains(msg, "uruchamia") {
		t.Fatalf("join message = %s", msg)
	}
	if woke.Load() != 0 {
		t.Fatal("a server already starting needs no second wake")
	}
}
