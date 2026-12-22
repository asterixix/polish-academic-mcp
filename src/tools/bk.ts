/**
 * Baza Konkurencyjności: requests for offers in projects financed by EU funds, no key.
 * The JSON API is the one the portal itself uses; it has no public documentation.
 * Portal: https://bazakonkurencyjnosci.funduszeeuropejskie.gov.pl
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { type CacheError, cachedFetch, makeCacheKey } from "../cache.js";
import type { Env } from "../types.js";
import { InputError, readTool, upstreamError } from "./shared.js";

const PORTAL = "https://bazakonkurencyjnosci.funduszeeuropejskie.gov.pl";
const TTL = 3_600;
const STATUSES = { otwarte: "PUBLISHED", rozstrzygniete: "RESOLVED", zamkniete: "CLOSED", anulowane: "CANCELLED" } as const;
const SORTS = { trafnosc: "default", publikacja: "publicationDate", termin: "submissionDeadline" } as const;

type SearchAnswer = {
  data: {
    advertisements: {
      id: number;
      title: string | string[];
      advertiser_name: string | string[];
      publication_date: string;
      submission_deadline: string;
      fulfillment_place: string;
    }[];
    meta: { total: number };
  };
};
type Place = { voivodeship?: string; commune?: string; locality?: string };
type Announcement = {
  title: string;
  publication_date: string;
  submission_deadline: string;
  planned_sign_date: string | null;
  partial_offer_allowed: boolean;
  terms_of_contract_change: string | null;
  status: { name: string };
  advertiser_address_details: { name: string; identification_number: string; address?: Place } | null;
  advertisement: { number: string; projects?: { name: string; full_number: string }[] };
  orders: {
    title: string | null;
    estimated_value: string | number | null;
    order_items: {
      description: string;
      cpv_items: { code: string; name: string }[];
      fulfillment_places: Place[];
      participation_conditions: { description: string; type: { name: string } }[];
    }[];
    evaluation_criteria: { description: string }[];
  }[];
  attachments: { name: string; file: { uri: string } }[] | null;
};

const placeName = (place: Place | undefined) => [place?.locality, place?.commune, place?.voivodeship].filter(Boolean).join(", ");

export function registerBkTools(server: McpServer, env: Env): void {
  readTool(
    server,
    "bk_search",
    "Wyszukuje zapytania ofertowe w Bazie Konkurencyjności, czyli zamówienia firm, uczelni i organizacji w projektach z Funduszy Europejskich. Domyślnie tylko otwarte.",
    {
      query: z.string().trim().max(200).default("").describe("Słowa z tytułu lub opisu zamówienia, np. drukarka laserowa. Puste zwraca wszystkie."),
      status: z.enum(["otwarte", "rozstrzygniete", "zamkniete", "anulowane"]).default("otwarte").describe("Stan ogłoszenia."),
      sort: z.enum(["trafnosc", "publikacja", "termin"]).default("trafnosc").describe("Kolejność: trafnosc, data publikacji albo termin składania ofert."),
      limit: z.number().int().min(1).max(50).default(10).describe("Liczba ogłoszeń."),
      page: z.number().int().min(1).max(500).default(1).describe("Numer strony wyników."),
    },
    async ({ query, status, sort, limit, page }) => {
      const params = new URLSearchParams({ page: String(page), limit: String(limit), sort: SORTS[sort], query, "status[0]": STATUSES[status] });
      const url = `${PORTAL}/api/announcements/search?${params}`;
      let answer: SearchAnswer;
      try {
        answer = JSON.parse(await cachedFetch(env.CACHE_KV, makeCacheKey("bk_search", { url }), url, {}, TTL)) as SearchAnswer;
      } catch (err) {
        throw upstreamError("Baza Konkurencyjności", err);
      }
      return {
        total: answer.data.meta.total,
        page,
        items: answer.data.advertisements.map((found) => ({
          get_record: `bk:${found.id}`,
          title: [found.title].flat().join(" ").replace(/<\/?mark>/g, ""),
          buyer: [found.advertiser_name].flat().join(" ").replace(/<\/?mark>/g, ""),
          published_at: found.publication_date,
          offers_due: found.submission_deadline,
          place: found.fulfillment_place,
          url: `${PORTAL}/ogloszenia/${found.id}`,
        })),
      };
    },
  );

  readTool(
    server,
    "bk_get_announcement",
    "Pełne ogłoszenie z Bazy Konkurencyjności: opis zamówienia, kody CPV, warunki udziału, kryteria oceny, projekt i adresy załączników. Osoby do kontaktu są na stronie ogłoszenia.",
    {
      id: z.coerce.number().int().min(1).max(99_999_999).describe("Identyfikator ogłoszenia z bk_search, np. 301278."),
    },
    async ({ id }) => {
      const url = `${PORTAL}/api/announcements/${id}`;
      let found: Announcement;
      try {
        const answer = JSON.parse(await cachedFetch(env.CACHE_KV, makeCacheKey("bk_get", { id }), url, {}, TTL)) as { data: { advertisement: Announcement } };
        found = answer.data.advertisement;
      } catch (err) {
        if ((err as Partial<CacheError>).status === 404) throw new InputError(`Baza Konkurencyjności: nie ma ogłoszenia ${id}.`);
        throw upstreamError("Baza Konkurencyjności", err);
      }
      const buyer = found.advertiser_address_details;
      return {
        id,
        number: found.advertisement.number,
        title: found.title,
        status: found.status.name,
        published_at: found.publication_date,
        offers_due: found.submission_deadline,
        contract_planned: found.planned_sign_date,
        partial_offers: found.partial_offer_allowed,
        buyer: buyer && { name: buyer.name, nip: buyer.identification_number, place: placeName(buyer.address) },
        projects: (found.advertisement.projects ?? []).map((project) => ({ name: project.name, number: project.full_number })),
        orders: found.orders.map((order) => ({
          title: order.title,
          estimated_value: order.estimated_value,
          items: order.order_items.map((item) => ({
            description: item.description,
            cpv: item.cpv_items.map((cpv) => `${cpv.code} ${cpv.name}`),
            places: item.fulfillment_places.map(placeName),
            conditions: item.participation_conditions.map((condition) => `${condition.type.name}: ${condition.description}`),
          })),
          criteria: order.evaluation_criteria.map((criterion) => criterion.description),
        })),
        contract_changes: found.terms_of_contract_change,
        attachments: (found.attachments ?? []).map((attachment) => ({ name: attachment.name, url: `${PORTAL}${attachment.file.uri}` })),
        url: `${PORTAL}/ogloszenia/${id}`,
      };
    },
  );
}
