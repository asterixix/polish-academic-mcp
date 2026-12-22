/**
 * SUDOP (UOKiK): public aid granted to businesses, no key, 15 requests a minute.
 * A search answers 303 with a queue ticket; the ticket answers 200 while it waits and 303 once the result is ready.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { makeCacheKey, readBodyCapped, readTextCapped } from "../cache.js";
import type { Env } from "../types.js";
import { InputError, readTool, isoDate } from "./shared.js";

const ORIGIN = "https://api-sudop.uokik.gov.pl";
const SEARCH = `${ORIGIN}/sudop-api/api/przypadki-pomocy`;
const TTL = 3600;
const TICKET_TTL = 1800;
const WAIT_MS = 30_000;
const POLL_MS = 5000;

type Result = { "liczba-wynikow": number; wyniki: Record<string, unknown>[] };

const failed = async (response: Response) =>
  new InputError(`SUDOP: HTTP ${response.status} ${(await readBodyCapped(response, 500)).buf.toString("utf8")}`.trim());

export function registerSudopTools(server: McpServer, env: Env): void {
  /** A repeated question goes on waiting for the ticket it already has instead of joining the end of the queue. */
  async function fetchResult(url: string): Promise<string> {
    const key = makeCacheKey("sudop", { url });
    const cached = await env.CACHE_KV.get(key);
    if (cached !== null) return cached;
    const ticketKey = makeCacheKey("sudop_ticket", { url });
    const deadline = Date.now() + WAIT_MS;
    let target = (await env.CACHE_KV.get(ticketKey)) ?? url;
    for (let redirects = 0; ; ) {
      const response = await fetch(target, { redirect: "manual", signal: AbortSignal.timeout(WAIT_MS) });
      const location = response.headers.get("location");
      const next = response.status === 303 && location ? new URL(location, ORIGIN) : null;
      const waiting = target.includes("/kolejka/");
      if (next?.origin === ORIGIN && redirects++ < 3) {
        await response.body?.cancel();
        target = next.href;
        if (!waiting) await env.CACHE_KV.put(ticketKey, target, { expirationTtl: TICKET_TTL });
        continue;
      }
      if (!response.ok) {
        // An expired ticket must not block the next attempt.
        await env.CACHE_KV.put(ticketKey, url, { expirationTtl: TICKET_TTL });
        throw await failed(response);
      }
      if (!waiting) {
        const text = await readTextCapped(response, target);
        env.CACHE_KV.put(key, text, { expirationTtl: TTL }).catch(() => {});
        return text;
      }
      if (Date.now() + POLL_MS > deadline) {
        throw new InputError(
          "SUDOP: rejestr UOKiK jeszcze przygotowuje odpowiedź. Ponów to samo zapytanie za minutę; wróci ono do tego samego miejsca w kolejce.",
        );
      }
      await response.body?.cancel();
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
  }

  readTool(
    server,
    "sudop_search",
    "Przypadki pomocy publicznej i de minimis udzielonej przedsiębiorcom (rejestr SUDOP UOKiK): kto, komu, ile i na jakiej podstawie. Rejestr kolejkuje zapytania: gdy wynik nie jest gotowy w 30 s, ponów to samo zapytanie za minutę.",
    {
      query: z.string().regex(/^\d{10}$/, "NIP beneficjenta, 10 cyfr").optional()
        .describe("NIP beneficjenta. Rejestr nie wyszukuje po nazwie firmy."),
      date_from: isoDate.optional().describe("Dzień udzielenia pomocy od (RRRR-MM-DD)."),
      date_to: isoDate.optional().describe("Dzień udzielenia pomocy do (RRRR-MM-DD)."),
      gmina: z.string().regex(/^\d{7}$/, "7-cyfrowy kod TERYT").optional().describe("Kod TERYT gminy, w której beneficjent ma siedzibę."),
      strona: z.number().int().min(1).default(1).describe("Strona wyników rejestru."),
      offset: z.number().int().min(0).default(0).describe("Liczba przypadków do pominięcia na stronie."),
      limit: z.number().int().min(1).max(100).default(20).describe("Liczba przypadków."),
    },
    async ({ query, date_from, date_to, gmina, strona, offset, limit }) => {
      if (!query && !gmina) throw new InputError("SUDOP: podaj NIP beneficjenta (query) albo kod gminy (gmina).");
      const params = new URLSearchParams({ strona: String(strona) });
      if (query) params.set("nip-beneficjenta", query);
      if (date_from) params.set("dzien-udzielenia-pomocy-od", date_from);
      if (date_to) params.set("dzien-udzielenia-pomocy-do", date_to);
      if (gmina) params.set("gmina-siedziby-kod", gmina);
      const data = JSON.parse(await fetchResult(`${SEARCH}?${params}`)) as Result;
      const items = data.wyniki.slice(offset, offset + limit).map((w) => ({
        date: w["dzien-udzielenia-pomocy"],
        beneficiary: w["nazwa-beneficjenta"],
        nip: w["nip-beneficjenta"],
        grantor: w["nazwa-udzielajacego-pomocy"],
        value_pln: w["wartosc-brutto-pln"],
        value_eur: w["wartosc-brutto-eur"],
        purpose: w["przeznaczenie-pomocy-nazwa"],
        form: w["forma-pomocy-nazwa"],
        programme: w["srodek-pomocowy-nazwa"] ?? undefined,
        legal_basis: w["podstawa-prawna-2a-nazwa"],
        sector: w["sektor-dzialalnosci-nazwa"],
        commune: w["gmina-siedziby-nazwa"],
        size: w["wielkosc-beneficjenta-nazwa"],
      }));
      return { total: data["liczba-wynikow"], on_page: data.wyniki.length, items };
    },
  );
}
