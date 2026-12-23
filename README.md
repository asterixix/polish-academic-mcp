# Polish Academic MCP

[![npm version](https://img.shields.io/npm/v/polish-academic-mcp)](https://www.npmjs.com/package/polish-academic-mcp)
[![npm downloads](https://img.shields.io/npm/dm/polish-academic-mcp)](https://www.npmjs.com/package/polish-academic-mcp)

Przez ten serwer asystent AI przeszukuje polskie bazy naukowe, publiczne i kulturowe, m.in. Bibliotekę Nauki, Katalog Biblioteki Narodowej, repozytoria uczelni, GUS, ISAP i archiwa. Katalog obejmuje też wybrane bazy zagraniczne, np. arXiv i Europeanę. Serwer tylko odczytuje dane.

Katalog liczy 105 źródeł i 218 operacji. Asystent korzysta z nich przez trzy narzędzia: `list_sources`, `search` i `get_record`. Klucza API wymagają tylko PBN, Europeana, CEIDG, Urząd Patentowy RP i RSPO.

Serwer lokalny działa na Twoim komputerze. Aplikacja AI sama uruchamia go w tle, a on łączy się bezpośrednio z bazami.

> MCP (Model Context Protocol) to otwarty standard łączenia asystentów AI z zewnętrznymi narzędziami i danymi.

---

## Szybki start (bez programowania)

**1. Zainstaluj Node.js.** Wejdź na [nodejs.org](https://nodejs.org), pobierz wersję **LTS** i zainstaluj ją jak zwykły program (wszystkie opcje domyślne).

**2. Uruchom kreator.** Otwórz terminal:

- **Windows:** menu Start → wpisz „PowerShell” → Enter,
- **macOS:** Cmd+Spacja → wpisz „Terminal” → Enter,
- **Linux:** Ctrl+Alt+T,

a potem wklej i zatwierdź Enterem:

```bash
npx -y polish-academic-mcp setup
```

Kreator sam znajdzie zainstalowane aplikacje AI, zapyta, które bazy włączyć, i dopisze serwer do ich ustawień (z kopią zapasową poprzednich). Przed zapisem zamknij te aplikacje.

**3. Uruchom aplikację AI ponownie** (całkowicie: zamknij ją też z zasobnika systemowego lub paska menu) i zapytaj na przykład:

> Wyszukaj w Bibliotece Nauki artykuły o odnawialnych źródłach energii z 2024 roku.

Coś nie działa? Uruchom `npx -y polish-academic-mcp doctor`, a potem zajrzyj do [rozwiązywania problemów](#rozwiązywanie-problemów).

### Instalacja jednym kliknięciem

Jeśli masz już Node.js:

[![Dodaj do Cursora](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/install-mcp?name=polish-academic&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsInBvbGlzaC1hY2FkZW1pYy1tY3AiXX0=)
[![Zainstaluj w VS Code](https://img.shields.io/badge/VS_Code-Zainstaluj-0098FF?logo=visualstudiocode&logoColor=white)](https://insiders.vscode.dev/redirect/mcp/install?name=polish-academic&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22polish-academic-mcp%22%5D%7D)
[![Zainstaluj w VS Code Insiders](https://img.shields.io/badge/VS_Code_Insiders-Zainstaluj-24bfa5?logo=visualstudiocode&logoColor=white)](https://insiders.vscode.dev/redirect/mcp/install?name=polish-academic&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22polish-academic-mcp%22%5D%7D&quality=insiders)

Przyciski dodają serwer w trybie routera, czyli z trzema narzędziami. Możesz potem [ograniczyć listę baz](#wybór-baz).

### Quick start (English)

Install [Node.js LTS](https://nodejs.org), then run `npx -y polish-academic-mcp setup`. The wizard detects your AI apps and adds the server to their MCP config (with a backup). Restart the app. Use `--sources=nauka,prawo` (or the `POLISH_ACADEMIC_SOURCES` env var) to expose only tools from selected sources, and `npx -y polish-academic-mcp doctor` to diagnose problems.

---

## Obsługiwane aplikacje

| Aplikacja                                                                                  | Jak dodać serwer                                                                                 | Uwagi                                                                                    |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Claude Desktop                                                                             | kreator `setup`                                                                                  | po zapisie zamknij Claude całkowicie i otwórz ponownie                                   |
| Claude Code                                                                                | kreator `setup` albo `claude mcp add --scope user polish-academic -- npx -y polish-academic-mcp` | na Windows (poza WSL): `-- cmd /c npx -y polish-academic-mcp`                            |
| Cursor                                                                                     | kreator `setup` lub przycisk powyżej                                                             | w trybie `granular` wybierz 1–2 grupy (limit ok. 40 narzędzi)  |
| VS Code (GitHub Copilot)                                                                   | kreator `setup` lub przycisk powyżej                                                             | limit 128 narzędzi dotyczy tylko trybu `granular` |
| Windsurf                                                                                   | kreator `setup`                                                                                  | limit 100 narzędzi dotyczy tylko trybu `granular` |
| Cline, Roo Code                                                                            | kreator `setup`                                                                                  |                                                                                          |
| LM Studio                                                                                  | kreator `setup`                                                                                  | przy małych modelach włącz 1 grupę baz                                                   |
| AnythingLLM Desktop                                                                        | kreator `setup`                                                                                  | narzędzia działają w trybie `@agent`                                                     |
| Gemini CLI, OpenAI Codex CLI, opencode, GitHub Copilot CLI                                 | kreator `setup`                                                                                  |                                                                                          |
| Zed, Continue, Goose, Hermes Agent, OpenClaw, Jan, Perplexity (macOS), Msty, Cherry Studio | `npx -y polish-academic-mcp setup --print <id>` wypisze gotową instrukcję                        | id: `zed`, `continue`, `goose`, `hermes`, `openclaw`, `jan`, `perplexity`, `generic`     |
| Open WebUI                                                                                 | przez most [mcpo](https://github.com/open-webui/mcpo): `setup --print open-webui`                | Open WebUI obsługuje natywnie tylko MCP po HTTP                                          |
| ChatGPT, Claude.ai, Perplexity (konektory zdalne)                                          | adres `https://pamcp.pl/mcp` albo własne wdrożenie z [`cloud/`](cloud/)                          | OAuth 2.1, limit 100 wywołań miesięcznie, zob. [serwer zdalny](#serwer-zdalny)           |

Szczegółowe instrukcje dla każdej aplikacji (pliki konfiguracyjne, ręczna konfiguracja, weryfikacja): [docs/CLIENTS.md](docs/CLIENTS.md). Jeśli konfigurację ma wykonać agent AI, daj mu [docs/AGENT-GUIDE.md](docs/AGENT-GUIDE.md).

### Serwer zdalny

Bez instalacji możesz korzystać z adresu `https://pamcp.pl/mcp` ([instrukcja](https://pamcp.pl/connectors)). Własną kopię wdrożysz na Cloudflare Workers z katalogu [`cloud/`](cloud/). Serwer zdalny:

- przyjmuje MCP po HTTP pod `/mcp`, z logowaniem OAuth 2.1 (ORCID, e-mail i hasło, passkey),
- ma limit 100 wywołań narzędzi miesięcznie na konto,
- udostępnia strony `/connectors`, `/privacy` i `/terms`.

Wdrożenie i sekrety opisuje [docs/CLOUDFLARE.md](docs/CLOUDFLARE.md).

### Opcje kreatora

```bash
npx -y polish-academic-mcp setup                          # interaktywnie
npx -y polish-academic-mcp setup --list                   # obsługiwane aplikacje i ścieżki plików
npx -y polish-academic-mcp setup --client cursor --sources nauka --yes   # bez pytań
npx -y polish-academic-mcp setup --dry-run                # pokaż zmiany, nic nie zapisuj
npx -y polish-academic-mcp setup --pin                    # przypnij bieżącą wersję (zob. Aktualizacje)
npx -y polish-academic-mcp setup --print zed              # konfiguracja do wklejenia ręcznie
npx -y polish-academic-mcp uninstall                      # usuń serwer z aplikacji
npx -y polish-academic-mcp doctor                         # diagnostyka
```

Kreator zachowuje inne serwery i ustawienia w plikach. Przy ponownym uruchomieniu zachowuje też zmienne dopisane do wpisu serwera, np. klucze PBN. Przed każdą zmianą robi kopię (`*.bak-<data>`). Plików z komentarzami (JSONC) nie zmienia, tylko wypisuje wpis do wklejenia. Na Windows zapisuje polecenie `cmd /c npx …`. Gdy Node.js pochodzi z nvm, fnm lub volta, zapisuje pełną ścieżkę do `npx`, żeby aplikacje okienkowe go znalazły.

---

## Wybór baz

Od wersji 1.5.0 domyślny jest tryb `router`. Aplikacja widzi trzy narzędzia (`list_sources`, `search`, `get_record`), które obsługują wszystkie bazy.

Tryb `granular` rejestruje osobne narzędzie na każdą operację. Włączysz go argumentem serwera `--mode=granular` albo zmienną `POLISH_ACADEMIC_MODE=granular`. Jeśli aktualizujesz z wersji 1.4, a Twoje instrukcje wołają narzędzia po nazwie (np. `isap_search_acts`), włącz ten tryb.

W obu trybach możesz ograniczyć źródła. Liczby w tabeli to operacje w grupie.

| Grupa     | Zawartość                                                                                                                                    | Operacje  |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| `nauka`   | Biblioteka Nauki, Katalog Biblioteki Narodowej, RCIN, repozytoria uczelni, RODBuK, RePOD, POL-on, PBN, Ludzie Nauki, BazTOL, katalog ŚUM, PPM, arXiv, CORE, Open Research Europe, F1000Research, projekty NCN i CORDIS | 60 |
| `dane`    | Bank Danych Lokalnych GUS, SMUP, dane.gov.pl, NIW, IMGW, BIP i SSDIP samorządów, Rejestr Urbanistyczny, Otwarte Dane Miasta Krakowa, MSIP Kraków, Strategia Krakowa — Bank Informacji o Mieście i Metropolii | 48 |
| `prawo`   | ISAP i eli.gov.pl (akty prawne), SAOS (orzeczenia), Sejm, Biblioteka Sejmowa, dzienniki wojewódzkie, EUR-Lex, EUREKA (interpretacje podatkowe), KRS, BZP, TED, Baza Konkurencyjności | 32 |
| `normy`   | PKN, katalog norm WIEDZA                                                                                                                     | 3         |
| `kultura` | Wolne Lektury, zbiory filmowe i fotograficzne, biblioteki cyfrowe, Archiwa Państwowe, archiwa społeczne i bazy genealogiczne | 75 |

Kreator `setup` pyta o grupy. Ręcznie ustawisz je zmienną `POLISH_ACADEMIC_SOURCES` w sekcji `env` serwera:

```json
{
  "mcpServers": {
    "polish-academic": {
      "command": "npx",
      "args": ["-y", "polish-academic-mcp"],
      "env": { "POLISH_ACADEMIC_SOURCES": "nauka,prawo" }
    }
  }
}
```

albo argumentem: `"args": ["-y", "polish-academic-mcp", "--sources=nauka,prawo"]`. Możesz łączyć grupy z pojedynczymi bazami (`nauka,isap`) i wykluczać (`nauka,-pbn`). Pełna lista identyfikatorów: `npx -y polish-academic-mcp --list-sources`. Nieznane nazwy serwer pomija i zapisuje ostrzeżenie w logu. Pusty wybór włącza wszystko, więc literówka nie wyłączy serwera.

---

## Bazy i narzędzia

Tabela pomija część bibliotek cyfrowych, archiwów i baz genealogicznych, np. AGAD, Straty.pl i Szukaj w Archiwach. Wszystkie 218 operacji z parametrami znajdziesz na [pamcp.pl/docs](https://pamcp.pl/docs#operacje).

| Narzędzie                           | Baza danych                                                                                            | Opis                                                                                                                                      |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `bn_search_publications`            | [Biblioteka Nauki](https://bibliotekanauki.pl)                                                         | Wyszukiwanie pełnotekstowe (API JSON portalu — frazy, tytuły, abstrakty)                                                                  |
| `bn_search_articles`                | Biblioteka Nauki                                                                                       | Listowanie rekordów OAI-PMH (`ListRecords`) po datach i/lub zbiorze czasopisma — **bez** zapytań słownych                                 |
| `bn_get_article`                    | Biblioteka Nauki                                                                                       | Pobranie metadanych pojedynczego artykułu po ID (OAI-PMH `GetRecord`)                                                                     |
| `katalog_bn_search` | [Katalog Biblioteki Narodowej](https://data.bn.org.pl/docs/bibs) | Wyszukiwanie opisów bibliograficznych książek, czasopism, map i innych materiałów |
| `katalog_bn_get_record` | Katalog Biblioteki Narodowej | Pobranie rekordu bibliograficznego z polami MARC 21 po identyfikatorze zwróconym przez wyszukiwanie |
| `ank_search` | [Archiwum Narodowe w Krakowie](https://ank.gov.pl/co-robimy/zasob-i-udostepnianie/informacje-o-archiwaliach/zbiory-online/) | Wyszukiwanie w spisie Zbiory online po nazwie lub numerze zespołu |
| `ank_get_fonds` | Archiwum Narodowe w Krakowie | Pozycje zespołu i odsyłacze do kopii cyfrowych |
| `bcuwr_search` | [Biblioteka Cyfrowa UWr](https://bibliotekacyfrowa.pl/dlibra) | Wyszukiwanie starodruków, rękopisów, map i regionaliów |
| `bcuwr_get_record` | Biblioteka Cyfrowa UWr | Metadane Dublin Core po identyfikatorze wydania |
| `karta_list_records` | [Ośrodek KARTA](https://karta.org.pl/archiwum) | Przegląd metadanych OAI-PMH według kolekcji i daty aktualizacji |
| `karta_get_record` | Ośrodek KARTA | Odczyt metadanych rekordu po identyfikatorze OAI |
| `niw_opp_search` | [Wykaz OPP NIW](https://niw.gov.pl/opp/wykaz-opp/) | Wyszukiwanie po nazwie w aktualnym wykazie OPP uprawnionych do otrzymania 1,5% podatku |
| `krs_get_organization` | [Otwarte API KRS](https://prs.ms.gov.pl/krs/openApi) | Dane firmy, stowarzyszenia lub fundacji po numerze KRS |
| `nbp_get_rates` | [API NBP](https://api.nbp.pl) | Kursy walut: jedna waluta lub cała tabela, także za zakres dat |
| `nbp_get_gold` | API NBP | Ceny złota |
| `gios_search_stations` | [GIOŚ — jakość powietrza](https://powietrze.gios.gov.pl/pjp/content/api) | Stacje pomiarowe po miejscowości |
| `gios_get_air_quality` | GIOŚ | Indeks jakości powietrza i pomiary godzinowe ze stacji |
| `eurostat_search_datasets` | [Eurostat](https://ec.europa.eu/eurostat) | Wyszukiwanie zbiorów po angielskim tytule |
| `eurostat_get_data` | Eurostat | Dane zbioru jako wiersze, domyślnie dla Polski |
| `vat_get_entity` | [Wykaz podatników VAT](https://www.gov.pl/web/kas/api-wykazu-podatnikow-vat) | Status VAT i rachunki po NIP (tylko serwer lokalny) |
| `vat_check_account` | Wykaz podatników VAT | Sprawdzenie, czy rachunek należy do podatnika (tylko serwer lokalny) |
| `re3data_search` | [re3data](https://www.re3data.org) | Repozytoria danych badawczych, domyślnie polskie |
| `re3data_get_repository` | re3data | Pełny opis repozytorium |
| `europeana_search` | [Europeana](https://www.europeana.eu) | Dziedzictwo kulturowe Europy (wymaga `EUROPEANA_API_KEY`) |
| `europeana_get_record` | Europeana | Metadane obiektu (wymaga `EUROPEANA_API_KEY`) |
| `polona_search` | [Polona](https://polona.pl) | Zdigitalizowane książki, czasopisma, rękopisy, mapy i nuty ze statusem praw |
| `polona_get_item` | Polona | Metadane obiektu i manifest IIIF |
| `mnk_search` | [Muzeum Narodowe w Krakowie](https://zbiory.mnk.pl) | Obiekty w zbiorach cyfrowych |
| `mnk_get_object` | MNK | Karta obiektu |
| `mnw_search` | [Muzeum Narodowe w Warszawie](https://cyfrowe.mnw.pl) | Obiekty w zbiorach cyfrowych |
| `mnw_get_object` | MNW | Karta obiektu |
| `imslp_search` | [IMSLP](https://imslp.org) | Utwory z nutami i nagraniami |
| `imslp_get_work` | IMSLP | Strona utworu: opis, wydania i nagrania |
| `kvk_search` | [KVK](https://kvk.bibliothek.kit.edu) | Kilka katalogów bibliotecznych naraz (tylko serwer lokalny) |
| `katalog_bn_authorities` | [Rekordy wzorcowe BN](https://data.bn.org.pl/docs/authorities) | Formy nazw osób, instytucji i haseł przedmiotowych |
| `sejm_search` | [API Sejmu](https://api.sejm.gov.pl) | Procesy legislacyjne, interpelacje, głosowania i posłowie |
| `sejm_get_record` | API Sejmu | Etapy procesu, druk z załącznikami, treść interpelacji, wynik głosowania |
| `dzienniki_search` | Wojewódzkie dzienniki urzędowe | Akty prawa miejscowego po tytule |
| `dzienniki_get_act` | Wojewódzkie dzienniki urzędowe | Metadane aktu i adres PDF |
| `dspace_search` | Repozytoria uczelni (DSpace) | UW, KUL, UR, UMK, Politechniki Lubelska i Łódzka naraz |
| `dspace_get_item` | Repozytoria uczelni (DSpace) | Metadane i pliki pozycji |
| `dvuw_search` | [Dane Badawcze UW](https://danebadawcze.uw.edu.pl) | Zbiory danych badawczych |
| `dvuw_get_dataset` | Dane Badawcze UW | Metadane i pliki zbioru po DOI |
| `dbw_search_variables` | [GUS DBW](https://dbw.stat.gov.pl) | Zmienne i przekroje Dziedzinowych Baz Wiedzy |
| `dbw_get_data` | GUS DBW | Dane za rok i okres, z jednostkami |
| `smup_search` | [GUS SMUP](https://smup.gov.pl) | Wskaźniki usług publicznych po nazwie |
| `smup_get` | GUS SMUP | Wartość wskaźnika dla gminy, powiatu lub województwa |
| `bzp_search` | [Biuletyn Zamówień Publicznych](https://ezamowienia.gov.pl) | Ogłoszenia o zamówieniach publicznych |
| `bzp_get_notice` | BZP | Pełna treść ogłoszenia |
| `ted_search` | [TED](https://ted.europa.eu) | Unijne ogłoszenia o zamówieniach i ich wyniki, domyślnie z Polski |
| `ted_get_notice` | TED | Pełna treść ogłoszenia po polsku |
| `bk_search` | [Baza Konkurencyjności](https://bazakonkurencyjnosci.funduszeeuropejskie.gov.pl) | Zapytania ofertowe w projektach z Funduszy Europejskich |
| `bk_get_announcement` | Baza Konkurencyjności | Opis, warunki, kryteria i załączniki ogłoszenia |
| `eureka_search` | [EUREKA](https://eureka.mf.gov.pl) | Interpretacje podatkowe i celne, WIS i WIA |
| `eureka_get_document` | EUREKA | Pełna treść interpretacji |
| `eurlex_search` | [EUR-Lex](https://eur-lex.europa.eu) | Akty UE, wyroki TSUE i projekty po tytule lub numerze |
| `eurlex_get_act` | EUR-Lex | Pełny tekst po polsku po numerze CELEX |
| `cordis_search` | [CORDIS](https://cordis.europa.eu) | Projekty badawcze UE, domyślnie z udziałem Polski |
| `cordis_get_project` | CORDIS | Cel, budżet, uczestnicy i rezultaty projektu |
| `ncn_search` | [Projekty NCN](https://projekty.ncn.gov.pl) | Granty NCN po słowach, jednostce, kierowniku lub numerze |
| `ncn_get_project` | Projekty NCN | Kwota, daty, aparatura i publikacje projektu |
| `nfz_search` | [NFZ](https://api.nfz.gov.pl) | Kolejki do świadczeń albo umowy ze świadczeniodawcami |
| `nfz_get_record` | NFZ | Szczegóły kolejki lub umowy |
| `sudop_search` | [SUDOP](https://sudop.uokik.gov.pl) | Pomoc publiczna po NIP beneficjenta lub gminie |
| `rpl_search` | [Rejestr Produktów Leczniczych](https://rejestry.ezdrowie.gov.pl) | Leki z adresami ulotek i charakterystyk (PDF) |
| `gugik_geocode` | [GUGiK](https://www.geoportal.gov.pl) | Współrzędne i kody TERYT dla adresu |
| `gugik_get_parcel` | GUGiK | Działka ewidencyjna po identyfikatorze lub punkcie |
| `gugik_find_services` | [EZiUDP](https://integracja.gugik.gov.pl/eziudp/) | Usługi mapowe i zbiory przestrzenne gminy, powiatu lub województwa |
| `urbanistyka_search` | [Rejestr Urbanistyczny](https://rejestr-urbanistyczny.gov.pl) | Plany miejscowe i ogólne gminy lub dla punktu |
| `urbanistyka_get` | Rejestr Urbanistyczny | Plan z uchwałami i linkami do ich treści |
| `gdos_search` | [GDOŚ](https://crfop.gdos.gov.pl) | Formy ochrony przyrody po nazwie |
| `bip_find_institution` | [BIP](https://www.gov.pl/web/bip) | Gmina, powiat, województwo albo instytucja z adresem BIP |
| `bip_search` | BIP | Wyszukiwanie w BIP jednej jednostki samorządu |
| `bip_get` | BIP | Strona, artykuł lub załącznik z BIP |
| `ssdip_search` | [SSDIP](https://ssdip.bip.gov.pl) | Zamówienia i ogłoszenia o pracę małych jednostek publicznych |
| `nid_search` | [NID](https://zabytek.pl) | Rejestr zabytków (tylko serwer lokalny) |
| `clarin_list_corpora` | [CLARIN-PL](https://kontext.clarin-pl.eu) | Lista korpusów językowych |
| `clarin_search` | CLARIN-PL | Zdania z korpusów ze słowem lub frazą |
| `wikihum_search` | [WikiHum](https://wikihum.lab.dariah.pl) | Miejscowości, jednostki i postacie historyczne |
| `wikihum_get_entity` | WikiHum | Twierdzenia o elemencie z grafu |
| `ceidg_search` | [CEIDG](https://aplikacja.ceidg.gov.pl) | Jednoosobowe działalności gospodarcze (wymaga `CEIDG_TOKEN`, tylko serwer lokalny) |
| `ceidg_get_company` | CEIDG | Pełny wpis po identyfikatorze lub NIP |
| `uprp_search` | [Urząd Patentowy RP](https://ewyszukiwarka.pue.uprp.gov.pl) | Patenty, wzory i znaki towarowe (wymaga `UPRP_API_KEY`, tylko serwer lokalny) |
| `uprp_get_record` | UPRP | Dane przedmiotu ochrony (XML) |
| `rspo_search` | [RSPO](https://rspo.gov.pl) | Szkoły i placówki według położenia lub numeru (wymaga `RSPO_USER` i `RSPO_PASSWORD`, tylko serwer lokalny) |
| `rcin_search`                       | [RCIN — Repozytorium Cyfrowe Instytutów Naukowych](https://rcin.org.pl/dlibra)                         | OAI-PMH `ListRecords` (metadane obiektów; opcjonalnie zakres dat / zbiór OAI)                                                             |
| `rcin_get_record`                   | RCIN                                                                                                   | OAI-PMH `GetRecord` po ID lub `oai:rcin.org.pl:…`                                                                                         |
| `ruj_search`                        | [RUJ — Repozytorium UJ](https://ruj.uj.edu.pl)                                                         | Wyszukiwanie publikacji z Repozytorium Jagiellońskiego                                                                                    |
| `ruj_get_item`                      | RUJ                                                                                                    | Pobranie metadanych pozycji po UUID                                                                                                       |
| `agh_search`                        | [AGH — Repozytorium AGH](https://repo.agh.edu.pl)                                                      | Wyszukiwanie prac i publikacji AGH w Krakowie                                                                                             |
| `agh_get_item`                      | AGH                                                                                                    | Pobranie metadanych pozycji po UUID                                                                                                       |
| `amu_search`                        | [AMU — Repozytorium UAM](https://repozytorium.amu.edu.pl)                                              | Wyszukiwanie publikacji Uniwersytetu Adama Mickiewicza w Poznaniu                                                                         |
| `amu_get_item`                      | AMU                                                                                                    | Pobranie metadanych pozycji po UUID                                                                                                       |
| `uafm_search`                       | [UAFM — Repozytorium UAFM](https://repozytorium.uafm.edu.pl)                                           | Wyszukiwanie publikacji Uniwersytetu Andrzeja Frycza Modrzewskiego w Krakowie                                                             |
| `uafm_get_item`                     | UAFM                                                                                                   | Pobranie metadanych pozycji po UUID                                                                                                       |
| `icm_search`                        | [ICM — Otwarte Dane Badawcze UW](https://open.icm.edu.pl)                                              | Wyszukiwanie danych badawczych ICM UW                                                                                                     |
| `icm_get_item`                      | ICM                                                                                                    | Pobranie metadanych pozycji po UUID                                                                                                       |
| `rodbuk_search`                     | [RODBuK](https://rodbuk.pl)                                                                            | Wyszukiwanie zbiorów danych badawczych uczelni krakowskich                                                                                |
| `repod_search`                      | [RePOD](https://repod.icm.edu.pl)                                                                      | Wyszukiwanie polskich otwartych danych badawczych                                                                                         |
| `repod_get_dataset`                 | RePOD                                                                                                  | Pobranie metadanych zbioru danych po DOI                                                                                                  |
| `arxiv_search`                      | [arXiv](https://arxiv.org)                                                                             | Wyszukiwanie preprintów (składnia arXiv: `ti:`, `au:`, `cat:`)                                                                            |
| `arxiv_get_paper`                   | arXiv                                                                                                  | Pobranie metadanych i streszczenia preprintu po identyfikatorze arXiv                                                                     |
| `core_search`                       | [CORE](https://core.ac.uk)                                                                             | Wyszukiwanie publikacji open access z repozytoriów na świecie (opcjonalny `CORE_API_KEY`)                                                 |
| `core_get_work`                     | CORE                                                                                                   | Pobranie metadanych i pełnego tekstu pracy po identyfikatorze CORE                                                                        |
| `ore_search`                        | [Open Research Europe](https://ore.eu)                                                                 | Wyszukiwanie artykułów na platformie Komisji Europejskiej (strona wyszukiwania, bez API JSON)                                             |
| `ore_get_article`                   | Open Research Europe                                                                                   | Pobranie metadanych i streszczenia artykułu po numerze ORE                                                                                |
| `f1000_search`                      | [F1000Research](https://f1000research.com)                                                             | Wyszukiwanie artykułów open access z otwartym recenzowaniem (strona wyszukiwania, bez API JSON)                                           |
| `f1000_get_article`                 | F1000Research                                                                                          | Pobranie metadanych i streszczenia artykułu po numerze, np. `13-1145`                                                                     |
| `dane_search`                       | [dane.gov.pl](https://dane.gov.pl)                                                                     | Wyszukiwanie danych otwartych z portalu rządowego; `samorzad` zawęża do zbiorów jednego samorządu                                              |
| `dane_get_dataset`                  | dane.gov.pl                                                                                            | Pobranie szczegółów zbioru danych po ID                                                                                                   |
| `polon_search`                      | [POL-on / RAD-on](https://radon.nauka.gov.pl/opendata/polon)                                           | Zbiory otwarte: uczelnie, pracownicy, projekty, publikacje, kursy (JSON, token strony)                                                    |
| `pbn_search_publications`           | [PBN — Polska Bibliografia Naukowa](https://pbn.nauka.gov.pl/api/)                                     | Wyszukiwanie publikacji (JSON; wymaga `PBN_APP_ID` + `PBN_APP_TOKEN`)                                                                     |
| `pbn_search_persons`                | PBN                                                                                                    | Wyszukiwanie osób / ORCID (JSON; te same nagłówki co wyżej)                                                                               |
| `pbn_get_publication`               | PBN                                                                                                    | Metadane publikacji po id obiektu (JSON)                                                                                                  |
| `bdl_search_subjects`               | [BDL — Bank Danych Lokalnych (GUS)](https://bdl.stat.gov.pl/BDL/start)                                 | Wyszukiwanie tematów (subjectów) po fragmencie nazwy (API v1)                                                                             |
| `bdl_search_variables`              | BDL / GUS                                                                                              | Wyszukiwanie zmiennych statystycznych (cech)                                                                                              |
| `bdl_search_units`                  | BDL / GUS                                                                                              | Wyszukiwanie jednostek terytorialnych (TERYT itd.)                                                                                        |
| `bdl_get_variable`                  | BDL / GUS                                                                                              | Metadane jednej zmiennej po id liczbowym                                                                                                  |
| `bdl_get_data_by_variable`          | BDL / GUS                                                                                              | Wartości dla jednej zmiennej po jednostkach (np. województwa)                                                                             |
| `bdl_get_data_by_unit`              | BDL / GUS                                                                                              | Wartości dla jednej jednostki i wskazanych zmiennych                                                                                      |
| `imgw_synop`                        | [IMGW-PIB](https://danepubliczne.imgw.pl)                                                              | Aktualne odczyty ze stacji synoptycznych (pogodowych)                                                                                     |
| `imgw_hydro`                        | IMGW-PIB                                                                                               | Aktualne odczyty z wodowskazów i stacji hydrologicznych                                                                                   |
| `imgw_meteo`                        | IMGW-PIB                                                                                               | Aktualne odczyty ze stacji meteorologicznych                                                                                              |
| `imgw_warnings`                     | IMGW-PIB                                                                                               | Aktywne ostrzeżenia meteorologiczne i hydrologiczne                                                                                       |
| `krakow_od_search`                  | [Otwarte Dane Miasta Krakowa](https://otwartedane.um.krakow.pl/zbiory-danych) | Wyszukiwanie we wszystkich 45 zbiorach UMK (12 kategorii) — wyszukiwarka portalu i pełny katalog |
| `krakow_od_get_dataset`             | Otwarte Dane Miasta Krakowa                                                                                       | Karta zbioru: metadane, tabele REST API api.um.krakow.pl, Swagger, przykładowe wiersze, linki ArcGIS Hub |
| `krakow_od_fetch_api`               | Otwarte Dane Miasta Krakowa (WSO2)                                                                                | Dane JSON {value:[...]} bezpośrednio z 42 API OD-* na api.um.krakow.pl (katalog devportal v3) |
| `krakow_msip_search`                | [MSIP Kraków](https://msip.krakow.pl/)                                                                            | Katalog danych i usług (179 zbiorów) oraz Geoportal metadanych (863 rekordy, JSON/XML) |
| `krakow_msip_get_dataset`           | MSIP Kraków                                                                                                       | Karta zbioru przestrzennego: pliki SHP/DXF/JSON ZIP, usługi WMS/WFS, metadane ISO 19115 |
| `krakow_msip_list_services`         | MSIP Kraków (ArcGIS REST)                                                                                         | Foldery i usługi MapServer/FeatureServer: msip3.um.krakow.pl (12.1) i msip.um.krakow.pl (10.81) |
| `krakow_msip_query_layer`           | MSIP Kraków (ArcGIS REST)                                                                                         | Zapytanie atrybutowe query do warstwy MapServer (EPSG:2178), np. dzielnice, demografia, transport ZTP |
| `krakow_strategia_search`           | [Strategia Krakowa](https://strategia.krakow.pl/252790,artykul,bank_informacji_o_miescie_i_metropolii.html)        | Wyszukiwarka portalu Rozwój Krakowa i indeks Banku Informacji o Mieście i Metropolii |
| `krakow_strategia_get_article`      | Strategia Krakowa — Bank Informacji                                                                               | Treść artykułu/raportu, załączniki PDF/XLS (plikimpi.krakow.pl), wersja PDF (getPdf) |
| `krakow_strategia_list_bank`        | Strategia Krakowa — Bank Informacji                                                                               | Spis raportów o stanie Gminy/Miasta, Kraków w liczbach, Barometr, prognozy demograficzne, 16 dziedzin zarządzania |
| `pkn_search`                        | [PKN — Polski Komitet Normalizacyjny](https://www.pkn.pl)                                              | Wyszukiwarka treści strony www.pkn.pl (Drupal / Solr, HTML)                                                                               |
| `wiedza_search_norms`               | [WIEDZA — PKN](https://wiedza.pkn.pl)                                                                  | Wyszukiwarka norm (Liferay; sesja + POST, HTML)                                                                                           |
| `wiedza_get_standard`               | WIEDZA                                                                                                 | Karta pojedynczej normy po numerze katalogowym (HTML)                                                                                     |
| `blz_search`                        | [Baza Legalnych Źródeł](https://bazalegalnychzrodel.pl) (Legalna Kultura)                              | WordPress REST `/wp/v2/listings` — źródła kultury cyfrowej (JSON)                                                                         |
| `blz_get_listing`                   | Baza Legalnych Źródeł                                                                                  | Pojedyncze źródło po ID (JSON)                                                                                                            |
| `blz_listing_categories`            | Baza Legalnych Źródeł                                                                                  | Taksonomia `listing_cat` (Filmy, Muzyka, Biblioteki…) — ID do `blz_search`                                                                |
| `baztol_search`                     | [BazTOL — brama zasobów PUT](http://baztol.library.put.poznan.pl)                                      | Wyszukiwanie pełnotekstowe (HTML; katalog nieaktualizowany od 2022)                                                                       |
| `baztol_browse_domain`              | BazTOL                                                                                                 | Przeglądanie po dziedzinie (id z menu)                                                                                                    |
| `baztol_get_resource`               | BazTOL                                                                                                 | Szczegóły zasobu po ID (HTML)                                                                                                             |
| `nac_news_rss`                      | [NAC — Narodowe Archiwum Cyfrowe](https://www.nac.gov.pl/)                                             | Kanał RSS aktualności instytucji (XML)                                                                                                    |
| `nac_site_search`                   | NAC                                                                                                    | Wyszukiwarka WordPress REST (`?rest_route=/wp/v2/search`; posty/strony; JSON)                                                             |
| `nac_get_post`                      | NAC                                                                                                    | Pojedynczy wpis blogowy po id (JSON)                                                                                                      |
| `nac_get_page`                      | NAC                                                                                                    | Pojedyncza strona statyczna po id (JSON)                                                                                                  |
| `sum_aleph_find`                    | [Katalog Biblioteki ŚUM](https://katalog.sum.edu.pl/) (Aleph)                                          | X-Services `op=find` — zapytanie WWW (`wrd=`, `wti=`…; XML; możliwy błąd SRU po stronie serwera)                                          |
| `sum_aleph_present`                 | Katalog ŚUM / Aleph                                                                                    | X-Services `op=present` — rekord(y) MARC/XML (`set_no`, `set_entry`)                                                                      |
| `ludzie_search`                     | [Ludzie Nauki](https://ludzie.nauka.gov.pl)                                                            | Wyszukiwanie profili naukowców (nazwisko, dziedzina, paginacja)                                                                           |
| `ludzie_semantic_search`            | Ludzie Nauki                                                                                           | Wyszukiwanie semantyczne / pełnotekstowe po frazie                                                                                        |
| `ludzie_get_scientist`              | Ludzie Nauki                                                                                           | ORCID, stopnie/tytuły, słowa kluczowe dla profilu po ID                                                                                   |
| `pauart_search`                     | [PAUart — PAU](http://www.pauart.pl/app)                                                               | Wyszukiwanie katalogu dzieł (Collectio / PAU)                                                                                             |
| `pauart_get_artwork`                | PAUart                                                                                                 | Metadane pojedynczego dzieła po ID z katalogu                                                                                             |
| `isap_search_acts`                  | [ISAP — ELI API Sejmu](https://api.sejm.gov.pl/eli/openapi/)                                           | Wyszukiwanie aktów prawnych (tytuł, słowa kluczowe ISAP, daty, DU/MP itd.)                                                                |
| `isap_get_act`                      | ISAP / ELI                                                                                             | Metadane pojedynczego aktu po ELI, np. `DU/2026/370`                                                                                      |
| `eli_search_acts`                   | [ELI (eli.gov.pl)](https://eli.gov.pl)                                                                 | Wyszukiwanie aktów prawnych tym samym interfejsem ELI co `isap_search_acts`, pod innym adresem            |
| `eli_get_act`                       | ELI (eli.gov.pl)                                                                                       | Metadane aktu po ELI, np. `DU/2026/370`                                                                   |
| `bs_sejm_search`                    | [Biblioteka Sejmowa — OPAC](https://bs.sejm.gov.pl/F)                                                  | Wyszukiwanie słowne (`func=find-b`); zwraca HTML listy (np. `bis01`, `pos01`)                                                             |
| `bs_sejm_get_item`                  | Biblioteka Sejmowa                                                                                     | Karta bibliograficzna (`func=item-global`) po `doc_library` + `doc_number` — HTML                                                         |
| `saos_search_judgments`             | [SAOS](https://www.saos.org.pl/help/index.php/dokumentacja-api/api-przeszukiwania-danych)              | Wyszukiwanie orzeczeń (fraza `all`, daty, sygnatura, sąd, typ orzeczenia)                                                                 |
| `saos_get_judgment`                 | SAOS / API przeglądania                                                                                | Pełne orzeczenie po id liczbowym z wyszukiwarki                                                                                           |
| `saos_dump_services`                | SAOS / [API pobierania](https://www.saos.org.pl/help/index.php/dokumentacja-api/api-pobierania-danych) | Lista endpointów hurtowego pobierania (dump)                                                                                              |
| `saos_dump_common_courts`           | SAOS — dump                                                                                            | Słownik sądów powszechnich (stronicowanie)                                                                                                |
| `saos_dump_sc_chambers`             | SAOS — dump                                                                                            | Słownik izb SN (stronicowanie)                                                                                                            |
| `saos_dump_judgments`               | SAOS — dump                                                                                            | Hurtowe orzeczenia (filtry dat / synchronizacja; duże odpowiedzi)                                                                         |
| `saos_dump_enrichments`             | SAOS — dump                                                                                            | Etykiety modułu wzbogacania (stronicowanie)                                                                                               |
| `wolnelektury_search_books` | Wolne Lektury | Wyszukiwanie utworów po tytule lub autorze |
| `wolnelektury_list_taxonomy`        | [Wolne Lektury](https://wolnelektury.pl/api/)                                                          | Słowniki: autorzy, epoki, gatunki, rodzaje, motywy, kolekcje (slugi)                                                                      |
| `wolnelektury_filter_books`         | Wolne Lektury                                                                                          | Lista utworów po filtrach (autor/epoka/gatunek/rodzaj); nie woła `/api/books/` w całości                                                  |
| `wolnelektury_get_book`             | Wolne Lektury                                                                                          | Metadane i linki do plików po slugu utworu                                                                                                |
| `wolnelektury_get_collection`       | Wolne Lektury                                                                                          | Kolekcja tematyczna + lista książek w kolekcji                                                                                            |
| `ninateka_search`                   | [Ninateka — FINA VOD](https://ninateka.pl/)                                                            | Wyszukiwanie materiałów po słowie kluczowym (JSON API frontu; `platform=BROWSER`)                                                         |
| `ninateka_get_vod`                  | Ninateka                                                                                               | Metadane pojedynczego materiału po id liczbowym z wyszukiwarki (JSON)                                                                     |
| `gapla_search`                      | [Gapla — galeria plakatu filmowego FINA](https://gapla.fn.org.pl/)                                     | Wyszukiwanie plakatów (`szukaj.html` — tytuł / autor / reżyseria; HTML)                                                                   |
| `gapla_get_poster`                  | Gapla                                                                                                  | Strona pojedynczego plakatu po id (`plakat/{id}.html` — HTML)                                                                             |
| `fototeka_search`                   | [Fototeka — FN INA](https://fototeka.fn.org.pl/)                                                       | Wyszukiwanie fotosów i zdjęć (`wyszukiwarka.html` — tytuł / osoba / reżyseria / słowa kluczowe; HTML, paginacja `pageNumber` / `howmany`) |
| `fototeka_get_photo`                | Fototeka                                                                                               | Strona pojedynczego zdjęcia po id (`/pl/foto/view/{id}.html` — HTML)                                                                      |
| `filmpolski_search`                 | [FilmPolski.pl](https://www.filmpolski.pl/fp/) (PWSFTviT)                                              | Wyszukiwarka bazy filmu (`index.php?szukaj=&rodzaj=` — HTML parsowane do JSON: osoby, filmy; tryby fragment / początek / dokładnie)       |
| `filmpolski_get_item`               | FilmPolski.pl                                                                                          | Karta rekordu po id (`index.php/{id}`) — tekst z elementu `<article>` filmu lub osoby (obcięty)                                           |
| `fototekaslaska_search`             | [Fototeka Śląska](https://fototekaslaska.pl/) (MWO Opole)                                              | Wyszukiwanie zdjęć (WordPress GET `?s=&t=&y=`; HTML z `.search-list` → JSON: slug, URL, podpis, miniatura)                                |
| `fototekaslaska_get_photo`          | Fototeka Śląska                                                                                        | Strona rekordu `/galeria/{slug}/` — tytuł, nr katalogowy, URL zdjęcia, opis i tabela (tekst)                                              |
| `fn_repo_search`                    | [Repozytorium FN](https://repozytorium.fn.org.pl/)                                                     | Wyszukiwanie Solr (HTML — kafelki wyników; brak publicznego JSON API)                                                                     |
| `fn_repo_get_node`                  | Repozytorium FN                                                                                        | Karta rekordu po id węzła Drupal (`/?q=pl/node/{id}` — HTML)                                                                              |
| `fn_repo_film_index`                | Repozytorium FN                                                                                        | Indeks tytułów po pierwszej literze (A–Ż / INNE — HTML)                                                                                   |
| `fn_repo_browse_kind`               | Repozytorium FN                                                                                        | Przegląd: fabularne / dokumentalne / animacje / magazyn (HTML)                                                                            |
| `dokumenty_slaska_get_page`         | [Dokumenty Śląska](https://www.dokumentyslaska.pl/)                                                    | Pobranie pojedynczej strony statycznej po ścieżce względnej (`indeks …`, `dokument …`, podkatalogi — HTML)                                |
| `dokumenty_slaska_medieval_catalog` | Dokumenty Śląska                                                                                       | Lista JSON ścieżek do głównej serii dokumentów średniowiecznych (okresy do 1333 r.) — pomoc nawigacyjna                                   |


### Zbiory archiwalne i organizacje

- Archiwum Narodowe w Krakowie prowadzi spis zespołów z odsyłaczami do kopii cyfrowych. W routerze podaj `sources: ["ank"]` i np. `query: "29/33"`. Użyj `get_record` z `id: "ank:29/33"`, aby zebrać odsyłacze zespołu.
- W KARCIE przeglądaj kolekcje przez `search` z `operation: "karta_list_records"` i `filters: {set: "KARTADigitalLibrary:BCOK:AOP"}` dla Archiwów Społecznych. `karta_get_record` przyjmuje identyfikator OAI lub jego końcowy numer.
- Wykaz NIW obejmuje OPP uprawnione do 1,5% podatku, czyli część sektora NGO. Numer z `niw_opp_search` można przekazać do `krs_get_organization` lub użyć w routerze, np. `get_record` z `id: "krs:0000030897"`.

### Dane Krakowa

Dane Miasta Krakowa dają trzy źródła z grupy `dane`.

[Otwarte Dane Miasta Krakowa](https://otwartedane.um.krakow.pl/zbiory-danych) (`krakow_od_*`) to 45 zbiorów w 12 kategoriach. Znajdziesz tam m.in.:

- bezrobocie i oferty pracy GUP,
- cudzoziemców i zameldowanych w 18 dzielnicach oraz statystyki demograficzne od 1995 r.,
- żłobki, przedszkola, szkoły, parki miejskie i kieszonkowe,
- zarejestrowane pojazdy, komunikację miejską (KMK) i ruch turystyczny od 2015 r.,
- działalność Biblioteki Kraków, muzeów, teatrów i ośrodków kultury oraz biegi miejskie.

Zbiory z tabelami mają REST API na `api.um.krakow.pl` (WSO2 API Manager, OData JSON `{value:[...]}`, eksport JSON, CSV i XLSX, dokumentacja Swagger dla każdej tabeli). Spis 42 API `OD-*` jest pod adresem `https://api.um.krakow.pl/api/am/devportal/v3/apis?limit=100`, a portal deweloperski pod https://api.um.krakow.pl/devportal. Zbiory bez tabel, np. KMK, prowadzą do warstw ArcGIS Hub ZTP.

[MSIP, czyli Miejski System Informacji Przestrzennej](https://msip.krakow.pl/) (`krakow_msip_*`), ma katalog 179 zbiorów przestrzennych. Są w nim m.in. budynki i działki ewidencyjne, adresy i ulice EMUiA, dzielnice, MPZP i decyzje WZ, mapy hałasu, ortofotomapy i zameldowania. Zbiory są dostępne jako pliki SHP, DXF i JSON (ZIP) oraz usługi WMS i WFS, z metadanymi ISO 19115. Narzędzia korzystają też z:

- Geoportalu z 863 rekordami metadanych: `https://msip.um.krakow.pl/geoportal/rest/metadata/search`,
- ArcGIS Server 12.1: `https://msip3.um.krakow.pl/server/rest/services` (36 folderów, m.in. Demografia, Geodezja, Planowanie, Pobieranie, Transport, Zdrowie, Zabytki),
- ArcGIS Server 10.81: `https://msip.um.krakow.pl/arcgis/rest/services` (m.in. Obserwatorium, Metropolia Krakowska, Hosted).

Zapytania `query` do warstw używają układu EPSG:2178. Folder `Pobieranie` zawiera warstwy Adresy, Budynki, Decyzje_Pnb, Decyzje_Wz, Dzialki, Dzielnice, Ulice i Wybory.

[Bank Informacji o Mieście i Metropolii](https://strategia.krakow.pl/252790,artykul,bank_informacji_o_miescie_i_metropolii.html) (`krakow_strategia_*`) obejmuje:

- Raport o stanie Gminy (od 2018 r., załączniki PDF na plikimpi.krakow.pl) i Raport o stanie Miasta,
- publikacje „Kraków w liczbach” (także „Krakow in numbers”) i Biuletyn Statystyczny (BIP),
- prognozy demograficzne dla Krakowa i MOF do 2050 roku,
- statystykę eksperymentalną (dojazdy do pracy, sytuacja demograficzna i dochodowa Krakowa, KOM i OSI),
- badania społeczne (Barometr Krakowski od 2015 r., Badanie Jakości Życia i Jakości Usług Publicznych),
- 16 dziedzin zarządzania.

Narzędzia korzystają też z wyszukiwarki portalu Rozwój Krakowa (POST, `sp_port_id=128`) i pobierają artykuł jako PDF (`getPdf/?dok_id=`).

### Biblioteka Sejmowa

[Katalog Biblioteki Sejmowej](https://bs.sejm.gov.pl/F) działa w systemie Aleph i nie udostępnia publicznego API JSON ani dokumentacji SRU. Narzędzia `bs_sejm_search` i `bs_sejm_get_item` wywołują te same adresy co formularz WWW (`func=find-b` dla listy wyników, `func=item-global` dla karty rekordu) i zwracają surowy HTML.

1. Wywołaj `bs_sejm_search` z parametrem `local_base`: `bis01` (katalog główny), `bis05` (artykuły z czasopism), `pos01` (nagrania z posiedzeń) lub `tek01` (teksty konstytucji). Pełna lista baz jest na stronie startowej katalogu.
2. Z linków `item-global` na liście wyników odczytaj `doc_library` i `doc_number`.
3. Przekaż obie wartości do `bs_sejm_get_item`.

Akty prawne i metadane ISAP obsługują osobne narzędzia `isap_*`, które korzystają z ELI API pod adresem [api.sejm.gov.pl](https://api.sejm.gov.pl/). Zapora przed tym adresem potrafi odrzucać wyszukiwanie. Ten sam interfejs jest pod `https://eli.gov.pl/api` jako osobne źródło `eli`. Operator nie opisuje tego adresu jako API, więc może on przestać działać.

### Film, fotografia i dokumenty Śląska

[Fototeka](https://fototeka.fn.org.pl/) (Filmoteka Narodowa – INA) nie publikuje REST API. `fototeka_search` czyta wyniki w HTML (`/pl/strona/wyszukiwarka.html`, parametry `key`, `search_type`, `pageNumber`, `howmany`), a `fototeka_get_photo` stronę rekordu (`/pl/foto/view/{id}.html`). Narzędzia nie używają wewnętrznego `ajax.html`, bo wymaga on pełnego formularza sesji.

[FilmPolski.pl](https://www.filmpolski.pl/fp/), czyli Internetowa Baza Filmu Polskiego, nie ma publicznego API JSON. Wyszukiwanie to żądanie GET na `index.php` (`szukaj`, `rodzaj`: fragment, początek lub dokładnie). Osoby są zapisane jako „nazwisko, imię”, więc tryb dokładny wymaga przecinka. `filmpolski_search` zamienia HTML na zwarty JSON, a `filmpolski_get_item` zwraca tekst głównego artykułu rekordu. Regulamin serwisu ogranicza kopiowanie całej bazy, dlatego używaj krótkich fragmentów i podawaj źródło.

[Fototeka Śląska](https://fototekaslaska.pl/) (Muzeum Wsi Opolskiego) działa na WordPressie. Ma ogólne [`/wp-json/`](https://fototekaslaska.pl/wp-json/), ale nie ma publicznego endpointu `wp/v2/...` dla rekordów galerii. Dlatego `fototekaslaska_search` wysyła żądanie GET tak jak formularz na stronie: `s` (fraza), `t` (tytuł, miejscowość, powiat, opis lub numer katalogowy), `y` (okres historyczny, opcjonalnie) i `paged` (strona). Czyta tylko blok `.search-list`, żeby nie mieszać wyników z sekcją „Ostatnio dodane”. `fototekaslaska_get_photo` pobiera `/galeria/{slug}/`. Prawa do zdjęć należą do muzeum, więc nie pobieraj plików masowo.

[Dokumenty Śląska](https://www.dokumentyslaska.pl/) to statyczna witryna bez API i wyszukiwarki. `dokumenty_slaska_get_page` pobiera jedną stronę po ścieżce względnej (pliki `indeks …`, `dokument …`, podkatalogi). `dokumenty_slaska_medieval_catalog` zwraca stałą listę ścieżek głównej serii dokumentów średniowiecznych (do 1333 r.). Lista pomaga w nawigacji i nie przeszukuje treści.

### NAC i katalog ŚUM

[Narodowe Archiwum Cyfrowe](https://www.nac.gov.pl/) prowadzi stronę na WordPressie. Narzędzia `nac_*` czytają kanał RSS (`/feed/`) i WordPress REST przez `?rest_route=/wp/v2/...`, który często działa stabilniej niż `/wp-json/...` przy ochronie WAF. Zdigitalizowane materiały są w serwisie [Szukaj w Archiwach](https://szukajwarchiwach.gov.pl/) ([informacje NAC](https://www.nac.gov.pl/archiwum-cyfrowe/systemy-i-infrastruktura-it/szukajwarchiwach-pl/)). Ten serwis nie ma publicznego, udokumentowanego API i często stosuje ochronę przed botami (Incapsula). Korzystają z niego osobne narzędzia `swa_*`.

[Katalog Biblioteki Śląskiego Uniwersytetu Medycznego](https://katalog.sum.edu.pl/) działa w systemie Aleph (Ex Libris). Narzędzia korzystają z [Aleph X-Services](https://developers.exlibrisgroup.com/aleph/apis/aleph-x-services/) pod adresem `https://katalog.sum.edu.pl/X`, które zwracają XML. `sum_aleph_find` wykonuje `op=find` (np. `request=wrd=…`). Jeśli instalacja zgłosi brak konfiguracji bramki SRU, wyszukiwanie wymaga naprawy po stronie biblioteki. `sum_aleph_present` (`op=present`, format `marc` itd.) pobiera rekordy po numerze zestawu i pozycji.

### Klucze i pamięć podręczna

Większość baz pozwala czytać dane bez klucza API. Narzędzia `wiedza_*` nie buforują odpowiedzi, bo korzystają z sesji Liferay. `pkn_search` przechowuje odpowiedzi krócej niż narzędzia repozytoriów akademickich.

Bank Danych Lokalnych GUS działa anonimowo. Jeśli masz klucz z [Portalu API GUS](https://api.stat.gov.pl/home/bdlapi), ustaw zmienną `BDL_CLIENT_ID` (nagłówek `X-ClientId`), a GUS przyzna wyższe limity. Dokumentacja REST: `https://bdl.stat.gov.pl/api/v1/` (OpenAPI: `…/swagger/doc/swagger.json`).

Narzędzia `pbn_search_publications`, `pbn_search_persons` i `pbn_get_publication` wymagają dostępu do API PBN oraz zmiennych `PBN_APP_ID` i `PBN_APP_TOKEN` (opcjonalnie `PBN_USER_TOKEN`). Dostęp i rejestrację aplikacji opisują [OpenAPI PBN](https://pbn.nauka.gov.pl/centrum-pomocy/open-api-w-wersji-produkcyjnej-pbn/) i [Centrum pomocy PBN](https://pbn.nauka.gov.pl/centrum-pomocy/kategoria/api/).

---

## Rozwiązywanie problemów

Najpierw uruchom `npx -y polish-academic-mcp doctor`. Sprawdza wersję Node.js, połączenie z bazami i to, które aplikacje mają skonfigurowany serwer.

| Objaw                                                                  | Co zrobić                                                                                                                                                                                                                      |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `spawn npx ENOENT`, „command not found”, serwer ma czerwony status     | Node.js nie jest zainstalowany albo aplikacja okienkowa go nie widzi (częste przy nvm/fnm/volta na macOS). Zainstaluj LTS z [nodejs.org](https://nodejs.org) i uruchom ponownie `setup`, który zapisze pełną ścieżkę do `npx`. |
| Windows: serwer nie startuje                                           | Użyj polecenia `cmd` z argumentami `["/c", "npx", "-y", "polish-academic-mcp"]` (kreator robi to sam).                                                                                                                         |
| „Server disconnected” / „transport closed” przy pierwszym uruchomieniu | Pierwsze uruchomienie pobiera pakiet (kilka–kilkadziesiąt sekund). Poczekaj i uruchom aplikację ponownie.                                                                                                                      |
| Narzędzia nie pojawiają się                                            | Zamknij aplikację całkowicie (także z zasobnika / paska menu) i otwórz ponownie. W trybie `granular` sprawdź limit narzędzi aplikacji i [ogranicz bazy](#wybór-baz).                                                                               |
| Model nie używa narzędzi                                               | W LM Studio, AnythingLLM i Jan włącz narzędzia w czacie lub tryb agenta i wybierz model obsługujący wywołania narzędzi (tool calling).                                                                                         |
| Błąd tylko jednej bazy                                                 | Serwis mógł być chwilowo niedostępny (np. repozytorium UAFM, wyszukiwarka SAOS). Pozostałe bazy działają niezależnie.                                                                                                          |
| Sieć firmowa z proxy                                                   | Wbudowany `fetch` w Node.js domyślnie ignoruje proxy. W aktualnych Node.js 22/24 dodaj do `env` serwera `"NODE_USE_ENV_PROXY": "1"` oraz `"HTTPS_PROXY": "http://proxy:port"`.                                                 |
| Po zmianie wersji Node.js serwer przestał działać                      | Uruchom ponownie `npx -y polish-academic-mcp setup` (`doctor` pokaże nieaktualną ścieżkę).                                                                                                                                     |

**Logi.** Komunikaty serwera trafiają do logów aplikacji, np. Claude Desktop: `~/Library/Logs/Claude/mcp-server-polish-academic.log` (macOS) lub `%APPDATA%\Claude\logs\` (Windows). Aby zobaczyć każde zapytanie HTTP do baz (adres bez wartości parametrów, status, czas), dodaj do `env` serwera `"POLISH_ACADEMIC_DEBUG": "1"`.

**Aktualizacje.** Przy wpisie `npx -y polish-academic-mcp` (bez numeru wersji) npx przy starcie aplikacji sprawdza, czy jest nowsza wersja, i ją pobiera. Jeśli wolisz aktualizować świadomie (np. w pracowni lub firmie), przypnij wersję: `npx -y polish-academic-mcp setup --pin` zapisze `polish-academic-mcp@<wersja>`. Aktualizacja to wtedy `npx -y polish-academic-mcp@<nowa-wersja> setup --pin` po sprawdzeniu nowej wersji.

**Odinstalowanie.** `npx -y polish-academic-mcp uninstall` usuwa wpis z aplikacji (z kopią zapasową pliku).

---

## Zmienne środowiskowe

Wszystkie są opcjonalne. Ustawia się je w sekcji `env` wpisu serwera w konfiguracji aplikacji.

| Zmienna                       | Działanie                                                                                                                          |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `POLISH_ACADEMIC_SOURCES`     | włączone grupy lub bazy, np. `nauka,prawo` (zob. [Wybór baz](#wybór-baz))                                                          |
| `PBN_APP_ID`, `PBN_APP_TOKEN` | dostęp do API PBN (narzędzia `pbn_*`); przyznawany instytucjom przez [PBN](https://pbn.nauka.gov.pl/centrum-pomocy/kategoria/api/) |
| `PBN_USER_TOKEN`              | token użytkownika PBN dla operacji wymagających kontekstu użytkownika                                                              |
| `BDL_CLIENT_ID`               | klucz [API GUS BDL](https://api.stat.gov.pl/home/bdlapi): wyższe limity zapytań                                                    |
| `CORE_API_KEY`                | klucz [API CORE](https://core.ac.uk/services/api): wyższe limity zapytań (`core_*`); bez klucza obowiązuje niski limit anonimowy    |
| `EUROPEANA_API_KEY`           | bezpłatny klucz [API Europeany](https://apis.europeana.eu/), wymagany przez narzędzia `europeana_*`                                 |
| `CEIDG_TOKEN`                 | token [Hurtowni danych CEIDG](https://akademia.biznes.gov.pl/portal/004856), wymagany przez narzędzia `ceidg_*`                   |
| `UPRP_API_KEY`                | token API z [e-Profilu UPRP](https://eprofil.pue.uprp.gov.pl), wymagany przez narzędzia `uprp_*`                                  |
| `RSPO_USER`, `RSPO_PASSWORD`  | dane dostępowe do [API RSPO](https://api.rspo.gov.pl) (wniosek do CIE), wymagane przez `rspo_search`                             |
| `POLISH_ACADEMIC_DEBUG`       | `1` = log każdego zapytania HTTP na stderr: adres bez wartości parametrów, status, czas (widoczny w logach aplikacji)              |

---

## Dla programistów

```bash
git clone https://github.com/asterixix/polish-academic-mcp.git
cd polish-academic-mcp
npm install
npm run build
npm test            # testy kontraktowe, konfiguracji klientów i polityki sieciowej
npm run dev         # serwer stdio z src/index.ts
npm run smoke:tools # test na żywo wszystkich narzędzi (wymaga internetu)
```

Lokalny build podłączysz do aplikacji poleceniem `node` i ścieżką bezwzględną do `dist/index.js`. Do ręcznych testów przyda się [MCP Inspector](https://github.com/modelcontextprotocol/inspector): `npx @modelcontextprotocol/inspector node dist/index.js`.

```text
Aplikacja AI (Claude, Cursor, VS Code…)
       │  stdio JSON-RPC
       ▼
src/index.ts   CLI (setup, doctor, --sources) + StdioServerTransport
src/server.ts  createServer(): rejestruje wybrane źródła z src/sources.ts
src/tools/*    jeden plik na bazę; odpowiedzi to surowe dane ze źródła
src/cache.ts   cache w pamięci, limit 30 s, jedna ponowna próba przy błędach sieci
```

Jak dodać nową bazę: [AGENTS.md](AGENTS.md). Zasady współpracy: [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Polityka prywatności (Privacy Policy)

Ta sekcja streszcza zasady prywatności serwera lokalnego (`polish-academic-mcp`) i serwera zdalnego [pamcp.pl](https://pamcp.pl). Pełna polityka serwera zdalnego: [pamcp.pl/privacy](https://pamcp.pl/privacy). Regulamin: [pamcp.pl/terms](https://pamcp.pl/terms). Instrukcja konektora: [pamcp.pl/connectors](https://pamcp.pl/connectors).

1. **Praktyki zbierania danych (Data Collection Practices):**
   - Serwer lokalny działa na komputerze użytkownika i nie wysyła autorowi pakietu żadnych danych.
   - Narzędzia serwera zdalnego przyjmują parametry zapytania (frazy, identyfikatory rekordów, sygnatury aktów). Serwer nie pobiera historii czatu ani lokalizacji GPS i nie zbiera danych szczególnych kategorii (PHI, PCI DSS, PESEL/SSN, haseł zewnętrznych).
   - Dla konta serwer przetwarza adres e-mail i skrót hasła, ORCID iD i nazwę badacza albo klucz publiczny passkey (zależnie od sposobu logowania), skróty SHA-256 tokenów OAuth i licznik wywołań.
   - Serwer zapisuje też logi diagnostyczne i statystyki wywołań. Argumenty zapytania i treść błędu trafiają do logu tylko wtedy, gdy wywołanie kończy się błędem, pustym albo częściowym wynikiem.
2. **Wykorzystanie i przechowywanie (Usage and Storage):**
   - Dane służą do logowania, obsługi wywołań w trybie tylko do odczytu, egzekwowania limitów, diagnostyki i ochrony przed nadużyciami.
   - Konta, skróty tokenów, liczniki i logi są w bazie Cloudflare D1.
   - Odpowiedzi baz źródłowych są tymczasowo buforowane: lokalnie w pamięci procesu, zdalnie w pamięci serwera w Polsce i Workera, w Cache API i, dla wybranych katalogów, w Cloudflare KV.
3. **Udostępnianie podmiotom trzecim (Third-Party Sharing):**
   - Nie sprzedajemy danych osobowych i nie udostępniamy ich podmiotom reklamowym.
   - Zapytania, bez danych konta, trafiają do publicznych API [baz z katalogu](https://pamcp.pl/docs#katalog).
   - Infrastrukturę serwera zdalnego dostarczają Cloudflare, Inc. i UW-TEAM.org Jakub Mrugalski (Mikr.us, serwer w Polsce, który odpytuje bazy i nie zapisuje treści zapytań). Przy logowaniu przez ORCID dane przetwarza też ORCID, Inc.
4. **Okres przechowywania (Data Retention):**
   - Dane konta: do usunięcia konta.
   - Kody autoryzacyjne OAuth: 10 minut. Tokeny dostępowe: 1 godzina. Tokeny odświeżające: 30 dni lub do odwołania.
   - Pamięć podręczna odpowiedzi z publicznych API: od 5 minut do 24 godzin.
   - Logi aktywności: najwyżej 180 dni lub do usunięcia konta.
   - Statystyki wywołań: 30 dni.
5. **Dane kontaktowe (Contact Information):**
   - Administrator danych i wsparcie techniczne: **Artur Sendyka**
   - E-mail: [artur@sendyka.dev](mailto:artur@sendyka.dev)
   - Serwis chmurowy i konektor MCP: [https://pamcp.pl](https://pamcp.pl) (`https://pamcp.pl/mcp`)
   - Strona autora: [https://sendyka.dev](https://sendyka.dev)
   - Kod źródłowy oraz zgłoszenia błędów i bezpieczeństwa: [https://github.com/asterixix/polish-academic-mcp](https://github.com/asterixix/polish-academic-mcp) / [Issues](https://github.com/asterixix/polish-academic-mcp/issues)

---

## Licencja

MIT
