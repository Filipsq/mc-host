package main

import (
	"context"
	"errors"
	"strings"
	"time"
)

// readyCheck is what loggedReady last found for one run of a container.
type readyCheck struct {
	startedAt string
	ready     bool
	checked   time.Time
}

var errReady = errors.New("ready")

// readyRecheck is how often a run whose log hasn't reached "Done (" is read again.
const readyRecheck = 30 * time.Second

// loggedReady tells whether the current run of a server has finished starting
// by its log ("Done (77.229s)! For help, type"). The panel shows "Działa" only
// when the image's health check pings the server, and a mod pack lagging hard
// ("Can't keep up! ... 13442ms", RAD3 on Forge 1.20.1, 2026-12-13) doesn't
// answer the ping in time, so it showed "Uruchamianie" for good. A run found
// ready stays ready; one not yet is read again at most every readyRecheck.
func (a *agent) loggedReady(ctx context.Context, id, startedAt string) bool {
	if v, ok := a.readyLogs.Load(id); ok {
		c := v.(readyCheck)
		if c.startedAt == startedAt && (c.ready || time.Since(c.checked) < readyRecheck) {
			return c.ready
		}
	}
	started, err := time.Parse(time.RFC3339Nano, startedAt)
	if err != nil || a.docker == nil {
		return false
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	ready := false
	err = a.docker.Logs(ctx, containerName(id), LogOptions{Since: started.Unix()}, func(line string) error {
		if isReadyLine(line) {
			ready = true
			return errReady
		}
		return nil
	})
	if err != nil && !errors.Is(err, errReady) {
		return false // unknown: try again next time
	}
	a.readyLogs.Store(id, readyCheck{startedAt: startedAt, ready: ready, checked: time.Now()})
	return ready
}

// isReadyLine matches the line a Java server prints once it accepts players.
func isReadyLine(line string) bool {
	return strings.Contains(line, "Done (") && strings.Contains(line, "For help, type")
}
