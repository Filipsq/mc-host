// Reads a whole server log (latest.log or a pasted crash) and sums it up: what runs, whether
// it started, which known problems appear (the console's own list) and the distinct errors.

import { hintFor, isErrorLine, missingMods, type HintId } from "@/app/dashboard/servers/[id]/consoleHints";

export type LogSummary = {
  lines: number;
  software: string | null;
  mcVersion: string | null;
  started: boolean;
  startSeconds: number | null;
  hints: HintId[];
  missing: string[];
  errors: { text: string; count: number }[];
  overloaded: number;
};

/** "[12:34:56] [Server thread/ERROR]: text" → "text", so the same error at other times counts once. */
const strip = (line: string) =>
  line
    .replace(/^\[?\d{2}:\d{2}:\d{2}(?:\.\d+)?\]?\s*/, "")
    .replace(/^\[?\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}[^\]]*\]?\s*/, "")
    .replace(/^\[[^\]]{1,60}\]:?\s*/, "")
    .replace(/^\[[^\]]{1,60}\]:?\s*/, "")
    .trim();

const SOFTWARE: [RegExp, (m: RegExpExecArray) => string][] = [
  [/This server is running (\w+) version ([^\s(]+)/, (m) => `${m[1]} ${m[2]}`],
  [/Loading Minecraft [\d.]+ with Fabric Loader ([\d.]+)/, (m) => `Fabric ${m[1]}`],
  [/Quilt Loader ([\d.]+)/, (m) => `Quilt ${m[1]}`],
  [/NeoForge(?: version)?[: ]+v?([\d.]+[-\w.]*)/i, (m) => `NeoForge ${m[1]}`],
  [/(?:MinecraftForge|Forge Mod Loader) v?([\d.]+)/, (m) => `Forge ${m[1]}`],
  [/Version: ([\d.]+) build (\d+)/, (m) => `Bedrock ${m[1]}`],
];

export function analyzeLog(text: string): LogSummary {
  const all = text.replace(/\r/g, "").split("\n");
  const lines = all.length > 200_000 ? all.slice(-200_000) : all;
  let software: string | null = null;
  let mcVersion: string | null = null;
  let started = false;
  let startSeconds: number | null = null;
  let overloaded = 0;
  const hints: HintId[] = [];
  const errors = new Map<string, number>();

  for (const line of lines) {
    if (!line.trim()) continue;
    const v = /Starting minecraft server version ([^\s]+)/.exec(line);
    if (v) {
      mcVersion = v[1];
      started = false;
    }
    if (!software) {
      for (const [re, name] of SOFTWARE) {
        const m = re.exec(line);
        if (m) {
          software = name(m);
          break;
        }
      }
    }
    const done = /Done \(([\d.,]+)s\)!/.exec(line);
    if (done) {
      started = true;
      startSeconds = Number(done[1].replace(",", "."));
    }
    const hint = hintFor(line);
    if (hint === "overloaded") overloaded++;
    if (hint && !hints.includes(hint)) hints.push(hint);
    // Stack frames ("at net.minecraft...") repeat the error above them; only its first line counts.
    if (!hint && isErrorLine(line) && !/^\s+at /.test(line) && !/^\s*\.\.\. \d+ more/.test(line)) {
      const key = strip(line).slice(0, 300);
      if (key) errors.set(key, (errors.get(key) ?? 0) + 1);
    }
  }

  const missing = missingMods(lines);
  return {
    lines: lines.length,
    software,
    mcVersion,
    started,
    startSeconds,
    hints: missing.length ? hints.filter((h) => h !== "missingDependency") : hints,
    missing,
    errors: [...errors.entries()].map(([text, count]) => ({ text, count })).slice(0, 25),
    overloaded,
  };
}
