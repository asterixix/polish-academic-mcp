import changelog from "@/generated/changelog.json";

type Commit = {
  sha: string;
  sha_full?: string;
  date: string;
  message: string;
  url: string;
};

const data = changelog as {
  generated_at: string;
  repository: string;
  package_version: string;
  cloud_version: string;
  latest_commit: Commit | null;
  github: { pushed_at?: string; updated_at?: string; description?: string } | null;
  commits: Commit[];
};

function formatDate(iso: string | undefined) {
  if (!iso) return "-";
  try {
    return new Intl.DateTimeFormat("pl-PL", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function ChangelogPage() {
  return (
    <article className="mx-auto max-w-3xl">
      <h1 className="page-title">
        Changelog i aktualizacje
      </h1>
      <p className="mt-3 max-w-[60ch] text-[15px] leading-relaxed text-muted-foreground">
        Lista powstaje przy każdym wdrożeniu strony na podstawie historii commitów na GitHubie. Nowe
        zmiany pojawią się tu po kolejnym wdrożeniu.
      </p>

      <div className="mt-6 grid gap-3 rounded-xl border border-border bg-card p-5 sm:grid-cols-2">
        <div>
          <p className="text-xs font-semibold text-muted-foreground">Wersja npm</p>
          <p className="mt-1 font-mono text-sm text-foreground">v{data.package_version}</p>
        </div>
        <div>
          <p className="text-xs font-semibold text-muted-foreground">Wersja chmury</p>
          <p className="mt-1 font-mono text-sm text-foreground">v{data.cloud_version}</p>
        </div>
        <div>
          <p className="text-xs font-semibold text-muted-foreground">Ostatni commit</p>
          <p className="mt-1 font-mono text-sm text-foreground">
            {data.latest_commit?.sha ?? "-"} · {formatDate(data.latest_commit?.date)}
          </p>
        </div>
        <div>
          <p className="text-xs font-semibold text-muted-foreground">Wygenerowano</p>
          <p className="mt-1 font-mono text-sm text-foreground">{formatDate(data.generated_at)}</p>
        </div>
      </div>

      {data.github?.description && (
        <p className="mt-4 text-sm text-muted-foreground">{data.github.description}</p>
      )}

      {data.github?.pushed_at && (
        <p className="mt-2 text-xs text-muted-foreground">Ostatni push: {formatDate(data.github.pushed_at)}</p>
      )}

      <div className="mt-4 flex flex-wrap gap-3 text-sm">
        <a
          href={data.repository}
          target="_blank"
          rel="noreferrer"
          className="link"
        >
          github.com/asterixix/polish-academic-mcp
        </a>
      </div>

      <ol className="mt-8 divide-y divide-border rounded-xl border border-border bg-card">
        {data.commits.map((c) => (
          <li key={c.sha_full || c.sha} className="px-4 py-3.5">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <a
                href={c.url}
                target="_blank"
                rel="noreferrer"
                className="link font-mono text-xs"
              >
                {c.sha}
              </a>
              <span className="text-xs text-muted-foreground">{formatDate(c.date)}</span>
            </div>
            <p className="mt-1 text-sm leading-relaxed text-foreground">{c.message}</p>
          </li>
        ))}
      </ol>
    </article>
  );
}
