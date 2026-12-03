import type { Metadata } from "next";
import Link from "next/link";
import type { Plan } from "@prisma/client";
import { auth } from "@/auth";
import RamCalculator from "@/components/RamCalculator";
import ToolFooter from "@/components/ToolFooter";
import { getMessages, getPreferences } from "@/i18n/server";
import { formatPrice, plans } from "@/lib/plans";

export const metadata: Metadata = {
  title: "Ile RAM na serwer Minecraft? Kalkulator",
  description:
    "Policz, ile RAM potrzebuje Twój serwer Minecraft: vanilla, pluginy albo mody, od 5 do 100 graczy. Od razu zobaczysz pasujący plan.",
  alternates: { canonical: "/narzedzia/kalkulator-ram" },
};

export default async function RamPage() {
  const [{ locale, currency }, t, session] = await Promise.all([getPreferences(), getMessages(), auth()]);
  return (
    <main className="legal guide" lang="pl">
      <p className="guide-crumbs muted small">
        <Link href="/narzedzia">Narzędzia</Link> / Kalkulator RAM
      </p>
      <h1>Ile RAM potrzebuje serwer Minecraft?</h1>
      <p className="lead">
        Odpowiedz na dwa pytania: w co gracie i ile osób gra naraz. Kalkulator poda, ile pamięci potrzeba, i który plan wystarczy.
      </p>
      <RamCalculator
        t={t.home}
        planNames={t.plans}
        prices={Object.fromEntries(plans.map((p) => [p.id, formatPrice(p.price[currency], currency, locale)])) as Record<Plan, string>}
        locale={locale}
        start={session?.user ? "/dashboard/new" : "/signup"}
      />
      <h2>Skąd te liczby?</h2>
      <ul>
        <li>Sam Minecraft z kilkoma graczami potrzebuje około 1,5 GB. Każdy gracz dokłada trochę, bo ładuje swoje chunki.</li>
        <li>Pluginy dodają mało, chyba że to duże mapy albo minigry. Mody dodają dużo: duże paczki (np. RLCraft, ATM) zaczynają od 6 GB.</li>
        <li>
          Więcej RAM nie zawsze znaczy mniej lagów. Gdy serwer laguje przy wolnej pamięci, zwykle winny jest daleki zasięg widzenia albo
          farmy. Zobacz poradnik o <Link href="/poradniki">lagach</Link>.
        </li>
      </ul>
      <ToolFooter current="kalkulator-ram" />
    </main>
  );
}
