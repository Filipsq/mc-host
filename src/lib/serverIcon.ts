import "server-only";
import { createHash } from "node:crypto";
import type { Server } from "@prisma/client";
import { openFile } from "./agent";
import { ICON_SIZE } from "./settings";

// The picture a Java server has in Minecraft's server list: server-icon.png in its files. The panel
// shows the same file, however it got there (Settings, the Files page or a mod pack).

const FILE = "server-icon.png";
const MAX_BYTES = 256 * 1024;

/** Whether Minecraft shows this picture: a PNG of exactly 64×64. */
export function isServerIcon(png: Uint8Array) {
  if (png.length < 24 || ![0x89, 0x50, 0x4e, 0x47].every((b, i) => png[i] === b)) return false;
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return view.getUint32(16) === ICON_SIZE && view.getUint32(20) === ICON_SIZE;
}

/** The server's own icon; null when it has none that Minecraft would show, or its machine doesn't answer. */
export async function readServerIcon(id: string): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    const res = await openFile(id, FILE, { signal: AbortSignal.timeout(5_000), max: MAX_BYTES });
    const png = new Uint8Array(await res.arrayBuffer());
    return isServerIcon(png) ? png : null;
  } catch {
    return null;
  }
}

/** Changes with the picture, so browsers may keep each one for good. */
export const iconVersion = (png: Uint8Array) => createHash("sha1").update(png).digest("hex").slice(0, 12);

const KEPT_MS = 60_000;
// On globalThis: Next bundles pages, actions and routes apart, and they must share it.
const store = globalThis as unknown as { serverIcons?: Map<string, { version: string | null; until: number }> };
const known = (store.serverIcons ??= new Map());

/** After a new icon was saved or its file changed: looked up again on the next page. */
export const forgetServerIcon = (id: string) => void known.delete(id);

/**
 * The version of the server's own icon for its address (/api/servers/[id]/icon?v=…), or null when the
 * panel shows its game's block. Remembered for a minute, and a slow machine never holds a page up: the
 * page then comes with what was known before.
 */
export async function serverIcon(server: Pick<Server, "id" | "edition" | "status">): Promise<string | null> {
  // Before the first payment there are no files yet.
  if (server.edition !== "JAVA" || server.status === "AWAITING_PAYMENT") return null;
  const before = known.get(server.id);
  if (before && before.until > Date.now()) return before.version;
  const look = readServerIcon(server.id).then((png) => {
    const version = png && iconVersion(png);
    known.set(server.id, { version, until: Date.now() + KEPT_MS });
    return version;
  });
  return Promise.race([look, new Promise<string | null>((resolve) => setTimeout(() => resolve(before?.version ?? null), 700))]);
}
