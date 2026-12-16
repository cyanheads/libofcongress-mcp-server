/**
 * @fileoverview libofcongress_get_item tool — retrieve full metadata for a LOC digital item.
 * @module mcp-server/tools/definitions/libofcongress-get-item.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode, McpError } from '@cyanheads/mcp-ts-core/errors';
import { noticeWriter, renderNotice } from '@/mcp-server/tools/notices.js';
import { fencedText, inlineText, lineText } from '@/mcp-server/tools/render-text.js';
import { MATCH_PAGE_LIMIT } from '@/services/loc-api/item-text-match.js';
import {
  getLocApiService,
  ITEM_PAGE_LIMIT_DEFAULT,
  ITEM_PAGE_LIMIT_MAX,
} from '@/services/loc-api/loc-api-service.js';
import { normalizeItemId } from '@/services/loc-api/loc-urls.js';
import { matchTerms } from '@/services/loc-api/page-text-match.js';
import { limitExceeded, pageLimitFor } from '@/services/page-limit.js';

const TOOL_NAME = 'libofcongress_get_item';

export const locGetItem = tool(TOOL_NAME, {
  title: 'Get LOC Item',
  description:
    "Retrieve the full metadata record for a specific LOC digital item. Returns the imprint (place, publisher, and date of publication), contributors as cataloged and the contributor terms the search contributor filter accepts, LCSH subject headings and the subject terms the search subject filter accepts, summary, languages, locations, rights information, physical description, call number, reproduction numbers, curated collections (with slugs accepted by libofcongress_search_items.collection_slug and titles), original and online formats, access restrictions, former catalog IDs, notes, and related items, plus the item's digital resources (each with its caption when given, page count, representative image, PDF, audio or video file, and download restriction; a recording, tape side, or film reel LOC sends with only its media file has no url and no pages) and a window of its pages. Use match to search all volumes with page-indexed OCR, independently of the page window. Check notice for gaps in coverage; skipped resources with has_transcription true include a libofcongress_get_newspaper_page URL to search the transcript instead. Each page has a page_url and has_text; pass a page_url with has_text true to libofcongress_get_newspaper_page to read that page's text (newspaper, book, and manuscript pages alike). A resource with has_transcription true holds one transcription of its whole document: pass any of its page_urls (or its url when it has no listed pages), even with has_text false, to read it. A long item lists 50 pages per call: continue with page_offset set to next_page_offset. Set include_files for each listed page's downloadable files (TIFF, JP2, JPEG sizes, text). Use after libofcongress_search_items on a result whose is_item is true. Pass the result id — a simple ID, an LCCN, or a slash-separated newspaper path — or a loc.gov item link (`https://www.loc.gov/item/<id>/`) or LCCN permalink (`https://lccn.loc.gov/<lccn>`), which is read as its id. Non-item results (is_item: false) — collections, exhibits, guides, newspaper pages, catalog.loc.gov records, hdl.loc.gov finding aids — have no item record and cannot be retrieved here.",
  annotations: { readOnlyHint: true, openWorldHint: true },
  inputAliases: { id: 'item_id' },
  input: z.object({
    item_id: z
      .string()
      .min(1)
      .describe(
        'LOC item id from a libofcongress_search_items result\'s "id" field (where is_item is true): a simple ID ("2009632251", "2005691065") or a slash-separated path for newspaper issues ("sn95047246/1935-09-05/ed-1"). A loc.gov item link is also read as its id: "https://www.loc.gov/item/2009632251/", http or without "www.", or "item/2009632251"; so is an LCCN permalink, as its normalized LCCN: "https://lccn.loc.gov/2005567251", http or without a scheme; "lccn.loc.gov/2005-568294" reads as 2005568294. Any other URL, such as a /resource/ page URL, is rejected.',
      ),
    match: z
      .string()
      .max(200)
      .optional()
      .describe(
        'Search every resource with page-indexed text, usually a digitized book. Enter case-insensitive literal words or double-quoted phrases (ASCII and typographic double quotes both delimit phrases), e.g. "civil war" gettysburg. Any term matches. Typographic quotes, apostrophes, and dashes fold to ASCII when matching, and match is NFC-normalized; returned passages keep the original text. Whitespace and line breaks count as one space. OCR can differ from individual page text. Skipped resources can still carry a whole-document transcription (has_transcription true); check notice for the libofcongress_get_newspaper_page URL to search it. Blank is ignored. A nonblank match must contain a word or a nonempty phrase.',
      ),
    match_offset: z
      .number()
      .int()
      .min(0)
      .default(0)
      .describe(
        'Zero-based offset among matching pages. Pass next_match_offset with the same match to continue. Defaults to 0. Ignored without match.',
      ),
    page_offset: z
      .number()
      .int()
      .min(0)
      .default(0)
      .describe(
        "Index of the first page to list, 0-based across all of the item's resources. Default 0. Pass next_page_offset from the previous response to continue.",
      ),
    page_limit: z
      .number()
      .int()
      .min(1)
      .default(ITEM_PAGE_LIMIT_DEFAULT)
      .describe(
        `Pages to list. Default ${ITEM_PAGE_LIMIT_DEFAULT}. Per-call cap: ${ITEM_PAGE_LIMIT_MAX} pages. Larger requests are capped by default or rejected in strict mode.`,
      ),
    include_files: z
      .boolean()
      .default(false)
      .describe(
        "Also list the download URLs of each listed page's files — every JPEG size, the JP2 and TIFF masters, OCR XML, and text files. Default false.",
      ),
  }),
  output: z.object({
    item_id: z
      .string()
      .describe(
        'LOC item ID: the input item_id, or the id read from the loc.gov item link or LCCN permalink passed as item_id.',
      ),
    title: z.string().describe('Item title.'),
    date: z
      .string()
      .optional()
      .describe(
        'Publication or creation date as LOC catalogs it, including free text ("1936 Apr.", "1909-1911."), a year ("1894"), year and month ("1863-11"), full date ("1912-04-16"), or range ("1860/1942", "1913-06-19/1913-06"). Absent when LOC records only a coded value ("uuuu", "||||") or none.',
      ),
    imprint: z
      .string()
      .optional()
      .describe(
        'Imprint as LOC catalogs it: place, publisher, and date of publication (e.g., "New York : Werner School Book Company, c1900."), or a date alone on many photos and manuscripts ("1936 Apr."). Absent when LOC records none.',
      ),
    contributors: z
      .array(z.string())
      .describe(
        'Contributors, creators, or photographers as LOC catalogs them, often with dates and a role (e.g., "Rothstein, Arthur, 1915-1985, photographer", "Washington, George, 1732-1799 (Author)"). One person can appear once per role. These match nothing as the libofcongress_search_items contributor filter; use contributor_terms. Empty when LOC lists none.',
      ),
    contributor_terms: z
      .array(z.string())
      .describe(
        'The same contributors in the form the libofcongress_search_items contributor filter accepts: names without dates or roles (e.g., "rothstein, arthur"), in LOC order. On a newspaper issue, the institution that digitized it, not an author. Empty when LOC lists none.',
      ),
    subject_headings: z
      .array(z.string())
      .describe(
        'Library of Congress Subject Headings (LCSH) assigned to this item, as cataloged (e.g., "United States--History--Civil War, 1861-1865"). Empty when the record carries none.',
      ),
    subject_terms: z
      .array(z.string())
      .describe(
        'Subject terms LOC indexes this item under: lowercase heading components without dates (e.g., "civil war", "united states"). Each is a value the libofcongress_search_items subject filter accepts.',
      ),
    notes: z.array(z.string()).describe('Descriptive notes and annotations from catalogers.'),
    summary: z
      .string()
      .optional()
      .describe("Cataloger's abstract of the item's subject and historical context."),
    rights_information: z
      .string()
      .optional()
      .describe('Rights and reproduction statement for this item.'),
    physical_description: z
      .string()
      .optional()
      .describe(
        'Physical or technical description of the original item. Multiple entries are joined with " | " in LOC order.',
      ),
    call_number: z
      .string()
      .optional()
      .describe(
        'LOC call number for requesting the physical original. Multiple entries are joined with " | " in LOC order.',
      ),
    languages: z.array(z.string()).describe('Languages of the item (e.g., "english").'),
    locations: z
      .array(z.string())
      .describe('Places the item depicts or originates from (e.g., "united states").'),
    former_ids: z
      .array(z.string())
      .describe('Superseded catalog identifiers or URLs this item was previously known by.'),
    reproduction_numbers: z
      .array(z.string())
      .describe(
        'LOC reproduction numbers for ordering or citing digital surrogates or negatives, one entry per line. Empty when LOC lists none.',
      ),
    collections: z
      .array(
        z
          .object({
            slug: z
              .string()
              .describe(
                'Collection URL slug — pass unchanged to libofcongress_search_items.collection_slug to search within this collection.',
              ),
            title: z.string().describe('Collection title as listed on the item.'),
          })
          .describe('One curated LOC collection this item belongs to.'),
      )
      .describe(
        'Curated LOC collections linking to /collections/<slug>/ on this item, deduplicated by slug in LOC order. Non-collection groupings such as divisions and catalog entries are omitted. Empty when none are listed.',
      ),
    original_formats: z
      .array(z.string())
      .describe('Material types of the original (e.g., "photo, print, drawing").'),
    online_formats: z
      .array(z.string())
      .describe('Formats the digitized surrogate is available in (e.g., "image").'),
    access_restricted: z
      .boolean()
      .optional()
      .describe('True when LOC restricts access to the original. Absent when upstream omits it.'),
    resources: z
      .array(
        z
          .object({
            url: z
              .string()
              .optional()
              .describe(
                'LOC resource URL; its pages are this URL plus ?sp=N. Absent on a recording side or film reel LOC lists with only its audio or video file, which has no pages.',
              ),
            caption: z
              .string()
              .optional()
              .describe(
                'Label distinguishing this resource from others on the item (e.g., "digital file from original neg.", "1 transcript"). Absent when LOC omits it or sends a blank value.',
              ),
            page_count: z
              .number()
              .describe('Pages (file groups) in this resource; 0 for a resource without a url.'),
            image: z
              .string()
              .optional()
              .describe('Representative image URL. Absent when LOC gives none.'),
            pdf: z
              .string()
              .optional()
              .describe('PDF of the whole resource. Absent when LOC gives none.'),
            audio: z
              .string()
              .optional()
              .describe('Audio stream (MP3) of a sound recording. Absent when LOC gives none.'),
            video: z
              .string()
              .optional()
              .describe(
                'Video file (MP4) of a film or video recording. Absent when LOC gives none.',
              ),
            download_restricted: z
              .boolean()
              .optional()
              .describe(
                "True when LOC restricts downloading this resource's audio or video file, false when it does not. Absent when LOC does not say.",
              ),
            has_transcription: z
              .literal(true)
              .optional()
              .describe(
                "True when this resource's document has a transcription: libofcongress_get_newspaper_page returns it whole for any of this resource's pages (or its resource url when it has no listed pages), even though those pages list has_text false. Absent otherwise.",
              ),
          })
          .describe('One digital resource of the item, such as a photo, a volume, or a recording.'),
      )
      .describe(
        "The item's digital resources, in LOC order. Empty when no digital surrogate exists.",
      ),
    pages: z
      .array(
        z
          .object({
            page_url: z
              .string()
              .describe(
                "LOC page URL. Pass to libofcongress_get_newspaper_page to read its text when has_text is true, or its document's transcription when its resource has has_transcription.",
              ),
            has_text: z
              .boolean()
              .describe(
                "True when LOC lists an OCR or transcribed text file for this page. A blank page can have one: LOC's blank-page placeholder, which libofcongress_get_newspaper_page returns as empty text.",
              ),
            files: z
              .array(z.string().describe('Download URL; its extension names the format.'))
              .optional()
              .describe(
                "Download URLs of the page's files: JPEG sizes, JP2 and TIFF masters, OCR XML, text. Present only when include_files is true.",
              ),
          })
          .describe('One page of the item.'),
      )
      .describe(
        "The window of the item's pages starting at page_offset, across every resource in order. Empty when the item has no pages or page_offset is past the last page.",
      ),
    page_total: z.number().describe("Pages across all of the item's resources."),
    next_page_offset: z
      .number()
      .optional()
      .describe(
        'page_offset for the next window of pages. Absent when this window reaches the last page.',
      ),
    match_count: z
      .number()
      .optional()
      .describe(
        'Occurrences on all scanned pages, including those beyond this window. Absent when no pages were searched.',
      ),
    match_page_total: z
      .number()
      .optional()
      .describe('Matching pages among scanned pages. Absent when no pages were searched.'),
    text_matches: z
      .array(
        z
          .object({
            page_url: z.string().describe('LOC page URL, as in pages.'),
            sequence: z.number().describe('One-based page sequence within this resource.'),
            match_count: z
              .number()
              .describe('Occurrences on this page, including any outside the returned passages.'),
            passages: z
              .array(z.string())
              .describe(
                'Up to 10 passages in page order with about 300 characters on either side. Overlapping windows merge up to 1,200 characters. Rarer terms take priority when space runs out.',
              ),
          })
          .describe('One matching page.'),
      )
      .optional()
      .describe(
        `Up to ${MATCH_PAGE_LIMIT} matching pages in resource and sequence order, independent of page_offset and page_limit. Empty when no scanned matches remain at match_offset. Absent when no pages were searched. Check notice for incomplete coverage and retry advice.`,
      ),
    next_match_offset: z
      .number()
      .optional()
      .describe(
        'Pass as match_offset when more scanned matches follow. A retry can uncover more pages even when absent. Recovering an earlier volume can shift offsets.',
      ),
    related_items: z
      .array(z.string())
      .describe(
        'IDs or URLs of related LOC records for follow-up retrieval; a title stands in for a related record LOC gives neither for.',
      ),
    url: z.string().describe('Canonical LOC item URL.'),
  }),

  enrichment: {
    totalCount: z
      .number()
      .describe('Pages across all resources — mirrors output.page_total for agent reasoning.'),
    effectivePageLimit: z
      .number()
      .optional()
      .describe(
        `The page_limit actually served when page_limit exceeded the per-call cap of ${ITEM_PAGE_LIMIT_MAX}. Absent when page_limit was within the cap.`,
      ),
    notice: z
      .string()
      .optional()
      .describe(
        'Explains a capped page_limit, an offset past the end, missing search coverage, no matches or omitted passages.',
      ),
  },

  enrichmentTrailer: { notice: { render: renderNotice } },

  errors: [
    limitExceeded,
    {
      reason: 'invalid_match',
      code: JsonRpcErrorCode.ValidationError,
      retryable: false,
      when: 'A nonblank match contains no search terms.',
      recovery: 'Supply words or a nonempty double-quoted phrase, or omit match.',
    },
    {
      reason: 'invalid_item_id',
      code: JsonRpcErrorCode.ValidationError,
      retryable: false,
      when: 'item_id is not a LOC item ID, a loc.gov /item/ link, or an lccn.loc.gov permalink to an LCCN: a URL on another loc.gov or lccn.loc.gov path (such as a /resource/ page URL) or another host, an LCCN that does not normalize to up to three lowercase letters and 8 or 10 digits, or text with characters or segments no LOC ID has.',
      recovery:
        'Pass the id from a libofcongress_search_items result, a loc.gov item link (`https://www.loc.gov/item/<id>/`), or an LCCN permalink (`https://lccn.loc.gov/<lccn>`; blanks and a hyphen in the LCCN are normalized). An LCCN that still fails is malformed: find the item with libofcongress_search_items. To read a /resource/ page URL, pass it to libofcongress_get_newspaper_page instead.',
    },
    {
      reason: 'item_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'No item exists for the given ID.',
      recovery:
        'Verify the ID from libofcongress_search_items results. IDs are not guessable — use libofcongress_search_items to find a valid ID.',
    },
    {
      reason: 'rate_limit_exceeded',
      code: JsonRpcErrorCode.RateLimited,
      retryable: false,
      when: 'LOC API rate limit exceeded; requests are blocked for approximately 1 hour.',
      recovery:
        'Wait approximately 1 hour before retrying. Reduce request frequency to stay under 20 req/min.',
    },
    {
      reason: 'server_busy',
      code: JsonRpcErrorCode.RateLimited,
      retryable: true,
      when: "More Library of Congress requests are queued on this server than can start within this call's time budget.",
      recovery:
        'Wait the number of seconds given in retryAfter, then retry. Send calls to this server one at a time rather than in parallel.',
    },
    {
      reason: 'request_timed_out',
      code: JsonRpcErrorCode.Timeout,
      retryable: true,
      when: 'The Library of Congress did not respond within the 50-second request budget.',
      recovery:
        'Retry this call once, unchanged; a repeat of a slow request can return faster. If it times out again, retry in a few minutes.',
    },
    {
      reason: 'upstream_unavailable',
      code: JsonRpcErrorCode.ServiceUnavailable,
      thrownBy: 'service',
      when: 'The Library of Congress could not be reached, or answered with an error status, a bot challenge or other HTML page, or an unreadable response instead of its JSON.',
      recovery: 'Retry in a few minutes; the Library of Congress is temporarily unavailable.',
    },
  ],

  async handler(input, ctx) {
    ctx.log.info(TOOL_NAME, { item_id: input.item_id });
    const itemId = normalizeItemId(input.item_id);
    if (itemId === undefined) {
      throw ctx.fail(
        'invalid_item_id',
        'item_id must be a LOC item ID, a loc.gov item link (`https://www.loc.gov/item/<id>/`), or an LCCN permalink (`https://lccn.loc.gov/<lccn>`).',
        { field: 'item_id', received: input.item_id },
      );
    }
    const pageLimit = pageLimitFor(ctx, TOOL_NAME, input.page_limit, ITEM_PAGE_LIMIT_MAX);
    const match = input.match?.trim();
    if (match && matchTerms(match).length === 0) {
      throw ctx.fail('invalid_match', 'match contains no search terms.');
    }
    const svc = getLocApiService();
    let result: Awaited<ReturnType<typeof svc.getItem>>;
    try {
      result = await svc.getItem(itemId, ctx, {
        pageOffset: input.page_offset,
        pageLimit,
        includeFiles: input.include_files,
        ...(match && { match, matchOffset: input.match_offset }),
      });
    } catch (err) {
      if (err instanceof McpError && err.code === JsonRpcErrorCode.NotFound) {
        throw ctx.fail('item_not_found', `No LOC item has the ID "${itemId}".`, { itemId });
      }
      // A shed is this server's own queue, not LOC's block — checked first, since it is also
      // RateLimited. Its data carries the seconds until a slot opens, in the hint and retryAfter.
      if (err instanceof McpError && err.data?.reason === 'pacer_shed') {
        throw ctx.fail('server_busy', err.message, { ...err.data });
      }
      if (err instanceof McpError && err.code === JsonRpcErrorCode.RateLimited) {
        // The service's data carries the time left on the block; it overrides the contract's
        // static "about an hour" hint, which the framework fills only when no hint is set.
        throw ctx.fail('rate_limit_exceeded', err.message, { ...err.data });
      }
      if (err instanceof McpError && err.code === JsonRpcErrorCode.Timeout) {
        throw ctx.fail('request_timed_out', err.message);
      }
      throw err;
    }

    // The page list is a window over page_total; mirror the total so a capped list is disclosed.
    ctx.enrich.total(result.page_total);
    const addNotice = noticeWriter(ctx);
    if (pageLimit < input.page_limit) {
      ctx.enrich({ effectivePageLimit: pageLimit });
      addNotice(
        `Requested page_limit ${input.page_limit} exceeds the per-call cap of ${ITEM_PAGE_LIMIT_MAX}; this response lists up to ${ITEM_PAGE_LIMIT_MAX} pages.` +
          (result.next_page_offset === undefined
            ? ''
            : ` Request page_offset ${result.next_page_offset} for the next pages.`),
      );
    }
    if (result.pages.length === 0 && input.page_offset > 0) {
      addNotice(
        `page_offset ${input.page_offset} is past the last page: this item has ${result.page_total} page(s). ` +
          (result.page_total > 0
            ? `Use a page_offset from 0 to ${result.page_total - 1}.`
            : 'It has no pages to list.'),
      );
    }
    const { matchNotices, ...record } = result;
    if (matchNotices) addNotice(matchNotices.join(' '));
    return record;
  },

  format: (result) => {
    // Catalog text goes through inlineText; IDs and URLs render as sent.
    const list = (values: string[], separator: string) => values.map(inlineText).join(separator);
    const lines: string[] = [];
    lines.push(`# ${inlineText(result.title)}`);
    lines.push(`**ID:** ${result.item_id}`);
    if (result.date) lines.push(`**Date:** ${inlineText(result.date)}`);
    if (result.imprint) lines.push(`**Imprint:** ${inlineText(result.imprint)}`);
    // A contributor can hold a comma or "; " ("louisiana state university; baton rouge, la") and
    // never "|", LOC's separator between filters, so entries join with " | " and each stays whole.
    if (result.contributors.length > 0)
      lines.push(`**Contributors:** ${list(result.contributors, ' | ')}`);
    if (result.contributor_terms.length > 0)
      lines.push(`**Contributor terms:** ${list(result.contributor_terms, ' | ')}`);
    // Headings and terms carry commas ("World War, 1939-1945"), so their entries join with "; ".
    if (result.subject_headings.length > 0)
      lines.push(`**Subject headings:** ${list(result.subject_headings, '; ')}`);
    if (result.subject_terms.length > 0)
      lines.push(`**Subject terms:** ${list(result.subject_terms, '; ')}`);
    if (result.languages.length > 0) lines.push(`**Languages:** ${list(result.languages, ', ')}`);
    if (result.locations.length > 0) lines.push(`**Locations:** ${list(result.locations, ', ')}`);
    if (result.summary) lines.push(`**Summary:** ${inlineText(result.summary)}`);
    if (result.physical_description)
      lines.push(`**Physical description:** ${inlineText(result.physical_description)}`);
    if (result.original_formats.length > 0)
      lines.push(`**Original format:** ${list(result.original_formats, ', ')}`);
    if (result.online_formats.length > 0)
      lines.push(`**Online format:** ${list(result.online_formats, ', ')}`);
    if (result.call_number) lines.push(`**Call number:** ${inlineText(result.call_number)}`);
    if (result.access_restricted !== undefined)
      lines.push(`**Access restricted:** ${result.access_restricted ? 'yes' : 'no'}`);
    if (result.rights_information)
      lines.push(`**Rights:** ${inlineText(result.rights_information)}`);
    if (result.former_ids.length > 0) lines.push(`**Former IDs:** ${result.former_ids.join(', ')}`);
    if (result.reproduction_numbers.length > 0) {
      lines.push('**Reproduction numbers:**');
      for (const num of result.reproduction_numbers) lines.push(`- ${inlineText(num)}`);
    }
    if (result.collections.length > 0) {
      lines.push('**Collections:**');
      for (const col of result.collections) lines.push(`- ${inlineText(col.title)} (${col.slug})`);
    }
    if (result.notes.length > 0) {
      lines.push('**Notes:**');
      for (const note of result.notes) lines.push(`- ${lineText(note)}`);
    }
    // Every list renders in full: a content[]-only client (Claude Desktop) sees nothing but
    // content[], so any entry omitted here is unreachable for it while structuredContent clients
    // get the whole array. The page list is bounded by the window, not here.
    if (result.resources.length > 0) {
      lines.push(`**Resources (${result.resources.length}):**`);
      for (const r of result.resources) {
        const parts = [`${r.page_count} page(s)`];
        if (r.caption) parts.push(`caption: ${inlineText(r.caption)}`);
        if (r.image) parts.push(`image: ${r.image}`);
        if (r.pdf) parts.push(`pdf: ${r.pdf}`);
        if (r.audio) parts.push(`audio: ${r.audio}`);
        if (r.video) parts.push(`video: ${r.video}`);
        if (r.download_restricted !== undefined)
          parts.push(`download restricted: ${r.download_restricted ? 'yes' : 'no'}`);
        if (r.has_transcription) parts.push('has transcription');
        // A recording side or film reel without a url is known by the media file in its parts.
        lines.push(r.url ? `- ${r.url} — ${parts.join('; ')}` : `- ${parts.join('; ')}`);
      }
    }
    if (result.pages.length > 0) {
      // A non-empty window ends at next_page_offset, or at the last page when none follows.
      const end = result.next_page_offset ?? result.page_total;
      const first = end - result.pages.length + 1;
      const next =
        result.next_page_offset === undefined
          ? ''
          : ` — next_page_offset: ${result.next_page_offset}`;
      lines.push(`**Pages ${first}–${end} of ${result.page_total}${next}:**`);
      for (const page of result.pages) {
        lines.push(`- ${page.page_url}${page.has_text ? ' (has text)' : ''}`);
        for (const file of page.files ?? []) lines.push(`  - ${file}`);
      }
    } else {
      lines.push(`**Pages:** none listed of ${result.page_total}`);
    }
    if (result.text_matches) {
      const next =
        result.next_match_offset === undefined
          ? ''
          : ` — next_match_offset: ${result.next_match_offset}`;
      lines.push(
        `**Text matches:** ${result.match_count} occurrence${result.match_count === 1 ? '' : 's'} on ${result.match_page_total} page${result.match_page_total === 1 ? '' : 's'}${next}`,
      );
      for (const page of result.text_matches) {
        lines.push(
          `**Sequence ${page.sequence}** — ${page.page_url} — ${page.match_count} occurrence${page.match_count === 1 ? '' : 's'}`,
        );
        for (const passage of page.passages) lines.push(fencedText(passage));
      }
    }
    // A related record can be known by title alone, so the list is catalog text.
    if (result.related_items.length > 0) {
      lines.push(`**Related items:** ${list(result.related_items, ', ')}`);
    }
    lines.push(`**URL:** ${result.url}`);
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
