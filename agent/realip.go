package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"io"
	"log"
	"net"
	"time"
)

// Real player addresses. Java players reach a server through our router, so
// to the server they all come from the router's address. A Paper server whose
// owner turned on proxies.proxy-protocol in config/paper-global.yml gets each
// player's real address instead: the router opens every connection to it with
// a PROXY protocol v2 header (what Paper reads with that setting on). Then
// AuthMe's sessions are safe again (login.go): a session lets a player back in
// without a password only from the computer they logged in from.
//
// With more than one game machine, players for a server on another machine
// come through the main machine's router (peers.go). With PEER_REAL_IP=on the
// main router opens the connection to the other machine's router with the same
// header, and that router takes the address from it, only from the main
// machine's tunnel address. Every machine must run this version first: an
// older router can't read the header.

const paperGlobalPath = "config/paper-global.yml"

// mainTunnelIP is the main machine's address in the tunnel between our
// machines (deploy/add-node.sh); the only place a header is believed from.
var mainTunnelIP = net.IPv4(10, 88, 0, 1)

// proxySignature starts every PROXY protocol v2 header.
var proxySignature = []byte("\r\n\r\n\x00\r\nQUIT\n")

// noteRealIP reads, just before a server starts, whether it takes PROXY
// protocol headers, so the router sends them from its first player on.
func (a *agent) noteRealIP(ctx context.Context, id string) {
	a.realIP.Store(id, a.readRealIP(ctx, id))
}

// hasRealIP says whether the server reads PROXY protocol headers. It reads
// the server's settings the first time it's asked after the agent started;
// noteRealIP refreshes it on every start.
func (a *agent) hasRealIP(id string) bool {
	if v, ok := a.realIP.Load(id); ok {
		return v.(bool)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	on := a.readRealIP(ctx, id)
	if ctx.Err() == nil { // Docker didn't answer in time: ask again for the next player
		a.realIP.Store(id, on)
	}
	return on
}

func (a *agent) readRealIP(ctx context.Context, id string) bool {
	if a.volumesDir == "" || a.docker == nil {
		return false
	}
	s, err := a.openFiles(ctx, id)
	if err != nil {
		return false
	}
	defer s.Close()
	f, err := s.root.Open(paperGlobalPath)
	if err != nil {
		return false
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, 1<<20))
	if err != nil {
		return false
	}
	on := yamlValue(string(b), "proxies.proxy-protocol") == "true"
	if on {
		log.Printf("real ip %s: players' real addresses go to the server (proxy-protocol)", id)
	}
	return on
}

// proxyHeader is a PROXY protocol v2 header saying the connection comes from
// src and was made to dst.
func proxyHeader(src, dst net.Addr) []byte {
	sip, sport := tcpAddr(src)
	dip, dport := tcpAddr(dst)
	var fam byte
	var addrs []byte
	if s4, d4 := sip.To4(), dip.To4(); s4 != nil {
		if d4 == nil {
			d4 = net.IPv4zero.To4()
		}
		fam = 0x11 // TCP over IPv4
		addrs = append(append(addrs, s4...), d4...)
	} else {
		fam = 0x21 // TCP over IPv6
		d16 := dip.To16()
		if d16 == nil {
			d16 = net.IPv6zero
		}
		addrs = append(append(addrs, sip.To16()...), d16...)
	}
	addrs = binary.BigEndian.AppendUint16(addrs, sport)
	addrs = binary.BigEndian.AppendUint16(addrs, dport)
	h := append([]byte{}, proxySignature...)
	h = append(h, 0x21, fam) // version 2, PROXY command
	h = binary.BigEndian.AppendUint16(h, uint16(len(addrs)))
	return append(h, addrs...)
}

func tcpAddr(a net.Addr) (net.IP, uint16) {
	if t, ok := a.(*net.TCPAddr); ok && t.IP != nil {
		return t.IP, uint16(t.Port)
	}
	if a != nil {
		if host, port, err := net.SplitHostPort(a.String()); err == nil {
			if ip := net.ParseIP(host); ip != nil {
				p, _ := net.LookupPort("tcp", port)
				return ip, uint16(p)
			}
		}
	}
	return net.IPv4zero, 0
}

// fromMainRouter says whether a connection comes from the main machine's
// router through the tunnel.
func fromMainRouter(remote net.Addr) bool {
	ip, _ := tcpAddr(remote)
	return ip.Equal(mainTunnelIP)
}

// readProxyHeader reads a PROXY protocol v2 header if the connection starts
// with one, and returns the player's address from it (nil if it has none).
// A Minecraft handshake can't start like a header: its second byte, the
// packet id, is 0, and the header's is '\n'.
func readProxyHeader(r *bufio.Reader) (net.Addr, error) {
	if start, err := r.Peek(len(proxySignature)); err != nil || !bytes.Equal(start, proxySignature) {
		return nil, nil
	}
	head := make([]byte, len(proxySignature)+4)
	if _, err := io.ReadFull(r, head); err != nil {
		return nil, err
	}
	verCmd, fam := head[12], head[13]
	n := int(binary.BigEndian.Uint16(head[14:]))
	if verCmd>>4 != 2 || n > 512 {
		return nil, errors.New("bad PROXY header")
	}
	body := make([]byte, n)
	if _, err := io.ReadFull(r, body); err != nil {
		return nil, err
	}
	if verCmd&0x0F != 1 {
		return nil, nil // LOCAL: no address
	}
	switch {
	case fam == 0x11 && n >= 12:
		return &net.TCPAddr{IP: net.IP(body[0:4]), Port: int(binary.BigEndian.Uint16(body[8:]))}, nil
	case fam == 0x21 && n >= 36:
		return &net.TCPAddr{IP: net.IP(body[0:16]), Port: int(binary.BigEndian.Uint16(body[32:]))}, nil
	}
	return nil, nil
}
