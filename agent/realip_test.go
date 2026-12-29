package main

import (
	"bufio"
	"bytes"
	"context"
	"io"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestProxyHeaderRoundTrip(t *testing.T) {
	for _, src := range []*net.TCPAddr{
		{IP: net.IPv4(83, 1, 2, 3), Port: 51234},
		{IP: net.ParseIP("2a01:4f8::7"), Port: 40000},
	} {
		h := proxyHeader(src, &net.TCPAddr{IP: net.IPv4(10, 0, 0, 5), Port: 25565})
		r := bufio.NewReader(io.MultiReader(bytes.NewReader(h), bytes.NewReader(handshakePacket("a.mchost.pl", 2))))
		got, err := readProxyHeader(r)
		if err != nil || got == nil || !got.(*net.TCPAddr).IP.Equal(src.IP) || got.(*net.TCPAddr).Port != src.Port {
			t.Fatalf("%v: got %v, %v", src, got, err)
		}
		if hs, _, err := readHandshake(r); err != nil || hs.Host != "a.mchost.pl" {
			t.Fatalf("handshake after the header: %+v %v", hs, err)
		}
	}
	// No header: nothing is read, the handshake is untouched.
	r := bufio.NewReader(bytes.NewReader(handshakePacket("a.mchost.pl", 2)))
	if got, err := readProxyHeader(r); got != nil || err != nil {
		t.Fatalf("no header: %v %v", got, err)
	}
	if _, _, err := readHandshake(r); err != nil {
		t.Fatal(err)
	}
}

func TestYAMLValue(t *testing.T) {
	text := "_version: 31\nproxies:\n  bungee-cord:\n    online-mode: true\n  proxy-protocol: true\n  velocity:\n    enabled: false\n"
	if v := yamlValue(text, "proxies.proxy-protocol"); v != "true" {
		t.Fatalf("proxy-protocol = %q", v)
	}
	if v := yamlValue(text, "proxies.velocity.enabled"); v != "false" {
		t.Fatalf("velocity.enabled = %q", v)
	}
	if v := yamlValue(text, "proxies.missing"); v != "" {
		t.Fatalf("missing = %q", v)
	}
}

func TestRealIPKeepsAuthMeSessions(t *testing.T) {
	_, a, data := filesAgent(t)
	cfg := filepath.Join(data, "plugins", "AuthMe", "config.yml")
	os.MkdirAll(filepath.Dir(cfg), 0o755)
	on := "settings:\n  sessions:\n    enabled: true\n    timeout: 1440\n  restrictions:\n    maxRegPerIp: 1\n"
	os.WriteFile(cfg, []byte(on), 0o644)
	// Behind the router without real addresses: sessions go off.
	a.noteRealIP(context.Background(), "abc12345")
	a.fixLogin(context.Background(), "abc12345")
	if b, _ := os.ReadFile(cfg); !strings.Contains(string(b), "enabled: false") {
		t.Fatalf("sessions should go off without real addresses: %q", b)
	}
	// With proxy-protocol on, they stay; the per-address limits still go off.
	os.MkdirAll(filepath.Join(data, "config"), 0o755)
	os.WriteFile(filepath.Join(data, paperGlobalPath), []byte("proxies:\n  proxy-protocol: true\n"), 0o644)
	os.WriteFile(cfg, []byte(on), 0o644)
	a.noteRealIP(context.Background(), "abc12345")
	a.fixLogin(context.Background(), "abc12345")
	want := "settings:\n  sessions:\n    enabled: true\n    timeout: 1440\n  restrictions:\n    maxRegPerIp: 0\n"
	if b, _ := os.ReadFile(cfg); string(b) != want {
		t.Fatalf("config = %q", b)
	}
	if !a.hasRealIP("abc12345") {
		t.Fatal("hasRealIP should say yes")
	}
}

func TestRouterSendsRealAddress(t *testing.T) {
	backend, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer backend.Close()
	got := make(chan net.Addr, 1)
	go func() {
		c, err := backend.Accept()
		if err != nil {
			return
		}
		defer c.Close()
		r := bufio.NewReader(c)
		addr, _ := readProxyHeader(r)
		if _, _, err := readHandshake(r); err != nil {
			addr = nil
		}
		got <- addr
	}()
	var woke atomic.Int32
	addr := startRouter(t, map[string]*routeTarget{"live.mchost.pl": {ID: "s3", Running: true, RealIP: true, Addr: backend.Addr().String()}}, &woke)
	conn, err := net.Dial("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	conn.Write(handshakePacket("live.mchost.pl", 2))
	select {
	case a := <-got:
		if a == nil || a.String() != conn.LocalAddr().String() {
			t.Fatalf("server got address %v, want the player's %v", a, conn.LocalAddr())
		}
	case <-time.After(5 * time.Second):
		t.Fatal("no connection at the server")
	}
}

func TestFromMainRouter(t *testing.T) {
	if !fromMainRouter(&net.TCPAddr{IP: net.IPv4(10, 88, 0, 1), Port: 4000}) {
		t.Fatal("10.88.0.1 is the main machine")
	}
	if fromMainRouter(&net.TCPAddr{IP: net.IPv4(83, 1, 2, 3), Port: 4000}) {
		t.Fatal("a player's address is not the main machine")
	}
}
