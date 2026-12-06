import { ErrorBoundary } from "@/components/ErrorBoundary";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  deleteAccount,
  fetchMe,
  fetchQuota,
  logout,
  type PublicUser,
  type QuotaResponse,
} from "@/lib/api";
import { CopyButton } from "@/components/CopyButton";
import { useEffect, useState } from "react";

function Meter({ used, limit, label }: { used: number; limit: number; label: string }) {
  const pct = Math.min(100, Math.round((used / Math.max(1, limit)) * 100));
  return (
    <div>
      <div className="mb-2 flex justify-between text-sm">
        <span className="font-medium text-foreground">{label}</span>
        <span className="text-muted-foreground">
          {used} / {limit}
        </span>
      </div>
      <Progress value={pct} aria-label={`${label}: ${used} z ${limit}`} className="h-2" />
    </div>
  );
}

function QuotaWarning({ used, limit, reset }: { used: number; limit: number; reset: string }) {
  if (used < limit * 0.8) return null;
  const full = used >= limit;
  return (
    <p role="status" className={`mt-2 text-sm ${full ? "text-destructive" : "text-primary"}`}>
      {full
        ? `Wykorzystano cały limit (${limit}). Odnowienie: ${reset}.`
        : `Wykorzystano ${used} z ${limit}. Odnowienie: ${reset}.`}
    </p>
  );
}

function AccountPage() {
  // undefined while loading, so signed-in users never see the signed-out card first.
  const [user, setUser] = useState<PublicUser | null | undefined>(undefined);
  const [quota, setQuota] = useState<QuotaResponse | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        setUser(await fetchMe());
        setQuota(await fetchQuota());
      } catch {
        setUser((current) => current ?? null);
        setError("Nie udało się pobrać danych konta. Odśwież stronę.");
      }
    })();
  }, []);

  if (user === undefined) {
    return (
      <>
        <h1 className="text-2xl font-semibold tracking-tight">Konto</h1>
        <p role="status" className="mt-2 text-muted-foreground">Wczytywanie konta…</p>
      </>
    );
  }

  if (!user) {
    return (
      <div className="rounded-xl border border-border bg-card p-8 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">Konto</h1>
        <p className="mt-2 text-muted-foreground">
          Zaloguj się, żeby zobaczyć limit MCP i zarządzać kontem.
        </p>
        <div className="mt-5">
          <a href="/login" className={buttonVariants()}>Przejdź do logowania</a>
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
        <div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="rounded-xl border border-border bg-card p-6">
        <h1 className="text-2xl font-semibold tracking-tight">
          Cześć, {user.display_name || user.email || "badaczu"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {user.email && <>E-mail: {user.email}</>}
          {user.email && user.orcid_id && " · "}
          {user.orcid_id && <>ORCID: {user.orcid_id}</>}
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          UID:{" "}
          <code className="rounded-md bg-secondary px-1.5 py-0.5 font-mono text-xs text-primary">
            {user.id}
          </code>
        </p>
        <div className="mt-2">
          <CopyButton text={user.id} label="Kopiuj UID" />
        </div>
        {user.is_admin && (
          <p className="mt-3">
            <a href="/admin" className="link text-sm">
              Panel administratora
            </a>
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
          <p className="mt-5 text-sm leading-relaxed text-muted-foreground">
            Limit odnowi się {quota.resets.mcp}.
          </p>
        )}
      </div>

      <div className="rounded-xl border border-dashed border-border bg-secondary p-6">
        <h2 className="text-lg font-semibold">Pakiety dostępu</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Planujemy płatne pakiety z wyższym limitem MCP dla laboratoriów, bibliotek i zespołów
          badawczych. Na razie serwis niczego nie sprzedaje.
        </p>
      </div>

      <div className="rounded-xl border border-border bg-card p-6">
        <div className="flex flex-wrap gap-2">
          <a href="/connectors" className={buttonVariants()}>Jak podłączyć konektor</a>
          <Button
            variant="outline"
            onClick={async () => {
              await logout();
              location.assign("/");
            }}
          >
            Wyloguj
          </Button>
        </div>

        {error && <p className="mt-3 text-sm text-destructive">{error}</p>}

        <div className="mt-8 border-t border-border pt-6">
          <h2 className="text-sm font-semibold text-destructive">Strefa niebezpieczna</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Usunięcie konta kasuje dane konta i tokeny OAuth. Operacja jest nieodwracalna.
          </p>
          <div className="mt-3">
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="destructive">Usuń konto</Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Na pewno usunąć konto?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Usunięcie kasuje dane konta i tokeny OAuth. Tej operacji nie da się cofnąć.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Anuluj</AlertDialogCancel>
                  <AlertDialogAction
                    variant="destructive"
                    onClick={async () => {
                      try {
                        await deleteAccount();
                        location.assign("/");
                      } catch (err) {
                        setError(err instanceof Error ? err.message : String(err));
                      }
                    }}
                  >
                    Usuń konto
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AccountIsland() {
  return (
    <ErrorBoundary>
      <AccountPage />
    </ErrorBoundary>
  );
}
