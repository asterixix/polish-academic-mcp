import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { CacheError } from "../cache.js";
import { stripInvisible } from "../extract.js";
import { toToolErrorText } from "../tool-error-handling.js";

/** A point "x,y" in PUWG 1992 (EPSG:2180), as gugik_geocode gives it. */
export const POINT = /^(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?)$/;

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "data w formacie RRRR-MM-DD, np. 2026-01-15");

/** An error whose message tells the model what to change; shown as is. */
export class InputError extends Error {}

/**
 * Register a read-only tool. A string result is returned as is, anything else as JSON.
 * The router calls handlers with arguments Zod has not validated, so the shape is checked here.
 */
export function readTool<S extends z.ZodRawShape>(
  server: McpServer,
  name: string,
  description: string,
  shape: S,
  run: (args: z.infer<z.ZodObject<S>>) => Promise<unknown>,
): void {
  const schema = z.object(shape);
  const fail = (text: string) => ({ content: [{ type: "text" as const, text }], isError: true });
  server.tool(name, description, shape as z.ZodRawShape, async (raw: unknown) => {
    const args = schema.safeParse(raw);
    if (!args.success) {
      const issues = args.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      return fail(`Błędne parametry ${name} (w trybie router podaj je w filters lub params): ${issues}`);
    }
    try {
      const out = await run(args.data as z.infer<z.ZodObject<S>>);
      return { content: [{ type: "text" as const, text: stripInvisible(typeof out === "string" ? out : JSON.stringify(out)) }] };
    } catch (err) {
      return fail(err instanceof InputError ? err.message : `Błąd ${name}: ${toToolErrorText(err)}`);
    }
  });
}

/** Pass the source's own 4xx explanation on to the model; other failures stay as they are. */
export function upstreamError(label: string, err: unknown, hint = ""): unknown {
  const { status = 0, responseBody } = (err ?? {}) as Partial<CacheError>;
  if (status < 400 || status >= 500) return err;
  return new InputError(`${label}: HTTP ${status} ${responseBody?.trim() ?? ""} ${hint}`.trim());
}

/** Lower case without Polish diacritics, for matching inside downloaded catalogues. */
export function fold(value: string): string {
  return value.toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/\p{M}/gu, "");
}
