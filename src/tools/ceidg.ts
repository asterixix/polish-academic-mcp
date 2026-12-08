/**
 * CEIDG, Hurtownia danych API v3: sole proprietors. Needs a token from dane.biznes.gov.pl.
 * Limits: 50 requests in 3 minutes (then 180 s of silence) and 1000 an hour.
 * Local only: the token is personal and records hold personal data.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import type { Env } from "../types.js";
import { InputError, readTool, upstreamError, isoDate } from "./shared.js";

const API = "https://dane.biznes.gov.pl/api/ceidg/v3";
const TTL = 3600;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// "DZIALANOSCI" is spelled this way by the API itself.
const STATUS = z.enum([
  "AKTYWNY",
  "WYKRESLONY",
  "ZAWIESZONY",
  "OCZEKUJE_NA_ROZPOCZECIE_DZIALANOSCI",
  "WYLACZNIE_W_FORMIE_SPOLKI",
]);

type List = { firmy?: { id: string; link?: string }[]; count?: number; links?: { next?: string; self?: string } };

const asNip = (value: string) => {
  const digits = value.replace(/^PL/i, "").replace(/[\s-]/g, "");
  return /^\d{10}$/.test(digits) ? digits : null;
};

export function registerCeidgTools(server: McpServer, env: Env): void {
  /** An empty string means the register found nothing (HTTP 204). */
  async function get(path: string): Promise<string> {
    const token = env.CEIDG_TOKEN?.trim();
    if (!token) throw new InputError("CEIDG wymaga tokenu. Ustaw CEIDG_TOKEN (Hurtownia danych: https://dane.biznes.gov.pl).");
    try {
      return await cachedFetch(
        env.CACHE_KV,
        makeCacheKey("ceidg", { path }),
        `${API}/${path}`,
        { headers: { Accept: "application/json", Authorization: `Bearer ${token}` } },
        TTL,
        (host) => host === "dane.biznes.gov.pl",
      );
    } catch (err) {
      throw upstreamError("CEIDG", err);
    }
  }

  readTool(
    server,
    "ceidg_search",
    "Wyszukuje jednoosobowe działalności gospodarcze w CEIDG po nazwie, NIP, nazwisku, miejscowości lub kodzie PKD. Wymaga CEIDG_TOKEN; limit 50 zapytań na 3 minuty. Spółki są w KRS, nie tutaj.",
    {
      query: z.string().trim().min(2).max(200).optional().describe("Nazwa firmy albo 10-cyfrowy NIP."),
      nazwisko: z.string().trim().min(2).max(100).optional().describe("Nazwisko przedsiębiorcy."),
      miasto: z.string().trim().min(2).max(100).optional().describe("Miejscowość działalności."),
      wojewodztwo: z.string().trim().min(2).max(40).optional().describe("Nazwa województwa, np. mazowieckie."),
      pkd: z.string().regex(/^\d{4}[A-Z]$/, "kod PKD bez kropek, np. 6201Z").optional().describe("Kod PKD działalności, np. 6201Z."),
      status: STATUS.optional().describe("Stan działalności w rejestrze."),
      date_from: isoDate.optional().describe("Rozpoczęcie działalności od (RRRR-MM-DD)."),
      date_to: isoDate.optional().describe("Rozpoczęcie działalności do (RRRR-MM-DD)."),
      strona: z.number().int().min(0).optional().describe("Numer strony; następny podaje pole next_strona."),
      limit: z.number().int().min(1).max(25).default(10).describe("Liczba wyników."),
    },
    async ({ query, nazwisko, miasto, wojewodztwo, pkd, status, date_from, date_to, strona, limit }) => {
      if (!query && !nazwisko && !miasto && !wojewodztwo && !pkd) {
        throw new InputError("CEIDG: podaj nazwę lub NIP (query), nazwisko, miasto, województwo albo kod PKD.");
      }
      const nip = query ? asNip(query) : null;
      const params = new URLSearchParams({ limit: String(limit) });
      const filters = {
        nip,
        nazwa: nip ? undefined : query,
        nazwisko,
        miasto,
        wojewodztwo,
        pkd,
        status,
        dataod: date_from,
        datado: date_to,
        page: strona === undefined ? undefined : String(strona),
      };
      for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
      const text = await get(`firmy?${params}`);
      const data = (text ? JSON.parse(text) : {}) as List;
      const next = data.links?.next;
      return {
        total: data.count ?? 0,
        next_strona: next && next !== data.links?.self ? new URL(next, API).searchParams.get("page") : undefined,
        items: (data.firmy ?? []).map(({ link: _link, ...firm }) => ({ get_record: `ceidg:${firm.id}`, ...firm })),
      };
    },
  );

  readTool(
    server,
    "ceidg_get_company",
    "Pełny wpis CEIDG: adresy, kody PKD, status, daty, zakazy i upadłość. Wymaga CEIDG_TOKEN.",
    { id: z.string().max(60).describe("Identyfikator wpisu z ceidg_search albo 10-cyfrowy NIP.") },
    async ({ id }) => {
      const nip = asNip(id.trim());
      if (!nip && !UUID.test(id.trim())) throw new InputError("CEIDG: podaj NIP albo identyfikator wpisu z ceidg_search.");
      const text = await get(nip ? `firma?nip=${nip}` : `firma/${id.trim()}`);
      if (!text) throw new InputError("CEIDG: brak takiego wpisu.");
      return text;
    },
  );
}
