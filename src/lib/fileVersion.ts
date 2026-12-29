import "server-only";
import { createHash } from "node:crypto";
import { AgentError, openFile } from "./agent";
import { EDIT_SAVE_MAX_BYTES } from "./files";

/** Names a file's content, so the editor can tell whether it changed since it was opened. */
export const fileVersion = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex").slice(0, 32);

/** Whether the file on the server isn't what the editor opened (`base`) any more. A deleted one may be saved again. */
export async function changedSince(id: string, path: string, base: string) {
  try {
    const res = await openFile(id, path, { max: EDIT_SAVE_MAX_BYTES });
    return fileVersion(new Uint8Array(await res.arrayBuffer())) !== base;
  } catch (err) {
    if (err instanceof AgentError && err.status === 404) return false;
    // Bigger than the editor could have saved it: someone changed it.
    if (err instanceof AgentError && err.status === 413) return true;
    throw err;
  }
}
