import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import GuideText, { Inline, plainText } from "@/components/GuideText";
import JsonLd from "@/components/JsonLd";
import { BRAND_NAME } from "@/lib/brand";
import { gamePageBySlug, gamePages } from "@/lib/gamePages";
import { guideBySlug } from "@/lib/guides";
import { siteUrl } from "@/lib/site";

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return gamePages().map((g) => ({ slug: g.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = gamePageBySlug((await params).slug);
  if (!page) return {};
  const url = `/gry/${page.slug}`;
  return {
    title: page.title,
    description: page.description,
    alternates: { canonical: url },
    openGraph: { type: "article", title: page.title, description: page.description, url, locale: "pl_PL" },
  };
}

export default async function GamePage({ params }: Props) {
  const page = gamePageBySlug((await params).slug);
  if (!page) notFound();
  const base = siteUrl();
  const url = `${base}/gry/${page.slug}`;
  const related = page.guides.map(guideBySlug).filter((g) => g !== undefined);
  const date = new Intl.DateTimeFormat("pl-PL", { dateStyle: "long" }).format(new Date(page.updated));
  return (
    <main className="legal guide" lang="pl">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "BreadcrumbList",
              itemListElement: [
                { "@type": "ListItem", position: 1, name: BRAND_NAME, item: base },
                { "@type": "ListItem", position: 2, name: "Gry", item: `${base}/gry` },
                { "@type": "ListItem", position: 3, name: page.name, item: url },
              ],
            },
            {
              "@type": "FAQPage",
              mainEntity: page.faq.map((f) => ({
                "@type": "Question",
                name: f.q,
                acceptedAnswer: { "@type": "Answer", text: plainText(f.a) },
              })),
            },
          ],
        }}
      />
      <nav className="guide-crumbs muted small" aria-label="Ścieżka">
        <Link href="/">{BRAND_NAME}</Link> / <Link href="/gry">Gry</Link>
      </nav>
      <h1>{page.h1}</h1>
      <p className="muted small">Aktualizacja: {date}</p>
      <p className="lead">{page.intro}</p>
      {page.sections.map((s) => (
        <section key={s.heading}>
          <h2>{s.heading}</h2>
          <GuideText lines={s.body} />
        </section>
      ))}
      <section>
        <h2>Najczęstsze pytania</h2>
        <div className="faq">
          {page.faq.map((f) => (
            <details key={f.q}>
              <summary>{f.q}</summary>
              <p className="muted"><Inline text={f.a} /></p>
            </details>
          ))}
        </div>
      </section>
      <div className="cta-band guide-cta">
        <div>
          <h2>Załóż serwer: {page.name}</h2>
          <p>Darmowy plan bez karty i bez limitu czasu, płatne plany od razu po wyborze.</p>
        </div>
        <Link className="button large light" href="/signup">Załóż serwer</Link>
      </div>
      {related.length > 0 && (
        <section>
          <h2>Poradniki</h2>
          <div className="content-links">
            {related.map((g) => (
              <Link key={g.slug} href={`/poradniki/${g.slug}`} className="card guide-card">
                <h3>{g.h1}</h3>
              </Link>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
