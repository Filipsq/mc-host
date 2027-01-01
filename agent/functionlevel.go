package main

import (
	"context"
	"errors"
	"io"
	"io/fs"
	"log"
	"strconv"
	"strings"
)

// The level data pack functions run at (function-permission-level in
// server.properties, 2 in Minecraft) is the owner's to set in Files: some data
// packs need 3 or 4. It only reaches their own server, where the owner has the
// console anyway. Until 1.1.2027 every container carried level 2 in its env, so
// the image wrote 2 over the owner's value on each start ("Serwer klasowy").
const (
	functionLevelEnv  = "FUNCTION_PERMISSION_LEVEL="
	functionLevelProp = "function-permission-level"
	linksLevel        = 3 // what the transfer command needs (links.go)
)

// keepFunctionLevel is env with the owner's level from server.properties left
// standing: on a linked server the level is raised to at least linksLevel, on
// any other the image isn't told one. An env that changes nothing in the file
// stays as it is, so a server is only rebuilt when its owner's value differs.
func keepFunctionLevel(env []string, owner int) ([]string, string) {
	set, err := strconv.Atoi(envValue(env, strings.TrimSuffix(functionLevelEnv, "=")))
	if err != nil || owner == 0 {
		return env, ""
	}
	want := 0 // not told
	if set >= linksLevel {
		want = max(linksLevel, owner)
	}
	if set == owner || set == want {
		return env, ""
	}
	var out []string
	for _, e := range env {
		if !strings.HasPrefix(e, functionLevelEnv) {
			out = append(out, e)
		}
	}
	if want > 0 {
		out = append(out, functionLevelEnv+strconv.Itoa(want))
	}
	return out, "with the owner's " + functionLevelProp
}

// functionLevel is the level in the text of a server.properties; 0 if it has none that Minecraft takes.
func functionLevel(props string) int {
	level := 0
	for _, line := range strings.Split(props, "\n") {
		if k, v, ok := strings.Cut(line, "="); ok && strings.TrimSpace(k) == functionLevelProp {
			level, _ = strconv.Atoi(strings.TrimSpace(v)) // the last one counts, as in Java
		}
	}
	if level < 1 || level > 4 {
		return 0
	}
	return level
}

// ownerFunctionLevel is functionLevel of the server's file; 0 if it can't be read.
func (a *agent) ownerFunctionLevel(ctx context.Context, id string) int {
	if a.volumesDir == "" || a.docker == nil {
		return 0
	}
	s, err := a.openFiles(ctx, id)
	if err != nil {
		return 0
	}
	defer s.Close()
	props, err := s.readProperties()
	if err != nil {
		return 0
	}
	return functionLevel(props)
}

func (s *serverFiles) readProperties() (string, error) {
	f, err := s.root.Open("server.properties")
	if err != nil {
		return "", err
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, 1<<20))
	return string(b), err
}

// dropLinksLevel puts a server that is no longer linked back at Minecraft's
// own level. A level the owner set above ours stays.
func (s *serverFiles) dropLinksLevel() {
	props, err := s.readProperties()
	if err != nil {
		if !errors.Is(err, fs.ErrNotExist) {
			log.Printf("function level %s: %v", s.id, err)
		}
		return
	}
	if functionLevel(props) != linksLevel {
		return
	}
	lines := strings.Split(props, "\n")
	for i, line := range lines {
		if k, _, ok := strings.Cut(line, "="); ok && strings.TrimSpace(k) == functionLevelProp {
			lines[i] = functionLevelProp + "=2"
		}
	}
	if _, err := s.writeFile("server.properties", strings.NewReader(strings.Join(lines, "\n"))); err != nil {
		log.Printf("function level %s: %v", s.id, err)
	}
}
