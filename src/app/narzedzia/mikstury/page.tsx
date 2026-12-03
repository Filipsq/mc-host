import type { Metadata } from "next";
import Link from "next/link";
import ToolFooter from "@/components/ToolFooter";
import { POTIONS } from "@/lib/tools/potions";

export const metadata: Metadata = {
  title: "Mikstury w Minecraft: przepisy i czas działania",
  description:
    "Wszystkie mikstury w Minecraft po polsku: składniki, czas działania, przedłużanie czerwonym pyłem i wzmacnianie jasnopyłem. Także nowe mikstury z 1.21.",
  alternates: { canonical: "/narzedzia/mikstury" },
};

export default function PotionsPage() {
  return (
    <main className="legal guide" lang="pl">
      <p className="guide-crumbs muted small">
        <Link href="/narzedzia">Narzędzia</Link> / Mikstury
      </p>
      <h1>Mikstury w Minecraft: przepisy</h1>
      <p className="lead">
        Prawie każda mikstura zaczyna się tak samo: butelka wody i brodawka z Netheru dają dziwną miksturę. Potem dodajesz jeden składnik
        z tabeli. Statyw alchemiczny zasilasz płomiennym proszkiem.
      </p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Mikstura</th>
              <th>Składnik</th>
              <th>Do czego dodać</th>
              <th>Działanie</th>
              <th>Czas</th>
              <th>Z czerwonym pyłem</th>
              <th>Z jasnopyłem (II)</th>
            </tr>
          </thead>
          <tbody>
            {POTIONS.map((p) => (
              <tr key={p.name}>
                <td>
                  <strong>Mikstura {p.name.toLowerCase()}</strong>
                </td>
                <td>{p.ingredient}</td>
                <td>{p.base}</td>
                <td>{p.effect}</td>
                <td>{p.time}</td>
                <td>{p.long ?? "–"}</td>
                <td>{p.strong ?? "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2>Mikstury rzucane i przewlekłe</h2>
      <ul>
        <li>Proch strzelniczy zmienia miksturę w rzucaną: działa na wszystkich w miejscu, gdzie się rozbije.</li>
        <li>Smoczy oddech zmienia miksturę rzucaną w przewlekłą: zostawia na ziemi chmurę na kilka sekund.</li>
        <li>Przewlekłą miksturę możesz dodać do strzał na stole rzemieślniczym (8 strzał wokół butelki).</li>
      </ul>
      <p className="muted small">
        Szybciej niż warzenie: na swoim serwerze dasz efekt komendą. Zobacz <Link href="/narzedzia/generator-komend">generator komend</Link>.
      </p>
      <ToolFooter current="mikstury" />
    </main>
  );
}
