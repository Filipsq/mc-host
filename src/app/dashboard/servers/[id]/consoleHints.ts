import type { Messages } from "@/i18n/messages";

// Problems the console recognises in a server's log, so owners are told in
// plain words what went wrong and what to do (texts in server.hints). The
// first pattern that matches a line names its problem.
export type HintId = keyof Messages["server"]["hints"]["list"];

export const HINTS: { id: HintId; pattern: RegExp }[] = [
  { id: "invalidSession", pattern: /Failed to verify username|tried to join with an invalid session/ },
  { id: "oldWorld", pattern: /must be opened in an older version/ },
  { id: "worldTooNew", pattern: /No key dimensions in MapLike|No key seed|DETECTED OLD PLAYER DIRECTORY|saved with newer version of minecraft/i },
  // Forge or NeoForge lost its own files; the agent installs it again (agent/loaderfix.go).
  { id: "brokenLoader", pattern: /Missing required library|Could not find or load main class (?:cpw\.mods\.|net\.minecraftforge\.|net\.neoforged\.)|Unable to access jarfile \S*forge\S*\.jar/ },
  { id: "brokenWorld", pattern: /Unable to read or access the world gen settings file|Overworld settings missing/ },
  // The image refused a mod whose every build is an alpha (agent/heal.go needsAlpha).
  { id: "alphaOnly", pattern: /NoApplicableVersionsException\(.*versionType=alpha\).*VersionTypePref\(versionType=(?:beta|release)/ },
  { id: "duplicatePlugin", pattern: /Duplicate key|Ambiguous plugin name|Duplicate mod/i },
  { id: "missingMod", pattern: /HARD_DEP_NO_CANDIDATE \S+ \S+ \{depends [a-z0-9_.-]+ @|requires .* of (?:'[^']*' \()?[a-z0-9_.-]+\)?, which is missing/ },
  { id: "missingDependency", pattern: /No matching files for VersionDependency|Missing or unsupported mandatory dependencies|Mod resolution failed|requires .{1,80} which is missing|Unknown\/missing dependency|Incompatible mods found/i },
  { id: "pluginOnModServer", pattern: /Bukkit or Bukkit-implementor/ },
  { id: "clientMod", pattern: /for invalid dist DEDICATED_SERVER|Environment type CLIENT|net\/minecraft\/client\// },
  { id: "modWrongVersion", pattern: /NoSuchMethodError|NoSuchFieldError|AbstractMethodError|IncompatibleClassChangeError|NoClassDefFoundError: net\/minecraft\// },
  { id: "javaTooOld", pattern: /UnsupportedClassVersionError|compiled by a more recent version of the Java Runtime|compatibility level JAVA_\d+ could not be set/ },
  { id: "noNetwork", pattern: /UnknownHostException|Temporary failure in name resolution|Could not resolve host|Network is unreachable/ },
  { id: "outOfMemory", pattern: /OutOfMemoryError/ },
  { id: "diskFull", pattern: /No space left on device/ },
  { id: "accessDenied", pattern: /AccessDeniedException|Permission denied/ },
  { id: "pluginSkipped", pattern: /has no compatible version for/ },
  { id: "pluginWrongVersion", pattern: /Unsupported API version|Could not load '?plugins[\\/]|Error occurred while enabling|NoClassDefFoundError: org\/bukkit/ },
  { id: "overloaded", pattern: /Can't keep up! Is the server overloaded/ },
];

const MISSING = [
  /HARD_DEP_NO_CANDIDATE \S+ \S+ \{depends ([a-z0-9_.-]+) @/,
  /requires .* of (?:'[^']*' \()?([a-z0-9_.-]+)\)?, which is missing/,
];
const NOT_MODS = new Set(["minecraft", "java", "fabricloader", "fabric", "quilt_loader"]);

/** The mods the log's last start lacked (Fabric's mod IDs), as the agent reads them too. */
export function missingMods(lines: string[]): string[] {
  let found: string[] = [];
  for (const line of lines) {
    if (line.includes("Done (")) {
      found = [];
      continue;
    }
    for (const re of MISSING) {
      const id = re.exec(line)?.[1];
      if (id && !NOT_MODS.has(id) && !found.includes(id)) found.push(id);
    }
  }
  return found;
}

/** The problem a log line shows, if it's one the console knows. */
export function hintFor(line: string): HintId | undefined {
  return HINTS.find((h) => h.pattern.test(line))?.id;
}

// Lines that look like an error without being a known problem, shown in red.
const ERROR = /\b(ERROR|FATAL|SEVERE)\b|Exception|^\s*Caused by:|\bfailed\b/i;
export const isErrorLine = (line: string) => ERROR.test(line);
