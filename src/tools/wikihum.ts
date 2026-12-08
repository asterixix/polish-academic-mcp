/**
 * WikiHum (DARIAH-PL): a Wikibase graph of historical places, people and units, no key.
 * Docs: https://www.mediawiki.org/wiki/Wikibase/API
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import type { Env } from "../types.js";
import { InputError, readTool, upstreamError } from "./shared.js";

const API = "https://wikihum.lab.dariah.pl/api.php";
const PAGE = "https://wikihum.lab.dariah.pl/wiki/Item:";
const TTL = 86_400;
const MAX_VALUES = 10;

type Text = Record<string, { value: string }>;
type Snak = { datavalue?: { value: unknown } };
type Entity = {
  missing?: string;
  labels?: Text;
  descriptions?: Text;
  aliases?: Record<string, { value: string }[]>;
  claims?: Record<string, { mainsnak: Snak }[]>;
};

const pick = (text: Text | undefined) => text?.pl?.value ?? text?.en?.value;

/** Item references stay as ids here and get their labels afterwards. */
function value(snak: Snak): unknown {
  const raw = snak.datavalue?.value;
  if (typeof raw !== "object" || raw === null) return raw ?? null;
  const v = raw as Record<string, unknown>;
  if (typeof v.id === "string") return { id: v.id };
  if (typeof v.text === "string") return v.text;
  if (typeof v.time === "string") return v.time;
  if (typeof v.latitude === "number") return { latitude: v.latitude, longitude: v.longitude };
  if (typeof v.amount === "string") return v.amount;
  return v;
}

export function registerWikihumTools(server: McpServer, env: Env): void {
  async function get<T>(params: Record<string, string>): Promise<T> {
    const url = `${API}?${new URLSearchParams({ ...params, format: "json" })}`;
    try {
      return JSON.parse(await cachedFetch(env.CACHE_KV, makeCacheKey("wikihum", { url }), url, {}, TTL)) as T;
    } catch (err) {
      throw upstreamError("WikiHum", err);
    }
  }

  /** The API takes at most 50 ids at a time. */
  async function labels(ids: string[]): Promise<Map<string, string | undefined>> {
    const found = new Map<string, string | undefined>();
    for (let i = 0; i < ids.length; i += 50) {
      const data = await get<{ entities: Record<string, Entity> }>({
        action: "wbgetentities", ids: ids.slice(i, i + 50).join("|"), props: "labels", languages: "pl|en",
      });
      for (const [id, entity] of Object.entries(data.entities)) found.set(id, pick(entity.labels));
    }
    return found;
  }

  readTool(
    server,
    "wikihum_search",
    "Wyszukuje w WikiHum (graf wiedzy humanistycznej DARIAH-PL): miejscowości, jednostki administracyjne i postacie historyczne.",
    {
      query: z.string().trim().min(1).max(200).describe("Nazwa, np. Kraków."),
      limit: z.number().int().min(1).max(50).default(10).describe("Liczba wyników."),
      offset: z.number().int().min(0).default(0).describe("Liczba wyników do pominięcia."),
    },
    async ({ query, limit, offset }) => {
      const data = await get<{ search: { id: string; label?: string; description?: string }[]; "search-continue"?: number }>({
        action: "wbsearchentities", search: query, language: "pl", uselang: "pl", type: "item",
        limit: String(limit), continue: String(offset),
      });
      return {
        next_offset: data["search-continue"] ?? null,
        items: data.search.map((r) => ({
          get_record: `wikihum:${r.id}`,
          label: r.label,
          description: r.description,
          url: `${PAGE}${r.id}`,
        })),
      };
    },
  );

  readTool(
    server,
    "wikihum_get_entity",
    "Element WikiHum po identyfikatorze Q: nazwy, opis i twierdzenia z czytelnymi etykietami właściwości.",
    { id: z.string().regex(/^Q\d+$/, "np. Q46043").describe("Identyfikator z wikihum_search.") },
    async ({ id }) => {
      const data = await get<{ entities: Record<string, Entity> }>({ action: "wbgetentities", ids: id, languages: "pl|en" });
      const entity = data.entities[id];
      if (!entity || entity.missing !== undefined) throw new InputError(`WikiHum: brak elementu ${id}.`);
      // The same value is often stated several times, differing only in dates and sources.
      const claims = Object.entries(entity.claims ?? {}).map(([property, list]) => {
        const unique = [...new Set(list.map((c) => JSON.stringify(value(c.mainsnak))))];
        return { property, total: unique.length, values: unique.slice(0, MAX_VALUES).map((v) => JSON.parse(v) as unknown) };
      });
      const itemId = (v: unknown) => (typeof v === "object" && v !== null && "id" in v ? String(v.id) : undefined);
      const referenced = claims.flatMap((c) => c.values.map(itemId).filter((v) => v !== undefined));
      const names = await labels([...new Set([...claims.map((c) => c.property), ...referenced])]);
      return {
        url: `${PAGE}${id}`,
        label: pick(entity.labels),
        description: pick(entity.descriptions),
        aliases: entity.aliases?.pl?.map((a) => a.value),
        claims: claims.map((c) => ({
          property: names.get(c.property) ?? c.property,
          total: c.total > MAX_VALUES ? c.total : undefined,
          values: c.values.map((v) => {
            const ref = itemId(v);
            return ref ? { id: ref, label: names.get(ref) } : v;
          }),
        })),
      };
    },
  );
}
