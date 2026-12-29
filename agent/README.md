# Node agent

Runs on each game host and manages one Docker container per Minecraft (or Terraria) server for the web panel.
It talks to Docker over `/var/run/docker.sock` with no extra dependencies.

It also listens on the Java port (25565) and routes each player by the address they typed
(`ekipa.mchost.pl`) to that server's container. If the server is asleep it shows "asleep, join to
wake it" in the server list and starts it when someone tries to join. Point a wildcard DNS record
(`*.mchost.pl`) at the host.

Free servers sleep after `IDLE_SECONDS` with nobody online: Java through the image's built-in
autostop, Bedrock through the agent watching join/leave lines in the console, Terraria through the
agent counting players' connections to the game port.

```bash
AGENT_TOKEN=some-long-secret go run .     # listens on :8081
go test ./...
```

| Env | Default | |
| --- | --- | --- |
| `AGENT_TOKEN` | (required) | Shared secret; the panel sends it as `Authorization: Bearer …` |
| `AGENT_ADDR` | `:8081` | Listen address. Keep it private (firewall or VPN), never public |
| `DOCKER_SOCKET` | `/var/run/docker.sock` | |
| `GAME_ADDR` | `:25565` | Public Java port the router listens on |
| `PEER_REAL_IP` | `off` | `on`: the main machine's router passes players' real addresses on to the other machines' routers (realip.go). Turn on only after every machine runs this agent |
| `IDLE_SECONDS` | `100` | How long a free server may sit empty before sleeping |
| `STATE_DIR` | `./state` | Remembers which servers were stopped by their owner (so players can't wake them) |
| `BACKUP_DIR` | `./backups` | Where backups are kept: `<server id>/<UTC time>.tar.gz` |
| `BACKUP_MOUNT` | `BACKUP_DIR` | The same place as Docker sees it (a host path or a volume name), for the helper containers that pack and unpack worlds |
| `VOLUMES_DIR` | `/var/lib/docker/volumes` | Where Docker keeps volumes, mounted into the agent at the same path, for the file manager. Without it the file endpoints answer 503 |
| `UPLOAD_MAX_MB` | `1024` | The biggest file the file manager takes; a zip may unpack to 4 times this |
| `MIN_FREE_DISK_MB` | `4096` | Uploads and unzipping stop short of leaving less disk free than this |
| `MEMORY_LIMIT_MB` | `0` (no limit) | Plan memory all servers may hold together. Paid servers hold theirs even when stopped (unless suspended); a free server only while awake, and it isn't started when it doesn't fit |
| `HUB_LINK_JAR_URL` | the latest mchosting-link release on GitHub | Where the mchosting-link plugin is downloaded from for servers with the hub link (hublink.go); cached, fetched again every 6 hours |
| `CF_API_KEY` | | CurseForge API key, given to servers running a CurseForge mod pack so the image can download it |
| `MEMORY_OVERBOOK` | `1` | Overbooking: running servers may hold this many times `MEMORY_LIMIT_MB` (1 to 4). Above 1, stopped paid servers don't count, and a free server also needs the machine's `MemAvailable` to have its memory plus 1 GB |

## API

| Method | Path | |
| --- | --- | --- |
| POST | `/servers` | Create and start a server: `{id, name, edition: JAVA\|BEDROCK\|TERRARIA, memoryMb, cpus, port, maxPlayers, version, hostname, autostop, backupsKept, diskMb, gameMode, difficulty, motd, pvp, whitelist, whitelistPlayers, kind, modpack, modpackSource, modpackVersion, plugins, onlineMode, level, seed, levelType, password}` |
| PUT | `/servers/{id}` | Rebuild the container with a new spec (plan or settings change), keeping the world. With `?start=if-running` a stopped or sleeping server stays off |
| GET | `/servers/{id}` | Container state, health, and when stopped why: `sleeping`, `stopped`, `crashed` or `disk`; `diskMb` (last measured) and `diskLimitMb` |
| POST | `/servers/{id}/start`, `/stop` | Stop waits up to 60 s so the world is saved; `/stop?reason=suspended` also gives back the server's memory until it's renewed. Starting a free server that doesn't fit returns 503 `{"error":"full"}` |
| DELETE | `/servers/{id}` | Removes the container, its world volume and its backups |
| GET | `/servers/{id}/logs` | Console as Server-Sent Events (last 200 lines, then live) |
| POST | `/servers/{id}/command` | `{command}`; Java via RCON, Bedrock via stdin, Terraria through a pipe the server reads its console from |
| GET | `/servers/{id}/metrics?range=hour\|day` | Who is online and samples of memory, CPU, TPS and players for the Statistics card (every 30 s, kept in memory for a day; `day` gives 5-minute averages). Java is read over one kept RCON connection, Bedrock from join/leave log lines, Terraria by counting connections to its port (`online`, sent when it differs from the names it could match from join/leave lines) |
| GET | `/servers/{id}/xbox` | Console joining (xbox.go): `{state: off\|starting\|code\|signedIn\|live\|error, code, url, gamertag, friends}`, read from the broadcaster's output |
| PUT | `/servers/{id}/xbox` | Run MCXboxBroadcast (`mcxbox-<id>`, sign-in kept in the volume of that name) next to a Bedrock or crossplay server. The spec's `xbox` does the same on every create/rebuild (false signs out) |
| DELETE | `/servers/{id}/xbox` | Stop it and delete its sign-in |
| GET | `/servers/{id}/backups` | `{keep, backups: [{name, size, createdAt}]}`, newest first |
| POST | `/servers/{id}/backups` | Back up now. 403 when the plan has no backups |
| GET | `/servers/{id}/backups/{name}` | Download a backup (`.tar.gz` of the server's `/data`) |
| POST | `/servers/{id}/backups/{name}/restore` | Replace the world with a backup; a running server is stopped and started again |
| GET | `/servers/{id}/files?path=` | A folder of the server's files: `{path, entries: [{name, type: dir\|file\|link\|other, size, modified}], truncated}`, folders first |
| GET | `/servers/{id}/files/content?path=` | Download a file. With `&max=` a bigger one is refused with 413 |
| PUT | `/servers/{id}/files/content?path=` | Save the body as the file (upload or edit), making missing folders |
| POST | `/servers/{id}/files/mkdir?path=`, `/files/rename?path=&to=`, `/files/unzip?path=&to=` | Make a folder; rename or move (never over an existing name); unpack a zip into `to` (by default its own folder) |
| DELETE | `/servers/{id}/files?path=` | Delete a file or a folder with everything in it |
| GET | `/servers/{id}/worlds?edition=` | `{active, worlds: [{name, size, modified}]}`: the folders with a `level.dat` (Bedrock: in `worlds/`), Paper's `_nether` and `_the_end` folded into their world |
| GET | `/servers/{id}/worlds/{name}/download?edition=` | A world as a zip ready for single-player (Java: the nether and end moved into `DIM-1` and `DIM1`; Bedrock: a `.mcworld`). A running server's saving is paused meanwhile |
| POST | `/servers/{id}/worlds/import?edition=&path=&name=` | Unpack an uploaded zip (`path`, deleted afterwards) as the world `name`. 400 `noWorld` when it has no `level.dat` |
| DELETE | `/servers/{id}/worlds/{name}?edition=` | Delete a world with its nether and end. 409 `active` for the world the server runs |
| PUT | `/disk-limits` | `{limits: {<id>: MB}}`: every server's disk limit, replacing the previous list (the panel sends it every few minutes) |
| GET | `/stats` | For the admin panel: `{memoryLimitMb, memoryHeldMb, host: {cpus, load, memoryTotalMb, memoryAvailableMb, diskTotalMb, diskFreeMb}, servers: [{id, state, health, stopReason, memoryMb, memoryUsedMb, diskMb, diskLimitMb}]}` |
| GET | `/diag`, `/diag/log?of=agent\|web&q=&lines=` | For diagnostics, read-only: the machine from `/proc` (also while Docker is stuck), processes, what the kernel killed; the agent's or the site's log |
| GET | `/diag/servers/{id}`, `/diag/servers/{id}/log?file=latest\|previous\|crash\|jvm&q=&lines=` | Files this machine holds of a server (size, worlds, crash reports, backups), and its logs from them |

Java servers run what `kind` says: `vanilla` (Paper, the default), `skyblock` or `oneblock`
(Paper with the BentoBox plugins from Modrinth, on the newest Minecraft version they all support;
the game mode add-on is moved into `plugins/BentoBox/addons` just before each start, the only place
BentoBox loads add-ons from, and BentoBox is set to make each new player's island as they first join
and take them there),
`modpack` (the Modrinth mod pack `modpack` at version ID `modpackVersion`, on its Minecraft
`version`; with `modpackSource: "curseforge"`, the CurseForge pack with slug `modpack` at file ID
`modpackVersion`, whose manifest picks the Minecraft version and loader; packs for 1.16 and older
run on Java 8), or `fabric`, `forge` or `neoforge` (that mod loader on `version`). Paper servers get
the owner's `plugins` (Modrinth slugs or project IDs) and mod loader servers get them as mods,
each with what it needs; one without a build for the server's version is skipped, and one taken
off the list is deleted the next time the server starts.

A Java server runs the world `level` (default `world`; Bedrock `Bedrock level`), created with
`seed` and `levelType` (`normal`, `flat`, `large_biomes`, `amplified`; Bedrock `normal` or
`flat`) if it doesn't exist yet; the container's `mchost.level` label remembers which. With
`onlineMode: false` (any Java kind) the server takes non-premium players. Without `ownLogin` the agent
adds the login addon (AuthMe on Paper, EasyAuth/EasyLogin on the mod loader versions in agent/login.go),
so players `/register` and `/login` with a password; with `ownLogin` the owner brings their own, on any version.
Real player addresses (realip.go): a Paper server with `proxies.proxy-protocol: true` in
`config/paper-global.yml` gets a PROXY protocol v2 header with each player's address from the router
(read again on every start), and there AuthMe's sessions may stay on, since a session then only lets a
player back in from the same computer. Every other server sees all players at the router's address.
With `crossplay: true` (Paper kinds only) Bedrock players join too: the image downloads Geyser and
Floodgate from GeyserMC (`PLUGINS`, always set on Paper so turning it off removes just those two)
and ViaVersion from Modrinth (for servers older than the newest version), and the container's
19132/udp is published on the server's port on every address, next to the Java port on localhost.

Paths in the file endpoints are relative to the server's `/data` (its volume). The agent opens the
volume with `os.Root`, so neither `..` nor a symlink reaches outside it. Changes answer 409
`busy` during a backup or restore of the same server, and 507 when the disk is nearly full
(`not enough free disk space`) or the change would take the server over its `diskMb` (`quota`).

The agent measures each server's files every 10 minutes (and after file changes). A server whose
game grows it more than 10% past its `diskMb` is stopped; until its owner deletes enough, starting
it answers 507 `{"error":"diskFull"}`, players can't wake it, and its stop reason is `disk`.
Backups don't count towards the limit.

Servers whose plan keeps backups (`backupsKept`) are backed up once a day, if they have run since
their last backup. A running server's saving is paused while its world is copied. Only the newest
`backupsKept` are kept.

Each server gets the `itzg/minecraft-server` (Paper, with the Java its version needs: 17 for
1.17–1.19, 21 for 1.20–1.21.11, 25 for 26.1 onwards) or `itzg/minecraft-bedrock-server` image,
a memory limit and a CPU share from its plan (Java's heap starts at 1 GB and grows to the plan; idle, it gives memory back) (it may borrow one more idle core), its world in a `mc-<id>` volume, and up to 3 automatic
restarts after a crash.

Terraria servers (`edition: TERRARIA`) run `ryshe/terraria`: `kind` `vanilla` (Terraria) or `tshock`
(TShock, with admin commands and permissions; its first start prints a `/setup` code). The agent
replaces the image's start script: it writes `serverconfig.txt` from the spec (world `world`, made
with `levelType` `small`, `medium` or `large`, `difficulty` `classic`, `expert`, `master` or
`journey`, and `seed`; `maxPlayers`, `motd`, `password`) and feeds the server's console from a named
pipe, which is how commands reach it and how `docker stop` saves the world (`exit`). The container's
7777/tcp is published on the server's port on every address. Whitelists, plugins, crossplay,
non-premium, mod packs and worlds endpoints are Minecraft only.
