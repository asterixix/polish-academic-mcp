/**
 * IMSLP (Petrucci Music Library) through its MediaWiki API. robots.txt asks for a 2 s crawl
 * delay, so each call makes one request. Page text is CC BY-SA 4.0; files have their own terms.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import type { Env } from "../types.js";
import { InputError, readTool } from "./shared.js";

const API = "https://imslp.org/api.php";
const TTL = 86_400;
const MAX_WIKITEXT = 60_000;
const ATTRIBUTION = "IMSLP, CC BY-SA 4.0. Prawa do poszczególnych plików nut i nagrań są podane przy każdym z nich.";

const pageUrl = (title: string) => `https://imslp.org/wiki/${encodeURI(title.replaceAll(" ", "_")).replaceAll("?", "%3F")}`;

export function registerImslpTools(server: McpServer, env: Env): void {
  async function api<T>(params: Record<string, string>): Promise<T> {
    const text = await cachedFetch(
      env.CACHE_KV,
      makeCacheKey("imslp", params),
      `${API}?${new URLSearchParams({ ...params, format: "json" })}`,
      { headers: { Accept: "application/json" } },
      TTL,
    );
    return JSON.parse(text) as T;
  }

  readTool(
    server,
    "imslp_search",
    "Wyszukuje utwory muzyczne w IMSLP (Petrucci Music Library): nuty i nagrania. Nazwy utworów są głównie po angielsku, np. Chopin nocturne.",
    {
      query: z.string().trim().min(2).max(300).describe("Kompozytor i tytuł, np. Szymanowski mazurka."),
      limit: z.number().int().min(1).max(50).default(10).describe("Liczba wyników."),
      offset: z.number().int().min(0).default(0).describe("Przesunięcie, wartość next_offset z poprzedniej odpowiedzi."),
    },
    async ({ query, limit, offset }) => {
      type Search = {
        query?: { search?: { title: string; snippet?: string }[] };
        // Old MediaWiki says "query-continue", newer versions "continue".
        "query-continue"?: { search?: { sroffset?: number } };
        continue?: { sroffset?: number };
      };
      const data = await api<Search>({ action: "query", list: "search", srsearch: query, srlimit: String(limit), sroffset: String(offset) });
      return {
        next_offset: data["query-continue"]?.search?.sroffset ?? data.continue?.sroffset ?? null,
        attribution: ATTRIBUTION,
        items: (data.query?.search ?? [])
          .filter((hit) => !/^\s*#REDIRECT/i.test(hit.snippet ?? ""))
          .map((hit) => ({ get_record: `imslp:${hit.title}`, title: hit.title, url: pageUrl(hit.title) })),
      };
    },
  );

  readTool(
    server,
    "imslp_get_work",
    "Strona utworu w IMSLP jako wikitekst: najpierw informacje o dziele, potem lista wydań nut i nagrań z ich prawami.",
    {
      // "|" would ask for several pages at once.
      id: z.string().trim().min(1).max(300).regex(/^[^|#<>[\]{}]+$/).describe("Dokładny tytuł strony z imslp_search."),
    },
    async ({ id }) => {
      type Pages = { query?: { pages?: Record<string, { title: string; revisions?: { "*": string }[] }> } };
      const data = await api<Pages>({ action: "query", prop: "revisions", rvprop: "content", redirects: "1", titles: id });
      const page = Object.values(data.query?.pages ?? {})[0];
      const source = page?.revisions?.[0]?.["*"];
      if (!source) throw new InputError(`IMSLP: nie ma strony "${id}". Użyj tytułu z imslp_search.`);
      // Work info sits after the file lists, where a long page would be cut off.
      const info = source.search(/^\| \*+WORK INFO/m);
      const wikitext = info > 0 ? `${source.slice(info)}\n\n${source.slice(0, info)}` : source;
      return {
        title: page.title,
        url: pageUrl(page.title),
        attribution: ATTRIBUTION,
        truncated: wikitext.length > MAX_WIKITEXT,
        wikitext: wikitext.slice(0, MAX_WIKITEXT),
      };
    },
  );
}
