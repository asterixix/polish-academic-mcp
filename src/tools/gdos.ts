/**
 * Forms of nature protection from GDOŚ (Central Register), WFS service without geometry, no key.
 * Docs: https://www.gov.pl/web/gdos/dostep-do-danych-geoprzestrzennych
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import type { Env } from "../types.js";
import { InputError, readTool, upstreamError } from "./shared.js";

const WFS = "https://sdi.gdos.gov.pl/wfs";
const TTL = 86_400;
const NAME = "nazwa,kodinspire";
const MONUMENT = "nazwa,kodinspire,typ,obiekt,gatunek,data_utwor,link";

const LAYERS = {
  parki_narodowe: ["ParkiNarodowe", NAME],
  rezerwaty: ["Rezerwaty", NAME],
  parki_krajobrazowe: ["ParkiKrajobrazowe", NAME],
  obszary_chronionego_krajobrazu: ["ObszaryChronionegoKrajobrazu", NAME],
  natura2000_siedliskowe: ["SpecjalneObszaryOchrony", NAME],
  natura2000_ptasie: ["ObszarySpecjalnejOchrony", NAME],
  pomniki_przyrody: ["PomnikiPrzyrodyPunktowe", MONUMENT],
  pomniki_powierzchniowe: ["PomnikiPrzyrodyPowierzchniowe", MONUMENT],
  uzytki_ekologiczne: ["UzytkiEkologiczne", NAME],
  stanowiska_dokumentacyjne: ["StanowiskaDokumentacyjne", NAME],
  zespoly_przyrodniczo_krajobrazowe: ["ZespolyPrzyrodniczoKrajobrazowe", NAME],
} as const;
type Kind = keyof typeof LAYERS;
const KINDS = Object.keys(LAYERS) as [Kind, ...Kind[]];

type Feature = { id: string; properties: Record<string, string | null> };

export function registerGdosTools(server: McpServer, env: Env): void {
  readTool(
    server,
    "gdos_search",
    "Wyszukuje formy ochrony przyrody po nazwie: parki, rezerwaty, obszary Natura 2000, pomniki przyrody i inne (dane GDOŚ).",
    {
      query: z.string().trim().min(2).max(100).describe("Fragment nazwy, np. tatrzański albo Bartek."),
      typ: z.enum(KINDS).optional().describe("Rodzaj formy ochrony; bez niego przeszukiwane są wszystkie."),
      limit: z.number().int().min(1).max(100).default(20).describe("Maksymalna liczba wyników."),
    },
    async ({ query, typ, limit }) => {
      const kinds = typ ? [typ] : KINDS;
      // CQL string literal: a quote is escaped by doubling it.
      const filter = `nazwa ILIKE '%${query.replaceAll("'", "''")}%'`;
      // WFS 1.0.0 is the version that takes several layers in one request.
      const params = new URLSearchParams({
        service: "WFS",
        version: "1.0.0",
        request: "GetFeature",
        outputFormat: "application/json",
        maxFeatures: String(limit),
        typeName: kinds.map((k) => `GDOS:${LAYERS[k][0]}`).join(","),
        propertyName: kinds.map((k) => `(${LAYERS[k][1]})`).join(""),
        CQL_FILTER: kinds.map(() => filter).join(";"),
      });
      const url = `${WFS}?${params}`;
      let body: string;
      try {
        body = await cachedFetch(env.CACHE_KV, makeCacheKey("gdos", { url }), url, {}, TTL);
      } catch (err) {
        throw upstreamError("GDOŚ", err);
      }
      if (!body.startsWith("{")) throw new InputError(`GDOŚ: usługa odrzuciła zapytanie. ${body.slice(0, 500)}`);
      const features = (JSON.parse(body) as { features: Feature[] }).features;
      const byLayer = new Map(KINDS.map((k) => [LAYERS[k][0] as string, k]));
      return {
        // The service gives no total, so a full page means there may be more.
        truncated: features.length === limit,
        items: features.map((f) => ({
          // Monuments have a "typ" attribute of their own, hence "forma".
          forma: byLayer.get(f.id.split(".")[0]),
          ...Object.fromEntries(Object.entries(f.properties).filter(([, value]) => value !== null && value !== "")),
        })),
      };
    },
  );
}
