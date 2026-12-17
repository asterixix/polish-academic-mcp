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

  /** Europeana Search and Record API. Sent as X-Api-Key. */
  EUROPEANA_API_KEY?: string;

  /** CEIDG Hurtownia danych token. Sent as Authorization: Bearer. */
  CEIDG_TOKEN?: string;
  /** Polish Patent Office API access token from e-Profil. */
  UPRP_API_KEY?: string;
  /** RSPO Basic auth credentials. */
  RSPO_USER?: string;
  RSPO_PASSWORD?: string;

  /** Worker only: read repositories that block Workers from open registries instead (tools/open-metadata.ts). */
  HOSTED?: boolean;
  /** Worker only: OpenAlex key, the hosted route to PPM. Sent as Authorization: Bearer. */
  OPENALEX_API_KEY?: string;

  /** Worker only: keeps work alive after the response (ctx.waitUntil). */
  waitUntil?: (task: Promise<unknown>) => void;
}
