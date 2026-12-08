/**
 * Sejm API: legislative processes, prints, interpellations, votings and MPs, no key.
 * Docs: https://api.sejm.gov.pl/sejm/openapi/ui/
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import { extractCompactHtml } from "../extract.js";
import type { Env } from "../types.js";
import { fold, InputError, readTool, upstreamError } from "./shared.js";

const API = "https://api.sejm.gov.pl/sejm";
const TERM = 10;
const TTL = 3600;
const RECORD_ID = /^(?:(\d{1,2})\/)?(proces|interpelacja|druk|glosowanie|posel)\/([\w-]+(?:\/\d+)?)$/;

type Member = {
  id: number;
  firstLastName: string;
  club?: string;
  districtName?: string;
  voivodeship?: string;
  active?: boolean;
  email?: string;
};
type Process = { number: string; title: string; documentType?: string; passed?: boolean; processStartDate?: string; changeDate?: string; ELI?: string };
type Interpellation = { num: number; title: string; receiptDate?: string; from?: string[]; to?: string[]; [key: string]: unknown };
type Voting = { sitting: number; votingNumber: number; date?: string; title?: string; topic?: string; yes?: number; no?: number; abstain?: number };
type Vote = { firstName: string; lastName: string; club: string; vote: string };
type Print = { number: string; title?: string; documentDate?: string; deliveryDate?: string; attachments?: string[]; processPrint?: string[]; additionalPrints?: Print[] };

export function registerSejmTools(server: McpServer, env: Env): void {
  async function get(path: string): Promise<string> {
    try {
      return await cachedFetch(env.CACHE_KV, makeCacheKey("sejm", { path }), `${API}/${path}`, {}, TTL);
    } catch (err) {
      throw upstreamError("Sejm API", err, "Sprawdź numer i kadencję.");
    }
  }
  const getJson = async <T>(path: string): Promise<T> => JSON.parse(await get(path)) as T;
  const members = (term: number) => getJson<Member[]>(`term${term}/MP`);

  /** Interpellations name their authors by MP number only. */
  async function authors(term: number): Promise<(ids?: string[]) => string[] | undefined> {
    const names = new Map((await members(term)).map((m) => [m.id, m.firstLastName]));
    return (ids) => ids?.map((id) => names.get(Number(id)) ?? id);
  }

  readTool(
    server,
    "sejm_search",
    "Wyszukuje w danych Sejmu RP: procesy legislacyjne (od najnowszych druków), interpelacje (od najnowszych), głosowania (od najstarszych) i posłów. Tytuł jest dopasowywany dosłownie, więc podawaj rdzeń słowa, np. akcyz zamiast podatek akcyzowy.",
    {
      query: z.string().trim().min(2).max(200).describe("Fragment tytułu; dla posłów imię, nazwisko, klub, okręg lub województwo."),
      typ: z.enum(["proces", "interpelacja", "glosowanie", "posel"]).default("proces").describe("Rodzaj danych: procesy, interpelacje, głosowania albo posłowie."),
      kadencja: z.number().int().min(1).max(20).default(TERM).describe("Numer kadencji Sejmu."),
      limit: z.number().int().min(1).max(50).default(10).describe("Maksymalna liczba wyników."),
      offset: z.number().int().min(0).default(0).describe("Liczba wyników do pominięcia."),
    },
    async ({ query, typ, kadencja, limit, offset }) => {
      const prefix = `sejm:${kadencja === TERM ? "" : `${kadencja}/`}`;
      const params = new URLSearchParams({ title: query, limit: String(limit), offset: String(offset) });
      if (typ === "posel") {
        const words = fold(query).split(/\s+/);
        const found = (await members(kadencja)).filter((m) => {
          const text = fold(`${m.firstLastName} ${m.club} ${m.districtName} ${m.voivodeship}`);
          return words.every((w) => text.includes(w));
        });
        const items = found.slice(offset, offset + limit).map((m) => ({
          get_record: `${prefix}posel/${m.id}`,
          name: m.firstLastName,
          club: m.club,
          district: m.districtName,
          voivodeship: m.voivodeship,
          active: m.active,
        }));
        return { total: found.length, items };
      }
      if (typ === "interpelacja") {
        params.set("sort_by", "-num");
        const found = await getJson<Interpellation[]>(`term${kadencja}/interpellations?${params}`);
        const names = await authors(kadencja);
        const items = found.map((i) => ({
          get_record: `${prefix}interpelacja/${i.num}`,
          title: i.title,
          date: i.receiptDate,
          from: names(i.from),
          to: i.to,
        }));
        return { items };
      }
      if (typ === "glosowanie") {
        const found = await getJson<Voting[]>(`term${kadencja}/votings/search?${params}`);
        const items = found.map(({ sitting, votingNumber, date, title, topic, yes, no, abstain }) => ({
          get_record: `${prefix}glosowanie/${sitting}/${votingNumber}`,
          date,
          title,
          topic,
          yes,
          no,
          abstain,
        }));
        return { items };
      }
      params.set("sort_by", "-number");
      const found = await getJson<Process[]>(`term${kadencja}/processes?${params}`);
      const items = found.map((p) => ({
        get_record: `${prefix}proces/${p.number}`,
        title: p.title,
        document_type: p.documentType,
        passed: p.passed,
        start_date: p.processStartDate,
        eli: p.ELI,
      }));
      return { items };
    },
  );

  readTool(
    server,
    "sejm_get_record",
    "Pobiera rekord Sejmu po identyfikatorze z sejm_search: proces legislacyjny z etapami, druk z adresami załączników, interpelację z treścią, wynik głosowania w rozbiciu na kluby albo dane posła.",
    {
      id: z
        .string()
        .regex(RECORD_ID, "np. proces/659, druk/659, interpelacja/48, glosowanie/19/7, posel/1; inna kadencja: 9/proces/1")
        .describe("Identyfikator, np. proces/659, druk/659, interpelacja/48, glosowanie/19/7 lub posel/1."),
      posel: z.string().trim().min(2).max(100).optional().describe("Dla głosowania: nazwisko posła, którego głos pokazać."),
    },
    async ({ id, posel }) => {
      const [, term = String(TERM), kind, number] = RECORD_ID.exec(id)!;
      const base = `term${term}`;
      if (kind === "proces") {
        const process = await getJson<Process>(`${base}/processes/${number}`);
        return { print_record: `sejm:${term === String(TERM) ? "" : `${term}/`}druk/${process.number}`, ...process };
      }
      if (kind === "druk") {
        const files = (p: Print) => (p.attachments ?? []).map((name) => `${API}/${base}/prints/${p.number}/${encodeURIComponent(name)}`);
        const print = await getJson<Print>(`${base}/prints/${number}`);
        return {
          number: print.number,
          title: print.title,
          document_date: print.documentDate,
          delivery_date: print.deliveryDate,
          process: print.processPrint,
          attachments: files(print),
          additional_prints: print.additionalPrints?.map((p) => ({ number: p.number, title: p.title, attachments: files(p) })),
        };
      }
      if (kind === "interpelacja") {
        const record = await getJson<Interpellation>(`${base}/interpellations/${number}`);
        const names = await authors(Number(term));
        const text = await get(`${base}/interpellations/${number}/body`).then(extractCompactHtml, () => undefined);
        return { ...record, from: names(record.from), text };
      }
      if (kind === "glosowanie") {
        const { votes = [], ...voting } = await getJson<{ votes?: Vote[] }>(`${base}/votings/${number}`);
        const by_club: Record<string, Record<string, number>> = {};
        for (const { club, vote } of votes) {
          const tally = (by_club[club] ??= {});
          tally[vote] = (tally[vote] ?? 0) + 1;
        }
        const wanted = posel && fold(posel);
        const member_votes = wanted
          ? votes
              .map((v) => ({ name: `${v.firstName} ${v.lastName}`, club: v.club, vote: v.vote }))
              .filter((v) => fold(v.name).includes(wanted))
          : undefined;
        return { ...voting, by_club, member_votes };
      }
      if (!/^\d+$/.test(number)) throw new InputError("Sejm: identyfikator posła to liczba, np. posel/1.");
      const { email: _email, ...member } = await getJson<Member>(`${base}/MP/${number}`);
      return member;
    },
  );
}
