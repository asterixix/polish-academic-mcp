# Pobieranie z baz przez serwer w Polsce (Mikr.us): projekt

Data: 2026-12-23
Status: wariant 1 zatwierdzony przez właściciela

## Cel

Bazy źródłowe mają widzieć polski adres IP zamiast adresów Cloudflare. Część z nich odrzuca Workera
(RePOD, Dane Badawcze UW i PPM pokazują stronę antybotową, Rejestr Urbanistyczny odpowiada HTTP 400,
BCUWr i SBC często nie odpowiadają). Nowa usługa działa na VPS obok RAG i nie może mu szkodzić.

## Rozważone warianty

| Wariant | Zalety | Koszt |
|---|---|---|
| 1. Na Mikr.us tylko pobieranie z baz (**wybrany**) | konta, logowanie, limity i `pamcp.pl/mcp` bez zmian; awaria VPS nie zatrzymuje usługi | dwa miejsca do wdrożenia |
| 2. Wszystko na Mikr.us | jedno miejsce | przepisanie D1, KV, cronów i panelu, migracja użytkowników, awaria VPS wyłącza usługę |

Połączenie Worker z VPS: **Workers VPC** (binding `vpc_services` przez Cloudflare Tunnel). Usługa nie dostaje
adresu w internecie ani portu na VPS. Odrzucone: publiczny host tunelu (trzeba by wystawić adres i rekord DNS)
i współdzielony port Mikr.us (ruch bez TLS, adres znany wszystkim).

## Działanie

1. Worker sprawdza konto i limit jak dotąd.
2. `callMcpTool` wysyła nazwę narzędzia i argumenty na VPS (`POST /call`, klucz w nagłówku `Authorization`).
   Klucze do baz (CORE, Europeana, PBN, BDL) idą w treści zapytania, więc zostają tylko w sekretach Workera.
3. VPS wywołuje ten sam serwer MCP co Worker (`connectBridge`), bez flagi `HOSTED`, i odsyła wynik.
4. Worker pobiera dane sam, jak dziś, gdy: nie ma bindingu lub klucza, VPS nie przyjął zapytania w 3 s,
   zerwał połączenie, odpowiedział błędem HTTP albo ma inną wersję pakietu niż Worker.
5. VPS wysyła nagłówki odpowiedzi od razu, więc wolna baza nie wygląda jak awaria VPS.
6. Zapytania wskazujące NCN wykonuje zawsze Worker: zapora portalu wpuszcza Cloudflare, a VPS zatrzymuje.
7. Kontrola źródeł co 2 godziny idzie tą samą drogą, bez cache. Gdy VPS nie odpowiada, w karcie
   **Zdarzenia** pojawia się ostrzeżenie.

`urbanistyka` przestaje być `localOnly`. `vat` zostaje lokalny: limit 100 zapytań dziennie jest na adres IP,
a IPv4 na Mikr.us jest wspólny. Pozostałe źródła `localOnly` bez zmian.

## Ochrona RAG

Osobny projekt compose `pamcp` i osobna sieć Dockera. Kontener usługi: 512 MB, `cpu_shares` 512
(RAG ma 1536–2048), tylko odczyt, bez uprawnień. Pamięć podręczna odpowiedzi ma limit 64 mln znaków. Tunel: 128 MB.
earlyoom na VPS zabija `node` przed kontenerami RAG.

## Prywatność

VPS nie zapisuje treści zapytań ani na dysku, ani w logach. Odpowiedzi baz trzyma w pamięci procesu do 24 godzin.
Polityka prywatności wymienia nowego dostawcę.

## Poza zakresem

Automatyczna aktualizacja kontenera po wydaniu, przenoszenie kont i strony, włączenie `kvk`, `nid` i `plock_genea`.
