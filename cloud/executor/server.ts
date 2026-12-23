/**
 * Usługa na serwerze w Polsce: wywołuje narzędzia MCP w imieniu Workera, więc bazy widzą polski adres IP.
 * Konta, limity i logi zostają w Workerze. Usługa nie zapisuje treści zapytań.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { createServer as createHttpServer, type IncomingMessage, type Server } from "node:http";
import { createMemoryCacheStore, type CacheStore } from "../../src/cache.js";
import { PACKAGE_VERSION_FALLBACK } from "../../src/server.js";
import type { ExecutorReply, ExecutorRequest } from "../src/executor.js";
import { callTool, connectBridge, type ToolCallResult } from "../src/tool-bridge.js";

const MAX_BODY_CHARS = 1_000_000;
const CACHE_MAX_CHARS = 64_000_000;
const NO_CACHE: CacheStore = { get: async () => null, put: async () => {} };

const digest = (value: string) => createHash("sha256").update(value).digest();

async function readRequest(request: IncomingMessage): Promise<ExecutorRequest | null> {
  let body = "";
  try {
    for await (const chunk of request.setEncoding("utf8")) {
      body += chunk;
      if (body.length > MAX_BODY_CHARS) return null;
    }
    const call = JSON.parse(body) as ExecutorRequest | null;
    return typeof call?.name === "string" ? call : null;
  } catch {
    return null;
  }
}

export function createExecutor(key: string): Server {
  const expected = digest(`Bearer ${key}`);
  const cache = createMemoryCacheStore(CACHE_MAX_CHARS);
  // Router ustala przy starcie, którym bazom brakuje klucza, a klucze zna dopiero pierwsze zapytanie.
  const shared = new Map<string, ReturnType<typeof connectBridge>>();

  async function run(call: ExecutorRequest): Promise<ToolCallResult> {
    const { name, args, sources, mode = "router", fresh = false, timeoutMs, credentials } = call;
    const connect = () => connectBridge({ ...credentials, CACHE_KV: fresh ? NO_CACHE : cache }, sources, mode);
    if (sources) {
      const { client, server } = await connect();
      try {
        return await callTool(client, name, args, timeoutMs);
      } finally {
        await Promise.allSettled([client.close(), server.close()]);
      }
    }
    const id = JSON.stringify([mode, fresh, credentials]);
    const bridge = shared.get(id) ?? connect();
    shared.set(id, bridge);
    return callTool((await bridge).client, name, args, timeoutMs);
  }

  return createHttpServer(async (request, response) => {
    const reply = (status: number, body: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    if (request.method === "GET" && request.url === "/health") return reply(200, { version: PACKAGE_VERSION_FALLBACK });
    if (request.url !== "/call" || request.method !== "POST") return reply(404, { error: "Not found" });
    if (!timingSafeEqual(digest(request.headers.authorization ?? ""), expected)) return reply(401, { error: "Unauthorized" });
    const call = await readRequest(request);
    if (!call) return reply(400, { error: "Bad request" });
    if (call.version !== PACKAGE_VERSION_FALLBACK) return reply(409, { error: `Version ${PACKAGE_VERSION_FALLBACK}` });

    // Nagłówki od razu: Worker odróżnia wtedy wolną bazę od serwera, który nie działa.
    response.writeHead(200, { "content-type": "application/json" });
    response.flushHeaders();
    const body: ExecutorReply = await run(call).then(
      (result) => ({ result }),
      (err: unknown) => ({ error: err instanceof Error ? err.message : String(err) }),
    );
    response.end(JSON.stringify(body));
  });
}
