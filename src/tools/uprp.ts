/**
 * Polish Patent Office, e-Wyszukiwarka external API: patents, utility models, designs, trade marks.
 * Needs an API access token from e-Profil, exchanged for a JWT.
 * Spec: https://api.uprp.gov.pl/doc/ewyszukiwarka. Local only: the token is personal.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey, readTextCapped } from "../cache.js";
import type { Env } from "../types.js";
import { InputError, readTool, upstreamError, isoDate } from "./shared.js";

const ORIGIN = "https://api.uprp.gov.pl";
const API = `${ORIGIN}/ewyszukiwarka/api/external`;
const TTL = 86_400;
// shortcut: the JWT lifetime is undocumented, so it is renewed every 5 minutes; read `exp` once a key is available.
const JWT_MS = 5 * 60_000;

// Attribute ids taken from the examples in the official spec.
const TITLE = { id: 170, name: "nazwa_znaku_tytul", formType: "string" };
const NUMBER = { id: 174, name: "numer_zgloszenia", formType: "string" };
const FILED = { id: 156, name: "data_zgloszenia", formType: "date" };

export function registerUprpTools(server: McpServer, env: Env): void {
  let session: { jwt: string; until: number } | null = null;

  async function post(url: string, body: unknown, headers: Record<string, string> = {}): Promise<string> {
    const response = await fetch(url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
    const text = await readTextCapped(response, url);
    if (!response.ok) {
      const key = env.UPRP_API_KEY?.trim();
      const shown = key ? text.replaceAll(key, "KLUCZ") : text;
      throw new InputError(`UPRP: HTTP ${response.status} ${shown.slice(0, 500)}`.trim());
    }
    return text;
  }

  async function authorization(): Promise<{ Authorization: string }> {
    const key = env.UPRP_API_KEY?.trim();
    if (!key) throw new InputError("UPRP wymaga tokenu API. Ustaw UPRP_API_KEY (e-Profil: https://eprofil.pue.uprp.gov.pl).");
    if (!session || session.until < Date.now()) {
      const { token } = JSON.parse(await post(`${ORIGIN}/cmuia/api/external/auth/token`, { access_token: key })) as {
        token?: string;
      };
      if (!token) throw new InputError("UPRP: nie otrzymano tokenu sesji. Sprawdź UPRP_API_KEY.");
      session = { jwt: token, until: Date.now() + JWT_MS };
    }
    return { Authorization: `Bearer ${session.jwt}` };
  }

  async function get(key: string, url: string, headers: Record<string, string>): Promise<string> {
    try {
      return await cachedFetch(env.CACHE_KV, key, url, { headers }, TTL, (host) => host === "api.uprp.gov.pl");
    } catch (err) {
      throw upstreamError("UPRP", err);
    }
  }

  readTool(
    server,
    "uprp_search",
    "Wyszukuje patenty, wzory i znaki towarowe w bazie Urzędu Patentowego RP po tytule, numerze zgłoszenia lub dacie zgłoszenia. Zwraca XML. Wymaga UPRP_API_KEY.",
    {
      query: z.string().trim().min(2).max(200).optional().describe("Słowo z tytułu wynalazku lub nazwy znaku."),
      numer_zgloszenia: z.string().trim().min(3).max(30).optional().describe("Początek numeru zgłoszenia, np. P.123."),
      date_from: isoDate.optional().describe("Data zgłoszenia od (RRRR-MM-DD)."),
      date_to: isoDate.optional().describe("Data zgłoszenia do (RRRR-MM-DD)."),
      strona: z.number().int().min(1).default(1).describe("Numer strony."),
      limit: z.number().int().min(1).max(20).default(5).describe("Liczba dokumentów na stronie."),
    },
    async ({ query, numer_zgloszenia, date_from, date_to, strona, limit }) => {
      const condition = (operator: string, attribute: typeof TITLE, ...value: string[]) => ({
        type: "condition",
        operator,
        attribute,
        value,
      });
      const conditions = [
        ...(query ? [condition("contains", TITLE, query)] : []),
        ...(numer_zgloszenia ? [condition("begins", NUMBER, numer_zgloszenia)] : []),
        ...(date_from || date_to
          ? [condition("between", FILED, date_from ?? "1900-01-01", date_to ?? new Date().toISOString().slice(0, 10))]
          : []),
      ];
      if (conditions.length === 0) throw new InputError("UPRP: podaj query, numer_zgloszenia albo zakres dat.");
      const body = { attributes: { type: "group", operator: "and", conditions } };
      const cacheKey = makeCacheKey("uprp", { body, strona, limit });
      const cached = await env.CACHE_KV.get(cacheKey);
      if (cached !== null) return cached;
      const headers = await authorization();
      const criteria = (await post(`${API}/v2/deterministic-search`, body, headers)).trim().replace(/^"|"$/g, "");
      if (!/^[0-9a-f-]{36}$/i.test(criteria)) throw new InputError("UPRP: nieoczekiwana odpowiedź na kryteria wyszukiwania.");
      return get(cacheKey, `${API}/search-results/${criteria}?page=${strona}&limit=${limit}`, headers);
    },
  );

  readTool(
    server,
    "uprp_get_record",
    "Dane jednego przedmiotu własności przemysłowej (XML) z Urzędu Patentowego RP po jego numerze. Wymaga UPRP_API_KEY.",
    {
      id: z.string().trim().regex(/^[\p{L}\p{N}][\p{L}\p{N}. -]{0,39}$/u, "numer przedmiotu ochrony")
        .describe("Numer przedmiotu ochrony z wyników uprp_search."),
    },
    async ({ id }) => get(makeCacheKey("uprp", { id }), `${API}/pwp/${encodeURIComponent(id)}`, await authorization()),
  );
}
