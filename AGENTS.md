# AGENTS.md — AI Coding Agent Reference

## Project layout

- `src/index.ts` starts the Node.js stdio server or dispatches `setup`, `uninstall`, `doctor`, `--help`, `--version` and `--list-sources` to `src/cli.ts`. `src/clients.ts` owns client configuration edits.
- `src/sources.ts` defines the source catalogue and the five groups (`nauka`, `dane`, `prawo`, `normy`, `kultura`). `src/server.ts` registers tools and adds Polish titles and read-only annotations. The default is `router` (`list_sources`, `search`, `get_record`). Use `--mode=granular` or `POLISH_ACADEMIC_MODE=granular` for one tool per operation. `--sources` or `POLISH_ACADEMIC_SOURCES` limits the catalogue in either mode.
- `src/tools/` contains source adapters. `src/router.ts` maps common arguments to their native operations, runs searches concurrently (with more than one source, each gets 8 s and late ones are named in the answer) and handles follow-up records. `src/query-normalize.ts`, `src/extract.ts` and `src/content-fetcher.ts` handle query and content processing.
- `cloud/` is a separate Cloudflare Worker with a static Astro website in `cloud/web/` (see [its README](cloud/web/README.md)). `cloud/src/index.ts` routes OAuth, MCP, account and admin requests. `cloud/src/tool-bridge.ts` dispatches to the same adapters: the public router server is shared by all requests in an isolate (keep adapters free of per-user or per-request state), other selections get a fresh server. Public MCP exposes the three router tools. `cloud/executor/` is a Node service on a VPS in Poland that runs tool calls and health checks for the Worker over Workers VPC. The Worker fetches by itself when the service is unavailable or runs another package version, so update both after a release. D1 stores accounts and quota counters. See [Cloudflare setup](docs/CLOUDFLARE.md).
- npm ships the local CLI and server. Keep Cloudflare dependencies, hosted telemetry and deployment configuration in the separate Cloudflare package. The SDK is pinned to `1.32.2` in both packages. Verify compatibility across both before changing it.

## Add a source

1. Verify the official endpoint with a small search and a lookup by returned ID. Check authentication, pagination, stable identifiers and the limits on result size.
2. Add `src/tools/<source>.ts` and register unique `{source_id}_{action}` tools. Use inline Zod schemas and Polish descriptions for each tool and parameter. Use the existing `cachedFetch(env.CACHE_KV, key, url, options, ttlSeconds)` and `makeCacheKey` for HTTP requests. Return source text when practical. Catch failures and return `isError: true` with `toToolErrorText`. `readTool` in `src/tools/shared.ts` does the argument check and error handling. Mark a source `localOnly` in `src/sources.ts` to keep it out of the Worker.
3. Add the source to `SOURCES` in `src/sources.ts` and map the registration function in `src/server.ts`. Check `src/router.ts` for the primary search and lookup mappings, argument conversion and follow-up identifiers. Verify both granular and router modes.
4. Add tool IDs to `tests/mcp-contract.test.ts`, sample arguments to `scripts/live-samples.ts` and a workflow to `scripts/scenario-catalogue.ts`. Update the source lists in `README.md` and `docs/AGENT-GUIDE.md`, and add official source metadata to `cloud/web/scripts/generate-mcp-docs.mjs`. After building the root, regenerate the catalogue with `npm run docs-data --prefix cloud/web`.

## Runtime conventions

- Use strict TypeScript, `.js` extensions in relative imports and plain functions. Keep stdout for the stdio protocol. The CLI commands may print when they run without the transport. Set `POLISH_ACADEMIC_DEBUG=1` for fetch logs on stderr.
- `src/cache.ts` uses a 30-second timeout and retries a transient network error once. Bodies are read with `readTextCapped` or `readBodyCapped` (25 MB after decoding); a larger body is an error. Locally, `fetchSourceUrl` connects only to public addresses; the Worker uses plain `fetch`. Decompression in `src/content-fetcher.ts` has a 50 MB budget per file. Text from source pages goes through `src/extract.ts`, whose regexes run only up to the last closing tag so hostile markup stays linear. The local CLI uses an in-memory cache. The Worker uses isolate memory, the Cache API and, for parameterless catalogues, KV, so a cache key must include every argument that changes the URL. Academic metadata typically has a 24-hour TTL. Use a shorter TTL for frequently updated data.
- Local router can save an unreadable file and return its path. The Worker disables file writes and returns the original URL. Text PDFs are parsed where supported. Scanned PDFs require external OCR.
- The Worker enforces quotas in D1 before dispatch. The MCP quota resets on the last day of the month at 17:00, Europe/Warsaw.
- PBN needs `PBN_APP_ID` and `PBN_APP_TOKEN`. `PBN_USER_TOKEN` and `BDL_CLIENT_ID` are optional. Europeana needs `EUROPEANA_API_KEY`. The hosted Worker reads PPM through OpenAlex and needs `OPENALEX_API_KEY`; RePOD and Dane Badawcze UW come from DataCite without a key (`src/tools/open-metadata.ts`). Use environment variables or Cloudflare secrets. Keep secrets and local configuration files out of Git.

## Verify locally

```sh
npm ci
npm test
npm run lint
npm ci --prefix cloud
node cloud/node_modules/typescript/bin/tsc --noEmit -p cloud/tsconfig.json
```

Use Node 24 for development with the Worker and web toolchains. CI also tests the local package on other Node versions. For a focused live test against a source, run `npm run scenario:all -- --source <source_id>`. Use `npm run dev` for stdio or `npm run dev --prefix cloud` for the Worker. See [client configuration](docs/CLIENTS.md) and [deployment instructions](docs/CLOUDFLARE.md).

Model evals live in `scripts/evals/`, a separate package so the root keeps no model SDK. They call paid APIs, so run them by hand before a release or after changing tool descriptions; commands are at the top of `run.ts`.
