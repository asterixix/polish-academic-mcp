/**
 * robots.txt check (RFC 9309) for pages read on behalf of the model. Only the
 * groups for every crawler (`User-agent: *`) apply: PAMCP has no product token.
 */
import { cachedFetch, type CacheError, type CacheStore, makeCacheKey } from "./cache.js";

type Rule = { allow: boolean; pattern: string };

const TTL = 86_400;
const MAX_HOSTS = 200;
const parsed = new Map<string, { until: number; rules: Rule[] | "all" | "none" }>();

/** Rules of the `*` groups; several such groups are merged, as the RFC asks. */
export function parseRobots(text: string): Rule[] {
  const rules: Rule[] = [];
  let agents: string[] = [];
  let inRules = false;
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === "user-agent") {
      if (inRules) agents = [];
      inRules = false;
      agents.push(value.toLowerCase());
    } else if (key === "allow" || key === "disallow") {
      inRules = true;
      // Paths from URL are percent-encoded, so Polish letters in a pattern must be too.
      const pattern = value.replace(/[\u0080-\uffff]+/g, encodeURIComponent);
      if (pattern && agents.includes("*")) rules.push({ allow: key === "allow", pattern });
    }
  }
  return rules;
}

/** `*` matches any run of characters and a final `$` anchors the end; otherwise a prefix match. */
export function robotsPatternMatches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const p = anchored ? pattern.slice(0, -1) : pattern;
  let pi = 0;
  let si = 0;
  let star = -1;
  let mark = 0;
  while (si < path.length) {
    if (pi < p.length && p[pi] !== "*" && p[pi] === path[si]) {
      pi += 1;
      si += 1;
    } else if (pi < p.length && p[pi] === "*") {
      star = pi;
      pi += 1;
      mark = si;
    } else if (pi === p.length && !anchored) {
      return true;
    } else if (star >= 0) {
      pi = star + 1;
      mark += 1;
      si = mark;
    } else {
      return false;
    }
  }
  while (p[pi] === "*") pi += 1;
  return pi === p.length;
}

/** The longest matching pattern decides; on a tie, allow wins. */
export function robotsAllowsPath(rules: Rule[], path: string): boolean {
  if (path === "/robots.txt") return true;
  let best: Rule | undefined;
  for (const rule of rules) {
    if (!robotsPatternMatches(rule.pattern, path)) continue;
    if (!best || rule.pattern.length > best.pattern.length || (rule.pattern.length === best.pattern.length && rule.allow)) best = rule;
  }
  return best?.allow ?? true;
}

/**
 * Whether robots.txt lets any crawler read `url`. A missing file (4xx) allows
 * everything. A file the server cannot give (5xx, network error) allows nothing,
 * so that case throws, to tell it apart from a refusal.
 */
export async function robotsAllows(kv: CacheStore, url: string, isAllowedHost: (hostname: string) => boolean): Promise<boolean> {
  const { origin, pathname, search } = new URL(url);
  let known = parsed.get(origin);
  if (!known || known.until < Date.now()) {
    let rules: Rule[] | "all" | "none";
    try {
      rules = parseRobots(await cachedFetch(kv, makeCacheKey("robots", { origin }), `${origin}/robots.txt`, {}, TTL, isAllowedHost));
    } catch (err) {
      const status = (err as Partial<CacheError>).status ?? 0;
      rules = status >= 400 && status < 500 ? "all" : "none";
    }
    if (parsed.size >= MAX_HOSTS) parsed.delete(parsed.keys().next().value as string);
    known = { until: Date.now() + (rules === "none" ? 60_000 : TTL * 1000), rules };
    parsed.set(origin, known);
  }
  if (known.rules === "all") return true;
  if (known.rules === "none") {
    throw new Error(`${origin}/robots.txt nie odpowiada, a bez niego (RFC 9309) nie czytam stron tej witryny. Spróbuj za minutę.`);
  }
  return robotsAllowsPath(known.rules, pathname + search);
}
