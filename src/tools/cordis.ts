/**
 * CORDIS (European Commission): research projects financed by the EU, no key.
 * Search pages and project pages also answer in JSON with format=json.
 * Portal: https://cordis.europa.eu
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { type CacheError, cachedFetch, makeCacheKey } from "../cache.js";
import type { Env } from "../types.js";
import { fold, InputError, queryWords, readTool, upstreamError } from "./shared.js";

const PORTAL = "https://cordis.europa.eu";
const TTL = 86_400;
const LISTED_RESULTS = 30;

type Association = {
  contenttype: string;
  id?: string;
  title?: string;
  legalName?: string;
  address?: { city?: string; country?: string };
  attributes?: { type?: string; netEcContribution?: string };
};
type Project = {
  id: string;
  acronym?: string;
  title: string;
  objective?: string;
  keywords?: string;
  totalCost?: string;
  ecMaxContribution?: string;
  startDate?: string;
  endDate?: string;
  status?: string;
  identifiers?: { grantDoi?: string };
  relations?: { associations?: Association[] };
};

const associationsOf = (project: Project, contenttype: string) =>
  (project.relations?.associations ?? []).filter((association) => association.contenttype === contenttype);

const summary = (project: Project) => ({
  acronym: project.acronym,
  title: project.title,
  start: project.startDate,
  end: project.endDate,
  status: project.status,
  eu_contribution_eur: project.ecMaxContribution,
  coordinator: associationsOf(project, "organization").find((organization) => organization.attributes?.type === "coordinator")?.legalName,
  url: `${PORTAL}/project/id/${project.id}`,
});

export function registerCordisTools(server: McpServer, env: Env): void {
  readTool(
    server,
    "cordis_search",
    "Wyszukuje projekty badawcze finansowane przez UE (Horyzont Europa, Horyzont 2020 i starsze) w bazie CORDIS. Domyślnie tylko projekty z udziałem Polski.",
    {
      query: z.string().trim().max(200).optional().describe("Słowa po angielsku, np. graphene sensors; wszystkie muszą wystąpić w opisie projektu."),
      organizacja: z.string().trim().min(2).max(200).optional()
        .describe("Oficjalna nazwa uczestnika lub jej część w języku oryginału, np. akademia górniczo-hutnicza albo uniwersytet gdański."),
      kraj: z.string().regex(/^([A-Za-z]{2}|ALL)$/, "kod dwuliterowy albo ALL").default("PL").describe("Kraj uczestnika, kod dwuliterowy. Domyślnie PL, a ALL oznacza wszystkie kraje."),
      sort: z.enum(["trafnosc", "najnowsze"]).default("trafnosc").describe("Kolejność wyników: trafnosc albo najnowsze według daty rozpoczęcia."),
      limit: z.number().int().min(1).max(50).default(10).describe("Liczba projektów."),
      page: z.number().int().min(1).max(100).default(1).describe("Numer strony wyników."),
    },
    async ({ query, organizacja, kraj, sort, limit, page }) => {
      if (!query && !organizacja) throw new InputError("CORDIS: podaj query albo organizacja.");
      const conditions = ["contenttype='project'"];
      if (query) conditions.push(...queryWords(query).map((word) => `'${word}'`));
      if (organizacja) {
        const name = fold(organizacja).replace(/[^a-z0-9 -]/g, " ").trim();
        conditions.push(`/project/relations/associations/organization/legalName='${name}'`);
      }
      if (kraj !== "ALL") conditions.push(`relatedRegion/region/euCode='${kraj.toUpperCase()}'`);
      const params = new URLSearchParams({ q: conditions.join(" AND "), format: "json", num: String(limit), p: String(page) });
      if (sort === "najnowsze") params.set("srt", "startDate:decreasing");
      const url = `${PORTAL}/search/en?${params}`;
      let content: { header: { total: number }; hits?: { source: Project }[] };
      try {
        content = (JSON.parse(await cachedFetch(env.CACHE_KV, makeCacheKey("cordis_search", { url }), url, {}, TTL)) as { content: typeof content }).content;
      } catch (err) {
        throw upstreamError("CORDIS", err);
      }
      return {
        total: content.header.total,
        page,
        items: (content.hits ?? []).map(({ source }) => ({ get_record: `cordis:${source.id}`, ...summary(source) })),
      };
    },
  );

  readTool(
    server,
    "cordis_get_project",
    "Projekt UE z CORDIS: cel, budżet, daty, konkurs, koordynator, uczestnicy z kwotami dofinansowania i lista rezultatów.",
    {
      id: z.string().trim().regex(/^\d{4,9}$/, "numer umowy, np. 101057404").describe("Numer umowy o dofinansowanie z cordis_search, np. 101057404."),
    },
    async ({ id }) => {
      const url = `${PORTAL}/project/id/${id}?format=json`;
      let project: Project;
      try {
        project = JSON.parse(await cachedFetch(env.CACHE_KV, makeCacheKey("cordis_get", { id }), url, {}, TTL)) as Project;
      } catch (err) {
        if ((err as Partial<CacheError>).status === 404) throw new InputError(`CORDIS: nie ma projektu ${id}.`);
        throw upstreamError("CORDIS", err);
      }
      const results = associationsOf(project, "result");
      return {
        id,
        ...summary(project),
        total_cost_eur: project.totalCost,
        grant_doi: project.identifiers?.grantDoi,
        keywords: project.keywords,
        objective: project.objective,
        calls: [...new Set(associationsOf(project, "call").map((call) => call.title))],
        programmes: associationsOf(project, "programme").map((programme) => `${programme.id}: ${programme.title}`),
        organizations: associationsOf(project, "organization").map((organization) => ({
          name: organization.legalName,
          role: organization.attributes?.type,
          city: organization.address?.city,
          country: organization.address?.country,
          eu_contribution_eur: organization.attributes?.netEcContribution,
        })),
        results_total: results.length,
        results: results.slice(0, LISTED_RESULTS).map((result) => result.title),
      };
    },
  );
}
