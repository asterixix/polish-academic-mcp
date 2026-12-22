import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const targetVersion = "1.6.0";
const expectedToolNames = [
  "agad_search",
  "agh_get_item",
  "agh_search",
  "amu_get_item",
  "amu_search",
  "ank_get_fonds",
  "ank_search",
  "archiwa_dziedzictwo_get_record",
  "archiwa_dziedzictwo_search",
  "archiwa_jency_get_record",
  "archiwa_jency_search",
  "archiwum_powstania_get_record",
  "archiwum_powstania_search",
  "arxiv_get_paper",
  "arxiv_search",
  "baztol_browse_domain",
  "baztol_get_resource",
  "baztol_search",
  "bcuwr_get_record",
  "bcuwr_search",
  "bdl_get_data_by_unit",
  "bdl_get_data_by_variable",
  "bdl_get_variable",
  "bdl_search_subjects",
  "bdl_search_units",
  "bdl_search_variables",
  "bip_find_institution",
  "bip_get",
  "bip_search",
  "bk_get_announcement",
  "bk_search",
  "blz_get_listing",
  "blz_listing_categories",
  "blz_search",
  "bn_get_article",
  "bn_search_articles",
  "bn_search_publications",
  "bs_sejm_get_item",
  "bs_sejm_search",
  "bzp_get_notice",
  "bzp_search",
  "ceidg_get_company",
  "ceidg_search",
  "clarin_list_corpora",
  "clarin_search",
  "cordis_get_project",
  "cordis_search",
  "core_get_work",
  "core_search",
  "dane_get_dataset",
  "dane_search",
  "dbw_get_data",
  "dbw_search_variables",
  "dokumenty_slaska_get_page",
  "dokumenty_slaska_medieval_catalog",
  "dspace_get_item",
  "dspace_search",
  "dvuw_get_dataset",
  "dvuw_search",
  "dzienniki_get_act",
  "dzienniki_search",
  "ekartoteka_search",
  "eli_get_act",
  "eli_search_acts",
  "eureka_get_document",
  "eureka_search",
  "eurlex_get_act",
  "eurlex_search",
  "europeana_get_record",
  "europeana_search",
  "eurostat_get_data",
  "eurostat_search_datasets",
  "f1000_get_article",
  "f1000_search",
  "fbc_get_record",
  "fbc_search",
  "filmpolski_get_item",
  "filmpolski_search",
  "fn_repo_browse_kind",
  "fn_repo_film_index",
  "fn_repo_get_node",
  "fn_repo_search",
  "fototeka_get_photo",
  "fototeka_search",
  "fototekaslaska_get_photo",
  "fototekaslaska_search",
  "gapla_get_poster",
  "gapla_search",
  "gdos_search",
  "gios_get_air_quality",
  "gios_search_stations",
  "gugik_find_services",
  "gugik_geocode",
  "gugik_get_parcel",
  "gwa_search",
  "icm_get_item",
  "icm_search",
  "imgw_hydro",
  "imgw_meteo",
  "imgw_synop",
  "imgw_warnings",
  "imslp_get_work",
  "imslp_search",
  "isap_get_act",
  "isap_search_acts",
  "jbc_get_publication",
  "jbc_search",
  "karta_get_record",
  "karta_list_records",
  "katalog_bn_authorities",
  "katalog_bn_get_record",
  "katalog_bn_search",
  "krakow_msip_get_dataset",
  "krakow_msip_list_services",
  "krakow_msip_query_layer",
  "krakow_msip_search",
  "krakow_od_fetch_api",
  "krakow_od_get_dataset",
  "krakow_od_search",
  "krakow_strategia_get_article",
  "krakow_strategia_list_bank",
  "krakow_strategia_search",
  "krs_get_organization",
  "kvk_search",
  "lublin_ap_search",
  "ludzie_get_scientist",
  "ludzie_search",
  "ludzie_semantic_search",
  "mnk_get_object",
  "mnk_search",
  "mnw_get_object",
  "mnw_search",
  "nac_get_page",
  "nac_get_post",
  "nac_news_rss",
  "nac_site_search",
  "nbp_get_gold",
  "nbp_get_rates",
  "ncn_get_project",
  "ncn_search",
  "nfz_get_record",
  "nfz_search",
  "nid_search",
  "ninateka_get_vod",
  "ninateka_search",
  "niw_opp_search",
  "opole_ap_search",
  "ore_get_article",
  "ore_search",
  "pauart_get_artwork",
  "pauart_search",
  "pbm_get_item",
  "pbm_search",
  "pbn_get_publication",
  "pbn_search_persons",
  "pbn_search_publications",
  "piotrkow_ap_search",
  "pkn_search",
  "plock_genea_search",
  "polon_search",
  "polona_get_item",
  "polona_search",
  "postdiploma_search",
  "ppm_get_record",
  "ppm_search",
  "rcin_get_record",
  "rcin_search",
  "re3data_get_repository",
  "re3data_search",
  "repod_get_dataset",
  "repod_search",
  "rodbuk_search",
  "rpl_search",
  "rspo_search",
  "ruj_get_item",
  "ruj_search",
  "saos_dump_common_courts",
  "saos_dump_enrichments",
  "saos_dump_judgments",
  "saos_dump_sc_chambers",
  "saos_dump_services",
  "saos_get_judgment",
  "saos_search_judgments",
  "sbc_get_publication",
  "sbc_search",
  "sejm_get_record",
  "sejm_search",
  "smup_get",
  "smup_search",
  "ssdip_search",
  "straty_get_person",
  "straty_search",
  "sudop_search",
  "sum_aleph_find",
  "sum_aleph_present",
  "swa_get_unit",
  "swa_search",
  "ted_get_notice",
  "ted_search",
  "uafm_get_item",
  "uafm_search",
  "uprp_get_record",
  "uprp_search",
  "urbanistyka_get",
  "urbanistyka_search",
  "vat_check_account",
  "vat_get_entity",
  "warszawa_ap_search",
  "wiedza_get_standard",
  "wiedza_search_norms",
  "wikihum_get_entity",
  "wikihum_search",
  "wolnelektury_filter_books",
  "wolnelektury_get_book",
  "wolnelektury_get_collection",
  "wolnelektury_list_taxonomy",
  "wolnelektury_search_books",
  "zamosc_ap_search",
] as const;

type Tool = {
  name: string;
  title?: string;
  description?: string;
  annotations?: {
    title?: string;
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
  inputSchema: { properties?: Record<string, { description?: string }> };
};

// Polish function words and common morphology that appear in well-written tool descriptions.
const polishMarkers = [
  "ą",
  "ć",
  "ę",
  "ł",
  "ń",
  "ó",
  "ś",
  "ź",
  "ż",
  "baza",
  "dane",
  "dla",
  "domyślnie",
  "filtr",
  "identyfikator",
  "indeks",
  "jednostk",
  "konfiguracj",
  "limit",
  "list",
  "metadane",
  "minimalny",
  "maksymalny",
  "nazwa",
  "nagłówek",
  "numer",
  "opcjonalny",
  "paginacj",
  "parametr",
  "pobier",
  "pole",
  "rozmiar",
  "sortowan",
  "stron",
  "słowo",
  "tekst",
  "typ",
  "użyj",
  "wyszuk",
  "wynik",
  "zapytan",
  "zawartość",
  "zwraca",
  "źródło",
  "rok",
  "lat",
  "dat",
];

const englishVerbStems = [
  "browse",
  "fetch",
  "get",
  "list",
  "retrieve",
  "return",
  "returns",
  "search",
  "semantic",
  "load",
  "loads",
  "render",
  "rendern",
  "parse",
  "parses",
  "send",
  "sends",
  "create",
  "creates",
  "delete",
  "deletes",
  "update",
  "updates",
  "show",
  "shows",
];

// Tokenize a description into lowercased word stems (>=3 chars). Treat ASCII letters,
// digits, and a curated set of Polish diacritics as word characters.
function tokenize(text: string): string[] {
  const cleaned = text.replace(/https?:\/\/\S+/gu, " ").replace(/[^\p{L}\p{N} ]+/gu, " ");
  return cleaned
    .split(/\s+/u)
    .filter((word) => word.length >= 3)
    .map((word) => word.toLowerCase());
}

function hasPolishMarker(stem: string): boolean {
  return polishMarkers.some((marker) => stem.startsWith(marker));
}

function looksPolish(description: string): boolean {
  const tokens = tokenize(description);
  if (tokens.length === 0) return false;
  const englishHits = tokens.filter((stem) => englishVerbStems.includes(stem)).length;
  const polishHits = tokens.filter(hasPolishMarker).length;
  // 1) Any clear Polish morphology wins outright.
  if (polishHits > 0) return true;
  // 2) A description made up almost entirely of unprefixed English words is not Polish.
  if (englishHits / tokens.length >= 0.3) return false;
  // 3) Conservative fallback: token should contain a Polish-specific diacritic.
  return /[ąćęłńóśźż]/iu.test(description);
}

function summarize(values: string[]): string {
  const sample = values.slice(0, 10).join(", ");
  return `${values.length}: ${sample}${values.length > 10 ? ", …" : ""}`;
}

const client = new Client({ name: "contract-tests", version: "1.0.0" }, { capabilities: {} });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["--import", "tsx", "src/index.ts", "--mode=granular"],
  cwd: root,
  stderr: "pipe",
});
let tools: Tool[] = [];
let listTimedOut = false;
let handshakeTimer: ReturnType<typeof setTimeout> | undefined;

before(async () => {
  // Guard against the (rare) case of a child that hangs the handshake.
  const listPromise = (async () => {
    const listed = (await client.connect(transport), await client.listTools());
    return listed.tools as Tool[];
  })();
  const timeout = new Promise<never>((_, reject) => {
    handshakeTimer = setTimeout(() => {
      listTimedOut = true;
      reject(new Error("MCP handshake or listTools timed out after 30s"));
    }, 30_000);
  });
  tools = await Promise.race([listPromise, timeout]);
});

after(async () => {
  if (handshakeTimer !== undefined) clearTimeout(handshakeTimer);
  await client.close();
});

test("handshake MCP zgłasza wersję serwera 1.6.0", () => {
  if (listTimedOut) throw new Error("handshake never completed");
  assert.equal(client.getServerVersion()?.version, targetVersion);
});

test("tools/list zachowuje dokładnie 218 stabilnych identyfikatorów", () => {
  assert.deepEqual(tools.map(({ name }) => name).sort(), [...expectedToolNames]);
});

// Strażnik przyrostu: dziś największy jest saos_search_judgments (28 filtrów, ok. 4,6 KB).
test("żadne narzędzie granular nie zajmuje w tools/list więcej niż 5 KB", () => {
  const tooBig = tools
    .map((tool) => ({ name: tool.name, bytes: Buffer.byteLength(JSON.stringify(tool)) }))
    .filter((tool) => tool.bytes > 5120);
  assert.deepEqual(tooBig, []);
});

test("wszystkie narzędzia mają polskie opisy", () => {
  const invalid = tools
    .filter(({ description }) => !description || !looksPolish(description))
    .map(({ name }) => name);
  assert.equal(invalid.length, 0, `Niepolskie lub puste opisy narzędzi (${summarize(invalid)})`);
});

test("wszystkie parametry mają polskie opisy", () => {
  const invalid = tools.flatMap((tool) =>
    Object.entries(tool.inputSchema.properties ?? {})
      .filter(([, schema]) => !schema.description || !looksPolish(schema.description))
      .map(([name]) => `${tool.name}.${name}`),
  );
  assert.equal(invalid.length, 0, `Niepolskie lub puste opisy parametrów (${summarize(invalid)})`);
});

test("wszystkie narzędzia mają title oraz jawne adnotacje readOnlyHint, destructiveHint i openWorldHint (wymogi Claude i ChatGPT)", () => {
  for (const tool of tools) {
    assert.ok(tool.title && tool.title.trim().length > 0, `${tool.name} nie ma pola title`);
    assert.ok(
      tool.annotations?.title && tool.annotations.title.trim().length > 0,
      `${tool.name} nie ma pola annotations.title`,
    );
    assert.equal(tool.annotations?.readOnlyHint, true, `${tool.name} musi mieć readOnlyHint: true`);
    assert.equal(
      tool.annotations?.destructiveHint,
      false,
      `${tool.name} musi mieć destructiveHint: false`,
    );
    assert.equal(
      tool.annotations?.openWorldHint,
      true,
      `${tool.name} musi mieć openWorldHint: true`,
    );
  }
});
