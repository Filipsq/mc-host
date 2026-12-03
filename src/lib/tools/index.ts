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
    slug: "status-serwera",
    category: "server",
    name: "Status serwera i test pingu",
    description: "Sprawdź, czy serwer Java albo Bedrock jest online, jaką ma wersję i ilu graczy. Zmierz ping do naszych maszyn.",
    updated: "2026-12-03",
  },
  {
    slug: "analiza-logow",
    category: "server",
    name: "Analiza logów",
    description: "Wklej latest.log albo crash report, a powiemy po polsku, dlaczego serwer nie startuje i jak to naprawić.",
    updated: "2026-12-03",
  },
  {
    slug: "kalkulator-ram",
    category: "server",
    name: "Kalkulator RAM",
    description: "Ile pamięci potrzebuje Twój serwer: vanilla, pluginy albo mody, od 5 do 100 graczy naraz.",
    updated: "2026-12-03",
  },
  {
    slug: "kolorowy-tekst",
    category: "text",
    name: "Kolorowy tekst i gradient",
    description:
      "Gradienty, kolory HEX, small caps i prefiksy rang do LuckPerms. Gotowy kod do czatu, opisu serwera, hologramów i pluginów.",
    updated: "2026-12-03",
  },
  {
    slug: "generator-komend",
    category: "text",
    name: "Generator komend",
    description: "Komendy /give z nazwą, opisem i zaklęciami, kolorowe /tellraw, napisy /title i efekty. Dla Javy 1.17 – 1.21 i 26.x.",
    updated: "2026-12-03",
  },
  {
    slug: "portal-netheru",
    category: "player",
    name: "Kalkulator portalu do Netheru",
    description: "Przelicz współrzędne między zwykłym światem a Netherem i połącz dwa portale bez błądzenia.",
    updated: "2026-12-03",
  },
  {
    slug: "kolejnosc-zaklec",
    category: "player",
    name: "Kolejność zaklęć na kowadle",
    description: "Najtańsza kolejność łączenia zaklętych książek. Mniej poziomów i bez „Zbyt drogie!”.",
    updated: "2026-12-03",
  },
  {
    slug: "generator-kola",
    category: "player",
    name: "Generator koła i kuli",
    description: "Schemat koła, kuli i kopuły blok po bloku, warstwa po warstwie, z liczbą bloków do zebrania.",
    updated: "2026-12-03",
  },
  {
    slug: "mikstury",
    category: "player",
    name: "Mikstury: przepisy",
    description: "Wszystkie mikstury po polsku: składniki, czas działania, przedłużanie i wzmacnianie. Także nowe z 1.21.",
    updated: "2026-12-03",
  },
];

export const tools = () => TOOLS;
export const toolBySlug = (slug: string) => TOOLS.find((t) => t.slug === slug);
