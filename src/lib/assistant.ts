import type { Server } from "@prisma/client";
import type { Currency } from "@/i18n/config";

// The paid AI assistant (Fiq, 2026-12-14): on a server's "Asystent AI" page the
// owner writes or says what they want ("dodaj mody na samochody", "czemu serwer
// padł?") and Claude does it through the panel's own actions
// (src/app/dashboard/servers/[id]/asystent/run.ts). It's bought per server,
// ASSISTANT_DAYS at a time, on any plan. Each purchase adds a budget for Claude
// (assistantCreditUsd) so a heavy user can't cost more than they paid; when the
// budget runs out before the days do, the owner buys again.

export const ASSISTANT_DAYS = 30;

// Price for ASSISTANT_DAYS, set per currency like the plans'.
export const ASSISTANT_PRICE: Record<Currency, number> = { PLN: 15, EUR: 3.5, USD: 4, GBP: 3 };

/**
 * What one purchase lets Claude cost us, in USD: about 5 zł of 15 zł, leaving
 * the rest after VAT and the payment fee. A cheap model does the work and asks
 * a stronger one only for hard parts, so that's hundreds of requests.
 */
export const assistantCreditUsd = () => Number(process.env.AI_ASSISTANT_CREDIT_USD) || 1.25;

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

/** The budget left as a share of one purchase's, 0–100, for the bar on the page. */
export const creditPercent = (s: Pick<Server, "aiCreditUsd">) => Math.max(0, Math.min(100, Math.round((s.aiCreditUsd / assistantCreditUsd()) * 100)));
