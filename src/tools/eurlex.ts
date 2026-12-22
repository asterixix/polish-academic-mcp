/**
 * EUR-Lex: EU law and case law in Polish, read from Cellar, the Publications Office repository, no key.
 * Search is SPARQL over titles, the text comes by CELEX number.
 * Docs: https://op.europa.eu/en/web/cellar
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { type CacheError, cachedFetch, makeCacheKey } from "../cache.js";
import { extractCompactHtml } from "../extract.js";
import type { Env } from "../types.js";
import { InputError, isoDate, queryWords, readTool, upstreamError } from "./shared.js";

const CELLAR = "https://publications.europa.eu";
const TTL = 86_400;
const pageUrl = (celex: string) => `https://eur-lex.europa.eu/legal-content/PL/TXT/?uri=CELEX:${celex}`;

/** The letter of each kind of document in a CELEX number, after the sector digit and the year. */
const KINDS = {
  akty: "3[0-9]{4}[A-Z]",
  rozporzadzenia: "3[0-9]{4}R",
  dyrektywy: "3[0-9]{4}L",
  decyzje: "3[0-9]{4}D",
  wyroki: "6[0-9]{4}[CTF]J",
  projekty: "5[0-9]{4}[A-Z]+",
} as const;
/** Most acts only carry out or amend another act and would bury the basic ones. */
const SECONDARY_ACTS = ["wykonawcz*", "delegowan*", "zmieniając*", "sprostowani*", "w sprawie zmiany"];

const ENDINGS = ["", "a", "ą", "ach", "ami", "e", "ego", "ej", "em", "ę", "i", "ia", "ią", "ie", "ię", "ii", "o", "om", "owi", "ów", "u", "y", "ych", "ym", "ymi"];
const ENDING = /(?:ych|ymi|ego|ami|ach|owi|ów|om|em|i[aąeęi]|ej|ym|[aąeęiouy])$/u;
const HARD: Record<string, string> = { ć: "c", ń: "n", ś: "s", ź: "z" };

/**
 * Search term that also finds inflected forms. Only long words get a wildcard: the source
 * needs over 30 seconds for energ* or bank*, but a few seconds for all forms of these words.
 */
function searchTerm(word: string): string {
  if (word.endsWith("*")) return `'${word.length > 4 ? word : word.slice(0, -1)}'`; // The source rejects a wildcard after fewer than four characters.
  if (word.length < 4 || /\d/.test(word)) return `'${word}'`;
  if (word.length >= 10) return `'${word.slice(0, -2)}*'`;
  // podatek and podatku share podatk, sieć and sieci share siec.
  const root = word.toLowerCase().replace(ENDING, "").replace(/e(?=[kc]$)/, "").replace(/[ćńśź]$/, (letter) => HARD[letter]);
  return `(${[...new Set([word, ...ENDINGS.map((ending) => root + ending)])].map((form) => `'${form}'`).join(" OR ")})`;
}

type Binding = Record<"celex" | "title" | "date" | "in_force", { value: string } | undefined>;

/** CELEX numbers that a number in the query may stand for. The year comes first in 2016/679 and 95/46, but second in 269/2014. */
function celexCandidates(query: string): string[] {
  const judgment = /\b([CTF])-(\d{1,4})\/(\d{2})\b/i.exec(query);
  if (judgment) {
    const [, court, number, year] = judgment;
    return [`6${Number(year) > 50 ? "19" : "20"}${year}${court.toUpperCase()}J${number.padStart(4, "0")}`];
  }
  const act = /(?<!\d)(\d{1,4})\/(\d{1,4})(?!\d)/.exec(query);
  if (!act) return [];
  const [, first, second] = act;
  const year = (part: string) => (/^(19|20)\d{2}$/.test(part) ? part : /^[5-9]\d$/.test(part) ? `19${part}` : null);
  return [[first, second], [second, first]].flatMap(([yearPart, number]) => {
    const fullYear = year(yearPart);
    return fullYear ? ["R", "L", "D"].map((letter) => `3${fullYear}${letter}${number.padStart(4, "0")}`) : [];
  });
}

export function registerEurlexTools(server: McpServer, env: Env): void {
  readTool(
    server,
    "eurlex_search",
    "Wyszukuje prawo Unii Europejskiej po polsku w EUR-Lex: rozporządzenia, dyrektywy, decyzje, wyroki TSUE i projekty aktów. Szuka w tytułach albo po numerze aktu.",
    {
      query: z.string().trim().min(2).max(200)
        .describe("Słowa z tytułu, np. „ochrona danych osobowych”, albo numer aktu lub sprawy, np. 2016/679 albo C-311/18. Odmiana słów jest uwzględniana."),
      rodzaj: z.enum(["akty", "rozporzadzenia", "dyrektywy", "decyzje", "wyroki", "projekty"]).default("akty")
        .describe("Typ dokumentu: akty to wszystkie akty prawne, wyroki to wyroki TSUE i Sądu UE, projekty to wnioski i komunikaty Komisji."),
      wykonawcze: z.boolean().default(false).describe("Dołącza akty wykonawcze, delegowane, zmieniające i sprostowania."),
      date_from: isoDate.optional().describe("Data dokumentu od, włącznie (RRRR-MM-DD)."),
      date_to: isoDate.optional().describe("Data dokumentu do, włącznie (RRRR-MM-DD)."),
      limit: z.number().int().min(1).max(50).default(10).describe("Liczba dokumentów, od najnowszych."),
    },
    async ({ query, rodzaj, wykonawcze, date_from, date_to, limit }) => {
      const candidates = celexCandidates(query);
      const isAct = KINDS[rodzaj].startsWith("3");
      const words = [
        ...queryWords(query).map(searchTerm),
        ...(isAct && !wykonawcze ? SECONDARY_ACTS.map((phrase) => `NOT '${phrase}'`) : []),
      ].join(" AND ");
      const matching = candidates.length
        ? `VALUES ?celex { ${candidates.map((celex) => `"${celex}"^^xsd:string`).join(" ")} }`
        : `?title bif:contains "${words}" . FILTER(REGEX(STR(?celex), '^${KINDS[rodzaj]}[0-9]{4}$'))`;
      const dates = [date_from && `?date >= "${date_from}"^^xsd:date`, date_to && `?date <= "${date_to}"^^xsd:date`].filter(Boolean);
      const sparql = [
        "PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>",
        "SELECT DISTINCT ?celex ?date ?in_force ?title WHERE {",
        "?work cdm:resource_legal_id_celex ?celex . ?expression cdm:expression_belongs_to_work ?work ;",
        "cdm:expression_uses_language <http://publications.europa.eu/resource/authority/language/POL> ; cdm:expression_title ?title .",
        matching,
        "OPTIONAL { ?work cdm:work_date_document ?date } OPTIONAL { ?work cdm:resource_legal_in-force ?in_force }",
        dates.length ? `FILTER(${dates.join(" && ")})` : "",
        // Some documents have two titles, so a few spare rows keep the list full after they are merged.
        `} ORDER BY DESC(?date) LIMIT ${limit + 10}`,
      ].join("\n");
      const url = `${CELLAR}/webapi/rdf/sparql?${new URLSearchParams({ query: sparql, format: "application/sparql-results+json" })}`;
      let rows: Binding[];
      try {
        const answer = JSON.parse(await cachedFetch(env.CACHE_KV, makeCacheKey("eurlex_search", { sparql }), url, {}, TTL)) as { results: { bindings: Binding[] } };
        rows = answer.results.bindings;
      } catch (err) {
        throw upstreamError("EUR-Lex", err);
      }
      const byCelex = new Map(rows.map((row) => [row.celex?.value ?? "", row]));
      return {
        items: [...byCelex].slice(0, limit).map(([celex, row]) => ({
          get_record: `eurlex:${celex}`,
          title: row.title?.value,
          date: row.date?.value,
          in_force: row.in_force && ["1", "true"].includes(row.in_force.value),
          url: pageUrl(celex),
        })),
      };
    },
  );

  readTool(
    server,
    "eurlex_get_act",
    "Pełny tekst dokumentu z EUR-Lex po polsku po numerze CELEX. Wersję skonsolidowaną aktu wskazuje link do strony EUR-Lex.",
    {
      id: z.string().trim().toUpperCase().regex(/^\d{5}[A-Z]{1,2}\d{4}(-\d{8}|R?\(\d{2}\))?$/, "np. 32016R0679")
        .describe("Numer CELEX z eurlex_search, np. 32016R0679, albo wersja skonsolidowana, np. 02016R0679-20160504."),
    },
    async ({ id }) => {
      const read = (url: string) => {
        const headers = { Accept: "application/xhtml+xml, text/html;q=0.9", "Accept-Language": "pol" };
        return cachedFetch(env.CACHE_KV, makeCacheKey("eurlex_get", { url }), url, { headers }, TTL);
      };
      let html: string;
      try {
        html = await read(`${CELLAR}/resource/celex/${id}`);
      } catch (err) {
        const { status, responseBody = "" } = err as Partial<CacheError>;
        if (status === 404) throw new InputError(`EUR-Lex: brak polskiego tekstu HTML dokumentu ${id}. Sprawdź PDF na ${pageUrl(id)}`);
        // A document in several files (an act and its annexes) is answered with a list of links.
        const firstFile = status === 300 ? /href="https?:\/\/publications\.europa\.eu(\/resource\/cellar\/[\w.-]+\/DOC_\d+)"/.exec(responseBody)?.[1] : undefined;
        if (!firstFile) throw upstreamError("EUR-Lex", err);
        html = await read(`${CELLAR}${firstFile}`);
      }
      return `Źródło: ${pageUrl(id)}\n\n${extractCompactHtml(html)}`;
    },
  );
}
