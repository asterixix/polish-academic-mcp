import { AsyncLocalStorage } from "node:async_hooks";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer, PACKAGE_VERSION_FALLBACK, type ServerMode } from "../../src/server.js";
import { HOSTED_SOURCE_IDS, parseSourceSelection, type SourceId } from "../../src/sources.js";
import type { Env as CoreEnv } from "../../src/types.js";
import type { CloudEnv } from "./env.js";
import { toCoreEnv } from "./env.js";
import { withDeveloperContact } from "./error-contact.js";
import { callExecutor } from "./executor.js";


/**
 * Public Cloud MCP uses a single unified Meta-Router environment (3 tools:
 * `list_sources`, `search`, `get_record`) for Claude, ChatGPT, Perplexity,
 * and MCP directories.
 */
export function modeFromRequest(_request: Request): ServerMode {
  return "router";
}

export interface ToolAnnotationsInfo {
  title?: string;
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint?: boolean;
  openWorldHint: boolean;
}

export interface ToolInfo {
  name: string;
  title?: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  annotations: ToolAnnotationsInfo;
}

export interface ToolCallResult {
  content: Array<{ type: string; text?: string; [key: string]: unknown }>;
  isError?: boolean;
  structuredContent?: unknown;
}

export function sourcesFromRequest(request: Request): SourceId[] | undefined {
  const url = new URL(request.url);
  const spec = url.searchParams.get("sources") ?? undefined;
  if (!spec) return undefined;
  const { ids } = parseSourceSelection(spec);
  return ids.length > 0 ? ids : undefined;
}

export async function connectBridge(core: CoreEnv, sources: readonly SourceId[] | undefined, mode: ServerMode) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer(core, {
    // Stays a list even when empty: asking only for local sources must not enable everything.
    sources: HOSTED_SOURCE_IDS.filter((id) => !sources || sources.includes(id)),
    mode,
    saveDocuments: false,
  });
  await server.connect(serverTransport);
  const client = new Client({ name: "polish-academic-bridge", version: PACKAGE_VERSION_FALLBACK });
  await client.connect(clientTransport);
  return { client, server };
}

// Współdzielony serwer nie może trzymać ExecutionContext jednego żądania, więc waitUntil bierze z bieżącego.
const requestWaitUntil = new AsyncLocalStorage<CloudEnv["waitUntil"]>();
const deferToCurrentRequest = (task: Promise<unknown>): void => requestWaitUntil.getStore()?.(task);
const sharedClients = new WeakMap<KVNamespace, Promise<Client>>();

export async function withMcpClient<T>(
  env: CloudEnv,
  sources: readonly SourceId[] | undefined,
  fn: (client: Client) => Promise<T>,
  mode: ServerMode = "router",
): Promise<T> {
  // Publiczny router nie zależy od użytkownika, więc powstaje raz na izolat. Wybór baz z adresu
  // ma dowolnie wiele wariantów, dlatego dostaje osobny serwer na każde wywołanie.
  if (!sources && mode === "router") {
    let shared = sharedClients.get(env.CACHE_KV);
    if (!shared) {
      shared = connectBridge(toCoreEnv({ ...env, waitUntil: deferToCurrentRequest }), undefined, mode).then(
        (bridge) => bridge.client,
      );
      shared.catch(() => sharedClients.delete(env.CACHE_KV));
      sharedClients.set(env.CACHE_KV, shared);
    }
    const ready = shared;
    return requestWaitUntil.run(env.waitUntil, async () => fn(await ready));
  }
  const { client, server } = await connectBridge(toCoreEnv(env), sources, mode);
  try {
    return await fn(client);
  } finally {
    await Promise.allSettled([client.close(), server.close()]);
  }
}

/** Serwer granular bez żadnej warstwy cache, do sprawdzania, czy źródła naprawdę odpowiadają. */
export async function withUncachedClient<T>(env: CloudEnv, fn: (client: Client, core: CoreEnv) => Promise<T>): Promise<T> {
  const core: CoreEnv = { ...toCoreEnv(env), CACHE_KV: { get: async () => null, put: async () => {} } };
  const { client, server } = await connectBridge(core, undefined, "granular");
  try {
    return await fn(client, core);
  } finally {
    await Promise.allSettled([client.close(), server.close()]);
  }
}

let publicRouterTools: ToolInfo[] | undefined;

export async function listMcpTools(
  env: CloudEnv,
  sources?: readonly SourceId[],
  mode: ServerMode = "router",
): Promise<ToolInfo[]> {
  const publicRouter = !sources && mode === "router";
  if (publicRouter && publicRouterTools) return publicRouterTools;
  const tools = await withMcpClient(
    env,
    sources,
    async (client) => {
      const result = await client.listTools();
      return (result.tools ?? []).map((t) => ({
        name: t.name,
        title: t.title ?? t.annotations?.title ?? t.name,
        description: t.description,
        inputSchema: (t.inputSchema ?? { type: "object", properties: {} }) as Record<
          string,
          unknown
        >,
        annotations: {
          title: t.title ?? t.annotations?.title ?? t.name,
          readOnlyHint: t.annotations?.readOnlyHint ?? true,
          destructiveHint: t.annotations?.destructiveHint ?? false,
          idempotentHint: t.annotations?.idempotentHint ?? true,
          openWorldHint: t.annotations?.openWorldHint ?? true,
        },
      }));
    },
    mode,
  );
  if (publicRouter) publicRouterTools = tools;
  return tools;
}

export async function callTool(
  client: Client,
  name: string,
  args: Record<string, unknown>,
  timeoutMs?: number,
): Promise<ToolCallResult> {
  const result = await client.callTool({ name, arguments: args }, undefined, timeoutMs ? { timeout: timeoutMs } : undefined);
  return {
    content: (result.content ?? []) as ToolCallResult["content"],
    isError: Boolean(result.isError),
    structuredContent: result.structuredContent,
  };
}

export async function callMcpTool(
  env: CloudEnv,
  name: string,
  args: Record<string, unknown>,
  sources?: readonly SourceId[],
  mode: ServerMode = "router",
): Promise<ToolCallResult> {
  const remote = await callExecutor(env, { name, args, sources, mode });
  return remote ?? withMcpClient(env, sources, (client) => callTool(client, name, args), mode);
}

/** Handle a single JSON-RPC request against a fresh MCP server instance. */
export async function handleMcpJsonRpc(
  env: CloudEnv,
  message: Record<string, unknown>,
  sources?: readonly SourceId[],
  mode: ServerMode = "router",
): Promise<Record<string, unknown> | null> {
  const method = String(message.method ?? "");
  const id = message.id;
  const params = (message.params ?? {}) as Record<string, unknown>;

  // Notifications have no id and need no response body.
  if (id === undefined || id === null) {
    return null;
  }

  if (method === "initialize") {
    const requestedVersion =
      typeof params.protocolVersion === "string" && params.protocolVersion.trim()
        ? params.protocolVersion.trim()
        : "2025-03-26";
    const supportedVersions = new Set(["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"]);
    const protocolVersion = supportedVersions.has(requestedVersion)
      ? requestedVersion
      : "2025-03-26";
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion,
        capabilities: {
          tools: { listChanged: false },
          resources: { listChanged: false },
        },
        serverInfo: {
          name: "Polish Academic MCP",
          title: "Polish Academic MCP",
          version: PACKAGE_VERSION_FALLBACK,
          websiteUrl: "https://pamcp.pl",
          icons: [
            {
              src: "https://pamcp.pl/icon-512.png",
              mimeType: "image/png",
              sizes: ["512x512"],
            },
            {
              src: "https://pamcp.pl/apple-touch-icon.png",
              mimeType: "image/png",
              sizes: ["180x180"],
            },
            {
              src: "https://pamcp.pl/favicon-32.png",
              mimeType: "image/png",
              sizes: ["32x32"],
            },
          ],
        },
        instructions:
          mode === "router"
            ? "Serwer udostępnia 3 narzędzia do odczytu z polskich baz naukowych, publicznych i kulturowych. Użyj list_sources, aby sprawdzić dostępne bazy i operacje. Dokumentacja: https://pamcp.pl/connectors"
            : "Narzędzia przeszukują polskie bazy naukowe, publiczne i kulturowe. Prefiks nazwy wskazuje bazę.",
      },
    };
  }

  if (method === "ping") {
    return { jsonrpc: "2.0", id, result: {} };
  }

  if (method === "tools/list") {
    const tools = await listMcpTools(env, sources, mode);
    return {
      jsonrpc: "2.0",
      id,
      result: {
        tools: tools.map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: t.annotations,
        })),
      },
    };
  }

  if (method === "tools/call") {
    const name = String(params.name ?? "");
    const args = (params.arguments ?? {}) as Record<string, unknown>;
    try {
      const result = await callMcpTool(env, name, args, sources, mode);
      const content = result.isError
        ? result.content.map((c) => {
            if (c.type === "text" && typeof c.text === "string") {
              return { ...c, text: withDeveloperContact(c.text) };
            }
            return c;
          })
        : result.content;
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content,
          isError: result.isError,
          structuredContent: result.structuredContent,
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(JSON.stringify({
        event: "tool_exception",
        tool: name,
        error: msg,
        stack: err instanceof Error ? err.stack?.slice(0, 4000) : undefined,
      }));
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            {
              type: "text",
              text: withDeveloperContact(
                `Błąd wywołania narzędzia ${name}: ${msg}. Serwer MCP może być niedostępny lub źródło zewnętrzne nie odpowiada.`,
              ),
            },
          ],
          isError: true,
        },
      };
    }
  }

  if (method === "resources/list") {
    return { jsonrpc: "2.0", id, result: { resources: [] } };
  }

  if (method === "resources/templates/list") {
    return withMcpClient(
      env,
      sources,
      async (client) => {
        const res = await client.listResourceTemplates().catch(() => ({ resourceTemplates: [] }));
        return {
          jsonrpc: "2.0",
          id,
          result: { resourceTemplates: res.resourceTemplates ?? [] },
        };
      },
      mode,
    );
  }

  if (method === "resources/read") {
    const uri = String(params.uri ?? "");
    if (!uri) {
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32602, message: "Missing resource URI" },
      };
    }
    return withMcpClient(
      env,
      sources,
      async (client) => {
        const res = await client.readResource({ uri });
        return {
          jsonrpc: "2.0",
          id,
          result: { contents: res.contents ?? [] },
        };
      },
      mode,
    );
  }

  if (method === "prompts/list") {
    return { jsonrpc: "2.0", id, result: { prompts: [] } };
  }

  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}
