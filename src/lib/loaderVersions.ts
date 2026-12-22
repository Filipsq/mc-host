import "server-only";
import type { Server } from "@prisma/client";
import { isModLoader, type ModLoader } from "./modpacks";
import { USER_AGENT } from "./modrinth";

// The build of Fabric, Forge or NeoForge a server runs. Without a pick the image
// takes the one the loader's authors recommend (or the pack's own), and may move
// to a newer one on any start; an owner whose mods need a certain build picks it
// in Settings. The pick is kept as "<what it was picked for>=<build>" and counts
// only while the server still runs that, so changing the Minecraft version, the
// loader or the pack drops it without anyone clearing it, and "Cofnij zmianę"
// brings it back.

/** As the agent takes it (agent/main.go validLoaderVersion): "21.1.77", "21.11.0-beta", "0.16.9", "47.3.0". */
const BUILD = /^\d+(\.\d+){1,4}(-beta)?$/;

type Runs = Pick<Server, "edition" | "kind" | "version" | "modpackSource" | "modpackVersionId" | "modpackLoader">;

/**
 * The loader whose build the owner may pick: mod loader servers, and CurseForge
 * packs. Null for anything else; the image has no such setting for Modrinth packs.
 */
export function pickableLoader(s: Runs): ModLoader | null {
  if (s.edition !== "JAVA") return null;
  if (isModLoader(s.kind)) return s.kind;
  return s.kind === "modpack" && s.modpackSource?.startsWith("curseforge") && isModLoader(s.modpackLoader) ? s.modpackLoader : null;
}

const pickedFor = (s: Runs, loader: ModLoader) => [loader, s.version, ...(s.kind === "modpack" ? [s.modpackVersionId ?? ""] : [])].join(":");

/** The pick as Server.loaderVersion keeps it. */
export function loaderPin(s: Runs, build: string): string | null {
  const loader = pickableLoader(s);
  return loader && BUILD.test(build) ? `${pickedFor(s, loader)}=${build}` : null;
}

/** The build the owner picked for what the server runs now; undefined for the automatic one. */
export function pinnedLoader(s: Runs & Pick<Server, "loaderVersion">): string | undefined {
  const loader = pickableLoader(s);
  if (!loader || !s.loaderVersion) return undefined;
  const [what, build] = s.loaderVersion.split("=");
  return what === pickedFor(s, loader) && BUILD.test(build ?? "") ? build : undefined;
}

/** Orders builds by number; a beta comes before the release of the same number. */
export function compareBuilds(a: string, b: string) {
  const pa = a.split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  const pb = b.split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return Number(b.includes("-")) - Number(a.includes("-"));
}

/** How NeoForge numbers its builds for a Minecraft version: "21.1." for 1.21.1, "21.0." for 1.21, "26.1.0." for 26.1. */
export function neoforgePrefix(mc: string) {
  const [major, minor = "0", fix = "0"] = mc.split(".");
  return major === "1" ? `${minor}.${fix}.` : `${major}.${minor}.${fix}.`;
}

/** A loader's own list (kept for an hour); undefined when it doesn't answer. */
async function json<T>(url: string): Promise<T | undefined> {
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(5000),
      next: { revalidate: 3600 },
    });
    if (!res.ok) throw new Error(`${url} answered ${res.status}`);
    return (await res.json()) as T;
  } catch (err) {
    console.error("loader build list failed", err);
    return undefined;
  }
}

/** Fabric's loader is the same for every Minecraft, so its list is cut to the builds mods still ask for. */
const FABRIC_BUILDS = 50;

const SOURCES: Record<ModLoader, (mc: string) => Promise<string[] | undefined>> = {
  fabric: async () => (await json<{ version: string }[]>("https://meta.fabricmc.net/v2/versions/loader"))?.map((v) => v.version),
  // { "1.21.1": ["1.21.1-52.0.1", ...] }
  forge: async (mc) => {
    const all = await json<Record<string, string[]>>("https://files.minecraftforge.net/net/minecraftforge/forge/maven-metadata.json");
    return all && (all[mc] ?? []).map((v) => v.split("-")[1] ?? "");
  },
  neoforge: async (mc) => {
    const all = await json<{ versions?: string[] }>("https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge");
    return all?.versions?.filter((v) => v.startsWith(neoforgePrefix(mc)));
  },
};

/** The builds of its loader the server may pick, newest first; empty when the loader's site doesn't answer. */
export async function loaderBuilds(s: Runs): Promise<string[]> {
  const loader = pickableLoader(s);
  if (!loader) return [];
  const all = [...new Set((await SOURCES[loader](s.version)) ?? [])].filter((v) => BUILD.test(v)).sort(compareBuilds).reverse();
  return loader === "fabric" ? all.slice(0, FABRIC_BUILDS) : all;
}
