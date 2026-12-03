import type { Metadata } from "next";
import Link from "next/link";
import CommandBuilder from "@/components/CommandBuilder";
import ToolFooter from "@/components/ToolFooter";

export const metadata: Metadata = {
  title: "Generator komend Minecraft: /give, /tellraw, /title, /effect",
  description:
    "Zrób komendę /give z nazwą, opisem i zaklęciami, kolorową wiadomość /tellraw, napis /title albo efekt. Po polsku, dla Javy 1.17 – 1.21 i 26.x.",
  alternates: { canonical: "/narzedzia/generator-komend" },
};

export default function CommandsPage() {
  return (
    <main className="legal guide" lang="pl">
      <p className="guide-crumbs muted small">
        <Link href="/narzedzia">Narzędzia</Link> / Generator komend
      </p>
      <h1>Generator komend Minecraft</h1>
      <p className="lead">
        Wypełnij pola, a dostaniesz gotową komendę: przedmiot z własną nazwą i zaklęciami, kolorową wiadomość, napis na środku ekranu albo
        efekt. Wklej ją na czacie w grze albo w konsoli serwera.
      </p>
      <CommandBuilder />
      <h2>Dlaczego komenda z internetu nie działa?</h2>
      <ul>
        <li>
          Od wersji 1.20.5 przedmioty zapisuje się inaczej (nawiasy kwadratowe zamiast klamrowych), a w 1.21.5 zmieniły się jeszcze raz.
          Dlatego wybierz wersję swojego serwera.
        </li>
        <li>Komendy działają tylko z uprawnieniami operatora. Nadasz je w konsoli: <code>op TwójNick</code>.</li>
        <li>Na czacie zmieści się 256 znaków. Dłuższe komendy wklej do bloku poleceń albo do konsoli serwera.</li>
      </ul>
      <ToolFooter current="generator-komend" />
    </main>
  );
}
