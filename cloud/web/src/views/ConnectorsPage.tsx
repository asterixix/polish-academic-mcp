import { CopyButton } from "@/components/CopyButton";
import { buttonVariants } from "@/components/ui/button";
import { ORIGIN } from "@/lib/site";

const origin = ORIGIN;

const connectors = [
  {
    name: "Claude (Anthropic Connectors Directory)",
    steps: [
      "W Claude.ai lub Claude Desktop otwórz Settings → Connectors → Add custom connector.",
      `Podaj adres HTTPS serwera MCP: ${origin}/mcp`,
      "Dokończ autoryzację OAuth 2.1 (Dynamic Client Registration + PKCE S256): zaloguj się przez ORCID, e-mail lub klucz dostępu (passkey).",
      "Wszystkie narzędzia mają przypisane tytuły (title) oraz adnotacje readOnlyHint: true, destructiveHint: false, openWorldHint: true.",
    ],
  },
  {
    name: "ChatGPT (OpenAI Directory / Connectors)",
    steps: [
      `W ustawieniach integracji MCP podaj adres serwera: ${origin}/mcp`,
      "W Custom GPT Actions możesz zamiast tego użyć specyfikacji OpenAPI 3.1 (/openapi.json) oraz endpointów /api/search i /api/fetch.",
      "Każde narzędzie ma jawne flagi bezpieczeństwa (readOnlyHint, destructiveHint, openWorldHint) oraz zminimalizowany schemat wejścia/wyjścia.",
    ],
  },
  {
    name: "Perplexity (Connectors & Plugins)",
    steps: [
      `Dodaj Remote MCP Connector z adresem ${origin}/mcp`,
      "Autoryzacja przebiega automatycznie: OAuth 2.1 + PKCE S256 (RFC 8414 / RFC 9728).",
      "Discovery: /.well-known/oauth-authorization-server oraz /.well-known/oauth-protected-resource.",
    ],
  },
];

const examplePrompts = [
  "Wyszukaj w polskich bazach naukowych (Biblioteka Nauki, RUJ, AGH) publikacje o zastosowaniu sztucznej inteligencji w diagnostyce medycznej po 2023 roku.",
  "Znajdź w bazie ISAP obowiązujące ustawy o odnawialnych źródłach energii oraz sprawdź powiązane wyroki sądowe w SAOS.",
  "Pobierz z Banku Danych Lokalnych GUS (BDL) dane o przeciętnym wynagrodzeniu i bezrobociu w województwach.",
  "Przeszukaj Szukaj w Archiwach, AGAD i Straty.pl pod kątem materiałów archiwalnych dotyczących Warszawy z lat 1939-1945.",
  "Wyszukaj w Wolnych Lekturach utwory Bolesława Prusa i pobierz pełny tekst wybranego dokumentu.",
];

export function ConnectorsPage() {
  return (
    <div className="space-y-10">
      <div className="max-w-3xl">
        <h1 className="page-title">
          Konektor Polish Academic (Claude, ChatGPT, Perplexity)
        </h1>
        <p className="lead mt-4">
          Zdalny serwer MCP ma 3 narzędzia: <code>list_sources</code>, <code>search</code> i{" "}
          <code>get_record</code>. Przez nie Twój asystent AI przeszukuje polskie bazy naukowe,
          medyczne, prawne, statystyczne, normalizacyjne i kulturowe. Aktualną liczbę baz i operacji
          znajdziesz w dokumentacji. Wszystkie operacje tylko odczytują dane (
          <code>readOnlyHint: true</code>, <code>destructiveHint: false</code>,{" "}
          <code>idempotentHint: true</code>, <code>openWorldHint: true</code>).
        </p>
        <div className="mt-4 rounded-xl border border-border bg-card p-4 font-mono text-sm text-primary">
          {origin}/mcp
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <CopyButton text={`${origin}/mcp`} label="Kopiuj adres MCP" />
          <a href="/login" className={buttonVariants({ size: "sm" })}>Zaloguj się</a>
          <a href="/docs" className={buttonVariants({ variant: "outline", size: "sm" })}>Dokumentacja MCP</a>
        </div>
      </div>

      <section className="rounded-xl border bg-secondary p-6">
        <h2 className="text-xl font-semibold tracking-tight">
          Dokumentacja serwera MCP
        </h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">
          Dokumentacja opisuje serwer w chmurze i lokalny (stdio), konfigurację Claude, ChatGPT,
          Perplexity i innych aplikacji AI (z poleceniami dla Windows, macOS i Linuksa), schematy 3
          narzędzi routera, katalog baz z operacjami i parametrami, zmienne środowiskowe, endpointy
          OAuth i diagnostykę problemów.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <a href="/docs" className={buttonVariants()}>Otwórz dokumentację</a>
          <a href="/docs#katalog" className={buttonVariants({ variant: "outline" })}>Katalog baz</a>
          <a href="/docs#operacje" className={buttonVariants({ variant: "outline" })}>Schematy operacji</a>
          <a href="/docs#klienci" className={buttonVariants({ variant: "outline" })}>Konfiguracja aplikacji AI</a>
        </div>
      </section>

      <div className="grid gap-4 md:grid-cols-3">
        {connectors.map((c) => (
          <article
            key={c.name}
            className="rounded-xl border border-border bg-card p-5"
          >
            <h2 className="font-semibold text-primary">{c.name}</h2>
            <ol className="mt-3 list-decimal space-y-2 pl-4 text-sm leading-relaxed text-muted-foreground">
              {c.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </article>
        ))}
      </div>

      <section className="rounded-xl border border-border bg-card p-6">
        <h2 className="text-xl font-semibold tracking-tight">
          Przykładowe zapytania startowe (Example Prompts)
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Skopiuj prompt i sprawdź konektor w Claude, ChatGPT lub Perplexity:
        </p>
        <ul className="mt-4 space-y-2 text-sm text-foreground">
          {examplePrompts.map((prompt) => (
            <li
              key={prompt}
              className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5"
            >
              <span className="max-w-3xl">„{prompt}”</span>
              <CopyButton text={prompt} label="Kopiuj prompt" />
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-xl border border-border bg-card p-6">
        <h2 className="text-xl font-semibold tracking-tight">
          Specyfikacja narzędzi MCP i docelowych API (Target API Docs)
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Serwer ma 3 narzędzia. Każde tylko odczytuje dane i ma komplet adnotacji MCP:
        </p>
        <div className="mt-4 space-y-3 text-sm text-muted-foreground">
          <div className="rounded-xl border border-border p-4">
            <strong className="text-foreground">
              1. <code>list_sources</code>: Katalog źródeł i operacji
            </strong>
            <p className="mt-1">
              Zwraca listę wszystkich baz w 5 kategoriach (<code>nauka</code>, <code>dane</code>,{" "}
              <code>prawo</code>, <code>normy</code>, <code>kultura</code>) oraz pełne schematy
              parametrów wszystkich operacji natywnych (<code>include_operations=true</code>). Adnotacje:{" "}
              <code>readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true</code>.
            </p>
          </div>
          <div className="rounded-xl border border-border p-4">
            <strong className="text-foreground">
              2. <code>search</code>: Wyszukiwanie w polskich bazach
            </strong>
            <p className="mt-1">
              Przeszukuje równolegle całą kategorię (<code>category</code>) lub wskazane bazy (
              <code>sources</code>). Może też wywołać konkretną operację natywną (
              <code>operation</code> + <code>filters</code>). Adnotacje:{" "}
              <code>readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true</code>.
            </p>
          </div>
          <div className="rounded-xl border border-border p-4">
            <strong className="text-foreground">
              3. <code>get_record</code>: Pobranie rekordu i pełnego tekstu
            </strong>
            <p className="mt-1">
              Pobiera metadane i odczytuje treść dokumentu (PDF z warstwą tekstową, XLSX,
              CSV, TSV, XML/OAI-PMH, HTML, JSON) po identyfikatorze <code>źródło:id</code> (np.{" "}
              <code>isap:DU/2023/123</code>, <code>ruj:207985</code>, <code>saos:12345</code>) lub
              adresie <code>url</code>. Adnotacje:{" "}
              <code>readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true</code>.
            </p>
          </div>
        </div>
        <h3 className="mt-5 font-semibold text-primary">
          Dokumentacja wybranych docelowych API źródłowych (Target API Documentation)
        </h3>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>
            ISAP / Sejm ELI API:{" "}
            <a className="link" href="https://api.sejm.gov.pl/eli/openapi/ui" target="_blank" rel="noreferrer">
              https://api.sejm.gov.pl/eli/openapi/ui
            </a>
          </li>
          <li>
            SAOS (System Analizy Orzeczeń Sądowych API):{" "}
            <a className="link" href="https://www.saos.org.pl/help/index.php/dokumentacja-api" target="_blank" rel="noreferrer">
              https://www.saos.org.pl/help/index.php/dokumentacja-api
            </a>
          </li>
          <li>
            GUS Bank Danych Lokalnych (BDL API):{" "}
            <a className="link" href="https://bdl.stat.gov.pl/api/v1/" target="_blank" rel="noreferrer">
              https://bdl.stat.gov.pl/api/v1/
            </a>
          </li>
          <li>
            Otwarte Dane (Dane.gov.pl API):{" "}
            <a className="link" href="https://api.dane.gov.pl/doc" target="_blank" rel="noreferrer">
              https://api.dane.gov.pl/doc
            </a>
          </li>
          <li>
            RAD-on / POL-on OpenData API:{" "}
            <a className="link" href="https://radon.nauka.gov.pl/opendata/" target="_blank" rel="noreferrer">
              https://radon.nauka.gov.pl/opendata/
            </a>
          </li>
          <li>
            Wolne Lektury REST API:{" "}
            <a className="link" href="https://wolnelektury.pl/api/" target="_blank" rel="noreferrer">
              https://wolnelektury.pl/api/
            </a>
          </li>
        </ul>
      </section>

      <section className="rounded-xl border border-border bg-card p-6">
        <h2 className="text-xl font-semibold tracking-tight">
          Metadane techniczne i weryfikacyjne (Directory Review)
        </h2>
        <div className="mt-3 grid gap-3 text-sm text-muted-foreground sm:grid-cols-2">
          <div>
            <strong className="text-foreground">Nazwa w katalogu:</strong> Polish Academic
          </div>
          <div>
            <strong className="text-foreground">Slug:</strong> <code>polish-academic</code>
          </div>
          <div>
            <strong className="text-foreground">Uwierzytelnianie:</strong> OAuth 2.1 (PKCE S256 + DCR)
          </div>
          <div>
            <strong className="text-foreground">Adnotacje narzędzi:</strong>{" "}
            <code>readOnlyHint: true</code>, <code>destructiveHint: false</code>,{" "}
            <code>openWorldHint: true</code>
          </div>
          <div>
            <strong className="text-foreground">Polityka prywatności:</strong>{" "}
            <a href="/privacy" className="link">
              {origin}/privacy
            </a>
          </div>
          <div>
            <strong className="text-foreground">Regulamin usługi:</strong>{" "}
            <a href="/terms" className="link">
              {origin}/terms
            </a>
          </div>
          <div>
            <strong className="text-foreground">Dokumentacja MCP:</strong>{" "}
            <a href="/docs" className="link">
              {origin}/docs
            </a>
          </div>
          <div>
            <strong className="text-foreground">Metadane JSON:</strong>{" "}
            <a href="/api/directory-metadata" className="link">
              {origin}/api/directory-metadata
            </a>
          </div>
          <div>
            <strong className="text-foreground">Strona główna usługi:</strong>{" "}
            <a href="https://pamcp.pl" className="link">
              https://pamcp.pl
            </a>
          </div>
          <div>
            <strong className="text-foreground">Kod źródłowy (GitHub):</strong>{" "}
            <a
              href="https://github.com/asterixix/polish-academic-mcp"
              className="link"
              target="_blank"
              rel="noreferrer"
            >
              github.com/asterixix/polish-academic-mcp
            </a>
          </div>
          <div>
            <strong className="text-foreground">Wsparcie i kontakt:</strong>{" "}
            <a className="link" href="mailto:artur@sendyka.dev">
              artur@sendyka.dev
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}
