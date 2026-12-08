/**
 * Digital collections of the National Museums in Kraków (mnk) and Warsaw (mnw). Both run the
 * same software, whose API is undocumented. Records name the museum staff who edited them,
 * so only the fields listed here are passed on.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import { decodeHtmlEntities } from "../extract.js";
import type { Env } from "../types.js";
import { readTool, upstreamError } from "./shared.js";

const TTL = 86_400;

const MUSEUMS = {
  mnk: {
    name: "Muzeum Narodowego w Krakowie",
    api: "https://api-zbiory.mnk.pl/api",
    page: "https://zbiory.mnk.pl/pl/wyniki-wyszukiwania/katalog",
  },
  mnw: {
    name: "Muzeum Narodowego w Warszawie",
    api: "https://cyfrowe-api.mnw.art.pl/api",
    page: "https://cyfrowe.mnw.pl/pl/zbiory",
  },
} as const;

type Named = { name?: string | null; role?: string | null };
type MuseumObject = {
  id: number;
  title?: string;
  inventoryNumber?: string;
  noEvidence?: string;
  authors?: Named[];
  createDates?: Named[];
  createPlaces?: Named[];
  types?: Named[];
  techniques?: Named[];
  materials?: Named[];
  copyrights?: Named[];
  owner?: Named | null;
  department?: Named | null;
  dimensionText?: string;
  signatureSigns?: string;
  description?: string | null;
  history?: string | null;
};

const names = (list?: Named[]) => list?.flatMap((x) => x.name ?? []).join("; ") || undefined;
const authors = (list?: Named[]) => list?.map((a) => (a.role ? `${a.name} (${a.role})` : a.name)).join("; ") || undefined;
const plain = (html?: string | null) =>
  html ? decodeHtmlEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim() : undefined;

function register(server: McpServer, env: Env, source: keyof typeof MUSEUMS): void {
  const museum = MUSEUMS[source];

  async function get<T>(path: string): Promise<T> {
    try {
      const text = await cachedFetch(
        env.CACHE_KV,
        makeCacheKey(source, { path }),
        `${museum.api}/${path}`,
        { headers: { Accept: "application/json" } },
        TTL,
      );
      return (JSON.parse(text) as { data: T }).data;
    } catch (err) {
      throw upstreamError(source.toUpperCase(), err);
    }
  }

  readTool(
    server,
    `${source}_search`,
    `Wyszukuje obiekty w zbiorach cyfrowych ${museum.name}: malarstwo, grafikę, rzeźbę, fotografie i rzemiosło.`,
    {
      query: z.string().trim().min(1).max(200).describe("Fraza, np. nazwisko artysty, tytuł lub technika."),
      limit: z.number().int().min(1).max(50).default(10).describe("Liczba wyników."),
      page: z.number().int().min(1).default(1).describe("Numer strony wyników, od 1."),
    },
    async ({ query, limit, page }) => {
      // A bare "phrase" parameter is silently ignored; it has to be filter[phrase].
      const params = new URLSearchParams({ maxPerPage: String(limit), "filter[phrase]": query });
      // Brak trafień API zgłasza jako 404 NO_RESULTS_FOR_GIVEN_QUERY.
      const data = await get<{ paginatorDetails: { totalItemsCount: number; totalPagesCount: number }; items: MuseumObject[] }>(
        `search/Object/page/${page}?${params}`,
      ).catch((err: unknown) => {
        if (err instanceof Error && err.message.includes("NO_RESULTS_FOR_GIVEN_QUERY")) {
          return { paginatorDetails: { totalItemsCount: 0, totalPagesCount: 0 }, items: [] };
        }
        throw err;
      });
      return {
        total: data.paginatorDetails.totalItemsCount,
        page,
        pages: data.paginatorDetails.totalPagesCount,
        items: data.items.map((o) => ({
          get_record: `${source}:${o.id}`,
          title: o.title,
          authors: authors(o.authors),
          date: names(o.createDates),
          technique: names(o.techniques),
          inventory_number: o.inventoryNumber,
          url: `${museum.page}/${o.id}`,
        })),
      };
    },
  );

  readTool(
    server,
    `${source}_get_object`,
    `Karta obiektu ze zbiorów ${museum.name}: autorzy, datowanie, technika, wymiary, proweniencja i prawa.`,
    { id: z.number().int().positive().describe(`Identyfikator obiektu z ${source}_search.`) },
    async ({ id }) => {
      const o = await get<MuseumObject>(`object/${id}`);
      return {
        title: o.title,
        authors: authors(o.authors),
        date: names(o.createDates),
        place: names(o.createPlaces),
        type: names(o.types),
        technique: names(o.techniques),
        material: names(o.materials),
        dimensions: o.dimensionText,
        signature: o.signatureSigns || undefined,
        inventory_number: o.noEvidence,
        owner: o.owner?.name,
        department: o.department?.name,
        rights: names(o.copyrights),
        description: plain(o.description),
        history: plain(o.history),
        url: `${museum.page}/${id}`,
      };
    },
  );
}

export const registerMnkTools = (server: McpServer, env: Env): void => register(server, env, "mnk");
export const registerMnwTools = (server: McpServer, env: Env): void => register(server, env, "mnw");
