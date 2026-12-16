package main

import (
	"context"
	"errors"
	"net"
	"net/http"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestStartQueueLimitsStartsAtOnce(t *testing.T) {
	q := newStartQueue(2)
	ctx := context.Background()
	if err := q.acquire(ctx); err != nil {
		t.Fatal(err)
	}
	if err := q.acquire(ctx); err != nil {
		t.Fatal(err)
	}
	short, cancel := context.WithTimeout(ctx, 50*time.Millisecond)
	defer cancel()
	if err := q.acquire(short); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("third start at once: %v, want to wait its turn", err)
	}
	q.release()
	if err := q.acquire(ctx); err != nil {
		t.Fatalf("after one finished: %v", err)
	}
	var none *startQueue
	if err := none.acquire(ctx); err != nil || none.busy("x") {
		t.Fatal("no queue: never waits")
	}
}

func TestStartDone(t *testing.T) {
	info := func(status, health string) *ContainerInfo {
		c := &ContainerInfo{}
		c.State.Status = status
		if health != "" {
			c.State.Health = &struct {
				Status string `json:"Status"`
			}{health}
		}
		return c
	}
	cases := []struct {
		name  string
		info  *ContainerInfo
		since time.Duration
		want  bool
	}{
		{"crashed", info("exited", ""), time.Second, true},
		{"still starting", info("running", "starting"), time.Minute, false},
		{"up", info("running", "healthy"), time.Minute, true},
		{"no health check, just started", info("running", ""), time.Second, false},
		{"no health check, a while ago", info("running", ""), startHoldNoHealth, true},
	}
	for _, c := range cases {
		if got := startDone(c.info, c.since); got != c.want {
			t.Errorf("%s: %v, want %v", c.name, got, c.want)
		}
	}
}

func TestEulaAccepted(t *testing.T) {
	for body, want := range map[string]bool{
		"#By changing the setting below to TRUE...\neula=true\n": true,
		"eula=TRUE":        true,
		"eula = true\r\n":  true,
		"eula=false\n":     false,
		"":                 false,
		"# eula=true\n":    false,
		"something=true\n": false,
	} {
		if got := eulaAccepted(body); got != want {
			t.Errorf("%q: %v, want %v", body, got, want)
		}
	}
}

func TestExitCodeFromStatus(t *testing.T) {
	for status, want := range map[string]int{"Exited (0) 2 hours ago": 0, "Exited (137) 5 seconds ago": 137} {
		if got, ok := exitCodeFromStatus(status); !ok || got != want {
			t.Errorf("%q: %d %v", status, got, ok)
		}
	}
	for _, status := range []string{"Up 3 minutes", "Created", ""} {
		if _, ok := exitCodeFromStatus(status); ok {
			t.Errorf("%q: read an exit code", status)
		}
	}
}

func TestPortInUse(t *testing.T) {
	bind := errors.New(`docker POST /containers/mc-x/start: 500 {"message":"failed to bind host port 0.0.0.0:30544/tcp: address already in use"}`)
	if !portInUse(bind) || portInUse(errors.New("no such image")) || portInUse(nil) {
		t.Fatal("portInUse")
	}
}

// Many callers at once (players pinging, the waker, auto-repair) share one
// list from Docker.
func TestListServersSharedByCallers(t *testing.T) {
	sock := filepath.Join(t.TempDir(), "docker.sock")
	ln, err := net.Listen("unix", sock)
	if err != nil {
		t.Fatal(err)
	}
	var calls atomic.Int32
	fake := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		time.Sleep(50 * time.Millisecond) // a busy Docker
		writeJSON(w, 200, []map[string]any{{"Id": "c1", "State": "exited", "Status": "Exited (0) 1 hour ago", "Labels": map[string]string{"mchost.server": "s1"}}})
	})}
	go fake.Serve(ln)
	t.Cleanup(func() { fake.Close() })
	a := &agent{docker: NewDocker(sock)}
	var wg sync.WaitGroup
	for range 20 {
		wg.Go(func() {
			list, err := a.listServers(context.Background())
			if err != nil || len(list) != 1 || list[0].ID != "c1" {
				t.Errorf("list: %v %v", list, err)
			}
		})
	}
	wg.Wait()
	if n := calls.Load(); n != 1 {
		t.Fatalf("Docker asked %d times, want once", n)
	}
	a.forgetServerList()
	if _, err := a.listServers(context.Background()); err != nil || calls.Load() != 2 {
		t.Fatalf("after a change: %v, %d calls", err, calls.Load())
	}
}
