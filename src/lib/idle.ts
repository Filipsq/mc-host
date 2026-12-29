import type { Server } from "@prisma/client";
import type { MonthSummary } from "./agent";

// When a free server nobody uses is deleted, and what counts as somebody using it.
// The world on a free plan has no copy, so a visit missed here is a world lost.
// billing.ts asks the machines and the database; the counting is kept here, where
// tests/idle.test.mjs can run it on its own.

const DAY = 24 * 60 * 60 * 1000;

/** After how many days with nobody playing a free server is deleted (the terms say so too). */
export const FREE_IDLE_DAYS = 30;
/** How long before that its owner is told. */
export const WARN_BEFORE_IDLE_DELETE_DAYS = 3;
/** The terms that allow it take effect then (14 days' notice, §12); nothing is deleted for being idle before. */
export const FREE_IDLE_FROM = new Date("2026-11-01T00:00:00+01:00");

/** Servers last used before this are idle long enough for their owner to be told. */
export const idleSince = (now: Date) => new Date(now.getTime() - (FREE_IDLE_DAYS - WARN_BEFORE_IDLE_DELETE_DAYS) * DAY);

const polishDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw" });

/** The last moment of the day `at` falls on in Poland: a server that goes "on 1 January" is there all that day. */
export function endOfPolishDay(at: Date): Date {
  const next = new Date(Date.parse(polishDay.format(at)) + DAY); // the next day at 00:00 UTC
  // That day starts 2 hours earlier in Poland in summer, 1 hour in winter.
  const summer = next.getTime() - 2 * 60 * 60 * 1000;
  const midnight = polishDay.format(summer) === polishDay.format(next) ? summer : summer + 60 * 60 * 1000;
  return new Date(midnight - 1);
}

/**
 * When a free server nobody plays on is deleted: at the end of the day that comes
 * FREE_IDLE_DAYS after its last visit, never sooner than WARN_BEFORE_IDLE_DELETE_DAYS
 * after its owner was told, and not before the terms allow it (FREE_IDLE_FROM).
 */
export function idleDeletionDate(server: Pick<Server, "lastPlayedAt" | "deletionWarnedAt">, now = new Date()) {
  const idle = server.lastPlayedAt.getTime() + FREE_IDLE_DAYS * DAY;
  const toldAt = server.deletionWarnedAt?.getTime() ?? now.getTime();
  return endOfPolishDay(new Date(Math.max(idle, toldAt + WARN_BEFORE_IDLE_DELETE_DAYS * DAY, FREE_IDLE_FROM.getTime())));
}

/** Whole days since the server's last visit, for the texts that warn about it. */
export const idleDays = (server: Pick<Server, "lastPlayedAt">, now = new Date()) => Math.floor((now.getTime() - server.lastPlayedAt.getTime()) / DAY);

/** The times a month's summary tells: its record and its busiest day; any play at all came after its start. */
export function summaryTimes(m: Pick<MonthSummary, "month" | "activeMinutes" | "peakAt" | "busiestDay">): number[] {
  if (!m.activeMinutes) return [];
  return [Date.parse(`${m.month}-01`), (m.peakAt ?? 0) * 1000, Date.parse(m.busiestDay ?? "")];
}

/** When the agent wrote a line of its log ("2026/12/29 11:28:50 router: ...", in UTC). NaN for anything else. */
export function logLineTime(line: string | undefined): number {
  const at = line?.match(/^(\d{4})\/(\d\d)\/(\d\d) (\d\d:\d\d:\d\d) /);
  return at ? Date.parse(`${at[1]}-${at[2]}-${at[3]}T${at[4]}Z`) : NaN;
}

/**
 * The newest of `times` (milliseconds) after the server's last known visit, or null.
 * NaN is a time nobody knows; one in the future is a clock running ahead, so now.
 */
export function newerVisit(server: Pick<Server, "lastPlayedAt">, times: number[], now: Date): Date | null {
  const last = Math.min(now.getTime(), Math.max(0, ...times.filter((t) => !Number.isNaN(t))));
  return last > server.lastPlayedAt.getTime() ? new Date(last) : null;
}
