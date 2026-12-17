/**
 * BIP: the public information bulletins of all 2825 local governments (census in
 * src/jst-index.ts) and of the institutions in the national BIP register.
 * Read live, one unit at a time; nothing is indexed and document text is not cached.
 * Only hosts from the census and the register are read, and robots.txt is honoured.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { blockedMessage, cachedFetch, FETCH_TIMEOUT_MS, isBlockPage, makeCacheKey, readBodyCapped } from "../cache.js";
import { decodeBufferWithCharset, fetchAndParseUrl } from "../content-fetcher.js";
import { decodeHtmlEntities, extractCompactHtml, stripTags, upToLastClose } from "../extract.js";
import { BIP_REGISTER_HOSTS, JST, JST_INDEX_DATE, type JstRow } from "../jst-index.js";
import { robotsAllows } from "../robots.js";
import { fetchSourceUrl } from "../source-url.js";
import type { Env } from "../types.js";
import { fold, InputError, readTool } from "./shared.js";

const UA = "Mozilla/5.0 (compatible; PAMCP; +https://pamcp.pl/connectors)";
const REGISTER_API = "https://aplikacje.gov.pl/app/bip-back/api/subjects";
const SEARCH_TTL = 3600;
const MAX_PAGE_BYTES = 5_000_000;

const TYPES: Record<string, string> = {
  GM: "gmina miejska",
  GW: "gmina wiejska",
  GMW: "gmina miejsko-wiejska",
  MNP: "miasto na prawach powiatu",
  P: "powiat",
  W: "województwo",
  dzielnica: "dzielnica Warszawy",
};

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
};

const BY_TERYT = new Map(JST.map((row) => [row[0], row]));
const PLATFORM_BY_HOST = new Map(JST.filter((row) => row[3]).map((row) => [hostOf(row[3]), row[4]]));
const JST_HOSTS = new Set(JST.flatMap((row) => [hostOf(row[3]), hostOf(row[5])]).filter(Boolean));

/** Hosts of the census and the register: the only ones bip_get and get_record read for BIP. */
export function isBipHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^www\./, "");
  return JST_HOSTS.has(host) || BIP_REGISTER_HOSTS.has(host);
}

type Link = { url: string; label: string };

/** Same-site links with a readable label, in page order. */
function pageLinks(html: string, base: string): Link[] {
  const out: Link[] = [];
  const seen = new Set<string>();
  const self = new URL(base);
  self.hash = "";
  const anchors = upToLastClose(html, /<\/a>/gi).matchAll(/<a\b[^<>]*?\bhref\s*=\s*["']([^"']+)["'][^>]{0,2000}>([\s\S]*?)<\/a>/gi);
  for (const [, href, inner] of anchors) {
    let url: URL;
    try {
      url = new URL(decodeHtmlEntities(href.trim()), base);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(url.protocol) || hostOf(url.href) !== hostOf(base)) continue;
    url.hash = "";
    // extranet puts "[ID:956]" and the address itself in the link text.
    const label = decodeHtmlEntities(stripTags(inner)).replace(/\[ID:\d+\]|https?:\/\/\S+/g, " ").replace(/\s+/g, " ").trim();
    if (label.length < 3 || /^(?:przejdź|skocz|pomiń)\b/i.test(label) || url.href === self.href || seen.has(url.href)) continue;
    seen.add(url.href);
    out.push({ url: url.href, label });
  }
  return out;
}

const enc = encodeURIComponent;

/**
 * Search pages of the platforms that passed live tests; `result` is the shape of a result link.
 * Links that are also on the home page (menus, footers) are not results.
 */
type Platform = {
  request: (base: URL, query: string, home: string) => { url: string; init?: RequestInit } | null;
  /** Shape of a result link. */
  result?: RegExp;
  /** Without `result`: results follow this marker, and links back to the search page are paging. */
  start?: RegExp;
};

const HTML_PLATFORMS: Record<string, Platform> = {
  intermedia: {
    request: (base, query) => ({
      url: `${base.origin}/?find=1`,
      init: {
        method: "POST",
        body: new URLSearchParams({ "fpack[fraza]": query, "fpack[dataod]": "1970-01-01", "fpack[datado]": new Date().toISOString().slice(0, 10) }),
      },
    }),
    result: /[?&]cid=\d+/,
  },
  lubelskie: { request: (base, query) => ({ url: `${base.origin}/index.php?id=szukaj&pattern=${enc(query.slice(0, 50))}&dokumenty=on` }), result: /document_id=\d+/ },
  logonet: { request: (base, query) => ({ url: `${base.origin}/wyszukiwarka?opcja=szukaj&fraza=${enc(query)}` }), result: /\/wiadomosc\/\d+/ },
  bipnet: { request: (base, query) => ({ url: `${base.origin}/wyszukiwanie?searchPhrase=${enc(query)}&size=50&page=0&sortBy=0&lang=PL` }), result: /\/artykuly\/\d+/ },
  extranet: { request: (base, query) => ({ url: `${base.origin}/redir,szukaj?szukaj_wyniki=1&szukaj=${enc(query)}` }), start: /class="szukaj_wyniki"/ },
  finn: { request: (base, query) => ({ url: `${base.origin}/wyszukiwarka?searchText=${enc(query)}` }), result: /\/bipkod\/\d+/ },
  netkoncept: {
    // The search page number differs per site; the home page form names it.
    request: (base, query, home) => {
      const action = /action\s*=\s*["']([^"']*?wyniki-wyszukiwania\.html)\s*["']/i.exec(home)?.[1];
      return action ? { url: `${new URL(action.trim(), base).href}?Key=${enc(query)}` } : null;
    },
    result: /[?&]searchKey=/,
  },
  smartsite: { request: (base, query) => ({ url: `${base.origin}/cms/search?q=${enc(query)}` }), start: /liczba wyników wyszukiwania/i },
};

const SEARCHABLE = new Set(["madkom", ...Object.keys(HTML_PLATFORMS)]);
const NO_RESULTS = /nie znaleziono|nie odnaleziono|brak (?:wynik|dokument|pozycji)|liczba znalezionych pozycji:\s*0\b|0 wynik|nie ma wynik/i;
const TOO_MANY = /lista wyników jest zbyt długa|zawęzić kryteria/i;
const TOTAL = /(?:znaleziono stron|odnalezionych wyników|liczba wyników wyszukiwania|pasujących wyników|liczba znalezionych pozycji)\D{0,20}?(\d+(?:[ \u00a0]\d{3}(?!\d))*)/i;

function unitInfo(row: JstRow) {
  const [teryt, name, type, bip, platform, www, wordpress, smup] = row;
  const powiat = type === "P" || type === "W" || type === "MNP" ? undefined : BY_TERYT.get(`${teryt.slice(0, 4)}000`)?.[1];
  return {
    teryt,
    name,
    type: TYPES[type] ?? type,
    powiat,
    wojewodztwo: type === "W" ? undefined : BY_TERYT.get(`${teryt.slice(0, 2)}00000`)?.[1],
    bip: bip || undefined,
    bip_search: bip ? SEARCHABLE.has(platform) : undefined,
    www: www || undefined,
    www_search: wordpress === 1 || undefined,
    smup_id: smup || undefined,
  };
}

const TYPE_WORDS: [RegExp, string[]][] = [
  [/^(?:powiat|starostwo(?: powiatowe)?)\s+/, ["P"]],
  [/^(?:wojewodztwo|urzad marszalkowski(?: wojewodztwa)?)\s+/, ["W"]],
  [/^(?:miasto|urzad miasta)\s+/, ["GM", "MNP", "GMW"]],
  [/^(?:gmina|urzad gminy|urzad miasta i gminy|wojt gminy)\s+/, ["GW", "GMW", "GM"]],
  [/^dzielnica\s+/, ["dzielnica"]],
];

/** Units matching a TERYT prefix or a name; exact names first. */
function findUnits(query: string): JstRow[] {
  const q = query.trim();
  if (/^\d{2,7}$/.test(q)) return JST.filter((row) => row[0].startsWith(q));
  let name = fold(q).replace(/\s+/g, " ");
  let types: string[] | undefined;
  for (const [re, t] of TYPE_WORDS) {
    if (re.test(name)) {
      name = name.replace(re, "");
      types = t;
      break;
    }
  }
  const pool = types ? JST.filter((row) => types.includes(row[2])) : JST;
  const folded = (row: JstRow) => fold(row[1]).replace(/^(powiat|wojewodztwo) /, "");
  const exact = pool.filter((row) => folded(row) === name || fold(row[1]) === name);
  return exact.length ? exact : pool.filter((row) => folded(row).includes(name));
}

/** The one census unit for a name or TERYT; several or none raise an InputError naming the source. */
export function chooseUnit(jednostka: string, source = "BIP"): JstRow {
  const found = findUnits(jednostka);
  if (found.length === 1) return found[0];
  if (!found.length) {
    throw new InputError(`${source}: nie znaleziono jednostki „${jednostka}” w spisie ${JST_INDEX_DATE}. Podaj nazwę gminy, powiatu lub województwa albo kod TERYT (bip_find_institution).`);
  }
  const list = found.slice(0, 12).map((row) => {
    const info = unitInfo(row);
    return `${info.teryt} ${info.name} (${info.type}${info.powiat ? `, ${info.powiat}` : ""}${info.wojewodztwo ? `, ${info.wojewodztwo}` : ""})`;
  });
  throw new InputError(`${source}: „${jednostka}” pasuje do ${found.length} jednostek. Podaj kod TERYT jako jednostka: ${list.join("; ")}${found.length > 12 ? "; …" : ""}`);
}

export function registerBipTools(server: McpServer, env: Env): void {
  /** A page of an allowed host, decoded with its charset. Search pages are cached for an hour, documents not at all. */
  async function getPage(url: string, init: RequestInit = {}, ttl = SEARCH_TTL): Promise<{ text: string; url: string }> {
    if (!(await robotsAllows(env.CACHE_KV, url, isBipHost))) {
      throw new InputError(`BIP: robots.txt strony nie pozwala czytać ${url}. Otwórz adres w przeglądarce.`);
    }
    const key = makeCacheKey("bip_page", { url, body: init.body?.toString() });
    const cached = ttl > 0 ? await env.CACHE_KV.get(key) : null;
    if (cached !== null) return JSON.parse(cached) as { text: string; url: string };
    const { response, url: finalUrl } = await fetchSourceUrl(url, isBipHost, {
      ...init,
      headers: { "User-Agent": UA, Accept: "text/html,application/json;q=0.9,*/*;q=0.8" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new InputError(`BIP: HTTP ${response.status} pod adresem ${finalUrl}`);
    }
    const { buf, truncated } = await readBodyCapped(response, MAX_PAGE_BYTES);
    if (truncated) throw new InputError(`BIP: strona ma ponad 5 MB, nie odczytano jej: ${finalUrl}`);
    const text = decodeBufferWithCharset(buf, response.headers.get("content-type") ?? "");
    if (isBlockPage(text)) throw new InputError(blockedMessage(finalUrl));
    const page = { text, url: finalUrl };
    if (ttl > 0) env.CACHE_KV.put(key, JSON.stringify(page), { expirationTtl: ttl }).catch(() => {});
    return page;
  }

  async function searchMadkom(row: JstRow, query: string, limit: number) {
    const base = new URL(row[3]);
    // On bip.malopolska.pl the unit is the first path segment; elsewhere the site is one unit.
    const context = base.hostname === "bip.malopolska.pl" ? base.pathname.split("/")[1] || "default" : "default";
    const url = `${base.origin}/api/contexts/${enc(context)}/articles?s=${enc(query)}&limit=${limit}&offset=0`;
    const data = JSON.parse((await getPage(url)).text) as {
      total?: number;
      elements?: { id: string; link: string; title: string; date?: string; isArchive?: boolean; menu?: { name?: string; contextFriendlyUrl?: string } }[];
    };
    const items = [];
    for (const element of data.elements ?? []) {
      const articleUrl = `${base.origin}/${element.link}`;
      // Madkom lists articles withdrawn for privacy in robots.txt under this form of the address.
      const robotsForm = `${base.origin}/${element.menu?.contextFriendlyUrl ?? context}/Article/get/id,${element.id}.html`;
      if (!(await robotsAllows(env.CACHE_KV, articleUrl, isBipHost)) || !(await robotsAllows(env.CACHE_KV, robotsForm, isBipHost))) continue;
      items.push({
        title: element.title.replace(/\s+/g, " ").trim(),
        date: element.date?.slice(0, 10),
        section: element.menu?.name,
        archived: element.isArchive || undefined,
        url: articleUrl,
        get_record: `bip:${articleUrl}`,
      });
    }
    return { total: data.total, search_url: url, items };
  }

  async function searchHtml(row: JstRow, query: string, limit: number) {
    const platform = HTML_PLATFORMS[row[4]];
    const home = await getPage(row[3]);
    const request = platform.request(new URL(home.url), query, home.text);
    if (!request) return null;
    const page = await getPage(request.url, request.init);
    const onHome = new Set(pageLinks(home.text, home.url).map((link) => link.url));
    const searchPath = new URL(page.url).pathname;
    const start = platform.start?.exec(page.text)?.index;
    const block = platform.start ? (start === undefined ? "" : page.text.slice(start)) : page.text;
    const items = pageLinks(block, page.url)
      .filter((link) => !onHome.has(link.url) && (platform.result ? platform.result.test(link.url) : new URL(link.url).pathname !== searchPath))
      .slice(0, limit)
      .map((link) => ({ title: link.label, url: link.url, get_record: `bip:${link.url}` }));
    const text = stripTags(page.text);
    const total = Number(TOTAL.exec(text)?.[1].replace(/\D/g, "") ?? NaN);
    const note = items.length
      ? undefined
      : TOO_MANY.test(text)
        ? "Wyszukiwarka BIP prosi o węższą frazę: wyników jest za dużo."
        : NO_RESULTS.test(text) || total === 0
          ? "Wyszukiwarka BIP nie znalazła wyników."
          : "Nie rozpoznano strony wyników; otwórz search_url albo przejrzyj menu przez bip_get.";
    return { total: Number.isNaN(total) ? undefined : total, search_url: request.url, items, note };
  }

  async function menu(row: JstRow, limit: number) {
    const home = await getPage(row[3]);
    return {
      note: `Ta strona BIP (${row[4] || "platforma nierozpoznana"}) nie ma wyszukiwarki obsługiwanej przez PAMCP, więc nie szukano w treści. Poniżej menu strony głównej; otwórz dział przez bip_get.`,
      items: pageLinks(home.text, home.url).slice(0, Math.max(limit, 60)).map((link) => ({ title: link.label, url: link.url, get_record: `bip:${link.url}` })),
    };
  }

  readTool(
    server,
    "bip_search",
    [
      "Szuka w Biuletynie Informacji Publicznej jednej gminy, powiatu lub województwa (spis 2825 jednostek samorządu).",
      "Wyszukiwarki 9 platform BIP obsługują ok. 44% jednostek; dla pozostałych narzędzie zwraca menu strony głównej i nie szuka w treści.",
      "gdzie=www szuka na stronie internetowej urzędu, jeśli stoi na WordPressie. Wynik prowadzi do bip_get.",
    ].join(" "),
    {
      query: z.string().trim().min(3).max(200).describe("Szukana fraza, np. odpady komunalne, przetarg, uchwała budżetowa."),
      jednostka: z.string().trim().min(2).max(120).describe("Nazwa gminy, miasta, powiatu lub województwa albo kod TERYT (7 cyfr), np. Zabierzów, powiat krakowski, 1206162."),
      gdzie: z.enum(["bip", "www"]).default("bip").describe("bip: Biuletyn Informacji Publicznej; www: strona internetowa urzędu (tylko WordPress)."),
      limit: z.number().int().min(1).max(50).default(10).describe("Maksymalna liczba wyników."),
    },
    async ({ query, jednostka, gdzie, limit }) => {
      const row = chooseUnit(jednostka);
      const unit = unitInfo(row);
      if (gdzie === "www") {
        if (!row[6] || !row[5]) throw new InputError(`BIP: strona www jednostki ${unit.name} nie ma wyszukiwarki dostępnej dla programów. Szukaj z gdzie=bip.`);
        const url = `${new URL(row[5]).origin}/wp-json/wp/v2/search?search=${enc(query)}&per_page=${limit}`;
        const found = JSON.parse((await getPage(url)).text) as { title?: string; url?: string; subtype?: string }[];
        return {
          unit,
          search_url: url,
          items: found
            .filter((item) => item.url && isBipHost(hostOf(item.url)))
            .map((item) => ({ title: decodeHtmlEntities(item.title ?? ""), type: item.subtype, url: item.url, get_record: `bip:${item.url}` })),
        };
      }
      if (!row[3]) throw new InputError(`BIP: spis nie zna adresu BIP jednostki ${unit.name}${unit.www ? `; strona www: ${unit.www}` : ""}.`);
      if (row[4] === "madkom") return { unit, platform: row[4], ...(await searchMadkom(row, query, limit)) };
      const found = HTML_PLATFORMS[row[4]] ? await searchHtml(row, query, limit) : null;
      return { unit, platform: row[4] || undefined, ...(found ?? (await menu(row, limit))) };
    },
  );

  readTool(
    server,
    "bip_find_institution",
    [
      "Znajduje jednostkę samorządu (nazwa lub TERYT) w spisie z adresem BIP, stroną www, platformą BIP i identyfikatorem SMUP,",
      "a szkoły, ośrodki, spółki i inne instytucje w krajowym rejestrze BIP (aplikacje.gov.pl). Adres z wyniku czyta bip_get.",
    ].join(" "),
    {
      query: z.string().trim().min(2).max(120).describe("Nazwa jednostki lub instytucji albo kod TERYT, np. Zabierzów, Szkoła Podstawowa Zabierzów, 1206."),
      limit: z.number().int().min(1).max(50).default(10).describe("Maksymalna liczba wyników z każdej części."),
    },
    async ({ query, limit }) => {
      const units = findUnits(query).slice(0, limit).map(unitInfo);
      const isCode = /^\d{7}$/.test(query.trim());
      const words = fold(query).split(/\s+/).filter((word) => word.length >= 3);
      // The register matches one word at a time (prefix); the other words filter here.
      const key = isCode ? "" : [...words].sort((a, b) => b.length - a.length)[0];
      let register: { name: string; path?: string; bip?: string }[] = [];
      if (isCode || key) {
        const params = new URLSearchParams({ archive: "false", hasContactCard: "true" });
        if (isCode) params.set("terytCode", query.trim());
        else params.set("name", query.trim().split(/\s+/).find((word) => fold(word) === key) ?? key);
        const body = await cachedFetch(env.CACHE_KV, makeCacheKey("bip_register", { params: params.toString() }), `${REGISTER_API}?${params}`, {}, 86_400);
        const list = (JSON.parse(body) as { list?: { name: string; ancestry?: string[]; url?: string }[] }).list ?? [];
        register = list
          .filter((item) => isCode || words.every((word) => fold(item.name).includes(word)))
          .slice(0, limit)
          .map((item) => ({ name: item.name, path: item.ancestry?.slice(1).reverse().join(" / ") || undefined, bip: item.url || undefined }));
      }
      return {
        census_date: JST_INDEX_DATE,
        units,
        register,
        note: register.some((item) => item.bip && !isBipHost(hostOf(item.bip)))
          ? "Część adresów z rejestru jest nowsza niż spis; bip_get ich nie odczyta."
          : undefined,
      };
    },
  );

  readTool(
    server,
    "bip_get",
    "Odczytuje stronę, artykuł lub załącznik (PDF, DOCX, XLSX) z BIP jednostki ze spisu albo instytucji z rejestru. Podaje adres źródła i daty publikacji, jeśli strona je ma.",
    {
      id: z.string().trim().min(8).max(2000).describe("Adres z wyniku bip_search lub bip_find_institution, z przedrostkiem bip: albo bez."),
      grep: z.string().trim().min(1).max(200).optional().describe("Fraza do wyszukania w treści."),
      offset: z.number().int().min(0).default(0).describe("Przesunięcie w znakach, dla dłuższych dokumentów."),
      max_chars: z.number().int().min(1000).max(100000).default(20000).describe("Maksymalna liczba znaków treści."),
    },
    async ({ id, grep, offset, max_chars }) => {
      const url = id.replace(/^bip:/, "");
      let host: string;
      try {
        host = new URL(url).hostname;
      } catch {
        throw new InputError("BIP: podaj adres strony (https://…) z wyniku bip_search.");
      }
      if (!isBipHost(host)) throw new InputError(`BIP: ${host} nie ma w spisie jednostek ani w rejestrze BIP z ${JST_INDEX_DATE}.`);
      if (!(await robotsAllows(env.CACHE_KV, url, isBipHost))) throw new InputError(`BIP: robots.txt strony nie pozwala czytać ${url}.`);
      const article = PLATFORM_BY_HOST.get(host.replace(/^www\./, "")) === "madkom" ? /(?:^|\/)(?:([\w-]+),)?a,(\d+),/.exec(new URL(url).pathname) : null;
      if (article) {
        const origin = new URL(url).origin;
        // The form under which Madkom lists withdrawn articles in robots.txt.
        const robotsForm = `${origin}${article[1] ? `/${article[1]}` : ""}/Article/get/id,${article[2]}.html`;
        if (!(await robotsAllows(env.CACHE_KV, robotsForm, isBipHost))) throw new InputError(`BIP: robots.txt strony nie pozwala czytać ${url}.`);
        const data = JSON.parse((await getPage(`${origin}/api/articles/${article[2]}`, {}, 0)).text) as {
          title?: string;
          content?: string;
          mainMenuPath?: { name: string }[];
          basicData?: { createInformationDate?: string; active?: string; modify?: string | null; unitName?: string };
          attachments?: { name: string; link: string; size?: number; deleted?: boolean }[];
        };
        const text = extractCompactHtml(data.content ?? "");
        return {
          url,
          title: data.title?.replace(/\s+/g, " ").trim(),
          unit: data.basicData?.unitName,
          section: data.mainMenuPath?.map((item) => item.name).reverse().join(" / ") || undefined,
          created: data.basicData?.createInformationDate,
          published: data.basicData?.active,
          modified: data.basicData?.modify ?? undefined,
          text: text.slice(offset, offset + max_chars),
          next_offset: text.length > offset + max_chars ? offset + max_chars : undefined,
          attachments: (data.attachments ?? []).filter((file) => !file.deleted).map((file) => ({ name: file.name, size: file.size, url: `${origin}/${file.link}`, get_record: `bip:${origin}/${file.link}` })),
        };
      }
      const doc = await fetchAndParseUrl(url, { isAllowedHost: isBipHost, grep, offset, maxChars: max_chars, format: "detailed", headers: { "User-Agent": UA } });
      return [`Adres: ${doc.url}`, `Format: ${doc.detectedFormat}`, "", doc.text].join("\n");
    },
  );
}
