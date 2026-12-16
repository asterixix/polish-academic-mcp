/**
 * Voivodeship official journals and the journal of the National Atomic Energy Agency,
 * each on its own host with the same ELI API, no key.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import type { Env } from "../types.js";
import { InputError, readTool, upstreamError } from "./shared.js";

const TTL = 86_400;

const HOSTS: Record<string, string> = {
  POL_WOJ_DS: "edzienniki.duw.pl",
  POL_WOJ_KP: "edzienniki.bydgoszcz.uw.gov.pl",
  POL_WOJ_LB: "edziennik.lublin.uw.gov.pl",
  POL_WOJ_LS: "dzienniki.luw.pl",
  POL_WOJ_LD: "dziennik.lodzkie.eu",
  POL_WOJ_MP: "edziennik.malopolska.uw.gov.pl",
  POL_WOJ_MZ: "edziennik.mazowieckie.pl",
  POL_WOJ_OP: "duwo.opole.uw.gov.pl",
  POL_WOJ_PK: "edziennik.rzeszow.uw.gov.pl",
  POL_WOJ_PL: "edziennik.bialystok.uw.gov.pl",
  POL_WOJ_PM: "edziennik.gdansk.uw.gov.pl",
  POL_WOJ_SL: "dzienniki.slask.eu",
  POL_WOJ_SK: "edziennik.kielce.uw.gov.pl",
  POL_WOJ_WM: "edzienniki.olsztyn.uw.gov.pl",
  POL_WOJ_WP: "edziennik.poznan.uw.gov.pl",
  POL_WOJ_ZP: "e-dziennik.szczecin.uw.gov.pl",
  DU_PAA: "edziennik.paa.gov.pl",
};

const CODES = ["DS", "KP", "LB", "LS", "LD", "MP", "MZ", "OP", "PK", "PL", "PM", "SL", "SK", "WM", "WP", "ZP", "PAA"] as const;

const NAMES = {
  dolnośląskie: "DS", "kujawsko-pomorskie": "KP", lubelskie: "LB", lubuskie: "LS", łódzkie: "LD", małopolskie: "MP",
  mazowieckie: "MZ", opolskie: "OP", podkarpackie: "PK", podlaskie: "PL", pomorskie: "PM", śląskie: "SL",
  świętokrzyskie: "SK", "warmińsko-mazurskie": "WM", wielkopolskie: "WP", zachodniopomorskie: "ZP",
} as const;

/** Some hosts (kujawsko-pomorskie, podlaskie) answer with capitalised keys. */
function lowerKeys(record: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key[0].toLowerCase() + key.slice(1), value]));
}

export function registerDziennikiTools(server: McpServer, env: Env): void {
  async function get(url: string): Promise<string> {
    try {
      return await cachedFetch(env.CACHE_KV, makeCacheKey("dzienniki", { url }), url, { headers: { Accept: "application/json" } }, TTL);
    } catch (err) {
      // The Małopolska server sends its certificate without the intermediate one (checked 2026-12-07).
      // A Worker reports it as 526.
      if (url.includes(HOSTS.POL_WOJ_MP) && [0, 526].includes((err as { status?: number }).status ?? -1)) {
        throw new InputError(
          "Dziennik urzędowy: brak połączenia z serwerem małopolskim. Wysyła on niepełny łańcuch certyfikatów; w lokalnym serwerze na nowszym Node pomaga zmienna NODE_USE_SYSTEM_CA=1.",
        );
      }
      throw upstreamError("Dziennik urzędowy", err);
    }
  }

  readTool(
    server,
    "dzienniki_search",
    "Wyszukuje akty prawa miejscowego po tytule w dzienniku urzędowym jednego województwa (uchwały, zarządzenia, rozporządzenia) albo w Dzienniku Urzędowym PAA.",
    {
      query: z.string().trim().min(2).max(200).describe(
        "Dosłowny fragment tytułu: jedno słowo lub rdzeń, bo odmiana ma znaczenie, np. Iwonicz, uzdrowiskow.",
      ),
      wojewodztwo: z
        .enum([...CODES, ...(Object.keys(NAMES) as (keyof typeof NAMES)[])])
        .describe(
          "Kod albo nazwa województwa: DS dolnośląskie, KP kujawsko-pomorskie, LB lubelskie, LS lubuskie, LD łódzkie, MP małopolskie, MZ mazowieckie, OP opolskie, PK podkarpackie, PL podlaskie, PM pomorskie, SL śląskie, SK świętokrzyskie, WM warmińsko-mazurskie, WP wielkopolskie, ZP zachodniopomorskie, PAA Państwowa Agencja Atomistyki.",
        ),
      year: z.number().int().min(1990).max(2100).optional().describe("Rok dziennika."),
      limit: z.number().int().min(1).max(50).default(10).describe("Maksymalna liczba aktów."),
      offset: z.number().int().min(0).default(0).describe("Liczba aktów do pominięcia."),
    },
    async ({ query, wojewodztwo, year, limit, offset }) => {
      const code = wojewodztwo in NAMES ? NAMES[wojewodztwo as keyof typeof NAMES] : wojewodztwo;
      const publisher = code === "PAA" ? "DU_PAA" : `POL_WOJ_${code}`;
      const params = new URLSearchParams({ title: query, limit: String(limit), offset: String(offset) });
      if (year) params.set("year", String(year));
      const data = lowerKeys(JSON.parse(await get(`https://${HOSTS[publisher]}/api/eli/search?${params}`)) as object);
      const items = ((data.items ?? []) as object[]).map((item) => {
        const { eli, title, type, status, displayAddress, promulgation, announcementDate } = lowerKeys(item);
        return { get_record: `dzienniki:${eli as string}`, title, type, status, displayAddress, promulgation, announcementDate };
      });
      const hint = items.length === 0 && /\s/.test(query)
        ? "Tytuł jest dopasowywany dosłownie: spróbuj jednego słowa lub rdzenia bez końcówki."
        : undefined;
      return { total: data.totalCount, offset, items, hint };
    },
  );

  readTool(
    server,
    "dzienniki_get_act",
    "Metadane aktu z dziennika urzędowego po identyfikatorze ELI (np. POL_WOJ_MP/2026/7193) oraz adres PDF z treścią.",
    {
      eli: z
        .string()
        .regex(/^(?:POL_WOJ_[A-Z]{2}|DU_PAA)\/\d{4}\/\d{1,6}$/, "np. POL_WOJ_MP/2026/7193")
        .describe("Identyfikator ELI z dzienniki_search."),
    },
    async ({ eli }) => {
      const host = HOSTS[eli.split("/")[0]];
      if (!host) throw new InputError(`Dziennik urzędowy: nieznany kod w ${eli}.`);
      const text = await get(`https://${host}/api/eli/acts/${eli}`);
      // A missing act is answered with 204 and no body.
      if (!text.trim()) throw new InputError(`Dziennik urzędowy: nie ma aktu ${eli}.`);
      const act = Object.fromEntries(
        Object.entries(lowerKeys(JSON.parse(text) as object)).filter(
          // Unset dates come as 0001-01-01; inForce stays 0 even for acts in force.
          ([key, value]) => value !== null && value !== "" && key !== "inForce" && !String(value).startsWith("0001-01-01"),
        ),
      );
      return { eli, ...act, pdf_url: act.textPDF ? `https://${host}/api/eli/acts/${eli}/text.pdf` : undefined };
    },
  );
}
