import { randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, readdir, rename, rm, stat, statfs } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { sameSecret } from "@/lib/sameSecret";

// Our own TikTok/YouTube films and thumbnails, put here for a short while so that Metricool can
// fetch them by link and publish them. Uploads need PROMO_FILES_KEY (deploy/.env); reading needs
// only the link, whose name can't be guessed. The name starts with the time the file expires, so
// no database is needed: "<unix seconds>-<random>.mp4".

const MB = 1024 * 1024;
export const MAX_FILE_BYTES = 400 * MB;
const MAX_TOTAL_BYTES = 3 * 1024 * MB;
const MIN_FREE_BYTES = 5 * 1024 * MB;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_AHEAD_MS = 30 * DAY_MS;

const TYPES = { mp4: "video/mp4", png: "image/png", jpg: "image/jpeg" } as const;
export type PromoType = keyof typeof TYPES;
const NAME = /^(\d{10})-[0-9a-f]{32}\.(mp4|png|jpg)$/;

const dir = () => process.env.PROMO_FILES_DIR || "/promo";

/** Whether the request carries the upload key. Always false until a key is set. */
export function mayUpload(req: Request) {
  const key = process.env.PROMO_FILES_KEY ?? "";
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return key.length >= 32 && sameSecret(given, key);
}

export type PromoError = "badPublish" | "badType" | "tooBig" | "noSpace";
export class PromoFileError extends Error {
  constructor(readonly code: PromoError) {
    super(code);
  }
}

/** A file is deleted a day after its film is published (without a date: a day after the upload). */
export function expiryFor(publish: string | null, now = new Date()) {
  const at = publish ? new Date(publish) : now;
  const time = at.getTime();
  if (Number.isNaN(time) || time > now.getTime() + MAX_AHEAD_MS) throw new PromoFileError("badPublish");
  return new Date(Math.max(time, now.getTime()) + DAY_MS);
}

/** What the file's first bytes say it is, so nothing but films and images can be put here. */
export function sniff(head: Uint8Array): PromoType | null {
  const text = Buffer.from(head).toString("latin1");
  if (text.slice(4, 8) === "ftyp") return "mp4";
  if (text.startsWith("\x89PNG\r\n\x1a\n")) return "png";
  if (text.startsWith("\xff\xd8\xff")) return "jpg";
  return null;
}

function expiresAt(name: string) {
  const match = NAME.exec(name);
  return match ? Number(match[1]) * 1000 : null;
}

async function usedBytes() {
  const names = await readdir(dir()).catch(() => [] as string[]);
  const sizes = await Promise.all(names.map((n) => stat(path.join(dir(), n)).then((s) => s.size, () => 0)));
  return sizes.reduce((a, b) => a + b, 0);
}

/** Saves the body under a new random name and returns that name. */
export async function savePromoFile(body: ReadableStream<Uint8Array>, publish: string | null, length?: number) {
  const expires = expiryFor(publish);
  if (length && length > MAX_FILE_BYTES) throw new PromoFileError("tooBig");
  await mkdir(dir(), { recursive: true });
  const disk = await statfs(dir());
  const room = Math.min(MAX_TOTAL_BYTES - (await usedBytes()), disk.bavail * disk.bsize - MIN_FREE_BYTES);
  if (room <= 0 || (length && length > room)) throw new PromoFileError("noSpace");

  const id = randomBytes(16).toString("hex");
  const temp = path.join(dir(), `${id}.part`);
  const file = await open(temp, "wx", 0o600);
  try {
    let head = Buffer.alloc(0);
    let size = 0;
    for await (const chunk of Readable.fromWeb(body as import("node:stream/web").ReadableStream)) {
      size += chunk.length;
      if (size > MAX_FILE_BYTES) throw new PromoFileError("tooBig");
      if (size > room) throw new PromoFileError("noSpace");
      if (head.length < 12) {
        head = Buffer.concat([head, chunk.subarray(0, 12)]);
        if (head.length >= 12 && !sniff(head)) throw new PromoFileError("badType");
      }
      await file.writeFile(chunk);
    }
    const type = sniff(head);
    if (!type) throw new PromoFileError("badType");
    await file.close();
    const name = `${Math.floor(expires.getTime() / 1000)}-${id}.${type}`;
    await rename(temp, path.join(dir(), name));
    return { name, size, expires };
  } catch (err) {
    await file.close().catch(() => {});
    await rm(temp, { force: true });
    throw err;
  }
}

/** The file's type and size, or null when there is none (or its time is up). */
export async function findPromoFile(name: string, now = Date.now()) {
  const expires = expiresAt(name);
  if (!expires || expires <= now) return null;
  const info = await stat(path.join(dir(), name)).catch(() => null);
  return info ? { size: info.size, type: TYPES[name.split(".")[1] as PromoType] } : null;
}

/** The "Range: bytes=a-b" part to send, "bad" when it is outside the file, null for the whole file. */
export function parseRange(header: string | null, size: number): { start: number; end: number } | "bad" | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? "");
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start >= size || start > end ? "bad" : { start, end };
}

export function streamPromoFile(name: string, start: number, end: number, signal?: AbortSignal) {
  const stream = createReadStream(path.join(dir(), name), { start, end, signal });
  return Readable.toWeb(stream) as ReadableStream<Uint8Array>;
}

export async function deletePromoFile(name: string) {
  if (!NAME.test(name)) return false;
  return rm(path.join(dir(), name)).then(() => true, () => false);
}

/** Removes files whose time is up and leftovers of broken uploads. Runs with the billing job. */
export async function cleanPromoFiles(now = Date.now()) {
  let removed = 0;
  for (const name of await readdir(dir()).catch(() => [] as string[])) {
    const file = path.join(dir(), name);
    const expires = expiresAt(name);
    const info = name.endsWith(".part") ? await stat(file).catch(() => null) : null;
    const old = expires !== null ? expires <= now : info !== null && info.mtimeMs < now - 60 * 60 * 1000;
    if (!old) continue;
    await rm(file, { force: true });
    removed++;
  }
  return removed;
}
