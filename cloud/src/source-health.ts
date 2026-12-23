/**
 * Cykliczne sprawdzanie źródeł: po jednym zapytaniu na bazę, z pominięciem cache.
 * Wynik trafia do D1; zmiany stanu do dziennika zdarzeń i (gdy jest binding EMAIL) na pocztę admina.
 */
import { LIVE_SAMPLE_ARGS } from "../../scripts/live-samples.js";
import { SCENARIOS } from "../../scripts/scenario-catalogue.js";
import { PRIMARY_GET_TOOL_BY_SOURCE, PRIMARY_SEARCH_TOOL_BY_SOURCE } from "../../src/router.js";
import { missingCredentialSources } from "../../src/server.js";
import { HOSTED_SOURCE_IDS, type SourceId } from "../../src/sources.js";
import { logAdminEvent } from "./admin.js";
import { jsonResponse, signPayload, verifyPayload } from "./crypto-util.js";
import { sessionSecret, type CloudEnv } from "./env.js";
import { callExecutor, workerOnly } from "./executor.js";
import { callTool, withUncachedClient } from "./tool-bridge.js";

// Worker utrzymuje najwyżej 6 jednoczesnych połączeń wychodzących.
const CONCURRENCY = 6;
const PROBE_TIMEOUT_MS = 40_000;
const RETENTION_DAYS = 30;
const HISTORY_DAYS = 7;
/** Tyle kolejnych błędów oznacza „wymaga naprawy”; pojedynczy bywa chwilowy. */
export const REPAIR_AFTER = 2;

export type CheckStatus = "ok" | "empty" | "error" | "unconfigured";

export interface CheckRow {
  run_at: string;
  source_id: string;
  tool: string;
  status: CheckStatus;
  latency_ms: number;
  error: string | null;
}

/**
 * Zapytanie kontrolne: pierwszy krok scenariusza bazy (scripts/scenario-catalogue.ts),
 * a gdy wymaga wyniku wcześniejszego kroku, główne narzędzie routera z przykładem z live-samples.
 */
export function probeFor(source: SourceId, toolNames: readonly string[]) {
  const step = SCENARIOS.find((s) => s.source === source)?.steps[0];
  if (step && !JSON.stringify(step.args ?? {}).includes("$")) {
    return { tool: step.tool, args: step.args ?? {}, timeoutMs: step.timeoutMs };
  }
  const search = PRIMARY_SEARCH_TOOL_BY_SOURCE[source];
  const fallback = toolNames.find((name) => name.startsWith(`${source}_`));
  const tool = search || (search === null ? (PRIMARY_GET_TOOL_BY_SOURCE[source] ?? fallback) : fallback);
  return tool && LIVE_SAMPLE_ARGS[tool] ? { tool, args: LIVE_SAMPLE_ARGS[tool], timeoutMs: undefined } : undefined;
}

/** Przykładowe zapytanie powinno coś zwracać, więc pusta lista jest sygnałem do sprawdzenia. */
export function looksEmpty(text: string): boolean {
  try {
    const data = JSON.parse(text) as Record<string, unknown> | unknown[];
    if (Array.isArray(data)) return data.length === 0;
    const list = data.items ?? data.results;
    return data.total === 0 || data.totalCount === 0 || data.count === 0 || (Array.isArray(list) && list.length === 0);
  } catch {
    return false;
  }
}

/** Tą samą drogą co zapytania użytkowników: przez serwer w Polsce, a gdy nie odpowiada, z Workera. */
export async function probeAll(env: CloudEnv, runAt: string): Promise<CheckRow[]> {
  let missed = 0;
  const rows = await withUncachedClient(env, async (client, core) => {
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    const missing = missingCredentialSources(core);
    const queue = [...HOSTED_SOURCE_IDS];
    const rows: CheckRow[] = [];

    async function check(source: SourceId): Promise<CheckRow> {
      const probe = probeFor(source, names);
      const tool = probe?.tool ?? "";
      const row = { run_at: runAt, source_id: source, tool, latency_ms: 0, error: null };
      if (missing.has(source)) return { ...row, status: "unconfigured" };
      if (!probe) return { ...row, status: "error", error: "Brak zapytania kontrolnego w scenario-catalogue." };
      const started = Date.now();
      try {
        const timeoutMs = probe.timeoutMs ?? PROBE_TIMEOUT_MS;
        const call = { name: tool, args: probe.args, mode: "granular" as const, fresh: true, timeoutMs };
        const remote = await callExecutor(env, call);
        if (!remote && !workerOnly(call)) missed++;
        const result = remote ?? (await callTool(client, tool, probe.args, timeoutMs));
        const text = result.content.map((c) => c.text ?? "").join("\n");
        const status = result.isError ? "error" : looksEmpty(text) ? "empty" : "ok";
        return { ...row, status, latency_ms: Date.now() - started, error: result.isError ? text.slice(0, 300) : null };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { ...row, status: "error", latency_ms: Date.now() - started, error: message.slice(0, 300) };
      }
    }

    await Promise.all(
      Array.from({ length: CONCURRENCY }, async () => {
        for (let source = queue.shift(); source; source = queue.shift()) rows.push(await check(source));
      }),
    );
    return rows;
  });
  if (missed && env.EXECUTOR && env.EXECUTOR_KEY) {
    await logAdminEvent(env, "warn", "executor", `Serwer w Polsce nie obsłużył ${missed} zapytań kontrolnych, dane pobrał Worker`);
  }
  return rows;
}

export interface SourceState extends CheckRow {
  /** Liczba kolejnych błędów do ostatniego sprawdzenia włącznie. */
  failures: number;
  needs_repair: boolean;
  failing_since: string | null;
  last_ok_at: string | null;
  /** Udział udanych sprawdzeń (ok i empty) w oknie historii. */
  availability: number | null;
}

/** `rows` od najnowszych. */
export function summarizeChecks(rows: readonly CheckRow[]): SourceState[] {
  const bySource = new Map<string, CheckRow[]>();
  for (const row of rows) {
    const list = bySource.get(row.source_id);
    if (list) list.push(row);
    else bySource.set(row.source_id, [row]);
  }
  return [...bySource.values()]
    .map((history) => {
      let failures = 0;
      while (history[failures]?.status === "error") failures++;
      const checked = history.filter((r) => r.status !== "unconfigured");
      return {
        ...history[0],
        failures,
        needs_repair: failures >= REPAIR_AFTER,
        failing_since: failures ? history[failures - 1].run_at : null,
        last_ok_at: history.find((r) => r.status === "ok" || r.status === "empty")?.run_at ?? null,
        availability: checked.length ? checked.filter((r) => r.status !== "error").length / checked.length : null,
      };
    })
    .sort((a, b) => b.failures - a.failures || a.source_id.localeCompare(b.source_id));
}

export async function readSourceHealth(env: CloudEnv): Promise<SourceState[]> {
  const from = new Date(Date.now() - HISTORY_DAYS * 86_400_000).toISOString();
  const { results } = await env.DB.prepare(
    `SELECT run_at, source_id, tool, status, latency_ms, error FROM source_checks
     WHERE run_at >= ? ORDER BY run_at DESC`,
  )
    .bind(from)
    .all<CheckRow>();
  // Baza usunięta z hostingu nie może wisieć na liście do końca retencji.
  const hosted = new Set<string>(HOSTED_SOURCE_IDS);
  return summarizeChecks((results ?? []).filter((r) => hosted.has(r.source_id)));
}

/** Bazy, które w tym przebiegu zaczęły wymagać naprawy albo wróciły po awarii. */
export function stateChanges(states: readonly SourceState[], previous: readonly SourceState[]) {
  const before = new Set(previous.filter((s) => s.needs_repair).map((s) => s.source_id));
  return {
    broken: states.filter((s) => s.needs_repair && !before.has(s.source_id)),
    recovered: states.filter((s) => s.failures === 0 && before.has(s.source_id)),
  };
}

async function notifyAdmin(env: CloudEnv, changes: ReturnType<typeof stateChanges>): Promise<void> {
  const lines = [
    ...changes.broken.map((s) => `WYMAGA NAPRAWY ${s.source_id} (${s.tool}): ${s.error ?? ""}`),
    ...changes.recovered.map((s) => `DZIAŁA PONOWNIE ${s.source_id}`),
  ];
  if (lines.length === 0) return;
  const subject = `Źródła MCP: ${changes.broken.length} do naprawy, ${changes.recovered.length} przywróconych`;
  await logAdminEvent(env, changes.broken.length ? "warn" : "info", "source-health", subject, { lines });

  const to = (env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!env.EMAIL || to.length === 0) return;
  const host = new URL(env.PUBLIC_BASE_URL ?? "https://pamcp.pl").hostname;
  for (const address of to) {
    await env.EMAIL.send({ from: `monitor@${host}`, to: address, subject, text: lines.join("\n") }).catch(
      (err: unknown) => console.warn("source health email failed", err instanceof Error ? err.message : String(err)),
    );
  }
}

/** Adres, pod którym cron prosi własny fetch() o sprawdzenie źródeł. */
export const SOURCE_CHECK_PATH = "/api/internal/source-checks";
const SOURCE_CHECK_JOB = "source-checks";

/**
 * Cron działa w przypadkowym centrum danych, a część polskich serwerów odrzuca ruch spoza Europy.
 * Placement z wrangler.jsonc obejmuje tylko fetch(), więc sprawdzenie idzie przez binding do siebie.
 */
export async function runPlacedSourceChecks(env: CloudEnv): Promise<void> {
  if (!env.SELF) {
    await runSourceChecks(env);
    return;
  }
  const token = await signPayload(sessionSecret(env), { job: SOURCE_CHECK_JOB, exp: Date.now() + 60_000 });
  const response = await env.SELF.fetch(`${env.PUBLIC_BASE_URL ?? "https://pamcp.pl"}${SOURCE_CHECK_PATH}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`Sprawdzanie źródeł: HTTP ${response.status} ${(await response.text()).slice(0, 300)}`);
}

export async function handleSourceCheckRoute(request: Request, env: CloudEnv, path: string): Promise<Response | null> {
  if (path !== SOURCE_CHECK_PATH || request.method !== "POST") return null;
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  const claim = await verifyPayload<{ job?: string; exp?: number }>(sessionSecret(env), token).catch(() => null);
  if (claim?.job !== SOURCE_CHECK_JOB || !(Number(claim.exp) > Date.now())) {
    return jsonResponse({ error: "Brak dostępu" }, { status: 403 });
  }
  await runSourceChecks(env);
  return jsonResponse({ ok: true });
}

export async function runSourceChecks(env: CloudEnv): Promise<SourceState[]> {
  const previous = await readSourceHealth(env);
  const rows = await probeAll(env, new Date().toISOString());
  const insert = env.DB.prepare(
    `INSERT INTO source_checks (run_at, source_id, tool, status, latency_ms, error) VALUES (?, ?, ?, ?, ?, ?)`,
  );
  await env.DB.batch(
    rows.map((r) => insert.bind(r.run_at, r.source_id, r.tool, r.status, r.latency_ms, r.error)),
  );
  const states = await readSourceHealth(env);
  await notifyAdmin(env, stateChanges(states, previous));
  return states;
}

export async function purgeSourceChecks(env: CloudEnv): Promise<void> {
  const cutoff = new Date(Date.now() - RETENTION_DAYS * 86_400_000).toISOString();
  await env.DB.prepare("DELETE FROM source_checks WHERE run_at < ?").bind(cutoff).run();
}
