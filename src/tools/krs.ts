import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey, type CacheError, type CacheStore } from "../cache.js";

const API_BASE = "https://api-krs.ms.gov.pl/api/krs/OdpisAktualny";
const krsId = z
  .string()
  .trim()
  .regex(/^(?!0+$)\d{1,10}$/, "numer KRS, do 10 cyfr, np. 0000030897")
  .describe("Numer KRS organizacji, np. 0000030897. Można pominąć zera wiodące.");

// The source extract includes data outside the organizational fields exposed here.
const noCache: CacheStore = {
  async get() {
    return null;
  },
  async put() {
    // Keep the source extract in request memory only.
  },
};

const optionalText = z.string().nullish();
const organizationSchema = z.object({
  odpis: z.object({
    naglowekA: z.object({
      rejestr: z.literal("RejS"),
      numerKRS: z.string(),
      dataRejestracjiWKRS: optionalText,
      dataOstatniegoWpisu: optionalText,
      stanZDnia: optionalText,
      stanPozycji: z.number().int().nullish(),
    }),
    dane: z.object({
      dzial1: z.object({
        danePodmiotu: z.object({
          nazwa: z.string().min(1),
          formaPrawna: optionalText,
          identyfikatory: z.object({ nip: optionalText, regon: optionalText }).nullish(),
          czyPosiadaStatusOPP: z.boolean().nullish(),
        }),
        siedzibaIAdres: z
          .object({
            siedziba: z
              .object({
                miejscowosc: optionalText,
                gmina: optionalText,
                powiat: optionalText,
                wojewodztwo: optionalText,
              })
              .nullish(),
          })
          .nullish(),
      }),
    }),
  }),
});

export function registerKrsTools(server: McpServer): void {
  server.tool(
    "krs_get_organization",
    "Pobiera po numerze KRS aktualne dane organizacji z rejestru stowarzyszeń, fundacji i innych podmiotów (rejestr S). Zwraca JSON z nazwą, formą prawną, identyfikatorami organizacji, siedzibą, statusem OPP i datami wpisu, jeśli są dostępne. Dokumentacja: https://prs.ms.gov.pl/krs/openApi.",
    { id: krsId },
    async ({ id }) => {
      const number = krsId.safeParse(id);
      if (!number.success) {
        return {
          content: [{ type: "text", text: "Podaj prawidłowy numer KRS organizacji." }],
          isError: true,
        };
      }
      const krs = number.data.padStart(10, "0");
      try {
        const raw = await cachedFetch(
          noCache,
          makeCacheKey("krs_get_organization", { krs }),
          `${API_BASE}/${krs}?rejestr=S&format=json`,
        );
        const { odpis } = organizationSchema.parse(JSON.parse(raw));
        const header = odpis.naglowekA;
        if (header.numerKRS !== krs) throw new Error("Nieoczekiwany numer KRS w odpowiedzi.");

        const { danePodmiotu: organization, siedzibaIAdres } = odpis.dane.dzial1;
        const seat = siedzibaIAdres?.siedziba;
        const result = {
          krs,
          name: organization.nazwa,
          legal_form: organization.formaPrawna ?? undefined,
          nip: organization.identyfikatory?.nip ?? undefined,
          regon: organization.identyfikatory?.regon ?? undefined,
          is_opp: organization.czyPosiadaStatusOPP ?? undefined,
          city: seat?.miejscowosc ?? undefined,
          municipality: seat?.gmina ?? undefined,
          county: seat?.powiat ?? undefined,
          voivodeship: seat?.wojewodztwo ?? undefined,
          registration_date: header.dataRejestracjiWKRS ?? undefined,
          last_entry_date: header.dataOstatniegoWpisu ?? undefined,
          record_as_of: header.stanZDnia ?? undefined,
          record_status_code: header.stanPozycji ?? undefined,
        };
        return { content: [{ type: "text", text: JSON.stringify(result) }] };
      } catch (error) {
        const text =
          (error as Partial<CacheError> | null)?.status === 404
            ? "Nie znaleziono podmiotu o podanym numerze w rejestrze S KRS."
            : "Nie udało się pobrać danych organizacji z KRS.";
        return { content: [{ type: "text", text }], isError: true };
      }
    },
  );
}
