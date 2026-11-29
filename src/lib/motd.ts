// The server's description in Minecraft's server list. Owners write colours the way plugins
// and every guide do, with & codes (&a green, &l bold, &r reset); Minecraft itself only reads
// the section sign §. The panel keeps what the owner typed and turns & into § only when it
// sends the description to the server (src/lib/servers.ts), so the settings field shows "&a".

/** The longest description the agent takes, codes included (agent/main.go). */
export const MOTD_RAW_MAX = 100;

/** & codes as Minecraft reads them: "&aHej" → "§aHej". An & before anything else stays as it is. */
export const motdForMinecraft = (motd: string) => motd.replace(/[&§]([0-9a-fk-or])/gi, (_, c: string) => "§" + c.toLowerCase());

/** The text players see, without colour codes: what the length limit counts. */
export const motdVisible = (motd: string) =>
  motdParts(motd)
    .map((p) => p.text)
    .join("");

export type MotdPart = { text: string; color: string; bold: boolean; italic: boolean; underline: boolean; strike: boolean; obfuscated: boolean };

// Minecraft's own colours for §0..§f.
export const MOTD_COLORS: Record<string, string> = {
  "0": "#000000",
  "1": "#0000AA",
  "2": "#00AA00",
  "3": "#00AAAA",
  "4": "#AA0000",
  "5": "#AA00AA",
  "6": "#FFAA00",
  "7": "#AAAAAA",
  "8": "#555555",
  "9": "#5555FF",
  a: "#55FF55",
  b: "#55FFFF",
  c: "#FF5555",
  d: "#FF55FF",
  e: "#FFFF55",
  f: "#FFFFFF",
};

const DEFAULT_COLOR = MOTD_COLORS["7"]; // the server list draws descriptions grey

/** The description cut into runs of one style, for the preview in the settings. */
export function motdParts(motd: string): MotdPart[] {
  const parts: MotdPart[] = [];
  let style: Omit<MotdPart, "text"> = { color: DEFAULT_COLOR, bold: false, italic: false, underline: false, strike: false, obfuscated: false };
  let text = "";
  const flush = () => {
    if (text) parts.push({ text, ...style });
    text = "";
  };
  const s = motdForMinecraft(motd);
  for (let i = 0; i < s.length; i++) {
    const code = s[i] === "§" ? s[i + 1]?.toLowerCase() : undefined;
    if (code === undefined || !/[0-9a-fk-or]/.test(code)) {
      text += s[i];
      continue;
    }
    flush();
    i++;
    if (code in MOTD_COLORS) {
      // A colour also ends bold, italics and the rest, as in the game.
      style = { color: MOTD_COLORS[code], bold: false, italic: false, underline: false, strike: false, obfuscated: false };
    } else if (code === "r") {
      style = { color: DEFAULT_COLOR, bold: false, italic: false, underline: false, strike: false, obfuscated: false };
    } else {
      const key = ({ k: "obfuscated", l: "bold", m: "strike", n: "underline", o: "italic" } as const)[code as "k" | "l" | "m" | "n" | "o"];
      style = { ...style, [key]: true };
    }
  }
  flush();
  return parts;
}
