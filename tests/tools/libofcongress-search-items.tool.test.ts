/**
 * @fileoverview Tests for libofcongress_search_items tool.
 * @module tests/tools/libofcongress-search-items.tool.test
 */

import { z } from '@cyanheads/mcp-ts-core';
import { config } from '@cyanheads/mcp-ts-core/config';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import {
  createInMemoryStorage,
  createMockContext,
  getEnrichment,
  runToolContract,
} from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { locSearchItems } from '@/mcp-server/tools/definitions/libofcongress-search-items.tool.js';
import { type DateBound, resolveDateRange, yearBound } from '@/services/loc-api/date-range.js';
import { initLocApiService } from '@/services/loc-api/loc-api-service.js';
import { subjectFacetTerms } from '@/services/loc-api/subject-terms.js';
import {
  COBB_PHOTO_SEARCH,
  CODED_DATE_SEARCH,
  COSMOS_000107_SEARCH,
  IDENTITY_SHAPES_SEARCH,
  LINCOLN_GETTYSBURG_1863_SEARCH,
  SANBORN_09294_SEARCH,
} from '../fixtures/loc-items.js';
import { LANGE_PHOTOS_1936_SEARCH, POSTERS_PHOTOS_SEARCH } from '../fixtures/loc-subjects.js';
import { JAZZ_ENTITY_ROWS } from '../fixtures/loc-text.js';
import { serveByHost } from '../helpers/loc-fetch.js';
import {
  contentText,
  contractRecovery,
  renderedContentText,
  structured,
  wireError,
} from '../helpers/tool-result.js';

/** Minimal mock search response from the LOC JSON API */
function makeSearchResponse(overrides: { results?: object[]; pagination?: object } = {}) {
  return JSON.stringify({
    results: overrides.results ?? [
      {
        id: 'https://www.loc.gov/item/2009632251/',
        title: 'Test Photo',
        date: '1920',
        description: 'A test description',
        original_format: ['photo'],
        url: 'https://www.loc.gov/item/2009632251/',
      },
    ],
    pagination: overrides.pagination ?? {
      total: 1,
      perpage: 25,
      pages: 1,
      page: 1,
    },
  });
}

/** The `dates` value resolveDateRange gives for a range the test expects to be valid. */
function resolvedDates(start: DateBound | undefined, end: DateBound | undefined) {
  const range = resolveDateRange(start, end);
  if (!range.ok) throw new Error(range.message);
  return range.dates;
}

/** Return a fetch stub that resolves a single response body */
function mockFetch(body: string, status = 200) {
  return vi.fn().mockResolvedValue(
    new Response(body, {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

describe('locSearchItems upstream text (#65)', () => {
  beforeEach(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unmocked fetch'));
    initLocApiService(config, await createInMemoryStorage());
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('decodes the captured descriptions on both surfaces', async () => {
    serveByHost({
      'www.loc.gov': { results: JAZZ_ENTITY_ROWS, pagination: { of: 3, perpage: 25, pages: 1 } },
    });
    const result = await runToolContract(locSearchItems, { query: 'jazz' });
    const items = structured(result).items as Array<{ description: string }>;
    expect(items[1]!.description).toContain('entitled “I Hate Jazz” and');
    expect(contentText(result)).toContain('entitled “I Hate Jazz” and');
    expect(contentText(result)).toContain('the birthday of Stèphane Grappelli');
    expect(JSON.stringify(structured(result))).not.toMatch(
      /&(?:[A-Za-z][A-Za-z0-9]*|#\d+|#[xX][0-9A-Fa-f]+);/,
    );
  });

  it('escapes markup in catalog text in content[] only, and keeps identifiers and URLs as sent', async () => {
    serveByHost({
      'www.loc.gov': {
        results: [
          {
            id: 'https://www.loc.gov/item/2009632251/',
            title: '&lt;b&gt;Bold&lt;/b&gt; title, 1866-<1899>',
            date: 'c1915 <Feb.>',
            description: ['1. Line one\r\nline two &amp;lt;i&amp;gt;'],
            original_format: ['photo_print'],
            url: 'https://www.loc.gov/item/2009632251/',
          },
        ],
        pagination: { of: 1, perpage: 25, pages: 1 },
        facets: [{ type: 'subject', filters: [{ value: 'arts &lt;b&gt;', count: 2 }] }],
      },
    });
    const result = await runToolContract(locSearchItems, { query: 'bold', include_facets: true });
    expect(structured(result)).toMatchObject({
      items: [
        {
          id: '2009632251',
          title: '<b>Bold</b> title, 1866-<1899>',
          date: 'c1915 <Feb.>',
          description: '1. Line one\r\nline two &lt;i&gt;',
          format: 'photo_print',
        },
      ],
      subject_facets: [{ value: 'arts <b>', count: 2 }],
    });
    const text = contentText(result);
    expect(text).toContain('\n## \\<b>Bold\\</b> title, 1866-<1899>\n');
    expect(text).toContain('**Date:** c1915 \\<Feb.>');
    expect(text).toContain('**Format:** photo_print');
    expect(renderedContentText(result)).toContain('1. Line one\nline two &lt;i&gt;');
    expect(text).toContain('**Top subjects:** arts \\<b> (2)');
    expect(text).toContain('**ID:** 2009632251');
    expect(text).toContain('**URL:** https://www.loc.gov/item/2009632251/');
  });
});

describe('locSearchItems', () => {
  beforeEach(async () => {
    // A test that forgets its stub fails here instead of reaching LOC, which blocks for an hour.
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('unmocked fetch')));
    // Reset rate-limit state by re-initializing the service
    const storage = await createInMemoryStorage();
    initLocApiService(config, storage);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('registers as libofcongress_search_items with the title Search LOC Items (#49)', () => {
    expect(locSearchItems.name).toBe('libofcongress_search_items');
    expect(locSearchItems.title).toBe('Search LOC Items');
  });

  it.each([
    ['relevance', 1, 25, 200, false],
    ['date', 1, 25, 200, true],
    ['date_desc', 9, 1000, 404, true],
  ] as const)(
    'discloses %s on both surfaces at page %i',
    async (sort, page, limit, status, empty) => {
      const fetchSpy = mockFetch(makeSearchResponse(empty ? { results: [] } : {}), status);
      vi.stubGlobal('fetch', fetchSpy);
      const result = await runToolContract(locSearchItems, {
        query: '*',
        sort,
        page,
        limit,
        collection_slug: 'aaron-copland',
        format: 'photo',
        date_start: 1863,
        date_end: 1863,
      });
      expect(result.isError).not.toBe(true);
      expect(structured(result)).toMatchObject({
        effectiveSort: sort,
        effectiveQuery: '*',
        effectiveCollectionSlug: 'aaron-copland',
      });
      expect(contentText(result)).toContain(sort);
      expect(contentText(result)).toContain('*');
      const url = new URL(String(fetchSpy.mock.calls[0]![0]));
      expect(url.searchParams.get('sb')).toBe(sort === 'relevance' ? null : sort);
      expect(url.searchParams.get('c')).toBe(limit > 250 ? '250' : String(limit));
      expect(url.searchParams.get('sp')).toBe(String(page));
      if (empty) expect(structured(result).items).toEqual([]);
    },
  );

  it('rejects invalid sort before making a request', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    // Widen only the test driver's input so the real schema sees malformed client data.
    const result = await runToolContract<Parameters<typeof runToolContract>[0]>(locSearchItems, {
      query: '*',
      sort: 'title',
    });
    expect(wireError(result).data?.reason).toBe('invalid_arguments');
    expect(contentText(result)).toContain('sort');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns items and pagination for a basic keyword search', async () => {
    vi.stubGlobal('fetch', mockFetch(makeSearchResponse()));
    const ctx = createMockContext({ errors: locSearchItems.errors });
    const input = locSearchItems.input.parse({ query: 'civil war photos' });
    const result = await locSearchItems.handler(input, ctx);

    expect(result.items).toHaveLength(1);
    expect(result.items[0]!.id).toBe('2009632251');
    expect(result.items[0]!.title).toBe('Test Photo');
    expect(result.total).toBe(1);
    expect(result.page).toBe(1);
    expect(result.has_next).toBe(false);
    // Enrichment echoes query and total for both structuredContent and content[] clients
    const enrichment = getEnrichment(ctx);
    expect(enrichment.effectiveQuery).toBe('civil war photos');
    expect(enrichment.totalCount).toBe(1);
  });

  it('populates enrichment.notice and returns empty items on zero results', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch(
        makeSearchResponse({ results: [], pagination: { total: 0, perpage: 25, pages: 0 } }),
      ),
    );
    const ctx = createMockContext({ errors: locSearchItems.errors });
    const input = locSearchItems.input.parse({ query: 'xyzzy_no_match_expected' });
    const result = await locSearchItems.handler(input, ctx);

    expect(result.items).toHaveLength(0);
    expect(result.total).toBe(0);
    expect(result.has_next).toBe(false);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.notice).toBeDefined();
    expect(enrichment.notice).toContain('xyzzy_no_match_expected');
    expect(enrichment.effectiveQuery).toBe('xyzzy_no_match_expected');
    expect(enrichment.totalCount).toBe(0);
  });

  it('enriches totalCount 0 when upstream reports a nonzero total with empty results', async () => {
    // LOC returns pagination.total: 1 with results: [] for some no-match queries. The enriched
    // totalCount must agree with the returned total (0), not the raw upstream count.
    vi.stubGlobal(
      'fetch',
      mockFetch(
        makeSearchResponse({ results: [], pagination: { total: 1, perpage: 25, pages: 0 } }),
      ),
    );
    const ctx = createMockContext({ errors: locSearchItems.errors });
    const input = locSearchItems.input.parse({ query: 'zzzz_no_such_item_abcdef' });
    const result = await locSearchItems.handler(input, ctx);

    expect(result.items).toHaveLength(0);
    expect(result.total).toBe(0);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.totalCount).toBe(0);
  });

  it('applies format filter — passes format slug in the URL', async () => {
    const fetchSpy = mockFetch(makeSearchResponse());
    vi.stubGlobal('fetch', fetchSpy);
    const ctx = createMockContext({ errors: locSearchItems.errors });
    const input = locSearchItems.input.parse({ query: 'maps', format: 'map' });
    await locSearchItems.handler(input, ctx);

    const calledUrl = (fetchSpy.mock.calls[0]![0] as string) ?? '';
    expect(calledUrl).toContain('/maps/');
  });

  it('applies date range filter in querystring', async () => {
    const fetchSpy = mockFetch(makeSearchResponse());
    vi.stubGlobal('fetch', fetchSpy);
    const ctx = createMockContext({ errors: locSearchItems.errors });
    const input = locSearchItems.input.parse({ query: 'war', date_start: 1920, date_end: 1945 });
    await locSearchItems.handler(input, ctx);

    const calledUrl = (fetchSpy.mock.calls[0]![0] as string) ?? '';
    expect(calledUrl).toContain('dates=1920%2F1945');
  });

  // The open-side fills are tabled in date-range.test.ts; these prove each lone bound reaches it.
  it('sends a lone date_end as the range resolveDateRange gives it (#60)', async () => {
    const fetchSpy = mockFetch(makeSearchResponse());
    vi.stubGlobal('fetch', fetchSpy);

    await runToolContract(locSearchItems, { query: 'map', date_end: 1550 });

    expect(new URL(fetchSpy.mock.calls[0]![0] as string).searchParams.get('dates')).toBe(
      resolvedDates(undefined, yearBound(1550)),
    );
  });

  it('sends a lone date_start as the range resolveDateRange gives it (#60)', async () => {
    const fetchSpy = mockFetch(makeSearchResponse());
    vi.stubGlobal('fetch', fetchSpy);

    await runToolContract(locSearchItems, { query: 'map', date_start: 1900 });

    expect(new URL(fetchSpy.mock.calls[0]![0] as string).searchParams.get('dates')).toBe(
      resolvedDates(yearBound(1900), undefined),
    );
  });

  it('rejects a lone date_start after the current year as invalid_date_range before any request (#60)', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const currentYear = new Date().getFullYear();

    const result = await runToolContract(locSearchItems, {
      query: 'map',
      date_start: currentYear + 4,
    });

    const error = wireError(result);
    const hint = contractRecovery(locSearchItems, 'invalid_date_range');
    expect(error).toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      data: {
        reason: 'invalid_date_range',
        field: 'date_start',
        date_start: currentYear + 4,
        current_year: currentYear,
        recovery: { hint },
      },
    });
    expect(error.message).toContain(String(currentYear));
    expect(contentText(result)).toContain(`Recovery: ${hint}`);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('applies subject and location facets in querystring, the dated heading as its facet term (#57)', async () => {
    const fetchSpy = mockFetch(makeSearchResponse());
    vi.stubGlobal('fetch', fetchSpy);
    const ctx = createMockContext({ errors: locSearchItems.errors });
    const input = locSearchItems.input.parse({
      query: 'photos',
      subject: 'World War, 1939-1945',
      location: 'oklahoma',
    });
    await locSearchItems.handler(input, ctx);

    expect(new URL(fetchSpy.mock.calls[0]![0] as string).searchParams.get('fa')).toBe(
      'subject:world war|location:oklahoma',
    );
  });

  // The rule is tabled at facetSegment (loc-api-service.test.ts); these prove each input reaches it.
  it.each([
    ['subject', { subject: 'United States--Oklahoma|Tulsa' }],
    ['location', { location: 'oklahoma|tulsa' }],
    ['contributor', { contributor: 'lange, dorothea|rothstein, arthur' }],
  ])(
    'refuses a %s value holding "|" before any request, naming the field on both surfaces',
    async (field, filter) => {
      const fetchSpy = vi.fn();
      vi.stubGlobal('fetch', fetchSpy);

      const result = await runToolContract(locSearchItems, { query: 'photos', ...filter });

      const error = wireError(result);
      const hint = contractRecovery(locSearchItems, 'invalid_filter_value');
      expect(error).toMatchObject({
        code: JsonRpcErrorCode.ValidationError,
        message: `The ${field} value cannot contain "|", which the Library of Congress reads as a separator between filters.`,
        data: { reason: 'invalid_filter_value', field, retryable: false, recovery: { hint } },
      });
      expect(renderedContentText(result)).toContain(`Recovery: ${hint}`);
      expect(fetchSpy).not.toHaveBeenCalled();
    },
  );

  it('strips empty subject/location strings (form-client payload)', async () => {
    const fetchSpy = mockFetch(makeSearchResponse());
    vi.stubGlobal('fetch', fetchSpy);
    const ctx = createMockContext({ errors: locSearchItems.errors });
    const input = locSearchItems.input.parse({ query: 'photos', subject: '', location: '' });
    await locSearchItems.handler(input, ctx);

    const calledUrl = (fetchSpy.mock.calls[0]![0] as string) ?? '';
    expect(calledUrl).not.toContain('fa=');
  });

  it('applies collection_slug — routes the search through the collection endpoint', async () => {
    const fetchSpy = mockFetch(makeSearchResponse());
    vi.stubGlobal('fetch', fetchSpy);
    const ctx = createMockContext({ errors: locSearchItems.errors });
    const input = locSearchItems.input.parse({
      query: 'correspondence',
      collection_slug: 'aaron-copland',
    });
    await locSearchItems.handler(input, ctx);

    const calledUrl = (fetchSpy.mock.calls[0]![0] as string) ?? '';
    expect(calledUrl).toContain('/collections/aaron-copland/');
    expect(calledUrl).not.toContain('/search/');
  });

  it('strips an empty collection_slug string (form-client payload)', async () => {
    const fetchSpy = mockFetch(makeSearchResponse());
    vi.stubGlobal('fetch', fetchSpy);
    const ctx = createMockContext({ errors: locSearchItems.errors });
    const input = locSearchItems.input.parse({ query: 'photos', collection_slug: '   ' });
    await locSearchItems.handler(input, ctx);

    const calledUrl = (fetchSpy.mock.calls[0]![0] as string) ?? '';
    expect(calledUrl).toContain('/search/');
    expect(calledUrl).not.toContain('/collections/');
    expect(getEnrichment(ctx).effectiveCollectionSlug).toBeUndefined();
  });

  it.each([
    [' a.b ', 'a.b', 'a.b'],
    ['...', '...', '...'],
    ['%2e', '%2e', '%252e'],
  ])('preserves collection slug %j as one path segment', async (collection_slug, slug, segment) => {
    const fetchSpy = mockFetch(makeSearchResponse());
    vi.stubGlobal('fetch', fetchSpy);
    const result = await runToolContract(locSearchItems, { query: '*', collection_slug });
    expect(new URL(String(fetchSpy.mock.calls[0]![0])).pathname).toBe(`/collections/${segment}/`);
    expect(structured(result).effectiveCollectionSlug).toBe(slug);
  });

  it.each([
    { collection_slug: '.' },
    { collection_slug: ' .. ', format: 'photo', page: 2 },
  ] as const)('rejects a dot segment before sending a search for %j', async (args) => {
    const fetchSpy = mockFetch(makeSearchResponse());
    vi.stubGlobal('fetch', fetchSpy);
    const result = await runToolContract(locSearchItems, { query: 'Pullman', ...args });
    expect(fetchSpy).not.toHaveBeenCalled();
    const hint = contractRecovery(locSearchItems, 'invalid_collection_slug');
    expect(hint).toContain('libofcongress_browse_collections');
    expect(wireError(result)).toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      data: {
        field: 'collection_slug',
        reason: 'invalid_collection_slug',
        retryable: false,
        recovery: { hint },
      },
    });
    expect(contentText(result)).toContain('collection_slug');
    expect(contentText(result)).toContain(`Recovery: ${hint}`);
  });

  it('echoes the applied collection scope in enrichment', async () => {
    vi.stubGlobal('fetch', mockFetch(makeSearchResponse()));
    const ctx = createMockContext({ errors: locSearchItems.errors });
    const input = locSearchItems.input.parse({
      query: 'correspondence',
      collection_slug: '  aaron-copland  ',
    });
    await locSearchItems.handler(input, ctx);

    expect(getEnrichment(ctx).effectiveCollectionSlug).toBe('aaron-copland');
  });

  it('names the collection scope in the empty-result notice', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch(
        makeSearchResponse({ results: [], pagination: { total: 0, perpage: 25, pages: 0 } }),
      ),
    );
    const ctx = createMockContext({ errors: locSearchItems.errors });
    const input = locSearchItems.input.parse({
      query: 'zzzz_no_match',
      collection_slug: 'aaron-copland',
    });
    await locSearchItems.handler(input, ctx);

    // A real collection with no matches must read differently from a bad slug, which 404s
    expect(String(getEnrichment(ctx).notice)).toContain('aaron-copland');
  });

  it('combines format + collection_slug upstream', async () => {
    const fetchSpy = mockFetch(makeSearchResponse());
    vi.stubGlobal('fetch', fetchSpy);
    const ctx = createMockContext({ errors: locSearchItems.errors });
    const input = locSearchItems.input.parse({
      query: 'letters',
      format: 'photo',
      collection_slug: 'aaron-copland',
    });

    const result = await locSearchItems.handler(input, ctx);
    expect(result.items).toHaveLength(1);
    const url = new URL(String(fetchSpy.mock.calls[0]![0]));
    expect(url.pathname).toBe('/collections/aaron-copland/');
    expect(url.searchParams.get('fa')).toBe('original-format:photo, print, drawing');
  });

  it('keeps the internal request URL out of a collection_not_found failure', async () => {
    vi.stubGlobal('fetch', mockFetch(JSON.stringify({ exception: 'not found' }), 404));
    const ctx = createMockContext({ errors: locSearchItems.errors });
    const input = locSearchItems.input.parse({ query: 'letters', collection_slug: 'nope-xyz9' });

    const err = (await Promise.resolve(locSearchItems.handler(input, ctx)).catch(
      (e: unknown) => e,
    )) as {
      message: string;
      data?: Record<string, unknown>;
    };
    // The built endpoint embeds the caller's query string; neither the service nor the tool may relay it
    expect(err.data).not.toHaveProperty('url');
    expect(JSON.stringify(err.data)).not.toContain('loc.gov');
    expect(err.message).not.toContain('loc.gov');
  });

  it('does not report a 404 as collection_not_found when no collection_slug was given', async () => {
    vi.stubGlobal('fetch', mockFetch(JSON.stringify({ exception: 'not found' }), 404));
    const ctx = createMockContext({ errors: locSearchItems.errors });
    const input = locSearchItems.input.parse({ query: 'letters' });

    const err = (await Promise.resolve(locSearchItems.handler(input, ctx)).catch(
      (e: unknown) => e,
    )) as {
      data?: Record<string, unknown>;
    };
    expect(err.data?.reason).not.toBe('collection_not_found');
  });

  it('computes has_next correctly for multi-page results', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch(
        makeSearchResponse({
          pagination: { total: 50, perpage: 25, pages: 2, page: 1 },
        }),
      ),
    );
    const ctx = createMockContext({ errors: locSearchItems.errors });
    const input = locSearchItems.input.parse({ query: 'test', page: 1 });
    const result = await locSearchItems.handler(input, ctx);
    expect(result.has_next).toBe(true);
    expect(result.pages).toBe(2);
  });

  it('throws on HTML response (rate-limited proxy page)', async () => {
    vi.stubGlobal('fetch', mockFetch('<!DOCTYPE html><html><body>Error</body></html>', 200));
    const ctx = createMockContext({ errors: locSearchItems.errors });
    const input = locSearchItems.input.parse({ query: 'test' });
    await expect(locSearchItems.handler(input, ctx)).rejects.toThrow();
  });

  it('format() renders title, ID, and URL in output text', () => {
    const output = locSearchItems.output.parse({
      items: [
        {
          id: 'loc.pnp.ppmsc.02404',
          title: 'Sample Photo',
          date: '1920',
          format: 'photo',
          is_item: true,
          url: 'https://www.loc.gov/item/loc.pnp.ppmsc.02404/',
        },
      ],
      total: 1,
      page: 1,
      pages: 1,
      has_next: false,
      subject_facets: [],
      location_facets: [],
    });
    const blocks = locSearchItems.format!(output);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]!.type).toBe('text');
    const text = (blocks[0] as { type: 'text'; text: string }).text;
    expect(text).toContain('loc.pnp.ppmsc.02404');
    expect(text).toContain('Sample Photo');
    expect(text).toContain('https://www.loc.gov/item/loc.pnp.ppmsc.02404/');
  });

  it('format() renders pagination summary even when items are empty', () => {
    const output = locSearchItems.output.parse({
      items: [],
      total: 0,
      page: 1,
      pages: 0,
      has_next: false,
      subject_facets: [],
      location_facets: [],
    });
    const blocks = locSearchItems.format!(output);
    const text = (blocks[0] as { type: 'text'; text: string }).text;
    // Pagination summary line must always be present (notice is in the enrichment trailer, not here)
    expect(text).toContain('Total:');
    expect(text).toContain('Page:');
  });

  it('format() renders sparse item — no date or format', () => {
    const output = locSearchItems.output.parse({
      items: [
        {
          id: 'sparse-id',
          title: 'Sparse Item',
          is_item: true,
          url: 'https://www.loc.gov/item/sparse-id/',
        },
      ],
      total: 1,
      page: 1,
      pages: 1,
      has_next: false,
      subject_facets: [],
      location_facets: [],
    });
    const blocks = locSearchItems.format!(output);
    const text = (blocks[0] as { type: 'text'; text: string }).text;
    expect(text).toContain('sparse-id');
    expect(text).toContain('Sparse Item');
  });

  it('returns real items served on a page beyond the computed count instead of discarding them (#33 Bug B)', async () => {
    // A page past the computed page count can still carry real items — LOC's `total` under-reports
    // the retrievable depth. The old "contradictory pagination" guard discarded these; it must not.
    vi.stubGlobal(
      'fetch',
      mockFetch(
        makeSearchResponse({
          results: [
            {
              id: 'https://www.loc.gov/item/2009632251/',
              title: 'Deep-page Item',
              url: 'https://www.loc.gov/item/2009632251/',
            },
          ],
          pagination: { total: 100, perpage: 25, pages: 4, page: 999 },
        }),
      ),
    );
    const ctx = createMockContext({ errors: locSearchItems.errors });
    const input = locSearchItems.input.parse({ query: 'test', page: 999 });
    const result = await locSearchItems.handler(input, ctx);

    // The served item is returned, not thrown away.
    expect(result.items).toHaveLength(1);
    expect(result.items[0]!.id).toBe('2009632251');
    // Pagination stays consistent: page never exceeds pages.
    expect(result.page).toBe(999);
    expect(result.pages).toBeGreaterThanOrEqual(result.page);
    // No false "no results on page 999" notice — the items are real.
    expect(getEnrichment(ctx).notice).toBeUndefined();
  });

  it('caps pages at the ~100k retrieval ceiling, discloses it, and still returns the served items (#33 Bug A)', async () => {
    // Live LOC shape: `of` is the item count, `total` the page count, no `pages` key. A ~1.78M-item
    // query spans ~17,800 pages, but LOC serves only the first ~100,000 items.
    vi.stubGlobal(
      'fetch',
      mockFetch(
        makeSearchResponse({
          results: [
            {
              id: 'https://www.loc.gov/item/2009632251/',
              title: 'Deep result within the ceiling',
              url: 'https://www.loc.gov/item/2009632251/',
            },
          ],
          pagination: { of: 1779931, total: 17800, perpage: 100, results: '24901 - 25000' },
        }),
      ),
    );
    const ctx = createMockContext({ errors: locSearchItems.errors });
    const input = locSearchItems.input.parse({ query: 'civil rights', limit: 100, page: 250 });
    const result = await locSearchItems.handler(input, ctx);

    expect(result.items).toHaveLength(1); // served item not discarded
    expect(result.total).toBe(1779931); // total reads from `of`, not the page count
    expect(result.pages).toBe(1000); // capped at 100000 / 100
    expect(result.has_next).toBe(true); // page 250 is within the retrievable ceiling
    const enrichment = getEnrichment(ctx);
    expect(enrichment.totalCount).toBe(1779931);
    expect(String(enrichment.notice)).toMatch(/100,000|partition/);
  });

  it('fails a 400 within the ceiling as upstream_unavailable carrying the status, on both surfaces (#86)', async () => {
    vi.stubGlobal('fetch', mockFetch('', 400));
    const result = await runToolContract(locSearchItems, {
      query: 'niche query',
      limit: 25,
      page: 8,
    });

    const error = wireError(result);
    const hint = contractRecovery(locSearchItems, 'upstream_unavailable');
    expect(error).toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      data: { reason: 'upstream_unavailable', status: 400, recovery: { hint } },
    });
    expect(contentText(result)).toContain(`Recovery: ${hint}`);
    expect(contentText(result)).not.toContain('out of range');
  });

  it('rejects empty query at schema level', () => {
    expect(() => locSearchItems.input.parse({ query: '' })).toThrow();
  });

  it('format() renders a get_item-eligible line for is_item:true results (#31 parity)', () => {
    // is_item:true has no content[] representation before #31 — a text-only client could not tell a
    // get_item target from a non-item result. Both boolean states must render.
    const output = locSearchItems.output.parse({
      items: [
        {
          id: '2009632251',
          title: 'A Photograph',
          is_item: true,
          url: 'https://www.loc.gov/item/2009632251/',
        },
      ],
      total: 1,
      page: 1,
      pages: 1,
      has_next: false,
      subject_facets: [],
      location_facets: [],
    });
    const blocks = locSearchItems.format!(output);
    const text = (blocks[0] as { type: 'text'; text: string }).text;
    expect(text).toContain('libofcongress_get_item');
    expect(text).not.toContain('Non-item result');
  });

  it('query with injection chars is handled without URL structure breakage', async () => {
    const fetchSpy = mockFetch(makeSearchResponse());
    vi.stubGlobal('fetch', fetchSpy);
    const ctx = createMockContext({ errors: locSearchItems.errors });
    const input = locSearchItems.input.parse({
      query: "'; DROP TABLE items; SELECT * FROM items WHERE '1'='1",
    });
    await locSearchItems.handler(input, ctx);

    const calledUrl = (fetchSpy.mock.calls[0]![0] as string) ?? '';
    // URL must remain parseable and not contain raw SQL injection
    expect(() => new URL(calledUrl)).not.toThrow();
    expect(calledUrl).toContain('fo=json');
    expect(calledUrl).not.toContain("'; DROP TABLE");
  });

  it('rejects limit=0 at schema level (below min)', () => {
    expect(() => locSearchItems.input.parse({ query: 'test', limit: 0 })).toThrow();
  });

  it('accepts limits above the per-call cap', () => {
    expect(locSearchItems.input.parse({ query: 'test', limit: 101 }).limit).toBe(101);
    expect(locSearchItems.input.parse({ query: 'test', limit: 1000 }).limit).toBe(1000);
    expect(locSearchItems.input.parse({ query: 'test', limit: 1001 }).limit).toBe(1001);
  });

  describe('limit above the per-call cap of 250', () => {
    /** A 250-result page as LOC answers `c=250`, with `perpage` echoing the sent page size. */
    const fullPage = (pagination: object) =>
      makeSearchResponse({
        results: Array.from({ length: 250 }, (_, i) => ({
          id: `https://www.loc.gov/item/clamp${i}/`,
          title: `Result ${i}`,
          url: `https://www.loc.gov/item/clamp${i}/`,
        })),
        pagination,
      });

    it.each([500, 5000])(
      'sends c=250 for limit %i and discloses the clamp on both surfaces',
      async (limit) => {
        const fetchSpy = mockFetch(fullPage({ of: 5000, perpage: 250 }));
        vi.stubGlobal('fetch', fetchSpy);

        const result = await runToolContract(locSearchItems, {
          query: 'civil war',
          limit,
          page: 2,
        });

        const calledUrl = new URL(fetchSpy.mock.calls[0]![0] as string);
        expect(calledUrl.searchParams.get('c')).toBe('250');
        expect(calledUrl.searchParams.get('sp')).toBe('2');
        const sc = structured(result);
        expect(sc).toMatchObject({ page: 2, pages: 20, has_next: true, effectiveLimit: 250 });
        expect(sc.items).toHaveLength(250);
        expect(sc.notice).toBe(
          `Requested limit ${limit} exceeds the per-call cap of 250; this page holds up to 250 results, and page numbers count 250-result pages. Request page 3 with limit 250 for the next results.`,
        );
        expect(contentText(result)).toContain(String(sc.notice));
        expect(contentText(result)).toContain('**effectiveLimit:** 250');
      },
    );

    it('leaves a limit at the cap unchanged — no effectiveLimit, no notice', async () => {
      const fetchSpy = mockFetch(fullPage({ of: 5000, perpage: 250 }));
      vi.stubGlobal('fetch', fetchSpy);

      const sc = structured(
        await runToolContract(locSearchItems, { query: 'civil war', limit: 250 }),
      );

      expect(new URL(fetchSpy.mock.calls[0]![0] as string).searchParams.get('c')).toBe('250');
      expect(sc).not.toHaveProperty('effectiveLimit');
      expect(sc).not.toHaveProperty('notice');
    });

    it('combines the clamp notice with the retrieval-ceiling notice, and stops pages at page 400', async () => {
      vi.stubGlobal('fetch', mockFetch(fullPage({ of: 1779931, total: 7120, perpage: 250 })));

      const result = await runToolContract(locSearchItems, {
        query: 'civil rights',
        limit: 1000,
        page: 400,
      });

      const sc = structured(result);
      expect(sc).toMatchObject({ page: 400, pages: 400, has_next: false, effectiveLimit: 250 });
      const notice = String(sc.notice);
      expect(notice).toMatch(/^Requested limit 1000 exceeds the per-call cap of 250;/);
      expect(notice).not.toContain('Request page 401');
      expect(notice).toContain('LOC pages through only the first ~100,000');
      expect(renderedContentText(result)).toContain(notice);
    });

    it('combines the clamp notice with the ceiling notice for page 401, which LOC answers 400', async () => {
      const fetchSpy = mockFetch('', 400);
      vi.stubGlobal('fetch', fetchSpy);

      const sc = structured(
        await runToolContract(locSearchItems, { query: 'civil rights', limit: 251, page: 401 }),
      );

      expect(new URL(fetchSpy.mock.calls[0]![0] as string).searchParams.get('c')).toBe('250');
      expect(sc).toMatchObject({ items: [], pages: 0, has_next: false, effectiveLimit: 250 });
      const notice = String(sc.notice);
      expect(notice).toContain('Requested limit 251 exceeds the per-call cap of 250');
      expect(notice).toContain("Page 401 is past LOC's ~100,000-item retrieval ceiling");
    });

    it('combines the clamp notice with the empty-result notice', async () => {
      vi.stubGlobal(
        'fetch',
        mockFetch(makeSearchResponse({ results: [], pagination: { of: 0, perpage: 250 } })),
      );

      const result = await runToolContract(locSearchItems, { query: 'zyzzyva', limit: 300 });

      const notice = String(structured(result).notice);
      expect(notice).toContain('Requested limit 300 exceeds the per-call cap of 250');
      expect(notice).toContain('No items matched "zyzzyva"');
      expect(renderedContentText(result)).toContain(notice);
    });
  });

  it('rejects page=0 at schema level (below min)', () => {
    expect(() => locSearchItems.input.parse({ query: 'test', page: 0 })).toThrow();
  });

  it('format() includes description in output text when present', () => {
    const output = locSearchItems.output.parse({
      items: [
        {
          id: 'desc-item',
          title: 'Described Item',
          date: '1940',
          format: 'photo',
          description: 'This is a photograph of the subject.',
          is_item: true,
          url: 'https://www.loc.gov/item/desc-item/',
        },
      ],
      total: 1,
      page: 1,
      pages: 1,
      has_next: false,
      subject_facets: [],
      location_facets: [],
    });
    const blocks = locSearchItems.format!(output);
    const text = (blocks[0] as { type: 'text'; text: string }).text;
    expect(text).toContain('photograph of the subject');
  });

  it('format() includes format label in output when present', () => {
    const output = locSearchItems.output.parse({
      items: [
        {
          id: 'fmt-item',
          title: 'Map Item',
          format: 'map',
          is_item: true,
          url: 'https://www.loc.gov/item/fmt-item/',
        },
      ],
      total: 1,
      page: 1,
      pages: 1,
      has_next: false,
      subject_facets: [],
      location_facets: [],
    });
    const blocks = locSearchItems.format!(output);
    const text = (blocks[0] as { type: 'text'; text: string }).text;
    expect(text).toContain('map');
  });

  it('surfaces is_item:false for collection landing pages and is_item:true for items', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch(
        makeSearchResponse({
          results: [
            {
              id: 'http://www.loc.gov/collections/civil-war/about-this-collection/',
              title: 'Civil War Collection',
              url: 'http://www.loc.gov/collections/civil-war/about-this-collection/',
              original_format: ['collection'],
            },
            {
              id: 'https://www.loc.gov/item/2009632251/',
              title: 'A Photograph',
              url: 'https://www.loc.gov/item/2009632251/',
              original_format: ['photo'],
            },
          ],
          pagination: { total: 2, perpage: 25, pages: 1, page: 1 },
        }),
      ),
    );
    const ctx = createMockContext({ errors: locSearchItems.errors });
    const input = locSearchItems.input.parse({ query: 'civil war' });
    const result = await locSearchItems.handler(input, ctx);
    expect(result.items[0]!.is_item).toBe(false);
    expect(result.items[0]!.id).toBe('collections/civil-war/about-this-collection');
    expect(result.items[1]!.is_item).toBe(true);
    expect(result.items[1]!.id).toBe('2009632251');
  });

  it('format() flags collection landing pages as non-get_item targets', () => {
    const output = locSearchItems.output.parse({
      items: [
        {
          id: 'collections/civil-war/about-this-collection',
          title: 'Civil War Collection',
          format: 'collection',
          is_item: false,
          url: 'https://www.loc.gov/collections/civil-war/about-this-collection/',
        },
      ],
      total: 1,
      page: 1,
      pages: 1,
      has_next: false,
      subject_facets: [],
      location_facets: [],
    });
    const blocks = locSearchItems.format!(output);
    const text = (blocks[0] as { type: 'text'; text: string }).text;
    expect(text).toContain('Non-item result');
    expect(text).toContain('not a libofcongress_get_item target');
  });

  describe('lccn.loc.gov permalink rows (#68)', () => {
    /** The content[] block of the result whose ID line is `id`. */
    const resultBlock = (text: string, id: string) =>
      text.split('\n\n').find((block) => block.includes(`**ID:** ${id}\n`));

    it('marks permalink rows as items on both surfaces, keeping id and url', async () => {
      serveByHost({ 'www.loc.gov': IDENTITY_SHAPES_SEARCH });

      const result = await runToolContract(locSearchItems, { query: 'civil war', format: 'book' });

      const items = structured(result).items as Array<{
        id: string;
        is_item: boolean;
        url: string;
      }>;
      expect(items.slice(0, 3).map(({ id, is_item, url }) => ({ id, is_item, url }))).toEqual([
        { id: '2005567251', is_item: true, url: 'https://lccn.loc.gov/2005567251' },
        { id: 'unk82079773', is_item: true, url: 'https://lccn.loc.gov/unk82079773' },
        { id: '2024681443', is_item: true, url: 'https://lccn.loc.gov/2024681443' },
      ]);
      const text = contentText(result);
      expect(resultBlock(text, 'unk82079773')).toBe(
        [
          '## Our liberties in danger.',
          '**ID:** unk82079773',
          '_Item — pass this ID to libofcongress_get_item for full metadata._',
          '**Date:** 1835',
          '**Format:** book',
          '**URL:** https://lccn.loc.gov/unk82079773',
        ].join('\n'),
      );
      // Its only date is the coded item.date "uuuu" (#69), so the block has no Date line.
      expect(resultBlock(text, '2005567251')).toBe(
        [
          '## WWW guide to Civil War prisons',
          '**ID:** 2005567251',
          '_Item — pass this ID to libofcongress_get_item for full metadata._',
          '**Format:** book',
          '**URL:** https://lccn.loc.gov/2005567251',
        ].join('\n'),
      );
    });

    it('keeps catalog.loc.gov records, hdl.loc.gov finding aids, and collections non-items', async () => {
      serveByHost({ 'www.loc.gov': IDENTITY_SHAPES_SEARCH });

      const result = await runToolContract(locSearchItems, { query: 'civil war' });

      const items = structured(result).items as Array<{ id: string; is_item: boolean }>;
      expect(items.slice(3).map(({ id, is_item }) => ({ id, is_item }))).toEqual([
        { id: 'cgi-bin/Pwebrecon.cgi?DB=local&BBID=13839143&v3=1', is_item: false },
        { id: 'loc.mss/eadmss.ms013110', is_item: false },
        { id: 'collections/civil-war-maps/about-this-collection', is_item: false },
      ]);
    });

    it('renders the non-item line naming catalog records and finding aids', async () => {
      serveByHost({ 'www.loc.gov': IDENTITY_SHAPES_SEARCH });

      const result = await runToolContract(locSearchItems, { query: 'civil war' });

      expect(resultBlock(contentText(result), 'loc.mss/eadmss.ms013110')).toBe(
        [
          '## National Society of Arts and Letters records, 1944-1987',
          '**ID:** loc.mss/eadmss.ms013110',
          '_Non-item result (collection, exhibit, guide, newspaper page, catalog record, or finding aid) — not a libofcongress_get_item target; open the URL._',
          '**Date:** 1944',
          '**Format:** manuscript/mixed material',
          '**URL:** https://hdl.loc.gov/loc.mss/eadmss.ms013110',
        ].join('\n'),
      );
    });

    it('describes permalink rows as items and names the remaining non-item kinds', () => {
      const itemShape = locSearchItems.output.shape.items.element.shape;
      const isItem = String(itemShape.is_item.description);
      expect(isItem).toContain('lccn.loc.gov');
      for (const kind of ['catalog.loc.gov', 'hdl.loc.gov', 'collections', 'newspaper pages']) {
        expect(isItem).toContain(kind);
      }
      expect(locSearchItems.description).toContain('catalog.loc.gov');
    });
  });

  it('pins the retrieval-ceiling notice on both surfaces for a 400 past ~100k items (#33)', async () => {
    const fetchSpy = mockFetch('', 400);
    vi.stubGlobal('fetch', fetchSpy);
    const result = await runToolContract(locSearchItems, {
      query: 'civil rights',
      limit: 100,
      page: 1500,
    });

    expect(result.isError).toBeFalsy();
    const sc = structured(result);
    expect(sc).toMatchObject({ items: [], total: 0, page: 1500, pages: 0, has_next: false });
    expect(sc.notice).toBe(
      `Page 1500 is past LOC's ~100,000-item retrieval ceiling for query "civil rights" — LOC serves nothing that deep, however few items match. Re-run with page 1 to see the real total and page count; if the target items lie past the first 100,000, narrow the search with a date range (date_start/date_end), subject, or location.`,
    );
    expect(renderedContentText(result)).toContain(String(sc.notice));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it.each([
    [400, 1],
    [520, 1],
    [520, 3],
  ])(
    'fails HTTP %i on page %i as upstream_unavailable carrying the status, not as an empty result (#86)',
    async (status, page) => {
      vi.stubGlobal('fetch', mockFetch('', status));
      const result = await runToolContract(locSearchItems, {
        query: 'gettysburg address',
        collection_slug: 'abraham-lincoln-papers',
        limit: 3,
        page,
      });

      const error = wireError(result);
      expect(error).toMatchObject({
        code: JsonRpcErrorCode.ServiceUnavailable,
        data: { reason: 'upstream_unavailable', status },
      });
      const text = contentText(result);
      expect(text).toContain('reason upstream_unavailable');
      expect(text).not.toMatch(/No items matched|out of range/);
    },
  );

  it.each([
    {
      name: 'a valid collection',
      args: { query: 'cobb', collection_slug: 'baseball-cards', limit: 3, page: 900 },
      mentions: ['Page 900', '"cobb"', 'collection "baseball-cards"'],
    },
    {
      name: 'a format-scoped search',
      args: { query: 'dust bowl', format: 'photo' as const, limit: 3, page: 9999 },
      mentions: ['Page 9999', '"dust bowl"', 'format "photo"'],
    },
    {
      name: 'a bare search',
      args: { query: 'zyzzyva', limit: 3, page: 2 },
      mentions: ['Page 2', '"zyzzyva"'],
    },
  ])(
    'returns the out-of-range notice, not an error, for a 404 on a later page of $name (#40)',
    async ({ args, mentions }) => {
      const fetchSpy = mockFetch(JSON.stringify({ exception: 'not found' }), 404);
      vi.stubGlobal('fetch', fetchSpy);
      const result = await runToolContract(locSearchItems, args);

      expect(result.isError).toBeFalsy();
      const sc = structured(result);
      expect(sc).toMatchObject({
        items: [],
        total: 0,
        page: args.page,
        pages: 0,
        has_next: false,
        totalCount: 0,
      });
      const notice = String(sc.notice);
      for (const m of mentions) expect(notice).toContain(m);
      expect(notice).toContain('page 1');
      expect(notice).not.toContain('ceiling');
      expect(renderedContentText(result)).toContain(notice);
      // No extra request to tell a bad slug from a deep page.
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps collection_not_found for a 404 on page 1 and forwards its recovery on both surfaces (#40, #44)', async () => {
    vi.stubGlobal('fetch', mockFetch(JSON.stringify({ exception: 'not found' }), 404));
    const slug = 'zzz-not-a-real-collection-slug-123';
    const result = await runToolContract(locSearchItems, {
      query: 'letters',
      collection_slug: slug,
    });

    const error = wireError(result);
    const hint = contractRecovery(locSearchItems, 'collection_not_found');
    expect(error).toMatchObject({
      code: JsonRpcErrorCode.NotFound,
      data: {
        reason: 'collection_not_found',
        field: 'collection_slug',
        collectionSlug: slug,
        recovery: { hint },
      },
    });
    expect(error.message).toContain(slug);
    expect(contentText(result)).toContain(`Recovery: ${hint}`);
  });

  it('preserves match-all query, collection records and sort on both surfaces', async () => {
    const fetchSpy = mockFetch(
      makeSearchResponse({
        results: [
          {
            id: 'https://www.loc.gov/collections/aaron-copland/about-this-collection/',
            title: 'Aaron Copland Collection',
            original_format: ['collection', 'photo, print, drawing'],
            url: 'https://www.loc.gov/collections/aaron-copland/about-this-collection/',
          },
          {
            id: 'https://www.loc.gov/item/2009632251/',
            title: 'Test Photo',
            date: '1922',
            url: 'https://www.loc.gov/item/2009632251/',
          },
        ],
      }),
    );
    vi.stubGlobal('fetch', fetchSpy);
    const result = await runToolContract(locSearchItems, {
      query: '*',
      format: 'photo',
      collection_slug: 'aaron-copland',
      sort: 'date_desc',
    });

    expect(structured(result)).toMatchObject({
      effectiveQuery: '*',
      effectiveSort: 'date_desc',
      effectiveCollectionSlug: 'aaron-copland',
    });
    expect(contentText(result)).toContain('date_desc');
    expect(contentText(result)).toContain('*');
    expect(structured(result).items).toMatchObject([
      { title: 'Aaron Copland Collection', is_item: false },
      { title: 'Test Photo', is_item: true },
    ]);
    expect(contentText(result)).toContain('Aaron Copland Collection');
    expect(new URL(String(fetchSpy.mock.calls[0]![0])).searchParams.get('sb')).toBe('date_desc');
  });

  it('rejects an inverted date range as invalid_date_range, keeping its data and forwarding recovery (#45)', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const result = await runToolContract(locSearchItems, {
      query: 'test',
      date_start: 1950,
      date_end: 1900,
    });

    const error = wireError(result);
    const hint = contractRecovery(locSearchItems, 'invalid_date_range');
    expect(error).toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      data: {
        reason: 'invalid_date_range',
        field: 'date_start',
        date_start: 1950,
        date_end: 1900,
        recovery: { hint },
      },
    });
    expect(error.message).toContain('1950');
    expect(error.message).toContain('1900');
    const text = contentText(result);
    expect(text).toContain(`Recovery: ${hint}`);
    expect(text).toContain('reason invalid_date_range');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("returns a row's cataloged item.date, falling back to the top-level date, on both surfaces (#62)", async () => {
    const fetchSpy = vi.fn(async (url: string | URL | Request) => {
      if (new URL(String(url)).hostname !== 'www.loc.gov') throw new Error('unmocked fetch');
      return new Response(JSON.stringify(COBB_PHOTO_SEARCH), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchSpy);

    const result = await runToolContract(locSearchItems, {
      query: 'cobb detroit baseball card',
      format: 'photo',
      limit: 10,
    });

    const items = structured(result).items as Array<{ id: string; date?: string }>;
    expect(items.map((i) => i.date)).toEqual(['1909-1911.', 'c1915 Feb. 19.', '2016-02-11']);
    const text = contentText(result);
    expect(text).toContain('**Date:** c1915 Feb. 19.');
    expect(text).not.toContain('1915-01-01');
    expect(text).not.toContain('1909-01-01');
  });

  it.each([
    ['a number', 1915],
    ['an empty string', ''],
    ['null', null],
    ['an object', { start: '1915' }],
  ])(
    "keeps the top-level date when a row's item.date is %s, without failing the page",
    async (_name, itemDate) => {
      const [first, second, third] = COBB_PHOTO_SEARCH.results;
      const body = {
        ...COBB_PHOTO_SEARCH,
        results: [first, { ...second, item: { date: itemDate } }, third],
      };
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string | URL | Request) => {
          if (new URL(String(url)).hostname !== 'www.loc.gov') throw new Error('unmocked fetch');
          return new Response(JSON.stringify(body), { status: 200 });
        }),
      );

      const result = await runToolContract(locSearchItems, {
        query: 'cobb detroit baseball card',
        format: 'photo',
        limit: 10,
      });

      expect(result.isError).toBeFalsy();
      const items = structured(result).items as Array<{ date?: string }>;
      expect(items.map((i) => i.date)).toEqual(['1909-1911.', '1915-01-01', '2016-02-11']);
      expect(contentText(result)).toContain('**Date:** 1915-01-01');
    },
  );

  describe('coded item.date (#69)', () => {
    it('reports the top-level date, or none, for a coded item.date on both surfaces', async () => {
      serveByHost({ 'www.loc.gov': CODED_DATE_SEARCH });

      const result = await runToolContract(locSearchItems, { query: 'railroads' });

      const items = structured(result).items as Array<{ id: string; date?: string }>;
      expect(items.map((i) => [i.id, i.date])).toEqual([
        ['scsm000191', '1895'],
        ['magbell.02800101', '1913-06'],
        ['98688858', '185?'],
        ['2024769398', undefined],
      ]);
      expect(items[3]).not.toHaveProperty('date');
      const text = contentText(result);
      for (const coded of ['18950000', '19130600', '185u', '||||']) {
        expect(text).not.toContain(coded);
      }
      expect(text).toContain('**Date:** 1913-06\n');
      expect(text.split('\n\n').find((block) => block.includes('**ID:** 2024769398\n'))).toBe(
        [
          '## Railroad Safety Advisory Committee',
          '**ID:** 2024769398',
          '_Item — pass this ID to libofcongress_get_item for full metadata._',
          '**Format:** book',
          '**URL:** https://www.loc.gov/item/2024769398/',
        ].join('\n'),
      );
    });

    it('describes date as absent when LOC records only a coded value', () => {
      const date = locSearchItems.output.shape.items.element.shape.date;
      expect(date.description).toMatch(/as LOC catalogs it/);
      expect(date.description).toMatch(/[Aa]bsent when LOC records only a coded value/);
    });
  });

  describe('compact item.date at its own precision (#88)', () => {
    // The row precedence is tabled in loc-api-service.test.ts; this proves it reaches both surfaces.
    it('returns the year- and month-precision Lincoln rows unpadded and the day-precise row unchanged', async () => {
      serveByHost({ 'www.loc.gov': LINCOLN_GETTYSBURG_1863_SEARCH });

      const result = await runToolContract(locSearchItems, {
        query: 'gettysburg',
        collection_slug: 'abraham-lincoln-papers',
        date_start: 1863,
        date_end: 1863,
        limit: 12,
      });

      const items = structured(result).items as Array<{ id: string; date?: string }>;
      expect(items.map((i) => [i.id, i.date])).toEqual([
        ['mal4356500', '1863-11'],
        ['mal2812800', '1863-11-20'],
        ['mal2910600', '1863'],
      ]);
      const text = contentText(result);
      for (const date of ['1863-11', '1863-11-20', '1863']) {
        expect(text).toContain(`**Date:** ${date}\n`);
      }
      for (const padded of ['1863-11-01', '1863-01-01']) {
        expect(text).not.toContain(padded);
      }
    });

    it('lists the year-month form in the date description', () => {
      const date = locSearchItems.output.shape.items.element.shape.date;
      expect(date.description).toContain('"1863-11"');
    });
  });

  it('converts compact ranges or falls back as a whole on both surfaces (#101)', async () => {
    serveByHost({
      'www.loc.gov': {
        results: [
          { date: '1860-01-01', item: { date: '18600000/19420000' } },
          { date: 'circa 1863', item: { date: '18631300/19420000' } },
          { item: { date: '19000101/19000229' } },
        ],
        pagination: { of: 3, perpage: 25, pages: 1 },
      },
    });
    const result = await runToolContract(locSearchItems, { query: 'Gettysburg Address' });
    const items = locSearchItems.output.parse(structured(result)).items;
    expect(items.map((row) => row.date)).toEqual(['1860/1942', 'circa 1863', undefined]);
    expect(
      contentText(result)
        .split('\n')
        .filter((line) => line.startsWith('**Date:**')),
    ).toEqual(['**Date:** 1860/1942', '**Date:** circa 1863']);
    expect(locSearchItems.output.shape.items.element.shape.date.description).toContain('1860/1942');
  });

  describe('subject headings and facets (#57)', () => {
    const POSTERS_BODY = JSON.stringify(POSTERS_PHOTOS_SEARCH);
    const facetValues = (type: string) =>
      POSTERS_PHOTOS_SEARCH.facets
        .find((f) => f.type === type)!
        .filters.map((f) => ({ value: f.value, count: f.count }));

    // The heading-to-terms split is tabled in subject-terms.test.ts; this proves its terms reach
    // the request, the echo, and the content[] trailer.
    it('sends a subdivided heading as its ANDed facet terms and echoes them on both surfaces', async () => {
      const fetchSpy = mockFetch(POSTERS_BODY);
      vi.stubGlobal('fetch', fetchSpy);
      const subject = 'United States--History--Civil War, 1861-1865';
      const terms = subjectFacetTerms(subject);

      const result = await runToolContract(locSearchItems, {
        query: 'posters',
        format: 'photo',
        subject,
      });

      expect(new URL(fetchSpy.mock.calls[0]![0] as string).searchParams.get('fa')).toBe(
        terms.map((term) => `subject:${term}`).join('|'),
      );
      expect(structured(result).effectiveSubjectTerms).toEqual(terms);
      expect(contentText(result)).toContain(`**Subject terms:** ${terms.join(' + ')}`);
    });

    it('sends the same filter for an LCSH heading and its facet term', async () => {
      const fetchSpy = mockFetch(POSTERS_BODY);
      vi.stubGlobal('fetch', fetchSpy);

      await runToolContract(locSearchItems, { query: 'posters', subject: 'World War, 1939-1945' });
      fetchSpy.mockResolvedValue(new Response(POSTERS_BODY, { status: 200 }));
      await runToolContract(locSearchItems, { query: 'posters', subject: 'world war' });

      const sent = fetchSpy.mock.calls.map((c) => new URL(c[0] as string).searchParams.get('fa'));
      expect(sent).toEqual(['subject:world war', 'subject:world war']);
    });

    it('echoes no subject terms when no subject filter is given', async () => {
      vi.stubGlobal('fetch', mockFetch(POSTERS_BODY));

      const sc = structured(await runToolContract(locSearchItems, { query: 'posters' }));

      expect(sc).not.toHaveProperty('effectiveSubjectTerms');
    });

    it('requests the facet block alongside results and pagination when include_facets is true', async () => {
      const fetchSpy = mockFetch(POSTERS_BODY);
      vi.stubGlobal('fetch', fetchSpy);

      await runToolContract(locSearchItems, {
        query: 'posters',
        format: 'photo',
        include_facets: true,
      });

      expect(new URL(fetchSpy.mock.calls[0]![0] as string).searchParams.get('at')).toBe(
        'results,pagination,facets,options.is_partial',
      );
    });

    it('returns format and date counts with their available filters in one request', async () => {
      const fetchSpy = mockFetch(
        JSON.stringify({
          results: [{ id: 'a', title: 'A' }],
          pagination: { of: 32 },
          facets: [
            {
              type: 'original-format',
              filters: [
                { value: 'sound recording', count: 4 },
                { value: 'web page', count: 1 },
              ],
            },
            {
              type: 'dates',
              filters: [
                { title: '1900 to 1999', count: 25, on: '/search/?dates=1900/1999' },
                { title: 'December, 1936', count: 2, on: '/search/?dates=1936-12' },
              ],
            },
          ],
        }),
      );
      vi.stubGlobal('fetch', fetchSpy);
      const result = await runToolContract(locSearchItems, {
        query: '*',
        limit: 251,
        include_facets: true,
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const sc = structured(result);
      expect(sc.effectiveLimit).toBe(250);
      expect(sc.format_facets).toEqual([
        { value: 'sound recording', count: 4, format: 'audio' },
        { value: 'web page', count: 1 },
      ]);
      expect(sc.date_facets).toEqual([
        { label: '1900 to 1999', count: 25, date_start: 1900, date_end: 1999 },
        { label: 'December, 1936', count: 2 },
      ]);
      const text = contentText(result);
      expect(text).toContain('**Formats:** sound recording (4, format=audio); web page (1)');
      expect(text).toContain(
        '**Dates:** 1900 to 1999 (25, date_start=1900, date_end=1999); December, 1936 (2)',
      );
    });

    it('by default sends results and pagination only and carries no facet fields on either surface', async () => {
      // The fixture carries a facet block; with facets off it is neither requested nor read.
      const fetchSpy = mockFetch(POSTERS_BODY);
      vi.stubGlobal('fetch', fetchSpy);

      const result = await runToolContract(locSearchItems, { query: 'posters', format: 'photo' });

      expect(new URL(fetchSpy.mock.calls[0]![0] as string).searchParams.get('at')).toBe(
        'results,pagination,options.is_partial',
      );
      const sc = structured(result);
      expect(sc).not.toHaveProperty('subject_facets');
      expect(sc).not.toHaveProperty('location_facets');
      expect(sc).not.toHaveProperty('format_facets');
      expect(sc).not.toHaveProperty('date_facets');
      expect(contentText(result)).not.toMatch(/\*\*(Formats|Dates):/);
      expect((sc.items as unknown[]).length).toBeGreaterThan(0);
      const text = contentText(result);
      expect(text).not.toContain('Top subjects');
      expect(text).not.toContain('Top locations');
    });

    it('returns the subject and location facets as { value, count } on both surfaces', async () => {
      vi.stubGlobal('fetch', mockFetch(POSTERS_BODY));

      const result = await runToolContract(locSearchItems, {
        query: 'posters',
        format: 'photo',
        include_facets: true,
      });

      const sc = structured(result);
      expect(sc.subject_facets).toEqual(facetValues('subject'));
      expect(sc.location_facets).toEqual(facetValues('location'));
      expect(sc.subject_facets).toHaveLength(10);
      // LOC's availability facet ("true") stays out of the subject list.
      expect(JSON.stringify(sc.subject_facets)).not.toContain('"true"');
      const text = contentText(result);
      expect(text).toContain('**Top subjects:** color (11849); american (7834); posters (6621)');
      expect(text).toContain('**Top locations:** united states (3245); california (1274)');
    });

    it('returns empty facet lists when LOC sends no facet block', async () => {
      vi.stubGlobal('fetch', mockFetch(makeSearchResponse()));

      const result = await runToolContract(locSearchItems, {
        query: 'posters',
        include_facets: true,
      });

      const sc = structured(result);
      expect(sc).toMatchObject({ subject_facets: [], location_facets: [] });
      expect(sc).toMatchObject({ format_facets: [], date_facets: [] });
      expect(contentText(result)).not.toMatch(/\*\*(Formats|Dates):/);
      expect(contentText(result)).not.toContain('Top subjects');
    });

    it('names the applied subject terms and location in the zero-result notice on both surfaces', async () => {
      vi.stubGlobal(
        'fetch',
        mockFetch(JSON.stringify({ results: [], pagination: { of: 0, perpage: 25 }, facets: [] })),
      );

      const result = await runToolContract(locSearchItems, {
        query: 'posters',
        format: 'photo',
        subject: 'United States--History--Civil War, 1861-1865',
        location: 'oklahoma',
        include_facets: true,
      });

      const sc = structured(result);
      expect(sc).toMatchObject({ items: [], total: 0, subject_facets: [], location_facets: [] });
      expect(sc).toMatchObject({ format_facets: [], date_facets: [] });
      const notice = String(sc.notice);
      expect(notice).toBe(
        'No items matched "posters" with format "photo" with subject terms "united states" + "history" + "civil war" in location "oklahoma". Every subject term must match; drop one, or the location, to widen the search. Also try broadening the query, widening the date range, or running libofcongress_search_subjects to find the subject heading.',
      );
      expect(renderedContentText(result)).toContain(notice);
    });

    it('returns empty facet lists on an out-of-range page', async () => {
      vi.stubGlobal('fetch', mockFetch('', 404));

      const sc = structured(
        await runToolContract(locSearchItems, {
          query: 'posters',
          subject: 'world war',
          page: 9,
          include_facets: true,
        }),
      );

      expect(sc).toMatchObject({ items: [], pages: 0, subject_facets: [], location_facets: [] });
      expect(sc).toMatchObject({ format_facets: [], date_facets: [] });
      expect(String(sc.notice)).toContain('with subject terms "world war"');
    });
  });

  describe('contributor filter, facets, and terms (#92)', () => {
    const LANGE_BODY = JSON.stringify(LANGE_PHOTOS_1936_SEARCH);
    const EMPTY_BODY = JSON.stringify({
      results: [],
      pagination: { of: 0, perpage: 25 },
      facets: [],
    });
    const sentFa = (spy: ReturnType<typeof mockFetch>) =>
      new URL(spy.mock.calls[0]![0] as string).searchParams.get('fa');
    const sourceHint =
      'The contributor must match a value LOC indexes, without dates or roles: take it from contributor_facets (include_facets) or contributor_terms.';

    // The value grammar and the combined fa value are tabled at search() (loc-api-service.test.ts);
    // these prove the input reaches it trimmed, and that a blank value is no filter.
    it('sends the trimmed contributor as its fa segment', async () => {
      const fetchSpy = mockFetch(LANGE_BODY);
      vi.stubGlobal('fetch', fetchSpy);

      await runToolContract(locSearchItems, {
        query: 'lange',
        format: 'photo',
        contributor: '  lange, dorothea  ',
      });

      expect(sentFa(fetchSpy)).toBe('contributor:lange, dorothea');
    });

    it.each(['', '   '])('sends no filter for contributor %j', async (contributor) => {
      const fetchSpy = mockFetch(LANGE_BODY);
      vi.stubGlobal('fetch', fetchSpy);

      const result = await runToolContract(locSearchItems, { query: 'lange', contributor });

      expect(sentFa(fetchSpy)).toBeNull();
      expect(result.isError).toBeFalsy();
    });

    it('returns contributor_facets in LOC order on both surfaces, beside the other facets', async () => {
      vi.stubGlobal('fetch', mockFetch(LANGE_BODY));

      const result = await runToolContract(locSearchItems, {
        query: 'lange',
        format: 'photo',
        date_start: 1936,
        date_end: 1936,
        include_facets: true,
      });

      const sc = structured(result);
      expect(sc.contributor_facets).toEqual([
        { value: 'lange, dorothea', count: 776 },
        { value: 'united states. resettlement administration', count: 27 },
        { value: 'united states. farm security administration', count: 22 },
        { value: 'rothstein, arthur', count: 12 },
        { value: 'lee, russell', count: 6 },
        { value: 'mydans, carl', count: 3 },
        { value: 'united states. office of war information', count: 2 },
        {
          value: 'united states. office of coordinator of information. foreign information service',
          count: 1,
        },
      ]);
      expect(sc.location_facets).toHaveLength(10);
      expect(sc.subject_facets).toEqual([]);
      const text = contentText(result);
      expect(text).toContain(
        '**Top contributors:** lange, dorothea (776); united states. resettlement administration (27); united states. farm security administration (22); rothstein, arthur (12); lee, russell (6); mydans, carl (3); united states. office of war information (2); united states. office of coordinator of information. foreign information service (1)\n',
      );
      expect(text).toContain('**Top locations:** united states (724); california (333);');
    });

    it('carries no contributor_facets on either surface by default', async () => {
      vi.stubGlobal('fetch', mockFetch(LANGE_BODY));

      const result = await runToolContract(locSearchItems, { query: 'lange', format: 'photo' });

      expect(structured(result)).not.toHaveProperty('contributor_facets');
      expect(contentText(result)).not.toContain('Top contributors');
    });

    it('returns empty contributor_facets when LOC lists none and on an out-of-range page', async () => {
      vi.stubGlobal('fetch', mockFetch(makeSearchResponse()));
      const none = await runToolContract(locSearchItems, { query: 'lange', include_facets: true });
      expect(structured(none).contributor_facets).toEqual([]);
      expect(contentText(none)).not.toContain('Top contributors');

      vi.stubGlobal('fetch', mockFetch('', 404));
      const past = structured(
        await runToolContract(locSearchItems, { query: 'lange', page: 9, include_facets: true }),
      );
      expect(past).toMatchObject({ items: [], pages: 0, contributor_facets: [] });
    });

    it("returns a row's contributor_terms on both surfaces, and none for a row LOC sends none for", async () => {
      vi.stubGlobal('fetch', mockFetch(LANGE_BODY));

      const result = await runToolContract(locSearchItems, { query: 'lange' });

      const { items } = locSearchItems.output.parse(structured(result));
      expect(items[0]).not.toHaveProperty('contributor_terms');
      expect(items[1]?.contributor_terms).toEqual([
        'lange, dorothea',
        'united states. resettlement administration',
      ]);
      expect(items[2]?.contributor_terms).toEqual(['lange, dorothea']);
      const text = contentText(result);
      expect(text).toContain(
        '**Contributor terms:** lange, dorothea | united states. resettlement administration\n',
      );
      expect(text).toContain('**Contributor terms:** lange, dorothea\n');
      expect(text.match(/\*\*Contributor terms:\*\*/g)).toHaveLength(2);
    });

    it('keeps each contributor term whole in content when a term holds "; "', async () => {
      vi.stubGlobal(
        'fetch',
        mockFetch(
          JSON.stringify({
            results: [
              {
                id: 'http://www.loc.gov/item/sn88064499/1915-05-08/ed-1/',
                title: 'Image 1 of The daily news',
                url: 'https://www.loc.gov/resource/sn88064499/1915-05-08/ed-1/?sp=1',
                contributor: [
                  'louisiana state university; baton rouge, la',
                  'montana historical society; helena, mt',
                ],
              },
            ],
            pagination: { of: 1, total: 1 },
          }),
        ),
      );

      const result = await runToolContract(locSearchItems, { query: 'lusitania' });

      expect(locSearchItems.output.parse(structured(result)).items[0]?.contributor_terms).toEqual([
        'louisiana state university; baton rouge, la',
        'montana historical society; helena, mt',
      ]);
      expect(contentText(result)).toContain(
        '**Contributor terms:** louisiana state university; baton rouge, la | montana historical society; helena, mt\n',
      );
    });

    it('names the contributor in the zero-result notice on both surfaces, with where its values come from', async () => {
      vi.stubGlobal('fetch', mockFetch(EMPTY_BODY));

      const result = await runToolContract(locSearchItems, {
        query: 'lange',
        format: 'photo',
        contributor: 'Rothstein, Arthur, 1915-1985, photographer',
      });

      const notice = String(structured(result).notice);
      expect(notice).toBe(
        `No items matched "lange" with format "photo" with contributor "Rothstein, Arthur, 1915-1985, photographer". Try broadening the query, widening the date range, or running libofcongress_search_subjects to find the exact subject heading. ${sourceHint}`,
      );
      expect(renderedContentText(result)).toContain(notice);
    });

    it('lists the contributor among the filters to drop when subject terms are set', async () => {
      vi.stubGlobal('fetch', mockFetch(EMPTY_BODY));

      const sc = structured(
        await runToolContract(locSearchItems, {
          query: 'lange',
          subject: 'Migrant agricultural laborers',
          location: 'california',
          contributor: 'lange, dorothea',
        }),
      );

      expect(sc.notice).toBe(
        `No items matched "lange" with subject terms "migrant agricultural laborers" in location "california" with contributor "lange, dorothea". Every subject term must match; drop one, or the location or contributor, to widen the search. Also try broadening the query, widening the date range, or running libofcongress_search_subjects to find the subject heading. ${sourceHint}`,
      );
    });

    it('adds under format newspaper that pages credit the digitizing institution, on both surfaces', async () => {
      vi.stubGlobal('fetch', mockFetch(EMPTY_BODY));

      const result = await runToolContract(locSearchItems, {
        query: 'turnverein',
        format: 'newspaper',
        contributor: 'lange, dorothea',
      });

      const notice = String(structured(result).notice);
      expect(notice).toBe(
        `No items matched "turnverein" with format "newspaper" with contributor "lange, dorothea". Try broadening the query, widening the date range, or running libofcongress_search_subjects to find the exact subject heading. ${sourceHint} Newspaper pages credit the institution that digitized them, not an author.`,
      );
      expect(renderedContentText(result)).toContain(notice);
    });

    it('adds neither contributor sentence without a contributor filter', async () => {
      vi.stubGlobal('fetch', mockFetch(EMPTY_BODY));

      const sc = structured(
        await runToolContract(locSearchItems, { query: 'turnverein', format: 'newspaper' }),
      );

      expect(String(sc.notice)).not.toContain('contributor');
      expect(String(sc.notice)).not.toContain('digitized');
    });

    it('names the contributor in the out-of-range notice', async () => {
      vi.stubGlobal('fetch', mockFetch('', 404));

      const sc = structured(
        await runToolContract(locSearchItems, {
          query: 'lange',
          contributor: 'lange, dorothea',
          page: 9,
        }),
      );

      expect(sc.notice).toBe(
        'Page 9 is out of range for "lange" with contributor "lange, dorothea". Re-run with page 1 to see the total match count and page count, then request a page within that range.',
      );
    });

    it('describes where contributor values come from, what does not match, and what newspaper pages credit', () => {
      const input = String(locSearchItems.input.shape.contributor.description);
      for (const source of ['contributor_facets', 'contributor_terms', 'libofcongress_get_item']) {
        expect(input).toContain(source);
      }
      expect(input).toMatch(/libofcongress_get_item contributors[^.]*match nothing/);
      expect(input).toMatch(/newspaper[^.]*institution that digitized/);
      expect(String(locSearchItems.output.shape.contributor_facets.description)).toMatch(
        /newspaper[^.]*institution that digitized/,
      );
      const row = String(
        locSearchItems.output.shape.items.element.shape.contributor_terms.description,
      );
      expect(row).toMatch(/contributor filter/);
      expect(row).toMatch(/newspaper[^.]*institution that digitized/);
      expect(locSearchItems.input.shape.include_facets.description).toContain('contributor_facets');
      expect(locSearchItems.errors?.find((e) => e.reason === 'invalid_filter_value')?.when).toMatch(
        /contributor/,
      );
    });
  });

  describe('partial search responses (#112)', () => {
    const row = {
      id: 'https://www.loc.gov/item/2009632251/',
      title: 'Test Photo',
      url: 'https://www.loc.gov/item/2009632251/',
    };

    it('treats options.is_partial: {} as complete with no partial flag or notice', async () => {
      serveByHost({
        'www.loc.gov': {
          'options.is_partial': {},
          results: [row],
          pagination: { of: 1, perpage: 25, pages: 1 },
        },
      });
      const result = await runToolContract(locSearchItems, { query: 'photo' });
      const sc = structured(result);
      expect(sc).not.toHaveProperty('partial');
      expect(sc).not.toHaveProperty('notice');
      expect(contentText(result)).not.toContain('**Partial:**');
    });

    it('marks partial responses with rows, omits facet counts when include_facets is false, and preserves clamp/ceiling notices', async () => {
      serveByHost({
        'www.loc.gov': {
          'options.is_partial': true,
          results: [row],
          pagination: { of: 200_000, perpage: 250, total: 800 },
        },
      });
      const result = await runToolContract(locSearchItems, { query: 'photo', limit: 251 });
      const sc = structured(result);
      expect(sc.partial).toBe(true);
      expect(contentText(result).split('\n')[0]).toContain('| **Partial:** true');
      const notice = String(sc.notice);
      expect(notice).toContain('Requested limit 251 exceeds');
      expect(notice).toContain('100,000');
      expect(notice).toContain('lower bounds');
      expect(notice).toContain('has_next: false');
      expect(notice).not.toMatch(/facet/i);
      expect(renderedContentText(result)).toContain('has_next: false');
    });

    it('mentions facet counts and omits missing and grouping-only facets when include_facets is true on a partial response', async () => {
      serveByHost({
        'www.loc.gov': {
          'options.is_partial': true,
          results: [row],
          pagination: { of: 2, perpage: 25 },
          facets: [
            { type: 'subject', filters: [{ value: 'jazz', count: 2 }] },
            {
              type: 'dates',
              filters: [{ value: 'MONTH', count: 0, on: null, title: '1920/1920' }],
            },
          ],
        },
      });
      const result = await runToolContract(locSearchItems, {
        query: 'jazz',
        include_facets: true,
      });
      const sc = structured(result);
      expect(sc.partial).toBe(true);
      expect(sc.subject_facets).toEqual([{ value: 'jazz', count: 2 }]);
      expect(sc).not.toHaveProperty('location_facets');
      expect(sc).not.toHaveProperty('contributor_facets');
      expect(sc).not.toHaveProperty('format_facets');
      expect(sc).not.toHaveProperty('date_facets');
      expect(String(sc.notice)).toContain('facet counts');
      const text = contentText(result);
      expect(text).toContain('| **Partial:** true');
      expect(text).toContain('**Top subjects:** jazz (2)');
    });

    it('documents partial responses on facets, enrichment.notice, and incomplete_results contract', () => {
      expect(String(locSearchItems.output.shape.subject_facets.description)).toMatch(/partial/i);
      expect(String(locSearchItems.output.shape.format_facets.description)).toMatch(/partial/i);
      expect(String(locSearchItems.output.shape.date_facets.description)).toMatch(/partial/i);
      expect(String(locSearchItems.enrichment?.notice.description)).toMatch(/partial/i);
      expect(locSearchItems.errors?.find((e) => e.reason === 'incomplete_results')).toMatchObject({
        code: JsonRpcErrorCode.ServiceUnavailable,
        retryable: true,
        thrownBy: 'service',
      });
    });
  });

  // #115: bounds/precedence/clamp are tabled in date-range.test.ts; prove wiring, wording, notices, and year-0 scope.
  describe('year bounds 0–9999 and year-0 scope (#115)', () => {
    it('keeps date_start and date_end Zod input schemas free of min(0)/max(9999) bounds', () => {
      const schema = z.toJSONSchema(locSearchItems.input, { io: 'input' }) as {
        properties: Record<string, { type?: string; minimum?: number; maximum?: number }>;
      };
      for (const field of ['date_start', 'date_end']) {
        expect(schema.properties[field]).toMatchObject({ type: 'integer' });
        expect(schema.properties[field]?.minimum).not.toBe(0);
        expect(schema.properties[field]?.maximum).not.toBe(9999);
      }
      expect(
        locSearchItems.input.safeParse({ query: 'map', date_start: -100, date_end: 19420101 })
          .success,
      ).toBe(true);
    });

    it.each([
      ['date_start', { date_start: 19420101, date_end: 19421231 }, 19420101],
      ['date_start', { date_start: 10_000 }, 10_000],
      ['date_end', { date_start: -100, date_end: 19420101 }, 19420101],
    ] as const)(
      'rejects %s > 9999 as invalid_date_range without mentioning YYYY-MM-DD and sends 0 requests',
      async (field, dates, value) => {
        const fetchSpy = vi.fn();
        vi.stubGlobal('fetch', fetchSpy);

        const result = await runToolContract(locSearchItems, { query: '*', ...dates });

        const error = wireError(result);
        expect(error).toMatchObject({
          code: JsonRpcErrorCode.ValidationError,
          data: { reason: 'invalid_date_range', retryable: false, field, [field]: value },
        });
        const hint = String(error.data?.recovery?.hint);
        expect(hint).toMatch(/0.{1,4}9999/);
        expect(hint).not.toContain('YYYY-MM-DD');
        const text = contentText(result);
        expect(text).toContain(`Recovery: ${hint}`);
        expect(text).toContain('reason invalid_date_range');
        expect(fetchSpy).not.toHaveBeenCalled();
      },
    );

    it('rejects date_end < 0 as invalid_date_range advising query or subject and sends 0 requests', async () => {
      const fetchSpy = vi.fn();
      vi.stubGlobal('fetch', fetchSpy);

      const result = await runToolContract(locSearchItems, {
        query: '*',
        date_start: -100,
        date_end: -200,
      });

      const error = wireError(result);
      expect(error).toMatchObject({
        code: JsonRpcErrorCode.ValidationError,
        data: { reason: 'invalid_date_range', retryable: false, field: 'date_end', date_end: -200 },
      });
      expect(error.message).toContain('BCE');
      const hint = String(error.data?.recovery?.hint);
      expect(hint).toContain('query');
      expect(hint).toContain('subject');
      expect(contentText(result)).toContain(`Recovery: ${hint}`);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('clamps negative date_start to 0000 and discloses it alongside limit-clamp, ceiling, and partial notices', async () => {
      const fetchSpy = serveByHost({
        'www.loc.gov': {
          ...(JSON.parse(makeSearchResponse()) as Record<string, unknown>),
          pagination: {
            of: 200_000,
            perpage: 250,
            page: 1,
            pages: 800,
            next: 'https://www.loc.gov/search/?sp=2',
          },
          'options.is_partial': true,
        },
      });

      const result = await runToolContract(locSearchItems, {
        query: '*',
        date_start: -100,
        date_end: 1942,
        limit: 500,
      });

      expect(result.isError).toBeFalsy();
      expect(new URL(String(fetchSpy.mock.calls[0]![0])).searchParams.get('dates')).toBe(
        '0000/1942',
      );
      const notice = String(structured(result).notice);
      expect(notice).toContain('-100');
      expect(notice).toContain('0000');
      expect(notice).toContain('500');
      expect(notice).toContain('100,000');
      expect(notice).toContain('partial');
      expect(renderedContentText(result)).toContain(notice);
    });

    it('composes negative date_start clamp notice with empty-result and out-of-range notices', async () => {
      serveByHost({
        'www.loc.gov': { results: [], pagination: { of: 0, perpage: 25, page: 1, pages: 0 } },
      });
      const empty = await runToolContract(locSearchItems, {
        query: 'roman',
        date_start: -100,
        date_end: 0,
      });
      const emptyNotice = String(structured(empty).notice);
      expect(emptyNotice).toContain('0000');
      expect(emptyNotice).toContain('No items matched "roman" in dates -100–0');
      expect(renderedContentText(empty)).toContain(emptyNotice);

      const oorFetch = vi.fn(async (url: string | URL) => {
        if (new URL(String(url)).hostname !== 'www.loc.gov') {
          throw new Error(`unmocked fetch: ${String(url)}`);
        }
        return new Response('Not Found', { status: 404 });
      });
      vi.stubGlobal('fetch', oorFetch);
      const oor = await runToolContract(locSearchItems, {
        query: 'roman',
        date_start: -50,
        page: 5,
      });
      expect(new URL(String(oorFetch.mock.calls[0]![0])).searchParams.get('dates')).toBe(
        `0000/${new Date().getFullYear()}`,
      );
      const oorNotice = String(structured(oor).notice);
      expect(oorNotice).toContain('0000');
      expect(oorNotice).toContain('Page 5 is out of range for "roman" in dates -50–');
      expect(renderedContentText(oor)).toContain(oorNotice);
    });

    it.each([
      [{ date_start: 0, date_end: 0 }, '0/0', 'in dates 0–0'],
      [{ date_start: 0 }, `0/${new Date().getFullYear()}`, 'in dates 0–.'],
      [{ date_end: 0 }, '0000/0', 'in dates –0.'],
    ])(
      'keeps year 0 unpadded, omits clamp notice, and preserves %s in empty-result scope',
      async (dates, sent, expectedScope) => {
        const fetchSpy = serveByHost({
          'www.loc.gov': { results: [], pagination: { of: 0, perpage: 25, page: 1, pages: 0 } },
        });
        const result = await runToolContract(locSearchItems, { query: 'map', ...dates });

        expect(new URL(String(fetchSpy.mock.calls[0]![0])).searchParams.get('dates')).toBe(sent);
        const notice = String(structured(result).notice);
        expect(notice).toContain(expectedScope);
        expect(notice).not.toContain('BCE');
        expect(renderedContentText(result)).toContain(notice);
      },
    );

    it('preserves year 0 in out-of-range scope', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string | URL) => {
          if (new URL(String(url)).hostname !== 'www.loc.gov') {
            throw new Error(`unmocked fetch: ${String(url)}`);
          }
          return new Response('Not Found', { status: 404 });
        }),
      );
      const result = await runToolContract(locSearchItems, {
        query: 'map',
        date_start: 0,
        date_end: 0,
        page: 2,
      });
      const notice = String(structured(result).notice);
      expect(notice).toContain('Page 2 is out of range for "map" in dates 0–0.');
      expect(renderedContentText(result)).toContain(notice);
    });

    it('documents 0–9999 bounds and BCE handling on input, enrichment.notice, and invalid_date_range', () => {
      expect(String(locSearchItems.input.shape.date_start.description)).toMatch(/0–9999.*0000/);
      expect(String(locSearchItems.input.shape.date_end.description)).toMatch(
        /0–9999.*query or subject/,
      );
      expect(String(locSearchItems.enrichment?.notice.description)).toContain('0000');
      const entry = locSearchItems.errors?.find((e) => e.reason === 'invalid_date_range');
      expect(entry?.when).toContain('9999');
      expect(entry?.when).toContain('BCE');
      expect(entry?.recovery).toContain('0 to 9999');
    });
  });

  // #119: full parsing table is in loc-api-service.test.ts; prove schema, structuredContent, and format() parity.
  describe('item row page_total (#119)', () => {
    it('returns page_total on captured Sanborn and cosmos000107 rows and renders **Pages:** in content[]', async () => {
      serveByHost({
        'www.loc.gov': {
          results: [
            SANBORN_09294_SEARCH.results[4]!,
            COSMOS_000107_SEARCH.results[0]!,
            {
              id: 'https://www.loc.gov/item/zero_pages/',
              url: 'https://www.loc.gov/item/zero_pages/',
              title: 'Zero Pages',
              resources: [{ url: 'https://www.loc.gov/resource/z/', files: 0 }],
            },
            {
              id: 'https://www.loc.gov/item/sanborn09294_006/',
              url: 'https://www.loc.gov/item/sanborn09294_006/',
              title: 'Undigitized Edition',
            },
            {
              id: 'https://www.loc.gov/resource/sn83030214/1912-04-16/ed-1/?sp=1',
              url: 'https://www.loc.gov/resource/sn83030214/1912-04-16/ed-1/?sp=1',
              title: 'Newspaper Page',
              resources: [
                { url: 'https://www.loc.gov/resource/sn83030214/1912-04-16/ed-1/', files: 1 },
              ],
            },
          ],
          pagination: { of: 5, perpage: 25, total: 1 },
        },
      });

      const result = await runToolContract(locSearchItems, { query: 'sanborn09294' });
      expect(result.isError).toBeFalsy();
      const items = structured(result).items as Array<{ id: string; page_total?: number }>;
      expect(items.map((i) => [i.id, i.page_total])).toEqual([
        ['sanborn09294_005', 10],
        ['cosmos000107', 1],
        ['zero_pages', 0],
        ['sanborn09294_006', undefined],
        ['resource/sn83030214/1912-04-16/ed-1/?sp=1', undefined],
      ]);
      expect(items[3]).not.toHaveProperty('page_total');
      expect(items[4]).not.toHaveProperty('page_total');

      const text = contentText(result);
      expect(text).toContain('**Pages:** 10');
      expect(text).toContain('**Pages:** 1');
      expect(text).toContain('**Pages:** 0');
      expect(text.match(/\*\*Pages:\*\*/g)).toHaveLength(3);
      expect(locSearchItems.description).toContain('page_total');
      expect(
        String(locSearchItems.output.shape.items.element.shape.page_total.description),
      ).toContain('libofcongress_get_item');
    });
  });

  describe('typographic punctuation (#114) and abbreviated-place subjects (#116)', () => {
    it('folds typographic double quotes in q, effectiveQuery, and empty/out-of-range/ceiling notices while leaving filters and apostrophes/dashes intact', async () => {
      const fetchSpy = serveByHost({
        'www.loc.gov': { results: [], pagination: { of: 0, perpage: 25, pages: 0 } },
      });
      const empty = await runToolContract(locSearchItems, {
        query: '\u201cchurch school\u201d women\u2019s 1861\u20131865',
        subject: '\u201cquoted\u201d',
        location: '\u201cd.c.\u201d',
        contributor: 'o\u2019neill, \u201ceugene\u201d',
      });
      const params = new URL(String(fetchSpy.mock.calls[0]![0])).searchParams;
      expect(params.get('q')).toBe('"church school" women\u2019s 1861\u20131865');
      expect(params.get('fa')).toBe(
        'subject:\u201cquoted\u201d|location:\u201cd.c.\u201d|contributor:o\u2019neill, \u201ceugene\u201d',
      );
      const emptySc = structured(empty);
      expect(emptySc.effectiveQuery).toBe('"church school" women\u2019s 1861\u20131865');
      expect(String(emptySc.notice)).toContain(
        'No items matched ""church school" women\u2019s 1861\u20131865"',
      );
      expect(renderedContentText(empty)).toContain(String(emptySc.notice));

      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string | URL) => {
          if (new URL(String(url)).hostname !== 'www.loc.gov') throw new Error('unexpected host');
          return new Response('Not Found', { status: 404 });
        }),
      );
      const oor = await runToolContract(locSearchItems, {
        query: '\u00abchurch school\u00bb',
        page: 2,
      });
      expect(structured(oor).effectiveQuery).toBe('"church school"');
      expect(String(structured(oor).notice)).toContain(
        'Page 2 is out of range for ""church school""',
      );
      expect(renderedContentText(oor)).toContain(String(structured(oor).notice));

      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string | URL) => {
          if (new URL(String(url)).hostname !== 'www.loc.gov') throw new Error('unexpected host');
          return new Response('Bad Request', { status: 400 });
        }),
      );
      const ceiling = await runToolContract(locSearchItems, {
        query: '\u201echurch school\u201c',
        page: 5000,
      });
      expect(String(structured(ceiling).notice)).toContain('for query ""church school""');
      expect(renderedContentText(ceiling)).toContain(String(structured(ceiling).notice));
    });

    it('folds typographic dashes in subject before splitting and on bare-date fallback', async () => {
      const fetchSpy = serveByHost({
        'www.loc.gov': JSON.parse(makeSearchResponse()) as unknown,
      });
      const res = await runToolContract(locSearchItems, {
        query: '*',
        subject: 'United States\u2014History\u2014Civil War, 1861\u20131865',
      });
      expect(new URL(String(fetchSpy.mock.calls[0]![0])).searchParams.get('fa')).toBe(
        'subject:united states|subject:history|subject:civil war',
      );
      expect(structured(res).effectiveSubjectTerms).toEqual([
        'united states',
        'history',
        'civil war',
      ]);

      const bare = await runToolContract(locSearchItems, {
        query: '*',
        subject: '1861\u20131865',
      });
      expect(new URL(String(fetchSpy.mock.calls[1]![0])).searchParams.get('fa')).toBe(
        'subject:1861-1865',
      );
      expect(structured(bare).effectiveSubjectTerms).toEqual(['1861-1865']);
    });

    it('keeps U+2019 curly apostrophe unchanged in subject with a one-way notice on non-empty, empty, and out-of-range pages', async () => {
      const fetchSpy = serveByHost({
        'www.loc.gov': JSON.parse(makeSearchResponse()) as unknown,
      });
      const hit = await runToolContract(locSearchItems, {
        query: '*',
        subject: 'Women\u2019s rights--Women\u2019s rights',
      });
      expect(new URL(String(fetchSpy.mock.calls[0]![0])).searchParams.get('fa')).toBe(
        'subject:women\u2019s rights|subject:women\u2019s rights',
      );
      expect(structured(hit).effectiveSubjectTerms).toEqual([
        'women\u2019s rights',
        'women\u2019s rights',
      ]);
      const hitNotice = String(structured(hit).notice);
      expect(hitNotice).toContain('"women\'s rights"');
      expect(hitNotice.match(/women's rights/g)).toHaveLength(1);
      expect(renderedContentText(hit)).toContain(hitNotice);

      // ASCII apostrophe and other single quotes raise no apostrophe notice.
      for (const subject of ["women's rights", 'women\u2018s rights']) {
        const res = await runToolContract(locSearchItems, { query: '*', subject });
        expect(structured(res)).not.toHaveProperty('notice');
      }

      serveByHost({
        'www.loc.gov': { results: [], pagination: { of: 0, perpage: 25, pages: 0 } },
      });
      const empty = await runToolContract(locSearchItems, {
        query: '*',
        subject: 'women\u2019s rights',
      });
      expect(String(structured(empty).notice)).toContain('"women\'s rights"');
      expect(String(structured(empty).notice)).toContain('No items matched "*"');

      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string | URL) => {
          if (new URL(String(url)).hostname !== 'www.loc.gov') throw new Error('unexpected host');
          return new Response('Not Found', { status: 404 });
        }),
      );
      const oor = await runToolContract(locSearchItems, {
        query: '*',
        subject: 'women\u2019s rights',
        page: 4,
      });
      expect(String(structured(oor).notice)).toContain('"women\'s rights"');
      expect(String(structured(oor).notice)).toContain('Page 4 is out of range');
    });

    it('preserves each derived filter on the wire when trimming edge pipes (#122)', async () => {
      const fetchSpy = serveByHost({
        'www.loc.gov': { results: [], pagination: { of: 0, perpage: 25 } },
      });
      const result = await runToolContract(locSearchItems, {
        query: '*',
        subject: ' | Philadelphia, Pa.|--|Women’s rights| ',
        location: '|Pennsylvania |',
        contributor: ' |Lange, Dorothea|',
      });
      expect(new URL(String(fetchSpy.mock.calls[0]![0])).searchParams.get('fa')).toBe(
        'subject:philadelphia, pa.|subject:women’s rights|location:Pennsylvania|contributor:Lange, Dorothea',
      );
      expect(structured(result).total).toBe(0);
      expect(structured(result).effectiveSubjectTerms).toEqual([
        'philadelphia, pa.',
        'women’s rights',
      ]);
      const notice = String(structured(result).notice);
      expect(notice).toContain('Search "philadelphia, pa" separately');
      expect(notice).toContain(`Also search "women's rights" separately`);
      expect(notice).toContain(
        'with subject terms "philadelphia, pa." + "women’s rights" in location "Pennsylvania" with contributor "Lange, Dorothea"',
      );
      expect(renderedContentText(result)).toContain(notice);
    });

    it('emits unique abbreviated-place alternate forms without altering fa or effectiveSubjectTerms (#116)', async () => {
      const fetchSpy = serveByHost({
        'www.loc.gov': JSON.parse(makeSearchResponse()) as unknown,
      });
      const dotted = await runToolContract(locSearchItems, {
        query: '*',
        subject: 'Gettysburg, Battle of, Gettysburg, Pa., 1863\u2014Maps',
      });
      expect(new URL(String(fetchSpy.mock.calls[0]![0])).searchParams.get('fa')).toBe(
        'subject:gettysburg, battle of, gettysburg, pa.|subject:maps',
      );
      expect(structured(dotted).effectiveSubjectTerms).toEqual([
        'gettysburg, battle of, gettysburg, pa.',
        'maps',
      ]);
      const notice = String(structured(dotted).notice);
      expect(notice).toContain('"gettysburg, battle of, gettysburg, pa"');
      expect(notice).toMatch(/separately/i);
      expect(notice).toMatch(/ANDs/i);
      expect(notice).toMatch(/both/i);
      expect(notice).toContain(
        'Pair any alternate with your other subject terms joined with "--".',
      );
      expect(renderedContentText(dotted)).toContain(notice);

      const undotted = await runToolContract(locSearchItems, {
        query: '*',
        subject: 'harpers ferry, w. va',
      });
      expect(String(structured(undotted).notice)).toContain('"harpers ferry, w. va."');
      expect(String(structured(undotted).notice)).not.toContain('Pair any alternate');

      const dedup = await runToolContract(locSearchItems, {
        query: '*',
        subject: 'Gettysburg, Pa.--Gettysburg, Pa., 1863--Antietam, Md.',
      });
      const dedupNotice = String(structured(dedup).notice);
      expect(dedupNotice).toContain('"gettysburg, pa"; "antietam, md"');
      expect(dedupNotice.match(/gettysburg, pa/g)).toHaveLength(1);

      const noMatch = await runToolContract(locSearchItems, {
        query: '*',
        subject: 'avery, tex',
      });
      expect(structured(noMatch)).not.toHaveProperty('notice');
    });

    it('composes abbreviated-place and curly-apostrophe notices with clamp, BCE-start, partial, ceiling, empty, and out-of-range notices', async () => {
      serveByHost({
        'www.loc.gov': {
          ...(JSON.parse(
            makeSearchResponse({ pagination: { of: 200_000, perpage: 250, total: 800 } }),
          ) as Record<string, unknown>),
          'options.is_partial': true,
        },
      });
      const busy = await runToolContract(locSearchItems, {
        query: '*',
        subject: 'St. John\u2019s, Nfld.',
        limit: 300,
        date_start: -50,
      });
      const busyNotice = String(structured(busy).notice);
      expect(busyNotice).toContain('Requested limit 300 exceeds');
      expect(busyNotice).toContain('date_start (-50) is before year 0');
      expect(busyNotice).toContain('"st. john\'s, nfld."');
      expect(busyNotice).toContain('"st. john\u2019s, nfld"');
      expect(busyNotice).toContain('~100,000');
      expect(busyNotice).toContain('partial');
      expect(renderedContentText(busy)).toContain(busyNotice);

      serveByHost({
        'www.loc.gov': { results: [], pagination: { of: 0, perpage: 25, pages: 0 } },
      });
      const empty = await runToolContract(locSearchItems, {
        query: '*',
        subject: 'Gettysburg, Pa.',
      });
      expect(String(structured(empty).notice)).toContain('"gettysburg, pa"');
      expect(String(structured(empty).notice)).toContain('No items matched "*"');

      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string | URL) => {
          if (new URL(String(url)).hostname !== 'www.loc.gov') throw new Error('unexpected host');
          return new Response('Not Found', { status: 404 });
        }),
      );
      const oor = await runToolContract(locSearchItems, {
        query: '*',
        subject: 'Gettysburg, Pa.',
        page: 3,
      });
      expect(String(structured(oor).notice)).toContain('"gettysburg, pa"');
      expect(String(structured(oor).notice)).toContain('Page 3 is out of range');
    });

    it('documents typographic folding, curly apostrophes, and abbreviated-place splits in tool schemas', () => {
      expect(String(locSearchItems.input.shape.query.description)).toMatch(/double quote/i);
      expect(String(locSearchItems.input.shape.subject.description)).toMatch(/abbreviated place/i);
      expect(String(locSearchItems.input.shape.subject.description)).toMatch(/apostrophe/i);
      expect(String(locSearchItems.enrichment?.effectiveQuery.description)).toMatch(
        /double quote/i,
      );
      expect(String(locSearchItems.enrichment?.notice.description)).toMatch(/abbreviated-place/i);
      expect(String(locSearchItems.enrichment?.notice.description)).toMatch(/apostrophe/i);
    });
  });

  // Rate-limit test last — sets module-level rateLimitBlockedUntil, must not bleed into other tests
  it('forwards the most specific rate-limit hint on both surfaces: a fresh 429, then the running block (#44)', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(new Response('Rate limited', { status: 429 }));
    vi.stubGlobal('fetch', fetchSpy);

    const fresh = await runToolContract(locSearchItems, { query: 'anything' });
    const freshError = wireError(fresh);
    expect(freshError).toMatchObject({
      code: JsonRpcErrorCode.RateLimited,
      data: { reason: 'rate_limit_exceeded', retryable: false },
    });
    const freshHint = String(freshError.data?.recovery?.hint);
    expect(freshHint).toMatch(/1 hour/);
    expect(contentText(fresh)).toContain(`Recovery: ${freshHint}`);

    // The block is live now: the next call fails before any request and says how long is left.
    const blocked = await runToolContract(locSearchItems, { query: 'anything' });
    const blockedError = wireError(blocked);
    expect(blockedError).toMatchObject({
      code: JsonRpcErrorCode.RateLimited,
      data: { reason: 'rate_limit_exceeded', blockedUntil: expect.any(String) },
    });
    const blockedHint = String(blockedError.data?.recovery?.hint);
    expect(blockedHint).toMatch(/60 more minute/);
    expect(blockedHint).toContain(String(blockedError.data?.blockedUntil));
    expect(contentText(blocked)).toContain(`Recovery: ${blockedHint}`);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
