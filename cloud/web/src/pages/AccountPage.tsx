import { Button, buttonClass } from "@/components/ui/Button";
import {
  deleteAccount,
  fetchMe,
  fetchQuota,
  logout,
  type PublicUser,
  type QuotaResponse,
} from "@/lib/api";
import { CopyButton } from "@/components/CopyButton";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

function Meter({ used, limit, label }: { used: number; limit: number; label: string }) {
  const pct = Math.min(100, Math.round((used / Math.max(1, limit)) * 100));
  return (
    <div>
      <div className="mb-2 flex justify-between text-sm">
        <span className="font-medium text-fg-primary">{label}</span>
        <span className="text-fg-secondary">
          {used} / {limit}
        </span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-brand-100"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={used}
      >
        <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function QuotaWarning({ used, limit, reset }: { used: number; limit: number; reset: string }) {
  if (used < limit * 0.8) return null;
  const full = used >= limit;
  return (
    <p role="status" className={`mt-2 text-sm ${full ? "text-red-800" : "text-brand-800"}`}>
      {full
        ? `Wykorzystano cały limit (${limit}). Odnowienie: ${reset}.`
        : `Wykorzystano ${used} z ${limit}. Odnowienie: ${reset}.`}
    </p>
  );
}

export function AccountPage() {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [quota, setQuota] = useState<QuotaResponse | null>(null);
  const [error, setError] = useState("");
  const navigate = useNavigate();

  useEffect(() => {
    void (async () => {
      const me = await fetchMe();
      setUser(me);
      setQuota(await fetchQuota());
    })();
  }, []);

  if (!user) {
    return (
      <div className="rounded-2xl border border-border-primary bg-bg-secondary p-8 text-center shadow-soft">
        <h1 className="font-display text-2xl font-semibold text-brand-700">Konto</h1>
        <p className="mt-2 text-fg-secondary">
          Zaloguj się, żeby zobaczyć limit MCP i zarządzać kontem.
        </p>
        <div className="mt-5">
          <Link to="/login" className={buttonClass()}>Przejdź do logowania</Link>
        </div>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="mx-auto max-w-2xl space-y-6"
    >
      <div className="rounded-2xl border border-border-primary bg-bg-secondary p-6 shadow-soft">
        <h1 className="font-display text-2xl font-semibold text-brand-700">
          Cześć, {user.display_name || user.email || "badaczu"}
        </h1>
        <p className="mt-2 text-sm text-fg-secondary">
          {user.email && <>E-mail: {user.email}</>}
          {user.email && user.orcid_id && " · "}
          {user.orcid_id && <>ORCID: {user.orcid_id}</>}
        </p>
        <p className="mt-2 text-sm text-fg-secondary">
          UID:{" "}
          <code className="rounded-md bg-brand-50 px-1.5 py-0.5 font-mono text-xs text-brand-800">
            {user.id}
          </code>
        </p>
        <div className="mt-2">
          <CopyButton text={user.id} label="Kopiuj UID" />
        </div>
        {user.is_admin && (
          <p className="mt-3">
            <Link to="/admin" className="text-sm font-semibold text-brand-700 hover:underline">
              Panel administratora →
            </Link>
          </p>
        )}

        <div className="mt-6 space-y-5">
          {quota?.mcp && (
            <div>
              <Meter used={quota.mcp.used} limit={quota.mcp.limit} label="Wywołania narzędzi MCP w tym miesiącu" />
              {quota.resets.mcp && (
                <QuotaWarning
                  used={quota.mcp.used}
                  limit={quota.mcp.limit}
                  reset={quota.resets.mcp}
                />
              )}
            </div>
          )}
        </div>

        {quota?.resets.mcp && (
          <p className="mt-5 text-sm leading-relaxed text-fg-tertiary">
            Limit odnowi się {quota.resets.mcp}.
          </p>
        )}
      </div>

      <div className="rounded-2xl border border-dashed border-brand-200 bg-brand-25/60 p-6">
        <h2 className="font-display text-lg font-semibold text-brand-700">Pakiety dostępu</h2>
        <p className="mt-2 text-sm leading-relaxed text-fg-secondary">
          Planujemy płatne pakiety z wyższym limitem MCP dla laboratoriów, bibliotek i zespołów
          badawczych. Na razie serwis niczego nie sprzedaje.
        </p>
      </div>

      <div className="rounded-2xl border border-border-primary bg-bg-secondary p-6 shadow-soft">
        <div className="flex flex-wrap gap-2">
          <Link to="/connectors" className={buttonClass()}>Jak podłączyć konektor</Link>
          <Button
            variant="secondary"
            onPress={async () => {
              await logout();
              navigate("/");
              location.reload();
            }}
          >
            Wyloguj
          </Button>
        </div>

        {error && <p className="mt-3 text-sm text-red-700">{error}</p>}

        <div className="mt-8 border-t border-border-primary pt-6">
          <h2 className="text-sm font-semibold text-red-800">Strefa niebezpieczna</h2>
          <p className="mt-1 text-sm text-fg-secondary">
            Usunięcie konta kasuje dane konta i tokeny OAuth. Operacja jest nieodwracalna.
          </p>
          <div className="mt-3">
            <Button
              variant="secondary"
              onPress={async () => {
                const ok = window.confirm(
                  "Na pewno usunąć konto? Tej operacji nie da się cofnąć.",
                );
                if (!ok) return;
                try {
                  await deleteAccount();
                  navigate("/");
                  location.reload();
                } catch (err) {
                  setError(err instanceof Error ? err.message : String(err));
                }
              }}
            >
              Usuń konto
            </Button>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
