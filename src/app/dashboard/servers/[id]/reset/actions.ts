"use server";

import { kindText, logServerEvent } from "@/lib/serverEvents";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getSession } from "@/lib/session";
import { db } from "@/lib/db";
import * as agent from "@/lib/agent";
import { getServerFor } from "@/lib/access";
import { applyToHost, onHost } from "@/lib/servers";
import { startJob, wantsBackup } from "@/lib/serverJob";
import { offeredVersions } from "@/lib/addonVersions";
import { isModLoader } from "@/lib/modpacks";
import { RESET_KINDS, resetRemovals } from "@/lib/serverReset";
import { forgetServerIcon } from "@/lib/serverIcon";
import { nextWorldName, randomSeed } from "@/lib/worlds";

export type ResetError = "notOnHost" | "version" | "failed";
export type ResetState = { started?: boolean; error?: ResetError };

const resetSchema = z.object({
  kind: z.enum(RESET_KINDS),
  version: z.string().max(20),
  keepWorlds: z.literal("on").optional(),
  sure: z.literal("on"),
});

/**
 * "Resetuj serwer": wipes the server's files (mods, plugins, configs and,
 * unless kept, its worlds) and sets it up again as Paper or a mod loader on
 * the picked version. Paid plans always get a backup first (this is the one
 * change that deletes everything), and the reset stops if that backup fails. The
 * work goes on after the answer (src/lib/serverJob.ts). "Cofnij zmianę" is cleared: there is nothing left to undo to.
 */
export async function resetServerAction(id: string, _: ResetState, form: FormData): Promise<ResetState> {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  const server = await getServerFor(id, session.user.id, "owner");
  if (!server || server.edition !== "JAVA") redirect("/dashboard");
  const parsed = resetSchema.safeParse(Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)])));
  if (!parsed.success) return { error: "failed" };
  if (!onHost(server)) return { error: "notOnHost" };
  const { kind, version } = parsed.data;
  const versions = await offeredVersions(isModLoader(kind) ? kind : "vanilla");
  if (!versions.includes(version)) return { error: "version" };

  await startJob(server.id, "reset", { backup: wantsBackup(server, true), steps: ["files", "rebuild"] }, async (next) => {
    // Stopped first, so the game doesn't write its files back while they go.
    await agent.stopServer(server.id).catch(() => {});
    const kept = parsed.data.keepWorlds ? (await agent.listWorlds(server.id, "JAVA")).worlds.map((w) => w.name) : [];
    const { entries } = await agent.listFiles(server.id, ".");
    for (const name of resetRemovals(entries.map((e) => e.name), kept)) {
      await agent.changeFiles(server.id, { remove: name });
    }
    forgetServerIcon(server.id);
    const updated = await db.server.update({
      where: { id: server.id },
      data: {
        kind,
        version,
        modpack: null,
        modpackSource: null,
        modpackTitle: null,
        modpackVersionId: null,
        modpackVersion: null,
        modpackLoader: null,
        loaderVersion: null,
        plugins: [],
        pluginVersions: [],
        pluginsPending: false,
        // A fresh world: the image's own "world" when nothing was kept, else the next free name beside the kept ones.
        level: kept.length ? nextWorldName(kept) : null,
        levelSeed: randomSeed(),
        levelType: "normal",
        minigamesBack: Prisma.DbNull,
        minigamesLevel: null,
        undoChange: Prisma.DbNull,
      },
    });
    next("rebuild");
    await applyToHost(updated);
    await logServerEvent(server, "reset", `${kindText(server)} → ${kindText(updated)}${kept.length ? ` (zostały światy: ${kept.join(", ")})` : ""}`);
    revalidatePath(`/dashboard/servers/${id}`, "layout");
    return `/dashboard/servers/${id}?reset=done`;
  });
  return { started: true };
}
