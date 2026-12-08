/**
 * Register of Medicinal Products (Rejestr Produktów Leczniczych), no key.
 * The API behind https://rejestry.ezdrowie.gov.pl is not documented.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import type { Env } from "../types.js";
import { readTool, upstreamError } from "./shared.js";

const API = "https://rejestry.ezdrowie.gov.pl/api/rpl/medicinal-products";
const TTL = 86_400;

type Product = {
  id: number;
  medicinalProductName: string;
  activeSubstanceName?: string;
  pharmaceuticalFormName?: string;
  medicinalProductPower?: string;
  subjectMedicinalProductName?: string;
  registryNumber?: string;
  atcCode?: string;
  expirationDateString?: string;
  specimenType?: string;
  hasFiles?: boolean;
};

export function registerRplTools(server: McpServer, env: Env): void {
  readTool(
    server,
    "rpl_search",
    "Wyszukuje leki w Rejestrze Produktów Leczniczych po nazwie: substancja czynna, dawka, podmiot, kod ATC oraz adresy PDF ulotki i charakterystyki (czytelne przez get_record z url).",
    {
      query: z.string().trim().min(2).max(200).describe("Nazwa leku lub substancji, np. apap albo ibuprofen."),
      limit: z.number().int().min(1).max(50).default(10).describe("Liczba wyników."),
      strona: z.number().int().min(1).default(1).describe("Numer strony."),
    },
    async ({ query, limit, strona }) => {
      const url = `${API}/search/public?${new URLSearchParams({ name: query, size: String(limit), page: String(strona - 1) })}`;
      let data: { totalElements: number; content: Product[] };
      try {
        data = JSON.parse(await cachedFetch(env.CACHE_KV, makeCacheKey("rpl", { url }), url, {}, TTL));
      } catch (err) {
        throw upstreamError("Rejestr Produktów Leczniczych", err);
      }
      return {
        total: data.totalElements,
        items: data.content.map((p) => ({
          name: p.medicinalProductName,
          substance: p.activeSubstanceName,
          form: p.pharmaceuticalFormName,
          strength: p.medicinalProductPower,
          holder: p.subjectMedicinalProductName,
          registry_number: p.registryNumber,
          atc: p.atcCode,
          valid_until: p.expirationDateString,
          for: p.specimenType,
          leaflet_url: p.hasFiles ? `${API}/${p.id}/leaflet` : undefined,
          characteristic_url: p.hasFiles ? `${API}/${p.id}/characteristic` : undefined,
        })),
      };
    },
  );
}
