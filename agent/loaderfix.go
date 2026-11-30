package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"regexp"
	"slices"
	"strings"
	"time"
)

// A Forge (or NeoForge) install that lost files: the image keeps a note that
// it installed the loader (.forge-manifest.json, .neoforge-manifest.json in
// /data) and skips the installer while that note names the same versions, so
// with libraries missing the server stops on every start before it loads a
// world:
//
//	Missing required library: net/minecraftforge/...
//	Error: Could not find or load main class cpw.mods.bootstraplauncher.BootstrapLauncher
//
// Seen 2026-11-30 on two servers (Forge 1.21.1 on n8, Forge 1.20.1 on n9).
// fixBrokenLoader drops the note and the loader's own libraries, so the image
// runs the installer again on the next start, which downloads them anew. The
// world, mods and configs stay.
var brokenLoaderLine = regexp.MustCompile(`Missing required library|Could not find or load main class (?:cpw\.mods\.|net\.minecraftforge\.|net\.neoforged\.)|Unable to access jarfile \S*(?:forge|neoforge)\S*\.jar`)

// brokenLoader tells whether the last start (after the last full one) stopped
// on a loader install with missing files.
func brokenLoader(lines []string) bool {
	for i := len(lines) - 1; i >= 0; i-- {
		if strings.Contains(lines[i], "Done (") {
			lines = lines[i+1:]
			break
		}
	}
	return slices.ContainsFunc(lines, brokenLoaderLine.MatchString)
}

// loaderLibraries are the folders the Forge and NeoForge installers fill with
// the loader itself; other libraries (Minecraft's, Paper's) stay, and the
// installer checks and downloads again whatever of them it needs.
var loaderLibraries = []string{"libraries/net/minecraftforge", "libraries/net/neoforged", "libraries/cpw/mods"}

// loaderNote tells whether a file in /data is the image's note that it
// installed Forge or NeoForge (.forge-manifest.json, .neoforge-manifest.json;
// older images: .forge-installed-<version>).
func loaderNote(name string) bool {
	n := strings.ToLower(name)
	return strings.HasPrefix(n, ".") && strings.Contains(n, "forge") && (strings.Contains(n, "manifest") || strings.Contains(n, "installed"))
}

// fixBrokenLoader makes the image install Forge or NeoForge again when the
// last start stopped on its missing files (brokenLoader), or when the owner
// asked for it (the "reinstall-loader" marker). Called before each start.
func (a *agent) fixBrokenLoader(ctx context.Context, id string) {
	if a.volumesDir == "" || a.docker == nil {
		return
	}
	asked := a.hasMarker(id, "reinstall-loader")
	if !asked {
		logCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
		var lines []string
		_ = a.docker.Logs(logCtx, containerName(id), LogOptions{Tail: 400}, func(line string) error {
			lines = append(lines, line)
			return nil
		})
		cancel()
		if !brokenLoader(lines) {
			return
		}
	}
	s, err := a.openFiles(ctx, id)
	if err != nil {
		return
	}
	defer s.Close()
	var removed []string
	if d, err := s.root.Open("."); err == nil {
		entries, _ := d.ReadDir(-1)
		d.Close()
		for _, e := range entries {
			if e.Type().IsRegular() && loaderNote(e.Name()) {
				if err := s.root.Remove(e.Name()); err == nil {
					removed = append(removed, e.Name())
				}
			}
		}
	}
	for _, dir := range loaderLibraries {
		if _, err := s.root.Stat(dir); err != nil {
			continue
		}
		if err := s.root.RemoveAll(dir); err != nil {
			log.Printf("loader fix %s: %s: %v", id, dir, err)
			continue
		}
		removed = append(removed, dir)
	}
	if asked {
		_ = os.Remove(a.markerPath(id, "reinstall-loader"))
	}
	if len(removed) > 0 {
		log.Printf("loader fix %s: the loader install was missing files, removed %s so the image installs it again", id, strings.Join(removed, ", "))
	}
}

// reinstallLoader is the panel's "Zainstaluj Forge od nowa": the next start
// installs the loader again (fixBrokenLoader), whatever its last log says.
// The panel starts the server itself; a running server is refused, since its
// files are in use.
func (a *agent) reinstallLoader(w http.ResponseWriter, r *http.Request) {
	id, ok := a.idFrom(w, r)
	if !ok {
		return
	}
	info, err := a.docker.InspectContainer(r.Context(), containerName(id))
	if a.handleDockerErr(w, err) {
		return
	}
	if info.State.Status == "running" || info.State.Status == "restarting" {
		writeError(w, http.StatusConflict, "running")
		return
	}
	a.setMarker(id, "reinstall-loader")
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
