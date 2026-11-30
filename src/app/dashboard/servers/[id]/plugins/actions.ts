"use server";

import { logServerEvent } from "@/lib/serverEvents";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { Server } from "@prisma/client";
import { getSession } from "@/lib/session";
import { db } from "@/lib/db";
import * as agent from "@/lib/agent";
import { agentSpec } from "@/lib/servers";
import { getServerFor } from "@/lib/access";
import { PAPER_INSTALL_LOADERS, addonBuilds, modCheck, addonLoaders, type MissingLib, getAddon, getPluginInfos, projectsWithoutBuild } from "@/lib/modrinth";
import { downloadVersion, versionsToCheck } from "@/lib/addonVersions";
import { curseforgeModId, pinCurseforgeMods } from "@/lib/curseforge";
import { apiTooNew, downloadSitePlugin, pluginApiVersion, sitePluginFromLink } from "@/lib/sitePlugins";
import { canChangeFiles } from "@/lib/files";
import { isModLoader } from "@/lib/modpacks";
import {
  GAME_MODE_PLUGINS,
  PLUGINS_MAX,
  PLUGIN_SETS,
  addonType,
  curseforgeEntry,
  curseforgeMod,
  isProjectId,
  parsePins,
  pinEntry,
  pluginIds,
  setFits,
  sitePlugin,
  sitePluginFile,
} from "@/lib/plugins";
import { POPULAR_TMOD_MODS, parseWorkshopInput } from "@/lib/terraria";
import { resolveWorkshopItem } from "@/lib/steam";
import type { Messages } from "@/i18n/messages";

export type PluginResult = {
  error?: keyof Messages["plugins"]["errors"];
  name?: string;
  version?: string;
  pending?: boolean;
  /** Not added yet: these mods (the one added or a library it needs) have only alpha builds; the owner is asked first. */
  alpha?: string[];
  /** Not added yet: a library this mod needs has no build for the server's Minecraft, so it would stop the start. */
  missingLibs?: MissingLib[];
};

/** Of these Modrinth projects, the ones with no build for the Minecraft the server runs (none when that isn't known). */
async function withoutBuild(server: Server & { type: string }, ids: string[]) {
  const versions = await versionsToCheck(server.kind, server.version);
  if (!versions) return { missing: [] as string[], version: "" };
  const loaders = server.type === "plugin" ? PAPER_INSTALL_LOADERS : [server.kind];
  return { missing: await projectsWithoutBuild(ids, loaders, versions), version: downloadVersion(versions) };
}

/** The server, if the user may change its plugins (Paper) or mods (a mod loader). */
async function addonServer(id: string) {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  const server = await getServerFor(id, session.user.id, "plugins");
  const type = server && addonType(server);
  return server && type ? { ...server, type } : null;
}

/**
 * Adds a Modrinth plugin or mod (by project ID, as search results give it), or a popular tModLoader mod, to the server.
 * A mod that needs a library with no build for the server's Minecraft comes back with `missingLibs` unless `anyway`
 * (the owner chose to try it in the window). A mod that needs alpha builds comes back with `alpha` unless
 * `allowAlpha` (the owner said yes in the window), which turns alpha mods on for this server.
 */
export async function addPluginAction(id: string, projectId: string, allowAlpha = false, anyway = false): Promise<PluginResult> {
  const server = await addonServer(id);
  if (server?.type === "workshop") {
    // One of the popular mods, with the mods it needs.
    const mod = POPULAR_TMOD_MODS.find((m) => m.id === projectId);
    return mod ? addWorkshopMods(server, [mod.id, ...mod.with]) : { error: "failed" };
  }
  // A CurseForge search result: "cf:<project ID>".
  const cf = projectId.match(/^cf:(\d{1,10})$/);
  if (server && cf) return addCurseforgeMod(server, Number(cf[1]));
  // A Hangar or SpigotMC search result.
  if (server && sitePlugin(projectId)) return addSitePlugin(server, projectId);
  if (!server || !isProjectId(projectId)) return { error: "failed" };
  if (server.plugins.includes(projectId)) return {};
  if (server.plugins.length >= PLUGINS_MAX) return { error: "tooMany" };
  const plugin = await getAddon(projectId, server.type, server.kind);
  if (typeof plugin === "string") return { error: plugin };
  // The game mode's own plugins are always there.
  if ((GAME_MODE_PLUGINS[server.kind] ?? []).some((p) => p.slug === plugin.slug)) return {};
  // The image would skip it on this version, and the owner would wonder why it doesn't work.
  const { missing, version } = await withoutBuild(server, [plugin.id]);
  if (missing.length) return { error: "noVersion", name: plugin.title, version };
  // Nearly every Fabric mod runs on Fabric API, but some (JEI) don't list it on
  // Modrinth, so the image wouldn't add it and the server wouldn't start.
  const fabricApi = server.kind === "fabric" && plugin.id !== FABRIC_API && !server.plugins.includes(FABRIC_API) ? [FABRIC_API] : [];
  if (server.plugins.length + 1 + fabricApi.length > PLUGINS_MAX) return { error: "tooMany" };
  // The image takes betas or better on a mod server: a mod (or a library it needs) with only
  // alphas would stop the start, so the owner chooses first whether to allow alphas.
  // A library it needs with no build for this Minecraft would stop every start, so the owner hears
  // it first (Crystalsmp, 2026-11-30).
  if (server.type === "mod" && isModLoader(server.kind)) {
    const versions = await versionsToCheck(server.kind, server.version);
    const check = versions ? await modCheck(plugin.id, server.kind, versions) : { alpha: [], missing: [] };
    if (check.missing.length && !anyway) return { missingLibs: check.missing, name: plugin.title };
    const alpha = server.alphaMods ? [] : check.alpha;
    if (alpha.length && !allowAlpha) return { alpha, name: plugin.title };
    if (alpha.length) {
      await db.server.update({ where: { id: server.id }, data: { alphaMods: true } });
      await logServerEvent(server, "settings", `mody alpha wł. (dla: ${alpha.join(", ").slice(0, 80)})`);
      server.alphaMods = true;
    }
  }
  return savePlugins(server, [...server.plugins, plugin.id, ...fabricApi]);
}

const FABRIC_API = "P7dR8mSH"; // on Modrinth

/** Adds a mod from a pasted CurseForge link, slug or project ID. */
export async function addCurseforgeLinkAction(id: string, input: string): Promise<PluginResult> {
  const server = await addonServer(id);
  if (server?.type !== "mod") return { error: "failed" };
  let modId;
  try {
    modId = await curseforgeModId(input.slice(0, 300));
  } catch (err) {
    console.error("curseforge lookup failed", input, err);
    return { error: "curseforgeUnavailable" };
  }
  return modId ? addCurseforgeMod(server, modId) : { error: "cfLink" };
}

/** Adds a plugin from a pasted Hangar or SpigotMC link. */
export async function addSiteLinkAction(id: string, input: string): Promise<PluginResult> {
  const server = await addonServer(id);
  if (server?.type !== "plugin") return { error: "failed" };
  const entry = sitePluginFromLink(input.slice(0, 300));
  return entry ? addSitePlugin(server, entry) : { error: "siteLink" };
}

/**
 * Downloads a Hangar or SpigotMC plugin's jar into the server's plugins
 * folder (the image only installs Modrinth's), for the server's Minecraft
 * version when it has one, and lists it so the owner can remove it.
 */
async function addSitePlugin(server: Server & { type: string }, entry: string): Promise<PluginResult> {
  const file = sitePluginFile(entry);
  if (server.type !== "plugin" || !file) return { error: "failed" };
  if (server.plugins.includes(entry)) return {};
  if (server.plugins.length >= PLUGINS_MAX) return { error: "tooMany" };
  // The files are on a game machine only while the server is paid for and set up.
  if (!["RUNNING", "STOPPED", "SLEEPING"].includes(server.status) || !canChangeFiles(server)) return { error: "siteNotOnHost" };
  // The version the server runs ("Najnowsza" too); island game modes pick theirs, so the newest build goes there.
  const versions = await versionsToCheck(server.kind, server.version);
  const mc = versions ? downloadVersion(versions) : undefined;
  const got = await downloadSitePlugin(entry, mc);
  if ("error" in got) return { error: got.error, name: got.name };
  // SpigotMC only has the newest build, which may be made for a newer Minecraft: Paper wouldn't load it.
  const api = pluginApiVersion(got.jar);
  if (mc && api && apiTooNew(api, mc)) return { error: "pluginTooNew", name: got.title, version: api };
  try {
    await agent.writeFile(server.id, file, got.jar, got.jar.byteLength);
  } catch (err) {
    console.error("site plugin upload failed", server.id, entry, err);
    return { error: err instanceof agent.AgentError && err.status === 507 ? "siteNoSpace" : "failed" };
  }
  return savePlugins(server, [...server.plugins, entry]);
}

/**
 * Adds a CurseForge mod, pinned to its file for the server's version and
 * loader, with the mods it needs (Fabric API from Modrinth, like Modrinth's mods get it).
 */
async function addCurseforgeMod(server: Server & { type: string }, modId: number): Promise<PluginResult> {
  if (server.type !== "mod") return { error: "failed" };
  // A file is picked for one Minecraft version; "newest" would change under it.
  if (server.version === "LATEST") return { error: "cfNeedsVersion" };
  const have = new Set(server.plugins.map((p) => curseforgeMod(p)?.modId).filter((m) => m !== undefined));
  if (have.has(modId)) return {};
  const pinned = await pinCurseforgeMods([modId], server.version, server.kind, have);
  if ("error" in pinned) return { error: pinned.error, name: pinned.name };
  const added = [
    ...pinned.curseforge.map((f) => curseforgeEntry(f.modId, f.fileId)),
    ...pinned.modrinth.filter((m) => !server.plugins.includes(m)),
  ];
  if (added.length === 0) return {};
  if (server.plugins.length + added.length > PLUGINS_MAX) return { error: "tooMany" };
  return savePlugins(server, [...server.plugins, ...added]);
}

/**
 * Adds a tModLoader mod from a pasted Steam Workshop link or ID, with the mods
 * it needs; a collection's link adds all its mods.
 */
export async function addWorkshopModAction(id: string, input: string): Promise<PluginResult> {
  const server = await addonServer(id);
  if (server?.type !== "workshop") return { error: "failed" };
  const workshopId = parseWorkshopInput(input.slice(0, 300));
  if (!workshopId) return { error: "workshopLink" };
  let mods;
  try {
    mods = await resolveWorkshopItem(workshopId);
  } catch (err) {
    console.error("Steam Workshop lookup failed", workshopId, err);
    return { error: "steamUnavailable" };
  }
  if (!mods || mods.length === 0) return { error: "pluginNotFound" };
  return addWorkshopMods(server, mods.map((m) => m.id));
}

async function addWorkshopMods(server: Server, ids: string[]): Promise<PluginResult> {
  const missing = [...new Set(ids)].filter((m) => !server.plugins.includes(m));
  if (missing.length === 0) return {};
  if (server.plugins.length + missing.length > PLUGINS_MAX) return { error: "tooMany" };
  return savePlugins(server, [...server.plugins, ...missing]);
}

/** Adds the plugins of a ready set that the server doesn't have yet. */
export async function addPluginSetAction(id: string, setId: string): Promise<PluginResult> {
  const server = await addonServer(id);
  const set = PLUGIN_SETS.find((s) => s.id === setId);
  if (!server || server.type !== "plugin" || !set || !setFits(set, server.kind)) return { error: "failed" };
  const absent = pluginIds(set.plugins).filter((p) => !server.plugins.includes(p));
  if (absent.length === 0) return {};
  // Only the ones made for the server's version.
  const { missing: noBuild, version } = await withoutBuild(server, absent);
  const missing = absent.filter((p) => !noBuild.includes(p));
  if (missing.length === 0) return { error: "setNoVersion", version };
  if (server.plugins.length + missing.length > PLUGINS_MAX) return { error: "tooMany" };
  return savePlugins(server, [...server.plugins, ...missing]);
}

export async function removePluginAction(id: string, projectId: string): Promise<PluginResult> {
  const server = await addonServer(id);
  if (!server) return { error: "failed" };
  // A Hangar or SpigotMC plugin is a file the panel put there; it goes with it.
  const file = sitePluginFile(projectId);
  if (file && server.plugins.includes(projectId) && ["RUNNING", "STOPPED", "SLEEPING"].includes(server.status)) {
    try {
      await agent.changeFiles(server.id, { remove: file });
    } catch (err) {
      // Already deleted in Files is fine.
      if (!(err instanceof agent.AgentError && err.status === 404)) {
        console.error("site plugin removal failed", server.id, projectId, err);
        return { error: "failed" };
      }
    }
  }
  return savePlugins(
    server,
    server.plugins.filter((p) => p !== projectId),
    parsePins(server.pluginVersions).filter((p) => p.project !== projectId).map(pinEntry),
  );
}

/**
 * Picks the build of a Modrinth plugin or mod the server installs on its
 * version; an empty `build` goes back to the newest one. Only builds made for
 * the version the server runs are taken.
 */
export async function setPluginVersionAction(id: string, projectId: string, build: string): Promise<PluginResult> {
  const server = await addonServer(id);
  if (!server || (server.type !== "plugin" && server.type !== "mod") || !server.plugins.includes(projectId) || !isProjectId(projectId)) {
    return { error: "failed" };
  }
  const others = parsePins(server.pluginVersions).filter((p) => p.project !== projectId);
  if (build === "") return savePlugins(server, server.plugins, others.map(pinEntry));
  if (!isProjectId(build)) return { error: "failed" };
  const versions = await versionsToCheck(server.kind, server.version);
  if (!versions) return { error: "failed" };
  const builds = await addonBuilds(projectId, addonLoaders(server.type, server.kind), [downloadVersion(versions)]);
  if (!builds) return { error: "modrinthUnavailable" };
  if (!builds.some((b) => b.id === build)) return { error: "failed" };
  return savePlugins(server, server.plugins, [...others, { project: projectId, build, mc: server.version }].map(pinEntry));
}

/** Rebuilds the server with its plugin list now; a running server restarts. */
export async function applyPluginsAction(id: string): Promise<PluginResult> {
  const server = await addonServer(id);
  if (!server) return { error: "failed" };
  try {
    await agent.recreateServer(agentSpec(server), { keepStopped: true });
  } catch (err) {
    console.error("apply plugins failed", server.id, err);
    return { error: "applyFailed", pending: true };
  }
  await db.server.update({ where: { id: server.id }, data: { pluginsPending: false } });
  revalidatePath(`/dashboard/servers/${id}`, "layout");
  return {};
}

/** Puts added and removed plugins or mods, by name where Modrinth knows it, on the server's history. */
async function logPluginChange(server: Server, plugins: string[]) {
  const added = plugins.filter((p) => !server.plugins.includes(p));
  const removed = server.plugins.filter((p) => !plugins.includes(p));
  if (!added.length && !removed.length) return;
  const names = await getPluginInfos([...added, ...removed].filter(isProjectId)).catch(() => new Map<string, { title: string }>());
  const label = (ids: string[]) => ids.map((p) => names.get(p)?.title ?? p).join(", ");
  if (added.length) await logServerEvent(server, "pluginAdd", label(added));
  if (removed.length) await logServerEvent(server, "pluginRemove", label(removed));
}

/**
 * Saves the list. A server that's off gets it right away (its next start
 * installs them); a running one keeps playing until its owner restarts it.
 */
async function savePlugins(server: Server, plugins: string[], pluginVersions?: string[]): Promise<PluginResult> {
  const updated = await db.server.update({ where: { id: server.id }, data: { plugins, ...(pluginVersions && { pluginVersions }) } });
  await logPluginChange(server, plugins);
  revalidatePath(`/dashboard/servers/${server.id}`, "layout");
  // Not on the game host (unpaid): the list is used when it's created again.
  if (!["RUNNING", "STOPPED", "SLEEPING"].includes(server.status)) return {};
  let running = true;
  try {
    const state = await agent.getServerState(server.id);
    running = state.state === "running" || state.state === "restarting";
    if (!running) await agent.recreateServer(agentSpec(updated), { keepStopped: true });
    // Running: its next start, even a player waking it from sleep, gets the new
    // list (a removed plugin used to come back when a sleeping server woke up).
    else await agent.setNextStart(agentSpec(updated));
  } catch (err) {
    console.error("apply plugins failed", server.id, err);
  }
  await db.server.update({ where: { id: server.id }, data: { pluginsPending: running } });
  return { pending: running };
}
