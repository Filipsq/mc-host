package main

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestKeepFunctionLevel(t *testing.T) {
	for _, tc := range []struct {
		env   string
		owner int
		want  string
	}{
		{"A=1 FUNCTION_PERMISSION_LEVEL=2 B=1", 4, "A=1 B=1"}, // the owner's 4 stands
		{"A=1 FUNCTION_PERMISSION_LEVEL=2", 2, ""},            // nothing lost: not rebuilt
		{"A=1 FUNCTION_PERMISSION_LEVEL=2", 0, ""},            // no file yet, or it can't be read
		{"A=1", 4, ""}, // built by this agent
		{"A=1 FUNCTION_PERMISSION_LEVEL=3", 4, "A=1 FUNCTION_PERMISSION_LEVEL=4"}, // linked
		{"A=1 FUNCTION_PERMISSION_LEVEL=3", 2, ""},                                // linked: transfer needs 3
		{"A=1 FUNCTION_PERMISSION_LEVEL=4", 2, "A=1 FUNCTION_PERMISSION_LEVEL=3"}, // linked, turned back down
	} {
		got, why := keepFunctionLevel(strings.Fields(tc.env), tc.owner)
		want := tc.want
		if want == "" {
			want = tc.env
		}
		if strings.Join(got, " ") != want || (why != "") != (tc.want != "") {
			t.Errorf("%s with %d: got %v (%q)", tc.env, tc.owner, got, why)
		}
	}
}

func TestFunctionLevel(t *testing.T) {
	for props, want := range map[string]int{
		"motd=x\nfunction-permission-level=4\r\n": 4,
		"function-permission-level = 3":           3,
		"#function-permission-level=4":            0,
		"function-permission-level=9":             0,
		"function-permission-level=abc":           0,
		"motd=x":                                  0,
	} {
		if got := functionLevel(props); got != want {
			t.Errorf("%q: %d, want %d", props, got, want)
		}
	}
}

// A container built before 1.1.2027 is made again without level 2 when its owner set another.
func TestStartKeepsTheOwnersFunctionLevel(t *testing.T) {
	for _, tc := range []struct {
		level string
		made  bool
	}{{"4", true}, {"2", false}} {
		volumes := t.TempDir()
		data := filepath.Join(volumes, "mc-abc12345", "_data")
		if err := os.MkdirAll(data, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(data, "server.properties"), []byte("function-permission-level="+tc.level+"\n"), 0o644); err != nil {
			t.Fatal(err)
		}
		created := healedAs(t, data, "TYPE=PAPER", "FUNCTION_PERMISSION_LEVEL=2", noWatchdog)
		if made := created != nil; made != tc.made || slices.Contains(created, "FUNCTION_PERMISSION_LEVEL=2") {
			t.Errorf("level %s: rebuilt with %v", tc.level, created)
		}
	}
}

// healedAs is the env a start gives the server abc12345, built with env, whose
// files are in data; nil if it keeps its container.
func healedAs(t *testing.T, data string, env ...string) []string {
	t.Helper()
	docker, created := fakeServerDocker(t, data, env)
	(&agent{docker: docker, volumesDir: filepath.Dir(filepath.Dir(data))}).healEnv(context.Background(), "abc12345")
	return *created
}

// fakeServerDocker has the server abc12345, built with env; the env of a
// container made in its place lands in created.
func fakeServerDocker(t *testing.T, data string, env []string) (docker *Docker, created *[]string) {
	t.Helper()
	sock := filepath.Join(t.TempDir(), "docker.sock")
	ln, err := net.Listen("unix", sock)
	if err != nil {
		t.Fatal(err)
	}
	created = new([]string)
	fake := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/volumes/mc-abc12345":
			writeJSON(w, 200, map[string]string{"Mountpoint": data})
		case r.Method == http.MethodGet && r.URL.Path == "/containers/mc-abc12345/json":
			writeJSON(w, 200, map[string]any{"Config": map[string]any{"Env": env}})
		case r.Method == http.MethodGet && strings.HasPrefix(r.URL.Path, "/images/"):
			writeJSON(w, 200, map[string]any{})
		case r.Method == http.MethodDelete, r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/stop"):
			w.WriteHeader(204)
		case r.Method == http.MethodPost && r.URL.Path == "/containers/create":
			var spec struct{ Env []string }
			json.NewDecoder(r.Body).Decode(&spec)
			*created = spec.Env
			writeJSON(w, 201, map[string]string{"Id": "new"})
		default:
			writeError(w, 404, "not found")
		}
	})}
	go fake.Serve(ln)
	t.Cleanup(func() { fake.Close() })
	return NewDocker(sock), created
}

func TestUnlinkingPutsOurFunctionLevelBack(t *testing.T) {
	for _, tc := range []struct {
		linked     bool
		was, after string
	}{{true, "3", "2"}, {true, "4", "4"}, {false, "3", "3"}} {
		_, a, data := filesAgent(t)
		file := filepath.Join(data, "server.properties")
		if err := os.WriteFile(file, []byte("motd=x\nfunction-permission-level="+tc.was+"\npvp=true\n"), 0o644); err != nil {
			t.Fatal(err)
		}
		if tc.linked {
			a.prepareLinks(context.Background(), "abc12345", "world", []serverLink{{Name: "x", Host: "x.mchosting.pl"}}, nil)
		}
		a.prepareLinks(context.Background(), "abc12345", "world", nil, nil)
		got, _ := os.ReadFile(file)
		if want := "motd=x\nfunction-permission-level=" + tc.after + "\npvp=true\n"; string(got) != want {
			t.Errorf("linked=%v: %q, want %q", tc.linked, got, want)
		}
	}
}
