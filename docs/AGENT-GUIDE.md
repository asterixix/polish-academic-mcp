# Przewodnik dla agentów AI

> Ten dokument to instrukcja dla agenta AI (np. Claude Code, Codex, Gemini CLI, Hermes Agent), który konfiguruje serwer MCP `polish-academic-mcp` u użytkownika.

---

## Kontekst

`polish-academic-mcp` to lokalny serwer MCP (stdio, Node.js 18.17+) do przeszukiwania polskich baz naukowych, publicznych i kulturowych. Uruchamia się przez `npx -y polish-academic-mcp`. Kluczy wymagają tylko narzędzia `pbn_*`, `europeana_*`, `ceidg_*`, `uprp_*` i `rspo_*`.

Używaj kreatora z pakietu zamiast ręcznej edycji plików. Kreator:

- scala wpis z istniejącym plikiem i robi kopię zapasową,
- pomija pliki z komentarzami (JSONC),
- usuwa zdublowane wpisy tego pakietu,
- dobiera polecenie do systemu (`cmd /c npx` na Windows, pełna ścieżka do `npx` przy nvm/fnm/volta).

---

## Kroki

### 1. Ustal aplikację

Jeśli użytkownik jej nie podał, zapytaj: „W jakiej aplikacji AI chcesz używać polskich baz (np. Claude Desktop, Claude Code, Cursor, VS Code, LM Studio)?” Nie zgaduj na podstawie systemu operacyjnego.

Identyfikatory dla `--client`:

| Konfigurowane automatycznie                                                                                                                                        | Tylko instrukcja (`--print`)                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `claude-desktop`, `claude-code`, `cursor`, `vscode`, `windsurf`, `cline`, `roo-code`, `lm-studio`, `anythingllm`, `gemini-cli`, `codex`, `opencode`, `copilot-cli` | `zed`, `continue`, `goose`, `hermes`, `openclaw`, `jan`, `perplexity`, `open-webui`, `generic` |

`npx -y polish-academic-mcp setup --list` pokazuje, które aplikacje wykryto i gdzie leżą ich pliki.

### 2. Sprawdź wymagania

```bash
node --version   # wymagane >= 18.17
```

Jeśli Node.js nie ma lub jest starszy, przerwij i poproś użytkownika o instalację wersji LTS z https://nodejs.org.

### 3. Ustal zakres baz (opcjonalnie)

Domyślnie serwer wystawia trzy narzędzia routera, więc limity narzędzi aplikacji nie mają znaczenia. Zakres baz ogranicz tylko wtedy, gdy użytkownik chce przeszukiwać mniej baz. Przy `--mode=granular` pamiętaj o limitach: Cursor ok. 40 narzędzi, Windsurf 100, VS Code 128, łącznie ze wszystkich serwerów.

Grupy obejmują `nauka`, `dane`, `prawo`, `normy` i `kultura`. Aktualne bazy i ich liczby narzędzi wypisuje `npx -y polish-academic-mcp --list-sources`.

### 4. Pokaż plan, potem zapisz

```bash
npx -y polish-academic-mcp setup --client <id> [--sources nauka,prawo] --dry-run   # plan bez zapisu
npx -y polish-academic-mcp setup --client <id> [--sources nauka,prawo] --yes       # zapis
```

Bez `--yes` w nieinteraktywnej powłoce kreator niczego nie zapisuje. Jeśli użytkownik chce kontrolować aktualizacje, dodaj `--pin` (zapisze `polish-academic-mcp@<wersja>`). Przed zapisem poproś użytkownika o całkowite zamknięcie aplikacji docelowej (niektóre nadpisują konfigurację przy zamykaniu).

Dla aplikacji z prawej kolumny tabeli uruchom `npx -y polish-academic-mcp setup --print <id>` i przekaż użytkownikowi wypisaną instrukcję (albo wykonaj ją, jeśli to polecenie terminala, np. `openclaw mcp set …`).

Jeśli kreator zgłosi `[!] … pomijam` (np. plik z komentarzami), wypisz wpis przez `--print <id>` i wklej go do pliku ręcznie, scalając z istniejącą zawartością.

### 5. Klucze API (tylko na prośbę użytkownika)

Nie pytaj o klucze, jeśli użytkownik nie wspomniał o bazie, która ich wymaga. Jeśli poda klucze i wyraźnie się zgodzi, dopisz je w sekcji `env` wpisu `polish-academic`, np. `PBN_APP_ID` i `PBN_APP_TOKEN` (w Codeksie: tabela `[mcp_servers.polish-academic.env]`). Nie zapisuj sekretów w repozytoriach ani w plikach projektu (`.mcp.json`, `.vscode/mcp.json`). Kolejne uruchomienia `setup` zachowują te zmienne.

### 6. Weryfikacja

```bash
npx -y polish-academic-mcp doctor
```

Oczekiwane: `[OK]` przy Node.js, internecie i docelowej aplikacji. Następnie poproś użytkownika o ponowne uruchomienie aplikacji i zadanie pytania testowego: „Wyszukaj w Bibliotece Nauki artykuły o uczeniu maszynowym z 2024 roku.” (narzędzie `search` ze źródłem `bn`).

Jeśli sam jesteś klientem MCP z dostępem do tego serwera (np. Claude Code po `setup --client claude-code` i restarcie sesji), wykonaj to wywołanie samodzielnie.

### 7. Raport

```markdown
## Konfiguracja polish-academic-mcp dla `<aplikacja>`

**Status:** gotowe / wymaga ręcznej akcji / błąd
**Plik konfiguracyjny:** `<ścieżka z wyniku setup>` (kopia: `<ścieżka .bak>`)
**Bazy:** wszystkie / `<POLISH_ACADEMIC_SOURCES>`
**Sekrety PBN:** ustawione / nie ustawione
**doctor:** `<podsumowanie>`
**Test w aplikacji:** wykonano / czeka na restart aplikacji przez użytkownika

### Dalsze kroki dla użytkownika

1. Zamknij aplikację całkowicie i uruchom ponownie.
2. Zadaj pytanie testowe.
```

---

## Znane pułapki

1. **„spawn npx ENOENT” w aplikacji okienkowej:** Node.js z nvm/fnm/volta nie jest widoczny dla aplikacji z Docka. Rozwiązanie: uruchom `setup` ponownie. Kreator zapisze pełną ścieżkę. Po zmianie wersji Node.js trzeba powtórzyć `setup`.
2. **Windows:** zawsze `cmd /c npx …` (kreator robi to sam).
3. **Pierwsze uruchomienie trwa dłużej:** `npx` pobiera pakiet (5–30 s). Codex ma domyślnie 10 s na start serwera. Kreator podnosi ten limit do 60 s.
4. **Duplikaty:** starsze instrukcje używały nazwy `polish-academic-mcp`. Kreator usuwa wpisy uruchamiające ten pakiet pod inną nazwą, żeby narzędzia nie pojawiły się dwa razy.
5. **Uprawnienia:** pliki konfiguracyjne są w katalogu użytkownika. Nie używaj `sudo`.
6. **Aplikacje bez lokalnego MCP:** ChatGPT i Claude.ai w przeglądarce obsługują tylko zdalne serwery MCP (HTTPS). Open WebUI wymaga mostu `mcpo` (`setup --print open-webui`).

---

## Zasady komunikacji z użytkownikiem

- Nie zmieniaj innych serwerów MCP w plikach konfiguracyjnych.
- Nie instaluj pakietu globalnie (`npm install -g`). Używaj `npx -y polish-academic-mcp`.
- Nie ogłaszaj sukcesu przed weryfikacją. Pokaż wynik `doctor` i poproś o test w aplikacji.
- Aby cofnąć zmiany: `npx -y polish-academic-mcp uninstall --client <id> --yes` (albo przywróć plik `.bak-<data>`).

---

## Prefiksy narzędzi

| Prefiks                                                                                                                                           | Baza                                          | Grupa   |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------- |
| `bn_`                                                                                                                                             | Biblioteka Nauki                              | nauka   |
| `katalog_bn_` | Katalog Biblioteki Narodowej | nauka |
| `niw_opp_` | Wykaz OPP NIW | dane |
| `krs_` | KRS — firmy (rejestr P), stowarzyszenia i fundacje (rejestr S), tylko po numerze | prawo |
| `nbp_`, `gios_`, `eurostat_` | kursy NBP, jakość powietrza GIOŚ, Eurostat | dane |
| `vat_` | wykaz podatników VAT (tylko serwer lokalny) | prawo |
| `re3data_` | rejestr repozytoriów danych | nauka |
| `europeana_` | Europeana (wymaga `EUROPEANA_API_KEY`) | kultura |
| `polona_` | Polona, Biblioteka Narodowa | kultura |
| `mnk_`, `mnw_` | Muzea Narodowe w Krakowie i Warszawie | kultura |
| `imslp_` | nuty i nagrania (IMSLP) | kultura |
| `kvk_` | katalogi bibliotek przez KVK (tylko serwer lokalny) | nauka |
| `sejm_` | prace Sejmu: procesy, interpelacje, głosowania, posłowie | prawo |
| `dzienniki_` | wojewódzkie dzienniki urzędowe (wymaga `wojewodztwo`) | prawo |
| `dspace_`, `dvuw_` | repozytoria uczelni DSpace, Dane Badawcze UW | nauka |
| `dbw_` | GUS, Dziedzinowe Bazy Wiedzy | dane |
| `smup_` | GUS, wskaźniki usług publicznych dla gmin, powiatów i województw | dane |
| `bzp_` | Biuletyn Zamówień Publicznych | prawo |
| `ted_` | unijne ogłoszenia o zamówieniach (TED); polskie firmy za granicą: `kraj=ALL` i `kraj_wykonawcy=POL` | prawo |
| `bk_` | Baza Konkurencyjności, zapytania ofertowe z Funduszy Europejskich | prawo |
| `eureka_` | interpretacje podatkowe i celne; `query` jest frazą, nie zbiorem słów | prawo |
| `eurlex_` | prawo UE i wyroki TSUE po polsku, po tytule lub numerze (`2016/679`, `C-311/18`) | prawo |
| `cordis_` | projekty badawcze UE, słowa po angielsku | nauka |
| `ncn_` | projekty Narodowego Centrum Nauki | nauka |
| `nfz_`, `rpl_` | kolejki i umowy NFZ, rejestr leków | dane |
| `sudop_` | pomoc publiczna (NIP beneficjenta lub kod gminy) | dane |
| `gugik_`, `gdos_` | adresy, działki i usługi mapowe samorządów (EZiUDP), formy ochrony przyrody | dane |
| `urbanistyka_` | plany miejscowe i ogólne z Rejestru Urbanistycznego, po gminie albo punkcie z `gugik_geocode` | dane |
| `bip_` | BIP gmin, powiatów, województw i instytucji (`bip_search` wymaga `jednostka`) | dane |
| `ssdip_` | zamówienia i ogłoszenia o pracę z SSDIP; treść otwiera `bip_get` | dane |
| `nid_` | rejestr zabytków (tylko serwer lokalny) | kultura |
| `clarin_`, `wikihum_` | korpusy CLARIN-PL, graf wiedzy WikiHum | nauka |
| `ceidg_` | jednoosobowe działalności gospodarcze (wymaga `CEIDG_TOKEN`, tylko serwer lokalny) | prawo |
| `uprp_` | patenty i znaki towarowe (wymaga `UPRP_API_KEY`, tylko serwer lokalny) | nauka |
| `rspo_` | szkoły i placówki oświatowe (wymaga `RSPO_USER` i `RSPO_PASSWORD`, tylko serwer lokalny) | dane |
| `ank_` | Archiwum Narodowe w Krakowie — Zbiory online | kultura |
| `bcuwr_` | Biblioteka Cyfrowa Uniwersytetu Wrocławskiego | kultura |
| `karta_` | Biblioteka Cyfrowa Ośrodka KARTA | kultura |
| `rcin_`                                                                                                                                           | RCIN                                          | nauka   |
| `ruj_`, `agh_`, `amu_`, `uafm_`                                                                                                                   | repozytoria UJ, AGH, UAM, UAFM                | nauka   |
| `icm_`, `rodbuk_`, `repod_`                                                                                                                       | dane badawcze ICM UW, RODBuK, RePOD           | nauka   |
| `arxiv_`, `core_`, `ore_`, `f1000_`                                                                                                               | arXiv, CORE, Open Research Europe, F1000Research | nauka |
| `polon_`, `pbn_`, `ludzie_`                                                                                                                       | POL-on, PBN (wymaga kluczy), Ludzie Nauki     | nauka   |
| `baztol_`, `sum_`                                                                                                                                 | BazTOL, katalog ŚUM                           | nauka   |
| `dane_`, `bdl_`, `imgw_`                                                                                                                          | dane.gov.pl, BDL GUS, IMGW                    | dane    |
| `eli_` | akty prawne przez eli.gov.pl (gdy `isap` zwraca blokadę zapory) | prawo |
| `isap_`, `saos_`, `bs_sejm_`                                                                                                                      | ISAP/ELI, SAOS, Biblioteka Sejmowa            | prawo   |
| `pkn_`, `wiedza_`                                                                                                                                 | PKN, katalog norm WIEDZA                      | normy   |
| `wolnelektury_`, `ninateka_`, `gapla_`, `fototeka_`, `filmpolski_`, `fototekaslaska_`, `fn_repo_`, `nac_`, `pauart_`, `blz_`, `dokumenty_slaska_` | literatura, film, fotografia, archiwa, sztuka | kultura |
