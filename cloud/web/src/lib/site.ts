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

/** "1 operacja", "2 operacje", "5 operacji" */
export const operations = (count: number) =>
  `${count} ${({ one: "operacja", few: "operacje" } as Record<string, string>)[plural.select(count)] ?? "operacji"}`;
