import type { CacheStore } from "../../src/cache.js";
import type { Env as CoreEnv } from "../../src/types.js";

/** Cloudflare Worker bindings and secrets for the cloud platform. */
export interface CloudEnv {
  DB: D1Database;
  CACHE_KV: KVNamespace;
  ASSETS?: Fetcher;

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

const L1_CACHE_MAX_ENTRIES = 500;
const l1MemoryCache = new Map<string, { value: string; expiresAtMs: number }>();

/**
 * In-isolate L1 memory cache store for tool responses.
 * Using in-memory caching inside the Worker isolate avoids burning 2 Cloudflare
 * subrequests (`KV.get` + `KV.put`) on every tool `cachedFetch` call, keeping
 * multi-source fan-out well below the 50-subrequest-per-invocation Worker limit.
 */
export function wrapKv(_ns: KVNamespace): CacheStore {
  return {
    async get(key: string): Promise<string | null> {
      const hit = l1MemoryCache.get(key);
      if (!hit) return null;
      if (hit.expiresAtMs <= Date.now()) {
        l1MemoryCache.delete(key);
        return null;
      }
      return hit.value;
    },
    async put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void> {
      if (l1MemoryCache.size >= L1_CACHE_MAX_ENTRIES) {
        const oldestKey = l1MemoryCache.keys().next().value;
        if (oldestKey !== undefined) l1MemoryCache.delete(oldestKey);
      }
      const ttlSec =
        typeof options?.expirationTtl === "number" && options.expirationTtl > 0
          ? options.expirationTtl
          : 3600;
      l1MemoryCache.set(key, {
        value,
        expiresAtMs: Date.now() + Math.floor(ttlSec * 1000),
      });
    },
    async delete(key: string): Promise<void> {
      l1MemoryCache.delete(key);
    },
  };
}

export function toCoreEnv(env: CloudEnv): CoreEnv {
  return {
    CACHE_KV: wrapKv(env.CACHE_KV),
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
