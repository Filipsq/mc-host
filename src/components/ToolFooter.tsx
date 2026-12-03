import Link from "next/link";
import { tools } from "@/lib/tools";

/** Under every tool: the offer to create a free server, then the other tools. */
export default function ToolFooter({ current }: { current: string }) {
  const others = tools().filter((t) => t.slug !== current);
  return (
    <>
      <section className="card tool-cta stack">
        <h2>Masz już pomysł na serwer?</h2>
        <p className="muted">
          Załóż darmowy serwer Minecraft w minutę. 2 GB RAM, Java i Bedrock, bez karty. Kolorowy opis i ikonę ustawisz w panelu.
        </p>
        <div>
          <Link className="button" href="/signup">
            Załóż darmowy serwer
          </Link>
        </div>
      </section>
      {others.length > 0 && (
        <section>
          <h2>Inne narzędzia</h2>
          <div className="guide-list">
            {others.map((t) => (
              <Link key={t.slug} href={`/narzedzia/${t.slug}`} className="card guide-card">
                <h3>{t.name}</h3>
                <p className="muted">{t.description}</p>
              </Link>
            ))}
          </div>
        </section>
      )}
      <p className="muted small">
        <Link href="/narzedzia">Wszystkie narzędzia</Link> · <Link href="/poradniki">Poradniki</Link>
      </p>
    </>
  );
}
