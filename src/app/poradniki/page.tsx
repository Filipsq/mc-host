import type { Metadata } from "next";
import Link from "next/link";
import { GUIDE_CATEGORIES, guides } from "@/lib/guides";

export const metadata: Metadata = {
  title: "Poradniki: serwer Minecraft krok po kroku",
  description:
    "Poradniki o serwerach Minecraft po polsku: jak założyć serwer, dołączyć z telefonu, dodać pluginy i mody, zrobić kopię świata, pozbyć się lagów i zabezpieczyć serwer.",
  alternates: { canonical: "/poradniki" },
};

export default function GuidesPage() {
  const all = guides();
  return (
    <main className="legal guide" lang="pl">
      <h1>Poradniki o serwerach Minecraft</h1>
      <p className="lead">
        Krótko i po polsku: jak założyć serwer, jak na niego wejść z komputera, telefonu i konsoli, jak go ustawić i co zrobić, gdy coś
        nie działa. Piszemy je na podstawie pytań, które dostajemy od graczy na czacie pomocy, i aktualizujemy, gdy zmienia się gra.
      </p>
      <p className="muted">
        Szukasz krótkiej odpowiedzi? Zajrzyj do <Link href="/faq">najczęstszych pytań</Link> albo na strony o{" "}
        <Link href="/gry">grach, które hostujemy</Link>.
      </p>
      <ul className="guide-toc" aria-label="Działy poradników">
        {GUIDE_CATEGORIES.map((c) => (
          <li key={c.id}><a href={`#${c.id}`}>{c.name}</a></li>
        ))}
      </ul>
      {GUIDE_CATEGORIES.map((c) => (
        <section key={c.id} id={c.id} className="guide-group">
          <h2>{c.name}</h2>
          <p className="muted">{c.text}</p>
          <div className="guide-list">
            {all.filter((g) => g.category === c.id).map((g) => (
              <Link key={g.slug} href={`/poradniki/${g.slug}`} className="card guide-card">
                <h3>{g.h1}</h3>
                <p className="muted">{g.description}</p>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}
