import type { Metadata } from "next";
import Link from "next/link";
import { BRAND_NAME } from "@/lib/brand";
import { company } from "@/lib/company";

export const metadata: Metadata = {
  title: "O nas: kto prowadzi hosting Minecraft",
  description:
    "Kim jesteśmy, gdzie stoją nasze serwery, jak działa nasz hosting Minecraft i jak piszemy poradniki. Polski hosting serwerów Minecraft i Terrarii.",
  alternates: { canonical: "/o-nas" },
};

export default function AboutPage() {
  return (
    <main className="legal guide" lang="pl">
      <h1>O nas</h1>
      <p className="lead">
        {BRAND_NAME} to polski hosting serwerów Minecraft (Java i Bedrock) oraz Terrarii. Działamy od jesieni 2026 roku i robimy hosting
        taki, jakiego sami szukaliśmy, gdy chcieliśmy pograć ze znajomymi: z prawdziwie darmowym planem, prostym panelem po polsku i
        uczciwymi cenami bez promocji „na pierwszy miesiąc”.
      </p>

      <section>
        <h2>Kto prowadzi serwis</h2>
        <p>
          Serwis prowadzi {company.name} z Polski. Dane firmy, adres i e-mail znajdziesz na stronie{" "}
          <Link href="/kontakt">Kontakt</Link>, a zasady korzystania w <Link href="/regulamin">regulaminie</Link>.
        </p>
      </section>

      <section>
        <h2>Gdzie stoją serwery</h2>
        <p>
          Nasze maszyny pracują w centrach danych Hetzner i netcup w Niemczech, blisko Polski, więc gracze z kraju mają niski ping. Centra
          danych zapewniają ochronę przed atakami DDoS w każdym planie. Serwery graczy działają w osobnych kontenerach, dzięki czemu
          problem na jednym serwerze nie wpływa na pliki innych.
        </p>
      </section>

      <section>
        <h2>Jak działa hosting</h2>
        <ul>
          <li>Darmowy plan bez karty i bez limitu czasu. Serwer usypia, gdy nikt nie gra, i budzi się, gdy ktoś wchodzi.</li>
          <li>Płatne plany z serwerem działającym całą dobę, codziennymi kopiami zapasowymi i większą pamięcią.</li>
          <li>Płatność z góry za wybrany okres, bez ukrytej subskrypcji. BLIK, karta i szybkie przelewy.</li>
          <li>Panel w przeglądarce i w telefonie: konsola, pliki, światy, pluginy, mody i ustawienia.</li>
          <li>Pomoc na czacie w panelu, po polsku.</li>
        </ul>
      </section>

      <section>
        <h2>Jak piszemy poradniki</h2>
        <p>
          <Link href="/poradniki">Poradniki</Link> i <Link href="/faq">odpowiedzi na pytania</Link> piszemy na podstawie pytań, które
          gracze zadają nam na czacie pomocy, i problemów, które naprawiamy na serwerach na co dzień. Każdy poradnik ma datę ostatniej
          aktualizacji, a gdy zmienia się Minecraft albo nasz panel, poprawiamy treść. Jeśli znajdziesz błąd, napisz do nas.
        </p>
      </section>

      <section>
        <h2>Czego nie robimy</h2>
        <ul>
          <li>Nie sprzedajemy przewagi w grze. Płacisz za zasoby serwera, a nie za przedmioty czy rangi.</li>
          <li>Nie zmuszamy do subskrypcji: plan odnawia się sam tylko wtedy, gdy włączysz to przy płatności kartą.</li>
          <li>Nie jesteśmy oficjalnym produktem Minecraft ani nie jesteśmy powiązani z Mojang lub Microsoft.</li>
        </ul>
      </section>

      <div className="cta-band guide-cta">
        <div>
          <h2>Zagraj z nami</h2>
          <p>Załóż darmowy serwer w kilka minut.</p>
        </div>
        <Link className="button large light" href="/signup">Załóż serwer</Link>
      </div>
    </main>
  );
}
