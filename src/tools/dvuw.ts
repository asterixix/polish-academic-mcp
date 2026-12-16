/**
 * Research data of the University of Warsaw (Dataverse), no key.
 * Docs: https://guides.dataverse.org/en/latest/api/
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import type { Env } from "../types.js";
import { dataciteRecord, dataciteSearch } from "./open-metadata.js";
import { readTool, upstreamError } from "./shared.js";

const API = "https://danebadawcze.uw.edu.pl/api";
const TTL = 86_400;
const DATACITE_CLIENT = "repod.dbuw";
const DOI = /^(?:doi:)?10\.\d{4,9}\/[A-Za-z0-9._/-]+$/;

type Field = { typeName: string; value: unknown };
type Dataset = {
  persistentUrl: string;
  publicationDate?: string;
  latestVersion: {
    metadataBlocks: { citation: { fields: Field[] } };
    files?: {
      label: string;
      description?: string;
      restricted?: boolean;
      licenseName?: string;
      dataFile: { id: number; filesize?: number; contentType?: string };
    }[];
  };
};

/** Compound values come as {name: {typeName, value}}; keep only the values. */
function plain(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(plain);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, (field as Field).value]));
}

export function registerDvuwTools(server: McpServer, env: Env): void {
  async function get<T>(url: string): Promise<T> {
    try {
      const text = await cachedFetch(env.CACHE_KV, makeCacheKey("dvuw", { url }), url, {}, TTL);
      return (JSON.parse(text) as { data: T }).data;
    } catch (err) {
      throw upstreamError("Dane badawcze UW", err);
    }
  }

  readTool(
    server,
    "dvuw_search",
    "Wyszukuje zbiory danych badawczych Uniwersytetu Warszawskiego (repozytorium Dane Badawcze UW).",
    {
      query: z.string().trim().min(1).max(300).describe("Słowa kluczowe, zwykle po angielsku."),
      limit: z.number().int().min(1).max(50).default(10).describe("Liczba wyników."),
      offset: z.number().int().min(0).default(0).describe("Liczba wyników do pominięcia."),
    },
    async ({ query, limit, offset }) => {
      if (env.HOSTED) {
        const found = await dataciteSearch(env, DATACITE_CLIENT, query, limit, offset);
        return { ...found, items: found.items.map((d) => ({ get_record: `dvuw:doi:${d.doi}`, ...d })) };
      }
      const params = new URLSearchParams({ q: query, type: "dataset", per_page: String(limit), start: String(offset) });
      const data = await get<{
        total_count: number;
        items: { name: string; url: string; authors?: string[]; global_id: string; published_at?: string; description?: string; name_of_dataverse?: string }[];
      }>(`${API}/search?${params}`);
      const items = (data.items ?? []).map((d) => ({
        get_record: `dvuw:${d.global_id}`,
        title: d.name,
        authors: d.authors,
        published_at: d.published_at,
        collection: d.name_of_dataverse,
        description: d.description?.slice(0, 300),
        url: d.url,
      }));
      return { total: data.total_count, items };
    },
  );

  readTool(
    server,
    "dvuw_get_dataset",
    "Metadane zbioru danych badawczych UW po DOI, z listą plików i adresami do ich pobrania.",
    { id: z.string().regex(DOI, "DOI, np. doi:10.58132/FXKKHI").describe("Identyfikator DOI zwrócony przez dvuw_search, np. doi:10.58132/FXKKHI.") },
    async ({ id }) => {
      if (env.HOSTED) return dataciteRecord(env, DATACITE_CLIENT, id.replace(/^doi:/, ""));
      const doi = id.startsWith("doi:") ? id : `doi:${id}`;
      const data = await get<Dataset>(`${API}/datasets/:persistentId/?${new URLSearchParams({ persistentId: doi })}`);
      const version = data.latestVersion;
      return {
        url: data.persistentUrl,
        published_at: data.publicationDate,
        // The contact and depositor fields are about people, not about the data.
        metadata: Object.fromEntries(
          version.metadataBlocks.citation.fields
            .filter((f) => f.typeName !== "datasetContact" && f.typeName !== "depositor")
            .map((f) => [f.typeName, plain(f.value)]),
        ),
        files: version.files?.map((f) => ({
          name: f.label,
          description: f.description,
          size_bytes: f.dataFile.filesize,
          content_type: f.dataFile.contentType,
          license: f.licenseName,
          url: f.restricted ? undefined : `${API}/access/datafile/${f.dataFile.id}`,
          restricted: f.restricted || undefined,
        })),
      };
    },
  );
}
