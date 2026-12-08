/**
 * KVK (Karlsruher Virtueller Katalog): one query over several library catalogues, using the
 * JSON output KIT offers for machine processing. The answer is one JSON object per line.
 * Local only until the operator agrees to traffic from a shared server.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import type { Env } from "../types.js";
import { InputError, readTool } from "./shared.js";

const API = "https://kvk.bibliothek.kit.edu/hylib-bin/kvk/nph-kvk2.cgi";
const TTL = 3600;

type Line =
  | { type: "catalog"; data: { name: string; results: number; items?: { url: string; title: string; author: string; year: string; digital: boolean }[] } }
  | { type: "error"; data: { name: string; message: string }[] };

export function registerKvkTools(server: McpServer, env: Env): void {
  readTool(
    server,
    "kvk_search",
    "Przeszukuje naraz katalogi biblioteczne przez KVK (Karlsruher Virtueller Katalog), m.in. niemieckie i Bibliotekę Narodową. Podaj query albo title, author lub isbn.",
    {
      query: z.string().trim().max(300).optional().describe("Dowolna fraza, przeszukiwana we wszystkich polach katalogów."),
      title: z.string().trim().max(300).optional().describe("Słowa z tytułu."),
      author: z.string().trim().max(200).optional().describe("Nazwisko autora książki."),
      isbn: z.string().trim().max(30).optional().describe("Numer ISBN."),
      catalogs: z
        .array(z.string().regex(/^[A-Z0-9_]{2,40}$/, "kod katalogu, np. K10PLUS"))
        .min(1)
        .max(5)
        .default(["K10PLUS", "NB_POLEN"])
        .describe("Kody katalogów: K10PLUS, NB_POLEN (Biblioteka Narodowa), BVB (Bawaria), SWB, HEBIS, ZDB (czasopisma)."),
      limit: z.number().int().min(1).max(20).default(10).describe("Liczba wyników z każdego katalogu."),
    },
    async ({ query, title, author, isbn, catalogs, limit }) => {
      const fields = Object.entries({ ALL: query, TI: title, AU: author, SB: isbn }).filter(
        (field): field is [string, string] => Boolean(field[1]),
      );
      if (fields.length === 0) throw new InputError("Podaj query, title, author albo isbn.");
      const params = new URLSearchParams([["maske", "kvk-json"], ...fields, ...catalogs.map((c) => ["kataloge", c])]);
      const text = await cachedFetch(env.CACHE_KV, makeCacheKey("kvk", { q: params.toString() }), `${API}?${params}`, {}, TTL);
      const lines = text
        .split("\n")
        .filter((line) => line.trim())
        .map((line) => JSON.parse(line) as Line);
      return {
        catalogs: lines.flatMap((line) =>
          line.type === "catalog"
            ? [
                {
                  name: line.data.name,
                  total: line.data.results,
                  items: (line.data.items ?? []).slice(0, limit).map(({ title, author, year, digital, url }) => ({ title, author, year, digital, url })),
                },
              ]
            : [],
        ),
        errors: lines.flatMap((line) => (line.type === "error" ? line.data.map((e) => `${e.name}: ${e.message}`) : [])),
      };
    },
  );
}
