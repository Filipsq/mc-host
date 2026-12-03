// Brewing in Java Edition: what to add to an awkward potion (water + nether wart),
// and how long each one lasts. Durations from the Minecraft Wiki.

export type Potion = {
  name: string;
  ingredient: string;
  /** What goes into the brewing stand before the ingredient. */
  base: string;
  effect: string;
  time: string;
  /** With redstone: longer. */
  long?: string;
  /** With glowstone: stronger (level II), shorter. */
  strong?: string;
};

const AWKWARD = "Dziwna mikstura";

export const POTIONS: Potion[] = [
  { name: "Szybkości", ingredient: "Cukier", base: AWKWARD, effect: "Szybsze bieganie", time: "3:00", long: "8:00", strong: "1:30" },
  { name: "Skoku", ingredient: "Królicza łapka", base: AWKWARD, effect: "Wyższe skoki", time: "3:00", long: "8:00", strong: "1:30" },
  { name: "Siły", ingredient: "Płomienny proszek", base: AWKWARD, effect: "Większe obrażenia w walce", time: "3:00", long: "8:00", strong: "1:30" },
  { name: "Leczenia", ingredient: "Błyszczący plaster arbuza", base: AWKWARD, effect: "Od razu leczy 2 serca (II: 4)", time: "od razu", strong: "od razu" },
  { name: "Regeneracji", ingredient: "Łza Ghasta", base: AWKWARD, effect: "Powoli odnawia zdrowie", time: "0:45", long: "1:30", strong: "0:22" },
  { name: "Odporności na ogień", ingredient: "Magmowy krem", base: AWKWARD, effect: "Ogień i lawa nie ranią", time: "3:00", long: "8:00" },
  { name: "Oddychania pod wodą", ingredient: "Rozdymka", base: AWKWARD, effect: "Nie tracisz powietrza pod wodą", time: "3:00", long: "8:00" },
  { name: "Noktowizji", ingredient: "Złota marchewka", base: AWKWARD, effect: "Widzisz w ciemności", time: "3:00", long: "8:00" },
  { name: "Niewidzialności", ingredient: "Fermentowane oko pająka", base: "Mikstura noktowizji", effect: "Moby i gracze Cię nie widzą (zbroja widać)", time: "3:00", long: "8:00" },
  { name: "Powolnego opadania", ingredient: "Błona fantoma", base: AWKWARD, effect: "Spadasz powoli, bez obrażeń", time: "1:30", long: "4:00" },
  { name: "Żółwiego mistrza", ingredient: "Skorupa żółwia", base: AWKWARD, effect: "Odporność III, ale Spowolnienie IV", time: "0:20", long: "0:40", strong: "0:20" },
  { name: "Trucizny", ingredient: "Oko pająka", base: AWKWARD, effect: "Zabiera zdrowie do pół serca", time: "0:45", long: "1:30", strong: "0:21" },
  { name: "Spowolnienia", ingredient: "Fermentowane oko pająka", base: "Mikstura szybkości albo skoku", effect: "Wolniejsze chodzenie", time: "1:30", long: "4:00", strong: "0:20 (IV)" },
  { name: "Osłabienia", ingredient: "Fermentowane oko pająka", base: "Butelka wody", effect: "Mniejsze obrażenia w walce; leczy zombie osadnika", time: "1:30", long: "4:00" },
  { name: "Obrażeń", ingredient: "Fermentowane oko pająka", base: "Mikstura leczenia albo trucizny", effect: "Od razu zadaje 3 serca (II: 6)", time: "od razu", strong: "od razu" },
  { name: "Naładowania wiatrem", ingredient: "Różdżka bryzy", base: AWKWARD, effect: "Po śmierci wybucha podmuchem wiatru", time: "3:00" },
  { name: "Tkania", ingredient: "Pajęczyna", base: AWKWARD, effect: "Po śmierci zostawia pajęczyny", time: "3:00" },
  { name: "Sączenia", ingredient: "Blok szlamu", base: AWKWARD, effect: "Po śmierci wypuszcza 2 szlamy", time: "3:00" },
  { name: "Zarażenia", ingredient: "Kamień", base: AWKWARD, effect: "Po trafieniu czasem wypuszcza rybiki", time: "3:00" },
];
