// Christmas on the site (2026): falling block snow in the home hero, a string of
// lights under the top bar, a Santa hat on the logo and a bar pointing to gift
// servers (/prezent). No discount: only the look changes.
// It all switches itself off when the season ends; CHRISTMAS=on/off overrides
// the dates (to try it out, or to end it early).

export const CHRISTMAS_START = new Date("2026-12-12T23:00:00Z"); // 13.12 00:00 in Poland
export const CHRISTMAS_END = new Date("2026-12-30T23:00:00Z"); // 31.12 00:00 in Poland, so 30.12 is the last day

export function christmasOn(now = new Date()) {
  const forced = process.env.CHRISTMAS;
  if (forced === "on") return true;
  if (forced === "off") return false;
  return now >= CHRISTMAS_START && now < CHRISTMAS_END;
}
