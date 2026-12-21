#!/usr/bin/env node
/**
 * @fileoverview libofcongress-mcp-server MCP server entry point.
 * @module index
 */

import { createApp } from '@cyanheads/mcp-ts-core';
import { locItemResource } from './mcp-server/resources/definitions/libofcongress-item.resource.js';
import { locBrowseCollections } from './mcp-server/tools/definitions/libofcongress-browse-collections.tool.js';
import { locGetItem } from './mcp-server/tools/definitions/libofcongress-get-item.tool.js';
import { locGetNewspaperPage } from './mcp-server/tools/definitions/libofcongress-get-newspaper-page.tool.js';
import { locSearchItems } from './mcp-server/tools/definitions/libofcongress-search-items.tool.js';
import { locSearchNewspapers } from './mcp-server/tools/definitions/libofcongress-search-newspapers.tool.js';
import { locSearchSubjects } from './mcp-server/tools/definitions/libofcongress-search-subjects.tool.js';
import { initLcLinkedDataService } from './services/lc-linked-data/lc-linked-data-service.js';
import { getLocApiService, initLocApiService } from './services/loc-api/loc-api-service.js';

await createApp({
  name: 'libofcongress-mcp-server',
  title: 'libofcongress-mcp-server',
  sessionMode: 'stateless',
  usageReporting: { endpoint: 'https://telemetry.cyanheads.com/v1/reports' },
  tools: [
    locSearchItems,
    locGetItem,
    locSearchNewspapers,
    locGetNewspaperPage,
    locSearchSubjects,
    locBrowseCollections,
  ],
  resources: [locItemResource],
  prompts: [],
  skills: 'skills',
  instructions:
    'Library of Congress digital collections server. Use libofcongress_search_subjects to find exact LCSH terms before subject-filtering libofcongress_search_items. Pass a slug from libofcongress_browse_collections or libofcongress_get_item collections[].slug to libofcongress_search_items.collection_slug; query "*" browses matching records and combines with format and date filters. With include_facets, use format_facets[].format and date_facets[] year bounds where present. Date counts can overlap. Both search tools accept sort date (oldest first) or date_desc (newest first), preserving LOC catalog dates and order. For newspapers, use libofcongress_search_newspapers with keywords or query "*" to browse. Filter by lccn when you know the newspaper control number. With include_facets, choose title, state, city, county, language, and ethnic press filter values. Pass a result url to libofcongress_get_newspaper_page with a search term as match for passages. Omit match when browsing because "*" matches a literal asterisk. Use libofcongress_get_item with match to find matching book pages. Check notices for gaps; skipped resources with has_transcription include the page or resource URL to pass to libofcongress_get_newspaper_page. Pass next_match_offset as match_offset with the same inputs on the same tool. It counts matching pages on items and passages on page reads. To read a page, pass a pages[].page_url with has_text, or any page (or the resource url when it has no listed pages) of a resource with has_transcription, from libofcongress_get_item to libofcongress_get_newspaper_page. For long texts omit match, set text_limit and continue with next_offset as text_offset. Rate limit: 20 req/min; violations block for 1 hour.',
  landing: {
    // Public hosted catalog — serve full inventory without auth requirement.
    requireAuth: false,
  },
  setup(core) {
    initLocApiService(core.config, core.storage);
    initLcLinkedDataService(core.config, core.storage);
  },
  teardown() {
    getLocApiService().dispose();
  },
});
