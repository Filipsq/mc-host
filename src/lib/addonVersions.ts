import "server-only";
import type { Server } from "@prisma/client";
import * as agent from "./agent";
import { repinCurseforgeMods } from "./curseforge";
import { canChangeFiles } from "./files";
import { isModLoader, type ModLoader } from "./modpacks";
import { PAPER_INSTALL_LOADERS, gameReleases, getPluginInfos, newestGameRelease, projectsWithoutBuild } from "./modrinth";
import { addonType, isProjectId, sitePlugin, sitePluginFile } from "./plugins";
import { LOADER_VERSIONS, isPreYearVersion, versionsFor } from "./settings";
import { apiTooNew, downloadSitePlugin, getSitePluginInfos, pluginApiVersion } from "./sitePlugins";

// Plugins and mods follow the server's Minecraft version. The image installs
// Modrinth's for the version it starts on (and skips one with no build for it);
// jars the panel put in the plugins folder itself (Hangar, SpigotMC) stay as
// they were downloaded, so a version change downloads them again. A version
// change takes off the list what has nothing for the new version, so the owner
// sees it's gone instead of wondering why it doesn't work. Only the jar goes:
// its settings folder stays, and comes back into use if it's added again.

const RELEASE = /^\d+\.\d+(\.\d+)?$/;

function compareVersions(a: string, b: string) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

/** Every Minecraft version Paper has builds for, oldest first (kept for an hour); undefined if it doesn't answer. */
async function paperVersions(): Promise<string[] | undefined> {
  try {
    const res = await fetch(`${process.env.PAPER_API_URL ?? "https://fill.papermc.io"}/v3/projects/paper`, {
      headers: { Accept: "application/json", "User-Agent": "Filipsq/mc-host (mchosting.pl)" },
      signal: AbortSignal.timeout(10_000),
      next: { revalidate: 3600 },
    });
    if (!res.ok) throw new Error(`Paper answered ${res.status}`);
    // Versions grouped by family: { versions: { "26.1": ["26.1.2", "26.1"], "1.21": [...] } }.
    const { versions } = (await res.json()) as { versions?: unknown };
    const all = (Array.isArray(versions) ? versions : Object.values(versions ?? {}).flat()).filter(
      (v): v is string => typeof v === "string" && RELEASE.test(v),
    );
    return all.sort(compareVersions);
  } catch (err) {
    console.error("paper version list failed", err);
    return undefined;
  }
}

/** The newest Minecraft version Paper has builds for; undefined if it doesn't answer. */
async function newestPaperVersion(): Promise<string | undefined> {
  return (await paperVersions())?.at(-1);
}

/**
 * The year-based versions (26.1 onwards) older than the newest one, newest
 * first, each family by its last fix: ["26.2.1", "26.1.2"]. "Najnowsza" covers
 * the newest family. Taken from Paper's list, so only versions Paper runs show
 * up; empty when Paper doesn't answer within 3 seconds.
 */
export async function olderYearVersions(): Promise<string[]> {
  return (await yearVersions("paper", paperVersions)).slice(1);
}

/**
 * The year-based versions (26.1 onwards) a source has, newest first, each
 * family by its last fix: ["26.3", "26.2", "26.1.2"]. Kept for an hour (a
 * miss for 10 minutes); empty when the source doesn't answer within 3 seconds.
 */
async function yearVersions(key: string, load: () => Promise<string[] | undefined>): Promise<string[]> {
  const known = yearCache.get(key);
  if (known && known.until > Date.now()) return known.versions;
  const all = await Promise.race([load(), new Promise<undefined>((resolve) => setTimeout(resolve, 3000))]);
  const newest = new Map<string, string>(); // family ("26.2") -> its last fix
  for (const v of [...(all ?? [])].filter((v) => RELEASE.test(v) && !isPreYearVersion(v)).sort(compareVersions))
    newest.set(v.split(".").slice(0, 2).join("."), v);
  const versions = [...newest.keys()].sort(compareVersions).reverse().map((f) => newest.get(f)!);
  yearCache.set(key, { versions, until: Date.now() + (all ? 3_600_000 : 600_000) });
  return versions;
}
const yearCache = new Map<string, { versions: string[]; until: number }>();

/** A JSON answer from a loader's own site (kept for an hour); undefined when it fails. */
async function loaderJson<T>(url: string): Promise<T | undefined> {
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "Filipsq/mc-host (mchosting.pl)" },
      signal: AbortSignal.timeout(10_000),
      next: { revalidate: 3600 },
    });
    if (!res.ok) throw new Error(`${url} answered ${res.status}`);
    return (await res.json()) as T;
  } catch (err) {
    console.error("loader version list failed", err);
    return undefined;
  }
}

/** NeoForge "26.1.0.5-beta" is for Minecraft 26.1 and "26.1.2.3" for 26.1.2; the older "21.1.77" style (1.21.1) is left out. */
export function neoforgeGameVersion(v: string): string | undefined {
  const m = /^(\d+)\.(\d+)\.(\d+)\.\d+/.exec(v);
  if (!m || Number(m[1]) < 26) return undefined;
  return m[3] === "0" ? `${m[1]}.${m[2]}` : `${m[1]}.${m[2]}.${m[3]}`;
}

/** Minecraft versions each loader has builds for, from its own list (Fabric runs every release, so Modrinth's list of releases). */
const LOADER_SOURCES: Record<ModLoader, () => Promise<string[] | undefined>> = {
  fabric: gameReleases,
  forge: async () => {
    // { promos: { "1.21.1-latest": "52.0.40", "26.1-recommended": ... } }
    const data = await loaderJson<{ promos?: Record<string, string> }>(
      "https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json",
    );
    return data?.promos && Object.keys(data.promos).map((k) => k.replace(/-(latest|recommended)$/, ""));
  },
  neoforge: async () => {
    const data = await loaderJson<{ versions?: string[] }>(
      "https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge",
    );
    return data?.versions?.map(neoforgeGameVersion).filter((v) => v !== undefined);
  },
};

/**
 * Versions a mod loader server may pick: the fixed list, with the 26.x
 * versions the loader really has builds for on top (Fabric's newest one is
 * "Najnowsza" already, so it comes after that).
 */
export async function offeredLoaderVersions(loader: ModLoader): Promise<string[]> {
  const base = LOADER_VERSIONS[loader];
  const year = await yearVersions(loader, LOADER_SOURCES[loader]);
  const latest = base.includes("LATEST");
  const extra = (latest ? year.slice(1) : year).filter((v) => !base.includes(v));
  const at = latest ? base.indexOf("LATEST") + 1 : 0;
  return [...base.slice(0, at), ...extra, ...base.slice(at)];
}

/** offeredLoaderVersions for every loader, for forms that let the owner switch loader. */
export async function allLoaderVersions(): Promise<Record<ModLoader, string[]>> {
  const [fabric, forge, neoforge] = await Promise.all([
    offeredLoaderVersions("fabric"),
    offeredLoaderVersions("forge"),
    offeredLoaderVersions("neoforge"),
  ]);
  return { fabric, forge, neoforge };
}
/**
 * The versions a new world can start on: the version that first saves a world
 * decides which can open it (26.x worlds never go back to 1.x), so it's picked
 * with the world. Mod loaders change version in Settings, where their mods follow.
 */
export const newWorldVersions = async (s: Pick<Server, "edition" | "kind">) =>
  s.edition === "JAVA" && !isModLoader(s.kind) ? offeredVersions(s.kind) : [];

/**
 * Versions the owner may pick for a server of this kind: versionsFor, with the
 * older 26.x versions after "Najnowsza" wherever Najnowsza is offered.
 */
export async function offeredVersions(kind: string): Promise<string[]> {
  if (isModLoader(kind)) return offeredLoaderVersions(kind);
  const base = versionsFor(kind);
  if (!base.includes("LATEST")) return base;
  const older = (await olderYearVersions()).filter((v) => !base.includes(v));
  const at = base.indexOf("LATEST") + 1;
  return [...base.slice(0, at), ...older, ...base.slice(at)];
}

/**
 * The Minecraft versions a server on `version` may be running, for checking
 * its plugins and mods: the version itself, or for "Najnowsza" (LATEST) the
 * newest Paper and the newest release (Paper can be a step behind for a few
 * days). Null when the server's kind picks its version itself (the island game
 * modes and mod packs), or nobody answers.
 */
export async function versionsToCheck(kind: string, version: string): Promise<string[] | null> {
  if (versionsFor(kind).length === 0) return null;
  if (version !== "LATEST") return [version];
  const [paper, release] = await Promise.all([isModLoader(kind) ? undefined : newestPaperVersion(), newestGameRelease()]);
  const found = [...new Set([paper, release].filter((v) => v !== undefined))];
  return found.length ? found : null;
}

/**
 * The number behind "Najnowsza" for a server of `kind`, for showing it in the
 * panel ("Najnowsza (26.1.2)"): the newest Paper for Paper servers, the newest
 * release for mod loaders. Undefined when it can't be told.
 */
export async function latestVersionNumber(kind: string): Promise<string | undefined> {
  const key = isModLoader(kind) ? "mods" : versionsFor(kind).length ? "paper" : "";
  if (!key) return undefined;
  const known = latestCache.get(key);
  if (known && known.until > Date.now()) return known.number;
  // A label only: it never holds a page up for long, and a miss isn't asked again for 10 minutes.
  const number = await Promise.race([
    versionsToCheck(kind, "LATEST").then((v) => v?.[0]),
    new Promise<undefined>((resolve) => setTimeout(resolve, 3000)),
  ]);
  latestCache.set(key, { number, until: Date.now() + (number ? 3_600_000 : 600_000) });
  return number;
}
const latestCache = new Map<string, { number: string | undefined; until: number }>();

/** The one version to download a jar for: what the server runs (for LATEST, the newest Paper, which it starts on). */
export const downloadVersion = (versions: string[]) => versions[0];

/**
 * The version a ready game starts on when its plugins have no build for the
 * newest Minecraft yet: the newest one they all run on, so LifeSteal never
 * starts without LifeStealZ. Null when "Najnowsza" is fine, or nobody answers.
 */
export async function readyGameVersion(kind: string, plugins: string[]): Promise<string | null> {
  const newest = plugins.length ? await versionsToCheck(kind, "LATEST") : null;
  if (!newest) return null;
  const fits = async (v: string) => (await projectsWithoutBuild(plugins, PAPER_INSTALL_LOADERS, [v])).length === 0;
  if (await fits(downloadVersion(newest))) return null;
  for (const v of await offeredVersions(kind)) if (v !== "LATEST" && (await fits(v))) return v;
  return null;
}

type Fitted = { plugins: string[]; dropped: string[] };

/**
 * The server's plugins or mods once it moves to Minecraft `to`: Modrinth ones
 * with no build for it leave the list, CurseForge mods are pinned again, and
 * Hangar and SpigotMC jars are downloaded again for it (or taken out when
 * there's none that loads on it). `dropped` names what left. Null if
 * CurseForge can't be reached, so nothing is lost then. Changes the server's
 * files, so call it right before saving the new version.
 */
export async function fitAddonsToVersion(server: Server, to: string, kind = server.kind): Promise<Fitted | null> {
  const type = addonType({ edition: server.edition, kind });
  if (type !== "plugin" && type !== "mod") return { plugins: server.plugins, dropped: [] };
  let plugins = server.plugins;
  const dropped: string[] = [];
  if (type === "mod") {
    const repinned = await repinCurseforgeMods(plugins, to, kind);
    if (!repinned) return null;
    ({ plugins } = repinned);
    dropped.push(...repinned.dropped);
  }
  const versions = await versionsToCheck(kind, to);
  if (!versions) return { plugins, dropped };

  const loaders = type === "plugin" ? PAPER_INSTALL_LOADERS : [kind];
  const without = await projectsWithoutBuild(plugins.filter(isProjectId), loaders, versions);
  if (without.length) {
    const infos = await getPluginInfos(without);
    dropped.push(...without.map((id) => infos.get(id)?.title ?? id));
    plugins = plugins.filter((p) => !without.includes(p));
  }

  const sites = plugins.filter((p) => sitePlugin(p));
  if (type === "plugin" && sites.length && canChangeFiles(server) && ["RUNNING", "STOPPED", "SLEEPING"].includes(server.status)) {
    const mc = downloadVersion(versions);
    const infos = await getSitePluginInfos(sites);
    const gone: string[] = [];
    for (const entry of sites) {
      const kept = await refitSitePlugin(server.id, entry, mc);
      if (!kept) {
        gone.push(entry);
        dropped.push(infos.get(entry)?.title ?? entry);
      }
    }
    plugins = plugins.filter((p) => !gone.includes(p));
  }
  if (dropped.length) console.log("plugins without a build for the new version", server.id, to, dropped);
  return { plugins, dropped };
}

/**
 * Puts the Hangar or SpigotMC plugin's jar for Minecraft `mc` in the plugins
 * folder. False when it has none that loads there (its jar is then deleted);
 * true when it's kept, also when the site doesn't answer (the jar stays as it was).
 */
async function refitSitePlugin(id: string, entry: string, mc: string): Promise<boolean> {
  const file = sitePluginFile(entry)!;
  // Hangar picks the build for that version; SpigotMC only has its newest one.
  const got = await downloadSitePlugin(entry, mc);
  if ("error" in got) {
    if (got.error !== "siteNoVersion") return true;
    await removeJar(id, file);
    return false;
  }
  const api = pluginApiVersion(got.jar);
  if (!api || !apiTooNew(api, mc)) {
    try {
      await agent.writeFile(id, file, got.jar, got.jar.byteLength);
    } catch (err) {
      console.error("site plugin update failed", id, entry, err);
    }
    return true;
  }
  // The newest SpigotMC build is made for a newer Minecraft: the jar there may still be one that loads.
  const current = await readJar(id, file);
  if (current) {
    const old = pluginApiVersion(current);
    if (!old || !apiTooNew(old, mc)) return true;
  }
  await removeJar(id, file);
  return false;
}

const JAR_MAX = 50 << 20;

async function readJar(id: string, file: string): Promise<Uint8Array | null> {
  try {
    const res = await agent.openFile(id, file, { max: JAR_MAX });
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  }
}

async function removeJar(id: string, file: string) {
  await agent.changeFiles(id, { remove: file }).catch((err) => {
    if (!(err instanceof agent.AgentError && err.status === 404)) console.error("site plugin removal failed", id, file, err);
  });
}
