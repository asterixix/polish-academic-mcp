import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Button, buttonVariants } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  adminHealth,
  adminMcpAnalytics,
  adminSourceHealth,
  type CloudflareAnalytics,
  type McpAnalyticsRange,
  adminListActivity,
  adminListEvents,
  adminListUsers,
  adminUpdateQuota,
  fetchMe,
  type PublicUser,
} from "@/lib/api";
import { useCallback, useEffect, useRef, useState } from "react";

type Tab = "health" | "sources" | "users" | "events" | "activity" | "mcpAnalytics";

function AdminPage() {
  const [user, setUser] = useState<PublicUser | null | undefined>(undefined);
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
  const [sourceHealth, setSourceHealth] = useState<Awaited<ReturnType<typeof adminSourceHealth>> | null>(null);
  const [checking, setChecking] = useState(false);
  const [activityQ, setActivityQ] = useState("");
  const [activityStatus, setActivityStatus] = useState("");
  const [msg, setMsg] = useState("");

  const latestLoad = useRef(0);

  const load = useCallback(async () => {
    const loadId = ++latestLoad.current;
    setError("");
    const me = await fetchMe().catch(() => null);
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
      if (tab === "sources") setSourceHealth(await adminSourceHealth());
      if (tab === "users") setUsers(await adminListUsers());
      if (tab === "events") setEvents(await adminListEvents());
      if (tab === "activity") {
        setActivity(await adminListActivity({ q: activityQ || undefined, status: activityStatus || undefined }));
      }
    } catch (err) {
      if (loadId === latestLoad.current) setError(err instanceof Error ? err.message : String(err));
    }
  }, [tab, activityQ, activityStatus, analyticsRange]);

  useEffect(() => {
    void load();
  }, [load]);

  if (user === undefined) {
    return (
      <>
        <h1 className="text-2xl font-semibold tracking-tight">Panel administratora</h1>
        <p role="status" className="mt-2 text-muted-foreground">Sprawdzanie uprawnień…</p>
      </>
    );
  }

  if (!user) {
    return (
      <div className="rounded-xl border border-border bg-card p-8 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">Panel admina</h1>
        <p className="mt-2 text-muted-foreground">Zaloguj się kontem z uprawnieniami administratora.</p>
        <div className="mt-5">
          <a href="/login" className={buttonVariants()}>Zaloguj</a>
        </div>
      </div>
    );
  }

  if (!user.is_admin) {
    return (
      <div className="rounded-xl border border-border bg-card p-8 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">Brak dostępu</h1>
        <p className="mt-2 text-muted-foreground">
          Ten panel jest dostępny tylko dla określonych UID. Twój UID:{" "}
          <code className="rounded bg-secondary px-1.5 py-0.5 text-sm text-primary">{user.id}</code>
        </p>
        <div className="mt-5">
          <a href="/account" className={buttonVariants({ variant: "outline" })}>Wróć do konta</a>
        </div>
      </div>
    );
  }

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: "health", label: "Stan systemu" },
    { id: "sources", label: "Dostępność źródeł" },
    { id: "users", label: "Użytkownicy" },
    { id: "activity", label: "Aktywność" },
    { id: "mcpAnalytics", label: "Analityka MCP" },
    { id: "events", label: "Zdarzenia" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Panel administratora</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            UID: <code className="text-primary">{user.id}</code>
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          Odśwież
        </Button>
      </div>

      {/* one content panel for the active tab, so aria-controls on the triggers resolves */}
      <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)} className="gap-6">
        <TabsList className="h-auto! flex-wrap">
          {tabs.map((t) => (
            <TabsTrigger key={t.id} value={t.id} className="h-9 px-3">
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={tab} className="space-y-6">
          {error && <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
          {msg && <p role="status" className="rounded-xl bg-secondary px-3 py-2 text-sm text-primary">{msg}</p>}

          {tab === "mcpAnalytics" && (
            <section className="space-y-4 rounded-xl border border-border bg-card p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-semibold text-foreground">Analityka MCP</h2>
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  Okres
                  <select value={analyticsRange} onChange={(event) => setAnalyticsRange(event.target.value as McpAnalyticsRange)}
                    className="rounded-md border border-border bg-card px-2 py-1">
                    <option value="24h">24 godziny</option>
                    <option value="7d">7 dni</option>
                    <option value="30d">30 dni</option>
                  </select>
                </label>
              </div>
              {!analytics && !error && <p role="status">Wczytywanie statystyk…</p>}
              {analytics && <McpAnalyticsSummary summary={analytics.summary} />}
              {analytics && <CloudflareSummary cf={analytics.cloudflare} />}
            </section>
          )}

          {tab === "health" && health && (
            <div className="grid gap-4">
              <section className="rounded-xl border border-border bg-card p-5">
                <h2 className="font-semibold text-foreground">Bindingi i sekrety</h2>
                <ul className="mt-3 space-y-2 text-sm">
                  {Object.entries(health.bindings).map(([k, v]) => (
                    <li key={k} className="flex justify-between gap-3 border-b border-border py-2">
                      <span className="font-medium">{k}</span>
                      <span className={v.ok ? "text-success" : "text-destructive"}>
                        {v.ok ? "OK" : "FAIL"} · {v.detail}
                        {v.latency_ms != null ? ` (${v.latency_ms} ms)` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-xs text-muted-foreground">
                  Domyślny limit MCP: {health.defaults.mcp_monthly}/mies.
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Użytkownicy: {health.counts?.users ?? 0} · Zdarzenia: {health.counts?.events ?? 0}
                </p>
              </section>
            </div>
          )}

          {tab === "sources" && (
            <section className="space-y-4 rounded-xl border border-border bg-card p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-semibold text-foreground">Dostępność źródeł</h2>
                <Button
                  size="sm"
                  disabled={checking}
                  onClick={async () => {
                    setChecking(true);
                    setError("");
                    try {
                      setSourceHealth(await adminSourceHealth(true));
                    } catch (err) {
                      setError(err instanceof Error ? err.message : String(err));
                    } finally {
                      setChecking(false);
                    }
                  }}
                >
                  {checking ? "Sprawdzanie (do kilku minut)…" : "Sprawdź teraz"}
                </Button>
              </div>
              {!sourceHealth && !error && <p role="status">Wczytywanie…</p>}
              {sourceHealth && <SourceHealthTable data={sourceHealth} />}
            </section>
          )}

          {tab === "users" && users && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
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
            <section className="rounded-xl border border-border bg-card p-5">
              <h2 className="font-semibold text-foreground">Logi aktywności MCP</h2>
              <p className="mt-1 text-xs text-muted-foreground">{activity.note}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <input
                  value={activityQ}
                  onChange={(e) => setActivityQ(e.target.value)}
                  placeholder="Szukaj: query, trace, user id…"
                  className="min-h-10 flex-1 rounded-xl border border-border px-3 text-sm"
                  aria-label="Filtr logów aktywności"
                />
                <select
                  value={activityStatus}
                  onChange={(e) => setActivityStatus(e.target.value)}
                  aria-label="Status wywołania"
                  className="min-h-10 rounded-xl border border-border bg-card px-2 text-sm"
                >
                  <option value="">Wszystkie</option>
                  <option value="error">Błędy</option>
                  <option value="partial">Częściowe</option>
                  <option value="empty">Puste</option>
                  <option value="ok">Poprawne</option>
                </select>
                <ClipboardButton
                  label="Kopiuj widoczne dla agenta AI"
                  text={() => agentReport(activity.logs.filter((row) => row.status !== "ok"))}
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void load()}
                >
                  Odśwież
                </Button>
              </div>
              {activity.top_errors.length > 0 && (
                <details className="mt-3" open>
                  <summary className="cursor-pointer font-medium text-foreground">Najczęstsze błędy (7 dni)</summary>
                  <table className="mt-2 w-full text-sm">
                    <thead><tr className="text-left"><th scope="col">Błąd</th><th scope="col">Liczba</th>
                      <th scope="col">Użytkownicy</th><th scope="col">Ostatnio</th></tr></thead>
                    <tbody>{activity.top_errors.map((g) => (
                      <tr key={`${g.status}:${g.summary}`} className="border-t border-border align-top">
                        <td className="py-2">
                          <button type="button" className="text-left hover:underline" onClick={() => setActivityQ(g.sample_trace ?? g.summary.slice(0, 60))}>
                            {g.status === "partial" ? "[częściowy] " : ""}{g.summary}
                          </button>
                        </td>
                        <td>{g.count}</td><td>{g.users}</td><td className="text-xs">{g.last_seen}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </details>
              )}
              {activity.logs.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">Brak wpisów.</p>
              ) : (
                <ul className="mt-3 max-h-[32rem] divide-y divide-border overflow-y-auto">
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
                                ? "bg-destructive/10 text-destructive"
                                : row.status === "empty"
                                  ? "bg-warning-surface text-warning"
                                  : row.status === "partial"
                                    ? "bg-warning-surface text-warning"
                                    : "bg-secondary text-primary"
                            }`}
                          >
                            {row.status}
                          </span>
                          <span className="font-medium text-foreground">{row.event_type}</span>
                          <span className="text-xs text-muted-foreground">{row.created_at}</span>
                          <span className="text-xs text-muted-foreground">
                            {row.subject_kind}
                            {row.user_id ? ` · ${row.user_id.slice(0, 8)}…` : ""}
                            {row.subject_hash && !row.user_id
                              ? ` · hash ${row.subject_hash.slice(0, 8)}…`
                              : ""}
                          </span>
                          {row.duration_ms != null && (
                            <span className="text-xs text-muted-foreground">{row.duration_ms} ms</span>
                          )}
                        </div>
                        <p className="mt-1 text-muted-foreground">{row.summary}</p>
                        {typeof meta?.error === "string" && (
                          <p className="mt-1 whitespace-pre-wrap rounded-lg bg-destructive/10 px-2 py-1 text-xs text-destructive">{meta.error}</p>
                        )}
                        {meta?.source_errors != null && (
                          <ul className="mt-1 text-xs text-warning">
                            {Object.entries(meta.source_errors as Record<string, string>).map(([source, message]) => (
                              <li key={source}><code>{source}</code>: {message}</li>
                            ))}
                          </ul>
                        )}
                        {typeof meta?.args === "string" && (
                          <p className="mt-1 break-all font-mono text-[11px] text-muted-foreground">args: {meta.args}</p>
                        )}
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          {row.trace_id && <span className="font-mono text-xs text-primary">trace: {row.trace_id}</span>}
                          {row.status !== "ok" && <ClipboardButton label="Kopiuj dla agenta AI" text={() => agentReport([row])} />}
                        </div>
                        {meta && (
                          <details className="mt-1.5">
                            <summary className="cursor-pointer text-xs text-muted-foreground hover:text-accent-foreground">
                              Szczegóły wywołania (meta JSON)
                            </summary>
                            <pre className="mt-1 max-h-48 overflow-auto rounded-lg bg-background p-2 font-mono text-[11px] text-muted-foreground">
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
            <section className="rounded-xl border border-border bg-card p-5">
              <h2 className="font-semibold text-foreground">Ostatnie zdarzenia</h2>
              {events.events.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">Brak zdarzeń.</p>
              ) : (
                <ul className="mt-3 divide-y divide-border">
                  {events.events.map((e) => (
                    <li key={e.id} className="py-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-xs font-semibold uppercase ${
                            e.level === "error"
                              ? "bg-destructive/10 text-destructive"
                              : e.level === "warn"
                                ? "bg-warning-surface text-warning"
                                : "bg-secondary text-primary"
                          }`}
                        >
                          {e.level}
                        </span>
                        <span className="font-medium text-foreground">{e.source}</span>
                        <span className="text-xs text-muted-foreground">{e.created_at}</span>
                        {e.level !== "info" && (
                          <ClipboardButton
                            label="Kopiuj dla agenta AI"
                            text={() => [
                              "Zdarzenie administracyjne zdalnego serwera Polish Academic MCP (cloud/, Cloudflare Worker).",
                              "trace_id w detail to Cloudflare Ray ID z Workers Logs. Znajdź przyczynę i popraw kod.",
                              "",
                              "```json",
                              JSON.stringify({ ...e, detail_json: undefined, detail: (() => {
                                try { return e.detail_json ? JSON.parse(e.detail_json) : null; } catch { return e.detail_json; }
                              })() }, null, 2),
                              "```",
                            ].join("\n")}
                          />
                        )}
                      </div>
                      <p className="mt-1 text-muted-foreground">{e.message}</p>
                      {e.detail_json && (
                        <details className="mt-1.5">
                          <summary className="cursor-pointer text-xs text-muted-foreground hover:text-accent-foreground">
                            Szczegóły błędu / zdarzenia (JSON)
                          </summary>
                          <pre className="mt-1 max-h-48 overflow-auto rounded-lg bg-background p-2 font-mono text-[11px] text-muted-foreground">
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
        </TabsContent>
      </Tabs>
    </div>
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
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold text-foreground">
            {user.display_name || user.email || "Użytkownik"}
            {user.is_admin ? (
              <span className="ml-2 rounded-md bg-secondary px-1.5 py-0.5 text-xs text-primary">
                admin
              </span>
            ) : null}
          </p>
          <p className="mt-0.5 font-mono text-xs text-muted-foreground">{user.id}</p>
          <p className="text-xs text-muted-foreground">
            {user.email || "brak email"}
            {user.orcid_id ? ` · ORCID ${user.orcid_id}` : ""}
          </p>
        </div>
        <div className="text-right text-xs text-muted-foreground">
          <div>
            MCP: {user.quotas.mcp.used}/{user.quotas.mcp.limit}
          </div>
        </div>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <label className="text-xs font-medium text-muted-foreground">
          Limit MCP / mies.
          <input
            className="mt-1 w-full rounded-lg border border-border px-2 py-1.5 text-sm"
            value={mcp}
            onChange={(e) => setMcp(e.target.value)}
          />
        </label>
        <label className="text-xs font-medium text-muted-foreground">
          Notatka
          <input
            className="mt-1 w-full rounded-lg border border-border px-2 py-1.5 text-sm"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={saving}
          onClick={async () => {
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
          variant="outline"
          disabled={saving}
          onClick={async () => {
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
          <div key={label} className="rounded-lg border border-border px-3 py-2">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="mt-1 font-semibold text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
      {summary.tools.length > 0 && (
        <div className="overflow-x-auto">
          <h3 className="mb-2 font-medium text-foreground">Narzędzia</h3>
          <table className="w-full text-sm">
            <thead><tr className="text-left"><th scope="col">Narzędzie</th><th scope="col">Wywołania</th>
              <th scope="col">Błędy</th><th scope="col">Średni czas</th></tr></thead>
            <tbody>{summary.tools.map(tool => (
              <tr key={tool.name} className="border-t border-border">
                <td className="py-2"><code>{tool.name}</code></td>
                <td>{number.format(tool.calls)}</td><td>{number.format(tool.errors)}</td>
                <td>{latency(tool.meanMs)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {summary.sources.length > 0 && (
        <div className="overflow-x-auto">
          <h3 className="mb-2 font-medium text-foreground">Źródła w ruchu użytkowników</h3>
          <table className="w-full text-sm">
            <thead><tr className="text-left"><th scope="col">Źródło</th><th scope="col">Zapytania</th>
              <th scope="col">Błędy lub brak odpowiedzi</th></tr></thead>
            <tbody>{summary.sources.map(({ source, calls, errors }) => (
              <tr key={source} className="border-t border-border">
                <td className="py-2"><code>{source}</code></td>
                <td>{number.format(calls)}</td>
                <td className={errors / calls >= 0.5 ? "text-destructive" : ""}>
                  {number.format(errors)} ({number.format((errors / calls) * 100)}%)
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <h3 className="font-medium text-foreground">Aplikacje klienckie</h3>
      {summary.clients.length > 0 ? (
        <table className="w-full text-sm">
          <thead><tr className="text-left"><th scope="col">Klient</th><th scope="col" className="text-right">Wywołania</th></tr></thead>
          <tbody>{summary.clients.map(({ clientType, calls }) => (
            <tr key={clientType} className="border-t border-border">
              <td className="py-2">{clientType === "unknown" ? "Nierozpoznany" : clientType}</td>
              <td className="text-right">{number.format(calls)}</td>
            </tr>
          ))}</tbody>
        </table>
      ) : <p className="text-sm text-muted-foreground">Brak wywołań w wybranym okresie.</p>}
      {summary.activity.length > 0 && <details>
        <summary className="cursor-pointer font-medium text-foreground">Wywołania w czasie (UTC)</summary>
        <table className="mt-2 w-full text-sm">
          <thead><tr className="text-left"><th scope="col">Okres</th><th scope="col">Wywołania</th>
            <th scope="col">Błędy</th></tr></thead>
          <tbody>{summary.activity.map(({ period, calls, errors }) => (
            <tr key={period} className="border-t border-border">
              <td className="py-2">{period.replace("T", " ")}{period.length === 13 ? ":00" : ""}</td>
              <td>{number.format(calls)}</td><td>{number.format(errors)}</td>
            </tr>
          ))}</tbody>
        </table>
      </details>}
    </>
  );
}

type ActivityRow = Awaited<ReturnType<typeof adminListActivity>>["logs"][number];

/** Raport do wklejenia agentowi AI: dość kontekstu, by odtworzyć wywołanie i znaleźć kod. */
function agentReport(rows: ActivityRow[]): string {
  const items = rows.map((row) => {
    let meta: unknown = row.meta_json;
    try {
      meta = row.meta_json ? JSON.parse(row.meta_json) : null;
    } catch {
      /* surowy tekst */
    }
    return { created_at_utc: row.created_at, status: row.status, summary: row.summary, trace_id: row.trace_id, duration_ms: row.duration_ms, path: row.path, meta };
  });
  return [
    "Błędy zdalnego serwera Polish Academic MCP (pamcp.pl, Cloudflare Worker z cloud/).",
    "trace_id to Cloudflare Ray ID: pełny stos i logi są w Workers Logs (wrangler tail albo panel Observability).",
    "Narzędzia routera: src/router.ts; adaptery źródeł: src/tools/<źródło>.ts; most MCP: cloud/src/tool-bridge.ts.",
    "Odtwórz wywołanie z meta.tool i meta.args (npm run dev) i popraw przyczynę.",
    "",
    "```json",
    JSON.stringify(items, null, 2),
    "```",
  ].join("\n");
}

function ClipboardButton({ label, text }: { label: string; text: () => string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={async () => {
        await navigator.clipboard.writeText(text());
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      <span aria-live="polite">{done ? "Skopiowano" : label}</span>
    </Button>
  );
}

const STATUS_LABEL = { ok: "działa", empty: "pusta odpowiedź", error: "błąd", unconfigured: "brak klucza" } as const;

function SourceHealthTable({ data }: { data: Awaited<ReturnType<typeof adminSourceHealth>> }) {
  if (data.sources.length === 0) {
    return <p className="text-sm text-muted-foreground">Brak wyników. Cron sprawdza źródła co 2 godziny; możesz też sprawdzić teraz.</p>;
  }
  const broken = data.sources.filter((s) => s.needs_repair);
  const warn = data.sources.filter((s) => !s.needs_repair && s.status !== "ok");
  const percent = new Intl.NumberFormat("pl-PL", { style: "percent", maximumFractionDigits: 0 });
  return (
    <>
      <p className="text-sm text-muted-foreground">
        Ostatnie sprawdzenie: {data.sources[0].run_at.replace("T", " ").slice(0, 16)} UTC ·{" "}
        <span className="text-destructive">{broken.length} do naprawy</span> · {warn.length} do obserwacji ·{" "}
        <span className="text-success">{data.sources.length - broken.length - warn.length} działa</span>.
        „Do naprawy” to co najmniej {data.repair_after} kolejne błędy.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left">
              <th scope="col">Źródło</th><th scope="col">Stan</th><th scope="col">Czas</th>
              <th scope="col">Dostępność 7 dni</th><th scope="col">Ostatnio działało</th><th scope="col">Błąd</th>
            </tr>
          </thead>
          <tbody>
            {data.sources.map((s) => (
              <tr key={s.source_id} className="border-t border-border align-top">
                <td className="py-2"><code>{s.source_id}</code><div className="text-xs text-muted-foreground">{s.tool}</div></td>
                <td className={s.needs_repair ? "text-destructive" : s.status === "ok" ? "text-success" : "text-warning"}>
                  {s.needs_repair ? `do naprawy (${s.failures}×)` : STATUS_LABEL[s.status]}
                </td>
                <td>{s.latency_ms ? `${s.latency_ms} ms` : "—"}</td>
                <td>{s.availability == null ? "—" : percent.format(s.availability)}</td>
                <td className="text-xs">{s.last_ok_at?.replace("T", " ").slice(0, 16) ?? "—"}</td>
                <td className="max-w-md text-xs text-muted-foreground">{s.error ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function CloudflareSummary({ cf }: { cf: CloudflareAnalytics }) {
  const number = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 1 });
  if (!cf.configured) return <p className="text-sm text-muted-foreground">{cf.note}</p>;
  const w = cf.workers;
  const ms = (v: number | null) => (v == null ? "—" : `${number.format(v)} ms`);
  return (
    <div className="space-y-4">
      <h3 className="font-medium text-foreground">Cloudflare: Worker, D1 i KV</h3>
      {cf.errors.map((e) => <p key={e} role="alert" className="text-sm text-destructive">{e}</p>)}
      {w && (
        <dl className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            ["Żądania", number.format(w.requests)],
            ["Błędy Workera", `${number.format(w.errors)} (${number.format(w.requests ? (w.errors / w.requests) * 100 : 0)}%)`],
            ["Podżądania", number.format(w.subrequests)],
            ["CPU p50", ms(w.cpuMsP50)],
            ["CPU p99", ms(w.cpuMsP99)],
            ["Pamięć p99", w.memoryMbP99 == null ? "—" : `${number.format(w.memoryMbP99)} MB`],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border border-border px-3 py-2">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="mt-1 font-semibold text-foreground">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {w && w.statuses.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Statusy wywołań: {w.statuses.map((s) => `${s.status} ${number.format(s.requests)}`).join(" · ")}
        </p>
      )}
      {w && w.series.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium text-foreground">Worker w czasie (UTC)</summary>
          <table className="mt-2 w-full text-sm">
            <thead><tr className="text-left"><th scope="col">Okres</th><th scope="col">Żądania</th><th scope="col">Błędy</th>
              <th scope="col">Podżądania</th><th scope="col">CPU p99</th></tr></thead>
            <tbody>{w.series.map((r) => (
              <tr key={r.period} className="border-t border-border">
                <td className="py-2">{r.period.replace("T", " ").replace(":00:00Z", ":00")}</td>
                <td>{number.format(r.requests)}</td><td>{number.format(r.errors)}</td>
                <td>{number.format(r.subrequests)}</td><td>{ms(r.cpuMsP99)}</td>
              </tr>
            ))}</tbody>
          </table>
        </details>
      )}
      {cf.d1 && cf.d1.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium text-foreground">D1 dziennie</summary>
          <table className="mt-2 w-full text-sm">
            <thead><tr className="text-left"><th scope="col">Dzień</th><th scope="col">Odczyty</th><th scope="col">Zapisy</th>
              <th scope="col">Wiersze odczytane</th><th scope="col">Wiersze zapisane</th><th scope="col">Batch p90</th></tr></thead>
            <tbody>{cf.d1.map((r) => (
              <tr key={r.date} className="border-t border-border">
                <td className="py-2">{r.date}</td><td>{number.format(r.readQueries)}</td><td>{number.format(r.writeQueries)}</td>
                <td>{number.format(r.rowsRead)}</td><td>{number.format(r.rowsWritten)}</td><td>{ms(r.batchMsP90)}</td>
              </tr>
            ))}</tbody>
          </table>
        </details>
      )}
      {cf.kv && cf.kv.length > 0 && (
        <table className="w-full text-sm">
          <thead><tr className="text-left"><th scope="col">KV: operacja</th><th scope="col">Żądania</th>
            <th scope="col">Opóźnienie p50</th><th scope="col">p99</th></tr></thead>
          <tbody>{cf.kv.map((r) => (
            <tr key={r.action} className="border-t border-border">
              <td className="py-2">{r.action}</td><td>{number.format(r.requests)}</td>
              <td>{ms(r.latencyMsP50)}</td><td>{ms(r.latencyMsP99)}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}

export function AdminIsland() {
  return (
    <ErrorBoundary>
      <AdminPage />
    </ErrorBoundary>
  );
}
