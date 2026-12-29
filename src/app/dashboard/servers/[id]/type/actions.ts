"use server";

import { change, kindText, logServerEvent } from "@/lib/serverEvents";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession } from "@/lib/session";
import { db } from "@/lib/db";
import * as agent from "@/lib/agent";
import { getServerFor } from "@/lib/access";
import { applyToHost, onHost } from "@/lib/servers";
import { startJob, wantsBackup } from "@/lib/serverJob";
import type { JobStep } from "@/lib/jobProgress";
import { MODPACK_MIN_PLAN, MOD_LOADERS, PACK_HAND_MODS_DIR, PACK_UPLOAD_DIR, parseCurseforgeLink, planAtLeast } from "@/lib/modpacks";
import { curseforgeEnabled, findUploadedPackFile, pinCurseforgeMods, readUploadedManifest, resolveUploadedPack, type UploadedPackError } from "@/lib/curseforge";
import { fitAddonsToVersion, offeredLoaderVersions, offeredVersions } from "@/lib/addonVersions";
import { MOD_DEFAULT_VERSION } from "@/lib/settings";
import { PLUGINS_MAX, canRunNonPremium, curseforgeEntry, isPickedMod, isProjectId, supportsPlugins } from "@/lib/plugins";
import { type PackChoice, packFields, packNamed, resolvePackChoice } from "@/lib/packChoice";
import { SERVER_TYPES, usesMods } from "@/lib/serverType";
import { activeLevel, nextWorldName, randomSeed } from "@/lib/worlds";
import { freeName, undoSnapshot } from "@/lib/undoChange";
import type { Messages } from "@/i18n/messages";
import type { ServerErrorCode } from "../../actions";

export type TypeError = keyof Messages["serverType"]["errors"] | ServerErrorCode;
export type UploadPackError = UploadedPackError | "modpackLink" | "packNeedsHandMods" | "needsPlan" | "notOnHost" | "failed";
export type UploadPackState = { started?: boolean; error?: UploadPackError; handMods?: { name: string; fileName: string }[] };

// Where the browser puts the zip before it's checked (src/app/dashboard/servers/[id]/type/UploadPack.tsx).
const uploadPattern = new RegExp(`^${PACK_UPLOAD_DIR}/upload-[a-z0-9]{8,32}\\.zip$`);

/**
 * What can be checked before a pack zip of `size` bytes is uploaded: the link,
 * the plan, and that the pack has a file of exactly this size that runs on a
 * server. Lets the owner know in a second, not after a long upload. Nothing
 * here refuses for good when CurseForge doesn't answer: uploadPackAction
 * checks it all again.
 */
export async function checkPackUploadAction(id: string, link: string, size: number): Promise<UploadPackState> {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  const server = await getServerFor(id, session.user.id, "owner");
  if (!server || server.edition !== "JAVA") redirect("/dashboard");
  if (!onHost(server)) return { error: "notOnHost" };
  if (!curseforgeEnabled()) return { error: "failed" };
  const ref = parseCurseforgeLink(link);
  if (!ref) return { error: "modpackLink" };
  if (!planAtLeast(server.plan, MODPACK_MIN_PLAN)) return { error: "needsPlan" };
  if (!Number.isSafeInteger(size) || size <= 0) return { error: "packZipMismatch" };
  const found = await findUploadedPackFile(ref, size);
  return typeof found === "string" && found !== "curseforgeUnavailable" ? { error: found } : {};
}

/**
 * Switches the server to a CurseForge pack from a zip the owner downloaded on
 * CurseForge and uploaded, for packs whose authors allow downloads only there
 * (the image still downloads every mod it may from CurseForge itself). The
 * link says which pack it is; the zip's size must match one of its files.
 * The change itself goes on after the answer (src/lib/serverJob.ts).
 */
export async function uploadPackAction(id: string, path: string, link: string, backup = true): Promise<UploadPackState> {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  const server = await getServerFor(id, session.user.id, "owner");
  if (!server || server.edition !== "JAVA") redirect("/dashboard");
  if (!onHost(server)) return { error: "notOnHost" };
  if (!uploadPattern.test(path) || !curseforgeEnabled()) return { error: "failed" };
  const ref = parseCurseforgeLink(link);
  if (!ref) return { error: "modpackLink" };
  // Any paid plan takes any pack: whether it runs well on that much memory is the owner's call (Fiq 2026-12-21).
  if (!planAtLeast(server.plan, MODPACK_MIN_PLAN)) return { error: "needsPlan" };

  const drop = () => agent.changeFiles(server.id, { remove: path }).catch(() => {});
  try {
    const { entries } = await agent.listFiles(server.id, PACK_UPLOAD_DIR);
    const size = entries.find((e) => `${PACK_UPLOAD_DIR}/${e.name}` === path)?.size;
    if (!size) return { error: "failed" };
    const manifest = await readUploadedManifest(size, (from, to) => agent.openFile(server.id, path, { range: [from, to], signal: AbortSignal.timeout(60_000) }));
    if (!manifest) return (await drop(), { error: "packZipNoManifest" });
    const pack = await resolveUploadedPack(ref, size, manifest);
    if (typeof pack === "string") {
      if (pack !== "curseforgeUnavailable") await drop();
      return { error: pack };
    }
    // Mods whose authors forbid downloads outside CurseForge: the owner uploads those jars to the "mody" folder.
    if (pack.handMods.length) {
      await agent.changeFiles(server.id, { mkdir: PACK_HAND_MODS_DIR }).catch(() => {});
      const have = new Set((await agent.listFiles(server.id, PACK_HAND_MODS_DIR)).entries.map((e) => e.name));
      const missing = pack.handMods.filter((m) => !have.has(m.fileName));
      if (missing.length) return { error: "packNeedsHandMods", handMods: missing.slice(0, 100) };
    }
    // Kept under the pack's file ID: the agent hands it to the image on every start.
    const kept = `${PACK_UPLOAD_DIR}/${pack.fileId}.zip`;
    if (kept !== path) {
      if (entries.some((e) => `${PACK_UPLOAD_DIR}/${e.name}` === kept)) await agent.changeFiles(server.id, { remove: kept });
      await agent.changeFiles(server.id, { rename: path, to: kept });
    }
    await agent.changeFiles(server.id, { mkdir: PACK_HAND_MODS_DIR }).catch(() => {});
    const choice: PackChoice = {
      source: "curseforge-zip",
      slug: pack.slug,
      title: pack.title,
      versionId: String(pack.fileId),
      versionNumber: pack.fileName,
      gameVersion: pack.gameVersion,
      loader: pack.loader,
      ramGb: pack.ramGb,
    };
    // A newer zip of the same pack on the same Minecraft: an update that keeps the world.
    if (server.kind === "modpack" && server.modpack === pack.slug && server.version === pack.gameVersion) {
      await startPackUpdate(server, choice, backup);
    } else {
      await startTypeChange(server, { kind: "modpack", version: pack.gameVersion, pack: choice, picked: [], skipped: [] }, backup);
    }
    return { started: true };
  } catch (err) {
    console.error("uploaded pack failed", server.id, err);
    return { error: "failed" };
  }
}

export type TypeState = { started?: boolean; error?: TypeError; values?: Record<string, string> };

const typeSchema = z.object({
  type: z.enum(SERVER_TYPES),
  loader: z.enum(MOD_LOADERS).default("fabric"),
  modVersion: z.string().max(20).optional(),
  pack: z.string().optional(), // a curated pack's slug, or "custom" for packLink
  packLink: z.string().max(300).optional(), // a Modrinth or CurseForge link, or a pack from the Modrinth search
  mods: z.string().max(1200).optional(), // mods picked on a plain server's Mods page (Modrinth IDs, cf:<id>), comma-separated
  backup: z.string().optional(), // "off" to skip the backup before the change
});

/**
 * Switches a Java server to another type: Paper, a game mode, mods on a loader,
 * or a mod pack. The server starts on a new world and the old one stays in its
 * Worlds; paid plans get a backup first unless the owner skips it, and the old
 * type's mods move aside. What can be refused is checked here; the change goes
 * on after the answer (src/lib/serverJob.ts).
 */
export async function changeTypeAction(id: string, _: TypeState, form: FormData): Promise<TypeState> {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  const server = await getServerFor(id, session.user.id, "owner");
  if (!server || server.edition !== "JAVA") redirect("/dashboard");
  const values = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
  const parsed = typeSchema.safeParse(values);
  if (!parsed.success) return { error: "failed", values };
  if (!onHost(server)) return { error: "notOnHost", values };
  const { type, loader } = parsed.data;
  const kind = type === "mods" ? loader : type;

  let version = "LATEST"; // game modes follow their plugins
  let pack: PackChoice | null = null;
  if (type === "modpack") {
    if (!packNamed(parsed.data)) return { error: "modpackLink", values };
    // Any paid plan takes any pack; the form warns when the pack wants more memory (Fiq 2026-12-21).
    if (!planAtLeast(server.plan, MODPACK_MIN_PLAN)) return { error: "needsPlan", values };
    const resolved = await resolvePackChoice(parsed.data);
    if (typeof resolved === "string") return { error: resolved, values };
    pack = resolved;
    version = pack.gameVersion;
  } else if (type === "mods") {
    version = (await offeredLoaderVersions(loader)).find((v) => v === parsed.data.modVersion) ?? MOD_DEFAULT_VERSION;
  } else if (type === "vanilla") {
    version = (await offeredVersions("vanilla")).includes(server.version) ? server.version : "LATEST";
  }
  const same =
    kind === server.kind &&
    (type === "modpack"
      ? pack?.slug === server.modpack && pack?.versionId === server.modpackVersionId && packFields(pack).modpackSource === server.modpackSource
      : type !== "mods" || version === server.version);
  if (same) return { error: "same", values };

  // Mods picked before the switch; their versions are checked when the server starts, like any added mod.
  const asked = type === "mods" ? [...new Set((parsed.data.mods ?? "").split(","))].filter(isPickedMod).slice(0, PLUGINS_MAX) : [];
  // CurseForge picks get the file for the chosen version and loader now, with what they need; the ones without one are named.
  const { picked, skipped } = await pinPicked(asked, version, loader);
  await startTypeChange(server, { kind, version, pack, picked, skipped }, wantsBackup(server, parsed.data.backup));
  return { started: true, values };
}

/** Picked mods as Server.plugins entries: Modrinth IDs as they are, CurseForge ones pinned to a file (src/lib/curseforge.ts). */
async function pinPicked(asked: string[], version: string, loader: string): Promise<{ picked: string[]; skipped: string[] }> {
  const picked = asked.filter(isProjectId);
  const skipped: string[] = [];
  const have = new Set<number>();
  for (const entry of asked.filter((p) => !isProjectId(p))) {
    const modId = Number(entry.slice(3));
    if (have.has(modId)) continue;
    const pinned = await pinCurseforgeMods([modId], version, loader, have);
    if ("error" in pinned) {
      skipped.push(pinned.name ?? `CurseForge ${modId}`);
      continue;
    }
    for (const f of pinned.curseforge) {
      have.add(f.modId);
      picked.push(curseforgeEntry(f.modId, f.fileId));
    }
    picked.push(...pinned.modrinth.filter((id) => !picked.includes(id)));
  }
  return { picked: picked.slice(0, PLUGINS_MAX), skipped };
}

type OwnedServer = NonNullable<Awaited<ReturnType<typeof getServerFor>>>;

/** `picked` mods go on the new server's list; `skipped` ones had nothing for it. */
type NewType = { kind: string; version: string; pack: PackChoice | null; picked: string[]; skipped: string[] };

async function startTypeChange(server: OwnedServer, to: NewType, backup: boolean) {
  await startJob(server.id, "type", { backup: wantsBackup(server, backup), steps: ["files", "rebuild"] }, async (next) => {
    const dropped = [...(await switchType(server, to, next)), ...to.skipped];
    revalidatePath(`/dashboard/servers/${server.id}`, "layout");
    return `/dashboard/servers/${server.id}?type=changed${dropped.length ? `&dropped=${encodeURIComponent(dropped.join(", ").slice(0, 300))}` : ""}`;
  });
}

/**
 * Puts the server on its new type: the old mods moved aside, a fresh world.
 * Returns the plugins dropped for the new version.
 */
async function switchType(server: OwnedServer, { kind, version, pack, picked }: NewType, next: (step: JobStep) => void): Promise<string[]> {
  const { entries } = await agent.listFiles(server.id, ".");
  const names = entries.map((e) => e.name);
  // Mods of the old type would load into the new one (or clash with a pack's), so they move aside.
  let modsFolder: string | null = null;
  if (usesMods(server.kind) && names.includes("mods")) {
    modsFolder = freeName(names, `mods-${server.kind === "modpack" ? (server.modpack ?? "pack") : server.kind}`);
    await agent.changeFiles(server.id, { rename: "mods", to: modsFolder });
  }
  const keepPlugins = supportsPlugins(server) && supportsPlugins({ edition: "JAVA", kind });
  // Plugins kept on another version: the ones with nothing for it leave the list (src/lib/addonVersions.ts).
  const fitted = keepPlugins && version !== server.version ? await fitAddonsToVersion(server, version, kind) : null;
  const updated = await db.server.update({
    where: { id: server.id },
    data: {
      kind,
      version,
      ...packFields(pack),
      plugins: keepPlugins ? (fitted?.plugins ?? server.plugins) : picked,
      onlineMode: canRunNonPremium({ edition: "JAVA", kind, version, modpackLoader: pack?.loader }) ? server.onlineMode : true,
      // A fresh world; the old one stays in the server's files, under Worlds.
      level: nextWorldName([...names, activeLevel(server)]),
      levelSeed: randomSeed(),
      levelType: "normal",
      // "Cofnij zmianę" puts all this back (src/lib/undoChange.ts).
      undoChange: undoSnapshot(server, "type", activeLevel(server), modsFolder),
    },
  });
  next("rebuild");
  await applyToHost(updated);
  await logServerEvent(server, "type", change(kindText(server), kindText(updated)) + (fitted?.dropped.length ? ` (bez: ${fitted.dropped.join(", ")})` : ""));
  return fitted?.dropped ?? [];
}

export type PackUpdateState = { started?: boolean; error?: "upToDate" | "otherGame" | "notOnHost" | "cantUpdate" | "needsZip" | "failed"; version?: string; game?: string };

/** Puts a server on another version of its pack, keeping the world. */
async function startPackUpdate(server: OwnedServer, pack: PackChoice, backup: boolean) {
  await startJob(server.id, "pack", { backup: wantsBackup(server, backup), steps: ["rebuild"] }, async () => {
    const updated = await db.server.update({
      where: { id: server.id },
      data: { ...packFields(pack), undoChange: undoSnapshot(server, "type", activeLevel(server)) },
    });
    await applyToHost(updated);
    await logServerEvent(server, "type", change(`${server.modpackTitle ?? server.modpack} ${server.modpackVersion ?? ""}`, `${pack.title} ${pack.versionNumber}`));
    revalidatePath(`/dashboard/servers/${server.id}`, "layout");
    return `/dashboard/servers/${server.id}?type=changed`;
  });
}

/**
 * Moves a mod pack server to the pack's newest version and keeps everything
 * else: the world, plugins and mods the owner added (the image swaps only the
 * pack's own files). A version for another Minecraft is refused here: its
 * world would need the full "Zmień modpack". Paid plans get a backup first unless
 * the owner skips it, and "Cofnij zmianę" goes back to the previous version.
 */
export async function updatePackAction(id: string, _: PackUpdateState, form: FormData): Promise<PackUpdateState> {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  const server = await getServerFor(id, session.user.id, "owner");
  if (!server || server.kind !== "modpack" || !server.modpack) return { error: "cantUpdate" };
  if (!onHost(server)) return { error: "notOnHost" };
  const newest = server.modpackSource?.startsWith("curseforge") ? { pack: `curseforge:${server.modpack}` } : { packLink: server.modpack };
  const pack = await resolvePackChoice(newest);
  // A pack from an uploaded zip is linked to CurseForge by its slug: when the newest version can be
  // downloaded the server switches to that, otherwise the owner uploads the newer zip below.
  if (typeof pack === "string") return server.modpackSource === "curseforge-zip" && pack === "modpackBlocked" ? { error: "needsZip", version: server.modpackVersion ?? undefined } : { error: "failed" };
  if (pack.versionId === server.modpackVersionId) return { error: "upToDate", version: server.modpackVersion ?? undefined };
  if (pack.gameVersion !== server.version) return { error: "otherGame", version: pack.versionNumber, game: pack.gameVersion };
  await startPackUpdate(server, pack, form.get("backup") !== "off");
  return { started: true };
}
