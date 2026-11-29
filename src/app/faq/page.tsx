import type { Metadata } from "next";
import Link from "next/link";
import { Inline, plainText } from "@/components/GuideText";
import JsonLd from "@/components/JsonLd";
import { faqGroups } from "@/lib/faq";

export const metadata: Metadata = {
  title: "Najczęstsze pytania o serwery Minecraft i hosting",
  description:
    "Odpowiedzi na pytania o hosting Minecraft: darmowy plan, płatności, dołączanie z telefonu i konsoli, pluginy, mody, kopie zapasowe, lagi i bezpieczeństwo.",
  alternates: { canonical: "/faq" },
};

export default function FaqPage() {
  const groups = faqGroups();
  return (
    <main className="legal guide" lang="pl">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: groups.flatMap((g) =>
            g.items.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: plainText(f.a) } })),
          ),
        }}
      />
      <h1>Najczęstsze pytania</h1>
      <p className="lead">
        Zebraliśmy tu pytania, które gracze najczęściej zadają nam na czacie pomocy. Krótkie odpowiedzi są poniżej, a dłuższe wyjaśnienia
        znajdziesz w <Link href="/poradniki">poradnikach</Link>.
      </p>
      <ul className="guide-toc" aria-label="Tematy">
        {groups.map((g) => (
          <li key={g.id}><a href={`#${g.id}`}>{g.name}</a></li>
        ))}
      </ul>
      {groups.map((g) => (
        <section key={g.id} id={g.id}>
          <h2>{g.name}</h2>
          <div className="faq">
            {g.items.map((f) => (
              <details key={f.q}>
                <summary>{f.q}</summary>
                <p className="muted"><Inline text={f.a} /></p>
              </details>
            ))}
          </div>
        </section>
      ))}
      <p className="muted">
        Nie ma tu Twojego pytania? Napisz do nas przez <Link href="/kontakt">czat pomocy albo e-mail</Link>.
      </p>
    </main>
  );
}
