package main

import (
	"context"
	"encoding/json"
	"log"
	"regexp"
	"slices"
	"strings"
	"time"
)

// A mod can list on Modrinth a required library that has no build for the
// server's loader and version: Spawn Animations for Fabric 1.21.8 requires
// Quilted Fabric API, which exists only for Quilt (2026-11-22, n8). The image
// then stops every start ("No matching files for VersionDependency(...,
// projectId=qvIfYCYJ, ...) of project 'Spawn Animations'"), though on Fabric
// the mod runs on Fabric API. Such a mod comes out of MODRINTH_PROJECTS (which
// resolves dependencies) and its jar goes in MODS (a plain download), so the
// server starts with it; if it really needs the library, Fabric's own check
// says so in the console.

// mcVersion is a concrete Minecraft version Modrinth lists builds for: 1.x
// and the year-based ones (26.3). Crystalsmp (Fabric 26.3, n8, 2026-11-30)
// crashed on every start with Zoomify, whose one jar is for Fabric and
// NeoForge and so lists NeoForge's Kotlin for Forge as required, because only
// 1.x versions were looked at here.
var mcVersion = regexp.MustCompile(`^(?:1\.\d+(?:\.\d+)?|[2-9]\d\.\d+(?:\.\d+)?)$`)

var noDepFiles = regexp.MustCompile(`No matching files for VersionDependency\([^)]*projectId=([A-Za-z0-9]+)[^)]*\) of project '([^']*)'`)

// unavailableDeps lists the projects the last start couldn't find a build of.
func unavailableDeps(lines []string) []string {
	var ids []string
	for _, line := range lines {
		if m := noDepFiles.FindStringSubmatch(line); m != nil {
			ids = appendNew(ids, m[1])
		}
	}
	return ids
}

// modsWithoutDeps moves the mods whose build needs one of deps from
// MODRINTH_PROJECTS to MODS, by their jar's URL. It returns the env unchanged
// when it can't tell (Modrinth unreachable, no concrete version).
func (a *agent) modsWithoutDeps(ctx context.Context, id string, env, deps []string) ([]string, []string) {
	if modrinthAPI == "" || len(deps) == 0 {
		return env, nil
	}
	m, ok := modEnvOf(env)
	if !ok {
		return env, nil
	}
	lookCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	f := m.fitter(lookCtx, id)
	listed, beta := m.listed, m.beta
	have := map[string]bool{}
	for _, entry := range strings.Split(listed, ",") {
		project, _, _ := strings.Cut(entry, ":")
		have[strings.TrimSuffix(project, "?")] = true
	}
	var keep, urls, moved, libs []string
	for _, entry := range strings.Split(listed, ",") {
		project, pin, _ := strings.Cut(entry, ":")
		project = strings.TrimSuffix(project, "?")
		if project == fabricAPI || project == "" {
			keep = append(keep, entry)
			continue
		}
		build, ok := pickBuild(f, project, pin, beta)
		file, hasFile := build.file()
		if !ok || !hasFile || !strings.HasPrefix(file.URL, "https://") || !needsAny(build, deps) {
			keep = append(keep, entry)
			continue
		}
		urls = append(urls, file.URL)
		moved = append(moved, project)
		// The libraries it needs that do exist here: as a plain download it gets
		// none of them (Zoomify on Fabric: Fabric Language Kotlin, YACL).
		for _, d := range build.Dependencies {
			if d.DependencyType == "required" && d.ProjectID != "" && !slices.Contains(deps, d.ProjectID) && !have[d.ProjectID] {
				have[d.ProjectID] = true
				libs = append(libs, d.ProjectID+"?")
			}
		}
	}
	if len(moved) == 0 {
		return env, nil
	}
	keep = append(keep, libs...)
	out := make([]string, 0, len(env)+1)
	hasMods := false
	for _, e := range env {
		switch {
		case strings.HasPrefix(e, "MODRINTH_PROJECTS="):
			e = "MODRINTH_PROJECTS=" + strings.Join(keep, ",")
		case strings.HasPrefix(e, "MODS="):
			hasMods = true
			for _, u := range urls {
				if !slices.Contains(strings.Split(strings.TrimPrefix(e, "MODS="), ","), u) {
					if e == "MODS=" {
						e += u
					} else {
						e += "," + u
					}
				}
			}
		}
		out = append(out, e)
	}
	if !hasMods {
		out = append(out, "MODS="+strings.Join(urls, ","))
	}
	log.Printf("heal %s: %s installed without Modrinth's dependency check (%s has no build here)", id, strings.Join(moved, ", "), strings.Join(deps, ", "))
	return out, moved
}

// pickBuild is the build the image would take: the pinned one, or the newest release (or beta).
func pickBuild(f *javaFitter, project, pin string, beta bool) (mrVersion, bool) {
	builds, err := f.versions(project)
	if err != nil {
		return mrVersion{}, false
	}
	for _, b := range builds {
		if pin != "" {
			if b.ID == pin || b.Number == pin {
				return b, true
			}
			continue
		}
		if b.VersionType == "release" || (beta && b.VersionType == "beta") {
			return b, true
		}
	}
	return mrVersion{}, false
}

func needsAny(b mrVersion, deps []string) bool {
	for _, d := range b.Dependencies {
		if d.DependencyType == "required" && slices.Contains(deps, d.ProjectID) {
			return true
		}
	}
	return false
}

// modEnv is what a mod server's env says about its mods.
type modEnv struct {
	loader, version, listed string
	beta                    bool // betas (or alphas) are taken too
}

// modEnvOf reads a mod loader server's env; false when there's nothing to look up
// (not a mod loader, no concrete version, no Modrinth mods).
func modEnvOf(env []string) (modEnv, bool) {
	var m modEnv
	for _, e := range env {
		switch {
		case strings.HasPrefix(e, "TYPE="):
			m.loader = strings.ToLower(strings.TrimPrefix(e, "TYPE="))
		case strings.HasPrefix(e, "VERSION="):
			m.version = strings.TrimPrefix(e, "VERSION=")
		case strings.HasPrefix(e, "MODRINTH_PROJECTS="):
			m.listed = strings.TrimPrefix(e, "MODRINTH_PROJECTS=")
		case e == betaMods || e == alphaMods:
			m.beta = true
		}
	}
	_, loader := loaderTypes[m.loader]
	return m, loader && mcVersion.MatchString(m.version) && m.listed != "" && modrinthAPI != ""
}

func (m modEnv) fitter(ctx context.Context, id string) *javaFitter {
	l, _ := json.Marshal([]string{m.loader})
	v, _ := json.Marshal([]string{m.version})
	return &javaFitter{ctx: ctx, server: id, loaders: string(l), version: string(v)}
}

// libsWithoutBuild are the required libraries of the listed mods (the builds the
// image would take) that Modrinth has no build of for the server's loader and
// version, so the image would stop the start on them ("No matching files for
// VersionDependency"). Nil when Modrinth doesn't answer.
func libsWithoutBuild(ctx context.Context, id string, env []string) []string {
	m, ok := modEnvOf(env)
	if !ok {
		return nil
	}
	f := m.fitter(ctx, id)
	checked := map[string]bool{fabricAPI: true}
	var missing []string
	for _, entry := range strings.Split(m.listed, ",") {
		project, pin, _ := strings.Cut(entry, ":")
		project = strings.TrimSuffix(project, "?")
		checked[project] = true
		if project == fabricAPI || project == "" {
			continue
		}
		build, ok := pickBuild(f, project, pin, m.beta)
		if !ok {
			continue
		}
		for _, d := range build.Dependencies {
			if d.DependencyType != "required" || d.ProjectID == "" || d.VersionID != "" || checked[d.ProjectID] || len(checked) > 40 {
				continue
			}
			checked[d.ProjectID] = true
			if vs, err := f.versions(d.ProjectID); err == nil && len(vs) == 0 {
				missing = append(missing, d.ProjectID)
			}
		}
		if ctx.Err() != nil {
			return nil
		}
	}
	return missing
}

// skipMissingLibs, before a mod server's container is made, installs the mods
// that list a library with no build here without Modrinth's dependency check
// (modsWithoutDeps), so the first start doesn't stop on it: a jar made for
// Fabric and NeoForge at once lists both loaders' libraries, and the one for
// the other loader never has a build for this one.
func (a *agent) skipMissingLibs(id string, env []string) []string {
	if _, ok := modEnvOf(env); !ok {
		return env
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	missing := libsWithoutBuild(ctx, id, env)
	if len(missing) == 0 {
		return env
	}
	out, _ := a.modsWithoutDeps(ctx, id, env, missing)
	return out
}

// A start that stopped on a library a mod needs and the server can't get, as
// the panel names it ("Zoomify" needs "Kotlin for Forge").
type missingLib struct {
	Mod string `json:"mod"`
	Lib string `json:"lib"`
}

var (
	// The image: "No matching files for VersionDependency(..., projectId=1vrSzlao, ...) of
	// project 'Zoomify': No files are available for the project 'Kotlin for Forge' for loader fabric ..."
	noDepFilesNamed = regexp.MustCompile(`of project '([^']*)': No files are available for the project '([^']*)'`)
	// Fabric: "Mod 'Zoomify' (zoomify) 2.17.1 requires any version of 'Kotlin' (kotlin), which is missing!"
	fabricNeeds = regexp.MustCompile(`Mod '([^']*)' \([^)]*\) \S+ requires .* of (?:'([^']*)' \()?([a-z0-9_.-]+)\)?, which is missing`)
	// NeoForge and Forge: "Mod ID: 'kotlinforforge', Requested by: 'zoomify', Expected range: ..., Actual version: '[MISSING]'"
	forgeNeeds = regexp.MustCompile(`Mod ID: '([^']*)', Requested by: '([^']*)'.*\[MISSING\]`)
)

// missingLibs reads, from the last start's log, which mods stopped it for want of a library.
func missingLibs(lines []string) []missingLib {
	var out []missingLib
	add := func(mod, lib string) {
		l := missingLib{Mod: mod, Lib: lib}
		if mod != "" && lib != "" && !slices.Contains(out, l) && len(out) < 8 {
			out = append(out, l)
		}
	}
	for _, line := range lines {
		if strings.Contains(line, "Done (") {
			out = nil
			continue
		}
		if m := noDepFilesNamed.FindStringSubmatch(line); m != nil {
			add(m[1], m[2])
		} else if m := noDepFiles.FindStringSubmatch(line); m != nil {
			add(m[2], m[1])
		}
		if m := fabricNeeds.FindStringSubmatch(line); m != nil {
			switch m[3] {
			case "minecraft", "java", "fabricloader", "fabric", "quilt_loader":
			default:
				lib := m[2]
				if lib == "" {
					lib = m[3]
				}
				add(m[1], lib)
			}
		}
		if m := forgeNeeds.FindStringSubmatch(line); m != nil {
			switch m[1] {
			case "minecraft", "forge", "neoforge", "java":
			default:
				add(m[2], m[1])
			}
		}
	}
	return out
}
