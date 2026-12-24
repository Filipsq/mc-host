import "server-only";
import type { Payment } from "@prisma/client";
import type { Messages } from "@/i18n/messages";
import { format } from "@/i18n/messages";
import { ADDONS, type AddonId } from "@/lib/addons";
import { toPln, type Rates } from "@/lib/exchange";
import type { Formats } from "./format";
import { warsawMidnight } from "./activity";

/** How many days the chart can show; the sums for the same number of days before are compared with them. */
export const CHART_DAYS = 30;

export type RevenuePayment = Pick<
  Payment,
  "id" | "plan" | "days" | "amount" | "currency" | "paidAt" | "upgradeFrom" | "renewal" | "addons" | "addonsOnly" | "xboxDays" | "domainDays" | "aiDays" | "aiLevel" | "aiCreditUsd" | "paysafecard"
> & {
  user: { id: string; email: string };
  server: { id: string; name: string } | null;
  gift: { code: string } | null;
  mcoinOrder: { nick: string; mcoins: number } | null;
};

/** One purchase as the day's window lists it. */
export type RevenueItem = { id: string; time: string; userId: string; email: string; server: { id: string; name: string } | null; what: string; amount: string; renewal: boolean };

/** One day of the chart, newest last. `pln` (grosze, other currencies at the NBP rate) sets the bar's height. */
export type RevenueDay = { key: string; label: string; short: string; date: string; today: boolean; pln: number; total: string; items: RevenueItem[] };

const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw" });

/** The calendar day `back` days before `key` ("2026-12-22"), counted on the calendar so summer time can't skip a day. */
function daysBefore(key: string, back: number) {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

/** Midnight (Polish time) that the chart's data starts at: twice CHART_DAYS back, so the oldest range has one to compare with. */
export function revenueSince(now: Date) {
  return warsawMidnight(now, daysBefore(dayKey.format(now), 2 * CHART_DAYS - 1));
}

/** What a payment bought, in a few words: "Standard, 30 dni + Własna domena", "Ulepszenie Starter → Pro", "500 mcoin dla Steve". */
export function describePayment(p: RevenuePayment, all: Messages) {
  const t = all.admin;
  const r = t.revenueChart;
  const addonNames = p.addons.filter((a): a is AddonId => (ADDONS as readonly string[]).includes(a)).map((a) => all.paidAddons.names[a]);
  if (p.mcoinOrder) return format(t.mcoinPayment, { n: p.mcoinOrder.mcoins, nick: p.mcoinOrder.nick });
  // Bought together with a plan, it's named after it below.
  const ai = p.aiDays > 0 ? format(r.ai, { level: all.assistant.levels[p.aiLevel ?? "STANDARD"].name, n: p.aiDays }) : p.aiCreditUsd > 0 ? r.aiTopup : "";
  if (ai && !p.days) return ai;
  if (p.xboxDays > 0) return format(r.xbox, { n: p.xboxDays });
  if (p.domainDays > 0) return format(r.domain, { n: p.domainDays });
  if (p.addonsOnly) return format(r.addons, { names: addonNames.join(", ") });
  const base = p.upgradeFrom ? format(t.upgradeRow, { from: all.plans[p.upgradeFrom], plan: all.plans[p.plan] }) : format(t.paidDays, { plan: all.plans[p.plan], n: p.days });
  const extras = [...addonNames, ...(ai ? [ai] : [])];
  const withAddons = extras.length > 0 && !p.upgradeFrom ? `${base} + ${extras.join(", ")}` : base;
  return p.gift ? format(r.gift, { what: withAddons }) : withAddons;
}

/**
 * The last CHART_DAYS days and the CHART_DAYS before them, one entry per Polish calendar day (oldest first), with each
 * day's purchases (newest first). Days without sales are kept, so the chart shows the gaps.
 */
export function revenueDays(payments: RevenuePayment[], now: Date, rates: Rates | null, all: Messages, f: Formats): RevenueDay[] {
  const todayKey = dayKey.format(now);
  const labelDay = new Intl.DateTimeFormat(f.locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const shortDay = new Intl.DateTimeFormat(f.locale, { weekday: "short", timeZone: "UTC" });
  const dateDay = new Intl.DateTimeFormat(f.locale, { day: "numeric", month: "numeric", timeZone: "UTC" });
  const byDay = new Map<string, RevenuePayment[]>();
  for (const p of payments) {
    if (!p.paidAt) continue;
    const key = dayKey.format(p.paidAt);
    byDay.set(key, [...(byDay.get(key) ?? []), p]);
  }
  const days: RevenueDay[] = [];
  for (let back = 2 * CHART_DAYS - 1; back >= 0; back--) {
    const key = daysBefore(todayKey, back);
    const list = (byDay.get(key) ?? []).sort((a, b) => b.paidAt!.getTime() - a.paidAt!.getTime());
    const noon = new Date(`${key}T12:00:00Z`);
    days.push({
      key,
      label: labelDay.format(noon),
      short: shortDay.format(noon),
      date: dateDay.format(noon),
      today: back === 0,
      pln: list.reduce((sum, p) => sum + (toPln(p.amount, p.currency, rates) ?? 0), 0),
      total: f.totals(list) || f.money(0, "PLN"),
      items: list.map((p) => ({
        id: p.id,
        time: f.time(p.paidAt!),
        userId: p.user.id,
        email: p.user.email,
        server: p.server,
        what: describePayment(p, all),
        amount: f.money(p.amount, p.currency),
        renewal: p.renewal,
      })),
    });
  }
  return days;
}
