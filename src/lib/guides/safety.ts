import type { Guide, GuidePlans } from "./types";

// Backups, protecting a server from griefers and non-premium servers.
export function safetyGuides({ starter, standard, pro }: GuidePlans): Guide[] {
  return [
    {
      slug: "kopia-zapasowa-serwera-minecraft",
      category: "bezpieczenstwo",
      title: "Kopia zapasowa serwera Minecraft: jak ją zrobić i przywrócić",
      h1: "Kopia zapasowa serwera Minecraft",
      description:
        "Jak robić kopie zapasowe świata Minecraft, jak często i gdzie je trzymać. Przywracanie kopii po griefie lub awarii oraz zasada 3-2-1 w wersji dla graczy.",
      updated: "2026-11-29",
      intro:
        "Świat budowany tygodniami może zniknąć w kilka minut: przez griefera, wadliwy plugin, nieudaną aktualizację albo przypadkowe kliknięcie. Kopia zapasowa to jedyny sposób, żeby cofnąć czas. Wyjaśniamy, jak działają kopie na serwerze Minecraft, jak często je robić i jak je przywracać.",
      sections: [
        {
          heading: "Co zawiera kopia zapasowa",
          body: [
            "Najważniejszą częścią każdej kopii jest świat: zwykły świat, Nether i End razem z ekwipunkami graczy, skrzyniami i budowlami. Po przywróceniu świat wraca dokładnie do stanu z chwili wykonania kopii. Dane pluginów (domki, działki, ekonomia) leżą w folderze plugins, dlatego przed dużymi zmianami w pluginach warto dodatkowo pobrać ten folder w zakładce Pliki.",
          ],
        },
        {
          heading: "Kopie w panelu",
          body: [
            `Płatne plany robią kopię automatycznie codziennie. Starter trzyma ${starter.backupsKept} ostatnią kopię, Standard ${standard.backupsKept} ostatnich, a Pro ${pro.backupsKept} ostatnich. Najstarsza kopia jest usuwana, gdy powstaje nowa.`,
            "Każdą kopię możesz pobrać na komputer przyciskiem Pobierz. Kopię możesz też zrobić ręcznie przyciskiem Zrób kopię teraz w zakładce Kopie zapasowe. Zrób to zawsze przed większą zmianą: aktualizacją wersji, dodaniem paczki modów albo zmianą typu serwera.",
            "![Kopie zapasowe w panelu](/pomoc/kopie.png)",
          ],
        },
        {
          heading: "Jak przywrócić kopię",
          body: [
            "1. Otwórz zakładkę Kopie zapasowe.",
            "1. Wybierz kopię z datą sprzed problemu.",
            "1. Kliknij Przywróć i potwierdź. Serwer zatrzyma się, wróci do stanu z kopii i uruchomi się ponownie.",
            "Pamiętaj, że wszystko, co gracze zbudowali po wykonaniu kopii, zniknie. Jeśli problem dotyczy tylko małego fragmentu świata, np. jednego zniszczonego domu, lepiej użyć pluginu CoreProtect, który cofa zmiany tylko w wybranym miejscu.",
          ],
        },
        {
          heading: "Darmowy plan: pobieraj świat sam",
          body: [
            "Darmowy plan nie ma automatycznych kopii. Raz na jakiś czas pobierz świat w zakładce Światy i zapisz go na komputerze. W razie potrzeby wgrasz go z powrotem w tej samej zakładce.",
          ],
        },
        {
          heading: "Zasada 3-2-1 dla ważnych światów",
          body: [
            "Administratorzy systemów stosują prostą zasadę: 3 kopie danych, na 2 różnych nośnikach, w tym 1 poza głównym miejscem. Dla serwera Minecraft wystarczy wersja uproszczona:",
            "- automatyczne kopie na hostingu,",
            "- co jakiś czas pobrany świat na Twoim komputerze,",
            "- najważniejsze światy dodatkowo na pendrive albo w chmurze (Google Drive, OneDrive).",
            "Wtedy nawet usunięcie serwera albo awaria komputera nie zabierze Wam świata.",
          ],
        },
      ],
      faq: [
        {
          q: "Jak często robić kopię świata?",
          a: "Na aktywnym serwerze raz dziennie, co robią płatne plany automatycznie. Dodatkowo zawsze przed aktualizacją i dużymi zmianami.",
        },
        {
          q: "Czy kopie zajmują miejsce na dysku serwera?",
          a: "Nie. Kopie zapasowe są trzymane osobno i nie liczą się do miejsca na dysku z Twojego planu.",
        },
        {
          q: "Czy po usunięciu serwera zostaną kopie?",
          a: "Nie. Usunięcie serwera usuwa też jego kopie zapasowe, dlatego przed usunięciem pobierz świat.",
        },
      ],
    },
    {
      slug: "jak-zabezpieczyc-serwer-minecraft",
      category: "bezpieczenstwo",
      title: "Jak zabezpieczyć serwer Minecraft przed griefem i oszustami",
      h1: "Jak zabezpieczyć serwer Minecraft",
      description:
        "Ochrona serwera Minecraft przed griefem, kradzieżami i podszywaniem się: biała lista, rozsądne uprawnienia, CoreProtect, działki, AuthMe i bezpieczne konto.",
      updated: "2026-11-29",
      intro:
        "Każdy, kto prowadził publiczny serwer Minecraft, prędzej czy później spotkał griefera: gracza, który niszczy cudze budowle, podpala domy albo okrada skrzynie. Na szczęście większości takich sytuacji da się zapobiec kilkoma prostymi ustawieniami. Oto lista rzeczy, które warto zrobić na każdym serwerze.",
      sections: [
        {
          heading: "1. Biała lista na serwerze dla znajomych",
          body: [
            "Jeśli gracie we własnym gronie, włącz białą listę (whitelist) w Ustawieniach serwera albo komendą whitelist on. Wtedy wejdą tylko osoby, które dopiszesz. To najskuteczniejsza ochrona: grief nie zdarzy się, jeśli obcy nie może wejść.",
          ],
        },
        {
          heading: "2. Ostrożnie z operatorem",
          body: [
            "Operator (op) może wszystko: dać sobie dowolne przedmioty, wysadzić świat komendą albo zbanować właściciela. Nie dawaj go znajomym „na chwilę” ani w zamian za pomoc. Moderatorom nadaj tylko potrzebne uprawnienia pluginem LuckPerms, np. możliwość wyrzucania graczy i teleportu, ale bez zmiany trybu gry.",
          ],
        },
        {
          heading: "3. CoreProtect: czarna skrzynka serwera",
          body: [
            "Plugin CoreProtect zapisuje każdy postawiony i zniszczony blok, otwarte skrzynie i zabrane przedmioty. Komendą /co inspect klikasz blok i widzisz, kto go zniszczył i kiedy. Komendą /co rollback cofasz zmiany wybranego gracza w wybranym czasie, bez przywracania całej kopii zapasowej. Zainstaluj go od pierwszego dnia, bo nie zapisze tego, co stało się przed instalacją.",
          ],
        },
        {
          heading: "4. Działki i ochrona terenu",
          body: [
            "Na serwerach publicznych gracze powinni móc chronić swoje budowle. GriefPrevention pozwala zaznaczyć działkę złotą łopatą i zaprosić do niej znajomych komendą /trust. WorldGuard służy raczej adminom do ochrony spawnu, areny czy miasta.",
          ],
        },
        {
          heading: "5. Non-premium tylko z logowaniem",
          body: [
            "Na serwerze non-premium gra nie sprawdza, czy gracz jest właścicielem nicku. Bez dodatkowego logowania każdy może wejść jako Ty i korzystać z Twoich uprawnień. Dlatego na serwerze non-premium zawsze zainstaluj AuthMe (albo mod logowania), żeby każdy gracz ustawił hasło. Więcej w poradniku [serwer Minecraft non-premium](/poradniki/serwer-minecraft-non-premium).",
          ],
        },
        {
          heading: "6. Bezpieczne konto w panelu",
          body: [
            "- Ustaw mocne hasło, którego nie używasz nigdzie indziej, albo loguj się przez Google.",
            "- Znajomym, którzy pomagają w prowadzeniu serwera, daj dostęp przez zakładkę Dostęp znajomych z wybranymi uprawnieniami, zamiast podawać im swoje hasło.",
            "- Nie wgrywaj pluginów i modów z nieznanych źródeł. Złośliwy plugin może przejąć serwer.",
            "![Dostęp znajomych w panelu](/pomoc/dostep-znajomych.png)",
          ],
        },
        {
          heading: "7. Zasady i kopie zapasowe",
          body: [
            "Spisz krótki regulamin serwera i pokaż go graczom, np. na tabliczkach przy spawnie albo w wiadomości powitalnej. Jasne zasady ułatwiają reagowanie, gdy ktoś je łamie. A jeśli mimo wszystko stanie się coś złego, przywrócisz świat z [kopii zapasowej](/poradniki/kopia-zapasowa-serwera-minecraft).",
          ],
        },
      ],
      faq: [
        {
          q: "Jak cofnąć grief na serwerze Minecraft?",
          a: "Jeśli masz CoreProtect, użyj /co rollback z nickiem gracza i czasem. Bez niego zostaje przywrócenie kopii zapasowej sprzed griefu.",
        },
        {
          q: "Czy ochrona DDoS chroni przed griefem?",
          a: "Nie. Ochrona DDoS zatrzymuje ataki na łącze serwera. Przed griefem chronią biała lista, uprawnienia i pluginy takie jak CoreProtect czy GriefPrevention.",
        },
        {
          q: "Czy mogę dać znajomemu dostęp do panelu bez hasła?",
          a: "Tak. W zakładce Dostęp znajomych zaprosisz go e-mailem i wybierzesz, co może robić, np. tylko konsolę albo tylko pliki.",
        },
      ],
    },
    {
      slug: "serwer-minecraft-non-premium",
      category: "bezpieczenstwo",
      title: "Serwer Minecraft non-premium: jak działa i jak go zabezpieczyć",
      h1: "Serwer Minecraft non-premium",
      description:
        "Czym jest serwer non-premium (online-mode false), jak go włączyć, dlaczego potrzebuje AuthMe i jakie ma ograniczenia: skiny, crossplay i mody.",
      updated: "2026-11-29",
      intro:
        "Serwer non-premium pozwala wejść graczom, którzy nie logują się kontem Microsoft, np. przez alternatywne launchery. W Polsce to bardzo popularne ustawienie, ale ma swoje pułapki. Wyjaśniamy, jak działa, jak go włączyć i jak uchronić serwer przed podszywaniem się pod cudze nicki.",
      sections: [
        {
          heading: "Premium a non-premium",
          body: [
            "Zwykły serwer Minecraft (tryb premium, online-mode=true) przy każdym wejściu pyta serwery Mojanga, czy gracz naprawdę ma konto o tym nicku. Dzięki temu nikt nie podszyje się pod innego gracza, a każdy ma swój skin.",
            "Serwer non-premium (online-mode=false) tego nie sprawdza. Wpuszcza każdego, kto poda nick, także graczy bez konta Microsoft. To wygodne, ale oznacza, że nick sam w sobie niczego nie dowodzi.",
          ],
        },
        {
          heading: "Jak włączyć non-premium",
          body: [
            "W naszym panelu nowe serwery Java mają non-premium włączone od razu. Wyłączysz je przy tworzeniu serwera, a włączysz lub wyłączysz później w Ustawieniach. Działa to na każdym serwerze Java, bez modów i z modami (Fabric, Forge, NeoForge, paczki modów), w każdej wersji.",
          ],
        },
        {
          heading: "Dlaczego potrzebujesz AuthMe",
          body: [
            "Bez logowania na serwerze non-premium każdy może wejść jako właściciel i użyć jego uprawnień operatora. Plugin AuthMe Reloaded rozwiązuje ten problem: przy pierwszym wejściu gracz ustawia hasło komendą /register hasło hasło, a przy kolejnych loguje się komendą /login hasło. Dopóki się nie zaloguje, nie może się ruszać ani pisać.",
            "AuthMe dodasz w zakładce Pluginy jednym kliknięciem. Na serwerach z modami jego rolę pełni mod logowania (np. EasyAuth).",
          ],
        },
        {
          heading: "Ograniczenia non-premium",
          body: [
            "- Skiny: serwer nie dostaje skinów z kont Mojanga, więc gracze mogą widzieć domyślne skiny Steve’a i Alex. Pomaga plugin SkinsRestorer.",
            "- Zmiana trybu kasuje ekwipunki: serwer premium i non-premium zapisują graczy pod innymi identyfikatorami (UUID). Po przełączeniu trybu gracze zaczynają z pustym ekwipunkiem, a ich dane ze starego trybu zostają w plikach.",
            "- Biała lista musi zawierać nicki w trybie non-premium. Panel dopisuje je poprawnie, gdy zmieniasz ustawienia.",
          ],
        },
        {
          heading: "Uczciwie o non-premium",
          body: [
            "Minecraft to płatna gra, a jej twórcy utrzymują się ze sprzedaży. Jeśli możesz, kup grę: dostajesz wtedy dostęp do wszystkich serwerów, własny skin i ochronę nicku. Serwer non-premium to dobre rozwiązanie, gdy w ekipie jest ktoś, kto jeszcze nie ma konta, ale nie powinien być wymówką.",
          ],
        },
      ],
      faq: [
        {
          q: "Czy gracze premium mogą wejść na serwer non-premium?",
          a: "Tak. Serwer non-premium wpuszcza wszystkich, zarówno z kontem Microsoft, jak i bez niego.",
        },
        {
          q: "Jak zresetować hasło gracza w AuthMe?",
          a: "Wpisz w konsoli authme unregister Nick. Gracz przy następnym wejściu ustawi nowe hasło komendą /register.",
        },
        {
          q: "Czy non-premium działa z crossplay?",
          a: "Tak. Gracze z Bedrocka logują się kontem Microsoft przez Floodgate, a gracze z Javy mogą wejść bez konta.",
        },
      ],
    },
  ];
}
