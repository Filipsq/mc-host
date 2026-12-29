// Our own Minecraft server (repo mc-server), announced on the home page. It answers
// at the bare address of the site (MAIN_ADDRESS in addons.ts).

/** The day it opens. Moving the opening: change the two dates here and `ownServer.phases` in the messages. */
const OPENS = "2027-01-02T00:00:00+01:00";
const DAY_AFTER = "2027-01-03T00:00:00+01:00";

export type LaunchPhase = "soon" | "today" | "open";

export function launchPhase(now = new Date()): LaunchPhase {
  if (now.getTime() < Date.parse(OPENS)) return "soon";
  return now.getTime() < Date.parse(DAY_AFTER) ? "today" : "open";
}

/** The games in the order of the clip (public/serwer/przelot.*): when each one starts in it, in seconds,
 *  and the colour of its portal in the hub. Before the first one the clip shows the whole hub. */
export const OWN_SERVER_GAMES = [
  { id: "lowcy", from: 2.4, color: "#8dff4a" },
  { id: "legendy", from: 9.6, color: "#c07bff" },
  { id: "smecz", from: 12.8, color: "#ffa53a" },
  { id: "lewiatan", from: 16, color: "#4fe3e6" },
] as const;
export const OWN_SERVER_CLIP_END = 19.8;
