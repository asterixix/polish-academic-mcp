/**
 * Polona (Biblioteka Narodowa), through the API behind polona.pl. It is undocumented and slow
 * (a few seconds a query). There is no record endpoint with full metadata, so a record is
 * found by searching for its UUID.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import type { Env } from "../types.js";
import { InputError, readTool } from "./shared.js";

const API = "https://polona.pl/api";
const TTL = 86_400;

type Attribute = { stringValue?: string | null; boolValue?: boolean | null; stringArrValues?: string[] | null };
type Hit = {
  objectId: string;
  basicFields?: Record<string, { values?: string[] }>;
  expandedFields?: Record<string, { values?: string[] }>;
  attributes?: Record<string, Attribute>;
};

function flatten(hit: Hit) {
  const fields: Record<string, string | string[]> = {};
  for (const [name, { values }] of Object.entries({ ...hit.basicFields, ...hit.expandedFields })) {
    if (values?.length) fields[name] = values.length === 1 ? values[0] : values;
  }
  const attr = hit.attributes ?? {};
  return {
    fields,
    license: attr.licenseName?.stringValue ?? undefined,
    copyright_protected: attr.copyrightProtected?.boolValue ?? undefined,
    type: attr.documentTypes?.stringArrValues?.join(", "),
    institution: attr.instanceName?.stringValue ?? undefined,
    has_text_layer: attr.hasOcrAlto?.boolValue ?? undefined,
    url: `https://polona.pl/preview/${hit.objectId}`,
  };
}

export function registerPolonaTools(server: McpServer, env: Env): void {
  async function search(query: string, page: number, pageSize: number): Promise<{ totalElements: number; hits: Hit[] }> {
    const params = new URLSearchParams({ query, page: String(page), pageSize: String(pageSize), sort: "RELEVANCE" });
    const text = await cachedFetch(
      env.CACHE_KV,
      makeCacheKey("polona", { query, page, pageSize }),
      `${API}/search-service/search/simple?${params}`,
      { headers: { Accept: "application/json" } },
      TTL,
    );
    return JSON.parse(text) as { totalElements: number; hits: Hit[] };
  }

  readTool(
    server,
    "polona_search",
    "Wyszukuje w Polonie (Biblioteka Narodowa): zdigitalizowane książki, czasopisma, rękopisy, mapy, nuty, grafiki i fotografie. Podaje status praw. Zapytanie trwa kilka sekund.",
    {
      query: z.string().trim().min(1).max(300).describe("Tytuł, autor, temat lub inna fraza."),
      limit: z.number().int().min(1).max(50).default(10).describe("Liczba wyników."),
      page: z.number().int().min(1).default(1).describe("Numer strony wyników, od 1."),
    },
    async ({ query, limit, page }) => {
      const data = await search(query, page - 1, limit);
      return {
        total: data.totalElements,
        page,
        items: data.hits.map((hit) => {
          const { fields, license, copyright_protected, type, institution, url } = flatten(hit);
          return {
            get_record: `polona:${hit.objectId}`,
            title: fields.title,
            creator: fields.creatorWithAttributes,
            date: fields.dateDescriptive,
            type,
            license,
            copyright_protected,
            institution,
            url,
          };
        }),
      };
    },
  );

  readTool(
    server,
    "polona_get_item",
    "Metadane obiektu Polony po identyfikatorze UUID: opis bibliograficzny, prawa i adres manifestu IIIF ze skanami.",
    { id: z.string().uuid().describe("Identyfikator UUID z polona_search.") },
    async ({ id }) => {
      const hit = (await search(id, 0, 10)).hits.find((h) => h.objectId === id.toLowerCase());
      if (!hit) throw new InputError(`Polona: nie znaleziono obiektu ${id}.`);
      return { ...flatten(hit), iiif_manifest: `${API}/search-index/search/iiif/${hit.objectId}/manifest.json` };
    },
  );
}
