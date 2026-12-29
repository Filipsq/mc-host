package main

import (
	"bufio"
	"context"
	"errors"
	"io"
	"log"
	"net"
	"regexp"
	"time"
)

// The router owns the public Java port (25565). It reads the hostname from
// each player's handshake, finds the server with that address, and either
// proxies the connection to it or, if the server is asleep, answers on its
// behalf and wakes it up when someone tries to join.

var validHost = regexp.MustCompile(`^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$`)

type routeTarget struct {
	ID      string
	Addr    string // where Minecraft listens, e.g. 172.17.0.5:25565
	Running bool
	Reason  string // why it isn't running: sleeping, stopped, crashed, disk
	Peer    string // set instead when the server is on another machine: that machine's router
	Queued  bool   // not running yet, but a start is waiting for its turn or under way
	RealIP  bool   // running and reads players' real addresses from a PROXY header (realip.go)
}

type router struct {
	lookup func(ctx context.Context, host string) (*routeTarget, error)
	wake   func(ctx context.Context, id string) error
	dial   func(addr string) (net.Conn, error)
	// progress tells which start step (0-4) a starting server is on, for the
	// server list; nil shows a plain "starting".
	progress func(ctx context.Context, id string) int
	// peerHeader passes each player's real address on to other machines'
	// routers in a PROXY header (realip.go, PEER_REAL_IP).
	peerHeader bool
}

// Shown to players in the server list and when they're turned away.
// Polish first (our main audience), English second.
const (
	msgSleeping    = "§eSerwer śpi – dołącz, aby go obudzić\n§7Server is asleep – join to wake it up"
	msgWaking      = "Serwer się uruchamia. Dołącz ponownie za około minutę.\nThe server is starting. Join again in about a minute."
	msgFull        = "Wszystkie miejsca na darmowe serwery są teraz zajęte. Spróbuj ponownie za kilka minut.\nAll free server slots are taken right now. Try again in a few minutes."
	msgStarting    = "§eSerwer się uruchamia...\n§7Server is starting..."
	msgOffline     = "§cSerwer jest wyłączony\n§7Server is offline"
	msgOfflineKick = "Serwer jest wyłączony przez właściciela.\nThe server has been turned off by its owner."
	msgCrashedKick = "Serwer nie działa. Właściciel może go uruchomić w panelu.\nThe server is down. Its owner can start it from the panel."
	msgDiskKick    = "Serwer zajmuje za dużo miejsca. Właściciel musi usunąć pliki w panelu.\nThe server uses too much disk space. Its owner has to delete files in the panel."
	msgUnknown     = "§cNie ma takiego serwera\n§7No server at this address"
	msgPeerDown    = "§cSerwer jest chwilowo niedostępny\n§7The server is unavailable right now"
	msgNoRealIP    = "Ten serwer czeka na aktualizację naszego routera. Spróbuj ponownie za kilka minut.\nThis server is waiting for our router to be updated. Try again in a few minutes."
	msgPeerKick    = "Maszyna z tym serwerem jest chwilowo niedostępna. Spróbuj ponownie za kilka minut.\nThe machine this server runs on is unavailable right now. Try again in a few minutes."
)

func (rt *router) serve(ln net.Listener) error {
	for {
		conn, err := ln.Accept()
		if err != nil {
			return err
		}
		go rt.handle(conn)
	}
}

func (rt *router) handle(conn net.Conn) {
	defer conn.Close()
	_ = conn.SetReadDeadline(time.Now().Add(10 * time.Second))
	r := bufio.NewReader(conn)
	// The player's address. Players for this machine's servers that came
	// through the main machine's router have it only if that router sent it.
	client, known := conn.RemoteAddr(), true
	if fromMainRouter(client) {
		addr, err := readProxyHeader(r)
		if err != nil {
			log.Printf("router: %s: %v", conn.RemoteAddr(), err)
			return
		}
		if addr != nil {
			client = addr
		} else {
			known = false
		}
	}
	hs, raw, err := readHandshake(r)
	if err != nil {
		if !errors.Is(err, io.EOF) && !errors.Is(err, errLegacyPing) {
			log.Printf("router: %s: %v", conn.RemoteAddr(), err)
		}
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	host := normalizeHost(hs.Host)
	target, err := rt.lookup(ctx, host)
	if err != nil {
		// Not msgUnknown: that made an owner think their server was deleted.
		log.Printf("router: lookup %q: %v", host, err)
		rt.answer(conn, r, hs, "Offline", msgPeerDown, msgPeerKick)
		return
	}
	if target == nil {
		rt.answer(conn, r, hs, "", msgUnknown, msgUnknown)
		return
	}

	switch {
	case target.Peer != "":
		// On another machine: hand the connection over as is; its router does the rest.
		peer, err := rt.dial(target.Peer)
		if err != nil {
			log.Printf("router: peer %s for %q: %v", target.Peer, host, err)
			rt.answer(conn, r, hs, "Offline", msgPeerDown, msgPeerKick)
			return
		}
		defer peer.Close()
		_ = conn.SetReadDeadline(time.Time{})
		if rt.peerHeader && known {
			raw = append(proxyHeader(client, conn.LocalAddr()), raw...)
		}
		if _, err := peer.Write(raw); err != nil {
			return
		}
		pipe(conn, r, peer)
	case target.Running:
		if target.RealIP && !known {
			// Without a header the server would see every player at the main
			// machine's address, and AuthMe's sessions would let anyone in.
			log.Printf("router: %q wants real addresses, but the main router sent none (PEER_REAL_IP)", host)
			rt.answer(conn, r, hs, "Offline", msgOffline, msgNoRealIP)
			return
		}
		backend, err := rt.dial(target.Addr)
		if err != nil {
			// The container is up but Minecraft isn't listening yet.
			rt.answer(conn, r, hs, "Starting", rt.startingMOTD(ctx, hs, target.ID, false), msgWaking)
			return
		}
		defer backend.Close()
		_ = conn.SetReadDeadline(time.Time{})
		if target.RealIP {
			raw = append(proxyHeader(client, conn.LocalAddr()), raw...)
		}
		if _, err := backend.Write(raw); err != nil {
			return
		}
		pipe(conn, r, backend)
	case target.Queued:
		// Woken (or started in the panel) and waiting for its turn: a join changes nothing.
		rt.answer(conn, r, hs, "Starting", rt.startingMOTD(ctx, hs, target.ID, true), msgWaking)
	case target.Reason == "sleeping":
		if hs.NextState != 1 {
			kick := msgWaking
			switch err := rt.wake(ctx, target.ID); {
			case errors.Is(err, errFull):
				log.Printf("router: no room to wake %s", target.ID)
				kick = msgFull
			case err != nil:
				log.Printf("router: wake %s: %v", target.ID, err)
			default:
				log.Printf("router: woke %s for %s", target.ID, conn.RemoteAddr())
			}
			rt.answer(conn, r, hs, "", "", kick)
			return
		}
		rt.answer(conn, r, hs, "Sleeping", msgSleeping, "")
	case target.Reason == "crashed":
		rt.answer(conn, r, hs, "Offline", msgOffline, msgCrashedKick)
	case target.Reason == "disk":
		rt.answer(conn, r, hs, "Offline", msgOffline, msgDiskKick)
	default:
		rt.answer(conn, r, hs, "Offline", msgOffline, msgOfflineKick)
	}
}

// startingMOTD is the server-list text for a starting server: which start
// step it is on when that is known. Only pings need it, so joins skip the log.
func (rt *router) startingMOTD(ctx context.Context, hs handshake, id string, queued bool) string {
	if hs.NextState != 1 || rt.progress == nil {
		return msgStarting
	}
	if queued {
		return startProgressMOTD(0, true)
	}
	return startProgressMOTD(rt.progress(ctx, id), false)
}

// answer replies as the server would: a server-list status for pings, or a
// disconnect screen for players trying to join.
func (rt *router) answer(conn net.Conn, r *bufio.Reader, hs handshake, label, motd, kick string) {
	_ = conn.SetDeadline(time.Now().Add(10 * time.Second))
	if hs.NextState == 1 {
		if _, _, err := readPacket(r); err != nil { // status request
			return
		}
		if err := writePacket(conn, 0x00, appendString(nil, statusJSON(hs.Protocol, label, motd))); err != nil {
			return
		}
		body, _, err := readPacket(r) // ping: id 0x01 + 8-byte payload, echoed back as pong
		if err != nil || len(body) < 9 {
			return
		}
		_ = writePacket(conn, 0x01, body[1:9])
		return
	}
	_, _, _ = readPacket(r) // login start; we only need to reply
	_ = writePacket(conn, 0x00, appendString(nil, chatJSON(kick)))
}

func pipe(client net.Conn, clientReader io.Reader, backend net.Conn) {
	done := make(chan struct{}, 2)
	go func() {
		_, _ = io.Copy(backend, clientReader) // includes anything already buffered
		if tcp, ok := backend.(*net.TCPConn); ok {
			_ = tcp.CloseWrite()
		}
		done <- struct{}{}
	}()
	go func() {
		_, _ = io.Copy(client, backend)
		if tcp, ok := client.(*net.TCPConn); ok {
			_ = tcp.CloseWrite()
		}
		done <- struct{}{}
	}()
	<-done
	<-done
}

// lookupInspectMax is how long a player's connection waits for Docker to
// describe the server before the agent goes by the list it already has.
var lookupInspectMax = 2 * time.Second

// lookupByHost finds the Java server whose address label matches host.
//
// It has to answer on a machine whose Docker takes ages: on n4 (2026-12-28)
// every start and stop made the next players wait for a whole new list, for
// longer than their connection's 10 s, and they were told there's no such
// server. So a server on the last list, however old, is looked up at once, and
// only an address that isn't there waits for a new one.
func (a *agent) lookupByHost(ctx context.Context, host string) (*routeTarget, error) {
	if !validHost.MatchString(host) {
		return nil, nil
	}
	if c := serverAt(a.lastServers(), host); c != nil {
		t, err := a.routeTo(ctx, c, host)
		if !errors.Is(err, errNotFound) {
			return t, err
		}
		// Deleted, moved or renamed since: the new list knows.
		a.forgetServerList()
	}
	list, err := a.listServers(ctx)
	if err != nil {
		return nil, err
	}
	c := serverAt(list, host)
	if c == nil {
		return nil, nil
	}
	return a.routeTo(ctx, c, host)
}

func serverAt(list []containerSummary, host string) *containerSummary {
	for i := range list {
		if list[i].Labels["mchost.host"] == host {
			return &list[i]
		}
	}
	return nil
}

// routeTo is where a server's players go now; errNotFound when it's gone or
// no longer has this address.
func (a *agent) routeTo(ctx context.Context, c *containerSummary, host string) (*routeTarget, error) {
	id := c.Labels["mchost.server"]
	inspectCtx, cancel := context.WithTimeout(ctx, lookupInspectMax)
	info, err := a.docker.InspectContainer(inspectCtx, containerName(id))
	cancel()
	switch {
	case errors.Is(err, errNotFound):
		return nil, err
	case err != nil:
		log.Printf("router: %s: Docker is slow (%v), going by the last list", id, err)
		info = c.info()
	case info.Config.Labels["mchost.host"] != host:
		return nil, errNotFound
	}
	t := &routeTarget{ID: id, Running: info.State.Status == "running"}
	// Dial the container directly rather than its published port: Docker's
	// port proxy accepts connections even before Minecraft is listening,
	// which would hide the "starting" state from players. Going by the list
	// it's the port: an address on it may be another server's by now.
	if ip := info.IP(); ip != "" {
		t.Addr = net.JoinHostPort(ip, "25565")
	} else {
		t.Addr = net.JoinHostPort("127.0.0.1", c.Labels["mchost.port"])
	}
	if t.Running {
		t.RealIP = a.hasRealIP(id)
	} else {
		t.Reason = a.stopReason(id, info)
		t.Queued = a.starts.busy(id)
	}
	return t, nil
}

func dialTCP(addr string) (net.Conn, error) {
	return net.DialTimeout("tcp", addr, 3*time.Second)
}
