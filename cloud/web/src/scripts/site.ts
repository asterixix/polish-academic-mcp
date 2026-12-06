import type { PublicUser, QuotaResponse } from "@/lib/api";
import { applyTheme, readThemeChoice, storeTheme, type ThemeChoice } from "@/lib/theme";

const ORDER: ThemeChoice[] = ["system", "dark", "light"];
const LABEL: Record<ThemeChoice, string> = { system: "systemowy", dark: "ciemny", light: "jasny" };

const toggles = document.querySelectorAll<HTMLButtonElement>("[data-theme-toggle]");

function paintToggles(choice: ThemeChoice) {
  for (const button of toggles) {
    button.dataset.choice = choice;
    button.setAttribute("aria-label", `Motyw: ${LABEL[choice]}. Kliknij, aby zmienić.`);
    button.title = `Motyw: ${LABEL[choice]}`;
  }
}

paintToggles(readThemeChoice());
for (const button of toggles) {
  button.addEventListener("click", () => {
    const next = ORDER[(ORDER.indexOf(readThemeChoice()) + 1) % ORDER.length] ?? "system";
    storeTheme(next);
    paintToggles(next);
  });
}
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  if (readThemeChoice() === "system") applyTheme("system");
});

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
}

document.addEventListener("click", async (event) => {
  const button = (event.target as Element).closest<HTMLElement>("[data-copy]");
  if (!button) return;
  await copyText(button.dataset.copy ?? "");
  const label = button.querySelector<HTMLElement>("[aria-live]") ?? button;
  label.dataset.label ??= label.textContent ?? "";
  label.textContent = "Skopiowano";
  window.setTimeout(() => (label.textContent = label.dataset.label ?? ""), 1800);
});

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url);
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

async function paintSession() {
  const [me, quota] = await Promise.all([
    getJson<{ user: PublicUser | null }>("/api/auth/me"),
    getJson<QuotaResponse>("/api/quota"),
  ]);
  const user = me?.user ?? null;

  if (quota?.mcp) {
    for (const el of document.querySelectorAll<HTMLElement>("[data-quota]")) {
      el.textContent = `MCP ${quota.mcp.used}/${quota.mcp.limit}`;
      el.setAttribute("aria-label", `Wykorzystanie MCP: ${quota.mcp.used} z ${quota.mcp.limit}`);
      el.hidden = false;
    }
  }
  if (!user) return;
  for (const el of document.querySelectorAll<HTMLElement>("[data-signed-out]")) el.hidden = true;
  for (const el of document.querySelectorAll<HTMLElement>("[data-signed-in]")) el.hidden = false;
  if (user.is_admin) {
    for (const el of document.querySelectorAll<HTMLElement>("[data-admin]")) el.hidden = false;
  }
}

for (const button of document.querySelectorAll<HTMLButtonElement>("[data-logout]")) {
  button.addEventListener("click", async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    location.assign("/");
  });
}

void paintSession();
