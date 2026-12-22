import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey, type CacheError, type CacheStore } from "../cache.js";

const API_BASE = "https://api-krs.ms.gov.pl/api/krs/OdpisAktualny";
const krsId = z
  .string()
  .trim()
  .regex(/^(?!0+$)\d{1,10}$/, "numer KRS, do 10 cyfr, np. 0000030897")
  .describe("Numer KRS firmy lub organizacji, np. 0000030897. Można pominąć zera wiodące.");

// The source extract includes data outside the organizational fields exposed here.
const noCache: CacheStore = {
  async get() {
    return null;
  },
  async put() {
    // Keep the source extract in request memory only.
  },
};

/** Financial statements listed for a company, from the newest; older ones are in the full extract. */
const LISTED_STATEMENTS = 5;

const optionalText = z.string().nullish();
const activitySchema = z.array(
  z.object({ opis: z.string(), kodDzial: optionalText, kodKlasa: optionalText, kodPodklasa: optionalText }),
).nullish();
const organizationSchema = z.object({
  odpis: z.object({
    naglowekA: z.object({
      rejestr: z.enum(["RejS", "RejP"]),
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
            adres: z
              .object({ ulica: optionalText, nrDomu: optionalText, nrLokalu: optionalText, kodPocztowy: optionalText, miejscowosc: optionalText })
              .nullish(),
            adresStronyInternetowej: optionalText,
            adresPocztyElektronicznej: optionalText,
          })
          .nullish(),
        kapital: z.object({ wysokoscKapitaluZakladowego: z.object({ wartosc: z.string(), waluta: z.string() }).nullish() }).nullish(),
      }),
      dzial2: z.object({ reprezentacja: z.object({ nazwaOrganu: optionalText, sposobReprezentacji: optionalText }).nullish() }).nullish(),
      dzial3: z
        .object({
          przedmiotDzialalnosci: z
            .object({ przedmiotPrzewazajacejDzialalnosci: activitySchema, przedmiotPozostalejDzialalnosci: activitySchema })
            .nullish(),
          wzmiankiOZlozonychDokumentach: z
            .object({
              wzmiankaOZlozeniuRocznegoSprawozdaniaFinansowego: z.array(z.object({ dataZlozenia: optionalText, zaOkresOdDo: optionalText })).nullish(),
            })
            .nullish(),
        })
        .nullish(),
      dzial6: z
        .object({ polaczeniePodzialPrzeksztalcenie: z.array(z.object({ okreslenieOkolicznosci: optionalText })).nullish() })
        .nullish(),
    }),
  }),
});

type Organization = z.infer<typeof organizationSchema>["odpis"];

const activities = (list: z.infer<typeof activitySchema>) =>
  list?.map(({ opis, kodDzial, kodKlasa, kodPodklasa }) => `${[kodDzial, kodKlasa, kodPodklasa].filter(Boolean).join(".")} ${opis}`);

/** Fields of the register of entrepreneurs. Partners, board members and proxies are left out: some entries carry PESEL numbers. */
function companyDetails({ dzial1, dzial2, dzial3, dzial6 }: Organization["dane"]) {
  const address = dzial1.siedzibaIAdres?.adres;
  const capital = dzial1.kapital?.wysokoscKapitaluZakladowego;
  const number = [address?.nrDomu, address?.nrLokalu].filter(Boolean).join("/");
  return {
    address: address
      ? [[address.ulica, number].filter(Boolean).join(" "), [address.kodPocztowy, address.miejscowosc].filter(Boolean).join(" ")].filter(Boolean).join(", ")
      : undefined,
    website: dzial1.siedzibaIAdres?.adresStronyInternetowej ?? undefined,
    email: dzial1.siedzibaIAdres?.adresPocztyElektronicznej ?? undefined,
    share_capital: capital ? `${capital.wartosc} ${capital.waluta}` : undefined,
    main_activity: activities(dzial3?.przedmiotDzialalnosci?.przedmiotPrzewazajacejDzialalnosci),
    other_activities: activities(dzial3?.przedmiotDzialalnosci?.przedmiotPozostalejDzialalnosci),
    representing_body: dzial2?.reprezentacja?.nazwaOrganu ?? undefined,
    representation: dzial2?.reprezentacja?.sposobReprezentacji?.replace(/\d{11}/g, "[PESEL ukryty]"),
    latest_financial_statements: dzial3?.wzmiankiOZlozonychDokumentach?.wzmiankaOZlozeniuRocznegoSprawozdaniaFinansowego
      ?.slice(-LISTED_STATEMENTS)
      .reverse()
      .map((statement) => ({ filed: statement.dataZlozenia, period: statement.zaOkresOdDo })),
    mergers_and_divisions: dzial6?.polaczeniePodzialPrzeksztalcenie?.map((event) => event.okreslenieOkolicznosci),
  };
}

export function registerKrsTools(server: McpServer): void {
  server.tool(
    "krs_get_organization",
    "Pobiera po numerze KRS aktualne dane stowarzyszenia, fundacji (rejestr S) albo firmy (rejestr przedsiębiorców P): nazwę, formę prawną, NIP, REGON, siedzibę i daty wpisu, a dla firm także adres, kapitał, PKD, sposób reprezentacji i złożone sprawozdania. Bez nazwisk; nie szuka po nazwie. Dokumentacja: https://prs.ms.gov.pl/krs/openApi.",
    { id: krsId },
    async ({ id }) => {
      const number = krsId.safeParse(id);
      if (!number.success) {
        return {
          content: [{ type: "text", text: "Podaj prawidłowy numer KRS firmy lub organizacji." }],
          isError: true,
        };
      }
      const krs = number.data.padStart(10, "0");
      try {
        const extract = (register: "S" | "P") =>
          cachedFetch(
            noCache,
            makeCacheKey("krs_get_organization", { krs, register }),
            `${API_BASE}/${krs}?rejestr=${register}&format=json`,
          );
        const raw = await extract("S").catch((error: Partial<CacheError>) => {
          if (error.status === 404) return extract("P");
          throw error;
        });
        // The register answers 204 without a body when an entity has no current extract.
        if (!raw.trim()) {
          const text = `KRS nie ma aktualnego odpisu podmiotu ${krs}, prawdopodobnie został wykreślony z rejestru.`;
          return { content: [{ type: "text", text }], isError: true };
        }
        const { odpis } = organizationSchema.parse(JSON.parse(raw));
        const header = odpis.naglowekA;
        if (header.numerKRS !== krs) throw new Error("Nieoczekiwany numer KRS w odpowiedzi.");

        const { danePodmiotu: organization, siedzibaIAdres } = odpis.dane.dzial1;
        const seat = siedzibaIAdres?.siedziba;
        const result = {
          krs,
          register: header.rejestr === "RejP" ? "P (przedsiębiorcy)" : "S (stowarzyszenia, fundacje i inne)",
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
          ...(header.rejestr === "RejP" ? companyDetails(odpis.dane) : {}),
        };
        return { content: [{ type: "text", text: JSON.stringify(result) }] };
      } catch (error) {
        const text =
          (error as Partial<CacheError> | null)?.status === 404
            ? "Nie znaleziono podmiotu o podanym numerze w KRS (rejestry S i P)."
            : "Nie udało się pobrać danych z KRS.";
        return { content: [{ type: "text", text }], isError: true };
      }
    },
  );
}
