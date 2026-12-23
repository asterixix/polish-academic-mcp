import type { CacheStore } from "../../src/cache.js";
import { PACKAGE_VERSION_FALLBACK } from "../../src/server.js";
import type { Env as CoreEnv } from "../../src/types.js";

/** Cloudflare Worker bindings and secrets for the cloud platform. */
export interface CloudEnv {
  DB: D1Database;
  CACHE_KV: KVNamespace;
  ASSETS?: Fetcher;
  /** Ten sam Worker; jego fetch() podlega placement, a handler crona nie. */
  SELF?: Fetcher;
  /** Serwer w Polsce (cloud/executor) przez Workers VPC. Bez niego albo bez klucza Worker pobiera dane sam. */
  EXECUTOR?: Fetcher;
  EXECUTOR_KEY?: string;
  waitUntil?: (task: Promise<unknown>) => void;
  OPENAI_APPS_CHALLENGE?: string;

  MCPSPAN_ENABLED?: string;
  MCPSPAN_SERVER_VERSION?: string;

  APP_NAME?: string;
  PUBLIC_BASE_URL?: string;
  SESSION_SECRET?: string;

  /** Comma-separated user IDs with /admin access */
  ADMIN_UIDS?: string;
  /** Comma-separated emails with /admin access (fallback) */
  ADMIN_EMAILS?: string;

  MCP_MONTHLY_LIMIT?: string;

  /** Optional Cloudflare Analytics GraphQL */
  CF_API_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
  CF_WORKER_SCRIPT_NAME?: string;
  CF_D1_DATABASE_ID?: string;
  CF_KV_NAMESPACE_ID?: string;

  /** Opcjonalny binding send_email: powiadomienia o awariach źródeł. */
  EMAIL?: { send(message: { from: string; to: string; subject: string; text: string }): Promise<unknown> };

  ORCID_CLIENT_ID?: string;
  ORCID_CLIENT_SECRET?: string;

  REVIEWER_DEMO_EMAIL?: string;
  REVIEWER_DEMO_PASSWORD?: string;

  BDL_CLIENT_ID?: string;
  PBN_APP_ID?: string;
  PBN_APP_TOKEN?: string;
  PBN_USER_TOKEN?: string;
  CORE_API_KEY?: string;
  EUROPEANA_API_KEY?: string;
  OPENALEX_API_KEY?: string;
}

const L1_CACHE_MAX_ENTRIES = 200;
const L1_CACHE_MAX_CHARS = 32_768;
const KV_CACHE_MAX_CHARS = 524_288;
const PUBLIC_CATALOGUES = new Set([
  "ank_catalogue:{}", "imgw_hydro:{}", "imgw_meteo:{}", "imgw_warnings_hydro:{}",
  "imgw_warnings_meteo:{}", "krakow_msip_catalog:{}", "krakow_msip_elud:{}",
  "krakow_strategia_bank:{}", "nac_news_rss:{}", "saos_dump_services:{}",
]);

type CacheEntry = { value: string; expiresAtMs: number };
const l1MemoryCache = new Map<string, CacheEntry>();

function cacheLocally(key: string, entry: CacheEntry): void {
  if (entry.value.length > L1_CACHE_MAX_CHARS || entry.expiresAtMs <= Date.now()) return;
  l1MemoryCache.delete(key);
  if (l1MemoryCache.size >= L1_CACHE_MAX_ENTRIES) {
    const oldestKey = l1MemoryCache.keys().next().value;
    if (oldestKey !== undefined) l1MemoryCache.delete(oldestKey);
  }
  l1MemoryCache.set(key, entry);
}

/**
 * Cache API: wspólny dla izolatów w jednym centrum danych (działa na własnej domenie).
 * Adres wpisu to skrót klucza, więc fraza wyszukiwania nie trafia do logów Cloudflare.
 */
async function edgeCache(origin: string, key: string): Promise<{ cache: Cache; url: string } | null> {
  if (typeof caches === "undefined") return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return { cache: caches.default, url: `${origin}/__upstream-cache/${PACKAGE_VERSION_FALLBACK}/${hash}` };
}

async function edgeGet(origin: string, key: string): Promise<CacheEntry | null> {
  try {
    const edge = await edgeCache(origin, key);
    const hit = await edge?.cache.match(edge.url);
    const expiresAtMs = Number(hit?.headers.get("x-expires-at"));
    return hit && expiresAtMs > Date.now() ? { value: await hit.text(), expiresAtMs } : null;
  } catch {
    return null;
  }
}

async function edgePut(origin: string, key: string, entry: CacheEntry, ttl: number): Promise<void> {
  const edge = await edgeCache(origin, key);
  await edge?.cache.put(
    edge.url,
    new Response(entry.value, {
      headers: { "cache-control": `max-age=${ttl}`, "x-expires-at": String(entry.expiresAtMs) },
    }),
  );
}

/**
 * Warstwy: pamięć izolatu, Cache API (jedno centrum danych), a KV tylko dla publicznych
 * katalogów bez parametrów (cały świat). Awaria którejkolwiek oznacza zapytanie do źródła.
 */
export function wrapKv(
  ns: KVNamespace,
  waitUntil?: CloudEnv["waitUntil"],
  origin = "https://pamcp.pl",
): CacheStore {
  return {
    async get(key) {
      const hit = l1MemoryCache.get(key);
      if (hit && hit.expiresAtMs > Date.now()) {
        cacheLocally(key, hit);
        return hit.value;
      }
      l1MemoryCache.delete(key);
      const nearby = await edgeGet(origin, key);
      if (nearby) {
        cacheLocally(key, nearby);
        return nearby.value;
      }
      if (!PUBLIC_CATALOGUES.has(key)) return null;
      try {
        const { value, metadata } = await ns.getWithMetadata<number>("catalogue:v1:" + key, "text");
        if (value !== null && metadata !== null && metadata > Date.now()) {
          cacheLocally(key, { value, expiresAtMs: metadata });
          return value;
        }
      } catch {
        // Source fetch remains available if KV is unavailable.
      }
      return null;
    },
    async put(key, value, options) {
      const ttl = Math.max(1, Math.floor(options?.expirationTtl ?? 3600));
      const expiresAtMs = Date.now() + ttl * 1000;
      cacheLocally(key, { value, expiresAtMs });
      const writes = [edgePut(origin, key, { value, expiresAtMs }, ttl)];
      if (PUBLIC_CATALOGUES.has(key) && value.length <= KV_CACHE_MAX_CHARS && ttl >= 60) {
        writes.push(ns.put("catalogue:v1:" + key, value, { expirationTtl: ttl, metadata: expiresAtMs }));
      }
      const task = Promise.allSettled(writes);
      if (waitUntil) waitUntil(task);
      else await task;
    },
    async delete(key) {
      l1MemoryCache.delete(key);
      const edge = await edgeCache(origin, key);
      await edge?.cache.delete(edge.url);
      if (PUBLIC_CATALOGUES.has(key)) await ns.delete("catalogue:v1:" + key);
    },
  };
}

/** Klucze do baz, wspólne dla Workera i serwera w Polsce. */
export function sourceCredentials(env: CloudEnv) {
  return {
    BDL_CLIENT_ID: env.BDL_CLIENT_ID,
    PBN_APP_ID: env.PBN_APP_ID,
    PBN_APP_TOKEN: env.PBN_APP_TOKEN,
    PBN_USER_TOKEN: env.PBN_USER_TOKEN,
    CORE_API_KEY: env.CORE_API_KEY,
    EUROPEANA_API_KEY: env.EUROPEANA_API_KEY,
  };
}

export function toCoreEnv(env: CloudEnv): CoreEnv {
  return {
    ...sourceCredentials(env),
    CACHE_KV: wrapKv(env.CACHE_KV, env.waitUntil, env.PUBLIC_BASE_URL?.trim().replace(/\/$/, "") || undefined),
    OPENALEX_API_KEY: env.OPENALEX_API_KEY,
    HOSTED: true,
    waitUntil: env.waitUntil,
  };
}

export function sessionSecret(env: CloudEnv): string {
  return (env.SESSION_SECRET ?? "dev-only-change-me-polish-academic-mcp").trim();
}

export function intVar(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function appName(env: CloudEnv): string {
  return (env.APP_NAME ?? "Polish Academic").trim() || "Polish Academic";
}

/**
 * Reviewer demo account — only from secrets / .dev.vars.
 * No hardcoded password in source (safe for public GitHub).
 */
export function reviewerDemoCredentials(env: CloudEnv): { email: string; password: string } | null {
  const email = (env.REVIEWER_DEMO_EMAIL ?? "").trim().toLowerCase();
  const password = (env.REVIEWER_DEMO_PASSWORD ?? "").trim();
  if (!email || !password) return null;
  return { email, password };
}

export function publicOrigin(request: Request, env: CloudEnv): string {
  if (env.PUBLIC_BASE_URL?.trim()) {
    return env.PUBLIC_BASE_URL.trim().replace(/\/$/, "");
  }
  const url = new URL(request.url);
  return url.origin;
}
