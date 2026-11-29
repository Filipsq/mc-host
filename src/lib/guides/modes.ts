import type { Guide, GuidePlans } from "./types";

// Game modes (Skyblock, OneBlock, minigames, server ideas) and Terraria.
export function modeGuides({ free, starter }: GuidePlans): Guide[] {
  return [
    {
      slug: "serwer-skyblock-i-oneblock",
      category: "tryby",
      title: "Serwer Skyblock i OneBlock w Minecraft: jak zacząć",
      h1: "Skyblock i OneBlock: jak założyć serwer i od czego zacząć grę",
      description:
        "Czym różni się Skyblock od OneBlocka, jak założyć taki serwer dla znajomych i jak przetrwać pierwsze minuty na wyspie. Komendy wysp i porady na start.",
      updated: "2026-11-29",
      intro:
        "Skyblock to jeden z najstarszych i najbardziej lubianych trybów Minecrafta: zaczynasz na małej wyspie zawieszonej nad pustką i z kilku bloków budujesz całe imperium. OneBlock idzie jeszcze dalej, bo startujesz na jednym jedynym bloku, który odnawia się po wykopaniu. Wyjaśniamy, czym różnią się te tryby i jak w nie zagrać ze znajomymi.",
      sections: [
        {
          heading: "Skyblock: klasyczna wyspa",
          body: [
            "Na klasycznym Skyblocku dostajesz wyspę w kształcie litery L z drzewem i skrzynią. W skrzyni jest wiadro lawy i lód, z których zrobisz źródło wody i generator bruku. Cała dalsza gra to rozbudowa: farma drewna, zboża, mobów, a w końcu portal do Netheru.",
            "Na naszym hostingu są dwie odmiany:",
            "- Skyblock (klasyczna mapa): jedna wspólna wyspa dla wszystkich graczy, jak w dawnych mapach do pobrania. Dobra dla ekipy, która chce budować razem.",
            "- Skyblock (wyspa dla każdego): każdy gracz albo drużyna dostaje własną wyspę (plugin BentoBox z dodatkiem BSkyBlock). Do tego wyzwania, poziomy wysp i warpy.",
          ],
        },
        {
          heading: "OneBlock: jeden blok, który się odnawia",
          body: [
            "W OneBlocku stoisz na jednym bloku. Gdy go wykopiesz, pojawia się kolejny: najpierw trawa i drewno, potem kamień, rudy, a z czasem bloki z innych biomów, a nawet moby i skrzynie. Gra jest podzielona na fazy, a każda faza daje nowe materiały. To szybsze i bardziej losowe niż Skyblock.",
            "OneBlock działa na pluginie BentoBox z dodatkiem AOneBlock. Każdy gracz dostaje własny blok i wyspę.",
          ],
        },
        {
          heading: "Najważniejsze komendy",
          body: [
            "- /is albo /island: menu wyspy na Skyblocku (wyspa dla każdego).",
            "- /ob albo /oneblock: menu wyspy na OneBlocku.",
            "- /is go lub /ob go: powrót na własną wyspę.",
            "- /is team invite Nick: zaproszenie znajomego do wspólnej wyspy.",
            "- /is level: obliczenie poziomu wyspy.",
          ],
        },
        {
          heading: "Porady na pierwsze minuty",
          body: [
            "- Nie wykop od razu bloku ziemi pod drzewem i nie spadaj z krawędzi: pustka zabiera wszystko, co masz.",
            "- Na klasycznej mapie najpierw zrób generator bruku: postaw wodę i lawę tak, żeby spływały obok siebie, z jednym pustym blokiem pomiędzy.",
            "- Sadzonki to Twoje jedyne źródło drewna, więc sadź każdą, która wypadnie.",
            "- Zrób platformę dookoła wyspy, zanim zaczniesz kopać przy krawędziach.",
          ],
        },
        {
          heading: "Jak założyć serwer Skyblock",
          body: [
            `Przy tworzeniu serwera na Javę wybierz rodzaj Skyblock albo OneBlock. Oba tryby działają na darmowym planie (${free.ramGb} GB RAM), a dla większej grupy wystarczy Starter (${starter.ramGb} GB). Plugin i wyspy ustawiają się same przy pierwszym uruchomieniu, więc wystarczy wejść na serwer.`,
            "![Wybór typu serwera w panelu](/pomoc/typ-serwera.png)",
          ],
        },
      ],
      faq: [
        {
          q: "Czy na Skyblock mogę wejść z telefonu?",
          a: "Tak, serwery Skyblock i OneBlock to serwery Java bez modów, więc działa na nich crossplay z Bedrockiem.",
        },
        {
          q: "Skyblock czy OneBlock na początek?",
          a: "Skyblock, jeśli lubisz planować i budować farmy. OneBlock, jeśli wolisz szybsze tempo i niespodzianki z każdego wykopanego bloku.",
        },
        {
          q: "Co zrobić, gdy po wejściu nie mam wyspy?",
          a: "Wpisz /is albo /ob. Wyspa tworzy się sama przy pierwszym wejściu, ale gracze, którzy byli na serwerze wcześniej, zakładają ją tą komendą.",
        },
      ],
    },
    {
      slug: "minigry-na-serwerze-minecraft",
      category: "tryby",
      title: "Minigry na serwerze Minecraft: Spleef, TNT Run, SkyWars i inne",
      h1: "Minigry na własnym serwerze Minecraft",
      description:
        "Jak zagrać ze znajomymi w minigry na własnym serwerze Minecraft: Spleef, TNT Run, SkyWars, chowany i parkour. Zasady gier i jak uruchomić gotowe lobby.",
      updated: "2026-11-29",
      intro:
        "Duże serwery z minigrami są pełne obcych graczy, kolejek i reklam rang. Na własnym serwerze grasz tylko ze swoją ekipą i sam decydujesz o zasadach. Opisujemy klasyczne minigry Minecrafta i pokazujemy, jak w kilka minut uruchomić gotowe lobby dla znajomych.",
      sections: [
        {
          heading: "Najpopularniejsze minigry",
          body: [
            "- Spleef: gracze stoją na śnieżnej arenie i łopatami zbijają bloki pod nogami przeciwników. Kto spadnie, odpada. Proste zasady, dużo śmiechu.",
            "- TNT Run: bloki znikają chwilę po tym, jak po nich przejdziesz. Trzeba cały czas biec i nie spaść na niższe poziomy.",
            "- SkyWars: każdy zaczyna na osobnej wysepce ze skrzynią. Zbierasz sprzęt, budujesz mosty i walczysz do ostatniego gracza.",
            "- Chowany: część graczy się chowa, a szukający ma ograniczony czas, żeby wszystkich znaleźć.",
            "- Parkour: tor przeszkód ze skokami. Wygrywa ten, kto dotrze do mety pierwszy.",
            "- BedWars: drużyny bronią łóżek i niszczą łóżka przeciwników. Wymaga więcej graczy i przygotowanych map.",
          ],
        },
        {
          heading: "Gotowe minigry w panelu",
          body: [
            "Na naszym hostingu możesz utworzyć serwer typu Minigry albo włączyć minigry na istniejącym serwerze w zakładce Minigry. Serwer buduje lobby z przyciskami i areny do Spleefa, TNT Run, SkyWars, chowanego i parkouru. Rundy zaczynają się dla wszystkich graczy w lobby, a wygrane liczą się na tablicy z wynikami.",
            "Gdy skończycie grać, jednym kliknięciem wrócisz do poprzedniego świata. Minigry mają osobny świat, więc Wasz survival zostaje nietknięty.",
            "![Zakładka Minigry w panelu](/pomoc/minigry.png)",
            "Czas rundy zmienisz w konsoli, np. scoreboard players set chowany czas 6 ustawi 6 minut na chowanego.",
          ],
        },
        {
          heading: "Ilu graczy potrzeba",
          body: [
            "Minigry najlepiej sprawdzają się w grupie od 3 do 10 osób. Spleef i TNT Run dają radę już we dwójkę, a chowany i SkyWars są ciekawsze, gdy gra więcej osób. Darmowy plan mieści do 10 graczy, więc na typowy wieczór z ekipą wystarczy.",
          ],
        },
        {
          heading: "Własne minigry z pluginów",
          body: [
            "Chcesz innych gier? Na Modrinth i SpigotMC są pluginy z minigrami, np. BedWars czy Murder Mystery. Pamiętaj, że większość takich pluginów nie zawiera map: areny trzeba zbudować albo pobrać osobno i skonfigurować komendami z instrukcji pluginu.",
          ],
        },
      ],
      faq: [
        {
          q: "Czy minigry działają na darmowym serwerze?",
          a: `Tak. Gotowe minigry działają na darmowym planie z ${free.ramGb} GB RAM.`,
        },
        {
          q: "Jak wrócić do lobby w trakcie gry?",
          a: "Wpisz /trigger lobby.",
        },
        {
          q: "Czy stracę swój świat, gdy włączę minigry?",
          a: "Nie. Minigry mają własny świat, a przycisk Wróć do poprzedniego świata przywraca serwer do stanu sprzed włączenia minigier.",
        },
      ],
    },
    {
      slug: "pomysly-na-serwer-minecraft",
      category: "tryby",
      title: "Pomysły na serwer Minecraft dla znajomych: 8 sprawdzonych trybów",
      h1: "8 pomysłów na serwer Minecraft dla znajomych",
      description:
        "Nie wiesz, w co zagrać na serwerze z ekipą? Survival SMP, LifeSteal, hardcore, paczki modów, Skyblock, kreatywny projekt i inne pomysły z tym, czego potrzebują.",
      updated: "2026-11-29",
      intro:
        "Masz ekipę i serwer, ale nie wiecie, w co grać? Każdy tryb daje zupełnie inne wrażenia: jeden to spokojne budowanie, inny to ciągła rywalizacja. Zebraliśmy sprawdzone pomysły razem z tym, co jest do nich potrzebne.",
      sections: [
        {
          heading: "1. Klasyczny survival (SMP)",
          body: [
            "Wspólny świat, każdy buduje swój dom, a z czasem powstaje wioska albo miasto. Dobry na start i na długie miesiące. Wystarczy zwykły serwer, a pluginy EssentialsX (domki, teleporty) i CoreProtect (ochrona przed griefem) bardzo ułatwiają życie.",
          ],
        },
        {
          heading: "2. LifeSteal",
          body: [
            "Za zabicie gracza zabierasz mu jedno serce, a po śmierci tracisz swoje. Kto straci wszystkie serca, odpada. Tryb pełen sojuszy i zdrad, idealny dla grupy, która lubi rywalizację. Potrzebny plugin LifeSteal i włączone PvP.",
          ],
        },
        {
          heading: "3. Hardcore dla całej ekipy",
          body: [
            "Jedno życie dla każdego. Kto zginie, zostaje widzem do końca świata. Napięcie przy każdej walce z creeperem gwarantowane. Wystarczy włączyć hardcore w ustawieniach przed stworzeniem świata.",
          ],
        },
        {
          heading: "4. Paczka modów z przygodą",
          body: [
            "Paczki takie jak Cobblemon (Pokemony w Minecrafcie), Create (maszyny i mechanizmy) czy duże paczki przygodowe zmieniają grę nie do poznania. Każdy gracz musi mieć tę samą paczkę. Szczegóły w poradniku [serwer Minecraft z modami](/poradniki/serwer-minecraft-z-modami).",
          ],
        },
        {
          heading: "5. Skyblock albo OneBlock",
          body: [
            "Przetrwanie na wyspie nad pustką. Świetne na wspólne planowanie i rywalizację na poziomy wysp. Zobacz [poradnik o Skyblocku i OneBlocku](/poradniki/serwer-skyblock-i-oneblock).",
          ],
        },
        {
          heading: "6. Wspólny projekt w trybie kreatywnym",
          body: [
            "Odtworzenie Waszego miasta, szkoły albo zamku z filmu. Tryb kreatywny i plugin WorldEdit pozwalają budować szybko, a efekt można potem pokazać na nagraniu.",
          ],
        },
        {
          heading: "7. Wieczór minigier",
          body: [
            "Spleef, TNT Run, SkyWars i chowany na krótkie rundy. Dobre, gdy nie wszyscy mają czas na długą grę. Opisaliśmy je w poradniku [minigry na serwerze Minecraft](/poradniki/minigry-na-serwerze-minecraft).",
          ],
        },
        {
          heading: "8. Wyzwanie z zasadami",
          body: [
            "Własne zasady dodają nowego smaku zwykłemu survivalowi: tylko jeden biom, wspólne serca dla całej drużyny, zakaz kopania w dół albo pokonanie Smoka Kresu w jeden wieczór. Część takich zasad ustawisz regułami gry, a resztę po prostu umówcie się przestrzegać.",
          ],
        },
        {
          heading: "Jak wybrać",
          body: [
            "- Mało czasu i dużo osób: minigry albo LifeSteal.",
            "- Spokojne granie przez długie tygodnie: survival SMP albo Skyblock.",
            "- Ekipa, która zna już zwykły Minecraft na pamięć: paczka modów albo hardcore.",
            "Wszystkie tryby oprócz dużych paczek modów uruchomisz na darmowym planie. Tryb możesz też zmienić później, a stary świat zostanie w zakładce Światy.",
          ],
        },
      ],
      faq: [
        {
          q: "Jaki tryb jest najlepszy dla 2-3 osób?",
          a: "Survival, hardcore albo Skyblock. LifeSteal i minigry są ciekawsze w większej grupie.",
        },
        {
          q: "Czy mogę zmienić tryb serwera bez utraty świata?",
          a: "Tak. Przy zmianie typu serwer zaczyna nowy świat, a poprzedni zostaje w zakładce Światy, więc możesz do niego wrócić.",
        },
        {
          q: "Gdzie znaleźć paczki modów?",
          a: "Najwięcej jest na Modrinth i CurseForge. W naszym panelu wyszukasz je po nazwie przy tworzeniu serwera.",
        },
      ],
    },
    {
      slug: "serwer-terraria",
      category: "tryby",
      title: "Jak założyć serwer Terraria i grać ze znajomymi",
      h1: "Serwer Terraria: jak go założyć i jak dołączyć",
      description:
        "Serwer Terraria dla znajomych krok po kroku: zwykły serwer czy TShock, rozmiar świata i trudność, jak dołączyć przez IP i jak grać na modach z tModLoader.",
      updated: "2026-11-29",
      intro:
        "Terraria w trybie wieloosobowym to zupełnie inna gra niż solo: wspólne walki z bossami, budowanie bazy i dzielenie się łupem. Gra przez Steam działa tylko, gdy host jest online, a własny serwer pozwala każdemu grać, kiedy chce. Pokazujemy, jak go założyć i jak na niego wejść.",
      sections: [
        {
          heading: "Zwykły serwer czy TShock",
          body: [
            "- Zwykły serwer Terraria: oficjalny serwer od twórców gry. Działa dokładnie jak gra przez Steam, bez żadnych dodatków.",
            "- TShock: serwer z dodatkami dla administratora. Pozwala chronić teren przed zniszczeniem, nadawać uprawnienia, banować graczy i dodawać pluginy. Dobry wybór dla większych grup.",
            "- tModLoader: Terraria z modami, np. Calamity czy Thorium. Każdy gracz musi mieć tModLoader i te same mody.",
          ],
        },
        {
          heading: "Rozmiar świata i trudność",
          body: [
            "Świat wybierasz przy tworzeniu serwera. Mały świat wystarczy dla 2-3 osób i generuje się najszybciej. Średni i duży dają więcej miejsca na eksplorację, ale generowanie dużego świata trwa kilka minut.",
            "Trudność: Classic to zwykła gra, Expert daje silniejszych przeciwników i lepsze łupy z bossów, a Master jest dla doświadczonych graczy. Journey pozwala zmieniać zasady w trakcie gry i powielać przedmioty.",
          ],
        },
        {
          heading: "Jak dołączyć do serwera",
          body: [
            "1. Uruchom Terrarię i wybierz Multiplayer, a potem Join via IP.",
            "1. Wybierz postać.",
            "1. Wpisz adres serwera, a w następnym kroku port. Oba znajdziesz w panelu na stronie serwera.",
            "1. Jeśli serwer ma hasło, wpisz je po połączeniu.",
            "Postaci w Terrarii są zapisywane u gracza, a nie na serwerze. Na serwer możesz wejść postacią z gry jednoosobowej, razem z jej ekwipunkiem.",
          ],
        },
        {
          heading: "Przydatne komendy",
          body: [
            "W konsoli serwera wpiszesz m.in.:",
            "- playing: lista graczy online.",
            "- kick Nick i ban Nick: wyrzucenie i ban gracza.",
            "- save: zapis świata.",
            "- time: aktualna godzina w grze, a dawn, noon, dusk i midnight ustawiają porę dnia.",
            "Na TShock komendy wpisuje się w grze z ukośnikiem, a pierwszy administrator ustawia konto przez kod podany w konsoli przy pierwszym uruchomieniu.",
          ],
        },
      ],
      faq: [
        {
          q: "Czy serwer Terraria jest za darmo?",
          a: "Tak, zwykły serwer Terraria i TShock działają w darmowym planie. Serwer z modami tModLoader wymaga planu płatnego, bo potrzebuje więcej pamięci.",
        },
        {
          q: "Czy na serwer Terraria wejdę z telefonu?",
          a: "Serwer działa na wersji PC. Wersje mobilne i konsolowe Terrarii mają osobne sposoby gry wieloosobowej i zwykle są w innej wersji niż PC.",
        },
        {
          q: "Czy mogę wgrać swój świat z Terrarii?",
          a: "Tak, przez zakładkę Pliki na stronie serwera. Świat musi pochodzić z tej samej wersji gry co serwer.",
        },
      ],
    },
  ];
}
