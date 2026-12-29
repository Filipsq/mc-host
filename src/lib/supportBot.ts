import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { db } from "./db";
import { BRAND_NAME } from "./brand";
import { chatContextText } from "./claudeContext";
import { SUPPORT_KNOWLEDGE } from "./supportKnowledge";
import { screenPicture, SUPPORT_SCREENS, takeScreenMarker } from "./supportScreens";
import { onlyThanks } from "./onlyThanks";
import { IMAGE_MAX_BYTES, imageType, MAX_LENGTH } from "./support";
import { tellPending, tellSoon, tellUnseen, type HandoverReason } from "./supportTell";
import { builtinBot, openBotConfigured, BOT_PAUSE_MS } from "./supportBotState";
import { askBuiltinBot, type BotQuestion } from "./supportBotBuiltin";

// The support bot (Fiq asked 2026-11-17): OpenBot answers simple questions in the
// Help chat and hands the rest to the admins.
//
// 1. A user writes; postMessage (support.ts) marks the chat as waiting for the bot
//    (botWaitingSince) and calls askBot. The admins aren't told, unless the user is
//    already waiting for one of them.
// 2. askBot POSTs the question, the user's servers and the chat to OpenBot's webhook
//    (OPENBOT_WEBHOOK_URL), signed the way OpenBot checks it: HMAC-SHA256 with
//    OPENBOT_WEBHOOK_SECRET over "<unix seconds>.<delivery id>.<body>", sent as
//    x-openbot-timestamp / x-openbot-delivery-id / x-openbot-signature: sha256=<hex>.
// 3. The OpenBot routine answers by POSTing { token, text, escalate, screenshot? } to
//    /api/support/bot (handleBotReply). The token comes with the question, so no
//    other key is needed. The answer shows in the chat as the bot's message.
// 4. If the bot hands over (escalate), the webhook fails, or no answer comes within
//    ANSWER_WAIT_MS, the chat waits for the admins (waitingSince), they get the usual
//    email and the bot stays quiet in that chat for a day. An admin's own answer quiets
//    it for a day too. The bot's messages don't end a wait for a person, unless it was
//    only late and answers what they wait for after all.

/** How long the user waits for the bot before the question goes to the admins. */
export const ANSWER_WAIT_MS = 2 * 60_000;
/** A reply token is accepted this long after the question. */
const TOKEN_MS = 15 * 60_000;
/** OpenBot refuses webhook bodies over 64 KB; this leaves room for the rest. */
const CONTEXT_MAX_BYTES = 40 * 1024;
const BOT_TIMEOUT_MS = 15_000;
/** The longest the question waits for the servers' live state before going to the bot without it. */
const CONTEXT_WAIT_MS = 4000;
/** Asking for a person this soon after the bot's answer means the answer didn't solve it. */
const PERSON_AFTER_MS = 2 * 60 * 60_000;
/** How the bot should write (Fiq asked 2026-11-18: casually). Sent with every question. */
const STYLE =
  "Pisz na luzie, po koleżeńsku, jak gracz do gracza: na Ty, krótko (2-5 zdań), bez urzędowych formułek, emoji z umiarem. " +
  "Gdy klient pyta, gdzie coś jest w panelu, dołącz gotowy zrzut z listy screenshots: wpisz jego key w pole screenshot. Nie rób własnych zrzutów.";

// Reply tokens are signed with the OpenBot secret, or the site's own when only the built-in bot runs.
const secret = () => process.env.OPENBOT_WEBHOOK_SECRET || process.env.AUTH_SECRET || "";
const appUrl = () => process.env.APP_URL ?? "http://localhost:3000";

const hmac = (key: string, data: string) => createHmac("sha256", key).update(data).digest();

/** A token for answering one chat until `expires` (unix ms): "<userId>.<expires>.<signature>". */
export function replyToken(userId: string, expires: number) {
  const payload = `${userId}.${expires}`;
  return `${payload}.${hmac(secret(), `reply:${payload}`).toString("base64url")}`;
}

/** The chat a reply token answers and when its question was sent, or null if it's forged or expired. */
export function checkReplyToken(token: string, now = Date.now()): { userId: string; askedAt: Date } | null {
  const parts = token.split(".");
  if (parts.length !== 3 || !secret()) return null;
  const [userId, expires, signature] = parts;
  const expected = hmac(secret(), `reply:${userId}.${expires}`);
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  if (!(Number(expires) > now)) return null;
  return { userId, askedAt: new Date(Number(expires) - TOKEN_MS) };
}

/** The OpenBot webhook headers for this body. */
export function signWebhook(body: string, deliveryId: string, now = Date.now()) {
  const timestamp = String(Math.floor(now / 1000));
  const signature = createHmac("sha256", secret()).update(`${timestamp}.${deliveryId}.`).update(body).digest("hex");
  return {
    "content-type": "application/json",
    "x-openbot-timestamp": timestamp,
    "x-openbot-delivery-id": deliveryId,
    "x-openbot-signature": `sha256=${signature}`,
  };
}

/** Cuts text to at most `max` UTF-8 bytes, keeping its end (the newest chat lines). */
function lastBytes(text: string, max: number) {
  const bytes = Buffer.from(text, "utf8");
  if (bytes.length <= max) return text;
  return `…${bytes.subarray(bytes.length - max).toString("utf8").replace(/^�+/, "")}`;
}

/** Sends the user's newest message to OpenBot. Called after the message was saved. */
export async function askBot(userId: string, messageId: string) {
  const message = await db.supportMessage.findUnique({
    where: { id: messageId },
    select: { body: true, createdAt: true, log: true, image: { select: { id: true } }, file: { select: { name: true } }, chat: { select: { botWaitingSince: true, user: { select: { locale: true, email: true } } } } },
  });
  // An admin answered in the meantime.
  if (!message?.chat.botWaitingSince) return;
  const askedAt = message.createdAt;
  const question = message.body || (message.image ? "[zdjęcie]" : message.file ? `[plik: ${message.file.name}]` : message.log ? "[konsola serwera]" : "");
  await db.supportBotCase.create({ data: { userId, question, askedAt } }).catch(() => {});
  // The bot doesn't need the customer's email address, so it doesn't get it.
  // Reading live server state can be slow on a busy machine; the bot gets what's there after CONTEXT_WAIT_MS.
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), CONTEXT_WAIT_MS));
  const full = ((await Promise.race([chatContextText(userId).catch(() => null), timeout])) ?? "").split(message.chat.user.email).join("(adres ukryty)");
  const context = lastBytes(full, CONTEXT_MAX_BYTES);
  const q: BotQuestion = { language: message.chat.user.locale, customerMessage: message.body || "", sentPicture: !!message.image, sentFile: message.file?.name, sentConsole: !!message.log, context };
  // Only the bot built into the site: it answers right away.
  if (!openBotConfigured()) return answerBuiltin(userId, askedAt, q, "failed");
  const body = JSON.stringify({
    type: "support.message",
    occurredAt: askedAt.toISOString(),
    data: {
      site: BRAND_NAME,
      style: STYLE,
      knowledge: SUPPORT_KNOWLEDGE,
      screenshots: SUPPORT_SCREENS,
      language: message.chat.user.locale,
      customerMessage: message.body || "",
      sentPicture: !!message.image,
      // Only its name: the bot can't open it.
      sentFile: message.file?.name ?? null,
      sentConsole: !!message.log,
      context,
      reply: {
        url: `${appUrl()}/api/support/bot`,
        method: "POST",
        token: replyToken(userId, askedAt.getTime() + TOKEN_MS),
        body: '{"token": "<token>", "text": "<answer for the customer>", "escalate": false, "screenshot": "<optional key from screenshots>"}',
        maxLength: MAX_LENGTH,
        imageMaxBytes: IMAGE_MAX_BYTES,
      },
    },
  });
  try {
    const res = await fetch(process.env.OPENBOT_WEBHOOK_URL!, {
      method: "POST",
      headers: signWebhook(body, `mch-${messageId}-${randomUUID().slice(0, 8)}`),
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(BOT_TIMEOUT_MS),
    });
    await res.body?.cancel();
    if (res.status < 200 || res.status >= 300) throw new Error(`OpenBot webhook answered ${res.status}`);
    console.log(`[support-bot] chat ${userId}: question sent to OpenBot in ${((Date.now() - askedAt.getTime()) / 1000).toFixed(1)} s`);
  } catch (err) {
    console.error(`[support-bot] chat ${userId}: sending to OpenBot failed:`, err);
    // OpenBot's computer is off or its relay fails (503): the built-in bot answers if set up.
    await answerBuiltin(userId, askedAt, q, "failed");
    return;
  }
  // The site runs as one long-lived process, so a timer is enough; the billing job
  // catches chats a restart left waiting (handOverLate).
  // OpenBot gets a minute alone when the built-in bot can step in, else the whole wait.
  const wait = builtinBot() ? BUILTIN_AFTER_MS : ANSWER_WAIT_MS + 1000;
  setTimeout(() => void handOverIfStillWaiting(userId, askedAt, q), wait).unref?.();
}

/** OpenBot hadn't answered after a minute: the built-in bot answers, if there is one. */
const BUILTIN_AFTER_MS = 60_000;

async function handOverIfStillWaiting(userId: string, since: Date, q: BotQuestion) {
  const chat = await db.supportChat.findUnique({ where: { userId }, select: { botWaitingSince: true } });
  if (!chat?.botWaitingSince || chat.botWaitingSince > since) return;
  if (builtinBot()) await answerBuiltin(userId, since, q, "timeout");
  else await handOver(userId, null, "timeout");
}

/**
 * The bot built into the site answers the question asked at `askedAt`; without one,
 * or when it fails, the admins take over (`why`).
 */
async function answerBuiltin(userId: string, askedAt: Date, q: BotQuestion, why: "failed" | "timeout") {
  const provider = builtinBot();
  const answer = provider ? await askBuiltinBot(provider, q, userId) : null;
  if (!answer) return handOver(userId, null, why);
  const result = await applyBotReply(userId, askedAt, answer.text, answer.escalate, undefined, answer.screenshot ?? undefined);
  if (!result.ok && result.error !== "notWaiting") {
    console.error(`[support-bot] chat ${userId}: built-in answer refused (${result.error})`);
    await handOver(userId, null, why);
  }
}

/**
 * For the billing job, every few minutes: questions the bot never answered go to the admins,
 * and messages someone still hasn't seen and is due an email about get it (supportTell.ts).
 * A restart may have lost the timers for both.
 */
export async function catchUpChats(now = new Date()) {
  const handedOver = await handOverLate(now);
  return { handedOver, told: await tellPending() };
}

/** Chats whose bot answer is overdue go to the admins. */
async function handOverLate(now: Date) {
  const late = await db.supportChat.findMany({
    where: { botWaitingSince: { lt: new Date(now.getTime() - ANSWER_WAIT_MS - 30_000) } },
    select: { userId: true },
  });
  for (const { userId } of late) {
    await handOver(userId, null, "timeout").catch((err) => console.error(`[support-bot] handing over chat ${userId} failed:`, err));
  }
  return late.length;
}

/**
 * Adds the bot's message to the chat, which the user sees like an admin's (marked as the
 * bot), with an optional picture. The user hears about an `answer` by email if they don't
 * see it; about the hand-over note they don't, since the admin's answer is still to come.
 */
async function postBotMessage(userId: string, text: string, answer: boolean, picture?: { data: Uint8Array; type: string }) {
  const now = new Date();
  await db.$transaction([
    db.supportChat.update({ where: { userId }, data: { lastMessageAt: now, lastFromStaff: true, userUnread: { increment: 1 } } }),
    db.supportMessage.create({
      data: {
        chatId: userId,
        fromStaff: true,
        bot: true,
        body: text,
        createdAt: now,
        ...(picture ? { image: { create: { type: picture.type, size: picture.data.byteLength, data: picture.data } } } : {}),
      },
    }),
    ...(answer
      ? [
          db.supportChat.updateMany({ where: { userId, userTellFrom: null }, data: { userTellFrom: now } }),
          // What the bot answered isn't new to the admins, unless the user waits for one of them.
          db.supportChat.updateMany({ where: { userId, waitingSince: null }, data: { staffUnread: 0 } }),
        ]
      : []),
  ]);
  if (answer) tellSoon(userId, "user");
  return now;
}

/**
 * When the user asked what they now need a person for: the first question the bot still
 * had, or their latest message when the bot has answered them all.
 */
async function questionTime(userId: string, botWaitingSince: Date) {
  const open = await db.supportBotCase.findFirst({
    // An older one without a result was lost, and later questions got their answers.
    where: { userId, result: null, askedAt: { gte: new Date(botWaitingSince.getTime() - TOKEN_MS) } },
    orderBy: { askedAt: "asc" },
    select: { askedAt: true },
  });
  if (open) return open.askedAt;
  const latest = await db.supportMessage.findFirst({
    where: { chatId: userId, fromStaff: false, deletedAt: null },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  return latest?.createdAt;
}

const HANDOVER_TEXT: Record<string, Record<"failed" | "timeout" | "asked", string>> = {
  pl: {
    failed: "🤖 Przekazałem Twoje pytanie administratorowi. Odpowie tutaj, a dostaniesz też e-mail.",
    timeout: "🤖 Odpowiedź zajmuje mi dłużej, więc na wszelki wypadek przekazałem pytanie też administratorowi. Ktoś z nas odpowie tutaj, a dostaniesz też e-mail.",
    asked: "🤖 Jasne, przekazałem rozmowę administratorowi. Odpowie tutaj, a dostaniesz też e-mail.",
  },
  en: {
    failed: "🤖 I've passed your question to an admin. They'll answer here and you'll get an email too.",
    timeout: "🤖 This is taking me longer, so I've also passed your question to an admin. One of us will answer here and you'll get an email too.",
    asked: "🤖 Sure, I've passed the chat to an admin. They'll answer here and you'll get an email too.",
  },
};

/**
 * The admins take the chat over: the bot says so (or posts `text`, its own
 * words), the chat waits for an admin, they get the usual email, and the bot
 * stays quiet in it for a day.
 */
async function handOver(userId: string, text: string | null, why: HandoverReason) {
  const chat = await db.supportChat.findUnique({ where: { userId }, include: { user: { select: { locale: true } } } });
  if (!chat) return;
  const now = new Date();
  const askedAt = (await questionTime(userId, chat.botWaitingSince ?? now)) ?? now;
  // One who was waiting for a person already keeps their time, and the admins hear
  // about this message anyway (postMessage).
  const tell = why === "asked" || !chat.waitingSince;
  const taken = await db.supportChat.updateMany({
    // Unless someone else already handed over or answered.
    where: { userId, ...(why === "asked" ? {} : { botWaitingSince: { not: null } }) },
    data: {
      botWaitingSince: null,
      botPausedUntil: new Date(now.getTime() + BOT_PAUSE_MS),
      waitingSince: chat.waitingSince && chat.waitingSince < askedAt ? chat.waitingSince : askedAt,
      staffUnread: Math.max(1, chat.staffUnread),
      ...(tell ? { staffTellFrom: chat.staffTellFrom ?? askedAt } : {}),
    },
  });
  if (taken.count === 0) return;
  const note = text ?? HANDOVER_TEXT[chat.user.locale === "en" ? "en" : "pl"][why === "bot" ? "timeout" : why];
  await postBotMessage(userId, note, false);
  // The report: questions still open end this way, and an answer the user didn't want counts as half solved.
  const result = { failed: "failed", timeout: "timeout", asked: "person", bot: "handedOver" }[why];
  await db.supportBotCase.updateMany({ where: { userId, result: null }, data: { result, ...(why === "bot" && text ? { answer: text, answeredAt: now } : {}) } });
  if (why === "asked") {
    // Only the bot's latest answer didn't do it.
    const last = await db.supportBotCase.findFirst({
      where: { userId, result: "answered", askedAt: { gte: new Date(now.getTime() - PERSON_AFTER_MS) } },
      orderBy: { askedAt: "desc" },
      select: { id: true },
    });
    if (last) await db.supportBotCase.update({ where: { id: last.id }, data: { personAfter: true } });
  }
  if (tell) await tellUnseen(userId, "staff", why);
}

/** The user asked for a person instead of the bot. */
export async function askForPerson(userId: string) {
  const chat = await db.supportChat.findUnique({ where: { userId }, select: { botPausedUntil: true } });
  if (!chat || (chat.botPausedUntil && chat.botPausedUntil > new Date())) return false;
  await handOver(userId, null, "asked");
  return true;
}

export type BotReplyResult =
  | { ok: true }
  | { ok: false; error: "badToken" | "empty" | "tooLong" | "notWaiting" | "imageType" | "imageTooBig"; status: number };

/** A picture the bot sent as base64 (a data: URL works too), checked like a customer's. */
function botPicture(image: string): { data: Uint8Array; type: string } | "imageType" | "imageTooBig" {
  const base64 = image.replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
  if (base64.length > Math.ceil((IMAGE_MAX_BYTES * 4) / 3) + 4) return "imageTooBig";
  const data = new Uint8Array(Buffer.from(base64, "base64"));
  if (data.byteLength > IMAGE_MAX_BYTES) return "imageTooBig";
  const type = imageType(data);
  return type ? { data, type } : "imageType";
}

/** OpenBot's answer to a question askBot sent. */
export async function handleBotReply(
  token: string,
  text: string,
  escalate: boolean,
  image?: string,
  screenshot?: string,
): Promise<BotReplyResult> {
  const checked = checkReplyToken(token);
  if (!checked) return { ok: false, error: "badToken", status: 401 };
  return applyBotReply(checked.userId, checked.askedAt, text, escalate, image, screenshot);
}

/** The bot's answer to the question asked at `askedAt`, from OpenBot or the built-in bot. */
export async function applyBotReply(
  userId: string,
  askedAt: Date,
  text: string,
  escalate: boolean,
  image?: string,
  screenshot?: string,
): Promise<BotReplyResult> {
  console.log(`[support-bot] chat ${userId}: bot answered after ${((Date.now() - askedAt.getTime()) / 1000).toFixed(1)} s${escalate ? " (handed over)" : ""}`);
  // A ready screenshot named in the "screenshot" field or as [zrzut:key] in the text.
  const marked = takeScreenMarker(text.replace(/\r\n?/g, "\n"));
  const body = marked.text;
  const screenKey = screenshot || marked.key;
  if (body.length > MAX_LENGTH) return { ok: false, error: "tooLong", status: 400 };
  const chat = await db.supportChat.findUnique({ where: { userId }, select: { botWaitingSince: true, waitingSince: true } });
  // Over ANSWER_WAIT_MS the question went to the admins, but an answer that comes
  // while the token is valid and the user still waits for an admin helps (Fiq
  // 2026-11-25: OpenBot knew the answer and got 409).
  let late = false;
  if (!chat?.botWaitingSince) {
    const asked = await db.supportBotCase.findFirst({ where: { userId, askedAt }, select: { result: true } });
    late = asked?.result === "timeout" && !!chat?.waitingSince && chat.waitingSince <= askedAt;
    // Without a result: the bot has answered a newer question first, and this one is still open.
    // Otherwise it's answered already, an admin answered first, or the user asked for a person.
    if (!late && (!asked || asked.result !== null)) return { ok: false, error: "notWaiting", status: 409 };
    if (!late) await db.supportChat.updateMany({ where: { userId, botWaitingSince: null }, data: { botWaitingSince: askedAt } });
  }
  // Already with the admins: a late hand-over changes nothing.
  if (late && escalate) return { ok: true };
  if (escalate) {
    await handOver(userId, body ? body : null, "bot");
    return { ok: true };
  }
  let picture = image ? botPicture(image) : undefined;
  if (typeof picture === "string") return { ok: false, error: picture, status: 400 };
  if (!picture && screenKey) {
    picture = (await screenPicture(screenKey)) ?? undefined;
    if (!picture) console.log(`[support-bot] unknown screenshot "${screenKey}", sent without it`);
  }
  if (!body && !picture) return { ok: false, error: "empty", status: 400 };
  const answeredAt = await postBotMessage(userId, body, true, picture);
  await db.supportBotCase
    .updateMany({ where: { userId, askedAt, result: late ? "timeout" : null }, data: { result: "answered", answer: body || "[zdjęcie]", answeredAt } })
    .catch(() => {});
  if (late) {
    console.log(`[support-bot] chat ${userId}: late answer accepted`);
    // The bot works after all: it isn't quiet for the day the timeout set.
    await db.supportChat.update({ where: { userId }, data: { botPausedUntil: null } });
    if (await botAnsweredAll(userId, chat!.waitingSince!)) {
      await db.supportChat.updateMany({
        // Unless the user has just written more.
        where: { userId, waitingSince: chat!.waitingSince, lastMessageAt: answeredAt },
        data: { waitingSince: null, staffUnread: 0, staffTellFrom: null },
      });
    }
  }
  // A question the user sent after this one still waits for its own answer.
  await db.supportChat.updateMany({ where: { userId, botWaitingSince: { lte: askedAt } }, data: { botWaitingSince: null } });
  return { ok: true };
}

/** Whether the bot has answered everything the user asked from `since` on, and they didn't want a person anyway. */
async function botAnsweredAll(userId: string, since: Date) {
  const [asked, answered] = await Promise.all([
    db.supportMessage.findMany({ where: { chatId: userId, fromStaff: false, deletedAt: null, createdAt: { gte: since } }, select: { createdAt: true, body: true } }),
    db.supportBotCase.findMany({ where: { userId, result: "answered", personAfter: false, askedAt: { gte: since } }, select: { askedAt: true } }),
  ]);
  const times = new Set(answered.map((c) => c.askedAt.getTime()));
  return asked.every((m) => times.has(m.createdAt.getTime()) || onlyThanks(m.body));
}
