export interface PublicUser {
  id: string;
  email: string | null;
  orcid_id: string | null;
  display_name: string | null;
  created_at: string;
  is_admin?: boolean;
}

export interface QuotaBucket {
  used: number;
  limit: number;
  remaining: number;
  periodKey: string;
  allowed: boolean;
}

export interface QuotaResponse {
  mcp: QuotaBucket | null;
  authenticated: boolean;
  resets: { mcp: string | null };
}

export async function fetchMe(): Promise<PublicUser | null> {
  const res = await fetch("/api/auth/me");
  const data = (await res.json()) as { user: PublicUser | null };
  return data.user;
}

export async function fetchQuota(): Promise<QuotaResponse> {
  const res = await fetch("/api/quota");
  return (await res.json()) as QuotaResponse;
}

export async function loginEmail(email: string, password: string) {
  const res = await fetch("/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error((data as { error?: string }).error || "Nie udało się zalogować.");
  return data;
}

export async function registerEmail(email: string, password: string, display_name?: string) {
  const res = await fetch("/api/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password, display_name }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error((data as { error?: string }).error || "Nie udało się zarejestrować.");
  return data;
}

export async function logout() {
  await fetch("/api/auth/logout", { method: "POST" });
}

export async function deleteAccount(): Promise<void> {
  const res = await fetch("/api/account", { method: "DELETE" });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || "Nie udało się usunąć konta.");
  }
}

async function adminFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers || {}) },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || `Błąd admin (${res.status})`);
  return data;
}

export async function adminHealth() {
  return adminFetch<{
    ok: boolean;
    app: string;
    defaults: Record<string, number>;
    bindings: Record<string, { ok: boolean; detail: string; latency_ms?: number }>;
    counts: Record<string, number>;
    checked_at: string;
  }>("/api/admin/health");
}

export async function adminListUsers() {
  return adminFetch<{
    users: Array<{
      id: string;
      email: string | null;
      orcid_id: string | null;
      display_name: string | null;
      is_admin: boolean;
      override: {
        mcp_monthly_limit: number | null;
        notes: string;
      } | null;
      quotas: {
        mcp: { used: number; limit: number; period: string };
      };
    }>;
    period: { month: string };
  }>("/api/admin/users");
}

export async function adminUpdateQuota(payload: {
  user_id: string;
  mcp_monthly_limit?: number | null;
  notes?: string;
  reset_mcp_used?: boolean;
}) {
  return adminFetch<{ ok: boolean }>("/api/admin/users/quota", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function adminListEvents() {
  return adminFetch<{
    events: Array<{
      id: string;
      level: string;
      source: string;
      message: string;
      detail_json: string | null;
      created_at: string;
    }>;
  }>("/api/admin/events");
}

export async function adminListActivity(params?: {
  type?: string;
  status?: string;
  q?: string;
  limit?: number;
}) {
  const sp = new URLSearchParams();
  if (params?.type) sp.set("type", params.type);
  if (params?.status) sp.set("status", params.status);
  if (params?.q) sp.set("q", params.q);
  if (params?.limit) sp.set("limit", String(params.limit));
  const qs = sp.toString();
  return adminFetch<{
    logs: Array<{
      id: string;
      created_at: string;
      event_type: string;
      subject_kind: string;
      user_id: string | null;
      subject_hash: string | null;
      trace_id: string | null;
      path: string | null;
      summary: string;
      status: string;
      duration_ms: number | null;
      meta_json: string | null;
      retain_until: string;
    }>;
    top_errors: Array<{
      summary: string;
      status: string;
      count: number;
      last_seen: string;
      sample_trace: string | null;
      users: number;
    }>;
    purged: number;
    note: string;
  }>(`/api/admin/activity${qs ? `?${qs}` : ""}`);
}

export function b64urlToBuf(s: string): ArrayBuffer {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const b64 = (s + pad).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

export function bufToB64url(buf: ArrayBuffer | ArrayBufferView): string {
  const bytes =
    buf instanceof ArrayBuffer ? new Uint8Array(buf) : new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export type McpAnalyticsRange = "24h" | "7d" | "30d";

export function adminMcpAnalytics(range: McpAnalyticsRange) {
  return adminFetch<{ summary: {
    totalCalls: number;
    failedCalls: number;
    errorRate: number;
    durationMs: { p50: number | null; p95: number | null };
    uniqueTools: number;
    clients: Array<{ clientType: string; calls: number }>;
    tools: Array<{ name: string; calls: number; errors: number; meanMs: number }>;
    activity: Array<{ period: string; calls: number; errors: number }>;
    sources: Array<{ source: string; calls: number; errors: number }>;
  }; cloudflare: CloudflareAnalytics }>(`/api/admin/mcp-analytics?range=${range}`);
}

export type CloudflareAnalytics =
  | { configured: false; note: string }
  | {
      configured: true;
      from: string;
      to: string;
      errors: string[];
      workers: {
        requests: number;
        errors: number;
        subrequests: number;
        cpuMsP50: number | null;
        cpuMsP99: number | null;
        memoryMbP99: number | null;
        series: Array<{ period: string; requests: number; errors: number; subrequests: number; cpuMsP99: number }>;
        statuses: Array<{ status: string; requests: number }>;
      } | null;
      d1: Array<{ date: string; readQueries: number; writeQueries: number; rowsRead: number; rowsWritten: number; batchMsP90: number }> | null;
      kv: Array<{ action: string; requests: number; latencyMsP50: number; latencyMsP99: number }> | null;
    };

export type SourceHealth = {
  run_at: string;
  source_id: string;
  tool: string;
  status: "ok" | "empty" | "error" | "unconfigured";
  latency_ms: number;
  error: string | null;
  failures: number;
  needs_repair: boolean;
  failing_since: string | null;
  last_ok_at: string | null;
  availability: number | null;
};

export function adminSourceHealth(runNow = false) {
  return adminFetch<{ sources: SourceHealth[]; repair_after: number }>("/api/admin/source-health", {
    method: runNow ? "POST" : "GET",
  });
}
