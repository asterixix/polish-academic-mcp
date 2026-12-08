export const ORIGIN = (import.meta.env.SITE ?? "https://pamcp.pl").replace(/\/$/, "");
export const MCP_URL = `${ORIGIN}/mcp`;
export const SETUP_COMMAND = "npx -y polish-academic-mcp setup";
export const REPO_URL = "https://github.com/asterixix/polish-academic-mcp";

export const nav = [
  { to: "/", label: "Start" },
  { to: "/connectors", label: "Konektory" },
  { to: "/docs", label: "Dokumentacja" },
  { to: "/projekt", label: "Projekt" },
  { to: "/account", label: "Konto" },
];

export const GROUP_TITLES: Record<string, string> = {
  nauka: "Nauka i repozytoria",
  dane: "Dane publiczne i statystyka",
  prawo: "Prawo i orzecznictwo",
  normy: "Normy i standardy",
  kultura: "Kultura, film i archiwa",
};

const plural = new Intl.PluralRules("pl");

const counted = (count: number, one: string, few: string, many: string) =>
  `${count} ${({ one, few } as Record<string, string>)[plural.select(count)] ?? many}`;

/** "1 operacja", "2 operacje", "5 operacji" */
export const operations = (count: number) => counted(count, "operacja", "operacje", "operacji");
export const databases = (count: number) => counted(count, "baza", "bazy", "baz");
export const apps = (count: number) => counted(count, "aplikacja", "aplikacje", "aplikacji");
