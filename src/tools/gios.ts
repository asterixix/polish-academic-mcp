/**
 * GIOŚ air quality API (JSON-LD with Polish keys), no key.
 * Docs: https://powietrze.gios.gov.pl/pjp/content/api
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import type { Env } from "../types.js";
import { fold, InputError, readTool, upstreamError } from "./shared.js";

const API = "https://api.gios.gov.pl/pjp-api/v1/rest";
// Plain application/json is rejected with HTTP 406.
const HEADERS = { Accept: "application/ld+json" };
const STATIONS_TTL = 86_400;
const READINGS_TTL = 600;

type Row = Record<string, string | number | null>;

export function registerGiosTools(server: McpServer, env: Env): void {
  async function get(path: string, ttl: number): Promise<Record<string, unknown>> {
    try {
      const text = await cachedFetch(env.CACHE_KV, makeCacheKey("gios", { path }), `${API}/${path}`, { headers: HEADERS }, ttl);
      return JSON.parse(text) as Record<string, unknown>;
    } catch (err) {
      throw upstreamError("GIOŚ", err);
    }
  }
  // Lists sit under a Polish title that differs per endpoint.
  const list = async (path: string, ttl: number) => (Object.values(await get(path, ttl)).find(Array.isArray) ?? []) as Row[];

  readTool(
    server,
    "gios_search_stations",
    "Wyszukuje stacje pomiaru jakości powietrza GIOŚ po miejscowości, gminie, powiecie, województwie lub ulicy. Zwraca identyfikatory dla gios_get_air_quality.",
    {
      query: z.string().max(200).default("").describe("Miejscowość lub jej część, np. Kraków. Puste zwraca wszystkie stacje."),
      limit: z.number().int().min(1).max(50).default(10).describe("Ile stacji zwrócić (najwyżej 50)."),
      offset: z.number().int().min(0).default(0).describe("Liczba stacji do pominięcia."),
    },
    async ({ query, limit, offset }) => {
      const wanted = fold(query.trim());
      const words = wanted.split(/\s+/);
      const matches = (await list("station/findAll?size=500", STATIONS_TTL))
        .filter((s) => {
          const text = fold(
            [s["Nazwa stacji"], s["Nazwa miasta"], s["Gmina"], s["Powiat"], s["Województwo"], s["Ulica"]].join(" "),
          );
          return words.every((w) => text.includes(w));
        })
        // Stations in the town itself come before the county of the same name.
        .sort((a, b) => Number(fold(String(b["Nazwa miasta"])) === wanted) - Number(fold(String(a["Nazwa miasta"])) === wanted));
      const items = matches.slice(offset, offset + limit).map((s) => ({
        get_record: `gios:${s["Identyfikator stacji"]}`,
        name: s["Nazwa stacji"],
        city: s["Nazwa miasta"],
        commune: s["Gmina"],
        voivodeship: s["Województwo"],
        street: s["Ulica"],
        lat: Number(s["WGS84 φ N"]),
        lon: Number(s["WGS84 λ E"]),
      }));
      return {
        source: "GIOŚ",
        total: matches.length,
        next_offset: offset + items.length < matches.length ? offset + items.length : null,
        items,
      };
    },
  );

  readTool(
    server,
    "gios_get_air_quality",
    "Aktualny indeks jakości powietrza i godzinowe pomiary (µg/m³, czas lokalny, do 3 dób wstecz) dla stacji GIOŚ.",
    {
      id: z.number().int().positive().describe("Identyfikator stacji z gios_search_stations."),
      hours: z.number().int().min(1).max(72).default(6).describe("Liczba ostatnich pomiarów godzinowych na stanowisko."),
    },
    async ({ id, hours }) => {
      const [sensors, index] = await Promise.all([
        list(`station/sensors/${id}?size=100`, STATIONS_TTL),
        get(`aqindex/getIndex/${id}`, READINGS_TTL),
      ]);
      if (sensors.length === 0) throw new InputError(`GIOŚ: brak stanowisk dla stacji ${id}. Sprawdź identyfikator w gios_search_stations.`);
      const readings = await Promise.allSettled(
        sensors.map((s) => list(`data/getData/${s["Identyfikator stanowiska"]}?size=${hours}`, READINGS_TTL)),
      );
      const aq = (index.AqIndex ?? {}) as Row;
      return {
        source: "GIOŚ",
        station_id: id,
        index: {
          category: aq["Nazwa kategorii indeksu"],
          value: aq["Wartość indeksu"],
          calculated_at: aq["Data wykonania obliczeń indeksu"],
          // The API spells it "wskażnika".
          by_pollutant: Object.fromEntries(
            Object.entries(aq).flatMap(([key, value]) => {
              const match = /^Nazwa kategorii indeksu dla wsk\S+ (\S+)$/.exec(key);
              return match && value ? [[match[1], value]] : [];
            }),
          ),
        },
        sensors: sensors.map((s, i) => {
          const result = readings[i];
          return {
            pollutant: s["Wskaźnik - wzór"],
            name: s["Wskaźnik"],
            ...(result.status === "fulfilled"
              ? { readings: result.value.map((r) => ({ time: r["Data"], value: r["Wartość"] })) }
              : { error: "brak danych godzinowych (np. stanowisko manualne)" }),
          };
        }),
      };
    },
  );
}
