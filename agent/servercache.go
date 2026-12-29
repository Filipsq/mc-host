package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"sync"
	"time"
)

// On 2026-12-16 n8 held 588 containers and Docker took ~19 s to list them.
// Every player's join or server-list ping of a sleeping server, every start,
// the Bedrock waker (every 5 s) and auto-repair (every 20 s) each asked Docker
// for the whole list, and the waker and auto-repair then inspected every
// stopped container one by one: Docker was kept busy answering the agent, its
// calls timed out, and so did every start from the panel.
//
// Now the list of servers is asked for once and shared for a few seconds,
// however many callers want it meanwhile; while a newer one is on its way the
// last one (up to a minute old) is handed out. After a start, stop or change
// the agent forgets it, and the next caller waits for a fresh one.

const serverListFresh = 5 * time.Second

// serverListStale is how old a list may be handed out while a newer one is
// fetched: with Docker taking 19 s to answer, callers don't wait for it.
const serverListStale = time.Minute

// serverListMax is how long one list may take before it's given up on: a busy
// Docker answers slowly, and every waiting caller shares the answer.
const serverListMax = time.Minute

// serverListFull is how often stopped servers are asked about again although
// the agent made or removed none.
const serverListFull = 5 * time.Minute

type serverList struct {
	mu      sync.Mutex
	at      time.Time
	fullAt  time.Time // when stopped servers were last asked about too
	changes int64     // Docker.changes then
	list    []containerSummary
	err     error
	waiting chan struct{} // closed when the list being fetched arrives; nil when none is
}

// listServers is every server container (running or not), at most
// serverListFresh old.
func (a *agent) listServers(ctx context.Context) ([]containerSummary, error) {
	c := &a.serverList
	c.mu.Lock()
	if c.list != nil && time.Since(c.at) < serverListFresh {
		list := c.list
		c.mu.Unlock()
		return list, nil
	}
	wait := c.waiting
	if wait == nil {
		wait = make(chan struct{})
		c.waiting = wait
		go a.fetchServerList(wait)
	}
	if c.list != nil && !c.at.IsZero() && time.Since(c.at) < serverListStale {
		list := c.list // a newer one is on its way
		c.mu.Unlock()
		return list, nil
	}
	c.mu.Unlock()
	select {
	case <-wait:
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.list, c.err
}

func (a *agent) fetchServerList(done chan struct{}) {
	ctx, cancel := context.WithTimeout(context.Background(), serverListMax)
	defer cancel()
	c := &a.serverList
	c.mu.Lock()
	last, fullAt, changes := c.list, c.fullAt, c.changes
	c.mu.Unlock()
	now := a.docker.changes.Load() // before asking: a change meanwhile means asking again
	var list []containerSummary
	var err error
	full := last == nil || changes != now || time.Since(fullAt) >= serverListFull
	if !full {
		list, full, err = a.refreshServerList(ctx, last)
	}
	if full && err == nil {
		list, err = a.askServerList(ctx, true, `{"label":["mchost.server"]}`)
	}
	c.mu.Lock()
	if err == nil {
		c.list, c.at = list, time.Now()
		if full {
			c.fullAt, c.changes = c.at, now
		}
	}
	c.err = err
	c.waiting = nil
	c.mu.Unlock()
	close(done)
}

// refreshServerList brings the last list up to date without asking about every
// stopped server again: Docker takes ~3 ms of processor time for each one, so
// with hundreds of them the agent's list every 5 s alone kept Docker busy
// (n4, 2026-12-28: 281 containers, 19 s on a busy machine). Only the running
// ones are asked for, and those that ran last time and don't now. Tells to get
// the full list when there's one it doesn't know.
func (a *agent) refreshServerList(ctx context.Context, last []containerSummary) (list []containerSummary, full bool, err error) {
	awake, err := a.askServerList(ctx, false, `{"label":["mchost.server"]}`)
	if err != nil {
		return nil, false, err
	}
	news := map[string]containerSummary{}
	for _, c := range awake {
		news[c.ID] = c
	}
	var gone []string
	for _, c := range last {
		if _, ok := news[c.ID]; !ok && c.State != "exited" && c.State != "created" {
			gone = append(gone, c.ID)
		}
	}
	if len(gone) > 0 {
		filters, _ := json.Marshal(map[string][]string{"id": gone})
		stopped, err := a.askServerList(ctx, true, string(filters))
		if err != nil {
			return nil, false, err
		}
		if len(stopped) != len(gone) {
			return nil, true, nil // removed
		}
		for _, c := range stopped {
			news[c.ID] = c
		}
	}
	list = slices.Clone(last)
	for i, c := range list {
		if n, ok := news[c.ID]; ok {
			list[i] = n
			delete(news, c.ID)
		}
	}
	return list, len(news) > 0, nil
}

func (a *agent) askServerList(ctx context.Context, all bool, filters string) ([]containerSummary, error) {
	query := url.Values{"filters": {filters}}
	if all {
		query.Set("all", "1")
	}
	list := []containerSummary{}
	err := a.docker.call(ctx, http.MethodGet, "/containers/json", query, nil, &list)
	return list, err
}

// forgetServerList makes the next listServers ask Docker again: a server was
// just started, stopped, made or removed.
func (a *agent) forgetServerList() {
	a.serverList.mu.Lock()
	a.serverList.at = time.Time{}
	a.serverList.mu.Unlock()
}

// lastServers is the last list Docker gave, however old, without waiting; nil
// before the first. A newer one is fetched meanwhile when it's due.
func (a *agent) lastServers() []containerSummary {
	c := &a.serverList
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.list != nil && c.waiting == nil && time.Since(c.at) >= serverListFresh {
		c.waiting = make(chan struct{})
		go a.fetchServerList(c.waiting)
	}
	return c.list
}

// info is what the list tells about a server, for when Docker is too slow to
// describe it: whether it runs, and how it exited ("Exited (0) 2 hours ago").
func (c *containerSummary) info() *ContainerInfo {
	info := &ContainerInfo{}
	info.State.Status = c.State
	info.Config.Labels = c.Labels
	_, _ = fmt.Sscanf(c.Status, "Exited (%d)", &info.State.ExitCode)
	return info
}
