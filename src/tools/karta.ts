import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import { decodeHtmlEntities } from "../extract.js";
import { toToolErrorText } from "../tool-error-handling.js";
import type { Env } from "../types.js";

const OAI_BASE = "https://dlibra.karta.org.pl/oai-pmh-repository.xml";
const PAGE_CACHE_TTL = 300; // Keep cached pages well within OAI token validity.
const RECORD_CACHE_TTL = 86_400;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const OAI_PREFIX = "oai:dlibra.karta.org.pl:";

async function fetchMetadata(env: Env, tool: string, params: URLSearchParams, ttl: number) {
  const text = await cachedFetch(
    env.CACHE_KV,
    makeCacheKey(tool, Object.fromEntries(params)),
    `${OAI_BASE}?${params}`,
    {},
    ttl,
  );
  const errorCode = text.match(/<error\b[^>]*\bcode=["']([^"']+)["']/)?.[1];
  const content = [{ type: "text" as const, text }];
  if (params.get("verb") === "ListRecords") {
    const token = text.match(
      /<resumptionToken\b[^>]*>(?:<!\[CDATA\[([\s\S]*?)\]\]>|([^<]*))<\/resumptionToken>/,
    );
    const next = (token?.[1] ?? decodeHtmlEntities(token?.[2] ?? "")).trim();
    if (next) {
      content.unshift({
        type: "text",
        text: `Kursor następnej strony (resumption_token): ${next}`,
      });
    }
  }
  return {
    content,
    ...(!/<OAI-PMH\b/.test(text) || (errorCode && errorCode !== "noRecordsMatch")
      ? { isError: true }
      : {}),
  };
}

export function registerKartaTools(server: McpServer, env: Env): void {
  server.tool(
    "karta_list_records",
    "Przegląda metadane Biblioteki Cyfrowej Fundacji Ośrodka KARTA według kolekcji i daty aktualizacji. Zwraca jedną stronę XML Dublin Core z identyfikatorami. Jeśli jest następna strona, podaje jej kursor przed XML. Listę kolekcji zwraca https://dlibra.karta.org.pl/oai-pmh-repository.xml?verb=ListSets.",
    {
      set: z
        .string()
        .trim()
        .min(1)
        .max(200)
        .optional()
        .describe(
          "Identyfikator kolekcji z pola setSpec, np. KARTADigitalLibrary:BCOK:AOP (Archiwa Społeczne), KARTADigitalLibrary:BCOK:AW (Archiwum Wschodnie) lub KARTADigitalLibrary:BCOK:AO (Archiwum Opozycji).",
        ),
      from_date: z
        .string()
        .regex(DATE)
        .optional()
        .describe("Początek zakresu dat aktualizacji metadanych, włącznie, w formacie RRRR-MM-DD."),
      until_date: z
        .string()
        .regex(DATE)
        .optional()
        .describe("Koniec zakresu dat aktualizacji metadanych, włącznie, w formacie RRRR-MM-DD."),
      resumption_token: z
        .string()
        .trim()
        .min(1)
        .max(2_048)
        .optional()
        .describe(
          "Wartość znacznika resumptionToken z poprzedniej odpowiedzi. Podaj bez pozostałych filtrów.",
        ),
    },
    async ({ set, from_date, until_date, resumption_token }) => {
      try {
        const params = new URLSearchParams({ verb: "ListRecords" });
        if (resumption_token) {
          if (set || from_date || until_date) {
            throw new Error("Podaj resumption_token bez pozostałych filtrów.");
          }
          params.set("resumptionToken", resumption_token);
        } else {
          if (from_date && until_date && from_date > until_date) {
            throw new Error("Data from_date musi być wcześniejsza lub równa until_date.");
          }
          params.set("metadataPrefix", "oai_dc");
          if (set) params.set("set", set);
          if (from_date) params.set("from", from_date);
          if (until_date) params.set("until", until_date);
        }
        return await fetchMetadata(env, "karta_list_records", params, PAGE_CACHE_TTL);
      } catch (error) {
        return {
          content: [
            { type: "text", text: `Błąd przeglądania kolekcji KARTA: ${toToolErrorText(error)}` },
          ],
          isError: true,
        };
      }
    },
  );

  server.tool(
    "karta_get_record",
    "Pobiera opis pojedynczego obiektu Biblioteki Cyfrowej Fundacji Ośrodka KARTA w XML Dublin Core. Metadane mogą zawierać adres dokumentu i informacje o prawach do niego.",
    {
      id: z
        .string()
        .trim()
        .regex(/^(?:oai:dlibra\.karta\.org\.pl:)?[1-9]\d{0,15}$/)
        .describe(
          "Pełny identyfikator OAI rekordu, np. oai:dlibra.karta.org.pl:8209, lub sam numer wydania 8209.",
        ),
    },
    async ({ id }) => {
      try {
        const identifier = id.startsWith(OAI_PREFIX) ? id : `${OAI_PREFIX}${id}`;
        const params = new URLSearchParams({
          verb: "GetRecord",
          metadataPrefix: "oai_dc",
          identifier,
        });
        return await fetchMetadata(env, "karta_get_record", params, RECORD_CACHE_TTL);
      } catch (error) {
        return {
          content: [
            { type: "text", text: `Błąd pobierania rekordu KARTA: ${toToolErrorText(error)}` },
          ],
          isError: true,
        };
      }
    },
  );
}
