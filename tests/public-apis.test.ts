import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMemoryCacheStore } from "../src/cache.js";
import { createServer } from "../src/server.js";
import { parseSourceSelection } from "../src/sources.js";
import type { Env } from "../src/types.js";

/** Router client with every outbound request answered by `reply`. */
async function router(t: TestContext, sources: string, reply: (url: string, init?: RequestInit) => Response, env: Partial<Env> = {}) {
  const upstream = t.mock.method(globalThis, "fetch", async (url: string | URL, init?: RequestInit) => reply(String(url), init));
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "public-apis-test", version: "1.0.0" });
  const server = createServer({ CACHE_KV: createMemoryCacheStore(), ...env }, { sources: parseSourceSelection(sources).ids, mode: "router" });
  t.after(async () => {
    await client.close();
    await server.close();
  });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { text: string }[]).map((c) => c.text).join("\n");
    return { error: result.isError === true, text };
  };
  return { call, upstream };
}

const json = (value: unknown) => new Response(JSON.stringify(value));

test("NBP: get_record po kodzie waluty, a złe parametry nie trafiają do źródła", async (t) => {
  const { call, upstream } = await router(t, "nbp", (url) => {
    assert.equal(url, "https://api.nbp.pl/api/exchangerates/rates/a/eur/last/2/?format=json");
    return json({ code: "EUR", rates: [] });
  });
  const ok = await call("get_record", { id: "nbp:EUR", params: { last: 2 } });
  assert.equal(ok.error, false, ok.text);
  for (const params of [{ last: "../x" }, { date: "2026-01-01", last: 2 }, { date_from: "2026-01-01" }]) {
    assert.equal((await call("get_record", { id: "nbp:EUR", params })).error, true, JSON.stringify(params));
  }
  assert.equal((await call("get_record", { id: "nbp:EUR/../a" })).error, true);
  assert.equal(upstream.mock.callCount(), 1);
});

test("GIOŚ: polskie klucze JSON-LD są spłaszczane, a miasto wyprzedza powiat", async (t) => {
  const station = (id: number, city: string, county: string) => ({
    "Identyfikator stacji": id, "Nazwa stacji": `Stacja ${id}`, "Nazwa miasta": city, Gmina: city, Powiat: county,
    "Województwo": "MAŁOPOLSKIE", Ulica: null, "WGS84 φ N": "50.0", "WGS84 λ E": "19.9",
  });
  const { call } = await router(t, "gios", (url) => {
    if (url.includes("findAll")) return json({ "Lista stacji pomiarowych": [station(1, "Skawina", "krakowski"), station(2, "Kraków", "Kraków")] });
    if (url.includes("sensors")) return json({ "Lista stanowisk": [{ "Identyfikator stanowiska": 7, "Wskaźnik - wzór": "PM10" }] });
    if (url.includes("getIndex")) return json({ AqIndex: { "Nazwa kategorii indeksu": "Dobry", "Nazwa kategorii indeksu dla wskażnika PM10": "Dobry" } });
    return json({ "Lista danych pomiarowych": [{ Data: "2026-12-07 10:00:00", "Wartość": 33.7 }] });
  });
  const search = await call("search", { query: "krakow", sources: ["gios"] });
  assert.ok(search.text.indexOf("gios:2") < search.text.indexOf("gios:1"), search.text);
  const record = await call("get_record", { id: "gios:2" });
  assert.match(record.text, /"PM10":\s*"Dobry"/);
  assert.match(record.text, /33\.7/);
});

test("Eurostat: katalog bez duplikatów i JSON-stat zamieniony na wiersze", async (t) => {
  const toc = ['"title"\t"code"\t"type"\t"u"\t"s"\t"start"\t"end"\t"values"',
    '"    Unemployment annual"\t"une_a"\t"dataset"\t"1"\t"1"\t"2000"\t"2025"\t10',
    '"Unemployment annual"\t"une_a"\t"dataset"\t"1"\t"1"\t"2000"\t"2025"\t10',
    '"Unemployment"\t"une"\t"folder"\t" "\t" "\t" "\t" "\t'].join("\n");
  const { call } = await router(t, "eurostat", (url) => {
    if (url.includes("/toc/")) return new Response(toc);
    assert.match(url, /geo=PL&geo=DE&lastTimePeriod=10$/);
    return json({
      id: ["freq", "geo", "time"], size: [1, 2, 2], value: { 1: 2.9, 2: 3.4 }, status: { 2: "p" },
      dimension: {
        freq: { category: { index: { A: 0 } } },
        geo: { category: { index: { DE: 1, PL: 0 } } },
        time: { category: { index: { 2024: 0, 2025: 1 } } },
      },
    });
  });
  const search = await call("search", { query: "unemployment", sources: ["eurostat"] });
  assert.match(search.text, /"total":\s*1\b/);
  const record = await call("get_record", { id: "eurostat:une_a", params: { geo: "PL,DE" }, format: "raw" });
  assert.deepEqual((JSON.parse(record.text) as { rows: unknown }).rows, [
    { time: "2025", geo: "PL", value: 2.9 },
    { time: "2024", geo: "DE", value: 3.4, status: "p" },
  ]);
});

test("Wykaz VAT: numery są czyszczone, a PESEL nie opuszcza adaptera", async (t) => {
  const { call } = await router(t, "vat", (url) => {
    assert.match(url, /\/search\/nip\/5260250274\?date=2026-01-02$/);
    return json({ result: { subject: { name: "X", pesel: "PESEL_TESTOWY", partners: [{ pesel: "PESEL_TESTOWY" }] } } });
  });
  const record = await call("get_record", { id: "vat:PL 526-025-02-74", params: { date: "2026-01-02" } });
  assert.equal(record.error, false, record.text);
  assert.doesNotMatch(record.text, /PESEL_TESTOWY/);
  assert.equal((await call("get_record", { id: "vat:123" })).error, true);
});

test("re3data: lista XML daje identyfikatory dla get_record", async (t) => {
  const { call } = await router(t, "re3data", (url) => {
    assert.equal(url, "https://www.re3data.org/api/beta/repositories?query=ocean&countries%5B%5D=POL");
    return new Response("<list><repository><id>r3d100014410</id><name>A &amp; B</name></repository></list>");
  });
  const search = await call("search", { query: "ocean", sources: ["re3data"] });
  assert.match(search.text, /re3data:r3d100014410/);
  assert.match(search.text, /A & B/);
});

test("Europeana: klucz idzie w nagłówku i nie wraca w odpowiedzi", async (t) => {
  const { call } = await router(t, "europeana", (url, init) => {
    assert.doesNotMatch(url, /SEKRET/);
    assert.equal(new Headers(init?.headers).get("x-api-key"), "SEKRET");
    if (url.includes("search.json")) return json({ totalResults: 1, items: [{ id: "/1/abc", title: ["T"], guid: "https://e/?utm_campaign=SEKRET" }] });
    return json({ object: { link: "https://e/?wskey=SEKRET" } });
  }, { EUROPEANA_API_KEY: "SEKRET" });
  const search = await call("search", { query: "chopin", sources: ["europeana"] });
  assert.match(search.text, /europeana:1\/abc/);
  const record = await call("get_record", { id: "europeana:1/abc" });
  assert.equal(record.error, false, record.text);
  assert.doesNotMatch(search.text + record.text, /SEKRET/);
});

test("fan-out kategorii pomija tylko źródła, którym brakuje klucza", async (t) => {
  const reply = () => json({ totalResults: 0, items: [] });
  const withKey = await router(t, "europeana", reply, { EUROPEANA_API_KEY: "k" });
  assert.equal((await withKey.call("search", { query: "chopin", category: "kultura" })).error, false);
  const without = await router(t, "europeana", reply);
  const skipped = await without.call("search", { query: "chopin", category: "kultura" });
  assert.match(skipped.text, /Brak skonfigurowanych narzędzi/);
  const named = await without.call("search", { query: "chopin", sources: ["europeana"] });
  assert.match(named.text, /EUROPEANA_API_KEY/);
});

test("Worker nie udostępnia źródeł tylko lokalnych, także na wyraźną prośbę", async () => {
  const { callMcpTool } = await import("../cloud/src/tool-bridge.js");
  const { memoryKv } = await import("../cloud/src/db-memory.js");
  const env = { DB: {} as D1Database, CACHE_KV: memoryKv() };
  const text = async (sources?: Parameters<typeof callMcpTool>[3]) =>
    JSON.stringify((await callMcpTool(env, "list_sources", {}, sources)).content);
  const all = await text();
  assert.match(all, /nbp/);
  assert.doesNotMatch(all, /\\"(vat|kvk)\\"/);
  const onlyLocal = await text(parseSourceSelection("vat").ids);
  assert.match(onlyLocal, /Brak źródeł/);
});

test("Polona: rekord to dokładne trafienie po UUID, z licencją", async (t) => {
  const uuid = "0bdc8a25-f536-4e69-957e-376820b09164";
  const hit = (objectId: string, title: string) => ({
    objectId, basicFields: { title: { values: [title] } }, expandedFields: {},
    attributes: { licenseName: { stringValue: "Domena Publiczna" }, copyrightProtected: { boolValue: false } },
  });
  const { call } = await router(t, "polona", () => json({ totalElements: 2, hits: [hit("inny", "Obcy"), hit(uuid, "Lalka")] }));
  const record = await call("get_record", { id: `polona:${uuid}` });
  assert.match(record.text, /Lalka/);
  assert.match(record.text, /Domena Publiczna/);
  assert.doesNotMatch(record.text, /Obcy/);
  assert.equal((await call("get_record", { id: "polona:00000000-0000-4000-8000-000000000000" })).error, true);
});

test("Muzea Narodowe: fraza idzie w filter[phrase], a nazwiska redaktorów kart nie wychodzą", async (t) => {
  const { call } = await router(t, "mnk", (url) => {
    if (url.includes("/search/")) {
      assert.equal(new URL(url).searchParams.get("filter[phrase]"), "Matejko");
      return json({ data: { paginatorDetails: { totalItemsCount: 1, totalPagesCount: 1 }, items: [{ id: 7, title: "Szkic" }] } });
    }
    return json({ data: { id: 7, title: "Szkic", redactors: [{ name: "Kowalska Anna" }], history: "dar<br />\r\nrodziny" } });
  });
  assert.match((await call("search", { query: "Matejko", sources: ["mnk"] })).text, /mnk:7/);
  const record = await call("get_record", { id: "mnk:7" });
  assert.match(record.text, /dar rodziny/);
  assert.doesNotMatch(record.text, /Kowalska/);
});

test("IMSLP: bez przekierowań w wynikach, opis dzieła przed listą plików, jedna strona na wywołanie", async (t) => {
  const { call, upstream } = await router(t, "imslp", (url) => {
    if (url.includes("list=search")) {
      return json({ query: { search: [{ title: "Utwór", snippet: "x" }, { title: "Alias", snippet: "#REDIRECT [[Utwór]]" }] } });
    }
    return json({ query: { pages: { 1: { title: "Utwór", revisions: [{ "*": "| *****FILES*****\nplik\n| *****WORK INFO*****\n|Key=C" }] } } } });
  });
  const search = await call("search", { query: "utwór", sources: ["imslp"] });
  assert.doesNotMatch(search.text, /Alias/);
  const record = await call("get_record", { id: "imslp:Utwór" });
  assert.ok(record.text.indexOf("WORK INFO") < record.text.indexOf("FILES"), record.text);
  assert.equal((await call("get_record", { id: "imslp:Utwór|Inny" })).error, true);
  assert.equal(upstream.mock.callCount(), 2);
});

test("KVK: odpowiedź po jednym obiekcie JSON w wierszu, błędne katalogi nie psują reszty", async (t) => {
  const lines = [
    "", JSON.stringify({ type: "catalog", data: { name: "BN", results: 5, items: [{ title: "Lalka", author: "Prus", year: "1890", digital: false, url: "u" }] } }),
    JSON.stringify({ type: "error", data: [{ name: "X", message: "brak katalogu" }] }), "",
  ].join("\r\n");
  const { call, upstream } = await router(t, "kvk", (url) => {
    assert.deepEqual(new URL(url).searchParams.getAll("kataloge"), ["K10PLUS", "NB_POLEN"]);
    return new Response(lines);
  });
  const found = await call("search", { query: "lalka", sources: ["kvk"] });
  assert.match(found.text, /Lalka/);
  assert.match(found.text, /brak katalogu/);
  assert.equal((await call("search", { operation: "kvk_search", filters: { catalogs: ["BVB"] } })).error, true);
  assert.equal(upstream.mock.callCount(), 1);
});

test("Dzienniki: klucze wielką literą, puste daty i brak aktu (204)", async (t) => {
  const { call } = await router(t, "dzienniki", (url) => {
    if (url.includes("/search?")) {
      assert.match(url, /^https:\/\/edzienniki\.bydgoszcz\.uw\.gov\.pl\//);
      return json({ TotalCount: 1, Items: [{ Eli: "POL_WOJ_KP/2026/1", Title: "Uchwała" }] });
    }
    if (url.endsWith("/9999")) return new Response(null, { status: 204 });
    return json({ Title: "Uchwała", RepealDate: "0001-01-01T00:00:00", TextPDF: true });
  });
  const search = await call("search", { query: "uchwała", sources: ["dzienniki"], filters: { wojewodztwo: "KP" } });
  assert.match(search.text, /dzienniki:POL_WOJ_KP\/2026\/1\b/);
  const act = await call("get_record", { id: "dzienniki:POL_WOJ_KP/2026/1" });
  assert.match(act.text, /text\.pdf/);
  assert.doesNotMatch(act.text, /0001-01-01/);
  assert.equal((await call("get_record", { id: "dzienniki:POL_WOJ_KP/2026/9999" })).error, true);
});

test("Dzienniki: nazwa województwa działa jak kod, a brak połączenia ma czytelny komunikat", async (t) => {
  const { call } = await router(t, "dzienniki", (url) => {
    if (url.includes("malopolska")) return new Response("error code: 526", { status: 526 });
    if (url.includes("gdansk")) return new Response("error code: 522", { status: 522 });
    assert.match(url, /^https:\/\/edzienniki\.duw\.pl\//);
    return json({ totalCount: 1, items: [{ eli: "POL_WOJ_DS/2026/1", title: "Uchwała" }] });
  });
  const search = (wojewodztwo: string) => call("search", { query: "uchwała", sources: ["dzienniki"], filters: { wojewodztwo } });
  assert.match((await search("dolnośląskie")).text, /dzienniki:POL_WOJ_DS\/2026\/1\b/);
  assert.match((await search("MP")).text, /niepełny łańcuch certyfikatów/);
  assert.match((await search("pomorskie")).text, /Serwer źródła nie odpowiada \(HTTP 522\)/);
});

test("Router: brak wymaganych pól wraca z ich opisem, a query trafia do wymaganego identyfikatora", async (t) => {
  const { call, upstream } = await router(t, "bdl,swa", () => new Response("<html><body>Zespół 4156</body></html>"));
  const missing = await call("get_record", { id: "040416707054", source: "bdl", operation: "bdl_get_data_by_unit", params: { "var-id": [151868] } });
  assert.equal(missing.error, true);
  assert.match(missing.text, /bdl_get_data_by_unit wymaga parametrów[\s\S]*- variable_ids: /);
  const scalar = await call("get_record", { id: "040416707054", operation: "bdl_get_data_by_unit", params: { variable_ids: "151868" } });
  assert.match(scalar.text, /- variable_ids: /);
  assert.equal(upstream.mock.callCount(), 0);

  const unit = await call("search", { operation: "swa_get_unit", query: "4156", filters: { kind: "zespol" } });
  assert.equal(unit.error, false, unit.text);
  assert.match(String(upstream.mock.calls[0].arguments[0]), /4156/);
  assert.doesNotMatch(unit.text, /query pominięte/);
});

test("arXiv: operatory między słowami nie stają się szukanymi słowami", async () => {
  const { arxivQuery } = await import("../src/tools/arxiv.js");
  assert.equal(arxivQuery("graphene hall"), "all:graphene AND all:hall");
  assert.equal(arxivQuery("AI literacy OR XAI"), "(all:AI AND all:literacy) OR (all:XAI)");
  assert.equal(arxivQuery("au:Novoselov OR ti:graphene"), "au:Novoselov OR ti:graphene");
});

test("DSpace: niedostępne repozytorium nie psuje reszty, a proweniencja nie wychodzi", async (t) => {
  const uuid = "0bdc8a25-f536-4e69-957e-376820b09164";
  const item = { uuid, handle: "1/2", metadata: { "dc.title": [{ value: "Praca" }], "dc.description.provenance": [{ value: "dodał jan@example.org" }] } };
  const { call } = await router(t, "dspace", (url) => {
    if (url.includes("repozytorium.uw.edu.pl/server/api/discover")) return new Response("", { status: 503 });
    if (url.includes("/discover/")) {
      return json({ _embedded: { searchResult: { page: { totalElements: 1 }, _embedded: { objects: [{ _embedded: { indexableObject: item } }] } } } });
    }
    if (url.includes("/bundles")) return json({ _embedded: { bundles: [] } });
    return json(item);
  });
  const search = await call("search", { query: "praca", sources: ["dspace"] });
  assert.equal(search.error, false, search.text);
  assert.match(search.text, /"uw":/);
  assert.match(search.text, new RegExp(`dspace:kul/${uuid}`));
  const record = await call("get_record", { id: `dspace:kul/${uuid}` });
  assert.match(record.text, /Praca/);
  assert.doesNotMatch(record.text, /example\.org/);
});

test("Sejm: głosowanie liczone po klubach, autorzy z nazwiska, e-mail posła nie wychodzi", async (t) => {
  const vote = (firstName: string, club: string, value: string) => ({ firstName, lastName: "Nowak", club, vote: value });
  const { call } = await router(t, "sejm", (url) => {
    if (url.includes("/votings/")) return json({ title: "G", votes: [vote("Anna", "A", "YES"), vote("Jan", "A", "YES"), vote("Ewa", "B", "NO")] });
    if (url.endsWith("/MP")) return json([{ id: 3, firstLastName: "Ewa Nowak" }]);
    if (url.includes("/MP/3")) return json({ id: 3, firstLastName: "Ewa Nowak", email: "ewa@example.org" });
    assert.match(url, /interpellations\?title=podatek\+od\+psa&.*sort_by=-num/);
    return json([{ num: 5, title: "I", from: ["003"] }]);
  });
  const found = await call("search", { query: "podatek od psa", sources: ["sejm"], filters: { typ: "interpelacja" } });
  assert.match(found.text, /Ewa Nowak/);
  const voting = await call("get_record", { id: "sejm:glosowanie/1/2", params: { posel: "ewa" } });
  const parsed = JSON.parse(voting.text) as { by_club: unknown; member_votes: unknown[] };
  assert.deepEqual(parsed.by_club, { A: { YES: 2 }, B: { NO: 1 } });
  assert.equal(parsed.member_votes.length, 1);
  assert.doesNotMatch((await call("get_record", { id: "sejm:posel/3" })).text, /example\.org/);
  assert.equal((await call("get_record", { id: "sejm:proces/../MP" })).error, true);
});

test("DBW: katalog razem z ostatnią stroną, braki jako null, filtr po nazwach pozycji", async (t) => {
  const row = (id: number, name: string) => ({ "id-zmienna": id, "nazwa-zmienna": name, "id-przekroj": 2, "nazwa-przekroj": "Polska", "id-okres": 282 });
  const value = (position: number, wartosc: number, missing: number) => ({
    "id-wymiar-1": 9, "id-pozycja-1": position, "id-sposob-prezentacji-miara": 1, "id-brak-wartosci": missing, "id-tajnosci": 43, "id-flaga": 36, wartosc,
  });
  const { call } = await router(t, "dbw", (url) => {
    if (url.includes("section-periods")) {
      return json(url.includes("numer-strony=0") ? { "page-count": 1, data: [row(1, "Inna")] } : { "page-count": 1, data: [row(7, "Ludność")] });
    }
    if (url.includes("periods-dictionary")) return json({ data: [{ "id-okres": 282, opis: "rok" }] });
    if (url.includes("way-of-presentation")) return json({ data: [{ "id-sposob-prezentacji-miara": 1, nazwa: "[osoba]", "nazwa-sposob-prezentacji": "wartość" }] });
    if (url.includes("section-position")) {
      return json([{ "id-wymiar": 9, "nazwa-wymiar": "Region", "id-pozycja": 1, "nazwa-pozycja": "Łódzkie" }, { "id-wymiar": 9, "nazwa-wymiar": "Region", "id-pozycja": 2, "nazwa-pozycja": "Opolskie" }]);
    }
    return json({ "page-count": 0, data: [value(1, 0, 42), value(2, 5, 253)] });
  });
  assert.match((await call("search", { query: "ludnosc", sources: ["dbw"] })).text, /dbw:7\/2/);
  const record = await call("get_record", { id: "dbw:7/2", params: { rok: 2024, filtr: "lodzkie" }, format: "raw" });
  assert.deepEqual((JSON.parse(record.text) as { rows: unknown }).rows, [
    { Region: "Łódzkie", value: null, measure: "wartość [osoba]", note: "zjawisko nie wystąpiło" },
  ]);
});

test("Dane Badawcze UW i wzorce BN: bez kontaktów, identyfikator wzorca nie nazywa się id", async (t) => {
  const field = (typeName: string, value: unknown) => ({ typeName, value });
  const uw = await router(t, "dvuw", () =>
    json({ data: { persistentUrl: "u", latestVersion: { metadataBlocks: { citation: { fields: [
      field("title", "Zbiór"), field("datasetContact", [{ datasetContactEmail: field("e", "x@example.org") }]),
    ] } }, files: [{ label: "a.csv", restricted: false, dataFile: { id: 5 } }] } } }));
  const dataset = await uw.call("get_record", { id: "dvuw:doi:10.58132/ABC" });
  assert.match(dataset.text, /api\/access\/datafile\/5/);
  assert.doesNotMatch(dataset.text, /example\.org/);

  const bn = await router(t, "katalog_bn", () => json({ nextPage: "https://data.bn.org.pl/x?sinceId=9", authorities: [{ id: 3, name: "Prus", title: "", marc: { big: 1 } }] }));
  const found = await bn.call("search", { operation: "katalog_bn_authorities", filters: { name: "Prus" } });
  assert.deepEqual(JSON.parse(found.text), { authorities: [{ authority_id: 3, name: "Prus" }], next_since_id: 9 });
});

test("Serwer zdalny: RePOD i Dane UW z DataCite, PPM z OpenAlex, bez zapytań do blokujących serwisów", async (t) => {
  const reply = (url: string, init?: RequestInit) => {
    const { hostname, searchParams, pathname } = new URL(url);
    if (hostname === "api.datacite.org") {
      const client = pathname.endsWith("OBCY") ? "inne.repo" : pathname.startsWith("/dois/10.58132") ? "repod.dbuw" : "tib.repod";
      const data = {
        attributes: {
          doi: "10.18150/abc", url: "https://repod.icm.edu.pl/citation?persistentId=doi:10.18150/ABC",
          titles: [{ title: "Zbiór" }], contributors: [{ name: "Osoba kontaktowa" }],
        },
        relationships: { client: { data: { id: client } } },
      };
      if (pathname !== "/dois") return json({ data });
      assert.equal(searchParams.get("query"), "soil climate Poland");
      assert.equal(searchParams.get("page[number]"), "3");
      return json({ data: [data], meta: { total: 1 } });
    }
    assert.equal(hostname, "api.openalex.org");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer SEKRET");
    const locations = ["WUM1", "SUM2"].map((id) => ({ source: { id: "https://openalex.org/S7407055462" }, landing_page_url: `https://ppm.edu.pl/info/phd/${id}/`, pdf_url: null }));
    return json({ meta: { count: 1 }, results: [{ doi: null, title: "Praca", type: "dissertation", locations, abstract_inverted_index: { serca: [1], Choroby: [0] } }] });
  };
  const env = { HOSTED: true, OPENALEX_API_KEY: "SEKRET" };
  const { call } = await router(t, "repod,dvuw,ppm", reply, env);
  const repod = await call("search", { query: "soil/climate (Poland", sources: ["repod"], filters: { start: 20, per_page: 10 }, format: "raw" });
  assert.match(repod.text, /10\.18150\/ABC/);
  const dataset = await call("get_record", { id: "repod:10.18150/ABC" });
  assert.match(dataset.text, /DataCite/);
  assert.doesNotMatch(dataset.text, /kontaktowa/);
  assert.equal((await call("get_record", { id: "dvuw:doi:10.58132/ABC" })).error, false);
  assert.match((await call("get_record", { id: "repod:10.18150/OBCY" })).text, /nie ma zbioru/);

  const ppm = await call("search", { query: "serce", sources: ["ppm"], filters: { resource_type: "phd", institution: "SUM" } });
  assert.match(ppm.text, /phd\/SUM2/);
  assert.match((await call("get_record", { id: "ppm:phd/SUM2" })).text, /Choroby serca/);
  assert.match((await call("search", { query: "serce", sources: ["ppm"], filters: { resource_type: "patent" } })).text, /wersji lokalnej/);

  const noKey = await router(t, "ppm", () => assert.fail("bez klucza nie ma zapytania"), { HOSTED: true });
  assert.match((await noKey.call("search", { query: "serce", sources: ["ppm"] })).text, /OPENALEX_API_KEY/);
});

test("BZP: lista bez treści HTML, rekord pyta o rok z numeru ogłoszenia", async (t) => {
  const notice = { noticeType: "ContractNotice", noticeNumber: "2025/BZP 00000001/01", objectId: "o", orderObject: "Regały", htmlBody: "<p>Treść</p>" };
  const asked: URL[] = [];
  const { call } = await router(t, "bzp", (url) => {
    asked.push(new URL(url));
    return json([notice]);
  });
  const search = await call("search", { query: "po remoncie 2025", sources: ["bzp"] });
  assert.equal(asked[0].searchParams.get("OrderObject"), "po remoncie 2025");
  assert.doesNotMatch(search.text, /Treść/);
  const record = await call("get_record", { id: "bzp:ContractNotice/2025/BZP 00000001/01" });
  assert.match(record.text, /Treść/);
  assert.equal(asked[1].searchParams.get("PublicationDateFrom"), "2025-01-01");
  assert.equal(asked[1].searchParams.get("NoticeNumber"), "2025/BZP 00000001/01");
});

test("SUDOP: powtórzone zapytanie wraca do swojego miejsca w kolejce, a gotowy wynik jest buforowany", async (t) => {
  // Czekanie 5 s przesuwa tylko zegar testu.
  const realTimeout = globalThis.setTimeout;
  const realNow = Date.now;
  let skew = 0;
  t.mock.method(Date, "now", () => realNow() + skew);
  t.mock.method(globalThis, "setTimeout", ((fn: () => void, ms?: number) => {
    if (ms !== 5000) return realTimeout(fn, ms);
    skew += ms;
    return realTimeout(fn, 0);
  }) as typeof setTimeout);

  const asked: string[] = [];
  let ready = false;
  const redirect = (location: string) => new Response(null, { status: 303, headers: { location } });
  const { call } = await router(t, "sudop", (url) => {
    asked.push(new URL(url).pathname);
    if (url.includes("/przypadki-pomocy?")) return redirect("https://api-sudop.uokik.gov.pl/sudop-api/api/kolejka/1");
    if (url.endsWith("/kolejka/1")) return ready ? redirect("/sudop-api/api/wynik/1") : new Response("Przygotowywanie odpowiedzi");
    return json({ "liczba-wynikow": 1, wyniki: [{ "nazwa-beneficjenta": "Firma" }] });
  });
  const search = () => call("search", { query: "5260250995", sources: ["sudop"] });
  const waiting = await search();
  assert.equal(waiting.error, true);
  assert.match(waiting.text, /Ponów to samo zapytanie za minutę/);

  ready = true;
  asked.length = 0;
  for (let i = 0; i < 2; i++) assert.match((await search()).text, /Firma/);
  assert.deepEqual(asked, ["/sudop-api/api/kolejka/1", "/sudop-api/api/wynik/1"]);

  const foreign = await router(t, "sudop", () => new Response(null, { status: 303, headers: { location: "https://example.org/x" } }));
  assert.equal((await foreign.call("search", { query: "5260250995", sources: ["sudop"] })).error, true);
  assert.equal(foreign.upstream.mock.calls.some((c) => String(c.arguments[0]).includes("example.org")), false);
});

test("NFZ: rodzaj rekordu wynika z identyfikatora", async (t) => {
  const uuid = "62058585-1ded-ad59-e063-b4200a0ae5c9";
  const { call } = await router(t, "nfz", (url) =>
    url.includes("app-umw-api") ? json({ data: { agreement: "umowa" } }) : json({ data: { attributes: { benefit: "kolejka" } } }));
  assert.match((await call("get_record", { id: `nfz:umowa/${uuid}` })).text, /agreement/);
  assert.match((await call("get_record", { id: `nfz:kolejka/${uuid}` })).text, /benefit/);
  assert.equal((await call("get_record", { id: "nfz:umowa/../queues" })).error, true);
});

test("GUGiK: punkt z geokodera prowadzi do działki, a odpowiedzi tekstowe są błędami", async (t) => {
  const { call } = await router(t, "gugik", (url) => {
    if (url.includes("uug")) return url.includes("zzz") ? new Response("Blad zapytania.") : json({ results: { 1: { city: "Kraków", x: "567009.37", y: "244218.48" } } });
    return new Response(url.includes("GetParcelByXY") ? "0\n126105_9.0001.312|małopolskie|Kraków|Kraków|S-1|312\n" : "-1 brak wyników\n");
  });
  assert.match((await call("search", { query: "Kraków, Rynek Główny 1", sources: ["gugik"] })).text, /gugik:567009\.37,244218\.48/);
  assert.match((await call("get_record", { id: "gugik:567009.37,244218.48" })).text, /"parcel":\s*"312"/);
  assert.equal((await call("get_record", { id: "gugik:000000_0.0000.1" })).error, true);
  assert.equal((await call("search", { query: "zzz", sources: ["gugik"] })).error, true);
});

test("GDOŚ: apostrof w CQL jest podwajany, a własne pole typ pomnika zostaje", async (t) => {
  let filter = "";
  const { call } = await router(t, "gdos", (url) => {
    filter = new URL(url).searchParams.get("CQL_FILTER") ?? "";
    return json({ features: [{ id: "PomnikiPrzyrodyPunktowe.fid-1", properties: { nazwa: "Dąb", typ: "jednoobiektowy", link: null } }] });
  });
  const found = await call("search", { query: "O'Brien", sources: ["gdos"], filters: { typ: "pomniki_przyrody" } });
  assert.equal(filter, "nazwa ILIKE '%O''Brien%'");
  assert.match(found.text, /"forma":\s*"pomniki_przyrody"/);
  assert.match(found.text, /"typ":\s*"jednoobiektowy"/);
});

test("NID i CLARIN: części miejscowości, XML korpusu i numer następnej strony", async (t) => {
  const nid = await router(t, "nid", () => json({ data: [
    { nazwa: "zamek", miejscowosc: "Niedzica-Zamek" }, { nazwa: "zamek", miejscowosc: "Niedzicki Dwór" },
  ] }));
  const monuments = await nid.call("search", { query: "zamek", sources: ["nid"], filters: { miejscowosc: "Niedzica" } });
  assert.match(monuments.text, /"total":\s*1/);

  const clarin = await router(t, "clarin", () => new Response(
    "<sruResponse:numberOfRecords>7</sruResponse:numberOfRecords>" +
    '<fcs:Resource xmlns:fcs="x" pid="https://kontext.clarin-pl.eu/query?corpname=kpwr"><fcs:ResourceFragment ref="u?a=1&amp;b=2">' +
    '<hits:Result xmlns:hits="y">w <hits:Hit>bibliotece</hits:Hit> .</hits:Result></fcs:ResourceFragment></fcs:Resource>' +
    "<sruResponse:nextRecordPosition>2</sruResponse:nextRecordPosition>",
  ));
  const hits = await clarin.call("search", { query: "biblioteka", sources: ["clarin"] });
  assert.match(hits.text, /w «bibliotece» \./);
  assert.match(hits.text, /"corpus":\s*"kpwr"/);
  assert.match(hits.text, /"next_offset":\s*1/);
  assert.match(hits.text, /u\?a=1&b=2/);
});

test("CEIDG: NIP z zapytania trafia do parametru nip, token do nagłówka, 204 to pusty wynik", async (t) => {
  const { call } = await router(t, "ceidg", (url, init) => {
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer SEKRET");
    if (url.includes("/firma?nip=")) return new Response(null, { status: 204 });
    assert.match(url, /\/firmy\?limit=5&nip=3563457932$/);
    return json({ count: 1, firmy: [{ id: "9D2531B1-6DED-4538-95EA-22FF2C7D2E20", nazwa: "Firma", link: "https://x" }] });
  }, { CEIDG_TOKEN: "SEKRET" });
  const search = await call("search", { query: "PL 356-345-79-32", sources: ["ceidg"], limit_per_source: 5 });
  assert.match(search.text, /ceidg:9D2531B1-6DED-4538-95EA-22FF2C7D2E20/);
  const missing = await call("get_record", { id: "ceidg:3563457932" });
  assert.match(missing.text, /brak takiego wpisu/);
  assert.equal((await call("get_record", { id: "ceidg:../raporty" })).error, true);
});

test("UPRP: klucz wymienia się na JWT, kryteria na wynik XML", async (t) => {
  const criteria = "1d712880-5336-4cee-b8ba-cb55568aa86c";
  const seen: string[] = [];
  const { call } = await router(t, "uprp", (url, init) => {
    seen.push(url);
    if (url.endsWith("/auth/token")) {
      assert.deepEqual(JSON.parse(String(init?.body)), { access_token: "SEKRET" });
      return json({ token: "JWT" });
    }
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer JWT");
    if (url.endsWith("/v2/deterministic-search")) {
      const body = JSON.parse(String(init?.body)) as { attributes: { conditions: { value: string[] }[] } };
      assert.deepEqual(body.attributes.conditions[0]?.value, ["rower"]);
      return new Response(JSON.stringify(criteria));
    }
    assert.match(url, new RegExp(`/search-results/${criteria}\\?page=1&limit=5$`));
    return new Response("<root><total>1</total></root>");
  }, { UPRP_API_KEY: "SEKRET" });
  const search = await call("search", { query: "rower", sources: ["uprp"], limit_per_source: 5, format: "raw" });
  assert.equal(search.error, false, search.text);
  assert.match(search.text, /<total>1<\/total>/);
  assert.equal(seen.length, 3);
});

test("RSPO: Basic auth z nazwą miejscowości, bez danych dostępowych instrukcja", async (t) => {
  const { call } = await router(t, "rspo", (url, init) => {
    assert.equal(new Headers(init?.headers).get("authorization"), `Basic ${btoa("u:p")}`);
    assert.match(url, /\/placowki\/\?miejscowosc_nazwa=Niedzica&pageSize=5$/);
    return json([{ nazwa: "Szkoła Podstawowa" }]);
  }, { RSPO_USER: "u", RSPO_PASSWORD: "p" });
  const search = await call("search", { query: "Niedzica", sources: ["rspo"], limit_per_source: 5 });
  assert.match(search.text, /Szkoła Podstawowa/);
  const without = await router(t, "rspo", () => json([]));
  assert.match((await without.call("search", { query: "Niedzica", sources: ["rspo"] })).text, /RSPO_USER/);
});

test("SSDIP: wiersze tabeli wyników z adresem dla bip_get, fraza w ścieżce bez ukośnika", async (t) => {
  const page = [
    'Ilość znalezionych: 25 <table class="wyniki_szukania"><tr><th>Nazwa zamówienia</th></tr>',
    '<tr class="color"><td>1</td><td><a href="/publiccontracts/view/67228">Dzierżawa pojemników na odpady</a></td><td>ŚLĄSKIE</td>',
    "<td>2026-12-10 23:59</td><td>zamówienia do 170 tys. zł</td><td>2026-12-08</td><td><a href=\"/publiccontracts/view/67228\">Zobacz</a></td></tr></table>",
  ].join("");
  const { call, upstream } = await router(t, "ssdip", (url) => {
    assert.equal(url, "https://ssdip.bip.gov.pl/search/publiccontracts/page:2/name:odpady%20komunalne");
    return new Response(page);
  });
  const out = await call("search", { sources: ["ssdip"], query: "odpady/komunalne", filters: { strona: 2 } });
  assert.equal(out.error, false, out.text);
  assert.match(out.text, /"total":25/);
  assert.match(out.text, /"title":"Dzierżawa pojemników na odpady","wojewodztwo":"ŚLĄSKIE","termin":"2026-12-10 23:59","tryb":"zamówienia do 170 tys. zł"/);
  assert.match(out.text, /"get_record":"bip:https:\/\/ssdip\.bip\.gov\.pl\/publiccontracts\/view\/67228"/);
  assert.equal(upstream.mock.callCount(), 1);
});

test("SSDIP: brak wyników to zero, a nierozpoznana strona to błąd", async (t) => {
  const { call } = await router(t, "ssdip", (url) =>
    new Response(url.includes("name:brak") ? "<p>Brak wyników wyszukiwania dla podanych kryteriów</p>" : "<h1>Przerwa techniczna</h1>"),
  );
  assert.match((await call("search", { sources: ["ssdip"], query: "brak" })).text, /"total":0/);
  assert.match((await call("search", { sources: ["ssdip"], query: "odpady" })).text, /nie rozpoznano strony wyników/);
});

test("dane.gov.pl: samorzad zawęża wyszukiwanie do instytucji samorządowych", async (t) => {
  const { call } = await router(t, "dane", (url) => {
    if (url.includes("/institutions?")) {
      assert.match(url, /q=Zabrze&type=local/);
      return json({ data: [{ id: 468, attributes: { title: "<mark>Zabrze</mark>" } }, { id: 7054, attributes: { title: "Urząd Miejski w <mark>Zabrzu</mark>" } }] });
    }
    assert.match(url, /institution%5Bid%5D%5Bterms%5D=468%2C7054/);
    return json({ meta: { count: 1 }, data: [{ id: 1, attributes: { title: "Ludność Zabrza" } }] });
  });
  const out = await call("search", { sources: ["dane"], query: "ludność", filters: { samorzad: "Zabrze" } });
  assert.equal(out.error, false, out.text);
  assert.match(out.text, /Urząd Miejski w Zabrzu/);
  assert.match(out.text, /Ludność Zabrza/);
  const all = await call("search", { sources: ["dane"], filters: { samorzad: "Zabrze" } });
  assert.equal(all.error, false, all.text);
});

test("Rejestr Urbanistyczny: punkt idzie do WMS jako x,y, gmina do CQL po TERYT, plan z uchwałami", async (t) => {
  const act = [
    'numberMatched="7"><wfs:member><app-mpzp:AktPlanowaniaPrzestrzennego gml:id="PL.ZIPPZP.2245_120616-MPZP_P46-2022_20261005T181721">',
    "<app-mpzp:tytul>Zmiana planu Bolechowice &amp; Ujazd</app-mpzp:tytul><app-mpzp:tytulAlternatywny>Bolechowice 3W</app-mpzp:tytulAlternatywny>",
    '<app-mpzp:status xlink:href="http://inspire.ec.europa.eu/codelist/ProcessStepGeneralValue/adoption" xlink:title="w trakcie przyjmowania"/>',
    "<app-mpzp:obowiazujeOd>2026-10-22</app-mpzp:obowiazujeOd>",
    '<app-mpzp:dokumentPrzystepujacy xlink:href="https://www.gov.pl/zagospodarowanieprzestrzenne/app/DokumentFormalny/PL.ZIPPZP.2245/120616-MPZP/U1"/>',
    "</app-mpzp:AktPlanowaniaPrzestrzennego></wfs:member>",
  ].join("");
  const doc = '<wfs:member><app-mpzp:DokumentFormalny gml:id="PL.ZIPPZP.2245_120616-MPZP_U1"><app-mpzp:tytul>Uchwała Nr XLIII/473/22</app-mpzp:tytul><gco:Date>2022-09-30</gco:Date><app-mpzp:lacze>https://bip.malopolska.pl/u.pdf</app-mpzp:lacze></app-mpzp:DokumentFormalny></wfs:member>';
  const urls: string[] = [];
  const { call } = await router(t, "urbanistyka", (url) => {
    urls.push(url);
    if (url.includes("/wms?")) {
      const p = { Identyfikator: "PL.ZIPPZP.2245_120616-MPZP_P46-2022_20261005T181721", "Tytuł": "ZMIANA PLANU", Status: "W TRAKCIE PRZYJMOWANIA" };
      return json({ features: url.includes("wms-mpzp") ? [{ properties: p }] : [] });
    }
    return new Response(url.includes("DokumentFormalny") ? doc : act);
  });
  const point = await call("search", { sources: ["urbanistyka"], filters: { punkt: "556455.21,253911.54" } });
  assert.equal(point.error, false, point.text);
  assert.equal(new URL(urls[0]).searchParams.get("BBOX"), "556454.21,253910.54,556456.21,253912.54");
  assert.match(point.text, /"title":"ZMIANA PLANU"/);

  urls.length = 0;
  const gmina = await call("search", { sources: ["urbanistyka"], filters: { jednostka: "1206162", rodzaj: "mpzp" } });
  assert.equal(gmina.error, false, gmina.text);
  assert.equal(new URL(urls[0]).searchParams.get("cql_filter"), `"app-mpzp:idIIP/app-mpzp:Identyfikator/app-mpzp:przestrzenNazw" LIKE '%/120616%-MPZP'`);
  assert.match(gmina.text, /"mpzp":7/);
  assert.match(gmina.text, /"title":"Zmiana planu Bolechowice & Ujazd","alt_title":"Bolechowice 3W","status":"w trakcie przyjmowania"/);

  urls.length = 0;
  const plan = await call("get_record", { id: "urbanistyka:PL.ZIPPZP.2245_120616-MPZP_P46-2022_20261005T181721" });
  assert.equal(plan.error, false, plan.text);
  assert.equal(new URL(urls[1]).searchParams.get("resourceId"), "PL.ZIPPZP.2245_120616-MPZP_U1");
  assert.match(plan.text, /"relacja":"dokumentPrzystepujacy","title":"Uchwała Nr XLIII\/473\/22","data":"2022-09-30","linki":\["https:\/\/bip\.malopolska\.pl\/u\.pdf"\]/);
  assert.equal((await call("get_record", { id: "urbanistyka:x' OR 1=1" })).error, true);
});

test("EZiUDP: tylko wpisy samej jednostki, bez przedrostków WMS= i WFS=", async (t) => {
  let asked = "";
  const { call } = await router(t, "gugik", (url) => {
    asked = url;
    return json({
      data: [
        { teryt: "1206", zbior: "Ewidencja Gruntów i Budynków (EGiB)", uslugi: { przegladania: ["WMS=https://a.example/wms"] } },
        { teryt: "120616_2", zbior: "Zbiór danych przestrzennych dla miejscowych planów (MPZP)", uslugi: { pobierania: ["WFS=https://b.example/wfs"] } },
        { teryt: "1261", zbior: "Wpis pod kodem powiatu" },
        { teryt: "126101_1", zbior: "Wpis pod kodem gminy" },
      ],
    });
  });
  const out = await call("search", { operation: "gugik_find_services", filters: { jednostka: "powiat krakowski" } });
  assert.equal(out.error, false, out.text);
  assert.equal(new URL(asked).searchParams.get("teryt"), "1206");
  assert.match(out.text, /"uslugi":\[\{"typ":"WMS","url":"https:\/\/a\.example\/wms"\}\]/);
  assert.doesNotMatch(out.text, /MPZP/);
  // A city with powiat rights has entries under both codes.
  const city = await call("search", { operation: "gugik_find_services", filters: { jednostka: "Kraków" } });
  assert.equal(new URL(asked).searchParams.get("teryt"), "1261");
  assert.match(city.text, /pod kodem powiatu.*pod kodem gminy/s);
});

test("SMUP: wskaźnik dla gminy po numerze SMUP ze spisu, brak roku przechodzi do poprzedniego", async (t) => {
  const bodies: string[] = [];
  const { call } = await router(t, "smup", (url, init) => {
    if (url.includes("GetWyszukajWskazniki/nieznane")) return new Response('{"title":"Not Found"}', { status: 404 });
    if (url.includes("GetWyszukajWskazniki")) {
      assert.match(url, /GetWyszukajWskazniki\/odpady%20komunalne\/true\/pl$/);
      return json([{ id_zmiennej: 201, nazwa_zmiennej: "Odpady biodegradowalne zebrane selektywnie", nazwa_obszaru: "Ochrona Środowiska", nazwa_uslugi: "Odpady", nazwa_wymiaru: "Jakość" }]);
    }
    bodies.push(String(init?.body));
    if (bodies.length === 1) return new Response("", { status: 404 });
    return json([{ dimentions: [{ name: "Brak wymiaru", values: [{ name: "Ogółem", value: 28.9, met_jednostka: "%" }] }] }]);
  });
  const found = await call("search", { sources: ["smup"], query: "odpady/komunalne" });
  assert.match(found.text, /"get_record":"smup:201"/);
  const none = await call("search", { sources: ["smup"], query: "nieznane" });
  assert.equal(none.error, false, none.text);
  assert.match(none.text, /"total":0/);
  const out = await call("get_record", { id: "smup:201", params: { jednostka: "1206162" } });
  assert.equal(out.error, false, out.text);
  const year = new Date().getUTCFullYear();
  assert.deepEqual(bodies.map((b) => JSON.parse(b)), [
    { id_teryt: "1618", id_daty: `${year - 1}1231`, id_zmiennej: "201" },
    { id_teryt: "1618", id_daty: `${year - 2}1231`, id_zmiennej: "201" },
  ]);
  assert.match(out.text, new RegExp(`"rok":${year - 2},"wymiary":\\[\\{"nazwa":"Brak wymiaru","wartosci":\\[\\{"nazwa":"Ogółem","wartosc":28.9,"jednostka":"%"\\}`));
});

test("TED: słowa bez operatorów i z odmianą, tytuł po polsku, brak ogłoszenia to czytelny błąd", async (t) => {
  let asked = "";
  const { call } = await router(t, "ted", (url, init) => {
    if (url.endsWith("/9-2026/html")) return new Response("", { status: 404 });
    asked = JSON.parse(String(init?.body)).query;
    return json({ totalNoticeCount: 1, notices: [{
      "publication-number": "885445-2026", "publication-date": "2026-12-21+01:00",
      "notice-title": { eng: "Trams", pol: "Tramwaje" }, "buyer-name": { pol: ["Gmina", "Gmina"] }, "winner-name": { deu: ["Firma GmbH"] },
      "classification-cpv": ["34622100", "34622100"], "total-value": 5, "total-value-cur": ["PLN"],
    }] });
  });
  const search = await call("search", { query: 'tramwaje) OR (sieć', sources: ["ted"], filters: { cpv: "346", date_from: "2026-11-01" } });
  assert.equal(asked, "notice-title~(tramwa* sieć) AND classification-cpv=346* AND publication-date>=20261101 AND buyer-country=POL SORT BY publication-date DESC");
  assert.match(search.text, /"get_record":"ted:885445-2026","title":"Tramwaje","published_at":"2026-12-21","buyer":"Gmina","cpv":\["34622100"\],"value":"5 PLN","winner":"Firma GmbH"/);
  assert.match((await call("get_record", { id: "ted:9-2026" })).text, /nie ma ogłoszenia 9-2026/);
});

test("Baza Konkurencyjności: tytuł bez znaczników, rekord bez osób do kontaktu", async (t) => {
  const { call } = await router(t, "bk", (url) => {
    if (url.includes("/search?")) {
      assert.match(decodeURIComponent(url), /query=drukarka&status\[0\]=PUBLISHED/);
      return json({ data: { advertisements: [{ id: 7, title: ["Zakup <mark>drukarki</mark> 3D"], advertiser_name: ["Firma <mark>Drukarki</mark>"] }], meta: { total: 1 } } });
    }
    return json({ data: { advertisement: {
      title: "Zakup drukarki", status: { name: "Opublikowane" }, advertisement: { number: "2026-1-7" }, contact_persons: [{ surname: "Kowalska", email: "k@example.pl" }],
      advertiser_address_details: { name: "Firma", identification_number: "1", address: { locality: "Kaniów", voivodeship: "śląskie" } },
      orders: [{ title: "Część 1", estimated_value: null, evaluation_criteria: [{ description: "Cena 100%" }],
        order_items: [{ description: "Drukarka", cpv_items: [{ code: "30232100-5", name: "Drukarki" }], fulfillment_places: [], participation_conditions: [{ type: { name: "Doświadczenie" }, description: "brak" }] }] }],
      attachments: [{ name: "Zapytanie", file: { uri: "/api/files/3", created_by: { surname: "Kowalska" } } }],
    } } });
  });
  assert.match((await call("search", { query: "drukarka", sources: ["bk"] })).text, /"title":"Zakup drukarki 3D"/);
  const record = await call("get_record", { id: "bk:7" });
  assert.match(record.text, /30232100-5 Drukarki/);
  assert.match(record.text, /Doświadczenie: brak/);
  assert.match(record.text, /funduszeeuropejskie\.gov\.pl\/api\/files\/3/);
  assert.doesNotMatch(record.text, /Kowalska|k@example/);
});

test("EUREKA: fraza zamiast luźnych słów, a łamanie wierszy źródła nie dzieli zdań", async (t) => {
  const { call } = await router(t, "eureka", (url, init) => {
    if (url.endsWith("/informacje/404")) return new Response("{}", { status: 404 });
    if (url.endsWith("/informacje/5")) {
      const fields = [{ key: "SYG", value: "0111-X" }, { key: "DT_WYD", value: "2026-09-21T00:00" }, { key: "TRESC_INTERESARIUSZ", value: "<p>Państwa\nstanowisko jest\nprawidłowe.</p>" }];
      return json({ nazwa: "Interpretacja indywidualna", dokument: { fields } });
    }
    assert.match(url, /\/informacje\/\?size=5&page=0&sort=DT_WYD%2Cdesc$/);
    const body = JSON.parse(String(init?.body));
    assert.deepEqual([body.searchQuery, body.searchInFullPhrase, body.filter], ["estoński CIT", true, { KATEGORIA_INFORMACJI: [18], DT_WYD_start: "2026-01-01" }]);
    return json({ totalHits: 1, results: [{ ID_INFORMACJI: "5", SYG: "0111-X", KATEGORIA_INFORMACJI: "WIS", STATUS_INFORMACJI: ["Aktualna"], TEZA: "Teza" }] });
  });
  const search = await call("search", { query: "estoński CIT", sources: ["eureka"], filters: { typ: "wis", date_from: "2026-01-01" } });
  assert.match(search.text, /"get_record":"eureka:5","signature":"0111-X","type":"WIS","status":"Aktualna"/);
  assert.match((await call("get_record", { id: "eureka:5" })).text, /Data wydania: 2026-09-21[^]*Państwa stanowisko jest prawidłowe\./);
  assert.match((await call("get_record", { id: "eureka:404" })).text, /nie ma dokumentu 404/);
});

test("CORDIS: apostrof w pytaniu nie zmienia zapytania, uczestnicy z rolą i kwotą", async (t) => {
  let asked = "";
  const project = { id: "101057404", title: "Zero waste", acronym: "ZDZW", ecMaxContribution: "10", relations: { associations: [
    { contenttype: "organization", legalName: "AGH", address: { city: "Krakow", country: "PL" }, attributes: { type: "participant", netEcContribution: "4" } },
    { contenttype: "organization", legalName: "IKERLAN", attributes: { type: "coordinator" } },
    { contenttype: "result", title: "Report" },
  ] } };
  const { call } = await router(t, "cordis", (url) => {
    if (!url.includes("/search/en?")) return json(project);
    asked = new URL(url).searchParams.get("q") ?? "";
    return json({ content: { header: { total: 1 }, hits: [{ source: project }] } });
  });
  const search = await call("search", { query: "women's OR health", sources: ["cordis"], filters: { organizacja: "Akademia Górniczo-Hutnicza'" } });
  assert.equal(asked, "contenttype='project' AND 'women' AND 's' AND 'health' AND /project/relations/associations/organization/legalName='akademia gorniczo-hutnicza' AND relatedRegion/region/euCode='PL'");
  assert.match(search.text, /"get_record":"cordis:101057404"[^]*"coordinator":"IKERLAN"/);
  const record = await call("get_record", { id: "cordis:101057404" });
  assert.match(record.text, /\{"name":"AGH","role":"participant","city":"Krakow","country":"PL","eu_contribution_eur":"4"\}/);
  assert.match(record.text, /"results_total":1,"results":\["Report"\]/);
});

test("NCN: lista i karta z HTML, a nieznany układ strony to błąd, nie zero wyników", async (t) => {
  const { call } = await router(t, "ncn", (url) => {
    const params = new URL(url).searchParams;
    if (params.get("projekt_id") === "9") return new Response("", { status: 404 });
    if (params.has("projekt_id")) return new Response('<nav>Menu</nav><article class="projekt"><h1>Grafen</h1><p>575 900 PLN</p></article><footer>Stopka</footer>');
    if (params.get("slowokluczowe") === "nic") return new Response("<h2>Brak wyników</h2>");
    if (params.get("slowokluczowe") === "awaria") return new Response("<h1>Przerwa techniczna</h1>");
    const entry = (id: number) => `<li class="wyniki__projekt"><p class="wyniki__tytul">${id}. <a href="/?projekt_id=${id}">Grafen &amp; tlenek</a></p><p class="wyniki__kierownik">Kierownik: dr Anna Nowak</p><p class="wyniki__jednostka">UŚ</p></li>`;
    const ids = params.get("strona") === "2" ? [51] : Array.from({ length: 50 }, (_, index) => index + 1);
    return new Response(`<p>Znaleziono 51 projektów</p><ul>${ids.map(entry).join("")}</ul>`);
  });
  const find = (query: string, page = 1) => call("search", { query, sources: ["ncn"], limit_per_source: 20, filters: { page } });
  assert.match((await find("grafen")).text, /"total":51[^]*"get_record":"ncn:1","title":"Grafen & tlenek","leader":"dr Anna Nowak","institution":"UŚ"/);
  assert.deepEqual([...(await find("grafen", 3)).text.matchAll(/"get_record":"ncn:(\d+)"/g)].map((match) => Number(match[1])), [41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51]);
  assert.match((await find("grafen", 4)).text, /"total":51,"page":4,"items":\[\]/);
  assert.match((await find("nic")).text, /"total":0/);
  assert.equal((await find("awaria")).error, true);
  const record = await call("get_record", { id: "ncn:197241" });
  assert.match(record.text, /Grafen\s+575 900 PLN/);
  assert.doesNotMatch(record.text, /Menu|Stopka/);
  assert.match((await call("get_record", { id: "ncn:9" })).text, /nie ma projektu 9/);
});

test("EUR-Lex: numer aktu i sprawy to CELEX, słowa z odmianą bez aktów zmieniających, dokument w kilku plikach", async (t) => {
  let sparql = "";
  const { call } = await router(t, "eurlex", (url) => {
    if (url.endsWith("/celex/52021PC0206")) {
      return new Response('<a href="http://publications.europa.eu/resource/cellar/e0-11eb.0012.03/DOC_1">akt</a><a href="http://publications.europa.eu/resource/cellar/e0-11eb.0012.03/DOC_3">załącznik</a>', { status: 300 });
    }
    if (url === "https://publications.europa.eu/resource/cellar/e0-11eb.0012.03/DOC_1") return new Response("<p>Wniosek Komisji</p>");
    sparql = new URL(url).searchParams.get("query") ?? "";
    const row = (title: string) => ({ celex: { value: "32016R0679" }, title: { value: title }, in_force: { value: "1" } });
    return json({ results: { bindings: [row("RODO"), row("RODO, drugi tytuł")] } });
  });
  const find = async (query: string, filters = {}) => (await call("search", { query, sources: ["eurlex"], filters })).text;
  assert.equal((await find("2016/679")).match(/"get_record":"eurlex:32016R0679"/g)?.length, 1);
  assert.match(sparql, /VALUES \?celex \{ "32016R0679"\^\^xsd:string "32016L0679"/);
  await find("rozporządzenie nr 269/2014");
  assert.match(sparql, /VALUES \?celex \{ "32014R0269"/);
  await find("sprawa C-311/18");
  assert.match(sparql, /VALUES \?celex \{ "62018CJ0311"\^\^xsd:string \}/);
  await find(`ochrona" . } odnawialnej ryb*`, { rodzaj: "dyrektywy" });
  assert.match(sparql, /bif:contains "\([^()"]*'ochrony'[^()"]*\) AND 'odnawialn\*' AND 'ryb' AND NOT 'wykonawcz\*'[^"]*" \. FILTER\(REGEX\(STR\(\?celex\), '\^3\[0-9\]\{4\}L/);
  for (const [word, form] of [["podatek", "podatku"], ["wartość", "wartości"], ["energia", "energii"], ["danych", "dane"]]) {
    await find(word);
    assert.ok(sparql.includes(`'${form}'`), `${word}: brak formy ${form}`);
    assert.ok(!sparql.includes(`'${word.slice(0, 3)}*`), `${word}: krótki rdzeń z gwiazdką przekracza limit czasu`);
  }
  assert.match((await call("get_record", { id: "eurlex:52021PC0206" })).text, /Wniosek Komisji/);
});

test("KRS: firma z rejestru P po braku w S, bez osób i numerów PESEL", async (t) => {
  const { call } = await router(t, "krs", (url) => {
    if (url.includes("rejestr=S")) return new Response("", { status: 404 });
    if (url.includes("0000511513")) return new Response(null, { status: 204 });
    assert.match(url, /0000028860\?rejestr=P&format=json$/);
    const statement = (year: number) => ({ dataZlozenia: `01.06.${year + 1}`, zaOkresOdDo: String(year) });
    return json({ odpis: { naglowekA: { rejestr: "RejP", numerKRS: "0000028860" }, dane: {
      dzial1: { danePodmiotu: { nazwa: "SPÓŁKA AKCYJNA" }, siedzibaIAdres: { adres: { ulica: "CHEMIKÓW", nrDomu: "7", kodPocztowy: "09-411", miejscowosc: "PŁOCK" } },
        kapital: { wysokoscKapitaluZakladowego: { wartosc: "5000,00", waluta: "PLN" } } },
      dzial2: { reprezentacja: { nazwaOrganu: "ZARZĄD", sposobReprezentacji: "SAMODZIELNIE (PESEL 12345678901)", sklad: [{ nazwisko: "KOWALSKA" }] }, prokurenci: [{ rodzajProkury: "ŁĄCZNIE Z KOWALSKĄ" }] },
      dzial3: { przedmiotDzialalnosci: { przedmiotPrzewazajacejDzialalnosci: [{ opis: "RAFINACJA", kodDzial: "19", kodKlasa: "20", kodPodklasa: "Z" }] },
        wzmiankiOZlozonychDokumentach: { wzmiankaOZlozeniuRocznegoSprawozdaniaFinansowego: [2019, 2020, 2021, 2022, 2023, 2024].map(statement) } },
    } } });
  });
  const { text, error } = await call("get_record", { id: "krs:28860" });
  assert.equal(error, false, text);
  assert.match(text, /"address":"CHEMIKÓW 7, 09-411 PŁOCK"[^]*"share_capital":"5000,00 PLN","main_activity":\["19\.20\.Z RAFINACJA"\]/);
  assert.match(text, /"latest_financial_statements":\[\{"filed":"01\.06\.2025","period":"2024"\}/);
  assert.doesNotMatch(text, /KOWALSK|12345678901|"2019"/);
  assert.match((await call("get_record", { id: "krs:511513" })).text, /nie ma aktualnego odpisu podmiotu 0000511513/);
});
