export function TermsPage() {
  return (
    <article className="mx-auto max-w-3xl rounded-xl border border-border bg-card p-6 md:p-8">
      <h1 className="text-3xl font-semibold text-primary">Regulamin usługi (Terms of Service)</h1>
      <p className="mt-2 text-sm text-muted-foreground">Polish Academic · obowiązuje od listopada 2026</p>

      <section className="mt-6 space-y-3 text-[15px] leading-relaxed text-muted-foreground">
        <h2 className="text-lg font-semibold text-foreground">1. Usługodawca i kontakt</h2>
        <p>
          Usługę świadczy <strong>Artur Sendyka</strong> (e-mail wsparcia:{" "}
          <a href="mailto:artur@sendyka.dev" className="link">
            artur@sendyka.dev
          </a>
          , serwis:{" "}
          <a href="https://pamcp.pl" className="link">
            https://pamcp.pl
          </a>
          , strona autora:{" "}
          <a href="https://sendyka.dev" className="link">
            https://sendyka.dev
          </a>
          , repozytorium open-source:{" "}
          <a
            href="https://github.com/asterixix/polish-academic-mcp"
            className="link"
            target="_blank"
            rel="noreferrer"
          >
            github.com/asterixix/polish-academic-mcp
          </a>
          ). Usługa jest niezależnym projektem i nie jest powiązana ani autoryzowana przez OpenAI,
          Anthropic ani Perplexity.
        </p>

        <h2 className="text-lg font-semibold text-foreground">2. Charakter usługi</h2>
        <p>
          Polish Academic daje dostęp tylko do odczytu (read-only) do publicznych polskich baz
          naukowych, prawnych, statystycznych, normalizacyjnych i kulturowych. Udostępnia też zdalny
          konektor MCP (OAuth 2.1) dla aplikacji takich jak Claude, ChatGPT i Perplexity. Usługa ma charakter informacyjno-badawczy i jest odpowiednia dla szerokiego
          grona odbiorców (w tym uczniów i studentów powyżej 13. roku życia). Odpowiedzi modeli AI
          mogą zawierać nieścisłości — zawsze weryfikuj cytowane źródła pierwotne.
        </p>

        <h2 className="text-lg font-semibold text-foreground">3. Limit konta</h2>
        <p>
          Konto z konektorem MCP (OAuth 2.1) może wykonać do 100 wywołań narzędzi w miesiącu. Licznik
          zeruje się ostatniego dnia miesiąca o 17:00 czasu polskiego.
        </p>
        <p>
          Korzystanie z usługi w ramach tego limitu jest bezpłatne. Konektor nie sprzedaje
          produktów cyfrowych, tokenów ani subskrypcji wewnątrz interfejsu czatu i nie inicjuje
          procesów płatniczych.
        </p>

        <h2 className="text-lg font-semibold text-foreground">4. Konta, bezpieczeństwo i dozwolony użytek</h2>
        <p>
          Rejestracja i logowanie są możliwe przez ORCID OAuth, e-mail z hasłem (PBKDF2-SHA256) lub
          klucz bezpieczeństwa passkey (WebAuthn). Podłączając zewnętrzny konektor (Claude, ChatGPT,
          Perplexity), użytkownik autoryzuje odczyt danych z publicznych rejestrów w ramach swojego
          przydziału. Zabrania się obchodzenia limitów zapytań, naruszania regulaminów baz
          źródłowych, przesyłania danych wrażliwych (PCI DSS, PHI, tajemnic uwierzytelniających) oraz
          działań niezgodnych z prawem.
        </p>

        <h2 className="text-lg font-semibold text-foreground">5. Odpowiedzialność</h2>
        <p>
          Usługa przekazuje dane bezpośrednio z publicznych interfejsów instytucji naukowych,
          rządowych i archiwalnych. Usługodawca nie odpowiada za chwilową niedostępność zewnętrznych
          rejestrów ani za decyzje prawne lub medyczne podejmowane na podstawie wyszukanych
          dokumentów.
        </p>

        <h2 className="text-lg font-semibold text-foreground">6. Prawo właściwe</h2>
        <p>
          Do regulaminu stosuje się prawo polskie oraz przepisy Unii Europejskiej (w tym RODO). Spory
          rozstrzygają właściwe sądy powszechne, z zachowaniem praw konsumentów.
        </p>
      </section>

      <p className="mt-8 text-sm">
        <a href="/privacy" className="link">
          Polityka prywatności (Privacy Policy)
        </a>
      </p>
    </article>
  );
}
