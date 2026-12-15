# libofcongress-mcp-server — Design

## MCP Surface

### Tools

| Name | Description | Key Inputs | Annotations | Errors |
|:-----|:------------|:-----------|:------------|:-------|
| `libofcongress_search_items` | Search LOC digital collections by keyword with format, date, subject, location, contributor, and collection filters. Returns item summaries with titles, dates, descriptions, and LOC IDs for follow-up retrieval. | `query`, `format`, `date_start`, `date_end`, `subject`, `location`, `contributor`, `collection_slug`, `include_facets`, `sort`, `limit`, `page` | `readOnlyHint: true`, `openWorldHint: true` | `limit_exceeded` (ValidationError), `invalid_date_range` (ValidationError), `invalid_collection_slug` (ValidationError), `invalid_filter_value` (ValidationError), `query_too_long` (ValidationError), `collection_not_found` (NotFound), `rate_limit_exceeded` (RateLimited, 1hr block), `server_busy` (RateLimited, retryable), `request_timed_out` (Timeout, retryable), `upstream_unavailable` (ServiceUnavailable) |
| `libofcongress_get_item` | Retrieve full metadata for a specific LOC item by ID — imprint, contributors, subjects, summary, languages, locations, rights, call number, formats, access restrictions, digital resources, a paged list of its pages, and related items. Optionally find matching passages across book pages. | `item_id`, `page_offset`, `page_limit`, `include_files`, `match`, `match_offset` | `readOnlyHint: true`, `openWorldHint: true` | `limit_exceeded` (ValidationError), `invalid_match` (ValidationError), `invalid_item_id` (ValidationError), `item_not_found` (NotFound), `rate_limit_exceeded` (RateLimited, 1hr block), `server_busy` (RateLimited, retryable), `request_timed_out` (Timeout, retryable), `upstream_unavailable` (ServiceUnavailable) |
| `libofcongress_search_newspapers` | Search historical newspaper pages (Chronicling America corpus) with full-text OCR content. Returns matching pages with the opening of each page's text and publication details. Accepts keyword, date range, state, newspaper title, and language filters. | `query`, `date_start`, `date_end`, `state`, `newspaper_title`, `language`, `include_facets`, `sort`, `limit`, `page` | `readOnlyHint: true`, `openWorldHint: true` | `limit_exceeded` (ValidationError), `invalid_date` (ValidationError), `invalid_date_range` (ValidationError), `invalid_filter_value` (ValidationError), `query_too_long` (ValidationError), `rate_limit_exceeded` (RateLimited, 1hr block), `server_busy` (RateLimited, retryable), `request_timed_out` (Timeout, retryable), `upstream_unavailable` (ServiceUnavailable) |
| `libofcongress_get_newspaper_page` | Retrieve all or part of the text of one page — a newspaper page, or a book or manuscript page. Pass the `url` field from a `libofcongress_search_newspapers` result (two hops total: search, then this tool) or a `pages[].page_url` from `libofcongress_get_item`; with `match`, returns the passages around the search terms instead of the whole page. Returns `ocr_available: false` when the page has no digitized text. | `page_url`, `match`, `match_offset`, `match_limit`, `text_offset`, `text_limit` | `readOnlyHint: true`, `openWorldHint: true` | `invalid_page_url` (ValidationError), `invalid_match` (ValidationError), `mixed_text_modes` (InvalidParams), `page_not_found` (NotFound), `rate_limit_exceeded` (RateLimited, 1hr block), `server_busy` (RateLimited, retryable), `request_timed_out` (Timeout, retryable), `upstream_unavailable` (ServiceUnavailable) |
| `libofcongress_search_subjects` | Search LC Subject Headings (LCSH) by keyword — the controlled vocabulary used to categorize LOC items. Returns subject labels and their URIs. Use the label as the `subject` filter in `libofcongress_search_items`. | `query`, `limit`, `offset` | `readOnlyHint: true`, `openWorldHint: true` | `limit_exceeded` (ValidationError), `invalid_query` (ValidationError), `request_timed_out` (Timeout), `upstream_unavailable` (ServiceUnavailable) |
| `libofcongress_browse_collections` | List and browse LOC curated digital collections with descriptions and item counts. Optionally filter by subject keyword. | `query`, `limit`, `page` | `readOnlyHint: true`, `openWorldHint: true` | `limit_exceeded` (ValidationError), `query_too_long` (ValidationError), `rate_limit_exceeded` (RateLimited, 1hr block), `server_busy` (RateLimited, retryable), `request_timed_out` (Timeout, retryable), `upstream_unavailable` (ServiceUnavailable) |

### Resources

| URI Template | Description | Pagination | Errors |
|:-------------|:------------|:-----------|:-------|
| `libofcongress://item/{+item_id}` | LOC item metadata by ID — stable URI for injecting item context. Reserved expansion (`+`) so multi-segment newspaper IDs keep their slashes; the handler decodes the captured value once, so percent-encoded slashes resolve too. | Default page window (first 50 pages); `libofcongress_get_item`'s `page_offset` continues | `invalid_item_id` (ValidationError), `item_not_found` (NotFound), `rate_limit_exceeded` (RateLimited, 1hr block), `server_busy` (RateLimited, retryable), `request_timed_out` (Timeout, retryable), `upstream_unavailable` (ServiceUnavailable) |

### Prompts

None — purely data-oriented server.

---

## Overview

`libofcongress-mcp-server` exposes the Library of Congress digital collections to LLM agents, covering millions of digitized historical items: newspapers (Chronicling America corpus), photographs, maps, manuscripts, audio recordings, and more. The primary audience is agents doing historical research — finding primary sources, reading contemporary newspaper accounts, and discovering what the LOC holds on a topic.

Two APIs underpin the server:

1. **LOC JSON API** (`www.loc.gov`) — unified access to all digital collections. Format-specific endpoints (`/newspapers/`, `/photos/`, `/maps/`) narrow results by material type. Item and resource endpoints deliver full metadata and digital resource links.
2. **LC Linked Data** (`id.loc.gov`) — Library of Congress Subject Headings (LCSH) and Name Authority File (LCNAF). Used for controlled-vocabulary subject search and authority lookups.

Chronicling America's standalone API (`chroniclingamerica.loc.gov`) has been redirected into the main LOC API as of 2026. Newspaper content (including OCR full text) is now fully accessible via `/newspapers/` endpoint with the standard LOC JSON API pattern.

---

## Requirements

- No authentication required on either API. Custom `User-Agent` header recommended.
- LOC JSON API rate limit: 20 req/min; violations blocked for 1 hour. Server must pace requests, concurrent ones included.
- Every tool call must end inside the MCP TypeScript SDK client's 60 s default request timeout, so the caller receives this server's typed error rather than the client's own `Request timed out`.
- Deep pagination capped at 100,000 items per query. Date/subject faceting required to navigate large result sets.
- Results per page: default 25, recommended maximum 1,000.
- Newspaper OCR text quality varies by digitization batch and publication era — older papers and poor condition yields fragmented or garbled text. Surface text as-is; don't repair.
- Items exist in many formats (image, audio, video, manuscript scan). Non-text items return metadata and description only — no binary content.
- LC Linked Data (`id.loc.gov`): no published rate limits, but polite use expected. The subject suggest endpoint (`suggest2`) returns `{ count, hits[] }` with the total match count.

---

## Upstream Text

- **Character references are decoded once, at normalization.** `www.loc.gov` sends HTML references in search descriptions (`&#8217;`, `&hellip;`, `&#xA0;`), collection descriptions (`&rsquo;`, `&eacute;`), and item rights (`&amp;`); every `www.loc.gov` text field the service returns, the newspaper search excerpts included, goes through `decodeText` (`src/services/loc-api/loc-text.ts`, `decodeHTMLStrict` from the `entities` package). One pass: `&amp;lt;` becomes `&lt;`, never `<`. Strict mode decodes only `;`-terminated references, so `a=1&copy=2` and `&c.` stay as written. Result IDs and URLs are read as sent; none carried a reference across the captured records. `id.loc.gov` labels are raw text (`AT&T PC 6300 (Computer)`), so they are not decoded — a label is the exact subject filter value. The `tile.loc.gov` page text (`ocr_text`) is not decoded either: it is not HTML-escaped (captured bodies carry raw `<` such as `p<ured` and bare `&` such as `books &c.`, and no references), so a `&name;` in it is the page's own text. A document transcription is the exception: it is XML, whose character references `teiReadingText` decodes once.
- **`item.rights` becomes plain text.** Records without `rights_information` (manuscripts, maps, books, audio, newspapers) carry `item.rights`, an HTML statement with paragraphs, `<a href="/legal/">` links, and CRLF line ends. `htmlToText` drops the tags in one forward pass, keeps each link's target as an absolute URL after its text (`Copyright and other Restrictions (https://www.loc.gov/legal/)`), and collapses whitespace. Tag stripping applies to rights only: `notes` hold literal catalog brackets (`1866-<1899>.`) that a strip would delete.
- **`content[]` preserves literal metadata through Markdown; `structuredContent` is verbatim.** `inlineText` flattens line breaks in labeled fields and uses the framework's `escapeMarkdownInline`; `lineText` preserves whitespace in paragraph values. Markdown punctuation, tags, and character references render as literal catalog text. Notice trailers use the same escaping in quoted blocks. IDs and URLs remain directly usable. OCR text goes in a fenced block from `markdown().codeBlock()`, whose fence outgrows any backtick run in the text, preserving its bytes.

---

## Services

| Service | Wraps | Used By |
|:--------|:------|:--------|
| `LocApiService` | LOC JSON API (`www.loc.gov`) | `libofcongress_search_items`, `libofcongress_get_item`, `libofcongress_search_newspapers`, `libofcongress_get_newspaper_page`, `libofcongress_browse_collections` |
| `LcLinkedDataService` | LC Linked Data (`id.loc.gov`) | `libofcongress_search_subjects` |

---

## Config

| Env Var | Required | Description |
|:--------|:---------|:------------|
| `LOC_USER_AGENT` | No | Custom User-Agent for LOC requests. Default: `libofcongress-mcp-server/0.6.2`. Recommended by LOC for polite access. |
| `LOC_REQUEST_DELAY_MS` | No | Minimum gap in ms between the starts of consecutive `www.loc.gov` requests, to stay within the 20 req/min limit. Default: `3100` (~19/min). The 20-per-minute window is enforced separately, whatever this is set to. |
| `LOC_CLAMP_LIMITS` | No | Defaults to `true`. Set to `false` to reject `limit` or `page_limit` above the tool cap before sending a request. |

---

## Implementation Order

1. Config (`server-config.ts`) — User-Agent, request delay
2. `LocApiService` — HTTP client with a `www.loc.gov` request queue, a per-call time budget, network retries, one recheck for a plain item 503, and response parsing
3. `LcLinkedDataService` — Subject suggest and authority lookup
4. `libofcongress_search_items` tool — unified search with format/date/subject/location filters
5. `libofcongress_get_item` tool — single-item metadata retrieval
6. `libofcongress_search_newspapers` tool — newspaper-specific search via `/newspapers/` endpoint
7. `libofcongress_get_newspaper_page` tool — full OCR text via resource endpoint
8. `libofcongress_search_subjects` tool — LCSH autocomplete and lookup
9. `libofcongress_browse_collections` tool — collection listing
10. `libofcongress://item/{+item_id}` resource

---

## Tool Detail

Use `q`, `keyword`, or `keywords` for `query` on the four tools that accept it. Newspaper searches also accept `date1` or `start_date` for `date_start` and `date2` or `end_date` for `date_end`. Item lookups accept `id` for `item_id` and page reads accept `url` for `page_url`. Send only one name for each input. The framework resolves `inputAliases` before canonical validation. `tools/list` advertises the canonical keys. A conflict returns `-32602` with the conflicting names in the recovery hint.

### `libofcongress_search_items`

**Description:** Search the Library of Congress digital collections by keyword. Optionally filter by material format (photos, maps, newspapers, audio, etc.), date range, subject heading, geographic location, or contributor, or scope the search to a single curated collection. Returns item summaries with titles, dates, descriptions, LOC IDs, format tags, and the contributors LOC credits. Use `libofcongress_get_item` to retrieve full metadata for a specific result.

**Input:**
- `query: string` — full-text search across metadata and available descriptive text; `"*"` browses without a keyword. Its relevance order can differ from a queryless upstream request.
- `format?: string` — material type: `photo`, `map`, `newspaper`, `manuscript`, `audio`, `film`, `book`, `notated-music` (maps to LOC format endpoint slugs, or an `original-format` facet when scoped to a collection)
- `date_start?: number` — start year (e.g., 1920); inclusive
- `date_end?: number` — end year (e.g., 1930); inclusive. Sent as `dates=<start>/<end>`. An open start is sent as `0000` and an open end as the current year: LOC reads `dates=/<end>` as the end year alone, a later floor drops items dated before it, and a fixed fill past a given bound inverts the range, which LOC answers with results outside it instead of an error. Years only — `/search/` ignores month and day precision.
- `subject?: string` — an LCSH heading (from `libofcongress_search_subjects`) or a subject facet term. LOC's subject facet holds each heading's components, lowercased and without date qualifiers (`United States--History--Civil War, 1861-1865` is indexed as `united states`, `history`, `civil war`), and no facet key or query form matches a full heading. So the value is split at `--` (spaced or not), each component lowercased with a trailing `, <year or year range>` stripped, date-only components dropped, and the terms ANDed as `fa=subject:a|subject:b|…` (`src/services/loc-api/subject-terms.ts`). `World War, 1939-1945` and `world war` send the same filter. The applied terms are echoed as `enrichment.effectiveSubjectTerms`.
- `location?: string` — geographic location filter (e.g., "oklahoma", "washington d.c."), trimmed (blank = unset)
- `contributor?: string` — a creator, photographer, author, or other credited name, trimmed (blank = unset), sent as `fa=contributor:<value>`. LOC matches it case-insensitively and every other character exactly: dates, roles, and missing accents match nothing, so the value is a name in the form LOC indexes it (`lange, dorothea`), taken from `contributor_facets`, a row's `contributor_terms`, or `libofcongress_get_item`'s `contributor_terms`; that tool's `contributors` carry dates and roles and match nothing. On a newspaper page the contributor is the institution that digitized it, not an author
- A subject term, `location`, or `contributor` value with `|` between other characters fails as `invalid_filter_value` before any request: LOC splits `fa` at `|`, so the rest of the value would read as a separate filter, or be dropped silently when it has no facet key. A `|` at either end of a value is dropped instead, with any spaces around it: LOC reads an empty segment as no filter, so `location:oklahoma|` answers as `location:oklahoma` does. A value that is nothing but `|` is refused. The filters are ANDed in one `fa`: subject terms, then location, then contributor, then a collection's `original-format`
- `collection_slug?: string` — scope the search to one curated collection, via its `/collections/{slug}/` endpoint; slugs come from `libofcongress_browse_collections`. Combines with `format` through the collection endpoint's `original-format` facet
- `sort?: "relevance" | "date" | "date_desc"` — default relevance omits upstream `sb`; date orders oldest first and date_desc newest first. Applies before pagination on every search route, with no local reordering.
- `include_facets?: boolean` — default `false`. When true, return `subject_facets`, `location_facets`, `contributor_facets`, `format_facets` and `date_facets`.
- `limit?: number` — results per page, default 25. The cap is 250. Page numbers count pages of the served size.
- `page?: number` — 1-indexed page number

**Output:** Array of item summaries, each with `id` (use in `libofcongress_get_item` when `is_item` is true), `title`, `date`, `description`, `format`, `is_item`, `url`, optional `contributor_terms`, `page_url`, and `link_notice`. Includes `total`, `page`, `pages`, and `has_next`; `effectiveSort` echoes the applied order on both surfaces. If `total > limit`, indicates truncation with next-page info. With `include_facets: true`, `subject_facets`, `location_facets`, and `contributor_facets` are LOC's top 10 values of each facet across every match, as `{ value, count }`, from `at=results,pagination,facets`; without it all five facet fields are absent and the request is `at=results,pagination`. Over newspaper pages the contributor facet lists the institutions that digitized them. `enrichment.effectiveCollectionSlug` echoes the applied collection scope; absent when the search covered all of LOC.

`format_facets` retains every `original-format` value and count in LOC order. A mapped value also carries the filter key (`sound recording` → `audio`). `date_facets` keeps each band’s label and count, skipping grouping headers. Only whole-year `dates` links supply `date_start` and `date_end`. A single year sets both bounds. Monthly bands carry neither. The two distributions are separate, and a record can count in multiple bands. With facets requested, missing lists and out-of-range pages give empty arrays.

`date` is the row's nested `item.date` (the date as cataloged: `c1915 Feb. 19.`), then that value converted when it is a compact eight-digit sort number or a pair of them, then the top-level `date`. Why: on Prints & Photographs rows the top-level `date` is LOC's sort key padded to `YYYY-01-01` (`1915-01-01`), a day and month LOC never recorded; rows without a nested date keep the top-level value. A coded `item.date` is never returned as sent. On scores and manuscripts it is a compact sort number (`18950000`, `19130600` beside `1895`, `1913-06-01`), and an eight-digit one that names a calendar date is read at its own precision — `YYYY0000` → `YYYY`, `YYYYMM00` → `YYYY-MM`, `YYYYMMDD` → `YYYY-MM-DD` — so `19130600` gives `1913-06` and `18631100` gives `1863-11`, the precision LOC recorded rather than a padded day. Two eight-digit bounds joined by `/` convert independently in order (`18600000/19420000` → `1860/1942`). If either fails, the entire pair falls through to the next source. Any other coded value, and an eight-digit number that is no calendar date, leaves the top-level `date` standing in, or the row has none: on maps and catalog-only books `item.date` is a MARC placeholder (`185u` beside `185?`; `uuuu` and `||||` with no top-level date). Coded means only digits, `u`, and `|` with at least one `u` or `|`; seven or more digits, a pair of eight-digit bounds separated by `/`, or a `d`-plus-four-digit period token (`0w0 d1804 d1806`) — the forms seen on 130 of 1,187 rows across 12 searches. A plain three- or four-digit year is never coded, and every other value is returned as LOC sends it. The optional `sort` input selects LOC's upstream date order without changing these cataloged date strings.

`is_item` is true when the row's `id` resolves through `libofcongress_get_item`: an `/item/` row, or a row keyed by an `lccn.loc.gov` permalink (`id: "http://lccn.loc.gov/2005567251"`, returned as `id: "2005567251"`, `url: "https://lccn.loc.gov/2005567251"`), which `www.loc.gov/item/<lccn>/` serves. Why: 220 of 1,187 rows across 12 searches (18.5%, mostly books, sound recordings, and films) were permalink rows, and every one sampled resolved to a titled record. Collections, exhibit and guide pages, newspaper pages, `catalog.loc.gov` records (keyed by a catalog bib ID with no LCCN), and `hdl.loc.gov` finding aids stay `false`.

`contributor_terms` is the row's raw `contributor` list, decoded and whole, in LOC's order for that response: each entry is a value the `contributor` filter accepts. It is absent when LOC credits none. Whole rather than cut to a few because a collection's landing row can credit a long list that `contributor_facets`' top 10 cannot stand in for.

Newspaper-page rows expose a normalized `page_url` for `libofcongress_get_newspaper_page`, recognized with the existing page URL and newspaper issue-path helpers. The page tool supplies the issue's `item_id` for further navigation. Retired `catalog.loc.gov` links carry `link_notice`, explaining that they redirect to the replacement catalog home page without opening the record. Both fields appear in formatted output. The original `url` stays intact; no per-row lookup or guessed replacement is attempted.

Facets are opt-in. Why: `at` cannot select facet types (`at=facets.subject` returns the whole block under another key), so a facet request carries all ten types, of which five are read (subject, location, contributor, original format and dates) — about 21 KB more upstream per response (11% of a 25-result `/photos/` page) and 0.6–2.8 s more LOC response time in paired measurements (3.9 s vs 1.1 s on one query), on an upstream that already approaches the 50-second call budget. A caller wants filter values on a minority of searches, so it asks for them.

**Empty results with filters:** the notice names every applied filter, subject terms, location, and contributor included, and says that every subject term must match. With a `contributor` set, it adds where valid values come from (`contributor_facets` with `include_facets`, or `contributor_terms`) and that the value takes no dates or roles; under `format: "newspaper"` it adds that newspaper pages credit the institution that digitized them, not an author.

**Errors:** every declared reason forwards its recovery hint — `data.recovery.hint` on `structuredContent.error`, and a `Recovery:` line in `content[]`.
- `invalid_date_range` (ValidationError, non-retryable) — `date_start` is later than `date_end`, or `date_start` is given alone and is later than the current year (the open end it would run to). Rejected before any request; `data` carries `field`, `date_start`, and `date_end` or `current_year`. Recovery: put the earlier bound first and keep a lone `date_start` no later than the current year; omit a bound to leave that side open.
- `invalid_collection_slug` (ValidationError, non-retryable) — the trimmed slug is `.` or `..`. URL normalization would silently remove the intended scope. Copy a slug from `libofcongress_browse_collections`.
- `invalid_filter_value` (ValidationError, non-retryable) — a `subject` term, `location`, or `contributor` value has `|` between other characters, or holds nothing else. Thrown by the service before any request; `data` carries `field` (the caller's input name) and the contract's recovery: remove the `|`, since each filter takes one value, and run one search per value to cover several.
- `query_too_long` (ValidationError, non-retryable) — the search URL is longer than LOC accepts (HTTP 414), in practice an over-long `query`, the one unbounded input. Why a validation error rather than `upstream_unavailable`: an identical retry fails the same way. Recovery: shorten the query to its most distinctive words. Every search-family request (`libofcongress_search_items`, `libofcongress_search_newspapers`, `libofcongress_browse_collections`) maps a 414 this way; a 414 on any other path stays `upstream_unavailable`.
- `collection_not_found` (NotFound) — `collection_slug` does not resolve to a LOC collection (upstream 404 on page 1). Recovery: call `libofcongress_browse_collections` and pass a slug exactly as returned; slugs are not derivable from the collection title.
- `rate_limit_exceeded` (RateLimited, non-retryable for 1 hour) — 20 req/min exceeded; LOC blocks for 1 hour. The recovery hint carries the service's runtime state, not the contract's static text: "wait at least 1 hour, until <time>" on the 429 itself, and the minutes left plus the expiry time for calls made during the block (`data.blockedUntil` holds the ISO timestamp).
- `server_busy` (RateLimited, retryable) — this server's `www.loc.gov` queue cannot start the request within the call's time budget, so the call is shed at once and nothing is sent. `data.retryAfter` carries the seconds until a slot opens, and the recovery hint names that wait. Recovery: wait `retryAfter` seconds, then retry; send calls one at a time rather than in parallel. Never reported as `rate_limit_exceeded`: a local queue clears in seconds, LOC's block lasts an hour.
- `request_timed_out` (Timeout) — the Library of Congress did not answer within the call's 50-second budget. Declared `retryable: true`. The message names the upstream only, never a URL or host. Recovery leads with one unchanged retry, since a repeat of a slow request can return faster; if it times out again, add a `format`, `subject`, or `location` filter, or a tighter `date_start`/`date_end` range, then retry, and if a narrow search also times out, retry in a few minutes.
- `upstream_unavailable` (ServiceUnavailable) — the Library of Congress could not be reached after the retry ladder (connection refused or reset, DNS, proxy refusal), answered with a status outside the 404/414/429/out-of-range branches (5xx, 403, a 520, or a 400 that is not a page past the retrieval ceiling), or answered 200 with HTML, an empty or truncated body, or JSON that is not a response object (`null`, a string, an array). Thrown by the service with `data.reason`, so the framework fills the contract recovery; status-derived failures carry the bare `data.status`. The message names the upstream and any HTTP status, never a URL, host, or transport text (that stays on the error's `cause`, for the log). Retry in a few minutes unless the response gives more specific guidance. A plain 503 on item search, newspaper search or collection browsing can also mean the query took too long. The server sends no repeat request for that status. Retry once unchanged, then narrow the query or lower `limit`. If that fails, wait a few minutes. A soft block (a `cf-mitigated: challenge` response or an HTML 200) also starts a 60-second pause on `www.loc.gov` requests: that call and every call during the pause carry `data.retryAfter` (seconds left) and a hint naming that wait in place of the contract text.

**Empty results:** returned as success with `enrichment.notice` populated — the handler returns `{ items: [], total: 0, ... }` with a contextual recovery hint in `enrichment.notice` rather than throwing an error.

**Out-of-range pages:** a page LOC will not serve returns the same empty success with `pages: 0` and a notice naming the page, rather than an error. LOC answers a page past the end of any search-family endpoint (`/search/`, the format endpoints, `/collections/{slug}/`, `/newspapers/`, `/collections/`) with 404, so a 404 on `page > 1` takes this path; the notice points back to page 1 for the total and page count. A page past the ~100,000-item retrieval ceiling redirects to a terminal 400 even when the query matches only a handful of items, so its notice also points back to page 1 first, then recommends partitioning by date, subject, or location when the targets really lie past the first 100,000. A 400 counts as out of range only on such a page (`page > floor(100000 / page size served)`, judged at the size sent as `c`); any other 400, and every 520, fails as `upstream_unavailable` with `data.status`. A 520 once seen on such a page (May 2026) now answers 302 to 400.

**Annotations:** `readOnlyHint: true`, `openWorldHint: true`

---

### `libofcongress_get_item`

**Description:** Retrieve the full metadata record for a specific LOC digital item. Returns the imprint, contributors as cataloged and the contributor terms the search `contributor` filter accepts, LCSH subject headings and subject facet terms, summary, languages, locations, rights information, physical description, call number, formats, access restrictions, notes, related items, the item's digital resources, and a window of its pages, each addressable by `libofcongress_get_newspaper_page`. Use after `libofcongress_search_items` to get complete details on a result. For books with page-indexed text, `match` finds passages across the volumes in the record.

**Input:**
- `item_id: string` — LOC item ID from a search result's `id` field (e.g., `"2005691065"`, or `"sn95047246/1935-09-05/ed-1"` for a newspaper issue). A loc.gov item link — `https://www.loc.gov/item/<id>/`, over `http://`, without `www.` or a scheme, or `item/<id>` — is read as its bare ID before any request, query and fragment dropped, multi-segment IDs keeping their slashes. An LCCN permalink — `https://lccn.loc.gov/<lccn>`, over `http://` or without a scheme, trailing slash optional, query and fragment dropped — is read as `<lccn>`, the form `related_items` and search rows carry. `/item/` answers an unnormalized LCCN (`2005-568294`, `sn 83030214`) with 404 and serves its normalized form (`2005568294`), so the permalink's LCCN is normalized by LC's fixed one-to-one rule: every blank (` ` or `%20`) removed; a hyphen removed and the one to six digits after it left-padded with zeros to six. A result that is not up to three lowercase letters and then 8 or 10 digits is rejected, as is a written LCCN over 64 characters, which bounds the scan. Why normalize rather than reject: the rejection's recovery pointed the caller back at a permalink, so a caller holding a hyphenated LCCN looped. Bare item IDs are never normalized, since real ones carry hyphens (`afc1981004-b42`). Another permalink path (`/marcxml`) is not an item record. Any other URL is rejected (`invalid_item_id`), as is text no LOC ID has: each segment is letters, digits, `.`, `_`, `-`, starting with a letter or digit, so dot segments, percent-escapes, and empty segments never reach a request path. Why reject rather than pass through: a pasted URL used to become `/item/https%3A//…` and spend a paced request on a certain `item_not_found`, and a `/resource/` URL has no derivable item ID (`mss93930.mss93930-001` belongs to `mm77093930`).
- `page_offset?: number` — 0-based index of the first page to list, across every resource; default 0
- `page_limit?: number` — pages to list, default 50, capped at 1,000. A clamp reports `effectivePageLimit` and a notice.
- `include_files?: boolean` — default `false`; when true, each listed page carries `files`, the URL of every file in its group
- `match?: string` — the literal terms and quoted phrases accepted by `libofcongress_get_newspaper_page`. Up to 200 characters, with blank input treated as absent. The search covers eligible resources independently of the page inventory window.
- `match_offset?: number` — zero-based position among matching pages, starting at zero. Use `next_match_offset` to continue with the same terms. Ignored without `match`.

**Output:** Full item record including `item_id`, `title`, `date`, `imprint`, `contributors`, `contributor_terms`, `subject_headings`, `subject_terms`, `notes`, `summary`, `rights_information`, `physical_description`, `call_number`, `languages`, `locations`, `former_ids`, `original_formats`, `online_formats`, `access_restricted`, `resources`, `pages`, `page_total`, `next_page_offset`, and `related_items` (array of IDs for follow-up). The curated metadata comes from the same upstream response as the rest of the record — no extra request.

`call_number` and `physical_description` remain strings. Each joins all entries in LOC order with ` | ` after one entity decode per entry. This preserves a box or reel alongside its series. `item.medium` supplies the physical description when `item.physical_description` is missing.

`resources` has one entry per `resources[]` record, every one listed: `url`, `page_count` (its file groups), and `image`, `pdf`, `audio` (the MP3 of a sound recording), `video` (the MP4 of a film or video recording) when LOC sends them, plus `download_restricted` (kept when `false`, since an unrestricted download is a fact; absent when LOC does not say) and `has_transcription`. The media URLs (`image`, `pdf`, `audio`, `video`) are made absolute: `//host/…` reads as https and `/x` as `https://www.loc.gov/x`; any other value is returned as sent. `has_transcription` is `true` when `resource.fulltext_file` is an https `tile.loc.gov` URL with no port or credentials whose path ends `.xml` — the test `libofcongress_get_newspaper_page` applies before it reads that file (see its Text source), so the two never disagree — and absent otherwise; its pages list `has_text: false` yet read. `pages` runs across every resource in order; LOC's `files[]` holds one file group per page, so page N of a resource is `files[N-1]`, addressed as the resource `url` plus `?sp=N` (a one-page resource by its bare `url`, as LOC links it). `has_text` is true when the group holds a `text/plain` entry (LOC's key is `mimetype`). `page_total` counts every page; `next_page_offset` is present while pages follow the window. A `page_offset` past the last page returns an empty `pages` with a notice naming the valid range. A resource without a `url` — a recording, tape side, or film reel, which LOC sends with only its `audio` or `video`, sometimes as every resource of the item (`lomaxbib000571`, `ncr002372`) — has no addressable page: its one file group is the player config and the media file it already names. It is listed with `page_count` 0 and no pages, so `page_total` stays the sum of `page_count`.

Why a window: a flat list of every file of every page (each IIIF size, JP2, TIFF, text) grows with page count and has no bound — 3,494 links and 476 KB per surface on the 582-page book `02007458`. The default window of 50 pages is 7.1 KB in `structuredContent` and 6.1 KB in `content[]` text for that book; `include_files` raises it to 48.4 KB / 47.5 KB, and a 100-page window with files to 94.9 KB / 93.3 KB. Per-page entries carry no image URL: it would double the default cost, and the resource-level `image` already gives a representative one. `files` is a list of URLs without MIME types; each URL's extension names its format, and MIME types added about 10 KB to a 50-page window. Offsets rather than a cursor: the page list is a deterministic local set, and "page 300" is a meaningful jump (`page_offset: 299`).

**Book matches**

LOC can supply `fulltext_derivative`, a single JSON file per resource keyed by page sequence. Reading that file avoids one paced call per page. The service reads eligible files from `tile.loc.gov` in groups of up to three within the item call's budget. Index reads stop one second before the deadline to leave time for matching. It applies `matchPageText` to each page's raw `fulltext`. The derivative and the individual page service can differ in punctuation and spacing, so phrase counts may differ.

The keys must identify file groups on that resource. For example, the 50 PDF pages of `25012132` share one file group, so the server skips that resource instead of inventing 49 page URLs. Read failures and unusable page maps leave the metadata and page inventory intact. A sparse index keeps its original sequence numbers. Notices identify skipped resources and count the pages scanned when coverage is partial. Cancellation stops the call.

`match_count` counts occurrences and `match_page_total` counts matching pages over the resources searched. When none can be searched the match fields are absent. `text_matches` holds up to ten matching pages in resource and sequence order. Each includes `page_url`, `sequence`, `match_count` and `passages`. Sequence numbers restart with each volume. `next_match_offset` appears only when more matching pages are known. A search with no hits and an offset past the end both produce an empty list with distinct notices.

If the deadline interrupts the scan or an index read fails, exhausting the known matches does not establish the end. The notice gives the requested offset plus matching pages shown for a retry. If a failed volume precedes later matches, restart at zero for complete coverage because recovery can move those offsets. Missing or unmappable indexes alone do not trigger a retry. For more passages on one page, start `libofcongress_get_newspaper_page` at `match_offset: 0` with the same `match` and that page URL. Index and page text can differ.

`date` is `item.created_published_date` (the date as cataloged: `1936 Apr.`, `1909-1911.`), then the nested `item.item.date` converted when it is a compact eight-digit number or two such numbers joined by `/` (same precision and fallback rules as search), then `item.date`. On Prints & Photographs records `item.date` is the `YYYY-01-01` sort key, and records cataloged to a month or year send the same padding (`1863-11-01`) beside the nested compact number (`18631100`), which is read at its own precision as in the search rows (`1863-11`). A year can stand for a cataloged range (`19660000` for `[Between 1966 and 1968]`): it is the year LOC indexes, and the range stays in `imprint`. Other formats send no `created_published_date` and keep `item.date` (`1894`, `1923-11-07`, `1912-04-16`). A coded `item.date` (`uuuu`, `||||`, `0w0 d1804 d1806` — the same test as the search rows) is omitted rather than returned: the record has no readable date to fall back to. No year is parsed out of `item.created_published`, a publication statement rather than a date; it is returned verbatim as `imprint`.

`imprint` is `item.created_published` — place, publisher, and date as cataloged (`Boston : Estes and Lauriat, 1894.`), a string or an array whose entries are space-joined (`Millwood, NY : ZOHO Music, [2017] ℗2017`), absent when LOC sends none. Its entries are decoded once and never tag-stripped: imprints carry literal cataloging brackets (`Roma : Carocci, 2013-<2021>`) and bare `&` (`Rowman & Littlefield`). On photos and manuscripts it is often a date alone (`1936 Apr.`), returned as sent. It costs no request (the field is in the `item` block already fetched) and 21–86 bytes per surface on sampled records. For some books it is the only readable publication date: `00003348` has `New York : Werner School Book Company, c1900.` while its `item.date` is coded. Why not LOC's `cite_this` APA, MLA, and Chicago strings instead: they need `cite_this` in the request's `at` list, add 385–1,292 bytes per surface, and 15 of 25 sampled records had a malformed citation — an empty year `()`, a year read from a coded date (`00003348` cited as `1804`), truncated imprints (`Harper, -70`). A caller formats a citation from `contributors`, `title`, `imprint`, and `date`.

`subject_headings` is `item.subject_headings` verbatim — the LCSH headings as cataloged (`Transportation--Oklahoma--Maps`; some collections space the separator, `World War, 1939-1945 -- Personal Narratives`), empty when the record carries none. `subject_terms` is `item.subject`: the lowercase facet terms (`maps`, `transportation`, `oklahoma`) that the `libofcongress_search_items` `subject` filter matches. The item JSON has no top-level subject key; `item.subjects` maps each term to LOC's own filter link and is not read.

`contributors` is `item.contributor_names` verbatim — names as cataloged, with dates and roles in no one pattern (`"Rothstein, Arthur, 1915-1985, photographer"`, `"Washington, George, 1732-1799 (Author)"`, `"Lange, Dorothea."`), one entry per person per role, so the filter form cannot be derived from them. The item JSON carries no `contributor` key; `item.contributors` holds the same people as `{ name: facet-url }` objects without roles, and it is read as `contributor_terms`: the keys of each single-key object, decoded, in LOC's order, `[]` when absent. Each is a value the `libofcongress_search_items` `contributor` filter accepts; a `contributors` entry matches nothing there. On a newspaper issue the contributor is the institution that digitized it, not an author.

`related_items` merges the top-level `related_items` array with `item.related_items`. The latter mixes plain strings with `{ title, url }` objects; every object entry, in either array, normalizes to its `id`, then `url`, then `title`, so one malformed auxiliary entry never fails output validation for the whole record. A link LOC sends relative resolves against `https://www.loc.gov` (`/item/lomaxbib000840` → `https://www.loc.gov/item/lomaxbib000840`, which `libofcongress_get_item` accepts), as does a protocol-relative one against https; the values `id`, `url`, and string entries carry resolve this way, and a title stands in unchanged.

**Response parity:** `format()` joins subject headings and terms with `; ` since they carry commas, and renders a `**Contributor terms:**` line beside `**Contributors:**`, both joined with ` | `: a contributor can hold a comma or `; ` (`louisiana state university; baton rouge, la`) and never `|`, LOC's separator between filters, so each entry stays whole for a `content[]`-only client. Search rows join their `contributor_terms` the same way. It also renders `resources`, the window of `pages` (with `files` when requested), `page_total`, `next_page_offset`, and `related_items` in full. Both surfaces carry the same values, so a `content[]`-only client can reach every entry `structuredContent` holds. The page and match windows bound their respective lists before formatting.

The `libofcongress://item/{+item_id}` resource has no paging input, so it returns the default window (50 pages, no files); its description points at `libofcongress_get_item`'s `page_offset` for the rest.

**Errors:**
- `invalid_match` (ValidationError, non-retryable) — a nonblank `match` contains no words or nonempty quoted phrases. Rejected before lookup.
- `invalid_item_id` (ValidationError, non-retryable) — `item_id` is not a LOC item ID, a loc.gov `/item/` link, or an `lccn.loc.gov` permalink to an LCCN that normalizes. Rejected before any request; `data` carries `field` and `received`. Recovery: pass a search result's `id`, an item link, or an LCCN permalink; an LCCN that still fails is malformed, so find the item with `libofcongress_search_items`; a `/resource/` page URL goes to `libofcongress_get_newspaper_page`, which returns the page's `item_id`.
- `item_not_found` (NotFound) — no item exists for the given ID; the message names the ID. Recovery: verify the ID from `libofcongress_search_items` results; IDs are not guessable. Use `libofcongress_search_items` to find a valid ID.
- `rate_limit_exceeded` (RateLimited, non-retryable for 1 hour) — see `libofcongress_search_items` error above.
- `server_busy` (RateLimited, retryable) — see `libofcongress_search_items` error above.
- `request_timed_out` (Timeout, retryable) — the Library of Congress did not answer within the call's 50-second budget. Recovery: retry this call once, unchanged; if it times out again, retry in a few minutes.
- `upstream_unavailable` (ServiceUnavailable) — see `libofcongress_search_items` error above. LOC can return either 503 or 404 for the same missing ID. The tool and resource recheck a plain 503 once through the request queue if at least 30 seconds remain. A network retry does not reset that allowance. A 404 establishes `item_not_found`. If the recheck also returns 503, the hint suggests verifying the ID with `libofcongress_search_items` and retrying later if LOC is unavailable.

The `libofcongress://item/{+item_id}` resource runs the same `item_id` check on the decoded ID and declares the same six reasons, its `request_timed_out` included (retryable, one unchanged retry first); its `invalid_item_id` recovery shows the URI form instead.

**Annotations:** `readOnlyHint: true`, `openWorldHint: true`

---

### `libofcongress_search_newspapers`

**Description:** Search historical newspaper pages in the Chronicling America corpus. Returns matching pages with the opening of each page's OCR text (~500 characters), publication title, date, the states LOC indexes the title under, the page's languages, and the page URL needed for `libofcongress_get_newspaper_page`. Filters by keyword, date range, state, newspaper title, and language. The excerpt is the page's first lines, not the text around the match (the Pine Bluff `sn89051168/1912-04-16/ed-1/?sp=1` row begins `I VOL XVIII A MEMBER OF THE INTERNATIONAL NEWS SERVICE PINE BLUFF…`, the page masthead); to read where the query occurs, call `libofcongress_get_newspaper_page` with the result's `url` and the query as `match`.

**Input:**
- `query: string` — keyword search across OCR text and metadata
- `sort?: "relevance" | "date" | "date_desc"` — default relevance omits upstream `sb`; date orders oldest first and date_desc newest first. Applies before pagination on every search route, with no local reordering.
- `date_start?: number | string` — start of the range, inclusive: an integer year (e.g., 1900) or a `YYYY`, `YYYY-MM`, or `YYYY-MM-DD` string (e.g., `"1912-04-15"`); the advertised schema carries the string `pattern`. A year or month starts on its first day.
- `date_end?: number | string` — end of the range, inclusive, in the same forms; a year or month ends on its last day. Sent as `dates=<start>/<end>`, which `/newspapers/` honors to the day (`titanic`: 280 pages on `1912-04-16/1912-04-16`, 5,990 on `1912-04/1912-04`). Integer years send the same value as before. Month and day are zero-padded first (`1912-4-6` → `1912-04-06`), since LOC answers an unpadded date differently; a string naming no calendar day fails as `invalid_date`, since LOC answers `1912-02-30` as February 29. Open sides fill as on `libofcongress_search_items` (`0000` / current year), and precisions mix (`0000/1912-04-16`, `1912/1912-04-16`). A blank string is treated as unset.
- `state?: string` — indexed State/Province name (e.g., "oklahoma", "new york") or two-letter postal code, case-insensitive; sent as `fa=location_state:<lowercase full name>`. Postal codes map to full names for the 50 states, `DC` (`"district of columbia"`), `PR` (`"puerto rico"`), and `VI` (`"virgin islands"`); other indexed names, including foreign provinces such as Piedmont, are sent lowercased as given. The postal-code map is not an exhaustive vocabulary. `location_state` rather than `location`, because `location` also matches city and county names: `fa=location:washington` returns D.C. papers and Washington-County papers in other states (`titanic` in 1912: 2,188 pages, 1,453 of them D.C.), `fa=location_state:washington` only Washington-state titles (477)
- `newspaper_title?: string` — filter to one newspaper, sent unchanged as `fa=partof_title:<value>`. LOC matches only the full catalog title with place and run, case-insensitively and without wildcards (`"new-york tribune (new york [n.y.]) 1866-1924"`: 440 pages for `titanic` in 1912; `"New-York Tribune"`: 0), so the description names a search result's `newspaper_title` as the source. Resolving a partial title is out of reach: a facets response lists only the top 10 titles in scope, and each lookup would cost an extra paced request. `include_facets` returns that top 10 as `newspaper_title_facets`, which is how a caller finds exact title values for a search. `libofcongress_get_newspaper_page` returns the display-cased short title, which does not work here. An empty result with a title filter carries a notice naming the filter and the exact-value requirement, since one response cannot tell a wrong title from a right one with no keyword hits
- `language?: string` — page language as LOC indexes it (`german`, `english`, `spanish`), trimmed (blank = unset), sent as `fa=language:<value>`. LOC matches it case-insensitively, and a bilingual page matches each of its languages. A value no page carries returns 0 pages with a notice naming it. Values come from `language_facets` or a row's `languages`
- A `state`, `newspaper_title`, or `language` value with `|` between other characters fails as `invalid_filter_value` before any request, and a `|` at either end is dropped, as on `libofcongress_search_items`; a `state` is cleaned before its postal code is read (`NY|` is New York). The filters are ANDed in one `fa` (state, newspaper title, language)
- `include_facets?: boolean` — default `false`; when true, the response adds `newspaper_title_facets`, `state_facets`, and `language_facets` (see Output)
- `limit?: number` — results per page, default 25, capped at 250 as in `libofcongress_search_items`.
- `page?: number` — 1-indexed page number

**Output:** Array of page results, each with `url` (pass to `libofcongress_get_newspaper_page`), `title` (page title/date), `description` (the opening ~500 characters of the page's OCR text), `date`, `states`, `newspaper_title`, and `languages`. Includes `total`, `page`, `pages`, and `has_next`; `effectiveSort` echoes the applied order on both surfaces. With `include_facets: true`, `newspaper_title_facets`, `state_facets`, and `language_facets` are LOC's top 10 values of each facet across every match, as `{ value, count }`; without it all three are absent and the request is `at=results,pagination`.

`languages` is the row's whole `language` list in LOC's order (a bilingual page lists each), absent when LOC sends none. Each entry is a value the `language` filter accepts.

Facets are opt-in. Why: on `/newspapers/` LOC's facet block is 35–40 KB per response, and only three of its lists are read. A facet `value` is the exact string its filter takes, passed unchanged, and its `count` is LOC's tally of pages under that value, not the total a filtered search reports.

`states` is the whole `location_state` facet in LOC's order, absent when LOC sends none. The facet is multi-valued — a title that relocated or is indexed against its circulation area lists several states (the Charleston, S.C. *Southern Christian advocate* carries `["georgia", "south carolina"]`) — so the output does not single one out as the place of publication, and `location` (cities, counties, "united states") never stands in. LOC does not project `place_of_publication` into `/newspapers/` results; `libofcongress_get_newspaper_page` returns it. The `state` input filter reads the same facet: `fa=location_state:<state>` matches a title indexed under that state among others.

**Errors:**
- `invalid_date` (ValidationError, non-retryable) — `date_start` or `date_end` names no calendar day: a month outside 01–12, or a day past the end of its month. Rejected before any request; the message names the field, the value, and why (`date_start ("1912-02-30") is not a calendar date: 1912-02 has 29 days.`), and `data` carries `field` and the value under the field's name. Recovery: correct the date, or drop its day or month part.
- `invalid_date_range` (ValidationError, non-retryable) — see `libofcongress_search_items` error above. Bounds compare normalized: a start counts as the first day of its precision and an end as the last, so `"1912-04"` to `"1912-04-16"` is valid and `"1912-05"` to `"1912-04-30"` is not.
- `invalid_filter_value` (ValidationError, non-retryable) — a `state`, `newspaper_title`, or `language` value has `|` between other characters; see `libofcongress_search_items` error above.
- `query_too_long` (ValidationError, non-retryable) — see `libofcongress_search_items` error above.
- `rate_limit_exceeded` (RateLimited, non-retryable for 1 hour) — see `libofcongress_search_items` error above.
- `server_busy` (RateLimited, retryable) — see `libofcongress_search_items` error above.
- `request_timed_out` (Timeout, retryable) — the Library of Congress did not answer within the call's 50-second budget. Recovery: retry this call once, unchanged; if it times out again, narrow the search with a tighter `date_start`/`date_end` range, a `state`, or a `newspaper_title`, then retry, and if a narrow search also times out, retry in a few minutes.
- `upstream_unavailable` (ServiceUnavailable) — see `libofcongress_search_items` error above.

**Empty results:** returned as success with `enrichment.notice` populated — the handler returns `{ items: [], total: 0, ... }` with a contextual recovery hint in `enrichment.notice` rather than throwing an error. The notice names the applied state, dates, `newspaper_title`, and `language`, and suggests removing the state or language filter. Out-of-range pages behave as described under `libofcongress_search_items`.

**Annotations:** `readOnlyHint: true`, `openWorldHint: true`

---

### `libofcongress_get_newspaper_page`

**Description:** Retrieve all or part of the text of one LOC page — a historical newspaper page, or a book or manuscript page — or, with `match`, only the passages around the caller's search terms, along with publication metadata and the `item_title` and `item_id` of the issue, book, or manuscript it belongs to, which `libofcongress_get_item` takes to list every page of the item. Pass the `url` field from a `libofcongress_search_newspapers` result, or a `pages[].page_url` from `libofcongress_get_item` (`has_text` true, or any page of a resource with `has_transcription` true) — do not construct this URL manually. The tool keeps its newspaper name: renaming it would break existing callers for no functional gain, and every newspaper-specific output field is optional and absent on book and manuscript pages. OCR quality varies by digitization batch and era — 19th-century and degraded materials may contain garbled text, which is surfaced as-is. When a page exists but has no digitized text, `ocr_available` is `false` and `ocr_text` is empty; this is a data property, not an error.

**Input:**
- `page_url: string` — the `url` field from a `libofcongress_search_newspapers` result or a `pages[].page_url` from `libofcongress_get_item`: `https://www.loc.gov/resource/<id>/?sp=N` (`https://www.loc.gov/resource/sn83045462/1905-03-15/ed-1/?sp=1`), or a bare resource URL. Before any request it is reduced to that form, and the output `page_url` is the reduced URL:

  | input | read as |
  |:--|:--|
  | `http://www.loc.gov/resource/…`, `https://loc.gov/resource/…`, `www.loc.gov/resource/…` | `https://www.loc.gov/resource/…` |
  | `…/resource/<lccn>/<date>/ed-N/seq-M/` | `https://www.loc.gov/resource/<lccn>/<date>/ed-N/?sp=M` |
  | `chroniclingamerica.loc.gov/lccn/<lccn>/<date>/ed-N/seq-M/`, `www.loc.gov/chroniclingamerica/lccn/…/seq-M/` | `https://www.loc.gov/resource/<lccn>/<date>/ed-N/?sp=M` |

  These are LOC's own redirects (`chroniclingamerica.loc.gov` 308s to `www.loc.gov/chroniclingamerica/`, which 301s to the `/resource/…?sp=M` page), applied locally so the request and the `sequence` read the page form. Only `sp` survives from the query: `q=` already broke the text service, and `fo=`/`at=` would collide with the projection the service appends; the fragment is dropped. Rejected (`invalid_page_url`): any other host, a port or userinfo, a dot segment or percent-escape in the path, a malformed `sp`, conflicting page numbers, and Chronicling America links that are not one page — an issue link without `seq-M`, `seq-M/ocr/`, and file links (`.pdf`, `.jp2`, `.json`). Matching is by anchored pattern on the caller's text rather than a URL parser, which would resolve `..`, `%2e%2e`, and backslashes before a check could see them.

  Each `sp` must identify the same page as every other `sp` and any `seq-M` path. A bare resource reads page one. Positive `segment_count` establishes `sequence: 1` for that link. If the count exceeds one, a notice explains the default and how to select another page. Without a count or selector the sequence stays unknown.
- `match?: string` — up to 200 characters; blank or whitespace-only is unset. Returns the passages around these terms instead of the whole page; see Match passages below. The `q=` a search result's `url` carries stays stripped rather than read as `match`: reading it would change the response of every existing call that passes a search URL, and the caller already holds the query.
- `match_offset?: number` — passages to skip, starting at zero. Pass `next_match_offset` with the same URL and terms.
- `match_limit?: number` — positive integer number of passages, default 10. Both passage controls are ignored without `match`.
- `text_offset?: number` — zero-based Unicode code point offset in the returned reading text, default 0.
- `text_limit?: number` — positive number of code points to return. Omit it to read through the end. A nonblank `match` replaces the text with passages, so combining it with either slice input fails before any request.

**Output:** `{ page_url, item_id, item_title, newspaper_title, date, states, place_of_publication, edition, sequence, segment_count, ocr_text, ocr_available, text_scope?, text_attribution?, text_total?, next_offset?, matches?, match_count?, next_match_offset? }` — `matches` and `match_count` only when `match` is set and text retrieval did not fail; a failed retrieval leaves both fields absent because the result is unknown. One request to `?fo=json&at=item,resource,fulltext_service` supplies everything: the top-level `fulltext_service` is the text-service URL for the requested `sp`, `resource` carries `segment_count` (pages in the issue or volume), `item` carries the item's identity and the publication metadata — `item_id` from `item.url` reduced by `normalizeItemId` (`https://www.loc.gov/item/mm77093930/` → `mm77093930`; a book or manuscript resource path does not name its item, so it cannot be parsed from `page_url`), falling back, when the item block carries no `url`, to a newspaper page's `<lccn>/<date>/ed-N` issue path and otherwise absent, and absent too when `item.url` is not an item link; `item_title` from `item.title`, decoded once like every catalog field, on every page type (the only title a book or manuscript page has, so `format()` heads those pages with it; `newspaper_title` keeps its newspaper-only meaning rather than standing in for a book title); `newspaper_title` from `item.newspaper_title[0]` (falling back to `item.partof_title[0]`), `states` from `item.location_state` (same shape as search), `place_of_publication` (e.g. `"Charleston, S.C."`), `edition` from `item.number_edition[0]`, and `date` from `item.date_issued`. The `resource` projection alone carries none of that metadata, which is why `at=resource` left it empty. Neither block carries the page's sequence, so `sequence` comes from the selected page or the first-page default above, and `date` falls back to the URL's date segment; a sparse or missing `item` block degrades to those fallbacks rather than an error. Every metadata field is absent, never an empty string, when LOC doesn't send it. By default, `ocr_text` is the full plain-text content for the page — OCR, or for crowd-transcribed manuscripts a volunteer transcription, or, under `text_scope: "document"`, the transcription of the whole document (see Text source); empty string when `ocr_available: false`, when the page is blank or its text could not be retrieved, and under `match`. `ocr_available` is whether the response carries `fulltext_service` or a document transcription; `false` when the page has no digitized text (image-only digitization batches — not all corpus pages have been OCR-processed). `ocr_text` may contain fragmented words, line-break artifacts, and misspellings inherent to historical OCR — do not attempt to repair.

**Reading in parts**

Either slice input selects part of the available page text or document transcription after extraction. `text_total` counts Unicode code points in the full text. An offset at or beyond the end returns an empty string with that total. While text remains, `next_offset` resumes on the same URL. The slices preserve whitespace and concatenate exactly. Both surfaces keep scope and attribution. A successful empty read has total zero. Image-only pages and failed reads omit lengths, since there is no retrieved text to measure.

Text source: `fulltext_service` answers `{ "<segment>": { "full_text": "…" } }` for newspaper, book, and manuscript pages alike. Only a non-empty string counts as a text service: manuscript and map pages without text of their own carry `"fulltext_service": {}` (`magbell.02800101/?sp=2`, which `libofcongress_get_item` lists with `has_text: false`). Unless the resource names a document transcription (below; that card's does), such a page reads as `ocr_available: false` with no text request and no notice, as a page without the key does. `resource.fulltext_file` is read only on a page with no text service, and only when it is a document transcription: an `https://tile.loc.gov/` URL with no port or credentials whose path ends `.xml` (see Document transcriptions below). Any other `fulltext_file` is not read. Why: on books and By the People manuscripts it is the whole volume's `text/plain` file — the same URL for every page, with no page markers (the 122-page diary's is 200 KB), so no window over it lines up with the requested page; on newspaper pages it is byte-identical to `fulltext_service` (checked on two batches, `sn83030214/1912-04-16/ed-1` page 1 and `sn93067777/1902-01-24/ed-2` page 2), so newspaper text is unchanged, and a newspaper's ALTO text-service URL carries `.xml` only in its query, which the path test does not take. A page with a text service of its own returns `text_scope: "page"`. A `full_text` that is exactly `[NO TEXT AVAILABLE FOR THIS PAGE]`, surrounding whitespace aside, is the service's placeholder for a page whose ALTO file holds no words (`gdcmassbookdig.storyofcaptainme00king/?sp=3`, which `libofcongress_get_item` lists with `has_text: true`), so it reads as empty `ocr_text` with the empty-page notice; text that merely contains it, or a different-case variant, is returned as sent. A text body that does not parse as that JSON (a plain-text file, truncated JSON) leaves `ocr_text` empty with a notice naming it unparseable, since a retry gets the same body; a text service that fails, runs out of budget, or answers with an HTML page (LOC's documented soft block under load) gets the retry notice.

Document transcriptions: some manuscripts and printed pamphlets LOC transcribed as one document, kept as a TEI (`<tei2>`) file on `tile.loc.gov` rather than as a text service per page: the Lincoln papers, Bell family papers, California Gold, the Rare Book printed ephemera (`rbpe`) and the African American Pamphlet Collection (`rbaapc`). `libofcongress_get_item` marks such a resource `has_transcription` by the same URL test, so the two never disagree; its pages list `has_text: false` yet read.
- **One extra request.** The file is one more `tile.loc.gov` request on these pages, off the `www.loc.gov` pacer and inside the same call budget as the page fetch. Only `<body>` is read (a pamphlet's `<front>` title page is not), only when the root element is `tei2`; no DTD or external entity is resolved. The reader is `teiReadingText` in `src/services/loc-api/tei-text.ts`.
- **Output.** `ocr_text` holds the reading text, paragraphs separated by a blank line. `text_scope` is `"document"`: the same text on every page of the document, since the file's page markers are too sparse to cut it by page, so a caller reads one page, not each. `text_attribution` is `resource.fulltext_attribution` when LOC sends one (the Lincoln papers: "Transcribed and annotated by the Lincoln Studies Center, Knox College. Galesburg, Illinois."), absent otherwise. `ocr_available` is `true` for either source; `text_scope` is absent when the page has no text. By default the transcription returns whole, with no cap, and `match` scans it unchanged like a page's text.
- **Size.** Measured 2026-11-13 over 40 of the largest candidates in the two Rare Book collections: the largest file, the 121-page report `rbaapc.01800`, is 442,359 bytes and reads as 232,514 characters, a 476 KB reply across both surfaces, the same on each of its pages; the largest manuscript found, the First Inaugural (`mal0773800`), reads as 21,361 characters. A `text_limit` of 20,000 splits that report into 12 parts. A `match` for `colony` returns 10 passages across 117 occurrences.
- **Handling by `<text type>`.** In a `<text type="manuscript">`, the editors' anchored notes (`<note anchor.ids>`), footnote numerals (`<anchor>`), and canceled wording (`<hi rend="other">`) are left out. In any other `<text>`, a printed publication, they are kept: they are the print's own footnotes and display type. Always dropped, with their content: `<teiheader>`, `<pageinfo>`, `<illus>`. `<lb/>` is a line break, `<hsep/>` a space, `<item>` a line break before it, and `<p>`, `<div>`, `<head>`, `<list>` set their content apart as a paragraph; any other element keeps its text.
- **Failures never fail the call.** A 404 or any other error status, an HTML body, a network fault, or an exhausted budget returns the page with `ocr_available: true`, empty `ocr_text`, and the retry notice; a body that is not `<tei2>`, or does not parse, gets the unparseable notice, since a retry returns the same file. Under `match` both leave `matches` and `match_count` absent. A cancelled call still rethrows. Notices under `text_scope: "document"` name the document and its transcription in place of the page and its OCR (retry, unparseable, empty, nothing-matched, and cut notices each have a document wording, in the tool definition).
- **`format()`.** Adds a `**Text scope:**` line (`page`, or `document (a transcription of the whole document, the same on every page)`) and a `**Text attribution:**` line when present.

Match passages: a dense page is large — `sn83030214/1912-04-16/ed-1/?sp=12` returns 50,241 characters of `ocr_text`, 53,205 bytes of `structuredContent` plus 50,486 of `content[]` text — and the search excerpt is the page opening, so finding the matching article meant reading all of it. `match` scans the fetched text in `src/services/loc-api/page-text-match.ts` and costs no request beyond the page and its text. Rules, and why:

- **Terms.** Whitespace-separated words are separate terms (an occurrence of any is a hit) and a double-quoted span is one phrase. This mirrors LOC: a quoted query means adjacency (`"titanic iceberg"`: 1 page on 1912-04-16) while LOC's own snippet service splits an unquoted query into separate highlighted terms, and its unquoted counts follow no boolean rule (`titanic iceberg` 166 > `iceberg` 151).
- **Literal, folded matching.** Each term matches case-insensitively as a substring of a folded copy of the text (lower-cased per UTF-16 unit, every whitespace run read as one space) with an offset map back to the original, by `indexOf`; no regex is built from caller text, so `a.*b`, `(`, and `[` match literally, and the scan is linear in page length for each term. Folding whitespace lets a phrase split across an OCR line break match (`"the titanic"` on page 1 of that issue: 22 occurrences, 2 across a line break). Line-end hyphens are not repaired: the New-York Tribune batch prints `?` for its hyphen (`con?\ndition`) while other batches have none, so no rule works across batches. Substring matching covers plurals (`iceberg` in `icebergs`); there is no stemming.
- **Passages.** 300 characters either side of each occurrence where available. Overlapping windows merge only while the passage stays within 1,200 characters, and passages never overlap: a window that cannot merge starts the next passage where the previous one's last occurrence ends, and an occurrence already inside the current passage adds none. Unbounded merging would let a page-wide term become one passage as long as the page; overlap would repeat text.
- **Passage windows.** `match_count` counts occurrences of every term, each found left to right without overlapping itself. A passage can contain several hits. Page reads return ten passages by default, with no cap on a positive safe-integer `match_limit`. `next_match_offset` counts passages, so callers can change the limit between reads. Each read fetches the text again.
- **First group.** When the occurrences need more than 10 passages, the term with the fewest occurrences on the page is covered first (ties by term order), each term's occurrences taken in page order while the passages stay within 10, so a common word fills only the slots the rarer terms leave; the passages still come out in page order. Why: callers pass their search query, and natural queries carry common words. In page order, `sinking of the titanic` on page 12 filled all 10 slots with "the" and "of" and showed neither of its 2 "titanic" occurrences; rarest first shows both. A term stops at its first occurrence that does not fit, which keeps the selection bounded by what 10 passages hold rather than by page length, and can leave a slot unused (that query returns 9 passages). The chosen occurrences are then laid out in page order, which gives each its full context; when that layout needs an 11th passage, because occurrences the selection found already inside a passage lengthen it, the selection's own passages, which hold every chosen occurrence, are returned instead. Without that fallback, `sinking of the titanic` on the 16 April 1912 Washington Herald front page (`sn83045433/1912-04-16/ed-1/?sp=1`) lost the last of its 5 "sinking"s.
- **Continuation.** Keep that selection in page order, even when it contains fewer than ten passages. Append the uncovered portions of remaining hits in page order without repeating source spans. A hit can straddle a passage boundary. Slice this ordering independently of the requested offset and limit. Item previews keep only the first group.
- **`ocr_text` is `""` under `match`** and stays a required string, so the output schema existing structured clients parse is unchanged. Without `match` (or with a blank one) the response carries no `matches` or `match_count` keys.
- **Notices.** A miss can reflect OCR errors, line breaks or looser catalog matching. When more passages follow, the notice gives the next offset. Past the end, it gives the available range. Image-only and successfully retrieved blank/placeholder pages return `matches: []` and `match_count: 0`. A retrieval miss omits both fields: no text was scanned, so a zero would be a false negative. Both branches keep their existing text-state notices, keyed on fetched text rather than the returned `ocr_text`.

Measured on that issue's pages: `match: "titanic"` on page 12 returns 2 passages in 1,664 bytes of `structuredContent` and 1,623 of `content[]` text, against 103,691 for the whole page across both surfaces; `the` on the same page, a page-wide term, returns 10 passages (9,226 bytes of `matches` and `match_count`) of 278 occurrences. The scan adds no request and under 1 ms of CPU on that 50,241-character page. Rejected: an `include_text` flag (the full page plus passages is larger than the call it replaces — omit `match` instead), and LOC's `relevant_snippet` service (`word_coordinates_url` on each search row with `&q=<query>&relevant_snippet=1`), which returns one ~600-character snippet per page from an undocumented parameter, at one tile.loc.gov request per search row.

**Errors:**
- `invalid_page_url` (ValidationError, non-retryable) — `page_url` is neither a loc.gov `/resource/` URL nor a Chronicling America page link ending `/ed-N/seq-M/`. Conflicting or malformed selectors also fail. Rejected before any request; `data` carries `field` and `received`. Recovery: pass a search result's `url` or a `pages[].page_url` as returned; a Chronicling America link must name one page.
- `invalid_match` (ValidationError, non-retryable) — a nonblank `match` contains no words or nonempty quoted phrases. Rejected before lookup.
- `mixed_text_modes` (InvalidParams, non-retryable) — both `match` and a text slice were requested. Omit `match` to read a slice or omit both `text_offset` and `text_limit` to find passages.
- `page_not_found` (NotFound) — the URL does not resolve to a valid LOC resource; the message names the URL. Recovery: get a fresh page URL — a `libofcongress_search_newspapers` result's `url` or a `pages[].page_url` from `libofcongress_get_item` — and pass it as returned; do not modify or guess page URLs.
- `rate_limit_exceeded` (RateLimited, non-retryable for 1 hour) — see `libofcongress_search_items` error above.
- `server_busy` (RateLimited, retryable) — see `libofcongress_search_items` error above.
- `request_timed_out` (Timeout, retryable) — the page fetch did not answer within the call's 50-second budget. Recovery: retry this call once, unchanged; if it times out again, retry in a few minutes. The page fetch and the OCR or transcription fetch share that one budget; a text fetch left without budget does not fail the call — the page returns with `ocr_available: true`, empty `ocr_text`, and a `notice` to retry.
- `upstream_unavailable` (ServiceUnavailable) — the page fetch failed; see `libofcongress_search_items` error above. An OCR or transcription fetch that fails the same way degrades to the same empty-text `notice` rather than failing the call.

**Annotations:** `readOnlyHint: true`, `openWorldHint: true`

---

### `libofcongress_search_subjects`

**Description:** Search Library of Congress Subject Headings (LCSH) by keyword. Returns authorized subject headings and their URIs, promoting an exact match from the first 50 results to the start; a partial word with no keyword match returns the headings that begin with it. Use the returned labels as the `subject` filter value in `libofcongress_search_items` — LCSH uses precise, standardized terms that differ from natural language (e.g., "World War, 1939-1945" not "World War II"; "Aerial photography" not "Photography, Aerial"). Running this tool before a subject-filtered `libofcongress_search_items` dramatically improves result quality.

**Input:**
- `query: string` — keyword or partial subject heading (e.g., "civil war", "immigration", "jazz"). Include a letter or number in any script, or use `*` to browse. A leading hyphen excludes a word (`-jazz`).
- `limit?: number` — maximum results to return, default 10. A value above 250 returns up to 250 headings with `enrichment.effectiveLimit: 250` and a notice. This cap matches id.loc.gov's page size.
- `offset?: number` — zero-based position in the matching entries, default 0; a nonnegative integer no greater than `Number.MAX_SAFE_INTEGER - 250`, so adding the page size and translating to the upstream position remain exact. Continue with the previous response's `next_offset`.

**Output:** `subjects` holds this page's records, each with `label` (the authorized heading, the hit's `aLabel` — use this in the `libofcongress_search_items` `subject` filter) and `uri` (stable LOC URI for the heading). `total` counts the headings returned on this page. Optional `next_offset` names the next position; it is absent on final and past-end pages. When another page follows, `enrichment.truncated` is set and the notice names the returned count, match count, current offset and continuation input. Sparse hits without a label or URI are omitted from `subjects`, but still consume an upstream position; upstream duplicates are preserved.

Search: `suggest2` with `searchtype=keyword`; tool offset 5 translates to upstream offset 6. An exact label (case-insensitive) within the initial 50 entries moves to the start before any page is sliced. Why 50: preserve exact-match discovery at small limits (`civil war` can rank its exact heading past the requested limit) while keeping one permutation independent of limit. Offsets inside that window fetch from the start; offsets at or beyond 50 fetch directly. A window crossing the upstream 250-entry page cap fetches its remaining raw suffix. This preserves contiguous positions across offsets and changed limits while the underlying upstream results remain unchanged; it does not create a snapshot of id.loc.gov.

A keyword search matches whole words, so a partial word (`aerial photog`) can report total `count: 0`; only that zero total triggers a left-anchored retry (the endpoint's default search type), at the same position. A past-end page retains its positive total and never switches searches. Every fetch, including a suffix and fallback, shares the call's 50-second budget and cancellation signal. A left-anchored hit can be a cross-reference whose `suggestLabel` is the variant (`Civil War Memorial (Portland, Me.) (USE Soldiers and Sailors Monument (Portland, Me.))`); `aLabel` is the authorized heading.

No per-heading item count: the upstream `count` tallies matching authority records, not LOC items, so it carries no research signal. A heading's real item count is `libofcongress_search_items`'s `total` with the heading in the `subject` filter.

**Errors:**
- `invalid_query` (ValidationError, non-retryable) — punctuation alone can act like a wildcard. Reject it locally except for `*`. Report the same reason for HTTP 400 on keyword, prefix or continuation requests. Supply a heading or keyword and remove standalone punctuation.
- `request_timed_out` (Timeout) — the subject heading service (`id.loc.gov`) did not answer within the call's 50-second budget. Recovery: retry in a few minutes; the subject heading service is responding slowly. `id.loc.gov` is a different host from `www.loc.gov`, so this tool is not on the request queue and has no `server_busy` or `rate_limit_exceeded` reason.
- `upstream_unavailable` (ServiceUnavailable) — the subject heading service could not be reached, or answered with an error status other than HTTP 400, HTML, or an unreadable body; the message names the service and any HTTP status. Recovery: retry in a few minutes.

**Empty results:** returned as success with `{ subjects: [], total: 0 }` and no `next_offset`. A query matching nothing carries the standardized-wording recovery hint; an offset at or beyond a positive match total carries a past-end notice directing the caller to offset 0. Either notice is combined with a limit-clamp disclosure when applicable.

**Annotations:** `readOnlyHint: true`, `openWorldHint: true`

---

### `libofcongress_browse_collections`

**Description:** List and browse the Library of Congress curated digital collections. Returns collection names, descriptions, item counts, and slugs. Optionally filter by keyword. Collections are curated subsets of the digital holdings — each has a specific focus (e.g., "Civil War Glass Negatives", "Baseball Cards", "WPA Posters"). Pass a returned slug to `libofcongress_search_items` as `collection_slug` to search inside one collection.

**Input:**
- `query?: string` — optional keyword to filter collections by name or description
- `limit?: number` — collections per page, default 25, capped at 1,000.
- `page?: number` — 1-indexed page number

**Output:** Array of collection summaries, each with `slug` (pass to `libofcongress_search_items` as `collection_slug`), `title`, `description`, `item_count`, and `url`. Includes `total` count. `slug` is the first path segment after `/collections/` in the collection's route — derived from the URL, not the title, which does not reliably match it ("Aaron Copland Collection" lives at `aaron-copland`). `item_count` comes from the upstream collection-level `count`.

**Errors:**
- `rate_limit_exceeded` (RateLimited, non-retryable for 1 hour) — see `libofcongress_search_items` error above.
- `server_busy` (RateLimited, retryable) — see `libofcongress_search_items` error above.
- `query_too_long` (ValidationError, non-retryable) — see `libofcongress_search_items` error above; the recovery names a few distinctive keywords.
- `request_timed_out` (Timeout, retryable) — the Library of Congress did not answer within the call's 50-second budget. Recovery: retry this call once, unchanged; if it times out again, retry with a more specific `query` keyword, or retry in a few minutes.
- `upstream_unavailable` (ServiceUnavailable) — see `libofcongress_search_items` error above.

**Empty results:** returned as success with `enrichment.notice` populated — the handler returns `{ collections: [], total: 0, ... }` with a contextual recovery hint in `enrichment.notice` rather than throwing an error. Out-of-range pages behave as described under `libofcongress_search_items`.

**Annotations:** `readOnlyHint: true`, `openWorldHint: true`

---

## Domain Mapping

| Noun | Operations | LOC Endpoint |
|:-----|:-----------|:-------------|
| Item | search, get-by-id | `/search/?fo=json`, `/{format}/?fo=json`, `/item/{id}/?fo=json` |
| Collection | list, search by name/subject | `/collections/?fo=json`, `/collections/{slug}/?fo=json` |
| Newspaper page (segment) | search with OCR, get-by-url | `/newspapers/?fo=json`, `/resource/{id}/?fo=json` |
| Subject heading | search, get authority record | `id.loc.gov/authorities/subjects/suggest2/`, `id.loc.gov/authorities/subjects/{id}.json` |

**Format endpoint slugs** (all accept `?fo=json&q=...`):
- `/newspapers/` — historical newspaper pages with OCR text
- `/photos/` — photographs, prints, drawings
- `/maps/` — cartographic materials
- `/manuscripts/` — manuscript and mixed materials
- `/audio/` — sound recordings
- `/film-and-videos/` — film and video
- `/books/` — books and printed material

**Facet filters** available on search endpoints:
- `original-format:{value}` — e.g., `photo,+print,+drawing`
- `location:{value}` — e.g., `oklahoma`, `washington+d.c.`; matches city and county names as well as states
- `location_state:{value}` — the state a newspaper title is indexed under, e.g., `washington`, `district+of+columbia`; the newspaper `state` filter uses it
- `subject:{value}` — e.g., `civil+war`; a lowercase heading component, never a full LCSH heading. Case-insensitive; terms joined with `|` are ANDed (`subject:dust storms|subject:oklahoma`)
- `contributor:{value}` — e.g., `rothstein,+arthur`
- `language:{value}`

**Date filter**: `dates={start}/{end}` appended to query (e.g., `dates=1918/1919`). `/newspapers/` also honors `YYYY-MM` and `YYYY-MM-DD` bounds (`dates=1912-04-15/1912-04-16`); `/search/` reads years only

---

## Workflow Analysis

### `libofcongress_search_newspapers` + `libofcongress_get_newspaper_page`

The newspaper research workflow is **two agent hops** — search, then get the page text (or only the passages around the query, with `match`). The text-service fetch happens inside `libofcongress_get_newspaper_page` and is invisible to the agent.

| Step | Tool | Action |
|:-----|:-----|:-------|
| 1 | `libofcongress_search_newspapers` | GET `/newspapers/?fo=json&q=...&dates=...&fa=location_state:...` — returns page segments with the opening ~500 characters of each page's OCR text in `description`, publication title, date, states, and a `url` field per result |
| 2 | `libofcongress_get_newspaper_page` | Receives the `url` from step 1, and the step-1 query as `match` to read only the passages around it. Internally: (a) GET resource endpoint (`/resource/{id}/?fo=json&at=item,resource,fulltext_service`) to obtain the page's `fulltext_service` URL and the issue's publication metadata, then (b) GET the text-services URL to fetch full OCR text (or, for a document transcription, its `tile.loc.gov` TEI file), scanned locally for `match`. Agent sees only the completed text or passages in the response, with the `item_id` that leads to the issue's other pages through `libofcongress_get_item`. |

**What is `page_url`?** A LOC resource URL with the page sequence, `https://www.loc.gov/resource/<id>/?sp=M`. Newspaper pages come from the `url` field of each `libofcongress_search_newspapers` result (`https://www.loc.gov/resource/<lccn>/<date>/ed-N/?sp=M`); any item's pages, newspaper, book, or manuscript, come from `pages[].page_url` on `libofcongress_get_item`. Do not construct this manually; pass a value as returned, or a Chronicling America page link, which the tool reads as the same URL.

**OCR text access via text-services** (internal to `libofcongress_get_newspaper_page`): the page response's top-level `fulltext_service` URL on `tile.loc.gov`, with any echoed `q=` stripped — rate limit 150 req/min (separate from main API limit). Returns JSON (`{ "<batch-key>": { "full_text": "..." } }`); the service reads `full_text`. This fetch stays off the `www.loc.gov` request queue but spends what the page fetch left of the call's budget. This URL is not surfaced to agents.

### `libofcongress_search_items` → `libofcongress_get_item`

Standard discovery-to-detail workflow:

| Step | Tool | Action |
|:-----|:-----|:-------|
| 1 | `libofcongress_search_items` | GET `/search/?fo=json&q=...&fa=original-format:...` — returns result summaries with `id` fields |
| 2 | `libofcongress_get_item` | GET `/item/{id}/?fo=json&at=item,resources,related_items` — returns full metadata, `subject_headings`, `subject_terms`, `rights_information`, `resources`, and a window of `pages`. With `match`, follow `next_match_offset` and pick a `text_matches[].page_url` for context. |
| 3 | `libofcongress_get_newspaper_page` | Receives a `pages[].page_url` with `has_text: true`, or any page of a resource with `has_transcription`, and returns the page text or document transcription. Use `next_offset` on the same URL to continue a partial read. |

---

## Design Decisions

### Unified search vs. format-specific tools

The idea doc proposed `loc_search_maps` and `loc_search_photos` as dedicated tools. Decision: **drop format-specific search tools in favor of one `libofcongress_search_items` with a `format` filter parameter**.

Rationale: The LOC API's format endpoints (`/photos/`, `/maps/`, etc.) use the same response shape and query parameters as `/search/` — they're just pre-filtered. Duplicating the tool for each format would add 5+ tools (photos, maps, manuscripts, audio, maps) with identical shapes. One tool with a `format` enum is equivalent and cuts surface area. The tradeoff is slightly less discoverability, but the format descriptions make the filter obvious.

Exception: `libofcongress_search_newspapers` stays as a dedicated tool. Newspaper search has meaningfully different parameters (state, newspaper title, strong date-range focus) and the OCR text in results is the domain's killer feature. It warrants its own description and separate tool to signal that workflow clearly.

### The general search is named `libofcongress_search_items`

Every tool name carries an object, so the general search sits beside `libofcongress_search_newspapers` and `libofcongress_search_subjects` as `libofcongress_search_items`. A bare search verb would leave "search what?" unanswered, and a caller reading `tools/list` could not tell which of the three searches is the general one. `_items` matches the `libofcongress_get_item` hop its results feed. `_collections` was rejected because `libofcongress_browse_collections` lists collections themselves, which is also why the display title is `Search LOC Items`. The earlier unscoped name was dropped without an alias.

### Chronicling America standalone API

The old `chroniclingamerica.loc.gov/search/pages/results/` endpoint returns 404 as of 2026 — that subdomain redirects to `www.loc.gov/chroniclingamerica/` and then to `/collections/chronicling-america/`. All newspaper content (including OCR text) is now served through the main LOC JSON API via `/newspapers/`. **No separate Chronicling America API integration needed.**

### Subject headings as a tool, not a filter mechanism

`libofcongress_search_subjects` exists as a standalone tool rather than just a hint in `libofcongress_search_items` parameter descriptions. Rationale: LCSH is a controlled vocabulary with ~300,000 headings — agents can't guess the exact spelling. Finding the right heading before searching dramatically improves result quality. The tool's output (subject URIs and labels) feeds directly back as `fa=subject:...` filter values in `libofcongress_search_items`. This chain ("find the heading, then filter by it") is a first-class workflow worth exposing.

### No collection-browsing detail tool

The design considered a `loc_get_collection` tool for detailed collection metadata. Dropped — `libofcongress_browse_collections` returns collection descriptions and item counts inline, and items within a collection are searchable via `libofcongress_search_items`'s `collection_slug` filter. A separate detail-fetch tool would add a round trip without material gain.

### Collection scoping routes through the collection endpoint, not a facet

An earlier iteration of this document claimed collection scoping worked by passing the slug as a `partof` facet (`fa=partof:{slug}`) on `/search/`. It does not — that request returns zero results. The mechanism that works is LOC's own `/collections/{slug}/` endpoint, which accepts the same query string as `/search/` and returns the same `results[]`/`pagination` envelope, so it needed no new parsing path. Hence `collection_slug` as one additive parameter on `libofcongress_search_items` rather than a second search tool.

Within a collection, `format` becomes an `original-format` facet: photo → `photo, print, drawing`, manuscript → `manuscript/mixed material`, audio → `sound recording`, film → `film, video`, notated-music → `notated music`; map, newspaper and book retain their names. This combines both constraints in one request. Without a collection, the format endpoint remains the route. A collection's descriptive record can itself match the format facet and is retained, like every upstream result.

An unrecognized slug 404s upstream, which surfaces as `collection_not_found` naming the slug and pointing back at `libofcongress_browse_collections`. Slugs are not pre-validated with an extra request: the 404 already carries the signal, and a speculative round trip would spend the rate-limit budget to learn nothing new.

That signal is only unambiguous on page 1. LOC also answers a page past the end of a valid collection's results with 404, with the same body, so on `page > 1` the page number is the only thing separating the two cases. Page 1 of a real endpoint never 404s (an empty result set is a 200), so a 404 there means the slug is wrong; on a later page the server reads the 404 as out of range and returns the notice, which points the caller back to page 1, where a bad slug fails with `collection_not_found`. Resolving the ambiguity on the later page would take a second request, and the rate limit rules that out.

### One request queue in front of `www.loc.gov`

Every `www.loc.gov` request goes through one framework `createPacer`: a first-in-first-out queue whose `minStartGapMs` is `LOC_REQUEST_DELAY_MS`, plus a `{ requests: 20, perMs: 60_000 }` window. Why: a spacing check that reads the time of the last request releases concurrent callers together, and one parallel burst past 20 per minute blocks every `www.loc.gov` tool for an hour. The window holds LOC's documented ceiling whatever the delay is set to, and the gap stops the window from admitting all 20 starts in one millisecond.

- The pacer runs inside each retry attempt, so a retry re-queues and is paced like any other request.
- The 1-hour block is checked when a call arrives, so a call made during the block fails with `rate_limit_exceeded` without queueing, and again when its queued request is dispatched, so callers already waiting when a 429 lands fail the same way and send nothing.
- Queue wait is charged to the call's budget: a caller may wait only for the budget left minus a 30-second reserve for the request itself. One the queue cannot start in time is shed at once as `server_busy` with `retryAfter`. Why: a shed is local backpressure that clears in seconds, so it gets its own retryable reason rather than the hour-long `rate_limit_exceeded`.
- A soft block pauses `www.loc.gov` requests for 60 seconds, checked at the same two points as the 1-hour block, so arriving and queued callers fail as `upstream_unavailable` with `retryAfter` and send nothing. A soft block is a response carrying `cf-mitigated: challenge` on any status (the Cloudflare challenge `www.loc.gov` actually serves is a 403 `text/html` "Just a moment..." page) or a 2xx with an HTML body (LOC's documented "HTML pages with CAPTCHAs"). It is checked after the 429, 404, search 414, and out-of-range (a 400 past the retrieval ceiling) branches, so those are unchanged, and a plain 403 or 5xx triggers no pause. Only a plain item 503 gets a recheck. A 400 within the ceiling is no out-of-range branch: one carrying the challenge header is a soft block like any other status, and one without it fails as `upstream_unavailable`. Why 60 s: LOC names no pause length and its limits are per minute, so one minute clears any window, and a persisting challenge costs at most one request a minute. Why not the pacer's `cooldown`: it reacts only to a `RateLimited` error, which every handler relabels as the hour-long `rate_limit_exceeded`, and callers shed behind its gate would get `server_busy`'s "send calls one at a time" advice. The deadline is a `LocApiService` field, not module state, so a re-initialized service starts unpaused.
- `id.loc.gov` and the `tile.loc.gov` OCR, transcription and book derivative fetches stay off it, the pause included: different hosts under different limits.

### One 50-second budget per tool call

Each tool call gets one wall-clock budget of 50 seconds (`LOC_CALL_BUDGET_MS`), started at service-method entry and shared by every leg: queue wait, each attempt including its body read, retry backoff, and any OCR, transcription or book derivative fetches. Why: the MCP TypeScript SDK client gives up at 60 seconds, and a fixed per-request timeout retried several times (formerly 30 s × 4 attempts, about two minutes) outlasts it, so the caller saw only the client's own `Request timed out` and no recovery. With one budget, an attempt may run until the budget ends, and expiry ends the retry ladder instead of re-sending the query.

- Expiry surfaces as `request_timed_out`, declared retryable on the six `www.loc.gov` definitions (five tools' errors and the item resource; `libofcongress_search_subjects` on `id.loc.gov` is unchanged). Its recovery leads with one unchanged retry, since a repeat of a slow request can return faster, then a tool-specific step (how to narrow that tool's request). The message names the upstream only, never a URL or host.
- The response body is read under the same budget, so a body that stalls after its headers is aborted.
- Raw network faults (socket reset, DNS failure) retry while budget remains. Item lookup alone rechecks a plain HTTP 503 once through the pacer. Other 5xx responses, 429s and soft blocks fail immediately. Exhausted network retries and unreadable JSON responses fail as `upstream_unavailable`, with transport details confined to the error cause.
- A caller cancel stays a cancel, never a timeout.

### Page sizes and strict validation

The four list tools accept positive safe integers for `limit`. Item and newspaper searches serve up to 250 results. Larger searches can run past the request budget. Collection browsing serves up to 1,000 records, and `libofcongress_get_item` can list up to 1,000 pages with `page_limit` from the inventory already fetched. Subject search keeps its 250-heading cap. Page counts, `has_next`, the retrieval ceiling and heading continuation use the served size. Keep the same served size across numbered pages.

By default the handler clamps before lookup, records the clamp in a log and counter, and reports `effectiveLimit` or `effectivePageLimit` on both surfaces alongside any other notices. With `LOC_CLAMP_LIMITS=false`, over-cap requests fail before lookup with `limit_exceeded` (ValidationError). Request the cap or less.

### No LC Linked Data authority record detail

The `id.loc.gov/{id}.json` endpoint returns JSON-LD with full authority structure (broader terms, variant labels, classification codes). This is genuinely useful for semantic discovery — but the JSON-LD is verbose and complex to parse. Decision: **exclude for v0.1**. `libofcongress_search_subjects` returns labels and URIs; that's enough to fuel `libofcongress_search_items` filters. The authority detail tool can be added if demand emerges.

### No audio/video content

Sound recordings and films return metadata only (title, contributors, subjects, dates). No audio/video binary streaming — agents can't consume it, and the `audio` and `video` links in `resources`, one for every side or reel, are sufficient for human followup. No special handling needed; these items appear in `libofcongress_search_items` results with their metadata.

---

## Known Limitations

- **OCR quality is variable.** Historical newspaper OCR can be garbled, especially for 19th-century papers or degraded materials. Fragments like `"Hil_e"` and `"Alubumt"` appear in real results. The server surfaces text as-is.
- **Rate limit is tight.** 20 req/min on the main LOC API means multi-step workflows (search → item → item → item) hit limits quickly. `www.loc.gov` requests start at least ~3.1 s apart in arrival order, so parallel calls queue rather than run together, and a call that would wait past its budget fails as `server_busy`. Agents should prefer broader searches over repeated narrow ones, and call one at a time.
- **Chronicling America search parameters**: the old API had precise `andtext`/`ortext` Boolean controls. The `/newspapers/` endpoint uses the standard LOC `q` full-text search, which is less precise. Boolean operators are not documented as supported.
- **Deep pagination cap**: result sets with >100,000 items cannot be fully paginated. LOC recommends facet-based decomposition. For the server's typical use cases (topic-specific searches with date/location filters), this cap is rarely hit.
- **Photo/print/drawing search**: the Prints and Photographs Online Catalog (`www.loc.gov/pictures/`) does not respond to the JSON API pattern. Photos are searchable via `/photos/?fo=json` but that endpoint wraps the digitized-photos collection, not the full P&P catalog. ~164,000 digitized photos vs. millions in the full catalog.

---

## API Reference

### LOC JSON API

Base pattern: `https://www.loc.gov/{endpoint}/?fo=json&{params}`

**Search parameters:**
- `q={keyword}` — full-text search across metadata and available text
- `fa={filter}:{value}` — facet filter; multiple via `|`
- `dates={start}/{end}` — date range filter (e.g., `dates=1918/1919`); `/newspapers/` honors `YYYY-MM` and `YYYY-MM-DD` bounds, `/search/` years only
- `c={n}` — results per page (default 25, max recommended 1000)
- `sp={n}` — page number (1-indexed)
- `sb={field}` — sort: `date`, `date_desc`, `title_s`, `title_s_desc`
- `at={attributes}` — subset response (e.g., `at=results,pagination`); `facets` adds the top 10 values of each of ten facet types (subject, location, partof, contributor, language, original-format, online-format, dates, digitized, access-restricted), each with `value`, `count`, `title`, and `on`/`off`/`not` links

**Format slugs:** `newspapers`, `photos`, `maps`, `manuscripts`, `audio`, `film-and-videos`, `books`, `notated-music`

**Item endpoint:** `https://www.loc.gov/item/{id}/?fo=json&at=item,resources,related_items`

**Resource endpoint:** `https://www.loc.gov/resource/{id}/?fo=json&at=item,resource,fulltext_service` — `resource` alone carries only the resource pointers (`fulltext_file`, `segment_count`, `image`, `pdf`, IIIF manifest); `item` adds the publication metadata; `fulltext_service` is the text-service URL for the requested `sp`

**Error shape** (404): `{ "exception": "not found", "status": "not found", ... }` — HTTP 404 with JSON body.

### LC Linked Data

**Subject suggest:** `https://id.loc.gov/authorities/subjects/suggest2/?q={term}&searchtype=keyword&count={n}&offset={one_based_position}`
- Scoped to the subjects scheme by path; every hit is an `/authorities/subjects/` record
- `searchtype=keyword` ranks by relevance (`sortmethod: rank`); omitting it searches left-anchored, sorted alphabetically
- `count` is the page size (upstream maximum 250); `offset` is 1-based
- Response shape: `{ q, count, pagesize, start, sortmethod, searchtype, directory, hits[] }` — `count` is the total number of matching authority records; each hit carries `suggestLabel`, `aLabel` (the authorized heading), `uri`, `token`, `rank`, and a `more` block (variant labels, broader terms, collections)
- About 1.2 KB per hit

**Rate limits:** None published. Polite use recommended.
