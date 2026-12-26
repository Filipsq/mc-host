"use server";

import { logServerEvent } from "@/lib/serverEvents";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { getSession } from "@/lib/session";
import { getServerFor } from "@/lib/access";
import * as agent from "@/lib/agent";
import { AgentError } from "@/lib/agent";
import { canChangeFiles, fileError, type FileError } from "@/lib/files";
import { forgetServerIcon } from "@/lib/serverIcon";

export type FileOp = { mkdir: string } | { newFile: string } | { rename: string; to: string } | { remove: string } | { removeMany: string[] } | { unzip: string };
export type FileResult = { error?: FileError; files?: number };

const okPath = (p: unknown): p is string => typeof p === "string" && p.length > 0 && p.length <= 1024 && !p.includes("\0");
// A folder listing shows at most 5000 entries, so "select all" never sends more.
const MAX_MANY = 5000;

/** Makes a folder, an empty file, renames or moves, deletes, or unzips something in the server's files. */
export async function fileAction(id: string, op: FileOp): Promise<FileResult> {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  const server = await getServerFor(id, session.user.id, "files");
  if (!server) return { error: "notFound" };
  if (!canChangeFiles(server)) return { error: "readOnly" };
  const shape = Object.keys(op ?? {}).sort().join(",");
  if (!["mkdir", "newFile", "remove", "removeMany", "unzip", "rename,to"].includes(shape)) return { error: "badName" };
  after(() => forgetServerIcon(server.id)); // one of the files may be the server's icon
  if ("removeMany" in op) {
    const paths = op.removeMany;
    if (!Array.isArray(paths) || paths.length === 0 || paths.length > MAX_MANY || !paths.every(okPath)) return { error: "badName" };
    if (!(await hasTrash(server.id))) return { error: "noTrash" };
    const result = await removeMany(server.id, [...new Set(paths)]);
    await logServerEvent(server, "fileDelete", `${result.files ?? 0}: ${paths.slice(0, 5).join(", ")}${paths.length > 5 ? "…" : ""}`);
    return result;
  }
  if (!Object.values(op).every(okPath)) return { error: "badName" };
  try {
    if ("newFile" in op) {
      await createEmptyFile(server.id, op.newFile);
      revalidatePath(`/dashboard/servers/${server.id}/files`);
      return {};
    }
    if ("remove" in op && !(await hasTrash(server.id))) return { error: "noTrash" };
    const res = await agent.changeFiles(server.id, "remove" in op ? { remove: op.remove, trash: true } : op);
    if ("remove" in op) await logServerEvent(server, "fileDelete", op.remove);
    else if ("rename" in op) await logServerEvent(server, "fileRename", `${op.rename} → ${op.to}`);
    else if ("unzip" in op) await logServerEvent(server, "fileUpload", `rozpakowano ${op.unzip}`);
    revalidatePath(`/dashboard/servers/${server.id}/files`);
    return { files: res.files };
  } catch (err) {
    return { error: fileError(err) };
  }
}

/**
 * Deletes several files and folders, a few at a time. Stops at the first error and
 * says how many went before it, so the list shows what is really left.
 */
async function removeMany(id: string, paths: string[]): Promise<FileResult> {
  let done = 0;
  let error: FileError | undefined;
  for (let i = 0; i < paths.length && !error; i += 8) {
    const results = await Promise.allSettled(paths.slice(i, i + 8).map((p) => agent.changeFiles(id, { remove: p, trash: true })));
    for (const r of results) {
      const e = r.status === "rejected" ? fileError(r.reason) : null;
      if (!e || e === "notFound") done++; // already gone counts as deleted
      else error ??= e;
    }
  }
  revalidatePath(`/dashboard/servers/${id}/files`);
  return { error, files: done };
}

/**
 * Whether the server's machine has the trash already: an agent from before it
 * would delete for good, right after the owner was told it can be undone.
 */
const hasTrash = (id: string) =>
  agent.listTrash(id).then(
    () => true,
    (err) => !(err instanceof AgentError && (err.status === 404 || err.status === 405)),
  );

/** Puts something back from the trash, or empties it. */
export async function trashAction(id: string, op: { restore: string } | "empty"): Promise<FileResult> {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  const server = await getServerFor(id, session.user.id, "files");
  if (!server) return { error: "notFound" };
  if (!canChangeFiles(server)) return { error: "readOnly" };
  try {
    if (op === "empty") await agent.emptyTrash(server.id);
    else if (/^\d{10}-[0-9a-f]{12}$/.test(op?.restore)) await agent.restoreFromTrash(server.id, op.restore);
    else return { error: "badName" };
  } catch (err) {
    return { error: fileError(err) };
  }
  forgetServerIcon(server.id);
  await logServerEvent(server, "fileDelete", op === "empty" ? "opróżniony kosz" : "przywrócone z kosza");
  revalidatePath(`/dashboard/servers/${server.id}/files`);
  return {};
}

/** Writes an empty file, refusing to overwrite something already there. */
async function createEmptyFile(id: string, path: string) {
  const exists = await agent.openFile(id, path, { max: 1 }).then(
    async (res) => (await res.body?.cancel(), true),
    (err) => !(err instanceof AgentError && err.status === 404),
  );
  if (exists) throw new AgentError("exists", 409);
  await agent.writeFile(id, path, "", 0);
}
