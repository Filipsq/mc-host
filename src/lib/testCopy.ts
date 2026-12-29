import "server-only";
import { Prisma, type Server } from "@prisma/client";
import { parseDocument } from "yaml";
import { db } from "./db";
import * as agent from "./agent";
import { ADDONS, backupsFor } from "./addons";
import { rankNodes } from "./capacity";
import { deployedLately } from "./deployKey";
import { MAIN_NODE, nodeById } from "./nodes";
import { isUploadedPack, uploadedPackUrl } from "./resourcePack";
import { JobFailed, jobBlocks, startJob } from "./serverJob";
import { logServerEvent } from "./serverEvents";
import { agentSpec, beingMoved, createServerRecord, isValidSubdomain, onHost, roomyFirst, startOnFreePort, syncPeerRoutes } from "./servers";
import { WHITELIST_MAX, isValidPlayerName } from "./settings";
import { requiredArch } from "./terraria";

// A private copy of an admin's own server, to try changes on while players play on the
// original (Fiq asked 2026-12-29, for the mchosting.pl network: Filipsq/mc-server). The
// button on the server's admin page makes it, and later fills it anew: every file of the
// original, worlds and players' progress included, with the same game settings. Players
// notice nothing: the files come from a backup made while the original runs.
//
// The copy is a server like any other (Server.testCopyOfId), with its own address, on
// another machine when there is one. Only operators and its own whitelist get in. It never
// runs with the network's mcoin key: with it the copy would take mcoins players paid for.
// The key comes back with every backup, so the copy's files are only put in place by
// putInPlace, and until that's done Server.testCopyUnfinished keeps everything from starting it.

const YEAR_MS = 365 * 24 * 60 * 60_000;

/** Kept free on the copy's machine, for the other servers there. */
const SPARE_DISK_BYTES = 4 * 1024 ** 3;

/** What decides how the game runs: the copy takes it from the original each time it's filled. */
const SETTINGS = [
  "plan", "memoryMb", "version", "gameMode", "difficulty", "pvp", "maxPlayers", "playerSlots", "allowFlight", "hardcore",
  "commandBlocks", "alphaMods", "allowNether", "allowEnd", "forceGamemode", "spawnMonsters", "spawnProtection", "viewDistance",
  "onlineMode", "ownLogin", "crossplay", "level", "levelSeed", "levelType", "kind", "modpack", "modpackSource", "modpackTitle",
  "modpackVersionId", "modpackVersion", "modpackLoader", "loaderVersion", "modpackServerPack", "modpackHandFiles", "plugins",
  "pluginVersions", "resourcePackRequired", "resourcePackPrompt", "resourcePackSha1",
] as const satisfies readonly (keyof Server)[];

function settingsFrom(live: Server, copyId: string) {
  return {
    ...(Object.fromEntries(SETTINGS.map((k) => [k, live[k]])) as Pick<Server, (typeof SETTINGS)[number]>),
    // Its own domain and console sign-in stay with the original.
    addons: ADDONS.filter((a) => (a === "disk" || a === "backups") && live.addons.includes(a)),
    // An uploaded pack is among the files; players of the copy get it from the copy.
    resourcePack: isUploadedPack(live.resourcePack) ? uploadedPackUrl(copyId, live.resourcePackSha1 ?? "") : live.resourcePack,
    resourcePacks: live.resourcePacks ?? Prisma.DbNull,
    // Never suspended while it's in use: each filling gives it another year.
    paidUntil: new Date(Date.now() + YEAR_MS),
    whitelist: true,
    // What the copy ran before goes with its old files.
    undoChange: Prisma.DbNull,
    minigamesBack: live.minigamesBack ?? Prisma.DbNull,
    minigamesLevel: live.minigamesLevel,
  };
}

const sameSettings = (a: Server, b: Server) => [...SETTINGS, "resourcePack", "resourcePacks"].every((k) => JSON.stringify(a[k as keyof Server]) === JSON.stringify(b[k as keyof Server]));

export type TestCopyError = "notYours" | "notPossible" | "busy" | "deploying" | "soldOut";

/** Whether the admin may have a test copy of this server: their own, on Java, with backups, and not a copy itself. */
export const canTestCopy = (server: Server, adminId: string) =>
  server.ownerId === adminId && server.edition === "JAVA" && !isTestCopy(server) && backupsFor(server) > 0;

/** Whether the server is a test copy, also one whose original is gone. */
export const isTestCopy = (s: Pick<Server, "testCopyOfId" | "testCopyAt" | "testCopyUnfinished">) => !!s.testCopyOfId || !!s.testCopyAt || s.testCopyUnfinished;

/** Makes the server's test copy, or fills the one it has anew, in the background (src/lib/serverJob.ts). Returns the copy's id. */
export async function startTestCopy(live: Server, adminId: string): Promise<{ id: string } | { error: TestCopyError }> {
  if (live.ownerId !== adminId) return { error: "notYours" };
  if (!canTestCopy(live, adminId) || !onHost(live) || live.deleteAt) return { error: "notPossible" };
  if (beingMoved(live) || jobBlocks(live.id)) return { error: "busy" };
  // Copying now would stop its uploads halfway, or put the original's plugins under the ones it's checking.
  if (await deployedLately({ OR: [{ id: live.id }, { testCopyOfId: live.id }] })) return { error: "deploying" };
  const existing = () => db.server.findUnique({ where: { testCopyOfId: live.id } });
  // Looked up again: a second click at the same moment may have made it meanwhile.
  const copy = (await existing()) ?? (await makeRecord(live)) ?? (await existing());
  if (!copy) return { error: "soldOut" };
  if (beingMoved(copy) || jobBlocks(copy.id)) return { error: "busy" };
  await startJob(copy.id, "copy", { steps: ["backup", "restore", "files", "rebuild"], source: live.id }, (next) => fill(live.id, copy.id, next));
  return { id: copy.id };
}

/** Puts one of the copy's own backups back; it runs again afterwards if it ran before. */
export async function restoreTestCopy(copy: Server, name: string) {
  await db.server.update({ where: { id: copy.id }, data: { testCopyUnfinished: true, status: "STOPPED" } });
  await putInPlace(copy.id, name);
  const filled = await db.server.update({ where: { id: copy.id }, data: { testCopyUnfinished: false } });
  if (copy.status !== "RUNNING") return;
  if (!(await startOnFreePort(filled))) throw new Error("no free port for the test copy");
  await db.server.update({ where: { id: copy.id }, data: { status: "RUNNING", pluginsPending: false } });
}

async function makeRecord(live: Server): Promise<Server | null> {
  const node = await machineFor(live);
  const base = {
    ownerId: live.ownerId,
    node,
    name: `${live.name.slice(0, 27).trim()} test`,
    motd: "&c&lTEST &7Kopia do testów",
    edition: live.edition,
    plan: live.plan,
    memoryMb: live.memoryMb,
    status: "STOPPED",
    adminTest: true,
    testCopyOfId: live.id,
    testCopyUnfinished: true,
  } satisfies Partial<Prisma.ServerUncheckedCreateInput>;
  for (const subdomain of addresses(live)) {
    const made = await createServerRecord({ ...base, subdomain });
    if (made === "subdomainTaken") continue;
    if (made && made.node !== MAIN_NODE) await syncPeerRoutes().catch((err) => console.error("peer routes not sent", err));
    return made;
  }
  return null;
}

/**
 * The copy's machine: not the original's when another has room, so a broken change can't
 * slow its players down. One whose memory isn't sold yet comes first.
 */
async function machineFor(live: Server): Promise<string> {
  if (await staysOnMain(live)) return live.node;
  const arch = requiredArch(live);
  const elsewhere = async (extraMb: number) => (await rankNodes(live.memoryMb, extraMb, undefined, arch)).filter((n) => n !== live.node);
  const unsold = await elsewhere(live.memoryMb);
  return (await roomyFirst(unsold.length > 0 ? unsold : await elsewhere(0)))[0] ?? live.node;
}

/**
 * Whether nobody could join the copy on another machine: its Paper takes players' real
 * addresses from our router (proxies.proxy-protocol), and the main machine only sends them on
 * to the others with PEER_REAL_IP=on (agent/realip.go).
 */
async function staysOnMain(live: Server) {
  if (live.node !== MAIN_NODE || process.env.PEER_REAL_IP === "on") return false;
  const text = await readText(live.id, "config/paper-global.yml");
  return text !== null && parseDocument(text).getIn(["proxies", "proxy-protocol"]) === true;
}

/** The copy's address: the original's with "-test", or with a number when that one is taken. */
function addresses(live: Pick<Server, "subdomain">) {
  const base = (live.subdomain ?? "serwer").slice(0, 24).replace(/-+$/, "");
  return ["test", "test2", "test3", "test4", "test5"].map((end) => `${base}-${end}`).filter(isValidSubdomain);
}

async function fill(liveId: string, copyId: string, next: (step: "restore" | "files" | "rebuild") => void) {
  let copy: Server;
  try {
    const before = await db.server.findUniqueOrThrow({ where: { id: liveId } });
    const backup = await agent.createBackup(liveId);
    const live = await db.server.findUniqueOrThrow({ where: { id: liveId } });
    await logServerEvent(live, "backup");
    // E.g. a resource pack put on it meanwhile: the files may not go with the settings.
    if (!sameSettings(before, live)) throw new Error("the original was changed while it was being copied");
    await roomFor(backup.size, copyId);
    // Only from here on is the copy changed: until now it's as good as it was.
    copy = await db.server.update({
      where: { id: copyId },
      data: { ...settingsFrom(live, copyId), testCopyUnfinished: true, status: "STOPPED", deleteAt: null, queuedAt: null, pluginsPending: true },
    });
    await agent.stopServer(copyId).catch(unlessMissing);
    next("restore");
    // A container that isn't running, with the volume its files go into.
    await agent.recreateServer(agentSpec(copy), { keepStopped: true });
    await agent.copyBackup(live, copy, backup.name);
    await putInPlace(copyId, backup.name, () => next("files"));
    await agent.deleteBackup(copyId, backup.name).catch(unlessMissing);
    const whitelistPlayers = copy.whitelistPlayers.length > 0 ? copy.whitelistPlayers : await staff(copyId);
    copy = await db.server.update({
      where: { id: copyId },
      data: { whitelistPlayers, testCopyUnfinished: false, testCopyAt: new Date(), status: "RUNNING" },
    });
    await logServerEvent(copy, "restore", `wszystko z serwera ${live.name}`);
  } catch (err) {
    console.error("test copy failed", liveId, "->", copyId, err);
    throw err instanceof JobFailed ? err : new JobFailed("copy");
  }
  next("rebuild");
  if (!(await startOnFreePort(copy))) throw new Error("no free port for the test copy");
  await db.server.update({ where: { id: copyId }, data: { pluginsPending: false } });
  console.info("test copy filled", liveId, "->", copyId);
}

/** Throws unless the copy's machine has room for the backup and what it unpacks to, as for a move (agent/move.go importFiles). */
async function roomFor(backupBytes: number, copyId: string) {
  const { node } = await db.server.findUniqueOrThrow({ where: { id: copyId }, select: { node: true } });
  const host = await agent.getHost(nodeById(node));
  if (!host) throw new Error("the copy's machine doesn't answer");
  if (host.diskFreeMb * 1024 ** 2 < 4 * backupBytes + SPARE_DISK_BYTES) throw new JobFailed("copyDisk");
}

/** What players wrote and where they joined from: nothing on the copy needs it. */
const PRIVATE = ["logs", "plugins/MchostingUwagi/zapisy"];

/**
 * Replaces all of the copy's files with a backup's, without what the copy must never have.
 * The caller marks it unfinished before and takes the mark off after.
 */
async function putInPlace(id: string, backup: string, unpacked?: () => void) {
  // Stopped first: the agent starts a server that ran again right after unpacking.
  await agent.stopServer(id).catch(unlessMissing);
  await agent.restoreBackup(id, backup);
  unpacked?.();
  await dropMcoinKey(id);
  for (const path of PRIVATE) await agent.changeFiles(id, { remove: path }).catch(unlessMissing);
  // A start that still waited on the machine (agent/startqueue.go) may have come through meanwhile,
  // and the server saves what it had in memory over these files.
  const now = await agent.getServerState(id).catch((err) => unlessMissing(err) ?? null);
  if (now?.state === "running") {
    await agent.stopServer(id);
    throw new Error("the copy was started while its files were being replaced");
  }
}

function unlessMissing(err: unknown) {
  if (!(err instanceof agent.AgentError && err.status === 404)) throw err;
}

const CORE_CONFIG = "plugins/MchostingCore/config.yml";

/** Takes the network's mcoin key (POST /api/mcoins/claim) out of the copy, and makes sure it's gone. */
async function dropMcoinKey(id: string) {
  const before = await readText(id, CORE_CONFIG);
  if (before === null) return;
  const { text, keys } = withoutMcoinKey(before);
  await agent.writeFile(id, CORE_CONFIG, text);
  const after = (await readText(id, CORE_CONFIG)) ?? "";
  if (after !== text || keys.some((key) => after.includes(key))) throw new Error("the mcoin key is still in the copy");
}

/** The plugin's settings with an empty mcoin key, and the keys that were there. */
function withoutMcoinKey(yaml: string) {
  const doc = parseDocument(yaml);
  if (doc.errors.length > 0) throw doc.errors[0];
  const keys = [process.env.MCOIN_SERVER_KEY];
  // Bukkit reads both "mcoins:" with "key:" in it and "mcoins.key:" on one line.
  for (const path of [["mcoins", "key"], ["mcoins.key"]]) {
    if (!doc.hasIn(path)) continue;
    keys.push(String(doc.getIn(path) ?? ""));
    doc.setIn(path, "");
  }
  return { text: doc.toString({ lineWidth: 0 }), keys: keys.filter((key): key is string => !!key?.trim()) };
}

const OPERATOR_RANKS = ["wlasciciel", "admin"];

/** Who gets in without being asked: the server's operators, and the network's owners and admins (the MchostingRangi plugin's list). */
async function staff(id: string): Promise<string[]> {
  const ops: unknown = JSON.parse((await readText(id, "ops.json")) || "[]");
  const names = Array.isArray(ops) ? ops.map((o: { name?: unknown } | null) => o?.name) : [];
  // One player a line: "<uuid> <rank> <nick>".
  for (const line of ((await readText(id, "plugins/MchostingRangi/rangi.txt")) ?? "").split("\n")) {
    const [, rank, name] = line.trim().split(" ");
    if (OPERATOR_RANKS.includes(rank)) names.push(name);
  }
  const good = names.filter((n): n is string => typeof n === "string" && isValidPlayerName("JAVA", n));
  return [...new Set(good)].slice(0, WHITELIST_MAX);
}

/** A small text file of the server, or null if it has none. */
async function readText(id: string, path: string): Promise<string | null> {
  try {
    return await (await agent.openFile(id, path, { max: 1024 * 1024 })).text();
  } catch (err) {
    unlessMissing(err);
    return null;
  }
}
