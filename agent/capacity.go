package main

import (
	"bufio"
	"context"
	"errors"
	"log"
	"os"
	"strconv"
	"strings"
	"time"
)

// The machine has room for MEMORY_LIMIT_MB of plan memory. Paid servers hold
// their share even while stopped, so their owners can always start them (the
// panel stops selling plans once it's all sold). Free servers only count while
// awake, and one that doesn't fit has to wait until another falls asleep.
//
// With MEMORY_OVERBOOK above 1 the panel sells that many times the limit, as
// most hosts do: a stopped server uses no memory, and a running Java server
// only as much as its players need (its heap starts small). Then a free server
// starts whenever the machine really has its memory free, keeping 10% spare.

var errFull = errors.New("full")

// initialHeapMb is the heap a Java server starts with; it grows up to the plan.
const initialHeapMb = 1024

// On a small machine (FREE_SERVER_MEMORY_MB set) free servers get less than
// their plan, may use some swap, and a free server starts once the machine has
// its starting heap free with a smaller margin, so two fit on 4 GB.
const (
	freeSwapMb           = 1024
	smallMachineMarginMb = 512
)

// freeStartMb is what a free server counts for when it starts: it rarely fills
// its plan with a few players, and its limit stays the plan's.
const freeStartMb = 1536

// freeMemoryMarginMb is what has to stay free on the machine after a free server
// starts, when overbooking and other servers are running: room for them to grow.
const freeMemoryMarginMb = 1024

// freeRamReservePct of the machine's memory stays free after a free server starts.
const freeRamReservePct = 10

// meminfoPath describes the whole machine, also inside the agent's container.
var meminfoPath = "/proc/meminfo"

type containerSummary struct {
	ID      string            `json:"Id"`
	State   string            `json:"State"`
	Status  string            `json:"Status"`  // e.g. "Exited (0) 2 hours ago"
	Created int64             `json:"Created"` // Unix seconds
	Labels  map[string]string `json:"Labels"`
}

// memoryCap is how much plan memory servers may hold together; 0 means no limit.
func (a *agent) memoryCap() int {
	return int(float64(a.memoryLimit) * max(a.overbook, 1))
}

// Paid servers start even when the machine is short of memory (their owners
// paid for it, and the kernel kills free servers first when it runs out), but
// not into a machine with almost none left: a start waits up to paidMemoryWait
// for paidMemoryFloorMb (or 5% of the machine) to be free, then goes ahead.
const (
	paidMemoryFloorMb = 1536
	paidMemoryPct     = 5
	paidMemoryWait    = 2 * time.Minute
	memoryPollEvery   = 5 * time.Second
)

// startServer starts a server's container, refusing a free one with errFull
// when the machine has no memory left for it. At most maxStarting servers
// start at once (startqueue.go); this waits for its turn.
func (a *agent) startServer(ctx context.Context, id string) error {
	if _, busy := a.trimming.Load(id); busy {
		return errTrimming // its world is being cut down (trim.go)
	}
	// A free server the machine can't fit is refused at once, not after waiting its turn.
	if err := a.checkMemory(ctx, id); err != nil {
		return err
	}
	if err := a.starts.acquire(ctx); err != nil {
		return err
	}
	started := false
	defer func() {
		if !started {
			a.starts.release()
		}
	}()
	if err := a.waitPaidMemory(ctx, id); err != nil {
		return err
	}
	// One start at a time past this point, so two free servers can't both take the last slot.
	a.startMu.Lock()
	defer a.startMu.Unlock()
	if err := a.checkMemory(ctx, id); err != nil {
		return err
	}
	if a.overDisk(ctx, id) {
		a.setMarker(id, "disk")
		return errDiskFull
	}
	a.clearMarkers(id)
	a.fixBrokenLoader(ctx, id) // before healEnv, which may rebuild the container and lose its log
	a.healEnv(ctx, id)
	a.fixPaperConfig(ctx, id)
	a.fixEula(ctx, id)
	a.syncHardcore(ctx, id)
	a.limitPaperEntities(ctx, id)
	a.fixBrokenMods(ctx, id)
	a.notePackNeeds(ctx, id)
	a.fixOwners(ctx, id)
	a.fixCrossplay(ctx, id)
	a.fixHubLink(ctx, id)
	a.noteRealIP(ctx, id) // before fixLogin, which lets AuthMe's sessions stay on with real addresses
	a.fixLogin(ctx, id)
	a.refreshMinigames(ctx, id)
	if err := a.startContainer(ctx, id); err != nil {
		return err
	}
	a.forgetServerList()
	a.forgetRepairSeen(id)
	if a.starts != nil {
		started = true
		go a.holdUntilUp(id)
	}
	return nil
}

// checkMemory refuses a stopped free server with errFull when the machine
// can't take it now.
func (a *agent) checkMemory(ctx context.Context, id string) error {
	if a.memoryLimit <= 0 {
		return nil
	}
	info, err := a.docker.InspectContainer(ctx, containerName(id))
	if err != nil {
		return err
	}
	if info.Config.Labels["mchost.autostop"] != "true" || info.State.Status == "running" {
		return nil
	}
	list, err := a.listServers(ctx)
	if err != nil {
		return err
	}
	need, _ := strconv.Atoi(info.Config.Labels["mchost.memory"])
	inUse := a.memoryInUse(list, id)
	if a.overbook <= 1 && inUse+need > a.memoryCap() {
		return errFull
	}
	// What counts is also the memory really free: a free server starts while
	// the machine stays under 90% used. The margin is for servers already
	// running to grow into; with none, a small machine can still run one free
	// server. Without overbooking too: plans held on paper aren't the memory
	// Java really uses (n8 ran out on 2026-12-16).
	margin := 0
	if inUse > 0 {
		margin = freeMemoryMarginMb
	}
	startNeed := min(need, freeStartMb)
	if a.freeMemory > 0 {
		startNeed = min(need, initialHeapMb)
		margin = min(margin, smallMachineMarginMb)
	}
	if total, free, ok := readMeminfo(); ok && free < int64(startNeed)+max(int64(margin), total*freeRamReservePct/100) {
		return errFull
	}
	return nil
}

// waitPaidMemory holds a paid server's start while the machine has almost no
// memory left, for up to paidMemoryWait (servers starting before it settle,
// free ones fall asleep), then lets it go ahead.
func (a *agent) waitPaidMemory(ctx context.Context, id string) error {
	if a.starts == nil { // tests, and agents run without the start queue
		return nil
	}
	deadline := time.Now().Add(paidMemoryWait)
	for {
		total, avail, ok := readMeminfo()
		if !ok || avail >= max(paidMemoryFloorMb, total*paidMemoryPct/100) || time.Now().After(deadline) {
			if ok && time.Now().After(deadline) {
				log.Printf("start %s: only %d MB of memory free, starting anyway (paid)", containerName(id), avail)
			}
			return nil
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(memoryPollEvery):
		}
	}
}

// startContainer starts the container and puts right what stops it starting:
//   - the port is held by the agent's own Bedrock waker (it took the port back
//     while a slow start was still on its way, n8 2026-12-16): the waker lets
//     go and the start is tried again;
//   - the container never ran ("created": e.g. Docker's own start failed on
//     its port earlier): it's made again from its own settings (the world is
//     in its volume and stays) and started once more.
func (a *agent) startContainer(ctx context.Context, id string) error {
	name := containerName(id)
	if a.udp != nil {
		a.udp.release(id) // Docker publishes the Bedrock port itself
	}
	err := a.docker.StartContainer(ctx, name)
	if err == nil || errors.Is(err, errNotFound) {
		return err
	}
	if portInUse(err) && a.udp != nil {
		log.Printf("start %s: port in use, the waker lets it go and the start is tried again", name)
		a.udp.release(id)
		time.Sleep(time.Second)
		if err = a.docker.StartContainer(ctx, name); err == nil {
			return nil
		}
	}
	info, ierr := a.docker.InspectContainer(ctx, name)
	if ierr != nil || info.State.Status != "created" || portInUse(err) {
		return err // a port something else holds: the panel moves the server to a free one
	}
	log.Printf("start %s: %v; making the container again", name, err)
	if rerr := a.recreateContainer(ctx, id, "it was stuck before its first start"); rerr != nil {
		return err
	}
	if a.udp != nil {
		a.udp.release(id)
	}
	return a.docker.StartContainer(ctx, name)
}

// portInUse tells whether Docker refused a start because a host port is taken.
func portInUse(err error) bool {
	return err != nil && (strings.Contains(err.Error(), "address already in use") || strings.Contains(err.Error(), "port is already allocated"))
}

// memoryInUse adds up the plan memory held by every server except skip.
func (a *agent) memoryInUse(list []containerSummary, skip string) int {
	total := 0
	for _, c := range list {
		id := c.Labels["mchost.server"]
		if id == skip {
			continue
		}
		awake := c.State == "running" || c.State == "restarting"
		// Overbooked, a stopped paid server's memory is sold again: it isn't using it.
		paid := a.overbook <= 1 && c.Labels["mchost.autostop"] != "true" && !a.hasMarker(id, "suspended")
		if awake || paid {
			mb, _ := strconv.Atoi(c.Labels["mchost.memory"])
			total += mb
		}
	}
	return total
}

// memoryAvailableMb is how much memory the machine can still give out
// (MemAvailable: free memory plus caches it can drop).
func memoryAvailableMb() (int64, bool) {
	_, avail, ok := readMeminfo()
	return avail, ok
}

func readMeminfo() (totalMb, availableMb int64, ok bool) {
	m, ok := readMemory()
	return m.totalMb, m.availableMb, ok
}

type machineMemory struct{ totalMb, availableMb, swapMb int64 }

func readMemory() (m machineMemory, ok bool) {
	f, err := os.Open(meminfoPath)
	if err != nil {
		return m, false
	}
	defer f.Close()
	found := 0
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		fields := strings.Fields(sc.Text())
		if len(fields) < 2 {
			continue
		}
		kb, err := strconv.ParseInt(fields[1], 10, 64)
		if err != nil {
			continue
		}
		switch fields[0] {
		case "MemTotal:":
			m.totalMb = kb >> 10
			found++
		case "MemAvailable:":
			m.availableMb = kb >> 10
			found++
		case "SwapTotal:":
			m.swapMb = kb >> 10
		}
	}
	return m, found == 2
}
