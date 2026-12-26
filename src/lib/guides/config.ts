import type { Guide, GuidePlans } from "./types";

// Plugins, worlds, commands, settings, versions and resource packs.
export function configGuides({ free, starter }: GuidePlans): Guide[] {
  return [
    {
      slug: "pluginy-na-serwer-minecraft",
      category: "konfiguracja",
      title: "Pluginy na serwer Minecraft: jak dodać i które wybrać na start",
      h1: "Pluginy na serwer Minecraft: jak je dodać i które warto mieć",
      description:
        "Czym są pluginy Minecraft, czym różnią się od modów i jak je zainstalować. Lista sprawdzonych pluginów na survival: EssentialsX, LuckPerms, CoreProtect i inne.",
      updated: "2026-11-29",
      intro:
        "Pluginy zmieniają zasady gry na serwerze bez instalowania czegokolwiek u graczy. Dzięki nim dodasz domki i teleporty, ochronę działek, ekonomię, rangi albo całe minigry, a gracze wejdą na serwer zwykłym Minecraftem. Wyjaśniamy, jak działają pluginy, jak je dodać i od których zacząć.",
      sections: [
        {
          heading: "Plugin a mod: czym się różnią",
          body: [
            "- Plugin działa tylko na serwerze. Gracze nie muszą nic instalować, a na serwer mogą wejść też gracze z Bedrocka przez crossplay. Pluginy działają na silnikach Paper, Spigot i Purpur.",
            "- Mod zmienia samą grę: dodaje nowe bloki, moby i wymiary. Mody muszą być zainstalowane zarówno na serwerze, jak i u każdego gracza. Działają na silnikach Fabric, Forge i NeoForge.",
            "Na jednym serwerze wybierasz jedno albo drugie. Zwykły serwer na naszym hostingu działa na silniku Paper, więc pluginy możesz dodawać od razu.",
          ],
        },
        {
          heading: "Jak dodać plugin w panelu",
          body: [
            "1. Wejdź w panelu na stronę serwera i otwórz zakładkę Pluginy.",
            "1. Wpisz nazwę pluginu w wyszukiwarkę albo wybierz kategorię, np. Administracja lub Ekonomia.",
            "1. Kliknij Dodaj przy wybranym pluginie. Panel sam dobierze wersję pasującą do wersji Twojego serwera i doda pluginy, których ten plugin potrzebuje.",
            "1. Zrestartuj serwer, żeby plugin się włączył.",
            "![Wyszukiwarka pluginów w panelu](/pomoc/pluginy.png)",
            "Masz plugin w pliku .jar, np. kupiony albo pobrany ze strony autora? Wejdź w Pliki, otwórz folder plugins, kliknij Wgraj pliki i zrestartuj serwer.",
            "![Folder plugins w menedżerze plików](/pomoc/folder-plugins.png)",
          ],
        },
        {
          heading: "Pluginy, od których warto zacząć",
          body: [
            "- EssentialsX: podstawowe komendy, takie jak /home, /spawn, /tpa, /warp, /msg oraz zestawy startowe. Prawie każdy serwer survival go używa.",
            "- LuckPerms: rangi i uprawnienia. Pozwala ustalić, kto może używać jakich komend, bez dawania wszystkim operatora.",
            "- CoreProtect: zapisuje, kto postawił i zniszczył każdy blok. Po griefie cofniesz zniszczenia jedną komendą.",
            "- GriefPrevention albo WorldGuard: ochrona działek i terenów. GriefPrevention jest prostszy dla graczy (złota łopata), WorldGuard daje więcej kontroli adminowi.",
            "- WorldEdit: szybkie budowanie i kopiowanie dużych fragmentów świata.",
            "- Vault: łącznik, którego potrzebują pluginy ekonomii i sklepów.",
            "- Chunky: wcześniejsze wygenerowanie świata, żeby nie lagował przy eksploracji.",
            "- BlueMap: mapa świata 3D w przeglądarce.",
            "- AuthMe Reloaded: logowanie hasłem na serwerach non-premium.",
          ],
        },
        {
          heading: "Jak nie zepsuć serwera pluginami",
          body: [
            "- Dodawaj pluginy po jednym i po każdym sprawdzaj, czy serwer startuje. Gdy coś przestanie działać, od razu wiesz, który plugin jest winny.",
            "- Sprawdzaj wersję: plugin napisany dla starszej wersji Minecrafta może się nie włączyć albo wywoływać błędy. Panel ostrzega, gdy plugin nie pasuje do wersji serwera.",
            "- Nie instaluj dwóch pluginów od tego samego, np. dwóch systemów domków albo dwóch ochron działek. Gryzą się ze sobą komendami.",
            "- Pobieraj pluginy tylko z zaufanych miejsc: Modrinth, Hangar, SpigotMC albo strona autora. Pluginy z przypadkowych stron mogą zawierać złośliwy kod.",
            "- Przed dużymi zmianami zrób kopię zapasową.",
          ],
        },
      ],
      faq: [
        {
          q: "Czy gracze muszą instalować pluginy u siebie?",
          a: "Nie. Pluginy działają tylko po stronie serwera, gracze wchodzą zwykłym Minecraftem.",
        },
        {
          q: "Czy pluginy działają na darmowym serwerze?",
          a: `Tak. Na darmowym planie z ${free.ramGb} GB RAM spokojnie zmieści się kilkanaście lekkich pluginów.`,
        },
        {
          q: "Czy mogę mieć pluginy i mody naraz?",
          a: "Na zwykłym serwerze nie: Paper obsługuje pluginy, a Fabric, Forge i NeoForge obsługują mody. Istnieją silniki hybrydowe, ale często są niestabilne, dlatego ich nie polecamy.",
        },
      ],
    },
    {
      slug: "jak-wgrac-swiat-na-serwer-minecraft",
      category: "konfiguracja",
      title: "Jak wgrać swój świat na serwer Minecraft (Java i Bedrock)",
      h1: "Jak wgrać swój świat na serwer Minecraft",
      description:
        "Przenieś świat z gry jednoosobowej na serwer Minecraft: gdzie znaleźć folder świata, jak go spakować do ZIP-a i wgrać, a także jak pobrać świat z serwera.",
      updated: "2026-11-29",
      intro:
        "Budowaliście coś razem w trybie jednoosobowym albo na świecie otwartym w sieci LAN i chcecie grać dalej na serwerze? Świat da się przenieść w całości, razem z budowlami, skrzyniami i ekwipunkiem. Pokazujemy, gdzie Minecraft trzyma światy, jak je przygotować i wgrać na serwer.",
      sections: [
        {
          heading: "Gdzie Minecraft trzyma światy",
          body: [
            "- Java na Windows: wciśnij Win+R, wpisz %appdata%\\.minecraft\\saves i wciśnij Enter. Każdy folder to osobny świat.",
            "- Java na macOS: ~/Library/Application Support/minecraft/saves.",
            "- Jeśli używasz innego launchera (Prism, CurseForge, Modrinth App), światy są w folderze danej instancji, w podfolderze saves.",
            "- Bedrock: w grze kliknij ołówek przy świecie, przewiń na dół i wybierz Eksportuj świat. Dostaniesz plik .mcworld.",
          ],
        },
        {
          heading: "Jak przygotować świat z Javy",
          body: [
            "1. Zamknij Minecraft, żeby świat był w pełni zapisany.",
            "1. Kliknij prawym przyciskiem folder świata i wybierz Kompresuj do pliku ZIP (na Windows: Wyślij do → Folder skompresowany).",
            "1. Sprawdź, czy w środku ZIP-a jest plik level.dat. Może leżeć od razu w ZIP-ie albo w jednym folderze w środku, oba układy są w porządku.",
          ],
        },
        {
          heading: "Jak wgrać świat w panelu",
          body: [
            "1. Otwórz stronę serwera i zakładkę Światy.",
            "1. W sekcji Wgraj świat wybierz plik ZIP (albo .mcworld na Bedrocku).",
            "1. Po wgraniu wybierz ten świat jako aktywny. Serwer uruchomi się na nim ponownie.",
            "![Wgrywanie świata w zakładce Światy](/pomoc/swiaty.png)",
            "Poprzedni świat nie znika: zostaje na liście w zakładce Światy i możesz do niego wrócić.",
          ],
        },
        {
          heading: "Wersja gry ma znaczenie",
          body: [
            "Świat otworzysz na tej samej albo nowszej wersji Minecrafta, ale nie na starszej. Jeśli grałeś na 1.21.11, ustaw na serwerze 1.21.11 albo nowszą wersję. Przy przejściu na nowszą wersję gra zaktualizuje świat sama, ale tej zmiany nie da się cofnąć, więc najpierw zrób kopię.",
            "Światy zapisane w wersjach 26.x (nowa numeracja Minecrafta od 2026 roku) mają inny układ plików i nie otworzą się już na wersjach 1.x.",
          ],
        },
        {
          heading: "Świat z modami",
          body: [
            "Świat z modami wgraj na serwer, który ma te same mody w tych samych wersjach. Jeśli na serwerze zabraknie moda, bloki i przedmioty z tego moda znikną ze świata przy pierwszym uruchomieniu.",
          ],
        },
        {
          heading: "Jak pobrać świat z serwera",
          body: [
            "W zakładce Światy możesz też pobrać świat z serwera. Na Javie dostaniesz ZIP gotowy do wrzucenia do folderu saves, a na Bedrocku plik .mcworld, który otworzysz dwuklikiem. To dobry sposób, żeby zachować świat na pamiątkę albo zrobić własną kopię.",
          ],
        },
      ],
      faq: [
        {
          q: "Czy mogę wgrać świat z Bedrocka na serwer Java?",
          a: "Nie bezpośrednio, bo zapis świata w obu wersjach jest inny. Istnieją zewnętrzne programy do konwersji, ale nie zawsze przenoszą wszystko poprawnie.",
        },
        {
          q: "Czy po wgraniu świata zachowam swój ekwipunek?",
          a: "Ekwipunek z gry jednoosobowej jest zapisany jako ekwipunek „gracza lokalnego”. Na serwerze każdy gracz ma ekwipunek przypisany do konta, więc może zacząć z pustym. Najprościej przed przeniesieniem schować przedmioty do skrzyni.",
        },
        {
          q: "Ile może ważyć świat?",
          a: `Tyle, ile miejsca ma Twój plan. Darmowy plan ma ${free.diskGb} GB na świat i pliki serwera.`,
        },
      ],
    },
    {
      slug: "przeniesienie-serwera-minecraft-na-inny-hosting",
      category: "konfiguracja",
      title: "Jak przenieść serwer Minecraft z innego hostingu (świat, pluginy, gracze)",
      h1: "Jak przenieść serwer Minecraft z innego hostingu",
      description:
        "Przeprowadzka serwera Minecraft krok po kroku: co pobrać ze starego hostingu, jak wgrać świat z Netherem i Endem, pluginy, listę operatorów i co powiedzieć graczom.",
      updated: "2026-12-26",
      intro:
        "Zmieniasz hosting i nie chcesz zaczynać od zera? Świat, ekwipunek graczy, ustawienia pluginów i uprawnienia da się zabrać ze sobą. Najwięcej czasu zajmuje pobranie i wgranie świata. Nie usuwaj starego serwera, dopóki nie sprawdzisz, że nowy działa.",
      sections: [
        {
          heading: "Co zabrać ze starego serwera",
          body: [
            "Zanim zaczniesz, wyłącz stary serwer. Wtedy świat jest w pełni zapisany i nikt nie zbuduje niczego, co potem zniknie.",
            "- Świat: folder world. Na Paperze i Spigocie są też foldery world_nether i world_the_end.",
            "- Ustawienia pluginów: folder plugins. Z modami: foldery mods i config.",
            "- Listy graczy: pliki ops.json i banned-players.json oraz spis nicków z whitelisty.",
            "- Wersja gry i silnik (Paper, Fabric, Forge): zapisz je, bo nowy serwer powinien mieć takie same.",
            "Pliki pobierzesz w panelu starego hostingu (menedżer plików albo gotowe pobieranie świata) lub programem do FTP, np. FileZilla, jeśli hosting go daje.",
          ],
        },
        {
          heading: "Krok 1: załóż nowy serwer w tej samej wersji",
          body: [
            "1. Załóż serwer i wybierz ten sam silnik oraz tę samą wersję Minecrafta. Świata z nowszej wersji nie da się otworzyć na starszej.",
            "1. Poczekaj, aż pierwszy raz się uruchomi, a potem go wyłącz.",
            "Jeśli chcesz przy okazji zmienić wersję na nowszą, zrób to dopiero po przeprowadzce, gdy wszystko działa. Opisujemy to w poradniku [jak zmienić wersję serwera](/poradniki/jak-zmienic-wersje-serwera-minecraft).",
          ],
        },
        {
          heading: "Krok 2: wgraj świat razem z Netherem i Endem",
          body: [
            "1. Na komputerze włóż foldery world, world_nether i world_the_end obok siebie, zaznacz wszystkie i spakuj do jednego ZIP-a.",
            "1. W panelu nowego serwera otwórz zakładkę Światy i wgraj ten plik w sekcji Wgraj świat.",
            "1. Wybierz wgrany świat jako aktywny.",
            "![Wgrywanie świata w zakładce Światy](/pomoc/swiaty.png)",
            "Panel sam rozpozna Nether i End. Jeśli masz tylko folder world (serwer z modami albo świat z gry jednoosobowej), spakuj sam ten folder. Ekwipunek i pozycje graczy są zapisane w środku świata, więc przeniosą się razem z nim.",
            "ZIP może mieć do 1 GB. Gdy Twój jest większy, napisz do nas na czacie pomocy.",
          ],
        },
        {
          heading: "Krok 3: pluginy i mody",
          body: [
            "1. Zainstaluj te same pluginy w zakładce Pluginy (albo mody w zakładce Mody). Dostaniesz wersje pasujące do serwera.",
            "1. Uruchom serwer raz, żeby pluginy utworzyły swoje foldery, i go wyłącz.",
            "1. W zakładce Pliki otwórz folder plugins i wgraj foldery z ustawieniami ze starego serwera, np. Essentials albo LuckPerms.",
            "Pluginu, którego nie ma na liście, wgrasz jako plik .jar. Jeśli stary serwer trzymał dane pluginów w bazie MySQL, poszukaj w pluginie opcji eksportu do pliku: same foldery ich wtedy nie zawierają.",
          ],
        },
        {
          heading: "Krok 4: operatorzy, whitelist i bany",
          body: [
            "Gdy serwer jest wyłączony, wgraj ops.json i banned-players.json w zakładce Pliki do głównego folderu serwera.",
            "Whitelistę wpisz w Ustawieniach serwera. Panel sam pilnuje pliku whitelist.json, więc wgrany ręcznie zostałby nadpisany.",
            "Zostaw ten sam tryb kont co wcześniej: premium albo non-premium. Od niego zależy numer gracza (UUID), pod którym zapisany jest ekwipunek. Po zmianie trybu gracze wejdą z pustym plecakiem, choć ich rzeczy dalej są w plikach świata.",
          ],
        },
        {
          heading: "Krok 5: sprawdź i daj znać graczom",
          body: [
            "1. Wejdź na nowy serwer i sprawdź spawn, kilka baz, Nether oraz najważniejsze komendy.",
            "1. Wyślij ekipie nowy adres. W Przeglądzie serwera zrobi to przycisk Wyślij znajomym.",
            "1. Masz własną domenę? Ustaw jej rekord na nowy serwer, a gracze dalej będą wchodzić pod starym adresem. Zmiana może dotrzeć do wszystkich dopiero po kilku godzinach.",
            "1. Stary serwer usuń po kilku dniach, gdy nikt niczego nie zgłasza. Kopię świata zachowaj na komputerze.",
          ],
        },
      ],
      faq: [
        {
          q: "Czy gracze stracą ekwipunek?",
          a: "Nie, jeśli przeniesiesz cały folder świata i zostawisz ten sam tryb kont (premium albo non-premium). Ekwipunek, poziomy i skrzynia Endera są zapisane w świecie.",
        },
        {
          q: "Mój świat waży kilka gigabajtów. Zmieści się?",
          a: `Darmowy plan ma ${free.diskGb} GB na wszystkie pliki serwera, a plan Starter ${starter.diskGb} GB. Duży świat możesz też odchudzić w panelu: Światy, potem Przytnij świat usuwa odległe tereny, na których nikt nie buduje.`,
        },
        {
          q: "Nie dam rady sam. Pomożecie?",
          a: "Tak. Załóż serwer i napisz na czacie pomocy, skąd się przenosisz. Nie wysyłaj nam hasła do starego hostingu, wystarczy pobrany świat.",
        },
      ],
    },
    {
      slug: "komendy-admina-minecraft",
      category: "konfiguracja",
      title: "Komendy admina Minecraft: op, gamemode, whitelist, gamerule",
      h1: "Najważniejsze komendy admina na serwerze Minecraft",
      description:
        "Ściąga komend dla właściciela serwera Minecraft: jak dać operatora, zmienić tryb gry, ustawić białą listę, banować graczy i zmieniać reguły gry (gamerule).",
      updated: "2026-11-29",
      intro:
        "Właściciel serwera zarządza nim głównie komendami. Część wpisuje się w czacie gry (z ukośnikiem), a część w konsoli serwera w panelu (bez ukośnika). Zebraliśmy najważniejsze komendy w jednym miejscu, z krótkim opisem, kiedy się przydają.",
      sections: [
        {
          heading: "Konsola czy czat gry?",
          body: [
            "W konsoli serwera wpisujesz komendy bez ukośnika, np. op Steve. Konsola ma wszystkie uprawnienia, więc to od niej zaczynasz, zanim nadasz komukolwiek operatora. W grze te same komendy wpisujesz z ukośnikiem, np. /gamemode creative, ale tylko jeśli masz uprawnienia.",
            "![Konsola serwera w panelu](/pomoc/konsola.png)",
          ],
        },
        {
          heading: "Operator i uprawnienia",
          body: [
            "- op Nick: daje graczowi pełne uprawnienia administratora.",
            "- deop Nick: zabiera uprawnienia.",
            "Operator może wszystko, łącznie z niszczeniem świata komendami. Dawaj go tylko osobom, którym naprawdę ufasz. Do rang dla moderatorów lepiej użyć pluginu LuckPerms.",
          ],
        },
        {
          heading: "Tryb gry i trudność",
          body: [
            "- gamemode survival Nick, gamemode creative Nick, gamemode adventure Nick, gamemode spectator Nick: zmienia tryb gry wybranego gracza.",
            "- defaultgamemode survival: tryb, w którym zaczynają nowi gracze.",
            "- difficulty peaceful, easy, normal albo hard: poziom trudności świata.",
          ],
        },
        {
          heading: "Biała lista, wyrzucanie i bany",
          body: [
            "- whitelist on i whitelist off: włącza i wyłącza białą listę.",
            "- whitelist add Nick i whitelist remove Nick: dopisuje i usuwa gracza.",
            "- kick Nick powód: wyrzuca gracza z serwera (może wrócić).",
            "- ban Nick powód: banuje gracza na stałe, pardon Nick zdejmuje bana.",
            "- ban-ip adres: banuje adres IP. Używaj ostrożnie, bo wielu graczy może mieć wspólne IP, np. z jednej szkoły.",
            "- list: pokazuje, kto jest teraz online.",
          ],
        },
        {
          heading: "Czas, pogoda i teleport",
          body: [
            "- time set day albo time set night: ustawia porę dnia.",
            "- weather clear, weather rain, weather thunder: zmienia pogodę.",
            "- tp Nick1 Nick2: przenosi gracza do innego gracza. tp Nick x y z przenosi na współrzędne.",
            "- setworldspawn: ustawia punkt odrodzenia świata w miejscu, w którym stoisz.",
            "- give Nick minecraft:diamond 5: daje graczowi przedmioty.",
          ],
        },
        {
          heading: "Reguły gry (gamerule)",
          body: [
            "Reguły gry zmieniają zasady świata. Wpisujesz je jako gamerule nazwa wartość. Najczęściej używane:",
            "- keepInventory true: gracze nie tracą przedmiotów po śmierci.",
            "- doDaylightCycle false: zatrzymuje dzień i noc.",
            "- doMobSpawning false: wyłącza pojawianie się mobów.",
            "- mobGriefing false: creepery nie niszczą bloków, a endermani ich nie zabierają.",
            "- playersSleepingPercentage 1: wystarczy, że śpi jedna osoba, żeby przespać noc.",
            "- doInsomnia false: wyłącza fantomy.",
            "Od wersji 1.21.11 Minecraft zmienił nazwy reguł na zapis z podkreśleniami, np. keep_inventory zamiast keepInventory. Gra podpowiada nazwy po wciśnięciu Tab, więc najłatwiej zacząć pisać i skorzystać z podpowiedzi.",
          ],
        },
        {
          heading: "Zapisywanie i wyłączanie",
          body: [
            "- save-all: natychmiast zapisuje świat na dysk.",
            "- stop: zapisuje świat i wyłącza serwer. W panelu lepiej użyć przycisku Zatrzymaj, który robi to samo.",
          ],
        },
      ],
      faq: [
        {
          q: "Jak dać sobie operatora na własnym serwerze?",
          a: "Wejdź w panelu do Konsoli i wpisz op TwójNick (bez ukośnika). Od tej chwili możesz używać komend w grze.",
        },
        {
          q: "Dlaczego komenda nie działa w konsoli?",
          a: "Najczęściej przez ukośnik na początku albo literówkę w nicku. Komendy z pluginów, np. /home, działają tylko w grze, bo potrzebują gracza.",
        },
        {
          q: "Jak włączyć keepInventory?",
          a: "Wpisz w konsoli gamerule keepInventory true, a na wersjach 1.21.11 i nowszych gamerule keep_inventory true.",
        },
      ],
    },
    {
      slug: "ustawienia-serwera-minecraft",
      category: "konfiguracja",
      title: "Ustawienia serwera Minecraft: server.properties wyjaśnione",
      h1: "Ustawienia serwera Minecraft: co oznacza każda opcja",
      description:
        "Opis najważniejszych ustawień serwera Minecraft z pliku server.properties: tryb gry, trudność, PvP, sloty, MOTD, zasięg widzenia, ochrona spawnu i online-mode.",
      updated: "2026-11-29",
      intro:
        "Większość zachowania serwera Minecraft ustawia się w pliku server.properties. Plik ma kilkadziesiąt opcji o mało przyjaznych nazwach, więc wyjaśniamy po ludzku te, które naprawdę mają znaczenie. W naszym panelu najważniejsze z nich zmienisz w zakładce Ustawienia, bez ręcznej edycji pliku.",
      sections: [
        {
          heading: "Rozgrywka",
          body: [
            "- gamemode: tryb gry nowych graczy (survival, creative, adventure, spectator).",
            "- difficulty: poziom trudności (peaceful, easy, normal, hard). Na peaceful nie pojawiają się wrogie moby, a głód nie zabiera życia.",
            "- hardcore: jedno życie. Po śmierci gracz zostaje widzem.",
            "- pvp: czy gracze mogą się nawzajem ranić.",
            "- allow-flight: pozwala latać w trybie survival. Włącz, jeśli używasz modów albo pluginów z lataniem, bo inaczej serwer wyrzuca graczy za „latanie”.",
            "Od wersji 1.21.9 Minecraft przeniósł część tych opcji (PvP, Nether, potwory, bloki poleceń) do reguł gry, które zapisują się w świecie. Panel ustawia je za Ciebie przy każdym uruchomieniu.",
          ],
        },
        {
          heading: "Gracze i wygląd na liście serwerów",
          body: [
            "- max-players: ilu graczy może być naraz (w ramach limitu planu).",
            "- motd: opis widoczny pod nazwą serwera na liście. Obsługuje kolory: w panelu użyjesz kodów z &, np. &a dla zielonego i &l dla pogrubienia.",
            "- white-list i enforce-whitelist: biała lista. Gdy jest włączona, wchodzą tylko dopisani gracze.",
            "- online-mode: tryb premium. Gdy jest włączony, serwer sprawdza w Mojangu, czy gracz ma kupioną grę. Wyłączenie go to tryb non-premium.",
          ],
        },
        {
          heading: "Świat",
          body: [
            "- level-seed: ziarno świata. To samo ziarno daje ten sam teren.",
            "- level-type: rodzaj świata, np. normalny, płaski (flat), z dużymi biomami albo wzmocniony (amplified).",
            "- generate-structures: czy powstają wioski, świątynie i inne budowle.",
            "- spawn-protection: promień w blokach wokół spawnu, w którym zwykli gracze nie mogą niszczyć bloków. 0 wyłącza ochronę.",
            "- allow-nether: czy działa portal do Netheru.",
          ],
        },
        {
          heading: "Wydajność",
          body: [
            "- view-distance: ile chunków (kawałków 16 na 16 bloków) serwer wysyła graczom. Każdy dodatkowy chunk to więcej pracy dla serwera. 8 do 10 to dobry kompromis.",
            "- simulation-distance: w jakiej odległości od gracza świat „żyje”: rosną rośliny, działają farmy i poruszają się moby. Zmniejszenie tej wartości mocno odciąża serwer.",
            "- max-tick-time: po ilu milisekundach zawieszony serwer sam się wyłączy. -1 wyłącza tę kontrolę.",
            "Więcej o wydajności przeczytasz w poradniku [lagi na serwerze Minecraft](/poradniki/lagi-na-serwerze-minecraft).",
          ],
        },
        {
          heading: "Jak zmienić ustawienie, którego nie ma w panelu",
          body: [
            "Otwórz zakładkę Pliki, kliknij server.properties, zmień wartość i zapisz. Zmiany w tym pliku działają po restarcie serwera. Ustawienia, które są w panelu, zmieniaj w panelu, bo przy zapisie nadpisuje on te opcje w pliku.",
          ],
        },
      ],
      faq: [
        {
          q: "Jaki zasięg widzenia ustawić na serwerze?",
          a: "Na większości serwerów 8 do 10 chunków. Przy wielu graczach albo modach warto zejść niżej i zmniejszyć też simulation-distance.",
        },
        {
          q: "Dlaczego gracze nie mogą niszczyć bloków przy spawnie?",
          a: "To działa ochrona spawnu (spawn-protection). Ustaw ją na 0 albo daj graczom operatora.",
        },
        {
          q: "Gdzie zmienić opis serwera na liście?",
          a: "W Ustawieniach serwera, w polu MOTD. Kolory dodasz kodami z &, np. &6 dla złotego.",
        },
      ],
    },
    {
      slug: "jak-zmienic-wersje-serwera-minecraft",
      category: "konfiguracja",
      title: "Jak zmienić wersję serwera Minecraft (i nie zepsuć świata)",
      h1: "Jak zmienić wersję serwera Minecraft",
      description:
        "Zmiana wersji serwera Minecraft krok po kroku: aktualizacja do nowej wersji, powrót do starszej, błąd Outdated server i co dzieje się ze światem i pluginami.",
      updated: "2026-11-29",
      intro:
        "Nowa aktualizacja Minecrafta kusi nowymi blokami i mobami, ale ulubiony plugin albo mod może jeszcze jej nie obsługiwać. Wyjaśniamy, kiedy zmieniać wersję serwera, jak zrobić to bezpiecznie i dlaczego cofnięcie świata do starszej wersji jest ryzykowne.",
      sections: [
        {
          heading: "Jak czytać numery wersji",
          body: [
            "Do 2025 roku Minecraft miał numery 1.x, np. 1.20.1 albo 1.21.11. Od 2026 roku Mojang numeruje wersje według roku, np. 26.1 to pierwsza duża aktualizacja w 2026 roku. Wersja serwera i gracza musi się zgadzać, inaczej gra pokaże Outdated client albo Outdated server.",
          ],
        },
        {
          heading: "Jak zmienić wersję w panelu",
          body: [
            "1. Zrób kopię zapasową albo pobierz świat w zakładce Światy.",
            "1. Otwórz Ustawienia i wybierz wersję w polu Wersja Minecrafta. Najnowsza oznacza, że serwer sam przejdzie na nową wersję po jej wydaniu.",
            "1. Zapisz. Serwer uruchomi się ponownie na nowej wersji.",
            "![Wybór wersji w ustawieniach serwera](/pomoc/wersja.png)",
            "Przez 7 dni możesz cofnąć zmianę przyciskiem Cofnij zmianę, jeśli coś pójdzie nie tak.",
          ],
        },
        {
          heading: "Aktualizacja do nowszej wersji",
          body: [
            "Przejście na nowszą wersję jest zwykle bezpieczne: gra sama zaktualizuje świat. Nowe biomy i struktury pojawią się jednak tylko w chunkach, których nikt jeszcze nie odwiedził, więc żeby je znaleźć, trzeba odejść dalej od miejsc, w których już byliście.",
            "Przed aktualizacją sprawdź pluginy i mody. Panel podpowiada, który plugin nie ma wersji dla wybranej wersji Minecrafta. Takie pluginy serwer pominie przy starcie.",
          ],
        },
        {
          heading: "Powrót do starszej wersji",
          body: [
            "Cofnięcie świata do starszej wersji Minecraft nie jest oficjalnie wspierane. Bloki i przedmioty z nowej wersji mogą zniknąć, a świat może się w ogóle nie wczytać. Światy zapisane na wersjach 26.x mają nowy układ plików i nie otworzą się na 1.x, dlatego panel nie pozwoli na taką zmianę.",
            "Jeśli musisz wrócić do starszej wersji, najbezpieczniej przywrócić kopię zapasową sprzed aktualizacji albo zacząć nowy świat w zakładce Światy, wybierając przy nim wersję.",
          ],
        },
        {
          heading: "Wersja a mody",
          body: [
            "Na serwerze z modami wersja Minecrafta zależy od modów. Większość dużych modów i paczek ma wersje tylko dla wybranych wydań, np. 1.20.1 albo 1.21.1. Przy paczce modów wersję ustawia sama paczka, a gracze muszą mieć dokładnie tę samą wersję paczki.",
          ],
        },
      ],
      faq: [
        {
          q: "Co oznacza Outdated server?",
          a: "Twoja gra ma nowszą wersję niż serwer. Wybierz w launcherze wersję serwera albo zaktualizuj serwer w Ustawieniach.",
        },
        {
          q: "Czy zmiana wersji usunie świat?",
          a: "Nie. Przy aktualizacji świat zostaje i jest automatycznie uaktualniany. Ryzykowne jest tylko cofanie do starszej wersji.",
        },
        {
          q: "Na jakiej wersji grać z pluginami?",
          a: "Na tej, którą obsługują wszystkie Twoje pluginy. Najpopularniejsze pluginy szybko dostają wsparcie dla nowych wersji, ale mniejsze bywają opóźnione o kilka tygodni.",
        },
      ],
    },
    {
      slug: "paczka-tekstur-na-serwerze-minecraft",
      category: "konfiguracja",
      title: "Paczka tekstur na serwerze Minecraft: jak ją ustawić",
      h1: "Jak ustawić paczkę tekstur (resource pack) na serwerze",
      description:
        "Jak ustawić paczkę zasobów na serwerze Minecraft, żeby pobierała się graczom przy wejściu: link do pobrania, wymuszanie paczki, rozmiar i najczęstsze błędy.",
      updated: "2026-11-29",
      intro:
        "Serwer Minecraft może sam wysłać graczom paczkę tekstur, dźwięków i czcionek. Gracz dostaje pytanie przy wejściu, a po zgodzie gra pobiera paczkę i włącza ją tylko na tym serwerze. To prosty sposób na własny wygląd przedmiotów, menu czy ikon bez proszenia każdego o ręczną instalację.",
      sections: [
        {
          heading: "Co może zawierać paczka z serwera",
          body: [
            "Paczka zasobów (resource pack) zmienia tekstury bloków i przedmiotów, modele, dźwięki, muzykę, czcionki i teksty w grze. Nie dodaje nowych mechanik: do tego potrzebne są pluginy, paczki danych (data packs) albo mody.",
            "Na Javie serwer wysyła paczkę sam. Gracze Bedrock na serwerze z crossplay jej nie dostaną, bo Bedrock używa innego formatu paczek.",
          ],
        },
        {
          heading: "Jak ustawić paczkę w panelu",
          body: [
            "1. Otwórz zakładkę Paczka tekstur na stronie serwera.",
            "1. Wgraj plik ZIP z paczką (do 250 MB) albo wklej link do niego. Wgrana paczka zajmuje miejsce na dysku serwera, a gracze pobierają ją z naszej strony.",
            "1. Masz kilka paczek? Dodaj je wszystkie (do 10), a panel połączy je w jedną. Gdy dwie zmieniają to samo, wygrywa ta wyżej na liście.",
            "1. Zdecyduj, czy paczka ma być wymagana. Gracz, który odmówi wymaganej paczki, nie wejdzie na serwer.",
            "1. Zapisz i zrestartuj serwer.",
            "![Zakładka Paczka tekstur w panelu](/pomoc/paczka-tekstur.png)",
          ],
        },
        {
          heading: "Gdy wklejasz link: musi być bezpośredni",
          body: [
            "Link musi prowadzić prosto do pliku ZIP, a nie do strony z przyciskiem Pobierz, bo gra nie umie kliknąć przycisku. Linki z Dropboxa i Google Drive panel poprawia sam, a przy zapisie raz pobiera paczkę, żeby sprawdzić, czy działa. Przy innych serwisach dobrym sprawdzianem jest wklejenie linku w przeglądarkę: jeśli od razu zaczyna się pobieranie ZIP-a, link jest dobry.",
          ],
        },
        {
          heading: "Rozmiar i wersja paczki",
          body: [
            "- Im mniejsza paczka, tym szybciej gracze wejdą na serwer. Paczki do kilkudziesięciu MB pobierają się sprawnie.",
            "- Każda wersja Minecrafta ma swój numer formatu paczki (pack_format w pliku pack.mcmeta). Paczka ze starszym numerem zwykle działa, ale gra pokaże ostrzeżenie o niezgodności.",
            "- Po zmianie paczki zmień też jej nazwę albo link, bo gra trzyma pobrane paczki w pamięci i może dalej używać starej.",
          ],
        },
      ],
      faq: [
        {
          q: "Czy gracz może odmówić paczki tekstur?",
          a: "Tak, chyba że paczka jest ustawiona jako wymagana. Wtedy odmowa oznacza rozłączenie z serwerem.",
        },
        {
          q: "Czy paczka tekstur działa na Bedrocku?",
          a: "Paczka z serwera Java nie trafi do graczy Bedrock. Na serwerze Bedrock paczki wgrywa się jako dodatki .mcpack.",
        },
        {
          q: "Dlaczego paczka się nie pobiera?",
          a: "Najczęściej link nie jest bezpośredni albo paczka ma błędną budowę (plik pack.mcmeta musi leżeć od razu w ZIP-ie, a nie w folderze w środku). Najprościej wgrać plik ZIP bezpośrednio w panelu.",
        },
      ],
    },
  ];
}
