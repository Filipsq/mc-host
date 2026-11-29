package main

import (
	"strings"
	"testing"
)

func testHubLink() *hubLink {
	key := strings.Repeat("A", 64) // 48 bytes of base64
	return &hubLink{ServerID: "srv1", PrivateKey: key, HubHost: "hub.mchosting.pl", HubPort: 25565, NoHub: true,
		Network: &hubNetwork{Lobby: "srv2", Servers: []hubPeer{{ID: "srv2", Name: "ironbox", Host: "ironbox.mchosting.pl", Port: 25565, PublicKey: key}}}}
}

func TestHubLinkNetwork(t *testing.T) {
	l := testHubLink()
	if err := l.valid(); err != nil {
		t.Fatal(err)
	}
	y := hubLinkYAML(l)
	for _, want := range []string{"  command: false", "  lobby: 'srv2'", "    - id: 'srv2'", "      name: 'ironbox'", "      port: 25565"} {
		if !strings.Contains(y, want+"\n") {
			t.Errorf("config lacks %q:\n%s", want, y)
		}
	}
	for name, bad := range map[string]func(*hubLink){
		"lobby elsewhere": func(l *hubLink) { l.Network.Lobby = "other" },
		"itself":          func(l *hubLink) { l.Network.Servers[0].ID = "srv1"; l.Network.Lobby = "" },
		"quote in host":   func(l *hubLink) { l.Network.Servers[0].Host = "a'b" },
		"bad key":         func(l *hubLink) { l.Network.Servers[0].PublicKey = "x" },
		"bad name":        func(l *hubLink) { l.Network.Servers[0].Name = "Iron Box" },
	} {
		l := testHubLink()
		bad(l)
		if l.valid() == nil {
			t.Errorf("%s: accepted", name)
		}
	}
	plain := testHubLink()
	plain.Network, plain.NoHub = nil, false
	if y := hubLinkYAML(plain); strings.Contains(y, "network:") || !strings.Contains(y, "command: true") {
		t.Errorf("hub only:\n%s", y)
	}
}
