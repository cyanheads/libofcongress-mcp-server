/**
 * @fileoverview Tests for libofcongress_get_newspaper_page tool.
 * @module tests/tools/libofcongress-get-newspaper-page.tool.test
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
import { locGetItem } from '@/mcp-server/tools/definitions/libofcongress-get-item.tool.js';
import { locGetNewspaperPage } from '@/mcp-server/tools/definitions/libofcongress-get-newspaper-page.tool.js';
import { fencedText } from '@/mcp-server/tools/render-text.js';
import { initLocApiService } from '@/services/loc-api/loc-api-service.js';
import {
  MANUSCRIPT_ITEM_MM77093930,
  NEWSPAPER_ISSUE_SN83030214_1912_04_16,
} from '../fixtures/loc-items.js';
import { NEWSPAPER_PAGE_1_TEXT } from '../fixtures/loc-page-text.js';
import {
  BOOK_BLANK_PAGE_3,
  BOOK_BLANK_PAGE_3_TEXT,
  BOOK_PAGE_11,
  BOOK_PAGE_11_TEXT,
  CRHP_DIXON_PAGE_11,
  CRHP_DIXON_TEI_EXCERPT,
  FIRST_INAUGURAL_PAGE_1,
  FIRST_INAUGURAL_TEI,
  GETTYSBURG_NICOLAY_PAGE_1,
  GETTYSBURG_NICOLAY_TEI,
  MANUSCRIPT_IMAGE_ONLY_PAGE_2,
  MANUSCRIPT_PAGE_3,
  MANUSCRIPT_PAGE_3_TEXT,
  MANUSCRIPT_PAGE_4,
  MANUSCRIPT_PAGE_4_TEXT,
  NEWSPAPER_ED2_PAGE_2,
  NEWSPAPER_PAGE_1,
  RARE_BOOK_PAMPHLET_PAGE_1,
  RARE_BOOK_PAMPHLET_TEI_EXCERPT,
  VHP_ALEXANDER_RESOURCE,
  VHP_ALEXANDER_TEI_EXCERPT,
} from '../fixtures/loc-pages.js';
import { TITANIC_OCR_EXCERPT } from '../fixtures/loc-text.js';
import { serveByHost } from '../helpers/loc-fetch.js';
import {
  contentText,
  contractRecovery,
  renderedContentText,
  structured,
  wireError,
} from '../helpers/tool-result.js';

const PAGE_URL = 'https://www.loc.gov/resource/sn84026749/1900-01-01/ed-1/?sp=1';

/**
 * The `item` block of a `?fo=json&at=item,resource` page response, keyed and shaped as LOC
 * sends it: facets are arrays, `place_of_publication` a plain string.
 */
const PAGE_ITEM = {
  newspaper_title: ['The daily Oklahoman'],
  partof_title: ['the daily oklahoman (oklahoma city, okla.) 1894-current'],
  location_state: ['oklahoma'],
  place_of_publication: 'Oklahoma City, Okla.',
  number_edition: ['1'],
  date_issued: '1900-01-01',
};

const PAGE_TEXT_SERVICE =
  'https://tile.loc.gov/text-services/word-coordinates-service?segment=%2Ffiles%2Fsn84026749%2F1900-01-01%2Fed-1%2Fseq-1&format=alto_xml&full_text=1';

/**
 * The service makes two fetches when the page response carries `fulltext_service`:
 * 1. Page JSON — the `item` block (publication metadata), the `resource` block (segment_count),
 *    and the top-level `fulltext_service` (the page's text service)
 * 2. tile.loc.gov JSON for the text (shape: { "<key>": { full_text: "..." } })
 *
 * fetchSpy is called sequentially; we alternate responses via mockImplementation.
 * `overrides` patch the resource block, except `fulltext_service`, which is top-level as LOC
 * sends it (pass `fulltext_service: undefined` for a page without text). Pass `item: null` to
 * omit the item block. On a newspaper page `resource.fulltext_file` is the same URL.
 */
function makeResourceResponse(
  overrides: Record<string, unknown> = {},
  item: Record<string, unknown> | null = PAGE_ITEM,
) {
  const { fulltext_service, ...resource } = { fulltext_service: PAGE_TEXT_SERVICE, ...overrides };
  return JSON.stringify({
    ...(item && { item }),
    resource: {
      url: 'https://www.loc.gov/resource/sn84026749/1900-01-01/ed-1/',
      segment_count: 8,
      fulltext_file: PAGE_TEXT_SERVICE,
      ...resource,
    },
    ...(fulltext_service !== undefined && { fulltext_service }),
  });
}

/** tile.loc.gov returns JSON, not ALTO XML. */
const OCR_JSON = JSON.stringify({
  '/service/ndnp/batch/0088.xml': { full_text: 'Hello World', height: 1000, width: 800 },
});

function mockFetchSequence(...responses: Array<{ body: string; status?: number }>) {
  let callIndex = 0;
  return vi.fn().mockImplementation(() => {
    const { body, status = 200 } = responses[callIndex % responses.length] ?? { body: '' };
    callIndex++;
    return Promise.resolve(
      new Response(body, { status, headers: { 'Content-Type': 'application/json' } }),
    );
  });
}

describe('locGetNewspaperPage upstream text (#65)', () => {
  beforeEach(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unmocked fetch'));
    initLocApiService(config, await createInMemoryStorage());
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  /** Serves `PAGE_URL` with the item block `item` and its text service with `ocr`. */
  function servePage(item: Record<string, unknown>, ocr: string) {
    serveByHost({
      'www.loc.gov': JSON.parse(makeResourceResponse({}, item)),
      'tile.loc.gov': { '/0001.xml': { full_text: ocr } },
    });
  }

  it('fences the OCR text: the fenced text is ocr_text, and nothing in it reads as Markdown', async () => {
    servePage(PAGE_ITEM, TITANIC_OCR_EXCERPT);
    const result = await runToolContract(locGetNewspaperPage, { page_url: PAGE_URL });
    expect(structured(result).ocr_text).toBe(TITANIC_OCR_EXCERPT);
    expect(contentText(result)).toContain(`\n\`\`\`\n${TITANIC_OCR_EXCERPT}\n\`\`\``);
  });

  it.each(['', '  ', 'needle', '"" needle', '"needle'])(
    'keeps unsliced OCR and passage responses for match %j',
    async (match) => {
      servePage(PAGE_ITEM, 'a needle 🖋');
      const result = await runToolContract(locGetNewspaperPage, {
        page_url: PAGE_URL,
        match,
      });
      const page = structured(result);
      expect(page).not.toHaveProperty('text_total');
      expect(page).not.toHaveProperty('next_offset');
      expect(page.ocr_text).toBe(match.trim() ? '' : 'a needle 🖋');
      if (match.trim()) {
        expect(page).toMatchObject({ match_count: 1, matches: ['a needle 🖋'] });
        expect(contentText(result)).toContain('**Match count:** 1\n\n**Passage 1**');
      } else {
        expect(page).not.toHaveProperty('matches');
      }
      expect(contentText(result)).toContain('\n```\na needle 🖋\n```');
      expect(contentText(result)).not.toMatch(/Text total|Next offset/);
    },
  );

  it.each(['""', '" \t "', '"', '\u201c\u201d', '\u201c   \u201d', '\u00ab\u00bb', '\u201c'])(
    'rejects a termless match %j before fetching',
    async (match) => {
      servePage(PAGE_ITEM, 'text');
      const result = await runToolContract(locGetNewspaperPage, { page_url: PAGE_URL, match });
      expect(globalThis.fetch).not.toHaveBeenCalled();
      const hint = 'Supply words or a nonempty double-quoted phrase, or omit match.';
      expect(wireError(result)).toMatchObject({
        code: JsonRpcErrorCode.ValidationError,
        data: { reason: 'invalid_match', retryable: false, recovery: { hint } },
      });
      expect(contentText(result)).toContain('reason invalid_match');
      expect(renderedContentText(result)).toContain(hint);
    },
  );

  describe('text slices (#94)', () => {
    it('follows offsets across supplementary characters, whitespace and Markdown on both surfaces', async () => {
      const parts = ['a🖋', '\n ', '\n```\n<b>&\n', '🖋'];
      const text = parts.join('');
      servePage(PAGE_ITEM, text);
      let offset: number | undefined;
      let joined = '';
      for (const part of parts) {
        const result = await runToolContract(locGetNewspaperPage, {
          page_url: PAGE_URL,
          match: '   ',
          ...(offset !== undefined && { text_offset: offset }),
          text_limit: Array.from(part).length,
        });
        const sc = structured(result);
        expect(sc).toMatchObject({
          ocr_text: part,
          text_total: 15,
          text_scope: 'page',
          sequence: 1,
        });
        expect(sc).not.toHaveProperty('notice');
        expect(sc).not.toHaveProperty('matches');
        joined += sc.ocr_text;
        const rendered = contentText(result);
        expect(rendered).toContain('**Text total:** 15');
        const fence = part.includes('```') ? '````' : '```';
        expect(rendered.endsWith(`\n\n${fence}\n${part}\n${fence}`)).toBe(true);
        if (joined !== text) {
          offset = Array.from(joined).length;
          expect(sc.next_offset).toBe(offset);
          expect(rendered).toContain(`**Next offset:** ${offset}\n`);
        } else {
          expect(sc).not.toHaveProperty('next_offset');
          expect(rendered).not.toContain('Next offset');
        }
      }
      expect(joined).toBe(text);
    });

    it.each([
      [{ text_offset: 1 }, '🖋b'],
      [{ text_offset: 2, text_limit: Number.MAX_SAFE_INTEGER }, 'b'],
      [{ text_offset: 3 }, ''],
      [{ text_offset: Number.MAX_SAFE_INTEGER, text_limit: 1 }, ''],
    ] as const)(
      'reads through the end for %j without a blank-page notice',
      async (args, expected) => {
        servePage(PAGE_ITEM, 'a🖋b');
        const result = await runToolContract(locGetNewspaperPage, {
          page_url: PAGE_URL,
          ...args,
        });
        const sc = structured(result);
        expect(sc).toMatchObject({ ocr_text: expected, text_total: 3 });
        if (expected) expect(sc).not.toHaveProperty('notice');
        else {
          const notice = `text_offset ${args.text_offset} reaches or exceeds the text length of 3 Unicode code points. Use a text_offset from 0 to 2.`;
          expect(sc.notice).toBe(notice);
          expect(renderedContentText(result)).toContain(notice);
        }
        expect(sc).not.toHaveProperty('next_offset');
        expect(contentText(result)).toContain('**Text total:** 3');
        expect(contentText(result)).not.toMatch(/blank|Next offset/);
        if (expected) expect(contentText(result)).toContain(fencedText(expected));
        else expect(contentText(result)).not.toContain('```');
      },
    );

    it('preserves the blank-page notice alongside a known zero total', async () => {
      servePage(PAGE_ITEM, '[NO TEXT AVAILABLE FOR THIS PAGE]');
      const result = await runToolContract(locGetNewspaperPage, {
        page_url: PAGE_URL,
        text_offset: 0,
      });
      const notice = "LOC's text for this page is empty; the page may be blank.";
      expect(structured(result)).toMatchObject({
        ocr_text: '',
        text_total: 0,
        notice,
      });
      expect(structured(result)).not.toHaveProperty('next_offset');
      expect(contentText(result)).toContain('**Text total:** 0');
      expect(contentText(result)).toContain(notice);
    });

    it.each([{ text_offset: 0 }, { text_limit: 1 }, { match: '""', text_offset: 0 }])(
      'rejects match with %j before fetching',
      async (args) => {
        const result = await runToolContract(locGetNewspaperPage, {
          page_url: PAGE_URL,
          match: ' term ',
          ...args,
        });
        const hint =
          'Omit match to read in parts, or omit text_offset and text_limit to search for passages.';
        expect(wireError(result)).toMatchObject({
          code: -32602,
          data: { reason: 'mixed_text_modes', recovery: { hint } },
        });
        expect(contentText(result)).toContain(hint);
        expect(globalThis.fetch).not.toHaveBeenCalled();
      },
    );

    it.each([
      { text_limit: 0 },
      { text_limit: 1.2 },
      { text_limit: Number.MAX_SAFE_INTEGER + 1 },
      { text_offset: -1 },
      { text_offset: 0.5 },
      { text_offset: Number.MAX_SAFE_INTEGER + 1 },
    ])('rejects invalid slice bounds %j before fetching', async (args) => {
      const result = await runToolContract(locGetNewspaperPage, {
        page_url: PAGE_URL,
        ...args,
      });
      expect(wireError(result)).toMatchObject({
        code: -32602,
        data: {
          reason: 'invalid_arguments',
          issues: [{ path: Object.keys(args) }],
        },
      });
      expect(contentText(result)).toContain(Object.keys(args)[0]);
      expect(globalThis.fetch).not.toHaveBeenCalled();
    });
  });

  it('escapes markup in the publication metadata in content[] only', async () => {
    servePage(
      {
        ...PAGE_ITEM,
        newspaper_title: ['The &lt;b&gt;daily&lt;/b&gt; Oklahoman'],
        place_of_publication: 'Oklahoma City,\r\nOkla. <Indian Terr.>',
        location_state: ['oklahoma <i>'],
        number_edition: ['1 <x>'],
      },
      'Text.',
    );
    const result = await runToolContract(locGetNewspaperPage, { page_url: PAGE_URL });
    expect(structured(result)).toMatchObject({
      newspaper_title: 'The <b>daily</b> Oklahoman',
      place_of_publication: 'Oklahoma City,\r\nOkla. <Indian Terr.>',
      states: ['oklahoma <i>'],
      edition: '1 <x>',
    });
    const text = contentText(result);
    expect(text).toContain('# The \\<b>daily\\</b> Oklahoman\n');
    expect(text).toContain('**Place of publication:** Oklahoma City, Okla. \\<Indian Terr.>\n');
    expect(text).toContain('**States:** oklahoma \\<i>\n');
    expect(text).toContain('**Edition:** 1 \\<x>\n');
    expect(text).toContain(`**URL:** ${PAGE_URL}\n`);
  });

  it('escapes markup in item_title in content[] only, as a line and as the heading (#74)', async () => {
    servePage({ ...PAGE_ITEM, title: 'The &lt;b&gt;daily&lt;/b&gt;\nOklahoman &amp;c.' }, 'Text.');
    const newspaper = await runToolContract(locGetNewspaperPage, { page_url: PAGE_URL });
    expect(structured(newspaper).item_title).toBe('The <b>daily</b>\nOklahoman &c.');
    expect(contentText(newspaper)).toContain(
      '**Item title:** The \\<b>daily\\</b> Oklahoman &c.\n',
    );

    servePage({ title: 'A &lt;i&gt;diary&lt;/i&gt;' }, 'Text.');
    const book = await runToolContract(locGetNewspaperPage, { page_url: PAGE_URL });
    expect(structured(book).item_title).toBe('A <i>diary</i>');
    expect(contentText(book)).toMatch(/^# A \\<i>diary\\<\/i>\n/);
  });
});

describe('locGetNewspaperPage', () => {
  beforeEach(async () => {
    // A test that forgets its stub fails here instead of reaching LOC, which blocks for an hour.
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('unmocked fetch')));
    const storage = await createInMemoryStorage();
    initLocApiService(config, storage);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['sn88085488', 'sn88085488/1909-12-31/ed-1'],
    ['02007458', 'rbaapc.16100'],
    ['mm77093930', 'mss93930.mss93930-001'],
  ])(
    'returns the first catalog LCCN %s independently of the resource path (#123)',
    async (lccn, path) => {
      serveByHost({
        'www.loc.gov': {
          item: { number_lccn: [lccn, '2018212596'] },
          resource: { segment_count: 8 },
        },
      });
      const result = await runToolContract(locGetNewspaperPage, {
        page_url: `https://www.loc.gov/resource/${path}/?sp=1`,
      });
      expect(structured(result).lccn).toBe(lccn);
      expect(contentText(result)).toContain(`**LCCN:** ${lccn}\n`);
      expect(contentText(result)).not.toContain('2018212596');
    },
  );

  it('leaves a missing LCCN absent even for an issue URL (#123)', async () => {
    serveByHost({ 'www.loc.gov': { item: {}, resource: { segment_count: 8 } } });
    const result = await runToolContract(locGetNewspaperPage, { page_url: PAGE_URL });
    expect(structured(result).item_id).toBe('sn84026749/1900-01-01/ed-1');
    expect(structured(result)).not.toHaveProperty('lccn');
    expect(contentText(result)).not.toContain('**LCCN:**');
  });

  it('returns page metadata and OCR text when fulltext_service is present', async () => {
    vi.stubGlobal('fetch', mockFetchSequence({ body: makeResourceResponse() }, { body: OCR_JSON }));
    const ctx = createMockContext({ errors: locGetNewspaperPage.errors });
    const input = locGetNewspaperPage.input.parse({ page_url: PAGE_URL });
    const result = await locGetNewspaperPage.handler(input, ctx);

    expect(result.page_url).toBe(PAGE_URL);
    expect(result.newspaper_title).toBe('The daily Oklahoman');
    expect(result.date).toBe('1900-01-01');
    expect(result.states).toEqual(['oklahoma']);
    expect(result.place_of_publication).toBe('Oklahoma City, Okla.');
    expect(result.edition).toBe('1');
    expect(result.segment_count).toBe(8);
    expect(result.sequence).toBe(1);
    expect(result.ocr_available).toBe(true);
    expect(result.ocr_text).toContain('Hello');
    expect(result.ocr_text).toContain('World');
  });

  it('derives date and sequence from page_url when the resource omits them', async () => {
    // The resource block never carries date or sequence; with no item block to supply the date,
    // both come from the page URL (#28).
    vi.stubGlobal(
      'fetch',
      mockFetchSequence({
        body: makeResourceResponse({ fulltext_service: undefined, fulltext_file: undefined }, null),
      }),
    );
    const ctx = createMockContext({ errors: locGetNewspaperPage.errors });
    const input = locGetNewspaperPage.input.parse({
      page_url: 'https://www.loc.gov/resource/sn82014248/1912-04-18/ed-1/?sp=12&q=titanic',
    });
    const result = await locGetNewspaperPage.handler(input, ctx);

    expect(result.date).toBe('1912-04-18');
    expect(result.sequence).toBe(12);
  });

  it('marks ocr_available false and returns empty ocr_text when fulltext_service is absent', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetchSequence({
        body: makeResourceResponse({ fulltext_service: undefined, fulltext_file: undefined }),
      }),
    );
    const ctx = createMockContext({ errors: locGetNewspaperPage.errors });
    const input = locGetNewspaperPage.input.parse({ page_url: PAGE_URL });
    const result = await locGetNewspaperPage.handler(input, ctx);

    expect(result.ocr_available).toBe(false);
    expect(result.ocr_text).toBe('');
  });

  it('still returns page metadata and discloses the OCR retrieval miss when OCR fetch fails (graceful degradation)', async () => {
    // First call: resource JSON; second call: OCR fetch errors
    vi.stubGlobal(
      'fetch',
      mockFetchSequence({ body: makeResourceResponse() }, { body: 'Service error', status: 503 }),
    );
    const ctx = createMockContext({ errors: locGetNewspaperPage.errors });
    const input = locGetNewspaperPage.input.parse({ page_url: PAGE_URL });
    const result = await locGetNewspaperPage.handler(input, ctx);

    expect(result.ocr_available).toBe(true);
    expect(result.ocr_text).toBe(''); // OCR unavailable but not an error
    expect(result.newspaper_title).toBe('The daily Oklahoman');
    // The retrieval-miss fact now rides ctx.enrich.notice, reaching structuredContent (notice
    // field) and content[] (enrichment trailer) identically — a structured-only client is no
    // longer blind to it, since the bare ocr_available:true/ocr_text:"" shape is ambiguous. #31
    const enrichment = getEnrichment(ctx);
    expect(enrichment.notice).toBeDefined();
    expect(String(enrichment.notice)).toContain('OCR');
  });

  it('NotFound data carries the caller-facing page URL, not the internal request URL', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Not Found', { status: 404 })));
    const ctx = createMockContext({ errors: locGetNewspaperPage.errors });
    const input = locGetNewspaperPage.input.parse({ page_url: PAGE_URL });
    const err = await Promise.resolve(locGetNewspaperPage.handler(input, ctx)).catch(
      (e: unknown) => e,
    );

    const data = (err as { data?: Record<string, unknown> }).data ?? {};
    expect(data).not.toHaveProperty('url');
    // The caller's own URL is fine to echo; the service's `?fo=json&at=resource` build is not.
    expect(JSON.stringify(data)).not.toContain('fo=json');
    expect(data.pageUrl).toBe(PAGE_URL);
  });

  it('ServiceUnavailable from an HTML body does not leak the internal request URL', async () => {
    // The catch block remaps only NotFound and RateLimited, so this bubbles unchanged —
    // it only stays clean if the service never attaches the URL in the first place.
    vi.stubGlobal(
      'fetch',
      mockFetchSequence({ body: '<!DOCTYPE html><html><body>Rate limited</body></html>' }),
    );
    const ctx = createMockContext({ errors: locGetNewspaperPage.errors });
    const input = locGetNewspaperPage.input.parse({ page_url: PAGE_URL });
    const err = await Promise.resolve(locGetNewspaperPage.handler(input, ctx)).catch(
      (e: unknown) => e,
    );

    expect(err).toMatchObject({ code: JsonRpcErrorCode.ServiceUnavailable });
    const data = (err as { data?: Record<string, unknown> }).data ?? {};
    expect(data).not.toHaveProperty('url');
    expect(JSON.stringify(data)).not.toContain('fo=json');
    expect((err as Error).message).not.toContain('www.loc.gov');
  });

  it('appends ?fo=json when URL has no existing query', async () => {
    const fetchSpy = mockFetchSequence({
      body: makeResourceResponse({ fulltext_service: undefined, fulltext_file: undefined }),
    });
    vi.stubGlobal('fetch', fetchSpy);
    const bareUrl = 'https://www.loc.gov/resource/sn84026749/1900-01-01/ed-1/';
    const ctx = createMockContext({ errors: locGetNewspaperPage.errors });
    const input = locGetNewspaperPage.input.parse({ page_url: bareUrl });
    await locGetNewspaperPage.handler(input, ctx);

    const calledUrl = (fetchSpy.mock.calls[0]![0] as string) ?? '';
    expect(calledUrl).toContain('fo=json');
  });

  it('format() renders title, URL, date, states, place, edition, sequence, page count, and OCR text', () => {
    const output = locGetNewspaperPage.output.parse({
      page_url: PAGE_URL,
      newspaper_title: 'The daily Oklahoman',
      date: '1900-01-01',
      states: ['oklahoma'],
      place_of_publication: 'Oklahoma City, Okla.',
      edition: '1',
      sequence: 1,
      segment_count: 8,
      ocr_text: 'Train derailment near Guthrie.',
      ocr_available: true,
    });
    const blocks = locGetNewspaperPage.format!(output);
    expect(blocks[0]!.type).toBe('text');
    const text = (blocks[0] as { type: 'text'; text: string }).text;
    expect(text).toContain('# The daily Oklahoman');
    expect(text).toContain(PAGE_URL);
    expect(text).toContain('**Date:** 1900-01-01');
    expect(text).toContain('**States:** oklahoma');
    expect(text).toContain('**Place of publication:** Oklahoma City, Okla.');
    expect(text).toContain('**Edition:** 1');
    expect(text).toContain('**Sequence:** 1 of 8');
    expect(text).toContain('Train derailment');
    expect(text).toContain('Yes');
  });

  it('pins the populated item block on both surfaces for the Southern Christian Advocate page (#42)', async () => {
    // Live shape of sn87065702/1927-06-16/ed-1/?sp=10 under at=item,resource.
    vi.stubGlobal(
      'fetch',
      mockFetchSequence(
        {
          body: makeResourceResponse(
            {
              url: 'https://www.loc.gov/resource/sn87065702/1927-06-16/ed-1/',
              segment_count: 16,
            },
            {
              title: 'Southern Christian advocate (Charleston, S.C.), June 16, 1927',
              newspaper_title: ['Southern Christian advocate'],
              partof_title: ['southern christian advocate (charleston, s.c.) 1837-1948'],
              location_state: ['georgia', 'south carolina'],
              place_of_publication: 'Charleston, S.C.',
              number_edition: ['1'],
              date_issued: '1927-06-16',
            },
          ),
        },
        { body: OCR_JSON },
      ),
    );
    const pageUrl = 'https://www.loc.gov/resource/sn87065702/1927-06-16/ed-1/?sp=10';
    const result = await runToolContract(locGetNewspaperPage, { page_url: pageUrl });

    expect(result.isError).toBeFalsy();
    const sc = structured(result);
    expect(sc).toMatchObject({
      page_url: pageUrl,
      newspaper_title: 'Southern Christian advocate',
      date: '1927-06-16',
      states: ['georgia', 'south carolina'],
      place_of_publication: 'Charleston, S.C.',
      edition: '1',
      sequence: 10,
      segment_count: 16,
      ocr_text: 'Hello World',
      ocr_available: true,
    });
    expect(sc).not.toHaveProperty('state');
    const text = contentText(result);
    expect(text).toContain('# Southern Christian advocate');
    expect(text).toContain('**States:** georgia, south carolina');
    expect(text).toContain('**Place of publication:** Charleston, S.C.');
    expect(text).toContain('**Edition:** 1');
    expect(text).toContain('**Sequence:** 10 of 16');
    expect(text).not.toContain('**State:**');
  });

  it.each([
    { name: 'an empty item block', item: {} },
    {
      name: 'an item block with empty facets',
      item: { newspaper_title: [], partof_title: [], location_state: [], number_edition: [] },
    },
    { name: 'no item block', item: null },
  ])('degrades to URL fallbacks on both surfaces for $name (#42)', async ({ item }) => {
    vi.stubGlobal(
      'fetch',
      mockFetchSequence({
        body: makeResourceResponse(
          { fulltext_service: undefined, fulltext_file: undefined, segment_count: undefined },
          item,
        ),
      }),
    );
    const pageUrl = 'https://www.loc.gov/resource/sn82014248/1912-04-18/ed-1/?sp=12';
    const result = await runToolContract(locGetNewspaperPage, { page_url: pageUrl });

    expect(result.isError).toBeFalsy();
    expect(structured(result)).toEqual({
      page_url: pageUrl,
      item_id: 'sn82014248/1912-04-18/ed-1',
      date: '1912-04-18',
      sequence: 12,
      ocr_text: '',
      ocr_available: false,
    });
    const text = contentText(result);
    expect(text).toContain('**Date:** 1912-04-18');
    expect(text).toContain('**Sequence:** 12');
    expect(text).not.toContain(' of ');
    for (const label of ['States:', 'Place of publication:', 'Edition:']) {
      expect(text).not.toContain(label);
    }
  });

  it('format() notes image-only digitization when ocr_available is false', () => {
    const output = locGetNewspaperPage.output.parse({
      page_url: PAGE_URL,
      ocr_text: '',
      ocr_available: false,
    });
    const blocks = locGetNewspaperPage.format!(output);
    const text = (blocks[0] as { type: 'text'; text: string }).text;
    expect(text).toContain('No');
    expect(text).toContain('image-only');
  });

  it('strips q= param from page_url before constructing resource URL', async () => {
    const fetchSpy = mockFetchSequence({
      body: makeResourceResponse({ fulltext_service: undefined, fulltext_file: undefined }),
    });
    vi.stubGlobal('fetch', fetchSpy);
    const urlWithQ = 'https://www.loc.gov/resource/sn84026749/1900-01-01/ed-1/?sp=1&q=election';
    const ctx = createMockContext({ errors: locGetNewspaperPage.errors });
    const input = locGetNewspaperPage.input.parse({ page_url: urlWithQ });
    await locGetNewspaperPage.handler(input, ctx);

    const calledUrl = (fetchSpy.mock.calls[0]![0] as string) ?? '';
    expect(calledUrl).not.toContain('q=election');
    expect(calledUrl).toContain('sp=1');
  });

  it('uses fulltext_service directly as OCR fetch URL (no double-encoding)', async () => {
    const fetchSpy = mockFetchSequence({ body: makeResourceResponse() }, { body: OCR_JSON });
    vi.stubGlobal('fetch', fetchSpy);
    const ctx = createMockContext({ errors: locGetNewspaperPage.errors });
    const input = locGetNewspaperPage.input.parse({ page_url: PAGE_URL });
    await locGetNewspaperPage.handler(input, ctx);

    const ocrFetchUrl = (fetchSpy.mock.calls[1]![0] as string) ?? '';
    // Should fetch the fulltext_service URL directly (tile.loc.gov)
    expect(ocrFetchUrl).toContain('tile.loc.gov');
    // Should NOT be double-encoded (the old bug wrapped the full URL in a segment= param)
    expect(ocrFetchUrl).not.toContain('segment=https');
  });

  it('emits the OCR retrieval-miss notice only when ocr_available is true and ocr_text is empty (#31)', async () => {
    // Retrieval miss (fulltext_service present, OCR fetch fails) → notice present.
    vi.stubGlobal(
      'fetch',
      mockFetchSequence({ body: makeResourceResponse() }, { body: 'err', status: 503 }),
    );
    let ctx = createMockContext({ errors: locGetNewspaperPage.errors });
    await locGetNewspaperPage.handler(locGetNewspaperPage.input.parse({ page_url: PAGE_URL }), ctx);
    expect(getEnrichment(ctx).notice).toBeDefined();

    // OCR text present → no notice; the text speaks for itself.
    vi.stubGlobal('fetch', mockFetchSequence({ body: makeResourceResponse() }, { body: OCR_JSON }));
    ctx = createMockContext({ errors: locGetNewspaperPage.errors });
    await locGetNewspaperPage.handler(locGetNewspaperPage.input.parse({ page_url: PAGE_URL }), ctx);
    expect(getEnrichment(ctx).notice).toBeUndefined();

    // Image-only page (ocr_available false) → no notice; that state is already honest in
    // structuredContent via ocr_available:false, so no disclosure is needed.
    vi.stubGlobal(
      'fetch',
      mockFetchSequence({
        body: makeResourceResponse({ fulltext_service: undefined, fulltext_file: undefined }),
      }),
    );
    ctx = createMockContext({ errors: locGetNewspaperPage.errors });
    await locGetNewspaperPage.handler(locGetNewspaperPage.input.parse({ page_url: PAGE_URL }), ctx);
    expect(getEnrichment(ctx).notice).toBeUndefined();
  });

  it('format() carries no retrieval-miss prose (the fact rides enrichment, not format) (#31)', () => {
    // format() renders the domain payload only; the retrieval-miss disclosure is enrichment, so
    // it must not also appear here (that would double it on content[] under the enrichment trailer).
    const output = locGetNewspaperPage.output.parse({
      page_url: PAGE_URL,
      ocr_text: '',
      ocr_available: true,
    });
    const blocks = locGetNewspaperPage.format!(output);
    const text = (blocks[0] as { type: 'text'; text: string }).text;
    expect(text).toContain('**OCR available:** Yes');
    expect(text).not.toContain('could not be retrieved');
  });

  describe('per-page text from fulltext_service (#64)', () => {
    /**
     * Serves www.loc.gov page requests from `pages` (keyed by `sp`) and tile.loc.gov text
     * requests from `texts` (keyed by the text-service `segment`). Anything else rejects.
     */
    function route(
      pages: Record<string, unknown>,
      texts: Record<string, string>,
      textContentType = 'application/json',
    ) {
      const spy = vi.fn(async (input: string | URL | Request) => {
        const url = new URL(String(input));
        if (url.hostname === 'www.loc.gov') {
          const page = pages[url.searchParams.get('sp') ?? ''];
          if (page) return new Response(JSON.stringify(page), { status: 200 });
        }
        if (url.hostname === 'tile.loc.gov') {
          const text = texts[url.searchParams.get('segment') ?? ''];
          if (text !== undefined)
            return new Response(text, { headers: { 'Content-Type': textContentType } });
        }
        throw new Error(`unmocked fetch ${url.hostname}${url.pathname}`);
      });
      vi.stubGlobal('fetch', spy);
      return spy;
    }
    const segment = (serviceUrl: string) => new URL(serviceUrl).searchParams.get('segment')!;

    it("reads a manuscript page's own transcription, never the whole-volume file, on both surfaces", async () => {
      const spy = route(
        { '3': MANUSCRIPT_PAGE_3, '4': MANUSCRIPT_PAGE_4 },
        {
          [segment(MANUSCRIPT_PAGE_3.fulltext_service)]: MANUSCRIPT_PAGE_3_TEXT,
          [segment(MANUSCRIPT_PAGE_4.fulltext_service)]: MANUSCRIPT_PAGE_4_TEXT,
        },
      );
      const base = 'https://www.loc.gov/resource/mss93930.mss93930-001/';

      const page3 = await runToolContract(locGetNewspaperPage, { page_url: `${base}?sp=3` });
      const page4 = await runToolContract(locGetNewspaperPage, { page_url: `${base}?sp=4` });

      const sc3 = structured(page3);
      expect(String(sc3.ocr_text)).toMatch(/^Maury, Betty Herndon \(Maury\) 1835-1903\.\n/);
      expect(sc3).toMatchObject({ ocr_available: true, sequence: 3, segment_count: 122 });
      expect(sc3).not.toHaveProperty('notice');
      expect(contentText(page3)).toContain('Maury, Betty Herndon (Maury) 1835-1903.');
      expect(structured(page4).ocr_text).toBe('June 3d 1861\nFredericksburg');
      const requested = spy.mock.calls.map(([u]) => String(u));
      expect(requested.some((u) => u.includes('mss93930-001.txt'))).toBe(false);
      expect(new URL(requested[0]!).searchParams.get('at')).toBe('item,resource,fulltext_service');
    });

    it("reads a book page's OCR", async () => {
      route(
        { '11': BOOK_PAGE_11 },
        { [segment(BOOK_PAGE_11.fulltext_service)]: BOOK_PAGE_11_TEXT },
      );

      const result = await runToolContract(locGetNewspaperPage, {
        page_url: 'https://www.loc.gov/resource/gdcmassbookdig.popularhistoryof00chen/?sp=11',
      });

      expect(String(structured(result).ocr_text)).toMatch(/^TO MY NEPHEW\n/);
      expect(contentText(result)).toContain('TO MY NEPHEW');
    });

    it('reads a newspaper page from the same per-page service as before', async () => {
      // On newspaper pages fulltext_service and resource.fulltext_file are the same URL.
      expect(NEWSPAPER_PAGE_1.fulltext_service).toBe(NEWSPAPER_PAGE_1.resource.fulltext_file);
      route({ '1': NEWSPAPER_PAGE_1 }, { [segment(NEWSPAPER_PAGE_1.fulltext_service)]: OCR_JSON });

      const sc = structured(
        await runToolContract(locGetNewspaperPage, {
          page_url: 'https://www.loc.gov/resource/sn83030214/1912-04-16/ed-1/?sp=1',
        }),
      );

      expect(sc).toMatchObject({
        ocr_text: 'Hello World',
        newspaper_title: 'New-York tribune',
        date: '1912-04-16',
        sequence: 1,
      });
    });

    it('marks a page without fulltext_service as having no text when its fulltext_file is not a transcription', async () => {
      const { fulltext_service: _omit, ...withoutService } = MANUSCRIPT_PAGE_3;
      const spy = route({ '3': withoutService }, {});

      const sc = structured(
        await runToolContract(locGetNewspaperPage, {
          page_url: 'https://www.loc.gov/resource/mss93930.mss93930-001/?sp=3',
        }),
      );

      expect(sc).toMatchObject({ ocr_available: false, ocr_text: '' });
      expect(spy).toHaveBeenCalledTimes(1);
    });

    describe('image-only page with an empty fulltext_service (#75)', () => {
      const IMAGE_ONLY_PAGE = 'https://www.loc.gov/resource/magbell.02800101/?sp=2';
      const IMAGE_ONLY_HEAD = `# Card by Mabel Hubbard Bell, June 1913\n**URL:** ${IMAGE_ONLY_PAGE}\n**Item ID:** magbell.02800101\n**Sequence:** 2 of 3\n**OCR available:** No\n`;
      const IMAGE_ONLY_LINE =
        '_No digitized OCR text available for this page (image-only digitization batch)._';

      it('reports no text and no notice, without a text request, on both surfaces', async () => {
        expect(MANUSCRIPT_IMAGE_ONLY_PAGE_2.fulltext_service).toEqual({});
        const spy = route({ '2': MANUSCRIPT_IMAGE_ONLY_PAGE_2 }, {});

        const result = await runToolContract(locGetNewspaperPage, { page_url: IMAGE_ONLY_PAGE });

        const sc = structured(result);
        expect(sc).toMatchObject({
          ocr_available: false,
          ocr_text: '',
          item_id: 'magbell.02800101',
        });
        expect(sc).not.toHaveProperty('notice');
        expect(contentText(result)).toBe(`${IMAGE_ONLY_HEAD}\n${IMAGE_ONLY_LINE}`);
        expect(spy).toHaveBeenCalledTimes(1);
      });

      it('omits slice lengths on image-only pages', async () => {
        const spy = route({ '2': MANUSCRIPT_IMAGE_ONLY_PAGE_2 }, {});
        const result = await runToolContract(locGetNewspaperPage, {
          page_url: IMAGE_ONLY_PAGE,
          text_limit: 1,
        });
        expect(structured(result)).toMatchObject({
          ocr_available: false,
          ocr_text: '',
        });
        expect(structured(result)).not.toHaveProperty('text_total');
        expect(structured(result)).not.toHaveProperty('next_offset');
        expect(contentText(result)).toBe(`${IMAGE_ONLY_HEAD}\n${IMAGE_ONLY_LINE}`);
        expect(spy).toHaveBeenCalledTimes(1);
      });

      it('returns no passages and no notice with match, without a text request, on both surfaces', async () => {
        const spy = route({ '2': MANUSCRIPT_IMAGE_ONLY_PAGE_2 }, {});

        const result = await runToolContract(locGetNewspaperPage, {
          page_url: IMAGE_ONLY_PAGE,
          match: 'bell',
        });

        const sc = structured(result);
        expect(sc).toMatchObject({
          ocr_available: false,
          ocr_text: '',
          matches: [],
          match_count: 0,
        });
        expect(sc).not.toHaveProperty('notice');
        expect(contentText(result)).toBe(
          `${IMAGE_ONLY_HEAD}**Match count:** 0\n\n${IMAGE_ONLY_LINE}`,
        );
        expect(spy).toHaveBeenCalledTimes(1);
      });
    });

    it('names an unparseable text body as unparseable, not a retry, on both surfaces', async () => {
      // A plain-text body where the service's JSON was expected.
      route(
        { '3': MANUSCRIPT_PAGE_3 },
        {
          [segment(MANUSCRIPT_PAGE_3.fulltext_service)]:
            'Maury, Betty Herndon (Maury) 1835-1903.\n',
        },
        'text/plain',
      );

      const result = await runToolContract(locGetNewspaperPage, {
        page_url: 'https://www.loc.gov/resource/mss93930.mss93930-001/?sp=3',
      });

      const sc = structured(result);
      expect(sc).toMatchObject({ ocr_available: true, ocr_text: '' });
      expect(sc.notice).toBe(
        "LOC lists text for this page, but its text service answered with a body that could not be read as text (unparseable). Retrying will not change it; read the page's image at page_url instead.",
      );
      expect(contentText(result)).toContain(String(sc.notice));
    });

    it('reads an HTML text-service body as a transient block — the retry notice, not unparseable', async () => {
      // LOC names HTML pages (CAPTCHAs) as its soft block under load; the next call can succeed.
      route(
        { '3': MANUSCRIPT_PAGE_3 },
        {
          [segment(MANUSCRIPT_PAGE_3.fulltext_service)]:
            '<!DOCTYPE html><html><head><title>Just a moment...</title></head></html>',
        },
        'text/html; charset=UTF-8',
      );

      const result = await runToolContract(locGetNewspaperPage, {
        page_url: 'https://www.loc.gov/resource/mss93930.mss93930-001/?sp=3',
      });

      const sc = structured(result);
      expect(sc).toMatchObject({ ocr_available: true, ocr_text: '' });
      expect(sc.notice).toBe(
        'OCR is digitized for this page, but the full text was not returned this call. Retry libofcongress_get_newspaper_page; a persistent empty result means the OCR text service is temporarily unavailable.',
      );
      expect(contentText(result)).toContain(String(sc.notice));
    });

    it.each([
      {
        name: 'a book page',
        sp: '11',
        page: BOOK_PAGE_11,
        text: BOOK_PAGE_11_TEXT,
        pageUrl: 'https://www.loc.gov/resource/gdcmassbookdig.popularhistoryof00chen/?sp=11',
        title: 'Popular history of the civil war',
        // The captured book page's item block carries no url, and a book page has no issue path.
        itemId: undefined,
        sequence: '11 of 582',
      },
      {
        name: 'a manuscript page',
        sp: '3',
        page: MANUSCRIPT_PAGE_3,
        text: MANUSCRIPT_PAGE_3_TEXT,
        pageUrl: 'https://www.loc.gov/resource/mss93930.mss93930-001/?sp=3',
        title: 'Betty Herndon Maury Maury diary,',
        itemId: 'mm77093930',
        sequence: '3 of 122',
      },
    ])(
      'heads $name with its item_title on both surfaces (#74)',
      async ({ sp, page, text, pageUrl, title, itemId, sequence }) => {
        route({ [sp]: page }, { [segment(page.fulltext_service)]: text });

        const result = await runToolContract(locGetNewspaperPage, { page_url: pageUrl });

        const sc = structured(result);
        expect(sc.item_title).toBe(title);
        expect(sc).not.toHaveProperty('newspaper_title');
        expect(sc.item_id).toBe(itemId);
        const itemIdLine = itemId === undefined ? '' : `**Item ID:** ${itemId}\n`;
        const head = `# ${title}\n**URL:** ${pageUrl}\n${itemIdLine}**Sequence:** ${sequence}\n**OCR available:** Yes\n**Text scope:** page\n\n`;
        const rendered = contentText(result);
        expect(rendered.slice(0, head.length)).toBe(head);
        expect(rendered).not.toContain('**Item title:**');
      },
    );

    it('returns the item_id of an item.url sent protocol-relative, on both surfaces (#72)', async () => {
      // LOC sends LCCN-keyed records' item.url as //lccn.loc.gov/<lccn>.
      const page = {
        ...BOOK_PAGE_11,
        item: { ...BOOK_PAGE_11.item, url: '//lccn.loc.gov/2005567251' },
      };
      route({ '11': page }, { [segment(page.fulltext_service)]: BOOK_PAGE_11_TEXT });
      const pageUrl = 'https://www.loc.gov/resource/gdcmassbookdig.popularhistoryof00chen/?sp=11';

      const result = await runToolContract(locGetNewspaperPage, { page_url: pageUrl });

      expect(structured(result).item_id).toBe('2005567251');
      const head = `# Popular history of the civil war\n**URL:** ${pageUrl}\n**Item ID:** 2005567251\n**Sequence:** 11 of 582\n`;
      expect(contentText(result).slice(0, head.length)).toBe(head);
    });

    it("reads LOC's blank-page placeholder as an empty page: no text, the empty-text notice, no fence (#70)", async () => {
      route(
        { '3': BOOK_BLANK_PAGE_3 },
        { [segment(BOOK_BLANK_PAGE_3.fulltext_service)]: BOOK_BLANK_PAGE_3_TEXT },
      );

      const result = await runToolContract(locGetNewspaperPage, {
        page_url: 'https://www.loc.gov/resource/gdcmassbookdig.storyofcaptainme00king/?sp=3',
      });

      const sc = structured(result);
      expect(sc).toMatchObject({ ocr_text: '', ocr_available: true, sequence: 3 });
      expect(sc.notice).toBe("LOC's text for this page is empty; the page may be blank.");
      const text = contentText(result);
      expect(text).toContain(String(sc.notice));
      expect(text).not.toContain('```');
      expect(text).not.toContain('NO TEXT AVAILABLE');
    });

    it('describes a blank page in the notice description (#70)', () => {
      expect(String(locGetNewspaperPage.enrichment?.notice.description)).toContain(
        '[NO TEXT AVAILABLE FOR THIS PAGE]',
      );
    });

    it('describes manuscript and book pages in the tool and page_url descriptions', () => {
      expect(locGetNewspaperPage.description).toMatch(/book or manuscript page/);
      expect(locGetNewspaperPage.input.shape.page_url.description).toMatch(
        /libofcongress_get_item for a newspaper, book, or manuscript page/,
      );
    });

    describe('match passages (#73)', () => {
      const TRIBUNE_PAGE_1 = 'https://www.loc.gov/resource/sn83030214/1912-04-16/ed-1/?sp=1';
      /** The `full_text` of the captured page-1 body. */
      const TRIBUNE_PAGE_1_TEXT: string = (
        Object.values(JSON.parse(NEWSPAPER_PAGE_1_TEXT))[0] as { full_text: string }
      ).full_text;
      const BLANK_BOOK_PAGE =
        'https://www.loc.gov/resource/gdcmassbookdig.storyofcaptainme00king/?sp=3';
      const NO_MATCH_NOTICE =
        'Nothing on this page matched the match terms. OCR misreads and words split across a line break can hide an occurrence, and libofcongress_search_newspapers matches more loosely than this literal scan; try another spelling or fewer words, or omit match to read the whole page.';
      const CUT_NOTICE =
        'More passages follow. Pass next_match_offset (10) as match_offset with the same page_url and match. match_count counts every occurrence on the page.';
      const servePage1 = () =>
        route(
          { '1': NEWSPAPER_PAGE_1 },
          { [segment(NEWSPAPER_PAGE_1.fulltext_service)]: NEWSPAPER_PAGE_1_TEXT },
        );
      /** The text output for `sc`: its head lines, the match count, then each passage fenced. */
      const passagesText = (sc: Record<string, unknown>) =>
        [
          `**Match count:** ${sc.match_count}`,
          ...(sc.matches as string[]).map((p, i) => `\n**Passage ${i + 1}**\n${fencedText(p)}`),
        ].join('\n');
      const TRIBUNE_HEAD = `# New-York tribune\n**URL:** ${TRIBUNE_PAGE_1}\n**Item ID:** sn83030214/1912-04-16/ed-1\n**Item title:** New-York tribune (New York \\[N.Y.\\]), April 16, 1912\n**Date:** 1912-04-16\n**Place of publication:** New York \\[N.Y.\\]\n**States:** new york\n**Edition:** 1\n**Sequence:** 1 of 14\n**OCR available:** Yes\n**Text scope:** page\n`;

      it('returns the passages around a phrase, across line breaks, instead of the page text, on both surfaces', async () => {
        const spy = servePage1();

        const result = await runToolContract(locGetNewspaperPage, {
          page_url: TRIBUNE_PAGE_1,
          match: '"the titanic"',
        });

        const sc = structured(result);
        expect(sc).toMatchObject({
          ocr_text: '',
          ocr_available: true,
          match_count: 22,
          item_id: 'sn83030214/1912-04-16/ed-1',
        });
        // The 22 occurrences fit in 9 passages, so none is cut and no notice is raised.
        const matches = sc.matches as string[];
        expect(matches).toHaveLength(9);
        for (const passage of matches) {
          expect(passage).toMatch(/the\s+titanic/i);
          expect(TRIBUNE_PAGE_1_TEXT).toContain(passage);
        }
        expect(matches.some((p) => /the\s*\n\s*titanic/i.test(p))).toBe(true);
        expect(sc).not.toHaveProperty('notice');
        expect(contentText(result)).toBe(`${TRIBUNE_HEAD}${passagesText(sc)}`);
        // match adds no request: the page and its text, as without it.
        expect(spy).toHaveBeenCalledTimes(2);
      });

      it('matches case-insensitively and cuts passages at 10 with a notice on both surfaces', async () => {
        servePage1();
        const lower = await runToolContract(locGetNewspaperPage, {
          page_url: TRIBUNE_PAGE_1,
          match: 'titanic',
        });
        const upper = await runToolContract(locGetNewspaperPage, {
          page_url: TRIBUNE_PAGE_1,
          match: 'TITANIC',
        });

        const sc = structured(lower);
        expect(sc).toMatchObject({ ocr_text: '', match_count: 35, notice: CUT_NOTICE });
        expect(sc.matches).toHaveLength(10);
        expect(contentText(lower)).toContain(`${TRIBUNE_HEAD}${passagesText(sc)}`);
        expect(renderedContentText(lower)).toContain(CUT_NOTICE);
        expect(sc.next_match_offset).toBe(10);
        expect(structured(upper)).toEqual(sc);
      });

      it('pages merged passages independently of occurrence counts on both surfaces', async () => {
        servePage1();
        const query = { page_url: TRIBUNE_PAGE_1, match: '"the titanic"' };
        const first = await runToolContract(locGetNewspaperPage, { ...query, match_limit: 2 });
        expect(structured(first)).toMatchObject({ match_count: 22, next_match_offset: 2 });
        expect(structured(first).matches).toHaveLength(2);
        expect(contentText(first)).toContain('**Next match offset:** 2');
        expect(renderedContentText(first)).toContain(structured(first).notice);
        const tail = await runToolContract(locGetNewspaperPage, { ...query, match_offset: 2 });
        expect(structured(tail).matches).toHaveLength(7);
        expect(structured(tail)).not.toHaveProperty('next_match_offset');
        expect(contentText(tail)).not.toContain('Next match offset');
        const past = await runToolContract(locGetNewspaperPage, { ...query, match_offset: 9 });
        expect(structured(past)).toMatchObject({ match_count: 22, matches: [] });
        expect(structured(past).notice).toContain('0 to 8');
        expect(renderedContentText(past)).toContain(structured(past).notice);
      });

      it.each([undefined, '  '])('ignores passage options with match %j', async (match) => {
        servePage1();
        const result = await runToolContract(locGetNewspaperPage, {
          page_url: TRIBUNE_PAGE_1,
          match,
          match_limit: 1,
          match_offset: 20,
        });
        expect(structured(result).ocr_text).toBe(TRIBUNE_PAGE_1_TEXT);
        expect(structured(result)).not.toHaveProperty('next_match_offset');
      });

      it.each([
        { match_offset: -1 },
        { match_offset: 0.5 },
        { match_limit: 0 },
        { match_limit: 1.5 },
      ])('rejects invalid passage options %o', async (opts) => {
        const result = await runToolContract(locGetNewspaperPage, {
          page_url: TRIBUNE_PAGE_1,
          match: 'hit',
          ...opts,
        });
        expect(wireError(result).code).toBe(JsonRpcErrorCode.InvalidParams);
        expect(contentText(result)).toContain(Object.keys(opts)[0]);
      });

      it('returns no passages and the no-match notice when nothing matches, on both surfaces', async () => {
        servePage1();

        const result = await runToolContract(locGetNewspaperPage, {
          page_url: TRIBUNE_PAGE_1,
          match: '"titanic iceberg"',
        });

        const sc = structured(result);
        expect(sc).toMatchObject({
          ocr_text: '',
          matches: [],
          match_count: 0,
          notice: NO_MATCH_NOTICE,
        });
        const text = contentText(result);
        expect(text).toContain(`${TRIBUNE_HEAD}**Match count:** 0`);
        expect(text).toContain(NO_MATCH_NOTICE);
        expect(text).not.toContain('```');
      });

      it.each([
        // As a pattern, a.*b would match across most of the page; the page holds no literal "a.*b".
        ['a.*b', 0, 0],
        // An unescaped "(", "[", or "\" is an invalid pattern; the page holds 9 literal "(", in
        // 3 passages.
        ['(', 9, 3],
        ['[', 0, 0],
        ['\\', 0, 0],
      ])('matches %j literally and never throws', async (match, count, passages) => {
        servePage1();
        expect(TRIBUNE_PAGE_1_TEXT.split(match).length - 1).toBe(count);

        const result = await runToolContract(locGetNewspaperPage, {
          page_url: TRIBUNE_PAGE_1,
          match,
        });

        expect(result.isError).toBeFalsy();
        const sc = structured(result);
        expect(sc.match_count).toBe(count);
        expect(sc.matches).toHaveLength(passages);
        for (const passage of sc.matches as string[]) expect(passage).toContain(match);
        if (count === 0) expect(sc.notice).toBe(NO_MATCH_NOTICE);
        else expect(sc).not.toHaveProperty('notice');
      });

      it.each([
        {
          name: "LOC's blank-page placeholder (#70)",
          knownEmpty: true,
          text: BOOK_BLANK_PAGE_3_TEXT,
          type: 'application/json',
          notice: "LOC's text for this page is empty; the page may be blank.",
        },
        {
          name: 'an unparseable text body',
          knownEmpty: false,
          text: 'Plain text, not the service JSON.',
          type: 'text/plain',
          notice:
            "LOC lists text for this page, but its text service answered with a body that could not be read as text (unparseable). Retrying will not change it; read the page's image at page_url instead.",
        },
        {
          name: 'a text service that answers with an HTML page',
          knownEmpty: false,
          text: '<!DOCTYPE html><html><head><title>Just a moment...</title></head></html>',
          type: 'text/html',
          notice:
            'OCR is digitized for this page, but the full text was not returned this call. Retry libofcongress_get_newspaper_page; a persistent empty result means the OCR text service is temporarily unavailable.',
        },
      ])(
        'keeps only the existing text-state notice for $name',
        async ({ text, type, notice, knownEmpty }) => {
          route(
            { '3': BOOK_BLANK_PAGE_3 },
            { [segment(BOOK_BLANK_PAGE_3.fulltext_service)]: text },
            type,
          );

          const result = await runToolContract(locGetNewspaperPage, {
            page_url: BLANK_BOOK_PAGE,
            match: 'clark',
          });

          const sc = structured(result);
          expect(sc).toMatchObject({
            ocr_text: '',
            ocr_available: true,
            item_id: '00003348',
          });
          expect(sc.notice).toBe(notice);
          if (knownEmpty) {
            expect(sc).toMatchObject({ matches: [], match_count: 0 });
            expect(contentText(result)).toContain('**Match count:** 0');
          } else {
            expect(sc).not.toHaveProperty('matches');
            expect(sc).not.toHaveProperty('match_count');
            expect(contentText(result)).not.toContain('**Match count:**');
            expect(contentText(result)).not.toContain('**Passage');
          }
          expect(contentText(result)).toContain(notice);
        },
      );

      it('returns no passages and no notice on an image-only page', async () => {
        const { fulltext_service: _omit, ...imageOnly } = BOOK_BLANK_PAGE_3;
        route({ '3': imageOnly }, {});

        const result = await runToolContract(locGetNewspaperPage, {
          page_url: BLANK_BOOK_PAGE,
          match: 'clark',
        });

        const sc = structured(result);
        expect(sc).toMatchObject({
          ocr_text: '',
          ocr_available: false,
          matches: [],
          match_count: 0,
        });
        expect(sc).not.toHaveProperty('notice');
        expect(contentText(result)).toContain(
          '\n**OCR available:** No\n**Match count:** 0\n\n_No digitized OCR text available for this page (image-only digitization batch)._',
        );
      });

      it.each([
        { name: 'no match', args: {} },
        { name: 'an empty match', args: { match: '' } },
        { name: 'a whitespace-only match', args: { match: ' \n\t ' } },
      ])(
        'returns the whole page, with no matches or match_count keys, for $name',
        async ({ args }) => {
          servePage1();

          const result = await runToolContract(locGetNewspaperPage, {
            page_url: TRIBUNE_PAGE_1,
            ...args,
          });

          const sc = structured(result);
          expect(sc.ocr_text).toBe(TRIBUNE_PAGE_1_TEXT);
          expect(sc).not.toHaveProperty('matches');
          expect(sc).not.toHaveProperty('match_count');
          expect(sc).not.toHaveProperty('notice');
          const text = contentText(result);
          expect(text).toBe(`${TRIBUNE_HEAD}\n${fencedText(String(sc.ocr_text))}`);
        },
      );

      it('accepts a 200-character match and rejects a longer one before any request', async () => {
        const spy = servePage1();
        const ok = await runToolContract(locGetNewspaperPage, {
          page_url: TRIBUNE_PAGE_1,
          match: 'x'.repeat(200),
        });
        expect(structured(ok)).toMatchObject({ match_count: 0, matches: [] });
        spy.mockClear();

        const tooLong = await runToolContract(locGetNewspaperPage, {
          page_url: TRIBUNE_PAGE_1,
          match: 'x'.repeat(201),
        });
        expect(wireError(tooLong).code).toBe(JsonRpcErrorCode.InvalidParams);
        expect(spy).not.toHaveBeenCalled();
      });

      it('format() renders the match count and each passage fenced in place of the page text', () => {
        const output = locGetNewspaperPage.output.parse({
          page_url: PAGE_URL,
          ocr_text: '',
          ocr_available: true,
          matches: ['the Titanic\nsank', 'struck ```an``` iceberg'],
          match_count: 3,
        });
        const blocks = locGetNewspaperPage.format!(output);
        expect((blocks[0] as { type: 'text'; text: string }).text).toBe(
          `**URL:** ${PAGE_URL}\n**OCR available:** Yes\n**Match count:** 3\n\n**Passage 1**\n${fencedText('the Titanic\nsank')}\n\n**Passage 2**\n${fencedText('struck ```an``` iceberg')}`,
        );
      });

      it('names match in the tool description and points the search description at it', () => {
        expect(locGetNewspaperPage.description).toMatch(
          /pass a search term as match.*Omit match when browsing/,
        );
        expect(String(locGetNewspaperPage.input.shape.match.description)).toMatch(
          /pass search terms from libofcongress_search_newspapers.*literal asterisk/,
        );
      });
    });
  });

  describe('document transcriptions in resource.fulltext_file (#90)', () => {
    const GETTYSBURG = 'https://www.loc.gov/resource/mal.4356500/';
    const GETTYSBURG_FILE = GETTYSBURG_NICOLAY_PAGE_1.resource.fulltext_file;
    const omissions = (url: string) =>
      `The reading text of this manuscript omits canceled wording and editorial notes. See the source TEI at ${url}`;
    const KNOX_COLLEGE =
      'Transcribed and annotated by the Lincoln Studies Center, Knox College. Galesburg, Illinois.';
    const RETRY_NOTICE =
      "LOC holds a transcription of this page's document, but it was not returned this call. Retry libofcongress_get_newspaper_page; a persistent empty result means LOC's file service is temporarily unavailable.";
    const UNPARSEABLE_NOTICE =
      "LOC lists a transcription of this page's document, but the file it served could not be read as one (unparseable). Retrying will not change it; read the page's image at page_url instead.";
    /** A tile.loc.gov answer: `body` raw, as tile.loc.gov sends a transcription. */
    const tileFile =
      (body: string, status = 200, contentType = 'text/xml') =>
      () =>
        new Response(body, { status, headers: { 'Content-Type': contentType } });
    /**
     * Serves every www.loc.gov page request with `page` and every tile.loc.gov request with `file`.
     * Returns the stub; its calls list each requested URL.
     */
    function serveDocument(page: unknown, file: () => Response) {
      const spy = vi.fn(async (input: string | URL | Request) => {
        const { hostname } = new URL(String(input));
        if (hostname === 'www.loc.gov') return new Response(JSON.stringify(page), { status: 200 });
        if (hostname === 'tile.loc.gov') return file();
        throw new Error(`unmocked fetch ${hostname}`);
      });
      vi.stubGlobal('fetch', spy);
      return spy;
    }
    /** The tile.loc.gov URLs `spy` was asked for, in order. */
    const tileRequests = (spy: { mock: { calls: unknown[][] } }) =>
      spy.mock.calls
        .map(([url]) => String(url))
        .filter((url) => new URL(url).hostname === 'tile.loc.gov');

    it('returns the same address text on pages 1 and 3, without editors’ notes or footnote numerals, with its scope and attribution, on both surfaces', async () => {
      const spy = serveDocument(GETTYSBURG_NICOLAY_PAGE_1, tileFile(GETTYSBURG_NICOLAY_TEI));

      const page1 = await runToolContract(locGetNewspaperPage, { page_url: `${GETTYSBURG}?sp=1` });
      const page3 = await runToolContract(locGetNewspaperPage, { page_url: `${GETTYSBURG}?sp=3` });

      const sc1 = structured(page1);
      expect(sc1).toMatchObject({
        item_id: 'mal4356500',
        sequence: 1,
        segment_count: 4,
        ocr_available: true,
        text_scope: 'document',
        text_attribution: KNOX_COLLEGE,
      });
      expect(sc1.notice).toBe(omissions(GETTYSBURG_FILE));
      const text = String(sc1.ocr_text);
      expect(text).toContain(
        'Four score and seven years ago our fathers brought forth, upon this continent, a new nation',
      );
      expect(text).toMatch(/shall not perish from the earth\.$/);
      for (const absent of [
        'President Lincoln was invited',
        'This partial sentence',
        'to stand here',
        'Copy1',
        'dedica-2',
      ]) {
        expect(text).not.toContain(absent);
      }
      expect(structured(page3)).toMatchObject({
        sequence: 3,
        ocr_text: text,
        text_scope: 'document',
        text_attribution: KNOX_COLLEGE,
      });
      const rendered = (sp: number) =>
        `# Abraham Lincoln papers: Series 3. General Correspondence. 1837-1897: Abraham Lincoln, \\[November 1863\\] (Gettysburg Address: Nicolay Copy)\n**URL:** ${GETTYSBURG}?sp=${sp}\n**Item ID:** mal4356500\n**Sequence:** ${sp} of 4\n**OCR available:** Yes\n**Text scope:** document (a transcription of the whole document, the same on every page)\n**Text attribution:** ${KNOX_COLLEGE}\n\n${fencedText(text)}`;
      expect(contentText(page1)).toBe(`${rendered(1)}\n\n\n> ${omissions(GETTYSBURG_FILE)}`);
      expect(contentText(page3)).toBe(`${rendered(3)}\n\n\n> ${omissions(GETTYSBURG_FILE)}`);
      expect(tileRequests(spy)).toEqual([GETTYSBURG_FILE, GETTYSBURG_FILE]);
    });

    it.each([
      ['<hi rend="other">draft</hi>', 'canceled wording'],
      ['<note anchor.ids="a"><p>note</p></note>', 'editorial notes'],
    ])(
      'names only the material omitted from %s and keeps query data private',
      async (span, category) => {
        serveDocument(
          {
            resource: { fulltext: `${GETTYSBURG_FILE}?key=private#fragment` },
          },
          tileFile(`<tei2><text type="manuscript"><body><p>Read${span}</p></body></text></tei2>`),
        );
        const result = await runToolContract(locGetNewspaperPage, { page_url: GETTYSBURG });
        const notice = `The reading text of this manuscript omits ${category}. See the source TEI at ${GETTYSBURG_FILE}`;
        expect(structured(result)).toMatchObject({ ocr_text: 'Read', notice });
        expect(renderedContentText(result)).toContain(notice);
        expect(contentText(result)).not.toContain('private');
      },
    );

    it('keeps handwritten notes and ignores markers without substantive omissions', async () => {
      serveDocument(
        GETTYSBURG_NICOLAY_PAGE_1,
        tileFile(
          '<tei2><text type="manuscript"><body><note>Read</note><anchor>1</anchor><hi rend="other"> </hi></body></text></tei2>',
        ),
      );
      const result = await runToolContract(locGetNewspaperPage, { page_url: `${GETTYSBURG}?sp=1` });
      expect(structured(result).ocr_text).toBe('Read');
      expect(structured(result)).not.toHaveProperty('notice');
      expect(contentText(result)).not.toContain('source TEI');
    });

    it('keeps offsets and matching relative to the reading text even on a bare resource', async () => {
      serveDocument(GETTYSBURG_NICOLAY_PAGE_1, tileFile(GETTYSBURG_NICOLAY_TEI));
      const sliced = await runToolContract(locGetNewspaperPage, {
        page_url: GETTYSBURG,
        text_offset: 999999,
        text_limit: 100,
      });
      const matched = await runToolContract(locGetNewspaperPage, {
        page_url: GETTYSBURG,
        match: '"to stand here"',
      });
      expect(structured(sliced)).toMatchObject({ ocr_text: '', text_total: 1430 });
      expect(structured(sliced).notice).toContain(
        'text_offset 999999 reaches or exceeds the text length of 1430 Unicode code points. Use a text_offset from 0 to 1429.',
      );
      expect(structured(sliced)).not.toHaveProperty('next_offset');
      expect(structured(matched)).toMatchObject({ match_count: 0, matches: [] });
      expect(structured(matched).notice).toContain("Nothing in this document's transcription");
      for (const result of [sliced, matched]) {
        expect(structured(result).notice).toContain('Showing page 1 of 4');
        expect(structured(result).notice).toContain(omissions(GETTYSBURG_FILE));
        expect(renderedContentText(result)).toContain(structured(result).notice);
      }
    });

    it('slices the reading text and keeps its attribution and scope', async () => {
      serveDocument(GETTYSBURG_NICOLAY_PAGE_1, tileFile(GETTYSBURG_NICOLAY_TEI));
      const page_url = `${GETTYSBURG}?sp=1`;
      const result = await runToolContract(locGetNewspaperPage, {
        page_url,
        text_offset: 8,
        text_limit: 7,
      });
      expect(structured(result)).toMatchObject({
        ocr_text: 'Lincoln',
        notice: omissions(GETTYSBURG_FILE),
        text_total: 1430,
        next_offset: 15,
        text_scope: 'document',
        text_attribution: KNOX_COLLEGE,
        segment_count: 4,
      });
      expect(contentText(result)).toContain('**Text scope:** document');
      expect(contentText(result)).toContain(
        `**Text attribution:** ${KNOX_COLLEGE}\n**Text total:** 1430`,
      );
      expect(contentText(result)).toContain('**Next offset:** 15\n\n```\nLincoln\n```');
    });

    it('returns a printed pamphlet’s transcription with its printed footnote and display type, and no attribution where LOC names none, on both surfaces', async () => {
      const spy = serveDocument(
        RARE_BOOK_PAMPHLET_PAGE_1,
        tileFile(RARE_BOOK_PAMPHLET_TEI_EXCERPT),
      );
      const pageUrl = 'https://www.loc.gov/resource/rbaapc.20300/?sp=1';

      const result = await runToolContract(locGetNewspaperPage, { page_url: pageUrl });

      const sc = structured(result);
      expect(sc).toMatchObject({
        item_id: '12030032',
        sequence: 1,
        segment_count: 36,
        ocr_available: true,
        text_scope: 'document',
      });
      expect(sc).not.toHaveProperty('text_attribution');
      expect(sc).not.toHaveProperty('notice');
      const text = String(sc.ocr_text);
      expect(text).toContain('which expresses my sentiments.*\n\n* New Orleans, June 6, 1865.\n\n');
      expect(text).toContain('OFFICERS\nOF THE\nNational Lincoln Monument Association.');
      expect(contentText(result)).toBe(
        `# Celebration by the Colored People's Educational Monument Association in memory of Abraham Lincoln, on the Fourth of July, 1865, in the Presidential grounds, Washington, D.C.\n**URL:** ${pageUrl}\n**Item ID:** 12030032\n**Sequence:** 1 of 36\n**OCR available:** Yes\n**Text scope:** document (a transcription of the whole document, the same on every page)\n\n${fencedText(text)}`,
      );
      expect(tileRequests(spy)).toEqual([RARE_BOOK_PAMPHLET_PAGE_1.resource.fulltext_file]);
    });

    it.each([
      {
        name: 'the retry notice when the file read fails (a 404)',
        file: tileFile('<html>Not Found</html>', 404, 'text/html'),
        notice: RETRY_NOTICE,
      },
      {
        name: 'the unparseable notice when the file is not a transcription (an ALTO file)',
        file: tileFile('<?xml version="1.0"?><alto><Layout/></alto>'),
        notice: UNPARSEABLE_NOTICE,
      },
    ])(
      'returns the page with no text and $name, and under match no matches or match_count, on both surfaces',
      async ({ file, notice }) => {
        serveDocument(GETTYSBURG_NICOLAY_PAGE_1, file);

        const whole = await runToolContract(locGetNewspaperPage, {
          page_url: `${GETTYSBURG}?sp=1`,
        });
        const matched = await runToolContract(locGetNewspaperPage, {
          page_url: `${GETTYSBURG}?sp=1`,
          match: 'four score',
        });

        const sliced = await runToolContract(locGetNewspaperPage, {
          page_url: `${GETTYSBURG}?sp=1`,
          text_limit: 5,
        });
        for (const result of [whole, matched, sliced]) {
          expect(structured(result)).not.toHaveProperty('text_total');
          expect(structured(result)).not.toHaveProperty('next_offset');
          expect(contentText(result)).not.toMatch(/Text total|Next offset/);
          expect(result.isError).toBeFalsy();
          const sc = structured(result);
          expect(sc).toMatchObject({
            ocr_text: '',
            ocr_available: true,
            text_scope: 'document',
            text_attribution: KNOX_COLLEGE,
            notice,
          });
          expect(sc).not.toHaveProperty('matches');
          expect(sc).not.toHaveProperty('match_count');
          const text = contentText(result);
          expect(text).toContain(
            '**OCR available:** Yes\n**Text scope:** document (a transcription of the whole document, the same on every page)\n',
          );
          expect(text).toContain(notice);
          expect(text).not.toContain('**Match count:**');
          expect(text).not.toContain('```');
          expect(text).not.toContain('image-only');
        }
      },
    );

    it('names the document in the empty-text notice for a transcription with an empty body, with or without match', async () => {
      serveDocument(
        GETTYSBURG_NICOLAY_PAGE_1,
        tileFile('<tei2><text><body><div><p> </p></div></body></text></tei2>'),
      );

      const whole = await runToolContract(locGetNewspaperPage, { page_url: `${GETTYSBURG}?sp=1` });
      const matched = await runToolContract(locGetNewspaperPage, {
        page_url: `${GETTYSBURG}?sp=1`,
        match: 'four score',
      });

      const notice = "LOC's transcription of this page's document is empty.";
      expect(structured(whole)).toMatchObject({
        ocr_text: '',
        ocr_available: true,
        text_scope: 'document',
        notice,
      });
      expect(structured(matched)).toMatchObject({
        ocr_text: '',
        matches: [],
        match_count: 0,
        text_scope: 'document',
        notice,
      });
      for (const result of [whole, matched]) {
        expect(contentText(result)).toContain(notice);
        expect(contentText(result)).not.toContain('```');
      }
    });

    describe('match over the largest transcription found (mal0773800)', () => {
      const FIRST_INAUGURAL = 'https://www.loc.gov/resource/mal.0773800/?sp=1';
      const omitted = omissions(FIRST_INAUGURAL_PAGE_1.resource.fulltext_file);
      const CUT_NOTICE =
        'More passages follow. Pass next_match_offset (10) as match_offset with the same page_url and match. match_count counts every occurrence in the document.';
      const NO_MATCH_NOTICE =
        "Nothing in this document's transcription matched the match terms. This is a literal scan, and a word split across a line break can hide an occurrence; try another spelling or fewer words, or omit match to read the whole transcription.";

      /** The document's whole reading text, as the tool returns it without match. */
      async function wholeText() {
        const result = await runToolContract(locGetNewspaperPage, { page_url: FIRST_INAUGURAL });
        return String(structured(result).ocr_text);
      }

      /**
       * The passage bounds the match description states: at most 10 passages, each at most 1,200
       * characters, each holding a term, all cut from the document text in its order without
       * overlapping. Each is rendered fenced in content[].
       */
      function expectPassageBounds(
        result: Awaited<ReturnType<typeof runToolContract>>,
        document: string,
        terms: string[],
      ) {
        const sc = structured(result);
        const passages = sc.matches as string[];
        expect(passages.length).toBeGreaterThan(0);
        expect(passages.length).toBeLessThanOrEqual(10);
        let after = 0;
        for (const passage of passages) {
          expect(passage.length).toBeLessThanOrEqual(1200);
          expect(terms.some((term) => passage.toLowerCase().includes(term))).toBe(true);
          const at = document.indexOf(passage, after);
          expect(at).toBeGreaterThanOrEqual(after);
          after = at + passage.length;
        }
        const text = contentText(result);
        expect(text).toContain(`**Match count:** ${sc.match_count}`);
        passages.forEach((passage, i) => {
          expect(text).toContain(`**Passage ${i + 1}**\n${fencedText(passage)}`);
        });
      }

      it('returns the one passage around a rare word with only the omission notice', async () => {
        serveDocument(FIRST_INAUGURAL_PAGE_1, tileFile(FIRST_INAUGURAL_TEI));
        const document = await wholeText();

        const result = await runToolContract(locGetNewspaperPage, {
          page_url: FIRST_INAUGURAL,
          match: 'battlefield',
        });

        const sc = structured(result);
        expect(sc).toMatchObject({ ocr_text: '', match_count: 1, text_scope: 'document' });
        expect(sc.notice).toBe(omitted);
        expect(renderedContentText(result)).toContain(omitted);
        expect(sc.matches).toHaveLength(1);
        expect((sc.matches as string[])[0]).toContain(
          'The mystic chords of memory, streching from every battlefield, and patriot grave',
        );
        expectPassageBounds(result, document, ['battlefield']);
      });

      it('cuts a stopword-heavy query to 10 bounded passages with the cut notice, counting every occurrence', async () => {
        serveDocument(FIRST_INAUGURAL_PAGE_1, tileFile(FIRST_INAUGURAL_TEI));
        const document = await wholeText();

        const result = await runToolContract(locGetNewspaperPage, {
          page_url: FIRST_INAUGURAL,
          match: 'the people of the Union',
        });

        // "the" 360, "of" 152, "union" 21, "people" 20: literal, case-insensitive, inside words too.
        const sc = structured(result);
        expect(sc).toMatchObject({
          ocr_text: '',
          match_count: 553,
          notice: `${omitted} ${CUT_NOTICE}`,
        });
        expect(sc.matches).toHaveLength(10);
        expectPassageBounds(result, document, ['the', 'people', 'of', 'union']);
        expect(renderedContentText(result)).toContain(CUT_NOTICE);
        expect(sc.next_match_offset).toBe(10);
      });

      it('names the document, not the page, when nothing in the transcription matches', async () => {
        serveDocument(FIRST_INAUGURAL_PAGE_1, tileFile(FIRST_INAUGURAL_TEI));

        const result = await runToolContract(locGetNewspaperPage, {
          page_url: FIRST_INAUGURAL,
          match: 'zeppelin',
        });

        expect(structured(result)).toMatchObject({
          ocr_text: '',
          matches: [],
          match_count: 0,
          text_scope: 'document',
          notice: `${omitted} ${NO_MATCH_NOTICE}`,
        });
        expect(contentText(result)).toContain(NO_MATCH_NOTICE);
      });

      it('walks the transcription with changing limits and keeps the same passage order', async () => {
        serveDocument(FIRST_INAUGURAL_PAGE_1, tileFile(FIRST_INAUGURAL_TEI));
        const input = { page_url: FIRST_INAUGURAL, match: 'the people of the Union' };
        const whole = await runToolContract(locGetNewspaperPage, {
          ...input,
          match_limit: Number.MAX_SAFE_INTEGER,
        });
        const all = structured(whole).matches as string[];
        expect(all.length).toBeGreaterThan(10);
        expect(structured(whole)).not.toHaveProperty('next_match_offset');
        const seen: string[] = [];
        for (const match_limit of [3, 7, 1, Number.MAX_SAFE_INTEGER]) {
          const result = await runToolContract(locGetNewspaperPage, {
            ...input,
            match_offset: seen.length,
            match_limit,
          });
          const sc = structured(result);
          expect(sc.match_count).toBe(553);
          const passages = sc.matches as string[];
          expect(passages).toEqual(all.slice(seen.length, seen.length + match_limit));
          for (const passage of passages)
            expect(contentText(result)).toContain(fencedText(passage));
          seen.push(...passages);
          if (seen.length === all.length) {
            expect(sc).not.toHaveProperty('next_match_offset');
            expect(sc.notice).toBe(omitted);
            break;
          }
          expect(sc.next_match_offset).toBe(seen.length);
          expect(contentText(result)).toContain(`**Next match offset:** ${seen.length}`);
          expect(renderedContentText(result)).toContain(sc.notice);
        }
        expect(seen).toEqual(all);
      });

      it('treats typographic double quotes as phrase delimiters and keeps verbatim passages (#114)', async () => {
        serveDocument(FIRST_INAUGURAL_PAGE_1, tileFile(FIRST_INAUGURAL_TEI));
        const ascii = await runToolContract(locGetNewspaperPage, {
          page_url: FIRST_INAUGURAL,
          match: '"shall be delivered up"',
        });
        const curly = await runToolContract(locGetNewspaperPage, {
          page_url: FIRST_INAUGURAL,
          match: '\u201cshall be delivered up\u201d',
        });
        expect(structured(ascii).match_count).toBe(2);
        expect(structured(curly).match_count).toBe(2);
        expect(structured(curly).matches).toEqual(structured(ascii).matches);
        const passages = structured(curly).matches as string[];
        expect(passages.some((p) => p.includes('\u201cshall be delivered up,\u201d'))).toBe(true);
        expect(passages.some((p) => p.includes(' \u2014 '))).toBe(true);
        expect(contentText(curly)).toContain('**Match count:** 2');
        expect(String(locGetNewspaperPage.input.shape.match.description)).toMatch(
          /typographic double quotes/i,
        );
      });
    });

    describe('oral-history transcripts (#113)', () => {
      it('reads CRHP Dixon transcript via fulltext with ?sp=1 and emits no bare-URL default-page notice', async () => {
        const pageUrl =
          'https://www.loc.gov/resource/afc2010039text.afc2010039_crhp0057_Dixon_transcript/?sp=1';
        const spy = serveDocument(CRHP_DIXON_PAGE_11, tileFile(CRHP_DIXON_TEI_EXCERPT));
        const result = await runToolContract(locGetNewspaperPage, { page_url: pageUrl });
        expect(result.isError).toBeFalsy();
        const sc = structured(result);
        expect(sc).toMatchObject({
          item_id: '2015669156',
          sequence: 1,
          segment_count: 46,
          ocr_available: true,
          text_scope: 'document',
        });
        expect(sc).not.toHaveProperty('notice');
        expect(contentText(result)).toContain('Civil Rights History Project');
        expect(tileRequests(spy)).toEqual([CRHP_DIXON_PAGE_11.resource.fulltext]);
      });

      it('reads VHP <TEI.2> transcript via fulltext_file on both surfaces', async () => {
        const pageUrl = 'https://www.loc.gov/resource/afc2001001.85911.sr0001001/';
        const spy = serveDocument(VHP_ALEXANDER_RESOURCE, tileFile(VHP_ALEXANDER_TEI_EXCERPT));
        const result = await runToolContract(locGetNewspaperPage, { page_url: pageUrl });
        expect(result.isError).toBeFalsy();
        const sc = structured(result);
        expect(sc).toMatchObject({ ocr_available: true, text_scope: 'document' });
        expect(sc).not.toHaveProperty('notice');
        expect(String(sc.ocr_text)).toContain('Stephen J. McHugh');
        expect(contentText(result)).toContain('Mark Stephen Alexander, Sr.');
        expect(tileRequests(spy)).toEqual([VHP_ALEXANDER_RESOURCE.resource.fulltext_file]);
      });

      it('describes oral-history transcripts and drops the too-sparse page-marker claim', () => {
        expect(locGetNewspaperPage.description).toMatch(/oral-history/i);
        expect(locGetNewspaperPage.output.shape.text_scope.description).not.toContain('too sparse');
      });
    });
  });

  describe('page_url link forms (#66)', () => {
    /**
     * Serves www.loc.gov requests from `responses`, keyed by the requested path plus its `sp`
     * (`/resource/x/?sp=1`, `/item/y/?sp=null`), and every tile.loc.gov text request with
     * OCR_JSON. Anything else rejects.
     */
    function serve(responses: Record<string, unknown>) {
      const spy = vi.fn(async (input: string | URL | Request) => {
        const url = new URL(String(input));
        if (url.hostname === 'www.loc.gov') {
          const body = responses[`${url.pathname}?sp=${url.searchParams.get('sp')}`];
          if (body) return new Response(JSON.stringify(body), { status: 200 });
        }
        if (url.hostname === 'tile.loc.gov') return new Response(OCR_JSON);
        throw new Error(`unmocked fetch ${url.hostname}${url.pathname}`);
      });
      vi.stubGlobal('fetch', spy);
      return spy;
    }
    const PAGE_1 = 'https://www.loc.gov/resource/sn83030214/1912-04-16/ed-1/?sp=1';
    const servePage1 = () =>
      serve({ '/resource/sn83030214/1912-04-16/ed-1/?sp=1': NEWSPAPER_PAGE_1 });

    it.each([undefined, 0, 1, 8])('reads a bare resource with count %j', async (count) => {
      const page_url = 'https://www.loc.gov/resource/mss34736.01001/';
      serve({ '/resource/mss34736.01001/?sp=null': { resource: { segment_count: count } } });
      const result = await runToolContract(locGetNewspaperPage, { page_url });
      const page = structured(result);
      expect(page).toMatchObject({ page_url, ocr_available: false });
      if (count) {
        expect(page.sequence).toBe(1);
        expect(contentText(result)).toContain(`**Sequence:** 1 of ${count}`);
      } else {
        expect(page).not.toHaveProperty('sequence');
        expect(contentText(result)).not.toContain('**Sequence:**');
      }
      if (count === 8) {
        expect(page.notice).toContain('page 1 of 8');
        expect(page.notice).toContain('?sp=N');
        expect(page.notice).not.toContain('item_id');
        expect(renderedContentText(result)).toContain(page.notice);
      } else {
        expect(page).not.toHaveProperty('notice');
      }
    });

    it.each(['Hello World', ''])(
      'combines the default with the notice for text %j',
      async (text) => {
        serveByHost({
          'www.loc.gov': NEWSPAPER_PAGE_1,
          'tile.loc.gov': { '/0001.xml': { full_text: text } },
        });
        const result = await runToolContract(locGetNewspaperPage, {
          page_url: 'https://www.loc.gov/resource/sn83030214/1912-04-16/ed-1/?q=titanic',
          match: 'xyz',
        });
        const page = structured(result);
        expect(page).toMatchObject({ sequence: 1, segment_count: 14, match_count: 0 });
        expect(page.notice).toContain('page 1 of 14');
        expect(page.notice).toContain('libofcongress_get_item');
        expect(page.notice).toContain(text ? 'Nothing on this page matched' : 'may be blank');
        expect(renderedContentText(result)).toContain(page.notice);
      },
    );

    // The accepted and rejected link forms are tabled in loc-urls.test.ts; these prove the tool
    // requests and returns the page URL normalizePageUrl reads.
    it.each([
      'https://chroniclingamerica.loc.gov/lccn/sn83030214/1912-04-16/ed-1/seq-1/',
      'https://www.loc.gov/resource/sn83030214/1912-04-16/ed-1/seq-1',
    ])('reads %s as page 1 at its www.loc.gov/resource/ URL on both surfaces', async (pageUrl) => {
      const spy = servePage1();

      const result = await runToolContract(locGetNewspaperPage, { page_url: pageUrl });

      expect(structured(result)).toMatchObject({
        page_url: PAGE_1,
        sequence: 1,
        edition: '1',
        ocr_text: 'Hello World',
      });
      const text = contentText(result);
      expect(text).toContain(`**URL:** ${PAGE_1}`);
      expect(text).toContain('**Sequence:** 1 of 14');
      expect(structured(result)).not.toHaveProperty('notice');
      const requested = new URL(String(spy.mock.calls[0]![0]));
      expect(`${requested.origin}${requested.pathname}`).toBe(
        'https://www.loc.gov/resource/sn83030214/1912-04-16/ed-1/',
      );
      expect(requested.searchParams.get('sp')).toBe('1');
    });

    it('reads edition 2 page 2 of a two-edition date from its Chronicling America link', async () => {
      serve({ '/resource/sn93067777/1902-01-24/ed-2/?sp=2': NEWSPAPER_ED2_PAGE_2 });

      const result = await runToolContract(locGetNewspaperPage, {
        page_url: 'https://chroniclingamerica.loc.gov/lccn/sn93067777/1902-01-24/ed-2/seq-2/',
      });

      expect(structured(result)).toMatchObject({
        page_url: 'https://www.loc.gov/resource/sn93067777/1902-01-24/ed-2/?sp=2',
        newspaper_title: 'The Newberry herald and news',
        date: '1902-01-24',
        edition: '2',
        sequence: 2,
        segment_count: 4,
      });
      const text = contentText(result);
      expect(text).toContain('**Edition:** 2');
      expect(text).toContain('**Sequence:** 2 of 4');
    });

    it('sends only the page sequence of the query: no caller parameter or fragment reaches the request', async () => {
      const spy = servePage1();

      const result = await runToolContract(locGetNewspaperPage, {
        page_url: `${PAGE_1}&q=titanic&fo=html&at=segments#top`,
      });

      expect(structured(result).page_url).toBe(PAGE_1);
      const requested = new URL(String(spy.mock.calls[0]![0]));
      expect([...requested.searchParams.keys()].sort()).toEqual(['at', 'fo', 'sp']);
      expect(requested.searchParams.getAll('fo')).toEqual(['json']);
      expect(requested.searchParams.getAll('at')).toEqual(['item,resource,fulltext_service']);
      expect(requested.hash).toBe('');
    });

    it('reads a get_item page_url unchanged, its page_url and sequence intact (#63)', async () => {
      serve({
        '/item/mm77093930/?sp=null': MANUSCRIPT_ITEM_MM77093930,
        '/resource/mss93930.mss93930-001/?sp=3': MANUSCRIPT_PAGE_3,
      });
      const item = structured(await runToolContract(locGetItem, { item_id: 'mm77093930' }));
      const pageUrl = (item.pages as Array<{ page_url: string }>)[2]!.page_url;

      const page = structured(await runToolContract(locGetNewspaperPage, { page_url: pageUrl }));

      expect(page).toMatchObject({ page_url: pageUrl, sequence: 3, ocr_available: true });
    });

    it.each([
      PAGE_1,
      `${PAGE_1}&q=titanic`,
      'https://www.loc.gov/resource/sn83030214/1912-04-16/ed-1/seq-1/',
      'https://chroniclingamerica.loc.gov/lccn/sn83030214/1912-04-16/ed-1/seq-1/',
    ])('returns the issue item_id for %s on both surfaces (#72)', async (pageUrl) => {
      servePage1();

      const result = await runToolContract(locGetNewspaperPage, { page_url: pageUrl });

      expect(structured(result).item_id).toBe('sn83030214/1912-04-16/ed-1');
      expect(contentText(result)).toContain(
        `**URL:** ${PAGE_1}\n**Item ID:** sn83030214/1912-04-16/ed-1\n`,
      );
    });

    it('returns item_title beside the unchanged newspaper_title heading of a newspaper page (#74)', async () => {
      servePage1();

      const result = await runToolContract(locGetNewspaperPage, { page_url: PAGE_1 });

      expect(structured(result)).toMatchObject({
        newspaper_title: 'New-York tribune',
        item_title: 'New-York tribune (New York [N.Y.]), April 16, 1912',
      });
      const head = `# New-York tribune\n**URL:** ${PAGE_1}\n**Item ID:** sn83030214/1912-04-16/ed-1\n**Item title:** New-York tribune (New York \\[N.Y.\\]), April 16, 1912\n**Date:** 1912-04-16\n`;
      const text = contentText(result);
      expect(text.slice(0, head.length)).toBe(head);
    });

    it.each([
      {
        name: 'a newspaper page',
        pageUrl: PAGE_1,
        pagePath: '/resource/sn83030214/1912-04-16/ed-1/?sp=1',
        page: NEWSPAPER_PAGE_1,
        itemPath: '/item/sn83030214/1912-04-16/ed-1/?sp=null',
        item: NEWSPAPER_ISSUE_SN83030214_1912_04_16,
        pageTotal: 14,
      },
      {
        name: 'a manuscript page',
        pageUrl: 'https://www.loc.gov/resource/mss93930.mss93930-001/?sp=3',
        pagePath: '/resource/mss93930.mss93930-001/?sp=3',
        page: MANUSCRIPT_PAGE_3,
        itemPath: '/item/mm77093930/?sp=null',
        item: MANUSCRIPT_ITEM_MM77093930,
        pageTotal: 122,
      },
    ])(
      'names the item whose get_item page list holds $name (#72)',
      async ({ pageUrl, pagePath, page, itemPath, item, pageTotal }) => {
        serve({ [pagePath]: page, [itemPath]: item });

        const pageResult = structured(
          await runToolContract(locGetNewspaperPage, { page_url: pageUrl }),
        );
        const itemResult = structured(
          await runToolContract(locGetItem, {
            item_id: String(pageResult.item_id),
            page_offset: Number(pageResult.sequence) - 1,
            page_limit: 1,
          }),
        );

        expect(itemResult.page_total).toBe(pageTotal);
        expect(itemResult.pages).toEqual([{ page_url: pageUrl, has_text: true }]);
      },
    );

    it('names the accepted forms in the page_url description and the invalid_page_url contract', () => {
      const description = String(locGetNewspaperPage.input.shape.page_url.description);
      expect(description).toContain('chroniclingamerica.loc.gov/lccn/');
      expect(description).toContain('?sp=1');
      expect(description).not.toMatch(/\/seq-1\/"/);
      const entry = locGetNewspaperPage.errors!.find((e) => e.reason === 'invalid_page_url')!;
      for (const text of [entry.when, entry.recovery]) {
        expect(text).toContain('/resource/');
        expect(text).toMatch(/Chronicling America/);
      }
    });
  });

  it('security: SSRF attempt via non-LOC host is rejected with ValidationError', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const ctx = createMockContext({ errors: locGetNewspaperPage.errors });
    const input = locGetNewspaperPage.input.parse({
      page_url: 'https://evil.example.com/steal-data',
    });
    await expect(locGetNewspaperPage.handler(input, ctx)).rejects.toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
    });
    // fetch must NOT be called — validation rejects before any network request
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('format() includes edition when present', () => {
    const output = locGetNewspaperPage.output.parse({
      page_url: PAGE_URL,
      newspaper_title: 'The Daily Paper',
      edition: 'Evening Edition',
      sequence: 3,
      ocr_text: 'Some text.',
      ocr_available: true,
    });
    const blocks = locGetNewspaperPage.format!(output);
    const text = (blocks[0] as { type: 'text'; text: string }).text;
    expect(text).toContain('Evening Edition');
    expect(text).toContain('3');
  });

  it('format() omits edition and sequence when absent (sparse page)', () => {
    const output = locGetNewspaperPage.output.parse({
      page_url: PAGE_URL,
      ocr_text: '',
      ocr_available: false,
    });
    const blocks = locGetNewspaperPage.format!(output);
    const text = (blocks[0] as { type: 'text'; text: string }).text;
    expect(text).toContain(PAGE_URL);
    // Should not crash on missing optional fields
    expect(text).toBeDefined();
  });

  it('adds sp=1 param correctly when URL has existing query params', async () => {
    const fetchSpy = mockFetchSequence({
      body: makeResourceResponse({ fulltext_service: undefined, fulltext_file: undefined }),
    });
    vi.stubGlobal('fetch', fetchSpy);
    const urlWithSp = PAGE_URL; // Already has ?sp=1
    const ctx = createMockContext({ errors: locGetNewspaperPage.errors });
    const input = locGetNewspaperPage.input.parse({ page_url: urlWithSp });
    await locGetNewspaperPage.handler(input, ctx);

    const calledUrl = (fetchSpy.mock.calls[0]![0] as string) ?? '';
    expect(calledUrl).toContain('sp=1');
    expect(calledUrl).toContain('fo=json');
    // Should not have double question marks
    expect(calledUrl.split('?').length).toBeLessThanOrEqual(2);
  });

  it.each([
    {
      name: 'an upstream 404',
      fetch: () => vi.fn().mockResolvedValue(new Response('Not Found', { status: 404 })),
    },
    {
      name: 'a response with no resource record',
      fetch: () => mockFetchSequence({ body: JSON.stringify({}) }),
    },
  ])(
    'names the failed page URL and forwards page_not_found recovery on both surfaces for $name (#44)',
    async ({ fetch }) => {
      vi.stubGlobal('fetch', fetch());
      const result = await runToolContract(locGetNewspaperPage, { page_url: PAGE_URL });

      const error = wireError(result);
      const hint = contractRecovery(locGetNewspaperPage, 'page_not_found');
      expect(error).toMatchObject({
        code: JsonRpcErrorCode.NotFound,
        data: { reason: 'page_not_found', pageUrl: PAGE_URL, recovery: { hint } },
      });
      expect(error.message).toBe(`No LOC page resolves at "${PAGE_URL}".`);
      // Both page sources: newspaper search results and an item's page list.
      expect(hint).toMatch(
        /libofcongress_search_newspapers.*pages\[\]\.page_url from libofcongress_get_item/,
      );
      const text = contentText(result);
      expect(text).toContain(PAGE_URL);
      expect(renderedContentText(result)).toContain(`Recovery: ${hint}`);
    },
  );

  it.each([
    'https://example.com/not-loc',
    `${PAGE_URL}&sp=4`,
    'https://www.loc.gov/resource/sn83030214/1912-04-16/ed-1/seq-1/?sp=4',
    'https://chroniclingamerica.loc.gov/lccn/sn83030214/1912-04-16/ed-1/seq-1/?sp=4',
    'not-a-url-at-all',
    'https://www.loc.gov/../../etc/passwd',
  ])(
    'rejects page_url %s as invalid_page_url before any fetch, keeping its data and forwarding recovery (#45, #66)',
    async (pageUrl) => {
      const fetchSpy = vi.fn();
      vi.stubGlobal('fetch', fetchSpy);
      const result = await runToolContract(locGetNewspaperPage, { page_url: pageUrl });

      const error = wireError(result);
      const hint = contractRecovery(locGetNewspaperPage, 'invalid_page_url');
      expect(error).toMatchObject({
        code: JsonRpcErrorCode.ValidationError,
        data: {
          reason: 'invalid_page_url',
          field: 'page_url',
          received: pageUrl,
          recovery: { hint },
        },
      });
      const text = contentText(result);
      expect(renderedContentText(result)).toContain(`Recovery: ${hint}`);
      expect(text).toContain('reason invalid_page_url');
      expect(renderedContentText(result)).toContain('`…/lccn/<lccn>/<date>/ed-N/seq-M/`');
      expect(fetchSpy).not.toHaveBeenCalled();
    },
  );

  // Rate-limit test last — sets module-level rateLimitBlockedUntil
  it('forwards the most specific rate-limit hint on both surfaces: a fresh 429, then the running block (#44)', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(new Response('Too Many Requests', { status: 429 }));
    vi.stubGlobal('fetch', fetchSpy);

    const fresh = await runToolContract(locGetNewspaperPage, { page_url: PAGE_URL });
    const freshError = wireError(fresh);
    expect(freshError).toMatchObject({
      code: JsonRpcErrorCode.RateLimited,
      data: { reason: 'rate_limit_exceeded', retryable: false },
    });
    const freshHint = String(freshError.data?.recovery?.hint);
    expect(freshHint).toMatch(/1 hour/);
    expect(contentText(fresh)).toContain(`Recovery: ${freshHint}`);

    const blocked = await runToolContract(locGetNewspaperPage, { page_url: PAGE_URL });
    const blockedHint = String(wireError(blocked).data?.recovery?.hint);
    expect(blockedHint).toMatch(/60 more minute/);
    expect(contentText(blocked)).toContain(`Recovery: ${blockedHint}`);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
