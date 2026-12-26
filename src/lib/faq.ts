import { planById, plans } from "@/lib/plans";

// The Polish FAQ page (/faq): short answers grouped by topic, longer ones link to
// the guides. Answers use [text](/path) links like the guides. Plan numbers come
// from plans.ts so they stay right when a plan changes.

export type FaqGroup = { id: string; name: string; items: { q: string; a: string }[] };

export function faqGroups(): FaqGroup[] {
  const free = planById("FREE");
  const starter = planById("STARTER");
  const cheapest = plans.filter((p) => p.price.PLN > 0)[0];
  const priciest = plans[plans.length - 1];
  return [
    {
      id: "start",
      name: "Zakładanie serwera",
      items: [
        {
          q: "Ile trwa założenie serwera?",
          a: "Kilka minut. Zakładasz konto (e-mail albo Google), wybierasz grę, wersję i plan, a serwer uruchamia się sam. Krok po kroku pokazujemy to w poradniku [jak założyć serwer Minecraft](/poradniki/jak-zalozyc-serwer-minecraft).",
        },
        {
          q: "Czy potrzebuję mocnego komputera, żeby mieć serwer?",
          a: "Nie. Serwer działa na naszych maszynach w centrum danych, a Ty zarządzasz nim z przeglądarki albo telefonu. Twój komputer potrzebny jest tylko do grania.",
        },
        {
          q: "Jakie gry mogę hostować?",
          a: "Minecraft Java (z pluginami, modami i crossplay), Minecraft Bedrock i Terrarię. Opis każdej gry znajdziesz na stronie [Gry](/gry).",
        },
        {
          q: "Java czy Bedrock?",
          a: "Java, jeśli choć jedna osoba gra na komputerze w wersji Java albo chcecie pluginów i modów. Serwer Java bez modów ma crossplay, więc wejdą też gracze z telefonów i konsol. Bedrock wybierz, gdy wszyscy gracie na Bedrocku.",
        },
        {
          q: "Jaki adres będzie miał mój serwer?",
          a: "Nazwę wybierasz sam, a adres wygląda tak: nazwa.mchosting.pl. Zmienisz go później w Ustawieniach. Możesz też podpiąć własną domenę jako dodatek do planu płatnego.",
        },
        {
          q: "Czy mogę mieć kilka serwerów?",
          a: "Tak. Na jednym koncie możesz mieć jeden darmowy serwer i dowolnie wiele płatnych.",
        },
      ],
    },
    {
      id: "darmowy",
      name: "Darmowy plan",
      items: [
        {
          q: "Co jest w darmowym planie?",
          a: `${free.ramGb} GB RAM, ${free.diskGb} GB miejsca, do ${free.maxPlayers} graczy, pluginy, własne mody, crossplay i gotowe tryby gry. Bez karty, a serwer zostaje, dopóki ktoś zagra choć raz na 30 dni. Gdy brakuje wolnych miejsc, start chwilę czeka w kolejce. Szczegóły w poradniku [jak działa darmowy serwer](/poradniki/darmowy-serwer-minecraft-jak-dziala).`,
        },
        {
          q: "Dlaczego darmowy serwer się wyłącza?",
          a: "Darmowy serwer usypia około dwóch minut po wyjściu ostatniego gracza, żeby nie zajmować zasobów, gdy nikt nie gra. Świat jest zapisany. Serwer Java budzi się sam, gdy ktoś próbuje wejść.",
        },
        {
          q: "Czy darmowy serwer może zostać usunięty?",
          a: "Tak, jeśli nikt na nim nie grał przez 30 dni. Kilka dni wcześniej wyślemy maila z ostrzeżeniem, a wystarczy wejść na serwer, żeby licznik zaczął się od nowa.",
        },
        {
          q: "Czy darmowy serwer ma kopie zapasowe?",
          a: "Nie. Kopie zapasowe są w planach płatnych. Na darmowym planie pobieraj świat co jakiś czas w zakładce Światy.",
        },
      ],
    },
    {
      id: "platnosci",
      name: "Plany i płatności",
      items: [
        {
          q: "Ile kosztuje serwer?",
          a: `Płatne plany kosztują od ${cheapest.price.PLN} zł do ${priciest.price.PLN} zł za 30 dni, zależnie od ilości RAM-u. Ceny zawierają VAT. Pełny cennik jest na [stronie głównej](/#cennik).`,
        },
        {
          q: "Czym mogę zapłacić?",
          a: "BLIK-iem, kartą albo szybkim przelewem. Płacisz z góry za 7, 30, 60 lub 90 dni. Za 60 dni płacisz 5% mniej, a za 90 dni 10% mniej.",
        },
        {
          q: "Czy plan odnawia się sam?",
          a: "Nie, chyba że przy płatności kartą włączysz automatyczne odnawianie. Kilka dni przed końcem okresu przypomnimy Ci mailem.",
        },
        {
          q: "Co się stanie, gdy skończy się opłacony okres?",
          a: "Serwer zostanie zawieszony, ale świat zostanie zachowany. Wystarczy opłacić kolejny okres. Zawieszony płatny serwer jest usuwany po 21 dniach.",
        },
        {
          q: "Czy mogę zmienić plan na większy?",
          a: "Tak, w każdej chwili przyciskiem Ulepsz. Płacisz tylko różnicę za pozostałe dni, a świat zostaje bez zmian.",
        },
        {
          q: "Który plan wybrać?",
          a: `Do zwykłej gry kilku osób wystarczy darmowy plan. Dla serwera działającego całą dobę wybierz Starter (${starter.ramGb} GB). Na mody i większe ekipy przyda się więcej pamięci, co opisujemy w poradniku [ile RAM na serwer Minecraft](/poradniki/ile-ram-na-serwer-minecraft).`,
        },
      ],
    },
    {
      id: "gra",
      name: "Gra na serwerze",
      items: [
        {
          q: "Jak dołączyć do serwera?",
          a: "Na Javie: Tryb wieloosobowy → Dodaj serwer → adres. Na Bedrocku: Serwery → Dodaj serwer → adres i port. Wszystkie sposoby, także z konsol, opisujemy w poradniku [jak dołączyć do serwera Minecraft](/poradniki/jak-dolaczyc-do-serwera-minecraft).",
        },
        {
          q: "Czy gracze z telefonu wejdą na serwer Java?",
          a: "Tak, jeśli serwer ma włączony crossplay. Działa bez modów oraz na Fabricu i NeoForge od Minecrafta 26.3 (bez 26.4), o ile gracze nie muszą mieć tych modów u siebie. Zobacz [crossplay Java i Bedrock](/poradniki/crossplay-java-bedrock).",
        },
        {
          q: "Czy mogę wejść z Xboxa, PlayStation albo Switcha?",
          a: "Tak, przez listę znajomych dzięki dodatkowi Konsole. Konsole nie pozwalają wpisać adresu serwera, dlatego serwer loguje się jako osobne konto Xbox, które dodajesz do znajomych.",
        },
        {
          q: "Czy serwer może być non-premium?",
          a: "Tak, na każdym serwerze Java, także z modami. Koniecznie dodaj wtedy logowanie hasłem (AuthMe albo mod logowania). Więcej w poradniku [serwer Minecraft non-premium](/poradniki/serwer-minecraft-non-premium).",
        },
        {
          q: "Jak dać sobie operatora?",
          a: "Wejdź w Konsolę w panelu i wpisz op TwójNick (bez ukośnika). Inne przydatne komendy zebraliśmy w [ściądze komend admina](/poradniki/komendy-admina-minecraft).",
        },
        {
          q: "Czy mogę grać na Skyblocku albo w minigry?",
          a: "Tak, przy tworzeniu serwera wybierz Skyblock, OneBlock albo Minigry. Wszystkie działają w darmowym planie. Zobacz [Skyblock i OneBlock](/poradniki/serwer-skyblock-i-oneblock) oraz [minigry](/poradniki/minigry-na-serwerze-minecraft).",
        },
      ],
    },
    {
      id: "pliki",
      name: "Pluginy, mody i światy",
      items: [
        {
          q: "Jak dodać plugin?",
          a: "W zakładce Pluginy wyszukaj plugin i kliknij Dodaj. Własny plik .jar wgrasz do folderu plugins w Plikach. Polecane pluginy na start opisujemy w poradniku [pluginy na serwer Minecraft](/poradniki/pluginy-na-serwer-minecraft).",
        },
        {
          q: "Jak zrobić serwer z modami?",
          a: "Wybierz gotową paczkę modów albo serwer z własnymi modami na Fabricu, Forge lub NeoForge. Każdy gracz musi mieć te same mody. Zobacz [serwer Minecraft z modami](/poradniki/serwer-minecraft-z-modami).",
        },
        {
          q: "Czy mogę wgrać swój świat?",
          a: "Tak, w zakładce Światy jako ZIP (Java) albo .mcworld (Bedrock). Instrukcja: [jak wgrać świat na serwer](/poradniki/jak-wgrac-swiat-na-serwer-minecraft).",
        },
        {
          q: "Mam już serwer na innym hostingu. Jak go przenieść?",
          a: "Zabierzesz świat, ekwipunek graczy i ustawienia pluginów. Krok po kroku: [jak przenieść serwer z innego hostingu](/poradniki/przeniesienie-serwera-minecraft-na-inny-hosting).",
        },
        {
          q: "Czy mam dostęp do plików serwera?",
          a: "Tak. Menedżer plików w panelu pozwala przeglądać, edytować, wgrywać i pobierać pliki, także jako ZIP.",
        },
        {
          q: "Jak zmienić wersję Minecrafta?",
          a: "W Ustawieniach, w polu Wersja Minecrafta. Przed zmianą zrób kopię świata. Szczegóły: [jak zmienić wersję serwera](/poradniki/jak-zmienic-wersje-serwera-minecraft).",
        },
      ],
    },
    {
      id: "bezpieczenstwo",
      name: "Bezpieczeństwo i problemy",
      items: [
        {
          q: "Czy serwery mają ochronę przed DDoS?",
          a: "Tak, w każdym planie, także w darmowym. Centra danych Hetzner i netcup odfiltrowują typowe ataki na poziomie sieci, zanim dotrą do serwera.",
        },
        {
          q: "Gdzie stoją serwery?",
          a: "W centrach danych w Niemczech (Norymberga), blisko Polski. Gracze z Polski mają zwykle ping 20 do 50 ms.",
        },
        {
          q: "Jak często są robione kopie zapasowe?",
          a: "Codziennie, na planach płatnych. Zobacz [kopia zapasowa serwera Minecraft](/poradniki/kopia-zapasowa-serwera-minecraft).",
        },
        {
          q: "Ktoś zniszczył nasze budowle. Co robić?",
          a: "Przywróć kopię zapasową albo cofnij zmiany pluginem CoreProtect. Jak zapobiec temu na przyszłość, piszemy w poradniku [jak zabezpieczyć serwer](/poradniki/jak-zabezpieczyc-serwer-minecraft).",
        },
        {
          q: "Serwer laguje. Co sprawdzić?",
          a: "Najpierw ustal, czy laguje wszystkim (serwer), czy jednej osobie (jej internet albo komputer). Pełna lista przyczyn: [lagi na serwerze Minecraft](/poradniki/lagi-na-serwerze-minecraft).",
        },
        {
          q: "Serwer się nie uruchamia. Co robić?",
          a: "Sprawdź ostatnie błędy w konsoli i usuń ostatnio dodany plugin albo mod. Więcej w poradniku [serwer Minecraft nie działa](/poradniki/serwer-minecraft-nie-dziala). Jeśli nic nie pomoże, napisz do nas na czacie pomocy.",
        },
        {
          q: "Jak się z Wami skontaktować?",
          a: "Przez czat pomocy w panelu albo mailem. Dane kontaktowe są na stronie [Kontakt](/kontakt).",
        },
      ],
    },
  ];
}
