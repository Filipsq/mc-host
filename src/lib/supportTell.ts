import "server-only";
import { db } from "./db";
import { messages, format } from "@/i18n/messages";
import { defaultLocale, isLocale } from "@/i18n/config";
import { BRAND_NAME } from "./brand";
import { buttonMail, sendMail } from "./mail";
import { mailRoom } from "./mailBudget";
import { sendPush } from "./push";
import type { Side } from "./support";

// Who hears about new messages in the Help chat by email and phone notification, and when.
// One rule both ways, for the user and for the admins:
//
// - SupportChat.<side>TellFrom is the first message that side has neither seen nor been
//   told about. Posting sets it; seeing the chat clears it (support.ts).
// - They get TELL_AFTER_MS to see it in an open chat. Messages written one after another
//   go out together.
// - Told once, they hear about this chat again only after they looked at it, or after
//   TELL_AGAIN_MS. Until then new messages wait in <side>TellFrom, and the billing job
//   sends them (tellPending). Only an admin's answer doesn't wait because of the bot's.
//
// So nobody misses a message, and nobody gets one email per message.
//
// The bot's hand-over note and the automatic payment question set nothing here: they
// aren't answers, and must not use up the email about the admin's answer that follows.

/** How long someone with the chat open has to see a message before they're told by email. */
export const TELL_AFTER_MS = 30_000;
/** While messages keep coming, the email about them waits for the last one, up to this long. */
export const TELL_TOGETHER_MS = 2 * 60_000;
/** Told and still not looking: the next email about this chat waits this long. */
export const TELL_AGAIN_MS = 10 * 60_000;
/** Messages older than this aren't tried again after a failed email. */
const TELL_FOR_MS = 24 * 60 * 60_000;

/** Why the support bot handed a chat to the admins, which their email and phone notification say. */
export type HandoverReason = "timeout" | "failed" | "bot" | "asked";

const COLUMNS = {
  user: { from: "userTellFrom", toldAt: "userToldAt", readAt: "userReadAt" },
  staff: { from: "staffTellFrom", toldAt: "staffToldAt", readAt: "staffReadAt" },
} as const;

/**
 * Tells one side about a message that was just sent, unless they see it first. The site runs
 * as one long-lived process, so a timer is enough; the billing job catches what a restart lost.
 */
export function tellSoon(userId: string, to: Side) {
  setTimeout(() => {
    tellUnseen(userId, to).catch((err) => console.error(`[support] telling ${to} about chat ${userId} failed:`, err));
  }, TELL_AFTER_MS + 1000).unref?.();
}

/** For the billing job: messages held back by TELL_AGAIN_MS, whose timer a restart lost, or whose email failed. */
export async function tellPending() {
  const chats = await db.supportChat.findMany({
    where: { OR: [{ userTellFrom: { not: null } }, { staffTellFrom: { not: null } }] },
    select: { userId: true },
  });
  let told = 0;
  for (const { userId } of chats) {
    for (const to of ["staff", "user"] as const) {
      try {
        const result = await tellUnseen(userId, to);
        if (result === "told") told++;
        // The mail service is down or over its limit: the rest wait for the next run, so the job doesn't stand here.
        if (result === "failed") return told;
      } catch (err) {
        console.error(`[support] telling ${to} about chat ${userId} failed:`, err);
      }
    }
  }
  return told;
}

/**
 * Emails and notifies one side of a chat about everything they haven't seen, if it's
 * time (the rule above). A hand-over by the bot goes to the admins right away.
 */
export async function tellUnseen(userId: string, to: Side, handover?: HandoverReason): Promise<"told" | "failed" | null> {
  const chat = await db.supportChat.findUnique({ where: { userId } });
  if (!chat) return null;
  const column = COLUMNS[to];
  const from = chat[column.from];
  const toldAt = chat[column.toldAt];
  const readAt = chat[column.readAt];
  // Seen or told already.
  if (!from) return null;
  const now = new Date();
  const unseen = await db.supportMessage.findMany({
    where: { chatId: userId, fromStaff: to === "user", deletedAt: null, createdAt: { gte: from } },
    orderBy: { createdAt: "asc" },
    select: { body: true, bot: true, createdAt: true, image: { select: { id: true } }, file: { select: { name: true } } },
  });
  const newest = unseen.at(-1)?.createdAt ?? from;
  if (!handover) {
    // Still writing: the newest message's own timer tells about all of them.
    if (now.getTime() - newest.getTime() < TELL_AFTER_MS && now.getTime() - from.getTime() < TELL_TOGETHER_MS) return null;
    const lookedSince = !toldAt || (!!readAt && readAt > toldAt);
    if (!lookedSince && now.getTime() - toldAt.getTime() < TELL_AGAIN_MS) {
      const onlyToldOfBot =
        to === "user" &&
        unseen.some((m) => !m.bot) &&
        (await db.supportMessage.count({ where: { chatId: userId, fromStaff: true, bot: false, createdAt: { gt: readAt ?? undefined, lte: toldAt } } })) === 0;
      if (!onlyToldOfBot) return null;
    }
  }

  const send = !!handover || (unseen.length > 0 && now.getTime() - newest.getTime() < TELL_FOR_MS);
  const claimed = await db.supportChat.updateMany({
    // Claimed first, so two at once don't both send it. And not when a message came that isn't
    // in `unseen`: its own timer tells about all of them.
    where: { userId, [column.from]: from, lastMessageAt: chat.lastMessageAt },
    data: { [column.from]: null, ...(send ? { [column.toldAt]: now } : {}) },
  });
  if (claimed.count === 0 || !send) return null;
  // Trying again after a failed email, with nothing new: the phone notification went out the first time.
  const push = !!handover || !toldAt || newest > toldAt;
  const sent = await notify(userId, to, unseen, push, handover).catch((err) => {
    console.error(`[support] telling ${to} about chat ${userId} failed:`, err);
    return false;
  });
  if (sent) return "told";
  // Nobody got the email: tried again after TELL_AGAIN_MS, unless they look before that.
  await db.supportChat.updateMany({
    where: {
      userId,
      AND: [
        { OR: [{ [column.from]: null }, { [column.from]: { gt: from } }] },
        { OR: [{ [column.readAt]: null }, { [column.readAt]: { lt: now } }] },
      ],
    },
    data: { [column.from]: from },
  });
  return "failed";
}

type Unseen = { body: string; bot: boolean; image: { id: string } | null; file: { name: string } | null };
/** The most messages one email quotes (the newest), and the most of each. */
const QUOTED = 5;
const QUOTED_LENGTH = 600;

/** Returns whether at least one of the emails went out, or a phone notification in its place. */
async function notify(userId: string, side: Side, unseen: Unseen[], push: boolean, handover?: HandoverReason) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, email: true, locale: true } });
  if (!user) return true;
  const recipients =
    side === "staff" ? await db.user.findMany({ where: { admin: true }, select: { id: true, email: true, locale: true } }) : [user];
  const app = process.env.APP_URL ?? "http://localhost:3000";
  const url = side === "staff" ? `${app}/admin/support/${userId}` : `${app}/dashboard/support`;
  const byBot = unseen.every((m) => m.bot);
  let sent = recipients.length === 0;
  for (const to of recipients) {
    const all = messages[isLocale(to.locale) ? to.locale : defaultLocale];
    const t = side === "staff" ? all.support.mail.toStaff : byBot ? all.support.mail.toUserByBot : all.support.mail.toUser;
    const vars = { email: user.email, brand: BRAND_NAME };
    const quoted = unseen.slice(-QUOTED).flatMap((m) => [
      ...(m.body.length > QUOTED_LENGTH ? `${m.body.slice(0, QUOTED_LENGTH)}…` : m.body).split("\n").map((line) => line.trim()),
      ...(m.image ? [all.support.photo] : []),
      ...(m.file ? [`📎 ${m.file.name}`] : []),
    ]);
    const lines = [...(unseen.length > QUOTED ? ["…"] : []), ...quoted.filter(Boolean)];
    const mail = buttonMail({
      kind: side === "staff" ? "adminChat" : "chat",
      to: to.email,
      subject: format(handover ? all.support.mail.handover[handover] : t.subject, vars),
      paragraphs: [format(t.intro, vars), ...lines],
      button: t.button,
      url,
      footer: format(all.planMail.footer, { brand: BRAND_NAME, contact: `${app}/kontakt` }),
    });
    const devices = push ? await sendPush([to.id], { title: mail.subject, body: lines.join(" ").slice(0, 160), url }) : 0;
    // Few emails left today: an admin's phone is enough, the rest are for the customers.
    if (side === "staff" && devices > 0 && !(await mailRoom("adminChat"))) {
      sent = true;
      continue;
    }
    try {
      await sendMail(mail);
      sent = true;
    } catch (err) {
      console.error(`[mail] support chat email to ${side === "staff" ? "admin" : "user"} for chat ${userId} failed:`, err);
    }
  }
  return sent;
}
