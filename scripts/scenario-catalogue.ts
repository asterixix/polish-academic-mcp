/**
 * Scenariusze badawcze dla każdej bazy i każdego narzędzia.
 *
 * Każdy scenariusz ma pytanie inne niż zestaw „Babik / Chopin / Sendyka / akcyza 2026”.
 * Kroki wołają natywne narzędzia (tryb granularny). `$nazwa` i `$nazwa:number`
 * w argumentach biorą się z grupy 1 wcześniejszego `capture`. `read` pobiera
 * plik wskazany adresem (PDF, TXT, CSV) i szuka w nim frazy.
 *
 * Uruchomienie: `npx tsx scripts/scenario-all.ts`
 * Jedna baza: `npx tsx scripts/scenario-all.ts --source ruj,isap`
 */

export type ScenarioValue = string | number | boolean | null | ScenarioValue[] | { [key: string]: ScenarioValue };

export interface ScenarioStep {
  tool: string;
  args?: Record<string, ScenarioValue>;
  /** Nazwa → wyrażenie regularne z jedną grupą przechwytującą. */
  capture?: Record<string, string>;
  /** Adres do pobrania po kroku. Może zawierać `$nazwa`. */
  read?: { url: string; grep?: string };
  /** Adres wycięty z odpowiedzi tego kroku (grupa 1). */
  readFromOutput?: { pattern: string; grep?: string };
  timeoutMs?: number;
}

export interface Scenario {
  id: string;
  source: string;
  question: string;
  steps: ScenarioStep[];
}

export const SCENARIOS: Scenario[] = [
  {
    id: "bn-otwarty-dostep",
    source: "bn",
    question: "Artykuł o otwartym dostępie w polskich czasopismach i jego PDF.",
    steps: [
      {
        tool: "bn_search_publications",
        args: { query: '"otwarty dostęp" czasopismo', page: 1, page_size: 5, publication_types: ["ARTICLE"] },
        capture: { pub: '"publicationId"\\s*:\\s*"(\\d+)"' },
        read: { url: "https://bibliotekanauki.pl/articles/$pub.pdf", grep: "dostęp" },
      },
      {
        tool: "bn_get_article",
        args: { article_id: "$pub", metadata_format: "jats" },
      },
      {
        tool: "bn_search_articles",
        args: { from_date: "2024-02-01", until_date: "2024-02-07", metadata_format: "oai_dc" },
        timeoutMs: 50_000,
      },
    ],
  },
  {
    id: "katalog-bn-wydania-dziadow",
    source: "katalog_bn",
    question: "Jakie wydania Dziadów Adama Mickiewicza opisuje katalog Biblioteki Narodowej?",
    steps: [
      {
        tool: "katalog_bn_search",
        args: { title: "Dziady", author: "Mickiewicz", limit: 2 },
        capture: { bib: '"id"\\s*:\\s*(\\d+)' },
      },
      { tool: "katalog_bn_get_record", args: { id: "$bib:number" } },
    ],
  },
  {
    id: "ruj-informacja-naukowa",
    source: "ruj",
    question: "Prace RUJ o bibliotekoznawstwie i metadane jednego rekordu.",
    steps: [
      {
        tool: "ruj_search",
        args: { query: "bibliotekoznawstwo", page: 0, size: 5 },
        capture: { uuid: '"uuid"\\s*:\\s*"([0-9a-f-]{36})"' },
      },
      { tool: "ruj_get_item", args: { uuid: "$uuid" } },
    ],
  },
  {
    id: "agh-fotowoltaika",
    source: "agh",
    question: "Publikacje AGH o fotowoltaice.",
    steps: [
      {
        tool: "agh_search",
        args: { query: "fotowoltaika", page: 0, size: 5 },
        capture: { uuid: '"uuid"\\s*:\\s*"([0-9a-f-]{36})"' },
      },
      { tool: "agh_get_item", args: { uuid: "$uuid" } },
    ],
  },
  {
    id: "amu-korpusy",
    source: "amu",
    question: "Prace UAM o językoznawstwie korpusowym.",
    steps: [
      {
        tool: "amu_search",
        args: { query: "językoznawstwo korpusowe", page: 0, size: 5 },
        capture: { uuid: '"uuid"\\s*:\\s*"([0-9a-f-]{36})"' },
      },
      { tool: "amu_get_item", args: { uuid: "$uuid" } },
    ],
  },
  {
    id: "uafm-zarzadzanie",
    source: "uafm",
    question: "Czy repozytorium UAFM (eRIKA) odpowiada na zapytanie o zarządzanie projektami.",
    steps: [
      {
        tool: "uafm_search",
        args: { query: "zarządzanie projektami", page: 0, size: 5 },
        capture: { uuid: '"uuid"\\s*:\\s*"([0-9a-f-]{36})"' },
      },
      { tool: "uafm_get_item", args: { uuid: "$uuid" } },
    ],
  },
  {
    id: "icm-meteorologia",
    source: "icm",
    question: "Zbiór danych ICM o meteorologii albo klimacie Polski.",
    steps: [
      {
        tool: "icm_search",
        args: { query: "meteorologia Polska", page: 0, size: 5 },
        capture: { uuid: '"uuid"\\s*:\\s*"([0-9a-f-]{36})"' },
      },
      { tool: "icm_get_item", args: { uuid: "$uuid" } },
    ],
  },
  {
    id: "rodbuk-dziedzictwo",
    source: "rodbuk",
    question: "Zbiory RODBuK o dziedzictwie kulturowym.",
    steps: [
      {
        tool: "rodbuk_search",
        args: { query: "dziedzictwo kulturowe", type: "dataset", per_page: 5, start: 0 },
      },
    ],
  },
  {
    id: "rcin-zbiory",
    source: "rcin",
    question: "Tygodniowy zbiór OAI z RCIN i rekord jednego obiektu.",
    steps: [
      {
        tool: "rcin_search",
        args: { from_date: "2024-03-01", until_date: "2024-03-07", metadata_format: "oai_dc" },
        capture: { record: "oai:rcin\\.org\\.pl:(\\d+)" },
        timeoutMs: 50_000,
      },
      { tool: "rcin_get_record", args: { record_id: "$record", metadata_format: "oai_dc" } },
    ],
  },
  {
    id: "repod-spoleczne",
    source: "repod",
    question: "Zbiór RePOD z badań społecznych i jego karta Dataverse.",
    steps: [
      {
        tool: "repod_search",
        args: { query: "badania społeczne", type: "dataset", per_page: 5, start: 0 },
        capture: { doi: '"global_id"\\s*:\\s*"doi:(10\\.\\d+/[^"]+)"' },
      },
      { tool: "repod_get_dataset", args: { doi: "$doi" } },
    ],
  },
  {
    id: "arxiv-uczenie-maszynowe",
    source: "arxiv",
    question: "Preprint o mechanizmie uwagi w sieciach neuronowych i jego metadane.",
    steps: [
      {
        tool: "arxiv_search",
        args: { query: "ti:attention AND cat:cs.LG", limit: 3 },
        capture: { id: '"id"\\s*:\\s*"([^"]+)"' },
      },
      { tool: "arxiv_get_paper", args: { id: "$id" } },
    ],
  },
  {
    id: "core-open-access",
    source: "core",
    question: "Praca open access o zmianach klimatu w Polsce i jej opis w CORE.",
    steps: [
      {
        tool: "core_search",
        args: { query: "climate change Poland", limit: 3 },
        capture: { id: '"id"\\s*:\\s*"(\\d+)"' },
      },
      { tool: "core_get_work", args: { id: "$id" } },
    ],
  },
  {
    id: "ore-badania-europejskie",
    source: "ore",
    question: "Artykuł z Open Research Europe o migracji i jego metadane.",
    steps: [
      {
        tool: "ore_search",
        args: { query: "migration", limit: 3 },
        capture: { id: '"id"\\s*:\\s*"(\\d+)"' },
      },
      { tool: "ore_get_article", args: { id: "$id" } },
    ],
  },
  {
    id: "f1000-recenzje",
    source: "f1000",
    question: "Artykuł z F1000Research o szczepieniach i jego metadane.",
    steps: [
      {
        tool: "f1000_search",
        args: { query: "vaccination", limit: 3 },
        capture: { id: '"id"\\s*:\\s*"(\\d+-\\d+)"' },
      },
      { tool: "f1000_get_article", args: { id: "$id" } },
    ],
  },
  {
    id: "polon-gdansk",
    source: "polon",
    question: "Uczelnie w Gdańsku oraz kierunki studiów o nazwie historia.",
    steps: [
      { tool: "polon_search", args: { resource: "institutions", result_numbers: 10, city: "Gdańsk" } },
      { tool: "polon_search", args: { resource: "courses", result_numbers: 10, course_name: "historia" } },
    ],
  },
  {
    id: "pbn-humanistyka",
    source: "pbn",
    question: "Publikacje i osoby w PBN dla humanistyki cyfrowej (wymaga kluczy aplikacji).",
    steps: [
      {
        tool: "pbn_search_publications",
        args: { title: "humanistyka cyfrowa", year_from: 2018, year_to: 2025, page: 0, size: 5 },
        capture: { pbnId: '"id"\\s*:\\s*"([0-9a-f]{24})"' },
      },
      { tool: "pbn_get_publication", args: { publication_id: "$pbnId" } },
      { tool: "pbn_search_persons", args: { last_name: "Tokarski", page: 0, size: 5 } },
    ],
  },
  {
    id: "ludzie-etyka-ai",
    source: "ludzie",
    question: "Naukowcy od etyki sztucznej inteligencji oraz profil osoby o nazwisku Tokarski.",
    steps: [
      {
        tool: "ludzie_semantic_search",
        args: { full_query: "etyka sztucznej inteligencji", include_deceased: false },
      },
      {
        tool: "ludzie_search",
        args: { surname: "Tokarski", page: 0, size: 5, include_deceased: true },
        capture: { profile: '"profileId"\\s*:\\s*"([A-Za-z0-9]+)"' },
      },
      { tool: "ludzie_get_scientist", args: { profile_id: "$profile" } },
    ],
  },
  {
    id: "baztol-informatyka",
    source: "baztol",
    question: "Zasoby BazTOL z informatyki i karta jednego zasobu.",
    steps: [
      {
        tool: "baztol_search",
        args: { query: "mechanika", page: 1 },
      },
      {
        tool: "baztol_browse_domain",
        args: { domain_id: 34, page: 1 },
        capture: { resource: '(?:"resource_id"\\s*:\\s*|\\?id=)(\\d+)' },
      },
      { tool: "baztol_get_resource", args: { resource_id: "$resource:number" } },
    ],
  },
  {
    id: "sum-farmacja",
    source: "sum",
    question: "Katalog Biblioteki ŚUM: farmakologia, potem karta pierwszego zestawu.",
    steps: [
      {
        tool: "sum_aleph_find",
        args: { local_base: "SLA01", request: "wrd=farmakologia" },
        capture: { setNo: '"set_number"\\s*:\\s*"(\\d+)"' },
      },
      { tool: "sum_aleph_present", args: { set_no: "$setNo", set_entry: "000000001" } },
    ],
  },
  {
    id: "ppm-farmakologia",
    source: "ppm",
    question: "Polska Platforma Medyczna (ppm.edu.pl): publikacje z farmakologii na ŚUM i karta szczegółowa.",
    steps: [
      {
        tool: "ppm_search",
        args: { query: "farmakologia", resource_type: "publication", institution: "SUM", page: 1 },
        capture: { ppmId: '"id"\\s*:\\s*"([a-zA-Z0-9_-]+/[A-Za-z0-9_-]+)"' },
      },
      { tool: "ppm_get_record", args: { id: "$ppmId" } },
    ],
  },
  {
    id: "dane-zabytki",
    source: "dane",
    question: "Zbiór dane.gov.pl o zabytkach i lista jego zasobów.",
    steps: [
      {
        tool: "dane_search",
        args: { query: "rejestr zabytków", per_page: 5, page: 1, sort: "relevance" },
        capture: { dataset: '"data"\\s*:\\s*\\[\\s*\\{\\s*"id"\\s*:\\s*"(\\d+)"' },
      },
      { tool: "dane_get_dataset", args: { dataset_id: "$dataset:number" } },
    ],
  },
  {
    id: "bdl-malzenstwa",
    source: "bdl",
    question: "Liczba małżeństw i ludność: temat, zmienna, jednostka Wrocław i szereg danych.",
    steps: [
      { tool: "bdl_search_subjects", args: { name: "ludność", page: 0, page_size: 5, lang: "pl" } },
      {
        tool: "bdl_search_variables",
        args: { name: "małżeństwa", page: 0, page_size: 5, lang: "pl" },
        capture: { varId: '"id"\\s*:\\s*(\\d+)' },
      },
      { tool: "bdl_get_variable", args: { variable_id: "$varId:number", lang: "pl" } },
      {
        tool: "bdl_get_data_by_variable",
        args: { variable_id: "$varId:number", unit_level: 2, years: [2022, 2023], page: 0, page_size: 5, lang: "pl" },
      },
      {
        tool: "bdl_search_units",
        args: { name: "Wrocław", page: 0, page_size: 5, lang: "pl" },
        capture: { unitId: '"id"\\s*:\\s*"(\\d{7,14})"' },
      },
      {
        tool: "bdl_get_data_by_unit",
        args: { unit_id: "$unitId", variable_ids: ["$varId:number"], years: [2022], page: 0, page_size: 5, lang: "pl" },
      },
    ],
  },
  {
    id: "imgw-krakow",
    source: "imgw",
    question: "Aktualna pogoda, hydrologia, klimat i ostrzeżenia dla Krakowa.",
    steps: [
      { tool: "imgw_synop", args: { station_name: "krakow" } },
      { tool: "imgw_hydro", args: {} },
      { tool: "imgw_meteo", args: {} },
      { tool: "imgw_warnings", args: { type: "all" } },
    ],
  },
  {
    id: "isap-cyberbezpieczenstwo",
    source: "isap",
    question: "Ustawa o krajowym systemie cyberbezpieczeństwa i tekst ogłoszony.",
    steps: [
      {
        tool: "isap_search_acts",
        args: { title: "krajowym systemie cyberbezpieczeństwa", publisher: "DU", type: "Ustawa", limit: 3 },
        capture: {
          publisher: '"publisher"\\s*:\\s*"(DU|MP)"',
          year: '"year"\\s*:\\s*(\\d{4})',
          pos: '"pos"\\s*:\\s*(\\d+)',
        },
      },
      {
        tool: "isap_get_act",
        args: { eli: "$publisher/$year/$pos" },
        read: { url: "https://api.sejm.gov.pl/eli/acts/$publisher/$year/$pos/text.pdf", grep: "cyber" },
      },
    ],
  },
  {
    id: "eli-cyberbezpieczenstwo",
    source: "eli",
    question: "Ta sama ustawa przez eli.gov.pl.",
    steps: [
      {
        tool: "eli_search_acts",
        args: { title: "krajowym systemie cyberbezpieczeństwa", publisher: "DU", type: "Ustawa", limit: 3 },
        capture: {
          publisher: '"publisher"\\s*:\\s*"(DU|MP)"',
          year: '"year"\\s*:\\s*(\\d{4})',
          pos: '"pos"\\s*:\\s*(\\d+)',
        },
      },
      {
        tool: "eli_get_act",
        args: { eli: "$publisher/$year/$pos" },
        read: { url: "https://eli.gov.pl/api/acts/$publisher/$year/$pos/text.pdf", grep: "cyber" },
      },
    ],
  },
  {
    id: "saos-wypowiedzenie",
    source: "saos",
    question: "Orzeczenia o wypowiedzeniu umowy o pracę oraz słowniki sądów SAOS.",
    steps: [
      {
        tool: "saos_search_judgments",
        args: {
          all: "wypowiedzenie umowy o pracę",
          judgment_types: ["SENTENCE"],
          judgment_date_from: "2024-01-01",
          judgment_date_to: "2025-12-31",
          page_size: 10,
          page_number: 0,
        },
        capture: { judgment: '"id"\\s*:\\s*(\\d+)' },
      },
      { tool: "saos_get_judgment", args: { judgment_id: "$judgment:number" } },
      { tool: "saos_dump_services", args: {} },
      { tool: "saos_dump_common_courts", args: { page_size: 10, page_number: 0 } },
      { tool: "saos_dump_sc_chambers", args: { page_size: 10, page_number: 0 } },
      { tool: "saos_dump_judgments", args: { page_size: 10, page_number: 0 }, timeoutMs: 45_000 },
      { tool: "saos_dump_enrichments", args: { page_size: 10, page_number: 0 } },
    ],
  },
  {
    id: "bs-sejm-prawo-prasowe",
    source: "bs_sejm",
    question: "Prawo prasowe w katalogu Biblioteki Sejmowej.",
    steps: [
      {
        tool: "bs_sejm_search",
        args: { request: "prawo prasowe", local_base: "bis01", find_code: "WRD" },
        capture: {
          library: "doc_library=([A-Za-z0-9]+)",
          doc: "doc_number=(\\d+)",
        },
      },
      { tool: "bs_sejm_get_item", args: { doc_library: "$library", doc_number: "$doc" } },
    ],
  },
  {
    id: "pkn-dostepnosc",
    source: "pkn",
    question: "Normy PKN o dostępności cyfrowej.",
    steps: [{ tool: "pkn_search", args: { query: "dostępność cyfrowa", page: 1 } }],
  },
  {
    id: "wiedza-ppoz",
    source: "wiedza",
    question: "Norma o ochronie przeciwpożarowej w katalogu WIEDZA.",
    steps: [
      {
        tool: "wiedza_search_norms",
        args: { title: "ochrona przeciwpożarowa" },
        capture: { norm: "(PN(?:-EN)?(?:-ISO)?[\\s\\d:/.-]{4,40})" },
      },
      { tool: "wiedza_get_standard", args: { standard_number: "$norm" } },
    ],
  },
  {
    id: "wolne-lektury-lalka",
    source: "wolnelektury",
    question: "Lalka Prusa: taksonomia, filtr gatunku, książka i kolekcja.",
    steps: [
      { tool: "wolnelektury_search_books", args: { query: "lalka" } },
      { tool: "wolnelektury_list_taxonomy", args: { kind: "authors" } },
      {
        tool: "wolnelektury_filter_books",
        args: { author_slug: "boleslaw-prus", parent_only: true },
        capture: { slug: '"slug"\\s*:\\s*"(lalka[^"]*)"' },
      },
      {
        tool: "wolnelektury_get_book",
        args: { slug: "$slug" },
        readFromOutput: { pattern: "(https://wolnelektury\\.pl/media/book/txt/[^\"]+)", grep: "Wokulski" },
      },
      { tool: "wolnelektury_get_collection", args: { slug: "52-wolne-ksiazki" } },
    ],
  },
  {
    id: "ninateka-warszawa",
    source: "ninateka",
    question: "Materiał Ninateki o Warszawie i karta jednego VOD.",
    steps: [
      {
        tool: "ninateka_search",
        args: { keyword: "Warszawa", limit: 5, first_result: 0 },
        capture: { vod: '"id"\\s*:\\s*(\\d+)' },
      },
      { tool: "ninateka_get_vod", args: { vod_id: "$vod:number" } },
    ],
  },
  {
    id: "gapla-wajda",
    source: "gapla",
    question: "Plakat do filmu Andrzeja Wajdy.",
    steps: [
      {
        tool: "gapla_search",
        args: { q: "Wajda", typ: "rezyseria", page: 1 },
        capture: { poster: "plakat/(\\d+)" },
      },
      { tool: "gapla_get_poster", args: { poster_id: "$poster:number" } },
    ],
  },
  {
    id: "fototeka-wajda",
    source: "fototeka",
    question: "Kadry filmowe Wajdy w Fototece FINA.",
    steps: [
      {
        tool: "fototeka_search",
        args: { query: "Wajda", page: 1, per_page: 5 },
        capture: { photo: "/foto/view/(\\d+)" },
      },
      { tool: "fototeka_get_photo", args: { photo_id: "$photo:number" } },
    ],
  },
  {
    id: "filmpolski-zanussi",
    source: "filmpolski",
    question: "Filmografia Krzysztofa Zanussiego.",
    steps: [
      {
        tool: "filmpolski_search",
        args: { query: "Zanussi", match_mode: "fragment" },
        capture: { item: '"id"\\s*:\\s*"(\\d+)"' },
      },
      { tool: "filmpolski_get_item", args: { item_id: "$item:number" } },
    ],
  },
  {
    id: "fototeka-slaska-nikisz",
    source: "fototekaslaska",
    question: "Zdjęcia z Opola w Fototece Śląskiej.",
    steps: [
      {
        tool: "fototekaslaska_search",
        args: { query: "Opole", field: "place", page: 1 },
        capture: { slug: '"slug"\\s*:\\s*"([^"]+)"' },
      },
      { tool: "fototekaslaska_get_photo", args: { slug: "$slug" } },
    ],
  },
  {
    id: "fn-repo-pkf",
    source: "fn_repo",
    question: "Polska Kronika Filmowa: szukanie, karta węzła, indeks na A i rodzaj dokumentalny.",
    steps: [
      {
        tool: "fn_repo_search",
        args: { query: "Polska Kronika Filmowa" },
        capture: { node: '(?:node/|"node_id"\\s*:\\s*)(\\d+)' },
      },
      { tool: "fn_repo_get_node", args: { node_id: "$node:number" } },
      { tool: "fn_repo_film_index", args: { letter: "A" } },
      { tool: "fn_repo_browse_kind", args: { kind: "dokumentalny" } },
    ],
  },
  {
    id: "nac-powstanie",
    source: "nac",
    question: "Digitalizacja i powstanie warszawskie w serwisie NAC oraz kanał aktualności.",
    steps: [
      {
        tool: "nac_news_rss",
        args: {},
        capture: { rssPost: "[?&]p=(\\d+)" },
      },
      {
        tool: "nac_site_search",
        args: { query: "powstanie warszawskie", per_page: 5 },
        capture: { pageId: '"id"\\s*:\\s*(\\d+)' },
      },
      { tool: "nac_get_post", args: { post_id: "$rssPost:number" } },
      { tool: "nac_get_page", args: { page_id: "$pageId:number" } },
    ],
  },
  {
    id: "pauart-matejko",
    source: "pauart",
    question: "Dzieło Jana Matejki w PAUart.",
    steps: [
      {
        tool: "pauart_search",
        args: { query: "Matejko", page: 1 },
        capture: { art: '"id"\\s*:\\s*"([A-Z0-9_]+)"' },
      },
      { tool: "pauart_get_artwork", args: { artwork_id: "$art" } },
    ],
  },
  {
    id: "blz-biblioteki",
    source: "blz",
    question: "Legalne źródła: kategorie, biblioteka cyfrowa i karta jednego wpisu.",
    steps: [
      { tool: "blz_listing_categories", args: {} },
      {
        tool: "blz_search",
        args: { query: "biblioteka cyfrowa", page: 1 },
        capture: { listing: '"id"\\s*:\\s*(\\d+)' },
      },
      { tool: "blz_get_listing", args: { listing_id: "$listing:number" } },
    ],
  },
  {
    id: "dokumenty-slaska-katalog",
    source: "dokumenty_slaska",
    question: "Średniowieczny katalog Dokumentów Śląska i jedna strona indeksu.",
    steps: [
      { tool: "dokumenty_slaska_medieval_catalog", args: {} },
      { tool: "dokumenty_slaska_get_page", args: { path: "indeks 1200.html" } },
    ],
  },
  {
    id: "jbc-kochanowski",
    source: "jbc",
    question: "Znajdź metadane i adres skanu Trenów Kochanowskiego w Jagiellońskiej Bibliotece Cyfrowej.",
    steps: [
      {
        tool: "jbc_search",
        args: { query: "Kochanowski Treny", page: 1, size: 3 },
        capture: { element: '"elementId"\\s*:\\s*"(\\d+)"' },
        timeoutMs: 45_000,
      },
      {
        tool: "jbc_get_publication",
        args: { id: "$element" },
        timeoutMs: 45_000,
      },
    ],
  },
  {
    id: "bcuwr-lumen-confessorum",
    source: "bcuwr",
    question: "Znajdź Lumen confessorum w Bibliotece Cyfrowej Uniwersytetu Wrocławskiego i pobierz metadane wydania.",
    steps: [
      {
        tool: "bcuwr_search",
        args: { query: "Lumen confessorum", size: 2 },
        capture: { edition: '"id"\\s*:\\s*"(\\d+)"' },
      },
      { tool: "bcuwr_get_record", args: { id: "$edition" } },
    ],
  },
  {
    id: "sbc-slask",
    source: "sbc",
    question: "Wydawnictwa o przemyśle Górnego Śląska w Śląskiej Bibliotece Cyfrowej.",
    steps: [
      {
        tool: "sbc_search",
        args: { query: "Górny Śląsk przemysł", page: 1, size: 3 },
        capture: { element: '"elementId"\\s*:\\s*"(\\d+)"' },
        timeoutMs: 45_000,
      },
      { tool: "sbc_get_publication", args: { id: "$element" }, timeoutMs: 45_000 },
    ],
  },
  {
    id: "fbc-mickiewicz",
    source: "fbc",
    question: "Pan Tadeusz Mickiewicza w Federacji Bibliotek Cyfrowych.",
    steps: [
      {
        tool: "fbc_search",
        args: { query: "Mickiewicz Pan Tadeusz", page: 1, size: 3 },
        capture: { element: '"elementId"\\s*:\\s*"([^"]+)"' },
        timeoutMs: 45_000,
      },
      { tool: "fbc_get_record", args: { id: "$element" }, timeoutMs: 45_000 },
    ],
  },
  {
    id: "pbm-moniuszko",
    source: "pbm",
    question: "Nuty i hasło encyklopedyczne Stanisława Moniuszki.",
    steps: [
      {
        tool: "pbm_search",
        args: { query: "Moniuszko", section: "scores", page: 1, per_page: 5 },
        capture: { art: "/art/(\\d+)" },
      },
      { tool: "pbm_get_item", args: { id: "$art", kind: "art" } },
      { tool: "pbm_search", args: { query: "Moniuszko", section: "encyclopedia", page: 1, per_page: 3 } },
      { tool: "pbm_search", args: { query: "Moniuszko", section: "photos", page: 1, per_page: 3 } },
    ],
  },
  {
    id: "swa-krakow-asc",
    source: "swa",
    question: "Akta stanu cywilnego Krakowa w Szukaj w Archiwach.",
    steps: [
      {
        tool: "swa_search",
        args: { query: "Akta stanu cywilnego Kraków" },
        capture: { unit: "/jednostka/-/jednostka/(\\d+)" },
      },
      { tool: "swa_get_unit", args: { id: "$unit", kind: "jednostka" } },
    ],
  },
  {
    id: "ank-akta-miasta-krakowa",
    source: "ank",
    question: "Gdzie znaleźć cyfrowe kopie Akt miasta Krakowa z zasobu ANK?",
    steps: [
      {
        tool: "ank_search",
        args: { query: "Akta miasta Krakowa", limit: 3 },
        capture: { fonds: '"id"\\s*:\\s*"(\\d+/\\d+(?:/\\d+)?)"' },
      },
      { tool: "ank_get_fonds", args: { id: "$fonds" } },
    ],
  },
  {
    id: "karta-archiwa-spoleczne",
    source: "karta",
    question: "Przejrzyj metadane kolekcji Archiwa społeczne Ośrodka KARTA i pobierz opis pierwszego rekordu.",
    steps: [
      {
        tool: "karta_list_records",
        args: { set: "KARTADigitalLibrary:BCOK:AOP" },
        capture: { record: "<identifier>oai:dlibra\\.karta\\.org\\.pl:(\\d+)</identifier>" },
      },
      { tool: "karta_get_record", args: { id: "$record" } },
    ],
  },
  {
    id: "niw-krs-wosp",
    source: "niw_opp",
    question: "Odszukaj WOŚP w wykazie NIW i pobierz dane organizacji po numerze KRS.",
    steps: [
      {
        tool: "niw_opp_search",
        args: { query: "Wielka Orkiestra Świątecznej Pomocy", city: "Warszawa", limit: 2 },
        capture: { krs: '"krs"\\s*:\\s*"(\\d{10})"' },
      },
      { tool: "krs_get_organization", args: { id: "$krs" } },
    ],
  },
  {
    id: "krs-odpis-wosp",
    source: "krs",
    question: "Sprawdź dane organizacji WOŚP w rejestrze stowarzyszeń i fundacji KRS.",
    steps: [{ tool: "krs_get_organization", args: { id: "0000030897" } }],
  },
  {
    id: "krs-odpis-orlen",
    source: "krs",
    question: "Jaki kapitał i przedmiot działalności ma ORLEN według KRS?",
    steps: [{ tool: "krs_get_organization", args: { id: "0000028860" } }],
  },
  {
    id: "gwa-kowalski",
    source: "gwa",
    question: "Osoby o nazwisku Kowalski w Genealogii w Archiwach.",
    steps: [
      { tool: "gwa_search", args: { query: "Kowalski", query_type: "PERSON", page: 1 }, timeoutMs: 45_000 },
    ],
  },
  {
    id: "plock-zielinski",
    source: "plock_genea",
    question: "Metryki nazwiska Zieliński w bazie GENEA AP Płock.",
    steps: [
      { tool: "plock_genea_search", args: { query: "Zieliński", max_rows: 15 }, timeoutMs: 90_000 },
    ],
  },
  {
    id: "ekartoteka-nowak",
    source: "ekartoteka",
    question: "Karty meldunkowe Nowaków w Poznaniu.",
    steps: [
      {
        tool: "ekartoteka_search",
        args: { query: "Nowak", search_mode: "exact", page: 1 },
        readFromOutput: { pattern: "(https://photos\\.szukajwarchiwach\\.gov\\.pl/[^\\s\"']+)" },
      },
    ],
  },
  {
    id: "powstanie-wielkopolskie",
    source: "archiwum_powstania",
    question: "Biogram powstańca wielkopolskiego o nazwisku Kowalski.",
    steps: [
      {
        tool: "archiwum_powstania_search",
        args: { query: "Kowalski" },
        capture: { path: "\\[([^\\]]*(?:record|person)[^\\]]*)\\]|(/pl/record\\?[^\\s\"]+)" },
      },
      { tool: "archiwum_powstania_get_record", args: { id: "$path" } },
    ],
  },
  {
    id: "warszawa-rha",
    source: "warszawa_ap",
    question: "Firma Wedel w Rejestrze Handlowym AP Warszawa oraz indeks metrykalny Grodziska.",
    steps: [
      { tool: "warszawa_ap_search", args: { query: "Wedel", database: "rha", kryterium_rha: "firma" } },
      { tool: "warszawa_ap_search", args: { query: "Kowalski", database: "grodzisk", imie: "Jan" } },
    ],
  },
  {
    id: "zamosc-ludnosc",
    source: "zamosc_ap",
    question: "Mieszkańcy Zamościa o nazwisku Kowalski.",
    steps: [{ tool: "zamosc_ap_search", args: { query: "Kowalski" } }],
  },
  {
    id: "jency-kowalski",
    source: "archiwa_jency",
    question: "Jeniec wojenny o nazwisku Kowalski i jego karta.",
    steps: [
      {
        tool: "archiwa_jency_search",
        args: { query: "Kowalski", page: 1 },
        capture: { jeniec: '"id"\\s*:\\s*"?(\\d+)"?|/jency-baza-danych/(\\d+)' },
      },
      { tool: "archiwa_jency_get_record", args: { id: "$jeniec" } },
    ],
  },
  {
    id: "dziedzictwo-polonika",
    source: "archiwa_dziedzictwo",
    question: "Polonika związane z Warszawą w bazie Dziedzictwo.",
    steps: [
      {
        tool: "archiwa_dziedzictwo_search",
        args: { query: "Warszawa", page: 1 },
        capture: { rec: '"id"\\s*:\\s*"?(\\d+)"?|/ndap-entry/(\\d+)' },
      },
      { tool: "archiwa_dziedzictwo_get_record", args: { id: "$rec" } },
    ],
  },
  {
    id: "straty-kowalski",
    source: "straty",
    question: "Osoba represjonowana Jan Kowalski, ur. w Warszawie, i jej ankieta.",
    steps: [
      {
        tool: "straty_search",
        args: { query: "Kowalski", imie: "Jan", miejsce_urodzenia: "Warszawa" },
        capture: { person: "\\bid(\\d{3,})" },
      },
      { tool: "straty_get_person", args: { id: "$person" } },
    ],
  },
  {
    id: "agad-lwow-dorpat",
    source: "agad",
    question: "Gminy żydowskie Lwowa (Michalewicz) i Polacy na uniwersytecie w Dorpacie.",
    steps: [
      { tool: "agad_search", args: { query: "Lwów", collection: "michalewicz" }, timeoutMs: 60_000 },
      { tool: "agad_search", args: { query: "Kowalski", collection: "szukaj", zbior: 45 } },
    ],
  },
  {
    id: "postdiploma-ryga",
    source: "postdiploma",
    question: "Studenci Politechniki Ryskiej o nazwisku Kowalski.",
    steps: [
      { tool: "postdiploma_search", args: { query: "Kowalski", dataset: "ryga" }, timeoutMs: 45_000 },
    ],
  },
  {
    id: "lublin-meldunki",
    source: "lublin_ap",
    question: "Kowalskich w księgach meldunkowych Lublina.",
    steps: [
      { tool: "lublin_ap_search", args: { query: "Kowalski", city: "lublin", imie: "Jan" } },
    ],
  },
  {
    id: "opole-lewin",
    source: "opole_ap",
    question: "Ewidencja AP Opole dla nazwiska Lewin.",
    steps: [{ tool: "opole_ap_search", args: { query: "Lewin" } }],
  },
  {
    id: "piotrkow-indeksy",
    source: "piotrkow_ap",
    question: "Indeksy metrykalne AP Piotrków Trybunalski i jeden wykaz PDF.",
    steps: [
      {
        tool: "piotrkow_ap_search",
        args: { query: "metryk" },
        readFromOutput: { pattern: "(https://www\\.piotrkow-tryb\\.ap\\.gov\\.pl/index\\.php\\?c=getfile&id=\\d+)" },
      },
    ],
  },
  {
    id: "krakow-od-bezrobotni",
    source: "krakow_od",
    question: "Bezrobotni i oferty pracy od 2023 roku: zbiór, jego tabele API i wiersze danych z API.",
    steps: [
      {
        tool: "krakow_od_search",
        args: { query: "bezrobotni oferty pracy", page: 1 },
        capture: { slug: '"slug"\\s*:\\s*"(bezrobotni[^"]+)"' },
      },
      { tool: "krakow_od_get_dataset", args: { slug: "$slug", include_data: true } },
      {
        tool: "krakow_od_fetch_api",
        args: { api_url: "https://api.um.krakow.pl/opendata-przedsiebiorczosc-i-nauka/v1/bezrobotni", limit: 5 },
      },
    ],
  },
  {
    id: "krakow-msip-dzielnice",
    source: "krakow_msip",
    question: "Dzielnice administracyjne: katalog MSIP, karta zbioru, usługi ArcGIS i zapytanie do warstwy dzielnic.",
    steps: [
      {
        tool: "krakow_msip_search",
        args: { query: "dzielnice", page: 1 },
        capture: { ds: '"dataset_id"\\s*:\\s*(1483)' },
      },
      { tool: "krakow_msip_get_dataset", args: { dataset_id: "$ds:number" } },
      { tool: "krakow_msip_list_services", args: { folder: "Pobieranie" } },
      {
        tool: "krakow_msip_query_layer",
        args: { service: "Pobieranie/Dzielnice", layer_id: 0, where: "1=1", result_record_count: 5, server: "msip3", return_geometry: false },
      },
    ],
  },
  {
    id: "krakow-strategia-raport",
    source: "krakow_strategia",
    question: "Raport o stanie gminy: spis Banku Informacji, wyszukiwanie raportów i treść artykułu z załącznikami.",
    steps: [
      { tool: "krakow_strategia_list_bank", args: {} },
      {
        tool: "krakow_strategia_search",
        args: { query: "raport o stanie gminy", page: 1 },
        capture: { art: '"id"\\s*:\\s*(253584)' },
      },
      { tool: "krakow_strategia_get_article", args: { id: "$art" } },
    ],
  },
  {
    id: "nbp-euro-i-zloto",
    source: "nbp",
    question: "Jak zmieniał się kurs euro w ostatnich notowaniach i ile kosztuje gram złota?",
    steps: [
      { tool: "nbp_get_rates", args: { id: "EUR", last: 5 } },
      { tool: "nbp_get_gold", args: { last: 5 } },
    ],
  },
  {
    id: "gios-powietrze-w-gdansku",
    source: "gios",
    question: "Jakie jest teraz powietrze na stacjach w Gdańsku?",
    steps: [
      {
        tool: "gios_search_stations",
        args: { query: "Gdańsk", limit: 3 },
        capture: { station: '"get_record"\\s*:\\s*"gios:(\\d+)"' },
      },
      { tool: "gios_get_air_quality", args: { id: "$station:number", hours: 3 } },
    ],
  },
  {
    id: "eurostat-bezrobocie",
    source: "eurostat",
    question: "Stopa bezrobocia w Polsce i Niemczech w ostatnich latach według Eurostatu.",
    steps: [
      {
        tool: "eurostat_search_datasets",
        args: { query: "unemployment by sex and age annual" },
        capture: { code: '"get_record"\\s*:\\s*"eurostat:(une_rt_a)"' },
      },
      { tool: "eurostat_get_data", args: { id: "$code", geo: "PL,DE", dimensions: { sex: "T", age: "Y15-74", unit: "PC_ACT" } } },
    ],
  },
  {
    id: "vat-ministerstwo-finansow",
    source: "vat",
    question: "Czy rachunek należy do Ministerstwa Finansów i jaki ma ono status VAT?",
    steps: [
      { tool: "vat_get_entity", args: { id: "5260250274" } },
      { tool: "vat_check_account", args: { id: "5260250274", account: "59101010100075912222000000" } },
    ],
  },
  {
    id: "re3data-oceanografia",
    source: "re3data",
    question: "Które polskie repozytoria udostępniają dane oceanograficzne?",
    steps: [
      {
        tool: "re3data_search",
        args: { query: "oceanography" },
        capture: { repo: '"get_record"\\s*:\\s*"re3data:(r3d\\d+)"' },
      },
      { tool: "re3data_get_repository", args: { id: "$repo" } },
    ],
  },
  {
    id: "europeana-kopernik",
    source: "europeana",
    question: "Jakie obiekty związane z Mikołajem Kopernikiem opisuje Europeana?",
    steps: [
      {
        tool: "europeana_search",
        args: { query: "Copernicus", rows: 3 },
        capture: { item: '"get_record"\\s*:\\s*"europeana:([^"]+)"' },
      },
      { tool: "europeana_get_record", args: { id: "$item" } },
    ],
  },
  {
    id: "polona-lalka",
    source: "polona",
    question: "Jakie zdigitalizowane wydania Lalki Prusa ma Polona i jaki mają status praw?",
    steps: [
      {
        tool: "polona_search",
        args: { query: "Lalka Prus", limit: 3 },
        capture: { item: '"get_record"\\s*:\\s*"polona:([^"]+)"' },
      },
      { tool: "polona_get_item", args: { id: "$item" } },
    ],
  },
  {
    id: "mnk-wyspianski",
    source: "mnk",
    question: "Jakie prace Wyspiańskiego ma Muzeum Narodowe w Krakowie?",
    steps: [
      {
        tool: "mnk_search",
        args: { query: "Wyspiański", limit: 3 },
        capture: { item: '"get_record"\\s*:\\s*"mnk:(\\d+)"' },
      },
      { tool: "mnk_get_object", args: { id: "$item:number" } },
    ],
  },
  {
    id: "mnw-matejko",
    source: "mnw",
    question: "Jakie obrazy Matejki ma Muzeum Narodowe w Warszawie?",
    steps: [
      {
        tool: "mnw_search",
        args: { query: "Matejko", limit: 3 },
        capture: { item: '"get_record"\\s*:\\s*"mnw:(\\d+)"' },
      },
      { tool: "mnw_get_object", args: { id: "$item:number" } },
    ],
  },
  {
    id: "imslp-chopin",
    source: "imslp",
    question: "Gdzie znaleźć nuty nokturnów Chopina?",
    steps: [
      {
        tool: "imslp_search",
        args: { query: "Chopin nocturne", limit: 3 },
        capture: { item: '"get_record"\\s*:\\s*"imslp:([^"]+)"' },
      },
      { tool: "imslp_get_work", args: { id: "$item" } },
    ],
  },
  {
    id: "kvk-lalka",
    source: "kvk",
    question: "W których katalogach bibliotek jest Lalka Prusa?",
    steps: [
      { tool: "kvk_search", args: { query: "lalka prus", limit: 3 } },
    ],
  },
  {
    id: "katalog-bn-wzorce-szymborska",
    source: "katalog_bn",
    question: "Jaką formę nazwy i dane o osobie podaje rekord wzorcowy BN dla Szymborskiej?",
    steps: [
      { tool: "katalog_bn_authorities", args: { name: "Szymborska", limit: 3 } },
    ],
  },
  {
    id: "sejm-akcyza",
    source: "sejm",
    question: "Na jakim etapie są najnowsze projekty o podatku akcyzowym?",
    steps: [
      {
        tool: "sejm_search",
        args: { query: "akcyz", limit: 3 },
        capture: { item: '"get_record"\\s*:\\s*"sejm:([^"]+)"' },
      },
      { tool: "sejm_get_record", args: { id: "$item" } },
    ],
  },
  {
    id: "dzienniki-uzdrowiska",
    source: "dzienniki",
    question: "Jakie uchwały o uzdrowiskach ogłoszono w dolnośląskim dzienniku urzędowym?",
    steps: [
      {
        tool: "dzienniki_search",
        args: { query: "uzdrowiskow", wojewodztwo: "dolnośląskie", limit: 3 },
        capture: { item: '"get_record"\\s*:\\s*"dzienniki:([^"]+)"' },
      },
      { tool: "dzienniki_get_act", args: { eli: "$item" } },
    ],
  },
  {
    id: "dspace-migracja",
    source: "dspace",
    question: "Jakie prace o migracji są w repozytorium Uniwersytetu Rzeszowskiego i które mają plik?",
    steps: [
      {
        tool: "dspace_search",
        args: { query: "migracja", repozytorium: "ur", limit: 3 },
        capture: { item: '"get_record"\\s*:\\s*"dspace:([^"]+)"' },
      },
      { tool: "dspace_get_item", args: { id: "$item" } },
    ],
  },
  {
    id: "dvuw-baltyk",
    source: "dvuw",
    question: "Jakie dane badawcze UW dotyczą Bałtyku?",
    steps: [
      {
        tool: "dvuw_search",
        args: { query: "Baltic", limit: 3 },
        capture: { item: '"get_record"\\s*:\\s*"dvuw:([^"]+)"' },
      },
      { tool: "dvuw_get_dataset", args: { id: "$item" } },
    ],
  },
  {
    id: "dbw-pracujacy-bael",
    source: "dbw",
    question: "Ilu było pracujących w Polsce w 2019 r. według BAEL?",
    steps: [
      { tool: "dbw_search_variables", args: { query: "pracujący BAEL", limit: 3 }, timeoutMs: 90_000 },
      { tool: "dbw_get_data", args: { id: "1/221", rok: 2019, filtr: "Polska ogółem", limit: 5 }, timeoutMs: 90_000 },
    ],
  },
  {
    id: "smup-odpady-zabierzow",
    source: "smup",
    question: "Jaki odsetek odpadów biodegradowalnych zbiera selektywnie gmina Zabierzów?",
    steps: [
      { tool: "smup_search", args: { query: "odpady", limit: 5 } },
      { tool: "smup_get", args: { id: 201, jednostka: "Zabierzów" } },
    ],
  },
  {
    id: "bzp-biblioteki",
    source: "bzp",
    question: "Jakie ostatnio ogłoszono zamówienia dotyczące bibliotek i co zawiera jedno z nich?",
    steps: [
      { tool: "bzp_search", args: { query: "bibliot", limit: 3 }, capture: { item: '"get_record"\\s*:\\s*"bzp:([^"]+)"' } },
      { tool: "bzp_get_notice", args: { id: "$item" } },
    ],
  },
  {
    id: "ted-polskie-firmy-za-granica",
    source: "ted",
    question: "Jakie zagraniczne przetargi na tabor wygrała ostatnio Pesa?",
    steps: [
      { tool: "ted_search", args: { wykonawca: "Pesa Bydgoszcz", kraj: "ALL", typ: "wynik", limit: 3 }, capture: { item: '"get_record"\\s*:\\s*"ted:([^"]+)"' } },
      { tool: "ted_get_notice", args: { id: "$item" } },
    ],
  },
  {
    id: "bk-oprogramowanie",
    source: "bk",
    question: "Jakie firmy i uczelnie szukają teraz dostawcy oprogramowania w projektach unijnych?",
    steps: [
      { tool: "bk_search", args: { query: "oprogramowanie", limit: 3 }, capture: { item: '"get_record"\\s*:\\s*"bk:([^"]+)"' } },
      { tool: "bk_get_announcement", args: { id: "$item" } },
    ],
  },
  {
    id: "eureka-ulga-br",
    source: "eureka",
    question: "Jak skarbówka interpretuje ostatnio ulgę badawczo-rozwojową?",
    steps: [
      { tool: "eureka_search", args: { query: "ulga badawczo-rozwojowa", typ: "interpretacja_indywidualna", limit: 3 }, capture: { item: '"get_record"\\s*:\\s*"eureka:([^"]+)"' } },
      { tool: "eureka_get_document", args: { id: "$item" } },
    ],
  },
  {
    id: "eurlex-rodo",
    source: "eurlex",
    question: "Co mówi rozporządzenie 2016/679?",
    steps: [
      { tool: "eurlex_search", args: { query: "2016/679" }, capture: { item: '"get_record"\\s*:\\s*"eurlex:([^"]+)"' } },
      { tool: "eurlex_get_act", args: { id: "$item" } },
    ],
  },
  {
    id: "cordis-agh",
    source: "cordis",
    question: "W jakich projektach UE uczestniczy ostatnio AGH i jaki ma budżet?",
    steps: [
      { tool: "cordis_search", args: { organizacja: "Akademia Górniczo-Hutnicza", sort: "najnowsze", limit: 3 }, capture: { item: '"get_record"\\s*:\\s*"cordis:([^"]+)"' } },
      { tool: "cordis_get_project", args: { id: "$item" } },
    ],
  },
  {
    id: "ncn-grafen",
    source: "ncn",
    question: "Jakie projekty NCN dotyczą grafenu i ile dostał jeden z nich?",
    steps: [
      { tool: "ncn_search", args: { query: "grafen", limit: 3 }, capture: { item: '"get_record"\\s*:\\s*"ncn:([^"]+)"' } },
      { tool: "ncn_get_project", args: { id: "$item" } },
    ],
  },
  {
    id: "nfz-umowy",
    source: "nfz",
    question: "Jakie umowy z NFZ mają małopolskie szpitale i co obejmuje jedna z nich?",
    steps: [
      { tool: "nfz_search", args: { typ: "umowy", query: "Szpital", wojewodztwo: "06", limit: 3 }, capture: { item: '"get_record"\\s*:\\s*"nfz:([^"]+)"' } },
      { tool: "nfz_get_record", args: { id: "$item" } },
    ],
  },
  {
    id: "sudop-nip",
    source: "sudop",
    question: "Jaką pomoc publiczną dostała spółka o podanym NIP?",
    steps: [
      { tool: "sudop_search", args: { query: "5260250995", limit: 3 }, timeoutMs: 90_000 },
    ],
  },
  {
    id: "rpl-apap",
    source: "rpl",
    question: "Jaki lek kryje się pod nazwą Apap i gdzie jest jego ulotka?",
    steps: [
      { tool: "rpl_search", args: { query: "apap", limit: 3 } },
    ],
  },
  {
    id: "gugik-dzialka",
    source: "gugik",
    question: "Na której działce stoi budynek Rynek Główny 1 w Krakowie?",
    steps: [
      { tool: "gugik_geocode", args: { query: "Kraków, Rynek Główny 1", limit: 1 }, capture: { item: '"get_record"\\s*:\\s*"gugik:([^"]+)"' } },
      { tool: "gugik_get_parcel", args: { id: "$item" } },
    ],
  },
  {
    id: "bip-zabierzow-odpady",
    source: "bip",
    question: "Co gmina Zabierzów publikuje w BIP o odbiorze odpadów komunalnych?",
    steps: [
      { tool: "bip_find_institution", args: { query: "Zabierzów", limit: 3 } },
      { tool: "bip_search", args: { query: "odpady komunalne", jednostka: "1206162", limit: 3 }, capture: { item: '"get_record"\\s*:\\s*"bip:([^"]+)"' } },
      { tool: "bip_get", args: { id: "$item", max_chars: 4000 } },
    ],
  },
  {
    id: "ssdip-odpady",
    source: "ssdip",
    question: "Jakie małe jednostki publiczne ogłaszają zamówienia na odbiór odpadów?",
    steps: [
      { tool: "ssdip_search", args: { query: "odpady", rodzaj: "zamowienia" } },
    ],
  },
  {
    id: "gugik-uslugi-zabierzow",
    source: "gugik",
    question: "Gdzie są usługi mapowe planów miejscowych gminy Zabierzów?",
    steps: [{ tool: "gugik_find_services", args: { jednostka: "Zabierzów", temat: "plan" } }],
  },
  {
    id: "urbanistyka-zabierzow",
    source: "urbanistyka",
    question: "Jakie plany miejscowe ma Zabierzów w Rejestrze Urbanistycznym i jakie uchwały za nimi stoją?",
    steps: [
      { tool: "urbanistyka_search", args: { jednostka: "Zabierzów", rodzaj: "mpzp", limit: 3 }, capture: { item: '"get_record"\\s*:\\s*"urbanistyka:([^"]+)"' } },
      { tool: "urbanistyka_get", args: { id: "$item" } },
    ],
  },
  {
    id: "gdos-bartek",
    source: "gdos",
    question: "Gdzie chronione są drzewa o nazwie Bartek?",
    steps: [
      { tool: "gdos_search", args: { query: "Bartek", typ: "pomniki_przyrody", limit: 3 } },
    ],
  },
  {
    id: "nid-niedzica",
    source: "nid",
    question: "Kiedy zamek w Niedzicy wpisano do rejestru zabytków?",
    steps: [
      { tool: "nid_search", args: { query: "zamek", miejscowosc: "Niedzica", limit: 3 }, timeoutMs: 150_000 },
    ],
  },
  {
    id: "clarin-biblioteka",
    source: "clarin",
    question: "Jak słowa biblioteka używano w dawnym dramacie?",
    steps: [
      { tool: "clarin_list_corpora", args: {} },
      { tool: "clarin_search", args: { query: "biblioteka", corpus: "dramat_dawny", limit: 3 } },
    ],
  },
  {
    id: "wikihum-luzna",
    source: "wikihum",
    question: "Do jakich jednostek należała Łużna?",
    steps: [
      { tool: "wikihum_search", args: { query: "Łużna", limit: 3 }, capture: { item: '"get_record"\\s*:\\s*"wikihum:([^"]+)"' } },
      { tool: "wikihum_get_entity", args: { id: "$item" } },
    ],
  },
  {
    id: "ceidg-informatyk-krakow",
    source: "ceidg",
    question: "Jakie jednoosobowe firmy informatyczne działają w Krakowie?",
    steps: [
      {
        tool: "ceidg_search",
        args: { miasto: "Kraków", pkd: "6201Z", status: "AKTYWNY", limit: 3 },
        capture: { firm: '"get_record"\\s*:\\s*"ceidg:([0-9A-Fa-f-]{36})"' },
      },
      { tool: "ceidg_get_company", args: { id: "$firm" } },
    ],
  },
  {
    id: "uprp-rower",
    source: "uprp",
    question: "Jakie zgłoszenia w Urzędzie Patentowym dotyczą roweru?",
    steps: [{ tool: "uprp_search", args: { query: "rower", limit: 3 } }],
  },
  {
    id: "uprp-numer",
    source: "uprp",
    question: "Jakie dane ma przedmiot ochrony o numerze z wyszukiwania?",
    steps: [
      {
        tool: "uprp_search",
        args: { numer_zgloszenia: "P.4", limit: 1 },
        // Pole z przykładu w oficjalnej instrukcji API e-Wyszukiwarka (rozdz. 2); bez klucza nie sprawdzone na żywo.
        capture: { number: "<extidappli>\\s*([^<\\s]+)\\s*<" },
      },
      { tool: "uprp_get_record", args: { id: "$number" } },
    ],
  },
  {
    id: "rspo-niedzica",
    source: "rspo",
    question: "Jakie szkoły działają w Niedzicy?",
    steps: [{ tool: "rspo_search", args: { query: "Niedzica", limit: 5 } }],
  },
];

export function toolsUsedByScenarios(scenarios: Scenario[] = SCENARIOS): Set<string> {
  const names = new Set<string>();
  for (const scenario of scenarios) {
    for (const step of scenario.steps) names.add(step.tool);
  }
  return names;
}
