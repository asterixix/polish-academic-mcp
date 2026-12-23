# Mikr.us Executor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run source fetching on the owner's Polish VPS, with the Worker falling back to its current behaviour.

**Architecture:** `cloud/executor/server.ts` is a small Node HTTP server around the existing `connectBridge`. `cloud/src/executor.ts` is the Worker-side caller over a Workers VPC binding. `callMcpTool` and the source health check try the executor first.

**Tech Stack:** TypeScript, Node 24, esbuild bundle, Docker Compose, cloudflared, Workers VPC.

**Spec:** `docs/superpowers/specs/2026-12-23-mikrus-executor-design.md`

## Global Constraints

- npm ships only the local CLI and server; executor code stays in `cloud/`.
- No secrets in Git. No query text in VPS logs.
- Executor container: 512 MB, `cpu_shares` 512; tunnel container: 128 MB. No published host ports.
- Accept timeout 3 s. Cache cap 64 000 000 characters.
- RAG containers, networks and files are not modified.

## Review Focus

- VPS hangs after accepting a call: the Worker must stop waiting and answer by itself (Task 2).
- Executor older than the Worker after a release: the Worker must not use it (Task 1, Task 2).
- Long-running process and unbounded cache: memory must stay capped (Task 1).
- Wrong or missing key: no tool runs, no detail leaks (Task 1).
- Polish characters and large results must survive the trip unchanged (Task 2).

### Task 1: Executor service

**Files:** Create `cloud/executor/server.ts`. Modify `src/cache.ts`, `cloud/src/tool-bridge.ts`. Test `tests/executor.test.ts`.

**Interfaces:**
- Produces: `createMemoryCacheStore(maxChars = Infinity): CacheStore`; exported `connectBridge(core, sources, mode)`; `createExecutor(key: string): http.Server`; `ExecutorCall { name; args; sources?; mode?; fresh?; timeoutMs? }`, request body `ExecutorCall & { version; credentials }`, reply `{ result: ToolCallResult } | { error: string }`.

- [ ] Test: cache with `maxChars` evicts the oldest entries; overwriting a key does not count twice.
- [ ] Test: `POST /call` gives 401 without the key, 409 for another version, 400 for a broken body, and the tool result for a good call; `GET /health` gives the version.
- [ ] Implement, run `node --import tsx --test tests/executor.test.ts`, commit.

### Task 2: Worker side

**Files:** Create `cloud/src/executor.ts`. Modify `cloud/src/env.ts`, `cloud/src/tool-bridge.ts`, `cloud/src/source-health.ts`, `src/sources.ts`, `cloud/wrangler.jsonc`. Test `tests/executor.test.ts`, `tests/cloud-platform.test.ts`.

**Interfaces:**
- Consumes: Task 1 protocol.
- Produces: `callExecutor(env: CloudEnv, call: ExecutorCall): Promise<ToolCallResult | null>` (`null` means the Worker does the work); `CloudEnv.EXECUTOR?: Fetcher`, `CloudEnv.EXECUTOR_KEY?: string`.

- [ ] Test: `callMcpTool` returns the executor's result through a real HTTP round trip.
- [ ] Test: no binding, refused connection, HTTP 409, no headers in time and a broken body all fall back to the Worker.
- [ ] Test: a tool exception on the executor is rethrown, not retried by the Worker.
- [ ] Test: source checks use the executor and log one `warn` event when it is configured but unavailable.
- [ ] Remove `localOnly` from `urbanistyka`; granular tool count becomes 208.
- [ ] Implement, run the full test suite, lint and both type checks, commit.

### Task 3: Container and docs

**Files:** Create `cloud/executor/Dockerfile`, `cloud/executor/docker-compose.yml`. Modify `docs/CLOUDFLARE.md`, `AGENTS.md`, `README.md`, `cloud/web/src/views/PrivacyPage.tsx`, `cloud/web/src/generated/mcp-docs.json`, `.github/workflows/ci.yml` if the new test needs it.

- [ ] Write files, regenerate docs data, build the site, run `wrangler deploy --dry-run`, commit.

### Task 4: VPS and end-to-end test

- [ ] Create tunnel and VPC service, start the `pamcp` project in `/opt/pamcp`, record it in `/root/MCP_documentation.md`.
- [ ] Run every hosted source from the VPS and compare with the Worker's last checks in D1.
- [ ] Run the Worker locally against the real VPC binding: normal call, stopped container, restarted container.
- [ ] Measure memory under a full fan-out and confirm RAG containers are healthy.
- [ ] Ask the owner before pushing, merging or setting the production secret.
