import type { Guide, GuidePlans } from "./types";

// Joining a server, crossplay and how the free plan works.
export function startGuides({ free, starter }: GuidePlans): Guide[] {
  return [
    {
      slug: "jak-dolaczyc-do-serwera-minecraft",
      category: "start",
      title: "Jak dołączyć do serwera Minecraft: Java, Bedrock, telefon i konsola",
      h1: "Jak dołączyć do serwera Minecraft",
      description:
        "Jak wejść na serwer Minecraft z komputera, telefonu, Xboxa, PlayStation i Switcha: gdzie wpisać adres i port, co znaczą najczęstsze błędy przy łączeniu.",
      updated: "2026-11-29",
      intro:
        "Masz adres serwera od znajomego albo właśnie założyłeś własny serwer i chcesz na niego wejść? Sposób dołączania zależy od wersji gry: Java Edition na komputerze łączy się inaczej niż Bedrock na telefonie czy konsoli. Poniżej opisujemy każdą drogę krok po kroku, a na końcu tłumaczymy, co znaczą komunikaty, które gra pokazuje, gdy coś pójdzie nie tak.",
      sections: [
        {
          heading: "Najpierw sprawdź, w którą wersję grasz",
          body: [
            "Minecraft ma dwie główne wersje, które wyglądają podobnie, ale łączą się z serwerami inaczej:",
            "- Java Edition: gra na komputerze z Windows, macOS albo Linuksem, uruchamiana przez Minecraft Launcher. To w niej działają mody i pluginy.",
            "- Bedrock Edition: Minecraft na telefony (Android, iPhone), tablety, konsole (Xbox, PlayStation, Nintendo Switch) oraz wersja „Minecraft for Windows” ze sklepu Microsoft.",
            "Jeśli grasz na komputerze i w menu widzisz przycisk Tryb wieloosobowy (Multiplayer), to prawie na pewno Java. Jeśli masz przyciski Graj i zakładki Światy, Znajomi i Serwery, to Bedrock.",
          ],
        },
        {
          heading: "Java Edition: komputer",
          body: [
            "1. Uruchom Minecraft w tej samej wersji, na której działa serwer (wersję wybierasz w launcherze, w zakładce Instalacje).",
            "1. Kliknij Tryb wieloosobowy, a potem Dodaj serwer.",
            "1. W polu Adres serwera wpisz adres, np. ekipa.mchosting.pl. Na Javie nie musisz podawać portu, jeśli serwer ma własną nazwę.",
            "1. Kliknij Gotowe i dwukrotnie kliknij serwer na liście.",
            "Na liście serwerów od razu widać, czy serwer odpowiada: obok nazwy pojawia się opis (MOTD), liczba graczy i zielone kreski sygnału. Czerwony krzyżyk oznacza, że gra nie może się połączyć.",
            "![Adres serwera na stronie Przegląd w panelu](/pomoc/adres.png)",
          ],
        },
        {
          heading: "Bedrock Edition: telefon, tablet i Windows",
          body: [
            "1. Kliknij Graj i przejdź do zakładki Serwery.",
            "1. Przewiń na dół listy i kliknij Dodaj serwer.",
            "1. Wpisz dowolną nazwę, w polu Adres serwera wpisz adres (bez portu), a w polu Port wpisz numer portu.",
            "1. Zapisz i dołącz do serwera z listy.",
            "Na Bedrocku port jest ważny: domyślny port 19132 działa tylko wtedy, gdy serwer naprawdę go używa. Na naszym hostingu każdy serwer ma własny port, który znajdziesz w panelu na karcie Jak dołączyć.",
          ],
        },
        {
          heading: "Konsole: Xbox, PlayStation i Nintendo Switch",
          body: [
            "Na konsolach Minecraft nie pozwala dopisać własnego serwera do listy, dlatego trzeba skorzystać z obejścia. Najwygodniejsze jest dołączanie przez listę znajomych: serwer loguje się jako osobne konto Xbox, które gracze dodają do znajomych, a potem wchodzą na serwer w zakładce Znajomi, tak jak do świata kolegi.",
            "W naszym panelu taka funkcja jest w zakładce Konsole na stronie serwera (to płatny dodatek, bo serwer potrzebuje do tego osobnego procesu). Właściciel loguje tam osobne konto Microsoft (nie swoje główne), a gracze z konsol dodają je do znajomych.",
          ],
        },
        {
          heading: "Gracz z telefonu na serwerze Java (crossplay)",
          body: [
            "Na serwer Java da się wejść z Bedrocka, jeśli serwer ma włączony crossplay (dodatek Geyser). Gracz z telefonu wpisuje wtedy adres i port Bedrock, a serwer tłumaczy połączenie na język Javy. Więcej o tym w poradniku [crossplay Java i Bedrock](/poradniki/crossplay-java-bedrock).",
          ],
        },
        {
          heading: "Najczęstsze błędy przy łączeniu",
          body: [
            "- Outdated client lub Outdated server: masz inną wersję gry niż serwer. Zmień wersję w launcherze albo poproś właściciela, żeby zmienił wersję serwera.",
            "- Can't resolve hostname: adres jest wpisany z literówką albo serwer o takiej nazwie nie istnieje. Skopiuj adres jeszcze raz.",
            "- Connection timed out / Connection refused: serwer jest wyłączony, uruchamia się albo jest uśpiony. Darmowe serwery budzą się, gdy ktoś próbuje wejść, więc odczekaj minutę i spróbuj ponownie.",
            "- You are not whitelisted on this server: serwer ma włączoną białą listę. Właściciel musi dopisać Twój nick.",
            "- Failed to verify username: serwer jest w trybie premium, a Ty grasz bez konta Microsoft albo launcher nie zalogował się poprawnie.",
            "- Mismatched mod channel list albo lista brakujących modów: serwer ma mody, a Ty nie masz u siebie dokładnie tej samej paczki.",
            "Więcej rozwiązań znajdziesz w poradniku [serwer Minecraft nie działa](/poradniki/serwer-minecraft-nie-dziala).",
          ],
        },
      ],
      faq: [
        {
          q: "Czy na serwer Minecraft potrzebuję IP, czy wystarczy nazwa?",
          a: "Wystarczy nazwa, np. ekipa.mchosting.pl. To ona prowadzi do adresu IP serwera, więc nie musisz znać samego IP.",
        },
        {
          q: "Dlaczego na Bedrocku muszę wpisać port, a na Javie nie?",
          a: "Java potrafi odczytać port z rekordu DNS przypisanego do nazwy serwera. Bedrock tego nie obsługuje, dlatego port wpisuje się w osobnym polu.",
        },
        {
          q: "Czy mogę wejść na serwer z Minecrafta bez konta premium?",
          a: "Tylko wtedy, gdy serwer ma włączony tryb non-premium. Przeczytaj poradnik [serwer Minecraft non-premium](/poradniki/serwer-minecraft-non-premium).",
        },
      ],
    },
    {
      slug: "crossplay-java-bedrock",
      category: "start",
      title: "Crossplay w Minecraft: jak grać razem na Javie i Bedrocku",
      h1: "Crossplay Java i Bedrock: wspólny serwer dla PC, telefonu i konsoli",
      description:
        "Jak działa crossplay w Minecraft: serwer Java z Geyserem i Floodgate, na który wchodzą gracze z telefonów i konsol. Ograniczenia, nicki z kropką i porady.",
      updated: "2026-11-29",
      intro:
        "Część ekipy gra na komputerze, a część na telefonie albo konsoli? Java Edition i Bedrock Edition domyślnie nie widzą swoich serwerów, ale da się to obejść. Serwer Java z dodatkiem Geyser przyjmuje graczy z obu wersji naraz, więc wszyscy budują na jednym świecie. Wyjaśniamy, jak to działa, kiedy się sprawdza i na co uważać.",
      sections: [
        {
          heading: "Dlaczego Java i Bedrock nie łączą się same",
          body: [
            "Obie wersje Minecrafta zostały napisane osobno, w innych językach programowania, i mówią innym protokołem sieciowym. Mają też drobne różnice w mechanice: inaczej działa czerwony kamień, walka i niektóre bloki. Mojang nie zapewnia oficjalnego połączenia między nimi, dlatego potrzebny jest tłumacz.",
          ],
        },
        {
          heading: "Geyser i Floodgate: tłumacz między wersjami",
          body: [
            "Geyser to darmowy dodatek do serwera Java, który odbiera połączenia z Bedrocka i na bieżąco tłumaczy je na protokół Javy. Gracz z telefonu widzi świat tak, jakby był na zwykłym serwerze Bedrock, a gracze z Javy widzą go jako zwykłego gracza.",
            "Floodgate dodaje do tego logowanie: gracz Bedrock nie musi mieć konta Java, wystarczy mu konto Microsoft z Bedrocka. Żeby nicki z obu wersji się nie powtarzały, gracze z Bedrocka dostają przed nickiem kropkę, np. .Steve.",
            "Na naszym hostingu crossplay jest włączony domyślnie na nowych serwerach Java bez modów. Wyłączysz go albo włączysz w Ustawieniach serwera.",
          ],
        },
        {
          heading: "Jak dołączyć z każdej wersji",
          body: [
            "- Gracze Java wpisują sam adres, np. ekipa.mchosting.pl.",
            "- Gracze Bedrock (telefon, tablet, Windows) wpisują ten sam adres oraz port Bedrock, który pokazuje panel.",
            "- Gracze z konsol dołączają przez listę znajomych (zakładka Konsole w panelu), bo konsole nie pozwalają dodawać własnych serwerów.",
          ],
        },
        {
          heading: "Ograniczenia crossplay",
          body: [
            "- Mody działają tylko na Javie. Na Fabricu i NeoForge od Minecrafta 26.3 (bez 26.4) crossplay da się włączyć, ale gracze z Bedrocka wejdą tylko wtedy, gdy mody działają po stronie serwera i gracze nie muszą ich mieć. Forge i paczki modów nie przyjmą graczy z Bedrocka.",
            "- Geyser zawsze obsługuje najnowszą wersję Bedrocka. Gracz Bedrock musi mieć aktualną grę, a serwer Java może mieć starszą wersję (pomaga w tym dodatek ViaVersion).",
            "- Niektóre rzeczy wyglądają inaczej: menu z pluginów (GUI ze skrzynek) działają, ale własne tekstury z paczki zasobów Java nie przenoszą się na Bedrocka.",
            "- Pluginy sprawdzające nicki muszą znać kropkę przed nickiem Bedrock. Przy białej liście dopisz gracza razem z kropką.",
          ],
        },
        {
          heading: "Kiedy wybrać serwer Bedrock zamiast crossplay",
          body: [
            "Jeśli wszyscy w ekipie grają na Bedrocku, prostszy jest zwykły serwer Bedrock. Zachowuje on mechanikę Bedrocka w 100% i obsługuje dodatki (addony .mcaddon i .mcpack), których serwer Java z Geyserem nie wczyta. Crossplay wybierz wtedy, gdy przynajmniej jedna osoba gra na Javie.",
          ],
        },
      ],
      faq: [
        {
          q: "Czy crossplay kosztuje coś dodatkowo?",
          a: `Nie. Crossplay z telefonami i Windows 10/11 działa w każdym planie, także w darmowym planie z ${free.ramGb} GB RAM. Tylko wejście z konsol (Xbox, PlayStation, Switch) to płatny dodatek.`,
        },
        {
          q: "Czy na serwer z modami wejdę z telefonu?",
          a: "Nie. Mody istnieją tylko na Javie, więc na serwer z modami wchodzą wyłącznie gracze z komputerów.",
        },
        {
          q: "Dlaczego mój nick na serwerze ma kropkę na początku?",
          a: "Tak Floodgate oznacza graczy z Bedrocka, żeby ich nicki nie myliły się z nickami z Javy.",
        },
      ],
    },
    {
      slug: "darmowy-serwer-minecraft-jak-dziala",
      category: "start",
      title: "Darmowy serwer Minecraft: jak działa usypianie i jakie są limity",
      h1: "Jak działa darmowy serwer Minecraft",
      description:
        "Darmowy hosting Minecraft bez ukrytych haczyków: ile ma RAM-u, kiedy serwer usypia i jak się budzi, kiedy jest usuwany i kiedy warto przejść na plan płatny.",
      updated: "2026-11-29",
      intro:
        "Darmowy serwer Minecraft brzmi jak coś, co musi mieć haczyk. Serwery kosztują prąd i sprzęt, więc każdy darmowy hosting w jakiś sposób oszczędza. Uczciwie opisujemy, jak działa nasz darmowy plan: co dostajesz, kiedy serwer śpi, kiedy znika i kiedy lepiej wybrać plan płatny.",
      sections: [
        {
          heading: "Co dostajesz w darmowym planie",
          body: [
            `- ${free.ramGb} GB RAM i ${free.diskGb} GB miejsca na świat i pliki.`,
            `- Miejsce dla ${free.maxPlayers} graczy naraz.`,
            "- Javę albo Bedrock, crossplay, pluginy, własne mody na Fabricu, Forge i NeoForge oraz gotowe tryby: Skyblock, OneBlock i minigry.",
            "- Panel w przeglądarce i w telefonie: konsola, pliki, światy, ustawienia.",
            "- Ochronę przed atakami DDoS.",
            "Nie podajesz karty, a serwer zostaje, dopóki ktoś zagra na nim choć raz na 30 dni. Na jednym koncie możesz mieć jeden darmowy serwer.",
          ],
        },
        {
          heading: "Usypianie: dlaczego serwer śpi, gdy nikt nie gra",
          body: [
            "Serwer Minecraft zajmuje pamięć i procesor nawet wtedy, gdy na świecie nikogo nie ma. Gdyby wszystkie darmowe serwery działały całą dobę, maszyny szybko by się zapełniły. Dlatego darmowy serwer usypia mniej więcej dwie minuty po wyjściu ostatniego gracza.",
            "Świat jest wtedy zapisany i bezpieczny, a serwer po prostu nie działa. Uśpiony serwer nie liczy czasu w grze: zboże nie rośnie, a farmy nie pracują.",
          ],
        },
        {
          heading: "Budzenie: jak wejść na uśpiony serwer",
          body: [
            "- Java: wystarczy dołączyć do serwera. Pierwsza próba obudzi serwer, a po chwili możesz wejść normalnie. Zwykle trwa to kilkadziesiąt sekund.",
            "- Bedrock: pierwsza próba pokaże błąd połączenia, ale obudzi serwer. Po około minucie dołącz jeszcze raz.",
            "- Zawsze możesz też kliknąć Uruchom w panelu.",
            "Gdy wiele osób naraz budzi darmowe serwery, na start trzeba czasem chwilę poczekać, bo darmowych miejsc na maszynach jest ograniczona liczba.",
          ],
        },
        {
          heading: "Kiedy darmowy serwer jest usuwany",
          body: [
            "Darmowy serwer, na który nikt nie wszedł przez 30 dni, jest usuwany, żeby zwolnić miejsce dla aktywnych graczy. Kilka dni wcześniej wysyłamy maila z ostrzeżeniem. Wystarczy wtedy wejść na serwer i chwilę pograć, a licznik zaczyna się od nowa.",
            "Jeśli chcesz zachować świat na później, pobierz go w zakładce Światy. Darmowy plan nie ma kopii zapasowych, więc to Twoja jedyna kopia.",
          ],
        },
        {
          heading: "Kiedy warto przejść na plan płatny",
          body: [
            "- Gdy chcesz, żeby serwer działał całą dobę, np. dla farm albo graczy z różnych stref czasowych.",
            `- Gdy gracie w więcej niż ${free.maxPlayers} osób albo na dużej paczce modów.`,
            "- Gdy zależy Ci na codziennych kopiach zapasowych świata.",
            `Najmniejszy płatny plan, Starter, ma ${starter.ramGb} GB RAM i działa bez przerwy. Plan zmienisz w panelu w każdej chwili, a świat zostaje bez zmian.`,
          ],
        },
      ],
      faq: [
        {
          q: "Czy darmowy serwer ma limit czasu gry?",
          a: "Nie. Możesz grać ile chcesz. Serwer usypia tylko wtedy, gdy nikt na nim nie gra.",
        },
        {
          q: "Czy mogę mieć kilka darmowych serwerów?",
          a: "Nie, na jednym koncie jest jeden darmowy serwer. Kolejne serwery mogą być płatne.",
        },
        {
          q: "Czy świat zniknie, gdy serwer zaśnie?",
          a: "Nie. Przed uśpieniem serwer zapisuje świat, a po obudzeniu wczytuje go dokładnie w tym samym stanie.",
        },
      ],
    },
  ];
}
