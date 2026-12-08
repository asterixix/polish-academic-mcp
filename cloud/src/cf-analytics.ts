/**
 * Analityka Workera, D1 i KV z Cloudflare GraphQL Analytics API (retencja 31 dni).
 * Wymaga sekretów CF_ACCOUNT_ID i CF_API_TOKEN (uprawnienie Account Analytics: Read).
 */
import type { CloudEnv } from "./env.js";
import type { McpAnalyticsRange } from "./mcpspan.js";

const ENDPOINT = "https://api.cloudflare.com/client/v4/graphql";
const HOURS: Record<McpAnalyticsRange, number> = { "24h": 24, "7d": 168, "30d": 720 };

type Row = Record<string, Record<string, number | string | null> | undefined>;

async function graphql(env: CloudEnv, query: string, variables: Record<string, unknown>, dataset: string) {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${(env.CF_API_TOKEN ?? "").trim()}`,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify({ query, variables: { accountTag: (env.CF_ACCOUNT_ID ?? "").trim(), ...variables } }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    data?: { viewer?: { accounts?: Array<Record<string, Row[]>> } };
    errors?: Array<{ message?: string }> | null;
  };
  if (!res.ok || json.errors?.length) {
    throw new Error(`${dataset}: ${json.errors?.map((e) => e.message).join("; ") || `HTTP ${res.status}`}`.slice(0, 300));
  }
  return json.data?.viewer?.accounts?.[0] ?? {};
}

async function workers(env: CloudEnv, start: Date, end: Date, bucket: "datetimeHour" | "date") {
  const filter = `{ scriptName: $script, datetime_geq: $start, datetime_leq: $end }`;
  const data = await graphql(
    env,
    `query Workers($accountTag: string!, $script: string!, $start: Time!, $end: Time!) {
      viewer { accounts(filter: { accountTag: $accountTag }) {
        total: workersInvocationsAdaptive(limit: 1, filter: ${filter}) {
          sum { requests errors subrequests }
          quantiles { cpuTimeP50 cpuTimeP99 memoryUsageBytesP99 }
        }
        series: workersInvocationsAdaptive(limit: 10000, filter: ${filter}, orderBy: [${bucket}_ASC]) {
          sum { requests errors subrequests }
          quantiles { cpuTimeP99 }
          dimensions { period: ${bucket} }
        }
        statuses: workersInvocationsAdaptive(limit: 20, filter: ${filter}, orderBy: [sum_requests_DESC]) {
          sum { requests }
          dimensions { status }
        }
      } }
    }`,
    { script: (env.CF_WORKER_SCRIPT_NAME ?? "polish-academic-mcp").trim(), start: start.toISOString(), end: end.toISOString() },
    "Workers",
  );
  const total = data.total?.[0];
  return {
    requests: Number(total?.sum?.requests ?? 0),
    errors: Number(total?.sum?.errors ?? 0),
    subrequests: Number(total?.sum?.subrequests ?? 0),
    cpuMsP50: total?.quantiles?.cpuTimeP50 == null ? null : Number(total.quantiles.cpuTimeP50) / 1000,
    cpuMsP99: total?.quantiles?.cpuTimeP99 == null ? null : Number(total.quantiles.cpuTimeP99) / 1000,
    memoryMbP99: total?.quantiles?.memoryUsageBytesP99 == null ? null : Number(total.quantiles.memoryUsageBytesP99) / 1048576,
    series: (data.series ?? []).map((r) => ({
      period: String(r.dimensions?.period ?? ""),
      requests: Number(r.sum?.requests ?? 0),
      errors: Number(r.sum?.errors ?? 0),
      subrequests: Number(r.sum?.subrequests ?? 0),
      cpuMsP99: Number(r.quantiles?.cpuTimeP99 ?? 0) / 1000,
    })),
    statuses: (data.statuses ?? []).map((r) => ({
      status: String(r.dimensions?.status ?? "unknown"),
      requests: Number(r.sum?.requests ?? 0),
    })),
  };
}

async function d1(env: CloudEnv, startDate: string, endDate: string) {
  const data = await graphql(
    env,
    `query D1($accountTag: string!, $db: string!, $start: Date!, $end: Date!) {
      viewer { accounts(filter: { accountTag: $accountTag }) {
        d1AnalyticsAdaptiveGroups(limit: 10000, filter: { databaseId: $db, date_geq: $start, date_leq: $end }, orderBy: [date_ASC]) {
          sum { readQueries writeQueries rowsRead rowsWritten }
          quantiles { queryBatchTimeMsP90 }
          dimensions { date }
        }
      } }
    }`,
    { db: env.CF_D1_DATABASE_ID, start: startDate, end: endDate },
    "D1",
  );
  return (data.d1AnalyticsAdaptiveGroups ?? []).map((r) => ({
    date: String(r.dimensions?.date ?? ""),
    readQueries: Number(r.sum?.readQueries ?? 0),
    writeQueries: Number(r.sum?.writeQueries ?? 0),
    rowsRead: Number(r.sum?.rowsRead ?? 0),
    rowsWritten: Number(r.sum?.rowsWritten ?? 0),
    batchMsP90: Number(r.quantiles?.queryBatchTimeMsP90 ?? 0),
  }));
}

async function kv(env: CloudEnv, startDate: string, endDate: string) {
  const data = await graphql(
    env,
    `query KV($accountTag: string!, $ns: string!, $start: Date!, $end: Date!) {
      viewer { accounts(filter: { accountTag: $accountTag }) {
        kvOperationsAdaptiveGroups(limit: 100, filter: { namespaceId: $ns, date_geq: $start, date_leq: $end }, orderBy: [sum_requests_DESC]) {
          sum { requests }
          quantiles { latencyMsP50 latencyMsP99 }
          dimensions { actionType }
        }
      } }
    }`,
    { ns: env.CF_KV_NAMESPACE_ID, start: startDate, end: endDate },
    "KV",
  );
  return (data.kvOperationsAdaptiveGroups ?? []).map((r) => ({
    action: String(r.dimensions?.actionType ?? ""),
    requests: Number(r.sum?.requests ?? 0),
    latencyMsP50: Number(r.quantiles?.latencyMsP50 ?? 0),
    latencyMsP99: Number(r.quantiles?.latencyMsP99 ?? 0),
  }));
}

export async function readCloudflareAnalytics(env: CloudEnv, range: McpAnalyticsRange) {
  if (!env.CF_ACCOUNT_ID?.trim() || !env.CF_API_TOKEN?.trim()) {
    return {
      configured: false as const,
      note: "Ustaw sekrety CF_ACCOUNT_ID i CF_API_TOKEN (Account Analytics: Read), żeby widzieć dane Cloudflare.",
    };
  }
  const end = new Date();
  const start = new Date(end.getTime() - HOURS[range] * 3_600_000);
  const day = (d: Date) => d.toISOString().slice(0, 10);
  // Każdy zbiór osobno: brak uprawnień do jednego nie ukrywa pozostałych.
  const [w, d, k] = await Promise.allSettled([
    workers(env, start, end, range === "30d" ? "date" : "datetimeHour"),
    env.CF_D1_DATABASE_ID ? d1(env, day(start), day(end)) : Promise.resolve(null),
    env.CF_KV_NAMESPACE_ID ? kv(env, day(start), day(end)) : Promise.resolve(null),
  ]);
  const value = <T,>(r: PromiseSettledResult<T>) => (r.status === "fulfilled" ? r.value : null);
  return {
    configured: true as const,
    from: start.toISOString(),
    to: end.toISOString(),
    workers: value(w),
    d1: value(d),
    kv: value(k),
    errors: [w, d, k].flatMap((r) => (r.status === "rejected" ? [String((r.reason as Error)?.message ?? r.reason)] : [])),
  };
}
