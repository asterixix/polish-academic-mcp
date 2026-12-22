import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMemoryCacheStore } from "../src/cache.js";
import {
  extractCompactHtml,
  extractCompactXml,
  formatAndSliceOutput,
} from "../src/extract.js";
import {
  discoverBitstreamsInText,
  extractTextFromPdfBuffer,
  grepExtractedText,
  parseDelimitedText,
  parseDocumentBuffer,
  rewriteRepositoryContentUrl,
} from "../src/content-fetcher.js";
import { extractDeepenCandidates, formatDeepenFooter } from "../src/router.js";
import { createServer } from "../src/server.js";
import { parseSourceSelection } from "../src/sources.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

type Tool = {
  name: string;
  title?: string;
  description?: string;
  annotations?: {
    title?: string;
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    openWorldHint?: boolean;
  };
  inputSchema: { properties?: Record<string, { description?: string }> };
};

const client = new Client({ name: "router-tests", version: "1.0.0" }, { capabilities: {} });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["--import", "tsx", "src/index.ts"],
  cwd: root,
  stderr: "pipe",
});

let tools: Tool[] = [];

before(async () => {
  await client.connect(transport);
  const listed = await client.listTools();
  tools = listed.tools as Tool[];
});

after(async () => {
  await client.close();
});

test("tryb domyślny (router) wystawia dokładnie 3 skonsolidowane narzędzia Meta-Routera", () => {
  assert.deepEqual(
    tools.map((t) => t.name).sort(),
    ["get_record", "list_sources", "search"],
  );
  for (const tool of tools) {
    assert.ok(tool.title && tool.title.trim().length > 0, `${tool.name} bez title`);
    assert.ok(
      tool.annotations?.title && tool.annotations.title.trim().length > 0,
      `${tool.name} bez annotations.title`,
    );
    assert.equal(tool.annotations?.readOnlyHint, true, `${tool.name} bez readOnlyHint`);
    assert.equal(tool.annotations?.destructiveHint, false, `${tool.name} bez destructiveHint: false`);
    assert.equal(tool.annotations?.openWorldHint, true, `${tool.name} bez openWorldHint`);
    assert.match(
      tool.description ?? "",
      /https:\/\/pamcp\.pl\/connectors/,
      `${tool.name} musi zawierać link do dokumentacji Target API Docs`,
    );
  }
});

test("list_sources zwraca katalog źródeł, kategorii oraz szczegółowe operacje dla wybranej bazy", async () => {
  const allResult = await client.callTool({
    name: "list_sources",
    arguments: { category: "prawo" },
  });
  assert.notEqual(allResult.isError, true);
  const content = (allResult.content as Array<{ type: string; text: string }>)[0]?.text ?? "";
  const parsed = JSON.parse(content) as {
    totalSources: number;
    sources: Array<{ id: string; group: string; operations: unknown[] }>;
  };
  assert.equal(parsed.totalSources, 14);
  assert.deepEqual(
    parsed.sources.map((s) => s.id),
    ["isap", "eli", "saos", "bs_sejm", "krs", "vat", "sejm", "dzienniki", "bzp", "ted", "bk", "eureka", "eurlex", "ceidg"],
  );

  const detailResult = await client.callTool({
    name: "list_sources",
    arguments: { source: "isap", include_operations: true },
  });
  const detailParsed = JSON.parse(
    (detailResult.content as Array<{ type: string; text: string }>)[0]?.text ?? "{}",
  ) as {
    sources: Array<{
      id: string;
      operations: Array<{ operation: string; parameters: Record<string, string> }>;
    }>;
  };
  assert.equal(detailParsed.sources.length, 1);
  assert.equal(detailParsed.sources[0].id, "isap");
  assert.deepEqual(
    detailParsed.sources[0].operations.map((o) => o.operation),
    ["isap_search_acts", "isap_get_act"],
  );
});

// Opisy trafiają do kontekstu każdej rozmowy; podniesienie limitu to świadoma decyzja.
test("tools/list i instrukcje routera mieszczą się w limicie bajtów, w stałej kolejności", () => {
  assert.deepEqual(tools.map((t) => t.name), ["list_sources", "search", "get_record"]);
  const listBytes = Buffer.byteLength(JSON.stringify(tools));
  assert.ok(listBytes <= 8192, `tools/list: ${listBytes} B`);
  const instructionBytes = Buffer.byteLength(client.getInstructions() ?? "");
  assert.ok(instructionBytes <= 2560, `instrukcje: ${instructionBytes} B`);
});

test("błędy mówią, co poprawić: przykład wartości i pominięte źródła", async (t) => {
  const upstream = t.mock.method(globalThis, "fetch", async () => new Response("{}"));
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const routerClient = new Client({ name: "errors-test", version: "1.0.0" });
  const router = createServer({ CACHE_KV: createMemoryCacheStore() }, {
    sources: parseSourceSelection("bzp,nbp").ids,
  });
  t.after(async () => {
    await routerClient.close();
    await router.close();
  });
  await router.connect(serverTransport);
  await routerClient.connect(clientTransport);
  const text = async (args: Record<string, unknown>) =>
    ((await routerClient.callTool({ name: "search", arguments: args })).content as Array<{ text: string }>)[0].text;

  const badDate = await text({ query: "most", sources: ["bzp"], filters: { date_from: "15.01.2026" } });
  assert.match(badDate, /date_from: data w formacie RRRR-MM-DD, np\. 2026-01-15/);

  const noSearch = await text({ query: "euro", sources: ["nbp", "nbpp"] });
  assert.match(noSearch, /Pominięte nieznane lub wyłączone źródła: nbpp/);
  assert.match(noSearch, /Bez wyszukiwania: nbp\. Użyj get_record/);
  assert.equal(upstream.mock.callCount(), 0);
});

test("search mieści się w budżecie, dzieli go między źródła i mówi, jak dostać resztę", async (t) => {
  const long = "Kopernik ".repeat(10_000);
  t.mock.method(globalThis, "fetch", async () =>
    new Response(JSON.stringify({ bibs: [{ id: 1, title: long }], items: [{ title: long }], nextPage: null })));
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const routerClient = new Client({ name: "budget-test", version: "1.0.0" });
  const router = createServer({ CACHE_KV: createMemoryCacheStore() }, {
    sources: parseSourceSelection("katalog_bn,isap").ids,
  });
  t.after(async () => {
    await routerClient.close();
    await router.close();
  });
  await router.connect(serverTransport);
  await routerClient.connect(clientTransport);
  const text = async (name: string, args: Record<string, unknown>) =>
    ((await routerClient.callTool({ name, arguments: args })).content as Array<{ text: string }>)[0].text;

  const both = await text("search", { query: "Kopernik", sources: ["katalog_bn", "isap"], format: "raw" });
  assert.ok(both.length <= 20_000, String(both.length));
  assert.match(both, /=== \[katalog_bn\]/);
  assert.match(both, /=== \[isap\]/);
  assert.match(both, /Pełniej: sources=\["isap"\]/);
  assert.doesNotMatch(both, /offset=/);

  const record = await text("get_record", { id: "katalog_bn:1", format: "raw" });
  assert.match(record, /offset=30000/);

  const list = await text("list_sources", {});
  assert.doesNotMatch(list, /isap_search_acts|operations/);
  assert.match(list, /"id":"isap"/);
});

for (const [sources, seconds] of [
  [["katalog_bn", "isap"], 8],
  [["katalog_bn", "isap", "eli", "saos", "bn", "ruj", "amu"], 15],
] as const) test(`search nie czeka na spóźnione źródło (${sources.length} źródeł, ${seconds} s) i podaje wywołanie do ponowienia`, async (t) => {
  t.mock.method(globalThis, "fetch", (url: string) =>
    String(url).includes("bn.org.pl")
      ? new Promise<Response>(() => {})
      : Promise.resolve(Response.json({ items: [{ title: "Kopernik" }] })));
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const routerClient = new Client({ name: "deadline-test", version: "1.0.0" });
  const deferred: Promise<unknown>[] = [];
  const router = createServer({ CACHE_KV: createMemoryCacheStore(), waitUntil: (task) => deferred.push(task) }, {
    sources: parseSourceSelection(sources.join(",")).ids,
  });
  t.after(async () => {
    await routerClient.close();
    await router.close();
  });
  await router.connect(serverTransport);
  await routerClient.connect(clientTransport);

  // Skraca termin. t.mock.timers ma inny podpis w Node 18 niż w 20+.
  const realSetTimeout = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn: () => void, ms?: number) =>
    realSetTimeout(fn, ms === seconds * 1000 ? 200 : ms));
  const result = await routerClient.callTool({
    name: "search",
    arguments: { query: "Kopernik", sources },
  });
  const text = (result.content as Array<{ text: string }>)[0].text;

  assert.match(text, new RegExp(`Bez odpowiedzi w ${seconds} s: katalog_bn\\.`));
  assert.match(text, /search \{"query":"Kopernik","sources":\["katalog_bn"\]\}/);
  assert.match(text, /=== \[isap\]/);
  assert.doesNotMatch(text, /=== \[katalog_bn\]/);
  assert.ok(!result.isError);
  assert.equal(deferred.length, 1, "spóźnione zapytanie przekazane do waitUntil");
});

test("filtr daty w złym formacie nie trafia do źródła", async (t) => {
  let fetched = 0;
  t.mock.method(globalThis, "fetch", () => {
    fetched++;
    return Promise.resolve(new Response("<OAI-PMH/>"));
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const routerClient = new Client({ name: "date-test", version: "1.0.0" });
  const router = createServer({ CACHE_KV: createMemoryCacheStore() }, {
    sources: parseSourceSelection("rcin").ids,
  });
  t.after(async () => {
    await routerClient.close();
    await router.close();
  });
  await router.connect(serverTransport);
  await routerClient.connect(clientTransport);

  for (const args of [
    { operation: "rcin_search", filters: { from_date: "marzec 2024" } },
    { sources: ["rcin"], filters: { from_date: "2024" } },
  ]) {
    const result = await routerClient.callTool({ name: "search", arguments: args });
    assert.equal(result.isError, true);
    assert.match((result.content as Array<{ text: string }>)[0].text, /from_date: data w formacie RRRR-MM-DD/);
  }
  assert.equal(fetched, 0);
});

test("router przeszukuje katalog BN z kursorem i pobiera rekord pod jego identyfikatorem", async (t) => {
  const requested: URL[] = [];
  t.mock.method(globalThis, "fetch", async (input: string) => {
    const url = new URL(input);
    requested.push(url);
    assert.equal(url.origin + url.pathname, "https://data.bn.org.pl/api/institutions/bibs.json");
    return new Response(JSON.stringify({
      nextPage: url.searchParams.has("id")
        ? null
        : "https://data.bn.org.pl/api/institutions/bibs.json?sinceId=1010601",
      bibs: [{ id: 1010600, title: "Dziady" }],
    }));
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const routerClient = new Client({ name: "katalog-bn-test", version: "1.0.0" });
  const router = createServer({ CACHE_KV: createMemoryCacheStore() }, {
    sources: parseSourceSelection("katalog_bn").ids,
    mode: "router",
  });
  t.after(async () => {
    await routerClient.close();
    await router.close();
  });
  await router.connect(serverTransport);
  await routerClient.connect(clientTransport);

  const result = await routerClient.callTool({
    name: "search",
    arguments: {
      query: "Dziady",
      sources: ["katalog_bn"],
      filters: { author: "Mickiewicz", since_id: 1000000 },
      limit_per_source: 2,
    },
  });
  assert.notEqual(result.isError, true, JSON.stringify(result.content));
  assert.match(JSON.stringify(result.content), /katalog_bn:1010600/);
  assert.deepEqual(Object.fromEntries(requested[0].searchParams), {
    title: "Dziady", author: "Mickiewicz", sinceId: "1000000", limit: "2",
  });

  const record = await routerClient.callTool({ name: "get_record", arguments: { id: "katalog_bn:1010600" } });
  assert.notEqual(record.isError, true, JSON.stringify(record.content));
  assert.match(JSON.stringify(record.content), /Dziady/);
  assert.deepEqual(Object.fromEntries(requested[1].searchParams), { id: "1010600", limit: "1" });

  const titleWithYear = await routerClient.callTool({
    name: "search",
    arguments: { query: "2001: Odyseja kosmiczna", sources: ["katalog_bn"], filters: { year: "2024" } },
  });
  assert.notEqual(titleWithYear.isError, true);
  assert.equal(requested[2].searchParams.get("title"), "2001: Odyseja kosmiczna");
  assert.equal(requested[2].searchParams.get("publicationYear"), "2024");

  const tooMany = await routerClient.callTool({
    name: "search",
    arguments: { operation: "katalog_bn_search", query: "Dziady", filters: { limit: 101, rok: 1999 } },
  });
  assert.notEqual(tooMany.isError, true);
  assert.equal(requested[3].searchParams.get("limit"), "100");
  assert.match(JSON.stringify(tooMany.content), /Pominięte nieznane filtry: rok\..*Parametry katalog_bn_search: .*year/);

  // Nazwa bazy zamiast id i id z prefiksem razem z source.
  const byName = await routerClient.callTool({
    name: "search",
    arguments: { query: "Dziady", sources: ["Katalog Biblioteki Narodowej"] },
  });
  assert.doesNotMatch(JSON.stringify(byName.content), /Pominięte nieznane/);
  const before = requested.length;
  const prefixed = await routerClient.callTool({
    name: "get_record",
    arguments: { source: "katalog_bn", id: "katalog_bn:1010600" },
  });
  assert.notEqual(prefixed.isError, true, JSON.stringify(prefixed.content));
  // Ten sam rekord co wyżej: trafienie w cache, bez nowego zapytania.
  assert.equal(requested.length, before);
});

test("teksty aktu ze źródła eli wskazują eli.gov.pl, a host jest dozwolony", async () => {
  const { discoverBitstreamsInText } = await import("../src/content-fetcher.js");
  const { isDocumentHost } = await import("../src/source-url.js");
  const urls = discoverBitstreamsInText('{"ELI":"DU/2015/478"}', "eli").map((f) => f.url);
  assert.ok(urls.length > 0 && urls.every((u) => u.startsWith("https://eli.gov.pl/api/acts/DU/2015/478/")));
  assert.ok(isDocumentHost("eli.gov.pl"));
});

test("adres i cytat ISAP wskazują ten sam akt; HTML z wiodącym komentarzem jest rozpoznany", async () => {
  const { normalizeEli } = await import("../src/tools/isap.js");
  assert.equal(normalizeEli("WDU20170001777"), "DU/2017/1777");
  assert.equal(normalizeEli("Dz.U. 2017 poz. 1777"), "DU/2017/1777");
  assert.equal(normalizeEli("M.P. z 2019 r. poz. 500"), "MP/2019/500");
  assert.equal(normalizeEli("DU/2026/370"), "DU/2026/370");
  const { looksLikeHtml } = await import("../src/extract.js");
  assert.equal(looksLikeHtml("<!-- base-list -->\n<div>x</div>"), true);
});

test("strona zapory z kodem 200 jest błędem i nie trafia do cache", async (t) => {
  const { cachedFetch } = await import("../src/cache.js");
  t.mock.method(globalThis, "fetch", async () =>
    new Response("<html><head><title>Request Rejected</title></head><body>id 123</body></html>"));
  const kv = createMemoryCacheStore();
  await assert.rejects(cachedFetch(kv, "k", "https://api.sejm.gov.pl/x"), { status: 503 });
  assert.equal(await kv.get("k"), null);
  t.mock.method(globalThis, "fetch", async () =>
    new Response("<!doctype html><html><head><title>Making sure you&#39;re not a bot!</title></head></html>"));
  await assert.rejects(cachedFetch(kv, "a", "https://repod.icm.edu.pl/api/search"), { status: 503 });
  assert.equal(await kv.get("a"), null);
  // PPM: bez tego wyszukiwanie zwracało „0 wyników”, a get_record treść strony blokady.
  t.mock.method(globalThis, "fetch", async () =>
    new Response('<html><body><altcha-widget challengeurl="/altcha"></altcha-widget></body></html>'));
  await assert.rejects(cachedFetch(kv, "p", "https://ppm.edu.pl/resultList.seam"), { status: 503 });
  const { fetchAndParseUrl } = await import("../src/content-fetcher.js");
  await assert.rejects(fetchAndParseUrl("https://ppm.edu.pl/resultList.seam"), /zaporą/);
});

test("adres doi.org działa tylko wtedy, gdy prowadzi do obsługiwanego źródła", async (t) => {
  const { fetchAndParseUrl } = await import("../src/content-fetcher.js");
  const asked: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    asked.push(url);
    if (url === "https://doi.org/10.57903/UJ/A") return Response.redirect("https://uj.rodbuk.pl/citation?persistentId=doi:10.57903/UJ/A");
    if (url.startsWith("https://doi.org/")) return Response.redirect("https://example.org/artykul");
    return new Response("<?xml version='1.0'?>\n<!DOCTYPE html>\n<html><body><script>x()</script><h1>Zbiór danych</h1></body></html>", {
      headers: { "content-type": "text/html" },
    });
  });
  const dataset = await fetchAndParseUrl("https://doi.org/10.57903/UJ/A");
  assert.equal(dataset.detectedFormat, "html");
  assert.match(dataset.text, /Zbiór danych/);
  assert.doesNotMatch(dataset.text, /x\(\)/);
  await assert.rejects(fetchAndParseUrl("https://doi.org/10.1000/x"), /obsługiwanego źródła/);
  assert.equal(asked.some((url) => url.includes("example.org")), false);
});

test("router wyszukuje zbiory online ANK po numerze i odczytuje wszystkie pozycje zespołu", async (t) => {
  const upstream = t.mock.method(globalThis, "fetch", async (input: string) => {
    assert.equal(input, "https://ank.gov.pl/co-robimy/zasob-i-udostepnianie/informacje-o-archiwaliach/zbiory-online/");
    return new Response(`<table>
      <tr><td class="nr">29/5</td><td><a href="https://www.szukajwarchiwach.gov.pl/zespol/-/zespol/1">Księgi grodzkie krakowskie</a></td></tr>
      <tr><td class="nr">29/5</td><td><a href="https://mbc.malopolska.pl/dlibra/publication/2">Akta sejmikowe &amp; grodzkie</a></td></tr>
      <tr><td class="nr">29/50</td><td><a href="https://www.szukajwarchiwach.gov.pl/zespol/-/zespol/3">Inny zespół</a></td></tr>
    </table>`);
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const routerClient = new Client({ name: "ank-test", version: "1.0.0" });
  const router = createServer({ CACHE_KV: createMemoryCacheStore() }, {
    sources: parseSourceSelection("ank").ids,
    mode: "router",
  });
  t.after(async () => {
    await routerClient.close();
    await router.close();
  });
  await router.connect(serverTransport);
  await routerClient.connect(clientTransport);

  const result = await routerClient.callTool({
    name: "search",
    arguments: { query: "29/5", sources: ["ank"], limit_per_source: 1 },
  });
  assert.notEqual(result.isError, true, JSON.stringify(result.content));
  assert.match(JSON.stringify(result.content), /ank:29\/5\b/);
  assert.doesNotMatch(JSON.stringify(result.content), /Inny zespół/);

  const record = await routerClient.callTool({ name: "get_record", arguments: { id: "ank:29/5" } });
  assert.notEqual(record.isError, true, JSON.stringify(record.content));
  const text = JSON.stringify(record.content);
  assert.match(text, /Księgi grodzkie krakowskie/);
  assert.match(text, /Akta sejmikowe & grodzkie/);
  assert.match(text, /mbc\.malopolska\.pl/);
  assert.equal(upstream.mock.callCount(), 1);
});

test("router pobiera tylko dane organizacji KRS i pomija zapis surowego odpisu", async (t) => {
  const upstream = t.mock.method(globalThis, "fetch", async (input: string) => {
    assert.equal(input, "https://api-krs.ms.gov.pl/api/krs/OdpisAktualny/0000030897?rejestr=S&format=json");
    return new Response(JSON.stringify({
      odpis: {
        naglowekA: { rejestr: "RejS", numerKRS: "0000030897" },
        dane: {
          dzial1: {
            danePodmiotu: { nazwa: "Fundacja Testowa", czyPosiadaStatusOPP: true },
            siedzibaIAdres: { siedziba: { miejscowosc: "Warszawa" }, adres: { ulica: "ULICA_TESTOWA" } },
          },
          dzial2: { reprezentacja: { osoba: { pesel: "PESEL_TESTOWY" } } },
        },
      },
    }));
  });
  const cache = createMemoryCacheStore();
  const cachePut = t.mock.method(cache, "put");
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const routerClient = new Client({ name: "krs-test", version: "1.0.0" });
  const router = createServer({ CACHE_KV: cache }, { sources: parseSourceSelection("krs").ids, mode: "router" });
  t.after(async () => {
    await routerClient.close();
    await router.close();
  });
  await router.connect(serverTransport);
  await routerClient.connect(clientTransport);

  const search = await routerClient.callTool({ name: "search", arguments: { query: "Fundacja Testowa", sources: ["krs", "krs"] } });
  assert.equal(search.isError, true);
  assert.equal(upstream.mock.callCount(), 0);

  const record = await routerClient.callTool({ name: "get_record", arguments: { id: "krs:30897" } });
  assert.notEqual(record.isError, true, JSON.stringify(record.content));
  const text = JSON.stringify(record.content);
  assert.match(text, /Fundacja Testowa/);
  assert.match(text, /0000030897/);
  assert.doesNotMatch(text, /PESEL_TESTOWY|ULICA_TESTOWA/);
  assert.equal(cachePut.mock.callCount(), 0);
});

test("router zachowuje kursor KARTY przy obcięciu XML i zgłasza jego odrzucenie", async (t) => {
  t.mock.method(globalThis, "fetch", async (input: string) => {
    const url = new URL(input);
    assert.equal(url.origin, "https://dlibra.karta.org.pl");
    if (url.searchParams.has("resumptionToken")) {
      assert.equal(url.searchParams.get("resumptionToken"), "a&b");
      assert.equal(url.searchParams.has("metadataPrefix"), false);
      return new Response('<OAI-PMH><request>test</request><error code="badResumptionToken">Wygasł</error></OAI-PMH>');
    }
    return new Response(`<OAI-PMH><ListRecords>${"x".repeat(1200)}<resumptionToken>a&amp;b</resumptionToken></ListRecords></OAI-PMH>`);
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const routerClient = new Client({ name: "karta-test", version: "1.0.0" });
  const router = createServer({ CACHE_KV: createMemoryCacheStore() }, {
    sources: parseSourceSelection("karta").ids, mode: "router",
  });
  t.after(async () => {
    await routerClient.close();
    await router.close();
  });
  await router.connect(serverTransport);
  await routerClient.connect(clientTransport);

  const first = await routerClient.callTool({
    name: "search",
    arguments: { operation: "karta_list_records", format: "raw", max_chars: 1000 },
  });
  assert.notEqual(first.isError, true, JSON.stringify(first.content));
  assert.match(JSON.stringify(first.content), /resumption_token\): a&b/);

  const next = await routerClient.callTool({
    name: "search",
    arguments: { operation: "karta_list_records", filters: { resumption_token: "a&b" }, format: "raw" },
  });
  assert.equal(next.isError, true);
  assert.match(JSON.stringify(next.content), /badResumptionToken/);
});

test("extract.ts oczyszcza HTML, usuwa base64 i wspiera stronicowanie offset/maxChars", () => {
  const noisyHtml = `
    <!DOCTYPE html>
    <html>
      <head><style>body { color: red; }</style><script>alert(1);</script></head>
      <body>
        <img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAUA" />
        <table>
          <tr><th>Nazwisko</th><th>Imię</th><th>Akcja</th></tr>
          <tr><td>Kowalski</td><td>Jan</td><td><a href="/record/123">Szczegóły</a></td></tr>
        </table>
      </body>
    </html>
  `;
  const compact = extractCompactHtml(noisyHtml);
  assert.doesNotMatch(compact, /alert\(1\)/);
  assert.doesNotMatch(compact, /iVBORw0KGgo/);
  assert.match(compact, /Kowalski \| Jan \| Szczegóły \[\/record\/123\]/);

  const xml = `<OAI-PMH>\n  <record>\n    <title>Test</title>\n  </record>\n</OAI-PMH>`;
  assert.equal(
    extractCompactXml(xml),
    "<OAI-PMH>\n<record>\n<title>Test</title>\n</record>\n</OAI-PMH>",
  );

  const longText = "A".repeat(2500);
  const page1 = formatAndSliceOutput(longText, { format: "raw", offset: 0, maxChars: 1000 });
  assert.match(page1, /wyświetlono znaki 0–1000 z 2500/);
  assert.match(page1, /offset=1000/);
});

test("extractDeepenCandidates wyciąga kandydatów get_record z JSON narzędzi Krakowa (slug, dataset_id, id artykułu)", () => {
  const odJson = JSON.stringify({
    items: [
      { slug: "bezrobotni-i-oferty-pracy-w-krakowie-od-2023-roku", id: "bezrobotni-i-oferty-pracy-w-krakowie-od-2023-roku", source: "krakow_od", title: "Bezrobotni i oferty pracy w Krakowie, od 2023 roku" },
      { slug: "mieszkancy-zameldowani-na-pobyt-staly", id: "mieszkancy-zameldowani-na-pobyt-staly", source: "krakow_od", title: "Mieszkańcy Krakowa zameldowani na pobyt stały" },
    ],
  });
  const od = extractDeepenCandidates("krakow_od", odJson);
  assert.deepEqual(
    od.map((c) => `${c.source}:${c.id}`),
    ["krakow_od:bezrobotni-i-oferty-pracy-w-krakowie-od-2023-roku", "krakow_od:mieszkancy-zameldowani-na-pobyt-staly"],
  );
  assert.match(od[0].label ?? "", /Bezrobotni i oferty pracy/);

  const msipJson = JSON.stringify({
    catalog_items: [{ dataset_id: 1483, id: 1483, source: "krakow_msip", title: "Dzielnice" }],
    geoportal: { results: [{ metadata_id: "47d6a24d-4e25-58a6-ac1a-5461d3470000", title: "Oferty inwestycyjne" }] },
  });
  const msip = extractDeepenCandidates("krakow_msip", msipJson);
  assert.deepEqual(msip.map((c) => `${c.source}:${c.id}`), ["krakow_msip:1483"]);

  const footer = formatDeepenFooter([...od, ...msip]);
  assert.match(footer, /REKORDY DO POGŁĘBIENIA/);
  assert.match(footer, /- krakow_od:bezrobotni-i-oferty-pracy-w-krakowie-od-2023-roku — Bezrobotni/);
  assert.equal(formatDeepenFooter([]), "");
  assert.deepEqual(extractDeepenCandidates("krakow_od", "to nie jest JSON"), []);
});

test("extractDeepenCandidates bierze uuid z wyników ruj_search jako kandydata get_record", () => {
  const rujJson = JSON.stringify({
    items: [{ uuid: "c0a587ac-5fe6-4860-871d-5cd448fa29d7", handle: "item/567862", title: "Wprowadzenie" }],
  });
  const ruj = extractDeepenCandidates("ruj", rujJson);
  assert.deepEqual(ruj.map((c) => `${c.source}:${c.id}`), ["ruj:c0a587ac-5fe6-4860-871d-5cd448fa29d7"]);

  const itemJson = JSON.stringify({
    uuid: "c0a587ac-5fe6-4860-871d-5cd448fa29d7",
    self: { href: "https://ruj.uj.edu.pl/server/api/core/items/c0a587ac-5fe6-4860-871d-5cd448fa29d7" },
  });
  const files = discoverBitstreamsInText(itemJson, "ruj");
  assert.ok(files.some((f) => f.url === "https://ruj.uj.edu.pl/server/api/core/items/c0a587ac-5fe6-4860-871d-5cd448fa29d7/bundles"));
});

test("extractDeepenCandidates pomija ID kategorii i instytucji z zagnieżdżonych relacji (dane.gov.pl)", () => {
  const daneJson = JSON.stringify({
    data: [
      {
        id: 4321,
        attributes: { title: "Cudzoziemcy", category: { id: 149, title: "Regiony i miasta" }, categories: [{ id: 5 }] },
        relationships: { institution: { data: { type: "institutions", id: "194" } } },
      },
    ],
  });
  const dane = extractDeepenCandidates("dane", daneJson);
  assert.deepEqual(dane.map((c) => `${c.source}:${c.id}`), ["dane:4321"]);
});

test("content-fetcher.ts wyodrębnia tekst z PDF (FlateDecode + BT/ET), CSV/TSV z grep oraz wykrywa bitstreamy", () => {
  // 1) Synthetic PDF with FlateDecode content stream
  const contentStream = "BT /F1 12 Tf 72 720 Td [(Polska Akademia Nauk) -200 (Raport Badawczy 2026)] TJ ET";
  const compressed = deflateSync(Buffer.from(contentStream, "latin1"));
  const pdfHeader = Buffer.from(
    "%PDF-1.4\n1 0 obj\n<< /Type /Page >>\nendobj\n2 0 obj\n<< /Filter /FlateDecode /Length " +
      compressed.length +
      " >>\nstream\r\n",
    "latin1",
  );
  const pdfFooter = Buffer.from("\r\nendstream\nendobj\n%%EOF", "latin1");
  const pdfBuf = Buffer.concat([pdfHeader, compressed, pdfFooter]);

  const extractedPdf = extractTextFromPdfBuffer(pdfBuf);
  assert.equal(extractedPdf.pageCountEstimate, 1);
  assert.match(extractedPdf.text, /Polska Akademia Nauk Raport Badawczy 2026/);

  // 2) CSV parsing + grep filtering
  const csvSample = [
    "Nazwisko;Imie;Miejscowosc;Rok",
    "Kowalski;Jan;Warszawa;1912",
    "Nowak;Anna;Krakow;1920",
    "Kowalski;Piotr;Lublin;1935",
  ].join("\n");
  const parsedCsv = parseDelimitedText(csvSample, { grep: "Kowalski" });
  assert.equal(parsedCsv.totalRows, 3);
  assert.equal(parsedCsv.matchedRows, 2);
  assert.match(parsedCsv.text, /Kowalski \| Jan \| Warszawa \| 1912/);
  assert.doesNotMatch(parsedCsv.text, /Nowak/);

  // 3) Bitstream discovery from ISAP & DSpace JSON
  const sampleRecord = JSON.stringify({
    ELI: "DU/2023/123",
    _links: {
      self: {
        href: "https://ruj.uj.edu.pl/server/api/core/items/3fa85f64-5717-4562-b3fc-2c963f66afa6",
      },
    },
    file: "https://example.edu.pl/bitstreams/999/content",
    sheet: "https://archiwum.plock.ap.gov.pl/wp-content/uploads/2021/03/GENEA.xlsx",
  });
  const files = discoverBitstreamsInText(sampleRecord, "isap");
  assert.ok(files.some((f) => f.url.endsWith("DU/2023/123/text.pdf")));
  assert.ok(files.some((f) => f.url.endsWith("/bundles")));
  assert.ok(files.some((f) => f.url.endsWith("GENEA.xlsx")));

  const isapWithoutEli = JSON.stringify({
    pos: 1289,
    publisher: "DU",
    textPDF: true,
    year: 2026,
    references: { "Podstawa prawna": [{ id: "DU/2026/1287" }] },
  });
  const isapFiles = discoverBitstreamsInText(isapWithoutEli, "isap");
  assert.ok(isapFiles.some((f) => f.url.endsWith("/acts/DU/2026/1289/text.pdf")));
  assert.equal(isapFiles.some((f) => f.url.includes("/1287/")), false);

  const oaiWithSchema = `<OAI-PMH xmlns="http://www.openarchives.org/OAI/2.0/" xsi:schemaLocation="http://www.openarchives.org/OAI/2.0/ http://www.openarchives.org/OAI/2.0/OAI-PMH.xsd"><self-uri xlink:href="https://bibliotekanauki.pl/articles/1193117.pdf" /></OAI-PMH>`;
  const oaiFiles = discoverBitstreamsInText(oaiWithSchema, "bn");
  assert.equal(oaiFiles.some((f) => f.url.includes("OAI-PMH.xsd")), false);
  assert.ok(oaiFiles.some((f) => f.url === "https://bibliotekanauki.pl/articles/1193117.pdf"));

  assert.equal(
    rewriteRepositoryContentUrl(
      "https://jbc.bj.uj.edu.pl/dlibra/applet/publication/425260/edition/472659?handler=pdf",
    ),
    "https://jbc.bj.uj.edu.pl/Content/472659/",
  );

  const longLine = `${"x".repeat(800)}podatku dochodowego od osób prawnych${"y".repeat(800)}`;
  const grepped = grepExtractedText(longLine, "podatk");
  assert.equal(grepped.matchCount, 1);
  assert.match(grepped.matchedText, /podatku dochodowego/);
  assert.ok(grepped.matchedText.length < 600);

  // 4) parseDocumentBuffer with grep on PDF
  const doc = parseDocumentBuffer(pdfBuf, "https://example.org/test.pdf", "application/pdf", {
    grep: "Akademia",
  });
  assert.equal(doc.detectedFormat, "pdf");
  assert.match(doc.text, /Znaleziono 1 wystąpień wzorca "Akademia"/);
});

test("parseDocumentBuffer oznacza PDF bez warstwy tekstowej jako needsFile", () => {
  const doc = parseDocumentBuffer(Buffer.from("%PDF-1.4\n%%EOF"), "https://x.test/a.pdf", "application/pdf");
  assert.equal(doc.metadata.needsFile, true);
  assert.ok(doc.raw);
});
