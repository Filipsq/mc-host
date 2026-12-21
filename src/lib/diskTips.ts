// What a file or folder on a server is, for the "Co zajmuje miejsce?" page
// (Fiq asked 2026-12-21: owners on big plans couldn't play because their files
// filled the disk, and didn't know what they could delete). The page shows each
// entry's size and, where we recognise it, what it is and whether it's safe to delete.

export type DiskTip =
  | "world" // a world: trim far, unvisited land
  | "oldWorld" // a world that isn't the one being played
  | "region" // land inside a world
  | "modBackups" // backups a mod or plugin makes inside the server's files: they count
  | "logs"
  | "crashReports"
  | "mapRender" // BlueMap, dynmap, squaremap, Pl3xMap web maps
  | "distantHorizons"
  | "archive" // an uploaded zip that was unpacked already
  | "mods"
  | "plugins"
  | "serverFiles"; // needed to run: leave alone

const MOD_BACKUPS = /^(backups?|simplebackups|ftbbackups2?|ftb_?backups|textile_backup|world_?backups|autobackups?)$/i;
const MAP_RENDER = /^(bluemap|dynmap|squaremap|pl3xmap)$/i;
const SERVER_FILES = /^(libraries|versions|\.fabric|\.quilt|cache|bundler|config|defaultconfigs|kubejs)$/i;
const ARCHIVE = /\.(zip|rar|7z|tar|tar\.gz|tgz|mrpack)$/i;

/**
 * What the entry `name` in folder `dir` ("" for the top) is.
 * `worlds` are the server's world folders (top level), `active` the one being played.
 */
export function diskTip(dir: string, name: string, type: "dir" | "file", worlds: string[], active: string): DiskTip | undefined {
  const parts = dir ? dir.split("/") : [];
  const top = parts[0];
  if (type === "file") {
    if (/^DistantHorizons.*\.sqlite/i.test(name)) return "distantHorizons";
    if (ARCHIVE.test(name) && top !== "mods" && top !== "plugins" && !MOD_BACKUPS.test(top ?? "")) return "archive";
    if (/\.log(\.gz)?$/i.test(name) && name !== "latest.log") return top === "logs" ? undefined : "logs";
    return undefined;
  }
  if (MOD_BACKUPS.test(name)) return "modBackups";
  if (MAP_RENDER.test(name)) return "mapRender";
  if (/^distant_?horizons/i.test(name)) return "distantHorizons";
  if (parts.length === 0) {
    const world = worlds.find((w) => name === w || name === `${w}_nether` || name === `${w}_the_end`);
    if (world) return world === active ? "world" : "oldWorld";
    if (name === "logs") return "logs";
    if (name === "crash-reports" || name === "debug") return "crashReports";
    if (name === "mods") return "mods";
    if (name === "plugins") return "plugins";
    if (SERVER_FILES.test(name)) return "serverFiles";
    return undefined;
  }
  if (name === "region" && worlds.includes(top)) return "region";
  return undefined;
}
