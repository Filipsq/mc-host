import "server-only";
import { createHash } from "node:crypto";
import { lookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Readable } from "node:stream";
import type { Server } from "@prisma/client";
import { z } from "zod";
import { AgentError, changeFiles, listFiles, mergePacks, openFile } from "./agent";
import { PACK_TAIL_BYTES, inspectPack, type PackProblem, type PackWarning } from "./packCheck";
export { PACK_PROMPT_MAX } from "./settings";

// A Java server's resource pack (texture pack). It isn't put in the server's
// files: the server gives players' games a link to the .zip and each game
// downloads it on joining. Before the link is saved the site downloads it once
// to check it really is a zip (not a Dropbox or Google Drive page) and to work
// out its SHA-1, which lets games keep a copy until the pack changes.
//
// An owner without a link can upload .zip files instead: they're kept in the
// server's own files (counted in its disk space) and our site hands them to
// games at /rp/<server>/<sha1>.zip (src/app/rp/[id]/[file]/route.ts). A server
// can only have one pack, so several are put together into one by the agent
// (agent/packmerge.go), which stays next to them.

export const PACK_MAX_BYTES = 250 * 1024 * 1024; // what Minecraft accepts since 1.18
const TIMEOUT_MS = 90_000;
const MAX_REDIRECTS = 5;

export type PackError = "invalidUrl" | "unreachable" | "notZip" | "tooBig" | "noFile" | "uploadFailed" | PackProblem;
export type CheckedPack = { sha1: string; size: number; warning?: PackWarning } | { error: PackError };

/** Where a pack sent with a deploy key, or uploaded before there could be several, is kept. */
export const PACK_FILE = ".resourcepack/pack.zip";
/** Where a new upload waits until it's checked, so a bad one never replaces the pack players use. */
export const PACK_NEW_FILE = ".resourcepack/new.zip";

const appUrl = () => process.env.APP_URL ?? "http://localhost:3000";

/** The address games download an uploaded pack from; the SHA-1 in it changes with every new pack. */
export const uploadedPackUrl = (serverId: string, sha1: string) => `${appUrl()}/rp/${serverId}/${sha1}.zip`;

export const PACKS_MAX = 10; // the agent's limit too

const storedPacks = z.array(z.object({ id: z.string(), name: z.string(), size: z.number(), sha1: z.string() }));
export type StoredPack = z.infer<typeof storedPacks>[number];

const OLD_ID = "old"; // the pack at PACK_FILE
const PARTS = ".resourcepack/parts";

/** An uploaded pack's id: made up by the page that uploads it. */
export const validPackId = (id: string) => /^[0-9a-f]{32}$/.test(id);
export const packPath = (id: string) => (id === OLD_ID ? PACK_FILE : `${PARTS}/${id}.zip`);

type PackFields = Pick<Server, "resourcePack" | "resourcePackSha1" | "resourcePacks">;

/** The server's uploaded packs, the one that wins first; none for a link. */
export function uploadedPacks(server: PackFields): StoredPack[] {
  if (!isUploadedPack(server.resourcePack)) return [];
  const saved = storedPacks.safeParse(server.resourcePacks);
  if (saved.success && saved.data.length > 0) return saved.data;
  return [{ id: OLD_ID, name: "", size: 0, sha1: server.resourcePackSha1 ?? "" }];
}

/** The file players download: the only pack itself, or the one made of several. */
export function servedPackPath(server: PackFields): string {
  const packs = uploadedPacks(server);
  return packs.length > 1 ? `.resourcepack/merged-${server.resourcePackSha1}.zip` : packPath(packs[0]?.id ?? OLD_ID);
}

/** Deletes pack files the server no longer uses; they only take up disk space. */
export async function dropUnusedPacks(serverId: string, server: PackFields) {
  const packs = uploadedPacks(server);
  const keep = new Set(packs.length > 0 ? [...packs.map((p) => packPath(p.id)), servedPackPath(server)] : []);
  for (const dir of [".resourcepack", PARTS]) {
    const files = await listFiles(serverId, dir).then((l) => l.entries, () => []);
    for (const f of files) {
      const path = `${dir}/${f.name}`;
      if (f.type === "file" && f.name.endsWith(".zip") && !keep.has(path)) await changeFiles(serverId, { remove: path }).catch(() => {});
    }
  }
}

export type MergeNotes = { conflicts: number; examples: string[]; iconClashes: number };

/** Puts several uploaded packs together, the first of which wins; one is given as it is. */
export async function combinePacks(serverId: string, packs: StoredPack[]): Promise<{ sha1: string; notes?: MergeNotes } | { error: "mergedTooBig" | "noSpace" | "mergeFailed" }> {
  if (packs.length === 1) return { sha1: packs[0].sha1 };
  try {
    const { sha1, ...notes } = await mergePacks(serverId, packs.map((p) => packPath(p.id)));
    return { sha1, notes };
  } catch (err) {
    if (err instanceof AgentError && err.status === 413) return { error: "mergedTooBig" };
    if (err instanceof AgentError && err.status === 507) return { error: "noSpace" };
    console.error("merge resource packs failed", serverId, err);
    return { error: "mergeFailed" };
  }
}

/** Whether the saved pack is one uploaded to us rather than a link elsewhere. */
export const isUploadedPack = (url: string | null | undefined) => !!url && url.startsWith(`${appUrl()}/rp/`);

/** Checks an uploaded pack in the server's files: its SHA-1 if it's a good pack for the server's version. */
export async function checkUploadedPack(serverId: string, version: string, path = PACK_FILE): Promise<CheckedPack> {
  let res: Response;
  try {
    res = await openFile(serverId, path, { max: PACK_MAX_BYTES, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    if (err instanceof AgentError && err.status === 413) return { error: "tooBig" };
    if (err instanceof AgentError && err.status === 404) return { error: "noFile" };
    console.error("read uploaded resource pack failed", serverId, err);
    return { error: "unreachable" };
  }
  if (!res.body) return { error: "noFile" };
  return hashZip(Readable.fromWeb(res.body as never), version);
}

/** Checks a new upload and puts it in place of the old pack; a bad one is deleted and the old one stays. */
export async function takeNewPack(serverId: string, version: string): Promise<CheckedPack> {
  const checked = await checkUploadedPack(serverId, version, PACK_NEW_FILE);
  if ("error" in checked) {
    await changeFiles(serverId, { remove: PACK_NEW_FILE }).catch(() => {});
    return checked;
  }
  try {
    // The agent never renames over an existing file.
    await changeFiles(serverId, { remove: PACK_FILE }).catch((err) => {
      if (!(err instanceof AgentError && err.status === 404)) throw err;
    });
    await changeFiles(serverId, { rename: PACK_NEW_FILE, to: PACK_FILE });
  } catch (err) {
    console.error("replace resource pack failed", serverId, err);
    return { error: "uploadFailed" };
  }
  return checked;
}

/** Turns a share link into the direct download link games need, where we know how. */
export function directPackUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return input.trim();
  }
  const host = url.hostname.toLowerCase();
  // Dropbox: dl=0 opens a preview page, dl=1 sends the file.
  if (host === "dropbox.com" || host.endsWith(".dropbox.com")) {
    url.searchParams.delete("raw");
    url.searchParams.set("dl", "1");
  }
  // Google Drive: /file/d/<id>/view is a page; this asks for the file.
  const drive = host === "drive.google.com" && url.pathname.match(/^\/file\/d\/([\w-]+)/);
  if (drive) return `https://drive.usercontent.google.com/download?id=${drive[1]}&export=download&confirm=t`;
  return url.toString();
}

// Addresses on the internet only: the check mustn't reach our own machines.
const PRIVATE = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3],
] as const) PRIVATE.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["::ffff:0:0", 96]] as const) PRIVATE.addSubnet(net, bits, "ipv6");
const isPublic = (ip: string) => isIP(ip) !== 0 && !PRIVATE.check(ip, isIP(ip) === 6 ? "ipv6" : "ipv4");

const publicLookup: LookupFunction = (hostname, options, callback) =>
  lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 4);
    const ok = addresses.filter((a) => isPublic(a.address));
    if (ok.length === 0) return callback(Object.assign(new Error("not a public address"), { code: "ENOTFOUND" }), "", 4);
    if (options.all) return (callback as unknown as (e: null, a: typeof ok) => void)(null, ok);
    callback(null, ok[0].address, ok[0].family);
  });

/** Downloads the pack once: its SHA-1 if it's a good pack for the server's version. */
export async function checkPack(link: string, version: string): Promise<CheckedPack> {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return { error: "invalidUrl" };
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || link.length > 1000 || /\s/.test(link)) return { error: "invalidUrl" };
  if (isIP(url.hostname.replace(/^\[|\]$/g, "")) && !isPublic(url.hostname.replace(/^\[|\]$/g, ""))) return { error: "invalidUrl" };

  const deadline = AbortSignal.timeout(TIMEOUT_MS);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await get(url, deadline).catch(() => null);
    if (!res) return { error: "unreachable" };
    const status = res.statusCode ?? 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.resume();
      try {
        url = new URL(res.headers.location, url);
      } catch {
        return { error: "unreachable" };
      }
      if (url.protocol !== "https:" && url.protocol !== "http:") return { error: "unreachable" };
      continue;
    }
    if (status !== 200) {
      res.resume();
      return { error: "unreachable" };
    }
    if (Number(res.headers["content-length"] ?? 0) > PACK_MAX_BYTES) {
      res.destroy();
      return { error: "tooBig" };
    }
    return hashZip(res, version);
  }
  return { error: "unreachable" };
}

function get(url: URL, signal: AbortSignal): Promise<http.IncomingMessage> {
  const client = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = client.get(url, { lookup: publicLookup, signal, headers: { "user-agent": "mchosting-resource-pack-check" } }, resolve);
    req.on("error", reject);
  });
}

/** The SHA-1 of a pack read chunk by chunk, and a look at what's in it; stops reading once it's too big. */
async function hashZip(chunks: Readable, version: string): Promise<CheckedPack> {
  const hash = createHash("sha1");
  let size = 0;
  let head = Buffer.alloc(0);
  const tail: Buffer[] = [];
  let tailSize = 0;
  try {
    for await (const chunk of chunks as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > PACK_MAX_BYTES) {
        chunks.destroy();
        return { error: "tooBig" };
      }
      if (head.length < 4) head = Buffer.concat([head, chunk.subarray(0, 4 - head.length)]);
      hash.update(chunk);
      tail.push(chunk);
      tailSize += chunk.length;
      while (tailSize - tail[0].length >= PACK_TAIL_BYTES) tailSize -= tail.shift()!.length;
    }
  } catch {
    return { error: "unreachable" };
  }
  // Every zip starts with "PK\3\4"; a web page doesn't.
  if (head.length < 4 || head.readUInt32BE(0) !== 0x504b0304) return { error: "notZip" };
  const { problem, warning } = inspectPack(Buffer.concat(tail), size, version);
  if (problem) return { error: problem };
  return { sha1: hash.digest("hex"), size, warning };
}
