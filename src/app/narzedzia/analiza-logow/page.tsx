import type { Metadata } from "next";
import Link from "next/link";
import ToolFooter from "@/components/ToolFooter";
import { getMessages } from "@/i18n/server";
import LogTool from "./LogTool";

export const metadata: Metadata = {
  title: "Analiza logów serwera Minecraft: dlaczego serwer nie startuje",
  description:
    "Wklej latest.log albo crash report, a powiemy po polsku, co się zepsuło: brakujący mod, zła wersja pluginu, za mało RAM, stary świat i inne.",
  alternates: { canonical: "/narzedzia/analiza-logow" },
};

type Props = { searchParams: Promise<{ serwer?: string }> };

export default async function LogsPage({ searchParams }: Props) {
  const [t, q] = await Promise.all([getMessages(), searchParams]);
  const serverId = typeof q.serwer === "string" && /^[\w-]{1,64}$/.test(q.serwer) ? q.serwer : undefined;
  return (
    <main className="legal guide" lang="pl">
      <p className="guide-crumbs muted small">
        {serverId ? <Link href={`/dashboard/servers/${serverId}/console`}>Konsola</Link> : <Link href="/narzedzia">Narzędzia</Link>} /
        Analiza logów
      </p>
      <h1>Analiza logów serwera Minecraft</h1>
      <p className="lead">
        Serwer nie startuje albo wyrzuca graczy? Wklej log, a powiemy po polsku, co jest nie tak i jak to naprawić. Rozpoznajemy ponad 20
        najczęstszych problemów z modami, pluginami, wersjami i światem.
      </p>
      <LogTool hintsText={t.server.hints} serverId={serverId} />
      <h2>Gdzie znaleźć log?</h2>
      <ul>
        <li>
          Na serwerze: plik <code>logs/latest.log</code>. Po crashu także folder <code>crash-reports</code>.
        </li>
        <li>
          W grze na komputerze: folder <code>.minecraft/logs</code>. Na Windowsie wpisz <code>%appdata%\.minecraft</code> w pasku
          eksploratora.
        </li>
        <li>Masz serwer u nas? W Konsoli kliknij „Sprawdź cały log”, a sprawdzimy go bez kopiowania.</li>
      </ul>
      <ToolFooter current="analiza-logow" />
    </main>
  );
}
