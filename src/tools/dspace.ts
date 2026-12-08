/**
 * University repositories running DSpace 7+, one adapter for all of them, no key.
 * Docs: https://github.com/DSpace/RestContract
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import { toToolErrorText } from "../tool-error-handling.js";
import type { Env } from "../types.js";
import { readTool, upstreamError } from "./shared.js";

const TTL = 86_400;

const HOSTS = {
  uw: "repozytorium.uw.edu.pl",
  kul: "repozytorium.kul.pl",
  ur: "repozytorium.ur.edu.pl",
  umk: "repozytorium.umk.pl",
  pollub: "rock.pollub.pl",
  p_lodz: "repozytorium.p.lodz.pl",
} as const;
type Repo = keyof typeof HOSTS;
const REPOS = Object.keys(HOSTS) as [Repo, ...Repo[]];
const RECORD_ID = new RegExp(`^(${REPOS.join("|")})/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$`);

type Item = { uuid: string; handle?: string; metadata: Record<string, { value: string }[]> };
type Bitstream = { name: string; sizeBytes?: number; _links: { content: { href: string } } };

export function registerDspaceTools(server: McpServer, env: Env): void {
  async function get<T>(repo: Repo, path: string, signal?: AbortSignal): Promise<T> {
    const url = `https://${HOSTS[repo]}/server/api/${path}`;
    const options = { headers: { Accept: "application/json" }, signal };
    return JSON.parse(await cachedFetch(env.CACHE_KV, makeCacheKey("dspace", { url }), url, options, TTL)) as T;
  }

  readTool(
    server,
    "dspace_search",
    "Wyszukuje publikacje i prace w repozytoriach uczelni: Uniwersytet Warszawski (uw), KUL (kul), Uniwersytet Rzeszowski (ur), UMK (umk), Politechnika Lubelska (pollub) i Politechnika Łódzka (p_lodz). Bez parametru repozytorium przeszukuje wszystkie naraz.",
    {
      query: z.string().trim().min(2).max(300).describe("Słowa z tytułu, autora, streszczenia lub pełnego tekstu."),
      repozytorium: z.enum(REPOS).optional().describe("Jedno repozytorium; domyślnie wszystkie."),
      limit: z.number().int().min(1).max(50).default(12).describe("Liczba wyników, przy wszystkich repozytoriach dzielona po równo."),
      page: z.number().int().min(1).default(1).describe("Numer strony wyników, od 1."),
    },
    async ({ query, repozytorium, limit, page }) => {
      const repos = repozytorium ? [repozytorium] : REPOS;
      const params = new URLSearchParams({
        query,
        dsoType: "item",
        size: String(Math.ceil(limit / repos.length)),
        page: String(page - 1),
      });
      // One unreachable repository must not hold up the others; below the router's 8 s fan-out deadline.
      const signal = repozytorium ? undefined : AbortSignal.timeout(7_000);
      const settled = await Promise.allSettled(
        repos.map((repo) =>
          get<{
            _embedded: {
              searchResult: { page: { totalElements: number }; _embedded: { objects: { _embedded: { indexableObject: Item } }[] } };
            };
          }>(repo, `discover/search/objects?${params}`, signal),
        ),
      );
      const totals: Record<string, number> = {};
      const errors: Record<string, string> = {};
      const items = settled.flatMap((result, i) => {
        const repo = repos[i];
        if (result.status === "rejected") {
          errors[repo] = toToolErrorText(result.reason);
          return [];
        }
        const found = result.value._embedded.searchResult;
        totals[repo] = found.page.totalElements;
        return found._embedded.objects.map(({ _embedded: { indexableObject: item } }) => {
          const values = (field: string) => item.metadata[field]?.map((v) => v.value);
          return {
            get_record: `dspace:${repo}/${item.uuid}`,
            title: values("dc.title")?.[0],
            authors: values("dc.contributor.author"),
            date: values("dc.date.issued")?.[0],
            type: values("dc.type")?.[0],
            url: values("dc.identifier.uri")?.[0] ?? `https://${HOSTS[repo]}/handle/${item.handle}`,
          };
        });
      });
      if (settled.every((result) => result.status === "rejected")) throw (settled[0] as PromiseRejectedResult).reason;
      return { totals, errors: Object.keys(errors).length ? errors : undefined, items };
    },
  );

  readTool(
    server,
    "dspace_get_item",
    "Pełne metadane pozycji z repozytorium uczelni i adresy jej plików.",
    { id: z.string().regex(RECORD_ID, "np. uw/<uuid>").describe("Identyfikator z dspace_search: repozytorium/UUID.") },
    async ({ id }) => {
      const [, repo, uuid] = RECORD_ID.exec(id) as unknown as [string, Repo, string];
      let item: Item;
      try {
        item = await get<Item>(repo, `core/items/${uuid}`);
      } catch (err) {
        throw upstreamError("Repozytorium", err);
      }
      // The provenance field carries names and e-mail addresses of the depositors.
      const metadata = Object.fromEntries(
        Object.entries(item.metadata)
          .filter(([field]) => field !== "dc.description.provenance")
          .map(([field, values]) => [field, values.length === 1 ? values[0].value : values.map((v) => v.value)]),
      );
      const files = await get<{
        _embedded: { bundles: { name: string; _embedded: { bitstreams: { _embedded: { bitstreams: Bitstream[] } } } }[] };
      }>(repo, `core/items/${uuid}/bundles?embed=bitstreams`).then(
        (data) =>
          data._embedded.bundles
            .filter((bundle) => bundle.name === "ORIGINAL")
            .flatMap((bundle) => bundle._embedded.bitstreams._embedded.bitstreams)
            .map((b) => ({ name: b.name, size_bytes: b.sizeBytes, url: b._links.content.href })),
        (err) => toToolErrorText(err),
      );
      return { url: `https://${HOSTS[repo]}/handle/${item.handle}`, metadata, files };
    },
  );
}
