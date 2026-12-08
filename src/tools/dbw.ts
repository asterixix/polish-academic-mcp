/**
 * GUS Dziedzinowe Bazy Wiedzy (DBW), no key. Anonymous limits: 5 requests a second, 100 in 15 minutes.
 * Docs: https://api-dbw.stat.gov.pl/apidocs/index.html
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import type { Env } from "../types.js";
import { fold, InputError, readTool, upstreamError } from "./shared.js";

const API = "https://api-dbw.stat.gov.pl/api/1.1.0";
const TTL = 86_400;
const YEARLY = 282; // id-okres of annual data

// Marks on a value. Codes missing here mean "does not apply".
const NO_VALUE: Record<number, string> = {
  38: "brak informacji lub tajemnica statystyczna",
  42: "zjawisko nie wystąpiło",
  601: "dane tajne",
  725: "wartość mniejsza niż format prezentacji",
};
const FLAGS: Record<number, string> = {
  1: "przerwa w szeregu", 29: "szacunek", 30: "prognoza", 31: "dane wstępne", 32: "dane skorygowane",
  33: "pełna zbiorowość", 34: "dane eksperymentalne", 35: "dane imputowane", 251: "niska precyzja",
  305: "pełna zbiorowość, skorygowane", 306: "szacunek, skorygowany", 307: "prognoza, skorygowana",
  308: "wstępne, skorygowane", 309: "imputowane, skorygowane", 310: "eksperymentalne, skorygowane",
  311: "niska precyzja, skorygowane", 346: "dane ostateczne", 448: "przerwa w szeregu, skorygowane",
  474: "notka informacyjna", 629: "przerwa w szeregu, wstępne", 630: "przerwa w szeregu, ostateczne",
};

type CatalogueRow = { "id-zmienna": number; "nazwa-zmienna": string; "id-przekroj": number; "nazwa-przekroj": string; "id-okres": number };
type Section = { variable: string; section: string; periods: number[] };
type Position = { "id-wymiar": number; "nazwa-wymiar": string; "id-pozycja": number; "nazwa-pozycja": string };
type Presentation = { "id-sposob-prezentacji-miara": number; nazwa: string; "nazwa-sposob-prezentacji": string };
type DataRow = Record<string, number | null>;

// About 10 000 rows over several requests; grouped once and kept in memory.
let catalogue: { until: number; sections: Map<string, Section> } | undefined;

export function registerDbwTools(server: McpServer, env: Env): void {
  async function get<T>(path: string): Promise<T> {
    const url = `${API}/${path}`;
    return JSON.parse(await cachedFetch(env.CACHE_KV, makeCacheKey("dbw", { path }), url, {}, TTL)) as T;
  }

  /** Dictionaries are small enough to ask for whole. */
  const dictionary = async <T>(name: string) => (await get<{ data: T[] }>(`dictionaries/${name}?page-size=1000&page=1&lang=pl`)).data;

  const periodNames = async () =>
    new Map((await dictionary<{ "id-okres": number; opis: string }>("periods-dictionary")).map((p) => [p["id-okres"], p.opis]));

  async function sections(): Promise<Map<string, Section>> {
    if (catalogue && catalogue.until > Date.now()) return catalogue.sections;
    // Pages of 1700 rows stay below what the hosted cache keeps.
    const page = (n: number) =>
      get<{ "page-count": number; data: CatalogueRow[] }>(`variable/variable-section-periods?ile-na-stronie=1700&numer-strony=${n}&lang=pl`);
    const pages = [await page(0)];
    // "page-count" is the number of the last page. Four at a time stays under the rate limit.
    const last = pages[0]["page-count"];
    for (let n = 1; n <= last; n += 4) {
      pages.push(...(await Promise.all(Array.from({ length: Math.min(4, last - n + 1) }, (_, i) => page(n + i)))));
    }
    const found = new Map<string, Section>();
    for (const row of pages.flatMap((p) => p.data)) {
      const key = `${row["id-zmienna"]}/${row["id-przekroj"]}`;
      const entry = found.get(key) ?? { variable: row["nazwa-zmienna"], section: row["nazwa-przekroj"], periods: [] };
      entry.periods.push(row["id-okres"]);
      found.set(key, entry);
    }
    catalogue = { until: Date.now() + TTL * 1000, sections: found };
    return found;
  }

  readTool(
    server,
    "dbw_search_variables",
    "Wyszukuje zmienne w Dziedzinowych Bazach Wiedzy GUS po nazwie zmiennej i przekroju. Zwraca identyfikatory zmienna/przekrój i dostępne okresy dla dbw_get_data.",
    {
      query: z.string().trim().min(2).max(200).describe("Słowa z nazwy, np. bezrobocia województwa; wszystkie muszą wystąpić."),
      limit: z.number().int().min(1).max(50).default(10).describe("Maksymalna liczba wyników."),
      offset: z.number().int().min(0).default(0).describe("Liczba wyników do pominięcia."),
    },
    async ({ query, limit, offset }) => {
      const words = fold(query).split(/\s+/);
      const matches = [...(await sections())].filter(([, s]) => {
        const text = fold(`${s.variable} ${s.section}`);
        return words.every((w) => text.includes(w));
      });
      const names = await periodNames();
      const items = matches.slice(offset, offset + limit).map(([key, s]) => ({
        get_record: `dbw:${key}`,
        variable: s.variable,
        section: s.section,
        periods: Object.fromEntries(s.periods.map((id) => [id, names.get(id)])),
      }));
      return { total: matches.length, items };
    },
  );

  readTool(
    server,
    "dbw_get_data",
    "Dane z DBW dla zmiennej i przekroju w wybranym roku i okresie, z nazwami wymiarów, jednostkami i oznaczeniami braków. Zawęź wynik parametrem filtr, np. Polska ogółem.",
    {
      id: z.string().regex(/^\d+\/\d+$/, "zmienna/przekrój, np. 1/221").describe("Identyfikator z dbw_search_variables: zmienna/przekrój."),
      rok: z.number().int().min(1990).max(2100).optional().describe("Rok danych; domyślnie poprzedni."),
      okres: z.number().int().positive().optional().describe("Identyfikator okresu z dbw_search_variables; domyślnie dane roczne."),
      filtr: z.string().trim().min(1).max(200).optional().describe("Słowa, które muszą wystąpić w nazwach pozycji wiersza."),
      limit: z.number().int().min(1).max(500).default(100).describe("Ile wierszy zwrócić."),
      offset: z.number().int().min(0).default(0).describe("Liczba pasujących wierszy do pominięcia."),
      page: z.number().int().min(1).default(1).describe("Strona po 5000 wierszy źródłowych, dla bardzo dużych przekrojów."),
    },
    async ({ id, rok = new Date().getFullYear() - 1, okres, filtr, limit, offset, page }) => {
      const entry = (await sections()).get(id);
      if (!entry) throw new InputError(`DBW: nie ma zmiennej i przekroju ${id}. Użyj dbw_search_variables.`);
      const period = okres ?? (entry.periods.includes(YEARLY) ? YEARLY : entry.periods[0]);
      const [variable, section] = id.split("/");
      let data: { "page-count": number; data: DataRow[] };
      try {
        data = await get(
          `variable/variable-data-section?id-zmienna=${variable}&id-przekroj=${section}&id-rok=${rok}&id-okres=${period}&ile-na-stronie=5000&numer-strony=${page - 1}&lang=pl`,
        );
      } catch (err) {
        if ((err as { status?: number }).status === 404) {
          throw new InputError(`DBW: brak danych za rok ${rok} i okres ${period}. Podaj inny rok (rok) lub okres (okres) w params.`);
        }
        throw upstreamError("DBW", err);
      }
      const positions = await get<Position[]>(`variable/variable-section-position?id-przekroj=${section}&lang=pl`);
      const dimensions = new Map(positions.map((p) => [p["id-wymiar"], p["nazwa-wymiar"]]));
      const labels = new Map(positions.map((p) => [p["id-pozycja"], p["nazwa-pozycja"]]));
      const measures = new Map(
        (await dictionary<Presentation>("way-of-presentation")).map((m) => [
          m["id-sposob-prezentacji-miara"],
          `${m["nazwa-sposob-prezentacji"]} ${m.nazwa}`,
        ]),
      );

      const wanted = fold(filtr ?? "").split(/\s+/).filter(Boolean);
      const rows = data.data.flatMap((row) => {
        const out: Record<string, unknown> = {};
        for (let n = 1; row[`id-wymiar-${n}`]; n++) {
          out[dimensions.get(row[`id-wymiar-${n}`]!) ?? `wymiar-${n}`] = labels.get(row[`id-pozycja-${n}`]!);
        }
        const text = fold(Object.values(out).join(" "));
        if (!wanted.every((w) => text.includes(w))) return [];
        const missing = NO_VALUE[row["id-brak-wartosci"]!] ?? NO_VALUE[row["id-tajnosci"]!];
        return [{ ...out, value: missing ? null : row.wartosc, measure: measures.get(row["id-sposob-prezentacji-miara"]!), note: missing, flag: FLAGS[row["id-flaga"]!] }];
      });
      const shown = rows.slice(offset, offset + limit);
      return {
        variable: entry.variable,
        section: entry.section,
        year: rok,
        period: { id: period, label: (await periodNames()).get(period) },
        total_rows: rows.length,
        next_offset: offset + shown.length < rows.length ? offset + shown.length : null,
        pages: data["page-count"] + 1,
        rows: shown,
      };
    },
  );
}
