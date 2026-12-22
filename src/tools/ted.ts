/**
 * TED (Tenders Electronic Daily): public procurement notices of the EU, Search API v3 without a key.
 * Docs: https://docs.ted.europa.eu/api/latest/search.html
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { type CacheError, cachedFetch, makeCacheKey } from "../cache.js";
import { extractCompactHtml } from "../extract.js";
import type { Env } from "../types.js";
import { InputError, isoDate, queryWords, readTool, upstreamError, wordStem } from "./shared.js";

const API = "https://api.ted.europa.eu/v3/notices/search";
const NOTICE = "https://ted.europa.eu/pl/notice";
const SEARCH_TTL = 3_600;
const NOTICE_TTL = 86_400;
const FIELDS = [
  "publication-number", "publication-date", "notice-type", "notice-title", "buyer-name", "buyer-city", "classification-cpv",
  "deadline-receipt-tender-date-lot", "total-value", "total-value-cur", "winner-name",
];
const FORM_TYPES = { ogloszenie: "competition", wynik: "result", plan: "planning" } as const;

/** A text of a notice by language code; "mul" marks one text for all languages. */
type Translated = Record<string, string | string[]> | undefined;
type Notice = {
  "publication-number": string;
  "publication-date"?: string;
  "notice-type"?: string;
  "notice-title"?: Translated;
  "buyer-name"?: Translated;
  "buyer-city"?: Translated;
  "classification-cpv"?: string[];
  "deadline-receipt-tender-date-lot"?: string[];
  "total-value"?: number;
  "total-value-cur"?: string[];
  "winner-name"?: Translated;
};

/** Polish text, or English, or whatever language the notice has; repeated values are listed once. */
function inPolish(text: Translated): string | undefined {
  if (!text) return undefined;
  const chosen = text.pol ?? text.eng ?? Object.values(text)[0];
  return [...new Set([chosen].flat())].join("; ");
}

export function registerTedTools(server: McpServer, env: Env): void {
  readTool(
    server,
    "ted_search",
    "Wyszukuje unijne ogłoszenia o zamówieniach publicznych w TED: przetargi, wyniki z wykonawcami i plany, od najnowszych. Domyślnie zamawiający z Polski.",
    {
      query: z.string().trim().max(200).optional()
        .describe("Słowa z tytułu zamówienia, wszystkie muszą wystąpić, np. „tramwaje niskopodłogowe”. Odmiana słów jest uwzględniana."),
      pelny_tekst: z.boolean().default(false).describe("Szuka słów w całej treści ogłoszenia, nie tylko w tytule. Daje dużo więcej wyników."),
      typ: z.enum(["ogloszenie", "wynik", "plan"]).optional().describe("Rodzaj: ogloszenie o zamówieniu, wynik postępowania albo plan zamówień."),
      zamawiajacy: z.string().trim().max(200).optional().describe("Słowa z nazwy zamawiającego, np. „uniwersytet gdański”."),
      wykonawca: z.string().trim().max(200).optional().describe("Słowa z nazwy zwycięzcy postępowania, np. „Pesa Bydgoszcz”."),
      kraj: z.string().regex(/^[A-Za-z]{3}$/, "kod ISO alpha-3 albo ALL").default("POL")
        .describe("Kraj zamawiającego, kod ISO alpha-3, np. DEU. ALL oznacza wszystkie kraje."),
      kraj_wykonawcy: z.string().regex(/^[A-Za-z]{3}$/, "kod ISO alpha-3").optional()
        .describe("Kraj zwycięzcy, kod ISO alpha-3. Polskie firmy za granicą: kraj=ALL i kraj_wykonawcy=POL."),
      cpv: z.string().regex(/^\d{2,8}$/, "2–8 cyfr kodu CPV").optional().describe("Kod CPV lub jego początek, np. 302."),
      date_from: isoDate.optional().describe("Data publikacji od, włącznie (RRRR-MM-DD)."),
      date_to: isoDate.optional().describe("Data publikacji do, włącznie (RRRR-MM-DD)."),
      limit: z.number().int().min(1).max(50).default(10).describe("Liczba ogłoszeń."),
      page: z.number().int().min(1).max(100).default(1).describe("Numer strony wyników."),
    },
    async (args) => {
      const matches = (field: string, text: string) => `${field}~(${queryWords(text).map(wordStem).join(" ")})`;
      const conditions: string[] = [];
      if (args.query) conditions.push(matches(args.pelny_tekst ? "FT" : "notice-title", args.query));
      if (args.zamawiajacy) conditions.push(matches("buyer-name", args.zamawiajacy));
      if (args.wykonawca) conditions.push(matches("winner-name", args.wykonawca));
      if (args.typ) conditions.push(`form-type=${FORM_TYPES[args.typ]}`);
      if (args.cpv) conditions.push(`classification-cpv=${args.cpv}${args.cpv.length < 8 ? "*" : ""}`);
      if (args.date_from) conditions.push(`publication-date>=${args.date_from.replaceAll("-", "")}`);
      if (args.date_to) conditions.push(`publication-date<=${args.date_to.replaceAll("-", "")}`);
      if (args.kraj_wykonawcy) conditions.push(`winner-country=${args.kraj_wykonawcy.toUpperCase()}`);
      if (args.kraj.toUpperCase() !== "ALL") conditions.push(`buyer-country=${args.kraj.toUpperCase()}`);
      if (conditions.length === 0) throw new InputError("TED: podaj query albo filtr, np. zamawiajacy, wykonawca, cpv lub date_from.");
      const body = JSON.stringify({
        query: `${conditions.join(" AND ")} SORT BY publication-date DESC`,
        fields: FIELDS,
        limit: args.limit,
        page: args.page,
      });
      let found: { notices: Notice[]; totalNoticeCount: number };
      try {
        const init = { method: "POST", headers: { "Content-Type": "application/json" }, body };
        found = JSON.parse(await cachedFetch(env.CACHE_KV, makeCacheKey("ted_search", { body }), API, init, SEARCH_TTL)) as typeof found;
      } catch (err) {
        throw upstreamError("TED", err);
      }
      return {
        total: found.totalNoticeCount,
        page: args.page,
        items: found.notices.map((notice) => ({
          get_record: `ted:${notice["publication-number"]}`,
          title: inPolish(notice["notice-title"]),
          published_at: notice["publication-date"]?.slice(0, 10),
          type: notice["notice-type"],
          buyer: inPolish(notice["buyer-name"]),
          city: inPolish(notice["buyer-city"]),
          cpv: [...new Set(notice["classification-cpv"])],
          offers_due: notice["deadline-receipt-tender-date-lot"]?.[0]?.slice(0, 10),
          value: notice["total-value"] === undefined ? undefined : `${notice["total-value"]} ${notice["total-value-cur"]?.[0] ?? ""}`.trim(),
          winner: inPolish(notice["winner-name"]),
          url: `${NOTICE}/-/detail/${notice["publication-number"]}`,
        })),
      };
    },
  );

  readTool(
    server,
    "ted_get_notice",
    "Pełna treść ogłoszenia z TED po polsku: przedmiot, części, warunki udziału, kryteria, terminy, a w wynikach wykonawcy i kwoty.",
    {
      id: z.string().trim().regex(/^\d{1,8}-\d{4}$/, "np. 885445-2026").describe("Numer publikacji z ted_search, np. 885445-2026."),
    },
    async ({ id }) => {
      const url = `${NOTICE}/${id}/html`;
      try {
        const html = await cachedFetch(env.CACHE_KV, makeCacheKey("ted_get_notice", { id }), url, {}, NOTICE_TTL);
        return `Źródło: ${NOTICE}/-/detail/${id}\n\n${extractCompactHtml(html)}`;
      } catch (err) {
        const { status } = err as Partial<CacheError>;
        if (status === 404) throw new InputError(`TED: nie ma ogłoszenia ${id}.`);
        // The site takes only a few notices in a row from one address.
        if (status === 429) throw new InputError("TED: za dużo ogłoszeń w krótkim czasie (HTTP 429). Spróbuj ponownie za chwilę.");
        throw upstreamError("TED", err);
      }
    },
  );
}
