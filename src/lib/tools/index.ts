// The free Minecraft tools at /narzedzia. Each one is a page of its own so people find it on
// Google, and each ends with a link to create a free server.

export type ToolCategory = "server" | "text" | "player";

export type Tool = {
  slug: string;
  category: ToolCategory;
  /** Short name on cards and in the page title. */
  name: string;
  /** One sentence for the card and the meta description. */
  description: string;
  updated: string; // ISO date, for the sitemap
};

export const TOOL_CATEGORIES: { id: ToolCategory; name: string }[] = [
  { id: "server", name: "Dla właściciela serwera" },
  { id: "text", name: "Kolorowy tekst i komendy" },
  { id: "player", name: "Dla graczy" },
];

const TOOLS: Tool[] = [
  {
    slug: "kolorowy-tekst",
    category: "text",
    name: "Kolorowy tekst i gradient",
    description:
      "Gradienty, kolory HEX, small caps i prefiksy rang do LuckPerms. Gotowy kod do czatu, opisu serwera, hologramów i pluginów.",
    updated: "2026-12-03",
  },
];

export const tools = () => TOOLS;
export const toolBySlug = (slug: string) => TOOLS.find((t) => t.slug === slug);
