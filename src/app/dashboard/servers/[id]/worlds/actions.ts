"use server";

import { logServerEvent } from "@/lib/serverEvents";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Server } from "@prisma/client";
import { getSession } from "@/lib/session";
import { db } from "@/lib/db";
import * as agent from "@/lib/agent";
import { getServerFor } from "@/lib/access";
import { applyToHost, onHost, worldNeedsNewer, worldTooNew } from "@/lib/servers";
import { canChangeFiles, fileError, type FileError } from "@/lib/files";
import {
  activeLevel,
  canTrim,
  isKnownWorldName,
  isValidSeed,
  isValidWorldName,
  javaWorldFolders,
  randomSeed,
  TRIM_MAX_RADIUS,
  TRIM_MIN_RADIUS,
  WORLD_UPLOAD_DIR,
  worldTypes,
  type WorldType,
} from "@/lib/worlds";
import { fitAddonsToVersion, newWorldVersions } from "@/lib/addonVersions";
import { undoSnapshot } from "@/lib/undoChange";
import type { Messages } from "@/i18n/messages";
import { isMinecraft } from "@/lib/otherGames";
import { startJob, wantsBackup } from "@/lib/serverJob";

export type WorldError = keyof Messages["worlds"]["errors"] | FileError;
export type WorldState = { started?: boolean; error?: WorldError; values?: Record<string, string> };

/** The server, if the user may change its files and it's on the game host. */
async function worldServer(id: string): Promise<Server | WorldError> {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  const server = await getServerFor(id, session.user.id, "files");
  if (!server || !isMinecraft(server.edition)) redirect("/dashboard");
  if (!onHost(server)) return canChangeFiles(server) ? "notOnHost" : "readOnly";
  return server;
}

function worldError(err: unknown): WorldError {
  if (err instanceof agent.AgentError && ["active", "noWorld", "bedrockMap", "javaMap", "oldMap", "running"].includes(err.message)) return err.message as WorldError;
  return fileError(err);
}

/** Runs the server on another world (or one it makes on its next start), restarting it if it's on. */
async function playWorld(server: Server, level: string, newWorld?: { seed: string; type: WorldType; version?: string }): Promise<string[]> {
  // A new version: plugins and mods with nothing for it leave the list (src/lib/addonVersions.ts).
  const version = newWorld?.version && newWorld.version !== server.version ? newWorld.version : undefined;
  const fitted = version ? await fitAddonsToVersion(server, version) : null;
  const updated = await db.server.update({
    where: { id: server.id },
    data: {
      level,
      levelSeed: newWorld?.seed ?? null,
      levelType: newWorld?.type ?? null,
      ...(version && { version }),
      ...(fitted && { plugins: fitted.plugins }),
      // A new version can be taken back with "Cofnij zmianę" (src/lib/undoChange.ts).
      ...(version && { undoChange: undoSnapshot(server, "version", activeLevel(server)) }),
    },
  });
  await applyToHost(updated);
  return fitted?.dropped ?? [];
}

/** Whether a new world's folders would clash with anything in the server's files. */
async function nameTaken(server: Server, name: string) {
  const { entries } = await agent.listFiles(server.id, server.edition === "JAVA" ? "." : "worlds").catch(() => ({ entries: [] }));
  const taken = new Set(entries.map((e) => e.name.toLowerCase()));
  const folders = server.edition === "JAVA" ? javaWorldFolders(name) : [name];
  return name.toLowerCase() === activeLevel(server).toLowerCase() || folders.some((f) => taken.has(f.toLowerCase()));
}

export async function switchWorldAction(id: string, name: string): Promise<WorldState> {
  const server = await worldServer(id);
  if (typeof server === "string") return { error: server };
  try {
    const { worlds } = await agent.listWorlds(server.id, server.edition);
    const world = worlds.find((w) => w.name === name);
    if (!world) return { error: "notFound" };
    if (server.edition === "JAVA" && worldNeedsNewer(world, server.version)) return { error: "worldTooNew" };
  } catch (err) {
    return { error: worldError(err) };
  }
  await startJob(server.id, "world", { steps: ["rebuild"] }, async () => {
    await playWorld(server, name);
    await logServerEvent(server, "worldSwitch", name);
    revalidatePath(`/dashboard/servers/${id}`, "layout");
    return `/dashboard/servers/${id}/worlds?switched=${encodeURIComponent(name)}`;
  });
  return { started: true };
}

export async function newWorldAction(id: string, _: WorldState, form: FormData): Promise<WorldState> {
  const values = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
  const server = await worldServer(id);
  if (typeof server === "string") return { error: server, values };
  const name = (values.name ?? "").trim();
  const seed = (values.seed ?? "").trim();
  const type = worldTypes(server.edition).find((t) => t === values.type) ?? "normal";
  if (!isValidWorldName(name)) return { error: "invalidName", values };
  if (!isValidSeed(seed)) return { error: "invalidSeed", values };
  if (await nameTaken(server, name)) return { error: "nameTaken", values };
  // A new world is made by the version it starts on, and one made by 26.x can't go back
  // to 1.x, so the version is picked here. Mod loaders change it in Settings (mods follow it).
  const version = (await newWorldVersions(server)).find((v) => v === values.version);
  await startJob(server.id, "world", { steps: ["rebuild"] }, async () => {
    // An empty seed is made up here: a seed left unset would keep the last world's.
    const dropped = await playWorld(server, name, { seed: seed || randomSeed(), type, version });
    await logServerEvent(server, "worldNew", `${name}${version && version !== server.version ? `, wersja ${server.version} → ${version}` : ""}${seed ? `, seed ${seed}` : ""}`);
    revalidatePath(`/dashboard/servers/${id}`, "layout");
    const params = new URLSearchParams({ switched: name, ...(dropped.length && { dropped: dropped.join(", ").slice(0, 300) }) });
    return `/dashboard/servers/${id}/worlds?${params}`;
  });
  return { started: true, values };
}

export async function importWorldAction(id: string, upload: string, name: string, play: boolean): Promise<WorldState> {
  const server = await worldServer(id);
  if (typeof server === "string") return { error: server };
  if (!new RegExp(`^${WORLD_UPLOAD_DIR}/[a-z0-9]{8,32}\\.zip$`).test(upload)) return { error: "failed" };
  if (!isValidWorldName(name)) {
    await agent.changeFiles(server.id, { remove: upload }).catch(() => {});
    return { error: "invalidName" };
  }
  if (await nameTaken(server, name)) {
    await agent.changeFiles(server.id, { remove: upload }).catch(() => {});
    return { error: "nameTaken" };
  }
  try {
    await agent.importWorld(server.id, server.edition, upload, name);
    if (play) {
      // Kept in the list either way: it plays once the server runs a newer version.
      if (await worldTooNew(server, name, server.version)) return { error: "worldTooNew" };
      await playWorld(server, name);
    }
  } catch (err) {
    return { error: worldError(err) };
  }
  await logServerEvent(server, "worldImport", `${name}${play ? " (gra na nim)" : ""}`);
  revalidatePath(`/dashboard/servers/${id}`);
  redirect(`/dashboard/servers/${id}/worlds?${play ? "switched" : "uploaded"}=${encodeURIComponent(name)}`);
}

export async function deleteWorldAction(id: string, name: string): Promise<WorldState> {
  const server = await worldServer(id);
  if (typeof server === "string") return { error: server };
  if (!isKnownWorldName(name)) return { error: "notFound" };
  if (name === activeLevel(server)) return { error: "active" };
  try {
    await agent.deleteWorld(server.id, server.edition, name);
  } catch (err) {
    return { error: worldError(err) };
  }
  await logServerEvent(server, "worldDelete", name);
  revalidatePath(`/dashboard/servers/${id}/worlds`);
  redirect(`/dashboard/servers/${id}/worlds?deleted=1`);
}

/**
 * Deletes the Java world's land farther than the chosen distance from the
 * middle (agent/trim.go), after a backup when the plan has them and the owner
 * kept it ticked. The server must be off. The work goes on after the answer
 * (src/lib/serverJob.ts).
 */
export async function trimWorldAction(id: string, _: WorldState, form: FormData): Promise<WorldState> {
  const values = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
  const server = await worldServer(id);
  if (typeof server === "string") return { error: server, values };
  if (!canTrim(server)) return { error: "notFound", values };
  const name = values.world ?? "";
  if (!isKnownWorldName(name)) return { error: "notFound", values };
  const radius = Number(values.radius === "custom" ? values.customRadius?.replace(/[\s.,]/g, "") : values.radius);
  const x = Math.trunc(Number(values.x) || 0);
  const z = Math.trunc(Number(values.z) || 0);
  if (!Number.isInteger(radius) || radius < TRIM_MIN_RADIUS || radius > TRIM_MAX_RADIUS || Math.abs(x) > TRIM_MAX_RADIUS || Math.abs(z) > TRIM_MAX_RADIUS)
    return { error: "badRadius", values };
  if (values.confirm !== "on") return { error: "confirm", values };
  const backup = values.backup === "on" && wantsBackup(server, true);
  try {
    // Checked first, so a running server isn't backed up for nothing.
    const state = await agent.getServerState(server.id);
    if (state.state === "running" || state.state === "restarting") return { error: "running", values };
  } catch (err) {
    return { error: worldError(err), values };
  }
  await startJob(server.id, "trim", { backup, steps: ["files"] }, async () => {
    const result = await agent.trimWorld(server.id, name, { x, z, radius });
    await logServerEvent(server, "worldTrim", `${name}, promień ${radius} wokół ${x},${z}, usunięto ${result.files} plików`);
    revalidatePath(`/dashboard/servers/${id}`, "layout");
    const params = new URLSearchParams({ world: name, x: String(x), z: String(z), done: `${result.files}.${result.bytes}.${radius}`, ...(backup && { backup: "1" }) });
    return `/dashboard/servers/${id}/worlds/trim?${params}`;
  });
  return { started: true, values };
}
