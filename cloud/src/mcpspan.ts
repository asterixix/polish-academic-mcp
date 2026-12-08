import { PACKAGE_VERSION_FALLBACK } from "../../src/server.js";
import { HOSTED_SOURCE_IDS } from "../../src/sources.js";
import type { CloudEnv } from "./env.js";

const HOSTED = new Set<string>(HOSTED_SOURCE_IDS);
const knownTools = new Set(["search", "get_record", "list_sources"]);
const families: Array<[RegExp, string]> = [
  [/claude[-_ /]?code/i, "claude-code"],
  [/claude/i, "claude"],
  [/chatgpt/i, "chatgpt"],
  [/codex/i, "codex"],
  [/cursor/i, "cursor"],
  [/perplexity/i, "perplexity"],
  [/copilot/i, "github-copilot"],
  [/visual studio code|vscode/i, "vscode"],
  [/gemini/i, "gemini"],
  [/lm studio|lmstudio/i, "lm-studio"],
];

type ErrorSource = "result" | "exception" | "arguments" | "unknown_tool";

type Event = {
  id: string;
  toolName: string;
  durationMs: number;
  success: boolean;
  errorSource?: ErrorSource;
  responseBytes?: number;
  timestamp: string;
  sdkVersion: string;
  serverVersion: string;
  sessionId?: string;
  clientName?: string;
  clientVersion?: string;
  sources?: Record<string, number>;
};

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
}

/** Bazy, których dotyczyło wywołanie, z wynikiem: 1 = odpowiedź, 0 = błąd albo brak odpowiedzi w terminie. */
export function sourceOutcomes(toolName: string, args: unknown, response: unknown, success: boolean) {
  const envelope = record(response);
  const content = record(envelope.result ?? envelope).content;
  const text = Array.isArray(content) ? content.map((c) => String(record(c).text ?? "")).join("\n") : "";
  const outcomes: Record<string, number> = {};
  if (toolName === "search") {
    for (const m of text.matchAll(/^=== \[([a-z0-9_]+)\] \([^)\n]*\)( \[BŁĄD\])? ===$/gm)) outcomes[m[1]] = m[2] ? 0 : 1;
    const late = /^Bez odpowiedzi w \d+ s: ([a-z0-9_, ]+)\./m.exec(text)?.[1];
    for (const id of late?.split(", ") ?? []) outcomes[id] = 0;
  } else if (toolName === "get_record") {
    const a = record(args);
    const id = typeof a.source === "string" ? a.source : /^([a-z0-9_]+):(?!\/\/)/.exec(String(a.id ?? ""))?.[1];
    if (id && HOSTED.has(id)) outcomes[id] = Number(success);
  }
  return Object.keys(outcomes).length ? outcomes : undefined;
}

function clientFamily(value: unknown): string | undefined {
  return typeof value === "string" ? families.find(([pattern]) => pattern.test(value))?.[1] : undefined;
}

function safeVersion(value: unknown): string | undefined {
  return typeof value === "string" && /^v?\d+(?:\.\d+){0,3}(?:[-+][\da-z.-]{1,24})?$/i.test(value)
    ? value
    : undefined;
}

export function mcpTelemetry(
  env: CloudEnv, ctx: Pick<ExecutionContext, "waitUntil"> | undefined, request: Request,
  actor: { userId: string; clientId: string }, session?: string,
) {
  const key = env.SESSION_SECRET;
  if (!ctx || env.MCPSPAN_ENABLED === "false") return undefined;
  const events: Event[] = [];
  let client: { name?: string; version?: string } | undefined;

  function initialize(value: unknown) {
    const identity = record(value);
    const name = clientFamily(identity.name);
    if (name) client = { name, version: safeVersion(identity.version) };
  }

  async function observe<T>(operation: unknown, run: () => Promise<T>, args?: unknown): Promise<T> {
    const start = Date.now();
    const clock = performance.now();
    const knownTool = typeof operation === "string" && knownTools.has(operation);
    let response: T | undefined;
    let errorSource: ErrorSource | undefined = "exception";
    try {
      response = await run();
      const envelope = record(response);
      const rpcError = record(envelope.error);
      if (rpcError.code === -32602 || rpcError.code === -32600) {
        errorSource = "arguments";
      } else if (envelope.error || envelope.isError || record(envelope.result).isError) {
        errorSource = knownTool ? "result" : "unknown_tool";
      } else {
        errorSource = undefined;
      }
      return response;
    } finally {
      events.push({
        id: crypto.randomUUID(),
        toolName: knownTool ? operation : "unknown_tool",
        durationMs: Math.max(0, performance.now() - clock),
        success: !errorSource,
        errorSource,
        responseBytes: response == null ? undefined : new TextEncoder().encode(JSON.stringify(response)).length,
        timestamp: new Date(start).toISOString(),
        sdkVersion: "pamcp-worker/1.0.0",
        serverVersion: env.MCPSPAN_SERVER_VERSION ?? PACKAGE_VERSION_FALLBACK,
        sources: knownTool ? sourceOutcomes(operation, args, response, !errorSource) : undefined,
      });
    }
  }

  async function deliver() {
    // Bind the MCP session to its authenticated owner without exporting either identifier.
    let sessionId: string | undefined;
    if (key && session && session.length <= 256) {
      const encoder = new TextEncoder();
      const signingKey = await crypto.subtle.importKey("raw", encoder.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      const data = encoder.encode(JSON.stringify([actor.userId, actor.clientId, session]));
      const digest = new Uint8Array(await crypto.subtle.sign("HMAC", signingKey, data)).slice(0, 16);
      digest[6] = (digest[6] & 15) | 64;
      digest[8] = (digest[8] & 63) | 128;
      const hex = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
      sessionId = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
    }

    if (sessionId && client) {
      await env.CACHE_KV.put(`mcpspan:client:${sessionId}`, JSON.stringify(client), { expirationTtl: 86400 }).catch(() => undefined);
    } else if (sessionId) {
      client = await env.CACHE_KV.get<{ name?: string; version?: string }>(`mcpspan:client:${sessionId}`, "json").catch(() => null) ?? undefined;
    }

    if (!events.length) return;
    if (!client?.name) {
      const oauth = await env.DB.prepare("SELECT client_name FROM oauth_clients WHERE client_id = ?")
        .bind(actor.clientId).first<{ client_name: string }>().catch(() => null);
      const name = clientFamily(oauth?.client_name) ?? clientFamily(request.headers.get("user-agent"));
      client = { name };
    }
    const insert = env.DB.prepare(
      `INSERT INTO mcpspan_events (id, tool_name, duration_ms, success, error_source, response_bytes,
        started_at, sdk_version, server_version, session_id, client_name, client_version, sources_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
    );
    await env.DB.batch(events.map(event => insert.bind(
      event.id, event.toolName, event.durationMs, Number(event.success), event.errorSource ?? null,
      event.responseBytes ?? null, event.timestamp, event.sdkVersion, event.serverVersion,
      sessionId ?? null, client?.name ?? null, client?.version ?? null,
      event.sources ? JSON.stringify(event.sources) : null,
    )));
  }

  return {
    initialize,
    observe,
    flush() {
      if (client || events.length) ctx.waitUntil(deliver().catch(() => console.warn("mcpspan delivery failed")));
    },
  };
}

export type McpAnalyticsRange = "24h" | "7d" | "30d";

const retentionMs = 30 * 24 * 60 * 60 * 1000;

export async function purgeMcpspanEvents(env: CloudEnv): Promise<void> {
  const cutoff = new Date(Date.now() - retentionMs).toISOString();
  await env.DB.prepare("DELETE FROM mcpspan_events WHERE started_at < ?").bind(cutoff).run();
}

export async function readMcpspanSummary(env: CloudEnv, range: McpAnalyticsRange) {
  const hours = range === "24h" ? 24 : range === "7d" ? 168 : 720;
  const from = new Date(Date.now() - hours * 3600000).toISOString();
  const bucketLength = range === "24h" ? 13 : 10;
  const [totals, percentiles, clients, tools, activity, sources] = await env.DB.batch([
    env.DB.prepare(`SELECT COUNT(*) AS calls, COALESCE(SUM(1 - success), 0) AS errors,
      COUNT(DISTINCT tool_name) AS tools FROM mcpspan_events WHERE started_at >= ?`).bind(from),
    env.DB.prepare(`WITH observations AS (
      SELECT duration_ms, ROW_NUMBER() OVER (ORDER BY duration_ms) AS rank,
        COUNT(*) OVER () AS total FROM mcpspan_events WHERE started_at >= ?
      )
      SELECT MIN(CASE WHEN rank * 2 >= total THEN duration_ms END) AS p50,
        MIN(CASE WHEN rank * 100 >= total * 95 THEN duration_ms END) AS p95 FROM observations`).bind(from),
    env.DB.prepare(`SELECT COALESCE(client_name, 'unknown') AS clientType, COUNT(*) AS calls
      FROM mcpspan_events WHERE started_at >= ? GROUP BY clientType ORDER BY calls DESC, clientType`).bind(from),
    env.DB.prepare(`SELECT tool_name AS name, COUNT(*) AS calls, SUM(1 - success) AS errors,
      AVG(duration_ms) AS meanMs FROM mcpspan_events WHERE started_at >= ?
      GROUP BY tool_name ORDER BY calls DESC, tool_name`).bind(from),
    env.DB.prepare(`SELECT substr(started_at, 1, ?) AS period, COUNT(*) AS calls, SUM(1 - success) AS errors
      FROM mcpspan_events WHERE started_at >= ? GROUP BY period ORDER BY period`).bind(bucketLength, from),
    env.DB.prepare(`SELECT s.key AS source, COUNT(*) AS calls, SUM(1 - s.value) AS errors
      FROM mcpspan_events AS e, json_each(e.sources_json) AS s
      WHERE e.started_at >= ? AND e.sources_json IS NOT NULL
      GROUP BY s.key ORDER BY calls DESC, s.key`).bind(from),
  ]);
  const { calls, errors, tools: distinctTools } = totals.results[0] as { calls: number; errors: number; tools: number };
  return {
    totalCalls: calls,
    failedCalls: errors,
    errorRate: calls ? errors / calls : 0,
    uniqueTools: distinctTools,
    durationMs: percentiles.results[0],
    clients: clients.results,
    tools: tools.results,
    activity: activity.results,
    sources: sources.results,
  };
}
