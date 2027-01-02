package main

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"
)

// badVersionType is what the agent set on every server built from 2.11.2026
// until 3.11.2026: the image's version lookup refuses it, so a server that
// takes its Minecraft version from its plugins (Skyblock, OneBlock…) stopped
// on every start ("Invalid value for option '--allowed-version-type'").
const badVersionType = "MODRINTH_PROJECTS_DEFAULT_VERSION_TYPE=alpha+"

// betaMods is what a mod loader gets (pluginEnv); alphaMods lets the image take
// alpha builds too, for a server with a mod that needs one that only ever came
// out as alphas: "FNaF Mod Showbiz Demo" needs Showbiz (wJ32u9Oq), all alphas,
// and the image stopped every start with NoApplicableVersionsException
// (2026-11-16). Only where the owner said yes in the panel (createRequest
// AlphaMods), since alphas may break a world: with alpha allowed the image
// takes a mod's newest alpha even when a release exists. Until 29.11.2026
// healEnv switched such a server to alphas by itself.
const (
	betaMods  = "MODRINTH_PROJECTS_DEFAULT_VERSION_TYPE=beta"
	alphaMods = "MODRINTH_PROJECTS_DEFAULT_VERSION_TYPE=alpha"
)

// lastStartAlphaOnly names the mods with only alpha builds the last start stopped on.
func (a *agent) lastStartAlphaOnly(ctx context.Context, id string) []string {
	var names []string
	a.lastStartHad(ctx, id, func(line string) bool {
		if needsAlpha(line) {
			if n := alphaOnlyName(line); n != "" && !slices.Contains(names, n) {
				names = append(names, n)
			}
		}
		return false
	})
	return names
}

// lastStartMissingLibs names the mods the last start stopped on for want of a library.
func (a *agent) lastStartMissingLibs(ctx context.Context, id string) []missingLib {
	var lines []string
	a.lastStartHad(ctx, id, func(line string) bool {
		lines = append(lines, line)
		return false
	})
	return missingLibs(lines)
}

// lastStartHad tells whether a line near the end of the server's log matches.
func (a *agent) lastStartHad(ctx context.Context, id string, match func(string) bool) bool {
	if a.docker == nil {
		return false
	}
	logCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	found := false
	_ = a.docker.Logs(logCtx, containerName(id), LogOptions{Tail: 300}, func(line string) error {
		found = found || match(line)
		return nil
	})
	return found
}

// javaTooNew is a jar (or its mixins) made for a newer Java than the server runs.
var javaTooNew = regexp.MustCompile(`UnsupportedClassVersionError|compiled by a more recent version of the Java Runtime|compatibility level JAVA_\d+ could not be set`)

// envKinds are the server kinds whose TYPE the image runs plugins or mods on.
var envKinds = map[string]string{"TYPE=FABRIC": "fabric", "TYPE=FORGE": "forge", "TYPE=NEOFORGE": "neoforge", "TYPE=PAPER": "vanilla"}

// refitEnv pins, in a built container's env, the plugin and mod builds that
// load on its Java (fitPluginEnv), for a server built before the agent could
// tell (EasyAuth's JAVA_25 mixins, javafit.go).
func refitEnv(id, image string, env []string) []string {
	req := &createRequest{ID: id}
	for _, e := range env {
		if k, ok := envKinds[e]; ok {
			req.Kind = k
		}
		if v, ok := strings.CutPrefix(e, "VERSION="); ok {
			req.Version = v
		}
	}
	if req.Kind == "" {
		return env
	}
	return fitPluginEnv(req, image, env)
}

// needsAlpha tells whether a log line is the image refusing a mod (or a mod's
// dependency) whose every build is an alpha, while it looked for betas or better.
func needsAlpha(line string) bool {
	if !strings.Contains(line, "NoApplicableVersionsException(") {
		return false
	}
	list, pref, ok := strings.Cut(line, "], versionType=VersionTypePref(versionType=")
	if !ok || strings.HasPrefix(pref, "alpha") {
		return false
	}
	_, list, ok = strings.Cut(list, "versions=[")
	if !ok {
		return false
	}
	types := versionTypeField.FindAllStringSubmatch(list, -1)
	if len(types) == 0 {
		return false
	}
	for _, t := range types {
		if t[1] != "alpha" {
			return false
		}
	}
	return true
}

var versionTypeField = regexp.MustCompile(`versionType=(\w+)\)`)

// alphaOnlyName is the name of the mod a needsAlpha line is about, from its
// first build ("Showbiz 0.5.3-alpha+1.21.1 (Fabric)" -> "Showbiz"), else its
// project: the image often has only the project's ID for a dependency.
func alphaOnlyName(line string) string {
	if m := buildName.FindStringSubmatch(line); m != nil {
		return strings.TrimSpace(m[1])
	}
	if m := projectRef.FindStringSubmatch(line); m != nil {
		return m[1] + m[2]
	}
	return ""
}

var (
	buildName  = regexp.MustCompile(`versions=\[Version\([^)]*?\bname=([^,]+?)\s+v?\d[^,]*, versionType=`)
	projectRef = regexp.MustCompile(`Project\([^)]*?\bid=([A-Za-z0-9]+)|projectRef=([A-Za-z0-9]+)`)
)

// healEnv rebuilds a stopped server's container whose env healedEnv puts
// right, with the same settings otherwise. Its world is in a named volume,
// which stays.
func (a *agent) healEnv(ctx context.Context, id string) {
	name := containerName(id)
	var c rawContainer
	if err := a.docker.call(ctx, http.MethodGet, "/containers/"+name+"/json", nil, nil, &c); err != nil || c.State.Running || c.Config == nil {
		return
	}
	env, _ := c.Config["Env"].([]any)
	var old []string
	for _, e := range env {
		if s, ok := e.(string); ok {
			old = append(old, s)
		}
	}
	fixed, why := healedEnv(old)
	// Free servers built when the sleep time was different get the current one.
	for i, e := range fixed {
		want := ""
		switch {
		case strings.HasPrefix(e, "AUTOSTOP_TIMEOUT_EST="):
			want = a.autostopEst()
		case strings.HasPrefix(e, "AUTOSTOP_TIMEOUT_INIT="):
			want = a.autostopInit()
		}
		if want != "" && e != want {
			fixed[i] = want
			if !strings.Contains(why, "sleep time") {
				if why != "" {
					why += ", "
				}
				why += "sleep time " + strings.TrimPrefix(a.autostopEst(), "AUTOSTOP_TIMEOUT_EST=") + "s"
			}
		}
	}
	// Built while this machine had no CurseForge key (or an old one): the
	// image can't install a CurseForge pack or mod ("API key is not set").
	if key := "CF_API_KEY=" + a.cfKey; a.cfKey != "" && slices.ContainsFunc(fixed, needsCFKey) && !slices.Contains(fixed, key) {
		fixed = append(slices.DeleteFunc(fixed, func(e string) bool { return strings.HasPrefix(e, "CF_API_KEY=") }), key)
		if why != "" {
			why += ", "
		}
		why += "with this machine's CurseForge key"
	}
	// Built with an option Java 8 doesn't know, which stops it before it starts.
	if image, _ := c.Config["Image"].(string); image == "itzg/minecraft-server:java8" {
		for i, e := range fixed {
			if strings.HasPrefix(e, "JVM_XX_OPTS=") && strings.Contains(e, periodicGC) {
				fixed[i] = strings.Replace(e, periodicGC, "", 1)
				if why != "" {
					why += ", "
				}
				why += "without a JVM option Java 8 doesn't know"
			}
		}
	}
	if missing := a.missingFabricMods(ctx, id, fixed); len(missing) > 0 {
		fixed = addProjects(fixed, missing)
		if why != "" {
			why += ", "
		}
		why += "with " + strings.Join(missing, ", ") + " a mod needs"
	}
	var noDeps []string
	a.lastStartHad(ctx, id, func(line string) bool {
		noDeps = append(noDeps, unavailableDeps([]string{line})...)
		return false
	})
	if refit, moved := a.modsWithoutDeps(ctx, id, fixed, noDeps); len(moved) > 0 {
		fixed = refit
		if why != "" {
			why += ", "
		}
		why += "with " + strings.Join(moved, ", ") + " installed without a library it lists but can't get here"
	}
	if image, _ := c.Config["Image"].(string); a.lastStartHad(ctx, id, javaTooNew.MatchString) {
		if refit := refitEnv(id, image, fixed); !slices.Equal(refit, fixed) {
			fixed = refit
			if why != "" {
				why += ", "
			}
			why += "with builds made for its Java"
		}
	}
	if names := a.lastStartUnknownPlayers(ctx, id); len(names) > 0 {
		if listed := offlineWhitelist(fixed, names); !slices.Equal(listed, fixed) {
			fixed = listed
			if why != "" {
				why += ", "
			}
			why += "whitelist " + strings.Join(names, ", ") + " by offline ID"
		}
	}
	props := a.ownerProperties(ctx, id)
	if kept, reason := keepFunctionLevel(fixed, functionLevel(props)); reason != "" {
		fixed = kept
		if why != "" {
			why += ", "
		}
		why += reason
	}
	if kept, reason := keepSimulation(fixed, numberProp(props, simulationProp)); reason != "" {
		fixed = kept
		if why != "" {
			why += ", "
		}
		why += reason
	}
	// Free servers built before they were the first the kernel kills. Those with
	// the older 500 aren't rebuilt: watchOOMScores raises it once they run.
	if labels, _ := c.Config["Labels"].(map[string]any); labels["mchost.autostop"] == "true" && c.HostConfig != nil {
		if adj, _ := c.HostConfig["OomScoreAdj"].(float64); int(adj) < freeOOMScoreAdj {
			c.HostConfig["OomScoreAdj"] = freeOOMScore
			if why != "" {
				why += ", "
			}
			why += "killed first when the machine runs out of memory"
		}
	}
	// Containers made by an older agent run its older scripts.
	if ep, _ := c.Config["Entrypoint"].([]any); len(ep) == 3 {
		if script, ok := ep[2].(string); ok {
			if fresh := refreshScripts(script); fresh != script {
				c.Config["Entrypoint"] = []any{ep[0], ep[1], fresh}
				if why != "" {
					why += ", "
				}
				why += "with the current start scripts"
			}
		}
	}
	if why == "" {
		return
	}
	c.Config["Env"] = fixed
	if err := a.remake(ctx, id, &c); err != nil {
		log.Printf("heal %s: %v", id, err)
		return
	}
	log.Printf("heal %s: rebuilt (%s)", id, why)
}

// rawContainer is a container's inspect answer, kept whole so it can be made again.
type rawContainer struct {
	ID              string `json:"Id"`
	Config          map[string]any
	HostConfig      map[string]any
	NetworkSettings struct{ Networks map[string]any }
	State           struct{ Running bool }
}

// remake replaces the server's container with one made from c, keeping its
// world (the volume stays). Docker no longer restarts it by itself (startqueue.go).
func (a *agent) remake(ctx context.Context, id string, c *rawContainer) error {
	name := containerName(id)
	spec := map[string]any{}
	for k, v := range c.Config {
		if k != "Hostname" { // the old container's ID; Docker gives the new one its own
			spec[k] = v
		}
	}
	if c.HostConfig != nil {
		c.HostConfig["RestartPolicy"] = restartPolicyNo
	}
	spec["HostConfig"] = c.HostConfig
	if len(c.NetworkSettings.Networks) > 0 {
		endpoints := map[string]any{}
		for net, ep := range c.NetworkSettings.Networks {
			m, _ := ep.(map[string]any)
			keep := map[string]any{}
			for _, k := range []string{"Aliases", "IPAMConfig", "Links", "DriverOpts"} {
				if m[k] != nil {
					keep[k] = m[k]
				}
			}
			endpoints[net] = keep
		}
		spec["NetworkingConfig"] = map[string]any{"EndpointsConfig": endpoints}
	}
	// By its ID: the panel may have replaced the container meanwhile (a start reads
	// logs for seconds before this), and its new one must not go back to the old type.
	if err := a.docker.RemoveContainer(ctx, cmp.Or(c.ID, name)); err != nil {
		return err
	}
	if err := a.docker.CreateContainer(ctx, name, spec); err != nil {
		return fmt.Errorf("making the container again failed: %w", err)
	}
	a.forgetServerList()
	return nil
}

// recreateContainer makes the server's container again from its own settings.
func (a *agent) recreateContainer(ctx context.Context, id, why string) error {
	var c rawContainer
	if err := a.docker.call(ctx, http.MethodGet, "/containers/"+containerName(id)+"/json", nil, nil, &c); err != nil {
		return err
	}
	if c.Config == nil {
		return errNotFound
	}
	if err := a.remake(ctx, id, &c); err != nil {
		log.Printf("remake %s: %v", id, err)
		return err
	}
	log.Printf("remade %s (%s)", containerName(id), why)
	return nil
}

// healedEnv is a container's env with what older agents set wrong put right,
// and why ("" when nothing needed changing):
//   - badVersionType goes: nothing on Paper, "beta" on a mod loader;
//   - a Fabric server gets Fabric API (pluginEnv). Containers built before
//     the agent added it to every Fabric server didn't have it, so a mod
//     uploaded in Files that needs it stopped every start ("requires any
//     version of fabric-api, which is missing": Disabilities, 2026-11-12).
func healedEnv(env []string) ([]string, string) {
	var why []string
	paper, fabric := false, false
	for _, s := range env {
		paper = paper || s == "TYPE=PAPER"
		fabric = fabric || s == "TYPE=FABRIC"
	}
	var fixed []string
	hasProjects, hasDeps := false, false
	for _, s := range env {
		switch {
		case s == badVersionType:
			why = append(why, "without alpha+")
			if !paper {
				fixed = append(fixed, "MODRINTH_PROJECTS_DEFAULT_VERSION_TYPE=beta")
			}
			continue
		case strings.HasPrefix(s, "MODRINTH_DOWNLOAD_DEPENDENCIES="):
			hasDeps = true
		case strings.HasPrefix(s, "MODRINTH_PROJECTS="):
			hasProjects = true
			if fabric && !hasFabricAPI(strings.TrimPrefix(s, "MODRINTH_PROJECTS=")) {
				if s == "MODRINTH_PROJECTS=" {
					s += fabricAPI + "?"
				} else {
					s += "," + fabricAPI + "?"
				}
				why = append(why, "with Fabric API")
			}
		}
		fixed = append(fixed, s)
	}
	if java(env) && !hasPrefix(env, "MAX_TICK_TIME=") {
		fixed = append(fixed, noWatchdog)
		why = append(why, "without the watchdog")
	}
	if fabric && !hasProjects {
		fixed = append(fixed, "MODRINTH_PROJECTS="+fabricAPI+"?")
		why = append(why, "with Fabric API")
	}
	if fabric && !hasDeps && len(why) > 0 {
		fixed = append(fixed, "MODRINTH_DOWNLOAD_DEPENDENCIES=required")
	}
	return fixed, strings.Join(why, ", ")
}

// noWatchdog turns off Minecraft's watchdog (max-tick-time), which kills the
// server when one tick takes over a minute. On our shared machines that
// happens with nobody playing: an empty Fabric 1.21.11 server on n5, its main
// thread idle and no chunk loaded, was killed with exit 1 and showed Awaria
// (2026-11-15), most likely because the machine stalled for a minute. The
// trade-off: a mod server that really hangs stays up until someone restarts
// it. Paper keeps its own watchdog (spigot.yml timeout-time).
const noWatchdog = "MAX_TICK_TIME=-1"

// java tells whether an env is a Java server's (only those get Aikar's flags).
func java(env []string) bool { return slices.Contains(env, "USE_AIKAR_FLAGS=true") }

func hasPrefix(env []string, prefix string) bool {
	for _, e := range env {
		if strings.HasPrefix(e, prefix) {
			return true
		}
	}
	return false
}

// hasFabricAPI tells whether an image project list has Fabric API, pinned or not.
func hasFabricAPI(list string) bool {
	for _, p := range strings.Split(list, ",") {
		p = strings.TrimSuffix(p, "?")
		if p == fabricAPI || strings.HasPrefix(p, fabricAPI+":") || p == "fabric-api" || strings.HasPrefix(p, "fabric-api:") {
			return true
		}
	}
	return false
}

// missingFabricMods are the mods Fabric last refused to start without
// ("Mod 'ViaVersion' (viaversion) ... requires version 0.4.14 or later of
// viafabric, which is missing!", Zebatmcpl 2026-11-12: ViaVersion uploaded in
// Files without ViaFabric) that Modrinth has for this server's loader and
// version, so the image downloads them. Fabric names them by mod ID, which
// for nearly every mod is its Modrinth slug; one Modrinth doesn't have, or
// has under another name, is left out.
func (a *agent) missingFabricMods(ctx context.Context, id string, env []string) []string {
	if modrinthAPI == "" || a.docker == nil {
		return nil
	}
	fabric, version, listed := false, "", ""
	for _, e := range env {
		switch {
		case e == "TYPE=FABRIC":
			fabric = true
		case strings.HasPrefix(e, "VERSION="):
			version = strings.TrimPrefix(e, "VERSION=")
		case strings.HasPrefix(e, "MODRINTH_PROJECTS="):
			listed = strings.TrimPrefix(e, "MODRINTH_PROJECTS=")
		}
	}
	if !fabric {
		return nil
	}
	logCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	var lines []string
	_ = a.docker.Logs(logCtx, containerName(id), LogOptions{Tail: 300}, func(line string) error {
		lines = append(lines, line)
		return nil
	})
	cancel()
	ids := missingModIDs(lines)
	if len(ids) == 0 {
		return nil
	}
	have := map[string]bool{}
	for _, p := range strings.Split(listed, ",") {
		p, _, _ = strings.Cut(strings.TrimSuffix(p, "?"), ":")
		have[strings.TrimSuffix(p, "?")] = true
	}
	lookCtx, cancel := context.WithTimeout(ctx, 6*time.Second)
	defer cancel()
	l, _ := json.Marshal([]string{"fabric"})
	f := &javaFitter{ctx: lookCtx, server: id, loaders: string(l)}
	if mcVersion.MatchString(version) {
		v, _ := json.Marshal([]string{version})
		f.version = string(v)
	}
	var out []string
	for _, mod := range ids {
		if have[mod] || len(out) >= 5 {
			continue
		}
		if vs, err := f.versions(mod); err == nil && len(vs) > 0 {
			out = append(out, mod)
		} else {
			log.Printf("heal %s: %s is missing but Modrinth has no build of it here (%v)", id, mod, err)
		}
	}
	return out
}

var (
	// "[HARD_DEP_NO_CANDIDATE viaversion 5.12.3-SNAPSHOT {depends viafabric @ [>=0.4.14]}"
	fabricNoCandidate = regexp.MustCompile(`HARD_DEP_NO_CANDIDATE \S+ \S+ \{depends ([a-z0-9_.-]+) @`)
	// "requires version 0.4.14 or later of viafabric, which is missing!"
	// "requires any version of 'Fabric API' (fabric-api), which is missing!"
	fabricMissing = regexp.MustCompile(`requires .* of (?:'[^']*' \()?([a-z0-9_.-]+)\)?, which is missing`)
)

// missingModIDs reads the mods the last start lacked; one that got to
// "Done (" later lacked nothing.
func missingModIDs(lines []string) []string {
	var ids []string
	for _, line := range lines {
		if strings.Contains(line, "Done (") {
			ids = nil
			continue
		}
		for _, re := range []*regexp.Regexp{fabricNoCandidate, fabricMissing} {
			if m := re.FindStringSubmatch(line); m != nil {
				switch m[1] {
				case "minecraft", "java", "fabricloader", "fabric", "quilt_loader":
				default:
					ids = appendNew(ids, m[1])
				}
			}
		}
	}
	return ids
}

// addProjects lists more optional projects for the image to download.
func addProjects(env []string, projects []string) []string {
	out := make([]string, 0, len(env)+1)
	done := false
	for _, e := range env {
		if list, ok := strings.CutPrefix(e, "MODRINTH_PROJECTS="); ok && !done {
			for _, p := range projects {
				if list != "" {
					list += ","
				}
				list += p + "?"
			}
			e, done = "MODRINTH_PROJECTS="+list, true
		}
		out = append(out, e)
	}
	if !done {
		out = append(out, "MODRINTH_PROJECTS="+strings.Join(projects, "?,")+"?")
	}
	return out
}

// needsCFKey tells an env entry that makes the image fetch from CurseForge:
// a CurseForge pack, or CurseForge mods on a mod loader.
func needsCFKey(e string) bool {
	return e == "TYPE=AUTO_CURSEFORGE" || (strings.HasPrefix(e, "CURSEFORGE_FILES=") && e != "CURSEFORGE_FILES=")
}
