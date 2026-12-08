/**
 * GUGiK: address geocoding (UUG) and cadastral parcel lookup (ULDK), no key, limited per IP.
 * Docs: https://services.gugik.gov.pl/uug/ and https://uldk.gugik.gov.pl/
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import type { Env } from "../types.js";
import { InputError, readTool, upstreamError } from "./shared.js";

const UUG = "https://services.gugik.gov.pl/uug/";
const ULDK = "https://uldk.gugik.gov.pl/";
const TTL = 86_400;
const POINT = /^(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?)$/;
const PARCEL_FIELDS = ["id", "voivodeship", "county", "commune", "region", "parcel"];

type Place = Record<string, string | null>;

export function registerGugikTools(server: McpServer, env: Env): void {
  async function get(url: string): Promise<string> {
    try {
      return await cachedFetch(env.CACHE_KV, makeCacheKey("gugik", { url }), url, {}, TTL);
    } catch (err) {
      throw upstreamError("GUGiK", err);
    }
  }

  readTool(
    server,
    "gugik_geocode",
    "Zamienia polski adres na współrzędne (układ PUWG 1992) z kodami TERYT. Wynik prowadzi do działki przez gugik_get_parcel.",
    {
      query: z.string().trim().min(2).max(200).describe("Adres lub miejscowość, np. Kraków, Rynek Główny 1."),
      limit: z.number().int().min(1).max(15).default(5).describe("Maksymalna liczba dopasowań."),
    },
    async ({ query, limit }) => {
      const body = await get(`${UUG}?${new URLSearchParams({ request: "GetAddress", address: query })}`);
      let data: { results?: Record<string, Place> | null };
      try {
        data = JSON.parse(body);
      } catch {
        // The service answers plain text, with status 200, when it cannot read the address.
        throw new InputError(`GUGiK: nie rozpoznano adresu. Podaj go jako „miejscowość, ulica numer”. Odpowiedź usługi: ${body.slice(0, 200)}`);
      }
      return {
        items: Object.values(data.results ?? {}).slice(0, limit).map((p) => ({
          get_record: `gugik:${p.x},${p.y}`,
          city: p.city,
          street: p.street,
          number: p.number,
          postal_code: p.code,
          teryt: p.teryt,
          area: p.jednostka?.replace(/[{}]/g, ""),
          x: Number(p.x),
          y: Number(p.y),
          accuracy: Number(p.accuracy),
        })),
      };
    },
  );

  readTool(
    server,
    "gugik_get_parcel",
    "Działka ewidencyjna po identyfikatorze albo po punkcie „x,y” (PUWG 1992): województwo, powiat, gmina, obręb i numer.",
    {
      id: z.string().trim().min(3).max(80).describe("Identyfikator działki, np. 126105_9.0001.1, albo punkt x,y z gugik_geocode."),
    },
    async ({ id }) => {
      const point = POINT.exec(id);
      const params = new URLSearchParams(
        point ? { request: "GetParcelByXY", xy: `${point[1]},${point[2]}` } : { request: "GetParcelById", id },
      );
      params.set("result", PARCEL_FIELDS.join(","));
      // Plain text: "0" and the row on success, "-1 reason" otherwise.
      const [status, row] = (await get(`${ULDK}?${params}`)).split("\n");
      if (status.trim() !== "0" || !row) throw new InputError(`GUGiK: brak działki dla „${id}” (${status.trim()}).`);
      const values = row.trim().split("|");
      return Object.fromEntries(PARCEL_FIELDS.map((field, i) => [field, values[i]]));
    },
  );
}
