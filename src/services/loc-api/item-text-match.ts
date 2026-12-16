/**
 * @fileoverview Search page-indexed OCR in item order, independently of the listed page window.
 * @module services/loc-api/item-text-match
 */

import { setImmediate } from 'node:timers/promises';
import { matchPageText } from './page-text-match.js';
import type { LocItemDetail } from './types.js';

/** Maximum number of matching pages returned at each offset. */
export const MATCH_PAGE_LIMIT = 10;
const CONCURRENCY = 3;

/** An addressable resource and the same URL mapping used to list its pages. */
export type ItemVolume = {
  url: string;
  /** Listed page groups; 0 for an unpaged transcription resource carried only to emit skip guidance. */
  count: number;
  source: unknown;
  pageUrl: (sequence: number) => string;
  /** True when the resource carries a whole-document TEI transcription readable via `get_newspaper_page`. */
  hasTranscription?: boolean;
};

function skipNotice(url: string, reason: string, transcriptionUrl?: string): string {
  const base = `Skipped ${url} — ${reason}`;
  return transcriptionUrl
    ? `${base} This resource has a document transcription; pass page_url ${transcriptionUrl} to libofcongress_get_newspaper_page (with match to search it).`
    : base;
}

type IndexRead = (url: string) => Promise<{ body: string } | { miss: 'unavailable' }>;
type Scan = {
  volumes: ItemVolume[];
  pageTotal: number;
  match: string;
  offset: number;
  signal: AbortSignal;
  deadlineAt: number;
  read: IndexRead;
};

/** Reject the entire file on one bad mapping. Integer property keys enumerate in sequence order. */
function parseIndex(body: string, count: number) {
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch (error) {
    if (error instanceof SyntaxError) return;
    throw error;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  const entries: { sequence: number; text: string }[] = [];
  const fields: [string, unknown][] = Object.entries(data);
  for (const [key, value] of fields) {
    const sequence = Number(key);
    if (
      !Number.isInteger(sequence) ||
      sequence < 1 ||
      sequence > count ||
      String(sequence) !== key ||
      !value ||
      typeof value !== 'object' ||
      !('fulltext' in value) ||
      typeof value.fulltext !== 'string'
    )
      return;
    entries.push({ sequence, text: value.fulltext });
  }
  return entries.length ? entries : undefined;
}

async function loadIndex(source: unknown, read: IndexRead) {
  if (source === undefined || source === null || source === '')
    return { reason: 'LOC lists no page text index.', retryable: false };
  const invalid = { reason: 'LOC lists no usable page text index URL.', retryable: false };
  if (typeof source !== 'string') return invalid;
  const url = URL.parse(source.startsWith('//') ? `https:${source}` : source);
  if (
    url?.origin !== 'https://tile.loc.gov' ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    !url.pathname.endsWith('.json')
  )
    return invalid;
  const file = await read(url.href);
  return 'miss' in file
    ? { reason: 'The index could not be read in this call. Please retry.', retryable: true }
    : file;
}

/** A missing count means no page was searched. Each page URL comes from the item page listing. */
export async function matchItemText({
  volumes,
  pageTotal,
  match,
  offset,
  signal,
  deadlineAt,
  read,
}: Scan) {
  const matchNotices: string[] = [];
  const matches: NonNullable<LocItemDetail['text_matches']> = [];
  let total = 0;
  let occurrences = 0;
  let scanned = 0;
  // A recovered volume can renumber every matching page after it.
  let matchesBeforeGap: number | undefined;
  if (!volumes.length) matchNotices.push('This item has no addressable pages to search.');
  // Hold at most one batch of index bodies. Process them in catalog order, even on a slow first read.
  for (let i = 0; i < volumes.length; i += CONCURRENCY) {
    signal.throwIfAborted();
    const batch = await Promise.all(
      volumes.slice(i, i + CONCURRENCY).map(async (volume) => ({
        ...volume,
        file:
          volume.count === 0
            ? { reason: 'this resource has no listed pages.', retryable: false }
            : await loadIndex(volume.source, read),
      })),
    );
    signal.throwIfAborted();
    for (const { url, count, pageUrl, hasTranscription, file } of batch) {
      const transcriptionUrl = hasTranscription ? pageUrl(1) : undefined;
      if ('reason' in file) {
        if (file.retryable) matchesBeforeGap ??= total;
        matchNotices.push(skipNotice(url, file.reason, transcriptionUrl));
        continue;
      }
      if (Date.now() >= deadlineAt) {
        matchesBeforeGap ??= total;
        matchNotices.push(skipNotice(url, 'the call ran out of time.', transcriptionUrl));
        continue;
      }
      const entries = parseIndex(file.body, count);
      if (!entries) {
        matchNotices.push(
          skipNotice(url, "cannot map the text index to this resource's pages.", transcriptionUrl),
        );
        continue;
      }
      let done = 0;
      for (const { sequence, text } of entries) {
        // Yield between stretches of synchronous OCR work to observe an in-flight cancellation.
        if (done && done % 64 === 0) await setImmediate();
        signal.throwIfAborted();
        if (Date.now() >= deadlineAt) break;
        const found = matchPageText(text, match);
        done++;
        if (!found.matchCount) continue;
        occurrences += found.matchCount;
        total++;
        if (total <= offset || matches.length === MATCH_PAGE_LIMIT) continue;
        const page_url = pageUrl(sequence);
        matches.push({
          page_url,
          sequence,
          match_count: found.matchCount,
          passages: found.passages,
        });
        if (found.cut)
          matchNotices.push(
            `Showing ${found.passages.length} passages for ${page_url}. For more, call libofcongress_get_newspaper_page with that page_url, the same match and match_offset 0. Page text may differ from the index.`,
          );
      }
      scanned += done;
      if (done < count) {
        if (done < entries.length) matchesBeforeGap ??= total;
        const why =
          done < entries.length
            ? 'The call ran out of time.'
            : 'LOC supplied text for only part of this resource.';
        matchNotices.push(`Scanned ${done} of ${count} pages of ${url}. ${why}`);
      }
    }
  }
  const next = offset + matches.length;
  if (matchesBeforeGap !== undefined) {
    if (next >= total)
      matchNotices.push(
        `Retry with match_offset ${next} and the same match to check for more pages.`,
      );
    if (matchesBeforeGap < total)
      matchNotices.push(
        'Recovering an earlier volume can shift matching page offsets. Restart at match_offset 0 for complete coverage.',
      );
  }
  if (!scanned) return { matchNotices };
  if (scanned < pageTotal) matchNotices.push('Counts cover only the pages scanned.');
  if (!total)
    matchNotices.push('No matches in the scanned pages. Try another spelling or fewer words.');
  else if (matchesBeforeGap === undefined && offset >= total)
    matchNotices.push(
      `match_offset ${offset} is past the last matching page. Use a match_offset from 0 to ${total - 1}.`,
    );
  return {
    match_count: occurrences,
    match_page_total: total,
    text_matches: matches,
    ...(next < total && { next_match_offset: next }),
    ...(matchNotices.length && { matchNotices }),
  };
}
