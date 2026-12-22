/**
 * NCN (Narodowe Centrum Nauki): basic research grants, HTML pages of the public project search.
 * robots.txt closes /api/, so only the search and project pages are read.
 * Portal: https://projekty.ncn.gov.pl
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { type CacheError, cachedFetch, makeCacheKey } from "../cache.js";
import { decodeHtmlEntities, extractCompactHtml, stripTags, upToLastClose } from "../extract.js";
import type { Env } from "../types.js";
import { InputError, readTool, upstreamError } from "./shared.js";

const PORTAL = "https://projekty.ncn.gov.pl";
const TTL = 86_400;
const PORTAL_PAGE_SIZE = 50;

const plain = (html: string | undefined) => decodeHtmlEntities(stripTags(html ?? "", "")).replace(/\s+/g, " ").trim();

export function registerNcnTools(server: McpServer, env: Env): void {
  readTool(
    server,
    "ncn_search",
    "Wyszukuje projekty badawcze finansowane przez Narodowe Centrum Nauki po tytule i słowach kluczowych, jednostce lub kierowniku.",
    {
      query: z.string().trim().max(200).optional().describe("Słowa z tytułu lub słów kluczowych projektu, po polsku albo angielsku, np. grafen."),
      jednostka: z.string().trim().max(200).optional().describe("Fragment nazwy jednostki realizującej, np. Politechnika Warszawska."),
      kierownik: z.string().trim().max(100).optional().describe("Nazwisko kierownika projektu, np. Sitko. Zwraca projekty wszystkich osób o tym nazwisku."),
      numer: z.string().trim().max(40).optional().describe("Numer rejestracyjny projektu, np. 2012/07/B/ST4/00568."),
      limit: z.number().int().min(1).max(PORTAL_PAGE_SIZE).default(10).describe("Liczba projektów."),
      page: z.number().int().min(1).max(1000).default(1).describe("Numer strony wyników."),
    },
    async ({ query, jednostka, kierownik, numer, limit, page }) => {
      const params = new URLSearchParams();
      for (const [name, value] of Object.entries({ slowokluczowe: query, jednostka, kierownik, projekt: numer })) if (value) params.set(name, value);
      if (params.size === 0) throw new InputError("NCN: podaj query, jednostka, kierownik albo numer.");
      const readPortalPage = async (index: number) => {
        if (index > 0) params.set("strona", String(index + 1));
        const url = `${PORTAL}/?${params}`;
        let html: string;
        try {
          html = await cachedFetch(env.CACHE_KV, makeCacheKey("ncn_search", { url }), url, {}, TTL);
        } catch (err) {
          throw upstreamError("NCN", err);
        }
        const count = /Znaleziono ([\d\s]+)/.exec(html)?.[1];
        if (!count && !html.includes("Brak wyników")) throw new Error(`nie rozpoznano strony wyników: ${url}`);
        const total = Number((count ?? "0").replace(/\s/g, ""));
        // A page past the end shows the first page again.
        return { total, entries: index * PORTAL_PAGE_SIZE < total ? html.split('<li class="wyniki__projekt">').slice(1) : [] };
      };
      const offset = (page - 1) * limit;
      const portalPage = Math.floor(offset / PORTAL_PAGE_SIZE);
      const start = offset - portalPage * PORTAL_PAGE_SIZE;
      const { total, entries } = await readPortalPage(portalPage);
      if (start + limit > PORTAL_PAGE_SIZE && (portalPage + 1) * PORTAL_PAGE_SIZE < total) entries.push(...(await readPortalPage(portalPage + 1)).entries);
      return {
        total,
        page,
        items: entries.slice(start, start + limit).map((entry) => {
          const paragraphs = upToLastClose(entry, /<\/p>/g);
          const line = (name: string) => plain(new RegExp(`<p class="wyniki__${name}">([^]*?)</p>`).exec(paragraphs)?.[1]);
          const id = /projekt_id=(\d+)/.exec(entry)?.[1];
          return {
            get_record: `ncn:${id}`,
            title: line("tytul").replace(/^\d+\.\s*/, ""),
            leader: line("kierownik").replace(/^Kierownik:\s*/, ""),
            institution: line("jednostka"),
            call: line("konkurs"),
            url: `${PORTAL}/?projekt_id=${id}`,
          };
        }),
      };
    },
  );

  readTool(
    server,
    "ncn_get_project",
    "Karta projektu NCN: numer, słowa kluczowe, panel, jednostka, kierownik, konkurs, przyznana kwota, daty, aparatura i publikacje z raportu.",
    {
      id: z.string().trim().regex(/^\d{1,9}$/, "np. 197241").describe("Identyfikator projektu z ncn_search, np. 197241."),
    },
    async ({ id }) => {
      const url = `${PORTAL}/?projekt_id=${id}`;
      let html: string;
      try {
        html = await cachedFetch(env.CACHE_KV, makeCacheKey("ncn_get", { id }), url, {}, TTL);
      } catch (err) {
        if ((err as Partial<CacheError>).status === 404) throw new InputError(`NCN: nie ma projektu ${id}.`);
        throw upstreamError("NCN", err);
      }
      const start = html.indexOf('<article class="projekt">');
      if (start < 0) throw new Error(`nie rozpoznano karty projektu: ${url}`);
      return `Źródło: ${url}\n\n${extractCompactHtml(html.slice(start, html.indexOf("</article>", start)))}`;
    },
  );
}
