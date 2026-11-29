import type { Metadata } from "next";
import Link from "next/link";
import { gamePages } from "@/lib/gamePages";

export const metadata: Metadata = {
  title: "Gry, które hostujemy: Minecraft Java, Bedrock, mody i Terraria",
  description:
    "Serwery Minecraft Java z pluginami i crossplay, Minecraft Bedrock dla telefonów i konsol, paczki modów z Modrinth i CurseForge oraz serwery Terraria.",
  alternates: { canonical: "/gry" },
};

export default function GamesPage() {
  return (
    <main className="legal guide" lang="pl">
      <h1>Gry, które hostujemy</h1>
      <p className="lead">
        Każdy serwer zakładasz w panelu w kilka minut, a potem zarządzasz nim z przeglądarki albo telefonu. Poniżej opisujemy, co potrafi
        serwer w każdej grze i dla kogo jest najlepszy.
      </p>
      <div className="guide-list">
        {gamePages().map((g) => (
          <Link key={g.slug} href={`/gry/${g.slug}`} className="card guide-card">
            <h2>{g.h1}</h2>
            <p className="muted">{g.description}</p>
          </Link>
        ))}
      </div>
      <p className="muted">
        Nie wiesz, od czego zacząć? Przeczytaj <Link href="/poradniki/jak-zalozyc-serwer-minecraft">jak założyć serwer Minecraft za darmo</Link>{" "}
        albo <Link href="/poradniki/pomysly-na-serwer-minecraft">8 pomysłów na serwer dla znajomych</Link>.
      </p>
    </main>
  );
}
