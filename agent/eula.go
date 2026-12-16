package main

import (
	"context"
	"errors"
	"io"
	"io/fs"
	"log"
	"slices"
	"strings"
)

// fixEula makes sure a Java server's eula.txt accepts Minecraft's EULA. The
// image writes it only when there is none (EULA=TRUE is set on every Java
// server: the owner accepted the EULA when making it), so a file left with
// "eula=false" or emptied stops every start with "You need to agree to the
// EULA". That happened to Anarchix on n8 after the machine ran out of memory
// on 2026-12-16; uploaded server folders can carry one too.
func (a *agent) fixEula(ctx context.Context, id string) {
	if a.volumesDir == "" || a.docker == nil {
		return
	}
	info, err := a.docker.InspectContainer(ctx, containerName(id))
	if err != nil || !slices.Contains(info.Config.Env, "EULA=TRUE") {
		return
	}
	s, err := a.openFiles(ctx, id)
	if err != nil {
		return
	}
	defer s.Close()
	f, err := s.root.Open("eula.txt")
	if errors.Is(err, fs.ErrNotExist) {
		return // the image writes it
	} else if err != nil {
		return
	}
	body, err := io.ReadAll(io.LimitReader(f, 64<<10))
	f.Close()
	if err != nil || eulaAccepted(string(body)) {
		return
	}
	if _, err := s.writeFile("eula.txt", strings.NewReader("# Accepted by the server's owner when creating it on mchosting.pl\neula=true\n")); err != nil {
		log.Printf("eula %s: %v", id, err)
		return
	}
	log.Printf("eula %s: eula.txt didn't accept the EULA, set eula=true", id)
}

// eulaAccepted tells whether an eula.txt says eula=true, as Minecraft reads it.
func eulaAccepted(body string) bool {
	for line := range strings.SplitSeq(body, "\n") {
		key, value, ok := strings.Cut(strings.TrimSpace(line), "=")
		if ok && strings.TrimSpace(key) == "eula" {
			return strings.EqualFold(strings.TrimSpace(value), "true")
		}
	}
	return false
}
