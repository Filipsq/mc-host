import { blackFridayOn } from "./blackFriday";
import { CHRISTMAS_CODE, CHRISTMAS_DISCOUNT, christmasOn } from "./christmas";
import { HALLOWEEN_CODE, HALLOWEEN_DISCOUNT, halloweenOn } from "./halloween";

// All boundaries use Polish local time. Midnight on Jan 3 is exclusive.
export const NEW_YEAR_END = Date.parse("2027-01-03T00:00:00+01:00");
export const NEW_YEAR = { key: "newYear", code: "nowyrok30", discount: 30, storage: "new-year-2027" } as const;

export function newYearOn(now = new Date()) {
  return now.getTime() >= Date.parse("2026-12-31T00:00:00+01:00") && now.getTime() < NEW_YEAR_END
    && !blackFridayOn(now) && !halloweenOn(now);
}

type Promo = { key: "newYear" | "christmas" | "halloween"; code: string; discount: number; storage?: string };

// The New Year game replaces the Christmas game on Dec 31. Honour already
// issued Christmas codes through their original deadline without combining them.
export function seasonalPromos(now = new Date()) {
  const active: Promo[] = [];
  if (newYearOn(now)) active.push(NEW_YEAR);
  if (christmasOn(now)) active.push({ key: "christmas", code: CHRISTMAS_CODE, discount: CHRISTMAS_DISCOUNT, storage: "christmas-2026" });
  if (halloweenOn(now)) active.push({ key: "halloween", code: HALLOWEEN_CODE, discount: HALLOWEEN_DISCOUNT });
  return active;
}

export function seasonalPromo(code?: string | null, now = new Date()) {
  const normalized = code?.toLowerCase().replace(/\s+/g, "");
  return normalized ? seasonalPromos(now).find(promo => promo.code === normalized) : undefined;
}

// Only the first checkout and its retries can use a seasonal code.
export function checkoutPromo(status: string | undefined, code?: string | null, now = new Date()) {
  return status === "AWAITING_PAYMENT" ? seasonalPromo(code, now) : undefined;
}
