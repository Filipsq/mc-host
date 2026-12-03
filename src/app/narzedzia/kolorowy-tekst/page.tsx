import type { Metadata } from "next";
import Link from "next/link";
import ToolFooter from "@/components/ToolFooter";
import ColorTextTool from "./ColorTextTool";

export const metadata: Metadata = {
  title: "Generator gradientu i kolorowego tekstu do Minecrafta",
  description:
    "Zrób kolorowy tekst do Minecrafta: gradient, kolory HEX, small caps i prefiksy rang do LuckPerms. Kod MiniMessage, &#rrggbb i &-kolory, z podglądem na żywo.",
  alternates: { canonical: "/narzedzia/kolorowy-tekst" },
};

export default function ColorTextPage() {
  return (
    <main className="legal guide" lang="pl">
      <p className="guide-crumbs muted small">
        <Link href="/narzedzia">Narzędzia</Link> / Kolorowy tekst
      </p>
      <h1>Generator gradientu i kolorowego tekstu</h1>
      <p className="lead">
        Wpisz tekst, wybierz kolory i skopiuj gotowy kod. Pasuje do czatu, hologramów, menu, tablistu i prefiksów rang. Kolory HEX działają
        od Minecrafta 1.16.
      </p>
      <ColorTextTool />
      <h2>Który format wybrać?</h2>
      <ul>
        <li>
          <strong>MiniMessage</strong> czytają nowe pluginy i sam Paper, np. TAB, DecentHolograms i LuckPerms z czatem MiniMessage. Kod jest
          najkrótszy, bo cały gradient to jeden znacznik.
        </li>
        <li>
          <strong>&amp;#rrggbb</strong> to zapis, który rozumie EssentialsX, CMI i większość pluginów. Każda litera dostaje swój kolor, więc
          kod jest dłuższy.
        </li>
        <li>
          <strong>16 kolorów (&amp;a, &amp;c…)</strong> działa wszędzie, także w opisie serwera na liście serwerów. Zamiast płynnego
          gradientu dostajesz najbliższe kolory.
        </li>
      </ul>
      <h2>Jak ustawić prefiks rangi?</h2>
      <p>
        Przełącz na „Prefiks rangi”, wpisz nazwę rangi i grupę z LuckPerms, a potem skopiuj komendę i wpisz ją w konsoli serwera. Komendy w
        konsoli piszesz bez ukośnika na początku.
      </p>
      <ToolFooter current="kolorowy-tekst" />
    </main>
  );
}
