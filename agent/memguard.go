package main

import (
	"cmp"
	"context"
	"fmt"
	"log"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Keeping a little memory free on the machine. The checks in capacity.go run
// when a server starts; nothing looked at servers that grew afterwards. On n3
// (2026-12-28, 31 GB) paid servers grew until nothing was left, and the kernel
// killed the biggest process: a paid MAX server with 18 GB. So:
//
//   - every memGuardEvery the agent reads how much memory is free. Below the
//     reserve it puts free servers to sleep properly (the world is saved and a
//     player's join wakes them), the ones with the fewest players first;
//   - with no free server left and half the reserve gone, it restarts a paid
//     Java server nobody plays on: Java gives back the heap it grew and starts
//     small again. Paid servers with players are never touched;
//   - if the kernel has to kill after all, it kills free servers first, then
//     the smallest paid plan, and the biggest one last (paidOOMScore).

const (
	memGuardEvery     = 2 * time.Second
	memReservePct     = 8 // below freeRamReservePct, or a free server could start straight into sleep
	memCriticalPct    = 4
	memGuessMb        = 1024 // what a server is taken to use before the sampler has measured it
	emptyRestartMinMb = 2560 // restarting frees what's above the first heap: less isn't worth it
	emptyRestartQuiet = 10 * time.Minute
	emptyRestartEvery = 6 * time.Hour // for one server
	oomScoreEvery     = 10 * time.Minute
)

const (
	freeOOMScore    = 1000 // the kernel's highest: always before any paid server
	freeOOMScoreAdj = 500  // what free containers got before (heal.go)
	paidOOMScoreMax = 950
)

// oomScoreAdj is how readily the kernel kills a server's processes when the
// machine runs out of memory. The kernel adds adj thousandths of the machine's
// memory and swap to what a process uses and kills the highest sum, so with
// the same adj for all paid servers it was always the biggest one. Taking off
// twice a server's memory limit turns that around: of servers about as full,
// the smaller plan goes first. Never below 0, where the machine's own
// services are.
func oomScoreAdj(free bool, limitMb int) int {
	if free {
		return freeOOMScore
	}
	m, ok := readMemory()
	if !ok {
		return 0
	}
	return paidOOMScore(limitMb, m.totalMb+m.swapMb)
}

func paidOOMScore(limitMb int, machineMb int64) int {
	if machineMb <= 0 {
		return 0
	}
	return int(min(paidOOMScoreMax, max(0, 1000-2000*int64(limitMb)/machineMb)))
}

// memGuard is what the guard remembers between looks.
type memGuard struct {
	mu        sync.Mutex
	stopping  map[string]int       // server id -> MB its stop will give back
	restarted map[string]time.Time // paid server id -> when it was last restarted for its memory
	scored    map[string]time.Time // container ID -> when its processes' OOM score was last set
}

func (a *agent) watchMemory(ctx context.Context) {
	go a.watchOOMScores(ctx)
	if a.memoryLimit <= 0 {
		return // no limit set: not a hosting machine
	}
	tick := time.NewTicker(memGuardEvery)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			a.guardMemory(ctx, time.Now())
		}
	}
}

// guardMemory looks once, and starts as many stops as it takes to get the
// reserve back. They run on their own; until they finish, what they will give
// back counts as free.
func (a *agent) guardMemory(ctx context.Context, now time.Time) {
	m, ok := readMemory()
	if !ok || m.availableMb >= m.totalMb*memReservePct/100 {
		return
	}
	list, err := a.listServers(ctx)
	if err != nil {
		log.Printf("memory guard: %v", err)
		return
	}
	g := &a.memGuard
	g.mu.Lock()
	defer g.mu.Unlock()
	expect := m.availableMb
	for _, mb := range g.stopping {
		expect += int64(mb)
	}
	for _, v := range a.sleepOrder(list) {
		if expect >= m.totalMb*memReservePct/100 {
			return
		}
		if _, on := g.stopping[v.id]; on {
			continue
		}
		log.Printf("memory guard: %d MB of %d left, putting free %s to sleep (%d MB, %d players)", m.availableMb, m.totalMb, v.id, v.memMb, v.players)
		expect += int64(v.memMb)
		g.begin(v.id, v.memMb)
		go func() {
			defer g.end(v.id)
			a.sleepForMemory(ctx, v)
		}()
	}
	if expect >= m.totalMb*memCriticalPct/100 || len(g.stopping) > 0 {
		return
	}
	// One at a time: a start needs memory too.
	for _, v := range a.emptyPaid(list, now) {
		if now.Sub(g.restarted[v.id]) < emptyRestartEvery {
			continue
		}
		log.Printf("memory guard: %d MB of %d left and no free server to put to sleep, restarting empty paid %s (%d MB)", m.availableMb, m.totalMb, v.id, v.memMb)
		if g.restarted == nil {
			g.restarted = map[string]time.Time{}
		}
		g.restarted[v.id] = now
		g.begin(v.id, v.memMb-initialHeapMb)
		go func() {
			defer g.end(v.id)
			a.restartEmpty(ctx, v.id)
		}()
		return
	}
}

// begin and end keep the list of stops on their way; begin is called with mu held.
func (g *memGuard) begin(id string, mb int) {
	if g.stopping == nil {
		g.stopping = map[string]int{}
	}
	g.stopping[id] = mb
}

func (g *memGuard) end(id string) {
	g.mu.Lock()
	delete(g.stopping, id)
	g.mu.Unlock()
}

type memVictim struct {
	id      string
	edition string
	memMb   int
	players int
}

// sleepOrder is the free servers running now, the first to sleep first: fewest
// players, then most memory, so as few servers as possible go.
func (a *agent) sleepOrder(list []containerSummary) []memVictim {
	var out []memVictim
	for _, c := range list {
		if c.State != "running" || c.Labels["mchost.autostop"] != "true" {
			continue
		}
		v := memVictim{id: c.Labels["mchost.server"], edition: c.Labels["mchost.edition"], memMb: memGuessMb, players: 1} // not measured yet: someone just started it
		if s, ok := a.lastSample(v.id); ok {
			v.memMb, v.players = max(s.memMb, 1), s.players
		}
		out = append(out, v)
	}
	slices.SortStableFunc(out, func(x, y memVictim) int {
		return cmp.Or(cmp.Compare(x.players, y.players), cmp.Compare(y.memMb, x.memMb))
	})
	return out
}

// emptyPaid is the paid Java servers that surely had nobody online for
// emptyRestartQuiet and hold enough memory to be worth a restart, smallest first.
func (a *agent) emptyPaid(list []containerSummary, now time.Time) []memVictim {
	var out []memVictim
	for _, c := range list {
		id := c.Labels["mchost.server"]
		if c.State != "running" || c.Labels["mchost.autostop"] == "true" || c.Labels["mchost.edition"] != "JAVA" || a.starts.busy(id) {
			continue
		}
		s, ok := a.lastSample(id)
		if !ok || !s.answered || s.memMb < emptyRestartMinMb || s.quietSince.IsZero() || now.Sub(s.quietSince) < emptyRestartQuiet {
			continue
		}
		out = append(out, memVictim{id: id, edition: "JAVA", memMb: s.memMb})
	}
	slices.SortStableFunc(out, func(x, y memVictim) int { return cmp.Compare(x.memMb, y.memMb) })
	return out
}

type guardSample struct {
	memMb, players int
	answered       bool      // Java's list command answered, so players is known and not a guess
	quietSince     time.Time // the first of the samples since the last player, in this run; zero with someone online
}

// lastSample is the metrics sampler's newest look at a server, if recent.
func (a *agent) lastSample(id string) (guardSample, bool) {
	v, ok := a.metrics.Load(id)
	if !ok {
		return guardSample{}, false
	}
	m := v.(*serverMetrics)
	m.mu.Lock()
	defer m.mu.Unlock()
	if len(m.samples) == 0 {
		return guardSample{}, false
	}
	last := m.samples[len(m.samples)-1]
	started, err := time.Parse(time.RFC3339Nano, m.startedAt)
	if err != nil || last.T < started.Unix() || time.Since(time.Unix(last.T, 0)) > 2*metricsEvery+10*time.Second {
		return guardSample{}, false
	}
	s := guardSample{memMb: last.MemMb, players: last.Players, answered: m.maxPlayers > 0}
	for i := len(m.samples) - 1; i >= 0 && m.samples[i].Players == 0 && m.samples[i].T >= started.Unix(); i-- {
		s.quietSince = time.Unix(m.samples[i].T, 0)
	}
	return s, true
}

const memorySleepKick = "Serwer zasnął, bo na maszynie skończyła się wolna pamięć. Świat jest zapisany, wejdź ponownie za kilka minut."

// sleepForMemory puts a free server to sleep: its world is saved, and a
// player's join wakes it once there's room.
func (a *agent) sleepForMemory(ctx context.Context, v memVictim) {
	name := containerName(v.id)
	if v.players > 0 && v.edition == "JAVA" {
		kickCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
		_, _ = a.docker.Exec(kickCtx, name, []string{"rcon-cli", "kick", "@a", memorySleepKick})
		cancel()
	}
	a.setMarker(v.id, "sleeping")
	if err := a.docker.StopContainer(ctx, name, 60); err != nil {
		log.Printf("memory guard: sleep %s: %v", v.id, err)
	}
	a.forgetServerList()
}

// restartEmpty restarts a paid server nobody is on. It's marked as sleeping
// meanwhile, so whoever joins before it's up starts it too.
func (a *agent) restartEmpty(ctx context.Context, id string) {
	mu := a.serverLock(id)
	if !mu.TryLock() {
		return // a backup or a restore is running
	}
	name := containerName(id)
	listCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	out, err := a.docker.Exec(listCtx, name, []string{"rcon-cli", a.metricsFor(id).listCmd()})
	cancel()
	if names, _, ok := parsePlayerList(out); err != nil || !ok || len(names) > 0 {
		mu.Unlock()
		log.Printf("memory guard: %s left alone, someone may have joined", id)
		return
	}
	a.setMarker(id, "sleeping")
	err = a.docker.StopContainer(ctx, name, 60)
	mu.Unlock()
	a.forgetServerList()
	if err != nil {
		log.Printf("memory guard: stop %s: %v", id, err)
	}
	if a.hasMarker(id, "stopped") || a.hasMarker(id, "suspended") {
		return // its owner turned it off meanwhile
	}
	if err := a.requestStart(id, startRunMax); err != nil {
		log.Printf("memory guard: start %s again: %v", id, err)
	}
}

// watchOOMScores sets the OOM score of servers that are already running:
// those made by an older agent, and after swap was added to the machine. Free
// ones and new containers also have theirs in their settings.
func (a *agent) watchOOMScores(ctx context.Context) {
	tick := time.NewTicker(10 * time.Second)
	defer tick.Stop()
	for {
		if list, err := a.listServers(ctx); err == nil {
			a.setOOMScores(ctx, list, time.Now())
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

func (a *agent) setOOMScores(ctx context.Context, list []containerSummary, now time.Time) {
	g := &a.memGuard
	g.mu.Lock()
	was := g.scored
	g.scored = map[string]time.Time{}
	var due []containerSummary
	for _, c := range list {
		if c.State != "running" {
			continue // its next run is set again
		}
		if at, ok := was[c.ID]; ok && now.Sub(at) < oomScoreEvery {
			g.scored[c.ID] = at
			continue
		}
		g.scored[c.ID] = now
		due = append(due, c)
	}
	g.mu.Unlock()
	for _, c := range due {
		id := c.Labels["mchost.server"]
		if err := a.setOOMScore(ctx, id, c.Labels["mchost.autostop"] == "true"); err != nil {
			log.Printf("oom score %s: %v", id, err)
		}
	}
}

// setOOMScore writes the score from inside the container: Docker can't change
// it on an existing one, and the agent doesn't see the machine's processes.
// What the server starts later inherits it.
func (a *agent) setOOMScore(ctx context.Context, id string, free bool) error {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	name := containerName(id)
	info, err := a.docker.InspectContainer(ctx, name)
	if err != nil {
		return err
	}
	want := strconv.Itoa(oomScoreAdj(free, int(info.HostConfig.Memory>>20)))
	script := fmt.Sprintf(`for f in /proc/[0-9]*/oom_score_adj; do echo %s > "$f"; done 2>/dev/null; cat /proc/1/oom_score_adj`, want)
	out, err := a.docker.ExecRoot(ctx, name, []string{"sh", "-c", script})
	if err != nil {
		return err
	}
	if got := strings.TrimSpace(out); got != want {
		return fmt.Errorf("wanted %s, it says %q", want, got)
	}
	return nil
}
