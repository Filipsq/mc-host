import { parseDocument } from "yaml";

// Rules for the files the AI assistant reads and changes on a server
// (src/app/dashboard/servers/[id]/asystent/fileTools.ts).

/** Where the assistant keeps the earlier version of every file it changes. */
export const COPIES_DIR = "kopie-asystenta";

/** What stands in for a password or key the assistant must not see. */
export const HIDDEN = "[hidden]";

/** A path inside the server's folder, tidied, or null when it leads outside or isn't one. */
export function cleanFilePath(input: string): string | null {
  const parts = input.trim().replaceAll("\\", "/").split("/").filter((p) => p && p !== ".");
  if (parts.includes("..") || /\p{Cc}/u.test(input)) return null;
  const path = parts.join("/");
  return path.length <= 1024 ? path || "." : null;
}

/** Keys and logins the platform keeps on the server; not for the assistant at all. */
export const isPrivateFile = (path: string) => /^plugins\/MchostingLink(\/|$)/i.test(path) || /^\.mchost/i.test(path) || /^\.rcon-cli/i.test(path) || /(^|\/)\.env[^/]*$|\.(pem|key|p12|jks)$/i.test(path);

const TEXT_FILE = /\.(ya?ml|json5?|toml|conf|cfg|ini|properties|txt|sk|lang|mcfunction|mcmeta|hocon|js|zs|snbt|csv|md)$/i;

/** Why the assistant may not change a file, or null when it may. */
export function whyNotWritable(path: string): string | null {
  if (path === ".") return "That's the server's top folder, not a file.";
  if (isPrivateFile(path)) return "That file belongs to the hosting platform.";
  if (path === "server.properties") return "The panel writes server.properties itself on every start; use change_settings.";
  if (path === COPIES_DIR || path.startsWith(`${COPIES_DIR}/`)) return "Those are the copies of earlier versions; leave them.";
  if (!TEXT_FILE.test(path)) return "Only text files (configs, scripts, data packs) can be changed.";
  return null;
}

const SECRET = /^(\s*(?:[-"'\w.]*(?:password|passwd|secret|token|api[-_]?key|private[-_]?key|webhook|has[lł]o|licen[sc]e[-_]?key)[-\w.]*["']?)\s*[:=]\s*)(?!\s*(?:["']{2}|true|false|null|\d{1,3})\s*,?\s*$)\S.*$/i;

// Short names that are also parts of ordinary words ("passive-mobs", "keyboard"), so only whole ones.
const SECRET_WORD = /^(\s*(?:-\s+)?["']?(?:[-\w.]*[-_.])?(?:pass|pwd|pin|license|licence)["']?\s*[:=]\s*)(?!\s*(?:["']{2}|true|false|null)\s*,?\s*$)\S.*$/i;
// "key: diamond" is a crate's key; only a long mix of letters and digits is a real one.
const LONG_KEY = /^(\s*(?:-\s+)?["']?(?:[-\w.]*[-_.])?key["']?\s*[:=]\s*)["']?(?=[\w+/=-]*\d)(?=[\w+/=-]*[a-z])[\w+/=-]{20,}["']?,?\s*$/i;
// "tokens:" with its values listed below.
const SECRET_LIST = /^(\s*)["']?[-\w.]*(?:password|passwd|secret|token|api[-_]?key)s["']?\s*:\s*$/i;
const LOGIN_URL = /(\w:\/\/[^\s:@/]*:)[^\s@/]+(?=@)/g;

/** A line of console output or a config with logins inside addresses, and "password=..." anywhere, taken out. */
export const hideInline = (text: string) =>
  text.replace(LOGIN_URL, `$1${HIDDEN}`).replace(/\b((?:password|passwd|token|secret|api[-_]?key|has[lł]o)["']?\s*[=:]\s*)(?!\[hidden\])["']?[^\s"',;]+/gi, `$1${HIDDEN}`);

/** The text with the values of passwords, tokens and keys taken out. */
export function hideSecrets(text: string) {
  let list = -1; // how far in the "tokens:" list we're under stands
  return text
    .split("\n")
    .map((line) => {
      const item = list >= 0 && line.match(/^(\s*)(-\s+)\S/);
      if (item && item[1].length >= list) return `${item[1]}${item[2]}${HIDDEN}`;
      if (line.trim()) list = line.match(SECRET_LIST)?.[1].length ?? -1;
      const key = (_: string, k: string) => `${k}${HIDDEN}`;
      return line.replace(SECRET, key).replace(SECRET_WORD, key).replace(LONG_KEY, key).replace(LOGIN_URL, `$1${HIDDEN}`);
    })
    .join("\n");
}

const SHOWN_CHARS = 20_000; // from a line on: a long script in a few reads
const FOUND_CHARS = 10_000; // around the matches of find

/**
 * The part of a file the assistant asked for: the lines around each match of
 * `find`, or from a line on, as much as fits in one answer.
 */
export function filePart(text: string, { find, fromLine }: { find?: string; fromLine?: number }): string {
  const lines = hideSecrets(text.replaceAll("\r\n", "\n")).split("\n");
  if (find) {
    const q = find.toLowerCase();
    const hits = lines.flatMap((l, i) => (l.toLowerCase().includes(q) ? [i] : []));
    if (!hits.length) return `No line has "${find}" (${lines.length} lines in the file).`;
    const parts: string[] = [];
    let shownTo = -1;
    let chars = 0;
    for (const hit of hits) {
      if (hit <= shownTo) continue;
      const from = Math.max(shownTo + 1, hit - 6);
      const to = Math.min(lines.length - 1, hit + 14);
      const part = `--- lines ${from + 1}-${to + 1}\n${lines.slice(from, to + 1).join("\n")}`;
      if (parts.length && chars + part.length > FOUND_CHARS) {
        parts.push(`--- more matches further on; use from_line ${hit + 1}`);
        break;
      }
      parts.push(part);
      chars += part.length;
      shownTo = to;
    }
    return parts.join("\n").slice(0, FOUND_CHARS + 500);
  }
  const start = Math.min(Math.max(1, Math.trunc(fromLine ?? 1)), lines.length) - 1;
  let end = start;
  let chars = 0;
  while (end < lines.length && (end === start || chars + lines[end].length < SHOWN_CHARS)) chars += lines[end++].length + 1;
  const body = lines.slice(start, end).join("\n").slice(0, SHOWN_CHARS + 500);
  const head = `--- lines ${start + 1}-${end} of ${lines.length}`;
  return end < lines.length ? `${head}\n${body}\n--- the file goes on; use from_line ${end + 1}, or find` : `${head}\n${body}`;
}

/** The lines that look like the ones `old` was meant to be, so they needn't be read again; "" when nothing does. */
function likely(text: string, old: string): string {
  const lines = hideSecrets(text.replaceAll("\r\n", "\n")).split("\n");
  const wanted = old.replaceAll("\r\n", "\n").split("\n");
  for (const [i, w] of wanted.entries()) {
    const at = w.trim().length > 3 ? lines.findIndex((l) => l.trim() === w.trim()) : -1;
    if (at < 0) continue;
    const from = Math.max(0, at - i);
    return ` It has these lines instead, from line ${from + 1}:\n${lines.slice(from, from + Math.min(wanted.length, 40) + 1).join("\n").slice(0, 3000)}`;
  }
  return "";
}

/** Replaces the one place `old` stands at, keeping the file's line endings; or says why it can't. */
export function replaceOnce(text: string, old: string, next: string): { text: string } | { problem: string } {
  if (!old) return { problem: "old_text is empty." };
  if (old.includes(HIDDEN) || next.includes(HIDDEN)) return { problem: `${HIDDEN} stands for a password or key; pick text without that line.` };
  const crlf = text.includes("\r\n");
  const fit = (s: string) => (crlf ? s.replaceAll("\r\n", "\n").replaceAll("\n", "\r\n") : s);
  const from = fit(old);
  const at = text.indexOf(from);
  if (at < 0) return { problem: `old_text isn't in the file exactly like that.${likely(text, old) || " Read that part again and copy it with its spaces."}` };
  if (text.indexOf(from, at + 1) >= 0) return { problem: "old_text is in the file more than once. Add the lines around it so it's only one place." };
  return { text: text.slice(0, at) + fit(next) + text.slice(at + from.length) };
}

export type Edit = { old: string; next: string };

/** Makes the edits one after another; those that can't be made are left out, with the reason. */
export function replaceEach(text: string, edits: Edit[]): { text: string; made: number; problems: string[] } {
  let made = 0;
  const problems: string[] = [];
  edits.forEach((e, i) => {
    const r = replaceOnce(text, e.old, e.next);
    if ("problem" in r) problems.push(`edit ${i + 1}: ${r.problem}`);
    else {
      text = r.text;
      made++;
    }
  });
  return { text, made, problems };
}

/** What's wrong with a YAML or JSON text, without quoting it (a password may stand there); null when it's fine or another kind of file. */
function syntaxProblem(path: string, text: string): string | null {
  if (/\.ya?ml$/i.test(path)) {
    const err = parseDocument(text, { version: "1.1", logLevel: "silent", prettyErrors: false }).errors[0];
    return err ? `YAML error ${err.code} at line ${text.slice(0, err.pos[0]).split("\n").length}.` : null;
  }
  if (/\.json$/i.test(path)) {
    try {
      JSON.parse(text);
    } catch {
      return "It's not valid JSON.";
    }
  }
  return null;
}

/**
 * Why a change would break a config, so the plugin wouldn't load; null when it
 * wouldn't. A file that was already odd (some plugins read their own flavour)
 * isn't held to it.
 */
export function brokenBy(path: string, before: string | null, after: string): string | null {
  const problem = syntaxProblem(path, after);
  return problem && (before === null || !syntaxProblem(path, before)) ? problem : null;
}

const START = /Starting minecraft server version|Loading Minecraft \S+ with/i;
const PROBLEM = /Could not load|Error occurred while enabling|Failed to (load|enable|start)|InvalidConfiguration|YAMLException|ScannerException|ParserException|Cannot load|[\s/](ERROR|SEVERE)\]|\] Disabling \S+ v/i;

/** The console's lines that came after `before` was read; both are its last lines at the time. */
export function linesSince(before: string[], after: string[]): string[] {
  const last = before.slice(-5);
  // The first match: a few old lines too many are better than hiding new ones that look the same.
  for (let at = last.length; last.length && at <= after.length; at++) {
    if (last.every((l, i) => l === after[at - last.length + i])) return after.slice(at);
  }
  return after;
}

/** The console's lines about something that went wrong since the server's last start. */
export function startProblems(lines: string[]): string[] {
  const from = lines.findLastIndex((l) => START.test(l));
  return [...new Set(lines.slice(from + 1).filter((l) => PROBLEM.test(l)).map((l) => l.trim().slice(0, 250)))].slice(0, 12);
}
