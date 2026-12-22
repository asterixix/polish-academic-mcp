/**
 * EUREKA (Ministerstwo Finansów, KAS): tax and customs rulings, guidance and binding information, no key.
 * The JSON API is the one the portal itself uses; it has no public documentation. A search body without
 * "filter" and "columns", or an address without the slash before "?", ends with HTTP 500.
 * Portal: https://eureka.mf.gov.pl
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { type CacheError, cachedFetch, makeCacheKey } from "../cache.js";
import { extractCompactHtml } from "../extract.js";
import type { Env } from "../types.js";
import { InputError, isoDate, readTool, upstreamError } from "./shared.js";

const PORTAL = "https://eureka.mf.gov.pl";
const API = `${PORTAL}/api/public/v1`;
const TTL = 86_400;
/** Ids from the source's KATEGORIA_INFORMACJI dictionary. */
const CATEGORIES = {
  interpretacja_indywidualna: 1, interpretacja_ogolna: 3, objasnienia: 11, wis: 18, wia: 16, broszura: 5, odpowiedz_na_interpelacje: 6, orzeczenie: 26,
} as const;
type Category = keyof typeof CATEGORIES;

type SearchAnswer = {
  results: { ID_INFORMACJI: string; SYG?: string; DT_WYD?: string; TEZA?: string; KATEGORIA_INFORMACJI?: string | string[]; STATUS_INFORMACJI?: string | string[] }[];
  totalHits: number;
};
type Information = { nazwa: string; dokument: { fields: { key: string; value: unknown }[] } };

export function registerEurekaTools(server: McpServer, env: Env): void {
  readTool(
    server,
    "eureka_search",
    "Wyszukuje interpretacje podatkowe i celne w systemie EUREKA Ministerstwa Finansów: interpretacje indywidualne i ogólne, objaśnienia, WIS, WIA. Wyniki od najnowszych.",
    {
      query: z.string().trim().min(2).max(200).optional()
        .describe("Fraza z tezy lub treści, np. „ulga badawczo-rozwojowa” albo „estoński CIT”. Odmiana słów jest uwzględniana."),
      sygnatura: z.string().trim().max(80).optional().describe("Dokładna sygnatura, np. 0111-KDIB2-1.4010.443.2026.1.KW."),
      typ: z.enum(Object.keys(CATEGORIES) as [Category, ...Category[]]).optional().describe("Rodzaj dokumentu: wis to wiążąca informacja stawkowa, wia akcyzowa."),
      date_from: isoDate.optional().describe("Data wydania od, włącznie (RRRR-MM-DD)."),
      date_to: isoDate.optional().describe("Data wydania do, włącznie (RRRR-MM-DD)."),
      limit: z.number().int().min(1).max(50).default(10).describe("Liczba dokumentów."),
      page: z.number().int().min(1).max(200).default(1).describe("Numer strony wyników."),
    },
    async ({ query, sygnatura, typ, date_from, date_to, limit, page }) => {
      if (!query && !sygnatura) throw new InputError("EUREKA: podaj query albo sygnatura.");
      const body = JSON.stringify({
        filter: { SYG: sygnatura, KATEGORIA_INFORMACJI: typ && [CATEGORIES[typ]], DT_WYD_start: date_from, DT_WYD_end: date_to },
        columns: ["ID_INFORMACJI", "KATEGORIA_INFORMACJI", "SYG", "DT_WYD", "TEZA", "STATUS_INFORMACJI"],
        // Loose words match almost every document, so the query is searched as a phrase.
        searchInFullPhrase: true,
        searchInContent: false,
        searchInSynonyms: false,
        warunkiDodatkowe: [],
        searchQuery: query,
      });
      const url = `${API}/wyszukiwarka/informacje/?size=${limit}&page=${page - 1}&sort=DT_WYD%2Cdesc`;
      let found: SearchAnswer;
      try {
        const init = { method: "POST", headers: { "Content-Type": "application/json" }, body };
        found = JSON.parse(await cachedFetch(env.CACHE_KV, makeCacheKey("eureka_search", { url, body }), url, init, TTL)) as SearchAnswer;
      } catch (err) {
        throw upstreamError("EUREKA", err);
      }
      return {
        total: found.totalHits,
        page,
        items: found.results.map((information) => ({
          get_record: `eureka:${information.ID_INFORMACJI}`,
          signature: information.SYG,
          issued_at: information.DT_WYD,
          type: [information.KATEGORIA_INFORMACJI ?? []].flat().join(", "),
          status: [information.STATUS_INFORMACJI ?? []].flat().join(", "),
          title: information.TEZA,
          url: `${PORTAL}/informacje/podglad/${information.ID_INFORMACJI}`,
        })),
      };
    },
  );

  readTool(
    server,
    "eureka_get_document",
    "Pełna treść interpretacji lub innego dokumentu z systemu EUREKA, z sygnaturą, datą i tezą. Interpretacja indywidualna chroni tylko wnioskodawcę.",
    {
      id: z.coerce.number().int().min(1).max(99_999_999).describe("Identyfikator dokumentu z eureka_search, np. 710055."),
    },
    async ({ id }) => {
      let information: Information;
      try {
        information = JSON.parse(await cachedFetch(env.CACHE_KV, makeCacheKey("eureka_get", { id }), `${API}/informacje/${id}`, {}, TTL)) as Information;
      } catch (err) {
        if ((err as Partial<CacheError>).status === 404) throw new InputError(`EUREKA: nie ma dokumentu ${id} albo nie jest publiczny.`);
        throw upstreamError("EUREKA", err);
      }
      const field = (key: string) => {
        const value = information.dokument.fields.find((entry) => entry.key === key)?.value;
        return typeof value === "string" ? value : "";
      };
      return [
        `${information.nazwa} ${field("SYG")}`.trim(),
        `Data wydania: ${field("DT_WYD").slice(0, 10)}`,
        `Teza: ${field("TEZA")}`,
        `Źródło: ${PORTAL}/informacje/podglad/${id}`,
        "",
        // The source wraps lines inside paragraphs, so only tags may start a new line.
        extractCompactHtml(field("TRESC_INTERESARIUSZ").replace(/\s+/g, " ")),
      ].join("\n");
    },
  );
}
