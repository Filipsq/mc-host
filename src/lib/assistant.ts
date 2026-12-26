import type { AiLevel, Server } from "@prisma/client";
import type { Currency } from "@/i18n/config";

// The paid AI assistant (Fiq, 2026-12-14): on a server's "Asystent AI" page the
// owner writes or says what they want ("dodaj mody na samochody", "czemu serwer
// padł?") and Claude does it through the panel's own actions
// (src/app/dashboard/servers/[id]/asystent/run.ts). It's bought per server,
// ASSISTANT_DAYS at a time, on any plan, at one of three levels (Fiq,
// 2026-12-24): a higher one may use stronger models and has a bigger budget.
// The budget is what Claude may cost us, so a heavy user can't cost more than
// they paid. When it runs out before the days do, the owner tops it up. What's
// left of it is never lost: it waits, also past the paid days, for the next purchase.

export const ASSISTANT_DAYS = 30;

/** The models a request can be done with, cheapest first; the owner picks one of their level's for each request. */
export const BRAINS = ["fast", "smart", "top"] as const;
export type Brain = (typeof BRAINS)[number];

type LevelSpec = {
  id: AiLevel;
  // Price for ASSISTANT_DAYS with VAT, set per currency like the plans'.
  price: Record<Currency, number>;
  // USD a purchase lets Claude cost us: 35-47% of the price at 4.15 zł, so VAT,
  // the payment fee (paysafecard's 14% too) and a profit fit in the rest.
  creditUsd: number;
  brains: readonly Brain[]; // cheapest first; the first one is the default
};

export const ASSISTANT_LEVELS: LevelSpec[] = [
  { id: "STANDARD", price: { PLN: 15, EUR: 3.5, USD: 4, GBP: 3 }, creditUsd: 1.25, brains: ["fast"] },
  { id: "PRO", price: { PLN: 39, EUR: 9, USD: 10, GBP: 8 }, creditUsd: 4, brains: ["fast", "smart"] },
  { id: "MAX", price: { PLN: 79, EUR: 19, USD: 21, GBP: 16 }, creditUsd: 9, brains: ["fast", "smart", "top"] },
];

export const assistantLevel = (id: AiLevel) => ASSISTANT_LEVELS.find((l) => l.id === id)!;

const rank = (id: AiLevel) => ASSISTANT_LEVELS.findIndex((l) => l.id === id);

/** A level from a form; null when it isn't one. */
export const parseLevel = (v: unknown): AiLevel | null => ASSISTANT_LEVELS.find((l) => l.id === v)?.id ?? null;

type TopUp = { id: string; price: Record<Currency, number>; creditUsd: number };

/** Top-ups of the budget: no days, any level. The bigger, the more per złoty. */
export const ASSISTANT_TOPUPS: TopUp[] = [
  { id: "s", price: { PLN: 10, EUR: 2.5, USD: 3, GBP: 2 }, creditUsd: 1 },
  { id: "m", price: { PLN: 25, EUR: 6, USD: 7, GBP: 5 }, creditUsd: 2.75 },
  { id: "l", price: { PLN: 50, EUR: 12, USD: 13, GBP: 10 }, creditUsd: 5.75 },
];

/** A top-up paid for after the days ran out (a slow transfer) still gets this long to be used. */
export const TOPUP_GRACE_DAYS = 7;

/**
 * About what one request costs with each model, in USD, for "that's enough for
 * about 50 small requests". Worked out from the prompt's size and list prices on
 * 2026-12-24, not measured: correct them once AiUsage has enough real requests.
 */
const JOB_USD: Record<Brain, { small: number; script: number }> = {
  fast: { small: 0.01, script: 0.03 },
  smart: { small: 0.07, script: 0.25 },
  top: { small: 0.13, script: 0.45 },
};

const roundish = (n: number) => (n >= 100 ? Math.floor(n / 10) * 10 : n >= 20 ? Math.floor(n / 5) * 5 : Math.floor(n));

/** How many small requests or scripts a budget is about enough for, rounded down. */
export function jobsFor(usd: number, brain: Brain) {
  const job = JOB_USD[brain];
  const n = (cost: number) => roundish(Math.max(0, usd) / cost + 1e-9);
  return { small: n(job.small), script: n(job.script) };
}

type AiFields = Pick<Server, "aiUntil" | "aiCreditUsd">;

/** Whether the server's bought days of the assistant are still running. */
export const assistantPaid = (s: Pick<Server, "aiUntil">, now = new Date()) => !!s.aiUntil && s.aiUntil > now;

/** Whether the assistant may work now: paid for, with budget left. */
export const assistantReady = (s: AiFields, now = new Date()) => assistantPaid(s, now) && s.aiCreditUsd > 0.0005;

/** Where the bought days end once `days` more are paid for, counting from what's left. */
export function aiUntilAfter(s: Pick<Server, "aiUntil">, days: number, now = new Date()) {
  const from = assistantPaid(s, now) ? s.aiUntil! : now;
  return new Date(from.getTime() + days * 24 * 60 * 60 * 1000);
}

/** Levels that can be bought now: while the paid days run, not one below the server's own. */
export const levelsToBuy = (s: Pick<Server, "aiUntil" | "aiLevel">, now = new Date()) =>
  ASSISTANT_LEVELS.filter((l) => !assistantPaid(s, now) || rank(l.id) >= rank(s.aiLevel));

/** What a paid payment changes on its server. The days and the level stay as they were on a top-up. */
export function assistantAfter(s: Pick<Server, "aiUntil" | "aiLevel" | "aiCreditUsd">, p: { aiDays: number; aiLevel: AiLevel | null; aiCreditUsd: number }, now = new Date()) {
  const active = assistantPaid(s, now);
  if (p.aiDays <= 0) return { add: p.aiCreditUsd, data: active ? {} : { aiUntil: aiUntilAfter(s, TOPUP_GRACE_DAYS, now) } };
  const bought = p.aiLevel ?? "STANDARD"; // orders from before there were levels carry neither a level nor a budget
  // An older order for a lower level, paid late, doesn't take the higher one away.
  const aiLevel = active && rank(s.aiLevel) > rank(bought) ? s.aiLevel : bought;
  return { add: p.aiCreditUsd || assistantLevel(bought).creditUsd, data: { aiUntil: aiUntilAfter(s, p.aiDays, now), aiLevel } };
}

/** What adding `percent` of the level's limit for free changes on the server; like a top-up, it turns an ended assistant on for a few days. */
export function giftCredit(s: Pick<Server, "aiUntil" | "aiLevel" | "aiCreditUsd" | "aiCreditFull">, percent: number, now = new Date()) {
  const whole = assistantLevel(s.aiLevel).creditUsd;
  const add = (whole * percent) / 100;
  // Unlike a purchase, it doesn't move the bar's 100%, unless there's more now than that.
  return { add, data: { ...(!assistantPaid(s, now) && { aiUntil: aiUntilAfter(s, TOPUP_GRACE_DAYS, now) }), aiCreditFull: Math.max(s.aiCreditFull || whole, s.aiCreditUsd + add) } };
}

/** `usd` as a share of the full limit, 0-100. */
export const limitShare = (usd: number, full: number) => Math.max(0, Math.min(100, (usd / (full || ASSISTANT_LEVELS[0].creditUsd)) * 100));

/** The budget left for the bar on the page; never 0% while there's some left. */
export function creditPercent(s: Pick<Server, "aiCreditUsd" | "aiCreditFull">) {
  const share = limitShare(s.aiCreditUsd, s.aiCreditFull);
  return share > 0 ? Math.max(1, Math.round(share)) : 0;
}
