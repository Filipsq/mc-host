package main

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
	"time"
)

func frame(stream byte, payload string) []byte {
	h := make([]byte, 8)
	h[0] = stream
	binary.BigEndian.PutUint32(h[4:], uint32(len(payload)))
	return append(h, payload...)
}

func TestDemux(t *testing.T) {
	in := append(frame(1, "hello "), frame(2, "world\n")...)
	var out bytes.Buffer
	if err := demux(bytes.NewReader(in), &out); err != nil {
		t.Fatal(err)
	}
	if out.String() != "hello world\n" {
		t.Fatalf("got %q", out.String())
	}
}

func TestContainerSpecJava(t *testing.T) {
	a := &agent{idle: 5 * time.Minute}
	spec := a.containerSpec(createRequest{ID: "abc12345", Name: "Test", Edition: "JAVA", MemoryMb: 2048, CPUs: 1, Port: 25570, MaxPlayers: 10, Hostname: "ekipa.mchost.pl", Autostop: true}, images["JAVA"])
	host := spec["HostConfig"].(map[string]any)
	if got := host["Memory"].(int64); got != (2048+1024)*1024*1024 {
		t.Fatalf("memory limit = %d", got)
	}
	if opts := host["SecurityOpt"].([]string); len(opts) != 1 || opts[0] != "no-new-privileges:true" {
		t.Fatalf("security options = %v", opts)
	}
	if caps := host["CapDrop"].([]string); len(caps) != 1 || caps[0] != "NET_RAW" {
		t.Fatalf("dropped capabilities = %v", caps)
	}
	bindings := host["PortBindings"].(map[string]any)["25565/tcp"].([]map[string]string)
	if bindings[0]["HostPort"] != "25570" || bindings[0]["HostIp"] != "127.0.0.1" {
		t.Fatalf("java should bind only to localhost (behind the router): %v", bindings)
	}
	if logs := host["LogConfig"].(map[string]any)["Config"].(map[string]string); logs["max-size"] == "" {
		t.Fatal("container logs should be capped")
	}
	if spec["Labels"].(map[string]string)["mchost.host"] != "ekipa.mchost.pl" {
		t.Fatal("missing hostname label")
	}
	env := strings.Join(spec["Env"].([]string), " ")
	if !strings.Contains(env, "ENABLE_AUTOSTOP=TRUE") || !strings.Contains(env, "AUTOSTOP_TIMEOUT_EST=300") {
		t.Fatalf("autostop env missing: %s", env)
	}
	for _, want := range []string{"USE_AIKAR_FLAGS=true", "VIEW_DISTANCE=8", "SIMULATION_DISTANCE=6", "INIT_MEMORY=1024M", "MAX_MEMORY=2048M", "G1PeriodicGCInterval", "MaxDirectMemorySize=512m"} {
		if !strings.Contains(env, want) {
			t.Fatalf("missing %s: %s", want, env)
		}
	}
	// A free server may borrow one idle core, and gives way to paid ones.
	if shares, cpus := host["CpuShares"].(int64), host["NanoCpus"].(int64); shares != freeCPUShares || cpus != int64(burstCPUs(1)*1e9) {
		t.Fatalf("free server cpu shares %d, cpus %d", shares, cpus)
	}
	paid := a.containerSpec(createRequest{ID: "abc12345", Name: "Test", Edition: "JAVA", MemoryMb: 3072, CPUs: 2, Port: 25570, MaxPlayers: 10, Hostname: "ekipa.mchost.pl"}, images["JAVA"])["HostConfig"].(map[string]any)
	if shares := paid["CpuShares"].(int64); shares != 2048 {
		t.Fatalf("paid cpu shares = %d", shares)
	}
	if cpus := paid["NanoCpus"].(int64); cpus != int64(burstCPUs(2)*1e9) || (runtime.NumCPU() > 2 && cpus != 3e9) {
		t.Fatalf("a paid server should be able to borrow another core: %d", cpus)
	}
	if spec["Tty"].(bool) {
		t.Fatal("java containers should not use a TTY")
	}
}

func TestContainerSpecBedrock(t *testing.T) {
	realPublic := publicIPv4
	defer func() { publicIPv4 = realPublic }()
	publicIPv4 = func() string { return "203.0.113.7" }
	if env := (&agent{idle: 5 * time.Minute}).containerSpec(createRequest{ID: "abc12345", Name: "Test", Edition: "BEDROCK", MemoryMb: 2048, CPUs: 1, Port: 25570}, images["BEDROCK"])["Env"].([]string); !slices.Contains(env, "SERVER_UDP_PORTS=203.0.113.7:51400-51419:51400-51419") {
		t.Fatalf("own address not used: %v", env)
	}
	publicIPv4 = func() string { return "" }
	spec := (&agent{idle: 5 * time.Minute}).containerSpec(createRequest{ID: "abc12345", Name: "Test", Edition: "BEDROCK", MemoryMb: 2048, CPUs: 1, Port: 25570}, images["BEDROCK"])
	host := spec["HostConfig"].(map[string]any)
	ports := host["PortBindings"].(map[string]any)
	if _, ok := ports["19132/udp"]; !ok {
		t.Fatal("bedrock should bind 19132/udp")
	}
	// NetherNet: HTTP on the server's port over TCP, play over its own UDP range.
	if b := ports["19132/tcp"].([]map[string]string); b[0]["HostIp"] != "" || b[0]["HostPort"] != "25570" {
		t.Fatalf("signaling: %v", b)
	}
	for _, p := range []int{51400, 51419} {
		if b := ports[fmt.Sprintf("%d/udp", p)].([]map[string]string); b[0]["HostPort"] != fmt.Sprint(p) {
			t.Fatalf("play port %d: %v", p, b)
		}
	}
	if _, ok := ports["51420/udp"]; ok {
		t.Fatal("range too long")
	}
	for _, want := range []string{"TRANSPORT=nethernet", "SERVER_UDP_PORTS=<public_ipv4>:51400-51419:51400-51419"} {
		if !slices.Contains(spec["Env"].([]string), want) {
			t.Fatalf("missing %s in %v", want, spec["Env"])
		}
	}
	if !spec["Tty"].(bool) || !spec["OpenStdin"].(bool) {
		t.Fatal("bedrock needs TTY and stdin for send-command")
	}
	if !strings.Contains(strings.Join(spec["Env"].([]string), " "), "ALLOW_LIST=false") {
		t.Fatal("bedrock must turn its allow list off, or nobody can join")
	}
}

func TestAuth(t *testing.T) {
	h := (&agent{token: "secret"}).routes()
	for _, tc := range []struct {
		path, token string
		want        int
	}{
		{"/health", "", 200},
		{"/servers/abc12345", "", 401},
		{"/servers/abc12345", "wrong", 401},
		{"/servers/BAD!", "secret", 400},
	} {
		req := httptest.NewRequest(http.MethodGet, tc.path, nil)
		if tc.token != "" {
			req.Header.Set("Authorization", "Bearer "+tc.token)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != tc.want {
			t.Errorf("%s with token %q: got %d, want %d", tc.path, tc.token, rec.Code, tc.want)
		}
	}
}

func TestCountBedrockPlayers(t *testing.T) {
	start := time.Date(2026, 10, 11, 12, 0, 0, 0, time.UTC)
	lines := []string{
		"2026-10-11T12:00:05.000000000Z [INFO] Server started.",
		"2026-10-11T12:01:00.000000000Z [INFO] Player connected: Steve, xuid: 1",
		"2026-10-11T12:02:00.000000000Z [INFO] Player connected: Alex, xuid: 2",
		"2026-10-11T12:03:00.000000000Z [INFO] Player disconnected: Steve, xuid: 1",
	}
	online, last := countBedrockPlayers(lines, start)
	if online != 1 || !last.Equal(start.Add(3*time.Minute)) {
		t.Fatalf("online=%d last=%v", online, last)
	}
	lines = append(lines, "2026-10-11T12:04:00.000000000Z [INFO] Player disconnected: Alex, xuid: 2")
	if online, _ := countBedrockPlayers(lines, start); online != 0 {
		t.Fatalf("online=%d after everyone left", online)
	}
}

func TestStopReason(t *testing.T) {
	a := &agent{stateDir: t.TempDir()}
	info := func(autostop string, code int) *ContainerInfo {
		var i ContainerInfo
		i.Config.Labels = map[string]string{"mchost.autostop": autostop}
		i.State.ExitCode = code
		return &i
	}
	if got := a.stopReason("s1", info("true", 0)); got != "sleeping" {
		t.Errorf("free server that exited cleanly: %s", got)
	}
	if got := a.stopReason("s1", info("true", 1)); got != "crashed" {
		t.Errorf("non-zero exit: %s", got)
	}
	if got := a.stopReason("s1", info("false", 0)); got != "stopped" {
		t.Errorf("paid server exited cleanly: %s", got)
	}
	a.setMarker("s1", "stopped")
	if got := a.stopReason("s1", info("true", 143)); got != "stopped" {
		t.Errorf("owner stop should win: %s", got)
	}
	a.clearMarkers("s1")
	a.setMarker("s1", "sleeping")
	if got := a.stopReason("s1", info("true", 143)); got != "sleeping" {
		t.Errorf("bedrock idle stop: %s", got)
	}
}

func TestMemoryInUse(t *testing.T) {
	a := &agent{stateDir: t.TempDir()}
	c := func(id, state, autostop, mb string) containerSummary {
		return containerSummary{State: state, Labels: map[string]string{"mchost.server": id, "mchost.autostop": autostop, "mchost.memory": mb}}
	}
	list := []containerSummary{
		c("paidup", "running", "false", "3072"),
		c("paiddown", "exited", "false", "6144"), // stopped by its owner: still reserved
		c("unpaid", "exited", "false", "10240"),  // suspended below: gives its memory back
		c("freeup", "running", "true", "2048"),
		c("freedown", "exited", "true", "2048"), // asleep: free servers only count while awake
	}
	a.setMarker("unpaid", "suspended")
	if got := a.memoryInUse(list, ""); got != 3072+6144+2048 {
		t.Fatalf("in use = %d", got)
	}
	if got := a.memoryInUse(list, "freeup"); got != 3072+6144 {
		t.Fatalf("a server must not count against itself: %d", got)
	}
	// Overbooked, a stopped server's memory has been sold again: only running ones count.
	a.overbook = 1.5
	if got := a.memoryInUse(list, ""); got != 3072+2048 {
		t.Fatalf("overbooked in use = %d", got)
	}
}

func TestBackupsListAndPrune(t *testing.T) {
	a := &agent{backupDir: t.TempDir()}
	id := "abc12345"
	if list, err := a.listBackups(id); err != nil || len(list) != 0 {
		t.Fatalf("no backups yet: %v %v", list, err)
	}
	os.MkdirAll(a.backupPath(id), 0o755)
	for _, f := range []string{"20261010-030000.tar.gz", "20261012-030000.tar.gz", "20261011-030000.tar.gz", "20261012-040000.tar.gz.partial", "notes.txt"} {
		os.WriteFile(a.backupPath(id, f), []byte("x"), 0o644)
	}
	list, err := a.listBackups(id)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, b := range list {
		names = append(names, b.Name)
	}
	if strings.Join(names, " ") != "20261012-030000.tar.gz 20261011-030000.tar.gz 20261010-030000.tar.gz" {
		t.Fatalf("want newest first, finished backups only: %v", names)
	}
	if !list[0].CreatedAt.Equal(time.Date(2026, 10, 12, 3, 0, 0, 0, time.UTC)) {
		t.Fatalf("created at %v", list[0].CreatedAt)
	}

	a.pruneBackups(id, 2, true)
	left, _ := filepath.Glob(a.backupPath(id, "*"))
	for i := range left {
		left[i] = filepath.Base(left[i])
	}
	if strings.Join(left, " ") != "20261011-030000.tar.gz 20261012-030000.tar.gz notes.txt" {
		t.Fatalf("prune should keep the 2 newest and drop half-written ones: %v", left)
	}
}

func TestBackupNames(t *testing.T) {
	for name, ok := range map[string]bool{
		"20261012-030000.tar.gz":         true,
		"../20261012-030000.tar.gz":      false,
		"20261012-030000.tar.gz.partial": false,
		"x.tar.gz":                       false,
	} {
		if backupFile.MatchString(name) != ok {
			t.Errorf("%q: want %v", name, ok)
		}
	}
}

func TestImageFor(t *testing.T) {
	for version, want := range map[string]string{
		"LATEST":  "itzg/minecraft-server:java25",
		"26.1":    "itzg/minecraft-server:java25",
		"26.3.1":  "itzg/minecraft-server:java25",
		"1.21.11": "itzg/minecraft-server:java21",
		"1.20.1":  "itzg/minecraft-server:java21",
		"1.19.4":  "itzg/minecraft-server:java17",
		"1.17.1":  "itzg/minecraft-server:java17",
	} {
		if got := imageFor("JAVA", version, "vanilla"); got != want {
			t.Errorf("%s: got %s, want %s", version, got, want)
		}
	}
	for version, want := range map[string]string{
		"1.12.2": "itzg/minecraft-server:java8", // RLCraft
		"1.16.5": "itzg/minecraft-server:java8",
		"1.18.2": "itzg/minecraft-server:java17",
		"1.20.1": "itzg/minecraft-server:java17", // Forge 1.20.1 packs
		"1.20.4": "itzg/minecraft-server:java17",
		"1.20.6": "itzg/minecraft-server:java21",
		"1.21.1": "itzg/minecraft-server:java21",
		"26.3":   "itzg/minecraft-server:java25",
	} {
		if got := imageFor("JAVA", version, "modpack"); got != want {
			t.Errorf("modpack %s: got %s, want %s", version, got, want)
		}
	}
	for kind, want := range map[string]string{"forge": "itzg/minecraft-server:java17", "neoforge": "itzg/minecraft-server:java17", "fabric": "itzg/minecraft-server:java21"} {
		if got := imageFor("JAVA", "1.20.4", kind); got != want {
			t.Errorf("%s 1.20.4: got %s, want %s", kind, got, want)
		}
	}
	// A non-premium Fabric pack runs on Java 21, which EasyAuth needs; premium, or on Forge, as before.
	off := false
	pack := createRequest{Edition: "JAVA", Kind: "modpack", Version: "1.20.1", ModpackLoader: "fabric", OnlineMode: &off}
	if got := pack.image(); got != "itzg/minecraft-server:java21" {
		t.Errorf("non-premium Fabric pack 1.20.1: got %s", got)
	}
	premium := pack
	premium.OnlineMode = nil
	forgePack := pack
	forgePack.ModpackLoader = "forge"
	for _, req := range []createRequest{premium, forgePack} {
		if got := req.image(); got != "itzg/minecraft-server:java17" {
			t.Errorf("%+v: got %s", req, got)
		}
	}
	if imageFor("JAVA", "1.20.1", "skyblock") != images["JAVA"] {
		t.Error("skyblock follows its plugins to the newest version")
	}
	if imageFor("BEDROCK", "LATEST", "vanilla") != images["BEDROCK"] {
		t.Error("bedrock always uses its own image")
	}
}

func TestKindEnv(t *testing.T) {
	a := &agent{idle: 5 * time.Minute}
	envOf := func(req createRequest) string {
		t.Helper()
		if err := req.validate(); err != nil {
			t.Fatalf("%+v: %v", req, err)
		}
		return strings.Join(a.containerSpec(req, imageFor(req.Edition, req.Version, req.Kind))["Env"].([]string), "\n") + "\n"
	}
	base := createRequest{ID: "abc12345", Name: "Wyspa", Edition: "JAVA", MemoryMb: 3072, CPUs: 2, Port: 30001, Hostname: "wyspa.mchost.pl"}

	vanilla := envOf(base)
	for _, want := range []string{"TYPE=PAPER\n", "VERSION=LATEST\n"} {
		if !strings.Contains(vanilla, want) {
			t.Errorf("vanilla env missing %q:\n%s", want, vanilla)
		}
	}

	sky := base
	sky.Kind = "skyblock"
	env := envOf(sky)
	for _, want := range []string{"TYPE=PAPER\n", "MODRINTH_PROJECTS=bentobox,bskyblock\n", "VERSION_FROM_MODRINTH_PROJECTS=TRUE\n"} {
		if !strings.Contains(env, want) {
			t.Errorf("skyblock env missing %q:\n%s", want, env)
		}
	}
	if strings.Contains(env, "VERSION=") && !strings.Contains(env, "VERSION_FROM") {
		t.Errorf("skyblock must not pin VERSION:\n%s", env)
	}
	one := base
	one.Kind = "oneblock"
	if env := envOf(one); !strings.Contains(env, "MODRINTH_PROJECTS=bentobox,aoneblock\n") {
		t.Errorf("oneblock env:\n%s", env)
	}

	pack := base
	pack.Kind, pack.Modpack, pack.ModpackVersion, pack.Version = "modpack", "cobblemon-fabric", "BpTjgzL8", "1.21.1"
	env = envOf(pack)
	for _, want := range []string{"TYPE=MODRINTH\n", "MODRINTH_MODPACK=cobblemon-fabric\n", "MODRINTH_VERSION=BpTjgzL8\n", "VERSION=1.21.1\n", "MODRINTH_EXCLUDE_FILES=missingmodschecker,ftbquestsfreezefix,barsita,barista,minemenu\n", "MODRINTH_FORCE_INCLUDE_FILES=terrablender,balm,ftb-library,athena\n", "PRE_START_SCRIPT=/tmp/mchost-pack\n", "INIT_MEMORY=1024M\n", "MAX_MEMORY=3072M\n"} {
		if !strings.Contains(env, want) {
			t.Errorf("modpack env missing %q:\n%s", want, env)
		}
	}
	if strings.Contains(env, "TYPE=PAPER") {
		t.Errorf("modpack must not run Paper:\n%s", env)
	}

	cf := base
	cf.Kind, cf.ModpackSource, cf.Modpack, cf.ModpackVersion, cf.Version = "modpack", "curseforge", "rlcraft", "4612979", "1.12.2"
	keyed := &agent{idle: 5 * time.Minute, cfKey: "$2a$10$key"}
	if err := cf.validate(); err != nil {
		t.Fatal(err)
	}
	env = strings.Join(keyed.containerSpec(cf, imageFor(cf.Edition, cf.Version, cf.Kind))["Env"].([]string), "\n") + "\n"
	for _, want := range []string{"TYPE=AUTO_CURSEFORGE\n", "CF_SLUG=rlcraft\n", "CF_FILE_ID=4612979\n", "CF_API_KEY=$2a$10$key\n"} {
		if !strings.Contains(env, want) {
			t.Errorf("curseforge env missing %q:\n%s", want, env)
		}
	}
	if strings.Contains(env, "MODRINTH_") || strings.Contains(env, "\nVERSION=") {
		t.Errorf("curseforge pack takes its version from the pack:\n%s", env)
	}
	if env := envOf(cf); strings.Contains(env, "CF_API_KEY") {
		t.Errorf("no key, no CF_API_KEY:\n%s", env)
	}

	// A pack zip the owner uploaded: the image installs from it, and finds hand-downloaded mods next to it.
	zip := cf
	zip.ModpackSource, zip.Modpack, zip.ModpackVersion, zip.Version = "curseforge-zip", "cursed-walking-a-modern-zombie-apocalypse", "8603430", "1.20.1"
	if err := zip.validate(); err != nil {
		t.Fatal(err)
	}
	env = strings.Join(keyed.containerSpec(zip, imageFor(zip.Edition, zip.Version, zip.Kind))["Env"].([]string), "\n") + "\n"
	for _, want := range []string{"TYPE=AUTO_CURSEFORGE\n", "CF_SLUG=cursed-walking-a-modern-zombie-apocalypse\n", "CF_MODPACK_ZIP=/data/paczka-curseforge/8603430.zip\n", "CF_DOWNLOADS_REPO=/data/paczka-curseforge/mody\n", "CF_API_KEY=$2a$10$key\n"} {
		if !strings.Contains(env, want) {
			t.Errorf("uploaded curseforge pack env missing %q:\n%s", want, env)
		}
	}
	if strings.Contains(env, "CF_FILE_ID") {
		t.Errorf("uploaded pack installs from its zip, not by file ID:\n%s", env)
	}
	bad := zip
	bad.ModpackVersion = "../../etc/x"
	if bad.validate() == nil {
		t.Error("an uploaded pack's file ID must be digits")
	}

	for kind, typ := range map[string]string{"fabric": "FABRIC", "forge": "FORGE", "neoforge": "NEOFORGE"} {
		mods := base
		mods.Kind, mods.Version, mods.Plugins = kind, "1.21.1", []string{"gvQqBUqZ", "uXXizFIs"}
		env = envOf(mods)
		projects := "MODRINTH_PROJECTS=gvQqBUqZ?,uXXizFIs?\n"
		if kind == "fabric" {
			projects = "MODRINTH_PROJECTS=gvQqBUqZ?,uXXizFIs?,P7dR8mSH?\n" // Fabric API
		}
		for _, want := range []string{"TYPE=" + typ + "\n", "VERSION=1.21.1\n", projects, "MODRINTH_DOWNLOAD_DEPENDENCIES=required\n", "MODRINTH_PROJECTS_DEFAULT_VERSION_TYPE=beta\n"} {
			if !strings.Contains(env, want) {
				t.Errorf("%s env missing %q:\n%s", kind, want, env)
			}
		}
		if strings.Contains(env, "TYPE=PAPER") {
			t.Errorf("%s must not run Paper:\n%s", kind, env)
		}
		// Always set, so mods removed in the panel leave the server; no key without CurseForge mods.
		if !strings.Contains(env, "CURSEFORGE_FILES=\n") || strings.Contains(env, "CF_API_KEY") {
			t.Errorf("%s without CurseForge mods:\n%s", kind, env)
		}
	}

	// CurseForge mods go to the image's CurseForge list, pinned, with the key; Modrinth's stay apart.
	cfMods := base
	cfMods.Kind, cfMods.Version, cfMods.Plugins = "forge", "1.20.1", []string{"gvQqBUqZ", "cf:238222:4593548", "cf:306612:5000000"}
	env = specEnv(keyed.containerSpec(cfMods, images["JAVA"]))
	for _, want := range []string{"MODRINTH_PROJECTS=gvQqBUqZ?\n", "CURSEFORGE_FILES=238222:4593548,306612:5000000\n", "CF_API_KEY=$2a$10$key\n"} {
		if !strings.Contains(env, want) {
			t.Errorf("CurseForge mods env missing %q:\n%s", want, env)
		}
	}
	if err := cfMods.validate(); err != nil {
		t.Errorf("CurseForge mods refused: %v", err)
	}
	for _, bad := range []createRequest{
		{Edition: "JAVA", Kind: "vanilla", Version: "1.21.1", GameMode: "survival", Difficulty: "normal", Plugins: []string{"cf:238222:4593548"}}, // Paper
		{Edition: "JAVA", Kind: "fabric", Version: "1.21.1", GameMode: "survival", Difficulty: "normal", Plugins: []string{"cf:238222"}},          // no file
		{Edition: "JAVA", Kind: "fabric", Version: "1.21.1", GameMode: "survival", Difficulty: "normal", Plugins: []string{"cf:1,2:3"}},
	} {
		if bad.validate() == nil {
			t.Errorf("accepted %v", bad.Plugins)
		}
	}

	for _, bad := range []createRequest{
		{Kind: "hardcore"},
		{Kind: "modpack"}, // no pack
		{Kind: "modpack", Modpack: "cobblemon-fabric"},                                                 // no version
		{Kind: "modpack", Modpack: "a b", ModpackVersion: "BpTjgzL8"},                                  // bad slug
		{Kind: "modpack", Modpack: "pack", ModpackVersion: "x;rm -rf /"},                               // bad version
		{Kind: "modpack", ModpackSource: "curseforge", Modpack: "rlcraft", ModpackVersion: "BpTjgzL8"}, // not a file ID
		{Kind: "modpack", ModpackSource: "modrinth", Modpack: "rlcraft", ModpackVersion: "4612979"},    // not a version ID
		{Kind: "modpack", ModpackSource: "ftb", Modpack: "rlcraft", ModpackVersion: "4612979"},
		{Kind: "vanilla", ModpackSource: "curseforge"},
	} {
		bad.ID, bad.Name, bad.Edition, bad.MemoryMb, bad.CPUs, bad.Port, bad.Hostname = "abc12345", "X", "JAVA", 2048, 1, 25570, "x.mchost.pl"
		if bad.validate() == nil {
			t.Errorf("should be rejected: %+v", bad)
		}
	}
	bedrockSky := createRequest{ID: "abc12345", Name: "X", Edition: "BEDROCK", MemoryMb: 2048, CPUs: 1, Port: 25570, Kind: "skyblock"}
	if bedrockSky.validate() == nil {
		t.Error("bedrock can't be skyblock")
	}
}

func TestSettingsEnv(t *testing.T) {
	a := &agent{idle: 5 * time.Minute}
	off, on, zero, view := false, true, 0, 14
	java := createRequest{ID: "abc12345", Name: "Ekipa", Edition: "JAVA", MemoryMb: 2048, CPUs: 1, Port: 25570, Hostname: "ekipa.mchost.pl",
		Version: "1.20.1", GameMode: "creative", Difficulty: "hard", Motd: "Witaj!", PVP: &off, Whitelist: true, Players: []string{"Steve", "Alex_2"},
		AllowFlight: true, Hardcore: true, CommandBlocks: true, SpawnProtection: &zero, ViewDistance: &view,
		AllowNether: &off, ForceGamemode: &on, SpawnMonsters: &off}
	if err := java.validate(); err != nil {
		t.Fatal(err)
	}
	env := strings.Join(a.containerSpec(java, imageFor("JAVA", java.Version, java.Kind))["Env"].([]string), "\n")
	for _, want := range []string{"VERSION=1.20.1", "MODE=creative", "DIFFICULTY=hard", "MOTD=Witaj!", "PVP=false", "ENABLE_WHITELIST=true", "WHITELIST=Steve,Alex_2", "EXISTING_WHITELIST_FILE=SYNCHRONIZE",
		"ALLOW_FLIGHT=true", "HARDCORE=true", "ENABLE_COMMAND_BLOCK=true", "SPAWN_PROTECTION=0", "VIEW_DISTANCE=14", "SIMULATION_DISTANCE=6",
		"ALLOW_NETHER=false", "FORCE_GAMEMODE=true", "SPAWN_MONSTERS=false"} {
		if !strings.Contains(env, want+"\n") && !strings.HasSuffix(env, want) {
			t.Errorf("java env missing %s:\n%s", want, env)
		}
	}

	bedrock := createRequest{ID: "abc12345", Name: "Wyspa", Edition: "BEDROCK", MemoryMb: 2048, CPUs: 1, Port: 25570, Whitelist: true, Players: []string{"Gracz 123"}}
	if err := bedrock.validate(); err != nil {
		t.Fatal(err)
	}
	env = strings.Join(a.containerSpec(bedrock, images["BEDROCK"])["Env"].([]string), "\n")
	for _, want := range []string{"SERVER_NAME=Wyspa", "GAMEMODE=survival", "DIFFICULTY=easy", "ALLOW_LIST=true", "ALLOW_LIST_USERS=Gracz 123"} {
		if !strings.Contains(env, want) {
			t.Errorf("bedrock env missing %s:\n%s", want, env)
		}
	}

	for _, bad := range []createRequest{
		{GameMode: "hardcore"},
		{Version: "latest; rm -rf /"},
		{Motd: "two\nlines"},
		{Players: []string{"a,b"}},
		{Players: []string{"name:123"}},
	} {
		bad.ID, bad.Name, bad.Edition, bad.MemoryMb, bad.CPUs, bad.Port = "abc12345", "X", "BEDROCK", 2048, 1, 25570
		if bad.validate() == nil {
			t.Errorf("should be rejected: %+v", bad)
		}
	}
}

func TestCrossplay(t *testing.T) {
	realPublic := publicIPv4
	defer func() { publicIPv4 = realPublic }()
	publicIPv4 = func() string { return "" }
	a := &agent{idle: 5 * time.Minute}
	base := createRequest{ID: "abc12345", Name: "Test", Edition: "JAVA", MemoryMb: 2048, CPUs: 1, Port: 30007, Hostname: "ekipa.mchost.pl", Version: "1.20.1", Kind: "vanilla"}

	on := base
	on.Crossplay = true
	on.Plugins = []string{"gvQqBUqZ"}
	if err := on.validate(); err != nil {
		t.Fatal(err)
	}
	spec := a.containerSpec(on, images["JAVA"])
	env := specEnv(spec)
	for _, want := range []string{
		"MODRINTH_PROJECTS=viaversion?,gvQqBUqZ?\n",
		"PLUGINS=\n", // Geyser and Floodgate come from the agent (crossplay.go)
	} {
		if !strings.Contains(env, want) {
			t.Fatalf("missing %q in\n%s", want, env)
		}
	}
	if spec["Labels"].(map[string]string)["mchost.crossplay"] != "true" {
		t.Fatal("crossplay label missing: startServer wouldn't bring Geyser and Floodgate")
	}
	host := spec["HostConfig"].(map[string]any)
	ports := host["PortBindings"].(map[string]any)
	if _, ok := ports["25565/tcp"]; ok {
		t.Fatal("the Java side is reached through the router; its TCP port goes to Geyser")
	}
	for _, p := range []string{"19132/udp", "19132/tcp"} {
		if b := ports[p].([]map[string]string); b[0]["HostIp"] != "" || b[0]["HostPort"] != "30007" {
			t.Fatalf("geyser should be open on the server's port (%s): %v", p, b)
		}
		if _, ok := spec["ExposedPorts"].(map[string]any)[p]; !ok {
			t.Fatalf("geyser's %s should be exposed", p)
		}
	}
	if !strings.Contains(env, "JVM_OPTS=-DgeyserTransport=nethernet\n") {
		t.Fatalf("NetherNet should be on:\n%s", env)
	}
	withHost := on
	withHost.VoiceHost = "n3.mchost.pl"
	realLookup := lookupIPv4
	lookupIPv4 = func(host string) string { return map[string]string{"n3.mchost.pl": "203.0.113.5"}[host] }
	defer func() { lookupIPv4 = realLookup }()
	if env := specEnv(a.containerSpec(withHost, images["JAVA"])); !strings.Contains(env, "JVM_OPTS=-DgeyserTransport=nethernet -DgeyserAdvertiseAddresses=203.0.113.5:30007\n") {
		t.Fatalf("geyser should give the game the name's address when the machine can't tell its own:\n%s", env)
	}
	// The machine knows its own address: a wrong DNS record doesn't matter (n10, 2026-12-29).
	publicIPv4 = func() string { return "203.0.113.7" }
	if env := specEnv(a.containerSpec(withHost, images["JAVA"])); !strings.Contains(env, "JVM_OPTS=-DgeyserTransport=nethernet -DgeyserAdvertiseAddresses=203.0.113.7:30007\n") {
		t.Fatalf("geyser should give the game the machine's own address:\n%s", env)
	}
	publicIPv4 = func() string { return "" }
	if b := a.containerSpec(base, images["JAVA"])["HostConfig"].(map[string]any)["PortBindings"].(map[string]any)["25565/tcp"].([]map[string]string); b[0]["HostIp"] != "127.0.0.1" || b[0]["HostPort"] != "30007" {
		t.Fatalf("without crossplay the java side stays behind the router: %v", b)
	}

	// Off: the plugin list is still set, empty, so the image removes Geyser and Floodgate.
	off := a.containerSpec(base, images["JAVA"])
	if env := specEnv(off); !strings.Contains(env, "PLUGINS=\n") || strings.Contains(env, "viaversion") {
		t.Fatalf("crossplay off should clear the plugins:\n%s", env)
	}
	if _, ok := off["HostConfig"].(map[string]any)["PortBindings"].(map[string]any)["19132/udp"]; ok {
		t.Fatal("no UDP port without crossplay")
	}

	// Game modes keep their own plugins; Forge, mod packs and Bedrock can't have it.
	sky := on
	sky.Kind, sky.Plugins = "skyblock", nil
	if env := specEnv(a.containerSpec(sky, images["JAVA"])); !strings.Contains(env, "MODRINTH_PROJECTS=bentobox,bskyblock,viaversion?\n") {
		t.Fatalf("skyblock crossplay:\n%s", env)
	}
	fabric := base
	fabric.Kind = "fabric"
	if env := specEnv(a.containerSpec(fabric, images["JAVA"])); strings.Contains(env, "PLUGINS=") {
		t.Fatalf("mod servers don't take Paper plugins:\n%s", env)
	}
	// On Fabric and NeoForge Geyser and Floodgate are mods from Modrinth, also when the owner added one too.
	for kind, want := range map[string]string{
		"fabric":   "MODRINTH_PROJECTS=wKkoqHrH?,bWrNNfkb?,gvQqBUqZ?," + fabricAPI + "?\n",
		"neoforge": "MODRINTH_PROJECTS=wKkoqHrH?,bWrNNfkb?,gvQqBUqZ?\n",
	} {
		mod := on
		mod.Kind, mod.Version, mod.Plugins = kind, "26.3", []string{"gvQqBUqZ", geyserMod}
		if err := mod.validate(); err != nil {
			t.Fatal(err)
		}
		spec := a.containerSpec(mod, images["JAVA"])
		if env := specEnv(spec); !strings.Contains(env, want) || !strings.Contains(env, "JVM_OPTS=-DgeyserTransport=nethernet\n") {
			t.Fatalf("%s crossplay, want %q:\n%s", kind, want, env)
		}
		ports := spec["HostConfig"].(map[string]any)["PortBindings"].(map[string]any)
		if ports["19132/udp"] == nil || ports["19132/tcp"] == nil {
			t.Fatalf("%s: geyser's port isn't open: %v", kind, ports)
		}
		if spec["Labels"].(map[string]string)["mchost.crossplay"] != "" {
			t.Fatalf("%s: the Paper jars don't belong in a mod server", kind)
		}
	}
	for _, bad := range []createRequest{
		{ID: "abc12345", Edition: "JAVA", MemoryMb: 2048, CPUs: 1, Port: 30007, Hostname: "ekipa.mchost.pl", Kind: "forge", Crossplay: true},
		{ID: "abc12345", Edition: "JAVA", MemoryMb: 2048, CPUs: 1, Port: 30007, Hostname: "ekipa.mchost.pl", Kind: "modpack", Modpack: "abc", Crossplay: true},
		{ID: "abc12345", Edition: "BEDROCK", MemoryMb: 2048, CPUs: 1, Port: 30007, Crossplay: true},
	} {
		if err := bad.validate(); err == nil {
			t.Errorf("%s/%s with crossplay should be refused", bad.Edition, bad.Kind)
		}
	}
}

// specEnv is a container spec's environment, one variable per line.
func specEnv(spec map[string]any) string {
	return strings.Join(spec["Env"].([]string), "\n") + "\n"
}

func TestAutostopGivesTimeForTheFirstJoin(t *testing.T) {
	a := &agent{idle: 100 * time.Second}
	if a.autostopEst() != "AUTOSTOP_TIMEOUT_EST=100" || a.autostopInit() != "AUTOSTOP_TIMEOUT_INIT=300" {
		t.Fatal(a.autostopEst(), a.autostopInit())
	}
}

func TestIdleLimitWaitsForFirstPlayer(t *testing.T) {
	a := &agent{idle: 100 * time.Second}
	if got := a.idleLimit(false); got != firstJoinGrace {
		t.Errorf("before anyone joined: %v, want %v", got, firstJoinGrace)
	}
	if got := a.idleLimit(true); got != 100*time.Second {
		t.Errorf("after a player left: %v, want 100s", got)
	}
	if got := (&agent{idle: 10 * time.Minute}).idleLimit(false); got != 10*time.Minute {
		t.Errorf("long idle period: %v", got)
	}
}

func TestDirectMemoryScalesWithPlan(t *testing.T) {
	for _, c := range []struct {
		mb        int
		crossplay bool
		want      int
	}{{2048, false, 512}, {2048, true, 768}, {8192, false, 1024}, {16384, false, 1024}} {
		if got := directMemoryMb(createRequest{MemoryMb: c.mb, Crossplay: c.crossplay}); got != c.want {
			t.Errorf("plan %d MB crossplay %v: direct memory %d, want %d", c.mb, c.crossplay, got, c.want)
		}
	}
}

func TestBackupsToDrop(t *testing.T) {
	gb := int64(1) << 30
	list := []backupInfo{{Size: 24 * gb}, {Size: 24 * gb}, {Size: 24 * gb}, {Size: 8 * gb}, {Size: 2 * gb}}
	for _, c := range []struct {
		keep   int
		budget int64
		want   int
	}{
		{14, 0, 5},       // no budget: the plan's count
		{2, 0, 2},        // fewer kept than made
		{14, 80 * gb, 4}, // 24+24+24+8 fits, the next 2 GB doesn't
		{14, 50 * gb, 2},
		{14, 10 * gb, 1}, // the newest stays even over the budget
		{0, 10 * gb, 0},
	} {
		if got := len(list) - len(backupsToDrop(list, c.keep, c.budget, true)); got != c.want {
			t.Errorf("keep %d budget %d GB: got %d, want %d", c.keep, c.budget/gb, got, c.want)
		}
	}
}

func TestBackupFits(t *testing.T) {
	gb := int64(1) << 30
	if !backupFits(100*gb, 600*gb, 24*gb) {
		t.Error("76 GB left of 600 is more than a tenth")
	}
	if backupFits(51*gb, 629*gb, 24*gb) {
		t.Error("27 GB left of 629 is less than a tenth")
	}
}

func TestJVMOptsJava8(t *testing.T) {
	if got := jvmOpts("itzg/minecraft-server:java8", 512); got != "JVM_XX_OPTS=-XX:MaxDirectMemorySize=512m" {
		t.Errorf("java8: %s", got)
	}
	if got := jvmOpts("itzg/minecraft-server:java21", 512); got != "JVM_XX_OPTS=-XX:G1PeriodicGCInterval=300000 -XX:MaxDirectMemorySize=512m" {
		t.Errorf("java21: %s", got)
	}
}

// A server whose backup doesn't fit counts in /host until its server is no longer due any.
func TestSkippedBackups(t *testing.T) {
	a := &agent{}
	if n := a.hostStats().BackupsSkipped; n != 0 {
		t.Fatalf("none skipped yet: %d", n)
	}
	a.noBackup.Store("a", true)
	a.noBackup.Store("b", true)
	a.noBackup.Store("a", true) // skipped again half an hour later
	if n := a.hostStats().BackupsSkipped; n != 2 {
		t.Fatalf("want 2 servers, got %d", n)
	}
	a.noBackup.Delete("a")
	if n := a.hostStats().BackupsSkipped; n != 1 {
		t.Fatalf("want 1 server after a backup, got %d", n)
	}
}
