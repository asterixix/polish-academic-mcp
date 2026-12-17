/**
 * Rejestr Urbanistyczny: miejscowe (MPZP) i ogólne (POG) plany zagospodarowania z usług WFS i WMS, bez klucza.
 * Rejestr nie obejmuje wszystkich gmin ani planów, więc pusty wynik nie znaczy, że planu nie ma.
 * Usługi: https://rejestr-urbanistyczny.gov.pl/uslugi-sieciowe/app-mpzp/wfs?service=WFS&request=GetCapabilities
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { cachedFetch, makeCacheKey } from "../cache.js";
import { decodeHtmlEntities } from "../extract.js";
import type { Env } from "../types.js";
import { chooseUnit } from "./bip.js";
import { InputError, readTool, upstreamError } from "./shared.js";

const BASE = "https://rejestr-urbanistyczny.gov.pl/uslugi-sieciowe";
const TTL = 86_400;
const KINDS = { mpzp: "MPZP", pog: "POG" } as const;
type Kind = keyof typeof KINDS;
const STATUSES = ["PrawnieWiazacyLubRealizowany", "WTrakciePrzyjmowania", "WOpracowaniu"];
const POINT = /^(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?)$/;
const PLAN_ID = /^PL\.ZIPPZP\.\d+_\d{2,7}-(MPZP|POG)_[\w.-]{1,200}$/;
const NOTE =
  "Rejestr Urbanistyczny nie obejmuje wszystkich gmin ani planów. Brak wyniku nie znaczy, że planu nie ma: sprawdź BIP gminy (bip_search) albo usługi mapowe gminy (gugik_find_services).";

const one = (re: RegExp, text: string) => {
  const value = re.exec(text)?.[1];
  return value === undefined ? undefined : decodeHtmlEntities(value).replace(/\s+/g, " ").trim();
};
const field = (m: string, name: string) => one(new RegExp(`<app-\\w+:${name}>([^<]*)<`), m);
const linkTitle = (m: string, name: string) => one(new RegExp(`<app-\\w+:${name} [^<>]{0,500}?xlink:title="([^"]*)"`), m);
const members = (xml: string) => xml.split("<wfs:member>").slice(1);

/** One plan act from a WFS member. */
function planAct(m: string, kind: Kind) {
  const id = one(/gml:id="([^"]*)"/, m) ?? "";
  return {
    id,
    rodzaj: KINDS[kind],
    title: field(m, "tytul"),
    alt_title: field(m, "tytulAlternatywny"),
    typ: linkTitle(m, "typPlanu"),
    status: linkTitle(m, "status"),
    obowiazuje_od: field(m, "obowiazujeOd"),
    obowiazuje_do: field(m, "obowiazujeDo"),
    get_record: `urbanistyka:${id}`,
  };
}

export function registerUrbanistykaTools(server: McpServer, env: Env): void {
  async function get(url: string): Promise<string> {
    try {
      return await cachedFetch(env.CACHE_KV, makeCacheKey("urbanistyka", { url }), url, {}, TTL);
    } catch (err) {
      throw upstreamError("Rejestr Urbanistyczny", err);
    }
  }
  const wfs = (kind: Kind, typ: string, params: Record<string, string>) =>
    get(`${BASE}/app-${kind}/wfs?${new URLSearchParams({ service: "WFS", version: "2.0.0", request: "GetFeature", typeNames: `app-${kind}:${typ}`, ...params })}`);

  /** Plans covering a point, from GetFeatureInfo; WMS 1.1.1 takes the bounding box as x (easting), y (northing). */
  async function atPoint(kind: Kind, x: number, y: number) {
    const layers = STATUSES.map((s) => `APP.${KINDS[kind]}.${s}`).join(",");
    const params = new URLSearchParams({
      SERVICE: "WMS", VERSION: "1.1.1", REQUEST: "GetFeatureInfo", LAYERS: layers, QUERY_LAYERS: layers, STYLES: "", SRS: "EPSG:2180",
      BBOX: `${x - 1},${y - 1},${x + 1},${y + 1}`, WIDTH: "3", HEIGHT: "3", X: "1", Y: "1", FORMAT: "image/png", INFO_FORMAT: "application/json", FEATURE_COUNT: "20",
    });
    const data = JSON.parse(await get(`${BASE}/wms-${kind}/wms?${params}`)) as { features?: { properties?: Record<string, string> }[] };
    return (data.features ?? []).map(({ properties: p = {} }) => ({
      id: p.Identyfikator,
      rodzaj: KINDS[kind],
      title: p["Tytuł"],
      alt_title: p["Tytuł alternatywny"] || undefined,
      typ: p["Typ APP"],
      status: p.Status,
      obowiazuje_od: p["Wersja obowiązuje od"],
      url: p["Link do Rejestru Urbanistycznego"],
      get_record: `urbanistyka:${p.Identyfikator}`,
    }));
  }

  readTool(
    server,
    "urbanistyka_search",
    "Plany miejscowe (MPZP) i ogólne (POG) z Rejestru Urbanistycznego: plany gminy, powiatu lub województwa, plany obejmujące punkt z gugik_geocode albo plany o tytule zawierającym frazę. Rejestr nie obejmuje wszystkich gmin, więc pusty wynik nie oznacza braku planu.",
    {
      query: z.string().trim().min(3).max(200).optional().describe("Fragment tytułu planu lub uchwały, np. nazwa sołectwa albo ulicy."),
      jednostka: z.string().trim().min(2).max(100).optional().describe("Gmina, powiat lub województwo: nazwa albo kod TERYT."),
      punkt: z.string().trim().regex(POINT).optional().describe("Punkt „x,y” w układzie PUWG 1992 z gugik_geocode; zwraca plany obejmujące to miejsce."),
      rodzaj: z.enum(["mpzp", "pog"]).optional().describe("Tylko plany miejscowe (mpzp) albo ogólne (pog); domyślnie oba."),
      limit: z.number().int().min(1).max(20).default(10).describe("Najwięcej planów każdego rodzaju."),
    },
    async ({ query, jednostka, punkt, rodzaj, limit }) => {
      if (!query && !jednostka && !punkt) throw new InputError("Rejestr Urbanistyczny: podaj jednostka, punkt albo query.");
      const kinds: Kind[] = rodzaj ? [rodzaj] : ["mpzp", "pog"];
      const point = punkt ? POINT.exec(punkt) : null;
      if (point) {
        const items = (await Promise.all(kinds.map((k) => atPoint(k, Number(point[1]), Number(point[2]))))).flat();
        return { punkt, items, uwaga: NOTE };
      }
      const unit = jednostka ? chooseUnit(jednostka, "Rejestr Urbanistyczny") : undefined;
      const prefix = unit && unit[0].slice(0, unit[2] === "W" ? 2 : unit[2] === "P" ? 4 : 6);
      const results = await Promise.all(
        kinds.map(async (kind) => {
          const p = `app-${kind}`;
          const filters = [
            prefix && `"${p}:idIIP/${p}:Identyfikator/${p}:przestrzenNazw" LIKE '%/${prefix}%-${KINDS[kind]}'`,
            // CQL string literal: a quote is escaped by doubling it.
            query && `"${p}:tytul" ILIKE '%${query.replaceAll("'", "''")}%'`,
          ].filter(Boolean);
          const xml = await wfs(kind, "AktPlanowaniaPrzestrzennego", { count: String(limit), sortBy: `${p}:obowiazujeOd DESC`, cql_filter: filters.join(" AND ") });
          return { kind, total: Number(one(/numberMatched="(\d+)"/, xml) ?? 0), items: members(xml).map((m) => planAct(m, kind)) };
        }),
      );
      return {
        jednostka: unit ? `${unit[0]} ${unit[1]}` : undefined,
        total: Object.fromEntries(results.map((r) => [r.kind, r.total])),
        items: results.flatMap((r) => r.items),
        uwaga: NOTE,
      };
    },
  );

  readTool(
    server,
    "urbanistyka_get",
    "Plan z Rejestru Urbanistycznego po identyfikatorze z urbanistyka_search: tytuł, status, daty oraz uchwały z numerem w dzienniku urzędowym i linkami do PDF.",
    {
      id: z.string().trim().min(10).max(260).describe("Identyfikator planu z urbanistyka_search, np. PL.ZIPPZP.2245_120616-MPZP_P46-2022_20261005T181721."),
    },
    async ({ id: raw }) => {
      const id = raw.replace(/^urbanistyka:/, "");
      const match = PLAN_ID.exec(id);
      if (!match) throw new InputError(`Rejestr Urbanistyczny: „${raw}” nie jest identyfikatorem planu z urbanistyka_search.`);
      const kind: Kind = match[1] === "POG" ? "pog" : "mpzp";
      const act = members(await wfs(kind, "AktPlanowaniaPrzestrzennego", { resourceId: id }))[0];
      if (!act) throw new InputError(`Rejestr Urbanistyczny: nie ma planu ${id}.`);
      // Linked resolutions: the href path after /DokumentFormalny/ is the document's gml:id with "/" for "_".
      const refs = [...act.matchAll(/<app-\w+:(\w+) [^<>]{0,300}?xlink:href="[^"<>]*\/DokumentFormalny\/([^"<>]+)"/g)]
        .slice(0, 20)
        .map(([, relation, path]) => ({ relation, id: path.replaceAll("/", "_") }));
      const docs = refs.length ? members(await wfs(kind, "DokumentFormalny", { resourceId: refs.map((r) => r.id).join(",") })) : [];
      return {
        ...planAct(act, kind),
        get_record: undefined,
        dokumenty: docs.map((d) => {
          const docId = one(/gml:id="([^"]*)"/, d);
          return {
            relacja: refs.find((r) => r.id === docId)?.relation,
            title: field(d, "tytul"),
            numer: field(d, "numerIdentyfikacyjny"),
            data: one(/<gco:Date>([^<]*)</, d),
            wejscie_w_zycie: field(d, "dataWejsciaWZycie"),
            linki: [...d.matchAll(/<app-\w+:lacze>([^<]*)</g)].map(([, url]) => decodeHtmlEntities(url).trim()),
          };
        }),
        uwaga: "Uchwałę z linku do BIP gminy albo dziennika urzędowego otworzysz przez get_record z tym adresem.",
      };
    },
  );
}
