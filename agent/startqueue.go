package main

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"maps"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"
)

// Starting a server is the heaviest thing a machine does: Java loads the game,
// mods are checked, the world is read. On 2026-12-16 Docker was restarted on n8
// (31 GB, no swap) and its restart policy started ~39 servers at once: memory
// ran out, the kernel spent its time compacting, every Docker call took
// seconds, and the panel's starts timed out ("agent unreachable"). So:
//
//   - at most maxStarting servers start at once; the others wait their turn,
//     and a server counts as starting until it is up (or startHoldMax passed);
//   - a start runs on its own, not on the caller's request: the panel and the
//     wakers wait up to startAnswerWait for it, then hear "queued" and the
//     start carries on (a cancelled start used to stop halfway, e.g. between
//     removing and recreating a container);
//   - containers don't restart on their own (RestartPolicy "no"): after
//     Docker or the machine restarts, the agent brings back the paid servers
//     that were up, through the same queue, and lets free ones sleep until a
//     player wakes them (restoreAfterRestart).

const (
	defaultMaxStarting = 3
	startAnswerWait    = 10 * time.Second // the site gives a start 15 s
	startRunMax        = 10 * time.Minute // a start waiting in the queue gives up after this
	startHoldMax       = 4 * time.Minute  // a server stops counting as starting after this, up or not
	startHoldNoHealth  = 30 * time.Second // for images with no health check
	startPollEvery     = 5 * time.Second
	awakeSaveEvery     = 30 * time.Second
	awakeFresh         = 2 * time.Hour // an older list is from before a long outage: nothing restored
)

var errQueued = errors.New("queued")

// startQueue limits how many servers start at once.
type startQueue struct {
	slots chan struct{}

	mu       sync.Mutex
	inFlight map[string]*startRun // server id -> its start, while one runs or waits
}

// startRun is one start; err is set before done closes.
type startRun struct {
	done chan struct{}
	err  error
}

func newStartQueue(n int) *startQueue {
	return &startQueue{slots: make(chan struct{}, max(n, 1)), inFlight: map[string]*startRun{}}
}

// acquire waits for a free slot. A nil queue never waits.
func (q *startQueue) acquire(ctx context.Context) error {
	if q == nil {
		return nil
	}
	select {
	case q.slots <- struct{}{}:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (q *startQueue) release() {
	if q != nil {
		<-q.slots
	}
}

// busy tells whether a start of the server is running or waiting.
func (q *startQueue) busy(id string) bool {
	if q == nil {
		return false
	}
	q.mu.Lock()
	defer q.mu.Unlock()
	_, ok := q.inFlight[id]
	return ok
}

// requestStart starts the server on its own and waits up to wait for the
// result. A start already running for it is joined, not repeated. When the
// start takes longer, it returns errQueued and the start carries on.
func (a *agent) requestStart(id string, wait time.Duration) error {
	q := a.starts
	if q == nil {
		ctx, cancel := context.WithTimeout(context.Background(), startRunMax)
		defer cancel()
		return a.startWithNext(ctx, id)
	}
	q.mu.Lock()
	run := q.inFlight[id]
	if run == nil {
		run = &startRun{done: make(chan struct{})}
		q.inFlight[id] = run
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), startRunMax)
			defer cancel()
			err := a.startWithNext(ctx, id)
			if err != nil && !errors.Is(err, errFull) && !errors.Is(err, errDiskFull) {
				log.Printf("start %s: %v", containerName(id), err)
			}
			q.mu.Lock()
			delete(q.inFlight, id)
			q.mu.Unlock()
			run.err = err
			close(run.done)
		}()
	}
	q.mu.Unlock()
	timer := time.NewTimer(wait)
	defer timer.Stop()
	select {
	case <-run.done:
		return run.err
	case <-timer.C:
		return errQueued
	}
}

// holdUntilUp keeps a start slot taken until the server is up, stopped, or
// startHoldMax passed, then gives it back.
func (a *agent) holdUntilUp(id string) {
	defer a.starts.release()
	ctx, cancel := context.WithTimeout(context.Background(), startHoldMax)
	defer cancel()
	began := time.Now()
	tick := time.NewTicker(startPollEvery)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
		info, err := a.docker.InspectContainer(ctx, containerName(id))
		if err != nil {
			if errors.Is(err, errNotFound) {
				return
			}
			continue // Docker is slow: ask again
		}
		if startDone(info, time.Since(began)) || a.loggedReady(ctx, id, info.State.StartedAt) {
			return
		}
	}
}

// startDone tells whether a started container no longer counts as starting.
func startDone(info *ContainerInfo, since time.Duration) bool {
	switch {
	case info.State.Status != "running":
		return true // stopped, crashed or never got going
	case info.State.Health == nil:
		return since >= startHoldNoHealth
	default:
		return info.State.Health.Status == "healthy"
	}
}

// startWaiting tells the panel a start is running or waiting its turn.
func (a *agent) startWaiting(id string) bool { return a.starts.busy(id) }

// --- Restart policy and bringing servers back after Docker restarts ---

// restartPolicyNo is set on every server container: the agent decides what starts.
var restartPolicyNo = map[string]any{"Name": "no"}

// disableRestartPolicies takes Docker's own restarts off containers made by
// older agents (on-failure, one retry): after a Docker restart those all
// started at once.
func (a *agent) disableRestartPolicies(ctx context.Context) {
	var list []struct {
		ID     string            `json:"Id"`
		Labels map[string]string `json:"Labels"`
	}
	query := url.Values{"all": {"1"}, "filters": {`{"label":["mchost.server"]}`}}
	if err := a.docker.call(ctx, http.MethodGet, "/containers/json", query, nil, &list); err != nil {
		log.Printf("restart policies: %v", err)
		return
	}
	changed := 0
	for _, c := range list {
		var info struct {
			HostConfig struct {
				RestartPolicy struct{ Name string }
			}
		}
		if err := a.docker.call(ctx, http.MethodGet, "/containers/"+c.ID+"/json", nil, nil, &info); err != nil {
			continue
		}
		if p := info.HostConfig.RestartPolicy.Name; p == "" || p == "no" {
			continue
		}
		if err := a.docker.call(ctx, http.MethodPost, "/containers/"+c.ID+"/update", nil, map[string]any{"RestartPolicy": restartPolicyNo}, nil); err != nil {
			log.Printf("restart policy %s: %v", c.Labels["mchost.server"], err)
			continue
		}
		changed++
	}
	if changed > 0 {
		log.Printf("restart policies: %d servers no longer restarted by Docker (the agent starts them)", changed)
	}
}

func (a *agent) awakePath() string { return filepath.Join(a.stateDir, "awake.json") }

// watchAwake keeps the list of running servers on disk, for restoreAfterRestart.
func (a *agent) watchAwake(ctx context.Context) {
	tick := time.NewTicker(awakeSaveEvery)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
		var list []containerSummary
		query := url.Values{"filters": {`{"label":["mchost.server"],"status":["running","restarting"]}`}}
		if err := a.docker.call(ctx, http.MethodGet, "/containers/json", query, nil, &list); err != nil {
			continue
		}
		awake := map[string]bool{}
		for _, c := range list {
			if id := c.Labels["mchost.server"]; validID.MatchString(id) {
				awake[id] = true
			}
		}
		// Servers still waiting to be brought back count as awake, so another
		// restart meanwhile doesn't forget them.
		a.restoreMu.Lock()
		for id := range a.restoring {
			awake[id] = true
		}
		a.restoreMu.Unlock()
		body, _ := json.Marshal(slices.Sorted(maps.Keys(awake)))
		tmp := a.awakePath() + ".tmp"
		if os.WriteFile(tmp, body, 0o644) == nil {
			_ = os.Rename(tmp, a.awakePath())
		}
	}
}

// restoreAfterRestart runs once when the agent starts. Servers that were up
// before and are down now (Docker or the machine restarted) come back: paid
// ones start through the queue, free ones sleep until a player wakes them.
// Servers their owners stopped, suspended or over their disk stay as they are.
func (a *agent) restoreAfterRestart(ctx context.Context) {
	fi, err := os.Stat(a.awakePath())
	if err != nil || time.Since(fi.ModTime()) > awakeFresh {
		return
	}
	body, err := os.ReadFile(a.awakePath())
	if err != nil {
		return
	}
	var ids []string
	if json.Unmarshal(body, &ids) != nil {
		return
	}
	var paid []string
	for _, id := range ids {
		if !validID.MatchString(id) || a.hasMarker(id, "stopped") || a.hasMarker(id, "suspended") || a.hasMarker(id, "disk") {
			continue
		}
		info, err := a.docker.InspectContainer(ctx, containerName(id))
		if err != nil || info.State.Status == "running" || info.State.Status == "restarting" {
			continue
		}
		// Auto-repair leaves this stop alone: it wasn't a crash.
		r := a.repairFor(id)
		r.mu.Lock()
		r.crash, r.done = info.State.FinishedAt, true
		r.mu.Unlock()
		if info.Config.Labels["mchost.autostop"] == "true" {
			a.setMarker(id, "sleeping")
			continue
		}
		paid = append(paid, id)
	}
	if len(paid) == 0 {
		return
	}
	log.Printf("after a restart: bringing back %d paid servers, %d at a time", len(paid), cap(a.starts.slots))
	a.restoreMu.Lock()
	for _, id := range paid {
		a.restoring[id] = true
	}
	a.restoreMu.Unlock()
	for _, id := range paid {
		go func() {
			// The start gives up by itself after startRunMax.
			if err := a.requestStart(id, startRunMax+time.Minute); err != nil {
				log.Printf("after a restart: %s: %v", containerName(id), err)
			}
			a.restoreMu.Lock()
			delete(a.restoring, id)
			a.restoreMu.Unlock()
		}()
	}
}
