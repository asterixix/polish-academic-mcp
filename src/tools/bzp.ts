/**
 * Public Procurement Bulletin (Biuletyn Zamówień Publicznych), no key, 30 requests a minute per IP.
 * Docs: https://ezamowienia.gov.pl/pl/integracja/
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import { extractCompactHtml } from "../extract.js";
import type { Env } from "../types.js";
import { InputError, readTool, upstreamError, isoDate } from "./shared.js";

const API = "https://ezamowienia.gov.pl/mo-board/api/v1/notice";
const TTL = 900;
const TYPES = [
  "ContractNotice", "TenderResultNotice", "AgreementIntentionNotice", "CompetitionNotice", "CompetitionResultNotice",
  "NoticeUpdateNotice", "AgreementUpdateNotice", "SmallContractNotice", "ContractPerformingNotice", "ConcessionNotice",
  "ConcessionAgreementNotice", "CircumstancesFulfillmentNotice",
] as const;

type Notice = Record<string, unknown> & { noticeType: string; noticeNumber: string; objectId: string; htmlBody?: string };

export function registerBzpTools(server: McpServer, env: Env): void {
  async function get(params: Record<string, string>): Promise<Notice[]> {
    const url = `${API}?${new URLSearchParams(params)}`;
    try {
      return JSON.parse(await cachedFetch(env.CACHE_KV, makeCacheKey("bzp", { url }), url, {}, TTL)) as Notice[];
    } catch (err) {
      throw upstreamError("BZP", err);
    }
  }

  readTool(
    server,
    "bzp_search",
    "Wyszukuje ogłoszenia o zamówieniach publicznych w Biuletynie Zamówień Publicznych (od najstarszych w zadanym okresie, domyślnie ostatnie 30 dni).",
    {
      query: z.string().trim().max(200).optional()
        .describe("Fragment przedmiotu zamówienia. Dopasowanie jest dosłowne, więc lepiej podać rdzeń słowa, np. bibliot."),
      typ: z.enum(TYPES).default("ContractNotice")
        .describe("Rodzaj ogłoszenia: ContractNotice to ogłoszenie o zamówieniu, TenderResultNotice o wyniku postępowania."),
      zamawiajacy: z.string().trim().max(200).optional().describe("Fragment nazwy zamawiającego."),
      cpv: z.string().trim().max(20).optional().describe("Kod CPV lub jego początek, np. 22."),
      date_from: isoDate.optional().describe("Data publikacji od, włącznie (RRRR-MM-DD)."),
      date_to: isoDate.optional().describe("Data publikacji do, włącznie (RRRR-MM-DD)."),
      limit: z.number().int().min(1).max(20).default(10).describe("Liczba ogłoszeń."),
      search_after: z.string().uuid().optional().describe("Następna strona: wartość next_search_after z poprzedniej odpowiedzi."),
    },
    async ({ query, typ, zamawiajacy, cpv, date_from, date_to, limit, search_after }) => {
      const to = date_to ?? new Date().toISOString().slice(0, 10);
      const params: Record<string, string> = {
        NoticeType: typ,
        PublicationDateFrom: date_from ?? new Date(Date.parse(to) - 30 * 86_400_000).toISOString().slice(0, 10),
        PublicationDateTo: to,
        PageSize: String(limit),
      };
      if (query) params.OrderObject = query;
      if (zamawiajacy) params.OrganizationName = zamawiajacy;
      if (cpv) params.CpvCode = cpv;
      if (search_after) params.SearchAfter = search_after;
      const notices = await get(params);
      return {
        period: [params.PublicationDateFrom, to],
        next_search_after: notices.length === limit ? notices[notices.length - 1].objectId : null,
        items: notices.map((n) => ({
          get_record: `bzp:${n.noticeType}/${n.noticeNumber}`,
          title: n.orderObject,
          published_at: n.publicationDate,
          buyer: n.organizationName,
          city: n.organizationCity,
          cpv: n.cpvCode,
          offers_due: n.submittingOffersDate,
          result: n.procedureResult ?? undefined,
        })),
      };
    },
  );

  readTool(
    server,
    "bzp_get_notice",
    "Pełna treść ogłoszenia z Biuletynu Zamówień Publicznych jako tekst, z danymi zamawiającego i wykonawców.",
    {
      id: z.string().regex(/^[A-Za-z]+\/\d{4}\/BZP \d{8}\/\d{2}$/, "np. ContractNotice/2026/BZP 00568916/01")
        .describe("Identyfikator z bzp_search: rodzaj i numer ogłoszenia."),
    },
    async ({ id }) => {
      const slash = id.indexOf("/");
      const number = id.slice(slash + 1);
      // The API insists on a type and a date range even when the number is given.
      const year = number.slice(0, 4);
      const [notice] = await get({
        NoticeType: id.slice(0, slash),
        NoticeNumber: number,
        PublicationDateFrom: `${year}-01-01`,
        PublicationDateTo: `${year}-12-31`,
        PageSize: "1",
      });
      if (!notice) throw new InputError(`BZP: brak ogłoszenia ${id}.`);
      const { htmlBody, ...rest } = notice;
      return { ...rest, text: htmlBody ? extractCompactHtml(htmlBody) : null };
    },
  );
}
