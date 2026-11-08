import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { Button } from "@/components/ui/Button";
import { FEEDBACK_EMAIL, FEEDBACK_GITHUB_ISSUES } from "@/lib/feedback";
import {
  fetchMe,
  fetchQuota,
  logout,
  type PublicUser,
  type QuotaResponse,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Menu, X } from "lucide-react";

const nav = [
  { to: "/", label: "Start", end: true },
  { to: "/connectors", label: "Konektory" },
  { to: "/docs", label: "Dokumentacja" },
  { to: "/projekt", label: "Projekt" },
  { to: "/account", label: "Konto" },
];

const titles: Record<string, string> = {
  "/": "Polish Academic MCP",
  "/connectors": "Konektory",
  "/connectors/docs": "Dokumentacja",
  "/docs": "Dokumentacja",
  "/projekt": "O projekcie",
  "/account": "Konto",
  "/login": "Logowanie",
  "/admin": "Panel administratora",
  "/changelog": "Changelog",
  "/privacy": "Polityka prywatności",
  "/terms": "Regulamin",
};

export function AppShell() {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [quota, setQuota] = useState<QuotaResponse | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const navigate = useNavigate();
  const reduceMotion = useReducedMotion();
  const { pathname } = useLocation();
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const t = titles[pathname.replace(/\/+$/, "") || "/"];
    document.title = !t || pathname === "/" ? "Polish Academic MCP" : `${t} · Polish Academic MCP`;
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    const onDown = (e: PointerEvent) => {
      if (!headerRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    void (async () => {
      const [me, q] = await Promise.all([fetchMe(), fetchQuota()]);
      setUser(me);
      setQuota(q);
    })();
  }, []);

  return (
    <div className="min-h-[100dvh]">
      <a href="#main-content" className="skip-link">
        Przejdź do treści
      </a>
      <header ref={headerRef} className="sticky top-0 z-40 border-b border-border-primary/80 bg-bg-primary/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 md:px-6">
          <Link
            to="/"
            className="flex min-w-0 items-center gap-3 no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 rounded-lg"
          >
            <img
              src="/logo.jpg"
              alt="Polish Academic MCP"
              className="size-10 rounded-xl"
              width={40}
              height={40}
            />
            <div className="truncate font-display text-sm font-semibold text-brand-700 md:text-base">
              Polish Academic MCP
            </div>
          </Link>

          <nav aria-label="Główna nawigacja" className="hidden items-center gap-1 lg:flex">
            {nav.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={"end" in item ? item.end : undefined}
                className={({ isActive }) =>
                  cn(
                    "rounded-full px-3 py-2 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600",
                    isActive ? "bg-brand-50 text-brand-800" : "text-fg-secondary hover:bg-brand-50/70",
                  )
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            {quota?.mcp && (
              <span
                className="rounded-full bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-800"
                aria-label={`Wykorzystanie MCP: ${quota.mcp.used} z ${quota.mcp.limit}`}
              >
                MCP {quota.mcp.used}/{quota.mcp.limit}
              </span>
            )}
            <button
              type="button"
              className="inline-flex size-10 items-center justify-center rounded-full border border-border-primary bg-bg-secondary text-fg-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
              aria-label={menuOpen ? "Zamknij menu" : "Otwórz menu"}
              aria-expanded={menuOpen}
              aria-controls="main-menu"
              onClick={() => setMenuOpen((v) => !v)}
            >
              {menuOpen ? <X className="size-4" aria-hidden /> : <Menu className="size-4" aria-hidden />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <div
            id="main-menu"
            className="absolute right-4 top-full z-50 mt-2 w-60 rounded-2xl border border-border-primary bg-bg-secondary p-2 shadow-soft md:right-6"
            onClick={() => setMenuOpen(false)}
          >
            <nav aria-label="Menu" className="flex flex-col gap-1">
              {[...nav, ...(user?.is_admin ? [{ to: "/admin", label: "Admin" }] : [])].map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={"end" in item ? item.end : undefined}
                  className={({ isActive }) =>
                    cn(
                      "min-h-11 rounded-xl px-3 py-2.5 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600",
                      isActive ? "bg-brand-50 text-brand-800" : "text-fg-secondary hover:bg-brand-50/70",
                    )
                  }
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>
            <div className="my-2 border-t border-border-primary" />
            <div className="flex items-center justify-between gap-2 px-3 py-1.5">
              <span className="text-sm text-fg-secondary">Motyw</span>
              <ThemeToggle />
            </div>
            <div className="px-2 pt-1 pb-1">
              {user ? (
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  onPress={async () => {
                    await logout();
                    setUser(null);
                    navigate("/");
                    location.reload();
                  }}
                >
                  Wyloguj
                </Button>
              ) : (
                <Button size="sm" className="w-full" onPress={() => navigate("/login")}>
                  Zaloguj
                </Button>
              )}
            </div>
          </div>
        )}
      </header>

      <motion.main
        id="main-content"
        tabIndex={-1}
        initial={reduceMotion ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
        className="mx-auto max-w-6xl px-4 py-6 md:px-6 md:py-10 outline-none"
      >
        <Outlet context={{ user, quota, setQuota, refreshUser: async () => setUser(await fetchMe()) }} />
      </motion.main>

      <footer className="border-t border-border-primary bg-bg-secondary/80">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-fg-secondary md:flex-row md:items-start md:justify-between md:px-6">
          <div className="space-y-1.5">
            <p className="text-xs font-medium uppercase tracking-wide text-fg-secondary">
              Autor
            </p>
            <p className="font-semibold text-fg-primary">Artur Sendyka</p>
            <p className="flex flex-wrap gap-x-3 gap-y-1">
              <a
                href="https://sendyka.dev"
                className="min-h-9 inline-flex items-center text-brand-700 underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
              >
                sendyka.dev
              </a>
              <a
                href="https://github.com/asterixix/polish-academic-mcp"
                className="min-h-9 inline-flex items-center text-brand-700 underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
                target="_blank"
                rel="noreferrer"
              >
                GitHub
              </a>
              <a
                href={`mailto:${FEEDBACK_EMAIL}`}
                className="min-h-9 inline-flex items-center text-brand-700 underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
              >
                {FEEDBACK_EMAIL}
              </a>
            </p>
            <p className="pt-1 text-xs text-fg-secondary">
              Błędy i limity zgłaszaj na{" "}
              <a href={`mailto:${FEEDBACK_EMAIL}`} className="text-brand-700 underline">
                {FEEDBACK_EMAIL}
              </a>{" "}
              lub w{" "}
              <a
                href={FEEDBACK_GITHUB_ISSUES}
                className="text-brand-700 underline"
                target="_blank"
                rel="noreferrer"
              >
                GitHub Issues
              </a>
            </p>
          </div>
          <div className="flex min-w-0 flex-col gap-4 md:max-w-md">
          <div className="flex flex-wrap gap-4">
            <Link
              to="/changelog"
              className="min-h-9 inline-flex items-center hover:text-brand-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
            >
              Changelog
            </Link>
            <Link
              to="/privacy"
              className="min-h-9 inline-flex items-center hover:text-brand-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
            >
              Polityka prywatności
            </Link>
            <Link
              to="/terms"
              className="min-h-9 inline-flex items-center hover:text-brand-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
            >
              Regulamin
            </Link>
            <Link
              to="/connectors"
              className="min-h-9 inline-flex items-center hover:text-brand-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
            >
              Konektory MCP
            </Link>
            <Link
              to="/docs"
              className="min-h-9 inline-flex items-center hover:text-brand-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
            >
              Dokumentacja MCP
            </Link>
            {user?.is_admin && (
              <Link
                to="/admin"
                className="min-h-9 inline-flex items-center font-medium text-brand-700 underline-offset-2 hover:underline"
              >
                Admin
              </Link>
            )}
          </div>
            <div className="rounded-xl border border-amber-300 bg-amber-100 px-4 py-3 text-xs leading-relaxed text-amber-950">
              <strong className="font-semibold">Serwis jest w fazie rozwoju.</strong> Konto daje
              bezpłatnie 100 wywołań narzędzi MCP miesięcznie. Narzędzia tylko odczytują dane z
              publicznych baz naukowych, prawnych i archiwalnych. Problemy z MCP lub limitem zgłoś na{" "}
              <a href={`mailto:${FEEDBACK_EMAIL}`} className="font-semibold underline">
                {FEEDBACK_EMAIL}
              </a>
              .
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
