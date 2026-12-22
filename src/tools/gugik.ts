/**
 * GUGiK: address geocoding (UUG), cadastral parcel lookup (ULDK) and the register of spatial data services
 * of local government (EZiUDP), no key, limited per IP.
 * Docs: https://services.gugik.gov.pl/uug/, https://uldk.gugik.gov.pl/ and https://integracja.gugik.gov.pl/eziudp/opis.html
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import type { Env } from "../types.js";
import { chooseUnit } from "./jst-units.js";
import { fold, InputError, POINT, readTool, upstreamError } from "./shared.js";

const UUG = "https://services.gugik.gov.pl/uug/";
const ULDK = "https://uldk.gugik.gov.pl/";
const EZIUDP = "https://integracja.gugik.gov.pl/eziudp/api.php";
const TTL = 86_400;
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

  readTool(
    server,
    "gugik_find_services",
    "Usługi mapowe (WMS, WFS, CSW) i zbiory danych przestrzennych gminy, powiatu lub województwa z ewidencji EZiUDP: plany miejscowe, studium, plan ogólny, ewidencja gruntów, adresy.",
    {
      jednostka: z.string().trim().min(2).max(100).describe("Gmina, powiat lub województwo: nazwa albo kod TERYT."),
      temat: z.string().trim().min(2).max(100).optional().describe("Fragment nazwy zbioru lub tematu, np. „plan miejscowy” albo „ewidencja gruntów”."),
    },
    async ({ jednostka, temat }) => {
      const [teryt, name, type] = chooseUnit(jednostka, "EZiUDP");
      const gmina = `${teryt.slice(0, 6)}_${teryt[6]}`;
      const powiat = teryt.slice(0, 4);
      // A city with powiat rights registers its services under both codes.
      const codes = type === "W" ? [teryt.slice(0, 2)] : type === "P" ? [powiat] : type === "MNP" ? [powiat, gmina] : [gmina];
      // The API matches a TERYT prefix, so a powiat also returns its gminy; keep the unit's own entries only.
      const data = JSON.parse(await get(`${EZIUDP}?${new URLSearchParams({ teryt: codes[0], format: "json" })}`)) as {
        data?: { teryt: string; zbior: string; organ?: string; obszar?: string; tematy?: string[]; data_dodania?: string; uslugi?: Record<string, string[]> }[];
      };
      const wanted = temat && fold(temat);
      const items = (data.data ?? [])
        .filter((d) => codes.includes(d.teryt) && (!wanted || fold(`${d.zbior} ${d.tematy?.join(" ") ?? ""}`).includes(wanted)))
        .map((d) => ({
          zbior: d.zbior,
          organ: d.organ,
          obszar: d.obszar,
          tematy: d.tematy,
          data_dodania: d.data_dodania,
          uslugi: Object.values(d.uslugi ?? {}).flat().map((s) => {
            const i = s.indexOf("=");
            return i > 0 ? { typ: s.slice(0, i), url: s.slice(i + 1) } : { url: s };
          }),
        }));
      return { jednostka: `${teryt} ${name}`, teryt_eziudp: codes.join(", "), items };
    },
  );
}
