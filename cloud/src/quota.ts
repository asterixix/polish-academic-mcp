import type { CloudEnv } from "./env.js";
import { intVar } from "./env.js";

export type QuotaBucket = "mcp_monthly";

export interface QuotaStatus {
  subjectKey: string;
  bucketType: QuotaBucket;
  periodKey: string;
  used: number;
  limit: number;
  remaining: number;
  allowed: boolean;
}

/** Reset cutoff: last day of month, 17:00 Europe/Warsaw. */
const RESET_HOUR = 17;
const WARSAW = "Europe/Warsaw";

function warsawLocal(date: Date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: WARSAW,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((x) => [x.type, x.value]),
  );
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), h: Number(p.hour) };
}

const lastDayOf = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Month key YYYY-MM; window M ends last day of M at 17:00 Warsaw. */
export function monthPeriodKey(date = new Date()): string {
  const l = warsawLocal(date);
  const afterCutoff = l.d === lastDayOf(l.y, l.m) && l.h >= RESET_HOUR;
  const k = afterCutoff ? new Date(Date.UTC(l.y, l.m, 1)) : new Date(Date.UTC(l.y, l.m - 1, 1));
  return `${k.getUTCFullYear()}-${String(k.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function mcpLimit(env: CloudEnv): number {
  return intVar(env.MCP_MONTHLY_LIMIT, 100);
}

export async function getUserMcpLimitOverride(env: CloudEnv, userId: string): Promise<number | null> {
  try {
    const row = await env.DB.prepare(`SELECT mcp_monthly_limit FROM user_quota_overrides WHERE user_id = ?`)
      .bind(userId)
      .first<{ mcp_monthly_limit: number | null }>();
    return row?.mcp_monthly_limit ?? null;
  } catch {
    return null;
  }
}

export async function resolveMcpLimit(env: CloudEnv, userId: string): Promise<number> {
  const ov = await getUserMcpLimitOverride(env, userId);
  if (ov != null && ov >= 0) return ov;
  return mcpLimit(env);
}

export async function getQuota(
  env: CloudEnv,
  subjectKey: string,
  bucketType: QuotaBucket,
  periodKey: string,
  limit: number,
): Promise<QuotaStatus> {
  const row = await env.DB.prepare(
    `SELECT used_count FROM usage_quotas
     WHERE subject_key = ? AND bucket_type = ? AND period_key = ?`,
  )
    .bind(subjectKey, bucketType, periodKey)
    .first<{ used_count: number }>();
  return quotaStatus(subjectKey, bucketType, periodKey, limit, row?.used_count ?? 0);
}

function quotaStatus(
  subjectKey: string,
  bucketType: QuotaBucket,
  periodKey: string,
  limit: number,
  used: number,
): QuotaStatus {
  return {
    subjectKey,
    bucketType,
    periodKey,
    used,
    limit,
    remaining: Math.max(0, limit - used),
    allowed: used < limit,
  };
}

/** Atomically consume one unit. The final slot succeeds even though quota.allowed is now false. */
export async function consumeQuota(
  env: CloudEnv,
  subjectKey: string,
  bucketType: QuotaBucket,
  periodKey: string,
  limit: number,
): Promise<{ consumed: boolean; quota: QuotaStatus }> {
  if (limit > 0) {
    const row = await env.DB.prepare(
      `INSERT INTO usage_quotas (subject_key, bucket_type, period_key, used_count, updated_at)
       VALUES (?, ?, ?, 1, datetime('now'))
       ON CONFLICT(subject_key, bucket_type, period_key) DO UPDATE SET
         used_count = used_count + 1,
         updated_at = datetime('now')
       WHERE used_count < ?
       RETURNING used_count`,
    )
      .bind(subjectKey, bucketType, periodKey, limit)
      .first<{ used_count: number }>();
    if (row) {
      return { consumed: true, quota: quotaStatus(subjectKey, bucketType, periodKey, limit, row.used_count) };
    }
  }
  return { consumed: false, quota: await getQuota(env, subjectKey, bucketType, periodKey, limit) };
}

export function mcpSubject(userId: string): string {
  return `user:${userId}`;
}

export function nextMonthResetMessage(periodKey: string): string {
  const [y, m] = periodKey.split("-").map(Number);
  return `${String(lastDayOf(y, m)).padStart(2, "0")}.${String(m).padStart(2, "0")}.${y} o ${RESET_HOUR}:00 (czas polski)`;
}
