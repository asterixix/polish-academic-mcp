import { toToolErrorText } from "../tool-error-handling.js";
/**
 * F1000Research — platforma open access z otwartym recenzowaniem po publikacji (f1000research.com).
 * Brak publicznego JSON API, więc wyniki są pobierane ze strony wyszukiwania
 * (https://f1000research.com/search?q=…), a szczegóły z metadanych `citation_*` artykułu.
 *
 * Tools:
 *   f1000_search      — wyszukiwanie artykułów (20 wyników na stronę).
 *   f1000_get_article — metadane i streszczenie artykułu po numerze, np. 13-1145.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Env } from "../types.js";
import { cachedFetch, makeCacheKey } from "../cache.js";
import { HTML_HEADERS, articleFromHtml, plainText } from "./citation-meta.js";

const ORIGIN = "https://f1000research.com";
const CACHE_TTL = 3_600; // serwis publikuje na bieżąco

function parseResults(html: string, limit: number): unknown[] {
  return html
    .split("article-title-text js-article-title-container")
    .slice(1)
    .map((chunk) => {
      const url = chunk.match(/class="article-link" href="([^"]+)"/)?.[1];
      return {
        id: url?.match(/\/articles\/([^/?#]+)/)?.[1],
        url,
        title: plainText(chunk.match(/js-article-title">([\s\S]*?)<\/span>/)?.[1] ?? ""),
        version: plainText(chunk.match(/additional-info"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? "") || undefined,
        authors: [...chunk.matchAll(/class="js-article-author">([\s\S]*?)<\/span>/g)]
          .map((a) => plainText(a[1]))
          .filter(Boolean),
      };
    })
    .filter((r) => r.id && r.title)
    .slice(0, limit);
}

export function registerF1000Tools(server: McpServer, env: Env): void {
  server.tool(
    "f1000_search",
    [
      "Wyszukiwanie artykułów w F1000Research (f1000research.com), platformie open access z otwartym recenzowaniem po publikacji.",
      "Zwraca do 20 wyników na stronę z identyfikatorem, wersją i statusem recenzji, tytułem i autorami; szczegóły pobierz przez f1000_get_article.",
    ].join(" "),
    {
      query: z.string().min(1).describe("Fraza wyszukiwania (zwykły tekst)."),
      page: z.number().int().min(1).default(1).describe("Numer strony wyników liczony od 1 (20 wyników na stronę)."),
      limit: z.number().int().min(1).max(20).default(10).describe("Liczba wyników z tej strony (1–20)."),
    },
    async ({ query, page, limit }) => {
      try {
        const html = await cachedFetch(
          env.CACHE_KV,
          makeCacheKey("f1000_search", { query, page }),
          `${ORIGIN}/search?${new URLSearchParams({ q: query, show: "20", page: String(page) })}`,
          { headers: HTML_HEADERS },
          CACHE_TTL,
        );
        return { content: [{ type: "text", text: JSON.stringify({ items: parseResults(html, limit) }, null, 2) }] };
      } catch (e) {
        return {
          content: [{ type: "text", text: `Error searching F1000Research: ${toToolErrorText(e)}` }],
          isError: true,
        };
      }
    },
  );

  server.tool(
    "f1000_get_article",
    "Pobiera metadane i streszczenie artykułu z F1000Research po numerze (pole 'id' z f1000_search, np. 13-1145).",
    {
      id: z
        .string()
        .regex(/^\d+-\d+(?:\/v\d+)?$/, "np. 12-345 albo 12-345/v2")
        .describe("Numer artykułu F1000Research, np. 13-1145 lub 13-1145/v2 (adres f1000research.com/articles/13-1145)."),
    },
    async ({ id }) => {
      try {
        const url = `${ORIGIN}/articles/${id}`;
        const html = await cachedFetch(
          env.CACHE_KV,
          makeCacheKey("f1000_get_article", { id }),
          url,
          { headers: HTML_HEADERS },
          CACHE_TTL,
        );
        return { content: [{ type: "text", text: JSON.stringify(articleFromHtml(html, url), null, 2) }] };
      } catch (e) {
        return {
          content: [{ type: "text", text: `Error fetching F1000Research article ${id}: ${toToolErrorText(e)}` }],
          isError: true,
        };
      }
    },
  );
}
