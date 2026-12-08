import { readCloudflareAnalytics } from "./cf-analytics.js";
import { readMcpspanSummary } from "./mcpspan.js";
import { REPAIR_AFTER, readSourceHealth, runSourceChecks } from "./source-health.js";
import type { CloudEnv } from "./env.js";
import { readSessionUser, type UserRow } from "./auth.js";
import { jsonResponse } from "./crypto-util.js";
import { getQuota, monthPeriodKey, mcpSubject, mcpLimit } from "./quota.js";

export { isAdminUser, adminUidSet, adminEmailSet } from "./admin-guard.js";
import { isAdminUser } from "./admin-guard.js";

export async function requireAdmin(
  env: CloudEnv,
  request: Request,
): Promise<{ user: UserRow } | Response> {
  const user = await readSessionUser(env, request);
  if (!user || !isAdminUser(env, user)) {
    return jsonResponse({ error: "Brak uprawnień administratora." }, { status: 403 });
  }
  return { user };
}

export async function logAdminEvent(
  env: CloudEnv,
  level: "info" | "warn" | "error",
  source: string,
  message: string,
  detail?: unknown,
): Promise<void> {
  try {
    await env.DB.prepare(
      `INSERT INTO admin_events (id, level, source, message, detail_json, created_at)
       VALUES (?, ?, ?, ?, ?, datetime('now'))`,
    )
      .bind(
        crypto.randomUUID(),
        level,
        source.slice(0, 80),
        message.slice(0, 500),
        detail ? JSON.stringify(detail).slice(0, 8000) : null,
      )
      .run();
  } catch {
    /* best-effort */
  }
}

async function probeBindings(env: CloudEnv) {
  const checks: Record<
    string,
    { ok: boolean; detail: string; latency_ms?: number }
  > = {};

  {
    const t0 = Date.now();
    try {
      await env.DB.prepare(`SELECT 1 AS ok`).first();
      checks.d1 = { ok: true, detail: "SELECT 1 OK", latency_ms: Date.now() - t0 };
    } catch (err) {
      checks.d1 = {
        ok: false,
        detail: err instanceof Error ? err.message : String(err),
        latency_ms: Date.now() - t0,
      };
    }
  }

  {
    const t0 = Date.now();
    const key = `admin:health:${crypto.randomUUID()}`;
    try {
      await env.CACHE_KV.put(key, "1", { expirationTtl: 60 });
      const v = await env.CACHE_KV.get(key);
      await env.CACHE_KV.delete(key);
      checks.kv = {
        ok: v === "1",
        detail: v === "1" ? "put/get/delete OK" : "get mismatch",
        latency_ms: Date.now() - t0,
      };
    } catch (err) {
      checks.kv = {
        ok: false,
        detail: err instanceof Error ? err.message : String(err),
        latency_ms: Date.now() - t0,
      };
    }
  }

  checks.secrets = {
    ok: Boolean(env.SESSION_SECRET),
    detail: [
      env.SESSION_SECRET ? "SESSION_SECRET" : null,
      env.CF_API_TOKEN ? "CF_API_TOKEN" : null,
      env.ORCID_CLIENT_ID ? "ORCID" : null,
    ]
      .filter(Boolean)
      .join(", ") || "brak kluczowych sekretów",
  };

  return checks;
}

export async function handleAdminRoutes(
  request: Request,
  env: CloudEnv,
  path: string,
): Promise<Response | null> {
  if (!path.startsWith("/api/admin")) return null;

  const gate = await requireAdmin(env, request);
  if (gate instanceof Response) return gate;
  const { user } = gate;

  if (path === "/api/admin/me" && request.method === "GET") {
    return jsonResponse({
      ok: true,
      admin: true,
      user: { id: user.id, email: user.email, display_name: user.display_name },
    });
  }

  if (path === "/api/admin/mcp-analytics" && request.method === "GET") {
    const range = new URL(request.url).searchParams.get("range") ?? "7d";
    const headers = { "cache-control": "no-store" };
    if (range !== "24h" && range !== "7d" && range !== "30d") {
      return jsonResponse({ error: "Wybierz zakres 24h, 7d lub 30d." }, { status: 400, headers });
    }
    try {
      const [summary, cloudflare] = await Promise.all([
        readMcpspanSummary(env, range),
        readCloudflareAnalytics(env, range),
      ]);
      return jsonResponse({ summary, cloudflare }, { headers });
    } catch (error) {
      console.warn("mcpspan analytics unavailable", error instanceof Error ? error.name : "Error");
      return jsonResponse({ error: "Nie udało się odczytać statystyk mcpspan." }, { status: 502, headers });
    }
  }

  if (path === "/api/admin/health" && request.method === "GET") {
    const bindings = await probeBindings(env);
    const counts = await env.DB.prepare(
      `SELECT
         (SELECT COUNT(*) FROM users) AS users,
         (SELECT COUNT(*) FROM usage_quotas) AS quota_rows,
         (SELECT COUNT(*) FROM admin_events) AS events`,
    ).first<{ users: number; quota_rows: number; events: number }>();

    return jsonResponse({
      ok: Object.values(bindings).every((c) => c.ok),
      app: env.APP_NAME ?? "Polish Academic MCP",
      defaults: { mcp_monthly: mcpLimit(env) },
      bindings,
      counts,
      checked_at: new Date().toISOString(),
    });
  }

  if (path === "/api/admin/source-health" && (request.method === "GET" || request.method === "POST")) {
    // POST sprawdza od razu (do kilku minut), GET czyta wynik ostatniego przebiegu crona.
    if (request.method === "POST") await logAdminEvent(env, "info", "source-health", `Ręczne sprawdzenie (${user.id})`);
    const sources = request.method === "POST" ? await runSourceChecks(env) : await readSourceHealth(env);
    return jsonResponse({ sources, repair_after: REPAIR_AFTER }, { headers: { "cache-control": "no-store" } });
  }

  if (path === "/api/admin/users" && request.method === "GET") {
    const month = monthPeriodKey();
    const users = await env.DB.prepare(
      `SELECT id, email, orcid_id, display_name, created_at FROM users ORDER BY created_at DESC LIMIT 200`,
    ).all<{
      id: string;
      email: string | null;
      orcid_id: string | null;
      display_name: string | null;
      created_at: string;
    }>();

    const overrides = await env.DB.prepare(
      `SELECT user_id, mcp_monthly_limit, notes FROM user_quota_overrides`,
    ).all<{
      user_id: string;
      mcp_monthly_limit: number | null;
      notes: string;
    }>();
    const ovMap = new Map((overrides.results ?? []).map((o) => [o.user_id, o]));

    const enriched = await Promise.all(
      (users.results ?? []).map(async (u) => {
        const ov = ovMap.get(u.id);
        const mcpLim = ov?.mcp_monthly_limit ?? mcpLimit(env);
        const mcp = await getQuota(env, mcpSubject(u.id), "mcp_monthly", month, mcpLim);
        return {
          ...u,
          is_admin: isAdminUser(env, u as UserRow),
          override: ov
            ? {
                mcp_monthly_limit: ov.mcp_monthly_limit,
                notes: ov.notes,
              }
            : null,
          quotas: {
            mcp: { used: mcp.used, limit: mcp.limit, period: month },
          },
        };
      }),
    );

    return jsonResponse({ users: enriched, period: { month } });
  }

  if (path === "/api/admin/users/quota" && request.method === "PUT") {
    const body = (await request.json().catch(() => ({}))) as {
      user_id?: string;
      mcp_monthly_limit?: number | null;
      notes?: string;
      reset_mcp_used?: boolean;
    };
    const userId = body.user_id?.trim();
    if (!userId) return jsonResponse({ error: "Podaj user_id." }, { status: 400 });

    const exists = await env.DB.prepare(`SELECT id FROM users WHERE id = ?`).bind(userId).first();
    if (!exists) return jsonResponse({ error: "Nie znaleziono użytkownika." }, { status: 404 });

    const mcpLim =
      body.mcp_monthly_limit === null || body.mcp_monthly_limit === undefined
        ? null
        : Math.max(0, Math.floor(Number(body.mcp_monthly_limit)));

    if (mcpLim === null && !body.notes) {
      await env.DB.prepare(`DELETE FROM user_quota_overrides WHERE user_id = ?`).bind(userId).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO user_quota_overrides (user_id, mcp_monthly_limit, notes, updated_at, updated_by)
         VALUES (?, ?, ?, datetime('now'), ?)
         ON CONFLICT(user_id) DO UPDATE SET
           mcp_monthly_limit = excluded.mcp_monthly_limit,
           notes = excluded.notes,
           updated_at = datetime('now'),
           updated_by = excluded.updated_by`,
      )
        .bind(userId, mcpLim, String(body.notes ?? "").slice(0, 500), user.id)
        .run();
    }

    if (body.reset_mcp_used) {
      await env.DB.prepare(
        `UPDATE usage_quotas SET used_count = 0, updated_at = datetime('now')
         WHERE subject_key = ? AND bucket_type = 'mcp_monthly' AND period_key = ?`,
      )
        .bind(mcpSubject(userId), monthPeriodKey())
        .run();
    }
    await logAdminEvent(env, "info", "admin.quota", `Zaktualizowano limity ${userId}`, body);
    return jsonResponse({ ok: true });
  }

  if (path === "/api/admin/events" && request.method === "GET") {
    const rows = await env.DB.prepare(
      `SELECT id, level, source, message, detail_json, created_at
       FROM admin_events ORDER BY created_at DESC LIMIT 100`,
    ).all();
    return jsonResponse({ events: rows.results ?? [] });
  }

  if (path === "/api/admin/activity" && request.method === "GET") {
    const { listActivityLogs, purgeExpiredActivityLogs, topErrors } = await import("./activity-log.js");
    const purged = await purgeExpiredActivityLogs(env);
    const url = new URL(request.url);
    const logs = await listActivityLogs(env, {
      limit: Number(url.searchParams.get("limit") || 80),
      eventType: url.searchParams.get("type") || undefined,
      status: url.searchParams.get("status") || undefined,
      q: url.searchParams.get("q") || undefined,
    });
    return jsonResponse({
      logs,
      top_errors: await topErrors(env, 7),
      purged,
      note:
        "Logi RODO: anonimowi = subject_hash (SHA-256 skrót), bez IP i e-maila. Retencja: 30 dni (anon) / 180 dni (konto). Argumenty i treść błędu tylko przy błędzie, pustym lub częściowym wyniku, po redakcji e-maili i tokenów. trace_id = Cloudflare Ray ID (Workers Logs).",
    });
  }

  if (path === "/api/admin/events" && request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as {
      level?: "info" | "warn" | "error";
      source?: string;
      message?: string;
      detail?: unknown;
    };
    await logAdminEvent(
      env,
      body.level || "info",
      body.source || "admin",
      body.message || "manual",
      body.detail,
    );
    return jsonResponse({ ok: true });
  }

  return jsonResponse({ error: "Nieznany endpoint admin." }, { status: 404 });
}
