package main

import "testing"

func TestIsReadyLine(t *testing.T) {
	for line, want := range map[string]bool{
		`[21:58:54] [Server thread/INFO] [minecraft/DedicatedServer]: Done (77.229s)! For help, type "help"`: true,
		`[13:33:04 INFO]: Done (89.138s)! For help, type "help"`:                                             true,
		`[13:32:34 INFO]: Done preparing level "world-7" (2.161s)`:                                           false,
		`[Geyser-Spigot] Done (10.659s)! Run /geyser help for help!`:                                         false,
	} {
		if got := isReadyLine(line); got != want {
			t.Errorf("%q: %v, want %v", line, got, want)
		}
	}
}
