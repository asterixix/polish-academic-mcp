/**
 * Register of monuments of the National Institute of Cultural Heritage (zabytek.gov.pl), no key.
 * There is no search API, only whole dumps, so this source stays local.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Env } from "../types.js";
import { readTextCapped } from "../cache.js";
import { InputError, fold, readTool } from "./shared.js";

const API = "https://api.zabytek.gov.pl/nidrestapi/api/data/geoportal";
const TTL_MS = 86_400_000;
const SETS = { nieruchome: "Zrn", archeologiczne: "Zra", pomniki_historii: "Ph" } as const;

type Monument = Record<string, string | number | null>;

// Parsed dumps (up to 34 MB of JSON) stay in memory instead of the text cache.
const dumps = new Map<string, { until: number; rows: Promise<{ row: Monument; text: string }[]> }>();

async function download(set: string) {
  const url = `${API}/otwarteDaneZestawienie${set}?format=json`;
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new InputError(`NID: HTTP ${response.status} przy pobieraniu rejestru.`);
  // The largest set (Zrn) had 34 MB of JSON in December 2026.
  const { data } = JSON.parse(await readTextCapped(response, url, 100_000_000)) as { data: Monument[] };
  return data.map((row) => ({ row, text: fold(Object.values(row).filter((v) => typeof v === "string").join(" ")) }));
}

function load(set: string) {
  const known = dumps.get(set);
  if (known && known.until > Date.now()) return known.rows;
  const rows = download(set);
  dumps.set(set, { until: Date.now() + TTL_MS, rows });
  rows.catch(() => dumps.delete(set));
  return rows;
}

export function registerNidTools(server: McpServer, _env: Env): void {
  readTool(
    server,
    "nid_search",
    "Wyszukuje w rejestrze zabytków NID: zabytki nieruchome, archeologiczne i pomniki historii. Pierwsze zapytanie pobiera cały rejestr (do 34 MB).",
    {
      query: z.string().trim().min(2).max(200).describe("Słowa z nazwy, funkcji, datowania lub adresu; wszystkie muszą wystąpić."),
      zbior: z.enum(Object.keys(SETS) as [keyof typeof SETS, ...(keyof typeof SETS)[]]).default("nieruchome")
        .describe("Część rejestru."),
      miejscowosc: z.string().trim().max(100).optional()
        .describe("Nazwa miejscowości; obejmuje też części z łącznikiem, np. Niedzica i Niedzica-Zamek."),
      wojewodztwo: z.string().trim().max(40).optional().describe("Nazwa województwa, np. małopolskie."),
      limit: z.number().int().min(1).max(50).default(10).describe("Liczba wyników."),
      offset: z.number().int().min(0).default(0).describe("Liczba wyników do pominięcia."),
    },
    async ({ query, zbior, miejscowosc, wojewodztwo, limit, offset }) => {
      const words = fold(query).split(/\s+/);
      const same = (value: Monument[string] | undefined, wanted?: string) =>
        !wanted || `${fold(String(value ?? ""))}-`.startsWith(`${fold(wanted)}-`);
      const matches = (await load(SETS[zbior])).filter(
        ({ row, text }) =>
          same(row.miejscowosc, miejscowosc) && same(row.wojewodztwo, wojewodztwo) && words.every((w) => text.includes(w)),
      );
      return {
        total: matches.length,
        items: matches.slice(offset, offset + limit).map(({ row }) =>
          Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null && value !== "")),
        ),
      };
    },
  );
}
