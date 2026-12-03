// Draws a server's description the way the server list does. It comes either as a string
// with § codes or as Minecraft's JSON text ({"text", "color", "extra": [...]}).

import { MOTD_COLORS, motdParts, type MotdPart } from "@/lib/motd";

const NAMED: Record<string, string> = {
  black: "0", dark_blue: "1", dark_green: "2", dark_aqua: "3", dark_red: "4", dark_purple: "5", gold: "6", gray: "7",
  dark_gray: "8", blue: "9", green: "a", aqua: "b", red: "c", light_purple: "d", yellow: "e", white: "f",
};

type Style = Omit<MotdPart, "text">;

const colorOf = (c: unknown, fallback: string) => {
  if (typeof c !== "string") return fallback;
  if (/^#[0-9a-f]{6}$/i.test(c)) return c;
  return NAMED[c] ? MOTD_COLORS[NAMED[c]] : fallback;
};

const BASE: Style = { color: MOTD_COLORS["7"], bold: false, italic: false, underline: false, strike: false, obfuscated: false };

/** The description as styled runs; lines are split by "\n" inside the text. Depth and size are capped. */
export function descriptionParts(desc: unknown): MotdPart[] {
  const out: MotdPart[] = [];
  const walk = (node: unknown, style: Style, depth: number) => {
    if (depth > 8 || out.length > 300) return;
    if (typeof node === "string") {
      // A plain string may still carry § codes; they start from the inherited style.
      for (const p of motdParts(node)) out.push(node.includes("§") ? p : { ...style, text: p.text });
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((n) => walk(n, style, depth + 1));
      return;
    }
    if (!node || typeof node !== "object") return;
    const o = node as Record<string, unknown>;
    const s: Style = {
      color: colorOf(o.color, style.color),
      bold: typeof o.bold === "boolean" ? o.bold : style.bold,
      italic: typeof o.italic === "boolean" ? o.italic : style.italic,
      underline: typeof o.underlined === "boolean" ? o.underlined : style.underline,
      strike: typeof o.strikethrough === "boolean" ? o.strikethrough : style.strike,
      obfuscated: typeof o.obfuscated === "boolean" ? o.obfuscated : style.obfuscated,
    };
    if (typeof o.text === "string") walk(o.text, s, depth + 1);
    if (Array.isArray(o.extra)) o.extra.forEach((e) => walk(e, s, depth + 1));
  };
  walk(desc, BASE, 0);
  return out.filter((p) => p.text);
}
