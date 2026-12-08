import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import { decodeHtmlEntities } from "../extract.js";
import { toToolErrorText } from "../tool-error-handling.js";
import type { Env } from "../types.js";

const CATALOGUE_URL =
  "https://ank.gov.pl/co-robimy/zasob-i-udostepnianie/informacje-o-archiwaliach/zbiory-online/";
const CACHE_TTL = 86_400;
const FONDS_NUMBER = /^\d+\/\d+(?:\/\d+)?$/;

function fold(value: string): string {
  return value.toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/\p{M}/gu, "");
}

async function getCatalogue(env: Env) {
  const html = await cachedFetch(
    env.CACHE_KV,
    makeCacheKey("ank_catalogue", {}),
    CATALOGUE_URL,
    {},
    CACHE_TTL,
  );
  const rows =
    /<td class="nr">\s*(\d+\/\d+(?:\/\d+)?)\s*<\/td>\s*<td\b[^>]*>\s*<a\b[^>]*?\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const items: { id: string; title: string; url: string }[] = [];
  for (const [, id, href, label] of html.matchAll(rows)) {
    const url = new URL(decodeHtmlEntities(href.trim()), CATALOGUE_URL);
    if (url.protocol !== "https:" && url.protocol !== "http:") continue;
    const title = decodeHtmlEntities(label.replace(/<[^>]+>/g, " "))
      .replace(/\s+/g, " ")
      .trim();
    if (title) items.push({ id, title, url: url.href });
  }
  if (items.length === 0) throw new Error("Brak pozycji w tabeli zbiorów online ANK.");
  return items;
}

export function registerAnkTools(server: McpServer, env: Env): void {
  server.tool(
    "ank_search",
    "Przeszukuje spis Zbiory online Archiwum Narodowego w Krakowie według nazwy lub numeru zespołu. Zwraca numery zespołów i linki do zdigitalizowanych materiałów w Szukaj w Archiwach, bibliotekach cyfrowych i innych serwisach.",
    {
      query: z
        .string()
        .trim()
        .min(1)
        .max(300)
        .describe("Słowa z nazwy zespołu lub jego pełny numer, np. 29/33."),
      limit: z
        .number()
        .int()
        .min(1)
        .max(50)
        .default(10)
        .describe("Maksymalna liczba zwracanych pozycji."),
      offset: z
        .number()
        .int()
        .min(0)
        .default(0)
        .describe("Liczba pasujących pozycji do pominięcia od początku."),
    },
    async ({ query, limit, offset }) => {
      try {
        const catalogue = await getCatalogue(env);
        const words = fold(query).split(/\s+/);
        const matches = FONDS_NUMBER.test(query)
          ? catalogue.filter(({ id }) => id === query)
          : catalogue.filter(({ title }) => {
              const foldedTitle = fold(title);
              return words.every((word) => foldedTitle.includes(word));
            });
        const items = matches.slice(offset, offset + limit);
        const next_offset = offset + items.length < matches.length ? offset + items.length : null;
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                source_url: CATALOGUE_URL,
                total: matches.length,
                next_offset,
                items,
              }),
            },
          ],
        };
      } catch (error) {
        return {
          content: [{ type: "text", text: `Błąd wyszukiwania w ANK: ${toToolErrorText(error)}` }],
          isError: true,
        };
      }
    },
  );

  server.tool(
    "ank_get_fonds",
    "Pobiera wszystkie pozycje o podanym numerze zespołu ze spisu Zbiory online Archiwum Narodowego w Krakowie wraz z linkami. Jeden numer może prowadzić do materiałów w kilku serwisach.",
    {
      id: z
        .string()
        .trim()
        .regex(FONDS_NUMBER, "numer zespołu, np. 29/5")
        .describe("Pełny numer zespołu zwrócony przez ank_search, np. 29/33."),
    },
    async ({ id }) => {
      try {
        const items = (await getCatalogue(env)).filter((item) => item.id === id);
        return {
          content: [{ type: "text", text: JSON.stringify({ source_url: CATALOGUE_URL, items }) }],
        };
      } catch (error) {
        return {
          content: [
            { type: "text", text: `Błąd pobierania zespołu z ANK: ${toToolErrorText(error)}` },
          ],
          isError: true,
        };
      }
    },
  );
}
