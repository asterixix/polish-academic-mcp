export function PrivacyPage() {
  return (
    <article className="prose-legal mx-auto max-w-3xl rounded-xl border border-border bg-card p-6 md:p-8">
      <h1 className="text-3xl font-semibold text-primary">
        Polityka prywatności (Privacy Policy)
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Stan na grudzień 2026 · RODO / GDPR
      </p>

      <section className="mt-6 space-y-3 text-[15px] leading-relaxed text-muted-foreground">
        <h2 className="text-lg font-semibold text-foreground">1. Administrator i kontakt (Contact Information)</h2>
        <p>
          Administratorem danych osobowych jest <strong>Artur Sendyka</strong>, e-mail kontaktowy i
          wsparcia:{" "}
          <a href="mailto:artur@sendyka.dev" className="link">
            artur@sendyka.dev
          </a>
          , serwis chmurowy:{" "}
          <a href="https://pamcp.pl" className="link">
            pamcp.pl
          </a>
          , strona autora:{" "}
          <a href="https://sendyka.dev" className="link">
            sendyka.dev
          </a>
          , kod źródłowy:{" "}
          <a
            href="https://github.com/asterixix/polish-academic-mcp"
            className="link"
            target="_blank"
            rel="noreferrer"
          >
            github.com/asterixix/polish-academic-mcp
          </a>
          .
        </p>

        <h2 className="text-lg font-semibold text-foreground">
          2. Praktyki zbierania danych i minimalizacja (Data Collection Practices)
        </h2>
        <p>
          Zbieramy tylko dane niezbędne do działania usługi (Privacy by Design). Narzędzia MCP
          przyjmują wyłącznie parametry zapytania (np. frazę wyszukiwania, identyfikator rekordu,
          sygnaturę aktu prawnego). Serwer <strong>nie</strong>{" "}
          pobiera pełnej historii konwersacji z klienta AI, nie śledzi dokładnej lokalizacji GPS i
          nie zbiera danych szczególnych kategorii (PHI, danych kart płatniczych PCI DSS, numerów
          PESEL/SSN ani haseł zewnętrznych).
        </p>
        <p>Dla konta w chmurze i autoryzacji OAuth 2.1 przetwarzamy wyłącznie:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>adres e-mail oraz skrót hasła PBKDF2-SHA256 (przy rejestracji e-mail),</li>
          <li>identyfikator ORCID iD oraz wyświetlaną nazwę badacza (przy logowaniu ORCID OAuth),</li>
          <li>klucz publiczny WebAuthn / passkey, identyfikator klucza i licznik podpisów,</li>
          <li>kryptograficzne skróty SHA-256 tokenów dostępowych i odświeżających OAuth 2.1,</li>
          <li>miesięczny licznik wywołań narzędzi MCP.</li>
        </ul>
        <p>
          Lokalny serwer uruchamiany przez <code>npx polish-academic-mcp</code> działa na urządzeniu
          użytkownika i nie wysyła autorowi pakietu żadnych danych.
        </p>

        <h2 className="text-lg font-semibold text-foreground">
          3. Wykorzystanie i przechowywanie danych (Usage and Storage)
        </h2>
        <p>
          Dane służą wyłącznie do uwierzytelnienia użytkownika (OAuth 2.1 z PKCE S256),
          obsługi wywołań narzędzi MCP w trybie tylko do odczytu (read-only), egzekwowania limitów
          zasobów, diagnozowania jakości odpowiedzi i ochrony przed nadużyciami (art. 6 ust. 1 lit. b
          oraz f RODO). Nie prowadzimy profilowania behawioralnego, reklamowego ani śledzenia
          międzywitrynowego. Dane kont i skróty tokenów są przechowywane w bazie Cloudflare D1
          (SQLite). Bazy źródłowe odpytuje serwer w Polsce (Mikr.us) albo Worker
          Cloudflare, gdy ten serwer jest niedostępny lub baza go nie wpuszcza. Serwer w Polsce dostaje
          nazwę narzędzia i parametry zapytania, bez danych konta, i nie zapisuje ich na dysku ani w
          logach. Odpowiedzi baz źródłowych trzymamy tymczasowo (od 5 minut do 24 godzin) w pamięci
          serwera w Polsce, w pamięci Workera i w Cloudflare Cache API w centrum danych, które
          obsłużyło zapytanie, a wybrane
          katalogi pobierane bez parametrów także w Cloudflare KV. Nazwa wpisu w Cache API to skrót
          SHA-256 klucza i nie zawiera treści zapytania.
        </p>
        <p>
          <strong>Logi aktywności (diagnostyka).</strong> Aby poprawiać jakość wyszukiwania, zapisujemy
          skrócone zdarzenia wywołań MCP obejmujące status, identyfikator śladu, nazwy narzędzi i metadane techniczne. Przy udanym wywołaniu log zawiera nazwę narzędzia bez parametrów zapytania. Gdy wywołanie kończy się błędem, pustym albo częściowym wynikiem, zapisujemy też jego argumenty i treść błędu (najwyżej 1000 i 1500 znaków, z usuniętymi adresami e-mail i długimi tokenami), żeby naprawić usterkę bez kontaktu z użytkownikiem. Zdarzenia mogą być powiązane z ID użytkownika. Nie
          zapisujemy adresu IP.
        </p>
        <p>
          W systemie mcpspan zapisujemy statystyki wywołań narzędzi: rodzinę i wersję aplikacji
          klienckiej, pseudonim sesji, nazwę znanego narzędzia, status, czas, rozmiar odpowiedzi oraz
          identyfikatory baz, których dotyczyło wywołanie, bez treści zapytania.
          Zdarzenia zapisujemy w Cloudflare D1 i usuwamy po 30 dniach podczas codziennego czyszczenia.
          Statystyki są dostępne dla administratorów.
        </p>

        <h2 className="text-lg font-semibold text-foreground">
          4. Udostępnianie podmiotom trzecim (Third-Party Sharing)
        </h2>
        <p>
          Nie sprzedajemy ani nie udostępniamy danych osobowych podmiotom reklamowym. W zakresie
          niezbędnym do działania usługi korzystamy z następujących kategorii odbiorców:
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>Cloudflare, Inc.</strong> — infrastruktura chmurowa (Workers, D1, KV),
          </li>
          <li>
            <strong>UW-TEAM.org Jakub Mrugalski (Mikr.us)</strong> — serwer w Polsce, który odpytuje
            bazy źródłowe,
          </li>
          <li>
            <strong>Publiczne bazy źródłowe</strong> (lista w{" "}
            <a href="/docs#katalog" className="link">katalogu baz</a>
            ) — zapytania wyszukiwawcze (bez danych konta użytkownika) trafiają bezpośrednio do publicznych API (m.in. Biblioteka
            Nauki, GUS BDL, Sejm ELI / ISAP, SAOS, Wolne Lektury, Narodowe Archiwum Cyfrowe, Archiwa
            Państwowe),
          </li>
          <li>
            <strong>ORCID, Inc.</strong> — wyłącznie gdy użytkownik wybierze logowanie przez ORCID OAuth,
          </li>
        </ul>

        <h2 className="text-lg font-semibold text-foreground">
          5. Okres przechowywania danych (Data Retention)
        </h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>Dane konta (e-mail, ORCID, passkey): do usunięcia konta,</li>
          <li>Kody autoryzacyjne OAuth: maksymalnie 10 minut (jednorazowe),</li>
          <li>Tokeny dostępowe OAuth: 1 godzina (tokeny odświeżające: 30 dni lub do odwołania),</li>
          <li>Licznik wywołań MCP: liczony dla bieżącego miesiąca, zeruje się ostatniego dnia miesiąca o 17:00 czasu polskiego,</li>
          <li>Pamięć podręczna odpowiedzi z baz publicznych (KV): od 1 godziny do 24 godzin (wyłącznie dane publiczne),</li>
          <li>Logi aktywności: maksymalnie 180 dni lub do usunięcia konta.</li>
        </ul>

        <h2 className="text-lg font-semibold text-foreground">
          6. Prawa użytkownika i kontrola nad danymi (User Controls & GDPR Rights)
        </h2>
        <p>
          Każdy użytkownik ma prawo dostępu do swoich danych, ich sprostowania, usunięcia („prawo do
          bycia zapomnianym”), ograniczenia przetwarzania, przenoszenia danych, cofnięcia autoryzacji
          konektora OAuth w dowolnym momencie oraz wniesienia sprzeciwu. Konto usuniesz sam na stronie{" "}
          <a href="/account" className="link">Konto</a>. Aby skorzystać
          z pozostałych praw, napisz na adres:{" "}
          <a href="mailto:artur@sendyka.dev" className="link">
            artur@sendyka.dev
          </a>
          . Przysługuje również prawo wniesienia skargi do Prezesa Urzędu Ochrony Danych Osobowych
          (UODO).
        </p>
      </section>

      <p className="mt-8 text-sm">
        <a href="/" className="link">
          Wróć na stronę główną
        </a>
      </p>
    </article>
  );
}
