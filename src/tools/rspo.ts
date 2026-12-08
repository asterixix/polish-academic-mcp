/**
 * RSPO, the register of schools. Needs Basic auth credentials granted by CIE on request.
 * Docs: https://api.rspo.gov.pl/files/RSPO-API-doc.pdf. The register has no search by school name.
 * Local only: the credentials are issued to one applicant.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import type { Env } from "../types.js";
import { InputError, readTool, upstreamError } from "./shared.js";

const API = "https://api.rspo.gov.pl/api/placowki/";
const TTL = 86_400;
const NAME = z.string().trim().min(2).max(100).optional();

export function registerRspoTools(server: McpServer, env: Env): void {
  readTool(
    server,
    "rspo_search",
    "Szkoły i placówki oświatowe z rejestru RSPO według położenia, numeru RSPO, NIP lub REGON (bez wyszukiwania po nazwie). Wymaga RSPO_USER i RSPO_PASSWORD.",
    {
      query: NAME.describe("Pełna nazwa miejscowości."),
      gmina: NAME.describe("Pełna nazwa gminy."),
      powiat: NAME.describe("Pełna nazwa powiatu."),
      wojewodztwo: NAME.describe("Pełna nazwa województwa."),
      rspo: z.number().int().positive().optional().describe("Numer RSPO placówki."),
      nip: z.string().regex(/^\d{10}$/, "10 cyfr").optional().describe("NIP placówki."),
      regon: z.string().regex(/^(\d{9}|\d{14})$/, "9 lub 14 cyfr").optional().describe("REGON placówki."),
      typ_id: z.number().int().positive().optional().describe("Identyfikator typu podmiotu w RSPO."),
      zlikwidowane: z.boolean().default(false).describe("Uwzględnij placówki zlikwidowane."),
      strona: z.number().int().min(0).optional().describe("Numer strony wyników."),
      limit: z.number().int().min(1).max(50).default(10).describe("Liczba placówek."),
    },
    async ({ query, gmina, powiat, wojewodztwo, rspo, nip, regon, typ_id, zlikwidowane, strona, limit }) => {
      const params = new URLSearchParams();
      const filters = {
        miejscowosc_nazwa: query,
        gmina_nazwa: gmina,
        powiat_nazwa: powiat,
        wojewodztwo_nazwa: wojewodztwo,
        RSPO: rspo,
        NIP: nip,
        REGON: regon,
        typ_podmiotu_id: typ_id,
      };
      for (const [key, value] of Object.entries(filters)) if (value !== undefined) params.set(key, String(value));
      if (params.size === 0) {
        throw new InputError("RSPO: podaj miejscowość (query), gminę, powiat, województwo, numer RSPO, NIP albo REGON.");
      }
      if (zlikwidowane) params.set("zlikwidowana", "true");
      if (strona !== undefined) params.set("page", String(strona));
      params.set("pageSize", String(limit));
      const user = env.RSPO_USER?.trim();
      const password = env.RSPO_PASSWORD?.trim();
      if (!user || !password) {
        throw new InputError("RSPO wymaga danych dostępowych. Ustaw RSPO_USER i RSPO_PASSWORD (wniosek: https://api.rspo.gov.pl).");
      }
      const basic = btoa(String.fromCharCode(...new TextEncoder().encode(`${user}:${password}`)));
      try {
        return await cachedFetch(
          env.CACHE_KV,
          makeCacheKey("rspo", { query: params.toString() }),
          `${API}?${params}`,
          { headers: { Accept: "application/json", Authorization: `Basic ${basic}` } },
          TTL,
          (host) => host === "api.rspo.gov.pl",
        );
      } catch (err) {
        throw upstreamError("RSPO", err);
      }
    },
  );
}
