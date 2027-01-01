import type { Server } from "@prisma/client";
import { isModLoader, type ModLoader } from "./modpacks";
import { isTmodloader } from "./terraria";

// Plugins come from Modrinth. The panel only keeps the list; the server's
// image downloads them when it starts (agent/main.go pluginEnv).

/** Most plugins one server may have added in the panel. */
export const PLUGINS_MAX = 50;

/** A Modrinth project ID, which is what the panel stores. */
export const isProjectId = (s: string) => /^[A-Za-z0-9]{8}$/.test(s);

/** A mod picked on a plain server's Mods page: a Modrinth project ID, or "cf:<CurseForge project ID>" (pinned to a file on the switch). */
export const isPickedMod = (s: string) => isProjectId(s) || /^cf:\d{1,10}$/.test(s);

/** A build the owner picked for a Modrinth plugin or mod, saved as "<project>:<version ID>:<server version>". */
export type PluginPin = { project: string; build: string; mc: string };

export function parsePins(list: string[]): PluginPin[] {
  return list.flatMap((entry) => {
    const [project, build, mc] = entry.split(":");
    return project && build && mc && isProjectId(project) && isProjectId(build) ? [{ project, build, mc }] : [];
  });
}

export const pinEntry = (p: PluginPin) => `${p.project}:${p.build}:${p.mc}`;

/**
 * The picked builds that count now (project ID -> version ID): only for plugins
 * still on the list and only while the server stays on the version they were
 * picked for, so a version change goes back to the newest build for it.
 */
export function pinsFor(s: { plugins: string[]; pluginVersions: string[]; version: string }): Record<string, string> {
  return Object.fromEntries(
    parsePins(s.pluginVersions)
      .filter((p) => p.mc === s.version && s.plugins.includes(p.project))
      .map((p) => [p.project, p.build]),
  );
}

// A mod from CurseForge is stored as "cf:<project ID>:<file ID>", pinned to the
// file the panel picked for the server's Minecraft version and loader
// (src/lib/curseforge.ts pinCurseforgeMods); the agent hands those to the image.
const CF_MOD = /^cf:(\d{1,10}):(\d{1,12})$/;

/** The CurseForge project and file of a stored mod, or null for a Modrinth one. */
export function curseforgeMod(entry: string): { modId: number; fileId: number } | null {
  const m = entry.match(CF_MOD);
  return m ? { modId: Number(m[1]), fileId: Number(m[2]) } : null;
}

export const curseforgeEntry = (modId: number, fileId: number) => `cf:${modId}:${fileId}`;

/** Whether the list already has a file of this CurseForge project. */
export const hasCurseforgeMod = (plugins: string[], modId: number) => plugins.some((p) => curseforgeMod(p)?.modId === modId);

// A plugin from Hangar or SpigotMC is stored as "hangar:<slug>" or
// "spigot:<resource number>". The image can't install those, so the panel puts
// the jar in the plugins folder itself (src/lib/sitePlugins.ts) and never
// hands these entries to the agent.
export type PluginSite = "hangar" | "spigot";
const SITE_PLUGIN = /^(hangar):([A-Za-z0-9_-]{1,64})$|^(spigot):(\d{1,9})$/;

/** The site and its reference of a stored plugin, or null for a Modrinth or CurseForge one. */
export function sitePlugin(entry: string): { site: PluginSite; ref: string } | null {
  const m = entry.match(SITE_PLUGIN);
  return m ? { site: (m[1] ?? m[3]) as PluginSite, ref: m[2] ?? m[4] } : null;
}

export const sitePluginEntry = (site: PluginSite, ref: string) => `${site}:${ref}`;

/** Where the panel puts a site plugin's jar in the server's files. */
export function sitePluginFile(entry: string) {
  const p = sitePlugin(entry);
  return p && `plugins/mchost-${p.site}-${p.ref}.jar`;
}

/** Plugins every server of a game mode has; they can't be removed. */
export const GAME_MODE_PLUGINS: Record<string, { slug: string; title: string }[]> = {
  skyblock: [
    { slug: "bentobox", title: "BentoBox" },
    { slug: "bskyblock", title: "BSkyBlock" },
  ],
  oneblock: [
    { slug: "bentobox", title: "BentoBox" },
    { slug: "aoneblock", title: "AOneBlock" },
  ],
};

/** Plugins run on Paper: plain Java servers, classic Skyblock, Halloween Survival and the island game modes. */
export const supportsPlugins = (s: Pick<Server, "edition" | "kind">) =>
  s.edition === "JAVA" && ["vanilla", "skymap", "halloween", "minigames", "skyblock", "oneblock"].includes(s.kind);

/**
 * Our login addon for a non-premium server, so nobody plays under someone else's name:
 * AuthMe on Paper, or a server-side login mod on a mod loader, only on the Minecraft
 * versions it's made for. A mod pack on Fabric, Forge or NeoForge gets the same mod for
 * its loader and version (agent/login.go loginScript). The agent keeps the same list
 * (agent/login.go loginMods). We add it only to servers that went non-premium before
 * 2026-11-14 (ownLogin false); since then owners add their own login addon, if any.
 */
export const LOGIN_MODS: Record<ModLoader, { id: string; title: string; versions: readonly string[] }> = {
  fabric: { id: "aZj58GfX", title: "EasyAuth", versions: ["1.21.11", "1.21.8", "1.21.4", "1.21.1", "1.20.6", "1.20.4", "1.20.1", "1.19.4"] },
  forge: { id: "VYmP7iH5", title: "EasyLogin", versions: ["1.21.1"] },
  neoforge: { id: "VYmP7iH5", title: "EasyLogin", versions: ["1.21.11", "1.21.1"] },
};

/** The mod loader whose login mod a server would run: its own kind, or a mod pack's loader (quilt has none). */
export const loginLoader = (s: Pick<Server, "kind"> & { modpackLoader?: string | null }): ModLoader | null => {
  const loader = s.kind === "modpack" ? s.modpackLoader : s.kind;
  return loader && isModLoader(loader) ? loader : null;
};

/**
 * Every Java server can take players without a bought Minecraft: Paper, mod loaders on any
 * version (LATEST too) and mod packs. The owner adds a login plugin or mod themselves.
 */
export const canRunNonPremium = (s: Pick<Server, "edition" | "kind"> & { version?: string; modpackLoader?: string | null }) =>
  supportsPlugins(s) || (s.edition === "JAVA" && (isModLoader(s.kind) || s.kind === "modpack"));

/** Whether our login addon (LOGIN_MODS) runs on this server, for those that still get it from us. */
export const ourLoginRuns = (s: Pick<Server, "edition" | "kind" | "version"> & { modpackLoader?: string | null }) => {
  if (supportsPlugins(s)) return true;
  const loader = s.edition === "JAVA" ? loginLoader(s) : null;
  return !!loader && LOGIN_MODS[loader].versions.includes(s.version);
};

/** The oldest Minecraft version crossplay works on with a mod loader. */
export const MOD_CROSSPLAY_FROM = "26.3";

/**
 * Bedrock players get in through Geyser: a plugin on Paper, a mod on Fabric and NeoForge.
 * On Paper ViaVersion lets the newest Geyser into any version. The Geyser mod only runs on
 * the version it's built for, and its builds before 26.3 don't know today's Bedrock.
 * 26.4 never got a build (26.4.1 did). Forge and mod packs don't have it.
 */
export function canCrossplay(s: Pick<Server, "edition" | "kind" | "version">) {
  if (supportsPlugins(s)) return true;
  if (s.edition !== "JAVA" || (s.kind !== "fabric" && s.kind !== "neoforge")) return false;
  if (s.version === "LATEST") return true;
  const [year, drop] = s.version.split(".").map(Number);
  const [fromYear, fromDrop] = MOD_CROSSPLAY_FROM.split(".").map(Number);
  return s.version !== "26.4" && (year > fromYear || (year === fromYear && drop >= fromDrop));
}

/** A plain Java server, which lists mods too (it can't run them; picking them leads to a switch to Fabric). */
export const offersModPicker = (s: Pick<Server, "edition" | "kind">) => s.edition === "JAVA" && s.kind === "vanilla";

/** Mods picked one by one run on a Fabric, Forge or NeoForge server (a mod pack brings its own). */
export const supportsMods = (s: Pick<Server, "edition" | "kind">) => s.edition === "JAVA" && isModLoader(s.kind);

export type AddonType = "plugin" | "mod" | "workshop";

/**
 * What the owner adds on the Plugins page: plugins or mods from Modrinth,
 * tModLoader mods from the Steam Workshop, or nothing (Bedrock, mod packs, plain Terraria).
 */
export const addonType = (s: Pick<Server, "edition" | "kind">): AddonType | null =>
  supportsPlugins(s) ? "plugin" : supportsMods(s) ? "mod" : isTmodloader(s) ? "workshop" : null;

export const pluginPage = (slug: string, type: AddonType = "plugin") => `https://modrinth.com/${type}/${slug}`;
export const curseforgeModPage = (slug: string) => `https://www.curseforge.com/minecraft/mc-mods/${slug}`;

// Well-known plugins the panel offers in sets and ready games, by their
// Modrinth project IDs (which never change) and slugs. All run on Paper.
export const KNOWN_PLUGINS = {
  essentialsx: { id: "hXiIvTyT", title: "EssentialsX" },
  luckperms: { id: "Vebnzrzj", title: "LuckPerms" },
  coreprotect: { id: "Lu3KuzdV", title: "CoreProtect" },
  griefprevention: { id: "O4o4mKaq", title: "GriefPrevention" },
  worldedit: { id: "1u6JkXh5", title: "WorldEdit" },
  worldguard: { id: "DKY9btbd", title: "WorldGuard" },
  chunky: { id: "fALzjamp", title: "Chunky" },
  "multiverse-core": { id: "3wmN97b8", title: "Multiverse-Core" },
  "tab-was-taken": { id: "gG7VFbG0", title: "TAB" },
  lifestealz: { id: "l8Uv7FzS", title: "LifeStealZ" },
  level: { id: "OWzL9XSJ", title: "Island Level" },
  "challenges-for-bentobox": { id: "XtkUkQ7A", title: "Challenges" },
  "warps-for-bentobox": { id: "P08aFayx", title: "Warps" },
} as const satisfies Record<string, { id: string; title: string }>;

/**
 * The add-ons Skyblock and OneBlock start with. On a patch of Minecraft they
 * have no build for yet (26.4.1) the agent installs the one for its family
 * (26.4, agent/islandaddons.go).
 */
const ISLAND_ADDONS: readonly string[] = [KNOWN_PLUGINS.level.id, KNOWN_PLUGINS["challenges-for-bentobox"].id, KNOWN_PLUGINS["warps-for-bentobox"].id];

/**
 * How an island server on Minecraft `mc` gets a plugin with builds for
 * `gameVersions`: as it is (null), in a build for an earlier version of the
 * family (that version), or not at all ("skipped").
 */
export function islandBuild(pid: string, gameVersions: string[], mc: string): string | null {
  if (gameVersions.includes(mc)) return null;
  const [year, minor, patch = "0"] = mc.split(".");
  if (ISLAND_ADDONS.includes(pid) && Number(year) >= 26) {
    for (let n = Number(patch) - 1; n >= 0; n--) {
      const v = n ? `${year}.${minor}.${n}` : `${year}.${minor}`;
      if (gameVersions.includes(v)) return v;
    }
  }
  return "skipped";
}

/** FastAsyncWorldEdit, which stands in for WorldEdit. */
const FAWE_ID = "z4HZZnLr";

/**
 * Adds plugins another one can't run without but whose Modrinth page doesn't
 * say so, so the image wouldn't fetch them: WorldGuard 7.0.19+ dropped its
 * WorldEdit dependency there, and without WorldEdit it never loads (no /rg).
 */
export function withNeededPlugins(plugins: string[]) {
  const { worldguard, worldedit } = KNOWN_PLUGINS;
  const has = (id: string, slug: string) => plugins.includes(id) || plugins.includes(slug);
  if (has(worldguard.id, "worldguard") && !has(worldedit.id, "worldedit") && !has(FAWE_ID, "fastasyncworldedit")) {
    return [...plugins, worldedit.id];
  }
  return plugins;
}

/** Simple Voice Chat, the same project for Paper and the mod loaders; the agent opens its port (agent/voice.go). */
export const VOICE_CHAT = { id: "9eGKb6K1", slug: "simple-voice-chat", title: "Simple Voice Chat" } as const;
/** BlueMap, the same project for Paper and the mod loaders; the agent opens its map port (agent/webmap.go). */
export const BLUEMAP = { id: "swbUV1cr", slug: "bluemap", title: "BlueMap" } as const;

export type KnownPlugin = keyof typeof KNOWN_PLUGINS;

/** Sets of plugins added with one click on the Plugins page. */
export const PLUGIN_SETS = [
  { id: "basics", plugins: ["essentialsx", "luckperms", "coreprotect"] },
  { id: "protection", plugins: ["worldedit", "worldguard", "griefprevention"] },
  { id: "tools", plugins: ["chunky", "multiverse-core", "tab-was-taken"] },
  // BentoBox add-ons: only for island game modes.
  { id: "islands", plugins: ["level", "challenges-for-bentobox", "warps-for-bentobox"], kinds: ["skyblock", "oneblock"] },
] as const satisfies readonly { id: string; plugins: readonly KnownPlugin[]; kinds?: readonly string[] }[];

export type PluginSetId = (typeof PLUGIN_SETS)[number]["id"];

/** Whether a set fits a server of this kind. */
export const setFits = (set: (typeof PLUGIN_SETS)[number], kind: string) =>
  !("kinds" in set) || (set.kinds as readonly string[]).includes(kind);

export const pluginIds = (slugs: readonly KnownPlugin[]) => slugs.map((s) => KNOWN_PLUGINS[s].id);
