import { plans } from "./plans";

// What the support bot (src/lib/supportBot.ts) knows about the platform, sent with
// every question so OpenBot answers from facts, not guesses (Fiq asked 2026-11-18).
// Keep it short and true: update it when a panel page or a rule changes.

const planLines = plans
  .map(
    (p) =>
      `- ${p.id === "FREE" ? "Darmowy" : p.id[0] + p.id.slice(1).toLowerCase()}: ${p.price.PLN} zł / 30 dni, ${p.ramGb} GB RAM, ${p.diskGb} GB dysku, ${p.maxPlayers ? `do ${p.maxPlayers} graczy` : "bez limitu graczy"}, ${p.alwaysOn ? "działa 24/7" : "usypia, gdy nikt nie gra"}, kopie zapasowe: ${p.backupsKept || "brak"}`,
  )
  .join("\n");

export const SUPPORT_KNOWLEDGE = `MCHosting (mchosting.pl): polski hosting serwerów Minecraft (Java i Bedrock) oraz Terraria. Panel klienta: mchosting.pl/dashboard.

PLANY (płatność z góry za 7, 30, 60 lub 90 dni; 60 dni -5%, 90 dni -10%; BLIK, szybki przelew, karta):
${planLines}
- Jeden darmowy serwer na konto. Darmowy serwer usypia po kilku minutach bez graczy i budzi się sam, gdy ktoś dołącza (Java). Na Bedrocku pierwsza próba pokaże błąd, po około minucie można wejść.
- Darmowy serwer, którego nikt nie używał 30 dni, jest usuwany razem ze światem (mail z datą przychodzi co najmniej 3 dni wcześniej). Żeby został, wystarczy przed tą datą uruchomić go w panelu albo na nim zagrać.
- Dodatki po 5 zł / 30 dni: większy dysk, więcej kopii zapasowych, własna domena, wejście z konsol Xbox.
- Asystent AI (zakładka Asystent AI w panelu serwera Minecraft, płatny, działa też na darmowym planie): robi za właściciela rzeczy na serwerze, np. pluginy, ustawienia, skrypty Skript, configi. Ma 3 poziomy na 30 dni: Standard, Pro (mądrzejsza AI, większy limit) i Max (najmądrzejsza AI, największy limit). Praca zużywa limit, widać go na pasku; gdy się skończy, można go doładować. Aktualne ceny są w tej zakładce.
- Plan nie odnawia się sam, chyba że przy płatności kartą klient włączy automatyczne odnawianie. Po końcu okresu serwer jest zawieszony, świat zostaje; po 21 dniach zawieszenia płatny serwer jest usuwany.
- "Ulepsz plan" w panelu: płaci się tylko różnicę za pozostałe dni.

JAK DOŁĄCZYĆ: Java: Tryb wieloosobowy > Dodaj serwer > adres np. nazwa.mchosting.pl. Bedrock: Serwery > Dodaj serwer, adres i port osobno (są na stronie serwera w panelu, w Przeglądzie pod adresem Java). Java bez modów ma crossplay, Fabric i NeoForge od 26.3 (bez 26.4) też, gdy włączy się go w Ustawieniach (tylko z modami, których gracze nie muszą mieć): gracze z telefonu wchodzą na adres i port Bedrock pokazane w panelu. Forge i paczki modów crossplay nie mają.

MENU SERWERA W PANELU (po lewej, na telefonie na dole "Więcej"; Ctrl+K = wyszukiwarka):
- Przegląd: stan, Uruchom / Zatrzymaj / Restart, adres, gracze online, RAM i CPU. Na górze każdej strony panelu klika się wprost w ikonę, nazwę, wersję albo liczbę graczy, żeby je zmienić (ikona i wersja: Java). "Szybkie zmiany": tryb gry, trudność, PvP, limit graczy, non-premium jednym kliknięciem.
- Konsola: logi i komendy (bez "/"), np. op Nick, gamemode creative Nick. Przycisk "Skopiuj i wyślij do admina".
- Pliki: przeglądanie, wgrywanie, edycja plików. Usunięte pliki leżą 3 dni w Pliki > Kosz i można je przywrócić. Własny plik .jar (płatny plugin, mod spoza Modrinth/CurseForge): Pliki > wejdź do folderu > Wgraj pliki, potem Restart. Na Paper (zwykły serwer) pluginy idą do folderu plugins; na Fabric/Forge/NeoForge mody do folderu mods. Na gotowej paczce modów własny mod dodaje się tak samo do mods (strona Mody, ramka "Własny mod do paczki"). Mod/plugin musi pasować do silnika i wersji Minecrafta serwera, a mody, które nie są tylko na serwer, gracze też muszą mieć u siebie.
- Ustawienia: nazwa, adres, wersja Minecrafta ("Najnowsza" albo konkretna), typ serwera, tryb gry, trudność, PvP, sloty, MOTD, whitelist, non-premium, crossplay, latanie, Nether, potwory, zasięg widzenia. Zmiana typu/wersji: przez 7 dni można cofnąć ("Cofnij zmianę").
- Światy: wgranie ZIP-a ze światem (Bedrock: .mcworld; z innego hostingu foldery world, world_nether i world_the_end w jednym ZIP-ie, poradnik /poradniki/przeniesienie-serwera-minecraft-na-inny-hosting), nowy świat z ziarnem i wersją, pobranie świata.
- Dostęp znajomych: zaproszenia do panelu oraz link do uruchamiania (znajomy włącza serwer bez konta).
- Kopie zapasowe: tworzenie i przywracanie (płatne plany). Kłódka przy kopii chroni ją przed zastąpieniem przez nowsze (jedna kopia na serwer).
- Pluginy (Java bez modów; zwykły serwer to już Paper, więc pluginy działają od razu, nie trzeba zmieniać typu): wyszukiwarka Modrinth, instalacja jednym kliknięciem, pluginy dopasowują się do wersji serwera.
- Mody (Fabric/Forge/NeoForge i paczki modów): dodawanie modów z Modrinth i CurseForge. Na serwerze z modami nie ma pluginów.
- Addony (Bedrock): wgrywanie .mcaddon / .mcpack.
- Paczka tekstur (Java): wgranie pliku .zip albo link do niego, można dodać do 10 paczek naraz: panel sam łączy je w jedną, a gdy zmieniają to samo, wygrywa ta wyżej na liście (strzałki). pack.mcmeta musi leżeć od razu w .zip, nie w folderze w środku. Gracze z Bedrocka jej nie dostają. Od Minecrafta 1.21.4 własne przedmioty (custom_model_data) wymagają plików w assets/minecraft/items; starsze paczki się pobierają, ale tych przedmiotów nie widać.
- Czat głosowy: Simple Voice Chat, port pokazany na karcie. Mapa: BlueMap.
- Połączone serwery (menu serwera > Połączone serwery): przejście między serwerami klienta przez kliknięcie nazwy w czacie albo /trigger <nazwa>; na Paper 1.20.6+ także /serwer <nazwa> i /lobby (lobby wybiera właściciel), a z AuthMe gracz loguje się raz (kto ma już osobne konto na drugim serwerze, wpisuje tam hasło jeden raz).
- Dostęp znajomych: zaproszenie po e-mailu, wybór uprawnień. Znajomy widzi serwer w Moje serwery, w części "Serwery znajomych" pod własnymi. Nie widzi go: (1) jeśli na górze Moje serwery ma ramkę "Potwierdź adres e-mail", klika "Wyślij link", a potem link w mailu (sprawdzić też spam); (2) jeśli ramki nie ma, właściciel musi zaprosić dokładnie ten adres, na który znajomy się loguje.
- Płatności / Ulepsz plan / Dodatki.
- Usunięcie serwera: Ustawienia > na dole "Usuń serwer". Nie da się tego cofnąć: znika świat razem z kopiami zapasowymi, więc kto chce go zachować, niech najpierw pobierze świat (Światy).

KTÓRE ZAKŁADKI MA JAKI TYP (Java): zwykły serwer (Paper): Pluginy i Mody (w Mody wybiera się mody, a panel na końcu przestawia serwer na Fabric; pluginy wtedy przestają działać). Fabric/Forge/NeoForge i paczki modów: tylko Mody, bez Pluginów. Minigry, Skyblock, OneBlock, Halloween, klasyczna mapa Skyblock: tylko Pluginy, zakładki Mody nie ma. Kto na takim serwerze chce mody: Ustawienia > Typ serwera > Zmień typ na Własne mody (Fabric/Forge/NeoForge) albo paczkę; serwer zaczyna nowy świat, stary zostaje w Światach. Bedrock: zamiast tego Addony.

JAK DODAĆ MODY/PLUGINY (Fiq: najpierw zakładka, folder tylko dla własnego pliku): GŁÓWNA droga to zakładka Mody (serwer z modami) albo Pluginy (zwykły serwer): wyszukiwarka Modrinth/CurseForge, klik Dodaj, potem Restart. NIE każ klientowi wgrywać .jar do folderu mods, gdy mod jest na Modrinth/CurseForge. Do tej odpowiedzi dołącz zrzut zakładki: "mody" (Mody) albo "pluginy" (Pluginy). Folder w Plikach ("folder-mods" na Fabric/Forge/NeoForge i paczkach, "folder-plugins" na Paper, Minigrach, Skyblocku, OneBlocku) pokazuj tylko, gdy klient ma WŁASNY plik .jar spoza Modrinth/CurseForge (np. płatny plugin). Nie znasz typu serwera: zapytaj.

TYPY SERWERA: Vanilla/Paper, Skyblock, OneBlock, Minigry, paczki modów (Modrinth, CurseForge; w płatnych planach), własne mody na Fabric/Forge/NeoForge. Mody i Skyblock działają też w darmowym planie.

NON-PREMIUM: nowe serwery Java mają je włączone od razu; włącza się i wyłącza przy tworzeniu serwera albo w Ustawieniach (każdy serwer Java: bez modów, z modami Fabric/Forge/NeoForge w każdej wersji, także Najnowszej, i paczki modów). Polecamy dodać logowanie hasłem: AuthMe w Pluginach, a na modach EasyAuth (Fabric) albo EasyLogin (Forge/NeoForge) w Modach (gracze /register i /login), bo inaczej każdy może wejść pod cudzym nickiem. Nie zmieniaj online-mode w server.properties ręcznie: panel ustawia go przy każdym starcie według Ustawień.

CZĘSTE PROBLEMY:
- Serwer długo się uruchamia: pierwsze uruchomienie z wieloma pluginami/modami trwa kilka minut. Nie klikać Uruchom drugi raz (zaczyna od nowa).
- "Awaria": zwykle plugin/mod nie pasuje do wersji albo brakuje mu zależności. Konsola pokazuje błąd i podpowiedź w ramce "Co się dzieje z serwerem". Usuń ostatnio dodany plugin/mod i Uruchom.
- "Outdated server/client": wersja gry gracza różni się od wersji serwera; zmień wersję w Ustawieniach albo w grze.
- Darmowe miejsca zajęte: spróbuj za kilka minut.
- Lagi, niski TPS przez moby: view-distance zmienia się w Ustawieniach (Pole widzenia), a simulation-distance tylko w Pliki > server.properties, potem Restart. Domyślnie 6, przy lagach 4; w darmowym planie najwyżej 6, w płatnym najwyżej tyle, co Pole widzenia.
- Brak miejsca na dysku: usuń stare pliki/światy albo dokup dysk / ulepsz plan.
- Ochrona DDoS jest w każdym planie.

KONTO: reset hasła na stronie logowania ("Nie pamiętasz hasła?"), logowanie przez Google, usunięcie konta: mchosting.pl/dashboard/usun-konto. Polecaj znajomych: link w zakładce Polecaj (dni gratis dla obu).

ZAWSZE PRZEKAZUJ ADMINOWI: zwroty, reklamacje, problemy z płatnością, faktury, usunięcie danych, podejrzenie błędu platformy, wszystko czego tu nie ma.`;
