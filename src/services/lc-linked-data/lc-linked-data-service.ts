/**
 * @fileoverview LC Linked Data service — wraps id.loc.gov for LCSH subject heading lookups.
 * @module services/lc-linked-data/lc-linked-data-service
 */

import type { Context } from '@cyanheads/mcp-ts-core';
import type { AppConfig } from '@cyanheads/mcp-ts-core/config';
import { serviceUnavailable, validationError } from '@cyanheads/mcp-ts-core/errors';
import type { StorageService } from '@cyanheads/mcp-ts-core/storage';
import { getServerConfig } from '@/config/server-config.js';
import {
  LOC_CALL_BUDGET_MS,
  readText,
  retryWithinBudget,
  UPSTREAM_UNAVAILABLE,
} from '@/services/http.js';
import {
  foldSingleQuotes,
  foldTypographicPunctuation,
  normalizeExclusionDashes,
} from '@/services/loc-api/loc-text.js';
import type { LcExactSubjectMatch, LcSubjectHeading } from './types.js';

/** The subject-scoped suggest endpoint: every hit is an `/authorities/subjects/` record. */
const SUGGEST2_URL = 'https://id.loc.gov/authorities/subjects/suggest2/';

const UPSTREAM = 'The Library of Congress subject heading service';

/**
 * Fixed initial window eligible for exact-label promotion. Keyword ranking can put the exact
 * heading past a small limit (`civil war` → `Civil war` near 10th). Keeping this window independent
 * of limit makes every page a slice of the same ordering.
 */
const MIN_SUGGEST_COUNT = 50;

/** Top left-anchored hits inspected at `offset === 0` for exact authorized/variant-label matches. */
const EXACT_MATCH_COUNT = 10;

/** One hit of a suggest2 page. Only the fields this service reads are typed. */
interface Suggest2Hit {
  /**
   * The authorized heading. A left-anchored cross-reference matches on a variant, so its
   * `suggestLabel` reads `<variant> (USE <heading>)` while `aLabel` is the heading itself.
   */
  aLabel?: string;
  uri?: string;
  /** Matched variant label (or `""` when unused; can also be populated on authorized-label hits). */
  vLabel?: string;
}

/**
 * A suggest2 page: `{ q, count, pagesize, start, sortmethod, searchtype, directory, hits[] }`.
 * `count` is the total number of matching subject authority records, not the page size.
 */
interface Suggest2Page {
  count: number;
  hits: Suggest2Hit[];
}

/** Outcome of a subject-heading search. */
export interface SubjectSuggestResult {
  /** Exact authorized-label then variant-label matches from the top left-anchored hits (`offset === 0`). */
  exactMatches?: LcExactSubjectMatch[];
  /** Set when the parallel exact-match lookup failed while the keyword search still answered. */
  exactMatchesUnavailable?: true;
  /** Upstream total of matching subject entries, including preceding pages. */
  matchCount: number;
  /** Position of the next page in the consistently ordered upstream entries. */
  nextOffset?: number;
  /** LCSH subject headings in the requested window of the consistently ordered entries. */
  subjects: LcSubjectHeading[];
}

type ExactOutcome = { ok: true; page: Suggest2Page } | { ok: false; error: unknown };

/**
 * Extracts exact authorized-label matches first, then exact non-empty `vLabel` matches, each in
 * LOC's order, deduplicated to one entry per `uri` (`aLabel` wins without `matched_variant`).
 */
function extractExactMatches(hits: Suggest2Hit[], wanted: string): LcExactSubjectMatch[] {
  const seen = new Set<string>();
  const matches: LcExactSubjectMatch[] = [];
  for (const hit of hits) {
    if (!hit.aLabel || !hit.uri || seen.has(hit.uri)) continue;
    if (foldTypographicPunctuation(hit.aLabel).toLowerCase() === wanted) {
      seen.add(hit.uri);
      matches.push({ label: hit.aLabel, uri: hit.uri });
    }
  }
  for (const hit of hits) {
    if (!hit.aLabel || !hit.uri || typeof hit.vLabel !== 'string' || !hit.vLabel) continue;
    if (seen.has(hit.uri)) continue;
    if (foldTypographicPunctuation(hit.vLabel).toLowerCase() === wanted) {
      seen.add(hit.uri);
      matches.push({ label: hit.aLabel, uri: hit.uri, matched_variant: hit.vLabel });
    }
  }
  return matches;
}

export class LcLinkedDataService {
  private readonly userAgent: string;

  constructor(_config: AppConfig, _storage: StorageService) {
    const serverConfig = getServerConfig();
    this.userAgent = serverConfig.userAgent;
  }

  /**
   * Search LCSH subject headings. A keyword search ranks base headings such as
   * `World War, 1939-1945` at or near the top; a partial word (`aerial photog`) matches nothing by
   * keyword, so a zero-hit keyword search is retried once left-anchored. Both requests share the
   * call's one time budget. Typographic dashes directly before a word at the start of `query` or
   * after whitespace normalize to ASCII `-` before sending; an exact label in the initial
   * {@link MIN_SUGGEST_COUNT} entries (compared with BMP typographic quotes and dashes folded on
   * both sides) is promoted before taking any requested slice; offset is zero-based across that
   * fixed ordering.
   */
  async searchSubjects(
    query: string,
    limit: number,
    ctx: Context,
    offset = 0,
  ): Promise<SubjectSuggestResult> {
    const normalizedQuery = normalizeExclusionDashes(query);
    const trimmed = normalizedQuery.trim();
    const wanted = foldTypographicPunctuation(trimmed).toLowerCase();
    const deadlineAt = Date.now() + LOC_CALL_BUDGET_MS;
    /**
     * Reordering the fixed initial window never changes its membership. Later raw offsets can
     * therefore be fetched directly; offsets inside it must slice the same permutation every time.
     */
    const start = offset < MIN_SUGGEST_COUNT ? 0 : offset;
    const count = start === 0 ? Math.min(250, Math.max(MIN_SUGGEST_COUNT, offset + limit)) : limit;
    let searchtype: 'keyword' | undefined = 'keyword';

    // At offset 0 (except wildcard and leading exclusion), inspect the top 10 left-anchored hits
    // in parallel so exact authorized and variant labels surface even when ranked past 50.
    // Typographic single quotes fold to `'` on this lookup's `q` only, because id.loc.gov
    // left-anchored search misranks variant matches on curly apostrophes.
    const shouldLookupExact =
      offset === 0 && trimmed !== '' && trimmed !== '*' && !trimmed.startsWith('-');
    const exactQuery = shouldLookupExact ? foldSingleQuotes(normalizedQuery) : normalizedQuery;
    const exactQueryChanged = exactQuery !== normalizedQuery;
    let exactController: AbortController | undefined;
    let exactOutcome: Promise<ExactOutcome> | undefined;

    const keywordPromise = this.suggest(
      { q: normalizedQuery, searchtype, count, offset: start },
      ctx,
      deadlineAt,
    );

    if (shouldLookupExact) {
      exactController = new AbortController();
      exactOutcome = this.suggest(
        { q: exactQuery, count: EXACT_MATCH_COUNT, offset: 0 },
        ctx,
        deadlineAt,
        AbortSignal.any([ctx.signal, exactController.signal]),
      ).then(
        (exactPage): ExactOutcome => ({ ok: true, page: exactPage }),
        (error: unknown): ExactOutcome => ({ ok: false, error }),
      );
    }

    let page: Suggest2Page;
    try {
      page = await keywordPromise;
    } catch (error) {
      exactController?.abort(error);
      throw error;
    }

    let settledExact: ExactOutcome | undefined;
    let exactMatches: LcExactSubjectMatch[] | undefined;
    if (exactOutcome) {
      settledExact = await exactOutcome;
      if (ctx.signal.aborted) {
        throw (
          ctx.signal.reason ??
          (settledExact.ok ? new DOMException('Request aborted', 'AbortError') : settledExact.error)
        );
      }
      if (settledExact.ok) {
        const found = extractExactMatches(settledExact.page.hits, wanted);
        if (found.length > 0) exactMatches = found;
      }
    }

    if (page.count === 0) {
      // Omitting `searchtype` selects the endpoint's left-anchored search. Reuse the parallel
      // lookup when its query matched unchanged and it already covers the full result (<= 10) or
      // failed (avoiding a duplicate failing request).
      searchtype = undefined;
      if (settledExact && !exactQueryChanged && !settledExact.ok) throw settledExact.error;
      page =
        settledExact?.ok && !exactQueryChanged && settledExact.page.count <= EXACT_MATCH_COUNT
          ? settledExact.page
          : await this.suggest({ q: normalizedQuery, count, offset: start }, ctx, deadlineAt);
    }
    const exactMatchesUnavailable = settledExact !== undefined && !settledExact.ok;

    const hits = [...page.hits];
    if (start === 0) {
      const exact = hits
        .slice(0, MIN_SUGGEST_COUNT)
        .findIndex(
          (hit) =>
            hit.aLabel !== undefined &&
            foldTypographicPunctuation(hit.aLabel).toLowerCase() === wanted,
        );
      if (exact > 0) hits.unshift(...hits.splice(exact, 1));
    }
    const end = Math.min(offset + limit, page.count);
    /**
     * An offset inside the first 50 can request a 250-entry window crossing suggest2's cap.
     * Fetch only its raw suffix, under the same deadline and cancellation signal.
     */
    if (end > start + count) {
      const suffix = await this.suggest(
        { q: normalizedQuery, searchtype, count: end - start - count, offset: start + count },
        ctx,
        deadlineAt,
      );
      hits.push(...suffix.hits);
    }
    const entries = hits.slice(offset - start, offset - start + limit);
    const subjects: LcSubjectHeading[] = [];
    for (const hit of entries) {
      // `aLabel` is the authorized heading — the value the item search's subject filter accepts.
      if (hit.aLabel && hit.uri) subjects.push({ label: hit.aLabel, uri: hit.uri });
    }
    const nextOffset = offset + entries.length;
    return {
      subjects,
      matchCount: page.count,
      ...(entries.length > 0 && nextOffset < page.count && { nextOffset }),
      ...(exactMatches !== undefined && { exactMatches }),
      ...(exactMatchesUnavailable && { exactMatchesUnavailable: true as const }),
    };
  }

  private async suggest(
    params: { q: string; searchtype?: 'keyword' | undefined; count: number; offset: number },
    ctx: Context,
    deadlineAt: number,
    signal?: AbortSignal,
  ): Promise<Suggest2Page> {
    const qs = new URLSearchParams({
      q: params.q,
      ...(params.searchtype && { searchtype: params.searchtype }),
      count: String(params.count),
      ...(params.offset > 0 && { offset: String(params.offset + 1) }),
    });
    const url = `${SUGGEST2_URL}?${qs}`;
    ctx.log.debug('LC Linked Data subject suggest', { url });

    // Retry only raw network faults. A rejected query or an HTTP outage fails immediately.
    const data = await retryWithinBudget(
      async ({ signal }) => {
        const response = await fetch(url, {
          headers: { 'User-Agent': this.userAgent, Accept: 'application/json' },
          signal,
        });
        if (response.status === 400) {
          throw validationError('LC Linked Data rejected the subject query.', {
            reason: 'invalid_query',
            field: 'query',
            status: response.status,
          });
        }
        if (!response.ok) {
          // The request `url` carries the caller's query in its string — withhold it from error
          // data (it stays in the debug log above), matching the loc-api service's no-internal-URL
          // invariant. Bare status is safe.
          throw serviceUnavailable(`LC Linked Data returned HTTP ${response.status}`, {
            status: response.status,
            reason: UPSTREAM_UNAVAILABLE,
          });
        }
        const text = await readText(response, signal);
        if (/^\s*<(!DOCTYPE\s+html|html[\s>])/i.test(text)) {
          throw serviceUnavailable('LC Linked Data returned HTML — temporarily unavailable.', {
            reason: UPSTREAM_UNAVAILABLE,
          });
        }
        return JSON.parse(text) as unknown;
      },
      {
        ctx,
        operation: 'lc-linked-data-suggest',
        deadlineAt,
        upstream: UPSTREAM,
        ...(signal !== undefined && { signal }),
      },
    );

    if (!isSuggest2Page(data)) {
      throw serviceUnavailable(`${UPSTREAM} returned an unexpected response.`, {
        reason: UPSTREAM_UNAVAILABLE,
      });
    }
    return data;
  }
}

function isSuggest2Page(data: unknown): data is Suggest2Page {
  if (typeof data !== 'object' || data === null) return false;
  const page = data as Record<string, unknown>;
  return typeof page.count === 'number' && Array.isArray(page.hits);
}

// --- Init/accessor pattern ---

let _service: LcLinkedDataService | undefined;

export function initLcLinkedDataService(config: AppConfig, storage: StorageService): void {
  _service = new LcLinkedDataService(config, storage);
}

export function getLcLinkedDataService(): LcLinkedDataService {
  if (!_service) {
    throw new Error(
      'LcLinkedDataService not initialized — call initLcLinkedDataService() in setup()',
    );
  }
  return _service;
}
