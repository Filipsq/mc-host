// "@nick" and emoji reactions in the players' chat, shared by the site (src/lib/lobby.ts)
// and the chat window (src/components/LobbyChat.tsx).

/** The emojis people can put under a message. */
export const REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🔥"] as const;
export type Reaction = (typeof REACTIONS)[number];

export function isReaction(value: unknown): value is Reaction {
  return (REACTIONS as readonly unknown[]).includes(value);
}

/** At most this many people can be tagged in one message; more would only be a nuisance. */
export const TAGS_MAX = 5;

// "@" and a nickname (checkName in lobbyFilter.ts), not inside a word: "a@b" tags nobody.
const TAG = /(?<![\p{L}\p{N}_@])@([A-Za-z0-9_]{3,16})(?![\p{L}\p{N}_])/gu;

/** The nicknames tagged in the text, in lower case, each once. */
export function taggedNames(text: string): string[] {
  return [...new Set([...text.matchAll(TAG)].map((m) => m[1].toLowerCase()))].slice(0, TAGS_MAX);
}

/** The text cut into plain pieces and tags of `names` (people the message really tagged). */
export function splitTags(text: string, names: string[]): { text: string; tag?: true }[] {
  const known = new Set(names.map((n) => n.toLowerCase()));
  const parts: { text: string; tag?: true }[] = [];
  let end = 0;
  for (const m of text.matchAll(TAG)) {
    if (!known.has(m[1].toLowerCase())) continue;
    if (m.index > end) parts.push({ text: text.slice(end, m.index) });
    parts.push({ text: m[0], tag: true });
    end = m.index + m[0].length;
  }
  if (end < text.length) parts.push({ text: text.slice(end) });
  return parts;
}

/** The nickname being typed right before the cursor ("hej @Kop|" -> "Kop"), or null. */
export function typedTag(text: string, caret: number): string | null {
  return /(?:^|[^\p{L}\p{N}_@])@([A-Za-z0-9_]{0,16})$/u.exec(text.slice(0, caret))?.[1] ?? null;
}

/** The text with the nickname being typed before the cursor finished, and where the cursor goes. */
export function completeTag(text: string, caret: number, name: string): { text: string; caret: number } {
  const typed = typedTag(text, caret);
  if (typed === null) return { text, caret };
  const before = `${text.slice(0, caret - typed.length)}${name} `;
  return { text: before + text.slice(caret).replace(/^[A-Za-z0-9_]+/, "").replace(/^ /, ""), caret: before.length };
}
