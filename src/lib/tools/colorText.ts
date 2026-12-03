// Coloured text for Minecraft: gradients, small caps and rank prefixes, written out in the
// formats plugins read. Pure functions only, so the public tool page and the panel share them.

import { MOTD_COLORS } from "@/lib/motd";

export type Rgb = [number, number, number];

/** Where the code is pasted decides the format. */
export const COLOR_FORMATS = ["minimessage", "ampHex", "ampX", "sectionX", "legacy"] as const;
export type ColorFormat = (typeof COLOR_FORMATS)[number];

export type Decorations = { bold: boolean; italic: boolean; underline: boolean; strike: boolean };
export const NO_DECORATIONS: Decorations = { bold: false, italic: false, underline: false, strike: false };

/** Ready-made gradients, two or three colours each. */
export const GRADIENT_PRESETS: { id: string; colors: string[] }[] = [
  { id: "ogien", colors: ["#FF3D00", "#FFC400"] },
  { id: "ocean", colors: ["#00C6FF", "#0072FF"] },
  { id: "zloto", colors: ["#FFE259", "#FFA751"] },
  { id: "toksyczny", colors: ["#A8FF00", "#00C853"] },
  { id: "fiolet", colors: ["#DA22FF", "#9733EE"] },
  { id: "roz", colors: ["#FF5F9E", "#FFC2D1"] },
  { id: "lod", colors: ["#E0F7FF", "#4DD0E1"] },
  { id: "tecza", colors: ["#FF0000", "#FFFF00", "#00FF00", "#00FFFF", "#0000FF", "#FF00FF"] },
];

export const isHex = (s: string) => /^#[0-9a-f]{6}$/i.test(s);

export const hexToRgb = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

export const rgbToHex = ([r, g, b]: Rgb) =>
  "#" + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("").toUpperCase();

/** `count` colours spread evenly along the stops. One stop gives that colour everywhere. */
export function gradientColors(stops: string[], count: number): string[] {
  const rgb = stops.filter(isHex).map(hexToRgb);
  if (count <= 0 || rgb.length === 0) return [];
  if (rgb.length === 1 || count === 1) return Array.from({ length: count }, () => rgbToHex(rgb[0]));
  return Array.from({ length: count }, (_, i) => {
    const pos = (i / (count - 1)) * (rgb.length - 1);
    const at = Math.min(Math.floor(pos), rgb.length - 2);
    const t = pos - at;
    const [a, b] = [rgb[at], rgb[at + 1]];
    return rgbToHex([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
  });
}

const SMALL_CAPS: Record<string, string> = {
  a: "ᴀ", b: "ʙ", c: "ᴄ", d: "ᴅ", e: "ᴇ", f: "ꜰ", g: "ɢ", h: "ʜ", i: "ɪ", j: "ᴊ", k: "ᴋ", l: "ʟ", m: "ᴍ",
  n: "ɴ", o: "ᴏ", p: "ᴘ", q: "ǫ", r: "ʀ", s: "ꜱ", t: "ᴛ", u: "ᴜ", v: "ᴠ", w: "ᴡ", x: "x", y: "ʏ", z: "ᴢ",
};

/** "Sklep VIP" → "ꜱᴋʟᴇᴘ ᴠɪᴘ". Letters without a small capital (ą, ł...) stay as they are. */
export const smallCaps = (text: string) => [...text].map((c) => SMALL_CAPS[c.toLowerCase()] ?? c).join("");

/** The closest of Minecraft's 16 colours, for places that only read & codes. */
export function nearestLegacy(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  let best = "f";
  let bestDist = Infinity;
  for (const [code, c] of Object.entries(MOTD_COLORS)) {
    const [cr, cg, cb] = hexToRgb(c);
    // Weighted so greens and reds match the way eyes see them.
    const d = 2 * (r - cr) ** 2 + 4 * (g - cg) ** 2 + 3 * (b - cb) ** 2;
    if (d < bestDist) [best, bestDist] = [code, d];
  }
  return best;
}

const legacyDecorations = (d: Decorations, mark: string) =>
  (d.bold ? mark + "l" : "") + (d.strike ? mark + "m" : "") + (d.underline ? mark + "n" : "") + (d.italic ? mark + "o" : "");

/** One character's colour code in a per-character format. */
function colorCode(format: Exclude<ColorFormat, "minimessage">, hex: string): string {
  const h = hex.slice(1).toLowerCase();
  switch (format) {
    case "ampHex":
      return "&" + hex.toLowerCase();
    case "ampX":
      return "&x" + [...h].map((c) => "&" + c).join("");
    case "sectionX":
      return "§x" + [...h].map((c) => "§" + c).join("");
    case "legacy":
      return "&" + nearestLegacy(hex);
  }
}

export type ColoredChar = { char: string; color: string };

/** Each character with its colour; spaces take a colour too so the gradient keeps its pace. */
export function colorize(text: string, stops: string[]): ColoredChar[] {
  const chars = [...text];
  const colors = gradientColors(stops, chars.length);
  return chars.map((char, i) => ({ char, color: colors[i] ?? "#FFFFFF" }));
}

/** The text as code for the chosen format. */
export function toCode(text: string, stops: string[], format: ColorFormat, deco: Decorations = NO_DECORATIONS): string {
  if (!text) return "";
  const hexStops = stops.filter(isHex);
  if (format === "minimessage") {
    const tags = (["bold", "italic", "underline", "strike"] as const).filter((k) => deco[k]);
    const open = tags.map((k) => `<${{ bold: "b", italic: "i", underline: "u", strike: "st" }[k]}>`).join("");
    const close = [...tags].reverse().map((k) => `</${{ bold: "b", italic: "i", underline: "u", strike: "st" }[k]}>`).join("");
    const body = open + escapeMiniMessage(text) + close;
    if (hexStops.length === 0) return body;
    if (hexStops.length === 1) return `<color:${hexStops[0]}>${body}</color>`;
    return `<gradient:${hexStops.join(":")}>${body}</gradient>`;
  }
  const decorations = legacyDecorations(deco, format === "sectionX" ? "§" : "&");
  let out = "";
  let last = "";
  for (const { char, color } of colorize(text, hexStops)) {
    // A space shows no colour, so it never needs a code of its own.
    if (char.trim() === "") {
      out += char;
      continue;
    }
    const code = colorCode(format, color) + decorations;
    if (code !== last) out += code;
    last = code;
    out += char;
  }
  return out;
}

/** MiniMessage reads < as a tag start; a backslash keeps the player's text literal. */
const escapeMiniMessage = (text: string) => text.replace(/[\\<]/g, (c) => "\\" + c);

/** LuckPerms command that sets the prefix for a rank. Group names are lowercase, no spaces. */
export function luckPermsCommand(group: string, prefix: string, weight = 100): string {
  const g = group.toLowerCase().replace(/[^a-z0-9_-]/g, "") || "vip";
  return `lp group ${g} meta setprefix ${weight} "${prefix.replace(/"/g, '\\"')}"`;
}

/** A rank prefix: text in coloured brackets or without them, then a space before the nick. */
export const PREFIX_STYLES = ["square", "none", "dot"] as const;
export type PrefixStyle = (typeof PREFIX_STYLES)[number];

export function prefixCode(
  rank: string,
  stops: string[],
  format: ColorFormat,
  style: PrefixStyle,
  deco: Decorations = NO_DECORATIONS,
): string {
  const inner = toCode(rank, stops, format, deco);
  if (!inner) return "";
  const grey = format === "minimessage" ? "<dark_gray>" : format === "sectionX" ? "§8" : "&8";
  const greyEnd = format === "minimessage" ? "</dark_gray>" : "";
  const reset = format === "minimessage" ? "" : format === "sectionX" ? "§r" : "&r";
  if (style === "square") return `${grey}[${greyEnd}${inner}${grey}]${greyEnd}${reset} `;
  if (style === "dot") return `${inner}${grey} •${greyEnd}${reset} `;
  return `${inner}${reset} `;
}
