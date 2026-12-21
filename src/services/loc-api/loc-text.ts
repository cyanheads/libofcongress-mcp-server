/**
 * @fileoverview Text normalization for LOC strings: HTML character references decoded once, the
 * HTML rights statement LOC sends as `item.rights` reduced to plain text with its link targets
 * kept, and 1:1 BMP typographic quote/dash folding and exclusion-dash normalization shared across
 * query and page-matching inputs.
 * @module services/loc-api/loc-text
 */

import { decodeHTMLStrict } from 'entities';

/** Origin LOC's relative links (`/legal/`) resolve against. */
const LOC_ORIGIN = 'https://www.loc.gov';

/** The character after `<` that makes it an HTML tag, comment, declaration, or instruction. */
const TAG_START = /[A-Za-z/!?]/;
/** Tags that separate words: block elements and line breaks. Matched against the tag's text. */
const BREAK_TAG = /^\/?(?:p|br|div|li|ul|ol|h[1-6]|tr|td|th|blockquote)\b/i;
const LINK_OPEN = /^a\b/i;
const LINK_CLOSE = /^\/a\b/i;
const HREF = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>`]+))/i;
const LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

const DOUBLE_QUOTE_CHARS = '\u00ab\u00bb\u201c\u201d\u201e\u201f\uff02';
const SINGLE_QUOTE_CHARS = '\u2018\u2019\u201a\u201b\uff07';
const DASH_CHARS = '\u2010\u2011\u2012\u2013\u2014\u2212';

/** Seven BMP typographic double-quote variants folded 1:1 to ASCII `"`. */
const DOUBLE_QUOTES = new RegExp(`[${DOUBLE_QUOTE_CHARS}]`, 'g');
/** Five BMP typographic single-quote/apostrophe variants folded 1:1 to ASCII `'`. */
const SINGLE_QUOTES = new RegExp(`[${SINGLE_QUOTE_CHARS}]`, 'g');
/** Six BMP typographic dash/minus variants folded 1:1 to ASCII `-` (excludes U+2015). */
const DASHES = new RegExp(`[${DASH_CHARS}]`, 'g');
/** All 18 BMP typographic quote and dash characters combined for single-pass 1:1 folding. */
const ALL_TYPOGRAPHIC = new RegExp(
  `[${DOUBLE_QUOTE_CHARS}${SINGLE_QUOTE_CHARS}${DASH_CHARS}]`,
  'g',
);
const TYPOGRAPHIC_FOLD = new Map<string, string>([
  ...[...DOUBLE_QUOTE_CHARS].map((char) => [char, '"'] as const),
  ...[...SINGLE_QUOTE_CHARS].map((char) => [char, "'"] as const),
  ...[...DASH_CHARS].map((char) => [char, '-'] as const),
]);
/** A typographic dash immediately before a word at the start of text or after whitespace. */
const EXCLUSION_DASH = new RegExp(String.raw`(?:^|(?<=\s))[${DASH_CHARS}](?=[\p{L}\p{N}])`, 'gu');

/**
 * Remove whitespace and empty segments at both edges of one facet value. The service rejects
 * empty results and interior pipes.
 */
export function trimFacetEdges(value: string): string {
  const isEdge = (char: string | undefined) => char === '|' || char?.trim() === '';
  let start = 0;
  let end = value.length;
  while (start < end && isEdge(value[start])) start += 1;
  while (end > start && isEdge(value[end - 1])) end -= 1;
  return value.slice(start, end);
}

/**
 * Fold typographic double quotes (U+201C, U+201D, U+201E, U+201F, U+00AB, U+00BB, U+FF02) to ASCII
 * `"` (1 UTF-16 code unit → 1 UTF-16 code unit). Idempotent.
 */
export function foldDoubleQuotes(text: string): string {
  return text.replace(DOUBLE_QUOTES, '"');
}

/**
 * Fold typographic single quotes and apostrophes (U+2018, U+2019, U+201A, U+201B, U+FF07) to ASCII
 * `'` (1 UTF-16 code unit → 1 UTF-16 code unit). Leaves single guillemets (U+2039/U+203A) intact.
 * Idempotent.
 */
export function foldSingleQuotes(text: string): string {
  return text.replace(SINGLE_QUOTES, "'");
}

/**
 * Fold typographic dashes and minus (U+2010–U+2014, U+2212) to ASCII `-` (1 UTF-16 code unit →
 * 1 UTF-16 code unit). Leaves U+2015 (horizontal bar) intact. Idempotent.
 */
export function foldDashes(text: string): string {
  return text.replace(DASHES, '-');
}

/**
 * Fold all 18 BMP typographic double quotes, single quotes, and dashes from
 * {@link foldDoubleQuotes}, {@link foldSingleQuotes}, and {@link foldDashes} in one 1:1 pass
 * (1 UTF-16 code unit → 1 UTF-16 code unit, preserving string length and offsets). Idempotent.
 */
export function foldTypographicPunctuation(text: string): string {
  return text.replace(ALL_TYPOGRAPHIC, (char) => TYPOGRAPHIC_FOLD.get(char) ?? char);
}

/**
 * Rewrite typographic dashes (U+2010–U+2014, U+2212) directly before a letter or number at the
 * start of `text` or immediately after whitespace to ASCII `-`, leaving interior ranges
 * (`1939–1945`) and spaced dashes (`A — B`) unchanged. Idempotent.
 */
export function normalizeExclusionDashes(text: string): string {
  return text.replace(EXCLUSION_DASH, '-');
}

/**
 * `value` with its HTML character references decoded — named (`&hellip;`), decimal (`&#8217;`),
 * and hex (`&#xA0;`). One pass: `&amp;lt;` becomes `&lt;`, never `<`. Only references closed by
 * `;` are decoded, so plain text such as `a=1&copy=2` or `&c.` stays as written.
 */
export function decodeText(value: string): string {
  return decodeHTMLStrict(value);
}

/** An `href` resolved against www.loc.gov, kept only when it is an http(s) or mailto link. */
function linkTarget(tag: string): string | undefined {
  const match = HREF.exec(tag);
  const href = decodeText(match?.[1] ?? match?.[2] ?? match?.[3] ?? '');
  if (!href || !URL.canParse(href, LOC_ORIGIN)) return;
  const url = new URL(href, LOC_ORIGIN);
  return LINK_PROTOCOLS.has(url.protocol) ? url.href : undefined;
}

/**
 * Plain text of an HTML fragment: tags removed, character references decoded once, every run of
 * whitespace (line breaks and no-break spaces included) collapsed to one space. A link keeps its
 * target as an absolute URL after its text — `Copyright (https://www.loc.gov/legal/)` — unless the
 * text already is that URL. A `<` that opens no tag (`1866-<1899>`) is text.
 *
 * One forward pass: each `<` that opens a tag is closed by the next `>`, and once no `>` follows,
 * the rest is text, so no character is scanned twice.
 */
export function htmlToText(html: string): string {
  const parts: string[] = [];
  let link: { url: string; from: number } | undefined;
  let i = 0;
  for (;;) {
    let lt = html.indexOf('<', i);
    while (lt !== -1 && !TAG_START.test(html.charAt(lt + 1))) lt = html.indexOf('<', lt + 1);
    const gt = lt === -1 ? -1 : html.indexOf('>', lt + 1);
    if (gt === -1) {
      parts.push(decodeText(html.slice(i)));
      break;
    }
    parts.push(decodeText(html.slice(i, lt)));
    const tag = html.slice(lt + 1, gt);
    if (LINK_OPEN.test(tag)) {
      const url = linkTarget(tag);
      link = url ? { url, from: parts.length } : undefined;
    } else if (LINK_CLOSE.test(tag) && link) {
      const text = parts.slice(link.from).join('').trim();
      if (text !== link.url) parts.push(` (${link.url})`);
      link = undefined;
    } else if (BREAK_TAG.test(tag)) {
      parts.push(' ');
    }
    i = gt + 1;
  }
  return parts.join('').replace(/\s+/g, ' ').trim();
}
