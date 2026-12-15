import "server-only";
import type { AddonType } from "./plugins";

// Looks up mod packs and plugins on Modrinth (https://docs.modrinth.com/api/).
// A mod pack server is pinned to one exact pack version that players can
// install too; plugins are found here and installed by the server's image.

const API = () => process.env.MODRINTH_API_URL ?? "https://api.modrinth.com";
// Modrinth asks API users to identify themselves.
export const USER_AGENT = "Filipsq/mc-host (mchosting.pl)";

export type ResolvedPack = {
  slug: string;
  title: string;
  versionId: string;
  versionNumber: string;
  gameVersion: string;
  loader: string;
};
export type ResolveError = "modpackNotFound" | "modpackNotForServers" | "modrinthUnavailable";

type Project = { id: string; slug: string; title: string; project_type: string; server_side: string };
type Version = {
  id: string;
  version_number: string;
  version_type: string;
  game_versions: string[];
  loaders: string[];
  date_published: string;
};

const LOADERS = ["fabric", "forge", "neoforge", "quilt"];
const RELEASE = /^\d+\.\d+(\.\d+)?$/;

/** `revalidate` keeps the answer for that many seconds (for things that rarely change, like images). */
async function get<T>(path: string, revalidate?: number): Promise<T | null> {
  const res = await fetch(API() + path, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
    ...(revalidate ? { next: { revalidate } } : { cache: "no-store" }),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Modrinth answered ${res.status} for ${path}`);
  return res.json() as Promise<T>;
}

// "1.21.1" > "1.20.6", "26.1" > "1.21.11"
function compareVersions(a: string, b: string) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

/** The pack's newest release (or the version in the link), with its Minecraft version and loader. */
export async function resolveModpack(ref: { slug: string; version?: string }): Promise<ResolvedPack | ResolveError> {
  try {
    const project = await get<Project>(`/v2/project/${encodeURIComponent(ref.slug)}`);
    if (!project || project.project_type !== "modpack") return "modpackNotFound";
    if (project.server_side === "unsupported") return "modpackNotForServers";

    let versions: Version[];
    if (ref.version) {
      const one = await get<Version>(`/v2/project/${project.id}/version/${encodeURIComponent(ref.version)}`);
      if (!one) return "modpackNotFound";
      versions = [one];
    } else {
      versions = ((await get<Version[]>(`/v2/project/${project.id}/version`)) ?? []).sort((a, b) =>
        b.date_published.localeCompare(a.date_published),
      );
    }
    const version = versions.find((v) => v.version_type === "release") ?? versions[0];
    if (!version) return "modpackNotFound";
    const gameVersion = version.game_versions.filter((g) => RELEASE.test(g)).sort(compareVersions).at(-1);
    const loader = version.loaders.find((l) => LOADERS.includes(l));
    if (!gameVersion || !loader) return "modpackNotForServers";
    return {
      // The agent only takes plain slugs; the project ID works wherever a slug does.
      slug: /^[A-Za-z0-9_-]{2,64}$/.test(project.slug) ? project.slug : project.id,
      title: project.title.slice(0, 80),
      versionId: version.id,
      versionNumber: version.version_number.slice(0, 64),
      gameVersion,
      loader,
    };
  } catch (err) {
    console.error("modrinth lookup failed", ref, err);
    return "modrinthUnavailable";
  }
}

/** A plugin or mod. `forPlayers`: a mod players need in their game too. */
export type PluginInfo = {
  id: string;
  slug: string;
  title: string;
  description: string;
  icon?: string;
  forPlayers?: boolean;
  /** Minecraft versions it has builds for (any loader), when Modrinth said. */
  gameVersions?: string[];
};
export type PluginHit = PluginInfo & { downloads: number; newestVersion?: string };

type SearchHit = {
  project_id: string;
  slug: string;
  title: string;
  description: string;
  downloads: number;
  icon_url?: string | null;
  versions: string[];
  client_side?: string;
};
type PluginProject = Project & { description: string; icon_url?: string | null; loaders: string[]; client_side?: string; game_versions?: string[] };

// What Paper runs: plugins for it and the servers it's built on.
const PLUGIN_LOADERS = ["paper", "spigot", "bukkit", "purpur", "folia"];

/** The path of a project's icon or gallery image on Modrinth's CDN, if the URL is one (raster images only). */
export function iconPath(url: string) {
  const m = url.match(/^https:\/\/cdn\.modrinth\.com(\/data\/[A-Za-z0-9]{8}\/(?:images\/)?[A-Za-z0-9_-]+\.(?:png|webp|jpe?g|gif))$/);
  return m?.[1] ?? null;
}

/** A Modrinth image as our server passes it on, so browsers don't fetch from Modrinth themselves. */
const proxied = (url?: string | null) => (url && iconPath(url) ? `/api/plugin-icon?src=${encodeURIComponent(url)}` : undefined);

const info = (
  p: { slug: string; title: string; description: string; icon_url?: string | null; client_side?: string },
  id: string,
): PluginInfo => ({
  id,
  slug: p.slug,
  title: p.title.slice(0, 80),
  description: p.description.slice(0, 200),
  icon: proxied(p.icon_url),
  forPlayers: p.client_side === "required",
});

const newest = (versions: string[]) => versions.filter((g) => RELEASE.test(g)).sort(compareVersions).at(-1);

/** Modrinth categories offered as one-tap chips over the search, most asked first. */
export const ADDON_CATEGORIES = {
  plugin: ["management", "economy", "game-mechanics", "minigame", "social", "utility", "worldgen", "adventure", "mobs", "transportation", "optimization"],
  mod: ["technology", "magic", "adventure", "storage", "decoration", "food", "mobs", "equipment", "worldgen", "transportation", "utility", "optimization"],
} as const;
export type AddonCategory = (typeof ADDON_CATEGORIES)["plugin" | "mod"][number];

/** The category from a link, if it's one of ours for that type. */
export function addonCategory(type: "plugin" | "mod", value: string | undefined): AddonCategory | undefined {
  return (ADDON_CATEGORIES[type] as readonly string[]).includes(value ?? "") ? (value as AddonCategory) : undefined;
}

/**
 * Paper plugins, or mods for a loader, matching the query (the most downloaded
 * ones without one); for a Minecraft version if given. Only what runs on servers.
 */
export async function searchAddons(
  type: AddonType,
  query: string,
  o: { gameVersion?: string; loader?: string; category?: string } = {},
): Promise<PluginHit[] | "modrinthUnavailable"> {
  const facets =
    type === "plugin"
      ? [["project_type:plugin"], PLUGIN_LOADERS.slice(0, 3).map((l) => `categories:${l}`)]
      : [["project_type:mod"], [`categories:${o.loader}`]];
  facets.push(["server_side:required", "server_side:optional"]);
  if (o.gameVersion) facets.push([`versions:${o.gameVersion}`]);
  if (o.category) facets.push([`categories:${o.category}`]);
  const params = new URLSearchParams({
    query: query.slice(0, 100),
    limit: "20",
    index: query ? "relevance" : "downloads",
    facets: JSON.stringify(facets),
  });
  try {
    const res = await get<{ hits: SearchHit[] }>(`/v2/search?${params}`);
    return (res?.hits ?? []).map((h) => ({ ...info(h, h.project_id), downloads: h.downloads, newestVersion: newest(h.versions) }));
  } catch (err) {
    console.error("modrinth search failed", query, err);
    return "modrinthUnavailable";
  }
}

/** Why a search hit can't go on this server: only in players' games, another loader, or no build for its version. */
export type MissReason = { kind: "client" } | { kind: "loader"; loaders: string[] } | { kind: "version"; versions: string[]; below?: string; above?: string };
export type MissHit = PluginHit & { reason: MissReason };

const MOD_LOADERS = ["fabric", "forge", "neoforge", "quilt"];

/**
 * What a named search finds that the server can't take, so a missing mod
 * isn't just absent from the list: the same query without the version,
 * loader and server-side filters; the caller drops what the real search found.
 */
export async function searchAddonMisses(
  type: "plugin" | "mod",
  query: string,
  o: { gameVersion?: string; loader?: string } = {},
): Promise<MissHit[]> {
  if (!query) return [];
  const facets = type === "plugin" ? [["project_type:plugin"]] : [["project_type:mod"]];
  const params = new URLSearchParams({ query: query.slice(0, 100), limit: "10", index: "relevance", facets: JSON.stringify(facets) });
  try {
    const res = await get<{ hits: (SearchHit & { categories?: string[]; server_side?: string })[] }>(`/v2/search?${params}`);
    const misses: MissHit[] = [];
    for (const h of res?.hits ?? []) {
      const cats = h.categories ?? [];
      const loaders = type === "plugin" ? cats.filter((c) => PLUGIN_LOADERS.includes(c)) : cats.filter((c) => MOD_LOADERS.includes(c));
      const versions = h.versions.filter((g) => RELEASE.test(g)).sort(compareVersions);
      let reason: MissReason;
      if (h.server_side === "unsupported") reason = { kind: "client" };
      else if (type === "plugin" ? loaders.length === 0 : !!o.loader && !loaders.includes(o.loader)) {
        // A plugin for proxies (Velocity, BungeeCord), or a mod for another loader.
        reason = { kind: "loader", loaders: type === "plugin" ? cats.filter((c) => ["velocity", "bungeecord", "waterfall"].includes(c)) : loaders };
      } else if (o.gameVersion && !h.versions.includes(o.gameVersion)) {
        // The nearest versions it has on both sides, when the server's sits in a gap.
        const mc = o.gameVersion;
        const below = versions.filter((v) => compareVersions(v, mc) < 0).at(-1);
        const above = versions.find((v) => compareVersions(v, mc) > 0);
        reason = { kind: "version", versions, ...(below && above && { below, above }) };
      }
      else continue; // it fits, the search just ranked it out (or a category hid it)
      misses.push({ ...info(h, h.project_id), downloads: h.downloads, newestVersion: newest(h.versions), reason });
    }
    return misses;
  } catch (err) {
    console.error("modrinth miss search failed", query, err);
    return [];
  }
}

/** Minecraft versions for a sentence: a few listed, more as a range. */
export function versionSpan(versions: string[]) {
  if (versions.length === 0) return "";
  return versions.length <= 3 ? versions.join(", ") : `${versions[0]}–${versions.at(-1)}`;
}

/** A plugin that runs on Paper servers, or a mod for the loader, by project ID or slug. */
export async function getAddon(
  ref: string,
  type: AddonType,
  loader?: string,
): Promise<PluginInfo | "pluginNotFound" | "modrinthUnavailable"> {
  try {
    const p = await get<PluginProject>(`/v2/project/${encodeURIComponent(ref)}`);
    const fits =
      type === "plugin"
        ? p?.loaders.some((l) => PLUGIN_LOADERS.includes(l))
        : p?.project_type === "mod" && !!loader && p.loaders.includes(loader);
    if (!p || p.server_side === "unsupported" || !fits) return "pluginNotFound";
    return info(p, p.id);
  } catch (err) {
    console.error("modrinth lookup failed", ref, err);
    return "modrinthUnavailable";
  }
}

export type PackHit = { slug: string; title: string; description: string; icon?: string; downloads: number; newestVersion?: string; curseforge?: boolean };

/** Mod packs that run on servers matching the query, or the most downloaded ones. */
export async function searchModpacks(query: string): Promise<PackHit[] | "modrinthUnavailable"> {
  const params = new URLSearchParams({
    query: query.slice(0, 100),
    limit: "12",
    index: query ? "relevance" : "downloads",
    facets: JSON.stringify([["project_type:modpack"], ["server_side:required", "server_side:optional"]]),
  });
  try {
    const res = await get<{ hits: SearchHit[] }>(`/v2/search?${params}`);
    return (res?.hits ?? [])
      .filter((h) => /^[A-Za-z0-9_-]{2,64}$/.test(h.slug))
      .map((h) => {
        const { slug, title, description, icon } = info(h, h.project_id);
        return { slug, title, description, icon, downloads: h.downloads, newestVersion: newest(h.versions) };
      });
  } catch (err) {
    console.error("modrinth pack search failed", query, err);
    return "modrinthUnavailable";
  }
}

/** Names and icons of the given projects, by ID. Empty if Modrinth can't be reached. */
export async function getPluginInfos(ids: string[]): Promise<Map<string, PluginInfo>> {
  if (ids.length === 0) return new Map();
  try {
    const list = (await get<PluginProject[]>(`/v2/projects?ids=${encodeURIComponent(JSON.stringify(ids))}`)) ?? [];
    return new Map(list.map((p) => [p.id, { ...info(p, p.id), gameVersions: p.game_versions }]));
  } catch (err) {
    console.error("modrinth lookup failed", ids, err);
    return new Map();
  }
}

/**
 * The given projects the image can't install: ones Modrinth no longer has (taken
 * down or made private), and ones whose newest build for the server needs such a
 * project. The image stops the server's start on those, even for an optional
 * plugin ("404 Not Found"). Empty if Modrinth can't be reached, so nothing is
 * dropped then.
 */
export async function uninstallableProjects(ids: string[], loader: string, gameVersion?: string): Promise<string[]> {
  if (ids.length === 0) return [];
  try {
    const missing = async (want: string[]) => {
      const list = (await get<{ id: string }[]>(`/v2/projects?ids=${encodeURIComponent(JSON.stringify(want))}`)) ?? [];
      const found = new Set(list.map((p) => p.id));
      return want.filter((id) => !found.has(id));
    };
    const gone = await missing(ids);
    const filter = `loaders=${encodeURIComponent(JSON.stringify([loader]))}${gameVersion ? `&game_versions=${encodeURIComponent(JSON.stringify([gameVersion]))}` : ""}`;
    type Build = { dependencies: { project_id: string | null; dependency_type: string }[] };
    const needs = await Promise.all(
      ids
        .filter((id) => !gone.includes(id))
        .map(async (id) => {
          const newest = (await get<Build[]>(`/v2/project/${id}/version?${filter}`))?.[0];
          const deps = newest?.dependencies.filter((d) => d.dependency_type === "required" && d.project_id).map((d) => d.project_id!) ?? [];
          return { id, deps };
        }),
    );
    const deps = [...new Set(needs.flatMap((n) => n.deps))];
    const goneDeps = deps.length ? await missing(deps) : [];
    return [...gone, ...needs.filter((n) => n.deps.some((d) => goneDeps.includes(d))).map((n) => n.id)];
  } catch (err) {
    console.error("modrinth lookup failed", ids, err);
    return [];
  }
}

/** What the server's image installs on Paper: plugins built for it and for the servers it's built on. */
export const PAPER_INSTALL_LOADERS = ["paper", "spigot", "bukkit"];

/**
 * The given projects with no build for any of these Minecraft versions on these
 * loaders, which the image would skip on the server. A project Modrinth no
 * longer has counts too; one Modrinth doesn't answer about doesn't, so nothing
 * is dropped when it's down.
 */
export async function projectsWithoutBuild(ids: string[], loaders: string[], gameVersions: string[]): Promise<string[]> {
  if (ids.length === 0 || gameVersions.length === 0) return [];
  const filter = new URLSearchParams({
    loaders: JSON.stringify(loaders),
    game_versions: JSON.stringify(gameVersions),
    include_changelog: "false",
  });
  const missing = await Promise.all(
    ids.map(async (id) => {
      try {
        const builds = await get<{ id: string }[]>(`/v2/project/${encodeURIComponent(id)}/version?${filter}`);
        return builds && builds.length > 0 ? null : id;
      } catch (err) {
        console.error("modrinth lookup failed", id, err);
        return null;
      }
    }),
  );
  return missing.filter((id) => id !== null);
}

/** Every Minecraft release, as Modrinth lists it (kept for an hour); undefined if it doesn't answer. */
export async function gameReleases(): Promise<string[] | undefined> {
  try {
    const tags = await get<{ version: string; version_type: string }[]>("/v2/tag/game_version", 3600);
    return (tags ?? []).filter((t) => t.version_type === "release" && RELEASE.test(t.version)).map((t) => t.version);
  } catch (err) {
    console.error("modrinth version list failed", err);
    return undefined;
  }
}

/** The newest Minecraft release, as Modrinth lists it (kept for an hour); undefined if it doesn't answer. */
export async function newestGameRelease(): Promise<string | undefined> {
  const releases = await gameReleases();
  return releases && newest(releases);
}

export type PackArt = { icon?: string; image?: string };
type GalleryImage = { url: string; featured: boolean; ordering: number };

/**
 * Icons and pictures of mod packs (by slug), for showing them off. Kept for a
 * day; a pack Modrinth doesn't answer for just goes without.
 */
export async function getPackArt(slugs: readonly string[]): Promise<Map<string, PackArt>> {
  try {
    const list =
      (await get<(PluginProject & { gallery?: GalleryImage[] })[]>(
        `/v2/projects?ids=${encodeURIComponent(JSON.stringify(slugs))}`,
        86_400,
      )) ?? [];
    return new Map(
      list.map((p) => {
        // The featured picture first; Modrinth's small copies (_350.webp) load fastest.
        const gallery = [...(p.gallery ?? [])].sort((a, b) => Number(b.featured) - Number(a.featured) || a.ordering - b.ordering);
        const picture = gallery.find((g) => g.url.endsWith("_350.webp")) ?? gallery[0];
        return [p.slug, { icon: proxied(p.icon_url), image: proxied(picture?.url) }];
      }),
    );
  } catch (err) {
    console.error("modrinth pack art failed", err);
    return new Map();
  }
}

/** One build (Modrinth "version") of a plugin or mod. */
export type AddonBuild = { id: string; number: string; type: string; date: string };

/**
 * The builds of a plugin or mod for these loaders and Minecraft versions,
 * newest first, as the image sees them (kept 10 minutes). Null when Modrinth
 * doesn't answer.
 */
export async function addonBuilds(project: string, loaders: string[], gameVersions: string[]): Promise<AddonBuild[] | null> {
  const filter = new URLSearchParams({
    loaders: JSON.stringify(loaders),
    game_versions: JSON.stringify(gameVersions),
    include_changelog: "false",
  });
  try {
    const list = (await get<Version[]>(`/v2/project/${encodeURIComponent(project)}/version?${filter}`, 600)) ?? [];
    return list
      .map((v) => ({ id: v.id, number: v.version_number.slice(0, 60), type: v.version_type, date: v.date_published }))
      .sort((a, b) => b.date.localeCompare(a.date));
  } catch (err) {
    console.error("modrinth build lookup failed", project, err);
    return null;
  }
}

/**
 * The build the image installs when the owner hasn't picked one: the newest
 * release (plugins), or the newest release or beta (mods, agent/main.go pluginEnv).
 */
export const autoBuild = (builds: AddonBuild[], type: AddonType) =>
  builds.find((b) => b.type === "release" || (type === "mod" && b.type === "beta"));

/** The loaders a plugin or mod's builds must be for on a server of this kind. */
export const addonLoaders = (type: AddonType, kind: string) => (type === "plugin" ? PAPER_INSTALL_LOADERS : [kind]);

/** A library a mod needs that has no build for this Minecraft at all, so the mod can't start. */
export type MissingLib = { mod: string; lib: string };

/**
 * What would stop a mod from starting on a server of this loader and
 * Minecraft, among it and the libraries it needs (required dependencies, a
 * few levels down), by name:
 * - `alpha`: mods with only alpha builds here. The image takes betas or
 *   better on a mod server, so it would stop the start on them
 *   (NoApplicableVersionsException) unless the owner allows alphas
 *   (Server.alphaMods).
 * - `missing`: libraries with no build for this Minecraft on any loader (not
 *   out yet for it), so the mod can't load. One that exists for this
 *   Minecraft on another loader only is left out: a jar made for Fabric and
 *   NeoForge at once lists both loaders' libraries (Zoomify lists Kotlin for
 *   Forge), and the agent installs such a mod without it (agent/moddeps.go).
 * Empty when Modrinth doesn't answer, so adding a mod never waits on it.
 */
export async function modCheck(project: string, loader: string, gameVersions: string[]): Promise<{ alpha: string[]; missing: MissingLib[] }> {
  const none = { alpha: [], missing: [] };
  if (gameVersions.length === 0) return none;
  const filter = (loaders: string[] | null) =>
    new URLSearchParams({
      ...(loaders && { loaders: JSON.stringify(loaders) }),
      game_versions: JSON.stringify(gameVersions),
      include_changelog: "false",
    });
  type Build = { name: string; version_type: string; date_published: string; dependencies: { project_id: string | null; dependency_type: string }[] };
  const seen = new Set<string>();
  const alphaOnly: string[] = [];
  const missing: { mod: string; lib: string }[] = []; // by project ID
  let level: { id: string; of: string }[] = [{ id: project, of: "" }];
  try {
    for (let depth = 0; depth < 4 && level.length && seen.size < 30; depth++) {
      const next: { id: string; of: string }[] = [];
      await Promise.all(
        level.map(async ({ id, of }) => {
          if (seen.has(id)) return;
          seen.add(id);
          const builds = ((await get<Build[]>(`/v2/project/${encodeURIComponent(id)}/version?${filter([loader])}`, 600)) ?? []).sort((a, b) =>
            b.date_published.localeCompare(a.date_published),
          );
          if (builds.length === 0) {
            // The mod itself is checked by the caller (projectsWithoutBuild); a library
            // that exists for this Minecraft on another loader is the agent's to skip.
            if (!of) return;
            const elsewhere = (await get<Build[]>(`/v2/project/${encodeURIComponent(id)}/version?${filter(null)}`, 600)) ?? [];
            if (elsewhere.length === 0) missing.push({ mod: of, lib: id });
            return;
          }
          const usable = builds.filter((b) => b.version_type !== "alpha");
          if (usable.length === 0) alphaOnly.push(id);
          // The libraries of the build the image would take.
          const build = usable[0] ?? builds[0];
          for (const d of build.dependencies) if (d.dependency_type === "required" && d.project_id && !seen.has(d.project_id)) next.push({ id: d.project_id, of: id });
        }),
      );
      level = next.filter((n, i) => next.findIndex((m) => m.id === n.id) === i);
    }
  } catch (err) {
    console.error("modrinth mod check failed", project, err);
    return none;
  }
  if (alphaOnly.length === 0 && missing.length === 0) return none;
  const names = await getPluginInfos([...new Set([...alphaOnly, ...missing.flatMap((m) => [m.mod, m.lib])])]);
  const title = (id: string) => names.get(id)?.title ?? id;
  return { alpha: alphaOnly.map(title), missing: missing.map((m) => ({ mod: title(m.mod), lib: title(m.lib) })) };
}
