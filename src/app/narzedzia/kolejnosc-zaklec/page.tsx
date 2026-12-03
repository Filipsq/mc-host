import type { Metadata } from "next";
import Link from "next/link";
import ToolFooter from "@/components/ToolFooter";
import EnchantTool from "./EnchantTool";

export const metadata: Metadata = {
  title: "Kalkulator kolejności zaklęć na kowadle Minecraft",
  description: "Policz najtańszą kolejność łączenia zaklętych książek na kowadle. Mniej poziomów i bez komunikatu Zbyt drogie! Dla Javy.",
  alternates: { canonical: "/narzedzia/kolejnosc-zaklec" },
};

export default function Page() {
  return (
    <main className="legal guide" lang="pl">
      <p className="guide-crumbs muted small">
        <Link href="/narzedzia">Narzędzia</Link> / Kolejność zaklęć
      </p>
      <h1>Kalkulator kolejności zaklęć</h1>
      <p className="lead">Wybierz przedmiot i książki, które masz. Pokażemy, w jakiej kolejności kłaść je na kowadle, żeby wydać jak najmniej poziomów.</p>
      <EnchantTool />
      <h2>Dlaczego kolejność ma znaczenie?</h2>
      <p>
        Każde użycie kowadła podnosi „karę za naprawy” przedmiotu i książki. Kara rośnie bardzo szybko (1, 3, 7, 15 poziomów), więc najlepiej
        najpierw łączyć książki parami, a dopiero potem dokładać je do przedmiotu. Gdy jeden krok kosztuje 40 poziomów lub więcej, gra
        pisze „Zbyt drogie!”.
      </p>
      <ToolFooter current="kolejnosc-zaklec" />
    </main>
  );
}
