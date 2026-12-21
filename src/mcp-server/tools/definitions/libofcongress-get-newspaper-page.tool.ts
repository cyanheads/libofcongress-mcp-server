/**
 * @fileoverview libofcongress_get_newspaper_page tool — retrieve the full text of one LOC page:
 * a newspaper page, book page, manuscript page, or oral-history transcript.
 * @module mcp-server/tools/definitions/libofcongress-get-newspaper-page.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode, McpError } from '@cyanheads/mcp-ts-core/errors';
import { noticeWriter, renderNotice } from '@/mcp-server/tools/notices.js';
import { fencedText, inlineText } from '@/mcp-server/tools/render-text.js';
import { getLocApiService } from '@/services/loc-api/loc-api-service.js';
import { normalizePageUrl } from '@/services/loc-api/loc-urls.js';
import { MAX_PASSAGES, matchPageText, matchTerms } from '@/services/loc-api/page-text-match.js';

/**
 * Notice wording by what the text covers. A document transcription is one file for every page, read
 * by people rather than OCR, so its notices name the document and its file instead of the page and
 * the OCR text service.
 */
const NOTICES = {
  page: {
    unavailable:
      'OCR is digitized for this page, but the full text was not returned this call. Retry libofcongress_get_newspaper_page; a persistent empty result means the OCR text service is temporarily unavailable.',
    unparseable:
      "LOC lists text for this page, but its text service answered with a body that could not be read as text (unparseable). Retrying will not change it; read the page's image at page_url instead.",
    empty: "LOC's text for this page is empty; the page may be blank.",
    noMatch:
      'Nothing on this page matched the match terms. OCR misreads and words split across a line break can hide an occurrence, and libofcongress_search_newspapers matches more loosely than this literal scan; try another spelling or fewer words, or omit match to read the whole page.',
  },
  document: {
    unavailable:
      "LOC holds a transcription of this page's document, but it was not returned this call. Retry libofcongress_get_newspaper_page; a persistent empty result means LOC's file service is temporarily unavailable.",
    unparseable:
      "LOC lists a transcription of this page's document, but the file it served could not be read as one (unparseable). Retrying will not change it; read the page's image at page_url instead.",
    empty: "LOC's transcription of this page's document is empty.",
    noMatch:
      "Nothing in this document's transcription matched the match terms. This is a literal scan, and a word split across a line break can hide an occurrence; try another spelling or fewer words, or omit match to read the whole transcription.",
  },
} as const;

/** Count code points and locate both UTF-16 boundaries without materializing an array of the text. */
function sliceText(text: string, offset: number, limit: number | undefined) {
  let start = text.length;
  let end = text.length;
  let nextOffset: number | undefined;
  let total = 0;
  let units = 0;
  for (const point of text) {
    if (total === offset) start = units;
    if (total - offset === limit) {
      end = units;
      nextOffset = total;
    }
    units += point.length;
    total++;
  }
  return {
    ocr_text: text.slice(start, end),
    text_total: total,
    ...(nextOffset !== undefined && { next_offset: nextOffset }),
  };
}

/** Read LOC page text, a contiguous slice, or passages around literal matches. */
export const locGetNewspaperPage = tool('libofcongress_get_newspaper_page', {
  title: 'Get Newspaper Page',
  description:
    'Read one LOC newspaper page, a book or manuscript page, or an oral-history transcript. Get the full text by default, read in parts with text_offset and text_limit, or find passages with match. Newspaper pages include the title, issue date, place of publication, indexed states, and edition. Every page includes its sequence, page count, item_title, item_id and catalog LCCN when available. Pass item_id to libofcongress_get_item to list every page of the item. Pass the url field from a libofcongress_search_newspapers result, or a pages[].page_url from libofcongress_get_item (has_text true, or any page — or the resource url when unpaged — of a resource with has_transcription true), or a Chronicling America page link (…/ed-N/seq-M/) — do not construct this URL manually. A dense newspaper page runs to 50,000 characters, and the transcription of a long pamphlet or oral history past 120,000–200,000: to find the article a search hit on, or one passage of a long document, pass a search term as match and read the passages around it. Omit match when browsing with query "*". The text is OCR, or for some manuscripts a volunteer transcription; for manuscripts, printed pamphlets, and oral-history transcripts LOC stored as one document (the Lincoln papers, Civil Rights History Project, and Veterans History Project among them), it is that transcription of the whole document, the same on every page of it (text_scope "document", credited in text_attribution when LOC names a transcriber); a manuscript\'s comes without the editors\' notes or the wording the writer canceled. OCR quality varies by digitization batch and era, and 19th-century and degraded materials may contain fragmented text, garbled words, and line-break artifacts that are surfaced as-is. When a page exists but has no digitized text, ocr_available is false and ocr_text is empty — this is a data property, not an error.',
  annotations: { readOnlyHint: true, openWorldHint: true },
  inputAliases: { url: 'page_url' },
  input: z.object({
    page_url: z
      .string()
      .describe(
        'A LOC page URL: the url field from a libofcongress_search_newspapers result (e.g., "https://www.loc.gov/resource/sn83045462/1905-03-15/ed-1/?sp=1"), or a pages[].page_url from libofcongress_get_item for a newspaper, book, or manuscript page, or an oral-history transcript (pass a transcription resource\'s url when it has no listed pages; e.g., "https://www.loc.gov/resource/mal.4356500/?sp=1"). Also accepted: the same /resource/ URL over http or without "www.", a newspaper page path ending /ed-N/seq-M/, and a Chronicling America page link (`chroniclingamerica.loc.gov/lccn/<lccn>/<date>/ed-N/seq-M/`); each is read as its https://www.loc.gov/resource/…/?sp=M page. Every sp and seq-M must name the same positive page number. A bare resource opens on page 1 when LOC reports a positive page count.',
      ),
    text_offset: z
      .int()
      .nonnegative()
      .optional()
      .describe(
        'Zero-based start in Unicode code points of the page text or document transcription. Defaults to 0. Pass next_offset to continue. Omit match.',
      ),
    text_limit: z
      .int()
      .positive()
      .optional()
      .describe(
        'Maximum Unicode code points to read from text_offset. Omit to read to the end. Omit match when reading in parts.',
      ),
    match: z
      .string()
      .max(200)
      .optional()
      .describe(
        'Find passages around any word or double-quoted phrase (e.g., "the titanic" iceberg); ASCII and typographic double quotes both delimit phrases. For newspapers, pass search terms from libofcongress_search_newspapers. Omit match when browsing with query "*" because match treats "*" as a literal asterisk. The q= in a result URL is ignored. Terms match literal substrings case-insensitively, folding typographic quotes, apostrophes, and dashes to ASCII, NFC-normalizing match, and treating whitespace runs as one space; returned passages keep the original text. OCR misreads are not repaired. With match, ocr_text is empty and match_count counts every occurrence. Use match_offset and match_limit to page through passages. Omit match to read the whole text or a slice. Up to 200 characters. Blank is ignored. A nonblank match must contain a word or a nonempty phrase.',
      ),
    match_offset: z
      .int()
      .nonnegative()
      .default(0)
      .describe(
        'Passages to skip, starting at 0. Pass next_match_offset with the same page_url and match to continue. Ignored without match.',
      ),
    match_limit: z
      .int()
      .positive()
      .default(MAX_PASSAGES)
      .describe(
        `Maximum passages to return. Defaults to ${MAX_PASSAGES}. Each continuation refetches the text, so a larger limit saves requests. Ignored without match.`,
      ),
  }),
  output: z.object({
    page_url: z
      .string()
      .describe(
        'The LOC resource URL for this page, with ?sp=N only when the link specified a page.',
      ),
    item_id: z
      .string()
      .optional()
      .describe(
        'ID of the item this page belongs to: the newspaper issue (e.g., "sn83030214/1912-04-16/ed-1"), book, or manuscript volume (e.g., "mm77093930"). Pass it to libofcongress_get_item to list every page of the item, each with its page_url and has_text — for an article continued on a later page, or the next page of a book. Absent when LOC names no item.',
      ),
    item_title: z
      .string()
      .optional()
      .describe(
        'Title of the item this page belongs to, on every page type: the book or manuscript title, or for a newspaper page the issue title with place and date (e.g., "New-York tribune (New York [N.Y.]), April 16, 1912"). Absent when LOC gives none.',
      ),
    lccn: z
      .string()
      .optional()
      .describe(
        'First Library of Congress Control Number for the catalog record, when available. On a newspaper page, use it as lccn in libofcongress_search_newspapers. On other pages it can identify a book or manuscript.',
      ),
    newspaper_title: z
      .string()
      .optional()
      .describe('Title of the newspaper publication. Absent when LOC gives none.'),
    date: z.string().optional().describe('Issue publication date (YYYY-MM-DD).'),
    states: z
      .array(z.string())
      .optional()
      .describe(
        'Every state or province LOC indexes this newspaper title under (e.g., ["georgia", "south carolina"]), in LOC order — possibly more than the place of publication. Absent when LOC lists none.',
      ),
    place_of_publication: z
      .string()
      .optional()
      .describe(
        'Where the newspaper was published, as LOC catalogs it (e.g., "Charleston, S.C."). Absent when LOC gives none.',
      ),
    edition: z
      .string()
      .optional()
      .describe('Edition number of the issue (e.g., "1"). Absent when LOC gives none.'),
    sequence: z
      .number()
      .optional()
      .describe(
        'Page within the issue, volume, or folder. Without a selector, 1 if LOC reports a positive page count and absent otherwise.',
      ),
    segment_count: z
      .number()
      .optional()
      .describe('Number of pages in the issue, volume, or folder. Absent when LOC gives none.'),
    ocr_text: z
      .string()
      .describe(
        'Plain text, in full by default or sliced by text_offset and text_limit. The source is page OCR, or for some manuscripts a volunteer transcription — or, when text_scope is "document", the transcription of the whole document the page belongs to, paragraphs separated by a blank line. Empty string when text_offset reaches or exceeds text_total, when match is set (read matches instead), when ocr_available is false, or when the page is blank or its text could not be retrieved (see notice). May contain fragmented words, line-break artifacts, and misspellings inherent to historical OCR — do not attempt to repair.',
      ),
    text_total: z
      .int()
      .nonnegative()
      .optional()
      .describe(
        'Unicode code points in the full text when text_offset or text_limit is set. Zero for blank text. Absent for image-only pages and failed reads.',
      ),
    next_offset: z
      .int()
      .positive()
      .optional()
      .describe(
        'Pass this as text_offset on the same page with the same text_limit to continue. Present only when more text follows the slice.',
      ),
    ocr_available: z
      .boolean()
      .describe(
        'True when LOC lists OCR or transcribed text for this page, or a transcription of the document it belongs to, even if the text it returns is empty (see notice). False for image-only pages where no text has been produced.',
      ),
    text_scope: z
      .enum(['page', 'document'])
      .optional()
      .describe(
        'What ocr_text and matches cover, set whenever ocr_available is true: "page" — the text of this page alone; "document" — a transcription of the whole document this page belongs to (such as a manuscript, printed pamphlet, or oral-history transcript), the same text on every page of it because it is returned from one unsplit file, so read it once rather than page by page. Absent when the page has no text.',
      ),
    text_attribution: z
      .string()
      .optional()
      .describe(
        'Who transcribed and annotated the document transcription, as LOC credits it (e.g., "Transcribed and annotated by the Lincoln Studies Center, Knox College. Galesburg, Illinois."). Present only with text_scope "document", when LOC names one.',
      ),
    matches: z
      .array(z.string())
      .optional()
      .describe(
        'Non-overlapping passages with about 300 characters of context per side, merged up to 1,200 characters. The first selection prioritizes rare terms in page order, then remaining passages follow in page order. A match can span two passages. Empty when nothing matched, the page has no text or match_offset is past the end. Absent without match or when retrieval failed.',
      ),
    next_match_offset: z
      .int()
      .positive()
      .optional()
      .describe(
        'Pass this as match_offset with the same page_url and match. Present only when more passages follow.',
      ),
    match_count: z
      .number()
      .int()
      .optional()
      .describe(
        'Present when match is set and text retrieval did not fail: occurrences of every match term on the page, or in the whole document when text_scope is "document", including those beyond the passages returned. 0 when nothing matched or the page has no text. Absent when retrieval failed and the count is unknown; see notice.',
      ),
  }),

  // Agent-facing retrieval-state disclosure. Reaches structuredContent and content[] identically,
  // so a structured client sees the same fact format() would otherwise render only into text.
  enrichment: {
    notice: z
      .string()
      .optional()
      .describe(
        "Explains an unavailable text service or transcription file (retry), unreadable text (retrying will not help), or blank text, including LOC's [NO TEXT AVAILABLE FOR THIS PAGE] placeholder. Identifies the default page for a multi-page resource, including image-only resources. Names omitted manuscript material and its source TEI. Gives the valid text_offset range for an empty slice of nonempty text. With match and readable text, explains no matches, a past-end match_offset or how to continue when more passages follow.",
      ),
  },

  enrichmentTrailer: { notice: { render: renderNotice } },

  errors: [
    {
      reason: 'invalid_match',
      code: JsonRpcErrorCode.ValidationError,
      retryable: false,
      when: 'A nonblank match contains no search terms.',
      recovery: 'Supply words or a nonempty double-quoted phrase, or omit match.',
    },
    {
      reason: 'mixed_text_modes',
      code: JsonRpcErrorCode.InvalidParams,
      retryable: false,
      when: 'A nonblank match was combined with text_offset or text_limit.',
      recovery:
        'Omit match to read in parts, or omit text_offset and text_limit to search for passages.',
    },
    {
      reason: 'invalid_page_url',
      code: JsonRpcErrorCode.ValidationError,
      retryable: false,
      when: 'page_url is neither a loc.gov /resource/ URL nor a Chronicling America page link ending /ed-N/seq-M/, or its page selectors are invalid or disagree.',
      recovery:
        'Pass the url from a libofcongress_search_newspapers result or a pages[].page_url from libofcongress_get_item as returned: an https://www.loc.gov/resource/ URL. A Chronicling America link must name one page (`…/lccn/<lccn>/<date>/ed-N/seq-M/`); issue links, /ocr/ views, and file links are not pages. Use one positive page number throughout the link, including every sp and seq-M.',
    },
    {
      reason: 'page_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'The URL does not resolve to a LOC page resource.',
      recovery:
        'Get a fresh page URL — the url from a libofcongress_search_newspapers result, or a pages[].page_url from libofcongress_get_item — and pass it as returned. Do not modify or guess page URLs.',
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
    ctx.log.info('libofcongress_get_newspaper_page', { page_url: input.page_url });

    // Reduced to a www.loc.gov/resource/ page before any outbound request; nothing else is fetched.
    const pageUrl = normalizePageUrl(input.page_url);
    if (pageUrl === undefined) {
      throw ctx.fail(
        'invalid_page_url',
        'page_url must be one LOC page: an https://www.loc.gov/resource/ URL (http or without "www." also read), or a Chronicling America page link ending /ed-N/seq-M/.',
        { field: 'page_url', received: input.page_url },
      );
    }

    const match = input.match?.trim();
    const slice = input.text_offset !== undefined || input.text_limit !== undefined;
    if (match && slice) {
      throw ctx.fail(
        'mixed_text_modes',
        'match cannot be combined with text_offset or text_limit.',
      );
    }

    if (match && matchTerms(match).length === 0) {
      throw ctx.fail('invalid_match', 'match contains no search terms.');
    }

    const svc = getLocApiService();
    let fetched: Awaited<ReturnType<typeof svc.getNewspaperPage>>;
    try {
      fetched = await svc.getNewspaperPage(pageUrl, ctx);
    } catch (err) {
      if (err instanceof McpError && err.code === JsonRpcErrorCode.NotFound) {
        throw ctx.fail('page_not_found', `No LOC page resolves at "${pageUrl}".`, {
          pageUrl,
        });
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

    // ocr_available true with empty page text is ambiguous in structuredContent alone, so the reason
    // goes out as a notice reaching both surfaces (#31). It keys on the fetched text: under match,
    // the returned ocr_text is empty on every page.
    const { ocrMiss, omissions, ...page } = fetched;
    const addNotice = noticeWriter(ctx);
    if (page.segment_count !== undefined && page.segment_count > 1 && !pageUrl.includes('?')) {
      addNotice(
        `No page specified. Showing page 1 of ${page.segment_count}. Use ?sp=N to select another page.`,
      );
      if (page.item_id) addNotice('Pass item_id to libofcongress_get_item to list the pages.');
    }
    const notices = NOTICES[page.text_scope === 'document' ? 'document' : 'page'];
    if (page.ocr_available && !page.ocr_text) {
      addNotice(notices[ocrMiss ?? 'empty']);
    }

    if (ocrMiss) return page;
    if (omissions) {
      const material = [
        omissions.canceled && 'canceled wording',
        omissions.editorial && 'editorial notes',
      ]
        .filter(Boolean)
        .join(' and ');
      addNotice(
        `The reading text of this manuscript omits ${material}. See the source TEI at ${omissions.source}`,
      );
    }
    if (slice && page.ocr_available) {
      const offset = input.text_offset ?? 0;
      const part = sliceText(page.ocr_text, offset, input.text_limit);
      if (part.text_total > 0 && offset >= part.text_total) {
        addNotice(
          `text_offset ${offset} reaches or exceeds the text length of ${part.text_total} Unicode code points. Use a text_offset from 0 to ${part.text_total - 1}.`,
        );
      }
      return { ...page, ...part };
    }
    if (!match) return page;
    // A page without text keeps only its text-state notice above; these two need text to scan.
    const found = matchPageText(page.ocr_text, match, {
      offset: input.match_offset,
      limit: input.match_limit,
    });
    const next = input.match_offset + found.passages.length;
    if (page.ocr_text && found.matchCount === 0) {
      addNotice(notices.noMatch);
    } else if (found.passageTotal !== undefined) {
      addNotice(
        `match_offset ${input.match_offset} is past the last passage. Use a match_offset from 0 to ${found.passageTotal - 1}.`,
      );
    } else if (found.cut) {
      addNotice(
        `More passages follow. Pass next_match_offset (${next}) as match_offset with the same page_url and match. match_count counts every occurrence ${page.text_scope === 'document' ? 'in the document' : 'on the page'}.`,
      );
    }
    return {
      ...page,
      ocr_text: '',
      matches: found.passages,
      match_count: found.matchCount,
      ...(found.cut && { next_match_offset: next }),
    };
  },

  format: (result) => {
    // Catalog text goes through inlineText, the page text into a fenced block; the URL renders as sent.
    // A newspaper page is headed by its newspaper; a book or manuscript page by its item's title.
    const lines: string[] = [];
    const heading = result.newspaper_title ?? result.item_title;
    if (heading) lines.push(`# ${inlineText(heading)}`);
    lines.push(`**URL:** ${result.page_url}`);
    if (result.item_id) lines.push(`**Item ID:** ${result.item_id}`);
    if (result.lccn) lines.push(`**LCCN:** ${inlineText(result.lccn)}`);
    if (result.item_title && result.item_title !== heading)
      lines.push(`**Item title:** ${inlineText(result.item_title)}`);
    if (result.date) lines.push(`**Date:** ${inlineText(result.date)}`);
    if (result.place_of_publication)
      lines.push(`**Place of publication:** ${inlineText(result.place_of_publication)}`);
    if (result.states) lines.push(`**States:** ${result.states.map(inlineText).join(', ')}`);
    if (result.edition) lines.push(`**Edition:** ${inlineText(result.edition)}`);
    if (result.sequence !== undefined) {
      const ofTotal = result.segment_count !== undefined ? ` of ${result.segment_count}` : '';
      lines.push(`**Sequence:** ${result.sequence}${ofTotal}`);
    } else if (result.segment_count !== undefined) {
      lines.push(`**Pages in issue:** ${result.segment_count}`);
    }
    lines.push(`**OCR available:** ${result.ocr_available ? 'Yes' : 'No'}`);
    if (result.text_scope === 'document') {
      lines.push(
        '**Text scope:** document (a transcription of the whole document, the same on every page)',
      );
    } else if (result.text_scope) {
      lines.push(`**Text scope:** ${result.text_scope}`);
    }
    if (result.text_attribution)
      lines.push(`**Text attribution:** ${inlineText(result.text_attribution)}`);
    if (result.text_total !== undefined)
      lines.push(`**Text total:** ${result.text_total} code points`);
    if (result.next_offset !== undefined) lines.push(`**Next offset:** ${result.next_offset}`);
    if (result.match_count !== undefined) lines.push(`**Match count:** ${result.match_count}`);
    result.matches?.forEach((passage, i) => {
      lines.push('', `**Passage ${i + 1}**`, fencedText(passage));
    });
    if (result.next_match_offset !== undefined)
      lines.push(`**Next match offset:** ${result.next_match_offset}`);
    if (result.ocr_available && result.ocr_text) {
      lines.push('', fencedText(result.ocr_text));
    } else if (!result.ocr_available) {
      lines.push(
        '\n_No digitized OCR text available for this page (image-only digitization batch)._',
      );
    }
    // The ocr_available-but-empty (retrieval miss) case is disclosed via ctx.enrich.notice in the
    // handler — appended to content[] as the enrichment trailer and mirrored into
    // structuredContent — so it isn't rendered here; doing both would double it on content[]. #31
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
