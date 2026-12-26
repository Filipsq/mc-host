import { inflateRawSync } from "node:zlib";

// Looks inside a Java resource pack before it's given to players. Minecraft
// downloads a badly packed .zip and then shows nothing of it, with no reason
// the owner could understand, so the panel says what's wrong at upload.

export type PackProblem = "nested" | "noMcmeta" | "bedrock";
export type PackWarning = "oldItems";

/** How much of a pack's end is kept for the check: all of a small pack, the file list of a big one. */
export const PACK_TAIL_BYTES = 8 * 1024 * 1024;

const MODEL_MAX_BYTES = 256 * 1024;
const MODELS_MAX = 2000;

type Entry = { name: string; method: number; packed: number; size: number; local: number };

/** The files of a zip from its last bytes (`from` = where they start in it); null when the list isn't all there. */
function listEntries(tail: Buffer, from: number): Entry[] | null {
  // The end record is in the last 64 KiB (its comment is at most that long).
  let end = tail.length - 22;
  const stop = Math.max(0, end - 0xffff);
  while (end >= stop && tail.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < stop) return null;
  const count = tail.readUInt16LE(end + 10);
  let at = tail.readUInt32LE(end + 16) - from;
  const entries: Entry[] = [];
  for (let n = 0; n < count; n++) {
    if (at < 0 || at + 46 > tail.length || tail.readUInt32LE(at) !== 0x02014b50) return null;
    const nameLen = tail.readUInt16LE(at + 28);
    entries.push({
      name: tail.toString("utf8", at + 46, at + 46 + nameLen),
      method: tail.readUInt16LE(at + 10),
      packed: tail.readUInt32LE(at + 20),
      size: tail.readUInt32LE(at + 24),
      local: tail.readUInt32LE(at + 42) - from,
    });
    at += 46 + nameLen + tail.readUInt16LE(at + 30) + tail.readUInt16LE(at + 32);
  }
  return entries;
}

/** An entry's text; empty when it's outside the kept bytes, too big or unreadable. */
function readText(tail: Buffer, e: Entry): string {
  if (e.size > MODEL_MAX_BYTES || e.local < 0 || e.local + 30 > tail.length) return "";
  const start = e.local + 30 + tail.readUInt16LE(e.local + 26) + tail.readUInt16LE(e.local + 28);
  const data = tail.subarray(start, start + e.packed);
  try {
    if (e.method === 0) return data.toString("utf8");
    if (e.method === 8) return inflateRawSync(data, { maxOutputLength: MODEL_MAX_BYTES }).toString("utf8");
  } catch {}
  return "";
}

/** Whether a server's version setting is Minecraft 1.21.4 or newer. */
export function hasItemDefinitions(version: string): boolean {
  const m = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(version);
  if (!m) return true; // LATEST
  const [major, minor, patch] = [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)];
  return major > 1 || minor > 21 || (minor === 21 && patch >= 4);
}

/** What's wrong with a pack, from its last bytes and its size. A file list we can't read is let through. */
export function inspectPack(tail: Buffer, size: number, version: string): { problem?: PackProblem; warning?: PackWarning } {
  const entries = listEntries(tail, size - tail.length);
  if (!entries) return {};
  const names = entries.map((e) => e.name);
  if (!names.includes("pack.mcmeta")) {
    const real = names.filter((n) => !n.startsWith("__MACOSX/"));
    if (real.some((n) => n.endsWith("/pack.mcmeta"))) return { problem: "nested" };
    if (real.some((n) => /(^|\/)manifest\.json$/.test(n))) return { problem: "bedrock" };
    return { problem: "noMcmeta" };
  }
  // 1.21.4 stopped reading "overrides" in item models: custom items need
  // assets/<namespace>/items/*.json, or they look like the plain item.
  if (hasItemDefinitions(version) && !names.some((n) => /^assets\/[^/]+\/items\/.+\.json$/.test(n))) {
    const models = entries.filter((e) => /^assets\/[^/]+\/models\/item\/.+\.json$/.test(e.name)).slice(0, MODELS_MAX);
    if (models.some((e) => /"overrides"[^]*"custom_model_data"/.test(readText(tail, e)))) return { warning: "oldItems" };
  }
  return {};
}
