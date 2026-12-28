package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

// The kernel's own sum: what a server uses plus adj thousandths of the machine.
func TestKernelKillsTheBiggestPlanLast(t *testing.T) {
	const machine = 31*1024 + 8*1024 // n3: 31 GB and 8 GB of swap
	points := func(adj, usedMb int) int { return usedMb + adj*machine/1000 }
	type server struct{ limit, most, full int } // most: 60% of its memory in use
	plans := []server{{3072, 1843, 3072}, {5120, 3072, 5120}, {7680, 4608, 7680}, {12800, 7680, 12800}}
	for i, small := range plans {
		s := paidOOMScore(small.limit, machine)
		if points(freeOOMScore, 700) <= points(s, small.full) {
			t.Errorf("a full paid %d MB server goes before a free one", small.limit)
		}
		// PinkPanthersSMP had 18 GB in use.
		if big := points(paidOOMScore(20480, machine), 18000); points(s, 4096) <= big {
			t.Errorf("the 18 GB server goes before a %d MB one: %d <= %d", small.limit, points(s, 4096), big)
		}
		if i > 0 {
			before := plans[i-1]
			if points(paidOOMScore(before.limit, machine), before.most) <= points(s, small.full) {
				t.Errorf("a full %d MB server goes before a %d MB one", small.limit, before.limit)
			}
		}
	}
	if s := paidOOMScore(40000, machine); s != 0 {
		t.Errorf("below the machine's own services: %d", s)
	}
}

type guardWorld struct {
	*agent
	mu      sync.Mutex
	list    []map[string]any
	calls   []string
	online  string // what the list command answers
	execs   []string
	stopped chan struct{} // stops wait for it, when set
}

func newGuardWorld(t *testing.T) *guardWorld {
	tmp := t.TempDir()
	sock := filepath.Join(tmp, "docker.sock")
	ln, err := net.Listen("unix", sock)
	if err != nil {
		t.Fatal(err)
	}
	w := &guardWorld{online: "There are 0 of a max of 20 players online:"}
	fake := &http.Server{Handler: http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
		w.mu.Lock()
		wait := w.stopped
		defer w.mu.Unlock()
		switch {
		case r.URL.Path == "/containers/json":
			writeJSON(rw, 200, w.list)
		case parts[len(parts)-1] == "exec":
			var req struct{ Cmd []string }
			json.NewDecoder(r.Body).Decode(&req)
			w.execs = append(w.execs, strings.Join(req.Cmd, " "))
			writeJSON(rw, 201, map[string]string{"Id": "x"})
		case parts[0] == "exec":
			fmt.Fprintf(rw, "\x01\x00\x00\x00\x00\x00\x00%c%s", len(w.online), w.online)
		case parts[len(parts)-1] == "json":
			writeJSON(rw, 200, map[string]any{"State": map[string]any{"Status": "exited"}, "HostConfig": map[string]any{"Memory": 5 << 30}})
		case parts[len(parts)-1] == "stop" || parts[len(parts)-1] == "start":
			if wait != nil && parts[2] == "stop" {
				w.mu.Unlock()
				<-wait
				w.mu.Lock()
			}
			w.calls = append(w.calls, parts[2]+" "+strings.TrimPrefix(parts[1], "mc-"))
			rw.WriteHeader(204)
		default:
			writeError(rw, 404, "not found")
		}
	})}
	go fake.Serve(ln)
	t.Cleanup(func() { fake.Close() })
	old := meminfoPath
	t.Cleanup(func() { meminfoPath = old })
	meminfoPath = filepath.Join(tmp, "meminfo")
	w.agent = &agent{docker: NewDocker(sock), stateDir: tmp, memoryLimit: 25000, overbook: 2.5}
	return w
}

func (w *guardWorld) available(mb int) {
	os.WriteFile(meminfoPath, fmt.Appendf(nil, "MemTotal: %d kB\nMemAvailable: %d kB\nSwapTotal: %d kB\n", 32000<<10, mb<<10, 8000<<10), 0o644)
}

// add puts a running server there, with an hour of samples.
func (w *guardWorld) add(id string, free bool, memMb, players int, now time.Time) *serverMetrics {
	w.list = append(w.list, map[string]any{"Id": "c-" + id, "State": "running", "Labels": map[string]string{
		"mchost.server": id, "mchost.autostop": fmt.Sprint(free), "mchost.edition": "JAVA", "mchost.memory": "4096"}})
	m := w.metricsFor(id)
	m.startedAt, m.maxPlayers = now.Add(-2*time.Hour).Format(time.RFC3339Nano), 20
	for at := now.Add(-time.Hour); !at.After(now); at = at.Add(30 * time.Second) {
		m.samples = append(m.samples, metricSample{T: at.Unix(), MemMb: memMb, Players: players})
	}
	return m
}

func (w *guardWorld) look(t *testing.T, now time.Time) []string {
	t.Helper()
	w.guardMemory(context.Background(), now)
	for range 500 {
		w.memGuard.mu.Lock()
		n := len(w.memGuard.stopping)
		w.memGuard.mu.Unlock()
		if n == 0 {
			w.mu.Lock()
			defer w.mu.Unlock()
			got := w.calls
			w.calls = nil
			slices.Sort(got)
			return got
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("stops never finished")
	return nil
}

func TestGuardPutsFreeServersToSleep(t *testing.T) {
	w := newGuardWorld(t)
	now := time.Now()
	w.add("busyfree", true, 1500, 3, now)
	w.add("emptyone", true, 900, 0, now)
	w.add("emptytwo", true, 1400, 0, now)
	w.add("paidbig1", false, 18000, 0, now)

	w.available(2560) // exactly 8% of 32000
	if got := w.look(t, now); len(got) != 0 {
		t.Fatalf("with the reserve free: %q", got)
	}
	w.available(2000) // 560 MB short: the bigger empty one is enough
	if got := w.look(t, now); !slices.Equal(got, []string{"stop emptytwo"}) {
		t.Fatalf("a little short: %q", got)
	}
	if !w.hasMarker("emptytwo", "sleeping") {
		t.Fatal("not marked as sleeping, so nobody could wake it by joining")
	}
	w.list = slices.DeleteFunc(w.list, func(c map[string]any) bool { return c["Id"] == "c-emptytwo" })
	w.forgetServerList()
	w.available(300) // all free ones, still not the paid one
	if got := w.look(t, now); !slices.Equal(got, []string{"stop busyfree", "stop emptyone"}) {
		t.Fatalf("very short: %q", got)
	}
	if len(w.execs) != 1 || !strings.HasPrefix(w.execs[0], "rcon-cli kick @a") {
		t.Fatalf("told the players %q", w.execs)
	}
}

func TestGuardDoesNotCountAStopTwice(t *testing.T) {
	w := newGuardWorld(t)
	now := time.Now()
	w.add("emptyone", true, 1000, 0, now)
	w.add("emptytwo", true, 1400, 0, now)
	w.available(2000)
	w.stopped = make(chan struct{})
	w.guardMemory(context.Background(), now)
	w.guardMemory(context.Background(), now) // the first stop still runs
	close(w.stopped)
	if got := w.look(t, now); len(got) > 1 && slices.Contains(got, "stop emptyone") {
		t.Fatalf("stopped more than needed: %q", got)
	}
}

func TestGuardRestartsAnEmptyPaidServerLast(t *testing.T) {
	w := newGuardWorld(t)
	now := time.Now()
	w.add("paidbig1", false, 18000, 0, now)
	w.add("paidplay", false, 4000, 2, now)
	w.add("paidmute", false, 4000, 0, now).maxPlayers = 0 // didn't say who's online
	w.add("paidtiny", false, 1500, 0, now)                // nothing to gain
	w.add("paididle", false, 5000, 0, now)

	w.available(2000) // below the reserve, above half of it
	if got := w.look(t, now); len(got) != 0 {
		t.Fatalf("touched a paid server too early: %q", got)
	}
	w.available(1000)
	w.online = "There are 1 of a max of 20 players online: Steve"
	if got := w.look(t, now); len(got) != 0 {
		t.Fatalf("restarted a server someone just joined: %q", got)
	}
	w.memGuard.restarted = nil
	w.online = "There are 0 of a max of 20 players online:"
	if got := w.look(t, now); !slices.Equal(got, []string{"start paididle", "stop paididle"}) {
		t.Fatalf("short: %q", got)
	}
	if w.hasMarker("paididle", "sleeping") {
		t.Fatal("still marked as sleeping after its start")
	}
	// Not the same one again soon; the big one is next.
	if got := w.look(t, now.Add(time.Second)); !slices.Equal(got, []string{"start paidbig1", "stop paidbig1"}) {
		t.Fatalf("still short: %q", got)
	}
	if got := w.look(t, now.Add(2*time.Second)); len(got) != 0 {
		t.Fatalf("restarted again: %q", got)
	}
}

func TestOOMScoresSetOncePerRun(t *testing.T) {
	w := newGuardWorld(t)
	now := time.Now()
	w.available(9000)
	w.add("paidone1", false, 4000, 0, now)
	w.online = fmt.Sprint(paidOOMScore(5<<10, 40000))
	list := func(state string) []containerSummary {
		return []containerSummary{{ID: "c1", State: state, Labels: map[string]string{"mchost.server": "paidone1", "mchost.autostop": "false"}}}
	}
	ctx := context.Background()
	w.setOOMScores(ctx, list("running"), now)
	w.setOOMScores(ctx, list("running"), now.Add(10*time.Second))
	if len(w.execs) != 1 || !strings.Contains(w.execs[0], "echo "+w.online+" ") {
		t.Fatalf("ran %q", w.execs)
	}
	w.setOOMScores(ctx, list("exited"), now.Add(20*time.Second))
	w.setOOMScores(ctx, list("running"), now.Add(30*time.Second))
	if len(w.execs) != 2 {
		t.Fatalf("after a new start: %q", w.execs)
	}
}
