import type { CacheStore } from "./cache.js";

export interface Env {
  CACHE_KV: CacheStore;

  /** GUS BDL API — optional client id (higher rate limits). Sent as X-ClientId. */
  BDL_CLIENT_ID?: string;

  /** Polska Bibliografia Naukowa (PBN) API — institutional credentials. */
  PBN_APP_ID?: string;
  PBN_APP_TOKEN?: string;
  PBN_USER_TOKEN?: string;

  /** CORE API v3 — optional key (higher rate limits). Sent as Authorization: Bearer. */
  CORE_API_KEY?: string;
}
