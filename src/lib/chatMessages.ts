// What both chats share (the help chat in src/lib/support.ts, the players' in
// src/lib/lobby.ts): emoji reactions, quotes, and the list an open window keeps.

/** The emojis people can put under a message. */
export const REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🔥"] as const;
export type Reaction = (typeof REACTIONS)[number];

export function isReaction(value: unknown): value is Reaction {
  return (REACTIONS as readonly unknown[]).includes(value);
}

/** The emojis under a message in the order of REACTIONS, with who gave each (the first few). */
export type Reactions = { emoji: Reaction; n: number; by: string[]; mine?: true }[];

/** How much of a message its answers quote. */
const QUOTE_LENGTH = 120;

/** A message's text as its answers quote it: on one line and not too long. */
export function quoteText(text: string) {
  const chars = [...text.replace(/\s+/g, " ")];
  return chars.length > QUOTE_LENGTH ? `${chars.slice(0, QUOTE_LENGTH).join("")}…` : chars.join("");
}

type Message = { id: string; at: string; reply?: { id: string; text: string; gone?: true } };

/** The list with these messages added or replaced, by time. */
export function mergeMessages<M extends Message>(list: M[], more: M[]): M[] {
  const byId = new Map(list.map((m) => [m.id, m]));
  for (const m of more) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => a.at.localeCompare(b.at));
}

/**
 * What a poll brought: new messages, and older ones whose reactions changed. A list
 * of `full` messages starts somewhere in the middle, so what's from before it stays out.
 */
export function updateMessages<M extends Message>(list: M[], more: M[], full: number): M[] {
  const known = new Set(list.map((m) => m.id));
  return mergeMessages(list, more.filter((m) => list.length < full || known.has(m.id) || m.at >= list[0].at));
}

/** The list without these messages; answers to them no longer quote them. */
export function dropMessages<M extends Message>(list: M[], gone: Set<string>): M[] {
  if (!gone.size) return list;
  return list
    .filter((m) => !gone.has(m.id))
    .map((m) => (m.reply && gone.has(m.reply.id) ? { ...m, reply: { ...m.reply, text: "", gone: true as const } } : m));
}
