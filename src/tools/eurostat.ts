/**
 * Eurostat dissemination API, no key.
 * Docs: https://ec.europa.eu/eurostat/web/user-guides/data-browser/api-data-access
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import type { Env } from "../types.js";
import { fold, readTool, upstreamError } from "./shared.js";

const API = "https://ec.europa.eu/eurostat/api/dissemination";
const TTL = 86_400;

type Dataset = { code: string; title: string; type: string; updated: string; start: string; end: string };

type JsonStat = {
  label?: string;
  updated?: string;
  id: string[];
  size: number[];
  value: Record<string, number | null>;
  status?: Record<string, string>;
  dimension: Record<string, { label?: string; category: { index: Record<string, number>; label?: Record<string, string> } }>;
};

// The 2 MB catalogue is above what the hosted cache keeps, so the parsed list stays in memory.
let catalogue: { until: number; rows: Dataset[] } | undefined;

function parseCatalogue(text: string): Dataset[] {
  const rows = new Map<string, Dataset>();
  for (const line of text.split("\n").slice(1)) {
    const [title, code, type, updated, , start, end] = line.split("\t").map((c) => c.replace(/^"|"\s*$/g, "").trim());
    // A dataset is listed once per theme folder it belongs to.
    if ((type === "dataset" || type === "table") && !rows.has(code)) rows.set(code, { code, title, type, updated, start, end });
  }
  return [...rows.values()];
}

/** JSON-stat keeps values under one flat index; turn them back into labelled rows. */
function toRows(data: JsonStat, maxRows: number) {
  const codes = data.id.map((dim) => {
    const index = data.dimension[dim].category.index;
    return Object.keys(index).sort((a, b) => index[a] - index[b]);
  });
  const values = Object.entries(data.value)
    .filter(([, value]) => value !== null)
    .sort(([a], [b]) => Number(a) - Number(b));
  const rows = values.slice(0, maxRows).map(([flat, value]) => {
    const row: Record<string, unknown> = {};
    let rest = Number(flat);
    for (let i = data.id.length - 1; i >= 0; i--) {
      if (data.size[i] > 1 || data.id[i] === "time") row[data.id[i]] = codes[i][rest % data.size[i]];
      rest = Math.floor(rest / data.size[i]);
    }
    row.value = value;
    if (data.status?.[flat]) row.status = data.status[flat];
    return row;
  });
  return { total_values: values.length, truncated: values.length > rows.length, rows };
}

export function registerEurostatTools(server: McpServer, env: Env): void {
  readTool(
    server,
    "eurostat_search_datasets",
    "Wyszukuje zbiory Eurostatu po angielskich słowach z tytułu lub po kodzie. Zwraca kody dla eurostat_get_data.",
    {
      query: z.string().trim().min(2).max(200).describe("Słowa po angielsku, np. unemployment annual, albo kod zbioru."),
      limit: z.number().int().min(1).max(50).default(10).describe("Maksymalna liczba zbiorów."),
      offset: z.number().int().min(0).default(0).describe("Liczba zbiorów do pominięcia."),
    },
    async ({ query, limit, offset }) => {
      if (!catalogue || catalogue.until < Date.now()) {
        const url = `${API}/catalogue/toc/txt?lang=en`;
        const text = await cachedFetch(env.CACHE_KV, makeCacheKey("eurostat_catalogue", {}), url, {}, TTL);
        catalogue = { until: Date.now() + TTL * 1000, rows: parseCatalogue(text) };
      }
      const words = fold(query).split(/\s+/);
      const matches = catalogue.rows
        .filter((d) => d.code.toLowerCase() === query.toLowerCase() || words.every((w) => fold(d.title).includes(w)))
        .sort((a, b) => Number(a.type === "table") - Number(b.type === "table") || a.title.length - b.title.length);
      const items = matches.slice(offset, offset + limit).map(({ code, ...d }) => ({ get_record: `eurostat:${code}`, code, ...d }));
      return { total: matches.length, next_offset: offset + items.length < matches.length ? offset + items.length : null, items };
    },
  );

  readTool(
    server,
    "eurostat_get_data",
    "Pobiera dane zbioru Eurostatu jako wiersze z kodami wymiarów i objaśnieniami po angielsku. Domyślnie Polska i 10 ostatnich okresów. Zawęź wynik parametrem dimensions.",
    {
      id: z.string().regex(/^[A-Za-z0-9_$]{2,80}$/, "kod zbioru, np. une_rt_a").describe("Kod zbioru zwrócony przez eurostat_search_datasets, np. une_rt_a."),
      geo: z.string().default("PL").describe("Kody krajów lub regionów po przecinku, np. PL,DE. Pusty napis pomija filtr."),
      last_periods: z.number().int().min(1).max(100).default(10).describe("Liczba ostatnich okresów."),
      dimensions: z.record(z.string(), z.string()).optional().describe('Filtry wymiarów, np. {"sex":"T","age":"Y15-74"}; kilka kodów po przecinku.'),
      max_rows: z.number().int().min(1).max(1000).default(200).describe("Ile wierszy zwrócić (najwyżej 1000)."),
    },
    async ({ id, geo, last_periods, dimensions = {}, max_rows }) => {
      const params = new URLSearchParams({ format: "JSON", lang: "en" });
      for (const [key, value] of Object.entries({ geo, ...dimensions })) {
        for (const code of value.split(",").map((c) => c.trim()).filter(Boolean)) params.append(key, code);
      }
      if (!["time", "sinceTimePeriod", "untilTimePeriod"].some((key) => params.has(key))) {
        params.set("lastTimePeriod", String(last_periods));
      }
      const url = `${API}/statistics/1.0/data/${encodeURIComponent(id)}?${params}`;
      let data: JsonStat;
      try {
        data = JSON.parse(await cachedFetch(env.CACHE_KV, makeCacheKey("eurostat_data", { url }), url, {}, TTL)) as JsonStat;
      } catch (err) {
        throw upstreamError("Eurostat", err);
      }
      return {
        dataset: id,
        title: data.label,
        updated: data.updated,
        source_url: url,
        dimensions: Object.fromEntries(
          data.id.map((dim) => [dim, { label: data.dimension[dim].label, values: data.dimension[dim].category.label }]),
        ),
        ...toRows(data, max_rows),
      };
    },
  );
}
