// The cheapest order to put enchanted books on an item with an anvil (Java Edition).
// Each anvil use costs the sacrifice's enchantments (level × book multiplier) plus both sides'
// "prior work" penalties (2^uses − 1), and every use raises the result's penalty. The order
// matters a lot, so we try every way of pairing the books (dynamic programming over subsets)
// and keep, for each set of books and each penalty count, the cheapest way to build it.

export type ItemKind =
  | "sword" | "axe" | "pickaxe" | "shovel" | "hoe" | "helmet" | "chestplate" | "leggings" | "boots"
  | "bow" | "crossbow" | "trident" | "mace" | "fishing_rod" | "elytra" | "shield";

export const ITEM_KINDS: [ItemKind, string][] = [
  ["sword", "Miecz"], ["axe", "Siekiera"], ["pickaxe", "Kilof"], ["shovel", "Łopata"], ["hoe", "Motyka"],
  ["helmet", "Hełm"], ["chestplate", "Napierśnik"], ["leggings", "Spodnie"], ["boots", "Buty"], ["bow", "Łuk"],
  ["crossbow", "Kusza"], ["trident", "Trójząb"], ["mace", "Buzdygan"], ["fishing_rod", "Wędka"], ["elytra", "Elytra"], ["shield", "Tarcza"],
];

type EnchantInfo = { id: string; name: string; max: number; book: number; items: ItemKind[]; group?: string };

const TOOLS: ItemKind[] = ["axe", "pickaxe", "shovel", "hoe"];
const ARMOR: ItemKind[] = ["helmet", "chestplate", "leggings", "boots"];
const ALL: ItemKind[] = ITEM_KINDS.map(([k]) => k);

// Book multipliers from the Minecraft Wiki ("Anvil mechanics"); `group` marks enchantments that exclude each other.
export const ENCHANTS: EnchantInfo[] = [
  { id: "protection", name: "Ochrona", max: 4, book: 1, items: ARMOR, group: "protection" },
  { id: "fire_protection", name: "Ochrona przed ogniem", max: 4, book: 1, items: ARMOR, group: "protection" },
  { id: "blast_protection", name: "Ochrona przed wybuchami", max: 4, book: 2, items: ARMOR, group: "protection" },
  { id: "projectile_protection", name: "Ochrona przed pociskami", max: 4, book: 1, items: ARMOR, group: "protection" },
  { id: "thorns", name: "Ciernie", max: 3, book: 4, items: ARMOR },
  { id: "respiration", name: "Oddychanie", max: 3, book: 2, items: ["helmet"] },
  { id: "aqua_affinity", name: "Wydajność pod wodą", max: 1, book: 2, items: ["helmet"] },
  { id: "swift_sneak", name: "Szybkie skradanie", max: 3, book: 4, items: ["leggings"] },
  { id: "feather_falling", name: "Powolne opadanie", max: 4, book: 1, items: ["boots"] },
  { id: "depth_strider", name: "Głębinowy wędrowiec", max: 3, book: 2, items: ["boots"], group: "boots" },
  { id: "frost_walker", name: "Mroźny piechur", max: 2, book: 2, items: ["boots"], group: "boots" },
  { id: "soul_speed", name: "Prędkość dusz", max: 3, book: 4, items: ["boots"] },
  { id: "sharpness", name: "Ostrość", max: 5, book: 1, items: ["sword", "axe"], group: "damage" },
  { id: "smite", name: "Pogromca nieumarłych", max: 5, book: 1, items: ["sword", "axe", "mace"], group: "damage" },
  { id: "bane_of_arthropods", name: "Zmora stawonogów", max: 5, book: 1, items: ["sword", "axe", "mace"], group: "damage" },
  { id: "knockback", name: "Odrzut", max: 2, book: 1, items: ["sword"] },
  { id: "fire_aspect", name: "Zaklęty ogień", max: 2, book: 2, items: ["sword", "mace"] },
  { id: "looting", name: "Grabież", max: 3, book: 2, items: ["sword"] },
  { id: "sweeping_edge", name: "Szerokie ostrze", max: 3, book: 2, items: ["sword"] },
  { id: "density", name: "Gęstość", max: 5, book: 1, items: ["mace"], group: "damage" },
  { id: "breach", name: "Wyłom", max: 4, book: 2, items: ["mace"], group: "damage" },
  { id: "wind_burst", name: "Podmuch wiatru", max: 3, book: 2, items: ["mace"] },
  { id: "efficiency", name: "Wydajność", max: 5, book: 1, items: TOOLS },
  { id: "silk_touch", name: "Jedwabny dotyk", max: 1, book: 4, items: TOOLS, group: "drops" },
  { id: "fortune", name: "Szczęście", max: 3, book: 2, items: TOOLS, group: "drops" },
  { id: "power", name: "Moc", max: 5, book: 1, items: ["bow"] },
  { id: "punch", name: "Uderzenie", max: 2, book: 2, items: ["bow"] },
  { id: "flame", name: "Płomień", max: 1, book: 2, items: ["bow"] },
  { id: "infinity", name: "Nieskończoność", max: 1, book: 4, items: ["bow"], group: "infinity" },
  { id: "multishot", name: "Wielostrzał", max: 1, book: 2, items: ["crossbow"], group: "crossbow" },
  { id: "piercing", name: "Przeszycie", max: 4, book: 1, items: ["crossbow"], group: "crossbow" },
  { id: "quick_charge", name: "Szybkie przeładowanie", max: 3, book: 1, items: ["crossbow"] },
  { id: "loyalty", name: "Lojalność", max: 3, book: 1, items: ["trident"], group: "trident" },
  { id: "riptide", name: "Torpeda", max: 3, book: 2, items: ["trident"], group: "riptide" },
  { id: "channeling", name: "Przewodnictwo", max: 1, book: 4, items: ["trident"], group: "trident" },
  { id: "impaling", name: "Przebicie", max: 5, book: 2, items: ["trident"] },
  { id: "luck_of_the_sea", name: "Morska fortuna", max: 3, book: 2, items: ["fishing_rod"] },
  { id: "lure", name: "Przynęta", max: 3, book: 2, items: ["fishing_rod"] },
  { id: "unbreaking", name: "Niezniszczalność", max: 3, book: 1, items: ALL },
  { id: "mending", name: "Naprawa", max: 1, book: 2, items: ALL, group: "infinity" },
];

const byId = new Map(ENCHANTS.map((e) => [e.id, e]));

/** Whether two enchantments can't be on one item. Riptide also excludes loyalty and channeling. */
export function conflicts(a: string, b: string): boolean {
  if (a === b) return false;
  const [x, y] = [byId.get(a), byId.get(b)];
  if (!x || !y) return false;
  // Mending shares a group with infinity, which only exists on bows.
  if (x.group && x.group === y.group) return true;
  const pair = [a, b].sort().join("+");
  return pair === "loyalty+riptide" || pair === "channeling+riptide";
}

export const enchantsFor = (kind: ItemKind) => ENCHANTS.filter((e) => e.items.includes(kind));

export type Pick = { id: string; level: number };

/** A step: put `right` on `left` in the anvil. Names say what each side is. */
export type Step = { left: string; right: string; levels: number };

export type Plan = { steps: Step[]; total: number; tooExpensive: boolean };

type Node = { cost: number; work: number; value: number; label: string; steps: Step[] };

const penalty = (work: number) => 2 ** work - 1;

/** Too expensive: the anvil refuses any single use costing 40 levels or more in survival. */
export const MAX_STEP = 39;

export function planEnchants(picks: Pick[], itemName = "Przedmiot"): Plan | null {
  const books = picks
    .map((p) => ({ ...p, info: byId.get(p.id) }))
    .filter((p): p is Pick & { info: EnchantInfo } => !!p.info)
    .slice(0, 10);
  if (books.length === 0) return { steps: [], total: 0, tooExpensive: false };
  const n = books.length;
  const bookValue = books.map((b) => Math.min(b.level, b.info.max) * b.info.book);
  const bookLabel = books.map((b) => `${b.info.name} ${roman(Math.min(b.level, b.info.max))}`);

  // best[mask] = cheapest trees of books only, one per work count.
  const best: Map<number, Node>[] = Array.from({ length: 1 << n }, () => new Map());
  const keep = (mask: number, node: Node) => {
    const old = best[mask].get(node.work);
    if (!old || node.cost < old.cost) best[mask].set(node.work, node);
  };
  for (let i = 0; i < n; i++) keep(1 << i, { cost: 0, work: 0, value: bookValue[i], label: bookLabel[i], steps: [] });
  for (let mask = 1; mask < 1 << n; mask++) {
    if ((mask & (mask - 1)) === 0) continue;
    // Split into a left and a right part; each split is tried both ways round.
    for (let left = (mask - 1) & mask; left > 0; left = (left - 1) & mask) {
      const right = mask ^ left;
      for (const a of best[left].values())
        for (const b of best[right].values()) {
          const levels = b.value + penalty(a.work) + penalty(b.work);
          if (levels > MAX_STEP) continue;
          keep(mask, {
            cost: a.cost + b.cost + levels,
            work: Math.max(a.work, b.work) + 1,
            value: a.value + b.value,
            label: `${a.label} + ${b.label}`,
            steps: [...a.steps, ...b.steps, { left: a.label, right: b.label, levels }],
          });
        }
    }
  }

  // The item goes on the left; groups of books (built above) go onto it one after another.
  const full = (1 << n) - 1;
  const itemBest: Map<number, Node>[] = Array.from({ length: 1 << n }, () => new Map());
  itemBest[0].set(0, { cost: 0, work: 0, value: 0, label: itemName, steps: [] });
  for (let mask = 0; mask < full; mask++) {
    for (const it of itemBest[mask].values()) {
      const rest = full ^ mask;
      for (let add = rest; add > 0; add = (add - 1) & rest) {
        for (const b of best[add].values()) {
          const levels = b.value + penalty(it.work) + penalty(b.work);
          if (levels > MAX_STEP) continue;
          const node: Node = {
            cost: it.cost + b.cost + levels,
            work: Math.max(it.work, b.work) + 1,
            value: 0,
            label: itemName,
            steps: [...it.steps, ...b.steps, { left: it.label, right: b.label, levels }],
          };
          const old = itemBest[mask | add].get(node.work);
          if (!old || node.cost < old.cost) itemBest[mask | add].set(node.work, node);
        }
      }
    }
  }
  const done = [...itemBest[full].values()].sort((a, b) => a.cost - b.cost)[0];
  if (!done) return { steps: [], total: 0, tooExpensive: true };
  return { steps: done.steps, total: done.cost, tooExpensive: false };
}

const ROMAN = ["", "I", "II", "III", "IV", "V"];
export const roman = (n: number) => ROMAN[n] ?? String(n);

/** Experience points for going from 0 to `level` (to show how many points a plan really costs). */
export function xpForLevel(level: number): number {
  if (level <= 16) return level * level + 6 * level;
  if (level <= 31) return Math.round(2.5 * level * level - 40.5 * level + 360);
  return Math.round(4.5 * level * level - 162.5 * level + 2220);
}
