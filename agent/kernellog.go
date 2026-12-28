package main

import (
	"encoding/json"
	"errors"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

// The kernel's messages worth keeping: what it killed for memory, disks that
// fail and tasks that hang. Its own buffer is small and the firewall's lines
// push everything else out of it, so the agent follows it and keeps the last
// ones in the state directory. Needs /dev/kmsg in the container (deploy's
// docker-compose files); without it only the note that it can't be read.

const (
	kernelKeep = 200 // lines kept
	kernelShow = 40  // lines shown
)

var kernelWorthy = regexp.MustCompile(`(?i)out of memory|oom-kill|oom_reaper|killed process|blocked for more than|soft lockup|hard lockup|i/o error|EXT4-fs (error|warning)|table full|remounting .*read-only|kernel panic`)

type kernelLine struct {
	Time time.Time `json:"time"`
	Text string    `json:"text"`
	Boot string    `json:"boot,omitempty"` // with Seq: which message it is, to read each once
	Seq  uint64    `json:"seq,omitempty"`
}

type kernelLog struct {
	mu    sync.Mutex
	lines []kernelLine // oldest first
	err   string
}

func (k *kernelLog) recent() ([]kernelLine, string) {
	k.mu.Lock()
	defer k.mu.Unlock()
	out := []kernelLine{}
	for _, l := range k.lines[max(0, len(k.lines)-kernelShow):] {
		out = append(out, kernelLine{Time: l.Time, Text: l.Text})
	}
	return out, k.err
}

// add keeps a message unless it's already there, and tells whether it did.
func (k *kernelLog) add(l kernelLine) bool {
	k.mu.Lock()
	defer k.mu.Unlock()
	if slices.ContainsFunc(k.lines, func(o kernelLine) bool { return o.Boot == l.Boot && o.Seq == l.Seq }) {
		return false
	}
	k.lines = append(k.lines, l)
	k.lines = k.lines[max(0, len(k.lines)-kernelKeep):]
	return true
}

func (k *kernelLog) fail(msg string) {
	k.mu.Lock()
	k.err = msg
	k.mu.Unlock()
}

func (k *kernelLog) save(path string) {
	k.mu.Lock()
	b, _ := json.Marshal(k.lines)
	k.mu.Unlock()
	if err := os.WriteFile(path+".new", b, 0o600); err == nil {
		_ = os.Rename(path+".new", path)
	}
}

// parseKernel reads one message of /dev/kmsg: "6,1234,5678901,-;text", the
// third number being microseconds since the machine started.
func parseKernel(raw, bootID string, booted time.Time) (kernelLine, bool) {
	head, text, ok := strings.Cut(raw, ";")
	f := strings.Split(head, ",")
	if !ok || len(f) < 3 {
		return kernelLine{}, false
	}
	text, _, _ = strings.Cut(text, "\n") // more lines tell the device
	if !kernelWorthy.MatchString(text) {
		return kernelLine{}, false
	}
	seq, _ := strconv.ParseUint(f[1], 10, 64)
	usec, _ := strconv.ParseInt(f[2], 10, 64)
	return kernelLine{Time: booted.Add(time.Duration(usec) * time.Microsecond).UTC().Truncate(time.Second), Text: text, Boot: bootID, Seq: seq}, true
}

// watchKernel follows the kernel's messages for as long as the agent runs.
func (a *agent) watchKernel() {
	path := filepath.Join(a.stateDir, "kernel.json")
	if b, err := os.ReadFile(path); err == nil {
		_ = json.Unmarshal(b, &a.kernel.lines)
	}
	fd, err := syscall.Open("/dev/kmsg", syscall.O_RDONLY|syscall.O_CLOEXEC, 0)
	if err != nil {
		a.kernel.fail("/dev/kmsg: " + err.Error())
		return
	}
	defer syscall.Close(fd)
	boot, _ := os.ReadFile(filepath.Join(procDir, "sys/kernel/random/boot_id"))
	bootID := strings.TrimSpace(string(boot))
	var up float64
	if b, err := os.ReadFile(filepath.Join(procDir, "uptime")); err == nil {
		first, _, _ := strings.Cut(string(b), " ")
		up, _ = strconv.ParseFloat(first, 64)
	}
	booted := time.Now().Add(-time.Duration(up * float64(time.Second)))
	buf := make([]byte, 16<<10)
	for {
		n, err := syscall.Read(fd, buf)
		if errors.Is(err, syscall.EPIPE) || errors.Is(err, syscall.EINTR) {
			continue // messages were overwritten before they were read: go on with the next
		}
		if err != nil || n <= 0 {
			a.kernel.fail("/dev/kmsg stopped")
			log.Printf("kernel messages: stopped reading: %v", err)
			return
		}
		l, ok := parseKernel(string(buf[:n]), bootID, booted)
		if !ok {
			continue
		}
		names := map[string]containerSummary{}
		for _, c := range a.knownServers() {
			names[c.ID] = c
		}
		l.Text = nameContainers(l.Text, names)
		if a.kernel.add(l) {
			a.kernel.save(path)
		}
	}
}
