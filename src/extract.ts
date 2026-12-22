/**
 * Server-side response extraction, charset decoding, and payload compaction.
 *
 * Keeps MCP tool outputs compact so multi-source federated searches and large
 * HTML/XML archival pages do not overflow the LLM context window.
 */

const DATA_IMAGE_RE = /data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+/g;
const SKIPPED_BLOCKS = ["script", "style", "svg", "noscript", "iframe"].map((tag) => ({
  close: new RegExp(`</${tag}>`, "gi"),
  block: new RegExp(`<${tag}\\b[^>]{0,2000}>[\\s\\S]*?</${tag}>`, "gi"),
}));
const COMMENT_RE = /<!--[\s\S]*?-->/g;
const COMMENT_CLOSE_RE = /-->/g;
const ANCHOR_CLOSE_RE = /<\/a>/gi;
const TAG_END_RE = />/g;

type Replacer = (match: string, ...groups: string[]) => string;

function lastCloseEnd(text: string, close: RegExp): number {
  let end = -1;
  close.lastIndex = 0;
  for (let m = close.exec(text); m; m = close.exec(text)) end = close.lastIndex;
  return end;
}

/**
 * Text up to the end of the last `close` match, or "" if there is none. A lazy
 * scan for a closing tag that never comes would otherwise read to the end of the
 * text once per opening tag, which takes seconds on a hostile page of a few hundred KB.
 */
export function upToLastClose(text: string, close: RegExp): string {
  const end = lastCloseEnd(text, close);
  return end < 0 ? "" : text.slice(0, end);
}

/** Runs `re` only up to the end of the last `close` match and keeps the rest as it is. */
export function replaceUpToLastClose(text: string, close: RegExp, re: RegExp, by: string | Replacer): string {
  const end = lastCloseEnd(text, close);
  if (end < 0) return text;
  const head = text.slice(0, end);
  return (typeof by === "string" ? head.replace(re, by) : head.replace(re, by)) + text.slice(end);
}

/** Same result as `.replace(/<[^>]+>/g, by)`, in linear time. */
export function stripTags(html: string, by = " "): string {
  return replaceUpToLastClose(html, TAG_END_RE, /<[^>]+>/g, by);
}

// The github-mcp-server list (pkg/sanitize/sanitize.go): zero-width, direction
// controls, soft hyphen and the Unicode Tags block, which can hide instructions.
const INVISIBLE_RE = /[­؜᠎​‌‎‏‪-‮⁠-⁤⁦-⁩﻿\u{E0001}\u{E0020}-\u{E007F}]/gu;
// A variation selector is kept right after a visible character (emoji). With no
// base, or after another selector, it only carries hidden data.
const STRAY_SELECTOR_RE = /(?<=^|[\s\p{Cc}︀-️\u{E0100}-\u{E01EF}])[︀-️\u{E0100}-\u{E01EF}]/gu;

export function stripInvisible(text: string): string {
  return text.replace(INVISIBLE_RE, "").replace(STRAY_SELECTOR_RE, "");
}

const VOID_TAG_RE = /^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/;
// Bounded attributes: a quote-aware pattern took 11–15 s on hostile input.
const TAG_RE = /<(\/?)([a-z][a-z0-9]*)\b([^<>]{0,2000})>/gi;
const HIDDEN_STYLE_RE =
  /(?:^|\s)style\s*=\s*["'][^"']*(?:display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?![.\d])|opacity\s*:\s*0(?![.\d])|(?:left|top|text-indent)\s*:\s*-\d{3,})/i;

/** The word `hidden` inside a quoted value is a class name (Tailwind `hidden md:block`), not the attribute. */
function hasHiddenAttribute(attributes: string): boolean {
  return HIDDEN_STYLE_RE.test(attributes) || /(?:^|\s)hidden(?=[\s=/]|$)/i.test(attributes.replace(/"[^"]*"|'[^']*'/g, '""'));
}

/**
 * Marks elements hidden by the `hidden` attribute or inline CSS, so text a
 * reader of the page never sees reaches the model labelled. Blocks are kept:
 * on BIP sites they mostly hold drop-down menus and their links. An element
 * without a closing tag is not marked, or the rest of the page would be.
 */
function markHiddenBlocks(html: string): string {
  const open = new Map<string, Array<{ start: number; hidden: boolean }>>();
  const blocks: Array<[number, number]> = [];
  TAG_RE.lastIndex = 0;
  for (let m = TAG_RE.exec(html); m; m = TAG_RE.exec(html)) {
    const name = m[2].toLowerCase();
    if (VOID_TAG_RE.test(name)) continue;
    let stack = open.get(name);
    if (m[1]) {
      const top = stack?.pop();
      if (top?.hidden) blocks.push([top.start, TAG_RE.lastIndex]);
    } else if (!m[3].endsWith("/")) {
      if (!stack) open.set(name, (stack = []));
      stack.push({ start: m.index, hidden: hasHiddenAttribute(m[3]) });
    }
  }
  if (blocks.length === 0) return html;
  blocks.sort((a, b) => a[0] - b[0]);
  let out = "";
  let pos = 0;
  for (const [start, end] of blocks) {
    if (start < pos) continue; // nested in a block already marked
    out += `${html.slice(pos, start)}<p>[ukryte na stronie: </p>${html.slice(start, end)}<p>]</p>`;
    pos = end;
  }
  return out + html.slice(pos);
}

const HTML_ENTITIES: Record<string, string> = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&ndash;": "–",
  "&mdash;": "—",
  "&laquo;": "«",
  "&raquo;": "»",
  "&bdquo;": "„",
  "&rdquo;": "”",
  "&oacute;": "ó",
  "&Oacute;": "Ó",
};

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&[a-zA-Z0-9#]+;/g, (entity) => {
      if (entity in HTML_ENTITIES) return HTML_ENTITIES[entity];
      if (entity.startsWith("&#x") || entity.startsWith("&#X")) {
        return fromCodePoint(Number.parseInt(entity.slice(3, -1), 16), entity);
      }
      if (entity.startsWith("&#")) {
        return fromCodePoint(Number.parseInt(entity.slice(2, -1), 10), entity);
      }
      return entity;
    });
}

// Out-of-range codes threw RangeError and lost the whole page; surrogates gave a broken string.
function fromCodePoint(code: number, entity: string): string {
  const valid = Number.isInteger(code) && code >= 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
  return valid ? String.fromCodePoint(code) : entity;
}

export function looksLikeHtml(text: string): boolean {
  // Wiodące komentarze (np. "<!-- base-list -->" w BS Sejmu) nie mogą ukryć HTML.
  const sample = text.slice(0, 2048).replace(/^\s*(<!--[\s\S]*?-->\s*)+/, "").trimStart();
  return (
    /^<!doctype\s+html/i.test(sample) ||
    /^<html\b/i.test(sample) ||
    /<(body|table|div|article|main|ul|ol|form|p|h[1-6])\b/i.test(sample)
  );
}

export function looksLikeXml(text: string): boolean {
  const sample = text.slice(0, 1024).trimStart();
  return (
    /^<\?xml\b/i.test(sample) ||
    /^<(OAI-PMH|dataroot|ead|record|present|find|searchRetrieveResponse)\b/i.test(sample)
  );
}

/**
 * Convert raw HTML into a structured, readable plain-text representation
 * while preserving links (`text [href]`) and table/list structure.
 */
export function extractCompactHtml(html: string): string {
  let cleaned = html.replace(DATA_IMAGE_RE, "[base64-image]");
  for (const { close, block } of SKIPPED_BLOCKS) cleaned = replaceUpToLastClose(cleaned, close, block, " ");
  cleaned = replaceUpToLastClose(cleaned, COMMENT_CLOSE_RE, COMMENT_RE, " ");
  cleaned = markHiddenBlocks(cleaned);

  // Preserve anchor hrefs inline so record IDs and scan links remain actionable.
  cleaned = replaceUpToLastClose(
    cleaned,
    ANCHOR_CLOSE_RE,
    /<a\b[^<>]*?\bhref\s*=\s*["']([^"']+)["'][^>]{0,2000}>([\s\S]*?)<\/a>/gi,
    (_match, href: string, inner: string) => {
      const label = stripTags(inner).replace(/\s+/g, " ").trim();
      const cleanHref = href.trim();
      if (!cleanHref || cleanHref.startsWith("javascript:") || cleanHref === "#") {
        return label;
      }
      return label ? `${label} [${cleanHref}]` : `[${cleanHref}]`;
    },
  );

  // Preserve form submit buttons used as record rows (e.g. straty.pl name="id1234" value="...").
  cleaned = replaceUpToLastClose(
    cleaned,
    TAG_END_RE,
    /<input\b[^<>]*?\btype\s*=\s*["']submit["'][^>]*>/gi,
    (tag) => {
      const name = tag.match(/\bname\s*=\s*["']([^"']+)["']/i)?.[1];
      const value = tag.match(/\bvalue\s*=\s*["']([^"']*)["']/i)?.[1];
      if (name && value) return ` ${value} (${name}) | `;
      return value ? ` ${value} | ` : " ";
    },
  );

  // Convert structural tags to delimiters and line breaks.
  cleaned = cleaned
    .replace(/<\/(td|th)\s*>/gi, " | ")
    .replace(/<\/(tr|li|p|div|article|section|h[1-6]|dt|dd)\s*>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n");
  cleaned = stripTags(cleaned);

  cleaned = stripInvisible(decodeHtmlEntities(cleaned));

  const lines = cleaned
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/\s+/g, " ")
        .replace(/(\|\s*){2,}/g, "| ")
        .replace(/^\|\s*|\s*\|$/g, "")
        .trim(),
    )
    .filter((line) => line.length > 0);

  return lines.join("\n");
}

/**
 * Compact verbose XML (OAI-PMH, Aleph X-Server, EAD) by stripping inline base64
 * and collapsing blank lines and redundant whitespace.
 */
export function extractCompactXml(xml: string): string {
  const withoutImages = xml.replace(DATA_IMAGE_RE, "[base64-image]");
  return stripInvisible(replaceUpToLastClose(withoutImages, COMMENT_CLOSE_RE, COMMENT_RE, ""))
    .replace(/>\s+</g, ">\n<")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n");
}

/**
 * Compact JSON payloads for search fan-out by capping top-level or nested arrays
 * to `maxItems` and truncating overly long string fields.
 */
export function compactJsonForSearch(rawJson: string, maxItems: number): string {
  try {
    const parsed: unknown = JSON.parse(rawJson);
    const compacted = pruneJsonValue(parsed, maxItems, 0);
    return JSON.stringify(compacted);
  } catch {
    return rawJson;
  }
}

function pruneJsonValue(value: unknown, maxItems: number, depth: number): unknown {
  if (typeof value === "string") {
    const cleaned = stripInvisible(value.replace(DATA_IMAGE_RE, "[base64-image]"));
    return cleaned.length > 600 ? `${cleaned.slice(0, 600)}…` : cleaned;
  }
  if (Array.isArray(value)) {
    const limit = depth <= 2 ? maxItems : Math.min(value.length, 15);
    const sliced = value.slice(0, limit).map((item) => pruneJsonValue(item, maxItems, depth + 1));
    if (value.length > limit) {
      return {
        items: sliced,
        _truncated: `Pokazano ${limit} z ${value.length} elementów`,
      };
    }
    return sliced;
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === "_links" && depth > 0) continue;
      out[k] = pruneJsonValue(v, maxItems, depth + 1);
    }
    return out;
  }
  return value;
}

export interface SliceOptions {
  offset?: number;
  maxChars?: number;
  format?: "concise" | "detailed" | "raw";
  maxItems?: number;
}

/**
 * Apply format extraction (HTML/XML/JSON compaction) and character windowing
 * (`offset` + `maxChars`).
 */
export function formatAndSliceOutput(raw: string, options: SliceOptions = {}): string {
  const format = options.format ?? "concise";
  const offset = Math.max(0, options.offset ?? 0);
  const maxChars = Math.max(500, options.maxChars ?? 12_000);
  const maxItems = Math.max(1, options.maxItems ?? 10);

  let processed = raw;
  if (format !== "raw") {
    const trimmed = raw.trimStart();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      if (format === "concise") {
        processed = compactJsonForSearch(raw, maxItems);
      }
    } else if (looksLikeXml(raw)) {
      processed = extractCompactXml(raw);
    } else if (looksLikeHtml(raw)) {
      processed = extractCompactHtml(raw);
    }
  }

  if (offset === 0 && processed.length <= maxChars) {
    return processed;
  }

  const slice = processed.slice(offset, offset + maxChars);
  const nextOffset = offset + slice.length;
  const remaining = Math.max(0, processed.length - nextOffset);
  if (remaining > 0) {
    return `${slice}\n\n--- [Ucięto: wyświetlono znaki ${offset}–${nextOffset} z ${processed.length}. Wywołaj ponownie z offset=${nextOffset}, aby pobrać kolejne ${Math.min(remaining, maxChars)} znaków] ---`;
  }
  return slice;
}
