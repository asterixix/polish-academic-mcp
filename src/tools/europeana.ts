/**
 * Europeana Search and Record API. Needs a free key: https://apis.europeana.eu/
 * Responses repeat the key inside links, so it is removed before anything is returned.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import type { Env } from "../types.js";
import { InputError, readTool, upstreamError } from "./shared.js";

const API = "https://api.europeana.eu/record/v2";
const TTL = 86_400;

type Item = Record<string, unknown> & { id: string };

export function registerEuropeanaTools(server: McpServer, env: Env): void {
  async function get(path: string): Promise<string> {
    const key = env.EUROPEANA_API_KEY?.trim();
    if (!key) {
      throw new InputError("Europeana wymaga klucza. Ustaw EUROPEANA_API_KEY (bezpłatny: https://apis.europeana.eu/).");
    }
    try {
      const text = await cachedFetch(
        env.CACHE_KV,
        makeCacheKey("europeana", { path }),
        `${API}/${path}`,
        { headers: { Accept: "application/json", "X-Api-Key": key } },
        TTL,
        // The key must not follow a redirect to another host.
        (host) => host === "api.europeana.eu",
      );
      return text.replaceAll(key, "KLUCZ");
    } catch (err) {
      throw upstreamError("Europeana", err);
    }
  }

  readTool(
    server,
    "europeana_search",
    "Wyszukuje obiekty dziedzictwa kulturowego z europejskich muzeów, bibliotek i archiwów w Europeanie. Wymaga EUROPEANA_API_KEY.",
    {
      query: z.string().trim().min(1).max(500).describe("Fraza lub zapytanie Europeany, np. Chopin."),
      rows: z.number().int().min(1).max(100).default(10).describe("Liczba wyników."),
      start: z.number().int().min(1).default(1).describe("Numer pierwszego wyniku, od 1."),
      reusability: z.enum(["open", "restricted", "permission"]).optional().describe("Filtr praw do ponownego wykorzystania."),
      qf: z.array(z.string().max(200)).max(10).optional().describe('Zawężenia, np. ["COUNTRY:poland","TYPE:IMAGE"].'),
    },
    async ({ query, rows, start, reusability, qf }) => {
      const params = new URLSearchParams({ query, rows: String(rows), start: String(start) });
      if (reusability) params.set("reusability", reusability);
      for (const filter of qf ?? []) params.append("qf", filter);
      const data = JSON.parse(await get(`search.json?${params}`)) as { totalResults: number; items?: Item[] };
      const first = (value: unknown) => (Array.isArray(value) ? (value[0] as unknown) : value);
      return {
        total: data.totalResults,
        start,
        items: (data.items ?? []).map((item) => {
          const id = item.id.replace(/^\//, "");
          return {
            get_record: `europeana:${id}`,
            title: first(item.title),
            creator: first(item.dcCreator),
            year: first(item.year),
            type: item.type,
            data_provider: first(item.dataProvider),
            country: first(item.country),
            rights: first(item.rights),
            url: `https://www.europeana.eu/item/${id}`,
            source_url: first(item.edmIsShownAt),
          };
        }),
      };
    },
  );

  readTool(
    server,
    "europeana_get_record",
    "Pełne metadane obiektu Europeany (JSON) po identyfikatorze z europeana_search. Wymaga EUROPEANA_API_KEY.",
    { id: z.string().max(500).describe("Identyfikator w postaci zbiór/obiekt, np. 2021672/resources_document_museumgeo.") },
    async ({ id }) => {
      const parts = id.trim().replace(/^\//, "").split("/");
      if (parts.length !== 2 || parts.some((p) => !p || /^\.+$/.test(p))) {
        throw new InputError("Identyfikator Europeany ma postać zbiór/obiekt.");
      }
      return get(`${parts.map(encodeURIComponent).join("/")}.json`);
    },
  );
}
