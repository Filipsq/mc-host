import "server-only";
import type { Server } from "@prisma/client";
import * as agent from "@/lib/agent";
import { AgentError } from "@/lib/agent";
import { canChangeFiles, EDIT_MAX_BYTES, fileError } from "@/lib/files";
import { brokenBy, COPIES_DIR, cleanFilePath, type Edit, filePart, HIDDEN, isPrivateFile, replaceEach, whyNotWritable } from "@/lib/assistantFiles";
import { logServerEvent } from "@/lib/serverEvents";

// The assistant's hands in the server's files: it reads and changes the text
// ones (plugin configs, scripts, data packs), nothing else. Every file it
// changes is first copied to kopie-asystenta/<time>/, where the owner finds it
// in Files. It never deletes anything. The caller has checked that the user is
// the server's owner or an admin.

const BAD_PATH = "That path doesn't lead to a place in the server's folder.";
const PRIVATE = "That file belongs to the hosting platform.";
const WRITE_MAX = 200_000; // characters

const why = (err: unknown) => {
  const error = fileError(err);
  return error === "notFound" ? "There's no such file or folder. Look with list_files or find_files." : error === "busy" ? "A backup or restore is running; try again in a moment." : `Failed: ${error}`;
};

/** The file's text, or why it can't be read as text. */
async function readText(id: string, path: string): Promise<{ text: string } | { problem: string; missing?: boolean }> {
  try {
    const res = await agent.openFile(id, path, { max: EDIT_MAX_BYTES });
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.includes(0)) return { problem: "That's not a text file." };
    return { text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) };
  } catch (err) {
    if (err instanceof TypeError) return { problem: "That's not a text file." };
    if (err instanceof AgentError && err.status === 413) return { problem: "The file is over 1 MB, too big to read here." };
    return { problem: why(err), missing: err instanceof AgentError && err.status === 404 };
  }
}

export async function listFilesText(server: Server, input: string) {
  const path = cleanFilePath(input);
  if (!path) return BAD_PATH;
  if (isPrivateFile(path)) return PRIVATE;
  try {
    const { entries, truncated } = await agent.listFiles(server.id, path);
    const shown = entries.filter((e) => !isPrivateFile(path === "." ? e.name : `${path}/${e.name}`)).slice(0, 200);
    if (!shown.length) return "The folder is empty.";
    return shown.map((e) => (e.type === "dir" ? `${e.name}/` : `${e.name} (${e.size} B)`)).join("\n") + (truncated || entries.length > 200 ? "\n(and more)" : "");
  } catch (err) {
    return why(err);
  }
}

export async function findFilesText(server: Server, query: string) {
  try {
    const { hits, truncated } = await agent.searchFiles(server.id, query.trim().slice(0, 100));
    const shown = hits.filter((h) => !isPrivateFile(h.path)).slice(0, 60);
    return shown.length ? shown.map((h) => (h.type === "dir" ? `${h.path}/` : h.path)).join("\n") + (truncated || hits.length > 60 ? "\n(and more)" : "") : "No file or folder has that in its name.";
  } catch (err) {
    return why(err);
  }
}

export async function readFileText(server: Server, input: string, part: { find?: string; fromLine?: number }) {
  const path = cleanFilePath(input);
  if (!path || path === ".") return BAD_PATH;
  if (isPrivateFile(path)) return PRIVATE;
  const got = await readText(server.id, path);
  return "problem" in got ? got.problem : filePart(got.text, part);
}

/** Saves the text, with the file's earlier version kept first; returns what to tell the model. */
async function save(server: Server, path: string, before: string | null, text: string, stamp: string) {
  if (before === text) return "Nothing to change: the file already is like that.";
  const broken = brokenBy(path, before, text);
  if (broken) return `Not saved, nothing changed: the file wouldn't be valid any more, so the plugin couldn't read it. ${broken}`;
  try {
    if (before !== null) {
      const copy = `${COPIES_DIR}/${stamp}/${path}`;
      // The first change of a request keeps the owner's version; later ones mustn't cover it.
      const kept = await readText(server.id, copy);
      if ("problem" in kept) {
        if (!kept.missing) return `Not saved, the copy of the old version couldn't be checked: ${kept.problem}`;
        await agent.writeFile(server.id, copy, before);
      }
    }
    await agent.writeFile(server.id, path, text);
  } catch (err) {
    return `Not saved. ${why(err)}`;
  }
  await logServerEvent(server, "fileEdit", `${path} (asystent AI)`);
  return `Saved ${path}.${before !== null ? ` The earlier version is in ${COPIES_DIR}/${stamp}/${path}.` : ""} It works after the plugin's reload command or a restart; check it then.`;
}

function writable(server: Server, input: string): { path: string } | { problem: string } {
  const path = cleanFilePath(input);
  if (!path) return { problem: BAD_PATH };
  if (!canChangeFiles(server)) return { problem: "The server isn't paid for, so its files can't be changed." };
  const no = whyNotWritable(path);
  return no ? { problem: no } : { path };
}

export async function editFileText(server: Server, input: string, edits: Edit[], stamp: string) {
  const at = writable(server, input);
  if ("problem" in at) return at.problem;
  if (!edits.length) return "Not changed: no edits given.";
  const got = await readText(server.id, at.path);
  if ("problem" in got) return got.problem;
  const { text, made, problems } = replaceEach(got.text, edits);
  const left = problems.length ? `\nNot made:\n${problems.join("\n")}` : "";
  return made ? `${await save(server, at.path, got.text, text, stamp)}${left}` : `Not changed.${left}`;
}

export async function writeFileText(server: Server, input: string, content: string, append: boolean, stamp: string) {
  const at = writable(server, input);
  if ("problem" in at) return at.problem;
  if (content.length > WRITE_MAX) return "Not saved: too long.";
  if (content.includes(HIDDEN)) return `Not saved: ${HIDDEN} stands for a password or key that would be lost. Use edit_file on the other lines.`;
  const got = await readText(server.id, at.path);
  if ("problem" in got && !got.missing) return `Not saved: ${got.problem}`;
  const before = "text" in got ? got.text : null;
  const text = append && before ? `${before}${before.endsWith("\n") ? "" : "\n"}${content}` : content;
  return save(server, at.path, before, text, stamp);
}

/** Puts back an earlier version kept by save(). */
export async function restoreFileText(server: Server, copyInput: string, stamp: string) {
  const copy = cleanFilePath(copyInput);
  const path = copy?.match(new RegExp(`^${COPIES_DIR}/[^/]+/(.+)$`))?.[1];
  if (!copy || !path) return `Give the copy's full path, like ${COPIES_DIR}/<time>/plugins/X/config.yml.`;
  const at = writable(server, path);
  if ("problem" in at) return at.problem;
  const [kept, now] = await Promise.all([readText(server.id, copy), readText(server.id, at.path)]);
  if ("problem" in kept) return kept.problem;
  if ("problem" in now && !now.missing) return now.problem;
  return save(server, at.path, "text" in now ? now.text : null, kept.text, stamp);
}
