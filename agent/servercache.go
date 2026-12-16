package main

import (
	"context"
	"net/http"
	"net/url"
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

type serverList struct {
	mu      sync.Mutex
	at      time.Time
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
	var list []containerSummary
	query := url.Values{"all": {"1"}, "filters": {`{"label":["mchost.server"]}`}}
	err := a.docker.call(ctx, http.MethodGet, "/containers/json", query, nil, &list)
	c := &a.serverList
	c.mu.Lock()
	if err == nil {
		if list == nil {
			list = []containerSummary{}
		}
		c.list, c.at = list, time.Now()
	}
	c.err = err
	c.waiting = nil
	c.mu.Unlock()
	close(done)
}

// forgetServerList makes the next listServers ask Docker again: a server was
// just started, stopped, made or removed.
func (a *agent) forgetServerList() {
	a.serverList.mu.Lock()
	a.serverList.at = time.Time{}
	a.serverList.mu.Unlock()
}
