import { buttonClass } from "@/components/ui/Button";
import { Link } from "react-router-dom";

const origin = typeof window !== "undefined" ? window.location.origin : "https://pamcp.pl";

const ways = [
  {
    title: "Zdalnie (OAuth)",
    text: "Dodaj adres serwera jako konektor w Claude, ChatGPT lub Perplexity i zaloguj się przez ORCID, e-mail albo passkey.",
    code: `${origin}/mcp`,
  },
  {
    title: "Lokalnie (stdio)",
    text: "Uruchom serwer na swoim komputerze, bez konta i bez limitu chmury. Kreator sam skonfiguruje aplikację AI.",
    code: "npx -y polish-academic-mcp setup",
  },
];

export function HomePage() {
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <section>
        <h1 className="font-display text-3xl font-semibold text-brand-700 md:text-4xl">
          Polskie bazy naukowe w Twoim asystencie AI
        </h1>
        <p className="mt-3 text-base leading-relaxed text-fg-secondary">
          Polish Academic MCP to otwarty serwer Model Context Protocol. Twój asystent AI może przez
          niego przeszukiwać polskie bazy naukowe, prawne, statystyczne, normalizacyjne i
          archiwalne. Serwer tylko odczytuje dane i niczego w bazach nie zmienia.
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Link to="/connectors" className={buttonClass()}>Podłącz konektor</Link>
          <Link to="/docs" className={buttonClass("secondary")}>Dokumentacja i katalog źródeł</Link>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        {ways.map((w) => (
          <div
            key={w.title}
            className="rounded-2xl border border-border-primary bg-bg-secondary p-5 shadow-soft"
          >
            <h2 className="font-display text-lg font-semibold text-brand-700">{w.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-fg-secondary">{w.text}</p>
            <code className="mt-3 block overflow-x-auto rounded-xl bg-brand-25 px-3 py-2 font-mono text-sm text-brand-800">
              {w.code}
            </code>
          </div>
        ))}
      </section>

      <p className="text-sm text-fg-secondary">
        Kod źródłowy i zgłoszenia:{" "}
        <a
          href="https://github.com/asterixix/polish-academic-mcp"
          className="font-medium text-brand-700 underline-offset-2 hover:underline"
          target="_blank"
          rel="noreferrer"
        >
          github.com/asterixix/polish-academic-mcp
        </a>
      </p>
    </div>
  );
}
