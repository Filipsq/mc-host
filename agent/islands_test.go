package main

import (
	"archive/zip"
	"context"
	"crypto/sha1"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestPrepareIslands(t *testing.T) {
	_, a, data := filesAgent(t)
	cfg := filepath.Join(data, "plugins", "BentoBox", "addons", "AOneBlock", "config.yml")

	// A plain server gets nothing.
	a.prepareIslands(context.Background(), "abc12345", "vanilla")
	if _, err := os.Stat(filepath.Join(data, "plugins")); err == nil {
		t.Fatal("vanilla server got island settings")
	}

	// A new OneBlock server: just the setting, for BentoBox to fill in.
	a.prepareIslands(context.Background(), "abc12345", "oneblock")
	if b, _ := os.ReadFile(cfg); string(b) != islandsConfig {
		t.Fatalf("new config = %q", b)
	}

	// The owner turns it off again: it stays off.
	os.WriteFile(cfg, []byte("mine"), 0o644)
	a.prepareIslands(context.Background(), "abc12345", "oneblock")
	if b, _ := os.ReadFile(cfg); string(b) != "mine" {
		t.Fatalf("owner's settings changed: %q", b)
	}

	// A Skyblock server that already ran: the setting BentoBox wrote is switched on, nothing else changes.
	written := `island:
  max-team-size: 4
  create-island-on-first-login:
    # Toggles the automatic island creation upon the player's first login on your server.
    # If set to false, this will disable this feature entirely.
    # Added since 1.9.0.
    enable: false
    # Island creation can be delayed.
    delay: 5
    abort-on-logout: true
  reset:
    # disabled features
    enable: false
`
	sky := filepath.Join(data, "plugins", "BentoBox", "addons", "BSkyBlock", "config.yml")
	os.MkdirAll(filepath.Dir(sky), 0o755)
	os.WriteFile(sky, []byte(written), 0o644)
	a.prepareIslands(context.Background(), "abc12345", "skyblock")
	b, _ := os.ReadFile(sky)
	want := strings.Replace(written, "    enable: false\n    # Island", "    enable: true\n    # Island", 1)
	if string(b) != want {
		t.Fatalf("patched config:\n%s", b)
	}
	if _, err := os.Stat(filepath.Join(filepath.Dir(sky), ".mchost-first-login")); err != nil {
		t.Fatal("no marker, so it would be switched on again after the owner turns it off")
	}
}

func TestIslandsContainer(t *testing.T) {
	a := &agent{}
	for kind, want := range map[string]bool{"vanilla": false, "skyblock": true, "oneblock": true, "fabric": false} {
		req := createRequest{ID: "abc12345", Name: "Wyspa", Edition: "JAVA", MemoryMb: 2048, CPUs: 1, Port: 30001, Hostname: "wyspa.mchost.pl", Kind: kind}
		if err := req.validate(); err != nil {
			t.Fatal(err)
		}
		spec := a.containerSpec(req, imageFor(req.Edition, req.Version, req.Kind))
		env := strings.Join(spec["Env"].([]string), "\n")
		ep, _ := spec["Entrypoint"].([]string)
		if got := strings.Contains(env, "PRE_START_SCRIPT="+addonsScriptPath) && len(ep) == 3; got != want {
			t.Errorf("%s: add-on mover = %v, want %v (entrypoint %q)", kind, got, want, ep)
		}
		if want && (!strings.Contains(ep[2], addonsScript) || !strings.HasSuffix(ep[2], "exec /image/scripts/start\n")) {
			t.Errorf("%s: entrypoint must write the script and start the image as usual:\n%s", kind, ep[2])
		}
	}
}

func TestAddonsScript(t *testing.T) {
	if _, err := exec.LookPath("bash"); err != nil {
		t.Skip("no bash")
	}
	dir := t.TempDir()
	plugins := filepath.Join(dir, "plugins")
	addons := filepath.Join(plugins, "BentoBox", "addons")
	os.MkdirAll(addons, 0o755)
	jar := func(name string, entries ...string) {
		f, err := os.Create(filepath.Join(plugins, name))
		if err != nil {
			t.Fatal(err)
		}
		z := zip.NewWriter(f)
		for _, e := range entries {
			w, _ := z.Create(e)
			w.Write([]byte("name: " + strings.SplitN(name, "-", 2)[0] + "\n"))
		}
		z.Close()
		f.Close()
	}
	run := func() string {
		cmd := exec.Command("bash", "-c", addonsScript)
		cmd.Dir = dir
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("%v: %s", err, out)
		}
		return string(out)
	}
	list := func(d string) string {
		var names []string
		entries, _ := os.ReadDir(d)
		for _, e := range entries {
			if !e.IsDir() {
				names = append(names, e.Name())
			}
		}
		return strings.Join(names, " ")
	}

	jar("BentoBox-3.10.0.jar", "plugin.yml", "world/bentobox/bentobox/BentoBox.class")
	jar("AOneBlock-1.22.0.jar", "addon.yml", "plugin.yml", "world/bentobox/aoneblock/AOneBlock.class")
	jar("Level-2.21.0.jar", "addon.yml", "plugin.yml", "world/bentobox/level/Level.class")
	jar("AuthMe-5.6.0.jar", "plugin.yml", "fr/xephi/authme/addon.yml.bak")
	os.WriteFile(filepath.Join(addons, "Mine.jar"), []byte("the owner's"), 0o644)
	out := run()
	if !strings.Contains(out, "AOneBlock-1.22.0.jar moved") {
		t.Errorf("output: %s", out)
	}
	if got := list(plugins); got != "AuthMe-5.6.0.jar BentoBox-3.10.0.jar" {
		t.Errorf("left in plugins: %s", got)
	}
	if got := list(addons); got != ".mchost-moved AOneBlock-1.22.0.jar Level-2.21.0.jar Mine.jar" {
		t.Errorf("in addons: %s", got)
	}

	// The next start downloads a newer AOneBlock (and no longer Level): the old ones go.
	jar("AOneBlock-1.23.0.jar", "addon.yml", "plugin.yml", "world/bentobox/aoneblock/AOneBlock.class")
	run()
	if got := list(addons); got != ".mchost-moved AOneBlock-1.23.0.jar Mine.jar" {
		t.Errorf("after an update: %s", got)
	}

	// A start that downloaded nothing keeps what's there.
	run()
	if got := list(addons); got != ".mchost-moved AOneBlock-1.23.0.jar Mine.jar" {
		t.Errorf("after a start with nothing new: %s", got)
	}
}

// islandServer is an island server's folder and a stand-in Modrinth for addonsScript.
type islandServer struct {
	t        *testing.T
	dir, bin string
	env      []string
}

func newIslandServer(t *testing.T) *islandServer {
	t.Helper()
	for _, tool := range []string{"bash", "unzip", "jq", "sha1sum"} {
		if _, err := exec.LookPath(tool); err != nil {
			t.Skip("no " + tool)
		}
	}
	s := &islandServer{t: t, dir: t.TempDir(), bin: t.TempDir()}
	os.MkdirAll(filepath.Join(s.dir, "plugins", "BentoBox", "addons"), 0o755)
	// Modrinth's answers are files in bin: <project> and the jars by name. Without one it doesn't answer.
	os.WriteFile(filepath.Join(s.bin, "curl"), []byte(`#!/bin/bash
url="${@: -1}"; out=; prev=
for a in "$@"; do [ "$prev" = -o ] && out=$a; prev=$a; done
[ -n "$out" ] && { echo "$url" >>"$BIN/log"; cp "$BIN/${url##*/}" "$out"; exit; }
id=${url#*/project/}; id=${id%%/*}
[ -f "$BIN/$id" ] || exit 22
versions=$(sed 's/.*game_versions=//; s/%22/"/g; s/%5B/[/g; s/%5D/]/g' <<<"$url")
jq --argjson v "$versions" 'map(select(.game_versions | any(. as $g | $v | index($g))))' "$BIN/$id"
`), 0o755)
	// The version the image would take ("now"), and the one all the listed projects have when ours are required.
	os.WriteFile(filepath.Join(s.bin, "mc-image-helper"), []byte(`#!/bin/bash
case "${@: -1}" in *OWzL9XSJ\?*) cat "$BIN/now" ;; *) cat "$BIN/all" ;; esac
`), 0o755)
	s.env = append(os.Environ(), "PATH="+s.bin+":"+os.Getenv("PATH"), "BIN="+s.bin, "VERSION=26.4.1",
		"MODRINTH_PROJECTS=bentobox,bskyblock,viaversion?,OWzL9XSJ?,XtkUkQ7A?,P08aFayx?")
	return s
}

func (s *islandServer) jar(path, name, version string) {
	s.t.Helper()
	f, err := os.Create(path)
	if err != nil {
		s.t.Fatal(err)
	}
	z := zip.NewWriter(f)
	w, _ := z.Create("addon.yml")
	w.Write([]byte("name: " + name + "\nversion: " + version + "\n"))
	z.Close()
	f.Close()
}

// build puts a release on the stand-in Modrinth, as its project's newest.
func (s *islandServer) build(project, name, version string, gameVersions ...string) {
	file := name + "-" + version + ".jar"
	s.jar(filepath.Join(s.bin, file), name, version)
	b, _ := os.ReadFile(filepath.Join(s.bin, file))
	var list []any
	if old, err := os.ReadFile(filepath.Join(s.bin, project)); err == nil {
		json.Unmarshal(old, &list)
	}
	list = append(list, map[string]any{"version_number": version, "version_type": "release", "date_published": fmt.Sprintf("2026-12-%02d", len(list)+1),
		"game_versions": gameVersions, "files": []any{map[string]any{"primary": true, "url": "https://cdn/" + file, "filename": file,
			"hashes": map[string]string{"sha1": fmt.Sprintf("%x", sha1.Sum(b))}}}})
	out, _ := json.Marshal(list)
	os.WriteFile(filepath.Join(s.bin, project), out, 0o644)
}

// image is what the image does before the script: its downloads in plugins/, and its list of them.
func (s *islandServer) image(addons ...string) {
	files := []string{}
	for _, a := range addons {
		name, version, _ := strings.Cut(a, " ")
		file := "plugins/" + name + "-" + version + ".jar"
		s.jar(filepath.Join(s.dir, file), name, version)
		files = append(files, file)
	}
	b, _ := json.Marshal(map[string]any{"files": files})
	os.WriteFile(filepath.Join(s.dir, ".modrinth-manifest.json"), b, 0o644)
}

func (s *islandServer) run(args ...string) string {
	s.t.Helper()
	script := filepath.Join(s.bin, "mchost-addons")
	os.WriteFile(script, []byte(addonsScript), 0o755)
	cmd := exec.Command("bash", append([]string{script}, args...)...)
	cmd.Dir, cmd.Env = s.dir, s.env
	var errs strings.Builder
	cmd.Stderr = &errs
	out, err := cmd.Output()
	if err != nil {
		s.t.Fatalf("%v: %s%s", err, out, errs.String())
	}
	s.t.Log(string(out) + errs.String())
	return strings.TrimSpace(string(out))
}

func (s *islandServer) addons() string {
	var names []string
	entries, _ := os.ReadDir(filepath.Join(s.dir, "plugins", "BentoBox", "addons"))
	for _, e := range entries {
		if e.Name() != ".mchost-moved" {
			names = append(names, e.Name())
		}
	}
	return strings.Join(names, " ")
}

func (s *islandServer) want(when, addons string) {
	s.t.Helper()
	if got := s.addons(); got != addons {
		s.t.Errorf("%s: %s\nwant %s", when, got, addons)
	}
}

// Paper 26.4.1 came out and Level, Challenges and Warps had builds for 26.4 only.
func TestAddonsScriptTakesTheFamilysBuild(t *testing.T) {
	s := newIslandServer(t)
	s.build("OWzL9XSJ", "Level", "2.32.0", "26.3")
	s.build("OWzL9XSJ", "Level", "2.33.0", "26.3", "26.4")
	s.build("XtkUkQ7A", "Challenges", "1.10.1", "26.4")
	s.build("P08aFayx", "Warps", "1.19.1", "26.3")
	s.image("BSkyBlock 1.21.1")
	out := s.run()
	s.want("first start", "BSkyBlock-1.21.1.jar Challenges-1.10.1.jar Level-2.33.0.jar")
	if !strings.Contains(out, "Warps has no build for Minecraft 26.4.1 yet") {
		t.Errorf("no word on the skipped add-on: %s", out)
	}

	// The next start downloads nothing again.
	os.Remove(filepath.Join(s.bin, "log"))
	s.image("BSkyBlock 1.21.1")
	s.run()
	s.want("second start", "BSkyBlock-1.21.1.jar Challenges-1.10.1.jar Level-2.33.0.jar")
	if b, err := os.ReadFile(filepath.Join(s.bin, "log")); err == nil {
		t.Errorf("downloaded again: %s", b)
	}

	// Modrinth doesn't answer: they stay.
	level, _ := os.ReadFile(filepath.Join(s.bin, "OWzL9XSJ"))
	os.Remove(filepath.Join(s.bin, "OWzL9XSJ"))
	s.image("BSkyBlock 1.21.1")
	s.run()
	s.want("Modrinth down", "BSkyBlock-1.21.1.jar Challenges-1.10.1.jar Level-2.33.0.jar")
	os.WriteFile(filepath.Join(s.bin, "OWzL9XSJ"), level, 0o644)

	// Level's build for 26.4.1 is out: the image brings it, and it replaces ours.
	s.build("OWzL9XSJ", "Level", "2.34.0", "26.4", "26.4.1")
	s.image("BSkyBlock 1.21.1", "Level 2.34.0")
	s.run()
	s.want("official build", "BSkyBlock-1.21.1.jar Challenges-1.10.1.jar Level-2.34.0.jar")

	// The owner takes Level and Challenges off the server.
	s.env = append(s.env, "MODRINTH_PROJECTS=bentobox,bskyblock,P08aFayx?")
	s.image("BSkyBlock 1.21.1")
	s.run()
	s.want("taken off", "BSkyBlock-1.21.1.jar")

	// 1.21.1 and 1.21.11 aren't a family.
	s.env = append(s.env, "MODRINTH_PROJECTS=bentobox,bskyblock,OWzL9XSJ?", "VERSION=1.21.11")
	s.build("OWzL9XSJ", "Level", "2.20.0", "1.21", "1.21.1")
	s.image("BSkyBlock 1.21.1")
	s.run()
	s.want("old version", "BSkyBlock-1.21.1.jar")
}

func TestAddonsScriptKeepsUploads(t *testing.T) {
	s := newIslandServer(t)
	s.build("OWzL9XSJ", "Level", "2.33.0", "26.4")
	s.env = append(s.env, "MODRINTH_PROJECTS=bentobox,bskyblock,OWzL9XSJ?")
	plugins := filepath.Join(s.dir, "plugins")
	// Uploaded by hand under "Wgraj własny plugin .jar": Level, and one we know nothing about.
	s.image("BSkyBlock 1.21.1")
	s.jar(filepath.Join(plugins, "moj-level.jar"), "Level", "2.33.0")
	s.jar(filepath.Join(plugins, "Likes.jar"), "Likes", "2.5.0")
	s.run()
	s.want("upload", "BSkyBlock-1.21.1.jar Likes.jar moj-level.jar")
	// They used to be gone on the second start.
	s.image("BSkyBlock 1.21.1")
	s.run()
	s.want("second start", "BSkyBlock-1.21.1.jar Likes.jar moj-level.jar")
	// The same version from the image doesn't double it; a newer one takes its place.
	s.build("OWzL9XSJ", "Level", "2.34.0", "26.4.1")
	s.image("BSkyBlock 1.21.1", "Level 2.33.0")
	s.run()
	s.want("same version", "BSkyBlock-1.21.1.jar Likes.jar moj-level.jar")
	s.image("BSkyBlock 1.21.1", "Level 2.34.0")
	s.run()
	s.want("newer version", "BSkyBlock-1.21.1.jar Level-2.34.0.jar Likes.jar moj-level.jar.old")
	if left, _ := filepath.Glob(filepath.Join(plugins, "*.jar")); len(left) != 0 {
		t.Errorf("left in plugins: %v", left)
	}
}

func TestAddonsScriptPicksVersion(t *testing.T) {
	s := newIslandServer(t)
	set := func(name, v string) { os.WriteFile(filepath.Join(s.bin, name), []byte(v+"\n"), 0o644) }
	// The script works in /data; the test's folder stands in for it.
	version := func() string { return s.run("version") }
	s.build("OWzL9XSJ", "Level", "2.33.0", "26.4")
	s.build("XtkUkQ7A", "Challenges", "1.10.1", "26.4")
	s.build("P08aFayx", "Warps", "1.19.2", "26.4")
	set("all", "26.4")

	// A patch: their builds for the family do.
	set("now", "26.4.1")
	if got := version(); got != "26.4.1" {
		t.Errorf("patch: %q", got)
	}
	// A new family they aren't out for: a new server starts on the newest version they all have.
	set("now", "26.5")
	if got := version(); got != "26.4" {
		t.Errorf("new server: %q", got)
	}
	// A world that ran stays on its version, and never goes back.
	world := filepath.Join(s.dir, "world")
	os.MkdirAll(world, 0o755)
	if got := version(); got != "26.5" {
		t.Errorf("world of unknown version: %q", got)
	}
	for last, want := range map[string]string{"26.4.1": "26.4.1", "26.5": "26.5", "1.21.11": "26.5"} {
		os.WriteFile(filepath.Join(world, ".mchost-version"), []byte(last+"\n"), 0o644)
		if got := version(); got != want {
			t.Errorf("world from %s: %q, want %s", last, got, want)
		}
	}
	// They're out: everything moves on.
	os.WriteFile(filepath.Join(world, ".mchost-version"), []byte("26.4.1\n"), 0o644)
	for id, name := range map[string]string{"OWzL9XSJ": "Level", "XtkUkQ7A": "Challenges", "P08aFayx": "Warps"} {
		s.build(id, name, "9.0.0", "26.5")
	}
	if got := version(); got != "26.5" {
		t.Errorf("all out: %q", got)
	}
	// Modrinth doesn't answer: the image decides.
	os.WriteFile(filepath.Join(s.bin, "mc-image-helper"), []byte("#!/bin/sh\nexit 1\n"), 0o755)
	if got := version(); got != "" {
		t.Errorf("no answer: %q", got)
	}
}

func TestPackScriptRemovesExcludedMods(t *testing.T) {
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, "mods"), 0o755); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"missingmodschecker.jar", "missingmodschecker-1.0.1.jar", "ftbquestsfreezefix-fabric-1.0.0-1.20.1.jar", "Barsita-1.19.2-1.1.2.jar", "modernfix.jar"} {
		if err := os.WriteFile(filepath.Join(dir, "mods", name), nil, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	bin := t.TempDir() // offline: the Chunky download fails and is skipped
	if err := os.WriteFile(filepath.Join(bin, "curl"), []byte("#!/bin/sh\nexit 22\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command("bash", "-c", packScript)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "PATH="+bin+":"+os.Getenv("PATH"))
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("%v: %s", err, out)
	}
	left, _ := filepath.Glob(filepath.Join(dir, "mods", "*"))
	if len(left) != 1 || filepath.Base(left[0]) != "modernfix.jar" {
		t.Fatalf("mods left: %v", left)
	}
	// No mods folder yet (first start): still exits cleanly.
	cmd = exec.Command("bash", "-c", packScript)
	cmd.Dir = t.TempDir()
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("%v: %s", err, out)
	}
}

func TestPackScriptAddsMissingLibraries(t *testing.T) {
	dir := t.TempDir()
	mods := filepath.Join(dir, "mods")
	if err := os.MkdirAll(mods, 0o755); err != nil {
		t.Fatal(err)
	}
	jar := func(name, meta string) {
		f, err := os.Create(filepath.Join(mods, name))
		if err != nil {
			t.Fatal(err)
		}
		z := zip.NewWriter(f)
		if meta != "" {
			w, _ := z.Create("fabric.mod.json")
			w.Write([]byte(meta))
		}
		z.Close()
		f.Close()
	}
	jar("waystones.jar", `{"id": "waystones", "depends": {"balm-fabric": "*", "fabricloader": ">=0.14"}}`)
	jar("bop.jar", `{"id": "biomesoplenty", "depends": {"terrablender": "*", "minecraft": "1.20.1"}}`)
	jar("questing.jar", `{"id": "certain_questing_additions", "depends": {"ftbquests": "*", "architectury": "*"}}`)
	jar("ftbquests.jar", `{"id": "ftbquests", // not quite JSON
	}`)
	jar("arch.jar", `{"id": "architectury", "provides": ["architectury-api"]}`)
	jar("forge-only.jar", "")

	// A stand-in curl answers like Modrinth and FTB's Maven and logs what was fetched.
	bin := t.TempDir()
	fake := `#!/bin/bash
url="${@: -1}"; out=; prev=
for a in "$@"; do [ "$prev" = -o ] && out=$a; prev=$a; done
echo "$url" >>"$LOG"
case $url in
  *maven-metadata.xml) echo '<versions><version>2001.2.9</version><version>2001.2.13</version><version>2101.1.0</version></versions>' ;;
  *api.modrinth.com/v2/project/balm/*) echo '[{"files":[{"primary":true,"url":"https://cdn/balm-fabric-1.20.1-7.3.44.jar","filename":"balm-fabric-1.20.1-7.3.44.jar"}]}]' ;;
  *api.modrinth.com/v2/project/terrablender/*) echo '[]' ;;
  *api.modrinth.com/v2/project/chunky/*) echo '[{"files":[{"primary":true,"url":"https://cdn/Chunky-Fabric-1.3.146.jar","filename":"Chunky-Fabric-1.3.146.jar"}]}]' ;;
  *) echo jar >"$out" ;;
esac
`
	if err := os.WriteFile(filepath.Join(bin, "curl"), []byte(fake), 0o755); err != nil {
		t.Fatal(err)
	}
	log := filepath.Join(bin, "log")
	cmd := exec.Command("bash", "-c", packScript)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "PATH="+bin+":"+os.Getenv("PATH"), "VERSION=1.20.1", "LOG="+log)
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("%v: %s", err, out)
	}
	for _, name := range []string{"balm-fabric-1.20.1-7.3.44.jar", "ftb-library-fabric-2001.2.13.jar", "ftb-teams-fabric-2001.2.13.jar", "Chunky-Fabric-1.3.146.jar"} {
		if _, err := os.Stat(filepath.Join(mods, name)); err != nil {
			t.Errorf("%s not added: %s", name, out)
		}
	}
	if !strings.Contains(string(out), "could not download terrablender for 1.20.1") {
		t.Errorf("no word on the missing terrablender: %s", out)
	}
	fetched, _ := os.ReadFile(log)
	if strings.Count(string(fetched), "project/balm/") != 1 || strings.Contains(string(fetched), "architectury") {
		t.Errorf("fetched:\n%s", fetched)
	}

	// Everything there now but TerraBlender: the next start only tries that again.
	os.Remove(log)
	jar("tb.jar", `{"id": "terrablender"}`)
	jar("balm-fabric-1.20.1-7.3.44.jar", `{"id": "balm-fabric"}`)
	jar("ftb-library-fabric-2001.2.13.jar", `{"id": "ftblibrary"}`)
	cmd = exec.Command("bash", "-c", packScript)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "PATH="+bin+":"+os.Getenv("PATH"), "VERSION=1.20.1", "LOG="+log)
	if out, err := cmd.CombinedOutput(); err != nil || strings.Contains(string(out), "added") {
		t.Fatalf("%v: %s", err, out)
	}
	if fetched, _ := os.ReadFile(log); len(fetched) != 0 {
		t.Errorf("fetched again:\n%s", fetched)
	}
}

func TestPackScriptRemovesModsForgeCouldNotLoad(t *testing.T) {
	dir := t.TempDir()
	for _, d := range []string{"mods", "crash-reports", "libraries/net/minecraftforge/forge"} {
		if err := os.MkdirAll(filepath.Join(dir, d), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	mods := []string{"TwilightCaveFix-1.0.0.jar", "ConnectorExtras-1.11.2+1.20.1.jar", "Audio Improvements v1.3.1 - Forge 1.20.1.jar", "clientkeys-1.0.jar", "jei.jar", "needsnewer.jar"}
	put := func() {
		for _, name := range mods {
			if err := os.WriteFile(filepath.Join(dir, "mods", name), nil, 0o644); err != nil {
				t.Fatal(err)
			}
		}
	}
	put()
	report := "-- MOD twilightfixes --\nDetails:\n\tMod File: /data/mods/TwilightCaveFix-1.0.0.jar\n\tFailure message: Mod twilightfixes requires twilightforest 4.3.2145 or above\n\t\tCurrently, twilightforest is not installed\n" +
		"-- MOD connectorextras_architectury_bridge --\nDetails:\n\tMod File: /data/mods/ConnectorExtras-1.11.2+1.20.1.jar#460!/META-INF/jarjar/architectury-bridge-1.11.2+1.20.1.jar\n\tFailure message: Mod connectorextras_architectury_bridge requires connectormod 1.0.0-beta.18 or above\n\t\tCurrently, connectormod is not installed\n" +
		"-- MOD audio --\nDetails:\n\tMod File: /data/mods/Audio Improvements v1.3.1 - Forge 1.20.1.jar\n\tFailure message: Mod audio requires flib 0.0.14 or above\n\t\tCurrently, flib is not installed\n" +
		"-- MOD clientkeys --\nDetails:\n\tMod File: /data/./mods/clientkeys-1.0.jar\n\tFailure message: Client Keys (clientkeys) has failed to load correctly\n\t\tjava.lang.RuntimeException: Attempted to load class net/minecraft/client/KeyMapping for invalid dist DEDICATED_SERVER\n" +
		"-- MOD newer --\nDetails:\n\tMod File: /data/mods/needsnewer.jar\n\tFailure message: Mod newer requires geckolib 4.5 or above\n\t\tCurrently, geckolib is 4.2\n"
	if err := os.WriteFile(filepath.Join(dir, "crash-reports", "crash-2026-10-20_06.26.21-fml.txt"), []byte(report), 0o644); err != nil {
		t.Fatal(err)
	}
	// Offline: the Chunky download fails and is skipped.
	bin := t.TempDir()
	if err := os.WriteFile(filepath.Join(bin, "curl"), []byte("#!/bin/sh\nexit 22\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	run := func(version string) string {
		cmd := exec.Command("bash", "-c", packScript)
		cmd.Dir = dir
		cmd.Env = append(os.Environ(), "MODRINTH_VERSION="+version, "PATH="+bin+":"+os.Getenv("PATH"))
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("%v: %s", err, out)
		}
		return string(out)
	}
	left := func() string {
		names, _ := filepath.Glob(filepath.Join(dir, "mods", "*"))
		for i, n := range names {
			names[i] = filepath.Base(n)
		}
		return strings.Join(names, ",")
	}

	out := run("bdRIjRgs")
	if got := left(); got != "jei.jar,needsnewer.jar" {
		t.Fatalf("mods left: %s\n%s", got, out)
	}
	// The image puts them back on the next start; they go again.
	put()
	run("bdRIjRgs")
	if got := left(); got != "jei.jar,needsnewer.jar" {
		t.Fatalf("mods left after the image put them back: %s", got)
	}
	// A new pack version may have what they need: they stay, and the old report is not read again.
	put()
	run("newver01")
	if got := left(); got != strings.Join([]string{"Audio Improvements v1.3.1 - Forge 1.20.1.jar", "ConnectorExtras-1.11.2+1.20.1.jar", "TwilightCaveFix-1.0.0.jar", "clientkeys-1.0.jar", "jei.jar", "needsnewer.jar"}, ",") {
		t.Fatalf("mods left on a new version: %s", got)
	}
}

// Better MC from Modrinth leaves FTB Quests and FTB Teams off the server, so the quest book stays empty.
func TestPackScriptAddsFTBQuests(t *testing.T) {
	for _, tool := range []string{"bash", "unzip", "jq"} {
		if _, err := exec.LookPath(tool); err != nil {
			t.Skip("no " + tool)
		}
	}
	dir := t.TempDir()
	mods := filepath.Join(dir, "mods")
	if err := os.MkdirAll(mods, 0o755); err != nil {
		t.Fatal(err)
	}
	f, _ := os.Create(filepath.Join(mods, "Quest Kill Task-0.2.0+1.20.1-fabric.jar"))
	z := zip.NewWriter(f)
	w, _ := z.Create("fabric.mod.json")
	w.Write([]byte(`{"id": "questkilltask", "depends": {"ftbquests": "*"}}`))
	z.Close()
	f.Close()
	os.WriteFile(filepath.Join(mods, "ftb-library-fabric-2001.2.13.jar"), []byte("jar"), 0o644)
	os.WriteFile(filepath.Join(mods, "chunky.jar"), []byte("jar"), 0o644)

	bin := t.TempDir()
	fake := `#!/bin/bash
url="${@: -1}"; out=; prev=
for a in "$@"; do [ "$prev" = -o ] && out=$a; prev=$a; done
echo "$url" >>"$LOG"
case $url in
  *ftb-quests-fabric/maven-metadata.xml) echo '<versions><version>2001.4.8</version><version>2001.4.13</version><version>2101.1.0</version></versions>' ;;
  *ftb-teams-fabric/maven-metadata.xml) echo '<versions><version>2001.3.0</version><version>2101.1.0</version></versions>' ;;
  *maven-metadata.xml) echo '<versions></versions>' ;;
  *) echo jar >"$out" ;;
esac
`
	os.WriteFile(filepath.Join(bin, "curl"), []byte(fake), 0o755)
	log := filepath.Join(bin, "log")
	run := func() string {
		cmd := exec.Command("bash", "-c", packScript)
		cmd.Dir = dir
		cmd.Env = append(os.Environ(), "PATH="+bin+":"+os.Getenv("PATH"), "VERSION=1.20.1", "LOG="+log)
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("%v: %s", err, out)
		}
		return string(out)
	}
	out := run()
	for _, name := range []string{"ftb-quests-fabric-2001.4.13.jar", "ftb-teams-fabric-2001.3.0.jar"} {
		if _, err := os.Stat(filepath.Join(mods, name)); err != nil {
			t.Errorf("%s not added: %s", name, out)
		}
	}
	if fetched, _ := os.ReadFile(log); strings.Contains(string(fetched), "ftb-library") {
		t.Errorf("FTB Library fetched though it's there:\n%s", fetched)
	}
	// The next start finds them by name and fetches nothing.
	os.Remove(log)
	if out := run(); strings.Contains(out, "added") {
		t.Errorf("added again: %s", out)
	}
	if fetched, _ := os.ReadFile(log); len(fetched) != 0 {
		t.Errorf("fetched again:\n%s", fetched)
	}
}

// The FTB mods a pack lists for players only go to the server too, in the players' builds.
func TestPackScriptCopiesPlayersFTBMods(t *testing.T) {
	for _, tool := range []string{"bash", "unzip", "jq"} {
		if _, err := exec.LookPath(tool); err != nil {
			t.Skip("no " + tool)
		}
	}
	dir := t.TempDir()
	mods := filepath.Join(dir, "mods")
	if err := os.MkdirAll(mods, 0o755); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"ftb-quests-fabric-2001.4.22.jar", "ftb-library-fabric-2001.2.13.jar", "ftb-teams-fabric-2001.3.2.jar", "chunky.jar"} {
		os.WriteFile(filepath.Join(mods, name), []byte("jar"), 0o644)
	}
	bin := t.TempDir()
	mrpack := filepath.Join(bin, "pack.mrpack")
	f, _ := os.Create(mrpack)
	z := zip.NewWriter(f)
	w, _ := z.Create("modrinth.index.json")
	w.Write([]byte(`{"files": [
		{"path": "mods/ftb-quests-fabric-2001.4.17.jar", "downloads": ["https://cdn/q.jar"], "env": {"client": "required", "server": "unsupported"}},
		{"path": "mods/ftb-library-fabric-2001.2.12.jar", "downloads": ["https://cdn/l.jar"]},
		{"path": "mods/ftb-teams-fabric-2001.3.2.jar", "downloads": ["https://cdn/t.jar"]},
		{"path": "mods/item-filters-fabric-2001.1.0-build.59.jar", "downloads": ["https://cdn/i.jar"]},
		{"path": "mods/sodium-fabric-0.5.jar", "downloads": ["https://cdn/s.jar"]},
		{"path": "config/ftbquests/x.snbt", "downloads": ["https://cdn/x"]}
	]}`))
	// Better MC carries some FTB jars for players only, inside the pack.
	w, _ = z.Create("client-overrides/mods/ftb-xmod-compat-fabric-2.1.3.jar")
	w.Write([]byte("jar"))
	w, _ = z.Create("client-overrides/mods/sodium-extra.jar")
	w.Write([]byte("jar"))
	z.Close()
	f.Close()
	fake := `#!/bin/bash
url="${@: -1}"; out=; prev=
for a in "$@"; do [ "$prev" = -o ] && out=$a; prev=$a; done
echo "$url" >>"$LOG"
case $url in
  *api.modrinth.com/v2/version/abc123) echo '{"files":[{"primary":true,"url":"https://cdn/pack.mrpack"}]}' ;;
  *pack.mrpack) cp "` + mrpack + `" "$out" ;;
  *maven-metadata.xml) echo '<versions></versions>' ;;
  *) echo jar >"$out" ;;
esac
`
	os.WriteFile(filepath.Join(bin, "curl"), []byte(fake), 0o755)
	log := filepath.Join(bin, "log")
	run := func() string {
		cmd := exec.Command("bash", "-c", packScript)
		cmd.Dir = dir
		cmd.Env = append(os.Environ(), "PATH="+bin+":"+os.Getenv("PATH"), "VERSION=1.20.1", "MODRINTH_VERSION=abc123", "LOG="+log)
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("%v: %s", err, out)
		}
		return string(out)
	}
	out := run()
	names, _ := os.ReadDir(mods)
	var got []string
	for _, n := range names {
		got = append(got, n.Name())
	}
	want := "chunky.jar ftb-library-fabric-2001.2.12.jar ftb-quests-fabric-2001.4.17.jar ftb-teams-fabric-2001.3.2.jar ftb-xmod-compat-fabric-2.1.3.jar item-filters-fabric-2001.1.0-build.59.jar"
	if strings.Join(got, " ") != want {
		t.Errorf("mods = %v\n%s", got, out)
	}
	// The next start reads nothing again.
	os.Remove(log)
	if out := run(); strings.Contains(out, "added") {
		t.Errorf("added again: %s", out)
	}
	if fetched, _ := os.ReadFile(log); len(fetched) != 0 {
		t.Errorf("fetched again:\n%s", fetched)
	}
}

// Prominence II ships Athena 3.0.0 next to a Chipped that needs 3.1.1: the newest Athena replaces it.
func TestPackScriptReplacesTooOldLibrary(t *testing.T) {
	for _, tool := range []string{"bash", "unzip", "jq"} {
		if _, err := exec.LookPath(tool); err != nil {
			t.Skip("no " + tool)
		}
	}
	dir := t.TempDir()
	mods := filepath.Join(dir, "mods")
	if err := os.MkdirAll(mods, 0o755); err != nil {
		t.Fatal(err)
	}
	jar := func(name, meta string) {
		f, _ := os.Create(filepath.Join(mods, name))
		z := zip.NewWriter(f)
		w, _ := z.Create("fabric.mod.json")
		w.Write([]byte(meta))
		z.Close()
		f.Close()
	}
	jar("chipped-fabric-1.20.1-3.0.7.jar", `{"id": "chipped", "version": "3.0.7", "depends": {"athena": ">=3.1.1", "fabricloader": ">=0.14"}}`)
	jar("athena-fabric-1.20.1-3.0.0.jar", `{"id": "athena", "version": "3.0.0+1.20.1"}`)
	jar("balm-fabric-1.20.1-7.3.44.jar", `{"id": "balm", "version": "7.3.44"}`)
	jar("waystones.jar", `{"id": "waystones", "depends": {"balm": ">=7.0.0"}}`)

	bin := t.TempDir()
	fake := `#!/bin/bash
url="${@: -1}"; out=; prev=
for a in "$@"; do [ "$prev" = -o ] && out=$a; prev=$a; done
echo "$url" >>"$LOG"
case $url in
  *api.modrinth.com/v2/project/athena-ctm/*loaders=*fabric*game_versions=*1.20.1*) echo '[{"files":[{"primary":true,"url":"https://cdn/athena-fabric-1.20.1-3.1.2.jar","filename":"athena-fabric-1.20.1-3.1.2.jar"}]}]' ;;
  *api.modrinth.com/*) echo '[]' ;;
  *) echo jar >"$out" ;;
esac
`
	os.WriteFile(filepath.Join(bin, "curl"), []byte(fake), 0o755)
	log := filepath.Join(bin, "log")
	cmd := exec.Command("bash", "-c", packScript)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "PATH="+bin+":"+os.Getenv("PATH"), "VERSION=1.20.1", "LOG="+log)
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("%v: %s", err, out)
	}
	if _, err := os.Stat(filepath.Join(mods, "athena-fabric-1.20.1-3.1.2.jar")); err != nil {
		t.Errorf("new Athena not added: %s", out)
	}
	if _, err := os.Stat(filepath.Join(mods, "athena-fabric-1.20.1-3.0.0.jar")); err == nil {
		t.Errorf("old Athena left next to the new one: %s", out)
	}
	if _, err := os.Stat(filepath.Join(mods, "balm-fabric-1.20.1-7.3.44.jar")); err != nil {
		t.Errorf("Balm new enough but removed: %s", out)
	}
	if fetched, _ := os.ReadFile(log); strings.Contains(string(fetched), "balm") {
		t.Errorf("Balm fetched though new enough:\n%s", fetched)
	}
}

// A mod the last start said was missing (written down by the agent), under its Modrinth slug with - for _.
func TestPackScriptAddsWhatTheLastStartLacked(t *testing.T) {
	for _, tool := range []string{"bash", "unzip", "jq"} {
		if _, err := exec.LookPath(tool); err != nil {
			t.Skip("no " + tool)
		}
	}
	dir := t.TempDir()
	mods := filepath.Join(dir, "mods")
	os.MkdirAll(mods, 0o755)
	f, _ := os.Create(filepath.Join(mods, "aircraft.jar"))
	z := zip.NewWriter(f)
	w, _ := z.Create("fabric.mod.json")
	w.Write([]byte(`{"id": "immersive_aircraft", "version": "1.2.2"}`))
	z.Close()
	f.Close()
	os.WriteFile(filepath.Join(dir, packNeedsFile), []byte("immersive_lib\n"), 0o644)

	bin := t.TempDir()
	fake := `#!/bin/bash
url="${@: -1}"; out=; prev=
for a in "$@"; do [ "$prev" = -o ] && out=$a; prev=$a; done
echo "$url" >>"$LOG"
case $url in
  *api.modrinth.com/v2/project/immersive-lib/*) echo '[{"files":[{"primary":true,"url":"https://cdn/immersive-lib-1.0.jar","filename":"immersive-lib-1.0.jar"}]}]' ;;
  *api.modrinth.com/*) exit 22 ;;
  *) echo jar >"$out" ;;
esac
`
	os.WriteFile(filepath.Join(bin, "curl"), []byte(fake), 0o755)
	cmd := exec.Command("bash", "-c", packScript)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "PATH="+bin+":"+os.Getenv("PATH"), "VERSION=1.20.1", "LOG="+filepath.Join(bin, "log"))
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("%v: %s", err, out)
	}
	if _, err := os.Stat(filepath.Join(mods, "immersive-lib-1.0.jar")); err != nil {
		t.Errorf("not added: %s", out)
	}
}

// A CurseForge pack has no MODRINTH_VERSION; the same removals key on CF_FILE_ID.
func TestPackRemoveScriptCurseForge(t *testing.T) {
	dir := t.TempDir()
	for _, d := range []string{"mods", "crash-reports"} {
		if err := os.MkdirAll(filepath.Join(dir, d), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	put := func() {
		for _, name := range []string{"MineMenu-1.20.1-1.12.3.jar", "Clientish-1.0.jar", "jei.jar"} {
			if err := os.WriteFile(filepath.Join(dir, "mods", name), nil, 0o644); err != nil {
				t.Fatal(err)
			}
		}
	}
	put()
	report := "-- MOD clientish --\nDetails:\n\tMod File: /data/mods/Clientish-1.0.jar\n\tFailure message: Clientish (clientish) encountered an error during the common_setup event phase\n\t\tjava.lang.RuntimeException: Attempted to load class net/minecraft/client/KeyMapping for invalid dist DEDICATED_SERVER\n"
	if err := os.WriteFile(filepath.Join(dir, "crash-reports", "crash-2026-12-13_21.27.05-fml.txt"), []byte(report), 0o644); err != nil {
		t.Fatal(err)
	}
	run := func() string {
		cmd := exec.Command("bash", "-c", "#!/bin/bash\n"+packRemoveScript)
		cmd.Dir = dir
		cmd.Env = append(os.Environ(), "CF_FILE_ID=5512345")
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("%v: %s", err, out)
		}
		return string(out)
	}
	left := func() string {
		names, _ := filepath.Glob(filepath.Join(dir, "mods", "*"))
		for i, n := range names {
			names[i] = filepath.Base(n)
		}
		return strings.Join(names, ",")
	}
	out := run()
	if got := left(); got != "jei.jar" {
		t.Fatalf("mods left: %s\n%s", got, out)
	}
	// The image installs the pack again on the next start; they go again.
	put()
	out = run()
	if got := left(); got != "jei.jar" {
		t.Fatalf("mods left after reinstall: %s\n%s", got, out)
	}
	if b, _ := os.ReadFile(filepath.Join(dir, ".mchost-pack-removed")); !strings.HasPrefix(string(b), "version 5512345\n") {
		t.Errorf("list: %q", b)
	}
}

// A mod Forge refused for a missing requirement stays when another mod in the
// pack requires it: taking it out only moves the crash (RAD3, 2026-12-18).
func TestPackRemoveScriptKeepsRequiredMod(t *testing.T) {
	dir := t.TempDir()
	for _, d := range []string{"mods", "crash-reports"} {
		if err := os.MkdirAll(filepath.Join(dir, d), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	jar := func(name, toml string) {
		f, err := os.Create(filepath.Join(dir, "mods", name))
		if err != nil {
			t.Fatal(err)
		}
		z := zip.NewWriter(f)
		w, _ := z.Create("META-INF/mods.toml")
		w.Write([]byte(toml))
		z.Close()
		f.Close()
	}
	jar("l2hostility-2.5.19.jar", "modLoader=\"javafml\"\n[[mods]]\nmodId=\"l2hostility\"\n[[dependencies.l2hostility]]\n  modId=\"l2tabs\"\n  mandatory=true\n")
	jar("apotheotic_hostility-1.0.3.jar", "[[mods]]\nmodId = \"apotheotic_hostility\"\n[[dependencies.apotheotic_hostility]]\nmodId = \"l2hostility\"\nmandatory = true\n")
	jar("lonely-1.0.jar", "[[mods]]\nmodId=\"lonely\"\n[[dependencies.lonely]]\nmodId=\"missinglib\"\nmandatory=true\n")
	jar("extra-1.0.jar", "[[mods]]\nmodId=\"extra\"\n[[dependencies.extra]]\nmodId=\"lonely\"\nmandatory=false\n")
	report := "-- MOD l2hostility --\nDetails:\n\tMod File: /data/mods/l2hostility-2.5.19.jar\n\tFailure message: Mod l2hostility requires l2tabs 0.3.0 or above\n\t\tCurrently, l2tabs is not installed\n" +
		"-- MOD lonely --\nDetails:\n\tMod File: /data/mods/lonely-1.0.jar\n\tFailure message: Mod lonely requires missinglib 1.0 or above\n\t\tCurrently, missinglib is not installed\n"
	if err := os.WriteFile(filepath.Join(dir, "crash-reports", "crash-2026-12-18_20.07.37-fml.txt"), []byte(report), 0o644); err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command("bash", "-c", "#!/bin/bash\n"+packRemoveScript)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "CF_FILE_ID=10376676")
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("%v: %s", err, out)
	}
	names, _ := filepath.Glob(filepath.Join(dir, "mods", "*"))
	for i, n := range names {
		names[i] = filepath.Base(n)
	}
	// Lonely goes: only an optional dependency of Extra.
	if got := strings.Join(names, ","); got != "apotheotic_hostility-1.0.3.jar,extra-1.0.jar,l2hostility-2.5.19.jar" {
		t.Fatalf("mods left: %s\n%s", got, out)
	}
	if !strings.Contains(string(out), "kept mods/l2hostility-2.5.19.jar: apotheotic_hostility-1.0.3.jar need it") {
		t.Errorf("no note:\n%s", out)
	}
	if _, err := os.Stat(filepath.Join(dir, ".mchost-mod-index")); err == nil {
		t.Error("index left behind")
	}
}

// A server that ran Paper before keeps Paper's libraries/net/neoforged and
// net/minecraftforge (its plugin remapper), which must not make a Fabric pack
// look like NeoForge: it then got no Chunky and no missing libraries.
func TestPackScriptKnowsTheLoaderAfterPaper(t *testing.T) {
	fake := `#!/bin/bash
url="${@: -1}"; out=; prev=
for a in "$@"; do [ "$prev" = -o ] && out=$a; prev=$a; done
echo "$url" >>"$LOG"
case $url in
  *api.modrinth.com/v2/project/*) name=${url#*project/}; name=${name%%/*}; echo '[{"files":[{"primary":true,"url":"https://cdn/'$name'.jar","filename":"'$name'.jar"}]}]' ;;
  *) echo jar >"$out" ;;
esac
`
	bin := t.TempDir()
	if err := os.WriteFile(filepath.Join(bin, "curl"), []byte(fake), 0o755); err != nil {
		t.Fatal(err)
	}
	run := func(manifest string, env ...string) (dir, fetched string) {
		dir = t.TempDir()
		for _, d := range []string{"mods", "libraries/net/neoforged/AutoRenamingTool", "libraries/net/neoforged/srgutils", "libraries/net/minecraftforge/srgutils"} {
			if err := os.MkdirAll(filepath.Join(dir, d), 0o755); err != nil {
				t.Fatal(err)
			}
		}
		f, err := os.Create(filepath.Join(dir, "mods", "netherportalfix.jar"))
		if err != nil {
			t.Fatal(err)
		}
		z := zip.NewWriter(f)
		w, _ := z.Create("fabric.mod.json")
		w.Write([]byte(`{"id": "netherportalfix", "depends": {"balm-fabric": "*"}}`))
		z.Close()
		f.Close()
		if manifest != "" {
			if err := os.WriteFile(filepath.Join(dir, ".modrinth-modpack-manifest.json"), []byte(manifest), 0o644); err != nil {
				t.Fatal(err)
			}
		}
		log := filepath.Join(t.TempDir(), "log")
		cmd := exec.Command("bash", "-c", packScript)
		cmd.Dir = dir
		cmd.Env = append(append(os.Environ(), "PATH="+bin+":"+os.Getenv("PATH"), "VERSION=1.20.1", "LOG="+log), env...)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("%v: %s", err, out)
		}
		got, _ := os.ReadFile(log)
		return dir, string(got)
	}
	fabric := map[string][]any{
		"the image's TYPE":        {"", "TYPE=FABRIC"},
		"the pack's manifest":     {`{"versionId": "M5BnAIQy", "dependencies": {"minecraft": "1.20.1", "fabric-loader": "0.19.3"}}`, "TYPE=MODRINTH"},
		"no loader folder at all": {"", "TYPE=MODRINTH"},
	}
	for name, c := range fabric {
		dir, fetched := run(c[0].(string), c[1].(string))
		if !strings.Contains(fetched, "project/chunky/version?loaders=%5B%22fabric%22%5D") {
			t.Errorf("%s: Chunky not asked for Fabric:\n%s", name, fetched)
		}
		if _, err := os.Stat(filepath.Join(dir, "mods", "balm.jar")); err != nil {
			t.Errorf("%s: Balm not added:\n%s", name, fetched)
		}
	}
	// A Forge or NeoForge pack still gets its own Chunky and no Fabric libraries.
	other := map[string][]any{
		"neoforge": {"", "TYPE=NEOFORGE"},
		"forge":    {`{"dependencies": {"minecraft": "1.20.1", "forge": "47.3.0"}}`, "TYPE=MODRINTH"},
	}
	for loader, c := range other {
		_, fetched := run(c[0].(string), c[1].(string))
		if !strings.Contains(fetched, "project/chunky/version?loaders=%5B%22"+loader+"%22%5D") || strings.Contains(fetched, "balm") {
			t.Errorf("%s:\n%s", loader, fetched)
		}
	}
}
