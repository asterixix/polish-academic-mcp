import { toToolErrorText } from "../tool-error-handling.js";
/**
 * Open Research Europe (ORE) — platforma publikacyjna Komisji Europejskiej (ore.eu, OJS).
 * Brak publicznego JSON API (REST wymaga logowania, OAI-PMH nie ma wyszukiwania po słowach),
 * dlatego wyniki są pobierane ze strony wyszukiwania, a szczegóły z metadanych `citation_*`.
 *
 * Tools:
 *   ore_search      — wyszukiwanie artykułów (https://ore.eu/search?query=…).
 *   ore_get_article — metadane i streszczenie artykułu po numerze ORE.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Env } from "../types.js";
import { cachedFetch, makeCacheKey } from "../cache.js";
import { HTML_HEADERS, articleFromHtml, plainText } from "./citation-meta.js";

const ORIGIN = "https://ore.eu";
const CACHE_TTL = 3_600; // serwis publikuje na bieżąco

function parseResults(html: string, limit: number): unknown[] {
  return html
    .split('id="article-')
    .slice(1)
    .map((chunk) => {
      const id = chunk.match(/^(\d+)"/)?.[1];
      return {
        id,
        url: id ? `${ORIGIN}/article/view/${id}` : undefined,
        type: plainText(chunk.match(/text-uppercase">([^<]*)</)?.[1] ?? "") || undefined,
        title: plainText(chunk.match(/ore-article-title">([\s\S]*?)<\/h2>/)?.[1] ?? ""),
        authors: plainText(chunk.match(/Authors:<\/strong>([\s\S]*?)<\/div>/)?.[1] ?? "") || undefined,
      };
    })
    .filter((r) => r.id && r.title)
    .slice(0, limit);
}

export function registerOreTools(server: McpServer, env: Env): void {
  server.tool(
    "ore_search",
    [
      "Wyszukiwanie artykułów w Open Research Europe (ore.eu), otwartej platformie publikacyjnej Komisji Europejskiej z otwartym recenzowaniem.",
      "Zwraca pierwszą stronę wyników (do 25) z identyfikatorem, typem, tytułem i autorami; szczegóły pobierz przez ore_get_article.",
    ].join(" "),
    {
      query: z.string().min(1).describe("Fraza wyszukiwania (zwykły tekst)."),
      // shortcut: serwis nie udostępnia paginacji w adresie, tylko pierwsza strona, upgrade: gdy ORE doda parametr page
      limit: z.number().int().min(1).max(25).default(10).describe("Liczba wyników (1–25)."),
    },
    async ({ query, limit }) => {
      try {
        const html = await cachedFetch(
          env.CACHE_KV,
          makeCacheKey("ore_search", { query }),
          `${ORIGIN}/search?${new URLSearchParams({ query })}`,
          { headers: HTML_HEADERS },
          CACHE_TTL,
        );
        return { content: [{ type: "text", text: JSON.stringify({ items: parseResults(html, limit) }, null, 2) }] };
      } catch (e) {
        return {
          content: [{ type: "text", text: `Error searching Open Research Europe: ${toToolErrorText(e)}` }],
          isError: true,
        };
      }
    },
  );

  server.tool(
    "ore_get_article",
    "Pobiera metadane i streszczenie artykułu z Open Research Europe po numerze (pole 'id' z ore_search).",
    {
      id: z.string().regex(/^\d+$/, "numer artykułu, np. 1416").describe("Numer artykułu ORE, np. 1416 (adres ore.eu/article/view/1416)."),
    },
    async ({ id }) => {
      try {
        const url = `${ORIGIN}/article/view/${id}`;
        const html = await cachedFetch(
          env.CACHE_KV,
          makeCacheKey("ore_get_article", { id }),
          url,
          { headers: HTML_HEADERS },
          CACHE_TTL,
        );
        return { content: [{ type: "text", text: JSON.stringify(articleFromHtml(html, url), null, 2) }] };
      } catch (e) {
        return {
          content: [{ type: "text", text: `Error fetching ORE article ${id}: ${toToolErrorText(e)}` }],
          isError: true,
        };
      }
    },
  );
}
