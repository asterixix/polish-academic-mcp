/**
 * Ministry of Finance VAT taxpayer list ("biała lista"), no key.
 * Local server only: the 100 searches a day per IP would be shared by every hosted user.
 * Docs: https://www.gov.pl/web/kas/api-wykazu-podatnikow-vat
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import type { Env } from "../types.js";
import { InputError, readTool, upstreamError, isoDate } from "./shared.js";

const API = "https://wykazpodatnikowvat.mf.gov.pl/api";

const nip = z.string().max(20).describe("NIP, 10 cyfr; dopuszczalne spacje, myślniki i prefiks PL.");
const date = isoDate.optional()
  .describe("Dzień, na który sprawdzić stan (RRRR-MM-DD); domyślnie dziś.");

function digits(value: string, length: number, label: string): string {
  const out = value.replace(/^\s*PL/i, "").replace(/[\s-]/g, "");
  if (out.length !== length || /\D/.test(out)) throw new InputError(`${label} musi mieć ${length} cyfr.`);
  return out;
}

export function registerVatTools(server: McpServer, env: Env): void {
  async function get(path: string, day: string | undefined) {
    const on = day ?? new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(new Date());
    const url = `${API}/${path}?date=${on}`;
    try {
      const text = await cachedFetch(env.CACHE_KV, makeCacheKey("vat", { path, on }), url, {}, 3600);
      // PESEL numbers of individuals are never passed on.
      const { result } = JSON.parse(text, (key, value) => (key === "pesel" ? undefined : value)) as {
        result: Record<string, unknown>;
      };
      return { source_url: url, date: on, ...result };
    } catch (err) {
      throw upstreamError("Wykaz VAT", err);
    }
  }

  readTool(
    server,
    "vat_get_entity",
    "Status VAT, nazwa, adresy i rachunki bankowe podatnika z wykazu Ministerstwa Finansów. Limit: 100 wyszukiwań dziennie z adresu IP. Dane jednoosobowych firm to dane osobowe.",
    { id: nip, date },
    async ({ id, date: day }) => get(`search/nip/${digits(id, 10, "NIP")}`, day),
  );

  readTool(
    server,
    "vat_check_account",
    "Sprawdza, czy rachunek bankowy należy do podatnika o podanym NIP (odpowiedź TAK lub NIE oraz requestId jako potwierdzenie). Limit: 5000 sprawdzeń dziennie z adresu IP.",
    {
      id: nip,
      account: z.string().max(40).describe("Numer rachunku, 26 cyfr; dopuszczalne spacje i prefiks PL."),
      date,
    },
    async ({ id, account, date: day }) =>
      get(`check/nip/${digits(id, 10, "NIP")}/bank-account/${digits(account, 26, "Numer rachunku")}`, day),
  );
}
