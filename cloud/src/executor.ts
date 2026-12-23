/**
 * Wywołanie narzędzia na serwerze w Polsce (cloud/executor) przez Workers VPC.
 * Bazy widzą wtedy polski adres IP zamiast adresu Cloudflare.
 */
import { PACKAGE_VERSION_FALLBACK, type ServerMode } from "../../src/server.js";
import type { SourceId } from "../../src/sources.js";
import type { Env as CoreEnv } from "../../src/types.js";
import { sourceCredentials, type CloudEnv } from "./env.js";
import type { ToolCallResult } from "./tool-bridge.js";

export interface ExecutorCall {
  name: string;
  args: Record<string, unknown>;
  sources?: readonly SourceId[];
  mode?: ServerMode;
  /** Pomija pamięć podręczną serwera (kontrola źródeł). */
  fresh?: boolean;
  timeoutMs?: number;
}

export interface ExecutorRequest extends ExecutorCall {
  version: string;
  credentials: Omit<CoreEnv, "CACHE_KV">;
}

export type ExecutorReply = { result: ToolCallResult } | { error: string };

/** Domyślny limit czasu klienta MCP; po nim serwer sam odsyła błąd. */
const TOOL_TIMEOUT_MS = 60_000;
const LIMITS = { acceptMs: 3_000, graceMs: 5_000 };

/**
 * NCN wpuszcza Workera, a serwer w Polsce zatrzymuje zaporą, więc jego dane pobiera Worker.
 * Przeszukanie całej kategorii NCN nie obejmuje, zawsze jest wskazane w parametrach.
 */
export function workerOnly({ name, args, sources }: ExecutorCall): boolean {
  return /(^|")ncn["_:]|ncn\.gov\.pl/i.test(`${name} ${JSON.stringify(args)}`) || Boolean(sources?.every((id) => id === "ncn"));
}

/** `null`: serwer nie jest ustawiony, nie odpowiada albo ma inną wersję, więc dane pobiera Worker. */
export async function callExecutor(env: CloudEnv, call: ExecutorCall, limits = LIMITS): Promise<ToolCallResult | null> {
  if (!env.EXECUTOR || !env.EXECUTOR_KEY || workerOnly(call)) return null;
  const abort = new AbortController();
  let timer = setTimeout(() => abort.abort(), limits.acceptMs);
  let reply: ExecutorReply;
  try {
    const request: ExecutorRequest = { version: PACKAGE_VERSION_FALLBACK, credentials: sourceCredentials(env), ...call };
    const response = await env.EXECUTOR.fetch("http://executor/call", {
      method: "POST",
      headers: { authorization: `Bearer ${env.EXECUTOR_KEY}`, "content-type": "application/json" },
      body: JSON.stringify(request),
      signal: abort.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status} ${(await response.text()).slice(0, 200)}`);
    clearTimeout(timer);
    timer = setTimeout(() => abort.abort(), (call.timeoutMs ?? TOOL_TIMEOUT_MS) + limits.graceMs);
    reply = (await response.json()) as ExecutorReply;
    if (!("error" in reply) && !Array.isArray(reply.result?.content)) throw new Error("Niepełna odpowiedź");
  } catch (err) {
    console.warn(JSON.stringify({ event: "executor_unavailable", tool: call.name, error: err instanceof Error ? err.message : String(err) }));
    return null;
  } finally {
    clearTimeout(timer);
  }
  if ("error" in reply) throw new Error(reply.error);
  return reply.result;
}
