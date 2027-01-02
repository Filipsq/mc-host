package main

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestKeepSimulation(t *testing.T) {
	const paid, free = "VIEW_DISTANCE=10 SIMULATION_DISTANCE=6", "VIEW_DISTANCE=8 SIMULATION_DISTANCE=6 ENABLE_AUTOSTOP=TRUE"
	for _, tc := range []struct {
		env   string
		owner int
		want  string // "": the env stays, so the server isn't rebuilt
	}{
		{paid, 4, "VIEW_DISTANCE=10 SIMULATION_DISTANCE=4"}, // the owner's 4 stands
		{paid, 6, ""},
		{paid, 0, ""}, // no file yet, or no number in it
		{paid, 8, "VIEW_DISTANCE=10 SIMULATION_DISTANCE=8"},
		{paid, 32, "VIEW_DISTANCE=10 SIMULATION_DISTANCE=10"}, // not past the view distance
		{paid, 1, "VIEW_DISTANCE=10 SIMULATION_DISTANCE=3"},
		{"VIEW_DISTANCE=10 SIMULATION_DISTANCE=4", 6, paid}, // turned back up
		{"VIEW_DISTANCE=10 SIMULATION_DISTANCE=4", 4, ""},
		{free, 4, "VIEW_DISTANCE=8 SIMULATION_DISTANCE=4 ENABLE_AUTOSTOP=TRUE"},
		{free, 10, ""},             // free servers don't go above ours
		{"DIFFICULTY=easy", 4, ""}, // Bedrock
	} {
		got, why := keepSimulation(strings.Fields(tc.env), tc.owner)
		want := tc.want
		if want == "" {
			want = tc.env
		}
		if strings.Join(got, " ") != want || (why != "") != (tc.want != "") {
			t.Errorf("%s with %d: got %v (%q)", tc.env, tc.owner, got, why)
		}
	}
}

func simulationFile(t *testing.T, text string) (data, file string) {
	t.Helper()
	data = filepath.Join(t.TempDir(), "mc-abc12345", "_data")
	file = filepath.Join(data, "server.properties")
	if err := os.MkdirAll(data, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
	return data, file
}

func TestStartKeepsTheOwnersSimulationDistance(t *testing.T) {
	for owner, want := range map[string]string{"4": "4", "6": ""} {
		data, _ := simulationFile(t, "motd=x\nsimulation-distance="+owner+"\nview-distance=10\n")
		env := healedAs(t, data, "TYPE=AUTO_CURSEFORGE", "VIEW_DISTANCE=10", "SIMULATION_DISTANCE=6", noWatchdog)
		if got := envValue(env, "SIMULATION_DISTANCE"); got != want {
			t.Errorf("owner's %s: rebuilt with %q, want %q", owner, got, want)
		}
	}
}

// Saving Settings (or changing the plan) makes a new container: the owner's
// distance stays, and ours follows the new view distance.
func TestSettingsKeepTheOwnersSimulationDistance(t *testing.T) {
	for _, tc := range []struct {
		name, file, oldView, oldSim string
		view                        int
		want                        string
	}{
		{"the owner's", "4", "10", "4", 12, "4"},
		{"edited since the last start", "4", "10", "6", 12, "4"},
		{"ours, view lowered", "6", "10", "6", 4, "4"},
		{"ours, view raised again", "4", "4", "4", 10, "6"},
		{"the owner's under a low view", "3", "4", "3", 10, "3"},
	} {
		data, _ := simulationFile(t, "simulation-distance="+tc.file+"\n")
		docker, created := fakeServerDocker(t, data, []string{"VIEW_DISTANCE=" + tc.oldView, "SIMULATION_DISTANCE=" + tc.oldSim})
		a := &agent{docker: docker, volumesDir: filepath.Dir(filepath.Dir(data)), stateDir: t.TempDir(), backupDir: t.TempDir()}
		req := createRequest{ID: "abc12345", Name: "Ekipa", Edition: "JAVA", MemoryMb: 2048, CPUs: 1, Port: 25570, Hostname: "ekipa.mchost.pl",
			Version: "1.21.1", GameMode: "survival", Difficulty: "easy", ViewDistance: &tc.view}
		if err := a.rebuild(context.Background(), req, false); err != nil {
			t.Fatalf("%s: %v", tc.name, err)
		}
		if got := envValue(*created, "SIMULATION_DISTANCE"); got != tc.want {
			t.Errorf("%s: %q, want %q", tc.name, got, tc.want)
		}
	}
}
