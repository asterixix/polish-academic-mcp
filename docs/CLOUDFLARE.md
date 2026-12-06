# Wdrożenie zdalnego serwera MCP

Polish Academic działa na Cloudflare Workers pod adresem https://pamcp.pl/mcp. Łącznik udostępnia trzy narzędzia do odczytu danych z polskich baz i repozytoriów. **list_sources** opisuje źródła, **search** wyszukuje rekordy, a **get_record** pobiera metadane, tekst lub dane tabelaryczne. Rekordy zachowują adresy źródłowe. Pełny tekst można pobierać z obsługiwanych domen, także przez zatwierdzone przekierowania. Parametr **grep** dopasowuje dosłowną frazę bez rozróżniania wielkości liter.

## Cloudflare

D1 przechowuje konta, autoryzację i limity. KV współdzieli między instancjami Workera wybrane katalogi i zbiory pobierane bez parametrów użytkownika. Pozostałe odpowiedzi korzystają z ograniczonej pamięci procesu. Awaria KV oznacza odczyt z bazy źródłowej. Klucze do PBN i CORE pozostają w sekretach Workera.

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

### Weryfikacja przed wydaniem

Strona w [cloud/web](../cloud/web/README.md) buduje się w Astro i wymaga Node 22.23.4 lub nowszego; pliki **.node-version** wskazują wersję 24. Uruchom w katalogu głównym repozytorium:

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

Na koncie Cloudflare powiązanym z pamcp.pl sprawdź nazwę Workera i przypięte zasoby D1 oraz KV w [konfiguracji](../cloud/wrangler.jsonc). Przy aktualizacji istniejącej instalacji wykorzystaj te zasoby. Sprawdź listę oczekujących migracji za pomocą **wrangler d1 migrations list polish-academic-mcp --remote** uruchomionego z katalogu **cloud**. Zastosuj wyłącznie oczekujące migracje przed wdrożeniem.

W strefie domeny włącz **SSL/TLS → Edge Certificates → Always Use HTTPS**. Worker i pliki statyczne wysyłają nagłówek HSTS, a przekierowanie z HTTP wykonuje Cloudflare.

Ustaw **SESSION_SECRET** i skonfiguruj wymagane integracje logowania. Jeżeli potrzebne jest konto recenzenckie, użyj sekretów **REVIEWER_DEMO_EMAIL** i **REVIEWER_DEMO_PASSWORD**. Po wydaniu uruchom test po zalogowaniu w każdym kliencie. Sprawdź discovery OAuth, rejestrację DCR, ekran zgody, autoryzowane **tools/list** i wywołania wszystkich trzech narzędzi. Sprawdź też wygasły token, odmowę zgody oraz sytuację, w której baza źródłowa jest niedostępna. Zmierz czasy identycznych zapytań przed i po rozgrzaniu pamięci podręcznej Workera.

### Podgląd zmian na Cloudflare

Osobna konfiguracja Previews korzysta z bazy D1 **polish-academic-mcp-preview** i przestrzeni KV **CACHE_KV_preview**. Adres OAuth wynika z hosta podglądu. Polecenie podglądu generuje klucz sesji dla bieżącego wydania i pomija ustawienia bazowe Previews. Kolejne wydanie podglądu wymaga ponownego zalogowania.

W Cloudflare Workers Builds ustaw polecenie budowy `npm ci --prefix cloud && npm run build:web --prefix cloud`. Dla gałęzi podglądu użyj `npm run db:migrate:preview --prefix cloud && npm run preview --prefix cloud`. Migracje wskazują bazę podglądową przez `--preview`.

## Zgłoszenie łącznika

### Claude

W [portalu deweloperskim Claude](https://claude.ai/directory/manage) wybierz **MCP connector** i podaj https://pamcp.pl/mcp. Dla automatycznej rejestracji wybierz DCR. Serwer przyjmuje również opublikowaną tożsamość Claude po sprawdzeniu jej dokumentu OAuth. Użyj [wymagań katalogu Claude](https://claude.com/docs/directory/publish) i przekaż dostęp do konta testowego w polach przeznaczonych dla recenzenta.

**Opis EN**  
Search Polish academic publications, legislation, public statistics and digital archives. Open source records, retrieve supported documents and cite the original URLs.

### ChatGPT

[Źródło pakietu](../plugins/openai-polish-academic/) zawiera manifest, konfigurację OAuth DCR, ikonę oraz pięć przypadków pozytywnych i trzy negatywne. Spakuj zawartość katalogu tak, aby pliki **plugin.json** i **mcp.json** znajdowały się w katalogu głównym ZIP. Dla istniejącej pozycji użyj jej projektu w portalu OpenAI. Przed wysłaniem potwierdź wersję i dane zweryfikowanego wydawcy.

1. Wgraj ZIP w trybie **With MCP** i otwórz konfigurację serwera.
2. Jeśli portal wymaga weryfikacji domeny, ustaw podany ciąg jako **OPENAI_APPS_CHALLENGE** w Workerze. Endpoint **/.well-known/openai-apps-challenge** zwraca token jako tekst. Sprawdź, czy pod tą ścieżką nie działa aktywna weryfikacja innej integracji.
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
rozmiar odpowiedzi i pseudonim sesji. Zdarzenia pomijają treść zapytań i odpowiedzi.
Ścieżka `/api/admin/mcp-analytics` korzysta z istniejącej autoryzacji administratora.
