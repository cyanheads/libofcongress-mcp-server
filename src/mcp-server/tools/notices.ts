/**
 * @fileoverview Response notices shared by the LOC tools — a writer that keeps every notice one
 * response raises, and the shared disclosures for a capped `limit`, a clamped BCE `date_start`, and
 * a partial search response.
 * @module mcp-server/tools/notices
 */

import type { Context } from '@cyanheads/mcp-ts-core';
import { escapeMarkdownInline } from '@cyanheads/mcp-ts-core/utils';

/** Render a notice as quoted literal text without changing its structured value. */
export function renderNotice(value: string | undefined): string {
  return value === undefined
    ? ''
    : escapeMarkdownInline(value)
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n');
}

/**
 * Returns a writer that adds `text` to this response's `notice`. `ctx.enrich.notice` (and
 * `ctx.enrich.truncated`, which also writes `notice`) keeps only the last write, so a handler with
 * more than one notice source routes every one through a single writer: each sentence survives,
 * space-joined in the order raised. Create one writer per handler call.
 */
export function noticeWriter(ctx: Context): (text: string) => void {
  const parts: string[] = [];
  return (text) => {
    parts.push(text);
    ctx.enrich.notice(parts.join(' '));
  };
}

/**
 * Discloses a paged `limit` above the per-call cap: the page holds `cap` results and page numbers
 * count `cap`-result pages. Names the next page only when one follows.
 */
export function pageSizeClampNotice(
  requested: number,
  cap: number,
  page: number,
  hasNext: boolean,
): string {
  const clamp = `Requested limit ${requested} exceeds the per-call cap of ${cap}; this page holds up to ${cap} results, and page numbers count ${cap}-result pages.`;
  return hasNext
    ? `${clamp} Request page ${page + 1} with limit ${cap} for the next results.`
    : clamp;
}

/** Discloses a negative `date_start` (BCE) sent to LOC as `0000`. */
export function bceStartClampNotice(dateStart: number | string): string {
  return `date_start (${dateStart}) is before year 0; the Library of Congress cannot filter BCE years, so the range start was sent as 0000.`;
}

/**
 * Discloses a partial LOC response (`options.is_partial === true`): counts are lower bounds, rows
 * may be missing, and `has_next: false` does not prove the end. Notes facet impact when requested.
 */
export function partialResultsNotice(includeFacets = false): string {
  const base =
    'This response is partial because part of the Library of Congress index did not finish in time: total and pages are lower bounds, rows may be missing,';
  return includeFacets
    ? `${base} has_next: false does not prove the end of the results, returned facet counts may be low, and any facet list LOC omitted is absent.`
    : `${base} and has_next: false does not prove the end of the results.`;
}
