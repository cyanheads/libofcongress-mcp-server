/**
 * @fileoverview Tests for libofcongress_browse_collections tool.
 * @module tests/tools/libofcongress-browse-collections.tool.test
 */

import { config } from '@cyanheads/mcp-ts-core/config';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import {
  createInMemoryStorage,
  createMockContext,
  getEnrichment,
  runToolContract,
} from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { locBrowseCollections } from '@/mcp-server/tools/definitions/libofcongress-browse-collections.tool.js';
import { initLocApiService } from '@/services/loc-api/loc-api-service.js';
import { COLLECTION_ENTITY_ROWS } from '../fixtures/loc-text.js';
import { serveByHost } from '../helpers/loc-fetch.js';
import {
  contentText,
  contractRecovery,
  renderedContentText,
  structured,
  wireError,
} from '../helpers/tool-result.js';

/**
 * Live-shaped LOC /collections/ payload: results point at an /about-this-collection/ subpage,
 * carry a top-level `count`, and paginate with a `results` display range and no `pages` key.
 * The Aaron Copland entry is the load-bearing one — its title does not match its route, so a
 * title-derived slug ("aaron-copland-collection") is visibly wrong.
 */
function makeCollectionsResponse(overrides: { results?: object[]; pagination?: object } = {}) {
  return JSON.stringify({
    results: overrides.results ?? [
      {
        url: 'https://www.loc.gov/collections/aaron-copland/about-this-collection/',
        title: 'Aaron Copland Collection',
        description: 'Music manuscripts, correspondence, and photographs of Aaron Copland.',
        count: 982,
        item: { total: 941, digitized: 941 },
      },
      {
        url: 'https://www.loc.gov/collections/baseball-cards/about-this-collection/',
        title: 'Baseball Cards',
        description: 'Historic baseball card collection.',
        count: 2100,
      },
    ],
    pagination: overrides.pagination ?? {
      total: 2,
      perpage: 25,
      results: '1 - 2',
    },
  });
}

function mockFetch(body: string, status = 200) {
  return vi.fn().mockResolvedValue(
    new Response(body, {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

describe('locBrowseCollections upstream text (#65)', () => {
  beforeEach(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unmocked fetch'));
    initLocApiService(config, await createInMemoryStorage());
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('decodes the captured descriptions and escapes markup in content[] only', async () => {
    serveByHost({
      'www.loc.gov': {
        results: [
          ...COLLECTION_ENTITY_ROWS,
          {
            title: 'Posters &lt;WPA&gt;',
            description: ['# Art\r\nfor the &lt;b&gt;people&lt;/b&gt;.'],
            url: 'https://www.loc.gov/collections/wpa-posters/about-this-collection/',
            count: 907,
          },
        ],
        pagination: { of: 3, perpage: 25, pages: 1 },
      },
    });
    const result = await runToolContract(locBrowseCollections, {});
    const collections = structured(result).collections as Array<Record<string, unknown>>;
    expect(collections[0]!.description).toMatch(/hymn “Amazing Grace” from/);
    expect(collections[2]).toMatchObject({
      slug: 'wpa-posters',
      title: 'Posters <WPA>',
      description: '# Art\r\nfor the <b>people</b>.',
    });
    const text = contentText(result);
    expect(text).toContain('Paris by storm at the Théâtre du Châtelet in May of 1909');
    expect(text).not.toMatch(/&(?:[A-Za-z][A-Za-z0-9]*|#\d+|#[xX][0-9A-Fa-f]+);/);
    expect(text).toContain('\n## Posters \\<WPA>\n**Slug:** wpa-posters\n');
    expect(renderedContentText(result)).toContain('# Art\nfor the <b>people</b>.');
  });
});

describe('locBrowseCollections', () => {
  beforeEach(async () => {
    const storage = await createInMemoryStorage();
    initLocApiService(config, storage);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns collections when called without a query', async () => {
    vi.stubGlobal('fetch', mockFetch(makeCollectionsResponse()));
    const ctx = createMockContext({ errors: locBrowseCollections.errors });
    const input = locBrowseCollections.input.parse({});
    const result = await locBrowseCollections.handler(input, ctx);

    expect(result.collections).toHaveLength(2);
    expect(result.collections[0]!.slug).toBe('aaron-copland');
    expect(result.collections[0]!.title).toBe('Aaron Copland Collection');
    expect(result.collections[0]!.url).toContain('aaron-copland');
    expect(result.total).toBe(2);
    // Enrichment echoes total for both structuredContent and content[] clients
    const enrichment = getEnrichment(ctx);
    expect(enrichment.totalCount).toBe(2);
  });

  it('extracts the route slug, not a title-derived one, from every collection URL', async () => {
    vi.stubGlobal('fetch', mockFetch(makeCollectionsResponse()));
    const ctx = createMockContext({ errors: locBrowseCollections.errors });
    const input = locBrowseCollections.input.parse({});
    const result = await locBrowseCollections.handler(input, ctx);

    expect(result.collections.map((c) => c.slug)).toEqual(['aaron-copland', 'baseball-cards']);
    for (const col of result.collections) {
      expect(col.slug).not.toContain('/');
      // The slug must round-trip to the collection's own route
      expect(col.url).toContain(`/collections/${col.slug}/`);
    }
  });

  it('populates item_count from the upstream count through the full handler path', async () => {
    vi.stubGlobal('fetch', mockFetch(makeCollectionsResponse()));
    const ctx = createMockContext({ errors: locBrowseCollections.errors });
    const input = locBrowseCollections.input.parse({});
    const result = await locBrowseCollections.handler(input, ctx);

    // 982 is the collection-level count; 941 is the nested item.total on the same result
    expect(result.collections[0]!.item_count).toBe(982);
    expect(result.collections[1]!.item_count).toBe(2100);
  });

  it('renders item_count from a live-shaped upstream payload in format()', async () => {
    vi.stubGlobal('fetch', mockFetch(makeCollectionsResponse()));
    const ctx = createMockContext({ errors: locBrowseCollections.errors });
    const input = locBrowseCollections.input.parse({});
    const result = await locBrowseCollections.handler(input, ctx);

    const blocks = locBrowseCollections.format!(locBrowseCollections.output.parse(result));
    const text = (blocks[0] as { type: 'text'; text: string }).text;
    expect(text).toContain('**Slug:** aaron-copland');
    expect(text).toContain('**Items:** 982');
  });

  it('sends keyword query param when query is provided', async () => {
    const fetchSpy = mockFetch(makeCollectionsResponse());
    vi.stubGlobal('fetch', fetchSpy);
    const ctx = createMockContext({ errors: locBrowseCollections.errors });
    const input = locBrowseCollections.input.parse({ query: 'civil war' });
    await locBrowseCollections.handler(input, ctx);

    const calledUrl = (fetchSpy.mock.calls[0]![0] as string) ?? '';
    expect(calledUrl).toContain('civil');
  });

  it('omits q param when query is empty string (form-client payload)', async () => {
    const fetchSpy = mockFetch(makeCollectionsResponse());
    vi.stubGlobal('fetch', fetchSpy);
    const ctx = createMockContext({ errors: locBrowseCollections.errors });
    const input = locBrowseCollections.input.parse({ query: '' });
    await locBrowseCollections.handler(input, ctx);

    const calledUrl = (fetchSpy.mock.calls[0]![0] as string) ?? '';
    expect(calledUrl).not.toContain('&q=');
  });

  it('populates enrichment.notice and returns empty array on no results with keyword', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch(
        makeCollectionsResponse({
          results: [],
          pagination: { total: 0, perpage: 25, pages: 0 },
        }),
      ),
    );
    const ctx = createMockContext({ errors: locBrowseCollections.errors });
    const input = locBrowseCollections.input.parse({ query: 'xyzzy_no_match' });
    const result = await locBrowseCollections.handler(input, ctx);

    expect(result.collections).toHaveLength(0);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.notice).toBeDefined();
    expect(String(enrichment.notice)).toContain('xyzzy_no_match');
    expect(enrichment.totalCount).toBe(0);
  });

  it('enriches totalCount 0 when upstream reports a nonzero total with empty results', async () => {
    // LOC returns pagination.total: 1 with results: [] for a no-match keyword. The enriched
    // totalCount must agree with the returned total (0), not the raw upstream count.
    vi.stubGlobal(
      'fetch',
      mockFetch(
        makeCollectionsResponse({
          results: [],
          pagination: { total: 1, perpage: 2, pages: 0 },
        }),
      ),
    );
    const ctx = createMockContext({ errors: locBrowseCollections.errors });
    const input = locBrowseCollections.input.parse({
      query: 'zzzz_no_such_collection_abcdef',
      limit: 2,
    });
    const result = await locBrowseCollections.handler(input, ctx);

    expect(result.collections).toHaveLength(0);
    expect(result.total).toBe(0);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.totalCount).toBe(0);
  });

  it('computes has_next correctly', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch(makeCollectionsResponse({ pagination: { total: 50, perpage: 25, pages: 2 } })),
    );
    const ctx = createMockContext({ errors: locBrowseCollections.errors });
    const input = locBrowseCollections.input.parse({ page: 1 });
    const result = await locBrowseCollections.handler(input, ctx);
    expect(result.has_next).toBe(true);
  });

  it('throws ServiceUnavailable on HTML response', async () => {
    vi.stubGlobal('fetch', mockFetch('<!DOCTYPE html><html><body>Blocked</body></html>', 200));
    const ctx = createMockContext({ errors: locBrowseCollections.errors });
    const input = locBrowseCollections.input.parse({});
    await expect(locBrowseCollections.handler(input, ctx)).rejects.toThrow();
  });

  it('format() renders slug, title, description, item_count, and URL', () => {
    const output = locBrowseCollections.output.parse({
      collections: [
        {
          slug: 'civil-war-glass-negatives',
          title: 'Civil War Glass Negatives',
          description: 'Glass negatives from the Civil War era.',
          item_count: 7616,
          url: 'https://www.loc.gov/collections/civil-war-glass-negatives/',
        },
      ],
      total: 1,
      page: 1,
      pages: 1,
      has_next: false,
    });
    const blocks = locBrowseCollections.format!(output);
    expect(blocks[0]!.type).toBe('text');
    const text = (blocks[0] as { type: 'text'; text: string }).text;
    expect(text).toContain('civil-war-glass-negatives');
    expect(text).toContain('Civil War Glass Negatives');
    expect(text).toContain('7616');
    expect(text).toContain('https://www.loc.gov/collections/civil-war-glass-negatives/');
  });

  it('format() renders sparse collection — no description or item_count', () => {
    const output = locBrowseCollections.output.parse({
      collections: [
        {
          slug: 'sparse-col',
          title: 'Sparse Collection',
          url: 'https://www.loc.gov/collections/sparse-col/',
        },
      ],
      total: 1,
      page: 1,
      pages: 1,
      has_next: false,
    });
    const blocks = locBrowseCollections.format!(output);
    const text = (blocks[0] as { type: 'text'; text: string }).text;
    expect(text).toContain('sparse-col');
    expect(text).toContain('Sparse Collection');
  });

  it('format() renders pagination summary when results are empty', () => {
    const output = locBrowseCollections.output.parse({
      collections: [],
      total: 0,
      page: 1,
      pages: 0,
      has_next: false,
    });
    const blocks = locBrowseCollections.format!(output);
    const text = (blocks[0] as { type: 'text'; text: string }).text;
    // Pagination summary line must always be present; notice is in the enrichment trailer
    expect(text).toContain('Total:');
    expect(text).toContain('Page:');
  });

  it('returns empty result with enrichment.notice when out-of-range page (page > 1, pages === 0)', async () => {
    vi.stubGlobal('fetch', mockFetch('', 400));
    const ctx = createMockContext({ errors: locBrowseCollections.errors });
    // Page 5000 at the default 25 per page lies past the ~100k retrieval ceiling, where LOC 400s.
    const input = locBrowseCollections.input.parse({ page: 5000 });
    const result = await locBrowseCollections.handler(input, ctx);

    expect(result.collections).toHaveLength(0);
    expect(result.has_next).toBe(false);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.notice).toBeDefined();
    expect(String(enrichment.notice)).toContain('5');
  });

  it.each([
    [400, 1],
    [400, 5],
    [520, 1],
  ])(
    'fails HTTP %i on page %i (within the ceiling) as upstream_unavailable carrying the status, on both surfaces (#86)',
    async (status, page) => {
      vi.stubGlobal('fetch', mockFetch('', status));
      const result = await runToolContract(locBrowseCollections, { query: 'jazz', page });

      const error = wireError(result);
      const hint = contractRecovery(locBrowseCollections, 'upstream_unavailable');
      expect(error).toMatchObject({
        code: JsonRpcErrorCode.ServiceUnavailable,
        data: { reason: 'upstream_unavailable', status, recovery: { hint } },
      });
      const text = contentText(result);
      expect(text).toContain(`Recovery: ${hint}`);
      expect(text).not.toMatch(/No collections matched|out of range/);
    },
  );

  it('returns collections served beyond the computed count instead of discarding them (#33 Bug B)', async () => {
    // A page past the computed count can still carry real collections — the old guard discarded them.
    vi.stubGlobal(
      'fetch',
      mockFetch(
        makeCollectionsResponse({
          results: [
            {
              url: 'https://www.loc.gov/collections/some-col/',
              title: 'Some Collection',
            },
          ],
          pagination: { total: 50, perpage: 25, pages: 2 },
        }),
      ),
    );
    const ctx = createMockContext({ errors: locBrowseCollections.errors });
    const input = locBrowseCollections.input.parse({ page: 10 });
    const result = await locBrowseCollections.handler(input, ctx);

    expect(result.collections).toHaveLength(1);
    expect(result.collections[0]!.slug).toBe('some-col');
    expect(result.page).toBe(10);
    expect(result.pages).toBeGreaterThanOrEqual(result.page);
    expect(getEnrichment(ctx).notice).toBeUndefined();
  });

  it('reads total from `of` (the collection count), not the LOC page-count `total`', async () => {
    // Live /collections/ shape: `of` is the collection count, `total` the page count.
    vi.stubGlobal(
      'fetch',
      mockFetch(
        makeCollectionsResponse({
          pagination: { of: 583, total: 24, perpage: 25, results: '1 - 25' },
        }),
      ),
    );
    const ctx = createMockContext({ errors: locBrowseCollections.errors });
    const result = await locBrowseCollections.handler(locBrowseCollections.input.parse({}), ctx);

    expect(result.total).toBe(583);
    expect(getEnrichment(ctx).totalCount).toBe(583);
  });

  it('returns empty result with no-query-fallback enrichment.notice when query absent and results empty', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch(
        makeCollectionsResponse({
          results: [],
          pagination: { total: 0, perpage: 25, pages: 0 },
        }),
      ),
    );
    const ctx = createMockContext({ errors: locBrowseCollections.errors });
    const input = locBrowseCollections.input.parse({});
    const result = await locBrowseCollections.handler(input, ctx);

    expect(result.collections).toHaveLength(0);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.notice).toBeDefined();
    // No keyword case — should mention temporary unavailability
    expect(String(enrichment.notice)).toContain('unavailable');
  });

  it('rejects limit=0 at schema level', () => {
    expect(() => locBrowseCollections.input.parse({ limit: 0 })).toThrow();
  });

  it('accepts limits above the per-call cap', () => {
    expect(locBrowseCollections.input.parse({ limit: 1000 }).limit).toBe(1000);
    expect(locBrowseCollections.input.parse({ limit: 1001 }).limit).toBe(1001);
  });

  it.each([1600, 5000])(
    'serves limit %i as a 1000-collection page and discloses the clamp on both surfaces',
    async (limit) => {
      const fetchSpy = mockFetch(
        makeCollectionsResponse({ pagination: { of: 5583, total: 6, perpage: 1000 } }),
      );
      vi.stubGlobal('fetch', fetchSpy);

      const result = await runToolContract(locBrowseCollections, { limit });

      expect(new URL(fetchSpy.mock.calls[0]![0] as string).searchParams.get('c')).toBe('1000');
      const sc = structured(result);
      expect(sc).toMatchObject({
        total: 5583,
        page: 1,
        pages: 6,
        has_next: true,
        effectiveLimit: 1000,
      });
      expect(sc.notice).toBe(
        `Requested limit ${limit} exceeds the per-call cap of 1000; this page holds up to 1000 results, and page numbers count 1000-result pages. Request page 2 with limit 1000 for the next results.`,
      );
      expect(contentText(result)).toContain(String(sc.notice));
      expect(contentText(result)).toContain('**effectiveLimit:** 1000');
    },
  );

  it('combines the clamp notice with the out-of-range notice', async () => {
    vi.stubGlobal('fetch', mockFetch(JSON.stringify({ exception: 'not found' }), 404));

    const sc = structured(await runToolContract(locBrowseCollections, { limit: 1600, page: 7 }));

    expect(sc).toMatchObject({ collections: [], pages: 0, has_next: false, effectiveLimit: 1000 });
    const notice = String(sc.notice);
    expect(notice).toMatch(
      /^Requested limit 1600 exceeds the per-call cap of 1000; this page holds up to 1000 results, and page numbers count 1000-result pages\. Page 7 is out of range/,
    );
  });

  it('rejects page=0 at schema level', () => {
    expect(() => locBrowseCollections.input.parse({ page: 0 })).toThrow();
  });

  it.each([
    { args: { limit: 3, page: 9999 }, mentions: ['Page 9999'] },
    { args: { query: 'baseball', limit: 3, page: 40 }, mentions: ['Page 40', '"baseball"'] },
  ])(
    'returns the out-of-range notice, not an error, for a 404 on page $args.page (#40)',
    async ({ args, mentions }) => {
      const fetchSpy = mockFetch(JSON.stringify({ exception: 'not found' }), 404);
      vi.stubGlobal('fetch', fetchSpy);
      const result = await runToolContract(locBrowseCollections, args);

      expect(result.isError).toBeFalsy();
      const sc = structured(result);
      expect(sc).toMatchObject({
        collections: [],
        total: 0,
        page: args.page,
        pages: 0,
        has_next: false,
        totalCount: 0,
      });
      const notice = String(sc.notice);
      for (const m of mentions) expect(notice).toContain(m);
      expect(notice).toContain('page 1');
      expect(renderedContentText(result)).toContain(notice);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    },
  );

  describe('partial search responses (#112)', () => {
    const CAPTURED_PARTIAL_EMPTY = {
      'options.is_partial': true,
      pagination: { current: 1, from: 0, of: 0, perpage: 2, results: '0 - 0', to: 0, total: 1 },
      results: [],
    };

    it('requests options.is_partial in at= and treats {} as complete', async () => {
      const fetchSpy = serveByHost({
        'www.loc.gov': {
          ...(JSON.parse(makeCollectionsResponse()) as Record<string, unknown>),
          'options.is_partial': {},
        },
      });
      const result = await runToolContract(locBrowseCollections, {});
      expect(new URL(String(fetchSpy.mock.calls[0]![0])).searchParams.get('at')).toBe(
        'results,pagination,options.is_partial',
      );
      const sc = structured(result);
      expect(sc).not.toHaveProperty('partial');
      expect(sc).not.toHaveProperty('notice');
      expect(contentText(result)).not.toContain('**Partial:**');
    });

    it('marks partial responses with rows, omits facet mentions, and preserves clamp notice', async () => {
      serveByHost({
        'www.loc.gov': {
          ...(JSON.parse(makeCollectionsResponse()) as Record<string, unknown>),
          'options.is_partial': true,
        },
      });
      const result = await runToolContract(locBrowseCollections, { limit: 1001 });
      const sc = structured(result);
      expect(sc.partial).toBe(true);
      expect(contentText(result).split('\n')[0]).toContain('| **Partial:** true');
      const notice = String(sc.notice);
      expect(notice).toContain('Requested limit 1001 exceeds');
      expect(notice).toContain('lower bounds');
      expect(notice).toContain('has_next: false');
      expect(notice).not.toMatch(/facet/i);
      expect(renderedContentText(result)).toContain('has_next: false');
    });

    it('fails captured partial empty collections on page 1 and page 3 after one request', async () => {
      for (const page of [1, 3]) {
        const fetchSpy = serveByHost({
          'www.loc.gov': {
            ...CAPTURED_PARTIAL_EMPTY,
            pagination: { ...CAPTURED_PARTIAL_EMPTY.pagination, pages: 0 },
          },
        });
        const result = await runToolContract(locBrowseCollections, { page });
        expect(wireError(result)).toMatchObject({
          code: JsonRpcErrorCode.ServiceUnavailable,
          data: { reason: 'incomplete_results', retryable: true },
        });
        expect(fetchSpy).toHaveBeenCalledTimes(1);
      }
    });

    it('documents partial responses in enrichment.notice without mentioning facets', () => {
      const desc = String(locBrowseCollections.enrichment?.notice.description);
      expect(desc).toMatch(/partial/i);
      expect(desc).not.toMatch(/facet/i);
    });
  });

  describe('typographic double-quote folding (#114)', () => {
    it('folds typographic double quotes in q and quotes the normalized query in empty and out-of-range notices without adding effectiveQuery', async () => {
      const fetchSpy = serveByHost({
        'www.loc.gov': { results: [], pagination: { of: 0, perpage: 25, pages: 0 } },
      });
      const empty = await runToolContract(locBrowseCollections, {
        query: ' \u201ccivil war\u201d \u201961 ',
      });
      expect(new URL(String(fetchSpy.mock.calls[0]![0])).searchParams.get('q')).toBe(
        '"civil war" \u201961',
      );
      const emptySc = structured(empty);
      expect(emptySc).not.toHaveProperty('effectiveQuery');
      expect(locBrowseCollections.enrichment).not.toHaveProperty('effectiveQuery');
      expect(String(emptySc.notice)).toContain('No collections matched ""civil war" \u201961".');
      expect(renderedContentText(empty)).toContain(String(emptySc.notice));

      vi.stubGlobal('fetch', mockFetch('', 404));
      const oor = await runToolContract(locBrowseCollections, {
        query: '\u00abbaseball\u00bb',
        page: 3,
      });
      const oorNotice = String(structured(oor).notice);
      expect(oorNotice).toContain('matching ""baseball"".');
      expect(renderedContentText(oor)).toContain(oorNotice);
      expect(String(locBrowseCollections.input.shape.query.description)).toMatch(/double quote/i);
    });
  });

  // Rate-limit test last — sets module-level rateLimitBlockedUntil
  it('forwards the most specific rate-limit hint on both surfaces: a fresh 429, then the running block (#44)', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(new Response('Too Many Requests', { status: 429 }));
    vi.stubGlobal('fetch', fetchSpy);

    const fresh = await runToolContract(locBrowseCollections, {});
    const freshError = wireError(fresh);
    expect(freshError).toMatchObject({
      code: JsonRpcErrorCode.RateLimited,
      data: { reason: 'rate_limit_exceeded', retryable: false },
    });
    const freshHint = String(freshError.data?.recovery?.hint);
    expect(freshHint).toMatch(/1 hour/);
    expect(contentText(fresh)).toContain(`Recovery: ${freshHint}`);

    const blocked = await runToolContract(locBrowseCollections, {});
    const blockedHint = String(wireError(blocked).data?.recovery?.hint);
    expect(blockedHint).toMatch(/60 more minute/);
    expect(contentText(blocked)).toContain(`Recovery: ${blockedHint}`);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
