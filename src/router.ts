import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  SOURCES,
  SOURCE_GROUPS,
  type SourceGroup,
  type SourceId,
} from "./sources.js";
import { normalizeQueryForSource } from "./query-normalize.js";
import { formatAndSliceOutput } from "./extract.js";
import {
  discoverBitstreamsInText,
  type DiscoveredFile,
  fetchAndParseUrl,
  grepExtractedText,
  type ParsedDocument,
} from "./content-fetcher.js";
import { saveDocument } from "./document-store.js";
import { isDocumentHost } from "./source-url.js";
import { isBipHost } from "./tools/bip.js";
import { fold } from "./tools/shared.js";

export async function unreadableDocumentNote(
  parsedDoc: ParsedDocument,
  saveDocuments: boolean,
): Promise<string | undefined> {
  if (!parsedDoc.metadata.needsFile || !parsedDoc.raw) return undefined;
  if (!saveDocuments) {
    return `Dokument nie jest czytany przez serwer (brak OCR). Pobierz go i odczytaj lokalnie: ${parsedDoc.url}`;
  }
  try {
    const saved = await saveDocument(parsedDoc.raw, new URL(parsedDoc.url).pathname.split("/").pop() ?? "document");
    return `Plik zapisany: ${saved.path} (${parsedDoc.contentType || "application/octet-stream"}, ${saved.bytes} B). Odczytaj go lokalnym narzędziem GenAI.`;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return `Nie udało się zapisać dokumentu lokalnie: ${msg}`;
  }
}

export type ToolCallContent =
  | {
      type: "text";
      text: string;
    }
  | {
      type: "image";
      data: string;
      mimeType: string;
    };

export interface ToolCallResult {
  content: ToolCallContent[];
  isError?: boolean;
  [key: string]: unknown;
}

export type ToolHandler = (args: Record<string, unknown>) => Promise<ToolCallResult>;

export interface CapturedTool {
  name: string;
  sourceId: SourceId;
  group: SourceGroup;
  description: string;
  schema: Record<string, z.ZodTypeAny>;
  handler: ToolHandler;
}

export const PRIMARY_SEARCH_TOOL_BY_SOURCE: Partial<Record<SourceId, string | null>> = {
  // null marks sources with no keyword search. Native operations remain available explicitly.
  karta: null,
  krs: null,
  nbp: null,
  vat: null,
  re3data: "re3data_search",
  gios: "gios_search_stations",
  eurostat: "eurostat_search_datasets",
  europeana: "europeana_search",
  polona: "polona_search",
  mnk: "mnk_search",
  mnw: "mnw_search",
  imslp: "imslp_search",
  kvk: "kvk_search",
  sejm: "sejm_search",
  dzienniki: "dzienniki_search",
  dspace: "dspace_search",
  dvuw: "dvuw_search",
  dbw: "dbw_search_variables",
  bzp: "bzp_search",
  ted: "ted_search",
  bk: "bk_search",
  eureka: "eureka_search",
  eurlex: "eurlex_search",
  cordis: "cordis_search",
  ncn: "ncn_search",
  nfz: "nfz_search",
  sudop: "sudop_search",
  rpl: "rpl_search",
  gugik: "gugik_geocode",
  gdos: "gdos_search",
  smup: "smup_search",
  urbanistyka: "urbanistyka_search",
  nid: "nid_search",
  clarin: "clarin_search",
  wikihum: "wikihum_search",
  ceidg: "ceidg_search",
  uprp: "uprp_search",
  rspo: "rspo_search",
  bn: "bn_search_publications",
  katalog_bn: "katalog_bn_search",
  ruj: "ruj_search",
  agh: "agh_search",
  amu: "amu_search",
  uafm: "uafm_search",
  icm: "icm_search",
  rodbuk: "rodbuk_search",
  repod: "repod_search",
  arxiv: "arxiv_search",
  core: "core_search",
  ore: "ore_search",
  f1000: "f1000_search",
  dane: "dane_search",
  niw_opp: "niw_opp_search",
  polon: "polon_search",
  pbn: "pbn_search_publications",
  bdl: "bdl_search_variables",
  imgw: "imgw_synop",
  pkn: "pkn_search",
  wiedza: "wiedza_search_norms",
  blz: "blz_search",
  baztol: "baztol_search",
  nac: "nac_site_search",
  sum: "sum_aleph_find",
  ppm: "ppm_search",
  ludzie: "ludzie_search",
  pauart: "pauart_search",
  isap: "isap_search_acts",
  eli: "eli_search_acts",
  bs_sejm: "bs_sejm_search",
  saos: "saos_search_judgments",
  wolnelektury: "wolnelektury_search_books",
  ninateka: "ninateka_search",
  gapla: "gapla_search",
  fototeka: "fototeka_search",
  filmpolski: "filmpolski_search",
  fototekaslaska: "fototekaslaska_search",
  fn_repo: "fn_repo_search",
  rcin: "rcin_search",
  dokumenty_slaska: "dokumenty_slaska_medieval_catalog",
  jbc: "jbc_search",
  sbc: "sbc_search",
  bcuwr: "bcuwr_search",
  fbc: "fbc_search",
  pbm: "pbm_search",
  swa: "swa_search",
  ank: "ank_search",
  gwa: "gwa_search",
  plock_genea: "plock_genea_search",
  ekartoteka: "ekartoteka_search",
  archiwum_powstania: "archiwum_powstania_search",
  warszawa_ap: "warszawa_ap_search",
  zamosc_ap: "zamosc_ap_search",
  archiwa_jency: "archiwa_jency_search",
  archiwa_dziedzictwo: "archiwa_dziedzictwo_search",
  straty: "straty_search",
  agad: "agad_search",
  postdiploma: "postdiploma_search",
  lublin_ap: "lublin_ap_search",
  opole_ap: "opole_ap_search",
  piotrkow_ap: "piotrkow_ap_search",
  krakow_od: "krakow_od_search",
  krakow_msip: "krakow_msip_search",
  krakow_strategia: "krakow_strategia_search",
};

export const PRIMARY_GET_TOOL_BY_SOURCE: Partial<Record<SourceId, string | null>> = {
  bip: "bip_get",
  ssdip: null, // ogłoszenie otwiera bip_get
  niw_opp: null,
  nbp: "nbp_get_rates",
  vat: "vat_get_entity",
  re3data: "re3data_get_repository",
  gios: "gios_get_air_quality",
  eurostat: "eurostat_get_data",
  europeana: "europeana_get_record",
  polona: "polona_get_item",
  mnk: "mnk_get_object",
  mnw: "mnw_get_object",
  imslp: "imslp_get_work",
  kvk: null,
  sejm: "sejm_get_record",
  dzienniki: "dzienniki_get_act",
  dspace: "dspace_get_item",
  dvuw: "dvuw_get_dataset",
  dbw: "dbw_get_data",
  bzp: "bzp_get_notice",
  ted: "ted_get_notice",
  bk: "bk_get_announcement",
  eureka: "eureka_get_document",
  eurlex: "eurlex_get_act",
  cordis: "cordis_get_project",
  ncn: "ncn_get_project",
  nfz: "nfz_get_record",
  sudop: null,
  rpl: null,
  gugik: "gugik_get_parcel",
  gdos: null,
  smup: "smup_get",
  urbanistyka: "urbanistyka_get",
  nid: null,
  clarin: null,
  wikihum: "wikihum_get_entity",
  ceidg: "ceidg_get_company",
  uprp: "uprp_get_record",
  rspo: null,
  bn: "bn_get_article",
  katalog_bn: "katalog_bn_get_record",
  ruj: "ruj_get_item",
  agh: "agh_get_item",
  amu: "amu_get_item",
  uafm: "uafm_get_item",
  icm: "icm_get_item",
  repod: "repod_get_dataset",
  arxiv: "arxiv_get_paper",
  core: "core_get_work",
  ore: "ore_get_article",
  f1000: "f1000_get_article",
  dane: "dane_get_dataset",
  pbn: "pbn_get_publication",
  bdl: "bdl_get_variable",
  wiedza: "wiedza_get_standard",
  blz: "blz_get_listing",
  baztol: "baztol_get_resource",
  nac: "nac_get_post",
  sum: "sum_aleph_present",
  ppm: "ppm_get_record",
  ludzie: "ludzie_get_scientist",
  pauart: "pauart_get_artwork",
  isap: "isap_get_act",
  eli: "eli_get_act",
  bs_sejm: "bs_sejm_get_item",
  saos: "saos_get_judgment",
  wolnelektury: "wolnelektury_get_book",
  ninateka: "ninateka_get_vod",
  gapla: "gapla_get_poster",
  fototeka: "fototeka_get_photo",
  filmpolski: "filmpolski_get_item",
  fototekaslaska: "fototekaslaska_get_photo",
  fn_repo: "fn_repo_get_node",
  rcin: "rcin_get_record",
  dokumenty_slaska: "dokumenty_slaska_get_page",
  jbc: "jbc_get_publication",
  sbc: "sbc_get_publication",
  bcuwr: "bcuwr_get_record",
  fbc: "fbc_get_record",
  pbm: "pbm_get_item",
  swa: "swa_get_unit",
  ank: "ank_get_fonds",
  karta: "karta_get_record",
  krs: "krs_get_organization",
  archiwum_powstania: "archiwum_powstania_get_record",
  archiwa_jency: "archiwa_jency_get_record",
  archiwa_dziedzictwo: "archiwa_dziedzictwo_get_record",
  straty: "straty_get_person",
  krakow_od: "krakow_od_get_dataset",
  krakow_msip: "krakow_msip_get_dataset",
  krakow_strategia: "krakow_strategia_get_article",
};

/**
 * Sources excluded from automatic category-wide fan-out when only a text `query`
 * is provided (e.g. requires auth tokens if missing, or OAI-PMH date-only harvester,
 * or 12.7MB cold XLSX download unless requested). They can still be queried explicitly via `sources` or `operation`.
 */
const SKIP_CATEGORY_FANOUT_WITHOUT_EXPLICIT: ReadonlySet<SourceId> = new Set<SourceId>([
  "uafm", // upstream eRIKA returns HTTP 404
  "niw_opp", // NIW matches organization names, so callers select this source explicitly.
  "rcin", // OAI-PMH ListRecords without full-text keyword search
  "dokumenty_slaska", // static page/catalog fetch without keyword query
  "plock_genea", // 12.7MB GENEA.xlsx download on first cold call — query explicitly via sources=['plock_genea']
  "imgw", // synop/hydro zwraca wszystkie stacje pogodowe — zaśmieca fan-out kategorii dane; wołaj sources=['imgw']
  "gios", // pasuje do nazw miejscowości, więc zaśmiecałby fan-out kategorii dane
  "eurostat", // 2 MB katalogu, wyszukiwanie po angielsku
  "re3data", // rejestr repozytoriów, a nie treści
  "imslp", // tylko nuty i nagrania, tytuły po angielsku
  "kvk", // kilka obcych katalogów w jednym zapytaniu
  "dzienniki", // wymaga wskazania województwa
  "dbw", // kilka zapytań o katalog zmiennych przy limicie 100 na 15 minut
  "bzp", // limit 30 zapytań na minutę, a dopasowanie jest dosłowne
  "ted", // tytuły zamówień, a nie akty prawne
  "bk", // zapytania ofertowe, a nie akty prawne
  "eureka", // tylko podatki i cła, odpowiedź po 2–4 sekundach
  "cordis", // opisy projektów po angielsku
  "ncn", // projekty, a nie publikacje
  "nfz", // nazwy świadczeń, nie ogólne frazy
  "sudop", // tylko NIP lub gmina, odpowiedź po kilku sekundach
  "rpl", // tylko nazwy leków
  "gugik", // geokoder, nie wyszukiwarka
  "bip", // wymaga wskazania jednostki
  "ssdip", // tylko nazwy ogłoszeń o zamówieniach i naborach
  "gdos", // nazwy form ochrony przyrody
  "urbanistyka", // plany po gminie albo punkcie
  "nid", // pierwsze zapytanie pobiera do 34 MB
  "clarin", // zdania z korpusów, a nie rekordy o temacie
  "wikihum", // nazwy własne
  "ceidg", // limit 50 zapytań na 3 minuty
  "uprp", // tylko tytuły i numery zgłoszeń
  "rspo", // wyszukuje po miejscowości, nie po temacie
]);

const QUERY_PARAM_CANDIDATES = [
  "query",
  "q",
  "title",
  "all",
  "search",
  "phrase",
  "name",
  "lastname",
  "nazwisko",
  "keywords",
  "keyword",
  "request",
  "term",
  "text",
  "station",
  "author_slug",
] as const;

const LIMIT_PARAM_CANDIDATES = [
  "page_size",
  "size",
  "per_page",
  "rows",
  "limit",
  "count",
] as const;

const ID_PARAM_CANDIDATES = [
  "id",
  "uuid",
  "article_id",
  "publication_id",
  "record_id",
  "item_id",
  "dataset_id",
  "eli",
  "judgment_id",
  "standard_number",
  "slug",
  "node_id",
  "photo_id",
  "poster_id",
  "artwork_id",
  "scientist_id",
  "profile_id",
  "resource_id",
  "listing_id",
  "post_id",
  "page_id",
  "vod_id",
  "path",
  "variable_id",
  "unit_id",
  "identifier",
  "set_no",
  "doi",
] as const;

function slugifyPolish(input: string): string {
  const map: Record<string, string> = {
    ą: "a",
    ć: "c",
    ę: "e",
    ł: "l",
    ń: "n",
    ó: "o",
    ś: "s",
    ź: "z",
    ż: "z",
  };
  return input
    .toLowerCase()
    .replace(/[ąćęłńóśźż]/g, (ch) => map[ch] ?? ch)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function buildSearchArgs(
  tool: CapturedTool,
  query: string | undefined,
  limitPerSource: number,
  extraFilters: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const raw: Record<string, unknown> = { ...extraFilters };
  const schemaKeys = Object.keys(tool.schema);

  if (query && query.trim().length > 0) {
    const trimmed = query.trim();
    // Universal cleanup for every source (strip DB names, conversational fluff, years→filters)
    const { query: cleaned, filters: dateFilters } = normalizeQueryForSource(
      trimmed,
      tool.sourceId,
      schemaKeys,
    );
    for (const [k, v] of Object.entries(dateFilters)) {
      if (!(k in raw)) raw[k] = v;
    }

    const hasExplicitQueryField = QUERY_PARAM_CANDIDATES.some((k) => k in raw);
    if (!hasExplicitQueryField) {
      if (tool.name === "sum_aleph_find" && !cleaned.includes("=")) {
        raw.request = `wrd=${cleaned}`;
      } else if (tool.name === "wolnelektury_filter_books") {
        raw.author_slug = slugifyPolish(cleaned);
      } else if (schemaKeys.includes("surname") && schemaKeys.includes("first_name")) {
        const parts = cleaned.split(/\s+/);
        if (parts.length >= 2) {
          raw.first_name = parts.slice(0, -1).join(" ");
          raw.surname = parts.at(-1);
        } else {
          raw.surname = cleaned;
        }
      } else if (schemaKeys.includes("full_query")) {
        raw.full_query = cleaned;
      } else if (schemaKeys.includes("surname")) {
        raw.surname = cleaned;
      } else {
        const textField = QUERY_PARAM_CANDIDATES.find((k) => schemaKeys.includes(k));
        const idField = textField ? undefined : requiredIdField(tool);
        if (textField) raw[textField] = cleaned;
        else if (idField && !(idField in raw)) {
          // Operacja bez pola tekstowego, np. swa_get_unit: query to identyfikator, o ile pasuje do pola.
          const id = coerceFieldValue(tool.schema[idField], trimmed);
          if (tool.schema[idField].safeParse(id).success) raw[idField] = id;
        }
      }
    }
  }

  for (const limitKey of LIMIT_PARAM_CANDIDATES) {
    if (schemaKeys.includes(limitKey) && !(limitKey in raw)) {
      // SAOS requires page_size >= 10
      raw[limitKey] =
        tool.sourceId === "saos" && limitKey === "page_size"
          ? Math.max(10, limitPerSource)
          : limitPerSource;
      break;
    }
  }

  const parsed = z.object(tool.schema).safeParse(raw);
  if (parsed.success) {
    return parsed.data;
  }
  // shortcut: pola z błędem zostają surowe, reszta dostaje domyślne wartości Zod (page, lang); pełna walidacja tylko w handlerze narzędzia
  const out: Record<string, unknown> = { ...raw };
  for (const [key, field] of Object.entries(tool.schema)) {
    let res = (field as z.ZodTypeAny).safeParse(raw[key]);
    if (!res.success && typeof raw[key] === "number") {
      // Liczba poza zakresem (np. limit 100 przy maksimum 50) dostaje najbliższą dozwoloną wartość.
      const issue = res.error.issues[0] as { code: string; maximum?: unknown; minimum?: unknown };
      const bound = issue.code === "too_big" ? issue.maximum : issue.code === "too_small" ? issue.minimum : undefined;
      if (typeof bound === "number" || typeof bound === "bigint") res = (field as z.ZodTypeAny).safeParse(Number(bound));
    }
    if (res.success) out[key] = res.data;
  }
  return out;
}

function requiredIdField(tool: CapturedTool): string | undefined {
  return ID_PARAM_CANDIDATES.find((k) => tool.schema[k] && !tool.schema[k].safeParse(undefined).success);
}

/** Router woła handler z pominięciem walidacji SDK, a bez wymaganego pola lub z tekstem zamiast listy handler się wywraca. */
function unusableArgs(tool: CapturedTool, args: Record<string, unknown>): Awaited<ReturnType<ToolHandler>> | undefined {
  const fields = Object.entries(tool.schema).flatMap(([key, field]) => {
    const res = field.safeParse(args[key]);
    const listExpected = !res.success && (res.error.issues[0] as { expected?: string }).expected === "array";
    return res.success || (args[key] !== undefined && !listExpected) ? [] : [`${key}: ${field.description ?? res.error.issues[0].message}`];
  });
  if (fields.length === 0) return undefined;
  const text = [
    `${tool.name} wymaga parametrów (w search podaj je w filters, w get_record w params):`,
    ...fields.map((field) => `- ${field}`),
    `Wszystkie parametry: ${Object.keys(tool.schema).join(", ")}.`,
  ].join("\n");
  return { content: [{ type: "text", text }], isError: true };
}

/**
 * Router woła handler z pominięciem walidacji SDK. Filtr tekstowy w złym formacie (np. data)
 * dostaje własny komunikat zamiast trafić do źródła.
 */
async function callAdapter(
  tool: CapturedTool,
  query: string | undefined,
  limitPerSource: number,
  filters: Record<string, unknown> | undefined,
) {
  const args = buildSearchArgs(tool, query, limitPerSource, filters);
  const issues = Object.keys(filters ?? {}).flatMap((key) => {
    if (!(key in tool.schema) || typeof args[key] !== "string") return [];
    const res = (tool.schema[key] as z.ZodTypeAny).safeParse(args[key]);
    const format = res.success ? undefined : res.error.issues.find((i) => /^invalid_(format|string)$/.test(i.code));
    return format ? [`${key}: ${format.message}`] : [];
  });
  if (issues.length) {
    return {
      content: [{ type: "text" as const, text: `Błędne parametry ${tool.name} w filters: ${issues.join("; ")}` }],
      isError: true,
    };
  }
  return unusableArgs(tool, args) ?? tool.handler(args);
}

function acceptsQuery(tool: CapturedTool): boolean {
  return ["surname", "full_query", ...QUERY_PARAM_CANDIDATES].some((k) => k in tool.schema);
}

/** Mówi, które filtry i czy query nie trafią do operacji, bo z.object() pomija je po cichu. */
function ignoredInputNote(
  tools: CapturedTool[],
  query: string | undefined,
  filters: Record<string, unknown> | undefined,
): string {
  const unknown = Object.keys(filters ?? {}).filter((k) => !tools.some((t) => k in t.schema));
  // Operacja z wymaganym identyfikatorem bierze go z query, chyba że stoi już w filters.
  const takesId = (t: CapturedTool) => {
    const field = requiredIdField(t);
    return field !== undefined && !(field in (filters ?? {}));
  };
  const noQuery = query?.trim() ? tools.filter((t) => !acceptsQuery(t) && !takesId(t)).map((t) => t.name) : [];
  if (unknown.length === 0 && noQuery.length === 0) return "";
  return [
    unknown.length ? `Pominięte nieznane filtry: ${unknown.join(", ")}.` : "",
    noQuery.length ? `Bez pola tekstowego, query pominięte: ${noQuery.join(", ")}.` : "",
    tools.length === 1
      ? `Parametry ${tools[0].name}: ${Object.keys(tools[0].schema).join(", ")}.`
      : "Parametry: list_sources z source=<id>.",
  ]
    .filter(Boolean)
    .join(" ");
}

function coerceFieldValue(schemaField: z.ZodTypeAny | undefined, val: string): unknown {
  if (!schemaField) return val;
  const num = Number(val);
  if (Number.isFinite(num) && val.trim() !== "") {
    const numCheck = schemaField.safeParse(num);
    if (numCheck.success) return numCheck.data;
  }
  return val;
}

function buildGetRecordArgs(
  tool: CapturedTool,
  recordId: string | undefined,
  extraParams: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const raw: Record<string, unknown> = { ...extraParams };
  const schemaKeys = Object.keys(tool.schema);

  if (recordId && recordId.trim().length > 0) {
    const trimmed = recordId.trim();
    const hasIdAlready = ID_PARAM_CANDIDATES.some((k) => k in raw);
    if (!hasIdAlready) {
      if (tool.name === "isap_get_act") {
        const schemaHasSplit =
          schemaKeys.includes("publisher") &&
          schemaKeys.includes("year") &&
          schemaKeys.includes("position");
        if (schemaHasSplit && !("publisher" in raw && "year" in raw && "position" in raw)) {
          const parts = trimmed.split("/").filter(Boolean);
          if (parts.length === 3 && (parts[0] === "DU" || parts[0] === "MP")) {
            raw.publisher = parts[0];
            raw.year = Number(parts[1]);
            raw.position = Number(parts[2]);
          } else if (schemaKeys.includes("eli")) {
            raw.eli = trimmed;
          }
        } else if (schemaKeys.includes("eli")) {
          raw.eli = trimmed;
        }
      } else {
        let matchedKey: string | undefined;
        for (const candidate of ID_PARAM_CANDIDATES) {
          if (schemaKeys.includes(candidate)) {
            matchedKey = candidate;
            break;
          }
        }
        if (!matchedKey && schemaKeys.length === 1) {
          matchedKey = schemaKeys[0];
        }
        if (matchedKey) {
          raw[matchedKey] = coerceFieldValue(tool.schema[matchedKey], trimmed);
        }
      }
    }
  }

  const parsed = z.object(tool.schema).safeParse(raw);
  if (parsed.success) {
    return parsed.data;
  }
  return raw;
}

export interface DeepenCandidate {
  source: string;
  id: string;
  label?: string;
}

/**
 * Wyciąga z surowej odpowiedzi JSON narzędzia kandydatów do pogłębienia przez
 * get_record (source + id + etykieta). Działa na nieprzetworzonym tekście,
 * zanim router utnie odpowiedź do budżetu znaków.
 */
const NON_RECORD_KEYS = new Set(["category", "categories", "institution", "relationships"]);

export function extractDeepenCandidates(sourceId: string, rawText: string, limit = 8): DeepenCandidate[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return [];
  }
  const out: DeepenCandidate[] = [];
  const seen = new Set<string>();
  const walk = (node: unknown, depth: number): void => {
    if (depth > 6 || node == null || out.length >= limit) return;
    if (Array.isArray(node)) {
      for (const item of node.slice(0, 40)) walk(item, depth + 1);
      return;
    }
    if (typeof node !== "object") return;
    const o = node as Record<string, unknown>;
    let id: string | undefined;
    if (typeof o.get_record === "string" && o.get_record.includes(":")) {
      id = o.get_record.slice(o.get_record.indexOf(":") + 1);
    } else {
      const rawId = o.id ?? o.slug ?? o.dataset_id ?? o.record_id ?? (sourceId === "ruj" ? o.uuid : undefined);
      if (typeof rawId === "string" || typeof rawId === "number") id = String(rawId);
    }
    // Identyfikatory UUID nie są kluczami get_record dla MSIP (dataset_id jest liczbą).
    if (id && sourceId === "krakow_msip" && !/^\d+$/.test(id)) id = undefined;
    if (id && id.trim().length > 0) {
      const key = `${sourceId}:${id}`;
      if (!seen.has(key)) {
        seen.add(key);
        const label = o.title ?? o.name ?? o.slug;
        out.push({ source: sourceId, id, ...(typeof label === "string" ? { label: label.slice(0, 120) } : {}) });
      }
    }
    for (const [k, v] of Object.entries(o)) {
      // shortcut: pomija znane klucze relacji (kategorie, instytucje), żeby nie brać ich ID za rekordy; inne zagnieżdżone obiekty nadal są przeszukiwane, upgrade: mapowanie per-źródło
      if (NON_RECORD_KEYS.has(k)) continue;
      if (typeof v === "object") walk(v, depth + 1);
    }
  };
  walk(parsed, 0);
  return out;
}

export function formatDeepenFooter(candidates: DeepenCandidate[]): string {
  if (candidates.length === 0) return "";
  return [
    "=== REKORDY DO POGŁĘBIENIA (wywołaj get_record z parametrami source oraz id, aby pobrać pełne dane liczbowe rekordu) ===",
    ...candidates.map((c) => `- ${c.source}:${c.id}${c.label ? ` — ${c.label}` : ""}`),
  ].join("\n");
}

/** Ucina wynik wyszukiwania i mówi, jak zdobyć resztę (search nie ma parametru offset). */
export function cutSearchOutput(text: string, max: number, advice: string): string {
  if (text.length <= max) return text;
  return cutJsonRecords(text, max, advice) ?? `${text.slice(0, max)}\n--- [Przycięto: ${max} z ${text.length} znaków. ${advice}] ---`;
}

/** The longest list in a JSON answer, at the top or one level down (results, items, hits…). */
function longestList(value: unknown): { list: unknown[]; put: (records: unknown[]) => unknown } | null {
  if (Array.isArray(value)) return { list: value, put: (records) => records };
  if (!value || typeof value !== "object") return null;
  let best: { list: unknown[]; put: (records: unknown[]) => unknown } | null = null;
  let bestLength = 0;
  for (const [key, field] of Object.entries(value)) {
    if (!Array.isArray(field)) continue;
    const length = JSON.stringify(field).length;
    if (length <= bestLength) continue;
    bestLength = length;
    best = { list: field, put: (records) => ({ ...value, [key]: records }) };
  }
  return best;
}

/**
 * Cuts a JSON answer by whole records, so the model gets valid JSON instead of
 * half a record. Null when the text is not JSON with a list, or not even one record fits.
 */
function cutJsonRecords(text: string, max: number, advice: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const found = longestList(parsed);
  if (!found || found.list.length < 2) return null;
  const total = found.list.length;
  const render = (count: number) =>
    `${JSON.stringify(found.put(found.list.slice(0, count)))}\n--- [Pokazano ${count} z ${total} rekordów. ${advice}] ---`;
  let low = 0;
  let high = total - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (render(middle).length <= max) low = middle;
    else high = middle - 1;
  }
  return low > 0 ? render(low) : null;
}

const NARROW_ONE_SOURCE =
  "Zwiększ max_chars (do 100000), zmniejsz limit_per_source albo przejdź dalej paginacją źródła w filters.";

/** Równy udział w budżecie; to, czego nie zużyją krótkie odpowiedzi, dostają dłuższe. */
function fairShares(lengths: number[], total: number): number[] {
  const shares = lengths.map(() => 0);
  const shortestFirst = lengths.map((length, i) => ({ length, i })).sort((a, b) => a.length - b.length);
  let left = total;
  shortestFirst.forEach(({ length, i }, done) => {
    shares[i] = Math.max(300, Math.min(length, Math.floor(left / (lengths.length - done))));
    left -= shares[i];
  });
  return shares;
}

// Pojedyncze źródło ma pełne 30 s z cachedFetch; przy wielu najwolniejsze nie wstrzymuje reszty.
const FANOUT_DEADLINE_MS = 8_000;
// Worker czeka na nagłówki najwyżej 6 zapytań naraz, więc przy większej liczbie źródeł część stoi w kolejce.
const LARGE_FANOUT_DEADLINE_MS = 15_000;

/** Wynik pracy albo null po terminie. Praca biegnie dalej, więc jej odpowiedź trafia do cache. */
function withDeadline<T>(work: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

function describeToolSchema(schema: Record<string, z.ZodTypeAny>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, field] of Object.entries(schema)) {
    const isOpt = field.isOptional();
    const desc = field.description ?? "";
    out[key] = `${isOpt ? "(opcjonalny) " : "(wymagany) "}${desc}`.trim();
  }
  return out;
}

const CATEGORY_KEYS = ["nauka", "dane", "prawo", "normy", "kultura"] as const satisfies readonly SourceGroup[];

const ROUTER_READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

export function registerRouterTools(
  server: McpServer,
  capturedTools: Map<string, CapturedTool>,
  enabledSources: ReadonlySet<SourceId>,
  missingCredentials: ReadonlySet<SourceId>,
  saveDocuments = true,
  defer?: (task: Promise<unknown>) => void,
): void {
  const toolsBySource = new Map<SourceId, CapturedTool[]>();
  for (const tool of capturedTools.values()) {
    const list = toolsBySource.get(tool.sourceId) ?? [];
    list.push(tool);
    toolsBySource.set(tool.sourceId, list);
  }

  function primaryRecordTool(sourceId: SourceId): CapturedTool | undefined {
    const name = PRIMARY_GET_TOOL_BY_SOURCE[sourceId];
    if (name === null) return undefined;
    return name ? capturedTools.get(name) : toolsBySource.get(sourceId)?.[0];
  }

  const alnum = (s: string) => fold(s).replace(/[^a-z0-9]/g, "");
  // Model podaje czasem nazwę bazy ("Biblioteka Nauki", "dane.gov.pl") albo operacji zamiast id.
  function resolveSource(raw: string): SourceId | undefined {
    const clean = raw.trim().toLowerCase();
    if (enabledSources.has(clean as SourceId)) return clean as SourceId;
    const op = capturedTools.get(clean);
    if (op && enabledSources.has(op.sourceId)) return op.sourceId;
    const key = alnum(clean);
    if (key.length < 5) return undefined;
    const hits = SOURCES.filter((s) => enabledSources.has(s.id) && alnum(s.name).startsWith(key));
    return hits.length === 1 ? hits[0].id : undefined;
  }

  function categorySources(category: SourceGroup): SourceId[] {
    return SOURCES.filter(
      (s) =>
        enabledSources.has(s.id) &&
        s.group === category &&
        !SKIP_CATEGORY_FANOUT_WITHOUT_EXPLICIT.has(s.id) &&
        !missingCredentials.has(s.id),
    ).map((s) => s.id);
  }

  // ---------------------------------------------------------------------------
  // 1. list_sources
  // ---------------------------------------------------------------------------
  server.tool(
    "list_sources",
    [
      "Wyświetla katalog dostępnych polskich baz naukowych, prawnych, statystycznych, normalizacyjnych i kulturalnych (operacja tylko do odczytu — read-only).",
      "Bez argumentów zwraca krótki spis (id, kategoria, nazwa); category dodaje nazwy operacji, a source pełne schematy parametrów jednej bazy.",
      "Dokumentacja API źródeł: https://pamcp.pl/connectors.",
    ].join(" "),
    {
      category: z
        .enum(CATEGORY_KEYS)
        .optional()
        .describe(
          "Kategoria tematyczna źródeł do wyświetlenia: nauka, dane, prawo, normy lub kultura.",
        ),
      source: z
        .string()
        .optional()
        .describe(
          "Identyfikator pojedynczego źródła (np. ruj, bn, isap, saos, bdl), dla którego mają zostać zwrócone dokładne schematy parametrów wszystkich operacji.",
        ),
      include_operations: z
        .boolean()
        .default(false)
        .describe(
          "Razem z category: nazwy parametrów każdej operacji. Opisy parametrów jednej bazy: source.",
        ),
    },
    {
      title: "Katalog źródeł i operacji — Polish Academic",
      ...ROUTER_READ_ONLY_ANNOTATIONS,
    },
    async ({ category, source, include_operations }) => {
      const sourceId = source ? (resolveSource(source) ?? source.trim()) : undefined;
      const selectedSources = SOURCES.filter((s) => {
        if (!enabledSources.has(s.id)) return false;
        if (category && s.group !== category) return false;
        if (sourceId && s.id !== sourceId) return false;
        return true;
      });

      if (selectedSources.length === 0) {
        return {
          content: [
            {
              type: "text",
              text: `Brak źródeł spełniających podane kryteria (category=${category ?? "wszystkie"}, source=${source ?? "wszystkie"}). Dostępne kategorie: ${CATEGORY_KEYS.join(", ")}. Identyfikatory źródeł: list_sources bez argumentów.`,
            },
          ],
          isError: true,
        };
      }

      if (!category && !source) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                totalSources: selectedSources.length,
                categories: SOURCE_GROUPS,
                next: "Operacje i parametry bazy: list_sources z source=<id>. Operacje w kategorii: category=<nazwa>.",
                sources: selectedSources.map((s) => ({
                  id: s.id,
                  group: s.group,
                  name: s.name,
                  ...("requiresAuth" in s && s.requiresAuth ? { requiresAuth: true } : {}),
                })),
              }),
            },
          ],
        };
      }

      const catalogue = selectedSources.map((s) => {
        const srcId = s.id as SourceId;
        const sourceTools = toolsBySource.get(srcId) ?? [];
        const primarySearch = PRIMARY_SEARCH_TOOL_BY_SOURCE[srcId];
        const primaryGet = PRIMARY_GET_TOOL_BY_SOURCE[srcId];
        const baseInfo: Record<string, unknown> = {
          id: s.id,
          group: s.group,
          name: s.name,
          requiresAuth: "requiresAuth" in s ? Boolean(s.requiresAuth) : false,
          primarySearchOperation: primarySearch ?? null,
          primaryGetOperation: primaryGet ?? null,
          operationsCount: sourceTools.length,
        };
        // Pełne opisy tylko dla jednej bazy; dla kategorii same sygnatury, bo opisy całej kategorii to 20–45 KB.
        if (source) {
          baseInfo.operations = sourceTools.map((t) => ({
            operation: t.name,
            description: t.description,
            parameters: describeToolSchema(t.schema),
          }));
        } else if (include_operations) {
          baseInfo.operations = sourceTools.map((t) => `${t.name}(${Object.keys(t.schema).join(", ")})`);
        } else {
          baseInfo.operations = sourceTools.map((t) => t.name);
        }
        return baseInfo;
      });

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ totalSources: catalogue.length, sources: catalogue }),
          },
        ],
      };
    },
  );

  // ---------------------------------------------------------------------------
  // 2. search
  // ---------------------------------------------------------------------------
  server.tool(
    "search",
    [
      "Wyszukuje w polskich bazach akademickich, katalogach bibliotek, rejestrach publicznych, aktach prawnych, orzeczeniach, normach i archiwach kultury (tylko odczyt).",
      "Trzy sposoby: category (cała kategoria), sources (wskazane bazy) albo operation z parametrami w filters; bez nich przeszukuje bazy ogólne (BN, repozytoria, dane.gov.pl, ISAP, SAOS).",
      'Przykład: {"query":"smog","sources":["isap","saos"]}.',
      "Obejmuje tylko te bazy: nie jest wyszukiwarką internetową ani encyklopedią i nie służy do objaśniania ogólnych pojęć.",
      "Parametry operacji: list_sources z source=<id>. Dokumentacja: https://pamcp.pl/connectors.",
    ].join(" "),
    {
      query: z
        .string()
        .optional()
        .describe(
          "Fraza wyszukiwania pełnotekstowego: słowa kluczowe, tytuł publikacji, nazwisko autora, temat, sygnatura lub nazwa miejscowości.",
        ),
      category: z
        .enum(CATEGORY_KEYS)
        .optional()
        .describe(
          "Kategoria tematyczna baz do równoległego przeszukania: nauka, dane, prawo, normy lub kultura.",
        ),
      sources: z
        .array(z.string())
        .optional()
        .describe(
          'Lista identyfikatorów źródeł do równoległego odpytania, np. ["ruj", "bn", "agh", "icm"] lub ["isap", "saos"].',
        ),
      operation: z
        .string()
        .optional()
        .describe(
          'Nazwa konkretnej operacji natywnej z katalogu (np. "ludzie_semantic_search", "bdl_get_data_by_variable", "imgw_warnings", "wolnelektury_list_taxonomy").',
        ),
      filters: z
        .record(z.string(), z.unknown())
        .optional()
        .describe(
          "Dodatkowe parametry i kryteria przekazywane bezpośrednio do operacji lub baz docelowych (np. rok, strona, autor, typ dokumentu).",
        ),
      limit_per_source: z
        .number()
        .int()
        .min(1)
        .max(50)
        .default(5)
        .describe("Maksymalna liczba rekordów zwracana z pojedynczego źródła (1–50)."),
      format: z
        .enum(["concise", "detailed", "raw"])
        .default("concise")
        .describe(
          "Format odpowiedzi: concise (zwięzły po ekstrakcji), detailed (pełniejszy opis) lub raw (surowa odpowiedź ze źródła).",
        ),
      max_chars: z
        .number()
        .int()
        .min(1000)
        .max(100000)
        .default(20000)
        .describe("Maksymalna łączna liczba znaków w zwracanej odpowiedzi (1000–100000; domyślnie 20000). Budżet dzieli się między źródła."),
    },
    {
      title: "Wyszukiwanie w polskich bazach — Polish Academic",
      ...ROUTER_READ_ONLY_ANNOTATIONS,
    },
    async ({
      query,
      category,
      sources,
      operation,
      filters,
      limit_per_source,
      format,
      max_chars,
    }) => {
      // Case 1: Explicit native operation call
      if (operation) {
        const opName = operation.trim();
        const target = capturedTools.get(opName);
        if (!target || !enabledSources.has(target.sourceId)) {
          return {
            content: [
              {
                type: "text",
                text: `Nieznana lub wyłączona operacja "${operation}". Nazwy operacji: list_sources z category=<nazwa> albo source=<id>.`,
              },
            ],
            isError: true,
          };
        }
        const res = await callAdapter(target, query, limit_per_source, filters);
        const rawText = res.content
          .filter((c): c is { type: "text"; text: string } => c.type === "text")
          .map((c) => c.text)
          .join("\n");
        const imageBlocks = res.content.filter(
          (c): c is { type: "image"; data: string; mimeType: string } => c.type === "image",
        );
        const formatted = cutSearchOutput(
          formatAndSliceOutput(rawText, {
            format: format === "concise" ? "detailed" : format,
            maxChars: Number.MAX_SAFE_INTEGER,
            maxItems: limit_per_source,
          }),
          max_chars,
          NARROW_ONE_SOURCE,
        );
        const footer = res.isError ? "" : formatDeepenFooter(extractDeepenCandidates(target.sourceId, rawText));
        const note = ignoredInputNote([target], query, filters);
        const text = [note, formatted, footer].filter(Boolean).join("\n\n");
        return {
          content: [{ type: "text" as const, text }, ...imageBlocks],
          ...(res.isError ? { isError: true } : {}),
        };
      }

      // Case 2: Determine target sources from `sources` array or `category`
      let targetSourceIds: SourceId[] = [];
      const invalid: string[] = [];
      if (sources && sources.length > 0) {
        for (const rawId of sources) {
          const group = rawId.trim().toLowerCase() as SourceGroup;
          const resolved = resolveSource(rawId);
          if (resolved) {
            targetSourceIds.push(resolved);
          } else if ((CATEGORY_KEYS as readonly string[]).includes(group)) {
            targetSourceIds.push(...categorySources(group));
          } else {
            invalid.push(rawId);
          }
        }
        if (targetSourceIds.length === 0) {
          return {
            content: [
              {
                type: "text",
                text: `Żadne ze wskazanych źródeł (${invalid.join(", ")}) nie jest aktywne. Identyfikatory (np. "ruj", "bn", "isap"): list_sources bez argumentów.`,
              },
            ],
            isError: true,
          };
        }
      } else if (category) {
        targetSourceIds = categorySources(category);
      } else {
        // Default fast cross-category core selection if neither category nor sources given
        const coreDefaults: SourceId[] = ["bn", "ruj", "rodbuk", "repod", "dane", "isap", "saos"];
        // shortcut: dopina źródła miejskie tylko przy słowie "Kraków" w zapytaniu; upgrade: routing po tematach (BDL, statystyki)
        const krakowSources: SourceId[] = /krak[oó]w|krakow/i.test(query ?? "")
          ? ["krakow_od", "krakow_strategia", "krakow_msip"]
          : [];
        targetSourceIds = [...coreDefaults, ...krakowSources].filter((id) => enabledSources.has(id));
      }

      const targetTools: CapturedTool[] = [];
      const withoutSearch: SourceId[] = [];
      for (const sourceId of new Set(targetSourceIds)) {
        const toolName = PRIMARY_SEARCH_TOOL_BY_SOURCE[sourceId];
        if (toolName === null) {
          withoutSearch.push(sourceId);
          continue;
        }
        const tool = toolName ? capturedTools.get(toolName) : (toolsBySource.get(sourceId) ?? [])[0];
        if (tool) targetTools.push(tool);
      }

      const skipped = [
        invalid.length ? `Pominięte nieznane lub wyłączone źródła: ${invalid.join(", ")} (identyfikatory: list_sources).` : "",
        // Przy fan-oucie po kategorii brak wyszukiwania to norma; zgłaszaj tylko źródła podane z nazwy.
        sources?.length && withoutSearch.length
          ? `Bez wyszukiwania: ${withoutSearch.join(", ")}. Użyj get_record z source i id albo operation: ${withoutSearch
              .flatMap((id) => toolsBySource.get(id) ?? [])
              .map((t) => `${t.name}(${Object.keys(t.schema).join(", ")})`)
              .join("; ")}.`
          : "",
        targetTools.length ? ignoredInputNote(targetTools, query, filters) : "",
      ]
        .filter(Boolean)
        .join("\n");

      if (targetTools.length === 0) {
        return {
          content: [
            {
              type: "text",
              text: skipped || "Brak skonfigurowanych narzędzi wyszukiwania dla wybranych źródeł.",
            },
          ],
          isError: true,
        };
      }

      const run = async (tool: CapturedTool) => {
        const result = await callAdapter(tool, query, limit_per_source, filters);
        const rawText = result.content
          .filter((c): c is { type: "text"; text: string } => c.type === "text")
          .map((c) => c.text)
          .join("\n");
        const compacted = formatAndSliceOutput(rawText, {
          format,
          maxChars: Number.MAX_SAFE_INTEGER,
          maxItems: limit_per_source,
        });
        return {
          source: tool.sourceId,
          operation: tool.name,
          isError: Boolean(result.isError),
          output: compacted,
          candidates: result.isError ? [] : extractDeepenCandidates(tool.sourceId, rawText),
        };
      };
      const deadlineMs = targetTools.length > 6 ? LARGE_FANOUT_DEADLINE_MS : FANOUT_DEADLINE_MS;
      const settled = await Promise.allSettled(
        targetTools.map(async (tool) => {
          const work = run(tool);
          if (targetTools.length === 1) return work;
          const result = await withDeadline(work, deadlineMs);
          // Bez tego Worker przerywa spóźnione zapytanie po wysłaniu odpowiedzi i ponowienie pyta od nowa.
          if (result === null) defer?.(work);
          return result;
        }),
      );

      // Kandydaci na przemian ze źródeł, żeby pierwsze bazy nie zajęły całej listy.
      const allCandidates: DeepenCandidate[] = [];
      for (let round = 0; round < 8 && allCandidates.length < 24; round++) {
        for (const item of settled) {
          const candidate = item.status === "fulfilled" ? item.value?.candidates[round] : undefined;
          if (candidate && allCandidates.length < 24) allCandidates.push(candidate);
        }
      }
      const footer = formatDeepenFooter(allCandidates);

      let anySuccess = false;
      const late: SourceId[] = [];
      const parts = settled.flatMap((item, i) => {
        const tool = targetTools[i];
        if (item.status === "fulfilled" && !item.value) {
          late.push(tool.sourceId);
          return [];
        }
        const value = item.status === "fulfilled" ? item.value : null;
        const ok = value !== null && !value.isError;
        anySuccess ||= ok;
        const reason = item.status === "rejected" ? item.reason : undefined;
        return {
          source: tool.sourceId,
          header: `=== [${tool.sourceId}] (${tool.name})${ok ? "" : " [BŁĄD]"} ===`,
          body: value ? value.output : reason instanceof Error ? reason.message : String(reason),
        };
      });
      // Ponowienie po jednym źródle, bo dwa naraz znów dostałyby krótki termin.
      const lateNote = late.length
        ? `Bez odpowiedzi w ${deadlineMs / 1000} s: ${late.join(", ")}. Ponów po jednym źródle na wywołanie (wtedy limit to 30 s), np. search ${JSON.stringify({ query, sources: [late[0]], filters })}.`
        : "";
      const notes = [skipped, lateNote].filter(Boolean).join("\n");
      // 160 znaków na źródło to nagłówek i wskazówka o przycięciu.
      const shares = fairShares(
        parts.map((p) => p.body.length),
        max_chars - footer.length - notes.length - parts.length * 160,
      );
      const sections = parts.map((p, i) => {
        const advice = parts.length === 1 ? NARROW_ONE_SOURCE : `Pełniej: sources=["${p.source}"].`;
        return `${p.header}\n${cutSearchOutput(p.body, shares[i], advice)}`;
      });
      const combined = cutSearchOutput(
        [notes, footer, ...sections].filter(Boolean).join("\n\n"),
        max_chars,
        "Zawęź: sources=[…] albo większe max_chars.",
      );

      return {
        content: [{ type: "text", text: combined }],
        ...(!anySuccess && settled.length > 0 ? { isError: true } : {}),
      };
    },
  );

  // ---------------------------------------------------------------------------
  // 3. get_record
  // ---------------------------------------------------------------------------
  server.tool(
    "get_record",
    [
      "Pobiera pełne metadane, treść dokumentu lub dane badawcze (PDF, HTML, XML/OAI-PMH/EAD, CSV, TSV, XLSX, ZIP, JSON) dla pojedynczego rekordu albo z adresu dokumentu w obsługiwanej bazie. Operacja tylko do odczytu.",
      'Przyjmuje identyfikator złożony w formacie "źródło:id" (np. "ruj:207985", "isap:DU/2023/123", "saos:12345", "wolnelektury:lalka"), osobne parametry source oraz id albo bezpośredni adres pliku/strony w parametrze url (bądź w polu id zaczynającym się od http/https).',
      "Automatycznie wykrywa powiązane pliki (PDF, CSV/XLSX, manifesty IIIF), odczytuje warstwę tekstową PDF i dane z arkuszy XLSX, wspiera wyszukiwanie w dokumencie (grep) i stronicowanie (offset i max_chars). Dla skanu wymagającego OCR podaje ścieżkę do pobranego pliku lub jego adres URL.",
      "Parametry operacji: list_sources z source=<id>. Dokumentacja: https://pamcp.pl/connectors.",
    ].join(" "),
    {
      id: z
        .string()
        .optional()
        .describe(
          'Identyfikator rekordu w formacie "źródło:id" (np. "ruj:207985", "isap:DU/2023/123"), sam identyfikator docelowego obiektu (UUID, numer ELI, slug, numer normy) lub adres URL dokumentu z obsługiwanej bazy (HTTP/HTTPS).',
        ),
      source: z
        .string()
        .optional()
        .describe(
          'Identyfikator źródła danych (np. "ruj", "bn", "isap", "saos", "wolnelektury", "rcin").',
        ),
      url: z
        .string()
        .optional()
        .describe(
          "Adres URL pliku lub strony z obsługiwanej domeny źródłowej. Narzędzie odczytuje m.in. PDF, XLSX, CSV, HTML i JSON.",
        ),
      operation: z
        .string()
        .optional()
        .describe(
          'Nazwa konkretnej operacji pobrania rekordu (np. "wolnelektury_get_collection", "nac_get_page", "bdl_get_data_by_unit"). Jeśli pominięta, wybierana jest domyślna operacja szczegółów dla danego źródła.',
        ),
      params: z
        .record(z.string(), z.unknown())
        .optional()
        .describe(
          "Dodatkowe parametry przekazywane do operacji szczegółów (np. format prezentacji, numer zestawu, język).",
        ),
      include_fulltext: z
        .boolean()
        .default(false)
        .describe(
          "Czy automatycznie pobrać i wyodrębnić pełny tekst z pierwszego wykrytego pliku powiązanego z rekordem (np. pliku PDF aktu prawnego, publikacji lub arkusza danych CSV/XLSX).",
        ),
      grep: z.string().trim().min(1).max(500).optional().describe("Dosłowna, niewrażliwa na wielkość liter fraza wyszukiwana w treści dokumentu."),
      max_rows: z
        .number()
        .int()
        .min(1)
        .max(2000)
        .default(200)
        .describe(
          "Maksymalna liczba wierszy zwracana podczas parsowania plików tabelarycznych CSV, TSV oraz arkuszy XLSX (1–2000).",
        ),
      offset: z
        .number()
        .int()
        .min(0)
        .default(0)
        .describe("Przesunięcie znakowe od początku dokumentu do stronicowania długich treści."),
      max_chars: z
        .number()
        .int()
        .min(1000)
        .max(100000)
        .default(30000)
        .describe("Maksymalna liczba znaków zwracana w jednym wywołaniu (1000–100000; domyślnie 30000). Dalsza część: offset."),
      format: z
        .enum(["concise", "detailed", "raw"])
        .default("detailed")
        .describe(
          "Format odpowiedzi: detailed (oczyszczony tekst, pełne pola i wykryte pliki do pobrania), concise (skrócony) lub raw (surowa odpowiedź bez ekstrakcji).",
        ),
    },
    {
      title: "Pobranie rekordu i pełnego tekstu — Polish Academic",
      ...ROUTER_READ_ONLY_ANNOTATIONS,
    },
    async ({
      id,
      source,
      url,
      operation,
      params,
      include_fulltext,
      grep,
      max_rows,
      offset,
      max_chars,
      format,
    }) => {
      // Direct URL mode accepts a document address in either field.
      const directUrl =
        url?.trim() ||
        (id && /^https?:\/\//i.test(id.trim()) ? id.trim() : undefined);
      // Pages of local governments and institutions go through bip_get: its host list and robots.txt.
      let directHost = "";
      try {
        directHost = directUrl ? new URL(directUrl).hostname : "";
      } catch {
        // fetchAndParseUrl reports the bad address.
      }
      const bipUrl = Boolean(directHost) && enabledSources.has("bip") && !isDocumentHost(directHost) && isBipHost(directHost);

      if (directUrl && !bipUrl) {
        try {
          const parsedDoc = await fetchAndParseUrl(directUrl, {
            grep,
            offset,
            maxChars: max_chars,
            maxRows: max_rows,
            format,
          });
          const headerLines = [
            `=== POBRANY DOKUMENT / ZBIÓR DANYCH ===`,
            `URL: ${parsedDoc.url}`,
            `Format: ${parsedDoc.detectedFormat.toUpperCase()} (${parsedDoc.contentType || "auto"}, ${parsedDoc.byteLength} bajtów)`,
          ];
          if (parsedDoc.metadata.pageCountEstimate) {
            headerLines.push(`Szacowana liczba stron PDF: ${parsedDoc.metadata.pageCountEstimate}`);
          }
          if (parsedDoc.metadata.totalRows !== undefined) {
            headerLines.push(
              `Wiersze danych: ${parsedDoc.metadata.matchedRows} pasujących z ${parsedDoc.metadata.totalRows} łącznie`,
            );
          }
          if (parsedDoc.discoveredFiles.length > 0) {
            headerLines.push(
              `Wykryte pliki powiązane (${parsedDoc.discoveredFiles.length}):`,
              ...parsedDoc.discoveredFiles
                .slice(0, 10)
                .map((f) => `  - [${f.type.toUpperCase()}] ${f.label}: ${f.url}`),
            );
          }
          const note = await unreadableDocumentNote(parsedDoc, saveDocuments);
          if (note) headerLines.push(note);
          headerLines.push("---", parsedDoc.text);
          return {
            content: [{ type: "text", text: headerLines.join("\n") }],
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          return {
            content: [
              {
                type: "text",
                text: `Błąd podczas pobierania lub parsowania dokumentu z adresu ${directUrl}: ${msg}`,
              },
            ],
            isError: true,
          };
        }
      }

      let resolvedSource = bipUrl ? "bip" : source ? (resolveSource(source) ?? source.trim()) : undefined;
      let resolvedId = bipUrl ? directUrl : id?.trim();

      // Identyfikator skopiowany z wyników ("saos:123") razem z source="saos".
      if (resolvedSource && resolvedId?.toLowerCase().startsWith(`${resolvedSource.toLowerCase()}:`)) {
        resolvedId = resolvedId.slice(resolvedSource.length + 1).trim();
      }

      if (!resolvedSource && resolvedId && resolvedId.includes(":")) {
        const colonIdx = resolvedId.indexOf(":");
        const prefix = resolvedId.slice(0, colonIdx).trim();
        if (enabledSources.has(prefix as SourceId)) {
          resolvedSource = prefix;
          resolvedId = resolvedId.slice(colonIdx + 1).trim();
        }
      }

      let targetTool: CapturedTool | undefined;
      if (operation) {
        const opName = operation.trim();
        const candidate = capturedTools.get(opName);
        if (!candidate || !enabledSources.has(candidate.sourceId)) {
          return {
            content: [
              {
                type: "text",
                text: `Nieznana lub wyłączona operacja "${operation}". Nazwy operacji: list_sources z category=<nazwa> albo source=<id>.`,
              },
            ],
            isError: true,
          };
        }
        targetTool = candidate;
      } else if (resolvedSource) {
        targetTool = primaryRecordTool(resolvedSource as SourceId);
      }

      if (!targetTool) {
        return {
          content: [
            {
              type: "text",
              text: resolvedSource
                ? `Źródło "${resolvedSource}" nie udostępnia domyślnej operacji pobierania rekordu. Sprawdź operacje w list_sources.`
                : 'Nie wskazano źródła, operacji ani adresu URL. Podaj parametr source (np. "ruj", "isap", "saos"), identyfikator złożony w polu id (np. "ruj:207985"), adres http/https w polu url albo nazwę operacji w polu operation.',
            },
          ],
          isError: true,
        };
      }

      // bip_get cuts and searches its own text, so it gets the paging arguments and its answer is not cut again.
      const pagesItself = "max_chars" in targetTool.schema;
      const args = buildGetRecordArgs(targetTool, resolvedId, pagesItself ? { grep, offset, max_chars, ...params } : params);
      const result = unusableArgs(targetTool, args) ?? (await targetTool.handler(args));
      const rawText = result.content
        .filter((c): c is { type: "text"; text: string } => c.type === "text")
        .map((c) => c.text)
        .join("\n");
      const imageBlocks = result.content.filter(
        (c): c is { type: "image"; data: string; mimeType: string } => c.type === "image",
      );

      const discoveredFiles = discoverBitstreamsInText(rawText, targetTool.sourceId);
      let bodyText = rawText;

      if (grep && grep.trim().length > 0 && !include_fulltext && !pagesItself) {
        const cleanedForGrep = formatAndSliceOutput(rawText, {
          format: format === "raw" ? "raw" : "detailed",
          offset: 0,
          maxChars: 500_000,
          maxItems: 500,
        });
        bodyText = grepExtractedText(cleanedForGrep, grep.trim()).matchedText;
      }

      const slicedMeta = formatAndSliceOutput(bodyText, {
        format: grep ? "raw" : format,
        offset: include_fulltext || pagesItself ? 0 : offset,
        maxChars: include_fulltext ? Math.min(6000, Math.floor(max_chars / 2)) : pagesItself ? Infinity : max_chars,
        maxItems: 50,
      });

      const sections: string[] = [slicedMeta];

      if (discoveredFiles.length > 0 && format !== "raw") {
        sections.push(
          [
            "",
            "=== WYKRYTE PLIKI DO POBRANIA I ANALIZY PEŁNOTEKSTOWEJ (wywołaj get_record z url=...) ===",
            ...discoveredFiles.map((f) => `- [${f.type.toUpperCase()}] ${f.label}: ${f.url}`),
          ].join("\n"),
        );
      }

      if (include_fulltext && discoveredFiles.length > 0) {
        // Prefer rich content formats (PDF, EPUB, CSV, TSV, XLSX, TXT) over XML/HTML
        const PRIORITY = ["pdf", "epub", "csv", "tsv", "xlsx", "txt", "html", "xml"];
        let preferred: DiscoveredFile | undefined;
        for (const p of PRIORITY) {
          const match = discoveredFiles.find((f) => f.type === p);
          if (match) {
            preferred = match;
            break;
          }
        }
        if (!preferred) preferred = discoveredFiles[0];
        try {
          const fulltextBudget = Math.max(2000, max_chars - sections.join("\n").length);
          const parsedDoc = await fetchAndParseUrl(preferred.url, {
            grep,
            offset,
            maxChars: fulltextBudget,
            maxRows: max_rows,
            format,
          });
          const note = await unreadableDocumentNote(parsedDoc, saveDocuments);
          sections.push(
            [
              "",
              `=== AUTOMATYCZNIE POBRANY PEŁNY TEKST / DANE: ${preferred.label} (${parsedDoc.detectedFormat.toUpperCase()}, ${parsedDoc.byteLength} B) ===`,
              ...(note ? [note] : []),
              parsedDoc.text,
            ].join("\n"),
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          sections.push(
            `\n[Uwaga: nie udało się automatycznie pobrać pliku ${preferred.url}: ${msg}]`,
          );
        }
      }

      return {
        content: [{ type: "text" as const, text: sections.join("\n") }, ...imageBlocks],
        ...(result.isError ? { isError: true } : {}),
      };
    },
  );

  // ---------------------------------------------------------------------------
  // 4. MCP Resource Templates (for Claude Desktop / Code & Cursor `@resource` mentions)
  // ---------------------------------------------------------------------------
  server.resource(
    "polish-academic-record",
    new ResourceTemplate("polish-academic://record/{source}/{id}", { list: undefined }),
    {
      description:
        "Rekord lub publikacja z polskiej bazy naukowej/publicznej/archiwalnej (np. polish-academic://record/ruj/207985)",
      mimeType: "text/plain",
    },
    async (uri, variables) => {
      const src = String(variables.source ?? "").trim() as SourceId;
      const recId = decodeURIComponent(String(variables.id ?? "").trim());
      const tool = primaryRecordTool(src);
      if (!tool) {
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: "text/plain",
              text: `Nieznane lub wyłączone źródło "${src}".`,
            },
          ],
        };
      }
      const args = buildGetRecordArgs(tool, recId, undefined);
      const res = await tool.handler(args);
      const rawText = res.content
        .filter((c): c is { type: "text"; text: string } => c.type === "text")
        .map((c) => c.text)
        .join("\n");
      const discovered = discoverBitstreamsInText(rawText, tool.sourceId);
      const cleaned = formatAndSliceOutput(rawText, {
        format: "detailed",
        maxChars: 30_000,
      });
      const filesFooter =
        discovered.length > 0
          ? `\n\n=== WYKRYTE PLIKI ===\n${discovered.map((f) => `- [${f.type.toUpperCase()}] ${f.label}: ${f.url}`).join("\n")}`
          : "";
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "text/plain",
            text: `${cleaned}${filesFooter}`,
          },
        ],
      };
    },
  );
}
