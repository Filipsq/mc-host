import { blackFridayOn } from "./blackFriday";
import { halloweenOn } from "./halloween";

export const CHRISTMAS_CODE = "gwiazdka10";
export const CHRISTMAS_DISCOUNT = 10;

// Midnight in Warsaw, including all of New Year's Eve.
export function christmasOn(now = new Date()) {
  return now.getTime() >= Date.parse("2026-12-01T00:00:00+01:00") &&
    now.getTime() < Date.parse("2027-01-01T00:00:00+01:00") &&
    !halloweenOn(now) && !blackFridayOn(now);
}

export function isChristmasCode(code: string) {
  return code.toLowerCase().replace(/\s+/g, "") === CHRISTMAS_CODE && christmasOn();
}
