import type { Metadata } from "next";
import Link from "next/link";
import ToolFooter from "@/components/ToolFooter";
import StatusTool from "./StatusTool";

export const metadata: Metadata = {
  title: "Status serwera Minecraft i test pingu",
  description:
    "Sprawdź, czy serwer Minecraft działa: online czy offline, wersja, gracze i opis. Java i Bedrock. Do tego test pingu do naszych serwerów.",
  alternates: { canonical: "/narzedzia/status-serwera" },
};

type Props = { searchParams: Promise<{ adres?: string; edycja?: string }> };

export default async function StatusPage({ searchParams }: Props) {
  const q = await searchParams;
  const address = typeof q.adres === "string" ? q.adres.slice(0, 255) : "";
  const edition = q.edycja === "bedrock" ? "bedrock" : "java";
  return (
    <main className="legal guide" lang="pl">
      <p className="guide-crumbs muted small">
        <Link href="/narzedzia">Narzędzia</Link> / Status serwera
      </p>
      <h1>Status serwera Minecraft</h1>
      <p className="lead">
        Wpisz adres i zobacz to, co widzi gra na liście serwerów: czy serwer jest online, jaką ma wersję, ilu graczy i jaki opis. Sprawdzamy
        go z internetu, czyli tak jak Twoi znajomi.
      </p>
      <StatusTool initialAddress={address} initialEdition={edition} />
      <h2>Serwer działa, a znajomi nie mogą wejść?</h2>
      <ul>
        <li>Jeśli tu widać online, serwer jest dostępny z internetu. Sprawdźcie, czy macie tę samą wersję gry co serwer.</li>
        <li>
          Serwer na własnym komputerze zwykle pokazuje offline, bo router nie przepuszcza połączeń. Dlatego łatwiej postawić go na hostingu.
        </li>
        <li>
          Gracze Bedrock (telefon, konsola) wpisują adres i port osobno. Więcej w poradniku{" "}
          <Link href="/poradniki">jak wejść na serwer</Link>.
        </li>
      </ul>
      <ToolFooter current="status-serwera" />
    </main>
  );
}
