import { PACKAGE_VERSION_FALLBACK } from "../../src/server.js";
import { purgeMcpspanEvents } from "./mcpspan.js";
import { handleSourceCheckRoute, purgeSourceChecks, runPlacedSourceChecks } from "./source-health.js";
import type { CloudEnv } from "./env.js";
import { appName, publicOrigin } from "./env.js";
import { handleAuthRoutes, readSessionUser } from "./auth.js";
import { handlePasskeyRoutes } from "./webauthn.js";
import { handleOAuthRoutes } from "./oauth.js";
import { handleMcpRoutes } from "./mcp-transport.js";
import { handleAccountApiRoutes } from "./account-api.js";
import { handleAdminRoutes, logAdminEvent } from "./admin.js";
import { jsonResponse } from "./crypto-util.js";
import { withDeveloperContact } from "./error-contact.js";
import { purgeExpiredActivityLogs, traceIdOf } from "./activity-log.js";
import { safeNext } from "./safe-next.js";

export type { CloudEnv };

/** Musi się zgadzać z wpisem w wrangler.jsonc; każdy inny cron to sprawdzanie źródeł. */
const DAILY_CRON = "25 3 * * *";

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  if (!headers.has("x-content-type-options")) headers.set("x-content-type-options", "nosniff");
  if (!headers.has("referrer-policy")) headers.set("referrer-policy", "strict-origin-when-cross-origin");
  if (!headers.has("x-frame-options")) headers.set("x-frame-options", "SAMEORIGIN");
  if (!headers.has("permissions-policy")) {
    headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  }
  if (!headers.has("strict-transport-security")) headers.set("strict-transport-security", "max-age=31536000");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  scheduled(controller: ScheduledController, env: CloudEnv, ctx: ExecutionContext) {
    const job = controller.cron === DAILY_CRON ? "cron.cleanup" : "source-health";
    const task = controller.cron === DAILY_CRON
      ? Promise.all([purgeMcpspanEvents(env), purgeSourceChecks(env), purgeExpiredActivityLogs(env)])
      : runPlacedSourceChecks(env);
    ctx.waitUntil(
      task.catch((err: unknown) => {
        const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
        const stack = err instanceof Error ? err.stack?.slice(0, 4000) : undefined;
        console.error(JSON.stringify({ event: "cron_exception", cron: controller.cron, job, error: msg, stack }));
        return logAdminEvent(env, "error", job, msg, { cron: controller.cron, stack });
      }),
    );
  },

  async fetch(request: Request, env: CloudEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    try {
      if (path.startsWith("/assets/") && env.ASSETS) {
        const asset = await env.ASSETS.fetch(request);
        if (asset.status === 404 || asset.headers.get("content-type")?.startsWith("text/html")) {
          return withSecurityHeaders(new Response(null, {
            status: 404,
            headers: { "cache-control": "no-store" },
          }));
        }
        return withSecurityHeaders(asset);
      }

      if (path === "/api/health") {
        return withSecurityHeaders(
          jsonResponse({
            ok: true,
            name: appName(env),
            version: PACKAGE_VERSION_FALLBACK,
            mcp: `${publicOrigin(request, env)}/mcp`,
          }),
        );
      }

      const checkRes = await handleSourceCheckRoute(request, env, path);
      if (checkRes) return withSecurityHeaders(checkRes);

      const authRes = await handleAuthRoutes(request, env, path);
      if (authRes) return withSecurityHeaders(authRes);

      const passkeyRes = await handlePasskeyRoutes(request, env, path);
      if (passkeyRes) return withSecurityHeaders(passkeyRes);

      const oauthRes = await handleOAuthRoutes(request, env, path);
      if (oauthRes) return withSecurityHeaders(oauthRes);

      const mcpEnv = ctx?.waitUntil
        ? { ...env, waitUntil: (task: Promise<unknown>) => ctx.waitUntil(task) }
        : env;
      const mcpRes = await handleMcpRoutes(request, mcpEnv, path, ctx);
      if (mcpRes) return withSecurityHeaders(mcpRes);

      const accountRes = await handleAccountApiRoutes(request, env, path);
      if (accountRes) return withSecurityHeaders(accountRes);

      const adminRes = await handleAdminRoutes(request, env, path);
      if (adminRes) return withSecurityHeaders(adminRes);

      // Pages are static assets; only a logged-in /login is short-circuited (see run_worker_first).
      if (path === "/login") {
        const user = await readSessionUser(env, request);
        const next = safeNext(url.searchParams.get("next"), url.origin);
        if (user) return Response.redirect(new URL(next, url.origin).toString(), 302);
      }

      // Favicon aliases for Claude / ChatGPT / Perplexity crawlers
      if (path === "/favicon.ico" && env.ASSETS) {
        const icon = await env.ASSETS.fetch(new URL("/favicon-32.png", request.url));
        if (icon.ok) {
          return new Response(icon.body, {
            headers: {
              "content-type": "image/png",
              "cache-control": "public, max-age=86400",
            },
          });
        }
      }

      if (env.ASSETS) {
        return withSecurityHeaders(await env.ASSETS.fetch(request));
      }
      return withSecurityHeaders(jsonResponse({ error: "Not found", path }, { status: 404 }));
    } catch (err) {
      const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      const traceId = traceIdOf(request);
      const stack = err instanceof Error ? err.stack?.slice(0, 4000) : undefined;
      console.error(JSON.stringify({ event: "worker_exception", trace_id: traceId, method: request.method, path, error: msg, stack }));
      // logAdminEvent sam łapie błędy D1; zapis po odpowiedzi, żeby awaria bazy nie wydłużała 500.
      ctx?.waitUntil?.(logAdminEvent(env, "error", "worker.fetch", `${request.method} ${path}: ${msg}`, {
        trace_id: traceId,
        method: request.method,
        path,
        stack,
      }));
      return withSecurityHeaders(
        jsonResponse(
          { error: withDeveloperContact(`Błąd serwera (trace ${traceId}): ${msg}`), trace_id: traceId },
          { status: 500, headers: { "x-trace-id": traceId } },
        ),
      );
    }
  },
};
