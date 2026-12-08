import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import { toToolErrorText } from "../tool-error-handling.js";
import type { Env } from "../types.js";
import { InputError, readTool } from "./shared.js";

const API_URL = "https://data.bn.org.pl/api/institutions/bibs.json";
const AUTHORITIES_URL = "https://data.bn.org.pl/api/institutions/authorities.json";
const CACHE_TTL = 86_400;

const SEARCH_SCHEMA = z.object({
  title: z.string().trim().min(1).optional().describe("Tytuł publikacji lub jego fragment."),
  author: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe("Nazwisko lub pełna nazwa autora, np. Mickiewicz."),
  subject: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe("Temat, pod którym skatalogowano publikację, np. humanistyka cyfrowa."),
  isbn_issn: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe("Numer ISBN książki lub ISSN czasopisma."),
  kind: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe("Typ materiału według BN, np. książka, artykuł, mapa, rękopis."),
  year: z
    .string()
    .regex(/^\d{4}$/, "rok czterocyfrowy, np. 2024")
    .optional()
    .describe("Rok wydania zapisany czterema cyframi, np. 2024."),
  since_id: z
    .number()
    .int()
    .positive()
    .safe()
    .optional()
    .describe(
      "Kursor kolejnej strony: wartość parametru sinceId z adresu zwróconego w polu nextPage.",
    ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(10)
    .describe("Maksymalna liczba rekordów na stronie, od 1 do 100."),
});

const RECORD_SCHEMA = z.object({
  id: z
    .union([
      z.number().int().positive().safe(),
      z
        .string()
        .trim()
        .regex(/^(?:[1-9]\d*|b\d+)$/, "np. 1010600 albo b1010600"),
    ])
    .describe(
      "Identyfikator rekordu z pola bibs[].id (np. 1010600) lub identyfikator BN z prefiksem b i cyfrą kontrolną.",
    ),
});

async function fetchRecords(env: Env, tool: string, params: URLSearchParams) {
  const key = makeCacheKey(tool, Object.fromEntries(params));
  const text = await cachedFetch(env.CACHE_KV, key, `${API_URL}?${params}`, {}, CACHE_TTL);
  return { content: [{ type: "text" as const, text }] };
}

export function registerKatalogBnTools(server: McpServer, env: Env): void {
  readTool(
    server,
    "katalog_bn_authorities",
    "Rekordy wzorcowe Biblioteki Narodowej: osoby, instytucje, miejsca i hasła przedmiotowe z datami, zawodem i dziedziną. Pomaga ustalić właściwą formę nazwy przed wyszukiwaniem w katalogu. Podaj name albo id.",
    {
      name: z.string().trim().min(2).max(200).optional().describe("Nazwa lub nazwisko, np. Szymborska."),
      id: z.number().int().positive().safe().optional().describe("Identyfikator rekordu wzorcowego (authority_id)."),
      since_id: z.number().int().positive().safe().optional().describe("Kursor kolejnej strony: next_since_id z poprzedniej odpowiedzi."),
      limit: z.number().int().min(1).max(100).default(10).describe("Maksymalna liczba rekordów."),
    },
    async ({ name, id, since_id, limit }) => {
      if (!name === !id) throw new InputError("Podaj dokładnie jedno: name albo id.");
      const params = new URLSearchParams(id ? { id: String(id) } : { name: name!, limit: String(limit) });
      if (since_id) params.set("sinceId", String(since_id));
      const key = makeCacheKey("katalog_bn_authorities", Object.fromEntries(params));
      const data = JSON.parse(await cachedFetch(env.CACHE_KV, key, `${AUTHORITIES_URL}?${params}`, {}, CACHE_TTL)) as {
        nextPage?: string;
        authorities: Record<string, unknown>[];
      };
      const next = data.nextPage ? new URL(data.nextPage).searchParams.get("sinceId") : null;
      return {
        // Not called "id": the router would fetch it as a bibliographic record.
        // The MARC form is long, so a list by name leaves it out.
        authorities: data.authorities.map(({ id: authority_id, marc, ...record }) => ({
          authority_id,
          ...Object.fromEntries(Object.entries(record).filter(([, v]) => v !== "" && v !== null && v !== false)),
          marc: id ? marc : undefined,
        })),
        next_since_id: id || !next ? null : Number(next),
      };
    },
  );

  server.tool(
    "katalog_bn_search",
    "Wyszukuje opisy bibliograficzne w katalogu Biblioteki Narodowej (BN Data), np. książek, czasopism, artykułów, rękopisów i map. Podaj co najmniej jedno kryterium bibliograficzne. Wynik JSON zawiera rekordy MARC w polu bibs oraz kursor w nextPage. Dokumentacja: https://data.bn.org.pl/docs/bibs.",
    SEARCH_SCHEMA.shape,
    async (args) => {
      try {
        const { title, author, subject, isbn_issn, kind, year, since_id, limit } =
          SEARCH_SCHEMA.parse(args);
        const params = new URLSearchParams();
        for (const [name, value] of Object.entries({
          title,
          author,
          subject,
          isbnIssn: isbn_issn,
          kind,
          publicationYear: year,
        })) {
          if (value) params.set(name, value);
        }
        if (!params.toString()) {
          return {
            content: [
              {
                type: "text",
                text: "Podaj co najmniej jedno kryterium bibliograficzne: tytuł, autora, temat, ISBN/ISSN, typ materiału lub rok wydania.",
              },
            ],
            isError: true,
          };
        }
        if (since_id !== undefined) params.set("sinceId", String(since_id));
        params.set("limit", String(limit));
        return await fetchRecords(env, "katalog_bn_search", params);
      } catch (error) {
        return {
          content: [
            { type: "text", text: `Błąd wyszukiwania w katalogu BN: ${toToolErrorText(error)}` },
          ],
          isError: true,
        };
      }
    },
  );

  server.tool(
    "katalog_bn_get_record",
    "Pobiera opis bibliograficzny MARC z katalogu Biblioteki Narodowej (BN Data) po identyfikatorze z katalog_bn_search. Zwraca JSON z rekordem w polu bibs. Pusta lista oznacza brak rekordu. Dokumentacja: https://data.bn.org.pl/docs/bibs.",
    RECORD_SCHEMA.shape,
    async (args) => {
      try {
        const { id } = RECORD_SCHEMA.parse(args);
        return await fetchRecords(
          env,
          "katalog_bn_get_record",
          new URLSearchParams({ id: String(id), limit: "1" }),
        );
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `Błąd pobierania rekordu z katalogu BN: ${toToolErrorText(error)}`,
            },
          ],
          isError: true,
        };
      }
    },
  );
}
