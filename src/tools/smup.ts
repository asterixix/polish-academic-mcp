/**
 * SMUP (GUS, System Monitorowania Usług Publicznych): wskaźniki usług publicznych dla każdej gminy, powiatu
 * i województwa, bez klucza. Jednostkę wskazuje wewnętrzny numer SMUP ze spisu jednostek (src/jst-index.ts).
 * Portal: https://smup.gov.pl
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { type CacheError, cachedFetch, makeCacheKey } from "../cache.js";
import type { Env } from "../types.js";
import { chooseUnit } from "./jst-units.js";
import { InputError, readTool, upstreamError } from "./shared.js";

const API = "https://smup.gov.pl/api/v1";
const TTL = 86_400;

type Indicator = { id_zmiennej: number; nazwa_zmiennej: string; nazwa_obszaru: string; nazwa_uslugi: string; nazwa_wymiaru: string };
type Values = { dimentions?: { name: string; values?: { name: string; value: number | null; met_jednostka?: string }[] }[] }[];

export function registerSmupTools(server: McpServer, env: Env): void {
  readTool(
    server,
    "smup_search",
    "Wskaźniki usług publicznych GUS (SMUP) po fragmencie nazwy, np. przedszkola, odpady, wodociągi, biblioteki. Wartość dla gminy, powiatu lub województwa poda smup_get.",
    {
      query: z.string().trim().min(3).max(100).describe("Fragment nazwy wskaźnika lub usługi, np. „przedszkol” albo „odpady”."),
      limit: z.number().int().min(1).max(50).default(20).describe("Najwięcej wskaźników."),
    },
    async ({ query, limit }) => {
      const url = `${API}/Data/GetWyszukajWskazniki/${encodeURIComponent(query.replaceAll("/", " "))}/true/pl`;
      let indicators: Indicator[];
      try {
        indicators = JSON.parse(await cachedFetch(env.CACHE_KV, makeCacheKey("smup_search", { url }), url, {}, TTL)) as Indicator[];
      } catch (err) {
        // SMUP answers 404 when no indicator matches the phrase.
        if ((err as Partial<CacheError>).status !== 404) throw upstreamError("SMUP", err);
        indicators = [];
      }
      return {
        total: indicators.length,
        items: indicators.slice(0, limit).map((d) => ({
          id: d.id_zmiennej,
          nazwa: d.nazwa_zmiennej,
          obszar: d.nazwa_obszaru,
          usluga: d.nazwa_uslugi,
          wymiar: d.nazwa_wymiaru,
          get_record: `smup:${d.id_zmiennej}`,
        })),
        uwaga: "Wartość wskaźnika: smup_get z id i jednostka (w get_record params.jednostka).",
      };
    },
  );

  readTool(
    server,
    "smup_get",
    "Wartość wskaźnika SMUP dla gminy, powiatu lub województwa w danym roku, z podziałem na wymiary. Bez roku bierze najnowszy dostępny z ostatnich trzech lat.",
    {
      id: z.coerce.number().int().min(1).max(1_000_000).describe("Identyfikator wskaźnika z smup_search, np. 201."),
      jednostka: z.string().trim().min(2).max(100).describe("Gmina, powiat lub województwo: nazwa albo kod TERYT."),
      rok: z.number().int().min(2015).max(2100).optional().describe("Rok danych; domyślnie najnowszy dostępny."),
    },
    async ({ id, jednostka, rok }) => {
      const [teryt, name, , , , , , smupId] = chooseUnit(jednostka, "SMUP");
      if (!smupId) throw new InputError(`SMUP: brak jednostki ${teryt} ${name} w SMUP.`);
      const now = new Date().getUTCFullYear();
      const years = rok ? [rok] : [now - 1, now - 2, now - 3];
      for (const year of years) {
        const body = JSON.stringify({ id_teryt: String(smupId), id_daty: `${year}1231`, id_zmiennej: String(id) });
        let data: Values;
        try {
          const url = `${API}/IZ/PostIZDaneWskaznikNew`;
          const init = { method: "POST", headers: { "Content-Type": "application/json" }, body };
          data = JSON.parse(await cachedFetch(env.CACHE_KV, makeCacheKey("smup_get", { body }), url, init, TTL)) as Values;
        } catch (err) {
          // SMUP answers 404 with an empty body when the indicator or the year has no data.
          if ((err as Partial<CacheError>).status === 404) continue;
          throw upstreamError("SMUP", err);
        }
        const wymiary = (data[0]?.dimentions ?? []).map((d) => ({
          nazwa: d.name,
          wartosci: (d.values ?? []).map((v) => ({ nazwa: v.name, wartosc: v.value, jednostka: v.met_jednostka })),
        }));
        if (wymiary.some((w) => w.wartosci.some((v) => v.wartosc !== null))) {
          return { jednostka: `${teryt} ${name}`, wskaznik: id, rok: year, wymiary, zrodlo: "GUS, System Monitorowania Usług Publicznych (smup.gov.pl)" };
        }
      }
      throw new InputError(`SMUP: brak wartości wskaźnika ${id} dla ${teryt} ${name} w latach ${years.join(", ")}.`);
    },
  );
}
