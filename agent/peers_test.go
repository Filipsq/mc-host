package main

import (
	"net"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
)

func TestRouterPassesOtherMachinesServersOn(t *testing.T) {
	// The other machine's router knows the server and says it's asleep; the main one only knows where it is.
	var woke atomic.Int32
	peer := startRouter(t, map[string]*routeTarget{"far.mchost.pl": {ID: "s9", Reason: "sleeping"}}, &woke)
	main := startRouter(t, map[string]*routeTarget{"far.mchost.pl": {Peer: peer}}, &woke)
	status := ping(t, main, "far.mchost.pl")
	if desc, _ := status["description"].(map[string]any); !strings.Contains(desc["text"].(string), "śpi") {
		t.Fatalf("status through the main router = %v", status)
	}
	join(t, main, "far.mchost.pl")
	if woke.Load() != 1 {
		t.Fatal("joining through the main router should wake the server on the other machine")
	}
}

func TestRouterOtherMachineDown(t *testing.T) {
	ln, _ := net.Listen("tcp", "127.0.0.1:0")
	gone := ln.Addr().String()
	ln.Close()
	var woke atomic.Int32
	main := startRouter(t, map[string]*routeTarget{"far.mchost.pl": {Peer: gone}}, &woke)
	if msg := join(t, main, "far.mchost.pl"); !strings.Contains(msg, "niedostępna") {
		t.Fatalf("join message = %s", msg)
	}
}

func TestPutPeerRoutes(t *testing.T) {
	a := &agent{stateDir: t.TempDir()}
	put := func(body string) int {
		rec := httptest.NewRecorder()
		a.putPeerRoutes(rec, httptest.NewRequest(http.MethodPut, "/peer-routes", strings.NewReader(body)))
		return rec.Code
	}
	if code := put(`{"routes":{"Far.MCHost.pl":"10.0.0.3:25565"}}`); code != http.StatusOK {
		t.Fatalf("code = %d", code)
	}
	if code := put(`{"routes":{"bad host":"10.0.0.3:25565"}}`); code != http.StatusBadRequest {
		t.Fatalf("bad host code = %d", code)
	}
	if code := put(`{"routes":{"x.mchost.pl":"no-port"}}`); code != http.StatusBadRequest {
		t.Fatalf("bad address code = %d", code)
	}
	// A rejected list leaves the old one; a restarted agent reads it back.
	b := &agent{stateDir: a.stateDir}
	b.loadPeerRoutes()
	if b.peerRoutes["far.mchost.pl"] != "10.0.0.3:25565" || len(b.peerRoutes) != 1 {
		t.Fatalf("routes after restart = %v", b.peerRoutes)
	}
}

func TestHostAliases(t *testing.T) {
	a := &agent{stateDir: t.TempDir()}
	put := func(body string) int {
		rec := httptest.NewRecorder()
		a.putHostAliases(rec, httptest.NewRequest(http.MethodPut, "/host-aliases", strings.NewReader(body)))
		return rec.Code
	}
	if code := put(`{"aliases":{"Graj.MojSerwer.pl.":"ekipa.mchost.pl"}}`); code != http.StatusOK {
		t.Fatalf("code = %d", code)
	}
	if code := put(`{"aliases":{"bad host":"ekipa.mchost.pl"}}`); code != http.StatusBadRequest {
		t.Fatalf("bad alias code = %d", code)
	}
	// A rejected list leaves the old one; a restarted agent reads it back.
	b := &agent{stateDir: a.stateDir}
	b.loadHostAliases()
	if b.canonicalHost("graj.mojserwer.pl") != "ekipa.mchost.pl" || b.canonicalHost("other.pl") != "other.pl" {
		t.Fatalf("aliases after restart = %v", b.hostAliases)
	}
}

// Our own domain given to one server (mainAddressAction in the panel): both the
// main machine and the server's own get the same list, and players who type
// just the domain reach the server like those who type its address.
func TestOurDomainLeadsToOneServer(t *testing.T) {
	const domain, address = "mchost.pl", "siec.mchost.pl"
	asleep := &routeTarget{ID: "mc", Reason: "sleeping"} // stands in for Minecraft: it answers whichever name it's asked by
	var woke atomic.Int32
	_, port, _ := net.SplitHostPort(startRouter(t, map[string]*routeTarget{domain: asleep, address: asleep}, &woke))

	machine := func(containers ...map[string]any) *agent {
		sock := filepath.Join(t.TempDir(), "docker.sock")
		ln, err := net.Listen("unix", sock)
		if err != nil {
			t.Fatal(err)
		}
		fake := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/containers/json" {
				writeJSON(w, 200, containers)
				return
			}
			writeJSON(w, 200, map[string]any{"State": map[string]any{"Status": "running"}, "Config": map[string]any{"Labels": containers[0]["Labels"]}})
		})}
		go fake.Serve(ln)
		t.Cleanup(func() { fake.Close() })
		a := &agent{docker: NewDocker(sock), stateDir: t.TempDir()}
		a.putHostAliases(httptest.NewRecorder(), httptest.NewRequest(http.MethodPut, "/host-aliases", strings.NewReader(`{"aliases":{"`+domain+`":"`+address+`"}}`)))
		return a
	}
	serve := func(a *agent) string {
		ln, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { ln.Close() })
		go (&router{lookup: a.lookupRoute, wake: a.wake, dial: dialTCP}).serve(ln)
		return ln.Addr().String()
	}
	theirs := serve(machine(map[string]any{"Id": "siec1", "State": "running", "Labels": map[string]string{"mchost.server": "siec1", "mchost.port": port, "mchost.host": address}}))
	main := machine()
	main.peerRoutes = map[string]string{address: theirs}
	addr := serve(main)

	text := func(host string) string { return ping(t, addr, host)["description"].(map[string]any)["text"].(string) }
	for _, host := range []string{domain, address} {
		if got := text(host); !strings.Contains(got, "śpi") {
			t.Fatalf("%s: %s", host, got)
		}
		join(t, addr, host)
	}
	if woke.Load() != 2 {
		t.Fatalf("%d players of 2 reached the server", woke.Load())
	}
	if got := text("www.mchost.pl"); !strings.Contains(got, "Nie ma takiego") {
		t.Fatalf("a name that isn't on the list: %s", got)
	}
}
