// Builds Minecraft Java commands from a form: /give with a name, lore and enchantments,
// /tellraw, /title and /effect. Item data changed twice, so /give is written per version:
// NBT tags before 1.20.5, item components with JSON text until 1.21.4, and components with
// SNBT text from 1.21.5 (which also covers the 26.x versions).

export const GIVE_VERSIONS = ["1.21.5", "1.20.5", "1.17"] as const;
export type GiveVersion = (typeof GIVE_VERSIONS)[number];

export const GIVE_VERSION_NAMES: Record<GiveVersion, string> = {
  "1.21.5": "1.21.5 i nowsze (także 26.x)",
  "1.20.5": "1.20.5 – 1.21.4",
  "1.17": "1.17 – 1.20.4",
};

/** The /give format for a server's Minecraft version ("LATEST", "1.20.4", "26.1"...). */
export function giveVersionFor(mc: string | null | undefined): GiveVersion {
  const m = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(mc ?? "");
  if (!m) return "1.21.5";
  const [major, minor, patch] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
  if (major > 1) return "1.21.5"; // year-based versions (26.x) are newer than 1.21
  if (minor > 21 || (minor === 21 && patch >= 5)) return "1.21.5";
  if (minor > 20 || (minor === 20 && patch >= 5)) return "1.20.5";
  return "1.17";
}

export const TEXT_COLORS = [
  "white", "yellow", "gold", "red", "dark_red", "light_purple", "dark_purple", "blue",
  "dark_blue", "aqua", "dark_aqua", "green", "dark_green", "gray", "dark_gray", "black",
] as const;
export type TextColor = (typeof TEXT_COLORS)[number];

export type StyledText = { text: string; color: TextColor | string; bold?: boolean; italic?: boolean };

/** Item and enchantment IDs: lowercase letters, digits and _ (with an optional namespace). */
export const cleanId = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/^minecraft:/, "")
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_:./-]/g, "");

/** Selectors and nicks: @p, @a, @s, a nick, or a selector with [...] arguments. */
export const cleanTarget = (s: string) => s.replace(/[\r\n]/g, "").trim().slice(0, 120) || "@p";

/** JSON text: the format every version reads for /tellraw and /title. */
export function jsonText(t: StyledText): string {
  const o: Record<string, unknown> = { text: t.text };
  if (t.color && t.color !== "white") o.color = t.color;
  if (t.bold) o.bold = true;
  if (t.italic !== undefined) o.italic = t.italic;
  return JSON.stringify(o);
}

/** SNBT text (1.21.5+): {text:"Miecz",color:"gold",italic:false}. */
function snbtText(t: StyledText): string {
  const parts = [`text:${JSON.stringify(t.text)}`];
  if (t.color && t.color !== "white") parts.push(`color:${JSON.stringify(t.color)}`);
  if (t.bold) parts.push("bold:true");
  if (t.italic !== undefined) parts.push(`italic:${t.italic}`);
  return `{${parts.join(",")}}`;
}

/** A JSON string inside single quotes, the way NBT and old components hold text. */
const quotedJson = (t: StyledText) => `'${jsonText(t).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

export type GiveInput = {
  target: string;
  item: string;
  count: number;
  name?: StyledText;
  lore: StyledText[];
  enchantments: { id: string; level: number }[];
  unbreakable: boolean;
  hideEnchantGlint?: boolean;
};

export function giveCommand(g: GiveInput, version: GiveVersion): string {
  const item = cleanId(g.item) || "diamond_sword";
  const count = Math.min(Math.max(Math.round(g.count) || 1, 1), 6400);
  // Names in the game are italic unless told otherwise; a custom name rarely wants that.
  const name = g.name?.text ? { ...g.name, italic: g.name.italic ?? false } : undefined;
  const lore = g.lore.filter((l) => l.text).map((l) => ({ ...l, italic: l.italic ?? false }));
  const ench = g.enchantments
    .map((e) => ({ id: cleanId(e.id), level: Math.min(Math.max(Math.round(e.level) || 1, 1), 255) }))
    .filter((e) => e.id);
  const tail = count > 1 ? ` ${count}` : "";
  const target = cleanTarget(g.target);

  if (version === "1.17") {
    const tags: string[] = [];
    const display: string[] = [];
    if (name) display.push(`Name:${quotedJson(name)}`);
    if (lore.length) display.push(`Lore:[${lore.map(quotedJson).join(",")}]`);
    if (display.length) tags.push(`display:{${display.join(",")}}`);
    if (ench.length) tags.push(`Enchantments:[${ench.map((e) => `{id:"${e.id}",lvl:${e.level}s}`).join(",")}]`);
    if (g.unbreakable) tags.push("Unbreakable:1b");
    return `give ${target} ${item}${tags.length ? `{${tags.join(",")}}` : ""}${tail}`;
  }

  const modern = version === "1.21.5";
  const text = modern ? snbtText : quotedJson;
  const comps: string[] = [];
  if (name) comps.push(`custom_name=${text(name)}`);
  if (lore.length) comps.push(`lore=[${lore.map(text).join(",")}]`);
  if (ench.length) {
    const levels = ench.map((e) => `"${e.id}":${e.level}`).join(",");
    comps.push(modern ? `enchantments={${levels}}` : `enchantments={levels:{${levels}}}`);
  }
  if (g.unbreakable) comps.push("unbreakable={}");
  if (g.hideEnchantGlint) comps.push("enchantment_glint_override=false");
  return `give ${target} ${item}${comps.length ? `[${comps.join(",")}]` : ""}${tail}`;
}

export function tellrawCommand(target: string, parts: StyledText[]): string {
  const list = parts.filter((p) => p.text);
  const body = list.length === 1 ? jsonText(list[0]) : `[${['""', ...list.map(jsonText)].join(",")}]`;
  return `tellraw ${cleanTarget(target)} ${body}`;
}

export type TitleInput = {
  target: string;
  title: StyledText;
  subtitle?: StyledText;
  actionbar?: StyledText;
  /** Seconds. */
  fadeIn: number;
  stay: number;
  fadeOut: number;
};

/** The commands for a title, in the order they must run: times, subtitle, then the title itself. */
export function titleCommands(t: TitleInput): string[] {
  const target = cleanTarget(t.target);
  const ticks = (s: number) => Math.min(Math.max(Math.round(s * 20), 0), 72000);
  const out = [`title ${target} times ${ticks(t.fadeIn)} ${ticks(t.stay)} ${ticks(t.fadeOut)}`];
  if (t.subtitle?.text) out.push(`title ${target} subtitle ${jsonText(t.subtitle)}`);
  if (t.actionbar?.text) out.push(`title ${target} actionbar ${jsonText(t.actionbar)}`);
  if (t.title.text) out.push(`title ${target} title ${jsonText(t.title)}`);
  return out;
}

export function effectCommand(target: string, effect: string, seconds: number | "infinite", level: number, hideParticles: boolean): string {
  const time = seconds === "infinite" ? "infinite" : String(Math.min(Math.max(Math.round(seconds) || 1, 1), 1000000));
  const amp = Math.min(Math.max(Math.round(level) || 1, 1), 256) - 1;
  return `effect give ${cleanTarget(target)} ${cleanId(effect) || "speed"} ${time} ${amp}${hideParticles ? " true" : ""}`;
}

/** Common items with Polish names, for the picker; any other ID can be typed in. */
export const ITEMS: [string, string][] = [
  ["diamond_sword", "Diamentowy miecz"], ["netherite_sword", "Netherytowy miecz"], ["diamond_pickaxe", "Diamentowy kilof"],
  ["netherite_pickaxe", "Netherytowy kilof"], ["diamond_axe", "Diamentowa siekiera"], ["netherite_axe", "Netherytowa siekiera"],
  ["diamond_shovel", "Diamentowa łopata"], ["bow", "Łuk"], ["crossbow", "Kusza"], ["trident", "Trójząb"], ["mace", "Buzdygan"],
  ["fishing_rod", "Wędka"], ["shield", "Tarcza"], ["elytra", "Elytra"], ["diamond_helmet", "Diamentowy hełm"],
  ["diamond_chestplate", "Diamentowy napierśnik"], ["diamond_leggings", "Diamentowe spodnie"], ["diamond_boots", "Diamentowe buty"],
  ["netherite_helmet", "Netherytowy hełm"], ["netherite_chestplate", "Netherytowy napierśnik"], ["netherite_leggings", "Netherytowe spodnie"],
  ["netherite_boots", "Netherytowe buty"], ["golden_apple", "Złote jabłko"], ["enchanted_golden_apple", "Zaklęte złote jabłko"],
  ["totem_of_undying", "Totem nieśmiertelności"], ["ender_pearl", "Perła Kresu"], ["firework_rocket", "Fajerwerk"],
  ["experience_bottle", "Butelka z doświadczeniem"], ["diamond", "Diament"], ["emerald", "Szmaragd"], ["netherite_ingot", "Sztabka netherytu"],
  ["iron_ingot", "Sztabka żelaza"], ["gold_ingot", "Sztabka złota"], ["cooked_beef", "Pieczona wołowina"], ["book", "Książka"],
  ["paper", "Papier"], ["stick", "Patyk"], ["nether_star", "Gwiazda Netheru"], ["beacon", "Magiczna latarnia"], ["tripwire_hook", "Zaczep (klucz do skrzyń)"],
];

export const ENCHANTMENTS: [string, string, number][] = [
  ["sharpness", "Ostrość", 5], ["smite", "Pogromca nieumarłych", 5], ["bane_of_arthropods", "Zmora stawonogów", 5],
  ["knockback", "Odrzut", 2], ["fire_aspect", "Zaklęty ogień", 2], ["looting", "Grabież", 3], ["sweeping_edge", "Szerokie ostrze", 3],
  ["efficiency", "Wydajność", 5], ["fortune", "Szczęście", 3], ["silk_touch", "Jedwabny dotyk", 1], ["unbreaking", "Niezniszczalność", 3],
  ["mending", "Naprawa", 1], ["protection", "Ochrona", 4], ["fire_protection", "Ochrona przed ogniem", 4],
  ["blast_protection", "Ochrona przed wybuchami", 4], ["projectile_protection", "Ochrona przed pociskami", 4],
  ["feather_falling", "Powolne opadanie", 4], ["thorns", "Ciernie", 3], ["respiration", "Oddychanie", 3], ["aqua_affinity", "Wydajność pod wodą", 1],
  ["depth_strider", "Głębinowy wędrowiec", 3], ["frost_walker", "Mroźny piechur", 2], ["soul_speed", "Prędkość dusz", 3],
  ["swift_sneak", "Szybkie skradanie", 3], ["power", "Moc", 5], ["punch", "Uderzenie", 2], ["flame", "Płomień", 1], ["infinity", "Nieskończoność", 1],
  ["multishot", "Wielostrzał", 1], ["piercing", "Przeszycie", 4], ["quick_charge", "Szybkie przeładowanie", 3], ["loyalty", "Lojalność", 3],
  ["riptide", "Torpeda", 3], ["channeling", "Przewodnictwo", 1], ["impaling", "Przebicie", 5], ["density", "Gęstość", 5], ["breach", "Wyłom", 4],
  ["wind_burst", "Podmuch wiatru", 3], ["lure", "Przynęta", 3], ["luck_of_the_sea", "Morska fortuna", 3],
];

export const EFFECTS: [string, string][] = [
  ["speed", "Szybkość"], ["slowness", "Spowolnienie"], ["haste", "Pośpiech"], ["mining_fatigue", "Zmęczenie"], ["strength", "Siła"],
  ["instant_health", "Natychmiastowe leczenie"], ["instant_damage", "Natychmiastowe obrażenia"], ["jump_boost", "Zwiększony skok"],
  ["nausea", "Nudności"], ["regeneration", "Regeneracja"], ["resistance", "Odporność"], ["fire_resistance", "Odporność na ogień"],
  ["water_breathing", "Oddychanie pod wodą"], ["invisibility", "Niewidzialność"], ["blindness", "Ślepota"], ["night_vision", "Noktowizja"],
  ["hunger", "Głód"], ["weakness", "Osłabienie"], ["poison", "Trucizna"], ["wither", "Obumieranie"], ["health_boost", "Dodatkowe zdrowie"],
  ["absorption", "Absorpcja"], ["saturation", "Nasycenie"], ["glowing", "Blask"], ["levitation", "Lewitacja"], ["luck", "Szczęście"],
  ["slow_falling", "Powolne opadanie"], ["conduit_power", "Moc przewodni"], ["dolphins_grace", "Gracja delfina"], ["darkness", "Mrok"],
];

export const COLOR_NAMES: Record<TextColor, [string, string]> = {
  white: ["Biały", "#FFFFFF"], yellow: ["Żółty", "#FFFF55"], gold: ["Złoty", "#FFAA00"], red: ["Czerwony", "#FF5555"],
  dark_red: ["Ciemnoczerwony", "#AA0000"], light_purple: ["Różowy", "#FF55FF"], dark_purple: ["Fioletowy", "#AA00AA"],
  blue: ["Niebieski", "#5555FF"], dark_blue: ["Granatowy", "#0000AA"], aqua: ["Błękitny", "#55FFFF"], dark_aqua: ["Morski", "#00AAAA"],
  green: ["Zielony", "#55FF55"], dark_green: ["Ciemnozielony", "#00AA00"], gray: ["Szary", "#AAAAAA"], dark_gray: ["Ciemnoszary", "#555555"],
  black: ["Czarny", "#000000"],
};
