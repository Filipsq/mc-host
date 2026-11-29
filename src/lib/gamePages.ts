import { CURATED_PACKS } from "@/lib/modpacks";
import { planById } from "@/lib/plans";
import type { GuideSection } from "@/lib/guides";

// Polish pages about each game we host, at /gry/<slug>: what the server can do,
// who it suits and how to start, linking to the guides. Body syntax as in lib/guides.

export type GamePage = {
  slug: string;
  name: string; // short name for cards and the breadcrumb
  title: string;
  h1: string;
  description: string;
  updated: string;
  intro: string;
  sections: GuideSection[];
  faq: { q: string; a: string }[];
  guides: string[]; // related guide slugs
};

export function gamePages(): GamePage[] {
  const free = planById("FREE");
  const starter = planById("STARTER");
  const packs = CURATED_PACKS.map((p) => p.title).join(", ");
  return [
    {
      slug: "minecraft-java",
      name: "Minecraft Java",
      title: "Serwer Minecraft Java: hosting z pluginami, modami i crossplay",
      h1: "Serwer Minecraft Java Edition",
      description:
        "Hosting serwera Minecraft Java: Paper z pluginami, gotowe tryby (Survival+, LifeSteal, Skyblock, minigry), mody i crossplay z Bedrockiem. Darmowy plan bez karty.",
      updated: "2026-11-29",
      intro:
        "Java Edition to wersja Minecrafta na komputery i jednocześnie najbardziej elastyczna wersja do gry na serwerze. To tu działają pluginy, mody, paczki modów i większość popularnych trybów gry. Poniżej opisujemy, co możesz uruchomić na serwerze Java u nas i dla kogo jest każda opcja.",
      sections: [
        {
          heading: "Silnik Paper: szybki serwer z pluginami",
          body: [
            "Zwykły serwer Java działa u nas na silniku Paper. To zmodyfikowana wersja oficjalnego serwera, która działa szybciej, poprawia wiele błędów i obsługuje pluginy z ekosystemu Bukkit i Spigot. Dla graczy wygląda jak zwykły Minecraft, więc nie muszą nic instalować.",
            "Pluginy dodasz w panelu jednym kliknięciem z wyszukiwarki Modrinth, Hangar i SpigotMC, a własny plik .jar wgrasz przez menedżer plików. Więcej w poradniku [pluginy na serwer Minecraft](/poradniki/pluginy-na-serwer-minecraft).",
          ],
        },
        {
          heading: "Gotowe tryby gry",
          body: [
            "Przy tworzeniu serwera możesz od razu wybrać tryb, a panel sam doda potrzebne pluginy:",
            "- Survival: czysty Minecraft bez dodatków.",
            "- Survival+: survival z domkami, teleportami, rangami, ochroną działek i dziennikiem zmian (EssentialsX, LuckPerms, GriefPrevention, CoreProtect).",
            "- LifeSteal: za zabicie gracza zabierasz mu serce.",
            "- Skyblock: klasyczna wspólna wyspa albo osobna wyspa dla każdego gracza.",
            "- OneBlock: gra na jednym bloku, który się odnawia.",
            "- Minigry: lobby ze Spleefem, TNT Run, SkyWars, chowanym i parkourem.",
          ],
        },
        {
          heading: "Mody i paczki modów",
          body: [
            `Serwer Java może też działać na Fabricu, Forge albo NeoForge z modami z Modrinth i CurseForge. Gotowe paczki modów wyszukasz po nazwie, a polecane paczki to m.in. ${packs}. Szczegóły na stronie [paczki modów Minecraft](/gry/paczki-modow-minecraft).`,
          ],
        },
        {
          heading: "Crossplay z telefonami i konsolami",
          body: [
            "Serwer Java bez modów ma wbudowany crossplay (Geyser i Floodgate). Gracze z telefonów, tabletów, Windows i konsol dołączają na ten sam świat co gracze z komputerów. Opisaliśmy to w poradniku [crossplay Java i Bedrock](/poradniki/crossplay-java-bedrock).",
          ],
        },
        {
          heading: "Wersje Minecrafta",
          body: [
            "Możesz wybrać najnowszą wersję albo jedną ze starszych, od 1.17.1 do 1.21.11, oraz nowe wersje z numeracją roczną (26.x). Ustawienie Najnowsza sprawia, że serwer sam przechodzi na nowe wydania. Jak bezpiecznie zmienić wersję, przeczytasz w poradniku [jak zmienić wersję serwera](/poradniki/jak-zmienic-wersje-serwera-minecraft).",
          ],
        },
        {
          heading: "Co jeszcze jest w panelu",
          body: [
            "- Konsola na żywo z podpowiedziami i szybkimi komendami.",
            "- Menedżer plików z edytorem tekstu, wgrywaniem i pobieraniem ZIP-ów.",
            "- Światy: wgrywanie, pobieranie, nowe światy z ziarnem i przycinanie dużych światów.",
            "- Kopie zapasowe codziennie na planach płatnych.",
            "- Non-premium z logowaniem AuthMe, biała lista, paczka tekstur, mapa BlueMap i czat głosowy Simple Voice Chat.",
            "- Połączone serwery: przechodzenie między kilkoma Twoimi serwerami komendą.",
          ],
        },
      ],
      faq: [
        {
          q: "Ile kosztuje serwer Minecraft Java?",
          a: `Darmowy plan ma ${free.ramGb} GB RAM i miejsce dla ${free.maxPlayers} graczy. Płatne plany zaczynają się od ${starter.price.PLN} zł za 30 dni (Starter, ${starter.ramGb} GB RAM, działa całą dobę).`,
        },
        {
          q: "Jaki adres będzie miał mój serwer?",
          a: "Wybierasz nazwę przy tworzeniu serwera, a adres wygląda tak: nazwa.mchosting.pl. Możesz też podpiąć własną domenę jako dodatek do planu płatnego.",
        },
        {
          q: "Czy mogę przenieść serwer z innego hostingu?",
          a: "Tak. Pobierz świat i pliki z poprzedniego hostingu, a potem wgraj świat w zakładce Światy, a pluginy i ich ustawienia w Plikach.",
        },
      ],
      guides: ["jak-zalozyc-serwer-minecraft", "pluginy-na-serwer-minecraft", "komendy-admina-minecraft", "ustawienia-serwera-minecraft"],
    },
    {
      slug: "minecraft-bedrock",
      name: "Minecraft Bedrock",
      title: "Serwer Minecraft Bedrock: telefon, Xbox, PlayStation i Switch",
      h1: "Serwer Minecraft Bedrock Edition",
      description:
        "Hosting serwera Minecraft Bedrock dla graczy z telefonów, tabletów, Windows i konsol. Dodatki .mcaddon, wgrywanie światów .mcworld i dołączanie z Xboxa.",
      updated: "2026-11-29",
      intro:
        "Bedrock Edition to Minecraft na telefony, tablety, konsole i Windows ze sklepu Microsoft. Jeśli cała Wasza ekipa gra na tych urządzeniach, serwer Bedrock zachowa dokładnie te same zasady gry, które znacie, i pozwoli korzystać z dodatków z Marketplace’u i internetu.",
      sections: [
        {
          heading: "Oficjalny serwer Bedrock",
          body: [
            "Serwer Bedrock działa na oficjalnym oprogramowaniu Bedrock Dedicated Server od Mojanga. Mechanika czerwonego kamienia, walki i farm jest więc identyczna jak w grze na telefonie czy konsoli. Pamiętaj, że gracze Bedrock zwykle mają grę aktualizowaną automatycznie, więc serwer powinien działać na najnowszej wersji.",
          ],
        },
        {
          heading: "Dodatki i paczki",
          body: [
            "Na serwer Bedrock wgrasz dodatki w formatach .mcaddon i .mcpack: nowe moby, przedmioty, tekstury i zachowania. Wystarczy wgrać plik w zakładce Mody i addony, a serwer sam rozpakuje paczki i włączy je w aktywnym świecie.",
                      ],
        },
        {
          heading: "Światy z gry",
          body: [
            "Świat z telefonu albo konsoli wyeksportujesz w grze jako plik .mcworld i wgrasz w zakładce Światy. W drugą stronę też się da: pobierzesz świat z serwera jako .mcworld i otworzysz go w grze jednym dotknięciem.",
          ],
        },
        {
          heading: "Jak dołączyć",
          body: [
            "Na telefonie, tablecie i Windows wpisujesz adres i port w zakładce Serwery. Konsole (Xbox, PlayStation, Switch) nie pozwalają dodawać serwerów, więc dołączają przez listę znajomych dzięki płatnemu dodatkowi Konsole. Szczegóły w poradniku [jak dołączyć do serwera Minecraft](/poradniki/jak-dolaczyc-do-serwera-minecraft).",
          ],
        },
        {
          heading: "Bedrock czy Java z crossplay?",
          body: [
            "- Wybierz serwer Bedrock, jeśli wszyscy gracie na Bedrocku i chcecie używać dodatków .mcaddon.",
            "- Wybierz serwer Java z crossplay, jeśli choć jedna osoba gra na komputerze w wersji Java albo chcecie pluginów.",
          ],
        },
      ],
      faq: [
        {
          q: "Czy serwer Bedrock jest darmowy?",
          a: `Tak, w darmowym planie (${free.ramGb} GB RAM, do ${free.maxPlayers} graczy). Darmowy serwer usypia, gdy nikt nie gra, a pierwsza próba wejścia go budzi.`,
        },
        {
          q: "Czy na serwer Bedrock wejdę z Javy?",
          a: "Nie. Serwer Bedrock przyjmuje tylko graczy Bedrock. Jeśli chcecie grać razem, wybierzcie serwer Java z crossplay.",
        },
        {
          q: "Dlaczego muszę podać port?",
          a: "Na jednej maszynie działa wiele serwerów, a każdy ma swój port. Bedrock nie potrafi odczytać go z adresu, dlatego wpisujesz go w osobnym polu.",
        },
      ],
      guides: ["jak-dolaczyc-do-serwera-minecraft", "crossplay-java-bedrock", "jak-wgrac-swiat-na-serwer-minecraft", "darmowy-serwer-minecraft-jak-dziala"],
    },
    {
      slug: "paczki-modow-minecraft",
      name: "Paczki modów",
      title: "Serwer z paczką modów Minecraft: Modrinth, CurseForge, Fabric, Forge",
      h1: "Serwer Minecraft z paczką modów",
      description:
        "Hosting serwera z paczką modów Minecraft z Modrinth i CurseForge albo z własnymi modami na Fabricu, Forge i NeoForge. Ile RAM-u potrzeba i jak grać ze znajomymi.",
      updated: "2026-11-29",
      intro:
        "Paczki modów zmieniają Minecrafta w zupełnie nową grę: z Pokemonami, maszynami parowymi, magią albo trudnymi bossami. Serwer z paczką modów pozwala przeżyć taką przygodę razem ze znajomymi. Wyjaśniamy, jak to działa i ile zasobów potrzebuje.",
      sections: [
        {
          heading: "Gotowa paczka w kilka kliknięć",
          body: [
            "Przy tworzeniu serwera wpisz nazwę paczki albo wklej link z Modrinth lub CurseForge. Serwer sam pobierze wszystkie mody, ustawi silnik (Fabric, Forge albo NeoForge) i wersję Minecrafta. Nie musisz niczego wgrywać ręcznie.",
            `Paczki, które polecamy na start, to ${packs}. Każda z nich ma u nas przypisany minimalny plan, żeby serwer nie wyłączał się z braku pamięci.`,
          ],
        },
        {
          heading: "Własne mody",
          body: [
            "Wolisz złożyć własny zestaw? Wybierz serwer z własnymi modami na Fabricu, Forge albo NeoForge i dodawaj mody pojedynczo z wyszukiwarki w zakładce Mody. Panel pokazuje, które mody pasują do wersji serwera, i dodaje wymagane biblioteki. Własne mody działają także w darmowym planie.",
            "![Wyszukiwarka modów w panelu](/pomoc/mody.png)",
          ],
        },
        {
          heading: "Mody dla graczy",
          body: [
            "Każdy gracz musi mieć u siebie te same mody co serwer. Panel przygotowuje paczkę modów serwera do pobrania (plik .mrpack dla Modrinth App i Prism Launcher albo ZIP dla CurseForge) i publiczny link, który wyślesz znajomym. Mody działające tylko na serwerze są z niej pomijane.",
          ],
        },
        {
          heading: "Ile pamięci potrzeba",
          body: [
            "- Lekkie paczki i kilkadziesiąt modów: 3 do 4 GB.",
            "- Średnie paczki (np. z Create albo Cobblemonem i dodatkami): około 6 GB.",
            "- Duże paczki z ponad 200 modami: 8 GB i więcej.",
            "Dokładniej opisujemy to w poradniku [ile RAM na serwer Minecraft](/poradniki/ile-ram-na-serwer-minecraft).",
          ],
        },
      ],
      faq: [
        {
          q: "Czy paczki modów działają na darmowym planie?",
          a: "Gotowe paczki modów wymagają planu płatnego, bo potrzebują więcej pamięci. Własne mody na Fabricu, Forge i NeoForge działają także na darmowym planie.",
        },
        {
          q: "Czy mogę dodać własny mod do gotowej paczki?",
          a: "Tak. Na stronie Mody jest miejsce na własny mod do paczki. Pamiętaj, żeby gracze też go dodali u siebie.",
        },
        {
          q: "Czy na serwer z modami wejdą gracze z Bedrocka?",
          a: "Nie. Mody działają tylko na Javie.",
        },
      ],
      guides: ["serwer-minecraft-z-modami", "ile-ram-na-serwer-minecraft", "serwer-minecraft-nie-dziala", "lagi-na-serwerze-minecraft"],
    },
    {
      slug: "terraria",
      name: "Terraria",
      title: "Serwer Terraria: hosting vanilla, TShock i tModLoader",
      h1: "Serwer Terraria",
      description:
        "Hosting serwera Terraria dla znajomych: zwykły serwer, TShock z ochroną terenu albo tModLoader z modami ze Steam Workshop. Darmowy plan i dołączanie przez IP.",
      updated: "2026-11-29",
      intro:
        "Oprócz Minecrafta hostujemy też Terrarię. Własny serwer pozwala grać ze znajomymi na wspólnym świecie bez czekania, aż gospodarz włączy grę na Steamie. Wybierasz rozmiar świata, trudność i rodzaj serwera, a reszta ustawia się sama.",
      sections: [
        {
          heading: "Trzy rodzaje serwera",
          body: [
            "- Zwykły serwer Terraria: oficjalny serwer od twórców gry, bez dodatków.",
            "- TShock: serwer z narzędziami dla admina, takimi jak ochrona terenu, uprawnienia, bany i pluginy.",
            "- tModLoader: serwer z modami ze Steam Workshop. W panelu wklejasz link do moda albo kolekcji, a serwer pobiera je przy starcie.",
          ],
        },
        {
          heading: "Świat i zasady",
          body: [
            "Przy tworzeniu serwera wybierasz rozmiar świata (mały, średni, duży), trudność (Classic, Expert, Master, Journey) i opcjonalne hasło. Generowanie świata trwa od kilkudziesięciu sekund do kilku minut, zależnie od rozmiaru.",
          ],
        },
        {
          heading: "Jak dołączyć",
          body: [
            "W grze wybierz Multiplayer, potem Join via IP, wpisz adres i port z panelu, a jeśli trzeba, hasło. Pełną instrukcję znajdziesz w poradniku [serwer Terraria](/poradniki/serwer-terraria).",
          ],
        },
      ],
      faq: [
        {
          q: "Czy serwer Terraria jest za darmo?",
          a: "Zwykły serwer i TShock działają w darmowym planie. tModLoader z modami potrzebuje planu płatnego.",
        },
        {
          q: "Czy darmowy serwer Terraria usypia?",
          a: "Tak, tak jak darmowe serwery Minecraft: gdy przez chwilę nikt nie gra, serwer się usypia. Obudzisz go przyciskiem Uruchom w panelu.",
        },
      ],
      guides: ["serwer-terraria", "darmowy-serwer-minecraft-jak-dziala"],
    },
  ];
}

export const gamePageBySlug = (slug: string) => gamePages().find((g) => g.slug === slug);
