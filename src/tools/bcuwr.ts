import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import { toToolErrorText } from "../tool-error-handling.js";
import type { Env } from "../types.js";
import { DLIBRA_SEARCH_QUERY, dlibraSearchInput } from "./dlibra.js";

const ORIGIN = "https://bibliotekacyfrowa.pl";
const OAI_PREFIX = "oai:bibliotekacyfrowa.pl:";
const CACHE_TTL = 86_400;
const SEARCH_QUERY = DLIBRA_SEARCH_QUERY.replace(/\belementId\b/, "id: elementId");

const SEARCH_SCHEMA = z.object({
  query: z
    .string()
    .trim()
    .min(1)
    .describe("Fraza wyszukiwania, np. tytuł rękopisu, autor lub temat."),
  page: z.number().int().min(1).safe().default(1).describe("Numer strony wyników, liczony od 1."),
  size: z
    .number()
    .int()
    .min(1)
    .max(50)
    .default(10)
    .describe("Liczba rekordów na stronę od 1 do 50."),
});

const RECORD_SCHEMA = z.object({
  id: z
    .string()
    .trim()
    .regex(/^(?:oai:bibliotekacyfrowa\.pl:)?[1-9]\d*$/, "numer z bcuwr_search, np. 12345")
    .describe(
      "Identyfikator wydania z pola id wyniku wyszukiwania, np. 40549, lub pełny identyfikator OAI oai:bibliotekacyfrowa.pl:40549.",
    ),
});

export function registerBcuwrTools(server: McpServer, env: Env): void {
  server.tool(
    "bcuwr_search",
    "Przeszukuje zbiory Biblioteki Cyfrowej Uniwersytetu Wrocławskiego, m.in. rękopisy, starodruki, zbiory kartograficzne i regionalia. Zwraca odpowiedź JSON z tytułami, twórcami i datami. Pole id oznacza wydanie i służy do pobrania rekordu przez bcuwr_get_record.",
    SEARCH_SCHEMA.shape,
    async (args) => {
      try {
        const { query, page, size } = SEARCH_SCHEMA.parse(args);
        const key = makeCacheKey("bcuwr_search", { query, page, size });
        const text = await cachedFetch(
          env.CACHE_KV,
          key,
          `${ORIGIN}/graphql`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({
              query: SEARCH_QUERY,
              variables: dlibraSearchInput(query, page, size),
            }),
          },
          CACHE_TTL,
        );
        const response = JSON.parse(text) as {
          errors?: unknown[];
          data?: {
            components?: { searchResults?: { failureMessage?: string | null } | null } | null;
          };
        };
        const search = response.data?.components?.searchResults;
        return {
          content: [{ type: "text", text }],
          ...(!search || search.failureMessage || response.errors?.length ? { isError: true } : {}),
        };
      } catch (error) {
        return {
          content: [{ type: "text", text: `Błąd wyszukiwania w BCUWr: ${toToolErrorText(error)}` }],
          isError: true,
        };
      }
    },
  );

  server.tool(
    "bcuwr_get_record",
    "Pobiera opis cyfrowego wydania z Biblioteki Cyfrowej Uniwersytetu Wrocławskiego po identyfikatorze id z bcuwr_search. Zwraca metadane Dublin Core w XML OAI-PMH, w tym dostępne odnośniki do obiektu i jego plików.",
    RECORD_SCHEMA.shape,
    async (args) => {
      try {
        const { id } = RECORD_SCHEMA.parse(args);
        const identifier = id.startsWith(OAI_PREFIX) ? id : `${OAI_PREFIX}${id}`;
        const params = new URLSearchParams({
          verb: "GetRecord",
          metadataPrefix: "oai_dc",
          identifier,
        });
        const key = makeCacheKey("bcuwr_get_record", { identifier });
        const text = await cachedFetch(
          env.CACHE_KV,
          key,
          `${ORIGIN}/dlibra/oai-pmh-repository.xml?${params}`,
          {},
          CACHE_TTL,
        );
        return {
          content: [{ type: "text", text }],
          ...(!/<OAI-PMH\b/.test(text) || /<error\s/.test(text) ? { isError: true } : {}),
        };
      } catch (error) {
        return {
          content: [
            { type: "text", text: `Błąd pobierania rekordu z BCUWr: ${toToolErrorText(error)}` },
          ],
          isError: true,
        };
      }
    },
  );
}
