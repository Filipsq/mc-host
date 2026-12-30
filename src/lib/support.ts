import "server-only";
import { after } from "next/server";
import { db } from "./db";
import { fileSize } from "./fileSize";
import { botActive, BOT_PAUSE_MS } from "./supportBotState";
import { onlyThanks } from "./onlyThanks";
import { tellSoon } from "./supportTell";
import { isReaction, quoteText, type Reaction } from "./chatMessages";
import { hit, isLimited } from "./rateLimit";
import type { Prisma } from "@prisma/client";

// The "Help" chat: each user has one conversation with the admins. The pages
// poll /api/support for new messages while they're open and visible, and whoever
// isn't looking gets an email and a phone notification (src/lib/supportTell.ts).
//
// SupportChat.waitingSince marks the chats waiting for a person's answer, which the
// admin panel lists first and counts in its menu. Only an admin's answer or their
// "Załatwione" button ends the waiting, or the bot's late answer to those very
// questions; nothing else the bot or the site sends does.

/** Who is looking at a chat: its user, or an admin answering them. */
export type Side = "user" | "staff";

export const MAX_LENGTH = 2000;
/** The most of a sent console that's kept: its newest characters. */
export const LOG_MAX = 100_000;
/** A user may send this many messages per RATE_MINUTES. */
export const RATE_COUNT = 20;
export const RATE_MINUTES = 10;
/** Pictures: the biggest file accepted, and how many a user may send per RATE_MINUTES. */
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const IMAGE_RATE_COUNT = 10;
/** Other files: the biggest accepted, and how many a user may send per RATE_MINUTES. */
export const FILE_MAX_BYTES = 15 * 1024 * 1024;
export const FILE_RATE_COUNT = 10;
/** Files live in the database on the small main machine, so a user's may add up to this much per FILE_TOTAL_DAYS. */
export const FILE_TOTAL_BYTES = 150 * 1024 * 1024;
export const FILE_TOTAL_DAYS = 30;
/** Reactions a user may give or change per minute. */
const REACT_RATE = 30;
/** The limits the chat window tells people about. */
export type ChatRate = {
  count: number;
  minutes: number;
  images: number;
  imageMb: number;
  files: number;
  fileMb: number;
  fileTotalMb: number;
  fileDays: number;
};
export const CHAT_RATE: ChatRate = {
  count: RATE_COUNT,
  minutes: RATE_MINUTES,
  images: IMAGE_RATE_COUNT,
  imageMb: IMAGE_MAX_BYTES / 1024 / 1024,
  files: FILE_RATE_COUNT,
  fileMb: FILE_MAX_BYTES / 1024 / 1024,
  fileTotalMb: FILE_TOTAL_BYTES / 1024 / 1024,
  fileDays: FILE_TOTAL_DAYS,
};
/** How many of the latest messages a chat shows. */
export const SHOWN = 200;

export type ChatMessage = {
  id: string;
  body: string;
  fromStaff: boolean;
  /** Written by the support bot rather than an admin. */
  bot?: true;
  /** ISO time, for ordering and polling. */
  at: string;
  /** The time as people read it, in Polish time. */
  time: string;
  /** Where the attached picture loads from, if there is one. */
  image?: string;
  /** Another attached file, to download. `size` is as people read it. */
  file?: { url: string; name: string; size: string };
  /** A server console the user sent from its console page. */
  log?: { text: string; server: string };
  /** The message this one answers; `gone` once an admin deleted it. */
  reply?: ChatQuote;
  /** The emoji each side put under it. */
  reactions?: { user?: Reaction; staff?: Reaction };
};

export type ChatQuote = { id: string; fromStaff: boolean; bot?: true; text: string; /** Only a picture: nothing to quote. */ photo?: true; gone?: true };

/** `deleted` lists messages an admin removed since the poll's `since`, which open chats drop. */
export type ChatState = { messages: ChatMessage[]; seenAt: string | null; deleted?: string[]; bot?: BotState };

/**
 * The support bot as the user's chat shows it: whether it answers here
 * (`on`), and whether it's writing an answer right now.
 */
export type BotState = { on: boolean; waiting: boolean; /** The bot is on, but a person has this chat for now. */ person?: boolean };

export const imageUrl = (id: string) => `/api/support/image/${id}`;

/** What a message shows of its file (everything but the bytes). */
const FILE_FIELDS = { id: true, name: true, size: true } as const;
const fileLink = (f: { id: string; name: string; size: number }, locale: string) => ({
  url: `/api/support/file/${f.id}`,
  name: f.name,
  size: fileSize(f.size, locale),
});

/** What a chat shows of its messages: everything but the bytes of their pictures and files. */
const SHOW = {
  image: { select: { id: true } },
  file: { select: FILE_FIELDS },
  replyTo: { select: { id: true, fromStaff: true, bot: true, body: true, deletedAt: true, image: { select: { id: true } }, file: { select: { name: true } } } },
} as const satisfies Prisma.SupportMessageInclude;
type Row = Prisma.SupportMessageGetPayload<{ include: typeof SHOW }>;

function toQuote(m: NonNullable<Row["replyTo"]>): ChatQuote {
  return {
    id: m.id,
    fromStaff: m.fromStaff,
    ...(m.bot ? { bot: true as const } : {}),
    text: m.deletedAt ? "" : quoteText(m.body || m.file?.name || ""),
    ...(!m.deletedAt && !m.body && m.image ? { photo: true as const } : {}),
    ...(m.deletedAt ? { gone: true as const } : {}),
  };
}

function toMessage(m: Row, when: (d: Date) => string, locale: string): ChatMessage {
  const reactions = {
    ...(isReaction(m.userReaction) ? { user: m.userReaction } : {}),
    ...(isReaction(m.staffReaction) ? { staff: m.staffReaction } : {}),
  };
  return {
    id: m.id,
    body: m.body,
    fromStaff: m.fromStaff,
    ...(m.bot ? { bot: true as const } : {}),
    at: m.createdAt.toISOString(),
    time: when(m.createdAt),
    ...(m.image ? { image: imageUrl(m.image.id) } : {}),
    ...(m.file ? { file: fileLink(m.file, locale) } : {}),
    ...(m.log && m.logServer ? { log: { text: m.log, server: m.logServer } } : {}),
    ...(m.replyTo ? { reply: toQuote(m.replyTo) } : {}),
    ...(reactions.user || reactions.staff ? { reactions } : {}),
  };
}

/**
 * A sent file's name, safe to show and to save under: no folders, control
 * characters or invisible marks that turn text around (which could make an
 * .exe look like a .txt), and at most 120 characters with the ending kept.
 */
export function safeFileName(name: string) {
  const base = (name.split(/[\\/]/).pop() ?? "").toWellFormed().replace(/[\p{Cc}\p{Cf}\u2028\u2029<>:"|?*]/gu, "").trim();
  const chars = [...base];
  if (/^\.*$/.test(base)) return "plik";
  return chars.length <= 120 ? base : `${chars.slice(0, 90).join("")}…${chars.slice(-29).join("")}`;
}

/**
 * The picture's type from its first bytes, so a file that only claims to be an
 * image (an SVG or an HTML page, say) is refused. Only formats browsers show
 * as plain pictures.
 */
export function imageType(data: Uint8Array): string | null {
  const at = (i: number, ...bytes: number[]) => bytes.every((b, j) => data[i + j] === b);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return "image/gif";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return null;
}

/** The time of the newest message a sender's open chat had, as it came from the browser. */
export function seenTime(value: unknown): Date | undefined {
  const time = typeof value === "string" ? new Date(value) : undefined;
  return time && !isNaN(time.getTime()) ? time : undefined;
}

/** Times like "10:25" today and "12 paź, 10:25" before, formatted on the server so pages hydrate cleanly. */
export function timeFormat(locale: string) {
  const zone = "Europe/Warsaw";
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: zone, dateStyle: "short" });
  const time = new Intl.DateTimeFormat(locale, { timeZone: zone, timeStyle: "short" });
  const date = new Intl.DateTimeFormat(locale, { timeZone: zone, day: "numeric", month: "short" });
  const dateYear = new Intl.DateTimeFormat(locale, { timeZone: zone, dateStyle: "medium" });
  const now = new Date();
  const today = day.format(now);
  return (d: Date) => {
    if (day.format(d) === today) return time.format(d);
    const sameYear = d.getUTCFullYear() === now.getUTCFullYear();
    return `${(sameYear ? date : dateYear).format(d)}, ${time.format(d)}`;
  };
}

/** How often an open chat's poll refreshes its read time while there's nothing new to mark read. */
const READ_REFRESH_MS = 20_000;
/** A poll also gets messages this much older than what it has: a slowly saved one can turn up late, behind a newer one. */
const LATE_MS = 10_000;

/**
 * The chat's messages (the latest SHOWN, or those new or with new reactions from `since` on) and when the other
 * side last looked at it, which shows as "Seen". `since` is the newest message the open
 * chat got from here before, so a poll with nothing newer from the other side proves they
 * have everything: only that marks the chat read. A page that never arrives, or closes
 * before its next poll, leaves it unread, and the email still goes out.
 */
export async function readChat(userId: string, side: Side, locale: string, since?: Date): Promise<ChatState> {
  // First, so that a message saved meanwhile is among the rows or changes lastMessageAt.
  // There's no chat until its first message.
  const chat = await db.supportChat.findUnique({ where: { userId } });
  const from = since && new Date(since.getTime() - LATE_MS);
  const [rows, gone] = await Promise.all([
    db.supportMessage.findMany({
      where: { chatId: userId, deletedAt: null, ...(from ? { OR: [{ createdAt: { gte: from } }, { touchedAt: { gte: from } }] } : {}) },
      orderBy: { createdAt: "desc" },
      take: SHOWN,
      include: SHOW,
    }),
    // Deleted after the poller's newest message, so it may still be showing it.
    from ? db.supportMessage.findMany({ where: { chatId: userId, deletedAt: { gte: from } }, select: { id: true } }) : [],
  ]);
  const got = !!since && !rows.some((m) => m.fromStaff === (side === "user") && m.createdAt > since);
  if (chat && got) {
    // Writes are what's slow on a busy machine, so a poll only writes when it has
    // something to mark read, and otherwise refreshes the read time every
    // READ_REFRESH_MS, after answering.
    const unread = side === "user" ? chat.userUnread > 0 || chat.userTellFrom : chat.staffUnread > 0 || chat.staffTellFrom;
    const readAt = side === "user" ? chat.userReadAt : chat.staffReadAt;
    const mark = () =>
      db.supportChat.updateMany({
        // Not once there's a message this answer doesn't have.
        where: { userId, lastMessageAt: chat.lastMessageAt },
        data:
          side === "user"
            ? { userUnread: 0, userReadAt: new Date(), userTellFrom: null }
            : { staffUnread: 0, staffReadAt: new Date(), staffTellFrom: null },
      });
    if (unread) await mark();
    else if (!readAt || Date.now() - readAt.getTime() > READ_REFRESH_MS) after(() => mark().then(() => {}, () => {}));
  }
  const when = timeFormat(locale);
  const seen = side === "user" ? chat?.staffReadAt : chat?.userReadAt;
  const active = side === "user" && (await botActive());
  return {
    messages: rows.reverse().map((m) => toMessage(m, when, locale)),
    seenAt: seen?.toISOString() ?? null,
    ...(since ? { deleted: gone.map((m) => m.id) } : {}),
    ...(side === "user"
      ? {
          bot: {
            on: active && !(chat?.botPausedUntil && chat.botPausedUntil > new Date()),
            waiting: active && !!chat?.botWaitingSince,
            person: active && !!(chat?.botPausedUntil && chat.botPausedUntil > new Date()),
          },
        }
      : {}),
  };
}

export type SendError = "empty" | "tooLong" | "tooMany" | "imageTooBig" | "imageType" | "imageTooMany" | "fileTooBig" | "fileEmpty" | "fileTooMany" | "fileTotal" | "replyGone";
export type SendResult = { ok: true; message: ChatMessage } | { ok: false; error: SendError };

/** Whether the user may send another file of `size` bytes now, or which limit stops them. */
export async function fileLimit(userId: string, size: number): Promise<SendError | null> {
  if (size > FILE_MAX_BYTES) return "fileTooBig";
  const sentSince = (ms: number) => ({ message: { chatId: userId, fromStaff: false, createdAt: { gte: new Date(Date.now() - ms) } } });
  const [recent, month] = await Promise.all([
    db.supportFile.count({ where: sentSince(RATE_MINUTES * 60_000) }),
    db.supportFile.aggregate({ where: sentSince(FILE_TOTAL_DAYS * 86_400_000), _sum: { size: true } }),
  ]);
  if (recent >= FILE_RATE_COUNT) return "fileTooMany";
  return (month._sum.size ?? 0) + size > FILE_TOTAL_BYTES ? "fileTotal" : null;
}

type Extra = {
  picture?: Uint8Array;
  log?: { text: string; server: string };
  file?: { name: string; data: Uint8Array };
  /** The message in this chat it answers. */
  replyToId?: string;
  /** The newest message the writer's open chat had. Without it, what they had when they last looked. */
  seen?: Date;
  /**
   * A question the site sends in the admin's name (paymentHelp.ts), with an email of its own.
   * Nobody read the chat or answered in it, so the user keeps waiting for what they asked.
   */
  quiet?: boolean;
};

/**
 * Adds a message from `side` to the user's chat, with an optional picture or file,
 * and tells the other side by email if they don't see it (src/lib/supportTell.ts).
 */
export async function postMessage(
  userId: string,
  side: Side,
  // Null for a message the site sends on its own with no admin around.
  authorId: string | null,
  text: string,
  locale: string,
  { picture, log, file, replyToId, seen, quiet = false }: Extra = {},
): Promise<SendResult> {
  const body = text.replace(/\r\n?/g, "\n").trim();
  if (!body && !picture && !file) return { ok: false, error: "empty" };
  if (body.length > MAX_LENGTH) return { ok: false, error: "tooLong" };
  const type = picture ? imageType(picture) : null;
  if (picture && picture.byteLength > IMAGE_MAX_BYTES) return { ok: false, error: "imageTooBig" };
  if (picture && !type) return { ok: false, error: "imageType" };
  if (file && file.data.byteLength > FILE_MAX_BYTES) return { ok: false, error: "fileTooBig" };
  if (file && file.data.byteLength === 0) return { ok: false, error: "fileEmpty" };
  if (replyToId && !(await db.supportMessage.count({ where: { id: replyToId, chatId: userId, deletedAt: null } }))) return { ok: false, error: "replyGone" };
  if (side === "user") {
    const recentWhere = { chatId: userId, fromStaff: false, createdAt: { gte: new Date(Date.now() - RATE_MINUTES * 60_000) } };
    const recent = await db.supportMessage.count({ where: recentWhere });
    if (recent >= RATE_COUNT) return { ok: false, error: "tooMany" };
    if (picture && (await db.supportMessage.count({ where: { ...recentWhere, image: { isNot: null } } })) >= IMAGE_RATE_COUNT) {
      return { ok: false, error: "imageTooMany" };
    }
    const limit = file ? await fileLimit(userId, file.data.byteLength) : null;
    if (limit) return { ok: false, error: limit };
  }

  const now = new Date();
  const staff = side === "staff";
  const chat = await db.supportChat.findUnique({ where: { userId } });
  // Answering means having read everything before it, except what came while they were
  // writing and their screen didn't show yet: that stays unread, and a user's message waiting.
  const missed = await db.supportMessage.findFirst({
    where: { chatId: userId, fromStaff: !staff, deletedAt: null, createdAt: { gt: seen ?? (staff ? chat?.staffReadAt : chat?.userReadAt) ?? undefined } },
    orderBy: { createdAt: "asc" },
    select: { createdAt: true },
  });
  // The support bot gets the user's question first; the admins hear about it only if
  // the bot hands it over or doesn't answer (src/lib/supportBot.ts), or if the user is
  // already waiting for one of them.
  const toBot = !staff && (await botActive()) && !(chat?.botPausedUntil && chat.botPausedUntil > now);
  const thanks = !picture && !file && !log && onlyThanks(body);
  const data = {
    lastMessageAt: now,
    lastFromStaff: staff,
    // An admin writing takes the chat over from the support bot for a while.
    ...(staff ? { botPausedUntil: new Date(now.getTime() + BOT_PAUSE_MS) } : toBot ? { botWaitingSince: now } : {}),
  };
  const [, , message] = await db.$transaction([
    db.supportChat.updateMany({
      // Not when something came in since `chat` was read above: it's still unread, and may wait for an answer.
      where: { userId, lastMessageAt: chat?.lastMessageAt ?? now },
      data: {
        ...(staff && !quiet
          ? {
              botWaitingSince: null,
              // Nobody waited before this: what they missed was only thanks, or the bot has answered it.
              waitingSince: missed && (chat?.waitingSince || chat?.botWaitingSince) ? missed.createdAt : null,
              // The bot had it, so the admins haven't been told.
              ...(missed && chat?.botWaitingSince ? { staffTellFrom: chat.staffTellFrom ?? missed.createdAt } : {}),
            }
          : {}),
        ...(missed || quiet ? {} : staff ? { staffUnread: 0, staffReadAt: now, staffTellFrom: null } : { userUnread: 0, userReadAt: now, userTellFrom: null }),
      },
    }),
    db.supportChat.upsert({
      where: { userId },
      create: { userId, ...data, ...(staff ? { userUnread: 1 } : { staffUnread: 1 }) },
      update: { ...data, ...(staff ? { userUnread: { increment: 1 } } : { staffUnread: { increment: 1 } }) },
    }),
    db.supportMessage.create({
      data: {
        chatId: userId,
        fromStaff: staff,
        authorId,
        body,
        createdAt: now,
        ...(picture && type ? { image: { create: { type, size: picture.byteLength, data: picture } } } : {}),
        ...(file ? { file: { create: { name: safeFileName(file.name), size: file.data.byteLength, data: file.data } } } : {}),
        ...(log ? { log: log.text.slice(-LOG_MAX), logServer: log.server } : {}),
        ...(replyToId ? { replyToId } : {}),
      },
      include: SHOW,
    }),
    // The first message of a run sets these; later ones leave them.
    ...(staff
      ? quiet
        ? []
        : [db.supportChat.updateMany({ where: { userId, userTellFrom: null }, data: { userTellFrom: now } })]
      : [
          ...(toBot || thanks ? [] : [db.supportChat.updateMany({ where: { userId, waitingSince: null }, data: { waitingSince: now } })]),
          db.supportChat.updateMany({ where: { userId, staffTellFrom: null, ...(toBot ? { waitingSince: { not: null } } : {}) }, data: { staffTellFrom: now } }),
        ]),
  ]);

  if (!quiet) tellSoon(userId, staff ? "user" : "staff");
  // An admin answered while the bot was still thinking: for the bot's report.
  if (staff && !quiet) await db.supportBotCase.updateMany({ where: { userId, result: null }, data: { result: "admin" } }).catch(() => {});
  if (toBot) after(async () => (await import("./supportBot")).askBot(userId, message.id));
  return { ok: true, message: toMessage(message, timeFormat(locale), locale) };
}

/**
 * Puts one side's emoji under a message, instead of the one it had there; null takes it
 * back. It isn't an answer: nobody is told, and a chat that waits for one keeps waiting.
 */
export async function reactInChat(userId: string, side: Side, messageId: string, emoji: string | null): Promise<{ ok: boolean }> {
  if (emoji !== null && !isReaction(emoji)) return { ok: false };
  const key = `support:react:${userId}`;
  if (side === "user") {
    if (isLimited(key, REACT_RATE, 60_000)) return { ok: false };
    hit(key);
  }
  const { count } = await db.supportMessage.updateMany({
    where: { id: messageId, chatId: userId, deletedAt: null },
    data: { [side === "user" ? "userReaction" : "staffReaction"]: emoji, touchedAt: new Date() },
  });
  return { ok: count > 0 };
}

/**
 * An admin removes a message from a chat: its text, picture and file are erased and
 * it disappears from both sides. Returns false if there was no such message.
 */
export async function deleteMessage(userId: string, messageId: string) {
  const message = await db.supportMessage.findFirst({ where: { id: messageId, chatId: userId, deletedAt: null } });
  if (!message) return false;
  const chat = await db.supportChat.findUnique({ where: { userId } });
  // A message nobody has read yet no longer counts as unread.
  const readAt = message.fromStaff ? chat?.userReadAt : chat?.staffReadAt;
  const unread = !readAt || readAt < message.createdAt;
  const counter = message.fromStaff ? "userUnread" : "staffUnread";
  await db.$transaction([
    db.supportImage.deleteMany({ where: { messageId } }),
    db.supportFile.deleteMany({ where: { messageId } }),
    db.supportMessage.update({ where: { id: messageId }, data: { body: "", log: null, deletedAt: new Date() } }),
    ...(unread && chat && chat[counter] > 0
      ? [db.supportChat.update({ where: { userId }, data: { [counter]: { decrement: 1 } } })]
      : []),
  ]);
  if (message.fromStaff && !message.bot) await waitForDeletedAnswer(userId, message.createdAt);
  else if (!message.fromStaff && chat?.waitingSince) {
    // Nothing is left of what the user was waiting for an answer to.
    const left = await db.supportMessage.count({
      where: { chatId: userId, deletedAt: null, fromStaff: false, createdAt: { gte: chat.waitingSince } },
    });
    if (left === 0) await db.supportChat.updateMany({ where: { userId, waitingSince: chat.waitingSince }, data: { waitingSince: null } });
  }
  return true;
}

/** An admin took back the answer they sent at `at`: the user's question before it waits again, unless someone else answered it. */
async function waitForDeletedAnswer(userId: string, at: Date) {
  const before = await db.supportMessage.findMany({
    where: { chatId: userId, fromStaff: false, deletedAt: null, createdAt: { lt: at } },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { createdAt: true, body: true },
  });
  const question = before.find((m) => !onlyThanks(m.body));
  if (!question) return;
  const [byAdmin, byBot] = await Promise.all([
    db.supportMessage.count({ where: { chatId: userId, fromStaff: true, bot: false, deletedAt: null, createdAt: { gt: question.createdAt } } }),
    db.supportBotCase.count({ where: { userId, result: "answered", personAfter: false, askedAt: { gte: question.createdAt } } }),
  ]);
  if (byAdmin + byBot === 0) await db.supportChat.updateMany({ where: { userId, waitingSince: null }, data: { waitingSince: question.createdAt } });
}

/**
 * The admin's "Załatwione": the chat needs no answer. The user isn't told. `lastMessageAt`
 * is what the admin's page showed: if something came since, the chat keeps waiting.
 */
export async function settleChat(userId: string, lastMessageAt: Date) {
  await db.supportChat.updateMany({
    where: { userId, lastMessageAt },
    // staffToldAt goes too, so the admins hear about the user's next message without a wait.
    data: { waitingSince: null, staffUnread: 0, staffTellFrom: null, staffToldAt: null },
  });
}

/** The admin's "Jednak czeka", taking "Załatwione" back: the user's latest message waits for an answer. */
export async function unsettleChat(userId: string) {
  const latest = await db.supportMessage.findFirst({
    where: { chatId: userId, fromStaff: false, deletedAt: null },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  if (latest) await db.supportChat.updateMany({ where: { userId, waitingSince: null }, data: { waitingSince: latest.createdAt } });
}

/** A picture, for someone allowed to see it: the chat's user or an admin. */
export async function readImage(id: string, viewerId: string, admin: boolean) {
  const image = await db.supportImage.findUnique({ where: { id }, include: { message: { select: { chatId: true } } } });
  if (!image || (!admin && image.message.chatId !== viewerId)) return null;
  return image;
}

/** A file with its bytes, for someone allowed to have it: the chat's user or an admin. */
export async function readChatFile(id: string, viewerId: string, admin: boolean) {
  return db.supportFile.findFirst({ where: { id, ...(admin ? {} : { message: { chatId: viewerId } }) } });
}

/** When the newest message in any chat was sent, so the admin pages can tell something new came in. */
export async function latestMessageAt() {
  const { _max } = await db.supportChat.aggregate({ _max: { lastMessageAt: true } });
  return _max.lastMessageAt?.toISOString() ?? null;
}

/** How many chats wait for a person's answer, opened or not. */
export const waitingCount = () => db.supportChat.count({ where: { waitingSince: { not: null } } });

/** The badge in the top bar: unread replies for a user, or the number of chats waiting for an admin. */
export async function unreadCount(userId: string, admin: boolean) {
  if (admin) return waitingCount();
  const chat = await db.supportChat.findUnique({ where: { userId }, select: { userUnread: true } });
  return chat?.userUnread ?? 0;
}
