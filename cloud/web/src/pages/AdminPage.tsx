import { Button, buttonClass } from "@/components/ui/Button";
import {
  adminHealth,
  adminMcpAnalytics,
  type McpAnalyticsRange,
  adminListActivity,
  adminListEvents,
  adminListUsers,
  adminUpdateQuota,
  fetchMe,
  type PublicUser,
} from "@/lib/api";
import { motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

type Tab = "health" | "users" | "events" | "activity" | "mcpAnalytics";

export function AdminPage() {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [tab, setTab] = useState<Tab>("health");
  const [error, setError] = useState("");
  const [health, setHealth] = useState<Awaited<ReturnType<typeof adminHealth>> | null>(null);
  const [users, setUsers] = useState<Awaited<ReturnType<typeof adminListUsers>> | null>(null);
  const [events, setEvents] = useState<Awaited<ReturnType<typeof adminListEvents>> | null>(null);
  const [activity, setActivity] = useState<Awaited<ReturnType<typeof adminListActivity>> | null>(
    null,
  );
  const [analyticsRange, setAnalyticsRange] = useState<McpAnalyticsRange>("7d");
  const [analytics, setAnalytics] = useState<Awaited<ReturnType<typeof adminMcpAnalytics>> | null>(null);
  const [activityQ, setActivityQ] = useState("");
  const [msg, setMsg] = useState("");

  const latestLoad = useRef(0);

  const load = useCallback(async () => {
    const loadId = ++latestLoad.current;
    setError("");
    const me = await fetchMe();
    setUser(me);
    if (!me?.is_admin) return;
    try {
      if (tab === "mcpAnalytics") {
        setAnalytics(null);
        const summary = await adminMcpAnalytics(analyticsRange);
        // A slower response for a previously selected range must not overwrite the current one.
        if (loadId !== latestLoad.current) return;
        setAnalytics(summary);
      }
      if (tab === "health") setHealth(await adminHealth());
      if (tab === "users") setUsers(await adminListUsers());
      if (tab === "events") setEvents(await adminListEvents());
      if (tab === "activity") setActivity(await adminListActivity({ q: activityQ || undefined }));
    } catch (err) {
      if (loadId === latestLoad.current) setError(err instanceof Error ? err.message : String(err));
    }
  }, [tab, activityQ, analyticsRange]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!user) {
    return (
      <div className="rounded-2xl border border-border-primary bg-bg-secondary p-8 text-center shadow-soft">
        <h1 className="font-display text-2xl font-semibold text-brand-700">Panel admina</h1>
        <p className="mt-2 text-fg-secondary">Zaloguj się kontem z uprawnieniami administratora.</p>
        <div className="mt-5">
          <Link to="/login" className={buttonClass()}>Zaloguj</Link>
        </div>
      </div>
    );
  }

  if (!user.is_admin) {
    return (
      <div className="rounded-2xl border border-border-primary bg-bg-secondary p-8 text-center shadow-soft">
        <h1 className="font-display text-2xl font-semibold text-brand-700">Brak dostępu</h1>
        <p className="mt-2 text-fg-secondary">
          Ten panel jest dostępny tylko dla określonych UID. Twój UID:{" "}
          <code className="rounded bg-brand-50 px-1.5 py-0.5 text-sm text-brand-800">{user.id}</code>
        </p>
        <div className="mt-5">
          <Link to="/account" className={buttonClass("secondary")}>Wróć do konta</Link>
        </div>
      </div>
    );
  }

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: "health", label: "Stan systemu" },
    { id: "users", label: "Użytkownicy" },
    { id: "activity", label: "Aktywność" },
    { id: "mcpAnalytics", label: "Analityka MCP" },
    { id: "events", label: "Zdarzenia" },
  ];

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-brand-700">Panel administratora</h1>
          <p className="mt-1 text-sm text-fg-secondary">
            UID: <code className="text-brand-800">{user.id}</code>
          </p>
        </div>
        <Button variant="secondary" size="sm" onPress={() => void load()}>
          Odśwież
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            aria-pressed={tab === t.id}
            className={`rounded-full border px-3.5 py-1.5 text-sm font-medium transition ${
              tab === t.id
                ? "border-brand-700 bg-brand-700 text-white"
                : "border-border-primary bg-bg-secondary text-fg-secondary hover:border-brand-300"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      {msg && <p role="status" className="rounded-xl bg-brand-50 px-3 py-2 text-sm text-brand-800">{msg}</p>}

      {tab === "mcpAnalytics" && (
        <section className="space-y-4 rounded-2xl border border-border-primary bg-bg-secondary p-5 shadow-soft">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold text-fg-primary">Analityka MCP</h2>
            <label className="flex items-center gap-2 text-sm text-fg-secondary">
              Okres
              <select value={analyticsRange} onChange={(event) => setAnalyticsRange(event.target.value as McpAnalyticsRange)}
                className="rounded-md border border-border-primary bg-bg-secondary px-2 py-1">
                <option value="24h">24 godziny</option>
                <option value="7d">7 dni</option>
                <option value="30d">30 dni</option>
              </select>
            </label>
          </div>
          {!analytics && !error && <p role="status">Wczytywanie statystyk…</p>}
          {analytics && <McpAnalyticsSummary summary={analytics.summary} />}
        </section>
      )}

      {tab === "health" && health && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-2xl border border-border-primary bg-bg-secondary p-5 shadow-soft">
            <h2 className="font-semibold text-fg-primary">Bindingi i sekrety</h2>
            <ul className="mt-3 space-y-2 text-sm">
              {Object.entries(health.bindings).map(([k, v]) => (
                <li key={k} className="flex justify-between gap-3 border-b border-border-primary/60 py-2">
                  <span className="font-medium">{k}</span>
                  <span className={v.ok ? "text-emerald-700" : "text-red-700"}>
                    {v.ok ? "OK" : "FAIL"} · {v.detail}
                    {v.latency_ms != null ? ` (${v.latency_ms} ms)` : ""}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-fg-tertiary">
              Domyślny limit MCP: {health.defaults.mcp_monthly}/mies.
            </p>
            <p className="mt-1 text-xs text-fg-tertiary">
              Użytkownicy: {health.counts?.users ?? 0} · Zdarzenia: {health.counts?.events ?? 0}
            </p>
          </section>

          <section className="rounded-2xl border border-border-primary bg-bg-secondary p-5 shadow-soft">
            <h2 className="font-semibold text-fg-primary">Cloudflare Workers (24 h)</h2>
            <p className="mt-2 text-sm text-fg-secondary">{health.cloudflare.note}</p>
            {health.cloudflare.error ? (
              <p className="mt-2 text-sm text-red-700">{String(health.cloudflare.error)}</p>
            ) : null}
            {health.cloudflare.metrics ? (
              <pre className="mt-3 max-h-56 overflow-auto rounded-xl bg-brand-25 p-3 text-xs">
                {JSON.stringify(health.cloudflare.metrics, null, 2)}
              </pre>
            ) : null}
          </section>
        </div>
      )}

      {tab === "users" && users && (
        <div className="space-y-3">
          <p className="text-sm text-fg-secondary">
            Okres MCP: {users.period.month}
          </p>
          {users.users.map((u) => (
            <UserRowCard
              key={u.id}
              user={u}
              onSaved={async () => {
                setMsg("Zapisano limity.");
                setUsers(await adminListUsers());
              }}
              onError={setError}
            />
          ))}
        </div>
      )}

      {tab === "activity" && activity && (
        <section className="rounded-2xl border border-border-primary bg-bg-secondary p-5 shadow-soft">
          <h2 className="font-semibold text-fg-primary">Logi aktywności MCP</h2>
          <p className="mt-1 text-xs text-fg-secondary">{activity.note}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              value={activityQ}
              onChange={(e) => setActivityQ(e.target.value)}
              placeholder="Szukaj: query, trace, user id…"
              className="min-h-10 flex-1 rounded-xl border border-border-primary px-3 text-sm"
              aria-label="Filtr logów aktywności"
            />
            <Button
              variant="secondary"
              size="sm"
              onPress={() => void load()}
            >
              Odśwież
            </Button>
          </div>
          {activity.logs.length === 0 ? (
            <p className="mt-3 text-sm text-fg-secondary">Brak wpisów.</p>
          ) : (
            <ul className="mt-3 max-h-[32rem] divide-y divide-border-primary overflow-y-auto">
              {activity.logs.map((row) => {
                let meta: Record<string, unknown> | null = null;
                if (row.meta_json) {
                  try {
                    meta = JSON.parse(row.meta_json) as Record<string, unknown>;
                  } catch {
                    meta = null;
                  }
                }
                return (
                  <li key={row.id} className="py-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-xs font-semibold uppercase ${
                          row.status === "error"
                            ? "bg-red-100 text-red-800"
                            : row.status === "empty"
                              ? "bg-amber-100 text-amber-900"
                              : row.status === "partial"
                                ? "bg-orange-100 text-orange-900"
                                : "bg-brand-50 text-brand-800"
                        }`}
                      >
                        {row.status}
                      </span>
                      <span className="font-medium text-fg-primary">{row.event_type}</span>
                      <span className="text-xs text-fg-secondary">{row.created_at}</span>
                      <span className="text-xs text-fg-secondary">
                        {row.subject_kind}
                        {row.user_id ? ` · ${row.user_id.slice(0, 8)}…` : ""}
                        {row.subject_hash && !row.user_id
                          ? ` · hash ${row.subject_hash.slice(0, 8)}…`
                          : ""}
                      </span>
                      {row.duration_ms != null && (
                        <span className="text-xs text-fg-secondary">{row.duration_ms} ms</span>
                      )}
                    </div>
                    <p className="mt-1 text-fg-secondary">{row.summary}</p>
                    {row.trace_id && (
                      <p className="mt-0.5 font-mono text-xs text-brand-800">trace: {row.trace_id}</p>
                    )}
                    {meta && (
                      <details className="mt-1.5">
                        <summary className="cursor-pointer text-xs text-fg-tertiary hover:text-brand-700">
                          Szczegóły wywołania (meta JSON)
                        </summary>
                        <pre className="mt-1 max-h-48 overflow-auto rounded-lg bg-bg-primary p-2 font-mono text-[11px] text-fg-secondary">
                          {JSON.stringify(meta, null, 2)}
                        </pre>
                      </details>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {tab === "events" && events && (
        <section className="rounded-2xl border border-border-primary bg-bg-secondary p-5 shadow-soft">
          <h2 className="font-semibold text-fg-primary">Ostatnie zdarzenia</h2>
          {events.events.length === 0 ? (
            <p className="mt-3 text-sm text-fg-secondary">Brak zdarzeń.</p>
          ) : (
            <ul className="mt-3 divide-y divide-border-primary">
              {events.events.map((e) => (
                <li key={e.id} className="py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-xs font-semibold uppercase ${
                        e.level === "error"
                          ? "bg-red-100 text-red-800"
                          : e.level === "warn"
                            ? "bg-amber-100 text-amber-900"
                            : "bg-brand-50 text-brand-800"
                      }`}
                    >
                      {e.level}
                    </span>
                    <span className="font-medium text-fg-primary">{e.source}</span>
                    <span className="text-xs text-fg-secondary">{e.created_at}</span>
                  </div>
                  <p className="mt-1 text-fg-secondary">{e.message}</p>
                  {e.detail_json && (
                    <details className="mt-1.5">
                      <summary className="cursor-pointer text-xs text-fg-tertiary hover:text-brand-700">
                        Szczegóły błędu / zdarzenia (JSON)
                      </summary>
                      <pre className="mt-1 max-h-48 overflow-auto rounded-lg bg-bg-primary p-2 font-mono text-[11px] text-fg-secondary">
                        {(() => {
                          try {
                            return JSON.stringify(JSON.parse(e.detail_json), null, 2);
                          } catch {
                            return e.detail_json;
                          }
                        })()}
                      </pre>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </motion.div>
  );
}

function UserRowCard({
  user,
  onSaved,
  onError,
}: {
  user: Awaited<ReturnType<typeof adminListUsers>>["users"][number];
  onSaved: () => Promise<void>;
  onError: (m: string) => void;
}) {
  const [mcp, setMcp] = useState(
    String(user.override?.mcp_monthly_limit ?? user.quotas.mcp.limit),
  );
  const [notes, setNotes] = useState(user.override?.notes ?? "");
  const [saving, setSaving] = useState(false);

  return (
    <div className="rounded-2xl border border-border-primary bg-bg-secondary p-4 shadow-soft">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold text-fg-primary">
            {user.display_name || user.email || "Użytkownik"}
            {user.is_admin ? (
              <span className="ml-2 rounded-md bg-brand-50 px-1.5 py-0.5 text-xs text-brand-800">
                admin
              </span>
            ) : null}
          </p>
          <p className="mt-0.5 font-mono text-xs text-fg-tertiary">{user.id}</p>
          <p className="text-xs text-fg-secondary">
            {user.email || "brak email"}
            {user.orcid_id ? ` · ORCID ${user.orcid_id}` : ""}
          </p>
        </div>
        <div className="text-right text-xs text-fg-secondary">
          <div>
            MCP: {user.quotas.mcp.used}/{user.quotas.mcp.limit}
          </div>
        </div>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <label className="text-xs font-medium text-fg-secondary">
          Limit MCP / mies.
          <input
            className="mt-1 w-full rounded-lg border border-border-primary px-2 py-1.5 text-sm"
            value={mcp}
            onChange={(e) => setMcp(e.target.value)}
          />
        </label>
        <label className="text-xs font-medium text-fg-secondary">
          Notatka
          <input
            className="mt-1 w-full rounded-lg border border-border-primary px-2 py-1.5 text-sm"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={saving}
          onPress={async () => {
            setSaving(true);
            try {
              await adminUpdateQuota({
                user_id: user.id,
                mcp_monthly_limit: Number(mcp),
                notes,
              });
              await onSaved();
            } catch (err) {
              onError(err instanceof Error ? err.message : String(err));
            } finally {
              setSaving(false);
            }
          }}
        >
          Zapisz limity
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={saving}
          onPress={async () => {
            setSaving(true);
            try {
              await adminUpdateQuota({
                user_id: user.id,
                reset_mcp_used: true,
                mcp_monthly_limit: Number(mcp),
                notes,
              });
              await onSaved();
            } catch (err) {
              onError(err instanceof Error ? err.message : String(err));
            } finally {
              setSaving(false);
            }
          }}
        >
          Reset zużycia
        </Button>
      </div>
    </div>
  );
}

function McpAnalyticsSummary({ summary }: {
  summary: Awaited<ReturnType<typeof adminMcpAnalytics>>["summary"];
}) {
  const number = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 1 });
  const latency = (ms: number | null) => ms == null ? "—" : number.format(ms) + " ms";
  const metrics = [
    ["Wywołania", number.format(summary.totalCalls)],
    ["Błędy", number.format(summary.failedCalls) + " (" + number.format(summary.errorRate * 100) + "%)"],
    ["Użyte narzędzia", number.format(summary.uniqueTools)],
    ["Mediana czasu", latency(summary.durationMs.p50)],
    ["95. percentyl czasu", latency(summary.durationMs.p95)],
  ];
  return (
    <>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {metrics.map(([label, value]) => (
          <div key={label} className="rounded-lg border border-border-primary px-3 py-2">
            <dt className="text-sm text-fg-secondary">{label}</dt>
            <dd className="mt-1 font-semibold text-fg-primary">{value}</dd>
          </div>
        ))}
      </dl>
      {summary.tools.length > 0 && (
        <div className="overflow-x-auto">
          <h3 className="mb-2 font-medium text-fg-primary">Narzędzia</h3>
          <table className="w-full text-sm">
            <thead><tr className="text-left"><th scope="col">Narzędzie</th><th scope="col">Wywołania</th>
              <th scope="col">Błędy</th><th scope="col">Średni czas</th></tr></thead>
            <tbody>{summary.tools.map(tool => (
              <tr key={tool.name} className="border-t border-border-primary">
                <td className="py-2"><code>{tool.name}</code></td>
                <td>{number.format(tool.calls)}</td><td>{number.format(tool.errors)}</td>
                <td>{latency(tool.meanMs)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <h3 className="font-medium text-fg-primary">Aplikacje klienckie</h3>
      {summary.clients.length > 0 ? (
        <table className="w-full text-sm">
          <thead><tr className="text-left"><th scope="col">Klient</th><th scope="col" className="text-right">Wywołania</th></tr></thead>
          <tbody>{summary.clients.map(({ clientType, calls }) => (
            <tr key={clientType} className="border-t border-border-primary">
              <td className="py-2">{clientType === "unknown" ? "Nierozpoznany" : clientType}</td>
              <td className="text-right">{number.format(calls)}</td>
            </tr>
          ))}</tbody>
        </table>
      ) : <p className="text-sm text-fg-secondary">Brak wywołań w wybranym okresie.</p>}
      {summary.activity.length > 0 && <details>
        <summary className="cursor-pointer font-medium text-fg-primary">Wywołania w czasie (UTC)</summary>
        <table className="mt-2 w-full text-sm">
          <thead><tr className="text-left"><th scope="col">Okres</th><th scope="col">Wywołania</th>
            <th scope="col">Błędy</th></tr></thead>
          <tbody>{summary.activity.map(({ period, calls, errors }) => (
            <tr key={period} className="border-t border-border-primary">
              <td className="py-2">{period.replace("T", " ")}{period.length === 13 ? ":00" : ""}</td>
              <td>{number.format(calls)}</td><td>{number.format(errors)}</td>
            </tr>
          ))}</tbody>
        </table>
      </details>}
    </>
  );
}
