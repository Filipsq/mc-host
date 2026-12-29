package main

import (
	"bufio"
	"cmp"
	"context"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

// GET /diag: what an admin would look at over SSH when a machine misbehaves,
// for the site's read-only diagnostics (src/lib/diag.ts). Everything about the
// machine comes from /proc, so it also answers while Docker is stuck (n4,
// 2026-12-28: `docker ps` took 19 s); Docker is only asked how fast it answers.
// Command lines and environments are never read: they can hold passwords.

const (
	diagSample    = time.Second     // how long processor use is measured
	diagDockerMax = 5 * time.Second // how long Docker gets to answer
	diagTop       = 15              // processes and servers listed
	clockTicks    = 100             // USER_HZ: the unit of processor time in /proc on every machine we run
)

var procDir = "/proc" // tests point it elsewhere

type diagProcess struct {
	PID        int     `json:"pid"`
	Name       string  `json:"name"`
	Server     string  `json:"server,omitempty"` // the server whose container it's in
	CPUPercent float64 `json:"cpuPercent"`       // 100 is one core
	MemMb      int64   `json:"memMb"`
	State      string  `json:"state"` // R running, S sleeping, D waiting for the disk
}

type diagServer struct {
	ID         string  `json:"id"`
	CPUPercent float64 `json:"cpuPercent"`
	MemMb      int64   `json:"memMb"`
	Processes  int     `json:"processes"`
	Players    *int    `json:"players,omitempty"`
	Free       bool    `json:"free"`
}

type diagDocker struct {
	PingMs int64  `json:"pingMs"`
	ListMs int64  `json:"listMs"` // listing the running servers
	Error  string `json:"error,omitempty"`
}

type diagMachine struct {
	Time            time.Time         `json:"time"`
	UptimeHours     int64             `json:"uptimeHours"`
	AgentUpMinutes  int64             `json:"agentUpMinutes"`
	Host            hostStats         `json:"host"`
	CPUPercent      map[string]int    `json:"cpuPercent"` // of the whole machine: busy, wait (for the disk), steal (taken by the provider)
	MemoryMb        map[string]int64  `json:"memoryMb"`
	SwapInPerSec    int64             `json:"swapInPagesPerSec"`
	SwapOutPerSec   int64             `json:"swapOutPagesPerSec"`
	Pressure        map[string]string `json:"pressure"` // the kernel's own measure of tasks kept waiting
	Blocked         int               `json:"processesWaitingForDisk"`
	Docker          diagDocker        `json:"docker"`
	Containers      map[string]int    `json:"containers"` // by state, from the agent's last list
	Starting        int               `json:"startsWaiting"`
	Servers         []diagServer      `json:"servers"`
	Processes       []diagProcess     `json:"processes"`
	Kernel          []kernelLine      `json:"kernel"`
	MachineProcs    bool              `json:"seesMachineProcesses"` // false: the agent runs without the machine's /proc
	KernelReadError string            `json:"kernelReadError,omitempty"`
}

var agentStarted = time.Now()

func (a *agent) diagHandler(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, a.diagnose(r.Context()))
}

func (a *agent) diagnose(ctx context.Context) diagMachine {
	d := diagMachine{Time: time.Now().UTC(), Host: a.hostStats(), AgentUpMinutes: int64(time.Since(agentStarted).Minutes())}
	var names map[string]containerSummary
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		d.Docker, names = a.diagDocker(ctx)
	}()

	cpu, swap, before, at := readCPU(), readSwap(), readProcesses(), time.Now()
	select {
	case <-time.After(diagSample):
	case <-ctx.Done():
	}
	secs := max(time.Since(at).Seconds(), 0.001)
	cpu2, swap2, after := readCPU(), readSwap(), readProcesses()
	wg.Wait()

	d.CPUPercent = cpu2.since(cpu)
	d.SwapInPerSec = int64(float64(swap2[0]-swap[0]) / secs)
	d.SwapOutPerSec = int64(float64(swap2[1]-swap[1]) / secs)
	d.MemoryMb = readMemoryLines()
	d.Pressure = readPressure()
	if b, err := os.ReadFile(filepath.Join(procDir, "uptime")); err == nil {
		up, _, _ := strings.Cut(string(b), ".")
		n, _ := strconv.ParseInt(up, 10, 64)
		d.UptimeHours = n / 3600
	}
	// In a container of its own the agent sees only itself.
	d.MachineProcs = len(after) > 5

	servers := map[string]*diagServer{}
	for pid, p := range after {
		was, ok := before[pid]
		if !ok || was.started != p.started {
			was.ticks = p.ticks // started meanwhile
		}
		out := diagProcess{PID: pid, Name: p.name, State: p.state, MemMb: p.rssMb, CPUPercent: round1(float64(p.ticks-was.ticks) / clockTicks / secs * 100)}
		if p.state == "D" {
			d.Blocked++
		}
		if c, ok := names[containerOf(pid)]; ok {
			out.Server = c.Labels["mchost.server"]
			s := servers[out.Server]
			if s == nil {
				s = &diagServer{ID: out.Server, Free: c.Labels["mchost.autostop"] == "true"}
				s.Players, _ = a.playersOnline(out.Server)
				servers[out.Server] = s
			}
			s.CPUPercent = round1(s.CPUPercent + out.CPUPercent)
			s.MemMb += out.MemMb
			s.Processes++
		}
		d.Processes = append(d.Processes, out)
	}
	for _, s := range servers {
		d.Servers = append(d.Servers, *s)
	}
	slices.SortFunc(d.Processes, func(x, y diagProcess) int {
		return cmp.Or(cmp.Compare(y.CPUPercent, x.CPUPercent), cmp.Compare(y.MemMb, x.MemMb))
	})
	slices.SortFunc(d.Servers, func(x, y diagServer) int { return cmp.Compare(y.MemMb, x.MemMb) })
	d.Processes = d.Processes[:min(len(d.Processes), diagTop)]

	d.Containers = map[string]int{}
	for _, c := range a.knownServers() {
		d.Containers[c.State]++
		if a.starts.busy(c.Labels["mchost.server"]) {
			d.Starting++
		}
	}
	d.Kernel, d.KernelReadError = a.kernel.recent()
	for i := range d.Kernel {
		d.Kernel[i].Text = nameContainers(d.Kernel[i].Text, names)
	}
	return d
}

func round1(f float64) float64 { return float64(int64(f*10+0.5)) / 10 }

// knownServers is the last list of servers Docker gave the agent, however old, without asking.
func (a *agent) knownServers() []containerSummary {
	a.serverList.mu.Lock()
	defer a.serverList.mu.Unlock()
	return a.serverList.list
}

// diagDocker times Docker, and tells which container is which server: from its
// answer, or while it doesn't answer from the agent's last list.
func (a *agent) diagDocker(ctx context.Context) (diagDocker, map[string]containerSummary) {
	names := map[string]containerSummary{}
	for _, c := range a.knownServers() {
		names[c.ID] = c
	}
	ctx, cancel := context.WithTimeout(ctx, diagDockerMax)
	defer cancel()
	var d diagDocker
	at := time.Now()
	resp, err := a.docker.do(ctx, http.MethodGet, "/_ping", nil, nil)
	d.PingMs = time.Since(at).Milliseconds()
	if err != nil {
		d.Error = "ping: " + err.Error()
		return d, names
	}
	resp.Body.Close()
	at = time.Now()
	var running []containerSummary
	err = a.docker.call(ctx, http.MethodGet, "/containers/json", url.Values{"filters": {`{"label":["mchost.server"]}`}}, nil, &running)
	d.ListMs = time.Since(at).Milliseconds()
	if err != nil {
		d.Error = "list: " + err.Error()
	}
	for _, c := range running {
		names[c.ID] = c
	}
	return d, names
}

type processSample struct {
	name, state string
	started     uint64
	ticks       uint64
	rssMb       int64
}

func readProcesses() map[int]processSample {
	out := map[int]processSample{}
	dir, err := os.Open(procDir)
	if err != nil {
		return out
	}
	defer dir.Close()
	names, _ := dir.Readdirnames(-1)
	for _, n := range names {
		pid, err := strconv.Atoi(n)
		if err != nil {
			continue
		}
		b, err := os.ReadFile(filepath.Join(procDir, n, "stat"))
		if err != nil {
			continue // ended meanwhile
		}
		if p, ok := parseProcess(string(b)); ok {
			out[pid] = p
		}
	}
	return out
}

// parseProcess reads /proc/<pid>/stat. The name is in brackets and may hold spaces and brackets itself.
func parseProcess(stat string) (processSample, bool) {
	open, end := strings.IndexByte(stat, '('), strings.LastIndexByte(stat, ')')
	if open < 0 || end < open {
		return processSample{}, false
	}
	f := strings.Fields(stat[end+1:])
	if len(f) < 22 {
		return processSample{}, false
	}
	user, _ := strconv.ParseUint(f[11], 10, 64)
	system, _ := strconv.ParseUint(f[12], 10, 64)
	started, _ := strconv.ParseUint(f[19], 10, 64)
	pages, _ := strconv.ParseInt(f[21], 10, 64)
	return processSample{name: stat[open+1 : end], state: f[0], started: started, ticks: user + system, rssMb: pages * int64(os.Getpagesize()) >> 20}, true
}

var containerID = regexp.MustCompile(`[0-9a-f]{64}`)

// containerOf is the ID of the container a process runs in, "" for the machine's own.
func containerOf(pid int) string {
	b, err := os.ReadFile(filepath.Join(procDir, strconv.Itoa(pid), "cgroup"))
	if err != nil {
		return ""
	}
	return containerID.FindString(string(b))
}

// nameContainers puts server IDs where the kernel wrote container IDs.
func nameContainers(line string, names map[string]containerSummary) string {
	return containerID.ReplaceAllStringFunc(line, func(id string) string {
		if c, ok := names[id]; ok {
			return "server:" + c.Labels["mchost.server"]
		}
		return id
	})
}

// cpuTimes are the numbers of /proc/stat's first line:
// user nice system idle iowait irq softirq steal guest guest_nice.
type cpuTimes [8]uint64

func readCPU() (t cpuTimes) {
	b, err := os.ReadFile(filepath.Join(procDir, "stat"))
	if err != nil {
		return t
	}
	line, _, _ := strings.Cut(string(b), "\n")
	for i, v := range strings.Fields(line) {
		if i > 0 && i <= len(t) {
			t[i-1], _ = strconv.ParseUint(v, 10, 64)
		}
	}
	return t
}

func (t cpuTimes) since(before cpuTimes) map[string]int {
	var total uint64
	for i := range t {
		if t[i] < before[i] { // idle and iowait can go back a little
			t[i] = before[i]
		}
		total += t[i] - before[i]
	}
	if total == 0 {
		return map[string]int{}
	}
	pct := func(i int) int { return int((t[i] - before[i]) * 100 / total) }
	return map[string]int{"busy": int((total - (t[3] - before[3]) - (t[4] - before[4]) - (t[7] - before[7])) * 100 / total), "wait": pct(4), "steal": pct(7)}
}

// readSwap is how many pages were read back from swap and written to it since the machine started.
func readSwap() (n [2]int64) {
	b, _ := os.ReadFile(filepath.Join(procDir, "vmstat"))
	for line := range strings.Lines(string(b)) {
		if v, ok := strings.CutPrefix(line, "pswpin "); ok {
			n[0], _ = strconv.ParseInt(strings.TrimSpace(v), 10, 64)
		} else if v, ok := strings.CutPrefix(line, "pswpout "); ok {
			n[1], _ = strconv.ParseInt(strings.TrimSpace(v), 10, 64)
		}
	}
	return n
}

func readMemoryLines() map[string]int64 {
	out := map[string]int64{}
	f, err := os.Open(meminfoPath)
	if err != nil {
		return out
	}
	defer f.Close()
	want := map[string]string{"MemTotal": "total", "MemFree": "free", "MemAvailable": "available", "Cached": "cached", "SwapTotal": "swapTotal", "SwapFree": "swapFree"}
	for sc := bufio.NewScanner(f); sc.Scan(); {
		key, rest, _ := strings.Cut(sc.Text(), ":")
		if name, ok := want[key]; ok {
			var kb int64
			_, _ = fmt.Sscan(rest, &kb)
			out[name] = kb >> 10
		}
	}
	return out
}

func readPressure() map[string]string {
	out := map[string]string{}
	for _, what := range []string{"cpu", "memory", "io"} {
		if b, err := os.ReadFile(filepath.Join(procDir, "pressure", what)); err == nil {
			line, _, _ := strings.Cut(string(b), "\n")
			out[what], _, _ = strings.Cut(line, " total=")
		}
	}
	return out
}

func (a *agent) diagRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /diag", a.diagHandler)
	mux.HandleFunc("GET /diag/log", a.diagLog)
	mux.HandleFunc("GET /diag/servers/{id}", a.diagServerFiles)
	mux.HandleFunc("GET /diag/servers/{id}/log", a.diagServerLog)
}
