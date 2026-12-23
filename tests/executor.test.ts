import assert from "node:assert/strict";
import type { Server } from "node:http";
import { createServer as createHttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { webcrypto } from "node:crypto";
import { createExecutor } from "../cloud/executor/server.js";
import { memoryKv } from "../cloud/src/db-memory.js";
import type { CloudEnv } from "../cloud/src/env.js";
import { callMcpTool } from "../cloud/src/tool-bridge.js";
import { createMemoryCacheStore } from "../src/cache.js";
import { PACKAGE_VERSION_FALLBACK } from "../src/server.js";

if (!globalThis.crypto) Object.defineProperty(globalThis, "crypto", { value: webcrypto });

const KEY = "test-executor-key";

async function listen(t: TestContext, server: Server): Promise<string> {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => {
    server.closeAllConnections?.();
    server.close();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function workerEnv(origin?: string, extra: Partial<CloudEnv> = {}): CloudEnv {
  return {
    DB: {} as D1Database,
    CACHE_KV: memoryKv(),
    EXECUTOR_KEY: KEY,
    ...(origin
      ? { EXECUTOR: { fetch: (url: string, init: RequestInit) => fetch(origin + new URL(url).pathname, init) } as unknown as Fetcher }
      : {}),
    ...extra,
  };
}

const post = (origin: string, body: unknown, key = KEY) =>
  fetch(`${origin}/call`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

test("cache z limitem znaków usuwa najstarsze wpisy i nie liczy nadpisanego klucza dwa razy", async () => {
  const store = createMemoryCacheStore(10);
  await store.put("a", "1234");
  await store.put("a", "12345");
  await store.put("b", "12345");
  assert.equal(await store.get("a"), "12345");
  await store.put("c", "1");
  assert.deepEqual([await store.get("a"), await store.get("b"), await store.get("c")], [null, "12345", "1"]);
  await store.put("za-duzy", "x".repeat(11));
  assert.equal(await store.get("za-duzy"), null);
  await store.put("d", "1234567890");
  assert.equal(await store.get("d"), "1234567890");
});

test("usługa odrzuca zły klucz, inną wersję i niepoprawną treść", async (t) => {
  const origin = await listen(t, createExecutor(KEY));
  const call = { version: PACKAGE_VERSION_FALLBACK, name: "list_sources", args: {}, credentials: {} };

  const rejected = await post(origin, call, "zly-klucz");
  assert.equal(rejected.status, 401);
  assert.deepEqual(await rejected.json(), { error: "Unauthorized" });
  assert.equal((await fetch(`${origin}/call`, { method: "POST", body: "{}" })).status, 401);
  assert.equal((await post(origin, { ...call, version: "0.0.1" })).status, 409);
  assert.equal((await post(origin, "{zepsute")).status, 400);
  assert.equal((await post(origin, "null")).status, 400);
  assert.equal((await fetch(`${origin}/inne`)).status, 404);
  assert.deepEqual(await (await fetch(`${origin}/health`)).json(), { version: PACKAGE_VERSION_FALLBACK });

  const ok = await post(origin, { ...call, args: { source: "nbp" } });
  assert.equal(ok.status, 200);
  const { result } = (await ok.json()) as { result: { isError: boolean; content: Array<{ text: string }> } };
  assert.equal(result.isError, false);
  assert.match(result.content[0].text, /nbp_get_gold/);
});

test("Worker oddaje wynik z serwera w Polsce, z polskimi znakami i dużą treścią", async (t) => {
  const text = "Zażółć gęślą jaźń ".repeat(60_000);
  let received: Record<string, unknown> = {};
  const origin = await listen(
    t,
    createHttpServer((request, response) => {
      let body = "";
      request.setEncoding("utf8").on("data", (chunk: string) => (body += chunk)).on("end", () => {
        received = JSON.parse(body) as Record<string, unknown>;
        response.end(JSON.stringify({ result: { content: [{ type: "text", text }], isError: false } }));
      });
    }),
  );
  const env = workerEnv(origin, { CORE_API_KEY: "core", OPENALEX_API_KEY: "openalex" });
  const result = await callMcpTool(env, "search", { query: "żubr" }, ["bn"]);
  assert.equal(result.content[0].text, text);
  assert.deepEqual(received, {
    version: PACKAGE_VERSION_FALLBACK,
    credentials: { CORE_API_KEY: "core" },
    name: "search",
    args: { query: "żubr" },
    sources: ["bn"],
    mode: "router",
  });
});

test("Worker i usługa dają tę samą odpowiedź na prawdziwe wywołanie", async (t) => {
  const origin = await listen(t, createExecutor(KEY));
  const remote = await callMcpTool(workerEnv(origin), "list_sources", { source: "isap" });
  const local = await callMcpTool(workerEnv(), "list_sources", { source: "isap" });
  assert.deepEqual(remote, JSON.parse(JSON.stringify(local)));
});

test("gdy serwer w Polsce zawodzi, Worker odpowiada sam", async (t) => {
  t.mock.method(console, "warn", () => {});
  const answers = async (env: CloudEnv) => {
    const result = await callMcpTool(env, "list_sources", { source: "nbp" });
    assert.match(result.content[0].text ?? "", /nbp_get_gold/);
  };
  const broken = (handler: Parameters<typeof createHttpServer>[1]) => listen(t, createHttpServer(handler));

  await answers(workerEnv());
  await answers(workerEnv("http://127.0.0.1:1"));
  await answers(workerEnv(await listen(t, createExecutor("inny-klucz"))));
  await answers(workerEnv(await broken((_, response) => response.writeHead(409).end("{}"))));
  await answers(workerEnv(await broken((_, response) => response.end('{"result":'))));
  await answers(workerEnv(await broken((_, response) => response.end("{}"))));
  await answers(workerEnv(await broken((_, response) => {
    response.writeHead(200).flushHeaders();
    setTimeout(() => response.destroy(), 20);
  })));

  let calls = 0;
  const unused = workerEnv(await broken((_, response) => { calls++; response.end("{}"); }), { EXECUTOR_KEY: undefined });
  await answers(unused);
  assert.equal(calls, 0);
});

test("Worker nie czeka na serwer, który nie przyjmuje zapytania albo zawisł po przyjęciu", async (t) => {
  t.mock.method(console, "warn", () => {});
  const { callExecutor } = await import("../cloud/src/executor.js");
  const silent = await listen(t, createHttpServer(() => {}));
  const stuck = await listen(t, createHttpServer((_, response) => response.writeHead(200).flushHeaders()));
  const limits = { acceptMs: 50, graceMs: 50 };
  const call = { name: "search", args: {}, timeoutMs: 50 };
  const started = Date.now();
  assert.equal(await callExecutor(workerEnv(silent), call, limits), null);
  assert.equal(await callExecutor(workerEnv(stuck), call, limits), null);
  assert.ok(Date.now() - started < 2_000);
});

test("zapytania do NCN zostają w Workerze", async () => {
  const { callExecutor, workerOnly } = await import("../cloud/src/executor.js");
  const env = workerEnv(undefined, { EXECUTOR: { fetch: () => assert.fail("wysłano na serwer") } as unknown as Fetcher });
  const ncn = [
    { name: "ncn_search", args: { query: "grafen" } },
    { name: "search", args: { query: "grafen", sources: ["ruj", "ncn"] } },
    { name: "search", args: { operation: "ncn_search", filters: { kierownik: "Sitko" } } },
    { name: "get_record", args: { id: "ncn:197241" } },
    { name: "get_record", args: { source: "NCN", id: "197241" } },
    { name: "get_record", args: { url: "https://projekty.ncn.gov.pl/?projekt_id=197241" } },
    { name: "search", args: { query: "grafen" }, sources: ["ncn"] as const },
  ];
  for (const call of ncn) assert.equal(await callExecutor(env, call), null, JSON.stringify(call));
  assert.equal(workerOnly({ name: "search", args: { query: "granty NCN", sources: ["ruj"] }, sources: ["ruj", "ncn"] }), false);
});

test("wyjątek narzędzia na serwerze wraca jako błąd, bez powtarzania zapytania w Workerze", async (t) => {
  const origin = await listen(t, createHttpServer((_, response) => response.end('{"error":"MCP error -32001: Request timed out"}')));
  await assert.rejects(callMcpTool(workerEnv(origin), "search", { query: "x" }), /Request timed out/);
});

test("kontrola źródeł idzie przez serwer w Polsce, a jego brak zapisuje jedno ostrzeżenie", async (t) => {
  t.mock.method(console, "warn", () => {});
  const { probeAll } = await import("../cloud/src/source-health.js");
  const { HOSTED_SOURCE_IDS } = await import("../src/sources.js");
  const events: unknown[][] = [];
  const DB = { prepare: () => ({ bind: (...values: unknown[]) => ({ run: async () => void events.push(values) }) }) } as unknown as D1Database;
  const seen: Array<{ name: string; mode: string; fresh: boolean }> = [];
  const origin = await listen(
    t,
    createHttpServer((request, response) => {
      let body = "";
      request.on("data", (chunk: Buffer) => (body += chunk)).on("end", () => {
        seen.push(JSON.parse(body) as (typeof seen)[number]);
        response.end('{"result":{"content":[{"type":"text","text":"rekord"}],"isError":false}}');
      });
    }),
  );
  const rows = await probeAll(workerEnv(origin, { DB }), "t1");
  assert.equal(rows.length, HOSTED_SOURCE_IDS.length);
  assert.ok(seen.length > 50 && seen.every((call) => call.mode === "granular" && call.fresh));
  assert.equal(rows.filter((row) => row.status === "ok").length, seen.length);
  assert.ok(!seen.some((call) => call.name.startsWith("ncn_")));
  assert.equal(events.length, 0);

  t.mock.method(globalThis, "fetch", async () => new Response("{}", { status: 503 }));
  await probeAll(workerEnv("http://127.0.0.1:1", { DB }), "t2");
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].slice(1, 3), ["warn", "executor"]);
});
