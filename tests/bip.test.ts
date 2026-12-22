import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMemoryCacheStore } from "../src/cache.js";
import { BIP_REGISTER_HOSTS, JST, type JstRow } from "../src/jst-index.js";
import { parseRobots, robotsAllowsPath, robotsPatternMatches } from "../src/robots.js";
import { createServer } from "../src/server.js";
import { isBipHost } from "../src/tools/bip.js";
import { chooseUnit } from "../src/tools/jst-units.js";

type Reply = (url: URL, init?: RequestInit) => Response | undefined;

/** Granular server with bip and the router; every request goes to `reply`, robots.txt is 404 unless it answers. */
async function bip(t: TestContext, reply: Reply) {
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    requests.push(`${init?.method ?? "GET"} ${url.href}`);
    return reply(url, init) ?? new Response("nie ma", { status: 404 });
  });
  const connect = async (mode: "granular" | "router") => {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "bip-test", version: "1.0.0" });
    const server = createServer({ CACHE_KV: createMemoryCacheStore() }, { sources: ["bip"], mode });
    t.after(async () => {
      await client.close();
      await server.close();
    });
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    return async (name: string, args: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: args });
      return { error: result.isError === true, text: (result.content as { text: string }[]).map((c) => c.text).join("\n") };
    };
  };
  return { call: await connect("granular"), router: () => connect("router"), requests };
}

// Each test takes its own unit, because robots.txt verdicts stay in memory per site.
const used = new Set<string>();
function unit(platform: string): JstRow & { origin: string } {
  const row = JST.find((r) => r[4] === platform && r[3].startsWith("https://") && !used.has(new URL(r[3]).origin));
  assert.ok(row, `brak jednostki na platformie ${platform}`);
  used.add(new URL(row[3]).origin);
  return Object.assign([...row] as unknown as JstRow, { origin: new URL(row[3]).origin });
}
const html = (body: string) => new Response(`<html><body>${body}</body></html>`, { headers: { "content-type": "text/html; charset=utf-8" } });
const parsed = (text: string) => JSON.parse(text) as { items: { title: string; url: string }[]; note?: string; total?: number };

test("spis: 2825 jednostek, poprawne kody i hosty, bez danych kontaktowych", () => {
  assert.equal(JST.length, 2825);
  assert.equal(new Set(JST.map((r) => r[0])).size, 2825);
  for (const [teryt, name, , bip, , www] of JST) {
    assert.match(teryt, /^\d{7}$/);
    assert.ok(name.length > 1);
    for (const address of [bip, www].filter(Boolean)) {
      const url = new URL(address);
      assert.match(url.protocol, /^https?:$/, address);
      assert.equal(url.port + url.username + url.password, "", address);
      assert.match(url.hostname, /^(?=.*[a-z])[a-z0-9_.-]+\.[a-z]{2,}$/, address);
    }
  }
  const all = JSON.stringify(JST) + [...BIP_REGISTER_HOSTS].join(" ");
  assert.doesNotMatch(all, /[\w.+-]+@[\w-]+\.\w/);
  assert.doesNotMatch(all, /\b\d{2,3}[ -]\d{3}[ -]\d{2}[ -]\d{2}\b/);
  for (const host of BIP_REGISTER_HOSTS) assert.match(host, /^[a-z0-9_.-]+\.[a-z]{2,}$/, host);
  // Sites where anyone can publish are not BIP pages, even if the register links to them.
  for (const host of ["www.facebook.com", "sites.google.com", "www.onet.pl"]) assert.equal(isBipHost(host), false, host);
});

test("jednostka: pełne nazwy urzędów i kod TERYT wskazują jedną jednostkę", () => {
  const expected: Record<string, string> = {
    "Urząd Miasta i Gminy Skawina": "Skawina",
    "Miasto i Gmina Skawina": "Skawina",
    "Gmina Kraków": "Kraków",
    "Gmina Miejska Kraków": "Kraków",
    "m.st. Warszawa": "Warszawa",
    "Miasto Stołeczne Warszawa": "Warszawa",
    "Urząd Marszałkowski Województwa małopolskie": "Województwo małopolskie",
    "1261011": "Kraków",
  };
  for (const [query, name] of Object.entries(expected)) assert.equal(chooseUnit(query, "BIP")[1], name, query);
  assert.equal(chooseUnit("Gmina Tarnów", "BIP")[2], "GW");
});

test("robots.txt: grupa *, najdłuższy wzorzec, remis dla allow, * i $", () => {
  const rules = parseRobots(
    ["User-agent: Googlebot", "Disallow: /", "", "User-agent: *", "Disallow: /zalaczniki", "Allow: /zalaczniki/jawne", "Disallow: /*.pdf$", "", "User-agent: *", "Disallow: /print.jsp"].join("\n"),
  );
  assert.equal(rules.length, 4);
  assert.equal(robotsAllowsPath(rules, "/"), true);
  assert.equal(robotsAllowsPath(rules, "/zalaczniki/1"), false);
  assert.equal(robotsAllowsPath(rules, "/zalaczniki/jawne/1"), true);
  assert.equal(robotsAllowsPath(rules, "/a/b.pdf"), false);
  assert.equal(robotsAllowsPath(rules, "/a/b.pdf?x=1"), true);
  assert.equal(robotsAllowsPath(rules, "/print.jsp?id=1"), false);
  assert.equal(robotsAllowsPath(rules, "/robots.txt"), true);
  assert.equal(robotsAllowsPath(parseRobots("User-agent: *\nDisallow: /a\nAllow: /a"), "/a"), true);
  assert.equal(robotsPatternMatches("/*&acceye=*", "/x?a=1&acceye=2"), true);
  assert.equal(robotsAllowsPath(parseRobots("User-agent: *\nDisallow: /wójt"), "/w%C3%B3jt/1"), false);
  // A pattern of many stars stays linear.
  const started = Date.now();
  robotsPatternMatches(`/${"*a".repeat(2000)}b`, `/${"a".repeat(50_000)}`);
  assert.ok(Date.now() - started < 1000);
});

test("bip_search: Madkom przez API, bez artykułów wycofanych w robots.txt", async (t) => {
  const row = unit("madkom");
  const { call, requests } = await bip(t, (url) => {
    if (url.pathname === "/robots.txt") return new Response("User-agent: *\nDisallow: /ugx/Article/get/id,2.html\n");
    if (url.pathname === "/api/articles/1") {
      return Response.json({ title: "Uchwała", content: "<p>Treść uchwały budżetowej.</p>", basicData: { active: "2026-01-02 10:00:00" }, attachments: [{ name: "zal.pdf", link: "e,pobierz,get.html?id=5" }] });
    }
    if (url.pathname.includes("/articles")) {
      return Response.json({
        total: 2,
        elements: [
          { id: "1", link: "ugx,a,1,uchwala.html", title: "Uchwała  budżetowa", date: "2026-01-02 10:00", menu: { name: "Uchwały", contextFriendlyUrl: "ugx" } },
          { id: "2", link: "ugx,a,2,wycofana.html", title: "Wycofana", menu: { contextFriendlyUrl: "ugx" } },
        ],
      });
    }
  });
  const out = await call("bip_search", { query: "budżet", jednostka: row[0] });
  assert.equal(out.error, false, out.text);
  const body = parsed(out.text);
  assert.deepEqual(body.items.map((i) => i.title), ["Uchwała budżetowa"]);
  assert.equal(body.items[0].url, `${row.origin}/ugx,a,1,uchwala.html`);
  assert.ok(requests.some((r) => r.includes("/api/contexts/") && r.includes("s=bud%C5%BC")));
  const article = await call("bip_get", { id: `bip:${row.origin}/ugx,a,1,uchwala.html` });
  assert.match(article.text, /Treść uchwały budżetowej/);
  assert.match(article.text, /e,pobierz,get\.html\?id=5/);
  const grep = await call("bip_get", { id: `${row.origin}/ugx,a,1,uchwala.html`, grep: "nieobecne" });
  assert.doesNotMatch(grep.text, /Treść uchwały budżetowej/);
  assert.match((await call("bip_get", { id: `${row.origin}/ugx,a,2,wycofana.html` })).text, /nie pozwala/);
  assert.ok(!requests.some((r) => r.endsWith("/api/articles/2")));
});

test("bip_search: INTERmedia wysyła formularz POST, a linki z menu nie są wynikami", async (t) => {
  const row = unit("intermedia");
  let form = "";
  const { call } = await bip(t, (url, init) => {
    if (url.pathname === "/robots.txt") return undefined;
    if (url.search === "?find=1") {
      form = String(init?.body);
      return html('<a href="?bip=1&amp;cid=9">Menu: budżet</a><a href="?bip=2&amp;cid=5&amp;id=7">Uchwała budżetowa 2027\u{E0049}\u{E0067}</a>');
    }
    return html('<a href="?bip=1&amp;cid=9">Menu: budżet</a>');
  });
  const body = parsed((await call("bip_search", { query: "budżet", jednostka: row[0] })).text);
  assert.match(form, /fpack%5Bfraza%5D=bud%C5%BCet/);
  assert.deepEqual(body.items.map((i) => i.title), ["Uchwała budżetowa 2027"]);
});

test("bip_search: wyniki lubelskie na tej samej ścieżce co wyszukiwarka", async (t) => {
  const row = unit("lubelskie");
  const { call } = await bip(t, (url) => {
    if (url.searchParams.get("id") === "szukaj") {
      return html('Dokumenty - pasujących wyników: 1 <a href="?id=94&amp;action=details&amp;document_id=787796">Uchwała budżetowa</a> <a href="?id=szukaj&amp;page=2">2</a>');
    }
    if (url.pathname !== "/robots.txt") return html("<a href='?id=6'>Start</a>");
  });
  const body = parsed((await call("bip_search", { query: "budżet", jednostka: row[0] })).text);
  assert.deepEqual(body.items.map((i) => i.title), ["Uchwała budżetowa"]);
  assert.equal(body.total, 1);
});

test("bip_search: Netkoncept bierze adres wyszukiwarki z formularza strony", async (t) => {
  const row = unit("netkoncept");
  const { call } = await bip(t, (url) => {
    if (url.pathname === "/robots.txt") return undefined;
    if (url.pathname === "/14/wyniki-wyszukiwania.html") {
      return html('Znaleziono stron: <span>1 071</span><ul class="searchResult"><li><a href="/11873/projekt-budzetu.html?searchKey=bud%C5%BCet">Projekt budżetu</a></li></ul><a href="/12/wyszukiwarka-zaawansowana.html">Wyszukiwarka zaawansowana</a>');
    }
    return html(`<form action="${url.origin}/14/wyniki-wyszukiwania.html\n" class="search__form"></form>`);
  });
  const body = parsed((await call("bip_search", { query: "budżet", jednostka: row[0] })).text);
  assert.deepEqual(body.items.map((i) => i.title), ["Projekt budżetu"]);
  assert.equal(body.total, 1071);
});

test("bip_search: extranet od bloku wyników, bez stronicowania i adresów w tytule", async (t) => {
  const row = unit("extranet");
  const { call } = await bip(t, (url) => {
    if (url.pathname === "/robots.txt") return undefined;
    if (url.pathname === "/redir,szukaj") {
      return html(
        '<a href="844,budzet-gminy">Budżet gminy (menu wyszukiwarki)</a> Razem odnalezionych wyników: 40 <a href="redir,szukaj?search_page=2&amp;szukaj=x">2</a>' +
          `<ol class="szukaj_wyniki"><li><a href="${url.origin}/861,plan?tresc=6179#plik_956">[ID:956]<br><cite>${url.origin}/861,plan?tresc=6179</cite> Plan rozwoju</a></li></ol>`,
      );
    }
    return html("<p>BIP</p>");
  });
  const body = parsed((await call("bip_search", { query: "budżet", jednostka: row[0] })).text);
  assert.deepEqual(body.items, [{ title: "Plan rozwoju", url: `${row.origin}/861,plan?tresc=6179`, get_record: `bip:${row.origin}/861,plan?tresc=6179` }]);
  assert.equal(body.total, 40);
});

test("bip_search: brak wyników, za dużo wyników i nierozpoznana strona to różne komunikaty", async (t) => {
  const pages = ["Nie znaleziono elementów pasujących do kryteriów.", "Lista wyników jest zbyt długa, proszę zawęzić kryteria wyszukiwania.", "<a href='/inne'>Coś innego</a>"];
  const notes = [];
  for (const page of pages) {
    const row = unit("logonet");
    const { call } = await bip(t, (url) => (url.pathname === "/wyszukiwarka" ? html(page) : url.pathname === "/robots.txt" ? undefined : html("<p>BIP</p>")));
    const body = parsed((await call("bip_search", { query: "budżet", jednostka: row[0] })).text);
    assert.equal(body.items.length, 0);
    notes.push(body.note);
  }
  assert.match(notes[0] ?? "", /nie znalazła/);
  assert.match(notes[1] ?? "", /węższą frazę/);
  assert.match(notes[2] ?? "", /Nie rozpoznano/);
});

test("bip_search: strona bez obsługiwanej wyszukiwarki daje menu, nazwa wieloznaczna daje kody TERYT", async (t) => {
  const row = unit("2clickportal");
  const { call, requests } = await bip(t, (url) =>
    url.pathname === "/robots.txt" ? undefined : html(`<a href="${url.origin}/#menu">Przejdź do menu</a><a href="/uchwaly">Uchwały rady</a>`),
  );
  const body = parsed((await call("bip_search", { query: "budżet", jednostka: row[0] })).text);
  assert.deepEqual(body.items.map((i) => i.title), ["Uchwały rady"]);
  assert.match(body.note ?? "", /nie szukano w treści/);
  const ambiguous = await call("bip_search", { query: "budżet", jednostka: "Bolesławiec" });
  assert.equal(ambiguous.error, true);
  assert.match(ambiguous.text, /0201011 Bolesławiec \(gmina miejska/);
  assert.equal(requests.filter((r) => r.includes("/robots.txt")).length, 1);
});

test("bip_get: tylko hosty ze spisu, z robots.txt; brak robots.txt z błędem serwera blokuje odczyt", async (t) => {
  const open = unit("logonet");
  const closed = unit("logonet");
  const down = unit("logonet");
  const { call, requests } = await bip(t, (url) => {
    if (url.origin === closed.origin && url.pathname === "/robots.txt") return new Response("User-agent: *\nDisallow: /\n");
    if (url.origin === down.origin && url.pathname === "/robots.txt") return new Response("błąd", { status: 503 });
    if (url.pathname === "/robots.txt") return undefined;
    if (url.pathname === "/przekierowanie") return new Response(null, { status: 302, headers: { location: `${closed.origin}/x` } });
    if (url.pathname === "/stare.doc") return new Response(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]));
    return html("<h1>Zarządzenie</h1><p>Treść zarządzenia wójta.</p>");
  });
  const ok = await call("bip_get", { id: `bip:${open.origin}/wiadomosci/1/wiadomosc/2/zarzadzenie` });
  assert.equal(ok.error, false, ok.text);
  assert.match(ok.text, /Treść zarządzenia wójta/);
  assert.match((await call("bip_get", { id: "https://example.com/x" })).text, /nie ma w spisie/);
  assert.match((await call("bip_get", { id: `${closed.origin}/x` })).text, /robots\.txt strony nie pozwala/);
  assert.match((await call("bip_get", { id: `${down.origin}/x` })).text, /robots\.txt nie odpowiada/);
  assert.ok(!requests.some((r) => r.includes("example.com") || r === `GET ${closed.origin}/x` || r === `GET ${down.origin}/x`));
  assert.match((await call("bip_get", { id: `${open.origin}/stare.doc` })).text, /nie odczytał treści tego pliku/);
  const redirected = await call("bip_get", { id: `${open.origin}/przekierowanie` });
  assert.equal(redirected.error, true);
  assert.match(redirected.text, /robots\.txt strony nie pozwala/);
});

test("get_record: długi dokument BIP czyta się dalej przez offset, a grep widzi całość", async (t) => {
  const row = unit("bipnet");
  const long = Array.from({ length: 3000 }, (_, i) => `<p>Akapit ${i} uchwały.</p>`).join("");
  const { router } = await bip(t, (url) => (url.pathname === "/robots.txt" ? undefined : html(long)));
  const call = await router();
  const url = `${row.origin}/kategorie/1/artykuly/3-dluga`;
  const second = await call("get_record", { url, offset: 20_000, max_chars: 5000 });
  assert.match(second.text, /Akapit 1010 uchwały/);
  assert.match(second.text, /Akapit 1200 uchwały/);
  assert.match((await call("get_record", { url, grep: "Akapit 2999" })).text, /Akapit 2999 uchwały/);
});

test("get_record: adres strony BIP trafia do bip_get", async (t) => {
  const row = unit("bipnet");
  const { router } = await bip(t, (url) => (url.pathname === "/robots.txt" ? undefined : html("<p>Uchwała rady gminy w sprawie budżetu.</p>")));
  const call = await router();
  for (const args of [{ url: `${row.origin}/kategorie/1/artykuly/2-uchwala` }, { id: `bip:${row.origin}/kategorie/1/artykuly/2-uchwala` }]) {
    const out = await call("get_record", args);
    assert.equal(out.error, false, out.text);
    assert.match(out.text, /Uchwała rady gminy/);
  }
});
