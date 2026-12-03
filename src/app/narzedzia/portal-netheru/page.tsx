import type { Metadata } from "next";
import Link from "next/link";
import ToolFooter from "@/components/ToolFooter";
import NetherTool from "./NetherTool";

export const metadata: Metadata = {
  title: "Kalkulator portalu do Netheru Minecraft",
  description: "Przelicz współrzędne między zwykłym światem a Netherem (podziel przez 8) i zbuduj portal, który połączy się z właściwym miejscem.",
  alternates: { canonical: "/narzedzia/portal-netheru" },
};

export default function Page() {
  return (
    <main className="legal guide" lang="pl">
      <p className="guide-crumbs muted small">
        <Link href="/narzedzia">Narzędzia</Link> / Portal do Netheru
      </p>
      <h1>Kalkulator portalu do Netheru</h1>
      <p className="lead">Wpisz, gdzie stoi Twój portal, a powiemy, gdzie zbudować drugi, żeby się połączyły. Jeden blok w Netherze to 8 bloków w zwykłym świecie.</p>
      <NetherTool />
      <h2>Jak połączyć dwa portale?</h2>
      <ul>
        <li>Zbuduj i zapal portal w zwykłym świecie, zapisz jego współrzędne z F3.</li>
        <li>Przelicz je tutaj, przejdź przez portal i w Netherze idź do wyliczonego miejsca.</li>
        <li>Zbuduj tam drugi portal. Od teraz oba prowadzą do siebie.</li>
      </ul>
      <ToolFooter current="portal-netheru" />
    </main>
  );
}
