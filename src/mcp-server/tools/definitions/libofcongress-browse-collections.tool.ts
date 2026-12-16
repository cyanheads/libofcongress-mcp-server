/**
 * @fileoverview libofcongress_browse_collections tool — list and browse LOC curated digital collections.
 * @module mcp-server/tools/definitions/libofcongress-browse-collections.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode, McpError } from '@cyanheads/mcp-ts-core/errors';
import {
  noticeWriter,
  pageSizeClampNotice,
  partialResultsNotice,
  renderNotice,
} from '@/mcp-server/tools/notices.js';
import { inlineText, lineText } from '@/mcp-server/tools/render-text.js';
import { COLLECTION_PAGE_LIMIT_MAX, getLocApiService } from '@/services/loc-api/loc-api-service.js';
import { foldDoubleQuotes } from '@/services/loc-api/loc-text.js';
import { limitExceeded, pageLimitFor } from '@/services/page-limit.js';

const TOOL_NAME = 'libofcongress_browse_collections';

export const locBrowseCollections = tool(TOOL_NAME, {
  title: 'Browse LOC Collections',
  description:
    'List and browse Library of Congress curated digital collections. Returns collection names, descriptions, item counts, slugs, and URLs. Optionally filter by keyword. Collections are curated subsets of the digital holdings with specific focuses (e.g., "Civil War Glass Negatives", "Baseball Cards", "WPA Posters"). Pass a returned slug to libofcongress_search_items.collection_slug to search within it; use query "*" to browse matching records, optionally with format, date and sort filters. Use the returned URL to navigate directly to a collection on loc.gov.',
  annotations: { readOnlyHint: true, openWorldHint: true },
  inputAliases: { q: 'query', keyword: 'query', keywords: 'query' },
  input: z.object({
    query: z
      .string()
      .optional()
      .describe(
        'Optional keyword to filter collections by name or description. Typographic double quotes (e.g., curly quotes, guillemets) are folded to ASCII `"` for phrase searches; apostrophes and dashes stay as given. Omit to list all collections.',
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .default(25)
      .describe(
        `Collections per page. Default 25. Per-call cap: ${COLLECTION_PAGE_LIMIT_MAX} collections. Page numbers follow the served page size. Larger requests are capped by default or rejected in strict mode.`,
      ),
    page: z
      .number()
      .int()
      .min(1)
      .default(1)
      .describe('1-indexed page number for paginating results.'),
  }),
  output: z.object({
    collections: z
      .array(
        z
          .object({
            slug: z
              .string()
              .describe(
                'Collection URL slug — pass unchanged to libofcongress_search_items.collection_slug to search within this collection.',
              ),
            title: z.string().describe('Collection name.'),
            description: z
              .string()
              .optional()
              .describe("Description of the collection's scope and contents."),
            item_count: z
              .number()
              .optional()
              .describe(
                'Approximate number of items in this collection. Omitted when unavailable.',
              ),
            url: z.string().describe('Collection URL on loc.gov.'),
          })
          .describe('A single LOC curated digital collection.'),
      )
      .describe(
        'LOC curated collections matching the keyword filter, or all collections when no keyword is specified.',
      ),
    total: z.number().describe('Total number of matching collections across all pages.'),
    page: z.number().describe('Current 1-indexed page number.'),
    pages: z.number().describe('Total number of pages available.'),
    has_next: z.boolean().describe('True when more pages are available after this one.'),
    partial: z
      .literal(true)
      .optional()
      .describe(
        'Present and true only when LOC returned a partial response because some search shards timed out. Absent when complete.',
      ),
  }),

  // Agent-facing success-path context — result count and empty-result guidance. Reaches
  // both structuredContent and content[] automatically; kept out of the domain output.
  // No effectiveQuery: query is optional (browse-all default) so the echo is N/A when absent.
  // Keys are disjoint from output (total vs totalCount).
  enrichment: {
    totalCount: z
      .number()
      .describe('Total matching collections — mirrors output.total for agent reasoning.'),
    effectiveLimit: z
      .number()
      .optional()
      .describe(
        `The page size actually served when limit exceeded the per-call cap of ${COLLECTION_PAGE_LIMIT_MAX}. Absent when limit was within the cap.`,
      ),
    notice: z
      .string()
      .optional()
      .describe(
        'Recovery hint when results are empty or a page is out of range — suggests broadening the keyword or removing filters — plus disclosure of a capped limit or of a partial response (total and pages as lower bounds, possible missing rows, and has_next: false not proving the end). Absent on ordinary complete result pages.',
      ),
  },

  enrichmentTrailer: { notice: { render: renderNotice } },

  errors: [
    limitExceeded,
    {
      reason: 'query_too_long',
      code: JsonRpcErrorCode.ValidationError,
      retryable: false,
      thrownBy: 'service',
      when: 'The Library of Congress refused the search as too long (HTTP 414), which an over-long query causes.',
      recovery:
        'Shorten the query to a few distinctive keywords, then search again. Resending the same query fails the same way.',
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
        'Retry this call once, unchanged; a repeat of a slow request can return faster. If it times out again, retry with a more specific query keyword, or retry in a few minutes.',
    },
    {
      reason: 'incomplete_results',
      code: JsonRpcErrorCode.ServiceUnavailable,
      retryable: true,
      thrownBy: 'service',
      when: 'The Library of Congress returned a partial response with no rows because some search shards timed out.',
      recovery:
        'Retry the same call once. If it still fails, add or narrow the query or lower limit. If that also fails, wait a few minutes before retrying.',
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
    const trimmedQuery = input.query?.trim();
    const query = trimmedQuery ? foldDoubleQuotes(trimmedQuery) : undefined;
    ctx.log.info(TOOL_NAME, { query, page: input.page });
    const effectiveLimit = pageLimitFor(ctx, TOOL_NAME, input.limit, COLLECTION_PAGE_LIMIT_MAX);
    const svc = getLocApiService();
    let result: Awaited<ReturnType<typeof svc.browseCollections>>;
    try {
      result = await svc.browseCollections(
        {
          ...(query && { query }),
          limit: effectiveLimit,
          page: input.page,
        },
        ctx,
      );
    } catch (err) {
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

    const { total, page, pages, hasNext } = result.pagination;
    const addNotice = noticeWriter(ctx);

    // Mirror the upstream total for agent reasoning. The empty-result branches below return
    // total: 0 and re-enrich with 0 so totalCount never contradicts the returned total — LOC
    // reports a nonzero pagination.total even for no-match keywords. Last write wins.
    ctx.enrich.total(total);
    if (effectiveLimit < input.limit) {
      ctx.enrich({ effectiveLimit });
      addNotice(
        pageSizeClampNotice(input.limit, effectiveLimit, page, result.items.length > 0 && hasNext),
      );
    }

    if (result.items.length === 0) {
      // pages === 0 is the service's sentinel for a page LOC would not serve (a 404, or a 400
      // past the retrieval ceiling); page > 1 separates it from a genuine empty result.
      if (page > 1 && pages === 0) {
        addNotice(
          `Page ${page} is out of range for the collection list${query ? ` matching "${query}"` : ''}. Re-run with page 1 to see the total collection count and page count, then request a page within that range.`,
        );
        ctx.enrich.total(0);
        return { collections: [], total: 0, page, pages: 0, has_next: false };
      }
      addNotice(
        query
          ? `No collections matched "${query}". Try a broader keyword or call without a query to list all LOC digital collections.`
          : 'No collections found. The LOC collections endpoint may be temporarily unavailable.',
      );
      ctx.enrich.total(0);
      return { collections: [], total: 0, page, pages: 0, has_next: false };
    }

    // Non-empty results are always returned: LOC's total can under-report the retrievable depth,
    // so a page beyond the computed count can still carry real collections — discarding them (as
    // an earlier "contradictory pagination" guard did) dropped valid data. The collections corpus
    // is far below LOC's ~100k retrieval ceiling, so no ceiling disclosure applies here. See #33.
    if (result.partial) addNotice(partialResultsNotice());

    return {
      collections: result.items,
      total,
      page,
      pages,
      has_next: hasNext,
      ...(result.partial && { partial: true as const }),
    };
  },

  format: (result) => {
    const lines: string[] = [];
    lines.push(
      `**Total:** ${result.total} | **Page:** ${result.page} of ${result.pages} | **has_next:** ${result.has_next}${result.partial ? ' | **Partial:** true' : ''}`,
    );
    // Catalog text goes through inlineText; the slug and URL render as sent.
    for (const col of result.collections) {
      lines.push(`\n## ${inlineText(col.title)}`);
      lines.push(`**Slug:** ${col.slug}`);
      if (col.item_count !== undefined) lines.push(`**Items:** ${col.item_count}`);
      if (col.description) lines.push(lineText(col.description));
      lines.push(`**URL:** ${col.url}`);
    }
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
