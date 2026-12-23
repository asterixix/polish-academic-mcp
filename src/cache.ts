/**
 * Fetch a URL with cache-backed caching and structured error reporting.
 *
 * Cache writes are fire-and-forget so callers always get fresh data on a miss.
 * On HTTP errors, includes full response headers (credentials redacted) and a
 * truncated body for debugging.
 *
 * Network policy (applies to every outbound request):
 *   - Hard timeout of 30 seconds via AbortSignal.
 *   - Single automatic retry on transient network errors only
 *     (ENETUNREACH, ECONNRESET, fetch TypeError, our own timeout AbortError).
 *   - HTTP 4xx is never retried.
 *   - HTTP 5xx is never retried by the transport layer (it is the upstream's
 *     contract; callers decide whether to fall back to cached data).
 *   - Cache misses always hit the network; transient errors surface to callers
 *     with a typed CacheError so tool code can decide what to do.
 *
 * Headers exposed via CacheError are redacted (Authorization,
 * Proxy-Authorization, Cookie, Set-Cookie) so credentials never leak into
 * tool responses or logs.
 */

import { fetchSourceUrl, sourceUrl } from "./source-url.js";

export interface CacheError extends Error {
  status: number;
  statusText: string;
  url: string;
  headers: Record<string, string>;
  responseBody?: string;
}

// Headers that must never appear in tool-facing error context.
const REDACTED_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
]);

function redactHeaders(headers: Record<string, string>): Record<string, string> {
  for (const key of Object.keys(headers)) {
    if (REDACTED_HEADERS.has(key.toLowerCase())) {
      headers[key] = "[redacted]";
    }
  }
  return headers;
}

// Network errors that mean "the wire glitched, try once more".
const TRANSIENT_NET_ERROR_CODES = new Set(["ENETUNREACH", "ECONNRESET", "ETIMEDOUT", "ECONNREFUSED"]);

function isTransientNetworkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  // Our own 30s timeout AbortError, propagated by globalThis.fetch.
  if (err.name === "AbortError" && err.message.toLowerCase().includes("abort")) return true;
  const code = (err as NodeJS.ErrnoException).code;
  if (typeof code === "string" && TRANSIENT_NET_ERROR_CODES.has(code)) return true;
  // globalThis.fetch wraps low-level failures in a TypeError.
  if (err instanceof TypeError) return true;
  return false;
}

export interface CacheStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete?(key: string): Promise<void>;
}

interface CacheEntry {
  value: string;
  expiresAtMs?: number;
}

class MemoryCacheStore implements CacheStore {
  private readonly entries = new Map<string, CacheEntry>();
  private chars = 0;

  constructor(private readonly maxChars: number) {}

  async get(key: string): Promise<string | null> {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAtMs !== undefined && entry.expiresAtMs <= Date.now()) {
      this.remove(key);
      return null;
    }
    return entry.value;
  }

  async put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void> {
    const expiresAtMs =
      typeof options?.expirationTtl === "number" && Number.isFinite(options.expirationTtl)
        ? Date.now() + Math.max(1, Math.floor(options.expirationTtl)) * 1000
        : undefined;
    this.remove(key);
    this.entries.set(key, { value, expiresAtMs });
    this.chars += value.length;
    for (const oldest of this.entries.keys()) {
      if (this.chars <= this.maxChars) break;
      this.remove(oldest);
    }
  }

  async delete(key: string): Promise<void> {
    this.remove(key);
  }

  private remove(key: string): void {
    this.chars -= this.entries.get(key)?.value.length ?? 0;
    this.entries.delete(key);
  }
}

/** A long-running server passes `maxChars`: the oldest entries are dropped above that total length. */
export function createMemoryCacheStore(maxChars = Infinity): CacheStore {
  return new MemoryCacheStore(maxChars);
}

// ponytail: 30s hard cap is a single shared constant. Bump when the slowest
// public tool (today: PBN search ~12s) outgrows it; raise-and-retry is the
// standard mitigation.
export const FETCH_TIMEOUT_MS = 30_000;
const FETCH_MAX_ATTEMPTS = 2;

function buildTimeoutSignal(existing: AbortSignal | null | undefined): AbortSignal {
  const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  if (!existing) return timeout;
  // AbortSignal.any needs Node 18.17+/20.3+; on older runtimes keep the caller's signal.
  if (typeof AbortSignal.any !== "function") return existing;
  // Combine: either signal aborts the request.
  return AbortSignal.any([timeout, existing]);
}

// Opt-in request log (POLISH_ACADEMIC_DEBUG=1 only, not the generic DEBUG). Goes to
// stderr because stdout carries the MCP protocol; MCP clients keep stderr in their logs.
function debugLog(message: string): void {
  if (/^(1|true|yes)$/i.test((process.env.POLISH_ACADEMIC_DEBUG ?? "").trim())) {
    process.stderr.write(`[polish-academic-mcp] ${message}\n`);
  }
}

// Query values carry the user's search terms, which do not belong in client logs:
// keep origin, path and parameter names only.
export function redactUrl(url: string): string {
  try {
    const { origin, pathname, searchParams } = new URL(url);
    const keys = [...new Set(searchParams.keys())];
    return `${origin}${pathname}${keys.length > 0 ? `?${keys.map((k) => `${k}=…`).join("&")}` : ""}`;
  } catch {
    return url.split("?")[0];
  }
}

function buildNetworkError(url: string, networkErr: Error): CacheError {
  const customErr = new Error(`Network error fetching ${url}: ${networkErr.message}`) as CacheError;
  customErr.status = 0;
  customErr.statusText = "NetworkError";
  customErr.url = url;
  customErr.headers = {};
  return customErr;
}

// 404 pamiętane 5 minut w pamięci, żeby powtórki nie wracały do źródła; 5xx i błędy sieci nigdy.
// Osobno od kv, bo część adapterów czyta ten sam klucz bezpośrednio.
const NOT_FOUND_TTL_MS = 300_000;
const NOT_FOUND_MAX_ENTRIES = 200;
const notFound = new WeakMap<CacheStore, Map<string, { until: number; error: CacheError }>>();

function rememberNotFound(kv: CacheStore, cacheKey: string, error: CacheError): void {
  const misses = notFound.get(kv) ?? new Map<string, { until: number; error: CacheError }>();
  notFound.set(kv, misses);
  if (misses.size >= NOT_FOUND_MAX_ENTRIES) misses.delete(misses.keys().next().value as string);
  misses.set(cacheKey, { until: Date.now() + NOT_FOUND_TTL_MS, error });
}

/** Zapory (F5 ASM, WEDOS, Anubis, ALTCHA) odpowiadają 200 ze stroną blokady: to błąd, nie treść, i nie trafia do cache. */
export function isBlockPage(text: string): boolean {
  return /<title>\s*(Request Rejected|Making sure you)|WEDOS\.protection|Security verification required|\/x\/cmd\/anubis\/|<altcha-widget/i.test(
    text.slice(0, 4096),
  );
}

/** Largest response read into memory. fetch decodes gzip, br and zstd, so the cap counts decoded bytes. */
export const MAX_RESPONSE_BYTES = 25_000_000;

/** Reads at most `cap` bytes of the body and cancels the rest. */
export async function readBodyCapped(
  res: Response,
  cap: number,
): Promise<{ buf: Buffer; truncated: boolean; totalHint: number | null }> {
  const totalHint = Number(res.headers.get("content-length") ?? "");
  const announced = Number.isFinite(totalHint) && totalHint > 0 ? totalHint : null;
  if (!res.body) {
    const buf = Buffer.from(await res.arrayBuffer());
    return { buf: buf.subarray(0, cap), truncated: buf.length > cap, totalHint: announced ?? buf.length };
  }
  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  let truncated = false;
  // Reads one chunk past the cap, so a body that ends exactly at the cap is not called truncated and one that goes on is.
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = Buffer.from(value);
    if (total + chunk.length > cap) {
      chunks.push(chunk.subarray(0, cap - total));
      truncated = true;
      await reader.cancel();
      break;
    }
    chunks.push(chunk);
    total += chunk.length;
  }
  if (announced !== null && announced > cap) truncated = true;
  return { buf: Buffer.concat(chunks), truncated, totalHint: announced };
}

/** Reads a whole text body or fails: half of a JSON document is worse than an error. */
export async function readTextCapped(res: Response, url: string, cap = MAX_RESPONSE_BYTES): Promise<string> {
  const tooLarge = () => new Error(`Odpowiedź źródła ma ponad ${Math.round(cap / 1_000_000)} MB, więc jej nie odczytano: ${url}`);
  if (Number(res.headers.get("content-length")) > cap) {
    await res.body?.cancel();
    throw tooLarge();
  }
  const { buf, truncated } = await readBodyCapped(res, cap);
  if (truncated) throw tooLarge();
  return new TextDecoder().decode(buf);
}

export const blockedMessage = (url: string): string =>
  `Źródło zablokowało zapytanie zaporą (${new URL(url).hostname}); spróbuj później albo innym źródłem.`;

export async function cachedFetch(
  kv: CacheStore,
  cacheKey: string,
  url: string,
  options: RequestInit = {},
  ttlSeconds = 3600,
  isAllowedHost?: (hostname: string) => boolean,
): Promise<string> {
  if (isAllowedHost) url = sourceUrl(url, isAllowedHost).href;
  const cached = await kv.get(cacheKey);
  if (cached !== null) {
    debugLog(`cache ${redactUrl(url)}`);
    return cached;
  }
  const miss = notFound.get(kv)?.get(cacheKey);
  if (miss && miss.until > Date.now()) throw miss.error;
  const method = (options.method ?? "GET").toUpperCase();
  const startedAt = Date.now();

  let response: Response | null = null;
  let lastTransient: Error | null = null;

  for (let attempt = 1; attempt <= FETCH_MAX_ATTEMPTS; attempt += 1) {
    const signal = buildTimeoutSignal(options.signal ?? null);
    const attemptOptions = { ...options, signal };
    try {
      response = isAllowedHost
        ? (await fetchSourceUrl(url, isAllowedHost, attemptOptions)).response
        : await fetch(url, attemptOptions);
      lastTransient = null;
      break;
    } catch (err) {
      const networkErr = err instanceof Error ? err : new Error(String(err));
      if (isTransientNetworkError(networkErr) && attempt < FETCH_MAX_ATTEMPTS) {
        debugLog(`${method} ${redactUrl(url)} -> ${networkErr.message}; retrying`);
        lastTransient = networkErr;
        continue;
      }
      debugLog(`${method} ${redactUrl(url)} -> ${networkErr.message} (${Date.now() - startedAt} ms)`);
      // Non-transient, or retries exhausted: surface the typed error.
      throw buildNetworkError(url, lastTransient ?? networkErr);
    }
  }

  if (!response) {
    // Defensive: the loop above must either resolve or throw.
    throw buildNetworkError(url, lastTransient ?? new Error("fetch returned no response"));
  }

  debugLog(`${method} ${redactUrl(url)} -> ${response.status} (${Date.now() - startedAt} ms)`);

  if (!response.ok) {
    // Collect headers for debugging (credentials redacted).
    const headers: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    redactHeaders(headers);

    // Collect response body (truncated to 1KB for error reporting)
    let responseBody: string | undefined;
    try {
      responseBody = (await readBodyCapped(response, 1024)).buf.toString("utf8");
    } catch {
      responseBody = "[unable to read response body]";
    }

    const customErr = new Error(
      // Kody 520–530 nadaje Cloudflare, gdy Worker nie może połączyć się z serwerem źródła.
      response.status >= 520 && response.status <= 530
        ? `Serwer źródła nie odpowiada (HTTP ${response.status}), spróbuj później: ${url}`
        : `HTTP ${response.status} ${response.statusText} fetching ${url}`,
    ) as CacheError;
    customErr.status = response.status;
    customErr.statusText = response.statusText;
    customErr.url = url;
    customErr.headers = headers;
    customErr.responseBody = responseBody;
    if (response.status === 404) rememberNotFound(kv, cacheKey, customErr);

    throw customErr;
  }

  const text = await readTextCapped(response, url);

  if (isBlockPage(text)) {
    const blocked = new Error(blockedMessage(url)) as CacheError;
    // 503, nie 403: blokada bywa chwilowa i nie dotyczy kluczy API.
    blocked.status = 503;
    blocked.statusText = "Request Rejected";
    blocked.url = url;
    blocked.headers = {};
    throw blocked;
  }

  // Non-blocking write — don't let a KV failure abort the response.
  kv.put(cacheKey, text, { expirationTtl: ttlSeconds }).catch(() => {});

  return text;
}

/**
 * Build a deterministic, sorted cache key from a prefix and a params object.
 * Undefined / null values are excluded so optional params don't fragment keys.
 */
export function makeCacheKey(prefix: string, params: Record<string, unknown>): string {
  const entries = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null)
    .sort(([a], [b]) => a.localeCompare(b));
  return `${prefix}:${JSON.stringify(Object.fromEntries(entries))}`;
}