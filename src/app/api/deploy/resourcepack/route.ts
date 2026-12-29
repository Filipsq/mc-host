import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { writeFile } from "@/lib/agent";
import { DEPLOY_NOTE, deployHeld, serverForDeployKey } from "@/lib/deployKey";
import { fileError } from "@/lib/files";
import { logServerEvent } from "@/lib/serverEvents";
import { PACK_MAX_BYTES, PACK_NEW_FILE, dropUnusedPacks, takeNewPack, uploadedPackUrl } from "@/lib/resourcePack";
import { applyToHost } from "@/lib/servers";

// For scripts with a deploy key (src/lib/deployKey.ts): PUT the server's resource pack (.zip).
// Works like uploading it on the resource pack page: the file goes into the server's own files
// (PACK_FILE, once checked), games download it from /rp/<server>/<sha1>.zip and players must accept it. A pack
// that didn't change is left alone; a new one rebuilds the server with it (a running one restarts).
// Filipsq/mc-server builds the network's pack and sends it here together with the plugins.

const PROMPT = "Paczka serwera: menu gier i wygląd broni.";

export async function PUT(req: Request) {
  const server = await serverForDeployKey(req);
  if (!server) return Response.json({ error: "unauthorized" }, { status: 401 });
  const held = deployHeld(server);
  if (held) return held;
  if (server.edition !== "JAVA") return Response.json({ error: "notJava" }, { status: 400 });
  const length = Number(req.headers.get("content-length") ?? NaN);
  if (!req.body || !Number.isFinite(length) || length <= 0) return Response.json({ error: "lengthRequired" }, { status: 411 });
  if (length > PACK_MAX_BYTES) return Response.json({ error: "tooBig" }, { status: 413 });
  try {
    await writeFile(server.id, PACK_NEW_FILE, req.body, length);
  } catch (err) {
    return Response.json({ error: fileError(err) }, { status: 400 });
  }
  const checked = await takeNewPack(server.id, server.version);
  if ("error" in checked) return Response.json({ error: checked.error }, { status: 400 });
  const url = uploadedPackUrl(server.id, checked.sha1);
  if (server.resourcePack === url && server.resourcePackSha1 === checked.sha1 && server.resourcePackRequired) {
    return Response.json({ ok: true, changed: false, sha1: checked.sha1 });
  }
  const updated = await db.server.update({
    where: { id: server.id },
    data: { resourcePack: url, resourcePackSha1: checked.sha1, resourcePackRequired: true, resourcePackPrompt: PROMPT, resourcePacks: Prisma.DbNull },
  });
  await dropUnusedPacks(server.id, updated);
  try {
    await applyToHost(updated);
  } catch (err) {
    console.error("deploy resource pack apply failed", server.id, err);
    return Response.json({ error: "applyFailed" }, { status: 503 });
  }
  await logServerEvent(server, "resourcePack", `${DEPLOY_NOTE}: paczka`, { system: true });
  return Response.json({ ok: true, changed: true, sha1: checked.sha1 });
}
