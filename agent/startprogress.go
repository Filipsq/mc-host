package main

import (
	"context"
	"fmt"
	"regexp"
	"sync"
	"time"
)

// Start progress for the Minecraft server list: while a Java server starts,
// a ping shows which of the five start steps it is on, the same steps the
// panel shows on the server's overview (src/app/dashboard/servers/[id]/StartSteps.tsx).
// Each ping reads the step anew, so refreshing the list shows it move.

// startStepNames are the panel's step labels (pl.ts startSteps.steps).
var startStepNames = []string{
	"Pobieranie gry, pluginów i modów",
	"Włączanie serwera",
	"Ładowanie pluginów i modów",
	"Przygotowanie świata",
	"Gotowe",
}

// startStepLines are what each step looks like in a Java server's log; they
// match the panel's STEP_LINES so both show the same step.
var startStepLines = [][]*regexp.Regexp{
	{regexp.MustCompile(`\[init\]`), regexp.MustCompile(`(?i)\[mc-image-helper\]`), regexp.MustCompile(`(?i)download`), regexp.MustCompile(`(?i)resolving`), regexp.MustCompile(`(?i)installing`)},
	{regexp.MustCompile(`(?i)Starting minecraft server`), regexp.MustCompile(`(?i)Loading libraries`), regexp.MustCompile(`Environment: `), regexp.MustCompile(`(?i)Starting Minecraft server on`), regexp.MustCompile(`(?i)Loading properties`)},
	{regexp.MustCompile(`(?i)Loading \d+ mods`), regexp.MustCompile(`(?i)Loading plugins?`), regexp.MustCompile(`\[[\w .-]+\] Loading [\w .-]+ v?\d`), regexp.MustCompile(`(?i)Loaded \d+ (mods|plugins)`), regexp.MustCompile(`(?i)Initializing plugins`)},
	{regexp.MustCompile(`(?i)Preparing level`), regexp.MustCompile(`(?i)Preparing (start region|spawn area)`), regexp.MustCompile(`(?i)Loading terrain`)},
	{regexp.MustCompile(`Done \(\d`)},
}

// startNewRun marks a new start of the container: earlier progress in the log no longer counts.
var startNewRun = regexp.MustCompile(`\[init\] (Running as uid|Changing uid|Changing gid)`)

// startStepOf returns the step a log line belongs to, or -1.
func startStepOf(line string) int {
	for i := len(startStepLines) - 1; i >= 0; i-- {
		for _, re := range startStepLines[i] {
			if re.MatchString(line) {
				return i
			}
		}
	}
	return -1
}

// startStep returns the step (0-based) the latest start in the log has reached.
// Progress only moves forward within one start, like in the panel.
func startStep(lines []string) int {
	step := 0
	for _, line := range lines {
		if startNewRun.MatchString(line) {
			step = 0
		}
		step = max(step, startStepOf(line))
	}
	return step
}

// startProgressMOTD is the server-list text for a server on the given step;
// queued means it waits for its turn to start (startqueue.go).
func startProgressMOTD(step int, queued bool) string {
	if queued {
		return fmt.Sprintf("§eUruchamia się: czeka w kolejce\n§7Za chwilę krok 1/%d: %s", len(startStepNames), startStepNames[0])
	}
	step = min(max(step, 0), len(startStepNames)-1)
	n := len(startStepNames)
	return fmt.Sprintf("§eUruchamia się: krok %d/%d (%d%%)\n§7%s...", step+1, n, (step+1)*100/n, startStepNames[step])
}

const (
	startProgressTail  = 400             // log lines read; a start with many mods logs a lot
	startProgressFresh = 3 * time.Second // pings within this reuse the last reading
)

type progressEntry struct {
	step int
	at   time.Time
}

// startProgressCache keeps the last reading per server, so a crowd of pings
// doesn't read the log for each one.
type startProgressCache struct {
	mu      sync.Mutex
	entries map[string]progressEntry
}

// startProgress reads the server's step from its log. On error it says step 0:
// the server is starting either way.
func (a *agent) startProgress(ctx context.Context, id string) int {
	c := &a.progress
	now := time.Now()
	c.mu.Lock()
	if e, ok := c.entries[id]; ok && now.Sub(e.at) < startProgressFresh {
		c.mu.Unlock()
		return e.step
	}
	for k, e := range c.entries { // forget servers no longer pinged
		if now.Sub(e.at) > time.Minute {
			delete(c.entries, k)
		}
	}
	c.mu.Unlock()

	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	var lines []string
	_ = a.docker.Logs(ctx, containerName(id), LogOptions{Tail: startProgressTail}, func(line string) error {
		lines = append(lines, line)
		return nil
	})
	step := startStep(lines)

	c.mu.Lock()
	if c.entries == nil {
		c.entries = map[string]progressEntry{}
	}
	c.entries[id] = progressEntry{step: step, at: now}
	c.mu.Unlock()
	return step
}
