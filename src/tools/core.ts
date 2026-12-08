import { toToolErrorText } from "../tool-error-handling.js";
/**
 * CORE — agregator publikacji open access z repozytoriów na całym świecie (core.ac.uk).
 * Oficjalne API v3: https://api.core.ac.uk/v3 (JSON). Działa anonimowo z niskim limitem
 * zapytań; opcjonalny CORE_API_KEY (darmowa rejestracja na core.ac.uk/services/api)
 * jest wysyłany jako nagłówek Authorization: Bearer i podnosi limit.
 *
 * Tools:
 *   core_search   — wyszukiwanie prac (works) z filtrami składni Elasticsearch/CORE.
 *   core_get_work — metadane i pełny tekst (jeśli CORE go zindeksował) jednej pracy po ID CORE.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Env } from "../types.js";
import { cachedFetch, makeCacheKey } from "../cache.js";
import { trunc } from "./citation-meta.js";

const API_BASE = "https://api.core.ac.uk/v3";
const CACHE_TTL = 86_400; // 24 h

/* eslint-disable @typescript-eslint/no-explicit-any */
function headers(env: Env): Record<string, string> {
  const key = env.CORE_API_KEY?.trim();
  return key ? { Accept: "application/json", Authorization: `Bearer ${key}` } : { Accept: "application/json" };
}

function summarizeWork(w: any, withFullText: boolean): Record<string, unknown> {
  return {
    id: w.id !== undefined ? String(w.id) : undefined,
    url: w.id !== undefined ? `https://core.ac.uk/works/${w.id}` : undefined,
    title: w.title || undefined,
    authors: (w.authors ?? []).map((a: any) => a?.name).filter(Boolean),
    year: w.yearPublished || undefined,
    published: w.publishedDate || undefined,
    doi: w.doi || undefined,
    publisher: w.publisher || undefined,
    document_type: w.documentType || undefined,
    language: w.language?.name || undefined,
    citation_count: w.citationCount || undefined,
    download_url: w.downloadUrl || undefined,
    abstract: w.abstract ? trunc(String(w.abstract), withFullText ? 4000 : 600) : undefined,
    // shortcut: pełny tekst ucięty do 30 tys. znaków, upgrade: paginacja lub content-fetcher po download_url
    full_text: withFullText && w.fullText ? trunc(String(w.fullText), 30_000) : undefined,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export function registerCoreTools(server: McpServer, env: Env): void {
  server.tool(
    "core_search",
    [
      "Wyszukiwanie publikacji open access w agregatorze CORE (core.ac.uk), który zbiera prace z repozytoriów instytucjonalnych i czasopism na całym świecie.",
      "Zapytanie obsługuje pola, np. 'title:\"machine learning\" AND yearPublished:2023', 'authors:Kowalski', 'doi:\"10.1234/abc\"'.",
      "Bez klucza CORE_API_KEY obowiązuje niski limit zapytań (przy błędzie 429 odczekaj).",
    ].join(" "),
    {
      query: z.string().min(1).describe("Zapytanie tekstowe lub ze składnią pól CORE (title:, authors:, yearPublished:)."),
      limit: z.number().int().min(1).max(100).default(10).describe("Liczba wyników (1–100)."),
      offset: z.number().int().min(0).default(0).describe("Przesunięcie początkowe (paginacja od zera)."),
    },
    async ({ query, limit, offset }) => {
      try {
        const url = `${API_BASE}/search/works/?${new URLSearchParams({ q: query, limit: String(limit), offset: String(offset) })}`;
        const data = await cachedFetch(
          env.CACHE_KV,
          makeCacheKey("core_search", { query, limit, offset }),
          url,
          { headers: headers(env) },
          CACHE_TTL,
        );
        const json = JSON.parse(data);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                { total: json.totalHits, items: (json.results ?? []).map((w: unknown) => summarizeWork(w, false)) },
                null,
                2,
              ),
            },
          ],
        };
      } catch (e) {
        return {
          content: [{ type: "text", text: `Error searching CORE: ${toToolErrorText(e)}` }],
          isError: true,
        };
      }
    },
  );

  server.tool(
    "core_get_work",
    "Pobiera metadane jednej pracy z CORE po identyfikatorze CORE (pole 'id' z core_search), wraz z pełnym tekstem, jeśli jest zindeksowany.",
    {
      id: z.string().regex(/^\d+$/, "liczba, np. 41075535").describe("Identyfikator CORE (liczba), np. 41075535."),
    },
    async ({ id }) => {
      try {
        const data = await cachedFetch(
          env.CACHE_KV,
          makeCacheKey("core_get_work", { id }),
          `${API_BASE}/works/${id}`,
          { headers: headers(env) },
          CACHE_TTL,
        );
        return { content: [{ type: "text", text: JSON.stringify(summarizeWork(JSON.parse(data), true), null, 2) }] };
      } catch (e) {
        return {
          content: [{ type: "text", text: `Error fetching CORE work ${id}: ${toToolErrorText(e)}` }],
          isError: true,
        };
      }
    },
  );
}
