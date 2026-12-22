/**
 * SSDIP (ssdip.bip.gov.pl), the free BIP service for small public bodies: its national
 * search of public procurement notices and job offers. HTML pages, no key, 20 rows a page.
 * A notice opens through bip_get (get_record "bip:<address>").
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import { decodeHtmlEntities, stripTags, upToLastClose } from "../extract.js";
import type { Env } from "../types.js";
import { readTool, upstreamError } from "./shared.js";

const BASE = "https://ssdip.bip.gov.pl";
const TTL = 3600;
const KINDS = {
  zamowienia: { path: "publiccontracts", columns: ["wojewodztwo", "termin", "tryb", "aktualizacja"] },
  praca: { path: "joboffers", columns: ["wojewodztwo", "stanowisko", "termin"] },
} as const;

const text = (html: string) => decodeHtmlEntities(stripTags(html)).replace(/\s+/g, " ").trim();

/** Rows of the result table: link, title and the remaining cells by name. */
export function parseSsdipResults(html: string, columns: readonly string[]) {
  const table = upToLastClose(html.slice(Math.max(0, html.indexOf('class="wyniki_szukania"'))), /<\/tr>/gi);
  const rows = [];
  for (const [, row] of table.matchAll(/<tr class="color">([\s\S]*?)<\/tr>/g)) {
    const cells = [...upToLastClose(row, /<\/td>/gi).matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]);
    const href = /href="([^"]+)"/.exec(cells[1] ?? "")?.[1];
    if (!href) continue;
    const url = new URL(decodeHtmlEntities(href), BASE).href;
    rows.push({
      title: text(cells[1]),
      ...Object.fromEntries(columns.map((name, i) => [name, text(cells[i + 2] ?? "") || undefined])),
      url,
      get_record: `bip:${url}`,
    });
  }
  const page = stripTags(html);
  const total = /znalezionych:\s*(\d+)/.exec(page)?.[1] ?? (/Brak wyników/i.test(page) ? 0 : undefined);
  if (total === undefined) throw new Error("SSDIP: nie rozpoznano strony wyników, więc nie wiadomo, czy są ogłoszenia.");
  return { total: Number(total), rows };
}

export function registerSsdipTools(server: McpServer, env: Env): void {
  readTool(
    server,
    "ssdip_search",
    [
      "Przeszukuje ogólnopolską wyszukiwarkę SSDIP (ssdip.bip.gov.pl): zamówienia publiczne albo ogłoszenia o pracę małych jednostek",
      "(m.in. szkół, ośrodków pomocy, inspekcji, gmin) publikujących BIP w tym systemie. Fraza musi wystąpić w nazwie ogłoszenia.",
      "Pełną treść otwiera get_record z identyfikatorem bip:… (bip_get).",
    ].join(" "),
    {
      query: z.string().trim().min(3).max(100).describe("Fraza z nazwy ogłoszenia, np. odpady, dowóz uczniów, inspektor."),
      rodzaj: z.enum(["zamowienia", "praca"]).default("zamowienia").describe("zamowienia: zamówienia publiczne; praca: ogłoszenia o naborze."),
      strona: z.number().int().min(1).max(100).default(1).describe("Strona wyników po 20 ogłoszeń, od najnowszych."),
    },
    async ({ query, rodzaj, strona }) => {
      const kind = KINDS[rodzaj];
      // The phrase is a path segment, so a slash in it would change the address.
      const url = `${BASE}/search/${kind.path}/page:${strona}/name:${encodeURIComponent(query.replaceAll("/", " "))}`;
      let html: string;
      try {
        html = await cachedFetch(env.CACHE_KV, makeCacheKey("ssdip_search", { url }), url, {}, TTL);
      } catch (err) {
        throw upstreamError("SSDIP", err);
      }
      const { total, rows } = parseSsdipResults(html, kind.columns);
      return { total, strona, search_url: url, items: rows };
    },
  );
}
