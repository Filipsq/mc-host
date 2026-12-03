import type { Metadata } from "next";
import Link from "next/link";
import { TOOL_CATEGORIES, tools } from "@/lib/tools";

export const metadata: Metadata = {
  title: "Darmowe narzędzia do Minecrafta",
  description:
    "Darmowe narzędzia do Minecrafta po polsku: kolorowy tekst i gradienty, prefiksy rang, generatory komend, kalkulatory i sprawdzanie serwera.",
  alternates: { canonical: "/narzedzia" },
};

export default function ToolsPage() {
  const all = tools();
  return (
    <main className="legal guide" lang="pl">
      <h1>Darmowe narzędzia do Minecrafta</h1>
      <p className="lead">
        Wszystko za darmo i bez logowania. Działa w przeglądarce, na komputerze i na telefonie. Jeśli masz serwer u nas, część narzędzi
        znajdziesz też w panelu, z adresem i danymi Twojego serwera wpisanymi od razu.
      </p>
      {TOOL_CATEGORIES.map((c) => {
        const list = all.filter((t) => t.category === c.id);
        if (list.length === 0) return null;
        return (
          <section key={c.id} className="guide-group">
            <h2>{c.name}</h2>
            <div className="guide-list">
              {list.map((t) => (
                <Link key={t.slug} href={`/narzedzia/${t.slug}`} className="card guide-card">
                  <h3>{t.name}</h3>
                  <p className="muted">{t.description}</p>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
      <p className="muted">
        Szukasz pomocy z serwerem? Zajrzyj do <Link href="/poradniki">poradników</Link> albo{" "}
        <Link href="/faq">najczęstszych pytań</Link>.
      </p>
    </main>
  );
}
