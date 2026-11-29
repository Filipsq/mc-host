import type { Guide, GuidePlans } from "./types";

// Lag and servers that don't start or can't be joined.
export function problemGuides({ free }: GuidePlans): Guide[] {
  return [
    {
      slug: "lagi-na-serwerze-minecraft",
      category: "problemy",
      title: "Lagi na serwerze Minecraft: przyczyny i jak je naprawić",
      h1: "Lagi na serwerze Minecraft: skąd się biorą i jak je usunąć",
      description:
        "Lagi w Minecraft to nie zawsze wina serwera. Jak odróżnić niski TPS od wysokiego pingu i niskiego FPS, co najczęściej obciąża serwer i jak to naprawić.",
      updated: "2026-11-29",
      intro:
        "„Laguje” może znaczyć trzy zupełnie różne rzeczy: serwer nie nadąża liczyć świata, internet gracza ma opóźnienia albo komputer gracza nie wyrabia z grafiką. Każdy z tych problemów naprawia się inaczej, więc najpierw trzeba ustalić, który z nich Was dotyczy.",
      sections: [
        {
          heading: "Trzy rodzaje lagów",
          body: [
            "- Niski TPS (lag serwera): serwer liczy świat 20 razy na sekundę. Gdy nie nadąża, moby poruszają się skokami, bloki wracają po zniszczeniu, a piec przetapia wolniej. Taki lag widzą wszyscy gracze naraz.",
            "- Wysoki ping (lag sieci): opóźnienie między komputerem gracza a serwerem. Gracz z wysokim pingiem widzi, że inni się teleportują, a ciosy trafiają z opóźnieniem. Inni gracze mogą grać płynnie.",
            "- Niski FPS (lag komputera): gra wyświetla mało klatek na sekundę i obraz się tnie. To problem tylko jednego gracza i jego komputera, serwer nie ma na to wpływu.",
            "Prosty test: jeśli wszystkim laguje naraz, winny jest serwer. Jeśli tylko jednej osobie, to jej internet albo komputer.",
          ],
        },
        {
          heading: "Jak sprawdzić TPS",
          body: [
            "Na serwerach Paper wpisz w konsoli tps. Wynik 20 oznacza, że wszystko jest w porządku, 18 do 19 to drobne spowolnienia, a poniżej 15 lag jest wyraźnie odczuwalny. Komenda mspt pokazuje, ile milisekund serwer potrzebuje na jedno przeliczenie świata: powyżej 50 ms serwer już nie nadąża.",
            "Panel pokazuje też zużycie procesora i pamięci na stronie Przegląd. Pamięć stale bliska limitu albo procesor ciągle na maksimum to znak, że serwer potrzebuje więcej zasobów albo mniej obciążenia.",
          ],
        },
        {
          heading: "Co najczęściej obciąża serwer",
          body: [
            "- Generowanie nowego terenu: gdy gracze biegają, latają elytrą albo pływają łodzią w nieznane rejony, serwer tworzy nowe chunki. To jedna z najcięższych operacji. Rozwiązanie: wcześniejsze wygenerowanie świata pluginem Chunky i granica świata (worldborder).",
            "- Za dużo mobów: farmy, w których stoją setki krów, kur albo osadników, potrafią zatrzymać serwer. Ogranicz liczbę zwierząt na farmach i usuń niepotrzebne moby.",
            "- Leżące przedmioty: tysiące przedmiotów na ziemi (np. z niezebranej farmy) są liczone co chwilę.",
            "- Czerwony kamień: duże zegary redstone i maszyny działające bez przerwy.",
            "- Ciężkie pluginy i mody: niektóre robią dużo pracy w każdym ticku.",
            "- Zbyt duży zasięg widzenia i symulacji: każdy dodatkowy chunk to więcej pracy.",
          ],
        },
        {
          heading: "Szybkie poprawki",
          body: [
            "1. Zmniejsz simulation-distance do 4 do 6 chunków. Gracze nadal widzą daleko (view-distance), ale serwer liczy mniej.",
            "1. Wygeneruj świat z góry pluginem Chunky i ustaw granicę świata, np. 5000 bloków od spawnu.",
            "1. Sprawdź farmy i zmniejsz liczbę zwierząt.",
            "1. Usuń nieużywane pluginy i mody.",
            "1. Jeśli wszystko jest w porządku, a lagi zostają przy większej liczbie graczy, serwer potrzebuje po prostu więcej pamięci i procesora. Sprawdź poradnik [ile RAM na serwer Minecraft](/poradniki/ile-ram-na-serwer-minecraft).",
          ],
        },
        {
          heading: "Gdy laguje tylko jednemu graczowi",
          body: [
            "- Wysoki ping: gracz powinien podłączyć komputer kablem zamiast Wi-Fi i wyłączyć pobieranie plików w tle. Nasze serwery stoją w Niemczech, więc gracze z Polski zwykle mają ping 20 do 50 ms.",
            "- Niski FPS: zmniejsz zasięg renderowania w ustawieniach grafiki, wyłącz shadery albo zainstaluj Sodium (Fabric), który mocno przyspiesza grę.",
          ],
        },
      ],
      faq: [
        {
          q: "Czy więcej RAM-u usunie lagi?",
          a: "Tylko wtedy, gdy serwerowi brakuje pamięci. Jeśli pamięci jest dość, lagi wynikają z procesora: za dużo mobów, generowanie terenu albo ciężki plugin.",
        },
        {
          q: "Jaki TPS jest dobry?",
          a: "20 to maksimum i oznacza płynną grę. Poniżej 18 zaczynają się zauważalne spowolnienia.",
        },
        {
          q: "Czy darmowy serwer bardziej laguje?",
          a: `Darmowy plan ma ${free.ramGb} GB RAM i jeden rdzeń procesora, więc przy kilku graczach działa płynnie, ale przy dużej liczbie graczy, ciężkich farmach albo modach szybciej osiąga limit niż plany płatne.`,
        },
      ],
    },
    {
      slug: "serwer-minecraft-nie-dziala",
      category: "problemy",
      title: "Serwer Minecraft nie działa: nie startuje albo nie da się wejść",
      h1: "Serwer Minecraft nie działa: co sprawdzić",
      description:
        "Serwer Minecraft się nie uruchamia, wyłącza się albo nie da się na niego wejść? Lista najczęstszych przyczyn: wersja, pluginy, mody, pamięć, świat i biała lista.",
      updated: "2026-11-29",
      intro:
        "Serwer nie chce wystartować, sam się wyłącza albo gra wyświetla błąd przy łączeniu. Brzmi groźnie, ale w większości przypadków przyczyna jest prosta i widać ją w konsoli. Przejdź po kolei przez poniższe punkty, zaczynając od tych, które pasują do Twojej sytuacji.",
      sections: [
        {
          heading: "Zacznij od konsoli",
          body: [
            "Konsola w panelu pokazuje wszystko, co serwer robi przy starcie. Przewiń do ostatnich czerwonych linii albo do słów ERROR, Exception lub Caused by. Zwykle tuż obok jest nazwa pluginu, moda albo pliku, który sprawia problem. Panel dodatkowo pokazuje ramkę z podpowiedzią, gdy rozpozna znany błąd.",
          ],
        },
        {
          heading: "Serwer nie startuje albo od razu się wyłącza",
          body: [
            "- Ostatnio dodany plugin albo mod: najczęstsza przyczyna. Usuń to, co dodałeś jako ostatnie, i uruchom serwer ponownie.",
            "- Plugin lub mod do innej wersji Minecrafta: sprawdź, czy wersja pluginu pasuje do wersji serwera.",
            "- Brakująca zależność: niektóre mody potrzebują innych modów (np. Fabric API, Architectury). Konsola wymienia brakujące mody z nazwy.",
            "- Mod tylko dla gracza: minimapy, shadery, mody do menu czy wyglądu (np. Iris, OptiFine) nie działają na serwerze i potrafią go wyłączyć. Usuń je z folderu mods na serwerze.",
            "- Za mało pamięci: komunikat OutOfMemoryError albo nagłe wyłączenie przy ładowaniu dużej paczki modów. Paczka potrzebuje większego planu.",
            "- Świat z nowszej wersji: świat zapisany na nowszej wersji nie wczyta się na starszej. Ustaw z powrotem nowszą wersję albo zacznij nowy świat.",
          ],
        },
        {
          heading: "Serwer startuje bardzo długo",
          body: [
            "Pierwsze uruchomienie z dużą paczką modów albo wieloma pluginami może trwać kilka minut, bo serwer pobiera pliki i generuje świat. Nie klikaj wtedy Uruchom drugi raz, bo start zacznie się od początku. Kolejne uruchomienia są dużo szybsze.",
          ],
        },
        {
          heading: "Serwer działa, ale nie da się wejść",
          body: [
            "- Outdated client lub Outdated server: inna wersja gry u gracza i na serwerze.",
            "- Not whitelisted: włączona biała lista, a gracza na niej nie ma.",
            "- Failed to verify username: serwer premium, a gracz używa launchera bez konta Microsoft.",
            "- Lista brakujących modów: gracz nie ma tej samej paczki modów co serwer.",
            "- Timed out na Bedrocku: zły port albo serwer jeszcze się budzi. Sprawdź port w panelu i spróbuj za minutę.",
            "- You are banned: gracz ma bana. Zdejmiesz go komendą pardon Nick.",
          ],
        },
        {
          heading: "Gdy nic nie pomaga",
          body: [
            "Jeśli serwer nadal nie działa, skopiuj ostatnie linie z konsoli i napisz do nas przez czat pomocy w panelu. W konsoli jest też przycisk, który od razu wysyła jej treść do admina. Im więcej szczegółów (co zmieniłeś przed awarią, jaki błąd widzi gracz), tym szybciej znajdziemy przyczynę.",
          ],
        },
      ],
      faq: [
        {
          q: "Dlaczego mój serwer jest online, ale nikt na nim nie gra?",
          a: "Jeśli serwer ciągle się restartuje z powodu błędu, może wyglądać na włączony. Sprawdź konsolę: powtarzający się start i błąd oznacza, że coś blokuje uruchomienie.",
        },
        {
          q: "Co oznacza Connection refused?",
          a: "Serwer jest wyłączony albo jeszcze się nie uruchomił. Sprawdź jego stan w panelu i poczekaj, aż konsola pokaże Done.",
        },
        {
          q: "Czy usunięcie pluginu usunie jego dane?",
          a: "Usunięcie pluginu w panelu usuwa jego plik .jar, a folder z ustawieniami zwykle zostaje w Plikach. Po ponownym dodaniu plugin odczyta stare ustawienia.",
        },
      ],
    },
  ];
}
