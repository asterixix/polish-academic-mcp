import type { CacheStore } from "../../src/cache.js";
import type { Env as CoreEnv } from "../../src/types.js";

/** Cloudflare Worker bindings and secrets for the cloud platform. */
export interface CloudEnv {
  DB: D1Database;
  CACHE_KV: KVNamespace;
  ASSETS?: Fetcher;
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

  ORCID_CLIENT_ID?: string;
  ORCID_CLIENT_SECRET?: string;

  REVIEWER_DEMO_EMAIL?: string;
  REVIEWER_DEMO_PASSWORD?: string;

  BDL_CLIENT_ID?: string;
  PBN_APP_ID?: string;
  PBN_APP_TOKEN?: string;
  PBN_USER_TOKEN?: string;
  CORE_API_KEY?: string;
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

/** Share only public, parameter-free data across isolates. KV failure falls back to the source. */
export function wrapKv(ns: KVNamespace, waitUntil?: CloudEnv["waitUntil"]): CacheStore {
  return {
    async get(key) {
      const hit = l1MemoryCache.get(key);
      if (hit && hit.expiresAtMs > Date.now()) {
        cacheLocally(key, hit);
        return hit.value;
      }
      l1MemoryCache.delete(key);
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
      if (!PUBLIC_CATALOGUES.has(key) || value.length > KV_CACHE_MAX_CHARS || ttl < 60) return;
      const task = ns.put("catalogue:v1:" + key, value, { expirationTtl: ttl, metadata: expiresAtMs })
        .catch(() => {});
      if (waitUntil) waitUntil(task);
      else await task;
    },
    async delete(key) {
      l1MemoryCache.delete(key);
      if (PUBLIC_CATALOGUES.has(key)) await ns.delete("catalogue:v1:" + key);
    },
  };
}

export function toCoreEnv(env: CloudEnv): CoreEnv {
  return {
    CACHE_KV: wrapKv(env.CACHE_KV, env.waitUntil),
    BDL_CLIENT_ID: env.BDL_CLIENT_ID,
    PBN_APP_ID: env.PBN_APP_ID,
    PBN_APP_TOKEN: env.PBN_APP_TOKEN,
    PBN_USER_TOKEN: env.PBN_USER_TOKEN,
    CORE_API_KEY: env.CORE_API_KEY,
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
