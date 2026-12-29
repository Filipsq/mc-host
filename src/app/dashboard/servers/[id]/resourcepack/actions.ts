"use server";

import { Prisma } from "@prisma/client";
import { z } from "zod";
import { logServerEvent } from "@/lib/serverEvents";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { db } from "@/lib/db";
import { getServerFor } from "@/lib/access";
import { applyToHost } from "@/lib/servers";
import { changeFiles } from "@/lib/agent";
import {
  PACKS_MAX,
  PACK_PROMPT_MAX,
  checkPack,
  checkUploadedPack,
  combinePacks,
  directPackUrl,
  dropUnusedPacks,
  packPath,
  uploadedPackUrl,
  uploadedPacks,
  validPackId,
  type MergeNotes,
  type PackError,
  type StoredPack,
} from "@/lib/resourcePack";
import type { PackWarning } from "@/lib/packCheck";

export type PackState = {
  error?: PackError | "promptTooLong" | "applyFailed" | "noSpace" | "readOnly" | "tooMany" | "mergedTooBig" | "mergeFailed";
  pack?: { id: string; name: string }; // the one the error is about; its file is gone
  saved?: boolean;
  warnings?: { name: string; warning: PackWarning }[]; // saved, but some of it won't show
  dropped?: string[]; // ids of saved packs taken off because the game couldn't use them
  notes?: MergeNotes; // what the packs had in common
  removed?: boolean;
};

async function javaServer(id: string) {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  const server = await getServerFor(id, session.user.id, "settings");
  if (!server || server.edition !== "JAVA") redirect(`/dashboard/servers/${id}`);
  return server;
}

/** What no retry can change: the file itself is no pack for this server. */
const UNUSABLE = new Set<PackState["error"]>(["nested", "noMcmeta", "bedrock", "notZip", "noFile"]);

const packList = z.array(z.object({ id: z.string(), name: z.string().trim().max(200) }));

function readPackList(form: FormData) {
  try {
    const list = packList.parse(JSON.parse(String(form.get("packs") ?? "")));
    return new Set(list.map((p) => p.id)).size === list.length ? list : [];
  } catch {
    return [];
  }
}

/**
 * Checks the packs (behind the link, or the files just uploaded into the
 * server's files), saves them and rebuilds the server with them (a running one
 * restarts). Several uploaded ones become one, in the order they're listed.
 */
export async function savePackAction(id: string, _: PackState, form: FormData): Promise<PackState> {
  const server = await javaServer(id);
  const uploaded = form.get("source") === "upload";
  const prompt = String(form.get("prompt") ?? "").trim();
  if (prompt.length > PACK_PROMPT_MAX || /[\p{Cc}]/u.test(prompt)) return { error: "promptTooLong" };

  let url: string;
  let sha1: string;
  let packs: StoredPack[] = [];
  let notes: MergeNotes | undefined;
  const dropped: string[] = [];
  const warnings: NonNullable<PackState["warnings"]> = [];
  if (uploaded) {
    const list = readPackList(form);
    if (list.length === 0) return { error: "noFile" };
    if (list.length > PACKS_MAX) return { error: "tooMany" };
    const saved = new Map(uploadedPacks(server).map((p) => [p.id, p]));
    for (const { id: pack, name } of list) {
      const known = saved.get(pack);
      if (known && known.size > 0) {
        packs.push(known);
        continue;
      }
      if (!known && !validPackId(pack)) return { error: "noFile" };
      const checked = await checkUploadedPack(server.id, server.version, packPath(pack));
      if ("error" in checked) {
        // A pack saved before the panel looked inside never showed in the game.
        // It mustn't stand in the way of the good ones added next to it.
        if (known && list.length > 1 && UNUSABLE.has(checked.error)) {
          dropped.push(pack);
          continue;
        }
        if (!known) await changeFiles(server.id, { remove: packPath(pack) }).catch(() => {});
        return { error: checked.error, pack: { id: pack, name } };
      }
      if (checked.warning) warnings.push({ name, warning: checked.warning });
      packs.push({ id: pack, name, size: checked.size, sha1: checked.sha1 });
    }
    if (packs.length === 0) return { error: "noFile" };
    const combined = await combinePacks(server.id, packs);
    if ("error" in combined) return { error: combined.error };
    sha1 = combined.sha1;
    notes = combined.notes;
    url = uploadedPackUrl(server.id, sha1);
  } else {
    url = directPackUrl(String(form.get("url") ?? ""));
    const checked = await checkPack(url, server.version);
    if ("error" in checked) return { error: checked.error };
    if (checked.warning) warnings.push({ name: "", warning: checked.warning });
    sha1 = checked.sha1;
    packs = [];
  }

  const updated = await db.server.update({
    where: { id: server.id },
    data: {
      resourcePack: url,
      resourcePackSha1: sha1,
      resourcePacks: packs.length > 0 ? packs : Prisma.DbNull,
      resourcePackRequired: form.get("required") === "on",
      resourcePackPrompt: prompt,
    },
  });
  await dropUnusedPacks(server.id, updated);
  try {
    await applyToHost(updated);
  } catch (err) {
    console.error("apply resource pack failed", server.id, err);
    return { error: "applyFailed" };
  }
  await logServerEvent(server, "resourcePack", !uploaded ? url : packs.length > 1 ? `wgrane paczki: ${packs.length}` : "wgrana paczka");
  revalidatePath(`/dashboard/servers/${id}`, "layout");
  return { saved: true, warnings, dropped, notes };
}

/** Takes the packs off: players join without being asked to download anything. */
export async function removePackAction(id: string): Promise<PackState> {
  const server = await javaServer(id);
  const updated = await db.server.update({
    where: { id: server.id },
    data: { resourcePack: "", resourcePackSha1: null, resourcePacks: Prisma.DbNull, resourcePackRequired: false, resourcePackPrompt: "" },
  });
  if (uploadedPacks(server).length > 0) await dropUnusedPacks(server.id, updated);
  try {
    await applyToHost(updated);
  } catch (err) {
    console.error("remove resource pack failed", server.id, err);
    return { error: "applyFailed" };
  }
  await logServerEvent(server, "resourcePack", "usunięta");
  revalidatePath(`/dashboard/servers/${id}`, "layout");
  return { removed: true };
}
