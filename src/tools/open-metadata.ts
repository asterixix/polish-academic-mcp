/**
 * Open registries used by the hosted server for repositories whose own site answers Workers with a bot check.
 * DataCite holds the metadata each repository sends when it registers a DOI; OpenAlex harvests PPM. Both are CC0.
 * Docs: https://support.datacite.org/docs/api, https://developers.openalex.org
 */
import { cachedFetch, makeCacheKey, type CacheError } from "../cache.js";
import type { Env } from "../types.js";
import { InputError, upstreamError } from "./shared.js";

const DATACITE = "https://api.datacite.org/dois";
const OPENALEX = "https://api.openalex.org/works";
const PPM_SOURCE = "https://openalex.org/S7407055462";
const PPM_PAGE = 20;
const TTL = 86_400;

type DataciteRecord = {
  attributes: {
    doi: string;
    url?: string;
    titles?: { title: string }[];
    creators?: { name: string; affiliation?: string[] }[];
    publicationYear?: number;
    descriptions?: { description: string }[];
    subjects?: { subject: string }[];
    rightsList?: { rights?: string; rightsUri?: string }[];
    relatedIdentifiers?: { relationType: string; relatedIdentifier: string }[];
    fundingReferences?: { funderName: string; awardNumber?: string }[];
    version?: string;
  };
  relationships?: { client?: { data?: { id?: string } } };
};

const dataciteNote = "Metadane z rejestru DataCite. Pliki i pełny opis są na stronie zbioru (url).";

/** DataCite lowercases DOIs, but Dataverse looks them up case-sensitively; the landing page keeps the original. */
const originalDoi = (a: DataciteRecord["attributes"]) => a.url?.match(/persistentId=doi:([^&]+)/)?.[1] ?? a.doi;

export async function dataciteSearch(env: Env, client: string, query: string, limit: number, offset: number) {
  // Punctuation is syntax in this search; a stray bracket or slash is a 400.
  const words = query.match(/[\p{L}\p{N}][\p{L}\p{N}-]*/gu)?.join(" ");
  if (!words) throw new InputError("Podaj słowa kluczowe.");
  const page = Math.floor(offset / limit) + 1;
  const url = `${DATACITE}?${new URLSearchParams({
    "client-id": client,
    query: words,
    "page[size]": String(limit),
    "page[number]": String(page),
    "disable-facets": "true",
  })}`;
  const text = await cachedFetch(env.CACHE_KV, makeCacheKey("datacite", { url }), url, {}, TTL).catch((err: unknown) => {
    throw upstreamError("DataCite", err);
  });
  const data = JSON.parse(text) as { data: DataciteRecord[]; meta: { total: number } };
  return {
    total: data.meta.total,
    start: (page - 1) * limit,
    note: dataciteNote,
    items: data.data.map(({ attributes: a }) => ({
      doi: originalDoi(a),
      title: a.titles?.[0]?.title,
      authors: a.creators?.map((c) => c.name),
      year: a.publicationYear,
      description: a.descriptions?.[0]?.description.slice(0, 300),
      url: a.url,
    })),
  };
}

export async function dataciteRecord(env: Env, client: string, doi: string) {
  const url = `${DATACITE}/${encodeURIComponent(doi)}`;
  const missing = () => new InputError(`W rejestrze DataCite nie ma zbioru ${doi} z tego repozytorium. Podaj DOI z wyników wyszukiwania.`);
  const text = await cachedFetch(env.CACHE_KV, makeCacheKey("datacite", { url }), url, {}, TTL).catch((err: unknown) => {
    throw (err as Partial<CacheError>)?.status === 404 ? missing() : err;
  });
  const { attributes: a, relationships } = (JSON.parse(text) as { data: DataciteRecord }).data;
  if (relationships?.client?.data?.id !== client) throw missing();
  return {
    doi: originalDoi(a),
    url: a.url,
    title: a.titles?.map((t) => t.title).join(" / "),
    authors: a.creators?.map((c) => ({ name: c.name, affiliation: c.affiliation })),
    year: a.publicationYear,
    version: a.version,
    descriptions: a.descriptions?.map((d) => d.description),
    subjects: a.subjects?.map((s) => s.subject),
    licenses: a.rightsList,
    related: a.relatedIdentifiers,
    funding: a.fundingReferences,
    note: dataciteNote,
  };
}

type Work = {
  doi: string | null;
  title: string | null;
  type: string;
  publication_date?: string;
  language?: string;
  authorships?: { author: { display_name: string } }[];
  locations: { source: { id: string } | null; landing_page_url: string | null; pdf_url: string | null; raw_source_name?: string }[];
  open_access?: { oa_url: string | null };
  keywords?: { display_name: string }[];
  abstract_inverted_index?: Record<string, number[]> | null;
};

const PPM_TYPES: Record<string, string> = { publication: "", phd: "dissertation", researchdata: "dataset" };
const openalexNote = "Metadane z OpenAlex, który zbiera rekordy PPM. Aktualna karta jest na stronie PPM (url).";

async function openalex(env: Env, params: Record<string, string>) {
  const key = env.OPENALEX_API_KEY?.trim();
  if (!key) throw new InputError("PPM na serwerze zdalnym wymaga klucza OPENALEX_API_KEY. W wersji lokalnej działa bez klucza.");
  const url = `${OPENALEX}?${new URLSearchParams({
    ...params,
    select: "doi,title,type,publication_date,language,authorships,locations,open_access,keywords,abstract_inverted_index",
  })}`;
  const headers = { Authorization: `Bearer ${key}` };
  const text = await cachedFetch(env.CACHE_KV, makeCacheKey("openalex", { url }), url, { headers }, TTL);
  return JSON.parse(text) as { meta: { count: number }; results: Work[] };
}

/** OpenAlex merges copies of one work, so a work can have several PPM cards; the first one is enough. */
function ppmCard(work: Work, wanted = "") {
  const cards = work.locations.filter((l) => l.source?.id === PPM_SOURCE && l.landing_page_url);
  const card = cards.find((l) => l.landing_page_url?.includes(wanted)) ?? cards[0];
  const id = card?.landing_page_url?.match(/\/info\/([\w-]+\/[\w-]+)/)?.[1];
  return {
    id,
    title: work.title,
    entity_type: id?.split("/")[0],
    authors: work.authorships?.map((a) => a.author.display_name),
    publication_date: work.publication_date,
    journal_or_book: card?.raw_source_name,
    doi: work.doi?.replace("https://doi.org/", "") ?? null,
    url: card?.landing_page_url,
  };
}

export async function openalexPpmSearch(env: Env, query: string, resourceType: string, institution: string | undefined, page: number) {
  const type = PPM_TYPES[resourceType];
  if (type === undefined) {
    throw new InputError(`Na serwerze zdalnym PPM ma tylko typy: ${Object.keys(PPM_TYPES).join(", ")}. Pozostałe działają w wersji lokalnej.`);
  }
  const data = await openalex(env, {
    filter: `locations.source.id:${PPM_SOURCE.split("/").pop()}${type && `,type:${type}`}`,
    search: query,
    per_page: String(PPM_PAGE),
    page: String(page),
  });
  const prefix = institution?.trim().toUpperCase();
  const items = data.results.map((w) => ppmCard(w, prefix && `/${prefix}`));
  return {
    query,
    resource_type: resourceType,
    page,
    total_hint: data.meta.count,
    note: prefix ? `${openalexNote} Filtr uczelni działa w obrębie strony wyników.` : openalexNote,
    items: prefix ? items.filter((i) => i.id?.split("/")[1].toUpperCase().startsWith(prefix)) : items,
  };
}

export async function openalexPpmRecord(env: Env, id: string) {
  const path = id.trim().match(/([\w-]+\/[\w-]+)\/?(?:\?.*)?$/)?.[1];
  if (!path) throw new InputError("Podaj identyfikator z ppm_search razem z typem, np. article/WUM44b36c82947242c3aa2a7188ce744b98.");
  const data = await openalex(env, { filter: `locations.landing_page_url:https://ppm.edu.pl/info/${path}/` });
  const work = data.results[0];
  if (!work) throw new InputError(`OpenAlex nie ma rekordu PPM ${path}. Karta: https://ppm.edu.pl/info/${path}/`);
  const words = Object.entries(work.abstract_inverted_index ?? {}).flatMap(([word, at]) => at.map((i) => [i, word] as const));
  return {
    ...ppmCard(work, path),
    language: work.language,
    keywords: work.keywords?.map((k) => k.display_name),
    abstract: words.sort((a, b) => a[0] - b[0]).map(([, word]) => word).join(" ") || null,
    open_access_url: work.open_access?.oa_url ?? null,
    note: openalexNote,
  };
}
