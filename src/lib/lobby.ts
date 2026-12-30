import "server-only";
import { after } from "next/server";
import { db } from "./db";
import { messages, format } from "@/i18n/messages";
import { defaultLocale, isLocale } from "@/i18n/config";
import { BRAND_NAME } from "./brand";
import { buttonMail, sendMail } from "./mail";
import { sendPush } from "./push";
import { hit, isLimited } from "./rateLimit";
import { addressLabel } from "./servers";
import { timeFormat } from "./support";
import { censor } from "./profanity";
import { checkName, cleanMessage, type LobbyTextError, type NameError } from "./lobbyFilter";
import { isReaction, REACTIONS, taggedNames, type Reaction } from "./lobbyTags";

// The players' chat ("Czat graczy"): one room next to the help chat where
// every signed-in user can talk, recommend their servers and swap tips about
// mods. Players show by a nickname they pick, never by email. Most of them are
// young and there's one admin, so it guards itself: contact details and
// outside links are refused (lobbyFilter.ts), there's a rate limit, anyone can
// report a message, a message reported by LOBBY_HIDE_REPORTS people hides
// until an admin looks, and an admin can delete messages, mute people and
// switch the whole chat off. Open chats poll /api/lobby.
// A message can answer another, tag people with "@nick" and get emoji reactions;
// whoever it's for (LobbyPing) sees a number on the help bubble and gets a phone
// notification if they turned those on.

/** How many of the latest messages the chat shows. */
export const LOBBY_SHOWN = 80;
/** Messages older than this are deleted for good (the privacy policy says so). */
export const LOBBY_KEEP_DAYS = 90;
/** Reports from this many different people hide a message until an admin decides. */
export const LOBBY_HIDE_REPORTS = 3;
/** Per user: at most `count` messages a minute, and `gapMs` between two. */
export const LOBBY_RATE = { count: 5, windowMs: 60_000, gapMs: 3000 };
/** Shared servers per user, so the chat doesn't turn into adverts. */
export const SHARE_RATE = { count: 3, windowMs: 10 * 60_000 };
/** Reports per user, so nobody can bury the admin in them. */
const REPORT_RATE = { count: 10, windowMs: 60 * 60_000 };
/** Reactions per user. */
const REACT_RATE = { count: 30, windowMs: 60_000 };
/** Phone notifications about tags and answers: from one person to another, and to one person in all. */
const PUSH_FROM_RATE = { count: 1, windowMs: 5 * 60_000 };
const PUSH_TO_RATE = { count: 6, windowMs: 60 * 60_000 };
/** Someone who polled this recently is looking at the chat and needs no notification. */
const LOOKING_MS = 15_000;
/** How much of a message its answers quote. */
const QUOTE_LENGTH = 120;
/** A poll asks again from this long before the last one, for what was being saved just then. */
const OVERLAP_MS = 3000;
/** Someone who polled this recently counts as in the chat. */
const ONLINE_MS = 60_000;
/** A mute "for good". */
export const FOREVER = new Date("9999-12-31T00:00:00Z");
/** Report reasons people pick from. */
export const REPORT_REASONS = ["rude", "spam", "personal", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export type LobbyMessage = {
  id: string;
  author: string;
  /** Written by an admin. */
  admin?: true;
  /** Written by the viewer. */
  own?: true;
  /** The author's account, only for admins (to mute them). */
  uid?: string;
  body: string;
  /** ISO time, for ordering and polling. */
  at: string;
  /** The time as people read it, in Polish time. */
  time: string;
  /** A server its owner shared. */
  server?: { name: string; address: string };
  /** The message this one answers; `gone` once it was removed. */
  reply?: LobbyQuote;
  /** Nicknames really tagged in `body`, to colour them. */
  tags?: string[];
  /** Tags the viewer or answers them. */
  forMe?: true;
  reactions?: LobbyReactions;
};

export type LobbyQuote = { id: string; author: string; own?: true; text: string; gone?: true };

/** The emojis under a message in the order of REACTIONS, with who gave each (the first few). */
export type LobbyReactions = { emoji: Reaction; n: number; by: string[]; mine?: true }[];

export type LobbyMe = {
  /** The viewer's nickname, or null until they pick one. */
  name: string | null;
  /** Until when the viewer is muted, as people read it, or "forever". */
  muted: string | null;
  admin: boolean;
};

export type LobbyState = {
  on: boolean;
  messages: LobbyMessage[];
  /** The next poll's `since`. */
  cursor: string;
  /** Messages removed since the poll's `since`, which open chats drop. */
  deleted?: string[];
  me: LobbyMe;
  /** How many people have the chat open. */
  online: number;
  /** The viewer's own servers, for "Wklej mój serwer" (only on the first load). */
  servers?: { id: string; name: string; address: string }[];
};

export type LobbyError = LobbyTextError | NameError | "off" | "muted" | "noName" | "tooFast" | "tooMany" | "repeat" | "shareTooMany" | "server" | "nameTaken" | "replyGone" | "signedOut";

// Kept in memory, like the admin's presence (src/lib/presence.ts): the site runs as one process.
const store = globalThis as unknown as {
  lobbySeen?: Map<string, number>;
  lobbySweptAt?: number;
  lobbyMailedAt?: number;
  lobbySwitch?: { on: boolean; at: number };
};
const seen = (store.lobbySeen ??= new Map());

function markSeen(userId: string) {
  const now = Date.now();
  seen.set(userId, now);
  for (const [id, at] of seen) if (now - at > ONLINE_MS) seen.delete(id);
}

/** Deletes messages past LOBBY_KEEP_DAYS, at most once an hour (their reports go with them). */
function sweepOld() {
  const now = Date.now();
  if (store.lobbySweptAt && now - store.lobbySweptAt < 60 * 60_000) return;
  store.lobbySweptAt = now;
  after(() =>
    db.lobbyMessage
      .deleteMany({ where: { createdAt: { lt: new Date(now - LOBBY_KEEP_DAYS * 24 * 60 * 60_000) } } })
      .catch((err) => console.error("lobby: sweeping old messages failed", err)),
  );
}

/**
 * Whether the players' chat is on. Every page asks (for the help bubble's
 * tab), so the answer is kept for 30 seconds. Never breaks a page: on a
 * database error it counts as off.
 */
export async function lobbyOn() {
  const cached = store.lobbySwitch;
  if (cached && Date.now() - cached.at < 30_000) return cached.on;
  try {
    const on = (await db.lobbySwitch.findUnique({ where: { id: 1 } }))?.enabled ?? true;
    store.lobbySwitch = { on, at: Date.now() };
    return on;
  } catch (err) {
    console.error("lobby: reading the switch failed", err);
    return false;
  }
}

export async function setLobbyOn(enabled: boolean) {
  await db.lobbySwitch.upsert({ where: { id: 1 }, create: { id: 1, enabled }, update: { enabled } });
  store.lobbySwitch = { on: enabled, at: Date.now() };
}

type Row = {
  id: string;
  userId: string;
  fromAdmin: boolean;
  body: string;
  serverName: string | null;
  serverAddress: string | null;
  createdAt: Date;
  user: { chatName: string | null };
  replyTo: { id: string; userId: string; body: string; serverName: string | null; deletedAt: Date | null; user: { chatName: string | null } } | null;
  reactions: { emoji: string; userId: string; user: { chatName: string | null } }[];
  pings: { userId: string; name: string | null }[];
};

function toQuote(row: NonNullable<Row["replyTo"]>, viewerId: string): LobbyQuote {
  if (row.deletedAt) return { id: row.id, author: "", text: "", gone: true };
  const text = [...(row.body || row.serverName || "").replace(/\s+/g, " ")];
  return {
    id: row.id,
    author: row.user.chatName ?? "?",
    ...(row.userId === viewerId ? { own: true as const } : {}),
    text: text.length > QUOTE_LENGTH ? `${text.slice(0, QUOTE_LENGTH).join("")}…` : text.join(""),
  };
}

function toReactions(rows: Row["reactions"], viewerId: string): LobbyReactions {
  return REACTIONS.flatMap((emoji) => {
    const given = rows.filter((r) => r.emoji === emoji);
    if (!given.length) return [];
    return {
      emoji,
      n: given.length,
      by: given.slice(0, 10).map((r) => r.user.chatName ?? "?"),
      ...(given.some((r) => r.userId === viewerId) ? { mine: true as const } : {}),
    };
  });
}

function toMessage(row: Row, viewerId: string, admin: boolean, time: (d: Date) => string): LobbyMessage {
  const tags = row.pings.flatMap((p) => p.name ?? []);
  return {
    id: row.id,
    author: row.user.chatName ?? "?",
    ...(row.fromAdmin ? { admin: true as const } : {}),
    ...(row.userId === viewerId ? { own: true as const } : {}),
    ...(admin ? { uid: row.userId } : {}),
    body: row.body,
    at: row.createdAt.toISOString(),
    time: time(row.createdAt),
    ...(row.serverName && row.serverAddress ? { server: { name: row.serverName, address: row.serverAddress } } : {}),
    ...(row.replyTo ? { reply: toQuote(row.replyTo, viewerId) } : {}),
    ...(tags.length ? { tags } : {}),
    ...(row.pings.some((p) => p.userId === viewerId) ? { forMe: true as const } : {}),
    ...(row.reactions.length ? { reactions: toReactions(row.reactions, viewerId) } : {}),
  };
}

const ROW = {
  id: true,
  userId: true,
  fromAdmin: true,
  body: true,
  serverName: true,
  serverAddress: true,
  createdAt: true,
  user: { select: { chatName: true } },
  replyTo: { select: { id: true, userId: true, body: true, serverName: true, deletedAt: true, user: { select: { chatName: true } } } },
  reactions: { orderBy: { createdAt: "asc" }, select: { emoji: true, userId: true, user: { select: { chatName: true } } } },
  pings: { select: { userId: true, name: true } },
} as const;

function mutedLabel(until: Date | null, locale: string) {
  if (!until || until <= new Date()) return null;
  if (until >= FOREVER) return "forever";
  return timeFormat(locale)(until);
}

/** The chat as the viewer sees it: the latest messages (or those new or changed from `since` on). */
export async function readLobby(viewerId: string, admin: boolean, locale: string, since?: Date): Promise<LobbyState> {
  const cursor = new Date(Date.now() - OVERLAP_MS).toISOString();
  markSeen(viewerId);
  sweepOld();
  after(() => markPingsSeen(viewerId));
  const [on, rows, gone, me, servers] = await Promise.all([
    lobbyOn(),
    db.lobbyMessage.findMany({
      where: { deletedAt: null, ...(since ? { OR: [{ createdAt: { gte: since } }, { touchedAt: { gte: since } }] } : {}) },
      orderBy: { createdAt: "desc" },
      take: LOBBY_SHOWN,
      select: ROW,
    }),
    since ? db.lobbyMessage.findMany({ where: { deletedAt: { gte: since } }, select: { id: true } }) : [],
    db.user.findUnique({ where: { id: viewerId }, select: { chatName: true, chatMutedUntil: true } }),
    since ? null : db.server.findMany({ where: { ownerId: viewerId }, orderBy: { createdAt: "asc" }, take: 20 }),
  ]);
  const time = timeFormat(locale);
  return {
    on,
    messages: rows.reverse().map((r) => toMessage(r, viewerId, admin, time)),
    cursor,
    ...(since ? { deleted: gone.map((g) => g.id) } : {}),
    me: { name: me?.chatName ?? null, muted: mutedLabel(me?.chatMutedUntil ?? null, locale), admin },
    online: seen.size,
    ...(servers ? { servers: servers.map((s) => ({ id: s.id, name: censor(s.name), address: addressLabel(s) })) } : {}),
  };
}

/** The viewer has the chat open: the tags and answers for them are seen. */
async function markPingsSeen(userId: string) {
  try {
    await db.lobbyPing.updateMany({ where: { userId, seenAt: null }, data: { seenAt: new Date() } });
  } catch (err) {
    console.error("lobby: marking tags seen failed", err);
  }
}

/** How many messages tagged the user or answered them since they last had the chat open. */
export async function unseenPings(userId: string) {
  try {
    if (!(await lobbyOn())) return 0;
    return await db.lobbyPing.count({ where: { userId, seenAt: null, message: { deletedAt: null } } });
  } catch {
    return 0;
  }
}

/** Nicknames starting with `typed` of people who wrote in the chat, for the list under "@". */
export async function lobbyPeople(viewerId: string, typed: string): Promise<string[]> {
  if (!/^[A-Za-z0-9_]{1,16}$/.test(typed)) return [];
  const key = `lobby:people:${viewerId}`;
  if (isLimited(key, 60, 60_000)) return [];
  hit(key);
  const rows = await db.user.findMany({
    // "_" would match any letter.
    where: { chatNameKey: { startsWith: typed.toLowerCase().replace(/_/g, "\\_") }, id: { not: viewerId }, lobbyMessages: { some: { deletedAt: null } } },
    orderBy: { chatNameKey: "asc" },
    take: 6,
    select: { chatName: true },
  });
  return rows.flatMap((u) => u.chatName ?? []);
}

/** Picks (or changes) the viewer's nickname. */
export async function setChatName(userId: string, admin: boolean, raw: string): Promise<{ ok: true; name: string } | { ok: false; error: LobbyError }> {
  const checked = checkName(String(raw), admin);
  if (!checked.ok) return checked;
  const key = checked.name.toLowerCase();
  const taken = await db.user.findFirst({ where: { chatNameKey: key, id: { not: userId } }, select: { id: true } });
  if (taken) return { ok: false, error: "nameTaken" };
  try {
    await db.user.update({ where: { id: userId }, data: { chatName: checked.name, chatNameKey: key } });
  } catch {
    return { ok: false, error: "nameTaken" }; // picked by someone else a moment ago
  }
  return { ok: true, name: checked.name };
}

export type PostResult = { ok: true; message: LobbyMessage } | { ok: false; error: LobbyError };

/** Posts a message to the players' chat, with one of the author's servers if they chose to share it, or as an answer to another. */
export async function postLobby(
  userId: string,
  admin: boolean,
  raw: string,
  locale: string,
  { serverId, replyToId }: { serverId?: string; replyToId?: string } = {},
): Promise<PostResult> {
  const cleaned = cleanMessage(String(raw), !!serverId);
  if (!cleaned.ok) return cleaned;
  const [on, user] = await Promise.all([
    lobbyOn(),
    db.user.findUnique({ where: { id: userId }, select: { chatName: true, chatMutedUntil: true, deletedAt: true } }),
  ]);
  if (!user || user.deletedAt) return { ok: false, error: "signedOut" };
  if (!on && !admin) return { ok: false, error: "off" };
  if (!user.chatName) return { ok: false, error: "noName" };
  if (user.chatMutedUntil && user.chatMutedUntil > new Date()) return { ok: false, error: "muted" };

  let server: { name: string; address: string } | null = null;
  if (serverId) {
    const s = await db.server.findFirst({ where: { id: String(serverId), ownerId: userId } });
    if (!s) return { ok: false, error: "server" };
    server = { name: censor(s.name).slice(0, 60), address: addressLabel(s) };
  }

  const replyTo = replyToId
    ? await db.lobbyMessage.findFirst({ where: { id: replyToId, deletedAt: null }, select: { id: true, userId: true } })
    : null;
  if (replyToId && !replyTo) return { ok: false, error: "replyGone" };

  if (!admin) {
    const gapKey = `lobby:gap:${userId}`;
    const minuteKey = `lobby:min:${userId}`;
    if (isLimited(gapKey, 1, LOBBY_RATE.gapMs)) return { ok: false, error: "tooFast" };
    if (isLimited(minuteKey, LOBBY_RATE.count, LOBBY_RATE.windowMs)) return { ok: false, error: "tooMany" };
    if (server && isLimited(`lobby:share:${userId}`, SHARE_RATE.count, SHARE_RATE.windowMs)) return { ok: false, error: "shareTooMany" };
    // The same text twice within a few minutes is spam.
    const last = await db.lobbyMessage.findFirst({
      where: { userId, createdAt: { gte: new Date(Date.now() - 5 * 60_000) } },
      orderBy: { createdAt: "desc" },
      select: { body: true, serverName: true, replyToId: true },
    });
    if (last && cleaned.text && last.replyToId === (replyTo?.id ?? null) && last.body.toLowerCase() === cleaned.text.toLowerCase() && !!last.serverName === !!server) {
      return { ok: false, error: "repeat" };
    }
    hit(gapKey);
    hit(minuteKey);
    if (server) hit(`lobby:share:${userId}`);
  }

  // Who it's for: the people tagged in it and the author of the message it answers.
  const names = taggedNames(cleaned.text);
  const tagged = names.length
    ? await db.user.findMany({ where: { chatNameKey: { in: names }, id: { not: userId }, deletedAt: null }, select: { id: true, chatName: true } })
    : [];
  const pings: { userId: string; name: string | null }[] = tagged.map((u) => ({ userId: u.id, name: u.chatName }));
  if (replyTo && replyTo.userId !== userId && !tagged.some((u) => u.id === replyTo.userId)) pings.push({ userId: replyTo.userId, name: null });

  const row = await db.lobbyMessage.create({
    data: {
      userId,
      fromAdmin: admin,
      body: cleaned.text,
      createdAt: new Date(), // by the clock the polls go by
      ...(server && serverId ? { serverId, serverName: server.name, serverAddress: server.address } : {}),
      ...(replyTo ? { replyToId: replyTo.id } : {}),
      ...(pings.length ? { pings: { create: pings } } : {}),
    },
    select: ROW,
  });
  markSeen(userId);
  if (pings.length) after(() => notifyPinged(userId, user.chatName!, cleaned.text || server?.name || "", pings));
  return { ok: true, message: toMessage(row, userId, admin, timeFormat(locale)) };
}

/** Phone notifications for people tagged or answered who aren't looking at the chat, at most one from the same person every few minutes. */
async function notifyPinged(fromId: string, author: string, text: string, pings: { userId: string; name: string | null }[]) {
  const away = pings.filter((p) => {
    if (Date.now() - (seen.get(p.userId) ?? 0) < LOOKING_MS) return false;
    const from = `lobby:push:${fromId}:${p.userId}`;
    const to = `lobby:push:${p.userId}`;
    if (isLimited(from, PUSH_FROM_RATE.count, PUSH_FROM_RATE.windowMs) || isLimited(to, PUSH_TO_RATE.count, PUSH_TO_RATE.windowMs)) return false;
    hit(from);
    hit(to);
    return true;
  });
  if (!away.length) return;
  try {
    const users = await db.user.findMany({ where: { id: { in: away.map((p) => p.userId) } }, select: { id: true, locale: true } });
    await Promise.all(
      users.map((u) => {
        const t = messages[isLocale(u.locale) ? u.locale : defaultLocale].lobby.push;
        const tagged = away.find((p) => p.userId === u.id)?.name;
        return sendPush([u.id], { title: format(tagged ? t.tagged : t.answered, { name: author }), body: text.slice(0, 160), url: `${process.env.APP_URL ?? "http://localhost:3000"}/dashboard/chat` });
      }),
    );
  } catch (err) {
    console.error("lobby: notifying tagged people failed", err);
  }
}

export type ReactResult = { ok: true; reactions: LobbyReactions } | { ok: false; error: LobbyError | "gone" };

/** Puts the user's emoji under a message, instead of the one they had there; null takes it back. */
export async function reactLobby(userId: string, admin: boolean, messageId: string, emoji: string | null): Promise<ReactResult> {
  if (emoji !== null && !isReaction(emoji)) return { ok: false, error: "gone" };
  const [on, user, message] = await Promise.all([
    lobbyOn(),
    db.user.findUnique({ where: { id: userId }, select: { chatName: true, chatMutedUntil: true, deletedAt: true } }),
    db.lobbyMessage.findFirst({ where: { id: messageId, deletedAt: null }, select: { id: true } }),
  ]);
  if (!user || user.deletedAt) return { ok: false, error: "signedOut" };
  if (!on && !admin) return { ok: false, error: "off" };
  if (!user.chatName) return { ok: false, error: "noName" };
  if (user.chatMutedUntil && user.chatMutedUntil > new Date()) return { ok: false, error: "muted" };
  if (!message) return { ok: false, error: "gone" };
  const key = `lobby:react:${userId}`;
  if (isLimited(key, REACT_RATE.count, REACT_RATE.windowMs)) return { ok: false, error: "tooFast" };
  hit(key);

  const own = { messageId_userId: { messageId, userId } };
  await db.$transaction([
    emoji
      ? db.lobbyReaction.upsert({ where: own, create: { messageId, userId, emoji }, update: { emoji } })
      : db.lobbyReaction.deleteMany({ where: { messageId, userId } }),
    db.lobbyMessage.update({ where: { id: messageId }, data: { touchedAt: new Date() } }),
  ]);
  const rows = await db.lobbyReaction.findMany({ where: { messageId }, ...ROW.reactions });
  return { ok: true, reactions: toReactions(rows, userId) };
}

/** A user reports someone else's message. The admins hear about a message's first report. */
export async function reportLobby(userId: string, messageId: string, reason: string): Promise<{ ok: boolean; error?: "tooMany" | "notFound" }> {
  const why = (REPORT_REASONS as readonly string[]).includes(reason) ? reason : "other";
  const message = await db.lobbyMessage.findFirst({ where: { id: String(messageId), deletedAt: null }, select: { id: true, userId: true, body: true, user: { select: { chatName: true } } } });
  if (!message || message.userId === userId) return { ok: false, error: "notFound" };
  const key = `lobby:report:${userId}`;
  if (isLimited(key, REPORT_RATE.count, REPORT_RATE.windowMs)) return { ok: false, error: "tooMany" };
  hit(key);
  const created = await db.lobbyReport
    .create({ data: { messageId: message.id, reporterId: userId, reason: why } })
    .then(() => true)
    .catch(() => false); // reported it before: nothing more to do
  if (!created) return { ok: true };

  const open = await db.lobbyReport.count({ where: { messageId: message.id, resolvedAt: null } });
  if (open >= LOBBY_HIDE_REPORTS) {
    await db.lobbyMessage.updateMany({ where: { id: message.id, deletedAt: null }, data: { deletedAt: new Date(), hiddenByReports: true } });
  }
  if (open === 1 || open === LOBBY_HIDE_REPORTS) after(() => notifyAdmins(message.user.chatName ?? "?", message.body, why, open >= LOBBY_HIDE_REPORTS));
  return { ok: true };
}

/** Tells the admins about a report: a phone notification always, an email at most every 10 minutes. */
async function notifyAdmins(author: string, body: string, reason: string, hidden: boolean) {
  const admins = await db.user.findMany({ where: { admin: true }, select: { id: true, email: true, locale: true } });
  const app = process.env.APP_URL ?? "http://localhost:3000";
  const url = `${app}/admin/chat`;
  const mail = Date.now() - (store.lobbyMailedAt ?? 0) > 10 * 60_000;
  if (mail) store.lobbyMailedAt = Date.now();
  for (const to of admins) {
    const t = messages[isLocale(to.locale) ? to.locale : defaultLocale];
    const m = t.lobby.mail;
    const subject = format(hidden ? m.hiddenSubject : m.subject, { name: author });
    const preview = `${author}: ${body.slice(0, 300)}`;
    await sendPush([to.id], { title: subject, body: preview.slice(0, 160), url });
    if (!mail) continue;
    try {
      await sendMail(
        buttonMail({
          to: to.email,
          subject,
          paragraphs: [format(m.intro, { reason: t.lobby.reasons[reason as ReportReason] ?? reason }), preview],
          button: m.button,
          url,
          footer: format(t.planMail.footer, { brand: BRAND_NAME, contact: `${app}/kontakt` }),
        }),
      );
    } catch (err) {
      console.error("[mail] players' chat report email failed:", err);
    }
  }
}

// ---- Admin side ----

/** An admin deletes a message; its reports count as handled. */
export async function removeLobbyMessage(messageId: string) {
  const now = new Date();
  await db.$transaction([
    db.lobbyMessage.updateMany({ where: { id: messageId }, data: { deletedAt: now, body: "", serverName: null, serverAddress: null } }),
    db.lobbyReport.updateMany({ where: { messageId, resolvedAt: null }, data: { resolvedAt: now } }),
  ]);
}

/** An admin found nothing wrong: the reports are closed and a message hidden by them comes back. */
export async function keepLobbyMessage(messageId: string) {
  await db.$transaction([
    db.lobbyReport.updateMany({ where: { messageId, resolvedAt: null }, data: { resolvedAt: new Date() } }),
    db.lobbyMessage.updateMany({ where: { id: messageId, hiddenByReports: true }, data: { deletedAt: null, hiddenByReports: false } }),
  ]);
}

/** Mutes a user for `hours`, or for good with null. Admins can't be muted. */
export async function muteUser(userId: string, hours: number | null) {
  const until = hours === null ? FOREVER : new Date(Date.now() + hours * 60 * 60_000);
  await db.user.updateMany({ where: { id: userId, admin: false }, data: { chatMutedUntil: until } });
}

export async function unmuteUser(userId: string) {
  await db.user.updateMany({ where: { id: userId }, data: { chatMutedUntil: null } });
}

/** Takes a rude nickname away: the user has to pick another before writing again. */
export async function resetChatName(userId: string) {
  await db.user.updateMany({ where: { id: userId, admin: false }, data: { chatName: null, chatNameKey: null } });
}

/** Deletes everything a user wrote in the players' chat (an admin's "remove all", or their account going). */
export async function removeAllBy(userId: string) {
  const ids = (await db.lobbyMessage.findMany({ where: { userId, deletedAt: null }, select: { id: true } })).map((m) => m.id);
  const now = new Date();
  await db.$transaction([
    db.lobbyMessage.updateMany({ where: { id: { in: ids } }, data: { deletedAt: now, body: "", serverName: null, serverAddress: null } }),
    db.lobbyReport.updateMany({ where: { messageId: { in: ids }, resolvedAt: null }, data: { resolvedAt: now } }),
  ]);
  return ids.length;
}

/** Open reports, one entry per message with who reported it and why. */
export async function openReports(locale: string) {
  const rows = await db.lobbyMessage.findMany({
    where: { reports: { some: { resolvedAt: null } } },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      ...ROW,
      hiddenByReports: true,
      user: { select: { chatName: true, email: true, chatMutedUntil: true } },
      reports: { where: { resolvedAt: null }, orderBy: { createdAt: "asc" }, select: { reason: true, createdAt: true, reporter: { select: { chatName: true } } } },
    },
  });
  const time = timeFormat(locale);
  return rows.map((r) => ({
    id: r.id,
    userId: r.userId,
    author: r.user.chatName ?? "?",
    email: r.user.email,
    muted: mutedLabel(r.user.chatMutedUntil, locale),
    body: r.body,
    server: r.serverName && r.serverAddress ? `${r.serverName} (${r.serverAddress})` : null,
    time: time(r.createdAt),
    hidden: r.hiddenByReports,
    reports: r.reports.map((p) => ({ reason: p.reason as ReportReason, by: p.reporter.chatName ?? "?", time: time(p.createdAt) })),
  }));
}

/** How many messages wait for an admin's look, for the admin tab's badge. */
export async function openReportCount() {
  try {
    return await db.lobbyMessage.count({ where: { reports: { some: { resolvedAt: null } } } });
  } catch {
    return 0;
  }
}

/** Users muted right now. */
export async function mutedUsers(locale: string) {
  const rows = await db.user.findMany({
    where: { chatMutedUntil: { gt: new Date() } },
    orderBy: { chatMutedUntil: "asc" },
    select: { id: true, email: true, chatName: true, chatMutedUntil: true },
  });
  return rows.map((u) => ({ id: u.id, email: u.email, name: u.chatName, until: mutedLabel(u.chatMutedUntil, locale) }));
}
