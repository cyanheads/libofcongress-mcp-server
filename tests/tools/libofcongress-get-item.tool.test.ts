/**
 * @fileoverview Tests for libofcongress_get_item tool.
 * @module tests/tools/libofcongress-get-item.tool.test
 */

import { config } from '@cyanheads/mcp-ts-core/config';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import {
  createInMemoryStorage,
  createMockContext,
  runToolContract,
} from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { locGetItem } from '@/mcp-server/tools/definitions/libofcongress-get-item.tool.js';
import { matchItemText } from '@/services/loc-api/item-text-match.js';
import { initLocApiService } from '@/services/loc-api/loc-api-service.js';
import { htmlToText } from '@/services/loc-api/loc-text.js';
import { volume } from '../fixtures/book-text.js';
import {
  AUDIO_ITEM_2020729028,
  AUDIO_ITEM_2023622861,
  AUDIO_ITEM_JUKEBOX_68453,
  AUDIO_ITEM_LOMAXBIB000571,
  BASEBALL_CARD_ITEM_2008676581,
  BOOK_ITEM_00003348,
  BOOK_ITEM_02007458,
  BOOK_ITEM_2005567251,
  BOOK_ITEM_2024769398,
  FILM_ITEM_00694298,
  MANUSCRIPT_ITEM_MAL4356500,
  MANUSCRIPT_ITEM_MM77093930,
  MAP_ITEM_98688514,
  MAP_ITEM_SANBORN09294_003,
  NEWSPAPER_ISSUE_SN83030214_1912_04_16,
  ORAL_HISTORY_ITEM_2015669156,
  PHOTO_ITEM_2017760320,
  PHOTO_ITEM_2017762891,
  SCORE_ITEM_AFCREED000001,
  SLEEVE_ITEM_LOMAXBIB000840,
  VIDEO_ITEM_NCR002372,
} from '../fixtures/loc-items.js';
import { MAP_ITEM_77694805 } from '../fixtures/loc-subjects.js';
import { MANUSCRIPT_RIGHTS_MM77093930, NEWSPAPER_NOTES_SN83030214 } from '../fixtures/loc-text.js';
import { serveByHost } from '../helpers/loc-fetch.js';
import {
  contentText,
  contractRecovery,
  renderedContentText,
  structured,
  wireError,
} from '../helpers/tool-result.js';

/** Full LOC item response fixture */
function makeItemResponse(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    item: {
      id: 'https://www.loc.gov/item/2009632251/',
      title: 'Portrait of a man',
      date: '1920',
      // Live item JSON carries names-with-roles in contributor_names and the same people as
      // { name: facet-url } objects in contributors — never a `contributor` key.
      contributor_names: ['Smith, John (Photographer)', 'Jones, Mary (Publisher)'],
      contributors: [
        { 'smith, john': 'https://www.loc.gov/search/?fa=contributor:smith,+john&fo=json' },
        { 'jones, mary': 'https://www.loc.gov/search/?fa=contributor:jones,+mary&fo=json' },
      ],
      // Live item JSON: `subject` holds the lowercase facet terms, `subject_headings` the LCSH
      // headings the terms were split from.
      subject: ['portraits', 'men', 'photographs'],
      subject_headings: ['Portraits', 'Men--Photographs'],
      notes: ['From the Bain collection.'],
      rights_information: 'No known restrictions.',
      physical_description: '1 photograph : silver gelatin ; 5 x 4 in.',
      url: 'https://www.loc.gov/item/2009632251/',
      ...overrides,
    },
    resources: [
      {
        url: 'https://tile.loc.gov/image-services/iiif/service:pnp:2009632251/full/pct:12.5/0/default.jpg',
        image:
          'https://tile.loc.gov/image-services/iiif/service:pnp:2009632251/full/!512,512/0/default.jpg',
      },
    ],
    related_items: [],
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

describe('locGetItem upstream text (#65)', () => {
  beforeEach(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unmocked fetch'));
    initLocApiService(config, await createInMemoryStorage());
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('returns the captured HTML rights as plain text on both surfaces', async () => {
    serveByHost({
      'www.loc.gov': {
        item: { ...MANUSCRIPT_ITEM_MM77093930.item, rights: MANUSCRIPT_RIGHTS_MM77093930 },
        resources: [],
      },
    });
    const result = await runToolContract(locGetItem, { item_id: 'mm77093930' });
    // The HTML-to-text reduction is tabled in loc-text.test.ts; this proves item.rights reaches it.
    const rights = htmlToText(MANUSCRIPT_RIGHTS_MM77093930.join(' '));
    expect(structured(result).rights_information).toBe(rights);
    expect(contentText(result)).toContain(`\n**Rights:** ${rights}\n`);
  });

  it('escapes markup in catalog text in content[] only; notes keep their catalog brackets', async () => {
    serveByHost({
      'www.loc.gov': {
        item: {
          title: 'Diary &lt;i&gt;draft&lt;/i&gt;',
          created_published_date: '1861 <Apr.>',
          contributor_names: ['Maury, Betty &lt;b&gt;'],
          subject_headings: ['Diaries\r\n--Virginia'],
          subject: ['diaries <i>'],
          summary: ['A diary &amp;lt;b&amp;gt;.'],
          medium: ['1 v. <u>'],
          call_number: ['LOT 6668 <item> [P&amp;P]'],
          language: ['english <x>'],
          location: ['virginia <y>'],
          original_format: ['manuscript/mixed material'],
          online_format: ['image <z>'],
          notes: [...NEWSPAPER_NOTES_SN83030214, 'Gift &lt;b&gt;', '1898. Gift of the family.'],
          number_former_id: ['https://hdl.loc.gov/loc.mss/mm.77093930?a=1&b=2'],
          related_items: [{ title: 'Related &lt;i&gt;' }, 'Related string &lt;u&gt;'],
          rights_information: ['Public domain &lt;b&gt;.'],
          url: 'https://www.loc.gov/item/mm77093930/',
        },
      },
    });
    const result = await runToolContract(locGetItem, { item_id: 'mm77093930' });
    expect(structured(result)).toMatchObject({
      title: 'Diary <i>draft</i>',
      call_number: 'LOT 6668 <item> [P&P]',
      subject_headings: ['Diaries\r\n--Virginia'],
      summary: 'A diary &lt;b&gt;.',
      notes: [...NEWSPAPER_NOTES_SN83030214, 'Gift <b>', '1898. Gift of the family.'],
      rights_information: 'Public domain <b>.',
      related_items: ['Related <i>', 'Related string <u>'],
    });
    const text = contentText(result);
    for (const line of [
      '# Diary \\<i>draft\\</i>\n',
      '**Date:** 1861 \\<Apr.>\n',
      '**Contributors:** Maury, Betty \\<b>\n',
      '**Subject headings:** Diaries --Virginia\n',
      '**Subject terms:** diaries \\<i>\n',
      '**Languages:** english \\<x>\n',
      '**Locations:** virginia \\<y>\n',
      '**Summary:** A diary \\&lt;b\\&gt;.\n',
      '**Physical description:** 1 v. \\<u>\n',
      '**Original format:** manuscript/mixed material\n',
      '**Online format:** image \\<z>\n',
      '**Call number:** LOT 6668 \\<item> \\[P&P\\]\n',
      '**Former IDs:** https://hdl.loc.gov/loc.mss/mm.77093930?a=1&b=2\n',
      '- Semiweekly ed.: New-York tribune (New York, N.Y. : 1866 : Semiweekly), 1866-<1899>.\n',
      '- Gift \\<b>\n',
      '- 1898\\. Gift of the family.\n',
      '**Rights:** Public domain \\<b>.\n',
      '**Related items:** Related \\<i>, Related string \\<u>\n',
      '**URL:** https://www.loc.gov/item/mm77093930/',
    ]) {
      expect(text).toContain(line);
    }
  });
});

describe('locGetItem', () => {
  beforeEach(async () => {
    // A test that forgets its stub fails here instead of reaching LOC, which blocks for an hour.
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('unmocked fetch')));
    const storage = await createInMemoryStorage();
    initLocApiService(config, storage);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns full item metadata for a valid ID', async () => {
    vi.stubGlobal('fetch', mockFetch(makeItemResponse()));
    const ctx = createMockContext({ errors: locGetItem.errors });
    const input = locGetItem.input.parse({ item_id: '2009632251' });
    const result = await locGetItem.handler(input, ctx);

    expect(result.item_id).toBe('2009632251');
    expect(result.title).toBe('Portrait of a man');
    expect(result.date).toBe('1920');
    expect(result.contributors).toEqual(['Smith, John (Photographer)', 'Jones, Mary (Publisher)']);
    expect(result.subject_headings).toEqual(['Portraits', 'Men--Photographs']);
    expect(result.subject_terms).toEqual(['portraits', 'men', 'photographs']);
    expect(result.notes).toContain('From the Bain collection.');
    expect(result.rights_information).toBe('No known restrictions.');
    expect(result.physical_description).toBe('1 photograph : silver gelatin ; 5 x 4 in.');
    expect(result.resources).toHaveLength(1);
    expect(result.url).toBe('https://www.loc.gov/item/2009632251/');
  });

  it('returns empty arrays for optional array fields omitted from upstream', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch(
        JSON.stringify({
          item: {
            title: 'Minimal Item',
            url: 'https://www.loc.gov/item/min-id/',
            // contributor_names, subject, notes all absent
          },
          resources: [],
          related_items: [],
        }),
      ),
    );
    const ctx = createMockContext({ errors: locGetItem.errors });
    const input = locGetItem.input.parse({ item_id: 'min-id' });
    const result = await locGetItem.handler(input, ctx);

    expect(result.contributors).toEqual([]);
    expect(result.subject_headings).toEqual([]);
    expect(result.subject_terms).toEqual([]);
    expect(result.notes).toEqual([]);
    expect(result.resources).toEqual([]);
    expect(result.pages).toEqual([]);
    expect(result.page_total).toBe(0);
    expect(result.next_page_offset).toBeUndefined();
    expect(result.related_items).toEqual([]);
    expect(result.date).toBeUndefined();
    expect(result.rights_information).toBeUndefined();
    expect(result.physical_description).toBeUndefined();
    expect(result.languages).toEqual([]);
    expect(result.locations).toEqual([]);
    expect(result.former_ids).toEqual([]);
    expect(result.original_formats).toEqual([]);
    expect(result.online_formats).toEqual([]);
    expect(result.summary).toBeUndefined();
    expect(result.call_number).toBeUndefined();
    expect(result.access_restricted).toBeUndefined();
  });

  it('returns the curated metadata fields for a dense item', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch(
        makeItemResponse({
          summary: 'A political cartoon commenting on the 1884 election.',
          language: ['english'],
          location: ['united states'],
          call_number: 'Unprocessed in PR 13 CN 2001:055-4 [item] [P&P]',
          number_former_id: ['http://www.loc.gov/item/13903333'],
          original_format: ['photo, print, drawing'],
          online_format: ['image'],
          access_restricted: true,
        }),
      ),
    );
    const ctx = createMockContext({ errors: locGetItem.errors });
    const input = locGetItem.input.parse({ item_id: '2005680380' });
    const result = await locGetItem.handler(input, ctx);

    expect(result.summary).toBe('A political cartoon commenting on the 1884 election.');
    expect(result.languages).toEqual(['english']);
    expect(result.locations).toEqual(['united states']);
    expect(result.call_number).toBe('Unprocessed in PR 13 CN 2001:055-4 [item] [P&P]');
    expect(result.former_ids).toEqual(['http://www.loc.gov/item/13903333']);
    expect(result.original_formats).toEqual(['photo, print, drawing']);
    expect(result.online_formats).toEqual(['image']);
    expect(result.access_restricted).toBe(true);
    // The result satisfies the declared output contract, not just the type.
    expect(() => locGetItem.output.parse(result)).not.toThrow();
  });

  it('NotFound data carries the caller-facing id, never the internal request URL', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Not Found', { status: 404 })));
    const ctx = createMockContext({ errors: locGetItem.errors });
    const input = locGetItem.input.parse({ item_id: 'TOTALLY_FAKE_ID' });
    const err = await Promise.resolve(locGetItem.handler(input, ctx)).catch((e: unknown) => e);

    const data = (err as { data?: Record<string, unknown> }).data ?? {};
    expect(data).not.toHaveProperty('url');
    expect(JSON.stringify(data)).not.toContain('fo=json');
    expect(data.reason).toBe('item_not_found');
    expect(data.itemId).toBe('TOTALLY_FAKE_ID');
  });

  it('ServiceUnavailable from an HTML body does not leak the internal request URL', async () => {
    // Neither tool's catch block remaps ServiceUnavailable, so this error reaches the
    // client with whatever data the service attached — the fix has to be at the source.
    vi.stubGlobal('fetch', mockFetch('<!DOCTYPE html><html><body>Rate limited</body></html>'));
    const ctx = createMockContext({ errors: locGetItem.errors });
    const input = locGetItem.input.parse({ item_id: '2009632251' });
    const err = await Promise.resolve(locGetItem.handler(input, ctx)).catch((e: unknown) => e);

    expect(err).toMatchObject({ code: JsonRpcErrorCode.ServiceUnavailable });
    const data = (err as { data?: Record<string, unknown> }).data ?? {};
    expect(data).not.toHaveProperty('url');
    expect(JSON.stringify(data)).not.toContain('fo=json');
    expect((err as Error).message).not.toContain('www.loc.gov');
  });

  it('lists each resource once, its url and image as separate fields (#63)', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch(
        JSON.stringify({
          item: { title: 'Dup test', url: 'https://www.loc.gov/item/dup/' },
          resources: [
            { url: 'https://tile.loc.gov/same.jpg', image: 'https://tile.loc.gov/same.jpg' },
          ],
          related_items: [],
        }),
      ),
    );
    const ctx = createMockContext({ errors: locGetItem.errors });
    const input = locGetItem.input.parse({ item_id: 'dup' });
    const result = await locGetItem.handler(input, ctx);
    expect(result.resources).toEqual([
      {
        url: 'https://tile.loc.gov/same.jpg',
        page_count: 0,
        image: 'https://tile.loc.gov/same.jpg',
      },
    ]);
  });

  it('format() renders title, ID, subjects, and URL', () => {
    const output = locGetItem.output.parse({
      item_id: 'loc.pnp.ppmsc.02404',
      title: 'Portrait of Abraham Lincoln',
      date: '1865',
      contributors: ['Brady, Mathew B.'],
      contributor_terms: [],
      subject_headings: ['Presidents--United States--Portraits', 'Lincoln, Abraham, 1809-1865'],
      subject_terms: ['presidents', 'united states', 'portraits', 'lincoln, abraham'],
      notes: [],
      languages: [],
      locations: [],
      former_ids: [],
      reproduction_numbers: [],
      collections: [],
      original_formats: [],
      online_formats: [],
      resources: [{ url: 'https://www.loc.gov/resource/ppmsc.02404/', page_count: 1 }],
      pages: [{ page_url: 'https://www.loc.gov/resource/ppmsc.02404/', has_text: false }],
      page_total: 1,
      related_items: [],
      url: 'https://www.loc.gov/item/loc.pnp.ppmsc.02404/',
    });
    const blocks = locGetItem.format!(output);
    expect(blocks[0]!.type).toBe('text');
    const text = (blocks[0] as { type: 'text'; text: string }).text;
    expect(text).toContain('loc.pnp.ppmsc.02404');
    expect(text).toContain('Portrait of Abraham Lincoln');
    expect(text).toContain('Brady, Mathew B.');
    // Headings carry commas, so they are joined with semicolons.
    expect(text).toContain(
      '**Subject headings:** Presidents--United States--Portraits; Lincoln, Abraham, 1809-1865',
    );
    expect(text).toContain(
      '**Subject terms:** presidents; united states; portraits; lincoln, abraham',
    );
    expect(text).toContain('https://www.loc.gov/item/loc.pnp.ppmsc.02404/');
  });

  it('returns the LCSH headings and the facet terms as separate fields on both surfaces (#57)', async () => {
    // Live 77694805: the facet terms the old subject_headings carried are now subject_terms.
    vi.stubGlobal('fetch', mockFetch(JSON.stringify(MAP_ITEM_77694805)));

    const result = await runToolContract(locGetItem, { item_id: '77694805' });

    const sc = structured(result);
    expect(sc.subject_headings).toEqual([
      'Transportation--Oklahoma--Maps',
      'Railroads--Oklahoma--Maps',
      'United States--Oklahoma',
    ]);
    expect(sc.subject_terms).toEqual([
      'maps',
      'transportation',
      'united states',
      'railroads',
      'oklahoma',
    ]);
    const text = contentText(result);
    expect(text).toContain(
      '**Subject headings:** Transportation--Oklahoma--Maps; Railroads--Oklahoma--Maps; United States--Oklahoma',
    );
    expect(text).toContain(
      '**Subject terms:** maps; transportation; united states; railroads; oklahoma',
    );
  });

  describe('contributor_terms (#92)', () => {
    it('returns the captured filter-form names beside the cataloged contributors on both surfaces', async () => {
      vi.stubGlobal('fetch', mockFetch(JSON.stringify(PHOTO_ITEM_2017760320)));

      const result = await runToolContract(locGetItem, { item_id: '2017760320' });

      const sc = structured(result);
      expect(sc.contributor_terms).toEqual(['rothstein, arthur']);
      expect(sc.contributors).toEqual(['Rothstein, Arthur, 1915-1985, photographer']);
      const text = contentText(result);
      expect(text).toContain('**Contributors:** Rothstein, Arthur, 1915-1985, photographer\n');
      expect(text).toContain('**Contributor terms:** rothstein, arthur\n');
    });

    it('joins every term in LOC order with " | ", since a term can carry a comma or a semicolon', async () => {
      vi.stubGlobal('fetch', mockFetch(JSON.stringify(FILM_ITEM_00694298)));

      const result = await runToolContract(locGetItem, { item_id: '00694298' });

      const terms = [
        'dickson, w. k.-l. (william kennedy-laurie)',
        'heise, william',
        'hendricks (gordon) collection (library of congress)',
        'sandow, eugen',
        'thomas a. edison, inc',
      ];
      expect(structured(result).contributor_terms).toEqual(terms);
      expect(renderedContentText(result)).toContain(`Contributor terms: ${terms.join(' | ')}\n`);
    });

    it('returns an empty list and no line when the record carries no item.contributors', async () => {
      vi.stubGlobal(
        'fetch',
        mockFetch(
          JSON.stringify({
            item: {
              title: 'Names only',
              url: 'https://www.loc.gov/item/names-only/',
              contributor_names: ['Rothstein, Arthur, 1915-1985, photographer'],
            },
          }),
        ),
      );

      const result = await runToolContract(locGetItem, { item_id: 'names-only' });

      expect(structured(result).contributor_terms).toEqual([]);
      expect(contentText(result)).not.toContain('Contributor terms');
    });

    it('describes contributor_terms as filter values and contributors as matching nothing', () => {
      expect(locGetItem.output.shape.contributor_terms.description).toMatch(
        /libofcongress_search_items contributor filter/,
      );
      expect(locGetItem.output.shape.contributor_terms.description).toMatch(
        /newspaper[^.]*institution that digitized/,
      );
      expect(locGetItem.output.shape.contributors.description).toMatch(
        /match nothing as the libofcongress_search_items contributor filter/,
      );
      expect(locGetItem.description).toContain('contributor terms');
    });
  });

  describe('date as cataloged (#62)', () => {
    /** Answers www.loc.gov item requests with `body`; anything else stays unmocked. */
    const serveItem = (body: unknown) =>
      vi.fn(async (url: string | URL | Request) => {
        if (new URL(String(url)).hostname !== 'www.loc.gov') throw new Error('unmocked fetch');
        return new Response(JSON.stringify(body), { status: 200 });
      });

    it.each([
      { name: 'FSA photo', id: '2017760320', body: PHOTO_ITEM_2017760320, date: '1936 Apr.' },
      {
        name: 'baseball card',
        id: '2008676581',
        body: BASEBALL_CARD_ITEM_2008676581,
        date: '1909-1911.',
      },
      { name: 'book', id: '02007458', body: BOOK_ITEM_02007458, date: '1894' },
      { name: 'map', id: '98688514', body: MAP_ITEM_98688514, date: '1894' },
      { name: 'manuscript', id: 'mm77093930', body: MANUSCRIPT_ITEM_MM77093930, date: '1861' },
      {
        name: 'sound recording',
        id: 'jukebox-68453',
        body: AUDIO_ITEM_JUKEBOX_68453,
        date: '1923-11-07',
      },
      {
        name: 'newspaper issue',
        id: 'sn83030214/1912-04-16/ed-1',
        body: NEWSPAPER_ISSUE_SN83030214_1912_04_16,
        date: '1912-04-16',
      },
    ])('returns the $name date LOC catalogs on both surfaces', async ({ id, body, date }) => {
      vi.stubGlobal('fetch', serveItem(body));

      const result = await runToolContract(locGetItem, { item_id: id });

      expect(structured(result).date).toBe(date);
      expect(contentText(result)).toContain(`**Date:** ${date}\n`);
    });

    it('describes date as the cataloged value', () => {
      expect(locGetItem.output.shape.date.description).toMatch(/as LOC catalogs it/);
    });
  });

  describe('coded item.date (#69)', () => {
    it.each([
      ['00003348', BOOK_ITEM_00003348, '0w0 d1804 d1806'],
      ['2005567251', BOOK_ITEM_2005567251, 'uuuu'],
      ['2024769398', BOOK_ITEM_2024769398, '||||'],
    ])('omits the coded date of %s on both surfaces', async (itemId, body, coded) => {
      serveByHost({ 'www.loc.gov': body });

      const result = await runToolContract(locGetItem, { item_id: itemId });

      expect(result.isError).toBeFalsy();
      expect(structured(result)).not.toHaveProperty('date');
      const text = contentText(result);
      expect(text).not.toContain('**Date:**');
      expect(text).not.toContain(coded);
      expect(text).toContain(`**ID:** ${itemId}\n`);
    });

    it('keeps a placeholder-free estimate such as 200? on both surfaces', async () => {
      vi.stubGlobal('fetch', mockFetch(makeItemResponse({ date: '200?' })));

      const result = await runToolContract(locGetItem, { item_id: '2004533406' });

      expect(structured(result).date).toBe('200?');
      expect(contentText(result)).toContain('**Date:** 200?\n');
    });

    it('describes date as absent when LOC records only a coded value', () => {
      expect(locGetItem.output.shape.date.description).toMatch(
        /[Aa]bsent when LOC records only a coded value/,
      );
    });
  });

  describe('date at its cataloged precision (#88)', () => {
    // The compact-date precedence is tabled in loc-api-service.test.ts; these prove it reaches
    // both surfaces.
    it.each([
      { id: 'mal4356500', body: MANUSCRIPT_ITEM_MAL4356500, date: '1863-11', padded: '1863-11-01' },
      { id: 'afcreed000001', body: SCORE_ITEM_AFCREED000001, date: '1966', padded: '1966-01-01' },
    ])(
      'returns $id as $date on both surfaces, never the padded $padded',
      async ({ id, body, date, padded }) => {
        serveByHost({ 'www.loc.gov': body });

        const result = await runToolContract(locGetItem, { item_id: id });

        expect(structured(result).date).toBe(date);
        const text = contentText(result);
        expect(text).toContain(`**Date:** ${date}\n`);
        expect(text).not.toContain(padded);
      },
    );

    it('keeps the day-precise date of lomaxbib000571 on both surfaces', async () => {
      serveByHost({ 'www.loc.gov': AUDIO_ITEM_LOMAXBIB000571 });

      const result = await runToolContract(locGetItem, { item_id: 'lomaxbib000571' });

      expect(structured(result).date).toBe('1939-06-04');
      expect(contentText(result)).toContain('**Date:** 1939-06-04\n');
    });

    it('keeps the range of afcreed000001 in its imprint beside the year', async () => {
      serveByHost({ 'www.loc.gov': SCORE_ITEM_AFCREED000001 });

      const result = await runToolContract(locGetItem, { item_id: 'afcreed000001' });

      expect(structured(result)).toMatchObject({
        date: '1966',
        imprint: '[Between 1966 and 1968]',
      });
    });

    it.each([
      ['00003348', BOOK_ITEM_00003348, '0w0 d1804 d1806'],
      ['2024769398', BOOK_ITEM_2024769398, '||||'],
    ])(
      'still omits the date of %s when its nested date is the same coded value',
      async (itemId, body, coded) => {
        serveByHost({ 'www.loc.gov': { ...body, item: { ...body.item, item: { date: coded } } } });

        const result = await runToolContract(locGetItem, { item_id: itemId });

        expect(structured(result)).not.toHaveProperty('date');
        expect(contentText(result)).not.toContain('**Date:**');
      },
    );

    it('lists the year-month form in the date description', () => {
      expect(locGetItem.output.shape.date.description).toContain('"1863-11"');
    });
  });

  it('returns all citation entries and the manuscript range on both surfaces (#100, #101)', async () => {
    serveByHost({
      'www.loc.gov': {
        item: {
          date: '1860-01-01',
          item: { date: '18600000/19420000' },
          call_number: ['series: Research File, circa 1860-1942', 'mss34736, box 10'],
          medium: ['1 folder', '2 prints'],
        },
      },
    });
    const result = await runToolContract(locGetItem, { item_id: 'mss347360136' });
    const shelf = 'series: Research File, circa 1860-1942 | mss34736, box 10';
    expect(structured(result)).toMatchObject({
      date: '1860/1942',
      call_number: shelf,
      physical_description: '1 folder | 2 prints',
    });
    const text = renderedContentText(result);
    expect(text).toContain(shelf);
    expect(text).toContain('1 folder | 2 prints');
    expect(text).toContain('1860/1942');
  });

  it('describes citation separators and date ranges (#100, #101)', () => {
    const { call_number, physical_description, date } = locGetItem.output.shape;
    expect(call_number.description).toContain(' | ');
    expect(physical_description.description).toContain(' | ');
    expect(date.description).toContain('1860/1942');
  });

  describe('imprint (#71)', () => {
    it('returns the imprint of 00003348 on both surfaces, next to the title and ID', async () => {
      serveByHost({ 'www.loc.gov': BOOK_ITEM_00003348 });

      const result = await runToolContract(locGetItem, { item_id: '00003348' });

      expect(structured(result).imprint).toBe('New York : Werner School Book Company, c1900.');
      expect(contentText(result)).toContain(
        [
          '# The story of Captain Meriwether Lewis and Captain William Clark : for young readers',
          '**ID:** 00003348',
          '**Imprint:** New York : Werner School Book Company, c1900.',
          '**Call number:** F592.7 .K55',
        ].join('\n'),
      );
    });

    it('joins a two-entry imprint on both surfaces', async () => {
      serveByHost({ 'www.loc.gov': AUDIO_ITEM_2023622861 });

      const result = await runToolContract(locGetItem, { item_id: '2023622861' });

      expect(structured(result).imprint).toBe('Millwood, NY : ZOHO Music, [2017] ℗2017');
      expect(contentText(result)).toContain(
        '**Date:** 2017\n**Imprint:** Millwood, NY : ZOHO Music, \\[2017\\] ℗2017\n',
      );
    });

    it.each([
      [
        'cataloging brackets',
        'Roma : Carocci, 2013-<2021>',
        'Roma : Carocci, 2013-<2021>',
        // A "<" before a digit opens no tag, so it renders as sent.
        'Roma : Carocci, 2013-<2021>',
      ],
      [
        'a decoded tag-like reference',
        'Paris : &lt;i&gt;Gallimard, 1950.',
        'Paris : <i>Gallimard, 1950.',
        'Paris : \\<i>Gallimard, 1950.',
      ],
    ])(
      'keeps %s verbatim in structuredContent and escapes only a tag opener in content[]',
      async (_name, raw, imprint, rendered) => {
        vi.stubGlobal('fetch', mockFetch(makeItemResponse({ created_published: [raw] })));

        const result = await runToolContract(locGetItem, { item_id: '2009632251' });

        expect(structured(result).imprint).toBe(imprint);
        expect(contentText(result)).toContain(`\n**Imprint:** ${rendered}\n`);
      },
    );

    it('omits imprint and its line when the record carries none', async () => {
      serveByHost({ 'www.loc.gov': BOOK_ITEM_2005567251 });

      const result = await runToolContract(locGetItem, { item_id: '2005567251' });

      expect(result.isError).toBeFalsy();
      expect(structured(result)).not.toHaveProperty('imprint');
      expect(contentText(result)).not.toContain('**Imprint:**');
    });

    it('describes imprint in the output schema and the tool description', () => {
      expect(locGetItem.output.shape.imprint.description).toMatch(/place, publisher, and date/);
      expect(locGetItem.description).toContain('imprint');
    });
  });

  describe('book search (#82)', () => {
    const item = { item: { title: 'Book' }, resources: [volume('book', 12)] };
    const input = { item_id: '28029803' };
    const passage = 'A Civil\nWAR `#` &amp; <x>\n```\ncivil war';
    const pages = Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [i + 1, { fulltext: i === 1 ? '' : passage }]),
    );
    async function scanBook(offset: number, deadlineAt: number) {
      const body = JSON.stringify(
        Object.fromEntries(
          Array.from({ length: 4000 }, (_, i) => [
            i + 1,
            { fulltext: i % 50 === 0 ? 'hit' : 'other' },
          ]),
        ),
      );
      let tick = 0;
      const clock = vi.spyOn(Date, 'now').mockImplementation(() => tick++);
      try {
        return await matchItemText({
          volumes: [
            { url: 'book', count: 4000, source: 'https://tile.loc.gov/book.json', pageUrl: String },
          ],
          pageTotal: 4000,
          match: 'hit',
          offset,
          signal: new AbortController().signal,
          deadlineAt,
          read: async () => ({ body }),
        });
      } finally {
        clock.mockRestore();
      }
    }

    it('keeps known continuations even when the scan ends early', async () => {
      const partial = await scanBook(0, 581);
      expect(partial).toMatchObject({
        match_count: 12,
        match_page_total: 12,
        next_match_offset: 10,
      });
      expect(partial.matchNotices?.join(' ')).toContain('580 of 4000');
      const complete = await scanBook(30, 5000);
      expect(complete).toMatchObject({
        match_count: 80,
        match_page_total: 80,
        next_match_offset: 40,
      });
      expect.assert('text_matches' in complete);
      expect(complete.text_matches[0]?.sequence).toBe(1501);
    });

    it.each([
      [30, 0, 30],
      [0, 10, 10],
      [8, 2, 10],
    ])('retries an exhausted scan at offset %i', async (offset, shown, next) => {
      const result = await scanBook(offset, 481);
      expect(result).toMatchObject({ match_count: 10, match_page_total: 10 });
      expect.assert('text_matches' in result);
      expect(result.text_matches).toHaveLength(shown);
      expect(result).not.toHaveProperty('next_match_offset');
      const notice = result.matchNotices?.join(' ');
      expect(notice).toContain('480 of 4000');
      expect(notice).toContain(`Retry with match_offset ${next}`);
      expect(notice).not.toMatch(/past the last|0 to 9|shift/);
    });

    it.each([0, 10, 30])(
      'warns about offset shifts when an earlier volume fails at offset %i',
      async (match_offset) => {
        vi.stubGlobal('fetch', async (url: string) => {
          if (url.includes('www.loc.gov'))
            return Response.json({
              item: item.item,
              resources: [volume('failed', 1), ...item.resources],
            });
          if (url.includes('failed')) return new Response(null, { status: 403 });
          return Response.json(pages);
        });
        const result = await runToolContract(locGetItem, { ...input, match: 'war', match_offset });
        const sc = structured(result);
        expect(sc).toMatchObject({ match_count: 22, match_page_total: 11 });
        expect(sc.notice).toContain('shift');
        expect(sc.notice).toContain('Restart at match_offset 0');
        expect(sc.notice).not.toContain('past the last');
        if (!match_offset) {
          expect(sc.next_match_offset).toBe(10);
          expect(sc.notice).not.toContain('Retry with match_offset');
        } else {
          expect(sc).not.toHaveProperty('next_match_offset');
          expect(sc.notice).toContain(`Retry with match_offset ${match_offset === 10 ? 11 : 30}`);
        }
        expect(renderedContentText(result)).toContain(sc.notice);
      },
    );

    it('retains past-end guidance for permanent gaps', async () => {
      serveByHost({
        'www.loc.gov': {
          ...item,
          resources: [
            ...item.resources,
            volume('bad', 1),
            { url: '/resource/missing/', files: [[]] },
          ],
        },
        'tile.loc.gov': { 3: { fulltext: 'war' } },
      });
      const result = await runToolContract(locGetItem, { ...input, match: 'war', match_offset: 2 });
      const sc = structured(result);
      expect(sc.notice).toContain('0 to 0');
      expect(sc.notice).not.toMatch(/retry|shift/i);
      expect(renderedContentText(result)).toContain(sc.notice);
    });

    it.each([false, true])(
      'distinguishes a failed index from scanned pages with no matches (scanned=%s)',
      async (scanned) => {
        vi.stubGlobal('fetch', async (url: string) => {
          if (url.includes('www.loc.gov'))
            return Response.json({
              item: item.item,
              resources: [...(scanned ? item.resources : []), volume('failed', 1)],
            });
          if (url.includes('failed')) return new Response(null, { status: 403 });
          return Response.json(pages);
        });
        const result = await runToolContract(locGetItem, {
          ...input,
          match: 'absent',
          match_offset: 12,
        });
        const sc = structured(result);
        expect(sc.notice).toContain('Retry with match_offset 12');
        expect(sc.notice).not.toMatch(/shift|past the last/);
        if (scanned) {
          expect(sc.notice).toContain('No matches in the scanned pages');
          expect(sc).toMatchObject({ match_count: 0, match_page_total: 0, text_matches: [] });
        } else {
          expect(sc).not.toHaveProperty('match_count');
          expect(sc).not.toHaveProperty('match_page_total');
          expect(sc).not.toHaveProperty('text_matches');
        }
        expect(renderedContentText(result)).toContain(sc.notice);
      },
    );

    it('suggests the same offset when the deadline skips a whole volume', async () => {
      const result = await scanBook(30, 0);
      expect(result).not.toHaveProperty('match_count');
      expect(result.matchNotices?.join(' ')).toContain('Skipped book');
      expect(result.matchNotices?.join(' ')).toContain('Retry with match_offset 30');
    });
    it('appends transcription guidance when the scan loop skips a volume after deadlineAt (#113)', async () => {
      const result = await matchItemText({
        volumes: [
          {
            url: 'https://www.loc.gov/resource/oral.2/',
            count: 2,
            source: 'https://tile.loc.gov/oral.json',
            pageUrl: (seq) => `https://www.loc.gov/resource/oral.2/?sp=${seq}`,
            hasTranscription: true,
          },
        ],
        pageTotal: 2,
        match: 'hit',
        offset: 0,
        signal: new AbortController().signal,
        deadlineAt: 0,
        read: async () => ({ body: JSON.stringify({ 1: { fulltext: 'hit' } }) }),
      });
      const notice = result.matchNotices?.join(' ') ?? '';
      expect(notice).toContain('the call ran out of time.');
      expect(notice).toContain('libofcongress_get_newspaper_page');
      expect(notice).toContain('https://www.loc.gov/resource/oral.2/?sp=1');
    });
    it.each([undefined, '   '])('does no extra work for match %j', async (match) => {
      const spy = serveByHost({ 'www.loc.gov': item });
      const result = await runToolContract(locGetItem, { ...input, match });
      expect(spy).toHaveBeenCalledTimes(1);
      expect(structured(result)).toMatchObject({ page_total: 12, title: 'Book' });
      expect(structured(result)).not.toHaveProperty('notice');
      expect(structured(result)).not.toHaveProperty('match_count');
      expect(JSON.stringify(result)).not.toContain('.text.json');
    });

    it.each(['"" war', '"civil war', '\u201ccivil war'])(
      'searches the nonempty term in %j',
      async (match) => {
        serveByHost({ 'www.loc.gov': item, 'tile.loc.gov': pages });
        const result = await runToolContract(locGetItem, { ...input, match });
        expect(structured(result)).toMatchObject({ match_count: 22, match_page_total: 11 });
        expect(renderedContentText(result)).toContain('22 occurrences on 11 pages');
      },
    );

    it.each(['""', '" \t "', '"', '\u201c\u201d', '\u201c   \u201d', '\u00ab\u00bb', '\u201c'])(
      'rejects a termless match %j before fetching',
      async (match) => {
        const spy = serveByHost({ 'www.loc.gov': item, 'tile.loc.gov': pages });
        const result = await runToolContract(locGetItem, { ...input, match });
        expect(spy).not.toHaveBeenCalled();
        const hint = 'Supply words or a nonempty double-quoted phrase, or omit match.';
        expect(wireError(result)).toMatchObject({
          code: JsonRpcErrorCode.ValidationError,
          data: { reason: 'invalid_match', retryable: false, recovery: { hint } },
        });
        expect(contentText(result)).toContain('reason invalid_match');
        expect(renderedContentText(result)).toContain(hint);
      },
    );

    it('searches all pages independently of the listed files and renders the passages literally', async () => {
      serveByHost({ 'www.loc.gov': item, 'tile.loc.gov': pages });
      const result = await runToolContract(locGetItem, {
        ...input,
        match: '"civil war" "Civil WAR"',
        page_limit: 1,
        page_offset: 1,
        include_files: true,
      });
      const sc = structured(result);
      expect(sc).toMatchObject({
        match_count: 22,
        match_page_total: 11,
        next_match_offset: 10,
        next_page_offset: 2,
        pages: [{ page_url: 'https://www.loc.gov/resource/book/?sp=2', files: [] }],
      });
      expect(sc.text_matches).toHaveLength(10);
      expect(sc.text_matches).toMatchObject(
        [1, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((sequence) => ({
          sequence,
          page_url: `https://www.loc.gov/resource/book/?sp=${sequence}`,
          match_count: 2,
          passages: [passage],
        })),
      );
      const text = renderedContentText(result);
      expect(text.split(passage)).toHaveLength(11);
      expect(text).toContain('22 occurrences on 11 pages');
      expect(text).toContain('next_match_offset: 10');
      expect(text).toContain('Sequence 11');
      expect(text).toContain('https://www.loc.gov/resource/book/?sp=11');
      expect(text).toContain('2 occurrences');
      expect(JSON.stringify(result)).not.toContain('.text.json');
    });

    it('matches typographic quotes, dashes, and NFD match text while keeping verbatim passages (#114)', async () => {
      const bookItem = { item: { title: 'Book' }, resources: [volume('book', 1)] };
      const verbatim = 'The caf\u00e9\u2019s 1861\u20131865 \u201ccivil war\u201d chronicle.';
      serveByHost({ 'www.loc.gov': bookItem, 'tile.loc.gov': { 1: { fulltext: verbatim } } });
      const result = await runToolContract(locGetItem, {
        ...input,
        match: "\u201ccivil war\u201d cafe\u0301's 1861-1865",
      });
      const sc = structured(result);
      expect(sc).toMatchObject({ match_count: 3, match_page_total: 1 });
      expect((sc.text_matches as Array<{ passages: string[] }>)[0]!.passages).toEqual([verbatim]);
      expect(String(locGetItem.input.shape.match.description)).toMatch(
        /typographic double quotes/i,
      );
    });

    it.each([9, 10, 11, 12])('continues by matched page at offset %i', async (offset) => {
      serveByHost({ 'www.loc.gov': item, 'tile.loc.gov': pages });
      const result = await runToolContract(locGetItem, {
        ...input,
        match: 'war',
        match_offset: offset,
      });
      const sc = structured(result);
      expect(sc).toMatchObject({ match_count: 22, match_page_total: 11 });
      expect(sc).not.toHaveProperty('next_match_offset');
      if (offset < 11) {
        expect(sc.text_matches).toMatchObject(
          (offset === 9 ? [11, 12] : [12]).map((sequence) => ({ sequence })),
        );
        expect(sc).not.toHaveProperty('notice');
      } else {
        expect(sc.text_matches).toEqual([]);
        expect(sc.notice).toContain('0 to 10');
        expect(renderedContentText(result)).toContain(sc.notice);
      }
    });

    it('distinguishes zero hits in scanned pages from unknown results elsewhere', async () => {
      serveByHost({
        'www.loc.gov': {
          ...item,
          resources: [...item.resources, { url: '/resource/rbaapc.04710/', files: [[]] }],
        },
        'tile.loc.gov': pages,
      });
      const result = await runToolContract(locGetItem, {
        ...input,
        match: 'absent',
        match_offset: 7,
        page_limit: 1001,
        page_offset: 13,
      });
      const sc = structured(result);
      expect(sc).toMatchObject({
        match_count: 0,
        match_page_total: 0,
        text_matches: [],
        pages: [],
      });
      for (const word of ['page_offset', 'page_limit', 'rbaapc.04710', 'No matches', 'scanned'])
        expect(sc.notice).toContain(word);
      expect(renderedContentText(result)).toContain(sc.notice);
    });

    it('reports one occurrence and preserves the page listing beyond the match window', async () => {
      serveByHost({
        'www.loc.gov': { item: item.item, resources: [volume('one', 1)] },
        'tile.loc.gov': { 1: { fulltext: 'War' } },
      });
      const result = await runToolContract(locGetItem, { ...input, match: 'war', page_offset: 2 });
      expect(structured(result)).toMatchObject({
        match_count: 1,
        match_page_total: 1,
        pages: [],
        text_matches: [{ sequence: 1, match_count: 1 }],
      });
      expect(renderedContentText(result)).toContain('1 occurrence on 1 page');
      expect(renderedContentText(result)).not.toContain('1 occurrences');
    });
    it('discloses passage cuts and keeps every occurrence in the count', async () => {
      serveByHost({
        'www.loc.gov': { item: item.item, resources: [volume('one', 1)] },
        'tile.loc.gov': { 1: { fulltext: `war${' '.repeat(1300)}`.repeat(11) } },
      });
      const result = await runToolContract(locGetItem, { ...input, match: 'war' });
      const sc = structured(result);
      expect(sc).toMatchObject({
        match_count: 11,
        text_matches: [
          {
            sequence: 1,
            page_url: 'https://www.loc.gov/resource/one/',
            match_count: 11,
            passages: Array.from({ length: 10 }, () => expect.any(String)),
          },
        ],
      });
      expect(sc.notice).toContain('10 passages');
      expect(sc.notice).toContain('libofcongress_get_newspaper_page');
      expect(sc.notice).toContain('match_offset 0');
      expect(sc.notice).toContain('https://www.loc.gov/resource/one/');
      expect(renderedContentText(result)).toContain(sc.notice);
    });

    it.each([
      { resources: [] },
      { resources: [{ audio: 'recording', files: [[]] }] },
      { resources: [volume('empty', 0)] },
    ])('omits unknown totals when there are no addressable pages', async ({ resources }) => {
      const spy = serveByHost({ 'www.loc.gov': { item: item.item, resources } });
      const result = await runToolContract(locGetItem, { ...input, match: 'war' });
      expect(spy).toHaveBeenCalledTimes(1);
      const sc = structured(result);
      expect(sc.notice).toContain('no addressable pages');
      expect(renderedContentText(result)).toContain(sc.notice);
      for (const field of ['match_count', 'match_page_total', 'text_matches', 'next_match_offset'])
        expect(sc).not.toHaveProperty(field);
    });
    it('ignores blank match and offset alone', async () => {
      const spy = serveByHost({ 'www.loc.gov': item });
      for (const match of ['   ', undefined]) {
        const result = await runToolContract(locGetItem, { ...input, match, match_offset: 12 });
        expect(structured(result)).toMatchObject({ page_total: 12 });
        expect(structured(result)).not.toHaveProperty('notice');
      }
      expect(spy).toHaveBeenCalledTimes(2);
    });

    it('names unavailable, missing, sparse and unmappable volumes separately', async () => {
      const resources = [
        volume('pdf', 1),
        volume('sparse', 4),
        volume('failed', 2),
        { url: '/resource/missing/', files: [[]] },
        volume('last', 1),
      ];
      const spy = vi.fn(async (url: string) => {
        if (url.includes('www.loc.gov')) return Response.json({ item: item.item, resources });
        if (url.includes('failed')) return new Response(null, { status: 403 });
        if (url.includes('pdf'))
          return Response.json({ 1: { fulltext: 'war' }, 2: { fulltext: 'war' } });
        if (url.includes('sparse'))
          return Response.json({ 4: { fulltext: 'WAR' }, 2: { fulltext: '' } });
        return Response.json({ 1: { fulltext: 'War' } });
      });
      vi.stubGlobal('fetch', spy);
      const result = await runToolContract(locGetItem, { ...input, match: 'war', page_limit: 1 });
      const sc = structured(result);
      expect(sc).toMatchObject({
        match_count: 2,
        match_page_total: 2,
        text_matches: [
          { page_url: 'https://www.loc.gov/resource/sparse/?sp=4', sequence: 4 },
          { page_url: 'https://www.loc.gov/resource/last/', sequence: 1 },
        ],
      });
      for (const word of [
        'pdf',
        'cannot map',
        'sparse',
        '2 of 4',
        'failed',
        'retry',
        'missing',
        'scanned',
      ])
        expect(sc.notice).toContain(word);
      expect(renderedContentText(result)).toContain(sc.notice);
      expect(JSON.stringify(result)).not.toContain('.text.json');
    });

    it('keeps an unavailable count distinct from zero on both surfaces', async () => {
      serveByHost({ 'www.loc.gov': item, 'tile.loc.gov': { 1: { fulltext: 0 } } });
      const result = await runToolContract(locGetItem, { ...input, match: 'war' });
      const sc = structured(result);
      expect(sc).toMatchObject({ page_total: 12, title: 'Book' });
      for (const field of ['match_count', 'match_page_total', 'text_matches', 'next_match_offset'])
        expect(sc).not.toHaveProperty(field);
      expect(sc.notice).toContain('book');
      expect(renderedContentText(result)).toContain(sc.notice);
      expect(contentText(result)).not.toContain('0 occurrences');
    });

    it.each([{ match: 'x'.repeat(201) }, { match_offset: -1 }, { match_offset: 1.5 }])(
      'rejects invalid match options %o',
      (opts) => {
        expect(locGetItem.input.safeParse({ ...input, ...opts }).success).toBe(false);
      },
    );
  });

  describe('page window (#63)', () => {
    const serveItem = (body: unknown) => {
      const spy = vi.fn(async (url: string | URL | Request) => {
        if (new URL(String(url)).hostname !== 'www.loc.gov') throw new Error('unmocked fetch');
        return new Response(JSON.stringify(body), { status: 200 });
      });
      vi.stubGlobal('fetch', spy);
      return spy;
    };
    const bytes = (value: unknown) =>
      Buffer.byteLength(typeof value === 'string' ? value : JSON.stringify(value));

    it('lists 50 of 582 book pages with next_page_offset, each surface under 8 KB', async () => {
      serveItem(BOOK_ITEM_02007458);

      const result = await runToolContract(locGetItem, { item_id: '02007458' });

      const sc = structured(result);
      expect(sc).toMatchObject({ page_total: 582, next_page_offset: 50 });
      expect(sc.pages).toHaveLength(50);
      expect(sc).not.toHaveProperty('resource_links');
      expect((sc.pages as Array<Record<string, unknown>>)[0]).toEqual({
        page_url: 'https://www.loc.gov/resource/gdcmassbookdig.popularhistoryof00chen/?sp=1',
        has_text: true,
      });
      const text = contentText(result);
      expect(text).toContain('**Pages 1–50 of 582 — next_page_offset: 50:**');
      expect(text).toContain(
        '- https://www.loc.gov/resource/gdcmassbookdig.popularhistoryof00chen/?sp=50 (has text)',
      );
      expect(text).not.toContain('?sp=51');
      expect(text).toContain(BOOK_ITEM_02007458.resources[0]!.pdf);
      expect(bytes(sc)).toBeLessThan(8_000);
      expect(bytes(text)).toBeLessThan(8_000);
      expect(sc).not.toHaveProperty('notice');
    });

    it('adds each page file on include_files, scoped to the window', async () => {
      serveItem(BOOK_ITEM_02007458);

      const result = await runToolContract(locGetItem, {
        item_id: '02007458',
        page_offset: 10,
        page_limit: 2,
        include_files: true,
      });

      const pages = structured(result).pages as Array<{ page_url: string; files: string[] }>;
      expect(pages.map((p) => p.page_url)).toEqual([
        'https://www.loc.gov/resource/gdcmassbookdig.popularhistoryof00chen/?sp=11',
        'https://www.loc.gov/resource/gdcmassbookdig.popularhistoryof00chen/?sp=12',
      ]);
      // The text/plain entry has no url of its own, so six of the seven entries list.
      expect(pages[0]!.files).toHaveLength(6);
      expect(pages[0]!.files[0]).toBe(
        'https://tile.loc.gov/storage-services/public/gdcmassbookdig/popularhistoryof00chen/popularhistoryof00chen_0011.alto.xml',
      );
      const text = contentText(result);
      expect(text).toContain('**Pages 11–12 of 582 — next_page_offset: 12:**');
      for (const file of [...pages[0]!.files, ...pages[1]!.files])
        expect(text).toContain(`  - ${file}`);
      expect(text).not.toContain('popularhistoryof00chen_0013');
    });

    it('continues after a 101-page window spanning two resources', async () => {
      serveItem({
        item: BOOK_ITEM_02007458.item,
        resources: [volume('first', 150), volume('second', 100)],
      });
      const result = await runToolContract(locGetItem, {
        item_id: '02007458',
        page_offset: 100,
        page_limit: 101,
      });
      const sc = structured(result);
      expect(sc.pages).toHaveLength(101);
      expect(sc.next_page_offset).toBe(201);
      expect(sc).not.toHaveProperty('effectivePageLimit');
      const text = contentText(result);
      expect(text).toContain('**Pages 101–201 of 250 — next_page_offset: 201:**');
      expect(text).toContain('first/?sp=101');
      expect(text).toContain('second/?sp=51');
      expect(text).not.toContain('second/?sp=52');
    });

    it.each([1001, 5000])(
      'serves page_limit %i as 1000 pages and discloses it on both surfaces',
      async (page_limit) => {
        serveItem({
          item: BOOK_ITEM_02007458.item,
          resources: [volume('first', 957), volume('second', 920)],
        });

        const result = await runToolContract(locGetItem, { item_id: '02007458', page_limit });

        const sc = structured(result);
        expect(sc.pages).toHaveLength(1000);
        expect(sc).toMatchObject({ effectivePageLimit: 1000, next_page_offset: 1000 });
        const notice = `Requested page_limit ${page_limit} exceeds the per-call cap of 1000; this response lists up to 1000 pages. Request page_offset 1000 for the next pages.`;
        expect(sc.notice).toBe(notice);
        expect(contentText(result)).toContain(notice);
        expect(contentText(result)).toContain('**effectivePageLimit:** 1000');
      },
    );

    it('accepts large page limits and rejects zero limits and negative offsets', () => {
      expect(locGetItem.input.parse({ item_id: '1', page_limit: 1001 }).page_limit).toBe(1001);
      expect(() => locGetItem.input.parse({ item_id: '1', page_limit: 0 })).toThrow();
      expect(() => locGetItem.input.parse({ item_id: '1', page_offset: -1 })).toThrow();
    });

    it('returns an empty page list with a notice for an offset past the last page', async () => {
      serveItem(BOOK_ITEM_02007458);

      const result = await runToolContract(locGetItem, { item_id: '02007458', page_offset: 600 });

      const sc = structured(result);
      expect(sc).toMatchObject({ pages: [], page_total: 582 });
      expect(sc).not.toHaveProperty('next_page_offset');
      const notice =
        'page_offset 600 is past the last page: this item has 582 page(s). Use a page_offset from 0 to 581.';
      expect(sc.notice).toBe(notice);
      const text = contentText(result);
      expect(text).toContain(notice);
      expect(text).toContain('**Pages:** none listed of 582');
    });

    it('keeps both notices when a capped page_limit also lands past the last page', async () => {
      serveItem(BASEBALL_CARD_ITEM_2008676581);

      const sc = structured(
        await runToolContract(locGetItem, {
          item_id: '2008676581',
          page_offset: 5,
          page_limit: 5000,
        }),
      );

      expect(sc.notice).toBe(
        'Requested page_limit 5000 exceeds the per-call cap of 1000; this response lists up to 1000 pages. page_offset 5 is past the last page: this item has 2 page(s). Use a page_offset from 0 to 1.',
      );
    });

    it("lists a recording's MP3 as its resource audio on both surfaces", async () => {
      serveItem(AUDIO_ITEM_JUKEBOX_68453);

      const result = await runToolContract(locGetItem, { item_id: 'jukebox-68453' });

      const mp3 = AUDIO_ITEM_JUKEBOX_68453.resources[0]!.audio;
      expect((structured(result).resources as Array<{ audio?: string }>)[0]!.audio).toBe(mp3);
      expect(contentText(result)).toContain(
        `- https://www.loc.gov/resource/jukebox-68453.0 — 1 page(s); audio: ${mp3}`,
      );
    });

    describe('resources without a url (#87)', () => {
      // The resource normalization is tabled in loc-api-service.test.ts; these prove each shape
      // reaches both surfaces and passes the output contract.
      it('lists url-less recordings by their audio on both surfaces, never as undefined', async () => {
        serveItem(AUDIO_ITEM_LOMAXBIB000571);

        const result = await runToolContract(locGetItem, { item_id: 'lomaxbib000571' });

        expect(result.isError).toBeFalsy();
        const [restricted, open] = AUDIO_ITEM_LOMAXBIB000571.resources;
        expect(structured(result)).toMatchObject({
          resources: [
            { page_count: 0, audio: restricted!.audio, download_restricted: true },
            { page_count: 0, audio: open!.audio, download_restricted: false },
          ],
          pages: [],
          page_total: 0,
        });
        const text = contentText(result);
        expect(text).toContain(
          [
            '**Resources (2):**',
            `- 0 page(s); audio: ${restricted!.audio}; download restricted: yes`,
            `- 0 page(s); audio: ${open!.audio}; download restricted: no`,
            '**Pages:** none listed of 0',
          ].join('\n'),
        );
        expect(text).not.toContain('undefined');
      });

      it('lists tape side B after side A on both surfaces, paging side A alone', async () => {
        serveItem(AUDIO_ITEM_2020729028);

        const result = await runToolContract(locGetItem, { item_id: '2020729028' });

        const [sideA, sideB] = AUDIO_ITEM_2020729028.resources;
        const sc = structured(result);
        expect(sc).toMatchObject({ page_total: 1, pages: [{ page_url: sideA!.url }] });
        expect((sc.resources as Array<Record<string, unknown>>)[1]).toEqual({
          page_count: 0,
          audio: sideB!.audio,
          download_restricted: true,
        });
        expect(contentText(result)).toContain(
          [
            '**Resources (2):**',
            `- ${sideA!.url} — 1 page(s); audio: ${sideA!.audio}; download restricted: yes`,
            `- 0 page(s); audio: ${sideB!.audio}; download restricted: yes`,
            `**Pages 1–1 of 1:**`,
          ].join('\n'),
        );
      });

      it.each([
        {
          name: 'a url-less video with a resolved placeholder image',
          id: 'ncr002372',
          body: VIDEO_ITEM_NCR002372,
          line: '- 0 page(s); image: https://www.loc.gov/static/images/original-format/film-video.svg; video: https://tile.loc.gov/storage-services/media/ammem/Buckaroos/001.mp4',
        },
        {
          name: 'a film with an https image and download_restricted: false',
          id: '00694298',
          body: FILM_ITEM_00694298,
          line: '- https://www.loc.gov/resource/ntscrm.00179292/ — 1 page(s); caption: Digital viewing copy; image: https://tile.loc.gov/storage-services/service/mbrs/ntscrm/00179292/00179292.gif; video: https://tile.loc.gov/storage-services/service/mbrs/ntscrm/00179292/00179292.mp4; download restricted: no',
        },
      ])('renders $name on both surfaces', async ({ id, body, line }) => {
        serveItem(body);

        const result = await runToolContract(locGetItem, { item_id: id });

        expect(result.isError).toBeFalsy();
        const resource = (structured(result).resources as Array<Record<string, unknown>>)[0]!;
        expect(resource.video).toBe(body.resources[0]!.video);
        expect(contentText(result)).toContain(`${line}\n`);
      });
    });

    describe('has_transcription (#90)', () => {
      // The fulltext_file test is tabled in loc-api-service.test.ts; these prove the flag's wiring.
      it('flags the Gettysburg Address resource on both surfaces, its pages without text', async () => {
        serveItem(MANUSCRIPT_ITEM_MAL4356500);

        const result = await runToolContract(locGetItem, { item_id: 'mal4356500' });

        const sc = structured(result);
        expect((sc.resources as Array<Record<string, unknown>>)[0]).toMatchObject({
          has_transcription: true,
        });
        expect((sc.pages as Array<{ has_text: boolean }>).some((p) => p.has_text)).toBe(false);
        const { image, pdf, url } = MANUSCRIPT_ITEM_MAL4356500.resources[0]!;
        expect(contentText(result)).toContain(
          `- ${url} — 4 page(s); image: ${image}; pdf: ${pdf}; has transcription\n`,
        );
      });

      it('leaves it off a book whose volume text is a .txt file, on both surfaces', async () => {
        serveItem(BOOK_ITEM_02007458);

        const result = await runToolContract(locGetItem, { item_id: '02007458' });

        expect((structured(result).resources as unknown[])[0]).not.toHaveProperty(
          'has_transcription',
        );
        expect(contentText(result)).not.toContain('has transcription');
      });

      it('describes has_transcription beside has_text as a reason to read a page', () => {
        const field =
          locGetItem.output.shape.resources.element.shape.has_transcription.description ?? '';
        expect(field).toContain('libofcongress_get_newspaper_page');
        expect(field).toContain('has_text false');
        expect(locGetItem.description).toMatch(/has_text.*has_transcription/);
      });
    });

    describe('oral-history transcript match notice (#113) and caption/reproduction_numbers/collections (#118)', () => {
      it('reports has_transcription, skip-notice ?sp=1 guidance, caption, and collections on 2015669156', async () => {
        const spy = serveByHost({ 'www.loc.gov': ORAL_HISTORY_ITEM_2015669156 });
        const result = await runToolContract(locGetItem, {
          item_id: '2015669156',
          match: 'panther',
        });
        expect(spy).toHaveBeenCalledTimes(1);
        expect(result.isError).toBeFalsy();
        const sc = structured(result);
        const resources = sc.resources as Array<Record<string, unknown>>;
        expect(resources[0]).not.toHaveProperty('has_transcription');
        expect(resources[1]).toMatchObject({ caption: '1 transcript', has_transcription: true });
        expect(sc.collections).toEqual([
          { slug: 'civil-rights-history-project', title: 'civil rights history project' },
        ]);
        expect(sc.reproduction_numbers).toEqual([]);
        const notice = String(sc.notice ?? '');
        expect(notice).toContain('libofcongress_get_newspaper_page');
        expect(notice).toContain(
          'https://www.loc.gov/resource/afc2010039text.afc2010039_crhp0057_Dixon_transcript/?sp=1',
        );
        expect(renderedContentText(result)).toContain(notice);
      });

      it('renders captions, reproduction_numbers, and collections on both surfaces for 2017762891 and escapes inline markdown', async () => {
        serveItem(PHOTO_ITEM_2017762891);
        const result = await runToolContract(locGetItem, { item_id: '2017762891' });
        expect(result.isError).toBeFalsy();
        const sc = structured(result);
        expect(sc.reproduction_numbers).toHaveLength(5);
        expect(sc.collections).toEqual([
          {
            slug: 'fsa-owi-black-and-white-negatives',
            title:
              'farm security administration/office of war information black-and-white negatives',
          },
        ]);
        const text = contentText(result);
        for (const r of PHOTO_ITEM_2017762891.resources) {
          expect(text).toContain(`caption: ${r.caption}`);
        }
        expect(text).toContain('**Reproduction numbers:**');
        for (const num of PHOTO_ITEM_2017762891.item.reproduction_number.split('\n')) {
          expect(text).toContain(`- ${num}`);
        }
        expect(text).toContain('**Collections:**');
        expect(text).toContain(
          '- farm security administration/office of war information black-and-white negatives (fsa-owi-black-and-white-negatives)',
        );
      });

      it('omits caption, Reproduction numbers, and Collections lines when empty', async () => {
        serveItem(MAP_ITEM_SANBORN09294_003);
        const result = await runToolContract(locGetItem, { item_id: 'sanborn09294_003' });
        const sc = structured(result);
        expect(sc.reproduction_numbers).toEqual([]);
        expect((sc.resources as Array<Record<string, unknown>>)[0]).not.toHaveProperty('caption');
        const text = contentText(result);
        expect(text).not.toContain('**Reproduction numbers:**');
        expect(text).not.toContain('caption:');
        expect(text).toContain('- sanborn maps (sanborn-maps)');

        serveItem({ item: { title: 'Bare' }, resources: [], related_items: [] });
        const bare = await runToolContract(locGetItem, { item_id: 'bare' });
        expect(structured(bare)).toMatchObject({ reproduction_numbers: [], collections: [] });
        expect(contentText(bare)).not.toContain('**Collections:**');
      });

      it('escapes Markdown punctuation in caption, reproduction_numbers, and collection title', async () => {
        serveItem({
          item: {
            title: 'Escaped',
            reproduction_number: 'LC-1 [item] *note*',
            partof: [
              { url: 'https://www.loc.gov/collections/esc-col/', title: 'Prints [b&w] *1936*' },
            ],
          },
          resources: [{ url: 'https://www.loc.gov/resource/esc.1/', caption: 'Plate [1] *orig*' }],
          related_items: [],
        });
        const result = await runToolContract(locGetItem, { item_id: 'esc' });
        const text = contentText(result);
        expect(text).toContain('caption: Plate \\[1\\] \\*orig\\*');
        expect(text).toContain('- LC-1 \\[item\\] \\*note\\*');
        expect(text).toContain('- Prints \\[b&w\\] \\*1936\\* (esc-col)');
      });
    });
    it('lists the diary page 3 url with has_text for the page reader', async () => {
      serveItem(MANUSCRIPT_ITEM_MM77093930);

      const sc = structured(await runToolContract(locGetItem, { item_id: 'mm77093930' }));

      expect((sc.pages as unknown[])[2]).toEqual({
        page_url: 'https://www.loc.gov/resource/mss93930.mss93930-001/?sp=3',
        has_text: true,
      });
      expect((sc.pages as unknown[])[4]).toMatchObject({ has_text: false });
    });
  });

  it('describes subject_terms as values the search subject filter accepts', () => {
    expect(locGetItem.output.shape.subject_terms.description).toMatch(
      /libofcongress_search_items subject filter/,
    );
  });

  it('format() renders sparse item without optional fields', () => {
    const output = locGetItem.output.parse({
      item_id: 'sparse-id',
      title: 'Sparse Item',
      contributors: [],
      contributor_terms: [],
      subject_headings: [],
      subject_terms: [],
      notes: [],
      languages: [],
      locations: [],
      former_ids: [],
      reproduction_numbers: [],
      collections: [],
      original_formats: [],
      online_formats: [],
      resources: [],
      pages: [],
      page_total: 0,
      related_items: [],
      url: 'https://www.loc.gov/item/sparse-id/',
    });
    const blocks = locGetItem.format!(output);
    const text = (blocks[0] as { type: 'text'; text: string }).text;
    expect(text).toContain('sparse-id');
    expect(text).toContain('Sparse Item');
    // Nothing fabricated for absent upstream data.
    expect(text).not.toContain('Summary:');
    expect(text).not.toContain('Call number:');
    expect(text).not.toContain('Access restricted:');
    expect(text).not.toContain('Languages:');
  });

  it('format() renders every curated metadata field', () => {
    const output = locGetItem.output.parse({
      item_id: '2005680380',
      title: 'Political cartoon',
      summary: 'A political cartoon commenting on the 1884 election.',
      contributors: [],
      contributor_terms: [],
      subject_headings: [],
      subject_terms: [],
      notes: [],
      languages: ['english'],
      locations: ['united states'],
      call_number: 'Unprocessed in PR 13 CN 2001:055-4 [item] [P&P]',
      former_ids: ['http://www.loc.gov/item/13903333'],
      reproduction_numbers: [],
      collections: [],
      original_formats: ['photo, print, drawing'],
      online_formats: ['image'],
      access_restricted: true,
      resources: [],
      pages: [],
      page_total: 0,
      related_items: [],
      url: 'https://www.loc.gov/item/2005680380/',
    });
    const text = (locGetItem.format!(output)[0] as { type: 'text'; text: string }).text;
    expect(text).toContain('A political cartoon commenting on the 1884 election.');
    expect(text).toContain('english');
    expect(text).toContain('united states');
    expect(text).toContain('Unprocessed in PR 13 CN 2001:055-4 \\[item\\] \\[P&P\\]');
    expect(text).toContain('http://www.loc.gov/item/13903333');
    expect(text).toContain('photo, print, drawing');
    expect(text).toContain('image');
    expect(text).toContain('**Access restricted:** yes');
  });

  it('format() renders access_restricted: false rather than omitting it', () => {
    const output = locGetItem.output.parse({
      item_id: 'open-item',
      title: 'Open Item',
      contributors: [],
      contributor_terms: [],
      subject_headings: [],
      subject_terms: [],
      notes: [],
      languages: [],
      locations: [],
      former_ids: [],
      reproduction_numbers: [],
      collections: [],
      original_formats: [],
      online_formats: [],
      access_restricted: false,
      resources: [],
      pages: [],
      page_total: 0,
      related_items: [],
      url: 'https://www.loc.gov/item/open-item/',
    });
    const text = (locGetItem.format!(output)[0] as { type: 'text'; text: string }).text;
    expect(text).toContain('**Access restricted:** no');
  });

  it('rejects empty item_id at schema level', () => {
    expect(() => locGetItem.input.parse({ item_id: '' })).toThrow();
  });

  /**
   * A content[]-only client (Claude Desktop) never sees structuredContent, so an entry
   * format() omits is unreachable for it — an overflow count discloses the gap without
   * closing it. The format-parity lint rule injects a single-element array, so it cannot
   * see truncation; these assertions are the only thing holding the arrays complete.
   */
  it('format() renders every related_items entry, not a truncated head', () => {
    const related = Array.from({ length: 7 }, (_, i) => `https://www.loc.gov/item/rel${i}/`);
    const output = locGetItem.output.parse({
      item_id: 'many-related',
      title: 'Item with many related',
      contributors: [],
      contributor_terms: [],
      subject_headings: [],
      subject_terms: [],
      notes: [],
      languages: [],
      locations: [],
      former_ids: [],
      reproduction_numbers: [],
      collections: [],
      original_formats: [],
      online_formats: [],
      resources: [],
      pages: [],
      page_total: 0,
      related_items: related,
      url: 'https://www.loc.gov/item/many-related/',
    });
    const blocks = locGetItem.format!(output);
    const text = (blocks[0] as { type: 'text'; text: string }).text;
    for (const entry of related) expect(text).toContain(entry);
    expect(text).not.toContain('more');
  });

  it('format() renders every resource field, not a truncated head (#63)', () => {
    const resources = Array.from({ length: 8 }, (_, i) => ({
      url: `https://www.loc.gov/resource/multi.${i}/`,
      page_count: i,
      image: `https://tile.loc.gov/multi/${i}.jpg`,
      pdf: `https://tile.loc.gov/multi/${i}.pdf`,
      audio: `https://tile.loc.gov/multi/${i}.mp3`,
    }));
    const output = locGetItem.output.parse({
      item_id: 'multi-resource',
      title: 'Item with many resources',
      contributors: [],
      contributor_terms: [],
      subject_headings: [],
      subject_terms: [],
      notes: [],
      languages: [],
      locations: [],
      former_ids: [],
      reproduction_numbers: [],
      collections: [],
      original_formats: [],
      online_formats: [],
      resources,
      pages: [],
      page_total: 0,
      related_items: [],
      url: 'https://www.loc.gov/item/multi-resource/',
    });
    const blocks = locGetItem.format!(output);
    const text = (blocks[0] as { type: 'text'; text: string }).text;
    for (const r of resources) {
      for (const value of [r.url, r.image, r.pdf, r.audio, `${r.page_count} page(s)`])
        expect(text).toContain(value);
    }
    expect(text).toContain('**Resources (8):**');
    expect(text).toContain('**Pages:** none listed of 0');
  });

  it('format() renders a resource without a url by its media URL, never as undefined (#87)', () => {
    const output = locGetItem.output.parse({
      item_id: 'url-less',
      title: 'Recordings',
      contributors: [],
      contributor_terms: [],
      subject_headings: [],
      subject_terms: [],
      notes: [],
      languages: [],
      locations: [],
      former_ids: [],
      reproduction_numbers: [],
      collections: [],
      original_formats: [],
      online_formats: [],
      resources: [
        { page_count: 0, video: 'https://tile.loc.gov/reel-2.mp4', download_restricted: true },
        { page_count: 0 },
      ],
      pages: [],
      page_total: 0,
      related_items: [],
      url: 'https://www.loc.gov/item/url-less/',
    });
    const text = (locGetItem.format!(output)[0] as { type: 'text'; text: string }).text;
    expect(text).toContain(
      [
        '**Resources (2):**',
        '- 0 page(s); video: https://tile.loc.gov/reel-2.mp4; download restricted: yes',
        '- 0 page(s)',
        '**Pages:** none listed of 0',
      ].join('\n'),
    );
    expect(text).not.toContain('undefined');
  });

  it('describes the url-less resource shape and its media fields in the output schema (#87)', () => {
    const resource = locGetItem.output.shape.resources.element.shape;
    expect(resource.url.description).toMatch(/Absent on a recording side or film reel/);
    expect(resource.video.description).toMatch(/MP4/);
    expect(resource.download_restricted.description).toMatch(/[Aa]bsent when LOC/);
    expect(resource.page_count.description).toMatch(/0 for a resource without a url/);
    expect(locGetItem.description).toContain('video');
  });

  it('format() reaches every structuredContent array value on a full window with files (#63)', () => {
    // A 100-page window, each page with its files, plus related items.
    const pages = Array.from({ length: 100 }, (_, i) => ({
      page_url: `https://www.loc.gov/resource/mgw1b.721/?sp=${i + 201}`,
      has_text: i % 2 === 0,
      files: [
        `https://tile.loc.gov/mgw1b.721/${i + 201}.jp2`,
        `https://tile.loc.gov/mgw1b.721/${i + 201}.txt`,
      ],
    }));
    const related = Array.from({ length: 6 }, (_, i) => `https://www.loc.gov/item/rel${i}/`);
    const output = locGetItem.output.parse({
      item_id: 'mgw1b.721',
      title: 'Diary, January 1 - December 31, 1772',
      contributors: [],
      contributor_terms: [],
      subject_headings: [],
      subject_terms: [],
      notes: [],
      languages: [],
      locations: [],
      former_ids: [],
      reproduction_numbers: [],
      collections: [],
      original_formats: [],
      online_formats: [],
      resources: [{ url: 'https://www.loc.gov/resource/mgw1b.721/', page_count: 342 }],
      pages,
      page_total: 342,
      next_page_offset: 300,
      related_items: related,
      url: 'https://www.loc.gov/item/mgw1b.721/',
    });
    const text = (locGetItem.format!(output)[0] as { type: 'text'; text: string }).text;
    expect(text).toContain('**Pages 201–300 of 342 — next_page_offset: 300:**');
    for (const page of pages) {
      expect(text).toContain(`- ${page.page_url}${page.has_text ? ' (has text)' : ''}\n`);
      for (const file of page.files) expect(text).toContain(`  - ${file}\n`);
    }
    for (const value of related) expect(text).toContain(value);
  });

  it('returns an absolute https url when upstream item.url is protocol-relative', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch(
        JSON.stringify({
          item: { title: 'Samples of German endpapers', url: '//lccn.loc.gov/2009632251' },
          resources: [],
          related_items: [],
        }),
      ),
    );
    const ctx = createMockContext({ errors: locGetItem.errors });
    const input = locGetItem.input.parse({ item_id: '2009632251' });
    const result = await locGetItem.handler(input, ctx);
    expect(result.url).toBe('https://lccn.loc.gov/2009632251');
    expect(result.url.startsWith('//')).toBe(false);
  });

  it('resolves a multi-segment newspaper item_id without mangling slashes', async () => {
    const fetchSpy = mockFetch(
      JSON.stringify({
        item: {
          title: 'The Evening Star',
          url: 'https://www.loc.gov/item/sn95047246/1935-09-05/ed-1/',
        },
        resources: [],
        related_items: [],
      }),
    );
    vi.stubGlobal('fetch', fetchSpy);
    const ctx = createMockContext({ errors: locGetItem.errors });
    const input = locGetItem.input.parse({ item_id: 'sn95047246/1935-09-05/ed-1' });
    const result = await locGetItem.handler(input, ctx);
    expect(result.item_id).toBe('sn95047246/1935-09-05/ed-1');
    expect(result.title).toBe('The Evening Star');
    const calledUrl = (fetchSpy.mock.calls[0]![0] as string) ?? '';
    expect(calledUrl).toContain('/item/sn95047246/1935-09-05/ed-1/');
    expect(calledUrl).not.toContain('%2F');
  });

  describe('item_id link forms (#66)', () => {
    /** Serves `body` for www.loc.gov requests; anything else rejects. */
    const serve = (body: unknown) => {
      const spy = vi.fn(async (url: string | URL | Request) => {
        if (new URL(String(url)).hostname !== 'www.loc.gov') throw new Error('unmocked fetch');
        return new Response(JSON.stringify(body), { status: 200 });
      });
      vi.stubGlobal('fetch', spy);
      return spy;
    };
    const requestedPath = (spy: ReturnType<typeof serve>) =>
      new URL(String(spy.mock.calls[0]![0])).pathname;

    // The accepted and rejected link forms are tabled in loc-urls.test.ts; these prove the tool
    // requests and returns the id normalizeItemId reads, and fails before any request on none.
    it('requests the id read from an item link and returns the bare id on both surfaces', async () => {
      const spy = serve(PHOTO_ITEM_2017760320);

      const result = await runToolContract(locGetItem, {
        item_id: 'https://www.loc.gov/item/2017760320/?st=gallery#top',
      });

      expect(spy).toHaveBeenCalledTimes(1);
      expect(requestedPath(spy)).toBe('/item/2017760320/');
      expect(structured(result).item_id).toBe('2017760320');
      expect(contentText(result)).toContain('**ID:** 2017760320\n');
    });

    it('keeps the slashes of a multi-segment newspaper id given as its item URL', async () => {
      const spy = serve(NEWSPAPER_ISSUE_SN83030214_1912_04_16);

      const result = await runToolContract(locGetItem, {
        item_id: 'https://www.loc.gov/item/sn83030214/1912-04-16/ed-1/',
      });

      expect(requestedPath(spy)).toBe('/item/sn83030214/1912-04-16/ed-1/');
      expect(structured(result).item_id).toBe('sn83030214/1912-04-16/ed-1');
    });

    it('requests a non-newspaper multi-segment bare id as given', async () => {
      const itemId = 'prn-06-092/rare-jazz-recordings-uncovered/2006-04-14';
      const spy = serve(PHOTO_ITEM_2017760320);

      await runToolContract(locGetItem, { item_id: itemId });

      expect(requestedPath(spy)).toBe(`/item/${itemId}/`);
    });

    it.each([
      ['a /resource/ page URL', 'https://www.loc.gov/resource/sn83030214/1912-04-16/ed-1/?sp=1'],
      ["another host's /item/ URL", 'https://evil.example/item/2017760320/'],
    ])('rejects %s as invalid_item_id before any request', async (_name, itemId) => {
      const spy = vi.fn();
      vi.stubGlobal('fetch', spy);

      const result = await runToolContract(locGetItem, { item_id: itemId });

      const error = wireError(result);
      const hint = contractRecovery(locGetItem, 'invalid_item_id');
      expect(error).toMatchObject({
        code: JsonRpcErrorCode.ValidationError,
        data: { reason: 'invalid_item_id', field: 'item_id', received: itemId, recovery: { hint } },
      });
      expect(error.message).toContain('`https://www.loc.gov/item/<id>/`');
      expect(renderedContentText(result)).toContain(`Recovery: ${hint}`);
      expect(renderedContentText(result)).toContain('https://www.loc.gov/item/<id>/');
      expect(spy).not.toHaveBeenCalled();
    });

    it('names the accepted forms in the item_id description and the invalid_item_id contract', () => {
      const description = String(locGetItem.input.shape.item_id.description);
      expect(description).toContain('https://www.loc.gov/item/');
      expect(description).not.toMatch(/do not prepend/);
      expect(locGetItem.description).not.toMatch(/do not prepend/);
      const entry = locGetItem.errors!.find((e) => e.reason === 'invalid_item_id')!;
      expect(entry).toMatchObject({ code: JsonRpcErrorCode.ValidationError, retryable: false });
      expect(entry.recovery).toContain('https://www.loc.gov/item/');
      expect(entry.recovery).toContain('libofcongress_get_newspaper_page');
    });
  });

  describe('lccn.loc.gov permalinks as item_id (#68)', () => {
    /** Serves `body` for www.loc.gov requests; anything else rejects. */
    const serve = (body: unknown) => {
      const spy = vi.fn(async (url: string | URL | Request) => {
        if (new URL(String(url)).hostname !== 'www.loc.gov') throw new Error('unmocked fetch');
        return new Response(JSON.stringify(body), { status: 200 });
      });
      vi.stubGlobal('fetch', spy);
      return spy;
    };

    it.each([
      ['https://lccn.loc.gov/2005567251', '2005567251'],
      ['http://lccn.loc.gov/2005567251', '2005567251'],
      ['lccn.loc.gov/2005567251/', '2005567251'],
      ['https://lccn.loc.gov/sn83030214?x=1#y', 'sn83030214'],
      ['lccn.loc.gov/2005-568294', '2005568294'],
      ['https://lccn.loc.gov/sn 83030214', 'sn83030214'],
      ['https://lccn.loc.gov/sn%2083030214', 'sn83030214'],
    ])(
      'requests /item/<lccn>/ for %s and returns item_id %s on both surfaces',
      async (itemId, lccn) => {
        const spy = serve(BOOK_ITEM_2005567251);

        const result = await runToolContract(locGetItem, { item_id: itemId });

        expect(spy).toHaveBeenCalledTimes(1);
        expect(new URL(String(spy.mock.calls[0]![0])).pathname).toBe(`/item/${lccn}/`);
        expect(structured(result)).toMatchObject({
          item_id: lccn,
          url: 'https://lccn.loc.gov/2005567251',
        });
        expect(contentText(result)).toContain(`**ID:** ${lccn}\n`);
      },
    );

    it('accepts the lccn.loc.gov link a record lists in related_items', async () => {
      serve(BOOK_ITEM_00003348);
      const first = await runToolContract(locGetItem, { item_id: '00003348' });
      const related = structured(first).related_items as string[];
      expect(related).toContain('http://lccn.loc.gov/2003542660');

      const spy = serve(BOOK_ITEM_2005567251);
      const result = await runToolContract(locGetItem, {
        item_id: 'http://lccn.loc.gov/2003542660',
      });

      expect(result.isError).toBeFalsy();
      expect(new URL(String(spy.mock.calls[0]![0])).pathname).toBe('/item/2003542660/');
      expect(structured(result).item_id).toBe('2003542660');
    });

    it('accepts the root-relative item link a record lists in related_items, once resolved (#87)', async () => {
      // LOC sends the sleeve link as "/item/lomaxbib000840", which item_id rejects as written.
      const unresolved = await runToolContract(locGetItem, { item_id: '/item/lomaxbib000840' });
      expect(wireError(unresolved).data).toMatchObject({ reason: 'invalid_item_id' });

      serve(AUDIO_ITEM_LOMAXBIB000571);
      const first = await runToolContract(locGetItem, { item_id: 'lomaxbib000571' });
      const sleeveLink = (structured(first).related_items as string[]).find((r) =>
        r.includes('lomaxbib000840'),
      );
      expect(sleeveLink).toBe('https://www.loc.gov/item/lomaxbib000840');
      expect(contentText(first)).toContain(`**Related items:** `);
      expect(contentText(first)).toContain(sleeveLink!);

      const spy = serve(SLEEVE_ITEM_LOMAXBIB000840);
      const result = await runToolContract(locGetItem, { item_id: sleeveLink! });

      expect(result.isError).toBeFalsy();
      expect(new URL(String(spy.mock.calls[0]![0])).pathname).toBe('/item/lomaxbib000840/');
      expect(structured(result).item_id).toBe('lomaxbib000840');
    });

    it.each([
      'https://lccn.loc.gov/2005567251/marcxml',
      'lccn.loc.gov/2005-5682940',
      'lccn.loc.gov/sn%2B83030214',
      'https://lccn.loc.gov.evil.example/2005567251',
      'https://evil.example/lccn.loc.gov/2005567251',
    ])('rejects %s as invalid_item_id before any request', async (itemId) => {
      const spy = vi.fn();
      vi.stubGlobal('fetch', spy);

      const result = await runToolContract(locGetItem, { item_id: itemId });

      expect(wireError(result)).toMatchObject({
        code: JsonRpcErrorCode.ValidationError,
        data: {
          reason: 'invalid_item_id',
          received: itemId,
          recovery: { hint: contractRecovery(locGetItem, 'invalid_item_id') },
        },
      });
      expect(spy).not.toHaveBeenCalled();
    });

    it('names the lccn.loc.gov form in the description, item_id, and invalid_item_id contract', () => {
      expect(locGetItem.description).toContain('https://lccn.loc.gov/<lccn>');
      expect(String(locGetItem.input.shape.item_id.description)).toContain(
        'https://lccn.loc.gov/2005567251',
      );
      const entry = locGetItem.errors!.find((e) => e.reason === 'invalid_item_id')!;
      expect(entry.when).toContain('lccn.loc.gov');
      expect(entry.recovery).toContain('lccn.loc.gov');
    });

    it('describes LCCN normalization in item_id and the invalid_item_id contract, and breaks the retry loop', () => {
      expect(String(locGetItem.input.shape.item_id.description)).toContain(
        '"lccn.loc.gov/2005-568294" reads as 2005568294',
      );
      const entry = locGetItem.errors!.find((e) => e.reason === 'invalid_item_id')!;
      expect(entry.when).toBe(
        'item_id is not a LOC item ID, a loc.gov /item/ link, or an lccn.loc.gov permalink to an LCCN: a URL on another loc.gov or lccn.loc.gov path (such as a /resource/ page URL) or another host, an LCCN that does not normalize to up to three lowercase letters and 8 or 10 digits, or text with characters or segments no LOC ID has.',
      );
      expect(entry.recovery).toBe(
        'Pass the id from a libofcongress_search_items result, a loc.gov item link (`https://www.loc.gov/item/<id>/`), or an LCCN permalink (`https://lccn.loc.gov/<lccn>`; blanks and a hyphen in the LCCN are normalized). An LCCN that still fails is malformed: find the item with libofcongress_search_items. To read a /resource/ page URL, pass it to libofcongress_get_newspaper_page instead.',
      );
    });
  });

  it('succeeds on both surfaces for an item whose item.related_items holds objects (#39, #47)', async () => {
    // afc9999005.10348's live shape: item.related_items mixes in { title, url } objects, and
    // the contributors live in contributor_names. Before the fix the object entries reached
    // output validation and failed the call outright.
    vi.stubGlobal(
      'fetch',
      mockFetch(
        JSON.stringify({
          item: {
            title: 'Dust bowl refugees',
            url: 'https://www.loc.gov/item/afc9999005.10348/',
            contributor_names: [
              'Lomax, Alan (1915-2002) (Recordist)',
              'Guthrie, Woody (1912-1967) (Performer)',
            ],
            related_items: [
              'string-related-id',
              {
                title: 'Alan Lomax Collection of Woody Guthrie Recordings (AFC 1940/007)',
                url: 'https://lccn.loc.gov/2009655315',
              },
            ],
          },
          resources: [],
          related_items: [
            { id: 'http://lccn.loc.gov/2002522665', url: '//lccn.loc.gov/2002522665' },
          ],
        }),
      ),
    );
    const result = await runToolContract(locGetItem, { item_id: 'afc9999005.10348' });

    expect(result.isError).toBeFalsy();
    const sc = structured(result);
    expect(sc.related_items).toEqual([
      'http://lccn.loc.gov/2002522665',
      'string-related-id',
      'https://lccn.loc.gov/2009655315',
    ]);
    expect(sc.contributors).toEqual([
      'Lomax, Alan (1915-2002) (Recordist)',
      'Guthrie, Woody (1912-1967) (Performer)',
    ]);
    const text = contentText(result);
    expect(text).toContain(
      '**Related items:** http://lccn.loc.gov/2002522665, string-related-id, https://lccn.loc.gov/2009655315',
    );
    expect(text).toContain(
      '**Contributors:** Lomax, Alan (1915-2002) (Recordist) | Guthrie, Woody (1912-1967) (Performer)',
    );
  });

  it('returns mgw1b.721 contributors from contributor_names on both surfaces (#47)', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch(
        JSON.stringify({
          item: {
            title: 'George Washington Papers, Series 1',
            url: 'https://www.loc.gov/item/mgw1b.721/',
            contributor_names: ['Washington, George, 1732-1799 (Author)'],
            contributors: [
              {
                'washington, george':
                  'https://www.loc.gov/search/?fa=contributor:washington,+george&fo=json',
              },
            ],
          },
          resources: [],
          related_items: [],
        }),
      ),
    );
    const result = await runToolContract(locGetItem, { item_id: 'mgw1b.721' });

    expect(structured(result).contributors).toEqual(['Washington, George, 1732-1799 (Author)']);
    expect(contentText(result)).toContain(
      '**Contributors:** Washington, George, 1732-1799 (Author)',
    );
  });

  it.each([
    {
      name: 'an upstream 404',
      fetch: () => vi.fn().mockResolvedValue(new Response('Not Found', { status: 404 })),
    },
    {
      name: 'a response with no item record',
      fetch: () => mockFetch(JSON.stringify({ resources: [], related_items: [] })),
    },
  ])(
    'names the failed id and forwards item_not_found recovery on both surfaces for $name (#44)',
    async ({ fetch }) => {
      vi.stubGlobal('fetch', fetch());
      const result = await runToolContract(locGetItem, { item_id: '99999999999zzz' });

      const error = wireError(result);
      const hint = contractRecovery(locGetItem, 'item_not_found');
      expect(error).toMatchObject({
        code: JsonRpcErrorCode.NotFound,
        data: { reason: 'item_not_found', itemId: '99999999999zzz', recovery: { hint } },
      });
      expect(error.message).toContain('99999999999zzz');
      expect(error.message).not.toBe('LOC resource not found');
      const text = contentText(result);
      expect(text).toContain('99999999999zzz');
      expect(renderedContentText(result)).toContain(`Recovery: ${hint}`);
    },
  );

  // Rate-limit test last — sets module-level rateLimitBlockedUntil
  it('forwards the most specific rate-limit hint on both surfaces: a fresh 429, then the running block (#44)', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(new Response('Rate limited', { status: 429 }));
    vi.stubGlobal('fetch', fetchSpy);

    const fresh = await runToolContract(locGetItem, { item_id: '2005691065' });
    const freshError = wireError(fresh);
    expect(freshError).toMatchObject({
      code: JsonRpcErrorCode.RateLimited,
      data: { reason: 'rate_limit_exceeded', retryable: false },
    });
    const freshHint = String(freshError.data?.recovery?.hint);
    expect(freshHint).toMatch(/1 hour/);
    expect(contentText(fresh)).toContain(`Recovery: ${freshHint}`);

    const blocked = await runToolContract(locGetItem, { item_id: '2005691065' });
    const blockedHint = String(wireError(blocked).data?.recovery?.hint);
    expect(blockedHint).toMatch(/60 more minute/);
    expect(contentText(blocked)).toContain(`Recovery: ${blockedHint}`);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
