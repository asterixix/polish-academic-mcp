import { toToolErrorText } from "../tool-error-handling.js";
/**
 * arXiv — preprinty z fizyki, matematyki, informatyki i nauk pokrewnych (arxiv.org).
 * Oficjalne API: https://export.arxiv.org/api/query (Atom 1.0, bez klucza).
 * Zasady użycia API: nie więcej niż 1 zapytanie na 3 s, dlatego odpowiedzi są cache'owane.
 *
 * Tools:
 *   arxiv_search    — wyszukiwanie (składnia arXiv: all:, ti:, au:, abs:, cat:).
 *   arxiv_get_paper — metadane jednego preprintu po identyfikatorze arXiv.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Env } from "../types.js";
import { cachedFetch, makeCacheKey } from "../cache.js";
import { plainText, trunc } from "./citation-meta.js";

const API_BASE = "https://export.arxiv.org/api/query";
const CACHE_TTL = 86_400; // 24 h

const tag = (xml: string, name: string): string =>
  plainText(xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))?.[1] ?? "");

function summarize(xml: string): string {
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => m[1]);
  const items = entries.map((e) => {
    const id = tag(e, "id").replace(/^https?:\/\/arxiv\.org\/abs\//, "");
    return {
      id,
      url: `https://arxiv.org/abs/${id}`,
      pdf_url: `https://arxiv.org/pdf/${id}`,
      title: tag(e, "title"),
      authors: [...e.matchAll(/<author>\s*<name>([^<]*)<\/name>/g)].map((a) => plainText(a[1])),
      published: tag(e, "published"),
      updated: tag(e, "updated"),
      categories: [...e.matchAll(/<category term="([^"]+)"/g)].map((c) => c[1]),
      doi: tag(e, "arxiv:doi") || undefined,
      journal_ref: tag(e, "arxiv:journal_ref") || undefined,
      abstract: trunc(tag(e, "summary"), 1500),
    };
  });
  // Błędy API wracają jako 200 z pojedynczym wpisem "Error".
  if (items.length === 1 && items[0].url.includes("/api/errors")) {
    throw new Error(`arXiv API: ${items[0].abstract}`);
  }
  return JSON.stringify({ total: Number(tag(xml, "opensearch:totalResults")) || 0, items }, null, 2);
}

/** Zwykłe słowa dostają prefiks all:, a operatory między nimi zostają operatorami. */
export function arxivQuery(query: string): string {
  if (query.includes(":")) return query;
  const groups = query.trim().split(/\s+(ANDNOT|AND|OR)\s+/);
  return groups
    .map((part, i) => {
      if (i % 2) return part;
      const words = part.split(/\s+/).map((w) => `all:${w}`).join(" AND ");
      return groups.length > 1 ? `(${words})` : words;
    })
    .join(" ");
}

async function fetchArxiv(env: Env, key: string, params: URLSearchParams): Promise<string> {
  return summarize(
    await cachedFetch(env.CACHE_KV, key, `${API_BASE}?${params}`, {}, CACHE_TTL),
  );
}

export function registerArxivTools(server: McpServer, env: Env): void {
  server.tool(
    "arxiv_search",
    [
      "Wyszukiwanie preprintów w arXiv (arxiv.org) przez oficjalne API.",
      "Zapytanie może używać składni arXiv: all:, ti: (tytuł), au: (autor), abs: (streszczenie),",
      "cat: (kategoria, np. cs.LG) oraz operatorów AND/OR/ANDNOT, np. 'au:Novoselov AND ti:graphene'.",
      "Zwykłe słowa bez prefiksu są szukane we wszystkich polach.",
    ].join(" "),
    {
      query: z.string().min(1).describe("Zapytanie, zwykłe słowa lub składnia arXiv (ti:, au:, cat:)."),
      limit: z.number().int().min(1).max(50).default(10).describe("Liczba wyników (1–50)."),
      start: z.number().int().min(0).default(0).describe("Przesunięcie początkowe (paginacja od zera)."),
      sort_by: z
        .enum(["relevance", "lastUpdatedDate", "submittedDate"])
        .default("relevance")
        .describe("Kryterium sortowania."),
      sort_order: z.enum(["ascending", "descending"]).default("descending").describe("Kierunek sortowania."),
    },
    async ({ query, limit, start, sort_by, sort_order }) => {
      try {
        const search_query = arxivQuery(query);
        const params = new URLSearchParams({
          search_query,
          start: String(start),
          max_results: String(limit),
          sortBy: sort_by,
          sortOrder: sort_order,
        });
        const key = makeCacheKey("arxiv_search", { search_query, start, limit, sort_by, sort_order });
        return { content: [{ type: "text", text: await fetchArxiv(env, key, params) }] };
      } catch (e) {
        return {
          content: [{ type: "text", text: `Error searching arXiv: ${toToolErrorText(e)}` }],
          isError: true,
        };
      }
    },
  );

  server.tool(
    "arxiv_get_paper",
    "Pobiera metadane i streszczenie jednego preprintu arXiv po identyfikatorze (pole 'id' z arxiv_search).",
    {
      id: z
        .string()
        .min(1)
        .describe("Identyfikator arXiv, np. '2101.00001', '2101.00001v2', 'hep-th/9901001' lub adres arxiv.org/abs/…"),
    },
    async ({ id }) => {
      try {
        const clean = id
          .trim()
          .replace(/^https?:\/\/arxiv\.org\/(?:abs|pdf)\//, "")
          .replace(/^arxiv:/i, "")
          .replace(/\.pdf$/, "");
        const params = new URLSearchParams({ id_list: clean });
        const key = makeCacheKey("arxiv_get_paper", { id: clean });
        return { content: [{ type: "text", text: await fetchArxiv(env, key, params) }] };
      } catch (e) {
        return {
          content: [{ type: "text", text: `Error fetching arXiv paper ${id}: ${toToolErrorText(e)}` }],
          isError: true,
        };
      }
    },
  );
}
