/**
 * National Health Fund: treatment waiting lists and contracts, no key.
 * Docs: https://api.nfz.gov.pl/app-itl-api/ and https://api.nfz.gov.pl/app-umw-api/
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import type { Env } from "../types.js";
import { InputError, readTool, upstreamError } from "./shared.js";

const API = "https://api.nfz.gov.pl";
const QUEUES = `${API}/app-itl-api/queues`;
const AGREEMENTS = `${API}/app-umw-api/agreements`;
const TTL = 3600;

type Entry = { id: string; attributes: Record<string, unknown> };

export function registerNfzTools(server: McpServer, env: Env): void {
  async function get<T>(url: string, version: string): Promise<T> {
    const full = `${url}${url.includes("?") ? "&" : "?"}format=json&api-version=${version}`;
    try {
      return JSON.parse(await cachedFetch(env.CACHE_KV, makeCacheKey("nfz", { full }), full, {}, TTL)) as T;
    } catch (err) {
      throw upstreamError("NFZ", err);
    }
  }

  readTool(
    server,
    "nfz_search",
    "Wyszukuje w danych NFZ kolejki do świadczeń (liczba oczekujących, średni czas oczekiwania w dniach) albo umowy ze świadczeniodawcami (kwoty).",
    {
      typ: z.enum(["kolejki", "umowy"]).default("kolejki").describe("Co przeszukać."),
      query: z.string().trim().max(200).optional().describe(
        "Kolejki: fragment nazwy świadczenia, np. ENDOKRYNOLOG. Umowy: fragment nazwy świadczeniodawcy.",
      ),
      wojewodztwo: z.string().regex(/^(0[1-9]|1[0-6])$/, "dwucyfrowy kod NFZ 01–16").optional().describe(
        "Kod oddziału NFZ: 01 dolnośląskie, 02 kujawsko-pomorskie, 03 lubelskie, 04 lubuskie, 05 łódzkie, 06 małopolskie, 07 mazowieckie, 08 opolskie, 09 podkarpackie, 10 podlaskie, 11 pomorskie, 12 śląskie, 13 świętokrzyskie, 14 warmińsko-mazurskie, 15 wielkopolskie, 16 zachodniopomorskie. Dla umów wymagany.",
      ),
      miejscowosc: z.string().trim().max(100).optional().describe("Miejscowość."),
      pilny: z.boolean().default(false).describe("Kolejki: przypadek pilny zamiast stabilnego (domyślnie stabilny)."),
      rok: z.number().int().min(2017).max(2100).optional().describe("Umowy: rok, domyślnie bieżący."),
      nip: z.string().regex(/^\d{10}$/, "10 cyfr").optional().describe("Umowy: NIP świadczeniodawcy."),
      strona: z.number().int().min(1).default(1).describe("Numer strony."),
      limit: z.number().int().min(1).max(25).default(10).describe("Liczba wyników na stronie."),
    },
    async ({ typ, query, wojewodztwo, miejscowosc, pilny, rok, nip, strona, limit }) => {
      const params = new URLSearchParams({ page: String(strona), limit: String(limit) });
      const set = (key: string, value: string | undefined) => value && params.set(key, value);
      if (typ === "umowy") {
        if (!wojewodztwo) throw new InputError("NFZ: dla umów podaj wojewodztwo (kod 01–16).");
        params.set("year", String(rok ?? new Date().getFullYear()));
        params.set("branch", wojewodztwo);
        set("providerName", query);
        set("place", miejscowosc);
        set("nip", nip);
        const data = await get<{ meta: { count: number }; data: { agreements: Entry[] } }>(`${AGREEMENTS}?${params}`, "1.2");
        return {
          total: data.meta.count,
          items: data.data.agreements.map(({ id, attributes: a }) => ({
            get_record: `nfz:umowa/${id}`,
            provider: a["provider-name"],
            place: a["provider-place"],
            nip: a["provider-nip"],
            service: a["service-name"],
            amount_pln: a.amount,
            code: a.code,
            year: a.year,
          })),
        };
      }
      params.set("case", pilny ? "2" : "1");
      set("benefit", query);
      set("province", wojewodztwo);
      set("locality", miejscowosc);
      const data = await get<{ meta: { count: number }; data: Entry[] }>(`${QUEUES}?${params}`, "1.3");
      return {
        total: data.meta.count,
        items: data.data.map(({ id, attributes: a }) => {
          const stats = (a.statistics as { "provider-data"?: Record<string, unknown> } | null)?.["provider-data"];
          return {
            get_record: `nfz:kolejka/${id}`,
            benefit: a.benefit,
            provider: a.provider,
            place: a.place,
            address: a.address,
            locality: a.locality,
            phone: a.phone,
            waiting: stats?.awaiting,
            average_days: stats?.["average-period"],
            as_of: stats?.update,
            first_date: a.dates ?? undefined,
          };
        }),
      };
    },
  );

  readTool(
    server,
    "nfz_get_record",
    "Szczegóły kolejki (kolejka/{id}) albo umowy z planem finansowym (umowa/{id}) z nfz_search.",
    {
      id: z.string().regex(/^(kolejka|umowa)\/[0-9a-f-]{36}$/i, "kolejka/{uuid} albo umowa/{uuid}")
        .describe("Identyfikator z nfz_search."),
    },
    async ({ id }) => {
      const [kind, uuid] = id.split("/");
      return kind === "umowa"
        ? (await get<{ data: unknown }>(`${AGREEMENTS}/${uuid}`, "1.2")).data
        : (await get<{ data: Entry }>(`${QUEUES}/${uuid}`, "1.3")).data.attributes;
    },
  );
}
