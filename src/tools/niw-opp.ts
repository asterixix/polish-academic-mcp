import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey, type CacheStore } from "../cache.js";
import { decodeHtmlEntities, stripTags, upToLastClose } from "../extract.js";
import { toToolErrorText } from "../tool-error-handling.js";
import type { Env } from "../types.js";

const CATALOGUE = "https://niw.gov.pl/opp/wykaz-opp/";
const CACHE_TTL = 3_600;
// The page includes other fields. Cache only the selected institutional data.
const NO_RAW_CACHE: CacheStore = { get: async () => null, put: async () => {} };
const COLUMNS = {
  krs: "KRS",
  name: "Nazwa OPP",
  voivodeship: "Województwo",
  district: "Powiat",
  commune: "Gmina",
  city: "Miejscowość",
};
const SEARCH_SCHEMA = z.object({
  query: z
    .string()
    .trim()
    .min(3)
    .max(200)
    .describe("Nazwa organizacji lub jej fragment, co najmniej trzy znaki."),
  city: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .describe("Miejscowość siedziby organizacji, np. Warszawa."),
  limit: z
    .number()
    .int()
    .min(1)
    .max(50)
    .default(10)
    .describe("Maksymalna liczba zwracanych organizacji, od 1 do 50."),
});

function cellText(html: string): string {
  return decodeHtmlEntities(stripTags(html, ""))
    .replace(/\s+/g, " ")
    .trim();
}

function parseCatalogue(html: string, limit: number) {
  const [current, archive] = html.split(/<div\b[^>]*\bid=["']archiwum_opp["']/i, 2);
  const form = /<input\b[^>]*\bname=["']oppcatalog\[catalog\]["'][^>]*>/i.exec(current);
  if (archive === undefined || !form)
    throw new Error("Nie rozpoznano aktualnego wykazu OPP na stronie NIW.");
  const result = current.slice(form.index + form[0].length);
  const taxYear = current.match(/\bza\s+(20\d{2})\s+rok\s+w\s+20\d{2}\s+roku\b/i)?.[1];
  const metadata = { source: CATALOGUE, tax_year: taxYear };
  const table = result.match(
    /<div\b[^>]*\bid=["']dotation-search-results["'][^>]*>[\s\S]*?<table\b[^>]*>([\s\S]*?)<\/table>/i,
  )?.[1];
  if (!table && /<div\b[^>]*\brole=["']alert["'][^>]*>\s*Brak danych\s*<\/div>/i.test(result)) {
    return { ...metadata, total: 0, truncated: false, results: [] };
  }
  if (!table) throw new Error("Nie rozpoznano wyników wyszukiwania w wykazie OPP.");

  const [header, ...rows] = [...upToLastClose(table, /<\/tr>/gi).matchAll(/<tr\b[^<>]*>([\s\S]*?)<\/tr>/gi)].map(
    (row) => row[1],
  );
  const names = [...upToLastClose(header ?? "", /<\/th>/gi).matchAll(/<th\b[^<>]*>([\s\S]*?)<\/th>/gi)].map((cell) =>
    cellText(cell[1]),
  );
  const columns = Object.entries(COLUMNS).map(
    ([key, label]) => [key, names.indexOf(label)] as const,
  );
  const totalText = result.match(
    /<span>\s*([\d\s]+)\s*<\/span>\s*<span>\s*wyników\s*<\/span>/i,
  )?.[1];
  const total = Number(totalText?.replace(/\s/g, ""));
  if (
    columns.some(([, index]) => index < 0) ||
    !rows.length ||
    !Number.isSafeInteger(total) ||
    total < rows.length
  ) {
    throw new Error("Układ tabeli wyników wykazu OPP uległ zmianie.");
  }
  const results = rows.slice(0, limit).map((row) => {
    const cells = [...upToLastClose(row, /<\/td>/gi).matchAll(/<td\b[^<>]*>([\s\S]*?)<\/td>/gi)].map((cell) => cell[1]);
    if (cells.length !== names.length)
      throw new Error("Wiersz wykazu OPP ma nieoczekiwaną liczbę pól.");
    const entry = Object.fromEntries(columns.map(([key, index]) => [key, cellText(cells[index])]));
    if (!/^\d{10}$/.test(entry.krs) || !entry.name)
      throw new Error("Nie rozpoznano nazwy lub numeru KRS w wykazie OPP.");
    return entry;
  });
  return { ...metadata, total, truncated: total > results.length, results };
}

export function registerNiwOppTools(server: McpServer, env: Env): void {
  server.tool(
    "niw_opp_search",
    "Wyszukuje organizacje według nazwy w aktualnym wykazie NIW-CRSO uprawnionych do otrzymania 1,5% podatku za wskazany przez NIW rok. Zwraca nazwę, numer KRS, miejscowość, gminę, powiat i województwo. Wynik obejmuje pierwsze dopasowania. Aby zawęzić wyszukiwanie, podaj dokładniejszą nazwę lub miejscowość.",
    SEARCH_SCHEMA.shape,
    async (args) => {
      try {
        const { query, city, limit } = SEARCH_SCHEMA.parse(args);
        const key = makeCacheKey("niw_opp_search", { query, city, limit });
        let text = await env.CACHE_KV.get(key);
        if (text === null) {
          const params = new URLSearchParams({ "oppcatalog[name]": query });
          if (city) params.set("oppcatalog[city]", city);
          const html = await cachedFetch(NO_RAW_CACHE, key, `${CATALOGUE}?${params}`);
          text = JSON.stringify(parseCatalogue(html, limit));
          env.CACHE_KV.put(key, text, { expirationTtl: CACHE_TTL }).catch(() => {});
        }
        return { content: [{ type: "text", text }] };
      } catch (error) {
        return {
          content: [
            { type: "text", text: `Błąd wyszukiwania w wykazie OPP: ${toToolErrorText(error)}` },
          ],
          isError: true,
        };
      }
    },
  );
}
