package main

import (
	"strings"
	"testing"
)

func TestLinksPack(t *testing.T) {
	files := linksPack([]serverLink{{Name: "skyblock", Host: "skyblock.mchosting.pl"}, {Name: "lobby_2", Host: "lobby-2.mchosting.pl"}}, nil)
	for _, dir := range []string{"function", "functions"} {
		tick := files["data/mchost_link/"+dir+"/tick.mcfunction"]
		for _, want := range []string{"scoreboard players enable @a skyblock\n", "execute as @a[scores={lobby_2=1..}] run function mchost_link:go_lobby_2\n"} {
			if !strings.Contains(tick, want) {
				t.Errorf("%s tick lacks %q:\n%s", dir, want, tick)
			}
		}
		if go_ := files["data/mchost_link/"+dir+"/go_skyblock.mcfunction"]; !strings.Contains(go_, "transfer skyblock.mchosting.pl 25565 @s\n") {
			t.Errorf("go_skyblock: %s", go_)
		}
		if !strings.Contains(files["data/mchost_link/"+dir+"/load.mcfunction"], "scoreboard objectives add lobby_2 trigger\n") {
			t.Error("load lacks the trigger")
		}
		if files["data/minecraft/tags/"+dir+"/tick.json"] == "" {
			t.Error("no tick tag")
		}
	}
	if hello := files["data/mchost_link/function/hello.mcfunction"]; !strings.Contains(hello, `"command":"/trigger skyblock"`) {
		t.Errorf("hello: %s", hello)
	}
}

func TestLinksPackOffersPluginCommand(t *testing.T) {
	links := []serverLink{{Name: "ironbox2", Host: "ironbox2.mchosting.pl"}}
	hub := &hubLink{Network: &hubNetwork{Servers: []hubPeer{{Name: "ironbox2"}}}}
	files := linksPack(links, pluginLinks(hub))
	hello := files["data/mchost_link/function/hello.mcfunction"]
	if !strings.Contains(hello, `"command":"/serwer ironbox2"`) || !strings.Contains(hello, "wpisz /serwer nazwa") || strings.Contains(hello, "/trigger") {
		t.Errorf("hello: %s", hello)
	}
	// /trigger still works for players who know it.
	if go_ := files["data/mchost_link/function/go_ironbox2.mcfunction"]; !strings.Contains(go_, "transfer ironbox2.mchosting.pl 25565 @s") {
		t.Errorf("go: %s", go_)
	}
	// A server the plugin doesn't know keeps /trigger.
	mixed := linksPack(append(links, serverLink{Name: "fabric", Host: "fabric.mchosting.pl"}), pluginLinks(hub))
	if hello := mixed["data/mchost_link/function/hello.mcfunction"]; !strings.Contains(hello, `"command":"/trigger fabric"`) || !strings.Contains(hello, "wpisz /trigger nazwa") {
		t.Errorf("mixed hello: %s", hello)
	}
}

func TestLinksValidateAndEnv(t *testing.T) {
	if err := validLinks([]serverLink{{Name: "a b", Host: "x.mchosting.pl"}}, "me.mchosting.pl"); err == nil {
		t.Error("a name with a space passed")
	}
	if err := validLinks([]serverLink{{Name: "me", Host: "me.mchosting.pl"}}, "me.mchosting.pl"); err == nil {
		t.Error("a link to itself passed")
	}
	if err := validLinks([]serverLink{{Name: "x", Host: "x.mchosting.pl"}}, "me.mchosting.pl"); err != nil {
		t.Error(err)
	}
	if env := strings.Join(linksEnv([]serverLink{{Name: "x", Host: "x.mchosting.pl"}}, false), " "); env != "ACCEPTS_TRANSFERS=true FUNCTION_PERMISSION_LEVEL=3" {
		t.Error(env)
	}
	if env := strings.Join(linksEnv(nil, false), " "); env != "ACCEPTS_TRANSFERS=false FUNCTION_PERMISSION_LEVEL=2" {
		t.Error(env)
	}
}
