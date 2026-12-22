/**
 * CLARIN-PL language corpora through Federated Content Search (SRU, XML), no key.
 * Docs: https://www.clarin.eu/content/federated-content-search-clarin-fcs
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import { decodeHtmlEntities, stripTags } from "../extract.js";
import type { Env } from "../types.js";
import { InputError, readTool, upstreamError } from "./shared.js";

const SRU = "https://kontext.clarin-pl.eu/api/v2/fcs/2.0/endpoint/sru";
const PID = "https://kontext.clarin-pl.eu/query?corpname=";
const TTL = 86_400;

export function registerClarinTools(server: McpServer, env: Env): void {
  async function get(params: Record<string, string>): Promise<string> {
    const url = `${SRU}?${new URLSearchParams({ version: "2.0", ...params })}`;
    try {
      return await cachedFetch(env.CACHE_KV, makeCacheKey("clarin", { url }), url, {}, TTL);
    } catch (err) {
      throw upstreamError("CLARIN-PL", err);
    }
  }

  readTool(
    server,
    "clarin_list_corpora",
    "Lista korpusów językowych CLARIN-PL dostępnych do przeszukiwania przez clarin_search.",
    {},
    async () => {
      const xml = await get({ operation: "explain", "x-fcs-endpoint-description": "true" });
      return {
        items: [...xml.matchAll(/<ed:Resource pid="([^"]+)">([\s\S]*?)<\/ed:Resource>/g)].map(([, pid, block]) => {
          const text = (name: string) =>
            decodeHtmlEntities(new RegExp(`<ed:${name} xml:lang="pl">([\\s\\S]*?)</ed:${name}>`).exec(block)?.[1] ?? "");
          return {
            corpus: pid.slice(PID.length),
            title: text("Title"),
            description: text("Description"),
            languages: [...block.matchAll(/<ed:Language>(\w+)</g)].map((m) => m[1]),
          };
        }),
      };
    },
  );

  readTool(
    server,
    "clarin_search",
    "Szuka słowa lub frazy w korpusach CLARIN-PL i zwraca zdania z trafieniem w «». Dopasowuje też formy odmienione. Bez wskazania korpusu limit rozkłada się na korpusy, więc zdań bywa mniej.",
    {
      query: z.string().trim().min(1).max(200).describe("Słowo lub fraza, np. biblioteka."),
      corpus: z.string().regex(/^[\w-]{1,60}$/, "nazwa z clarin_list_corpora").optional()
        .describe("Jeden korpus z clarin_list_corpora; bez niego przeszukiwane są wszystkie."),
      limit: z.number().int().min(1).max(50).default(10).describe("Liczba zdań."),
      offset: z.number().int().min(0).default(0).describe("Liczba trafień do pominięcia."),
    },
    async ({ query, corpus, limit, offset }) => {
      const params: Record<string, string> = {
        operation: "searchRetrieve",
        // Quoted CQL term, so words like AND stay words.
        query: `"${query.replace(/["\\]/g, "\\$&")}"`,
        maximumRecords: String(limit),
        startRecord: String(offset + 1),
      };
      if (corpus) params["x-fcs-context"] = `${PID}${corpus}`;
      const xml = await get(params);
      const total = /<sruResponse:numberOfRecords>(\d+)</.exec(xml)?.[1];
      if (total === undefined) {
        const reason = /<diag:message>([\s\S]*?)</.exec(xml)?.[1] ?? "nieczytelna odpowiedź";
        throw new InputError(`CLARIN-PL: ${decodeHtmlEntities(reason)}`);
      }
      const items = [...xml.matchAll(/<fcs:Resource [^>]*pid="([^"]+)">([\s\S]*?)<\/fcs:Resource>/g)].map(([, pid, block]) => {
        const hit = /<hits:Result[^>]*>([\s\S]*?)<\/hits:Result>/.exec(block)?.[1] ?? "";
        const ref = /<fcs:ResourceFragment ref="([^"]+)"/.exec(block)?.[1];
        return {
          corpus: decodeHtmlEntities(pid).slice(PID.length),
          text: decodeHtmlEntities(stripTags(hit.replace(/<hits:Hit>/g, "«").replace(/<\/hits:Hit>/g, "»"), "")),
          url: ref ? decodeHtmlEntities(ref) : undefined,
        };
      });
      const next = /<sruResponse:nextRecordPosition>(\d+)</.exec(xml)?.[1];
      return { total: Number(total), next_offset: next ? Number(next) - 1 : null, items };
    },
  );
}
