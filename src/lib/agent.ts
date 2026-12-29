import "server-only";
import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import type { Edition } from "@prisma/client";
import type { HytaleSpec } from "./hytale";
import { db } from "./db";
import { MAIN_NODE, nodeById, nodes, type GameNode } from "./nodes";

// Client for the node agents (see /agent), one per game machine (./nodes).
// Calls about a server go to the machine it's on (Server.node).

const UNREACHABLE = "agent unreachable";

export class AgentError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** The machine didn't answer at all, as opposed to answering with an error. */
export const isUnreachable = (err: unknown) => err instanceof AgentError && err.message.startsWith(UNREACHABLE);

/** The agent refused to start a free server because the machine is full. */
export function isFull(err: unknown) {
  return err instanceof AgentError && err.status === 503 && err.message === "full";
}

/** Docker couldn't publish the server's port: something else on its machine holds it. */
export function portInUse(err: unknown) {
  return err instanceof AgentError && /address already in use|port is already allocated/.test(err.message);
}

/** The agent refused to start a server whose files take too much more than its plan's disk space. */
export function isDiskFull(err: unknown) {
  return err instanceof AgentError && err.status === 507 && err.message === "diskFull";
}

// Which machine each server is on, remembered briefly. Next.js can load this
// module more than once (pages, actions and API routes each get a copy), so
// forgetServerNode after a move only reaches one copy: a short life keeps the
// others from asking the old machine (the panel showed a moved server as off).
const NODE_TTL_MS = 10_000;
const serverNodes = new Map<string, { node: string; at: number }>();

/** Makes the next call about the server look up its machine again, after a move. */
export function forgetServerNode(id: string) {
  serverNodes.delete(id);
}

async function nodeOfServer(id: string): Promise<GameNode> {
  const known = serverNodes.get(id);
  if (known && Date.now() - known.at < NODE_TTL_MS) return nodeById(known.node);
  const node = (await db.server.findUnique({ where: { id }, select: { node: true } }))?.node ?? MAIN_NODE;
  serverNodes.set(id, { node, at: Date.now() });
  return nodeById(node);
}

/** Calls the agent on `node`, or for /servers/{id}… paths on the machine that server is on. */
async function agentFetch(path: string, init: RequestInit & { timeoutMs?: number; node?: GameNode } = {}) {
  const { timeoutMs = 15_000, node: given, ...rest } = init;
  const serverId = path.match(/^\/servers\/([^/?]+)/)?.[1];
  const node = given ?? (serverId ? await nodeOfServer(decodeURIComponent(serverId)) : nodeById(MAIN_NODE));
  const { url, token } = node;
  if (!url || !token) throw new Error(`agent for machine "${node.id}" isn't set up (AGENT_URL/AGENT_TOKEN or NODES)`);
  let res: Response;
  try {
    res = await fetch(url + path, {
      ...rest,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...rest.headers },
      signal: rest.signal ?? AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (err) {
    throw new AgentError(`${UNREACHABLE}: ${(err as Error).message}`, 503);
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new AgentError(body.error ?? res.statusText, res.status);
  }
  return res;
}

// The resource pack players get on joining; an empty url takes it off.
export type ResourcePackSpec = { url: string; sha1: string; required: boolean; prompt: string };

export type CreateServerSpec = {
  id: string;
  name: string;
  edition: Edition;
  memoryMb: number;
  cpus: number;
  port: number;
  maxPlayers: number;
  version: string;
  hostname: string; // Java only
  password?: string; // Terraria only: what players type to join
  autostop: boolean;
  backupsKept: number; // daily backups the agent keeps; 0 for none
  diskMb: number; // what the server's files may take
  gameMode: string;
  difficulty: string; // Terraria: the world's classic, expert, master or journey
  motd: string; // empty: the name
  pvp: boolean; // Java only
  whitelist: boolean;
  whitelistPlayers: string[];
  onlineMode: boolean; // false: non-premium (Java on Paper, or a mod loader or pack where a login mod runs)
  ownLogin?: boolean; // non-premium with the owner's own login plugin: no AuthMe/EasyAuth/EasyLogin from us
  alphaMods?: boolean; // mod loaders: mods with only alpha builds may install (the owner agreed)
  crossplay?: boolean; // Bedrock players join too, through Geyser (Java on Paper, Fabric or NeoForge)
  voiceHost?: string; // Java only: the machine players' games reach Simple Voice Chat on
  xbox?: boolean; // Bedrock, or Java with crossplay: console players join through an Xbox account (src/lib/xbox.ts); false signs it out
  allowFlight: boolean; // Java only
  hardcore: boolean; // Java only
  commandBlocks: boolean; // Java only
  allowNether: boolean; // Java only
  allowEnd: boolean; // Java only
  forceGamemode: boolean; // Java only: everyone joins in the server's game mode
  spawnMonsters: boolean; // Java only
  spawnProtection: number; // Java only: blocks around spawn only operators may change
  viewDistance?: number; // Java only: chunks around each player; the plan's default if missing
  resourcePack?: ResourcePackSpec; // Java only: missing leaves server.properties as it is
  level: string; // the world folder it runs; empty for the image's default
  seed: string; // for a world it hasn't made yet
  levelType: string; // normal, flat, large_biomes or amplified (Java); small, medium or large (Terraria); empty if not chosen
  kind: string; // Java: vanilla, skyblock, skymap, halloween, minigames, oneblock, modpack, fabric, forge or neoforge; Terraria: vanilla, tshock or tmodloader
  modpack?: string; // Modrinth slug or ID, or CurseForge slug, for a modpack
  modpackSource?: string; // "curseforge", or none for Modrinth
  modpackVersion?: string; // Modrinth version ID or CurseForge file ID, for a modpack
  modpackLoader?: string; // the pack's mod loader (fabric, forge, neoforge, quilt), for a non-premium pack's login mod
  loaderVersion?: string; // the build of the mod loader the owner picked; the image's own choice if missing
  modpackServerPack?: string; // CurseForge: the file ID of the pack's server pack, for the mods below
  modpackHandFiles?: string[]; // CurseForge: mods the image may not download, taken from that server pack
  pluginVersions?: Record<string, string>; // Modrinth plugins and mods: the build the owner picked (project ID -> version ID)
  plugins: string[]; // Modrinth project IDs: plugins for Paper servers, mods for mod loader servers; Steam Workshop IDs on tModLoader
  links?: { name: string; host: string }[]; // Java only: linked servers players can go to (/trigger <name>)
  // Java on Paper: /hub to the network's hub and the owner's linked servers (src/lib/hubLink.ts)
  hubLink?: {
    serverId: string;
    privateKey: string;
    hubHost: string;
    hubPort: number;
    noHub: boolean;
    network?: { lobby: string; servers: { id: string; name: string; host: string; port: number; publicKey: string }[] };
  };
  hytale?: HytaleSpec; // Hytale only: added here, fresh for each new container (src/lib/hytale.ts)
};

/** A Hytale container starts with fresh sign-ins: a game session lasts an hour until the server renews it. */
async function withSignIns(spec: CreateServerSpec): Promise<CreateServerSpec> {
  if (spec.edition !== "HYTALE") return spec;
  const { hytaleSpec } = await import("./hytale");
  return { ...spec, hytale: await hytaleSpec() };
}

export async function createServer(spec: CreateServerSpec) {
  spec = await withSignIns(spec);
  // Generous timeout: the agent may need to pull the image first.
  await agentFetch("/servers", { method: "POST", body: JSON.stringify(spec), timeoutMs: 5 * 60_000, node: await nodeOfServer(spec.id) });
}

export type AgentState = {
  state: "created" | "running" | "restarting" | "paused" | "exited" | "dead" | "removing";
  exitCode: number;
  restartCount: number;
  startedAt: string;
  health?: "starting" | "healthy" | "unhealthy";
  // queued: a start is waiting its turn on a busy machine (agent/startqueue.go)
  stopReason?: "sleeping" | "stopped" | "crashed" | "disk" | "repairing" | "queued";
  alphaOnly?: string[]; // crashed: mods with only alpha builds the start stopped on (agent/heal.go)
  missingLibs?: { mod: string; lib: string }[]; // crashed: mods whose library the server couldn't get (agent/moddeps.go)
  diskMb?: number; // what its files take, as last measured
  diskLimitMb?: number;
  type?: string; // the server type its container was made for: PAPER, NEOFORGE, MODRINTH...
};

/**
 * Replaces the container with a new spec (e.g. a new plan), keeping the world. Creates it if missing.
 * The new container starts, unless `keepStopped` is set and the old one wasn't running.
 * Returns the loader build the agent put in it; missing from an agent that doesn't know the setting.
 */
export async function recreateServer(spec: CreateServerSpec, opts: { keepStopped?: boolean } = {}) {
  spec = await withSignIns(spec);
  const query = opts.keepStopped ? "?start=if-running" : "";
  const res = await agentFetch(`/servers/${spec.id}${query}`, { method: "PUT", body: JSON.stringify(spec), timeoutMs: 5 * 60_000 });
  return (await res.json().catch(() => ({}))) as { loaderVersion?: string };
}

/**
 * Leaves the spec on the server's machine for its next start, keeping a running
 * server as it is: whatever starts it next (its owner, or a player waking a
 * sleeping one) builds the new container first. Machines not updated yet answer
 * 404/405, which is fine: the panel still rebuilds it when its owner starts it.
 */
export async function setNextStart(spec: CreateServerSpec) {
  spec = await withSignIns(spec);
  try {
    await agentFetch(`/servers/${spec.id}/next`, { method: "PUT", body: JSON.stringify(spec) });
  } catch (err) {
    if (err instanceof AgentError && (err.status === 404 || err.status === 405)) return;
    throw err;
  }
}

export type ServerStats = Pick<AgentState, "state" | "health" | "stopReason" | "diskMb" | "diskLimitMb"> & {
  id: string;
  memoryMb: number; // the plan's memory
  memoryUsedMb?: number; // what it uses right now, while running
  players?: number; // online at the last sample, while running
  maxPlayers?: number; // when the server reports it
  startedAt?: string; // when it last started, while running
};

export type HostStats = {
  memoryLimitMb: number; // plan memory the machine is sold up to (0: no limit)
  memoryHeldMb: number; // held now by paid servers and awake free ones
  host: {
    cpus: number;
    load: [number, number, number];
    memoryTotalMb: number;
    memoryAvailableMb: number;
    diskTotalMb: number;
    diskFreeMb: number;
    backupsSkipped?: number; // servers whose backups don't fit on the disk; missing from an older agent
  };
  servers: ServerStats[];
  unreachable: string[]; // extra machines that didn't answer; their servers' states are unknown
  machines: MachineStats[]; // each machine on its own, in NODES order (the fields above add them up)
};

export type MachineStats = {
  id: string;
  arch?: string;
  memoryLimitMb: number;
  memoryHeldMb: number;
  host: HostStats["host"] | null; // null when the machine didn't answer
};

/** Tells the agents every server's disk limit (MB), replacing what they had; each only uses its own servers'. */
export async function setDiskLimits(limits: Record<string, number>) {
  await Promise.all(
    nodes().map((node) => agentFetch("/disk-limits", { method: "PUT", body: JSON.stringify({ limits }), node })),
  );
}

/** Tells every machine's router which own domains stand for which Java addresses, replacing what it had. */
export async function setHostAliases(aliases: Record<string, string>) {
  await Promise.all(nodes().map((node) => agentFetch("/host-aliases", { method: "PUT", body: JSON.stringify({ aliases }), node })));
}

/** Tells the main machine's router which Java addresses live on other machines, and their routers. */
export async function setPeerRoutes(routes: Record<string, string>) {
  await agentFetch("/peer-routes", { method: "PUT", body: JSON.stringify({ routes }), node: nodeById(MAIN_NODE) });
}

/** A machine's memory and disk right now; null when it didn't answer (or its agent is older). */
export async function getHost(node: GameNode): Promise<HostStats["host"] | null> {
  return agentFetch("/host", { timeoutMs: 5_000, node })
    .then((res) => res.json() as Promise<HostStats["host"]>)
    .catch(() => null);
}

/**
 * Every machine and every server on them, for the admin panel, added up. Throws if the
 * main machine doesn't answer; extra ones that don't are listed in `unreachable`.
 */
export async function getStats(): Promise<HostStats> {
  const all = nodes();
  const results = await Promise.allSettled(
    all.map((node) =>
      agentFetch("/stats", { timeoutMs: 20_000, node }).then(
        (res) => res.json() as Promise<Omit<HostStats, "unreachable" | "machines"> & { arch?: string }>,
      ),
    ),
  );
  if (results[0].status === "rejected") throw results[0].reason;
  const machine = (id: string, s: Omit<HostStats, "unreachable" | "machines"> & { arch?: string }): MachineStats => ({
    id,
    arch: s.arch,
    memoryLimitMb: s.memoryLimitMb,
    memoryHeldMb: s.memoryHeldMb,
    host: s.host,
  });
  const first = results[0].value;
  const total: HostStats = { ...first, unreachable: [], machines: [machine(all[0].id, first)] };
  results.slice(1).forEach((r, i) => {
    if (r.status === "rejected") {
      console.error(`stats: machine ${all[i + 1].id} unreachable`, r.reason);
      total.unreachable.push(all[i + 1].id);
      total.machines.push({ id: all[i + 1].id, memoryLimitMb: 0, memoryHeldMb: 0, host: null });
      return;
    }
    const s = r.value;
    total.machines.push(machine(all[i + 1].id, s));
    total.memoryLimitMb += s.memoryLimitMb;
    total.memoryHeldMb += s.memoryHeldMb;
    total.host = {
      cpus: total.host.cpus + s.host.cpus,
      load: total.host.load.map((l, j) => l + s.host.load[j]) as HostStats["host"]["load"],
      memoryTotalMb: total.host.memoryTotalMb + s.host.memoryTotalMb,
      memoryAvailableMb: total.host.memoryAvailableMb + s.host.memoryAvailableMb,
      diskTotalMb: total.host.diskTotalMb + s.host.diskTotalMb,
      diskFreeMb: total.host.diskFreeMb + s.host.diskFreeMb,
    };
    total.servers.push(...s.servers);
  });
  return total;
}

export async function getServerState(id: string): Promise<AgentState> {
  const res = await agentFetch(`/servers/${id}`, { timeoutMs: 5_000 });
  return res.json();
}

/** The next start installs the server's Forge or NeoForge again (agent/loaderfix.go); the server must be off. */
export async function reinstallLoader(id: string) {
  await agentFetch(`/servers/${id}/reinstall-loader`, { method: "PUT" });
}

export async function startServer(id: string) {
  await agentFetch(`/servers/${id}/start`, { method: "POST" });
}

/** Stops a server. A suspended (unpaid) one also gives back the memory it reserved. */
export async function stopServer(id: string, reason?: "suspended") {
  // The agent gives the server up to 60s to save the world.
  const query = reason ? `?reason=${reason}` : "";
  await agentFetch(`/servers/${id}/stop${query}`, { method: "POST", timeoutMs: 90_000 });
}

/** Ends a server at once, without saving the world: for one stuck while starting or stopping. */
export async function forceStopServer(id: string) {
  await agentFetch(`/servers/${id}/stop?force=1`, { method: "POST", timeoutMs: 20_000 });
}

/** Deletes a server, with its world and backups, from its machine or from `node`. */
export async function deleteServer(id: string, node?: GameNode) {
  await agentFetch(`/servers/${id}`, { method: "DELETE", timeoutMs: 90_000, node });
}

/** Every server container on a machine, with its state and when it was made. */
export async function listContainers(node: GameNode): Promise<{ id: string; state: string; created: number }[]> {
  // A machine with hundreds of containers answers slowly (n8, 2026-12-16: 19 s).
  const res = await agentFetch("/containers", { node, timeoutMs: 90_000 });
  return ((await res.json()) as { containers: { id: string; state: string; created: number }[] }).containers;
}

/**
 * Every port the machine holds or has promised (sockets, including the Bedrock
 * waker's, and every container's published ports), or none if it doesn't answer.
 */
export async function usedPorts(node: GameNode): Promise<Set<number>> {
  return agentFetch("/ports", { timeoutMs: 5_000, node })
    .then((res) => res.json() as Promise<{ ports: number[] }>)
    .then((body) => new Set(body.ports))
    .catch(() => new Set<number>());
}

/** Removes only a server's container on `node`, keeping its files and backups. */
export async function removeContainer(id: string, node: GameNode) {
  await agentFetch(`/servers/${id}/container`, { method: "DELETE", timeoutMs: 60_000, node });
}

/**
 * Whether machine `node` has files of the server. Throws if it can't tell (it
 * doesn't answer), so nobody takes "don't know" for "no".
 */
export async function hasFiles(id: string, node: GameNode): Promise<boolean> {
  try {
    const res = await agentFetch(`/servers/${id}/files?path=`, { node, timeoutMs: 15_000 });
    return ((await res.json()) as { entries: unknown[] }).entries.length > 0;
  } catch (err) {
    if (err instanceof AgentError && err.status === 404) return false;
    throw err;
  }
}

const MOVE_TIMEOUT_MS = 2 * 60 * 60_000;

/**
 * A request that packs or unpacks a server's files. Not fetch: that gives up when
 * no answer starts within 5 minutes, and a big world takes longer.
 */
function moveRequest(node: GameNode, method: "GET" | "PUT" | "POST", path: string, body?: IncomingMessage, timeoutMs = MOVE_TIMEOUT_MS): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const url = new URL(node.url + path);
    const headers: Record<string, string> = { Authorization: `Bearer ${node.token}` };
    if (body) {
      headers["Content-Type"] = "application/gzip";
      headers["Content-Length"] = body.headers["content-length"] ?? "";
    }
    const req = (url.protocol === "https:" ? https : http).request(url, { method, headers, signal: AbortSignal.timeout(timeoutMs) });
    const fail = (err: Error) => {
      body?.destroy(); // the other machine stops sending, and lets go of the server
      req.destroy();
      reject(err);
    };
    req.on("error", (err) => fail(new AgentError(`${UNREACHABLE}: ${err.message}`, 503)));
    req.on("response", (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 200 && status < 300) return resolve(res);
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (part) => (text += part));
      res.on("error", () => fail(new AgentError(res.statusMessage ?? "", status)));
      res.on("end", () => {
        let error = res.statusMessage ?? "";
        try {
          error = JSON.parse(text).error ?? error;
        } catch {}
        fail(new AgentError(error, status));
      });
    });
    if (!body) return void req.end();
    body.on("error", (err) => fail(new AgentError(`${UNREACHABLE}: ${err.message}`, 503)));
    body.pipe(req);
  });
}

/**
 * Copies a server's files and backups from machine `from` to `to`, where it
 * doesn't exist yet. The server is stopped on `from` first and left there.
 */
export async function copyServer(id: string, from: GameNode, to: GameNode) {
  const copy = async (source: string, target: string) => {
    (await moveRequest(to, "PUT", target, await moveRequest(from, "GET", source))).resume();
  };
  await copy(`/servers/${id}/export`, `/servers/${id}/import`);
  const { backups } = (await (await agentFetch(`/servers/${id}/backups`, { node: from })).json()) as { backups: Backup[] };
  for (const b of backups) {
    const path = `/servers/${id}/backups/${b.name}`;
    await copy(path, path);
    if (b.kept) await keepBackup(id, b.name, true, to);
  }
}

type OnNode = { id: string; node: string };

/** Puts one backup of server `from` among the backups of server `to`, also from one machine to another. */
export async function copyBackup(from: OnNode, to: OnNode, name: string) {
  const source = await moveRequest(nodeById(from.node), "GET", `/servers/${from.id}/backups/${name}`);
  (await moveRequest(nodeById(to.node), "PUT", `/servers/${to.id}/backups/${name}`, source)).resume();
}

/**
 * The console sign-in's state (agent/xbox.go): off; starting; code (the owner
 * signs in at url with code); signedIn; live (friends see the server); error.
 */
export type XboxStatus = {
  state: "off" | "starting" | "code" | "signedIn" | "live" | "error";
  code?: string;
  url?: string;
  gamertag?: string;
  friends: number;
  message?: string;
};

export async function getXbox(id: string): Promise<XboxStatus> {
  const res = await agentFetch(`/servers/${id}/xbox`, { timeoutMs: 8_000 });
  return res.json();
}

/** Starts the console sign-in next to the server (the first time its program is downloaded). */
export async function enableXbox(id: string) {
  await agentFetch(`/servers/${id}/xbox`, { method: "PUT", timeoutMs: 10 * 60_000 });
}

/** Stops it and forgets the account. */
export async function disableXbox(id: string) {
  await agentFetch(`/servers/${id}/xbox`, { method: "DELETE", timeoutMs: 60_000 });
}

export async function sendCommand(id: string, command: string): Promise<string> {
  const res = await agentFetch(`/servers/${id}/command`, { method: "POST", body: JSON.stringify({ command }) });
  return (await res.json()).output;
}

export type MetricSample = { t: number; cpu?: number; memMb: number; tps?: number; players: number };
export type MetricsRange = "hour" | "day";
/** Who is online now, and samples every 30 s (hour) or 5-minute averages (day) for the Statistics charts. */
/** `online` is set when more players are connected than have known names (Terraria). */
export type ServerMetrics = { players: string[]; online?: number; maxPlayers?: number; samples: MetricSample[] };

export async function getMetrics(id: string, range: MetricsRange): Promise<ServerMetrics> {
  const res = await agentFetch(`/servers/${id}/metrics?range=${range}`, { timeoutMs: 5_000 });
  return res.json();
}

/** A month's players on a server (agent/monthstats.go): counted since the agent learned to, in Polish time. */
export type MonthSummary = {
  month: string; // "2026-11"
  players: number;
  playerMinutes: number;
  activeMinutes: number;
  peak: number;
  peakAt?: number;
  busiestDay?: string; // "2026-11-14"
  top: { name: string; minutes: number }[];
};

export async function getMonthSummary(id: string, month: string): Promise<MonthSummary> {
  const res = await agentFetch(`/servers/${id}/summary?month=${encodeURIComponent(month)}`, { timeoutMs: 5_000 });
  return res.json();
}

/** The console's last lines (the agent sends its last 200 and stops), for the admins' helper. */
export async function readLogTail(id: string): Promise<string[]> {
  const res = await agentFetch(`/servers/${id}/logs?follow=0`, { timeoutMs: 10_000 });
  const lines: string[] = [];
  for (const raw of (await res.text()).split("\n")) {
    if (!raw.startsWith("data: ")) continue;
    try {
      const line = JSON.parse(raw.slice(6));
      if (typeof line === "string") lines.push(line);
    } catch {
      // A half line at a cut-off: skip it.
    }
  }
  return lines;
}

/** One of the agent's read-only diagnostics (agent/diag.go), on a machine: path starts with /diag. */
export async function readDiag(node: GameNode, path: string, timeoutMs = 20_000): Promise<unknown> {
  return (await agentFetch(path, { node, timeoutMs })).json();
}

/** Opens the console log stream (Server-Sent Events) for a server. */
export async function openLogStream(id: string, signal: AbortSignal) {
  return agentFetch(`/servers/${id}/logs`, { signal });
}

export type Backup = { name: string; size: number; createdAt: string; kept?: boolean }; // kept: protected by the owner

/** The server's backups, newest first, how many its plan keeps, whether new ones are skipped because the machine's disk is nearly full, and how many bytes the one being made has so far. */
export async function listBackups(id: string): Promise<{ keep: number; backups: Backup[]; noSpace?: boolean; making?: number }> {
  const res = await agentFetch(`/servers/${id}/backups`, { timeoutMs: 5_000 });
  return res.json();
}

const BACKUP_TIMEOUT_MS = 30 * 60_000;

/** Backs up the world now. A big world takes a while to pack. */
export async function createBackup(id: string): Promise<Backup> {
  const res = await moveRequest(await nodeOfServer(id), "POST", `/servers/${id}/backups`, undefined, BACKUP_TIMEOUT_MS);
  let text = "";
  for await (const part of res.setEncoding("utf8")) text += part;
  return JSON.parse(text);
}

/** Replaces the world with a backup; a running server is restarted. */
export async function restoreBackup(id: string, name: string) {
  (await moveRequest(await nodeOfServer(id), "POST", `/servers/${id}/backups/${name}/restore`, undefined, BACKUP_TIMEOUT_MS)).resume();
}

/** Deletes one backup to free the machine's disk. "busy" (409) while a backup or restore of the server runs. */
export async function deleteBackup(id: string, name: string) {
  await agentFetch(`/servers/${id}/backups/${name}`, { method: "DELETE", timeoutMs: 60_000 });
}

/** Protects a backup from being pushed out by new ones (one per server), or stops protecting it. */
export async function keepBackup(id: string, name: string, on: boolean, node?: GameNode) {
  await agentFetch(`/servers/${id}/backups/${name}/keep`, { method: on ? "PUT" : "DELETE", timeoutMs: 30_000, node });
}

export type TrashEntry = { id: string; path: string; type: "dir" | "file"; size: number; deleted: string };

/** What the owner deleted in the last days, newest first (agent/trash.go). */
export async function listTrash(id: string): Promise<{ entries: TrashEntry[]; keepDays: number }> {
  return (await agentFetch(`/servers/${id}/trash`, { timeoutMs: 15_000 })).json();
}

export async function restoreFromTrash(id: string, item: string) {
  await agentFetch(`/servers/${id}/trash/${encodeURIComponent(item)}/restore`, { method: "POST", timeoutMs: 60_000 });
}

export async function emptyTrash(id: string) {
  await agentFetch(`/servers/${id}/trash`, { method: "DELETE", timeoutMs: 10 * 60_000 });
}

/** Opens a backup file for download. */
export async function openBackupDownload(id: string, name: string, signal: AbortSignal) {
  return agentFetch(`/servers/${id}/backups/${name}`, { signal });
}

export type FileEntry = { name: string; type: "dir" | "file" | "link" | "other"; size: number; modified: string };

/** A folder of the server's files ("." is the top). */
export async function listFiles(id: string, path: string): Promise<{ path: string; entries: FileEntry[]; truncated: boolean }> {
  const res = await agentFetch(`/servers/${id}/files?path=${encodeURIComponent(path)}`, { timeoutMs: 10_000 });
  return res.json();
}

export type FileHit = { path: string; type: FileEntry["type"]; size: number; modified: string };

/** Files and folders anywhere on the server whose name has every word of `q`. */
export async function searchFiles(id: string, q: string): Promise<{ hits: FileHit[]; truncated: boolean; partial?: boolean }> {
  const res = await agentFetch(`/servers/${id}/files/search?q=${encodeURIComponent(q)}`, { timeoutMs: 15_000 });
  return res.json();
}

/** Opens a file for download; with max, a bigger file fails with 413. */
export async function openFile(id: string, path: string, opts: { signal?: AbortSignal; max?: number; range?: [number, number] } = {}) {
  const max = opts.max ? `&max=${opts.max}` : "";
  const headers: Record<string, string> = opts.range ? { Range: `bytes=${opts.range[0]}-${opts.range[1]}` } : {};
  return agentFetch(`/servers/${id}/files/content?path=${encodeURIComponent(path)}${max}`, { signal: opts.signal, headers });
}

/** Opens files and folders (with everything in them) as one zip for download. */
export async function openFilesZip(id: string, paths: string[], signal: AbortSignal) {
  return agentFetch(`/servers/${id}/files/zip`, { method: "POST", body: JSON.stringify({ paths }), signal });
}

/** Saves a file: an upload streamed through from the browser, an edit, or a plugin the panel downloaded. */
export async function writeFile(id: string, path: string, body: ReadableStream<Uint8Array> | string | Uint8Array<ArrayBuffer>, length?: number) {
  await agentFetch(`/servers/${id}/files/content?path=${encodeURIComponent(path)}`, {
    method: "PUT",
    body,
    headers: { "Content-Type": "application/octet-stream", ...(length !== undefined && { "Content-Length": String(length) }) },
    // A stream needs half-duplex; uploads of big worlds take a while.
    ...({ duplex: "half" } as object),
    timeoutMs: 60 * 60_000,
  });
}

/** One part of a big upload (agent/filespart.go): bytes from offset of a total-byte file; the last part puts it in place. */
export async function writeFilePart(
  id: string,
  path: string,
  part: { offset: number; total: number; length: number },
  body: ReadableStream<Uint8Array>,
) {
  const q = new URLSearchParams({ path, offset: String(part.offset), total: String(part.total) });
  await agentFetch(`/servers/${id}/files/part?${q}`, {
    method: "PUT",
    body,
    headers: { "Content-Type": "application/octet-stream", "Content-Length": String(part.length) },
    ...({ duplex: "half" } as object),
    timeoutMs: 10 * 60_000,
  });
}

/** Makes a folder, renames or moves, deletes (with `trash`, into the trash), or unzips in the server's files. */
export async function changeFiles(
  id: string,
  op: { mkdir: string } | { rename: string; to: string } | { remove: string; trash?: boolean } | { unzip: string },
) {
  const q = (p: string) => encodeURIComponent(p);
  const [method, path] =
    "mkdir" in op
      ? ["POST", `mkdir?path=${q(op.mkdir)}`]
      : "rename" in op
        ? ["POST", `rename?path=${q(op.rename)}&to=${q(op.to)}`]
        : "remove" in op
          ? ["DELETE", `?path=${q(op.remove)}${op.trash ? "&trash=1" : ""}`]
          : ["POST", `unzip?path=${q(op.unzip)}`];
  const res = await agentFetch(`/servers/${id}/files${path.startsWith("?") ? "" : "/"}${path}`, { method, timeoutMs: 10 * 60_000 });
  return res.json();
}

/** Makes one resource pack of several in the server's files, the first of which wins (agent/packmerge.go). */
export async function mergePacks(id: string, paths: string[]): Promise<{ sha1: string; conflicts: number; examples: string[]; iconClashes: number }> {
  const res = await agentFetch(`/servers/${id}/resourcepack/merge`, { method: "POST", body: JSON.stringify({ paths }), timeoutMs: 5 * 60_000 });
  return res.json();
}

// newGame: saved by Minecraft 26.1 or newer, which 1.21.11 and older can't open.
// savedBy: the newest version that has run it (agent/worldversion.go); an older one can't open it.
export type World = { name: string; size: number; modified: string; newGame?: boolean; savedBy?: string };

/** The server's worlds by name, and the one it runs. */
/** A Java world from above as a PNG (agent/worldmap.go), size×size blocks around its spawn; null when it has no map yet. */
export async function getWorldMap(id: string, name: string, size = 384, timeoutMs = 20_000): Promise<ArrayBuffer | null> {
  try {
    const res = await agentFetch(`/servers/${id}/worlds/${encodeURIComponent(name)}/map?size=${size}`, { timeoutMs });
    return await res.arrayBuffer();
  } catch (err) {
    if (err instanceof AgentError && err.status === 404) return null;
    throw err;
  }
}

export async function listWorlds(id: string, edition: Edition): Promise<{ worlds: World[]; active: string }> {
  const res = await agentFetch(`/servers/${id}/worlds?edition=${edition}`, { timeoutMs: 30_000 });
  return res.json();
}

/** Opens a world as a zip for download. */
export async function openWorldDownload(id: string, edition: Edition, name: string, signal: AbortSignal) {
  return agentFetch(`/servers/${id}/worlds/${encodeURIComponent(name)}/download?edition=${edition}`, { signal, timeoutMs: 60 * 60_000 });
}

// How a Java world's region files lie around the middle (agent/trim.go).
export type TrimCut = { radius: number; files: number; bytes: number };
export type TrimDimension = { dimension: string; files: number; bytes: number; reach: number; removeFiles: number; removeBytes: number };
export type TrimPreview = { files: number; bytes: number; reach: number; dimensions: TrimDimension[]; cuts: TrimCut[]; cut?: TrimCut };
export type TrimArea = { x: number; z: number; radius?: number };

const trimQuery = (name: string, a: TrimArea) =>
  `/worlds/${encodeURIComponent(name)}/trim?x=${a.x}&z=${a.z}${a.radius ? `&radius=${a.radius}` : ""}`;

/** What trimming the Java world to each distance from (x, z) would free. Walks the world, so a big one takes a moment. */
export async function previewTrim(id: string, name: string, area: TrimArea): Promise<TrimPreview> {
  const res = await agentFetch(`/servers/${id}${trimQuery(name, area)}`, { timeoutMs: 2 * 60_000 });
  return res.json();
}

/** Deletes the world's region files farther than radius blocks from (x, z). The server must be stopped ("running" otherwise). */
export async function trimWorld(id: string, name: string, area: Required<TrimArea>): Promise<{ files: number; bytes: number }> {
  const res = await agentFetch(`/servers/${id}${trimQuery(name, area)}`, { method: "POST", timeoutMs: 30 * 60_000 });
  return res.json();
}

/** What is in a folder of the server's files (the top one by default), biggest first (at most 30); total counts all of it. */
export async function diskUsage(id: string, path = ""): Promise<{ entries: { name: string; type: "dir" | "file"; size: number }[]; total: number }> {
  const res = await agentFetch(`/servers/${id}/usage${path ? `?path=${encodeURIComponent(path)}` : ""}`, { timeoutMs: 2 * 60_000 });
  return res.json();
}

/** Makes the world `name` from a zip uploaded to `path`, which is deleted afterwards. */
export async function importWorld(id: string, edition: Edition, path: string, name: string) {
  const q = `edition=${edition}&path=${encodeURIComponent(path)}&name=${encodeURIComponent(name)}`;
  await agentFetch(`/servers/${id}/worlds/import?${q}`, { method: "POST", timeoutMs: 10 * 60_000 });
}

// A Bedrock add-on pack the world runs (agent/bedrockpacks.go).
export type BedrockPack = { uuid: string; name: string; type: "behavior" | "resource"; version?: number[] | null; folder?: string; beta?: boolean };

/** The add-on packs a Bedrock world runs. */
export async function listBedrockPacks(id: string, world: string): Promise<BedrockPack[]> {
  const res = await agentFetch(`/servers/${id}/bedrock-packs?world=${encodeURIComponent(world)}`, { timeoutMs: 30_000 });
  return (await res.json()).packs;
}

/** Unpacks a .mcaddon/.mcpack uploaded to `path` (deleted afterwards) and turns its packs on in the world. */
export async function importBedrockPacks(id: string, path: string, world: string): Promise<BedrockPack[]> {
  const q = `path=${encodeURIComponent(path)}&world=${encodeURIComponent(world)}`;
  const res = await agentFetch(`/servers/${id}/bedrock-packs/import?${q}`, { method: "POST", timeoutMs: 10 * 60_000 });
  return (await res.json()).packs;
}

/** Takes a pack off the world and deletes its folder. */
export async function removeBedrockPack(id: string, uuid: string, world: string) {
  await agentFetch(`/servers/${id}/bedrock-packs/${encodeURIComponent(uuid)}?world=${encodeURIComponent(world)}`, { method: "DELETE", timeoutMs: 60_000 });
}

/** Deletes a world the server isn't running. */
export async function deleteWorld(id: string, edition: Edition, name: string) {
  await agentFetch(`/servers/${id}/worlds/${encodeURIComponent(name)}?edition=${edition}`, { method: "DELETE", timeoutMs: 5 * 60_000 });
}
