// Command agent runs on each game host. It creates and controls one Docker
// container per game server (Minecraft Java or Bedrock, or Terraria) on behalf
// of the web panel, and routes Java players to the right server by the
// address they typed.
package main

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
)

// Images for the newest version of each edition; see imageFor for older Java versions.
var images = map[string]string{
	"JAVA":    "itzg/minecraft-server:java25",
	"BEDROCK": "itzg/minecraft-bedrock-server:latest",
}

var javaRelease = regexp.MustCompile(`^1\.(\d+)(?:\.(\d+))?$`)

// imageFor picks the image with the Java that Paper needs for the version:
// 1.17–1.19 need Java 17, 1.20–1.21.11 Java 21, and 26.1 onwards (and LATEST) Java 25.
// Mod packs, Forge and NeoForge for 1.20–1.20.4 get Java 17 too: Forge for those versions expects it.
// Mod packs for 1.16 and older (like RLCraft on 1.12.2) need Java 8.
// Skyblock and OneBlock follow their plugins' newest version, so they get the newest Java.
func imageFor(edition, version, kind string) string {
	switch edition {
	case "TERRARIA":
		return terrariaImages[kind]
	case "VALHEIM":
		return valheimImage
	case "HYTALE":
		return hytaleImage
	case "BEDROCK":
		return images[edition]
	}
	if kind == "skyblock" || kind == "oneblock" {
		return images["JAVA"]
	}
	if m := javaRelease.FindStringSubmatch(version); m != nil {
		minor, _ := strconv.Atoi(m[1])
		patch, _ := strconv.Atoi(m[2])
		forgeLike := kind == "modpack" || kind == "forge" || kind == "neoforge"
		if forgeLike && minor <= 16 {
			return "itzg/minecraft-server:java8"
		}
		if minor < 20 || (forgeLike && minor == 20 && patch < 5) {
			return "itzg/minecraft-server:java17"
		}
		return "itzg/minecraft-server:java21"
	}
	return images["JAVA"]
}

// periodicGC has an idle server give memory back to the machine. Java 8 (old
// Forge packs like RLCraft) doesn't know the option and won't start at all
// ("Unrecognized VM option 'G1PeriodicGCInterval=300000'", 2026-12-17).
const periodicGC = "-XX:G1PeriodicGCInterval=300000 "

// jvmOpts are the extra JVM options for a Java server on image.
func jvmOpts(image string, directMb int) string {
	opts := fmt.Sprintf("-XX:MaxDirectMemorySize=%dm", directMb)
	if image != "itzg/minecraft-server:java8" {
		opts = periodicGC + opts
	}
	return "JVM_XX_OPTS=" + opts
}

// What a Java server runs: plain Paper, a BentoBox game mode, classic Skyblock (skymap.go), Halloween
// Survival (halloween.go), Minigames (minigames.go), a Modrinth mod pack, or a mod loader with the mods its owner picked.
var (
	kinds = map[string]bool{"vanilla": true, "skyblock": true, "skymap": true, "halloween": true, "minigames": true, "oneblock": true, "modpack": true, "fabric": true, "forge": true, "neoforge": true}
	// The image's TYPE for each mod loader.
	loaderTypes = map[string]string{"fabric": "FABRIC", "forge": "FORGE", "neoforge": "NEOFORGE"}
	// Where the image takes the loader's build from.
	loaderVersionEnv = map[string]string{"fabric": "FABRIC_LOADER_VERSION", "forge": "FORGE_VERSION", "neoforge": "NEOFORGE_VERSION"}
	// The plugins (from Modrinth) each game mode needs on Paper.
	gameModePlugins = map[string]string{"skyblock": "bentobox,bskyblock", "oneblock": "bentobox,aoneblock"}
	// Kinds that run on Paper, so they take plugins (AuthMe among them, for non-premium).
	paperKinds      = map[string]bool{"vanilla": true, "skyblock": true, "skymap": true, "halloween": true, "minigames": true, "oneblock": true}
	validModpack    = regexp.MustCompile(`^[A-Za-z0-9_-]{2,64}$`) // Modrinth slug or project ID
	validModrinthID = regexp.MustCompile(`^[A-Za-z0-9]{8}$`)      // Modrinth version ID
	validCurseFile  = regexp.MustCompile(`^[0-9]{1,12}$`)         // CurseForge file ID (also the uploaded zip's name, so digits only)
)

// AuthMeReloaded on Modrinth: on a non-premium server, players register a
// password with /register and log in with /login, so nobody can play under
// someone else's name.
const authMe = "9js4IEHC"

// Crossplay: Geyser lets Bedrock players into a Java server, and Floodgate lets
// them in without a Java account (Geyser switches to it by itself when both run
// on the same server). Neither Paper build is on Modrinth, so the agent brings
// them from GeyserMC (crossplay.go). Geyser speaks the newest Java version;
// ViaVersion (on Modrinth) lets it into a server running an older one.

const viaVersion = "viaversion"

// On Fabric and NeoForge they're mods, which are on Modrinth, so the image
// installs them with the owner's (by ID, so one the owner added too isn't listed
// twice). There's no ViaVersion for them: a build runs on one Minecraft version
// only, and the panel offers crossplay where it knows today's Bedrock.
const (
	geyserMod    = "wKkoqHrH"
	floodgateMod = "bWrNNfkb"
)

// crossplayKind is whether a Java server of kind can take Bedrock players.
func crossplayKind(kind string) bool {
	return paperKinds[kind] || kind == "fabric" || kind == "neoforge"
}

// The port Geyser listens on inside the container (Bedrock's usual one).
const geyserPort = "19132/udp"

// NetherNet, the way Bedrock connects since 26.60 (27.10.2026; RakNet over UDP
// stops working then): the game first asks the server over HTTP on TCP, on the
// same port number players type, then plays over WebRTC on UDP. Geyser and
// Mojang's own server both listen for the HTTP part on Bedrock's usual port.
const signalingPort = "19132/tcp"

// pluginEnv has the image install a Paper server's plugins, or a mod loader's
// mods, from Modrinth: the game mode's own, the login plugin or mod a
// non-premium server needs (loginAddon; login is false when the owner brings
// their own), then the owner's. The owner's are optional, so one without a
// build for the server's version is skipped (with a warning in the console)
// instead of keeping the server down, and doesn't hold back the version a game
// mode picks; the login plugin isn't, so a non-premium server never runs
// without it. The lists are always set,
// even empty, because the image removes the plugins and mods it installed
// that are no longer listed. pins holds the builds the owner picked in the
// panel (project ID -> Modrinth version ID); those go in as "<id>?:<version>".
func pluginEnv(kind, version string, plugins []string, pins map[string]string, login, crossplay, alpha bool) []string {
	var projects []string
	if base := gameModePlugins[kind]; base != "" {
		projects = strings.Split(base, ",")
	}
	if login {
		projects = append(projects, loginAddon(kind, version))
	}
	if crossplay && paperKinds[kind] {
		// Optional: a server already on the newest version doesn't need it.
		projects = append(projects, viaVersion+"?")
	} else if crossplay {
		// Optional too: with no build for the version yet, Java players still get in.
		projects = append(projects, geyserMod+"?", floodgateMod+"?")
	}
	var curseforge []string
	for _, p := range plugins {
		if ref, ok := strings.CutPrefix(p, "cf:"); ok {
			// A CurseForge mod, pinned by the panel to its file for this version and loader.
			if loaderTypes[kind] != "" && curseforgeRef.MatchString(ref) {
				curseforge = append(curseforge, ref)
			}
			continue
		}
		if v := pins[p]; v != "" {
			projects = append(projects, p+"?:"+v)
			continue
		}
		projects = append(projects, p+"?")
	}
	// Nearly every Fabric mod runs on Fabric API, but some don't list it on
	// Modrinth or CurseForge (JEI, Disabilities), so the image wouldn't add it and
	// the server wouldn't start ("requires fabric-api, which is missing"). Every
	// Fabric server gets it, also with no mods from the panel: owners upload
	// mods in Files too (Disabilities, 2026-11-12).
	if kind == "fabric" {
		projects = append(projects, fabricAPI+"?")
	}
	// The image refuses a project listed twice ("Duplicate key"), e.g. AuthMe from
	// non-premium and from the owner's plugins; the first, required one stays.
	seen := map[string]bool{}
	unique := projects[:0]
	for _, p := range projects {
		if id := strings.TrimSuffix(strings.SplitN(p, ":", 2)[0], "?"); !seen[id] {
			seen[id] = true
			unique = append(unique, p)
		}
	}
	env := []string{"MODRINTH_PROJECTS=" + strings.Join(unique, ","), "MODRINTH_DOWNLOAD_DEPENDENCIES=required"}
	if loaderTypes[kind] != "" {
		// Mods may be betas too: some a mod needs only ever come out as betas
		// (MezzConfig, which JEI needs), and with releases only the image stopped
		// the start ("NoApplicableVersionsException"). Only "beta" itself: the
		// image's version lookup refuses "alpha+" and then stops every start
		// (2026-11-03). Plugins on Paper stay on releases. Alpha builds only
		// where the owner said yes in the panel (alphaMods): a mod that needs a
		// library with only alphas then installs, at their own risk.
		if alpha {
			env = append(env, alphaMods)
		} else {
			env = append(env, betaMods)
		}
		// Always set on a mod loader, so the mods removed in the panel leave the server.
		env = append(env, "CURSEFORGE_FILES="+strings.Join(curseforge, ","))
	}
	if paperKinds[kind] {
		// Always set (empty) on Paper: servers made before the agent brought Geyser
		// and Floodgate itself had the image download them, and an empty list
		// makes the image remove those copies (and only them).
		env = append(env, "PLUGINS=")
	}
	return env
}

// A Modrinth project or version ID.
var modrinthID = regexp.MustCompile(`^[A-Za-z0-9]{8}$`)

// A CurseForge mod as the image takes it: project ID and file ID.
var curseforgeRef = regexp.MustCompile(`^[0-9]{1,10}:[0-9]{1,12}$`)

// Server IDs come from the panel (cuid); restrict them so they're safe in container names.
var validID = regexp.MustCompile(`^[a-z0-9]{8,40}$`)

type agent struct {
	docker      *Docker
	token       string
	stateDir    string        // marker files recording why a server was stopped
	months      sync.Map      // id -> *monthEntry: this month's players (monthstats.go)
	idle        time.Duration // free servers sleep after this long with no players
	memoryLimit int           // MB of plan memory servers may hold in total; 0 means no limit
	overbook    float64       // how many times memoryLimit the panel sells to paid plans (see capacity.go)
	freeMemory  int           // MB a free server gets at most on this machine; 0: its plan's (see capacity.go)
	startMu     sync.Mutex
	netMu       sync.Mutex
	netOn       bool     // GAME_NETWORK=on: servers join the game network (see ensureGameNetwork)
	netReady    bool     // the game network exists
	backupDir   string   // where the agent keeps backups
	backupMount string   // the same place as helper containers mount it: a volume name or host path
	serverLocks sync.Map // server id -> *sync.Mutex, held during backups, restores and file changes
	trimming    sync.Map // server id -> true while trim.go deletes far regions; it can't start meanwhile
	volumesDir  string   // Docker's volume directory, mounted at the same path; "" turns the file manager off
	diskReserve int64    // bytes of disk the file manager leaves free
	uploadMax   int64    // the biggest file the file manager takes
	unzipMax    int64    // the most an archive may unpack to
	cfKey       string   // CurseForge API key, for servers that install a CurseForge mod pack or mods

	diskMu        sync.Mutex
	diskLimits    map[string]int64 // server id -> MB its files may take (see disk.go)
	diskUsage     sync.Map         // server id -> diskUse, the last measurement
	diskMeasuring sync.Map         // server id -> true while a measurement runs in the background

	peerMu      sync.RWMutex
	peerRoutes  map[string]string // Java address -> router of the machine it's on (see peers.go)
	aliasMu     sync.RWMutex
	hostAliases map[string]string // a server's own domain -> its Java address (see aliases.go)

	metrics    sync.Map // server id -> *serverMetrics, the Statistics card's history (see metrics.go)
	lastPlayed sync.Map // Terraria server id -> time.Time someone was last connected (see idle.go)
	terrariaUp sync.Map // Terraria server id -> time.Time it was last seen still loading (see idle.go)
	autostops  sync.Map // server id -> autostopExit, whether its last nonzero exit was going to sleep
	readyLogs  sync.Map // server id -> readyCheck, whether this run's log has reached "Done (" (see ready.go)
	noBackup   sync.Map // server id -> true while its backups are skipped for lack of disk space (see backup.go)
	repairs    sync.Map // server id -> *repairState, starts after crashes (see autorepair.go)

	repairStart func(context.Context, string) error // tests: what auto-repair calls instead of startServer

	udp *udpWaker // answers Bedrock players while their server is stopped (see bedrock.go)

	progress   startProgressCache // last start step read per server, for the server list (startprogress.go)
	starts     *startQueue        // at most this many servers start at once (startqueue.go); nil: no limit
	serverList serverList         // the server containers, asked of Docker once for everyone (servercache.go)
	memGuard   memGuard           // keeps some memory free on the machine (memguard.go)
	restoreMu  sync.Mutex         //
	restoring  map[string]bool    // paid servers being brought back after a restart (startqueue.go)
	repairSeen sync.Map           // container ID -> true: a stop auto-repair has looked at and left (autorepair.go)
	udpPorts   sync.Map           // container ID -> the Bedrock port it publishes, 0 for none (bedrock.go)
	boundPorts sync.Map           // container ID -> the host ports it publishes (ports.go)
	realIP     sync.Map           // server ID -> whether it reads players' real addresses (realip.go)
	kernel     kernelLog          // what the kernel killed or complained about (kernellog.go)
}

func main() {
	token := os.Getenv("AGENT_TOKEN")
	if token == "" {
		log.Fatal("AGENT_TOKEN is required")
	}
	idleSec, err := strconv.Atoi(envOr("IDLE_SECONDS", "100"))
	if err != nil || idleSec < 30 {
		log.Fatal("IDLE_SECONDS must be a number of seconds, at least 30")
	}
	memoryLimit, err := strconv.Atoi(envOr("MEMORY_LIMIT_MB", "0"))
	if err != nil || memoryLimit < 0 {
		log.Fatal("MEMORY_LIMIT_MB must be a number of megabytes (0 for no limit)")
	}
	overbook, err := strconv.ParseFloat(envOr("MEMORY_OVERBOOK", "1"), 64)
	if err != nil || overbook < 1 || overbook > 4 {
		log.Fatal("MEMORY_OVERBOOK must be a number from 1 (no overbooking) to 4")
	}
	freeMemory, err := strconv.Atoi(envOr("FREE_SERVER_MEMORY_MB", "0"))
	if err != nil || (freeMemory != 0 && freeMemory < 512) {
		log.Fatal("FREE_SERVER_MEMORY_MB must be a number of megabytes, at least 512 (0 for the plan's)")
	}
	backupDir, err := filepath.Abs(envOr("BACKUP_DIR", "./backups"))
	if err != nil {
		log.Fatal(err)
	}
	reserveMb, err := strconv.ParseInt(envOr("MIN_FREE_DISK_MB", "4096"), 10, 64)
	if err != nil || reserveMb < 0 {
		log.Fatal("MIN_FREE_DISK_MB must be a number of megabytes")
	}
	maxStarting, err := strconv.Atoi(envOr("MAX_STARTING", strconv.Itoa(defaultMaxStarting)))
	if err != nil || maxStarting < 1 {
		log.Fatal("MAX_STARTING must be a number of servers, at least 1")
	}
	uploadMb, err := strconv.ParseInt(envOr("UPLOAD_MAX_MB", "1024"), 10, 64)
	if err != nil || uploadMb < 1 {
		log.Fatal("UPLOAD_MAX_MB must be a positive number of megabytes")
	}
	a := &agent{
		docker:      NewDocker(envOr("DOCKER_SOCKET", "/var/run/docker.sock")),
		token:       token,
		stateDir:    envOr("STATE_DIR", "./state"),
		idle:        time.Duration(idleSec) * time.Second,
		memoryLimit: memoryLimit,
		overbook:    overbook,
		freeMemory:  freeMemory,
		backupDir:   backupDir,
		backupMount: envOr("BACKUP_MOUNT", backupDir),
		volumesDir:  filepath.Clean(envOr("VOLUMES_DIR", "/var/lib/docker/volumes")),
		diskReserve: reserveMb << 20,
		uploadMax:   uploadMb << 20,
		unzipMax:    4 * uploadMb << 20,
		cfKey:       os.Getenv("CF_API_KEY"),
		netOn:       os.Getenv("GAME_NETWORK") == "on",
		starts:      newStartQueue(maxStarting),
		restoring:   map[string]bool{},
	}
	for _, dir := range []string{a.stateDir, a.backupDir} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			log.Fatal(err)
		}
	}
	if own, err := newRotatingLog(filepath.Join(a.stateDir, "agent.log")); err == nil {
		log.SetOutput(io.MultiWriter(os.Stderr, own)) // for the diagnostics (diaglog.go)
	} else {
		log.Printf("agent log file: %v", err)
	}
	a.loadDiskLimits()
	a.loadPeerRoutes()
	a.loadHostAliases()

	// Pull images up front so the first server creation isn't slow.
	go func() {
		prefetch := []string{backupImage, images["JAVA"], images["BEDROCK"], terrariaImages["vanilla"], terrariaImages["tshock"]}
		if tmodSupported() {
			prefetch = append(prefetch, tmodImage, valheimImage, hytaleImage)
		}
		for _, img := range prefetch {
			if err := a.ensureImage(context.Background(), img); err != nil {
				log.Printf("prefetch %s: %v", img, err)
			}
		}
	}()
	a.udp = newUDPWaker(a.wake)
	a.udp.busy = a.startWaiting
	go func() {
		ctx := context.Background()
		a.disableRestartPolicies(ctx)
		a.restoreAfterRestart(ctx)
	}()
	go a.watchAwake(context.Background())
	go a.limitFreeCPU(context.Background())
	go a.watchIdle(context.Background())
	go a.watchBackups(context.Background())
	go a.watchDisk(context.Background())
	go a.watchMetrics(context.Background())
	go a.watchCrashes(context.Background())
	go a.watchBedrockPorts(context.Background())
	go a.watchMemory(context.Background())
	go a.watchKernel()
	go a.warmCrossplay()

	gameAddr := envOr("GAME_ADDR", ":25565")
	ln, err := net.Listen("tcp", gameAddr)
	if err != nil {
		log.Fatalf("game listener: %v", err)
	}
	rt := &router{lookup: a.lookupRoute, wake: a.wake, dial: dialTCP, progress: a.startProgress,
		peerHeader: os.Getenv("PEER_REAL_IP") == "on"}
	go func() { log.Fatal(rt.serve(ln)) }()
	log.Printf("routing Java players on %s", gameAddr)

	addr := envOr("AGENT_ADDR", ":8081")
	log.Printf("agent API listening on %s", addr)
	log.Fatal(http.ListenAndServe(addr, a.routes()))
}

func (a *agent) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, _ *http.Request) { writeJSON(w, 200, map[string]bool{"ok": true}) })
	mux.HandleFunc("GET /stats", a.stats)
	// The machine alone, without asking Docker about every server: quick enough to ask before a start.
	mux.HandleFunc("GET /host", func(w http.ResponseWriter, _ *http.Request) { writeJSON(w, 200, a.hostStats()) })
	a.diagRoutes(mux) // read-only looks for the site's diagnostics (diag.go)
	mux.HandleFunc("GET /containers", a.containersList)
	mux.HandleFunc("GET /ports", a.ports)
	mux.HandleFunc("PUT /disk-limits", a.putDiskLimits)
	mux.HandleFunc("PUT /peer-routes", a.putPeerRoutes)
	mux.HandleFunc("PUT /host-aliases", a.putHostAliases)
	mux.HandleFunc("POST /servers", a.create)
	mux.HandleFunc("PUT /servers/{id}", a.recreate)
	mux.HandleFunc("GET /servers/{id}", a.status)
	mux.HandleFunc("POST /servers/{id}/start", a.start)
	mux.HandleFunc("PUT /servers/{id}/reinstall-loader", a.reinstallLoader)
	mux.HandleFunc("PUT /servers/{id}/next", a.putNext)
	mux.HandleFunc("POST /servers/{id}/stop", a.stop)
	mux.HandleFunc("DELETE /servers/{id}", a.remove)
	mux.HandleFunc("DELETE /servers/{id}/container", a.removeContainer)
	mux.HandleFunc("GET /servers/{id}/logs", a.logs)
	mux.HandleFunc("GET /servers/{id}/xbox", a.xboxGet)
	mux.HandleFunc("PUT /servers/{id}/xbox", a.xboxPut)
	mux.HandleFunc("DELETE /servers/{id}/xbox", a.xboxDelete)
	mux.HandleFunc("POST /servers/{id}/command", a.command)
	mux.HandleFunc("GET /servers/{id}/metrics", a.metricsHandler)
	mux.HandleFunc("GET /servers/{id}/summary", a.monthSummaryHandler)
	mux.HandleFunc("GET /servers/{id}/backups", a.backupsList)
	mux.HandleFunc("POST /servers/{id}/backups", a.backupsCreate)
	mux.HandleFunc("GET /servers/{id}/backups/{file}", a.backupDownload)
	mux.HandleFunc("POST /servers/{id}/backups/{file}/restore", a.backupRestore)
	mux.HandleFunc("PUT /servers/{id}/backups/{file}", a.backupUpload)
	mux.HandleFunc("DELETE /servers/{id}/backups/{file}", a.backupDelete)
	mux.HandleFunc("GET /servers/{id}/export", a.exportFiles)
	mux.HandleFunc("PUT /servers/{id}/import", a.importFiles)
	mux.HandleFunc("PUT /servers/{id}/backups/{file}/keep", a.backupKeep)
	mux.HandleFunc("DELETE /servers/{id}/backups/{file}/keep", a.backupKeep)
	mux.HandleFunc("GET /servers/{id}/trash", a.trashList)
	mux.HandleFunc("DELETE /servers/{id}/trash", a.trashEmpty)
	mux.HandleFunc("POST /servers/{id}/trash/{item}/restore", a.trashRestore)
	mux.HandleFunc("GET /servers/{id}/files", a.filesList)
	mux.HandleFunc("DELETE /servers/{id}/files", a.filesDelete)
	mux.HandleFunc("GET /servers/{id}/files/content", a.filesRead)
	mux.HandleFunc("PUT /servers/{id}/files/content", a.filesWrite)
	mux.HandleFunc("PUT /servers/{id}/files/part", a.filesWritePart)
	mux.HandleFunc("POST /servers/{id}/files/mkdir", a.filesMkdir)
	mux.HandleFunc("POST /servers/{id}/files/rename", a.filesRename)
	mux.HandleFunc("POST /servers/{id}/files/unzip", a.filesUnzip)
	mux.HandleFunc("POST /servers/{id}/files/zip", a.filesZip)
	mux.HandleFunc("POST /servers/{id}/resourcepack/merge", a.packMerge)
	mux.HandleFunc("GET /servers/{id}/files/search", a.filesSearch)
	mux.HandleFunc("GET /servers/{id}/bedrock-packs", a.bedrockPacksList)
	mux.HandleFunc("POST /servers/{id}/bedrock-packs/import", a.bedrockPacksImport)
	mux.HandleFunc("DELETE /servers/{id}/bedrock-packs/{uuid}", a.bedrockPackRemove)
	mux.HandleFunc("GET /servers/{id}/worlds", a.worldsList)
	mux.HandleFunc("GET /servers/{id}/worlds/{name}/download", a.worldDownload)
	mux.HandleFunc("POST /servers/{id}/worlds/import", a.worldImport)
	mux.HandleFunc("DELETE /servers/{id}/worlds/{name}", a.worldDelete)
	mux.HandleFunc("GET /servers/{id}/worlds/{name}/trim", a.worldTrimPreview)
	mux.HandleFunc("GET /servers/{id}/worlds/{name}/map", a.worldMap)
	mux.HandleFunc("POST /servers/{id}/worlds/{name}/trim", a.worldTrim)
	mux.HandleFunc("GET /servers/{id}/usage", a.filesUsage)
	return a.auth(mux)
}

func (a *agent) auth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if r.URL.Path != "/health" && subtle.ConstantTimeCompare([]byte(got), []byte(a.token)) != 1 {
			writeError(w, http.StatusUnauthorized, "unauthorized")
			return
		}
		next.ServeHTTP(w, r)
	})
}

type createRequest struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	Edition    string  `json:"edition"`
	MemoryMb   int     `json:"memoryMb"`
	CPUs       float64 `json:"cpus"`
	Port       int     `json:"port"`
	MaxPlayers int     `json:"maxPlayers"`
	Version    string  `json:"version"`
	Hostname   string  `json:"hostname"`    // Java only: the address players type, e.g. ekipa.mchost.pl
	Password   string  `json:"password"`    // Terraria only: what players type to join; none if empty
	Autostop   bool    `json:"autostop"`    // sleep when nobody is playing (free plan)
	Backups    int     `json:"backupsKept"` // daily backups to keep; 0 for none
	DiskMb     int64   `json:"diskMb"`      // disk space the server's files may take; 0 for no limit

	// Game settings the owner picks in the panel.
	GameMode   string   `json:"gameMode"`         // survival, creative or adventure (Minecraft)
	Difficulty string   `json:"difficulty"`       // peaceful, easy, normal or hard; Terraria: classic, expert, master or journey
	Motd       string   `json:"motd"`             // shown in the server list; the name if empty
	PVP        *bool    `json:"pvp"`              // Java only; on if missing
	Whitelist  bool     `json:"whitelist"`        // only listed players may join
	Players    []string `json:"whitelistPlayers"` // Java profile names or Bedrock gamertags
	// Java on Paper only: false lets in players without a bought Minecraft
	// ("non-premium"); they log in with a password instead. On if missing.
	OnlineMode *bool `json:"onlineMode"`
	// Non-premium with the owner's own login plugin or mod: we add no login addon (loginAddon).
	OwnLogin bool `json:"ownLogin"`
	// Mod loaders only: the image may install alpha builds of mods, which the
	// owner agreed to in the panel (a mod needs a library that only has alphas).
	AlphaMods bool `json:"alphaMods"`
	// Java on Paper only: Bedrock players (phones, consoles, Windows) join too,
	// through the Geyser plugin on the server's port over UDP.
	Crossplay bool `json:"crossplay"`
	// Java only: the machine's address players' games reach the voice chat port
	// on (voice.go); no voice port if empty.
	VoiceHost string `json:"voiceHost"`
	// Java only: players may fly (mods with jetpacks or wings need it), one life
	// (hardcore), command blocks work, and how far from spawn only operators may
	// build (16 if missing, as in Minecraft).
	AllowFlight   bool `json:"allowFlight"`
	Hardcore      bool `json:"hardcore"`
	CommandBlocks bool `json:"commandBlocks"`
	// The Nether, everyone in the server's game mode, hostile mobs. Missing (an
	// older site): server.properties keeps what it has.
	AllowNether     *bool `json:"allowNether"`
	AllowEnd        *bool `json:"allowEnd"` // the End (end.go); missing: as it is
	ForceGamemode   *bool `json:"forceGamemode"`
	SpawnMonsters   *bool `json:"spawnMonsters"`
	SpawnProtection *int  `json:"spawnProtection"`
	// How many chunks around each player the server sends; the plan's default if missing.
	ViewDistance *int `json:"viewDistance"`
	// The resource pack players get on joining. Missing: server.properties keeps
	// whatever it has (an owner may have set one by hand); an empty URL takes it off.
	ResourcePack *resourcePack `json:"resourcePack"`

	// The world the server runs (a folder in its files; see worlds.go) and,
	// for one it hasn't made yet, its seed and type. The image's default
	// world if empty.
	Level     string `json:"level"`
	Seed      string `json:"seed"`
	LevelType string `json:"levelType"` // normal, flat, large_biomes or amplified (Java); small, medium or large (Terraria)

	// What the server runs: on Java one of kinds; on Terraria vanilla, tshock or tmodloader. For a mod pack, where it comes
	// from (modrinth, the default, curseforge, or curseforge-zip for a zip the owner uploaded), the project's slug and the exact
	// pack version (a Modrinth version ID or a CurseForge file ID), so players can
	// install the same one.
	Kind           string `json:"kind"`
	ModpackSource  string `json:"modpackSource"`
	Modpack        string `json:"modpack"`
	ModpackVersion string `json:"modpackVersion"`
	// The pack's mod loader (fabric, forge, neoforge or quilt), so a non-premium pack gets the right login mod.
	ModpackLoader string `json:"modpackLoader"`
	// The build of Fabric, Forge or NeoForge the owner picked, for a mod loader
	// server or a CurseForge pack; the image's own choice if empty.
	LoaderVersion string `json:"loaderVersion"`
	// A CurseForge pack's official server pack (its file ID) and the mods the image
	// may not download, which the agent takes from it (serverpack.go).
	ModpackServerPack string   `json:"modpackServerPack"`
	ModpackHandFiles  []string `json:"modpackHandFiles"`
	// Java on Paper only (not mod packs): Modrinth plugins (slugs or project IDs) the owner added.
	// On tModLoader: the Steam Workshop IDs of the owner's mods.
	Plugins []string `json:"plugins"`
	// Java plugins and mods from Modrinth: the build the owner picked for some of
	// them (project ID -> version ID); the others get the newest for the version.
	PluginVersions map[string]string `json:"pluginVersions"`
	// Java only: the owner's other servers players can go to from this one (links.go).
	Links []serverLink `json:"links"`
	// Java on Paper only: /hub to the mchosting.pl network's hub (hublink.go); off if missing.
	HubLink *hubLink `json:"hubLink"`
	// Hytale only: the sign-ins the server and its downloader use (hytale.go).
	Hytale *hytaleAuth `json:"hytale"`
	// Bedrock, or Java with crossplay: console players join through the
	// owner's Xbox account in their Friends tab (xbox.go). False also signs it
	// out; missing (an older site) leaves it as it is.
	Xbox *bool `json:"xbox"`
}

var (
	validVersion = regexp.MustCompile(`^(LATEST|\d+\.\d+(\.\d+)?)$`)
	// "21.1.77", "21.11.0-beta", "0.16.9" (src/lib/loaderVersions.ts BUILD)
	validLoaderVersion = regexp.MustCompile(`^\d+(\.\d+){1,4}(-beta)?$`)
	validPlayer        = regexp.MustCompile(`^[\p{L}\p{N} _-]{1,32}$`)
	validSeed          = regexp.MustCompile(`^[\p{L}\p{N} _-]{0,32}$`)
	// server.properties names for each world type, which every version since 1.16 understands.
	javaLevelTypes    = map[string]string{"normal": "default", "flat": "flat", "large_biomes": "largebiomes", "amplified": "amplified"}
	bedrockLevelTypes = map[string]string{"normal": "DEFAULT", "flat": "FLAT"}
	gameModes         = map[string]bool{"survival": true, "creative": true, "adventure": true}
	difficulties      = map[string]bool{"peaceful": true, "easy": true, "normal": true, "hard": true}
)

// A CurseForge pack from a zip the owner uploaded (as <file ID>.zip in packUploadDir),
// for packs whose authors allow downloads only on CurseForge.
const (
	curseforgeZip = "curseforge-zip"
	packUploadDir = "paczka-curseforge" // the panel's PACK_UPLOAD_DIR
)

// curseforge says the pack comes from CurseForge, downloaded by the image or uploaded.
func (req *createRequest) curseforge() bool {
	return req.ModpackSource == "curseforge" || req.ModpackSource == curseforgeZip
}

func (req *createRequest) validate() error {
	switch req.Edition {
	case "TERRARIA":
		return req.validateTerraria()
	case "VALHEIM":
		return req.validateValheim()
	case "HYTALE":
		return req.validateHytale()
	}
	if req.Hytale != nil {
		return errors.New("only Hytale servers take Hytale sign-ins")
	}
	if _, ok := images[req.Edition]; !ok {
		return errors.New("edition must be JAVA, BEDROCK, TERRARIA, VALHEIM or HYTALE")
	}
	switch {
	case !validID.MatchString(req.ID):
		return errors.New("invalid id")
	case req.MemoryMb < 512 || req.Port < 1024 || req.Port > 65535 || req.CPUs <= 0 || req.DiskMb < 0:
		return errors.New("invalid memoryMb, cpus, port or diskMb")
	case req.Edition == "JAVA" && !validHost.MatchString(req.Hostname):
		return errors.New("java servers need a valid hostname")
	}
	if req.Version == "" {
		req.Version = "LATEST"
	}
	if req.GameMode == "" {
		req.GameMode = "survival"
	}
	if req.Difficulty == "" {
		req.Difficulty = "easy"
	}
	if req.Kind == "" {
		req.Kind = "vanilla"
	}
	switch {
	case !kinds[req.Kind] || (req.Kind != "vanilla" && req.Edition != "JAVA"):
		return errors.New("kind must be vanilla, skyblock, skymap, halloween, minigames, oneblock, modpack, fabric, forge or neoforge (Java only)")
	case req.Kind == "modpack" && req.curseforge() && (!validModpack.MatchString(req.Modpack) || !validCurseFile.MatchString(req.ModpackVersion)):
		return errors.New("a CurseForge modpack server needs the pack's slug and a file ID as modpackVersion")
	case req.Kind == "modpack" && !req.curseforge() && (!validModpack.MatchString(req.Modpack) || !validModrinthID.MatchString(req.ModpackVersion)):
		return errors.New("a modpack server needs a Modrinth modpack and modpackVersion")
	case req.ModpackSource != "" && (req.Kind != "modpack" || (req.ModpackSource != "modrinth" && !req.curseforge())):
		return errors.New("modpackSource must be modrinth, curseforge or curseforge-zip, for a modpack server")
	case validServerPack(req) != nil:
		return validServerPack(req)
	case len(req.Links) > 0 && req.Edition != "JAVA":
		return errors.New("links need a Java server")
	case validLinks(req.Links, req.Hostname) != nil:
		return validLinks(req.Links, req.Hostname)
	case len(req.Plugins) > 0 && (req.Edition != "JAVA" || req.Kind == "modpack"):
		return errors.New("plugins need a Java server on Paper (not a mod pack)")
	case len(req.Plugins) > 100:
		return errors.New("at most 100 plugins")
	case len(req.PluginVersions) > 100:
		return errors.New("at most 100 plugin versions")
	}
	for id, v := range req.PluginVersions {
		if !modrinthID.MatchString(id) || !modrinthID.MatchString(v) {
			return fmt.Errorf("invalid plugin version %q: %q", id, v)
		}
	}
	for _, p := range req.Plugins {
		ref, cf := strings.CutPrefix(p, "cf:")
		switch {
		case cf && loaderTypes[req.Kind] == "":
			return fmt.Errorf("CurseForge mods need a mod loader: %q", p)
		case cf && !curseforgeRef.MatchString(ref), !cf && !validModpack.MatchString(p):
			return fmt.Errorf("invalid plugin %q", p)
		}
	}
	switch {
	case !validVersion.MatchString(req.Version):
		return errors.New("invalid version")
	case !gameModes[req.GameMode] || !difficulties[req.Difficulty]:
		return errors.New("invalid gameMode or difficulty")
	case len([]rune(req.Motd)) > 100 || strings.ContainsFunc(req.Motd, unicode.IsControl):
		return errors.New("motd must be one line of up to 100 characters")
	case len(req.Players) > 200:
		return errors.New("at most 200 whitelisted players")
	}
	for _, p := range req.Players {
		if !validPlayer.MatchString(p) {
			return fmt.Errorf("invalid player name %q", p)
		}
	}
	levelTypes := javaLevelTypes
	if req.Edition == "BEDROCK" {
		levelTypes = bedrockLevelTypes
	}
	switch {
	case req.offline() && req.Edition != "JAVA":
		return errors.New("only Java servers can run non-premium")
	case req.ourLogin() && loginAddon(req.loginKind(), req.Version) == "":
		// The owner's own login addon (ownLogin) works on any version; ours only where it's made for.
		return errors.New("our login addon needs Paper, or a mod loader (or a pack on one) on a version its login mod runs on; send ownLogin otherwise")
	case req.ModpackLoader != "" && req.Kind != "modpack":
		return errors.New("modpackLoader is for a modpack server")
	case req.LoaderVersion != "" && (!validLoaderVersion.MatchString(req.LoaderVersion) || (loaderTypes[req.Kind] == "" && !(req.Kind == "modpack" && req.curseforge()))):
		return errors.New("loaderVersion must be a build number, for a mod loader server or a CurseForge pack")
	case req.Crossplay && (req.Edition != "JAVA" || !crossplayKind(req.Kind)):
		return errors.New("only Java servers on Paper, Fabric or NeoForge can run crossplay")
	case req.HubLink != nil && (req.Edition != "JAVA" || !paperKinds[req.Kind]):
		return errors.New("only Java servers on Paper can link to the hub")
	case req.HubLink.valid() != nil:
		return req.HubLink.valid()
	case req.VoiceHost != "" && (req.Edition != "JAVA" || !validHost.MatchString(req.VoiceHost) || req.webMapPort() > 65535):
		return errors.New("voiceHost needs a Java server, a valid hostname and a port that leaves room for the voice and map ports")
	case req.ResourcePack != nil && req.Edition != "JAVA":
		return errors.New("only Java servers take a resource pack")
	case req.Level != "" && !validWorldName.MatchString(req.Level):
		return errors.New("invalid level")
	case !validSeed.MatchString(req.Seed):
		return errors.New("invalid seed")
	case req.LevelType != "" && levelTypes[req.LevelType] == "":
		return errors.New("invalid levelType")
	}
	return req.ResourcePack.validate()
}

func (req *createRequest) validateTerraria() error {
	if req.Kind == "" {
		req.Kind = "vanilla"
	}
	if req.Difficulty == "" {
		req.Difficulty = "classic"
	}
	if req.LevelType == "" {
		req.LevelType = "medium"
	}
	switch {
	case !validID.MatchString(req.ID):
		return errors.New("invalid id")
	case req.MemoryMb < 512 || req.Port < 1024 || req.Port > 65535 || req.CPUs <= 0 || req.DiskMb < 0:
		return errors.New("invalid memoryMb, cpus, port or diskMb")
	case terrariaImages[req.Kind] == "":
		return errors.New("a Terraria server's kind must be vanilla, tshock or tmodloader")
	case req.Kind == "tmodloader" && !tmodSupported():
		return errors.New("tModLoader servers need an x86 (amd64) machine")
	case terrariaDifficulties[req.Difficulty] == "":
		return errors.New("a Terraria world's difficulty must be classic, expert, master or journey")
	case terrariaSizes[req.LevelType] == "":
		return errors.New("a Terraria world's size (levelType) must be small, medium or large")
	case !validTerrariaPassword.MatchString(req.Password):
		return errors.New("the password must be up to 32 letters, digits or symbols, without spaces")
	case len([]rune(req.Motd)) > 100 || strings.ContainsFunc(req.Motd, unicode.IsControl):
		return errors.New("motd must be one line of up to 100 characters")
	case req.Level != "" && !validWorldName.MatchString(req.Level):
		return errors.New("invalid level")
	case !validSeed.MatchString(req.Seed):
		return errors.New("invalid seed")
	case len(req.Plugins) > 0 && req.Kind != "tmodloader":
		return errors.New("only tModLoader servers take mods")
	case len(req.Plugins) > 100:
		return errors.New("at most 100 mods")
	case req.Whitelist || req.Crossplay || req.offline() || req.Modpack != "" || req.Hostname != "":
		return errors.New("whitelist, crossplay, onlineMode, modpacks and hostnames are Minecraft only")
	case req.VoiceHost != "":
		return errors.New("voiceHost is Minecraft Java only")
	}
	for _, id := range req.Plugins {
		if !validWorkshopID.MatchString(id) {
			return fmt.Errorf("invalid Steam Workshop ID %q", id)
		}
	}
	req.Version = "LATEST"
	return nil
}

// offline reports whether the server lets in players without a bought Minecraft.
func (req *createRequest) offline() bool { return req.OnlineMode != nil && !*req.OnlineMode }

// ourLogin is whether we add the login addon: a non-premium server whose owner didn't pick their own.
func (req *createRequest) ourLogin() bool { return req.offline() && !req.OwnLogin }

// loginAddon is the login addon whose settings we write on a non-premium server:
// ours, or AuthMe, EasyAuth or EasyLogin the owner added in Plugins or Mods
// themselves (the default since 2026-11-14), so it works with the shared router
// address from the first start too (agent/login.go loginOverrides).
func (req *createRequest) loginAddon() string {
	if !req.offline() {
		return ""
	}
	if !req.OwnLogin {
		return loginAddon(req.loginKind(), req.Version)
	}
	for _, p := range req.Plugins {
		if _, ok := loginConfigs[p]; ok {
			return p
		}
	}
	return ""
}

// image is the server's container image: imageFor, except that a non-premium
// Fabric pack runs on Java 21, as a Fabric server of its version does. Fabric
// packs on 1.20.4 or older otherwise get Java 17 (with Forge packs), but
// EasyAuth's builds are made for Java 21, and its mixins then make Minecraft's
// own classes unloadable on Java 17 ("class_1297 has been compiled by a more
// recent version of the Java Runtime", Better MC BMC2, 2026-11-01).
func (req *createRequest) image() string {
	image := imageFor(req.Edition, req.Version, req.Kind)
	if req.Kind == "modpack" && req.offline() && req.ModpackLoader == "fabric" && image == "itzg/minecraft-server:java17" {
		return "itzg/minecraft-server:java21"
	}
	return image
}

// loginKind is what picks the login addon (loginAddon): the server's kind, or a mod pack's loader.
func (req *createRequest) loginKind() string {
	if req.Kind == "modpack" {
		return req.ModpackLoader
	}
	return req.Kind
}

// level is the world the server runs.
func (req *createRequest) level() string {
	switch {
	case req.Level != "":
		return req.Level
	case req.Edition == "BEDROCK":
		return defaultBedrockLevel
	case req.Edition == "TERRARIA":
		return defaultTerrariaLevel
	case req.Edition == "VALHEIM":
		return defaultValheimWorld
	case req.Edition == "HYTALE":
		return "default" // Hytale keeps its own worlds in universe/worlds
	}
	return defaultJavaLevel
}

func (a *agent) create(w http.ResponseWriter, r *http.Request) {
	var req createRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	if err := req.validate(); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	a.dropNext(req.ID)
	if err := a.setDiskLimits(map[string]int64{req.ID: req.DiskMb}, false); err != nil {
		log.Printf("disk limit %s: %v", req.ID, err)
	}
	if a.handleDockerErr(w, a.run(r.Context(), req, true)) {
		return
	}
	log.Printf("created %s (%s, %d MB, port %d, autostop %v)", containerName(req.ID), req.Edition, req.MemoryMb, req.Port, req.Autostop)
	writeJSON(w, http.StatusCreated, map[string]string{"container": containerName(req.ID)})
}

// recreate replaces the container with a new spec (e.g. after a plan change),
// keeping the world volume, and starts it.
func (a *agent) recreate(w http.ResponseWriter, r *http.Request) {
	var req createRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	req.ID = r.PathValue("id")
	if err := req.validate(); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	defer a.lockServer(req.ID)() // not mid-backup or mid-restore
	// Finish even if the panel stops waiting (it restarts on an update): the panel has
	// already saved the change, so the server must not stay in its old container.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), startRunMax)
	defer cancel()
	name := containerName(req.ID)
	// ?start=if-running keeps a stopped or sleeping server off (new settings);
	// otherwise the server starts (a plan was just paid for).
	start := true
	if r.URL.Query().Get("start") == "if-running" {
		info, err := a.docker.InspectContainer(ctx, name)
		if err != nil && !errors.Is(err, errNotFound) {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		start = err == nil && (info.State.Status == "running" || info.State.Status == "restarting")
	}
	if a.handleDockerErr(w, a.rebuild(ctx, req, start)) {
		return
	}
	// Said back, so the panel can tell a machine whose agent is too old to know the setting.
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "loaderVersion": req.LoaderVersion})
}

// rebuild replaces the server's container with one made from req, keeping
// its world, and starts it if start is set. The caller holds lockServer.
func (a *agent) rebuild(ctx context.Context, req createRequest, start bool) error {
	name := containerName(req.ID)
	a.dropNext(req.ID) // this spec is the newest
	if err := a.docker.StopContainer(ctx, name, 60); err != nil && !errors.Is(err, errNotFound) {
		return err
	}
	a.fixBrokenLoader(ctx, req.ID) // reads the old container's log, which goes with it
	a.renewSimulation(ctx, req)    // reads the old container's settings
	if err := a.docker.RemoveContainer(ctx, name); err != nil && !errors.Is(err, errNotFound) {
		return err
	}
	if err := a.setDiskLimits(map[string]int64{req.ID: req.DiskMb}, false); err != nil {
		log.Printf("disk limit %s: %v", req.ID, err)
	}
	if err := a.run(ctx, req, start); err != nil {
		return err
	}
	a.pruneBackups(req.ID, req.Backups, req.Backups >= 2) // a smaller plan keeps fewer
	log.Printf("recreated %s (%d MB, autostop %v, %d backups)", name, req.MemoryMb, req.Autostop, req.Backups)
	return nil
}

// run creates the server's container and, if start is set, starts it.
func (a *agent) run(ctx context.Context, req createRequest, start bool) error {
	image := req.image()
	if req.Edition == "TERRARIA" || req.Edition == "VALHEIM" || req.Edition == "HYTALE" {
		// Minecraft images fetch the newest game when the server starts; Terraria's
		// images carry it, so a new container takes the newest image (players'
		// games update themselves and only join a server on the same version).
		pullCtx, cancel := context.WithTimeout(ctx, 3*time.Minute)
		if err := a.docker.PullImage(pullCtx, image); err != nil {
			log.Printf("pull %s: %v (using the one we have)", image, err)
		}
		cancel()
	}
	if err := a.ensureImage(ctx, image); err != nil {
		return err
	}
	name := containerName(req.ID)
	spec := a.containerSpec(req, image)
	if req.Edition == "JAVA" {
		spec["Env"], _ = keepSimulation(spec["Env"].([]string), numberProp(a.ownerProperties(ctx, req.ID), simulationProp))
	}
	hc := spec["HostConfig"].(map[string]any)
	hc["Dns"] = gameDNS
	if a.ensureGameNetwork(ctx) {
		hc["NetworkMode"] = gameNetwork
	}
	if err := a.docker.CreateContainer(ctx, name, spec); err != nil {
		return err
	}
	a.forgetServerList() // the router finds a new address at once
	if addon := req.loginAddon(); addon != "" {
		a.prepareLogin(ctx, req.ID, addon)
	}
	if req.Edition == "JAVA" {
		a.prepareIslands(ctx, req.ID, req.Kind)
		a.prepareMinigames(ctx, req.ID, req.Kind, req.level())
		a.prepareEnd(ctx, req)
		a.prepareLinks(ctx, req.ID, req.level(), req.Links, pluginLinks(req.HubLink))
		a.prepareHubLink(ctx, req.ID, req.HubLink)
	}
	a.syncXboxLater(ctx, req)
	if !start {
		return nil
	}
	if err := a.startServer(ctx, req.ID); !errors.Is(err, errDiskFull) {
		return err
	}
	// Made, but too full to start: its status says so, and its owner can make room.
	log.Printf("%s not started: over its disk limit", name)
	return nil
}

func (a *agent) containerSpec(req createRequest, image string) map[string]any {
	small := req.Autostop && a.freeMemory > 0 && req.MemoryMb > a.freeMemory
	if small {
		req.MemoryMb = a.freeMemory
	}
	spec := a.gameSpec(req, image)
	if small {
		// Too little memory for every free server's whole plan: may swap rather than be killed when they all grow.
		hc := spec["HostConfig"].(map[string]any)
		hc["MemorySwap"] = hc["Memory"].(int64) + int64(freeSwapMb)<<20
	}
	return spec
}

// Java uses memory beyond its heap (classes, threads, the garbage collector,
// network buffers for Geyser), so its container gets a quarter of the plan on
// top, at least 1 GB: with only 512 MB a Starter with Geyser was OOM-killed
// right after starting. Network buffers are capped (by default they may grow
// as big as the heap) so they stay inside that room.
func directMemoryMb(req createRequest) int {
	// Half of that room, between 512 MB and 1 GB. 256 MB was too little: a
	// Paper server with BetterView (2026-11-23) spammed "Cannot reserve ... of
	// direct buffer memory" at 256 MB. The container's limit doesn't change, so
	// a machine holds just as many servers as before.
	return min(1024, max(512, (javaLimitMb(req)-req.MemoryMb)/2))
}

func javaHeadroomMb(planMb int) int { return max(1024, planMb/4) }

// crossplayHeadroomMb is the room a Java server with Geyser and Floodgate gets:
// Geyser's Bedrock data and NetherNet keep more outside the heap, and a free
// 2 GB crossplay server with a few players reached 3.1 GB and was OOM-killed
// in its 3 GB container (2026-11-12).
const crossplayHeadroomMb = 1536

func javaLimitMb(req createRequest) int {
	room := javaHeadroomMb(req.MemoryMb)
	if req.Crossplay {
		room = max(room, crossplayHeadroomMb)
	}
	return req.MemoryMb + room
}

func (a *agent) gameSpec(req createRequest, image string) map[string]any {
	maxPlayers := fmt.Sprint(req.MaxPlayers)
	if req.MaxPlayers <= 0 {
		maxPlayers = "1000"
	}
	motd := req.Motd
	if motd == "" {
		motd = req.Name
	}
	env := []string{"EULA=TRUE", "MAX_PLAYERS=" + maxPlayers, "DIFFICULTY=" + req.Difficulty}
	labels := map[string]string{
		"mchost.server":   req.ID,
		"mchost.edition":  req.Edition,
		"mchost.port":     fmt.Sprint(req.Port),
		"mchost.autostop": fmt.Sprint(req.Autostop),
		"mchost.memory":   fmt.Sprint(req.MemoryMb),
		"mchost.backups":  fmt.Sprint(req.Backups),
		"mchost.level":    req.level(),
		"mchost.name":     req.Name, // shown to Bedrock players while the server is stopped (bedrock.go)
	}
	if req.Edition == "TERRARIA" {
		// Players connect straight to the server's port: no router, no hostname.
		env, entrypoint := terrariaSpec(req)
		labels["mchost.maxplayers"] = fmt.Sprint(req.terrariaSlots())
		bindings := map[string]any{terrariaPort: []map[string]string{{"HostIp": "", "HostPort": fmt.Sprint(req.Port)}}}
		spec := serverSpec(req, image, env, labels, bindings, false, req.MemoryMb, entrypoint)
		spec["Healthcheck"] = terrariaHealthcheck(req.Kind)
		return spec
	}
	if req.Edition == "VALHEIM" {
		// Valheim's game port, over UDP; its Steam query port stays inside (valheimPlayers).
		labels["mchost.maxplayers"] = fmt.Sprint(valheimMaxPlayer)
		bindings := map[string]any{valheimPort: []map[string]string{{"HostIp": "", "HostPort": fmt.Sprint(req.Port)}}}
		spec := serverSpec(req, image, valheimSpec(req), labels, bindings, false, req.MemoryMb+512, nil)
		spec["HostConfig"].(map[string]any)["Mounts"] = valheimMounts(req.ID)
		spec["Healthcheck"] = udpHealthcheck(2456, 20*time.Minute) // the first start installs the game
		return spec
	}
	if req.Edition == "HYTALE" {
		env, entrypoint := hytaleSpec(req)
		bindings := map[string]any{hytalePort: []map[string]string{{"HostIp": "", "HostPort": fmt.Sprint(req.Port)}}}
		spec := serverSpec(req, image, env, labels, bindings, false, req.MemoryMb+javaHeadroomMb(req.MemoryMb), entrypoint)
		spec["Healthcheck"] = udpHealthcheck(5520, 30*time.Minute) // the first start downloads about 3 GB
		return spec
	}
	var containerPort, hostIP string
	var entrypoint []string
	bindings := map[string]any{} // more ports than the main one, if any
	tty := false
	// Leave headroom above the JVM heap for the JVM itself, or the kernel OOM-kills it.
	limitMb := req.MemoryMb
	if req.Edition == "JAVA" {
		pvp := req.PVP == nil || *req.PVP || req.Kind == "minigames" // SkyWars and Chowany are fights
		switch req.Kind {
		case "skyblock", "oneblock":
			// The image picks the newest Minecraft version all the game mode's plugins support.
			env = append(env, "TYPE=PAPER", "VERSION_FROM_MODRINTH_PROJECTS=TRUE", "PRE_START_SCRIPT="+addonsScriptPath)
			entrypoint = islandsEntrypoint // puts the game mode where BentoBox loads it
		case "skymap":
			// Classic Skyblock: an empty world, where the agent builds the islands (skymap.go).
			env = append(env, "TYPE=PAPER", "VERSION="+req.Version, "LEVEL_TYPE=flat", "GENERATOR_SETTINGS="+skyMapGenerator)
			labels["mchost.skymap"] = "true"
		case "halloween":
			// An ordinary world, where the agent builds a Halloween square at spawn (halloween.go).
			env = append(env, "TYPE=PAPER", "VERSION="+req.Version)
			labels["mchost.halloween"] = "true"
		case "minigames":
			// Minigames: an empty world, where the data pack builds its lobby and arenas (minigames.go).
			env = append(env, "TYPE=PAPER", "VERSION="+req.Version, "LEVEL_TYPE=flat", "GENERATOR_SETTINGS="+skyMapGenerator)
			labels["mchost.minigames"] = "true"
		case "modpack":
			// The image installs the pack's mod loader and server-side mods.
			if req.curseforge() {
				// The pack's manifest says which Minecraft and loader it runs on.
				env = append(env, "TYPE=AUTO_CURSEFORGE", "CF_SLUG="+req.Modpack, "PRE_START_SCRIPT="+loginScriptPath)
				if req.ModpackSource == curseforgeZip {
					// A pack its authors let others download only on CurseForge: the owner
					// uploaded its zip, and the mods the image may not download, into the
					// server's files (the panel's Server type page).
					env = append(env, "CF_MODPACK_ZIP=/data/"+packUploadDir+"/"+req.ModpackVersion+".zip", "CF_DOWNLOADS_REPO=/data/"+packUploadDir+"/mody")
				} else {
					env = append(env, "CF_FILE_ID="+req.ModpackVersion)
					env = append(env, serverPackEnv(&req)...)
				}
				if req.LoaderVersion != "" {
					env = append(env, "CF_MOD_LOADER_VERSION="+req.LoaderVersion)
				}
				if a.cfKey != "" {
					env = append(env, "CF_API_KEY="+a.cfKey)
				}
				entrypoint = loginEntrypoint
				if req.ModpackServerPack != "" {
					entrypoint = withServerPack(entrypoint)
				}
			} else {
				env = append(env, "TYPE=MODRINTH", "MODRINTH_MODPACK="+req.Modpack, "MODRINTH_VERSION="+req.ModpackVersion, "VERSION="+req.Version,
					"MODRINTH_EXCLUDE_FILES="+strings.Join(packExcludes, ","), "MODRINTH_FORCE_INCLUDE_FILES="+strings.Join(packIncludes, ","),
					"PRE_START_SCRIPT="+packScriptPath)
				entrypoint = packEntrypoint
				labels["mchost.pregen"] = "true" // packScript adds Chunky; see pregen.go
			}
			env = append(env, packLoginEnv(&req)...)
		case "fabric", "forge", "neoforge":
			// The image installs the loader for the version; pluginEnv adds the mods.
			env = append(env, "TYPE="+loaderTypes[req.Kind], "VERSION="+req.Version)
			if req.LoaderVersion != "" {
				env = append(env, loaderVersionEnv[req.Kind]+"="+req.LoaderVersion)
			}
			if a.cfKey != "" && slices.ContainsFunc(req.Plugins, func(p string) bool { return strings.HasPrefix(p, "cf:") }) {
				env = append(env, "CF_API_KEY="+a.cfKey) // for the CurseForge mods
			}
		default:
			env = append(env, "TYPE=PAPER", "VERSION="+req.Version)
		}
		if req.Kind != "modpack" {
			env = append(env, fitPluginEnv(&req, image, pluginEnv(req.Kind, req.Version, req.Plugins, req.PluginVersions, req.ourLogin(), req.Crossplay, req.AlphaMods))...)
			// A mod listing a library with no build here goes in without it (moddeps.go).
			env = a.skipMissingLibs(req.ID, env)
		}
		// Always set: the image only writes the properties it's given, so going back
		// from non-premium has to say so.
		env = append(env, fmt.Sprintf("ONLINE_MODE=%v", !req.offline()))
		spawnProtection := 16
		if req.SpawnProtection != nil {
			spawnProtection = *req.SpawnProtection
		}
		if req.Kind == "minigames" {
			spawnProtection = 0 // it would keep players from pressing the lobby's buttons; the lobby is in adventure mode
		}
		env = append(env, fmt.Sprintf("ALLOW_FLIGHT=%v", req.AllowFlight), fmt.Sprintf("HARDCORE=%v", req.Hardcore),
			fmt.Sprintf("ENABLE_COMMAND_BLOCK=%v", req.CommandBlocks), fmt.Sprintf("SPAWN_PROTECTION=%d", spawnProtection))
		for name, on := range map[string]*bool{"ALLOW_NETHER": req.AllowNether, "FORCE_GAMEMODE": req.ForceGamemode, "SPAWN_MONSTERS": req.SpawnMonsters} {
			if on != nil {
				env = append(env, fmt.Sprintf("%s=%v", name, *on))
			}
		}
		env = append(env, req.ResourcePack.env()...)
		env = append(env, linksEnv(req.Links, req.HubLink != nil)...)
		if req.Level != "" {
			env = append(env, "LEVEL="+req.Level)
		}
		if req.Seed != "" {
			env = append(env, "SEED="+req.Seed)
		}
		if req.LevelType != "" && req.Kind != "skymap" && req.Kind != "minigames" {
			env = append(env, "LEVEL_TYPE="+javaLevelTypes[req.LevelType])
		}
		// Java starts with a small heap and grows it only as far as the players
		// need, up to the plan; an idle one gives memory back to the machine.
		// Aikar's garbage collector flags avoid the pauses that stall chunk loading.
		env = append(env, fmt.Sprintf("INIT_MEMORY=%dM", min(req.MemoryMb, initialHeapMb)), fmt.Sprintf("MAX_MEMORY=%dM", req.MemoryMb),
			jvmOpts(image, directMemoryMb(req)), "USE_AIKAR_FLAGS=true", "ENABLE_RCON=true", noWatchdog,
			"MOTD="+motd, "MODE="+req.GameMode, fmt.Sprintf("PVP=%v", pvp), fmt.Sprintf("ENABLE_WHITELIST=%v", req.Whitelist))
		if req.Whitelist {
			players := whitelistEntries(&req)
			// The panel's list replaces whatever the server had, so removing a player works.
			env = append(env, "WHITELIST="+strings.Join(players, ","), "EXISTING_WHITELIST_FILE=SYNCHRONIZE", "ENFORCE_WHITELIST=TRUE")
		}
		// run puts the owner's own simulation distance in place of ours (simulation.go).
		view := req.viewDistance()
		env = append(env, fmt.Sprintf("%s%d", viewDistanceEnv, view), fmt.Sprintf("%s%d", simulationEnv, ourSimulation(view)))
		if req.Autostop {
			// The image stops the server by itself once nobody has played for this long.
			env = append(env, "ENABLE_AUTOSTOP=TRUE", a.autostopEst(), a.autostopInit())
		}
		labels["mchost.host"] = req.Hostname
		containerPort = "25565/tcp"
		hostIP = "127.0.0.1" // players come in through the router, not directly
		limitMb = javaLimitMb(req)
		if req.HubLink != nil {
			labels[hubLinkLabel] = "true" // startServer puts mchosting-link in (hublink.go)
		}
		if req.Crossplay {
			if paperKinds[req.Kind] {
				labels["mchost.crossplay"] = "true" // startServer puts Geyser and Floodgate in (crossplay.go)
			} // else they're mods from Modrinth (pluginEnv)
			// Bedrock has no hostname to route by, so Geyser gets the server's own
			// port, open to everyone, over UDP for play and TCP for NetherNet's
			// first step. That takes the TCP port the Java side is otherwise
			// published on, which nobody needs: the router dials the container.
			bindings[geyserPort] = []map[string]string{{"HostIp": "", "HostPort": fmt.Sprint(req.Port)}}
			bindings[signalingPort] = []map[string]string{{"HostIp": "", "HostPort": fmt.Sprint(req.Port)}}
			env = append(env, "JVM_OPTS="+geyserNetherNetOpts(req))
			containerPort = ""
		}
	} else {
		env = append(env, "VERSION="+req.Version, "SERVER_NAME="+motd, "GAMEMODE="+req.GameMode)
		if req.Level != "" {
			env = append(env, "LEVEL_NAME="+req.Level)
		}
		if req.Seed != "" {
			env = append(env, "LEVEL_SEED="+req.Seed)
		}
		if req.LevelType != "" {
			env = append(env, "LEVEL_TYPE="+bedrockLevelTypes[req.LevelType])
		}
		if req.Whitelist {
			env = append(env, "ALLOW_LIST=true", "ALLOW_LIST_USERS="+strings.Join(req.Players, ","))
		} else {
			// Recent Bedrock servers turn the allow list on by default, which keeps everyone out.
			env = append(env, "ALLOW_LIST=false")
		}
		// NetherNet: the HTTP part on the server's port over TCP, then one UDP
		// port per player from a range of the server's own, which the server
		// tells the game together with the machine's public address. Nothing
		// listens on the UDP port players type any more; it stays published
		// for the waker, which answers older games there while the server is off.
		first, last := req.bedrockPlayPorts()
		env = append(env, "TRANSPORT=nethernet", fmt.Sprintf("SERVER_UDP_PORTS=%s:%d-%d:%d-%d", bedrockUDPAddress(), first, last, first, last))
		bindings[signalingPort] = []map[string]string{{"HostIp": "", "HostPort": fmt.Sprint(req.Port)}}
		for p := first; p <= last; p++ {
			bindings[fmt.Sprintf("%d/udp", p)] = []map[string]string{{"HostIp": "", "HostPort": fmt.Sprint(p)}}
		}
		containerPort = "19132/udp"
		tty = true // send-command writes to the server's stdin
	}
	if containerPort != "" {
		bindings[containerPort] = []map[string]string{{"HostIp": hostIP, "HostPort": fmt.Sprint(req.Port)}}
	}
	if req.Edition == "JAVA" {
		entrypoint = withWebMap(req, bindings, withVoiceChat(req, bindings, withUnfinishedWorldCheck(entrypoint)))
	}
	return serverSpec(req, image, env, labels, bindings, tty, limitMb, entrypoint)
}

// serverSpec is the container for a game server, whatever the game.
func serverSpec(req createRequest, image string, env []string, labels map[string]string, bindings map[string]any, tty bool, limitMb int, entrypoint []string) map[string]any {
	nanoCPUs, cpuShares := cpuLimits(req.CPUs, req.Autostop)
	exposed := map[string]any{}
	for port := range bindings {
		exposed[port] = map[string]any{}
	}
	spec := map[string]any{
		"Image":        image,
		"Env":          env,
		"Tty":          tty,
		"OpenStdin":    tty,
		"ExposedPorts": exposed,
		"Labels":       labels,
		"HostConfig": map[string]any{
			"Memory":     int64(limitMb) * 1024 * 1024,
			"MemorySwap": int64(limitMb) * 1024 * 1024, // no swap
			// See cpuLimits.
			"NanoCpus":  nanoCPUs,
			"CpuShares": cpuShares,
			"PidsLimit": 512,
			// When the whole machine runs out of memory, the kernel kills free
			// servers before paid ones, and the biggest plan last (memguard.go).
			"OomScoreAdj": oomScoreAdj(req.Autostop, limitMb),
			// Keep only the newest console output: it holds players' IP addresses and would otherwise fill the disk.
			"LogConfig": map[string]any{"Type": "json-file", "Config": map[string]string{"max-size": "10m", "max-file": "3"}},
			// Docker starts nothing by itself: after a crash auto-repair decides
			// (autorepair.go), and after Docker restarts the agent brings servers
			// back a few at a time (startqueue.go). Docker's own restarts started
			// ~39 servers at once on n8 on 2026-12-16 and the machine ran out of memory.
			"RestartPolicy": restartPolicyNo,
			"PortBindings":  bindings,
			"Mounts":        []map[string]any{{"Type": "volume", "Source": containerName(req.ID), "Target": "/data"}},
			// Players' plugins and mods run inside: nothing in there may gain
			// more rights than it started with, or forge packets to its neighbours.
			"SecurityOpt": []string{"no-new-privileges:true"},
			"CapDrop":     []string{"NET_RAW"},
		},
	}
	if entrypoint != nil {
		spec["Entrypoint"] = entrypoint
		spec["Cmd"] = []string{}
	}
	return spec
}

func (a *agent) status(w http.ResponseWriter, r *http.Request) {
	id, ok := a.idFrom(w, r)
	if !ok {
		return
	}
	info, err := a.docker.InspectContainer(r.Context(), containerName(id))
	if a.handleDockerErr(w, err) {
		return
	}
	resp := map[string]any{
		"state":        info.State.Status, // created, running, restarting, exited, ...
		"startedAt":    info.State.StartedAt,
		"exitCode":     info.State.ExitCode,
		"restartCount": info.RestartCount,
	}
	// What the container runs (PAPER, NEOFORGE...), so the panel notices one that isn't what it has saved.
	for _, e := range info.Config.Env {
		if t, ok := strings.CutPrefix(e, "TYPE="); ok {
			resp["type"] = t
		}
	}
	if info.State.Status != "running" && info.State.Status != "restarting" {
		reason := a.stopReason(id, info)
		if a.startWaiting(id) {
			reason = "queued" // the panel shows it as starting
		}
		resp["stopReason"] = reason
		// The start stopped on a mod with only alpha builds: the panel asks the
		// owner whether to allow them (alphaMods), and names the mods.
		if reason == "crashed" && slices.Contains(info.Config.Env, betaMods) {
			if names := a.lastStartAlphaOnly(r.Context(), id); len(names) > 0 {
				resp["alphaOnly"] = names
			}
		}
		// The start stopped on a library a mod needs that the server can't get:
		// the panel names the mod and the library in a window (moddeps.go).
		if reason == "crashed" && slices.ContainsFunc(info.Config.Env, func(e string) bool { _, ok := envKinds[e]; return ok && e != "TYPE=PAPER" }) {
			if libs := a.lastStartMissingLibs(r.Context(), id); len(libs) > 0 {
				resp["missingLibs"] = libs
			}
		}
	}
	if info.State.Health != nil {
		resp["health"] = info.State.Health.Status // starting, healthy, unhealthy
		// A big mod pack can lag so hard that the image's ping times out
		// although the server is up; its log says so (ready.go).
		if info.State.Status == "running" && info.State.Health.Status != "healthy" && a.loggedReady(r.Context(), id, info.State.StartedAt) {
			resp["health"] = "healthy"
		}
	}
	for k, v := range a.diskInfo(id) {
		resp[k] = v
	}
	writeJSON(w, http.StatusOK, resp)
}

// stopReason explains a stopped container: the owner stopped it, it fell
// asleep for lack of players, or it crashed.
func (a *agent) stopReason(id string, info *ContainerInfo) string {
	switch {
	case a.hasMarker(id, "disk"):
		return "disk"
	case a.hasMarker(id, "stopped"):
		return "stopped"
	case a.hasMarker(id, "sleeping"):
		return "sleeping"
	case info.Config.Labels["mchost.autostop"] == "true" && info.State.ExitCode == 0:
		return "sleeping" // Java's built-in autostop exits cleanly
	case info.Config.Labels["mchost.autostop"] == "true" && a.sleptOnExit(id, info):
		return "sleeping" // autostop saved the world, but a mod kept Java running until it was killed
	case info.State.ExitCode != 0 && a.repairPending(id, info):
		return "repairing" // the agent starts it again with the cause fixed (see autorepair.go)
	case info.State.ExitCode != 0:
		return "crashed"
	default:
		return "stopped"
	}
}

func (a *agent) start(w http.ResponseWriter, r *http.Request) {
	id, ok := a.idFrom(w, r)
	if !ok {
		return
	}
	// The start runs on its own: a slow one (a busy machine, a queue of
	// starts) answers "queued" in time for the panel and carries on.
	switch err := a.requestStart(id, startAnswerWait); {
	case errors.Is(err, errQueued):
		writeJSON(w, http.StatusAccepted, map[string]bool{"ok": true, "queued": true})
	case a.handleDockerErr(w, err):
	default:
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
	}
}

// wake starts a sleeping server for a player (router.go, bedrock.go). The
// start carries on after ctx ends; a queued one counts as woken.
func (a *agent) wake(ctx context.Context, id string) error {
	wait := startAnswerWait
	if deadline, ok := ctx.Deadline(); ok {
		wait = min(wait, time.Until(deadline)-time.Second)
	}
	if err := a.requestStart(id, max(wait, time.Second)); !errors.Is(err, errQueued) {
		return err
	}
	return nil
}

func (a *agent) stop(w http.ResponseWriter, r *http.Request) {
	id, ok := a.idFrom(w, r)
	if !ok {
		return
	}
	// Mark first so the router won't wake a server its owner turned off.
	a.setMarker(id, "stopped")
	defer a.forgetServerList()
	if r.URL.Query().Get("reason") == "suspended" {
		a.setMarker(id, "suspended") // unpaid: gives its memory back until renewed
	}
	stop := func(ctx context.Context) error { return a.docker.StopContainer(ctx, containerName(id), 60) }
	if r.URL.Query().Get("force") == "1" {
		// "Wymuś zatrzymanie": the owner gave up waiting for a clean stop.
		stop = func(ctx context.Context) error { return a.docker.KillContainer(ctx, containerName(id)) }
	}
	if a.handleDockerErr(w, stop(r.Context())) {
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (a *agent) remove(w http.ResponseWriter, r *http.Request) {
	id, ok := a.idFrom(w, r)
	if !ok {
		return
	}
	defer a.lockServer(id)() // a backup in progress holds the volume
	ctx, name := r.Context(), containerName(id)
	if err := a.docker.RemoveContainer(ctx, name); err != nil && !errors.Is(err, errNotFound) {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if err := a.removeXbox(ctx, id, true); err != nil {
		log.Printf("xbox %s: %v", id, err)
	}
	// The world lives in the volume; deleting the server deletes it and its backups too.
	if err := a.docker.RemoveVolume(ctx, name); err != nil && !errors.Is(err, errNotFound) {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if err := os.RemoveAll(a.backupPath(id)); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	a.clearMarkers(id)
	a.dropNext(id)
	a.dropMonths(id)
	a.diskUsage.Delete(id)
	a.noBackup.Delete(id)
	if err := a.setDiskLimits(map[string]int64{id: 0}, false); err != nil {
		log.Printf("disk limit %s: %v", id, err)
	}
	log.Printf("removed %s", name)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// containersList names every server container on this machine, with its
// state and when it was made, so the site can spot ones it no longer knows.
func (a *agent) containersList(w http.ResponseWriter, r *http.Request) {
	// The shared list (servercache.go): on a machine with hundreds of
	// containers Docker took longer to answer than the site waited (n8,
	// 2026-12-16), so leftover containers were never cleaned up there.
	list, err := a.listServers(r.Context())
	if a.handleDockerErr(w, err) {
		return
	}
	type entry struct {
		ID      string `json:"id"`
		State   string `json:"state"`
		Created int64  `json:"created"` // Unix seconds
	}
	out := make([]entry, 0, len(list))
	for _, c := range list {
		out = append(out, entry{ID: c.Labels["mchost.server"], State: c.State, Created: c.Created})
	}
	writeJSON(w, http.StatusOK, map[string]any{"containers": out})
}

// removeContainer removes only a server's container, keeping its files and
// backups: for one left behind that still holds its ports.
func (a *agent) removeContainer(w http.ResponseWriter, r *http.Request) {
	id, ok := a.idFrom(w, r)
	if !ok {
		return
	}
	defer a.lockServer(id)()
	if err := a.docker.RemoveContainer(r.Context(), containerName(id)); err != nil && !errors.Is(err, errNotFound) {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	// Its broadcaster too: a moved server signs in again on its new machine.
	if err := a.removeXbox(r.Context(), id, true); err != nil {
		log.Printf("xbox %s: %v", id, err)
	}
	log.Printf("removed leftover container %s (files kept)", containerName(id))
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// logs streams the console as Server-Sent Events: recent lines first, then live output.
func (a *agent) logs(w http.ResponseWriter, r *http.Request) {
	id, ok := a.idFrom(w, r)
	if !ok {
		return
	}
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeError(w, http.StatusInternalServerError, "streaming unsupported")
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	started := false
	opts := LogOptions{Tail: 200, Follow: r.URL.Query().Get("follow") != "0"}
	err := a.docker.Logs(r.Context(), containerName(id), opts, func(line string) error {
		started = true
		data, _ := json.Marshal(line)
		if _, err := fmt.Fprintf(w, "data: %s\n\n", data); err != nil {
			return err
		}
		flusher.Flush()
		return nil
	})
	if err != nil && !started {
		a.handleDockerErr(w, err)
	}
}

func (a *agent) command(w http.ResponseWriter, r *http.Request) {
	id, ok := a.idFrom(w, r)
	if !ok {
		return
	}
	var req struct {
		Command string `json:"command"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Command) == "" || len(req.Command) > 500 {
		writeError(w, http.StatusBadRequest, "command is required (max 500 chars)")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	name := containerName(id)
	info, err := a.docker.InspectContainer(ctx, name)
	if a.handleDockerErr(w, err) {
		return
	}
	if info.State.Status != "running" {
		writeError(w, http.StatusConflict, "server is not running")
		return
	}
	// Java servers take commands over RCON; Bedrock has no RCON, so the image
	// writes them to the server's stdin instead (output shows up in the logs).
	cmd := []string{"rcon-cli", req.Command}
	switch info.Config.Labels["mchost.edition"] {
	case "BEDROCK":
		cmd = []string{"send-command", req.Command}
	case "TERRARIA":
		cmd = terrariaCommand(req.Command)
	case "HYTALE":
		cmd = hytaleCommand(req.Command)
	case "VALHEIM":
		writeError(w, http.StatusConflict, "Valheim has no server console; admins use the game's own console (F5)")
		return
	}
	out, err := a.docker.Exec(ctx, name, cmd)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"output": strings.TrimSpace(out)})
}

// gameNetwork is the Docker network game servers join. Servers on it can't
// reach each other (a player's plugin can't attack someone else's server);
// the router, on the host, still reaches each of them. Its bridge is named so
// the firewall set up by deploy/ can keep servers away from the cloud's
// metadata service and the tunnel between machines.
const gameNetwork = "mchost-games"

// packExcludes are client-side mods that some packs mark for servers too and
// that stop a server from starting. Missing Mods Checker opens a window when a
// player-only mod isn't there (always, on a server), which a server can't do
// (Better MC: java.awt.HeadlessException). FTB Quests Freeze Fix ships an empty
// en_us.json, which a server can't read (Better MC: "JsonObject.entrySet()
// because $$2 is null"); it only fixes the FTB Quests screen anyway. Barista
// (its jar is spelled "Barsita") loads its key bindings on a server too and
// crashes it (Create+ 1.19.2: "Attempted to load class ...Keybindings for
// invalid dist DEDICATED_SERVER"). MineMenu does the same with KeyMapping
// (a CurseForge Forge 1.20.1 pack, 2026-12-13).
var packExcludes = []string{"missingmodschecker", "ftbquestsfreezefix", "barsita", "barista", "minemenu"}

// packIncludes are libraries some packs mark as player-only although their
// server-side mods need them (Better MC: NoClassDefFoundError for
// terrablender.api.TerraBlenderApi, net.blay09.mods.balm.api.Balm and
// dev.ftb.mods.ftblibrary), so the image installs them anyway.
// Prominence II (Fabric 1.20.1) leaves Athena, which Chipped needs, off the server.
var packIncludes = []string{"terrablender", "balm", "ftb-library", "athena"}

// packLibs are Fabric mod IDs packScript downloads when a mod needs one and the
// pack left it out (Better MC). Balm calls itself balm-fabric on some versions.
// FTB Library, Teams and Quests come from FTB's Maven.
// Athena's Modrinth project is athena-ctm.
var packLibs = []string{"terrablender", "balm-fabric", "balm", "ftblibrary", "ftbteams", "ftbquests", "athena"}

// gameDNS answers servers' lookups (Paper, plugins, mod packs). Docker would otherwise pass them on to whatever the provider set up
// on the host, which may sit behind the firewall that keeps servers away from
// the provider's own addresses, or fail now and then (seen on a node as
// SERVFAIL for fill.papermc.io).
var gameDNS = []string{"1.1.1.1", "9.9.9.9", "8.8.8.8"}

var gameNetworkOptions = map[string]string{
	"com.docker.network.bridge.enable_icc": "false",
	"com.docker.network.bridge.name":       "mchost0",
}

// ensureGameNetwork makes the game network once. It's off unless GAME_NETWORK=on:
// on the live machines servers on it lost their internet now and then (DNS
// SERVFAIL and timeouts downloading Paper and Geyser), so they stay on
// Docker's default network until that's understood. If Docker refuses, servers
// fall back to Docker's default network rather than not starting at all.
func (a *agent) ensureGameNetwork(ctx context.Context) bool {
	a.netMu.Lock()
	defer a.netMu.Unlock()
	if !a.netOn {
		return false
	}
	if !a.netReady {
		if err := a.docker.EnsureNetwork(ctx, gameNetwork, gameNetworkOptions); err != nil {
			log.Printf("network %s: %v (using Docker's default network)", gameNetwork, err)
			return false
		}
		a.netReady = true
	}
	return true
}

func (a *agent) ensureImage(ctx context.Context, image string) error {
	exists, err := a.docker.ImageExists(ctx, image)
	if err != nil || exists {
		return err
	}
	log.Printf("pulling %s", image)
	// A big image on a slow line can outlast the request asking for it; the pull
	// carries on regardless, so the next try finds the image there.
	pullCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Minute)
	defer cancel()
	return a.docker.PullImage(pullCtx, image)
}

func (a *agent) markerPath(id, kind string) string {
	return filepath.Join(a.stateDir, id+"."+kind)
}

func (a *agent) setMarker(id, kind string) {
	if err := os.WriteFile(a.markerPath(id, kind), nil, 0o644); err != nil {
		log.Printf("marker %s %s: %v", id, kind, err)
	}
}

func (a *agent) hasMarker(id, kind string) bool {
	_, err := os.Stat(a.markerPath(id, kind))
	return err == nil
}

func (a *agent) clearMarkers(id string) {
	for _, kind := range []string{"stopped", "sleeping", "suspended", "disk"} {
		_ = os.Remove(a.markerPath(id, kind))
	}
}

func (a *agent) idFrom(w http.ResponseWriter, r *http.Request) (string, bool) {
	id := r.PathValue("id")
	if !validID.MatchString(id) {
		writeError(w, http.StatusBadRequest, "invalid id")
		return "", false
	}
	return id, true
}

// handleDockerErr writes an error response and reports whether there was one.
func (a *agent) handleDockerErr(w http.ResponseWriter, err error) bool {
	switch {
	case err == nil:
		return false
	case errors.Is(err, errNotFound):
		writeError(w, http.StatusNotFound, "server not found")
	case errors.Is(err, errFull):
		writeError(w, http.StatusServiceUnavailable, "full")
	case errors.Is(err, errDiskFull):
		writeError(w, http.StatusInsufficientStorage, "diskFull")
	case errors.Is(err, errTrimming):
		writeError(w, http.StatusConflict, "busy")
	case errors.Is(err, errNoBackups):
		writeError(w, http.StatusForbidden, err.Error())
	case errors.Is(err, errBackupNoSpace):
		writeError(w, http.StatusInsufficientStorage, "backupNoSpace")
	case errors.Is(err, errBackupNotFound):
		writeError(w, http.StatusNotFound, err.Error())
	default:
		writeError(w, http.StatusInternalServerError, err.Error())
	}
	return true
}

// freeCPUShares is a free server's weight when cores are busy: a quarter of a
// paid plan's per core, so paying players don't lag because of free servers.
const freeCPUShares = 256

// cpuLimits are the cores a server may use (NanoCpus) and its weight when the
// machine's cores are busy (CpuShares). A paid server may borrow one more core
// while the machine has one idle (chunk generation is what needs it), and busy
// cores are shared in proportion to each plan's cores. A free server may
// borrow one more idle core too (on a single core, garbage collection and
// chunk generation stall the game thread and players see lag), but it gives
// way to paid ones whenever cores are busy.
func cpuLimits(planCPUs float64, free bool) (nanoCPUs, shares int64) {
	if free {
		return int64(burstCPUs(planCPUs) * 1e9), freeCPUShares
	}
	return int64(burstCPUs(planCPUs) * 1e9), int64(planCPUs * 1024)
}

// limitFreeCPU gives free servers made before cpuLimits their new limits.
func (a *agent) limitFreeCPU(ctx context.Context) {
	var list []containerSummary
	query := url.Values{"all": {"1"}, "filters": {`{"label":["mchost.autostop=true"]}`}}
	if err := a.docker.call(ctx, http.MethodGet, "/containers/json", query, nil, &list); err != nil {
		log.Printf("free server CPU limits: %v", err)
		return
	}
	nano, shares := cpuLimits(1, true) // the free plan has one core
	for _, c := range list {
		name := containerName(c.Labels["mchost.server"])
		body := map[string]any{"NanoCpus": nano, "CpuShares": shares}
		if err := a.docker.call(ctx, http.MethodPost, "/containers/"+name+"/update", nil, body, nil); err != nil {
			log.Printf("CPU limits %s: %v", name, err)
		}
	}
}

// burstCPUs is the most cores a server may use: its plan's cores plus one,
// but never more than the machine has.
func burstCPUs(planCPUs float64) float64 {
	return min(planCPUs+1, float64(runtime.NumCPU()))
}

func containerName(id string) string { return "mc-" + id }

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, code, map[string]string{"error": msg})
}

// firstJoinGrace is how long a free server waits for its first player after
// it starts: someone who just clicked Start needs time to open the game and join.
const firstJoinGrace = 5 * time.Minute

// autostopEst is the image's setting for how long a free server stays up once its
// last player has left; autostopInit, before anyone has joined since the start.
func (a *agent) autostopEst() string {
	return fmt.Sprintf("AUTOSTOP_TIMEOUT_EST=%d", int(a.idle.Seconds()))
}

func (a *agent) autostopInit() string {
	return fmt.Sprintf("AUTOSTOP_TIMEOUT_INIT=%d", int(max(a.idle, firstJoinGrace).Seconds()))
}
