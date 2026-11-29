import { planById } from "@/lib/plans";
import { basicGuides } from "./basics";
import { configGuides } from "./config";
import { modeGuides } from "./modes";
import { problemGuides } from "./problems";
import { safetyGuides } from "./safety";
import { startGuides } from "./start";
import type { Guide, GuideCategory } from "./types";

export type { Guide, GuideCategory, GuideSection, GuideVideo } from "./types";

// Order of the groups on /poradniki.
export const GUIDE_CATEGORIES: { id: GuideCategory; name: string; text: string }[] = [
  { id: "start", name: "Pierwsze kroki", text: "Założenie serwera, dołączanie i gra ze znajomymi z różnych urządzeń." },
  { id: "konfiguracja", name: "Ustawienia, pluginy i mody", text: "Jak dopasować serwer do siebie: pamięć, pluginy, mody, światy i komendy." },
  { id: "bezpieczenstwo", name: "Bezpieczeństwo i kopie zapasowe", text: "Jak chronić świat przed griefem, utratą danych i graczami pod cudzym nickiem." },
  { id: "problemy", name: "Problemy i lagi", text: "Co zrobić, gdy serwer laguje, nie startuje albo nie da się na niego wejść." },
  { id: "tryby", name: "Tryby gry i inne gry", text: "Skyblock, OneBlock, minigry i Terraria: jak zacząć i w co grać." },
];

export function guides(): Guide[] {
  const plans = {
    free: planById("FREE"),
    starter: planById("STARTER"),
    standard: planById("STANDARD"),
    pro: planById("PRO"),
    max: planById("MAX"),
  };
  const all = [
    ...basicGuides(plans),
    ...startGuides(plans),
    ...configGuides(plans),
    ...safetyGuides(plans),
    ...problemGuides(plans),
    ...modeGuides(plans),
  ];
  const order = GUIDE_CATEGORIES.map((c) => c.id);
  return all.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category));
}

export const guideBySlug = (slug: string) => guides().find((g) => g.slug === slug);
