# Wdrożenie zdalnego serwera MCP

Polish Academic działa na Cloudflare Workers pod adresem https://pamcp.pl/mcp. Łącznik udostępnia trzy narzędzia do odczytu danych z baz i repozytoriów. `list_sources` opisuje źródła, `search` wyszukuje rekordy, a `get_record` pobiera metadane, tekst lub dane tabelaryczne. Rekordy zachowują adresy źródłowe. Serwer pobiera pełny tekst tylko z obsługiwanych domen, także przez zatwierdzone przekierowania. Parametr `grep` szuka dosłownej frazy bez rozróżniania wielkości liter.

## Cloudflare

D1 przechowuje konta, autoryzację i limity. Klucze do PBN i CORE są w sekretach Workera.

Odpowiedzi baz źródłowych Worker buforuje w trzech miejscach:

- w KV: wybrane katalogi i zbiory pobierane bez parametrów użytkownika, wspólne dla wszystkich instancji,
- w ograniczonej pamięci procesu: pozostałe odpowiedzi,
- w Cache API: te same odpowiedzi, wspólne dla instancji w jednym centrum danych (czas życia jak w adapterze, adres wpisu to skrót klucza i wersja serwera).

Błąd 404 Worker pamięta przez 5 minut. Publiczny router MCP powstaje raz na instancję. Gdy KV albo Cache API zawiedzie, Worker czyta z bazy źródłowej.

| Adres | Zastosowanie |
| --- | --- |
| [pamcp.pl/mcp](https://pamcp.pl/mcp) | Streamable HTTP z OAuth 2.1, PKCE S256 i limitem 100 wywołań miesięcznie na standardowym koncie |
| [pamcp.pl/api/health](https://pamcp.pl/api/health) | Identyfikacja wersji Workera |
| [pamcp.pl/api/tools](https://pamcp.pl/api/tools) | Narzędzia i schematy wejściowe |
| [pamcp.pl/api/directory-metadata](https://pamcp.pl/api/directory-metadata) | Opis łącznika, ikony, adresy i prompty |
| [pamcp.pl/.well-known/oauth-authorization-server](https://pamcp.pl/.well-known/oauth-authorization-server) | Wykrywanie autoryzacji i dynamicznej rejestracji klientów (DCR) |
| [pamcp.pl/.well-known/oauth-protected-resource/mcp](https://pamcp.pl/.well-known/oauth-protected-resource/mcp) | Metadane chronionego zasobu |
| [pamcp.pl/connectors](https://pamcp.pl/connectors) | Dokumentacja i kontakt do wsparcia |
| [pamcp.pl/privacy](https://pamcp.pl/privacy) i [pamcp.pl/terms](https://pamcp.pl/terms) | Polityka prywatności i regulamin |

### Serwer w Polsce

Wywołania narzędzi Worker przekazuje usłudze z katalogu [cloud/executor](../cloud/executor/) na VPS w Polsce, więc bazy widzą polski adres IP. Konta, limity, logi i strona zostają na Cloudflare. RePOD, Dane Badawcze UW i PPM są wtedy czytane bezpośrednio, a `urbanistyka` działa zdalnie tylko tą drogą.

Połączenie idzie przez Workers VPC: binding `EXECUTOR` w [konfiguracji](../cloud/wrangler.jsonc), tunel `pamcp-mikrus` i nagłówek z kluczem `EXECUTOR_KEY`. Usługa nie ma adresu w internecie ani portu na VPS. Klucze do baz Worker wysyła w zapytaniu, dlatego są tylko w jego sekretach.

Zapytania, które wskazują NCN, zawsze wykonuje Worker, bo zapora portalu zatrzymuje serwer w Polsce. Pozostałe Worker pobiera sam, gdy brakuje bindingu lub klucza, usługa nie przyjmie zapytania w 3 sekundy, zwróci błąd HTTP, zerwie połączenie albo ma inną wersję pakietu. Zapisuje wtedy w Workers Logs zdarzenie `executor_unavailable`, a kontrola źródeł dodaje ostrzeżenie `executor` w karcie **Zdarzenia**. Usunięcie sekretu `EXECUTOR_KEY` wyłącza przekazywanie.

Pierwsze uruchomienie na VPS z Dockerem:

1. Sklonuj repozytorium do `/opt/pamcp`.
2. W `cloud/executor` utwórz z prawami `600` pliki `.env.executor` (`EXECUTOR_KEY=…`, np. z `openssl rand -hex 32`) i `.env.tunnel` (`TUNNEL_TOKEN=…`).
3. Uruchom `docker compose -f cloud/executor/docker-compose.yml up -d --build`.
4. Ustaw ten sam klucz w Workerze: `wrangler secret put EXECUTOR_KEY`.

Po każdym wydaniu zaktualizuj usługę. Do tego czasu Worker z nową wersją pobiera dane sam:

```sh
cd /opt/pamcp && git pull --ff-only && docker compose -f cloud/executor/docker-compose.yml up -d --build
```

Kontener ma limit 512 MB pamięci i niższy priorytet procesora, a tunel 128 MB. Usługa nie zapisuje treści zapytań. Odpowiedzi baz trzyma w pamięci do 24 godzin, łącznie do 64 mln znaków.

### Weryfikacja przed wydaniem

Strona w [cloud/web](../cloud/web/README.md) buduje się w Astro i wymaga Node 22.23.4 lub nowszego. Pliki `.node-version` wskazują wersję 24. Uruchom w katalogu głównym repozytorium:

```sh
npm ci
npm ci --prefix cloud
npm ci --prefix cloud/web
npm test
npm run lint
node cloud/node_modules/typescript/bin/tsc --noEmit -p cloud/tsconfig.json
npm run build --prefix cloud/web
npm exec --prefix cloud -- wrangler deploy --config cloud/wrangler.jsonc --dry-run
```

Przed wdrożeniem na koncie Cloudflare powiązanym z pamcp.pl:

1. Sprawdź nazwę Workera i przypięte zasoby D1 oraz KV w [konfiguracji](../cloud/wrangler.jsonc). Przy aktualizacji istniejącej instalacji użyj tych samych zasobów.
2. W katalogu `cloud` wyświetl oczekujące migracje: `wrangler d1 migrations list polish-academic-mcp --remote`.
3. Zastosuj tylko oczekujące migracje.
4. W strefie domeny włącz **SSL/TLS → Edge Certificates → Always Use HTTPS**. Worker i pliki statyczne wysyłają nagłówek HSTS, a przekierowanie z HTTP wykonuje Cloudflare.
5. Ustaw sekret `SESSION_SECRET` i skonfiguruj wymagane integracje logowania.
6. Dla narzędzi `europeana_*` ustaw sekret `EUROPEANA_API_KEY` (dla usługi publicznej klucz projektowy).
7. Jeśli potrzebujesz konta recenzenckiego, ustaw sekrety `REVIEWER_DEMO_EMAIL` i `REVIEWER_DEMO_PASSWORD`.

Źródła oznaczone `localOnly` (dziś `vat`, `kvk`, `nid`, `ceidg`, `uprp`, `rspo` i `plock_genea`) nie działają w Workerze.

Serwery RePOD, Danych Badawczych UW i Polskiej Platformy Medycznej odpowiadają Workerom stroną sprawdzającą, czy zapytanie wysłał człowiek. Worker jej nie obchodzi. Gdy nie działa [serwer w Polsce](#serwer-w-polsce), metadane tych baz czyta z otwartych rejestrów: RePOD i Dane Badawcze UW z DataCite (bez klucza), PPM z OpenAlex. OpenAlex wymaga bezpłatnego klucza z [ustawień konta](https://openalex.org/settings/api), ustawionego jako sekret `OPENALEX_API_KEY`. Bez niego PPM ma w panelu stan „brak klucza”. Serwer lokalny pyta te serwisy bezpośrednio.

Worker działa w centrum danych najbliższym Warszawie (`placement` w [konfiguracji](../cloud/wrangler.jsonc)), bo część polskich serwerów odrzuca ruch spoza Europy. Miejsce wykonania podaje nagłówek odpowiedzi `cf-placement`, np. `remote-WAW`. Cron nie podlega temu ustawieniu, dlatego sprawdza źródła przez binding `SELF`, czyli własny `fetch()`.

Po wydaniu przetestuj w każdym kliencie, po zalogowaniu:

- discovery OAuth, rejestrację DCR i ekran zgody,
- autoryzowane `tools/list` i wywołania wszystkich trzech narzędzi,
- wygasły token i odmowę zgody,
- niedostępną bazę źródłową.

Zmierz też czasy identycznych zapytań przed rozgrzaniem pamięci podręcznej Workera i po nim.

### Podgląd zmian na Cloudflare

Osobna konfiguracja Previews korzysta z bazy D1 `polish-academic-mcp-preview` i przestrzeni KV `CACHE_KV_preview`. Adres OAuth wynika z hosta podglądu. Polecenie podglądu generuje klucz sesji dla bieżącego wydania i pomija ustawienia bazowe Previews. Kolejne wydanie podglądu wymaga ponownego zalogowania.

W Cloudflare Workers Builds ustaw polecenie budowy `npm ci --prefix cloud && npm run build:web --prefix cloud`. Dla gałęzi podglądu użyj `npm run db:migrate:preview --prefix cloud && npm run preview --prefix cloud`. Migracje wskazują bazę podglądową przez `--preview`.

## Zgłoszenie łącznika

### Claude

W [portalu deweloperskim Claude](https://claude.ai/directory/manage) wybierz **MCP connector** i podaj https://pamcp.pl/mcp. Dla automatycznej rejestracji wybierz DCR. Serwer przyjmuje również opublikowaną tożsamość Claude po sprawdzeniu jej dokumentu OAuth. Użyj [wymagań katalogu Claude](https://claude.com/docs/directory/publish) i przekaż dostęp do konta testowego w polach przeznaczonych dla recenzenta.

**Opis EN**  
Search Polish academic publications, legislation, public statistics and digital archives. Open source records, retrieve supported documents and cite the original URLs.

### ChatGPT

[Źródło pakietu](../plugins/openai-polish-academic/) zawiera manifest, konfigurację OAuth DCR, ikonę oraz pięć przypadków pozytywnych i trzy negatywne. Spakuj zawartość katalogu tak, aby pliki `plugin.json` i `mcp.json` znajdowały się w katalogu głównym ZIP. Dla istniejącej pozycji użyj jej projektu w portalu OpenAI. Przed wysłaniem potwierdź wersję i dane zweryfikowanego wydawcy.

1. Wgraj ZIP w trybie **With MCP** i otwórz konfigurację serwera.
2. Jeśli portal wymaga weryfikacji domeny, ustaw podany ciąg jako `OPENAI_APPS_CHALLENGE` w Workerze. Endpoint `/.well-known/openai-apps-challenge` zwraca token jako tekst. Sprawdź, czy pod tą ścieżką nie działa aktywna weryfikacja innej integracji.
3. Połącz serwer i przejdź skan narzędzi. Dodaj prywatne dane do logowania dla recenzenta.
4. Uruchom osiem scenariuszy z manifestu na koncie recenzenckim. Nagraj przegląd działania, podaj dostępny link do nagrania i wybierz kraje publikacji. Atestacje składa właściciel zgłoszenia.

[Instrukcja publikacji w OpenAI](https://developers.openai.com/plugins/deploy/submission)

### Perplexity

Do testu w Perplexity dodaj https://pamcp.pl/mcp jako niestandardowy zdalny łącznik z OAuth. [Propozycję do katalogu](https://www.perplexity.ai/help-center/en/articles/2026092501-submit-a-connector-proposal) składa organizacja zainteresowana współpracą. Uzupełnij formularz nazwą organizacji, którą reprezentuje wydawca, i kontaktem zatwierdzonym przez organizację.

| Pole propozycji | Materiał |
| --- | --- |
| Product | Polish Academic |
| Website | https://pamcp.pl |
| Proposed connector | Read-only access to Polish scholarly publications, public datasets, legal sources and archives through an OAuth-protected MCP endpoint. |
| Use case | Researchers can locate records across Polish sources in one search, open supported documents and cite the original links. |
| Developer documentation | https://pamcp.pl/connectors |
| Data handling | https://pamcp.pl/privacy |

## Analityka MCP dla administratorów

Karta **Analityka MCP** w `/admin` pokazuje ruch zdalnego Workera na podstawie zdarzeń
o układzie pól mcpspan. Dane trafiają do Cloudflare D1. Wywołania `tools/call` są
rejestrowane przez Streamable HTTP i starszy SSE, a także przez aliasy wyszukiwania
i pobierania rekordów. Rozpoznawanie klienta opiera się na deklaracji MCP, metadanych
klienta OAuth i rozpoznawanych sygnaturach User-Agent.

Przed wdrożeniem zastosuj migracje D1. Ustaw `MCPSPAN_SERVER_VERSION`, jeśli wdrożenie ma
być oznaczone inną wersją niż wersja protokołu aplikacji. Ustawienie
`MCPSPAN_ENABLED=false` wstrzymuje zapisy. Zdarzenia mają 30-dniowe okno retencji.
Cron Workera usuwa starsze rekordy raz dziennie.

Zapisy obejmują nazwę znanego narzędzia, rodzinę i wersję klienta, czas, status,
rozmiar odpowiedzi, pseudonim sesji oraz identyfikatory baz, których dotyczyło wywołanie,
z informacją, czy odpowiedziały. Zdarzenia pomijają treść zapytań i odpowiedzi.
Ścieżka `/api/admin/mcp-analytics` korzysta z istniejącej autoryzacji administratora.

Ta sama karta pokazuje dane Cloudflare GraphQL Analytics API: żądania, błędy,
podżądania, CPU i pamięć Workera w czasie, statusy wywołań, zapytania D1 i operacje KV.
Ustaw sekrety `CF_ACCOUNT_ID` i `CF_API_TOKEN` (token z uprawnieniem
**Account Analytics: Read**). Identyfikatory bazy D1 i przestrzeni KV są w `vars`
w `wrangler.jsonc` (`CF_D1_DATABASE_ID`, `CF_KV_NAMESPACE_ID`). Cloudflare trzyma te dane
31 dni.

## Błędy i śledzenie

Każde wywołanie narzędzia trafia do `activity_logs` z czasem trwania i `trace_id`, czyli
Cloudflare Ray ID (`cf-ray`). Ten sam identyfikator wraca w nagłówku `x-trace-id` odpowiedzi
`/mcp` i w treści błędu, a w Workers Logs (`wrangler tail` albo Observability w panelu) jest
przy nim pełny stos. Wyjątki są logowane jako JSON ze zdarzeniami `mcp_exception`,
`tool_exception`, `worker_exception` i `cron_exception`.

Przy błędzie, pustym albo częściowym wyniku log zawiera też argumenty, treść błędu i błędy
poszczególnych źródeł z wyszukiwania (`source_errors`) po redakcji e-maili i tokenów.
Wyjątek w jednej wiadomości JSON-RPC daje klientowi błąd `-32603` z identyfikatorem śladu,
a pozostałe wiadomości z paczki dostają zwykłe odpowiedzi. Nieobsłużony wyjątek Workera
i błąd crona zapisują zdarzenie z ID śladu i stosem w karcie **Zdarzenia**.

Karta **Aktywność** w `/admin` filtruje po statusie, grupuje najczęstsze błędy z 7 dni
i ma przycisk **Kopiuj dla agenta AI**. Kopiuje on wpisy jako JSON z krótką instrukcją,
gdzie szukać kodu, do wklejenia agentowi, który ma naprawić błąd.

## Dostępność źródeł

Drugi cron (`7 */2 * * *`) co 2 godziny wysyła do każdej bazy dostępnej w chmurze jedno
zapytanie kontrolne z pominięciem cache: pierwszy krok jej scenariusza z
`scripts/scenario-catalogue.ts`. Wynik trafia do tabeli D1 `source_checks` (migracja
`0008`, retencja 30 dni). Karta **Dostępność źródeł** w `/admin` dzieli bazy na działające,
do obserwacji (pusta odpowiedź, pojedynczy błąd, brak klucza) i do naprawy (co najmniej
dwa kolejne błędy). Przycisk **Sprawdź teraz** (`POST /api/admin/source-health`) uruchamia
sprawdzenie od razu.

Gdy baza zaczyna wymagać naprawy albo wraca do działania, Worker zapisuje zdarzenie
`source-health` w karcie **Zdarzenia**. Z bindingiem `send_email` o nazwie `EMAIL`
(zakomentowany w `wrangler.jsonc`) wysyła też e-mail na adresy z `ADMIN_EMAILS`.
