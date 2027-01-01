import "server-only";
import { db } from "./db";

// Brevo's free plan sends 300 emails a day. What we give it beyond that it accepts as
// usual, but keeps in a queue and delivers late or never, so a confirmation link could
// wait behind hundreds of reminders. So emails are counted here by kind, and the ones
// that can wait stop early enough to leave room for the ones someone is waiting for.

export const MAIL_KINDS = ["verify", "reset", "plan", "chat", "friends", "alert", "adminChat", "comeback", "offer"] as const;
/**
 * verify, reset: the links to confirm an address and set a new password. plan: plans,
 * payments, gifts and deletion warnings. chat: our answers to a customer. friends: a
 * server shared with someone. alert: a crash or a machine problem. adminChat: new
 * messages and reports, to the admins. comeback, offer: reminders nobody asked for.
 */
export type MailKind = (typeof MAIL_KINDS)[number];

/** What Brevo's free plan sends in a day. */
export const FREE_DAILY = 300;

/** These go out only while more than this many emails are left today. All others always go out. */
const LEAVE: Partial<Record<MailKind, number>> = { comeback: 150, offer: 150, adminChat: 100 };

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** The date in Poland, "2027-01-01". */
const dayOf = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw" }).format(at);

/** Adds one to today's count. Never throws: a count must not stop an email. */
export async function countMail(kind: MailKind, ok: boolean): Promise<void> {
  const day = dayOf(new Date());
  const add = ok ? "sent" : "failed";
  if (ok && store.mailAccount) store.mailAccount.since++;
  await db.mailCount
    .upsert({ where: { day_kind: { day, kind } }, create: { day, kind, [add]: 1 }, update: { [add]: { increment: 1 } } })
    .catch((err) => console.error("[mail] not counted", kind, err));
}

/** Our own counts of the last `days` days, newest first. */
export function mailCounts(days: number, now = new Date()) {
  return db.mailCount.findMany({ where: { day: { gt: dayOf(new Date(now.getTime() - days * DAY)) } }, orderBy: [{ day: "desc" }, { sent: "desc" }] });
}

async function brevo<T>(path: string): Promise<T> {
  const res = await fetch(`${process.env.BREVO_API_URL ?? "https://api.brevo.com"}/v3/${path}`, {
    headers: { "api-key": process.env.BREVO_API_KEY ?? "", accept: "application/json" },
    signal: AbortSignal.timeout(8_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Brevo answered ${res.status} to ${path.split("?")[0]}: ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

type Account = { free: boolean; credits: number };

// The last answer about our plan, and how many emails went out after it. An error is
// remembered too, so a Brevo that's down isn't asked before every email.
const store = globalThis as unknown as { mailAccount?: { at: number; value: Account | null; since: number } };

async function account(now: Date): Promise<(Account & { since: number }) | null> {
  const known = store.mailAccount;
  if (!known || Math.abs(now.getTime() - known.at) >= 5 * MINUTE) {
    const value = await brevo<{ plan?: { type: string; credits?: number }[] }>("account")
      .then(({ plan = [] }): Account | null => {
        const mail = plan.filter((p) => p.type !== "sms");
        if (mail.length === 0) return null;
        return { free: mail.every((p) => p.type === "free"), credits: mail.reduce((sum, p) => sum + (p.credits ?? 0), 0) };
      })
      .catch((err) => {
        console.error("[mail] Brevo didn't say how many emails are left:", err);
        return null;
      });
    store.mailAccount = { at: now.getTime(), value, since: 0 };
  }
  const { value, since } = store.mailAccount!;
  return value && { ...value, since };
}

export type MailsLeft = { free: boolean; left: number; sentToday: number };

/**
 * How many emails Brevo will still send today. On the free plan (and when Brevo doesn't
 * answer) our own count of today's caps what it says. Null when emails are off.
 */
export async function mailsLeft(now = new Date()): Promise<MailsLeft | null> {
  if (!process.env.BREVO_API_KEY) return null;
  const [known, today] = await Promise.all([account(now), db.mailCount.aggregate({ where: { day: dayOf(now) }, _sum: { sent: true } })]);
  const sentToday = today._sum.sent ?? 0;
  const byCount = FREE_DAILY - sentToday;
  const byBrevo = known ? known.credits - known.since : byCount;
  const free = known?.free ?? true;
  return { free, left: Math.max(0, free ? Math.min(byBrevo, byCount) : byBrevo), sentToday };
}

/** Whether an email of this kind may go out now, or has to leave room for more important ones. Never throws. */
export async function mailRoom(kind: MailKind): Promise<boolean> {
  const leave = LEAVE[kind];
  if (leave === undefined) return true;
  try {
    const left = await mailsLeft();
    return !left || left.left > leave;
  } catch (err) {
    console.error("[mail] room not checked", kind, err);
    return true;
  }
}

export type MailDay = { date: string; requests: number; delivered: number; blocked: number; hardBounces: number; softBounces: number };

/** Brevo's own numbers for the last days, newest first: given to it, and really delivered. */
export const brevoDays = (days: number) =>
  brevo<{ reports?: MailDay[] }>(`smtp/statistics/reports?days=${days}&limit=${days}&sort=desc`).then((r) =>
    (r.reports ?? []).map(({ date, requests, delivered, blocked, hardBounces, softBounces }) => ({ date, requests, delivered, blocked, hardBounces, softBounces })),
  );

/** What became of the emails to one address in the last week, newest first. */
export const mailEvents = (email: string) =>
  brevo<{ events?: { date: string; event: string; subject?: string; reason?: string }[] }>(
    `smtp/statistics/events?days=7&limit=100&sort=desc&email=${encodeURIComponent(email)}`,
  ).then((r) => (r.events ?? []).map(({ date, event, subject, reason }) => ({ date, event, subject, reason })));
