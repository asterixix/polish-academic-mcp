import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { webcrypto } from "node:crypto";

if (!globalThis.crypto) Object.defineProperty(globalThis, "crypto", { value: webcrypto });

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("cloud/ zawiera konfigurację Workers, migrację D1 i logo", () => {
  const required = [
    "cloud/package.json",
    "cloud/wrangler.jsonc",
    "cloud/tsconfig.json",
    "cloud/migrations/0001_init.sql",
    "cloud/web/public/logo.jpg",
    "cloud/web/package.json",
    "cloud/web/astro.config.mjs",
    "cloud/src/index.ts",
    "cloud/src/auth.ts",
    "cloud/src/webauthn.ts",
    "cloud/src/oauth.ts",
    "cloud/src/quota.ts",
    "cloud/src/mcp-transport.ts",
    "cloud/src/ui.ts",
    "docs/CLOUDFLARE.md",
  ];
  for (const path of required) {
    assert.ok(existsSync(resolve(root, path)), `brak pliku: ${path}`);
  }
  const sql = readFileSync(resolve(root, "cloud/migrations/0001_init.sql"), "utf8");
  for (const table of [
    "users",
    "webauthn_credentials",
    "oauth_clients",
    "oauth_codes",
    "oauth_tokens",
    "usage_quotas",
  ]) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}`));
  }
  assert.ok(readFileSync(resolve(root, "cloud/public/logo.jpg")).byteLength > 1000);
});

test("src/server.ts ma fallback wersji dla Workers", () => {
  const source = readFileSync(resolve(root, "src/server.ts"), "utf8");
  assert.match(source, /PACKAGE_VERSION_FALLBACK/);
  assert.match(source, /catch\s*\{/);
});

test("PBKDF2 hash/verify i HMAC sesji działają w Web Crypto", async () => {
  const { hashPassword, verifyPassword, signPayload, verifyPayload, sha256Base64Url } =
    await import("../cloud/src/crypto-util.js");
  const encoded = await hashPassword("sekretne-haslo-123");
  assert.match(encoded, /^pbkdf2\$100000\$/);
  assert.equal(await verifyPassword("sekretne-haslo-123", encoded), true);
  assert.equal(await verifyPassword("zle", encoded), false);

  const token = await signPayload("test-secret", { uid: "u1", exp: 9_999_999_999 });
  const payload = await verifyPayload<{ uid: string }>("test-secret", token);
  assert.equal(payload?.uid, "u1");
  assert.equal(await verifyPayload("other", token), null);

  const challenge = await sha256Base64Url("verifier-abc");
  assert.ok(challenge.length > 20);
});

test("klucz okresu limitu MCP: reset ostatniego dnia miesiąca o 17:00 (Warszawa)", async () => {
  const { monthPeriodKey, mcpLimit, nextMonthResetMessage } = await import("../cloud/src/quota.js");
  // 2026-10-31 16:59 Warszawa -> nadal październik; 17:00 -> listopad
  assert.equal(monthPeriodKey(new Date("2026-10-31T15:59:00Z")), "2026-10");
  assert.equal(monthPeriodKey(new Date("2026-10-31T16:00:00Z")), "2026-11");
  assert.match(nextMonthResetMessage("2026-10"), /^31\.10\.2026 o 17:00/);
  assert.equal(mcpLimit({ MCP_MONTHLY_LIMIT: "100" } as import("../cloud/src/env.js").CloudEnv), 100);
});

test("quota D1: blokada po limicie MCP 100, limit 0 wyłącza", async () => {
  const { MemoryD1 } = await import("../cloud/src/db-memory.js");
  const { consumeQuota, getQuota, mcpSubject, monthPeriodKey } =
    await import("../cloud/src/quota.js");

  const db = new MemoryD1();
  const env = { DB: db as unknown as D1Database } as import("../cloud/src/env.js").CloudEnv;
  const period = monthPeriodKey();
  const subject = mcpSubject("user-1");

  for (let i = 0; i < 100; i += 1) {
    const { consumed, quota } = await consumeQuota(env, subject, "mcp_monthly", period, 100);
    assert.equal(consumed, true);
    assert.equal(quota.used, i + 1);
  }
  const full = await getQuota(env, subject, "mcp_monthly", period, 100);
  assert.equal(full.used, 100);
  assert.equal(full.allowed, false);
  const blocked = await consumeQuota(env, subject, "mcp_monthly", period, 100);
  assert.equal(blocked.consumed, false);
  assert.equal(blocked.quota.used, 100);
  const disabled = await consumeQuota(env, mcpSubject("user-2"), "mcp_monthly", period, 0);
  assert.equal(disabled.consumed, false);
  assert.equal(disabled.quota.used, 0);
});

async function quotaTestEnv() {
  const { MemoryD1, memoryKv } = await import("../cloud/src/db-memory.js");
  const db = new MemoryD1();
  const env = {
    DB: db as unknown as D1Database,
    CACHE_KV: memoryKv(),
    SESSION_SECRET: "unit-test-secret",
    PUBLIC_BASE_URL: "https://pamcp.example",
    MCP_MONTHLY_LIMIT: "1",
  } as import("../cloud/src/env.js").CloudEnv;
  return { db, env, origin: "https://pamcp.example" };
}

test("GET /api/quota zwraca limity i terminy resetu po zalogowaniu", async () => {
  const { createSessionCookie } = await import("../cloud/src/auth.js");
  const { default: worker } = await import("../cloud/src/index.js");
  const { db, env, origin } = await quotaTestEnv();
  db.users.push({ id: "quota-user" });
  const cookie = (await createSessionCookie(env, "quota-user")).split(";")[0];
  const response = await worker.fetch(
    new Request(`${origin}/api/quota`, { headers: { cookie } }),
    env,
    {} as ExecutionContext,
  );
  assert.equal(response.status, 200);
  const { authenticated, mcp, resets } = await response.json();
  assert.equal(authenticated, true);
  assert.equal(mcp.limit, 1);
  assert.match(resets.mcp, /o 17:00/);
  const anon = await worker.fetch(new Request(`${origin}/api/quota`), env, {} as ExecutionContext);
  assert.deepEqual(await anon.json(), { authenticated: false, mcp: null, resets: { mcp: null } });
});

test("MCP i legacy SSE współdzielą ostatnie miejsce w limicie", async () => {
  const { sha256Base64Url } = await import("../cloud/src/crypto-util.js");
  const { handleMcpRoutes } = await import("../cloud/src/mcp-transport.js");
  const { db, env, origin } = await quotaTestEnv();
  const userId = "mcp-user";
  const token = "quota-test-token";
  db.users.push({ id: userId });
  db.oauth_tokens.push({
    token_hash: await sha256Base64Url(token),
    user_id: userId,
    expires_at: new Date(Date.now() + 60_000).toISOString(),
  });
  const post = (path: string, body: unknown) =>
    handleMcpRoutes(
      new Request(`${origin}${path}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
      env,
      path,
    );
  const call = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_sources" } };
  const notification = await post("/mcp", { ...call, id: undefined });
  assert.equal(notification?.status, 202);
  assert.equal((await post("/api/search", { query: " " }))?.status, 400);
  assert.equal((await post("/api/fetch", { id: 42 }))?.status, 400);
  const malformed = await post("/messages", { ...call, params: { name: [] } });
  assert.equal((await malformed!.json()).error.code, -32602);
  assert.equal(db.usage_quotas.length, 0);
  const responses = await Promise.all([post("/mcp", call), post("/messages", call)]);
  assert.deepEqual(responses.map((response) => response?.status), [200, 200]);
  const results = await Promise.all(responses.map((response) => response!.json()));
  assert.deepEqual(results.map(({ result }) => result.isError).sort(), [false, true]);
  assert.match(results.find(({ result }) => result.isError).result.content[0].text, /limit|przydział/i);
  assert.equal(db.usage_quotas[0].used_count, 1);
  assert.equal((await post("/api/search", { query: "test" }))?.status, 429);
  assert.equal((await post("/api/fetch", { id: "ruj:1" }))?.status, 429);
});

test("rejestracja i logowanie email+hasło ustawiają sesję", async () => {
  const { MemoryD1, memoryKv } = await import("../cloud/src/db-memory.js");
  const { handleAuthRoutes } = await import("../cloud/src/auth.js");
  const db = new MemoryD1();
  const env = {
    DB: db as unknown as D1Database,
    CACHE_KV: memoryKv(),
    SESSION_SECRET: "unit-test-secret",
  } as import("../cloud/src/env.js").CloudEnv;

  const register = await handleAuthRoutes(
    new Request("https://example.com/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "badacz@example.com",
        password: "haslo-testowe-9",
        display_name: "Badacz",
      }),
    }),
    env,
    "/api/auth/register",
  );
  assert.ok(register);
  assert.equal(register!.status, 200);
  const setCookie = register!.headers.get("set-cookie") ?? "";
  assert.match(setCookie, /pamcp_session=/);
  const regJson = (await register!.json()) as { user: { email: string } };
  assert.equal(regJson.user.email, "badacz@example.com");

  const login = await handleAuthRoutes(
    new Request("https://example.com/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "badacz@example.com", password: "haslo-testowe-9" }),
    }),
    env,
    "/api/auth/login",
  );
  assert.equal(login!.status, 200);

  const bad = await handleAuthRoutes(
    new Request("https://example.com/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "badacz@example.com", password: "zle" }),
    }),
    env,
    "/api/auth/login",
  );
  assert.equal(bad!.status, 401);
});

test("OAuth 2.1: discovery, DCR, PKCE authorize+token", async () => {
  const { MemoryD1, memoryKv } = await import("../cloud/src/db-memory.js");
  const { handleOAuthRoutes, authorizationServerMetadata, protectedResourceMetadata } =
    await import("../cloud/src/oauth.js");
  const { handleAuthRoutes, SESSION_COOKIE } = await import("../cloud/src/auth.js");
  const { signPayload } = await import("../cloud/src/crypto-util.js");
  const { sha256Base64Url } = await import("../cloud/src/crypto-util.js");

  const meta = authorizationServerMetadata("https://pamcp.example");
  assert.equal(meta.authorization_endpoint, "https://pamcp.example/oauth/authorize");
  assert.equal(meta.registration_endpoint, "https://pamcp.example/oauth/register");
  assert.equal("client_id_metadata_document_supported" in meta, false);
  assert.deepEqual(meta.code_challenge_methods_supported, ["S256"]);
  assert.equal(protectedResourceMetadata("https://pamcp.example").resource, "https://pamcp.example/mcp");

  const db = new MemoryD1();
  const env = {
    DB: db as unknown as D1Database,
    CACHE_KV: memoryKv(),
    SESSION_SECRET: "unit-test-secret",
    APP_NAME: "Polish Academic MCP",
    PUBLIC_BASE_URL: "https://pamcp.example",
  } as import("../cloud/src/env.js").CloudEnv;

  // Create user + session cookie
  await handleAuthRoutes(
    new Request("https://pamcp.example/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "oauth@example.com", password: "haslo-testowe-9" }),
    }),
    env,
    "/api/auth/register",
  );
  const userId = db.users[0].id as string;
  const session = await signPayload("unit-test-secret", {
    uid: userId,
    exp: Math.floor(Date.now() / 1000) + 3600,
  });

  const discovery = await handleOAuthRoutes(
    new Request("https://pamcp.example/.well-known/oauth-authorization-server"),
    env,
    "/.well-known/oauth-authorization-server",
  );
  assert.equal(discovery!.status, 200);

  const reg = await handleOAuthRoutes(
    new Request("https://pamcp.example/oauth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "Claude",
        redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
        token_endpoint_auth_method: "none",
      }),
    }),
    env,
    "/oauth/register",
  );
  assert.equal(reg!.status, 201);
  const client = (await reg!.json()) as { client_id: string };
  assert.match(client.client_id, /^pamcp_/);

  const verifier = "test-code-verifier-0123456789abcdef";
  const challenge = await sha256Base64Url(verifier);
  const authorizeUrl = new URL("https://pamcp.example/oauth/authorize");
  authorizeUrl.searchParams.set("client_id", client.client_id);
  authorizeUrl.searchParams.set("redirect_uri", "https://claude.ai/api/mcp/auth_callback");
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("code_challenge", challenge);
  authorizeUrl.searchParams.set("code_challenge_method", "S256");
  authorizeUrl.searchParams.set("scope", "mcp");
  authorizeUrl.searchParams.set("state", "xyz");
  authorizeUrl.searchParams.set("consent", "1");

  const authz = await handleOAuthRoutes(
    new Request(authorizeUrl, {
      method: "GET",
      headers: { cookie: `${SESSION_COOKIE}=${session}` },
    }),
    env,
    "/oauth/authorize",
  );
  assert.equal(authz!.status, 302);
  const location = authz!.headers.get("location") ?? "";
  assert.match(location, /code=/);
  const code = new URL(location).searchParams.get("code");
  assert.ok(code);

  const tokenRes = await handleOAuthRoutes(
    new Request("https://pamcp.example/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: code!,
        redirect_uri: "https://claude.ai/api/mcp/auth_callback",
        client_id: client.client_id,
        code_verifier: verifier,
      }),
    }),
    env,
    "/oauth/token",
  );
  assert.equal(tokenRes!.status, 200);
  const tokens = (await tokenRes!.json()) as {
    access_token: string;
    refresh_token: string;
    token_type: string;
  };
  assert.equal(tokens.token_type, "Bearer");
  assert.ok(tokens.access_token.length > 10);
  assert.ok(tokens.refresh_token.length > 10);
});

test("OAuth 2.1: OpenCode i RFC 8252 loopback IP z dynamicznym portem (127.0.0.1 / localhost)", async (t) => {
  const { MemoryD1, memoryKv } = await import("../cloud/src/db-memory.js");
  const { handleOAuthRoutes, isRedirectUriAllowed } = await import("../cloud/src/oauth.js");
  const { handleAuthRoutes, SESSION_COOKIE } = await import("../cloud/src/auth.js");
  const { signPayload, sha256Base64Url } = await import("../cloud/src/crypto-util.js");

  // Jednostkowe dopasowanie loopback wg RFC 8252 §7.3
  const opencodeAllowed = ["http://127.0.0.1/callback", "http://localhost/callback"];
  assert.equal(isRedirectUriAllowed("http://127.0.0.1:55197/callback", opencodeAllowed), true);
  assert.equal(isRedirectUriAllowed("http://localhost:55197/callback", opencodeAllowed), true);
  assert.equal(isRedirectUriAllowed("http://127.0.0.1:9999/callback", opencodeAllowed), true);
  assert.equal(isRedirectUriAllowed("http://[::1]:55197/callback", ["http://[::1]/callback"]), true);
  // Odrzucenie niewłaściwej ścieżki i zewnętrznych domen
  assert.equal(isRedirectUriAllowed("http://127.0.0.1:55197/wrong", opencodeAllowed), false);
  assert.equal(isRedirectUriAllowed("https://evil.com/callback", opencodeAllowed), false);
  assert.equal(isRedirectUriAllowed("http://evil.com:55197/callback", opencodeAllowed), false);

  const db = new MemoryD1();
  const env = {
    DB: db as unknown as D1Database,
    CACHE_KV: memoryKv(),
    SESSION_SECRET: "unit-test-secret",
    APP_NAME: "Polish Academic MCP",
    PUBLIC_BASE_URL: "https://pamcp.example",
  } as import("../cloud/src/env.js").CloudEnv;

  // Stwórz użytkownika i sesję
  await handleAuthRoutes(
    new Request("https://pamcp.example/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "opencode-user@example.com", password: "haslo-testowe-9" }),
    }),
    env,
    "/api/auth/register",
  );
  const userId = db.users[0].id as string;
  const session = await signPayload("unit-test-secret", {
    uid: userId,
    exp: Math.floor(Date.now() / 1000) + 3600,
  });

  // Wstępna rejestracja klienta OpenCode (symulacja pobrania z https://opencode.ai/oauth/opencode/client.json)
  const openCodeClientId = "https://opencode.ai/oauth/opencode/client.json";
  assert.equal(db.oauth_clients.length, 0);
  t.mock.method(globalThis, "fetch", async (input: string) => {
    assert.equal(input, openCodeClientId);
    return Response.json({ client_id: openCodeClientId, client_name: "OpenCode", redirect_uris: opencodeAllowed });
  });

  const verifier = "m_X4k6HfFrZxVz-iuBoRrp7uozma9jt-dQs5S_vnXkE_verifier";
  const challenge = await sha256Base64Url(verifier);
  const dynamicRedirectUri = "http://127.0.0.1:55197/callback";

  // Żądanie authorize z dynamicznym portem 55197
  const authorizeUrl = new URL("https://pamcp.example/oauth/authorize");
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("client_id", openCodeClientId);
  authorizeUrl.searchParams.set("code_challenge", challenge);
  authorizeUrl.searchParams.set("code_challenge_method", "S256");
  authorizeUrl.searchParams.set("redirect_uri", dynamicRedirectUri);
  authorizeUrl.searchParams.set("state", "mQmMQEeLV3y0RU6O_NYy_fjWgMOaMNy8YMQqHOkmYIk");
  authorizeUrl.searchParams.set("scope", "mcp");
  authorizeUrl.searchParams.set("resource", "https://pamcp.example/mcp");
  authorizeUrl.searchParams.set("consent", "1");

  const authz = await handleOAuthRoutes(
    new Request(authorizeUrl, {
      method: "GET",
      headers: { cookie: `${SESSION_COOKIE}=${session}` },
    }),
    env,
    "/oauth/authorize",
  );

  assert.equal(authz!.status, 302);
  const location = authz!.headers.get("location") ?? "";
  assert.ok(location.startsWith("http://127.0.0.1:55197/callback?"));
  assert.equal(db.oauth_clients[0]?.client_id, openCodeClientId);
  assert.deepEqual(JSON.parse(String(db.oauth_clients[0]?.redirect_uris)), opencodeAllowed);
  assert.match(location, /code=/);
  assert.match(location, /state=mQmMQEeLV3y0RU6O_NYy_fjWgMOaMNy8YMQqHOkmYIk/);
  const code = new URL(location).searchParams.get("code")!;
  assert.ok(code);

  // Wymiana kodu na tokeny w /oauth/token
  const tokenRes = await handleOAuthRoutes(
    new Request("https://pamcp.example/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: dynamicRedirectUri,
        client_id: openCodeClientId,
        code_verifier: verifier,
      }),
    }),
    env,
    "/oauth/token",
  );

  assert.equal(tokenRes!.status, 200);
  const tokens = (await tokenRes!.json()) as {
    access_token: string;
    refresh_token: string;
    token_type: string;
  };
  assert.equal(tokens.token_type, "Bearer");
  assert.ok(tokens.access_token.length > 10);
  assert.ok(tokens.refresh_token.length > 10);
});

test("OAuth replaces stale metadata for an existing verified client", async (t) => {
  const { handleOAuthRoutes } = await import("../cloud/src/oauth.js");
  const { db, env, origin } = await quotaTestEnv();
  const clientId = "https://opencode.ai/oauth/opencode/client.json";
  const currentRedirect = "http://127.0.0.1/callback";

  db.oauth_clients.push({
    client_id: clientId,
    client_name: "Old OpenCode",
    client_secret: crypto.randomUUID(),
    redirect_uris: JSON.stringify(["http://127.0.0.1/old-callback"]),
    grant_types: "authorization_code",
    token_endpoint_auth_method: "client_secret_post",
  });
  t.mock.method(globalThis, "fetch", async (input: string) => {
    assert.equal(input, clientId);
    return Response.json({
      client_id: clientId,
      client_name: "OpenCode",
      redirect_uris: [currentRedirect],
    });
  });

  const authorize = new URL("/oauth/authorize", origin);
  authorize.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: currentRedirect,
    response_type: "code",
    code_challenge: "a".repeat(43),
    code_challenge_method: "S256",
  }).toString();

  const response = await handleOAuthRoutes(new Request(authorize), env, authorize.pathname);
  assert.equal(response?.status, 302);
  assert.equal(new URL(response!.headers.get("location")!).pathname, "/login");
  assert.deepEqual(db.oauth_clients, [{
    client_id: clientId,
    client_name: "OpenCode",
    client_secret: null,
    redirect_uris: JSON.stringify([currentRedirect]),
    grant_types: "authorization_code,refresh_token",
    token_endpoint_auth_method: "none",
  }]);
});

test("/mcp odrzuca zbyt dużą paczkę JSON-RPC, a odpowiedzi Workera mają HSTS", async () => {
  const { sha256Base64Url } = await import("../cloud/src/crypto-util.js");
  const { default: worker } = await import("../cloud/src/index.js");
  const { db, env, origin } = await quotaTestEnv();
  const token = "batch-test-token";
  db.users.push({ id: "batch-user" });
  db.oauth_tokens.push({
    token_hash: await sha256Base64Url(token),
    user_id: "batch-user",
    expires_at: new Date(Date.now() + 60_000).toISOString(),
  });
  const post = (size: number) =>
    worker.fetch(
      new Request(`${origin}/mcp`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(Array.from({ length: size }, (_, id) => ({ jsonrpc: "2.0", id, method: "ping" }))),
      }),
      env,
      {} as ExecutionContext,
    );
  const accepted = await post(100);
  assert.equal(accepted.status, 200);
  assert.equal((await accepted.json()).length, 100);
  const rejected = await post(101);
  assert.equal(rejected.status, 400);
  assert.equal(rejected.headers.get("strict-transport-security"), "max-age=31536000");
});

test("Worker serves JavaScript assets and returns a non-cacheable 404 for an old chunk", async () => {
  const { default: worker } = await import("../cloud/src/index.js");
  const { env, origin } = await quotaTestEnv();
  const currentPath = "/assets/DocsPage-current.js";
  env.ASSETS = {
    fetch: async (request: Request) =>
      new URL(request.url).pathname === currentPath
        ? new Response("export {};", { headers: { "content-type": "application/javascript" } })
        : new Response("<!doctype html>", { headers: { "content-type": "text/html; charset=utf-8" } }),
  } as unknown as Fetcher;

  const asset = await worker.fetch(new Request(origin + currentPath), env, {} as ExecutionContext);
  assert.equal(asset.status, 200);
  assert.equal(asset.headers.get("content-type"), "application/javascript");

  const stale = await worker.fetch(
    new Request(origin + "/assets/DocsPage-previous.js"),
    env,
    {} as ExecutionContext,
  );
  assert.equal(stale.status, 404);
  assert.equal(stale.headers.get("cache-control"), "no-store");
  assert.equal(await stale.text(), "");
});

test("MCP JSON-RPC initialize i tools/list zwracają kontrakt", async () => {
  const { handleMcpJsonRpc } = await import("../cloud/src/tool-bridge.js");
  const { createMemoryCacheStore } = await import("../src/cache.js");
  // Minimal env: tool-bridge uses toCoreEnv which needs CACHE_KV as KVNamespace.
  // For list via createServer we need a CacheStore-compatible binding through wrapKv —
  // call handleMcpJsonRpc initialize which does not hit tools.
  const init = await handleMcpJsonRpc(
    {
      DB: {} as D1Database,
      CACHE_KV: {
        async get() {
          return null;
        },
        async put() {},
        async delete() {},
        async list() {
          return { keys: [], list_complete: true, cacheStatus: null };
        },
        async getWithMetadata() {
          return { value: null, metadata: null, cacheStatus: null };
        },
      } as unknown as KVNamespace,
    },
    { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
  );
  assert.equal(
    init?.result && (init.result as { serverInfo: { name: string } }).serverInfo.name,
    "Polish Academic MCP",
  );

  // Smoke: createMemoryCacheStore still works for local CLI path
  const store = createMemoryCacheStore();
  await store.put("k", "v", { expirationTtl: 60 });
  assert.equal(await store.get("k"), "v");
});

test("zgodność z katalogami Claude, ChatGPT i Perplexity: adnotacje narzędzi, konto recenzenckie, /api/directory-metadata i ai-plugin.json", async () => {
  const { MemoryD1, memoryKv } = await import("../cloud/src/db-memory.js");
  const { handleAuthRoutes } = await import("../cloud/src/auth.js");
  const { handleMcpRoutes } = await import("../cloud/src/mcp-transport.js");
  const { handleMcpJsonRpc } = await import("../cloud/src/tool-bridge.js");
  const { reviewerDemoCredentials } = await import("../cloud/src/env.js");

  const db = new MemoryD1();
  const env = {
    DB: db as unknown as D1Database,
    CACHE_KV: memoryKv(),
    SESSION_SECRET: "unit-test-secret",
    REVIEWER_DEMO_EMAIL: "reviewer@example.com",
    REVIEWER_DEMO_PASSWORD: "unit-test-reviewer-password",
    PUBLIC_BASE_URL: "https://pamcp.example",
  } as import("../cloud/src/env.js").CloudEnv;

  // 1) Reviewer demo account auto-provisions on login without manual sign-up or 2FA
  const demo = reviewerDemoCredentials(env);
  const demoLogin = await handleAuthRoutes(
    new Request("https://pamcp.example/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: demo.email, password: demo.password }),
    }),
    env,
    "/api/auth/login",
  );
  assert.ok(demoLogin);
  assert.equal(demoLogin!.status, 200);
  const demoUser = (await demoLogin!.json()) as { user: { email: string; display_name: string } };
  assert.equal(demoUser.user.email, demo.email);

  // 2) MCP tools/list returns title + readOnlyHint/destructiveHint/openWorldHint booleans
  const listRes = await handleMcpJsonRpc(
    env,
    { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
    undefined,
    "router",
  );
  const listedTools = (
    listRes?.result as {
      tools: Array<{
        name: string;
        title?: string;
        annotations?: {
          title?: string;
          readOnlyHint?: boolean;
          destructiveHint?: boolean;
          openWorldHint?: boolean;
        };
      }>;
    }
  ).tools;
  assert.equal(listedTools.length, 3);
  for (const t of listedTools) {
    assert.ok(t.title && t.title.length > 0, `brak title w ${t.name}`);
    assert.ok(t.annotations?.title && t.annotations.title.length > 0, `brak annotations.title w ${t.name}`);
    assert.equal(t.annotations?.readOnlyHint, true);
    assert.equal(t.annotations?.destructiveHint, false);
    assert.equal(t.annotations?.openWorldHint, true);
  }

  // 2b) /.well-known/mcp.json returns single unified MCP Server Card with 3 tools
  const mcpCardRes = await handleMcpRoutes(
    new Request("https://pamcp.example/.well-known/mcp.json"),
    env,
    "/.well-known/mcp.json",
  );
  assert.equal(mcpCardRes?.status, 200);
  const mcpCard = (await mcpCardRes!.json()) as {
    remotes: Array<{ url: string }>;
    tools: Array<{ name: string; annotations: { readOnlyHint: boolean; destructiveHint: boolean } }>;
  };
  assert.equal(mcpCard.remotes.length, 1);
  assert.equal(mcpCard.remotes[0].url, "https://pamcp.example/mcp");
  assert.equal(mcpCard.tools.length, 3);

  // 3) /.well-known/ai-plugin.json and /api/directory-metadata comply with naming & contact rules
  const pluginRes = await handleMcpRoutes(
    new Request("https://pamcp.example/.well-known/ai-plugin.json"),
    env,
    "/.well-known/ai-plugin.json",
  );
  assert.equal(pluginRes?.status, 200);
  const pluginJson = (await pluginRes!.json()) as {
    name_for_human: string;
    name_for_model: string;
    contact_email: string;
  };
  assert.equal(pluginJson.name_for_human, "Polish Academic");
  assert.equal(pluginJson.name_for_model, "polish_academic");
  assert.equal(pluginJson.contact_email, "artur@sendyka.dev");

  const metaRes = await handleMcpRoutes(
    new Request("https://pamcp.example/api/directory-metadata"),
    env,
    "/api/directory-metadata",
  );
  assert.equal(metaRes?.status, 200);
  const metaJson = (await metaRes!.json()) as {
    name: string;
    slug: string;
    website_url: string;
    repository_url: string;
    example_prompts: string[];
    annotations_summary: { router_tool_count: number; granular_tool_count: number };
  };
  assert.equal(metaJson.name, "Polish Academic MCP");
  assert.equal(metaJson.slug, "polish-academic-mcp");
  assert.equal(metaJson.website_url, "https://pamcp.pl");
  assert.equal(metaJson.repository_url, "https://github.com/asterixix/polish-academic-mcp");
  assert.ok(metaJson.example_prompts.length >= 4);
  assert.equal(metaJson.annotations_summary.router_tool_count, 3);
  assert.equal(metaJson.annotations_summary.granular_tool_count, 181); // 197 bez lokalnych: vat (2), kvk (1), nid (1), ceidg (2), uprp (2), rspo (1), plock_genea (1), repod (2), dvuw (2), ppm (2)
});

test("UI zawiera strony privacy/terms/connectors i logo w markupie", async () => {
  const { privacyPageHtml, termsPageHtml, connectorsPageHtml, docsPageHtml, renderAuthorizePage } = await import(
    "../cloud/src/ui.js"
  );
  assert.match(privacyPageHtml(), /Polityka prywatności/);
  assert.match(termsPageHtml(), /100 wywołań/);
  assert.match(connectorsPageHtml("https://pamcp.example"), /Claude/);
  assert.match(connectorsPageHtml("https://pamcp.example"), /ChatGPT/);
  assert.match(connectorsPageHtml("https://pamcp.example"), /Perplexity/);
  assert.match(connectorsPageHtml("https://pamcp.example"), /pamcp\.example\/docs/);
  assert.match(docsPageHtml("https://pamcp.example"), /Dokumentacja serwera MCP/);
  assert.match(docsPageHtml("https://pamcp.example"), /pamcp\.example\/connectors\/docs/);
  assert.match(docsPageHtml("https://pamcp.example"), /list_sources/);
  assert.match(
    renderAuthorizePage({
      appName: "Polish Academic MCP",
      clientName: "Claude",
      userName: "Ada",
      scope: "mcp",
      actionUrl: "https://pamcp.example/oauth/authorize?x=1",
      denyUrl: "https://claude.ai/denied",
    }),
    /icon-512\.png|logo\.jpg/,
  );
});

test("safeNext: po logowaniu zostajemy w serwisie (bez open redirect)", async () => {
  const { safeNext } = await import("../cloud/src/safe-next.js");
  const origin = "https://pamcp.pl";
  assert.equal(safeNext("/account?x=1#y", origin), "/account?x=1#y");
  assert.equal(safeNext(`${origin}/oauth/authorize?client_id=a`, origin), "/oauth/authorize?client_id=a");
  assert.equal(safeNext(`${origin}//evil.example`, origin), "/evil.example");
  for (const hostile of [
    "https://evil.example/",
    "//evil.example",
    "/\\evil.example",
    "https://pamcp.pl.evil.example/",
    "javascript:alert(1)",
    "http://pamcp.pl/",
    "",
    null,
  ]) {
    assert.equal(safeNext(hostile, origin), "/account", String(hostile));
  }
});

test("dokumentacja webowa /docs jest generowana z katalogu serwera MCP", async () => {
  assert.ok(existsSync(resolve(root, "cloud/web/src/pages/docs.astro")), "brak strony /docs");
  const redirects = readFileSync(resolve(root, "cloud/web/public/_redirects"), "utf8");
  assert.match(redirects, /^\/connectors\/docs \/docs 301$/m);
  // Static pages bypass the Worker, so its security headers must be repeated for assets.
  const headers = readFileSync(resolve(root, "cloud/web/public/_headers"), "utf8");
  for (const header of ["X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy", "Permissions-Policy", "Strict-Transport-Security"]) {
    assert.match(headers, new RegExp(`^  ${header}: `, "m"), `brak nagłówka ${header} w _headers`);
  }
  const nav = readFileSync(resolve(root, "cloud/web/src/lib/site.ts"), "utf8");
  assert.match(nav, /to: "\/docs", label: "Dokumentacja"/);
  const docsPagePath = resolve(root, "cloud/web/src/views/DocsPage.tsx");
  assert.ok(existsSync(docsPagePath), "brak widoku DocsPage.tsx");
  const docsPage = readFileSync(docsPagePath, "utf8");
  for (const anchor of ["architektura", "zdalny", "lokalny", "narzedzia", "katalog", "operacje", "klienci", "srodowisko", "endpointy", "diagnostyka"]) {
    assert.match(docsPage, new RegExp(`id="${anchor}"`), `brak sekcji dokumentacji: ${anchor}`);
  }
  const generatedPath = resolve(root, "cloud/web/src/generated/mcp-docs.json");
  assert.ok(existsSync(generatedPath), "brak wygenerowanego mcp-docs.json — uruchom docs-data");
  const docs = JSON.parse(readFileSync(generatedPath, "utf8")) as {
    stats: { sourcesCount: number; granularToolsCount: number; routerToolsCount: number; clientsCount: number };
    sources: { id: string; operations: string[] }[];
    granularTools: { name: string; parameters: unknown[] }[];
    routerTools: { name: string }[];
    clients: { id: string }[];
  };
  const { SOURCES } = await import("../src/sources.js");
  assert.equal(docs.stats.sourcesCount, SOURCES.length);
  assert.equal(docs.sources.length, SOURCES.length);
  assert.equal(docs.stats.routerToolsCount, 3);
  assert.deepEqual(docs.routerTools.map((t) => t.name), ["list_sources", "search", "get_record"]);
  assert.equal(docs.stats.granularToolsCount, docs.granularTools.length);
  assert.equal(
    docs.sources.reduce((sum, s) => sum + s.operations.length, 0),
    docs.granularTools.length,
  );
  assert.ok(docs.clients.length >= 22);
  assert.ok(docs.granularTools.every((t) => Array.isArray(t.parameters)));
});

test("wrangler.jsonc: produkcyjny adres, limit MCP i budżet subrequestów bez bindingu AI", () => {
  const wrangler = readFileSync(resolve(root, "cloud/wrangler.jsonc"), "utf8");
  assert.match(wrangler, /PUBLIC_BASE_URL": "https:\/\/pamcp\.pl"/);
  assert.match(wrangler, /MCP_MONTHLY_LIMIT": "100"/);
  assert.match(wrangler, /"subrequests":\s*10000/);
  assert.doesNotMatch(wrangler, /"ai":|AI_SEARCH|EDENAI/);
});

test("Cloudflare KV współdzieli publiczne katalogi, a cache respektuje termin wygaśnięcia", async () => {
  const { wrapKv } = await import("../cloud/src/env.js");
  const reads: string[] = [];
  const writes: Array<{ key: string; value: string; options: { expirationTtl: number } }> = [];
  const pending: Promise<unknown>[] = [];
  const kv = {
    async getWithMetadata(key: string) {
      reads.push(key);
      return key.includes("imgw_hydro")
        ? { value: "Wpis z KV", metadata: Date.now() + 60_000 }
        : { value: "Stary wpis", metadata: Date.now() - 1 };
    },
    async put(key: string, value: string, options: { expirationTtl: number }) {
      writes.push({ key, value, options });
    },
    async delete() {},
  } as unknown as KVNamespace;
  const store = wrapKv(kv, (task) => pending.push(task));

  assert.equal(await store.get("imgw_hydro:{}"), "Wpis z KV");
  assert.equal(await store.get("imgw_hydro:{}"), "Wpis z KV");
  assert.equal(await store.get("imgw_meteo:{}"), null);
  const privateKey = 'pbn_search_publications:{"query":"przykład"}';
  assert.equal(await store.get(privateKey), null);
  await store.put(privateKey, "Lokalny wpis", { expirationTtl: 120 });
  await store.put("imgw_meteo:{}", "Nowy wpis", { expirationTtl: 120 });
  await Promise.all(pending);
  assert.deepEqual(reads, ["catalogue:v1:imgw_hydro:{}", "catalogue:v1:imgw_meteo:{}"]);
  assert.deepEqual(writes.map(({ key, value, options }) => [key, value, options.expirationTtl]), [
    ["catalogue:v1:imgw_meteo:{}", "Nowy wpis", 120],
  ]);
  assert.equal(await store.get(privateKey), "Lokalny wpis");
});

test("Cache API przechowuje odpowiedź pod skrótem klucza, bez frazy w adresie", async (t) => {
  const { wrapKv } = await import("../cloud/src/env.js");
  const { memoryKv } = await import("../cloud/src/db-memory.js");
  const entries = new Map<string, Response>();
  Object.defineProperty(globalThis, "caches", {
    configurable: true,
    value: {
      default: {
        match: async (url: string) => entries.get(url)?.clone(),
        put: async (url: string, response: Response) => void entries.set(url, response),
        delete: async (url: string) => entries.delete(url),
      },
    },
  });
  t.after(() => delete (globalThis as { caches?: unknown }).caches);

  // Powyżej limitu pamięci izolatu, więc odczyt musi przejść przez Cache API.
  const large = "x".repeat(40_000);
  const key = 'saos_search_judgments:{"query":"tajnafraza"}';
  const store = wrapKv(memoryKv(), undefined, "https://pamcp.pl");
  await store.put(key, large, { expirationTtl: 120 });

  const [url, response] = [...entries][0];
  assert.match(url, /^https:\/\/pamcp\.pl\/__upstream-cache\/[\d.]+\/[0-9a-f]{64}$/);
  assert.equal(response.headers.get("cache-control"), "max-age=120");
  assert.equal(await store.get(key), large);
  await store.delete(key);
  assert.equal(await store.get(key), null);
});

test("publiczny router jest współdzielony i obsługuje równoległe wywołania", async () => {
  const { callMcpTool } = await import("../cloud/src/tool-bridge.js");
  const { memoryKv } = await import("../cloud/src/db-memory.js");
  const env = { DB: {} as D1Database, CACHE_KV: memoryKv() };
  const call = (source: string) => callMcpTool({ ...env }, "list_sources", { source });
  const results = await Promise.all([call("isap"), call("nbp"), call("saos")]);
  results.push(await call("isap"));
  assert.deepEqual(results.map((result) => result.isError), [false, false, false, false]);
  assert.match(results[1].content[0].text ?? "", /nbp_get_gold/);
  assert.equal(results[3].content[0].text, results[0].content[0].text);
});

test("weryfikacja domeny OpenAI zwraca dokładny ciąg znaków lub 404", async () => {
  const { handleMcpRoutes } = await import("../cloud/src/mcp-transport.js");
  const { MemoryD1, memoryKv } = await import("../cloud/src/db-memory.js");
  const env = { DB: new MemoryD1() as unknown as D1Database, CACHE_KV: memoryKv() };
  const path = "/.well-known/openai-apps-challenge";
  const request = new Request("https://pamcp.example" + path);
  assert.equal((await handleMcpRoutes(request, env, path))?.status, 404);
  const response = await handleMcpRoutes(request, { ...env, OPENAI_APPS_CHALLENGE: "review-token" }, path);
  assert.equal(response?.status, 200);
  assert.match(response?.headers.get("content-type") ?? "", /^text\/plain/);
  assert.equal(await response?.text(), "review-token");
});

test("OAuth odrzuca nieznany dokument klienta bez wysyłania żądania sieciowego", async (t) => {
  const { handleOAuthRoutes } = await import("../cloud/src/oauth.js");
  const { MemoryD1, memoryKv } = await import("../cloud/src/db-memory.js");
  const env = { DB: new MemoryD1() as unknown as D1Database, CACHE_KV: memoryKv() };
  const outbound = t.mock.method(globalThis, "fetch", async () => Response.json({}));
  const request = new Request("https://pamcp.example/oauth/authorize?client_id=https%3A%2F%2Fexample.test%2Fclient.json");
  const response = await handleOAuthRoutes(request, env, "/oauth/authorize");
  assert.equal(response?.status, 400);
  assert.equal(outbound.mock.callCount(), 0);
});

test("sprawdzanie źródeł ma narzędzie z przykładowymi argumentami dla każdej bazy w chmurze", async () => {
  const { probeFor } = await import("../cloud/src/source-health.js");
  const { HOSTED_SOURCE_IDS } = await import("../src/sources.js");
  const { createServer } = await import("../src/server.js");
  const { createMemoryCacheStore } = await import("../src/cache.js");
  const server = createServer({ CACHE_KV: createMemoryCacheStore() }, { mode: "granular" });
  const names = Object.keys((server as unknown as { _registeredTools: Record<string, unknown> })._registeredTools);
  const probes = HOSTED_SOURCE_IDS.map((id) => [id, probeFor(id, names)] as const);
  assert.deepEqual(probes.filter(([, probe]) => !probe).map(([id]) => id), []);
  assert.deepEqual(probes.filter(([, probe]) => !names.includes(probe!.tool)).map(([id]) => id), []);
});

test("cron sprawdza źródła przez własny fetch(), a adres wewnętrzny wymaga ważnego podpisu", async () => {
  const { handleSourceCheckRoute, runPlacedSourceChecks, SOURCE_CHECK_PATH } = await import("../cloud/src/source-health.js");
  const { signPayload, verifyPayload } = await import("../cloud/src/crypto-util.js");
  const sent: Request[] = [];
  const env = {
    SESSION_SECRET: "test-secret",
    PUBLIC_BASE_URL: "https://pamcp.example",
    SELF: { fetch: async (url: string, init: RequestInit) => { sent.push(new Request(url, init)); return new Response("{}"); } },
  } as unknown as Parameters<typeof runPlacedSourceChecks>[0];
  await runPlacedSourceChecks(env);
  assert.equal(sent[0].url, `https://pamcp.example${SOURCE_CHECK_PATH}`);
  const claim = await verifyPayload<{ job: string; exp: number }>("test-secret", sent[0].headers.get("authorization")!.slice(7));
  assert.equal(claim?.job, "source-checks");

  const post = (token?: string) =>
    handleSourceCheckRoute(
      new Request(sent[0].url, { method: "POST", headers: token ? { authorization: `Bearer ${token}` } : {} }),
      env,
      SOURCE_CHECK_PATH,
    );
  const rejected = [
    undefined,
    "śmieć.%%%",
    await signPayload("inny-sekret", { job: "source-checks", exp: Date.now() + 60_000 }),
    await signPayload("test-secret", { job: "source-checks", exp: Date.now() - 1 }),
    await signPayload("test-secret", { uid: "u1", exp: Date.now() + 60_000 }),
  ];
  for (const token of rejected.map((value) => value && encodeURI(value))) assert.equal((await post(token))?.status, 403, String(token));
  assert.equal(await handleSourceCheckRoute(new Request(sent[0].url), env, SOURCE_CHECK_PATH), null);
});

test("stan źródła: dwa kolejne błędy to naprawa, pusta lista to nie awaria", async () => {
  const { looksEmpty, stateChanges, summarizeChecks } = await import("../cloud/src/source-health.js");
  assert.equal(looksEmpty('{"items":[],"total":0}'), true);
  assert.equal(looksEmpty('{"items":[{"id":1}]}'), false);
  assert.equal(looksEmpty("tekst"), false);
  const row = (run_at: string, source_id: string, status: "ok" | "empty" | "error") =>
    ({ run_at, source_id, tool: `${source_id}_search`, status, latency_ms: 10, error: status === "error" ? "x" : null });
  const before = summarizeChecks([row("t2", "isap", "error"), row("t1", "isap", "ok"), row("t2", "nbp", "ok")]);
  assert.equal(before.find((s) => s.source_id === "isap")?.needs_repair, false);
  const now = summarizeChecks([
    row("t3", "isap", "error"), row("t2", "isap", "error"), row("t1", "isap", "ok"),
    row("t3", "nbp", "empty"), row("t2", "nbp", "ok"),
  ]);
  const isap = now.find((s) => s.source_id === "isap");
  assert.deepEqual([isap?.failures, isap?.needs_repair, isap?.failing_since, isap?.last_ok_at], [2, true, "t2", "t1"]);
  assert.equal(now[0].source_id, "isap");
  assert.deepEqual(stateChanges(now, before).broken.map((s) => s.source_id), ["isap"]);
  const fixed = summarizeChecks([row("t4", "isap", "ok"), row("t3", "isap", "error"), row("t2", "isap", "error")]);
  assert.deepEqual(stateChanges(fixed, now).recovered.map((s) => s.source_id), ["isap"]);
});

test("telemetria zapisuje wynik każdej bazy z odpowiedzi search i get_record", async () => {
  const { sourceOutcomes } = await import("../cloud/src/mcpspan.js");
  const text = [
    "Bez odpowiedzi w 8 s: saos, nbp. Ponów po jednym źródle.",
    "=== [isap] (isap_search) ===\n…",
    "=== [ruj] (ruj_search) [BŁĄD] ===\n…",
  ].join("\n\n");
  const response = { jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text }] } };
  assert.deepEqual(sourceOutcomes("search", {}, response, true), { isap: 1, ruj: 0, saos: 0, nbp: 0 });
  assert.deepEqual(sourceOutcomes("get_record", { id: "isap:DU/2020/1" }, {}, false), { isap: 0 });
  assert.equal(sourceOutcomes("get_record", { id: "https://example.org/x" }, {}, true), undefined);
  assert.equal(sourceOutcomes("get_record", { source: "nie_ma" }, {}, true), undefined);
});

test("log błędu narzędzia zawiera treść błędu, argumenty, błędy źródeł i trace", async () => {
  const { describeToolCall } = await import("../cloud/src/activity-log.js");
  const extra = { mode: "router", durationMs: 1234, traceId: "8a1b-WAW", version: "1.5.0" };
  const failed = describeToolCall(
    "get_record",
    { id: "isap:WDU20170001777", token: "a".repeat(48) },
    { jsonrpc: "2.0", id: 1, result: { isError: true, content: [{ text: "Źródło zablokowało zapytanie zaporą (api.sejm.gov.pl)\n\nKontakt: dev@example.org" }] } },
    extra,
  );
  assert.equal(failed.status, "error");
  assert.equal(failed.summary, "get_record: Źródło zablokowało zapytanie zaporą (api.sejm.gov.pl)");
  assert.match(String(failed.meta.error), /zaporą/);
  assert.doesNotMatch(String(failed.meta.error), /dev@example\.org/);
  assert.match(String(failed.meta.args), /WDU20170001777/);
  assert.doesNotMatch(String(failed.meta.args), /a{40}/);
  assert.deepEqual([failed.meta.trace_id, failed.meta.duration_ms], ["8a1b-WAW", 1234]);

  const text = "Bez odpowiedzi w 8 s: saos. Ponów.\n\n=== [isap] (isap_search) ===\n{}\n\n=== [ruj] (ruj_search) [BŁĄD] ===\nHTTP 502";
  const partial = describeToolCall("search", { query: "x" }, { result: { content: [{ text }] } }, extra);
  assert.equal(partial.status, "partial");
  assert.deepEqual(Object.keys(partial.meta.source_errors as object).sort(), ["ruj", "saos"]);
  assert.match((partial.meta.source_errors as Record<string, string>).ruj, /ruj_search: HTTP 502/);

  const allFailed = describeToolCall("search", {}, { result: { isError: true, content: [{ text }] } }, extra);
  assert.doesNotMatch(allFailed.summary, /===/);

  const ok = describeToolCall("search", { query: "prywatne" }, { result: { content: [{ text: "=== [isap] (isap_search) ===\n{}" }] } }, extra);
  assert.equal(ok.status, "ok");
  assert.equal(ok.meta.args, undefined);

  const thrown = describeToolCall("search", {}, null, { ...extra, exception: "TypeError: x is undefined" });
  assert.deepEqual([thrown.status, thrown.summary], ["error", "search: TypeError: x is undefined"]);
});

test("wyjątek w jednej wiadomości JSON-RPC daje błąd -32603 z trace zamiast 500 dla całej paczki", async (t) => {
  const { guarded } = await import("../cloud/src/mcp-transport.js");
  t.mock.method(console, "error", () => undefined);
  const outcome = await guarded("ray-1", { jsonrpc: "2.0", id: 7, method: "tools/call" }, async () => {
    throw new TypeError("boom");
  });
  assert.equal(outcome.exception, "TypeError: boom");
  const error = (outcome.response as { error: { code: number; message: string } }).error;
  assert.equal(error.code, -32603);
  assert.match(error.message, /trace ray-1/);
  assert.equal((await guarded("ray-2", { method: "notifications/x" }, async () => { throw new Error("x"); })).response, null);
});
