import type { Plan } from "@prisma/client";
import { plans } from "./plans";

/** Holds the mod pack or plan someone picked on the home page before signing up, to open it on the create page after (src/app/graj). */
export const START_PACK_COOKIE = "start-pack";

const SLUG = /^[A-Za-z0-9_-]{2,64}$/;

/** The plan named in a link ("PRO"), or undefined for anything else. */
export function planFromLink(value: string | undefined | null): Plan | undefined {
  return plans.find((p) => p.id === value)?.id;
}

/** "pack:<modrinth slug>", "cf:<curseforge slug>" or "plan:<plan>" as the create page's query, or null for anything else. */
export function startPackQuery(value: string | undefined | null) {
  const m = value?.match(/^(pack|cf|plan):(.+)$/);
  if (!m || (m[1] === "plan" ? !planFromLink(m[2]) : !SLUG.test(m[2]))) return null;
  return `${m[1]}=${encodeURIComponent(m[2])}`;
}
