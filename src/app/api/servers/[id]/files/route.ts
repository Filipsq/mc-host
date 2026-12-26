import { getApiSession } from "@/lib/session";
import { logServerEvent } from "@/lib/serverEvents";
import { AgentError, openFile, writeFile, writeFilePart } from "@/lib/agent";
import { getServerFor } from "@/lib/access";
import { fileError, canChangeFiles, EDIT_SAVE_MAX_BYTES } from "@/lib/files";
import { changedSince, fileVersion } from "@/lib/fileVersion";
import { forgetServerIcon } from "@/lib/serverIcon";
import { fromSnbt, NbtError, packNbt, type NbtPacking } from "@/lib/nbt";

// Downloads and uploads for the file manager, streamed between the browser
// and the agent after checking that the user may use the server's files.

async function ownedServer(req: Request, params: Promise<{ id: string }>) {
  const session = await getApiSession();
  if (!session?.user?.id) return null;
  const { id } = await params;
  const path = new URL(req.url).searchParams.get("path") ?? "";
  const server = await getServerFor(id, session.user.id, "files");
  return server && path && path.length <= 1024 ? { server, path } : null;
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const found = await ownedServer(req, params);
  if (!found) return new Response("Not found", { status: 404 });
  try {
    const upstream = await openFile(found.server.id, found.path, { signal: req.signal });
    const name = found.path.split("/").filter(Boolean).at(-1) ?? "file";
    const headers = new Headers({
      "Content-Type": "application/octet-stream",
      // The ASCII name for old browsers, the real one for the rest.
      "Content-Disposition": `attachment; filename="${name.replace(/[^\w.-]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    const length = upstream.headers.get("Content-Length");
    if (length) headers.set("Content-Length", length);
    return new Response(upstream.body, { headers });
  } catch (err) {
    const error = fileError(err);
    return new Response(error, { status: error === "notFound" ? 404 : 502 });
  }
}

/** Saves the request body as the file: an upload, or an edit from the editor. */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  // Only the panel's own pages may write (browsers send Origin with fetch and XHR).
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) return Response.json({ error: "failed" }, { status: 403 });
  const found = await ownedServer(req, params);
  if (!found || !req.body) return Response.json({ error: "notFound" }, { status: 404 });
  if (!canChangeFiles(found.server)) return Response.json({ error: "readOnly" }, { status: 403 });
  const length = Number(req.headers.get("content-length") ?? NaN);
  const query = new URL(req.url).searchParams;
  const nbt = query.get("nbt");
  if (nbt) return saveNbt(found.server.id, found.path, req, nbt);
  const total = Number(query.get("total") ?? NaN);
  const offset = Number(query.get("offset") ?? NaN);
  const isPart = query.has("total");
  // An edit from the editor names the content it opened; another person may have saved since.
  const base = query.get("base");
  let version: string | undefined;
  try {
    if (base) {
      if (await changedSince(found.server.id, found.path, base)) return Response.json({ error: "changed" }, { status: 409 });
      if (length > EDIT_SAVE_MAX_BYTES) return Response.json({ error: "tooBig" }, { status: 413 });
      const bytes = new Uint8Array(await req.arrayBuffer());
      await writeFile(found.server.id, found.path, bytes, bytes.length);
      version = fileVersion(bytes);
    } else if (isPart) {
      if (![total, offset, length].every((n) => Number.isSafeInteger(n) && n >= 0)) return Response.json({ error: "failed" }, { status: 400 });
      await writeFilePart(found.server.id, found.path, { offset, total, length }, req.body);
      // Only the last part makes the file.
      if (offset + length < total) return Response.json({ ok: true });
    } else {
      await writeFile(found.server.id, found.path, req.body, Number.isFinite(length) ? length : undefined);
    }
    forgetServerIcon(found.server.id); // the file may be the server's icon
    // One line per folder per 10 minutes, so uploading 100 files isn't 100 lines.
    const folder = found.path.includes("/") ? found.path.slice(0, found.path.lastIndexOf("/")) : ".";
    await logServerEvent(found.server, "fileEdit", found.path, { ref: `${folder}@${Math.floor(Date.now() / 600_000)}` });
    return Response.json({ ok: true, version });
  } catch (err) {
    if (isPart && err instanceof AgentError) {
      // The earlier parts are gone: the browser sends the file again from the start.
      if (err.status === 409 && err.message === "offset") return Response.json({ error: "offset" }, { status: 409 });
      // A machine whose agent predates parts: the browser sends the file whole, as before.
      if (err.status === 405 || (err.status === 404 && err.message === "Not Found")) return Response.json({ error: "oldAgent" }, { status: 501 });
    }
    return Response.json({ error: fileError(err) }, { status: 400 });
  }
}

const PACKINGS: NbtPacking[] = ["gzip", "zlib", "raw", "bedrock", "le"];

/** An edit of a binary NBT file (level.dat etc.): the editor sends text, the file gets NBT packed like before. */
async function saveNbt(id: string, path: string, req: Request, packing: string) {
  if (!PACKINGS.includes(packing as NbtPacking)) return Response.json({ error: "failed" }, { status: 400 });
  const query = new URL(req.url).searchParams;
  const root = query.get("root") ?? "";
  const version = Number(query.get("v") ?? 10);
  if (!Number.isInteger(version) || version < 0 || version > 0xffffffff) return Response.json({ error: "failed" }, { status: 400 });
  const text = await req.text();
  if (text.length > EDIT_SAVE_MAX_BYTES) return Response.json({ error: "tooBig" }, { status: 413 });
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = await packNbt({ name: root, tag: fromSnbt(text) }, packing as NbtPacking, version);
  } catch (err) {
    if (err instanceof NbtError) return Response.json({ error: "badNbt", detail: err.message, line: err.line }, { status: 400 });
    throw err;
  }
  try {
    const base = query.get("base");
    if (base && (await changedSince(id, path, base))) return Response.json({ error: "changed" }, { status: 409 });
    await writeFile(id, path, bytes, bytes.length);
    return Response.json({ ok: true, version: fileVersion(bytes) });
  } catch (err) {
    return Response.json({ error: fileError(err) }, { status: 400 });
  }
}
