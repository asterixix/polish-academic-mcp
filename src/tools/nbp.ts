/** NBP Web API: exchange rates and gold prices, no key. Docs: https://api.nbp.pl */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import type { Env } from "../types.js";
import { InputError, readTool, upstreamError, isoDate } from "./shared.js";

const API = "https://api.nbp.pl/api";
const period = {
  date: isoDate.optional().describe("Pojedynczy dzień publikacji (RRRR-MM-DD)."),
  date_from: isoDate.optional().describe("Początek zakresu (RRRR-MM-DD), razem z date_to."),
  date_to: isoDate.optional().describe("Koniec zakresu (RRRR-MM-DD), razem z date_from."),
  last: z.number().int().min(1).max(255).optional().describe("Liczba ostatnich notowań (1–255)."),
};

type Period = { date?: string; date_from?: string; date_to?: string; last?: number };

function periodPath({ date, date_from, date_to, last }: Period): string {
  if ((date_from === undefined) !== (date_to === undefined)) throw new InputError("Podaj razem date_from i date_to.");
  if ([date, date_from, last].filter((v) => v !== undefined).length > 1) {
    throw new InputError("Wybierz jedno: date, date_from z date_to albo last.");
  }
  if (date) return `${date}/`;
  if (date_from) return `${date_from}/${date_to}/`;
  return last ? `last/${last}/` : "";
}

export function registerNbpTools(server: McpServer, env: Env): void {
  async function get(path: string, end: string | undefined) {
    const url = `${API}/${path}?format=json`;
    // Published days do not change; today's table appears during the day.
    const ttl = end && end < new Date().toISOString().slice(0, 10) ? 86_400 : 3600;
    try {
      const text = await cachedFetch(env.CACHE_KV, makeCacheKey("nbp", { path }), url, {}, ttl);
      return { source_url: url, data: JSON.parse(text) as unknown };
    } catch (err) {
      throw upstreamError("NBP", err, "Brak danych dla weekendów, świąt i dat przyszłych; spróbuj last=1.");
    }
  }

  readTool(
    server,
    "nbp_get_rates",
    "Kursy walut NBP w złotych: jednej waluty (id) albo cała tabela. Bez daty zwraca ostatnią publikację. Limity zakresu: 367 dni dla jednej waluty, 93 dni dla całych tabel.",
    {
      id: z.string().regex(/^[A-Za-z]{3}$/, "trzyliterowy kod waluty").optional().describe("Kod waluty ISO 4217, np. EUR. Bez kodu zwracana jest cała tabela."),
      table: z.enum(["a", "b", "c"]).default("a").describe("a: kursy średnie, b: waluty rzadsze (publikacja w środy), c: kursy kupna i sprzedaży."),
      ...period,
    },
    async ({ id, table, ...range }) => {
      const base = id ? `exchangerates/rates/${table}/${id.toLowerCase()}` : `exchangerates/tables/${table}`;
      return get(`${base}/${periodPath(range)}`, range.date ?? range.date_to);
    },
  );

  readTool(
    server,
    "nbp_get_gold",
    "Cena 1 g złota (próby 1000) wyliczana przez NBP, w złotych; dane od 2013-01-02. Bez daty zwraca ostatnią publikację. Zakres do 367 dni.",
    period,
    async (range) => get(`cenyzlota/${periodPath(range)}`, range.date ?? range.date_to),
  );
}
