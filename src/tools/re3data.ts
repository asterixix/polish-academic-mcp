/** re3data.org registry of research data repositories, no key. Docs: https://www.re3data.org/api/doc */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import { decodeHtmlEntities } from "../extract.js";
import type { Env } from "../types.js";
import { readTool, upstreamError } from "./shared.js";

const API = "https://www.re3data.org/api";
const TTL = 86_400;

export function registerRe3dataTools(server: McpServer, env: Env): void {
  async function get(url: string): Promise<string> {
    try {
      return await cachedFetch(env.CACHE_KV, makeCacheKey("re3data", { url }), url, {}, TTL);
    } catch (err) {
      throw upstreamError("re3data", err);
    }
  }

  readTool(
    server,
    "re3data_search",
    "Wyszukuje repozytoria danych badawczych w rejestrze re3data (domyślnie polskie). Zwraca identyfikatory dla re3data_get_repository.",
    {
      query: z.string().max(200).default("").describe("Słowa po angielsku, np. oceanography. Puste zwraca wszystkie repozytoria z kraju."),
      country: z.string().regex(/^[A-Za-z]{3}$/, "kod ISO alpha-3 albo ALL").default("POL")
        .describe("Kraj jako kod ISO 3166-1 alpha-3, np. DEU; ALL przeszukuje cały świat."),
      limit: z.number().int().min(1).max(50).default(10).describe("Maksymalna liczba repozytoriów."),
      offset: z.number().int().min(0).default(0).describe("Liczba repozytoriów do pominięcia."),
    },
    async ({ query, country, limit, offset }) => {
      const params = new URLSearchParams({ query });
      if (country.toUpperCase() !== "ALL") params.set("countries[]", country.toUpperCase());
      // The beta list is the one that honours filters; it returns every match at once.
      const xml = await get(`${API}/beta/repositories?${params}`);
      const matches = [...xml.matchAll(/<repository>([\s\S]*?)<\/repository>/g)].map(([, block]) => {
        const tag = (name: string) => decodeHtmlEntities(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(block)?.[1].trim() ?? "");
        const id = tag("id");
        return { get_record: `re3data:${id}`, name: tag("name"), doi: tag("doi") };
      });
      const items = matches.slice(offset, offset + limit);
      return { total: matches.length, next_offset: offset + items.length < matches.length ? offset + items.length : null, items };
    },
  );

  readTool(
    server,
    "re3data_get_repository",
    "Pełny opis repozytorium z re3data w XML: adres, instytucje, dziedziny, licencje, warunki dostępu i API.",
    { id: z.string().regex(/^r3d\d{9}$/, "identyfikator w postaci r3d100014410").describe("Identyfikator z re3data_search.") },
    async ({ id }) => get(`${API}/v1/repository/${id}`),
  );
}
