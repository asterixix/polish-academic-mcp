/**
 * Wspólne pomocniki dla źródeł bez JSON API (ORE, F1000Research): strony artykułów
 * udostępniają metadane w tagach `<meta name="citation_*">` (Highwire Press / Google Scholar).
 */

import { decodeHtmlEntities } from "../extract.js";

export const HTML_HEADERS = { Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8" };

/** Usuwa tagi HTML, dekoduje encje i zwija białe znaki. */
export function plainText(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

export function trunc(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

/** Zwraca wartości wszystkich tagów `<meta name=… content=…>` pogrupowane po nazwie. */
export function metaTags(html: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const m of html.matchAll(/<meta\s+name="([^"]+)"[^>]*?\scontent="([^"]*)"/g)) {
    (out[m[1]] ??= []).push(plainText(m[2]));
  }
  return out;
}

/** Rekord artykułu zbudowany z metadanych `citation_*` strony artykułu. */
export function articleFromHtml(html: string, url: string): Record<string, unknown> {
  const m = metaTags(html);
  const one = (...keys: string[]): string | undefined =>
    keys.map((k) => m[k]?.[0]).find((v) => v);
  const abstract = one("citation_abstract", "DC.Description", "description");
  return {
    url,
    title: one("citation_title", "DC.Title"),
    authors: m.citation_author ?? [],
    doi: one("citation_doi", "DC.Identifier.DOI"),
    date: one("citation_publication_date", "DC.Date.issued", "citation_date"),
    journal: one("citation_journal_title"),
    volume: one("citation_volume"),
    keywords: one("citation_keywords"),
    pdf_url: one("citation_pdf_url"),
    abstract: abstract ? trunc(abstract, 4000) : undefined,
  };
}
