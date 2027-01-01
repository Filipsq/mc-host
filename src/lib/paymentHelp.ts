import "server-only";
import type { Payment } from "@prisma/client";
import { db } from "./db";
import { BRAND_NAME } from "./brand";
import { buttonMail, sendMail } from "./mail";
import { sendPush } from "./push";
import { postMessage } from "./support";
import { FREE_IDLE_DAYS, idleSince } from "./idle";
import { messages, format, type Messages } from "@/i18n/messages";
import { defaultLocale, isLocale } from "@/i18n/config";

// A customer started a checkout and didn't finish it (the payment still
// "Oczekuje"). With one click on the admin payments page the site asks them,
// in the support chat and by email, whether they need help: maybe they were
// looking for paysafecard or another way to pay, which the admin can sort out
// with them in the chat. Each payment is asked about once (Payment.helpSentAt).
// The billing job also asks on its own (autoPaymentHelp below), once a
// checkout has waited AUTO_AFTER_MINUTES without being paid.
//
// A free server's owner gets it too when they started buying something: a paid
// plan, or an extra (the AI assistant, consoles, an own domain), whose payment
// carries the server's own plan, FREE. So the message names what was being
// bought, never "plan Darmowy", and says the server itself stays free.

export type HelpResult = "sent" | "already" | "notPending";

/** Minutes an unfinished checkout waits before the automatic question. */
export const AUTO_AFTER_MINUTES = 10;
// Older checkouts are left alone, so the first run doesn't write about old ones.
const AUTO_MAX_AGE_MS = 2 * 60 * 60_000;
// One automatic question per customer in this long, however many checkouts they leave.
const AUTO_USER_GAP_MS = 7 * 24 * 60 * 60_000;

/**
 * Asks, without an admin, the buyers whose checkout has been waiting at least
 * AUTO_AFTER_MINUTES: the same message as the admin's button. Skipped when the
 * customer has since paid, is still trying (a newer checkout), was asked in the
 * last week, has written in the chat themselves since or is waiting for an answer
 * there since the last day, is an admin, or the payment is a card renewal or mcoins.
 */
export async function autoPaymentHelp(now = new Date()): Promise<number> {
  const waiting = await db.payment.findMany({
    where: {
      status: "PENDING",
      helpSentAt: null,
      renewal: false,
      amount: { gt: 0 },
      mcoinOrder: { is: null },
      chipIn: { is: null }, // not the owner paying
      user: { admin: false },
      createdAt: { lt: new Date(now.getTime() - AUTO_AFTER_MINUTES * 60_000), gt: new Date(now.getTime() - AUTO_MAX_AGE_MS) },
    },
    select: { id: true, userId: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
  // The message is signed by the first admin (the owner), as if they had clicked it.
  const admin = await db.user.findFirst({ where: { admin: true }, orderBy: { createdAt: "asc" }, select: { id: true } });
  let sent = 0;
  const seen = new Set<string>();
  for (const p of waiting) {
    if (seen.has(p.userId)) continue;
    seen.add(p.userId);
    const [later, asked, chat] = await Promise.all([
      // Paid since, or started another checkout: no question about this one.
      db.payment.count({ where: { userId: p.userId, id: { not: p.id }, createdAt: { gt: p.createdAt } } }),
      db.payment.count({ where: { userId: p.userId, helpSentAt: { gt: new Date(now.getTime() - AUTO_USER_GAP_MS) } } }),
      db.supportChat.findUnique({
        where: { userId: p.userId },
        select: { waitingSince: true, messages: { where: { fromStaff: false, createdAt: { gt: p.createdAt } }, take: 1, select: { id: true } } },
      }),
    ]);
    if (later > 0 || asked > 0) continue;
    // They're talking to us already: their question gets its answer, not this one on top.
    const waits = !!chat?.waitingSince && now.getTime() - chat.waitingSince.getTime() < 24 * 60 * 60_000;
    if (waits || (chat && chat.messages.length > 0)) continue;
    if ((await sendPaymentHelp(p.id, admin?.id ?? null, now)) === "sent") sent++;
  }
  return sent;
}

/** What the unfinished payment was for, to follow "płatność za": the thing itself, not the plan of the server it's for. */
function boughtItem(p: Payment & { server: { name: string } | null }, all: Messages): string {
  const t = all.paymentHelpMail;
  const extra = p.days
    ? null
    : p.aiDays > 0
      ? t.items.assistant
      : p.aiCreditUsd > 0
        ? t.items.topup
        : p.xboxDays > 0
          ? t.items.xbox
          : p.domainDays > 0
            ? t.items.domain
            : p.addonsOnly
              ? t.items.addons
              : p.upgradeFrom
                ? format(t.items.upgrade, { plan: all.plans[p.plan] })
                : null;
  if (extra) return p.server ? format(t.whatExtra, { item: extra, server: p.server.name }) : extra;
  const plan = all.plans[p.plan];
  return p.server ? format(t.whatServer, { server: p.server.name, plan }) : format(t.whatPlan, { plan });
}

export async function sendPaymentHelp(paymentId: string, adminId: string | null, now = new Date()): Promise<HelpResult> {
  const payment = await db.payment.findUnique({
    where: { id: paymentId },
    include: { user: { select: { id: true, email: true, locale: true } }, server: { select: { name: true, plan: true, lastPlayedAt: true } } },
  });
  if (!payment || payment.status !== "PENDING") return "notPending";
  // Claim it first, so two clicks (or two admins) send it only once.
  const claimed = await db.payment.updateMany({ where: { id: paymentId, status: "PENDING", helpSentAt: null }, data: { helpSentAt: now } });
  if (claimed.count === 0) return "already";

  const { user } = payment;
  const locale = isLocale(user.locale) ? user.locale : defaultLocale;
  const all = messages[locale];
  const t = all.paymentHelpMail;
  const vars = { what: boughtItem(payment, all), brand: BRAND_NAME, server: payment.server?.name ?? "", idleDays: FREE_IDLE_DAYS };
  // The server runs for free and nothing is owed for it: said right after the first line, before any talk of paying.
  const free = payment.server?.plan === "FREE";
  // Unless it's about to be deleted because nobody uses it: its owner may be paying to keep it.
  const idle = free && payment.server!.lastPlayedAt < idleSince(now);
  const paragraphs = (free ? [t.paragraphs[0], idle ? t.idleServer : t.freeServer, ...t.paragraphs.slice(1)] : t.paragraphs).map((p) => format(p, vars));

  const chat = await postMessage(user.id, "staff", adminId, paragraphs.join("\n\n"), locale, { quiet: true });
  if (!chat.ok) console.error(`[payment help] chat message for user ${user.id} failed:`, chat.error);

  const app = process.env.APP_URL ?? "http://localhost:3000";
  const url = `${app}/dashboard/support`;
  const mail = buttonMail({
    kind: "plan",
    to: user.email,
    subject: format(free && !idle ? t.freeSubject : t.subject, vars),
    paragraphs,
    button: t.button,
    url,
    footer: format(all.planMail.footer, { brand: BRAND_NAME, contact: `${app}/kontakt` }),
  });
  await sendPush([user.id], { title: mail.subject, body: paragraphs[1] ?? paragraphs[0], url });
  try {
    await sendMail(mail);
  } catch (err) {
    console.error(`[mail] payment help for user ${user.id} failed:`, err);
  }
  console.info("payment help sent", paymentId, user.id);
  return "sent";
}
