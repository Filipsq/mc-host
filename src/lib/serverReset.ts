import { MOD_LOADERS } from "./modpacks";
import { javaWorldFolders } from "./worlds";

// "Resetuj serwer" (Fiq asked 2026-12-08): someone who loaded 500 mods starts
// over without deleting them by hand. The server is wiped (mods, plugins,
// configs, and the worlds unless the owner keeps them) and set up again as
// plain Paper or a mod loader on the version they pick. Paid plans get a backup
// first; the free plan has none, which the window says plainly.

/** What a server can be reset to: Paper or one of the mod loaders. Packs and game modes stay on the type page. */
export const RESET_KINDS = ["vanilla", ...MOD_LOADERS] as const;
export type ResetKind = (typeof RESET_KINDS)[number];
export const isResetKind = (k: unknown): k is ResetKind => RESET_KINDS.includes(k as ResetKind);

/**
 * The top-level entries of the server's files to delete: all of them, except
 * the folders of the worlds kept (with their Nether and End next to them).
 */
export function resetRemovals(entries: string[], keptWorlds: string[]): string[] {
  const keep = new Set(keptWorlds.flatMap(javaWorldFolders));
  return entries.filter((name) => !keep.has(name));
}
