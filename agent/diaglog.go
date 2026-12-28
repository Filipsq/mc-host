package main

import (
	"compress/gzip"
	"context"
	"errors"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Logs for the site's diagnostics. The agent keeps its own on disk too
// (Docker's copy can't be read while Docker is stuck), and a server's come from
// its files, which also works for one that has no container any more.

const (
	agentLogMax  = 5 << 20 // bytes in one of the agent's two log files
	diagLinesMax = 2000
	diagReadMax  = 8 << 20 // bytes read from the end of a log
	diagLineMax  = 2000    // characters of one line
	diagWalkMax  = 12 * time.Second
)

// rotatingLog is a file that starts over when full, keeping the one before.
type rotatingLog struct {
	mu   sync.Mutex
	path string
	f    *os.File
	size int64
}

func newRotatingLog(path string) (*rotatingLog, error) {
	f, err := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return nil, err
	}
	l := &rotatingLog{path: path, f: f}
	if fi, err := f.Stat(); err == nil {
		l.size = fi.Size()
	}
	return l, nil
}

// Write never fails: a full disk mustn't stop the agent's normal log.
func (l *rotatingLog) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.size+int64(len(p)) > agentLogMax {
		if err := os.Rename(l.path, l.path+".1"); err == nil {
			if f, err := os.OpenFile(l.path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600); err == nil {
				l.f.Close()
				l.f, l.size = f, 0
			}
		}
	}
	n, _ := l.f.Write(p)
	l.size += int64(n)
	return len(p), nil
}

// lineFilter takes ?q= (any of the texts between |, whatever the case) and ?lines=.
type lineFilter struct {
	any []string
	max int
}

func lineFilterFrom(r *http.Request) lineFilter {
	f := lineFilter{max: 200}
	if n, err := strconv.Atoi(r.URL.Query().Get("lines")); err == nil && n > 0 {
		f.max = min(n, diagLinesMax)
	}
	for _, s := range strings.Split(strings.ToLower(r.URL.Query().Get("q")), "|") {
		if s = strings.TrimSpace(s); s != "" {
			f.any = append(f.any, s)
		}
	}
	return f
}

func (f lineFilter) fits(line string) bool {
	if len(f.any) == 0 {
		return true
	}
	line = strings.ToLower(line)
	return slices.ContainsFunc(f.any, func(s string) bool { return strings.Contains(line, s) })
}

// last is the newest lines of text that fit.
func (f lineFilter) last(text string) []string {
	out := []string{}
	for line := range strings.Lines(text) {
		if line = strings.TrimRight(line, "\r\n"); f.fits(line) {
			if len(line) > diagLineMax {
				line = strings.ToValidUTF8(line[:diagLineMax], "") + "…"
			}
			out = append(out, line)
		}
	}
	return out[max(0, len(out)-f.max):]
}

func readEnd(f *os.File, limit int64) string {
	if fi, err := f.Stat(); err == nil && fi.Size() > limit {
		_, _ = f.Seek(-limit, io.SeekEnd)
	}
	b, _ := io.ReadAll(io.LimitReader(f, limit))
	return string(b)
}

// diagLog is GET /diag/log?of=agent|web&q=&lines=: the agent's log, or on the main machine the site's.
func (a *agent) diagLog(w http.ResponseWriter, r *http.Request) {
	filter := lineFilterFrom(r)
	switch r.URL.Query().Get("of") {
	case "", "agent":
		var text strings.Builder
		for _, name := range []string{"agent.log.1", "agent.log"} {
			if f, err := os.Open(filepath.Join(a.stateDir, name)); err == nil {
				text.WriteString(readEnd(f, agentLogMax))
				f.Close()
			}
		}
		writeJSON(w, http.StatusOK, map[string]any{"lines": filter.last(text.String())})
	case "web":
		ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
		defer cancel()
		var text strings.Builder
		err := a.docker.Logs(ctx, "mchost-web-1", LogOptions{Tail: 5000, Timestamps: true}, func(line string) error {
			text.WriteString(line + "\n")
			return nil
		})
		if a.handleDockerErr(w, err) {
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"lines": filter.last(text.String())})
	default:
		writeError(w, http.StatusBadRequest, "of is agent or web")
	}
}

// diagRoot opens a server's files where Docker keeps volumes, without asking Docker.
func (a *agent) diagRoot(id string) (*os.Root, error) {
	if a.volumesDir == "" {
		return nil, errFilesOff
	}
	return os.OpenRoot(filepath.Join(a.volumesDir, containerName(id), "_data"))
}

type diagWorld struct {
	Path   string    `json:"path"`
	SizeMb int64     `json:"sizeMb"`
	Newest time.Time `json:"newestFile"` // when any of its files last changed
}

type diagFiles struct {
	Here         bool         `json:"here"` // the machine has files of this server
	SizeMb       int64        `json:"sizeMb"`
	Files        int          `json:"files"`
	Newest       time.Time    `json:"newestFile"`
	Partial      bool         `json:"partial,omitempty"` // it took too long: the numbers are of what was read
	Worlds       []*diagWorld `json:"worlds"`
	CrashReports []string     `json:"crashReports"` // newest first
	Backups      []backupInfo `json:"backups"`
}

// diagServerFiles is GET /diag/servers/{id}: what this machine holds of a
// server, whether or not the panel says it's here (a move can leave files behind).
func (a *agent) diagServerFiles(w http.ResponseWriter, r *http.Request) {
	id, ok := a.idFrom(w, r)
	if !ok {
		return
	}
	d := diagFiles{Worlds: []*diagWorld{}, CrashReports: []string{}, Backups: []backupInfo{}}
	if b, err := a.listBackups(id); err == nil && b != nil {
		d.Backups = b
	}
	root, err := a.diagRoot(id)
	if errors.Is(err, fs.ErrNotExist) {
		writeJSON(w, http.StatusOK, d)
		return
	} else if err != nil {
		writeFileError(w, err)
		return
	}
	defer root.Close()
	d.Here = true
	ctx, cancel := context.WithTimeout(r.Context(), diagWalkMax)
	defer cancel()
	d.walk(ctx, root)
	for _, c := range newestFiles(root, "crash-reports", ".txt") {
		d.CrashReports = append(d.CrashReports, c)
	}
	d.CrashReports = d.CrashReports[:min(len(d.CrashReports), 10)]
	writeJSON(w, http.StatusOK, d)
}

func (d *diagFiles) walk(ctx context.Context, root *os.Root) {
	var bytes int64
	sizes := map[*diagWorld]int64{}
	byDir := map[string]*diagWorld{}
	_ = fs.WalkDir(root.FS(), ".", func(name string, e fs.DirEntry, err error) error {
		if ctx.Err() != nil {
			d.Partial = true
			return fs.SkipAll
		}
		if err != nil {
			return nil
		}
		if e.IsDir() {
			if fi, err := root.Lstat(path.Join(name, "level.dat")); err == nil && fi.Mode().IsRegular() && len(d.Worlds) < 30 {
				world := &diagWorld{Path: name}
				byDir[name] = world
				d.Worlds = append(d.Worlds, world)
			}
			return nil
		}
		if !e.Type().IsRegular() {
			return nil
		}
		fi, err := e.Info()
		if err != nil {
			return nil
		}
		at := fi.ModTime().UTC().Truncate(time.Second)
		d.Files++
		bytes += fi.Size()
		if at.After(d.Newest) {
			d.Newest = at
		}
		for dir := path.Dir(name); ; dir = path.Dir(dir) {
			if world := byDir[dir]; world != nil {
				sizes[world] += fi.Size()
				if at.After(world.Newest) {
					world.Newest = at
				}
				break
			}
			if dir == "." {
				break
			}
		}
		return nil
	})
	d.SizeMb = bytes >> 20
	for world, n := range sizes {
		world.SizeMb = n >> 20
	}
}

// newestFiles are the plain files in a folder whose names end like that, newest first.
func newestFiles(root *os.Root, dir, suffix string) []string {
	f, err := root.Open(dir)
	if err != nil {
		return nil
	}
	defer f.Close()
	names, _ := f.Readdirnames(5000)
	type file struct {
		name string
		at   time.Time
	}
	var files []file
	for _, n := range names {
		if !strings.HasSuffix(n, suffix) {
			continue
		}
		if fi, err := root.Lstat(path.Join(dir, n)); err == nil && fi.Mode().IsRegular() {
			files = append(files, file{n, fi.ModTime()})
		}
	}
	slices.SortFunc(files, func(x, y file) int { return y.at.Compare(x.at) })
	out := make([]string, len(files))
	for i, f := range files {
		out[i] = f.name
	}
	return out
}

// diagServerLog is GET /diag/servers/{id}/log?file=latest|previous|crash|jvm&q=&lines=
// read from the server's files: only these logs, never a path from outside.
func (a *agent) diagServerLog(w http.ResponseWriter, r *http.Request) {
	id, ok := a.idFrom(w, r)
	if !ok {
		return
	}
	root, err := a.diagRoot(id)
	if err != nil {
		writeFileError(w, err)
		return
	}
	defer root.Close()
	name := ""
	first := func(dir, suffix, prefix string) {
		for _, n := range newestFiles(root, dir, suffix) {
			if strings.HasPrefix(n, prefix) {
				name = path.Join(dir, n)
				return
			}
		}
	}
	switch r.URL.Query().Get("file") {
	case "", "latest":
		name = "logs/latest.log"
	case "previous":
		first("logs", ".log.gz", "")
	case "crash":
		first("crash-reports", ".txt", "")
	case "jvm":
		first(".", ".log", "hs_err_pid")
	default:
		writeError(w, http.StatusBadRequest, "file is latest, previous, crash or jvm")
		return
	}
	// Only a plain file: opening a pipe someone put there would wait forever.
	fi, err := root.Lstat(name)
	if name == "" || err != nil || !fi.Mode().IsRegular() {
		writeError(w, http.StatusNotFound, "no such log")
		return
	}
	f, err := root.Open(name)
	if err != nil {
		writeFileError(w, err)
		return
	}
	defer f.Close()
	var text string
	if strings.HasSuffix(name, ".gz") {
		z, err := gzip.NewReader(f)
		if err != nil {
			writeError(w, http.StatusUnprocessableEntity, "can't unpack the log")
			return
		}
		b, _ := io.ReadAll(io.LimitReader(z, diagReadMax))
		text = string(b)
	} else {
		text = readEnd(f, diagReadMax)
	}
	filter := lineFilterFrom(r)
	lines := filter.last(text)
	if kind := r.URL.Query().Get("file"); (kind == "crash" || kind == "jvm") && len(filter.any) == 0 {
		// What went wrong is at the top of these.
		all := lineFilter{max: 1 << 20}.last(text)
		lines = all[:min(len(all), filter.max)]
	}
	writeJSON(w, http.StatusOK, map[string]any{"file": name, "modified": fi.ModTime().UTC().Truncate(time.Second), "lines": lines})
}
