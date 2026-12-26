import type { Server } from "@prisma/client";
import { planById } from "./plans";
import { serverPlayerLimit, viewDistanceMax } from "./settings";

/** The Settings form as it stands, with the changes asked for, for saveSettingsAction. */
export function settingsForm(s: Server, change: Record<string, unknown>) {
  const v = { ...change };
  const flag = (key: string, current: boolean) => (typeof v[key] === "boolean" ? (v[key] as boolean) : current);
  const form = new FormData();
  form.set("version", s.version);
  form.set("gameMode", typeof v.gameMode === "string" ? v.gameMode : s.gameMode);
  form.set("difficulty", typeof v.difficulty === "string" ? v.difficulty : s.difficulty);
  form.set("motd", typeof v.motd === "string" ? v.motd : s.motd);
  // What a bigger plan let the owner pick before is cut to this plan's limits, as the Settings page does.
  const max = typeof v.maxPlayers === "number" ? v.maxPlayers : s.maxPlayers && Math.min(s.maxPlayers, serverPlayerLimit(s, planById(s.plan)));
  if (max != null) form.set("maxPlayers", String(max));
  const checks: [string, boolean][] = [
    ["pvp", s.pvp],
    ["allowFlight", s.allowFlight],
    ["hardcore", s.hardcore],
    ["commandBlocks", s.commandBlocks],
    ["allowNether", s.allowNether],
    ["allowEnd", s.allowEnd],
    ["forceGamemode", s.forceGamemode],
    ["spawnMonsters", s.spawnMonsters],
    ["whitelist", s.whitelist],
  ];
  for (const [key, current] of checks) if (flag(key, current)) form.set(key, "on");
  // Kept exactly as they are, whatever `change` says.
  if (!s.onlineMode) form.set("nonPremium", "on");
  if (s.crossplay) form.set("crossplay", "on");
  if (s.hubLink) form.set("hubLink", "on");
  if (s.alphaMods) form.set("alphaMods", "on");
  form.set("spawnProtection", String(typeof v.spawnProtection === "number" ? v.spawnProtection : s.spawnProtection));
  const view = typeof v.viewDistance === "number" ? v.viewDistance : s.viewDistance && Math.min(s.viewDistance, viewDistanceMax(s.plan));
  if (view != null) form.set("viewDistance", String(view));
  const players = Array.isArray(v.whitelistPlayers) ? v.whitelistPlayers.filter((p): p is string => typeof p === "string") : s.whitelistPlayers;
  form.set("players", players.join("\n"));
  return form;
}
