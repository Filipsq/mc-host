// Mcoin packs sold on /mcoiny (src/lib/mcoins.ts): price in złoty and how many mcoins it gives.
// The base is 10 mcoins per złoty; bigger packs give a growing bonus.
export type McoinPack = { id: string; pln: number; mcoins: number };

export const MCOIN_PACKS: readonly McoinPack[] = [
  { id: "p1", pln: 1, mcoins: 10 },
  { id: "p10", pln: 10, mcoins: 120 },
  { id: "p20", pln: 20, mcoins: 250 },
  { id: "p50", pln: 50, mcoins: 650 },
  { id: "p100", pln: 100, mcoins: 1400 },
];

export const MCOINS_PER_PLN = 10;

export function mcoinPack(id: string): McoinPack | undefined {
  return MCOIN_PACKS.find((p) => p.id === id);
}

/** Extra mcoins over the base rate, in percent (0 for the smallest pack). */
export function packBonus(pack: McoinPack) {
  return Math.round((pack.mcoins / (pack.pln * MCOINS_PER_PLN) - 1) * 100);
}

// A Java nick (3-16 letters, digits, _), or a Bedrock one through Floodgate (leading ".").
const NICK = /^\.?[A-Za-z0-9_]{3,16}$/;

/** The nick as typed, trimmed, if it can be a Minecraft nick. */
export function cleanNick(typed: string): string | null {
  const nick = typed.trim();
  return NICK.test(nick) ? nick : null;
}
