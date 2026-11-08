import type { CloudEnv } from "./env.js";
import { readSessionUser, SESSION_COOKIE } from "./auth.js";
import { jsonResponse } from "./crypto-util.js";
import { getQuota, mcpSubject, monthPeriodKey, nextMonthResetMessage, resolveMcpLimit } from "./quota.js";

export async function handleAccountApiRoutes(
  request: Request,
  env: CloudEnv,
  path: string,
): Promise<Response | null> {
  if (path !== "/api/quota" && path !== "/api/account") return null;

  const user = await readSessionUser(env, request);

  if (path === "/api/quota" && request.method === "GET") {
    if (!user) return jsonResponse({ authenticated: false, mcp: null, resets: { mcp: null } });
    const mcp = await getQuota(
      env,
      mcpSubject(user.id),
      "mcp_monthly",
      monthPeriodKey(),
      await resolveMcpLimit(env, user.id),
    );
    return jsonResponse({ authenticated: true, mcp, resets: { mcp: nextMonthResetMessage(mcp.periodKey) } });
  }

  if (!user) {
    return jsonResponse({ error: "Wymagane logowanie." }, { status: 401 });
  }

  if (path === "/api/account" && request.method === "DELETE") {
    await env.DB.prepare(`DELETE FROM oauth_tokens WHERE user_id = ?`).bind(user.id).run().catch(() => {});
    await env.DB.prepare(`DELETE FROM activity_logs WHERE user_id = ?`).bind(user.id).run().catch(() => {});
    await env.DB.prepare(`DELETE FROM users WHERE id = ?`).bind(user.id).run();
    const headers = new Headers({ "content-type": "application/json" });
    headers.append(
      "set-cookie",
      `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
    );
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
  }

  return null;
}
