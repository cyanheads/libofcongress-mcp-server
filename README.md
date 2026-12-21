<div align="center">
  <h1>@cyanheads/libofcongress-mcp-server</h1>
  <p><b>Search LOC digital collections, browse Chronicling America newspapers with full OCR text, and look up LC Subject Headings via MCP. STDIO or Streamable HTTP.</b>
  <div>6 Tools • 1 Resource • 1 Skill</div>
  </p>
</div>

<div align="center">

[![Version](https://img.shields.io/badge/Version-0.6.5-blue.svg?style=flat-square)](./CHANGELOG.md) [![License](https://img.shields.io/badge/License-Apache%202.0-orange.svg?style=flat-square)](./LICENSE) [![Docker](https://img.shields.io/badge/Docker-ghcr.io-2496ED?style=flat-square&logo=docker&logoColor=white)](https://github.com/users/cyanheads/packages/container/package/libofcongress-mcp-server) [![MCP SDK](https://img.shields.io/badge/MCP%20SDK-^2.6.0-green.svg?style=flat-square)](https://modelcontextprotocol.io/) [![npm](https://img.shields.io/npm/v/%40cyanheads%2Flibofcongress-mcp-server?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/package/@cyanheads/libofcongress-mcp-server) [![TypeScript](https://img.shields.io/badge/TypeScript-^7.1.2-3178C6.svg?style=flat-square)](https://www.typescriptlang.org/) [![Bun](https://img.shields.io/badge/Bun-v1.4.4%2B-blueviolet.svg?style=flat-square)](https://bun.sh/)

</div>

<div align="center">

[![Install in Claude Desktop](https://img.shields.io/badge/Install_in-Claude_Desktop-D97757?style=for-the-badge&logo=anthropic&logoColor=white)](https://github.com/cyanheads/libofcongress-mcp-server/releases/latest/download/libofcongress-mcp-server.mcpb) [![Install in Codex](https://img.shields.io/badge/Install_in-Codex-000000?style=for-the-badge&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyByb2xlPSJpbWciIHZpZXdCb3g9IjAgMCAyNCAyNCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48dGl0bGU%2BT3BlbkFJPC90aXRsZT48cGF0aCBmaWxsPSJ3aGl0ZSIgZD0iTTIyLjI4MTkgOS44MjExYTUuOTg0NyA1Ljk4NDcgMCAwIDAtLjUxNTctNC45MTA4IDYuMDQ2MiA2LjA0NjIgMCAwIDAtNi41MDk4LTIuOUE2LjA2NTEgNi4wNjUxIDAgMCAwIDQuOTgwNyA0LjE4MThhNS45ODQ3IDUuOTg0NyAwIDAgMC0zLjk5NzcgMi45IDYuMDQ2MiA2LjA0NjIgMCAwIDAgLjc0MjcgNy4wOTY2IDUuOTggNS45OCAwIDAgMCAuNTExIDQuOTEwNyA2LjA1MSA2LjA1MSAwIDAgMCA2LjUxNDYgMi45MDAxQTUuOTg0NyA1Ljk4NDcgMCAwIDAgMTMuMjU5OSAyNGE2LjA1NTcgNi4wNTU3IDAgMCAwIDUuNzcxOC00LjIwNTggNS45ODk0IDUuOTg5NCAwIDAgMCAzLjk5NzctMi45MDAxIDYuMDU1NyA2LjA1NTcgMCAwIDAtLjc0NzUtNy4wNzI5em0tOS4wMjIgMTIuNjA4MWE0LjQ3NTUgNC40NzU1IDAgMCAxLTIuODc2NC0xLjA0MDhsLjE0MTktLjA4MDQgNC43NzgzLTIuNzU4MmEuNzk0OC43OTQ4IDAgMCAwIC4zOTI3LS42ODEzdi02LjczNjlsMi4wMiAxLjE2ODZhLjA3MS4wNzEgMCAwIDEgLjAzOC4wNTJ2NS41ODI2YTQuNTA0IDQuNTA0IDAgMCAxLTQuNDk0NSA0LjQ5NDR6bS05LjY2MDctNC4xMjU0YTQuNDcwOCA0LjQ3MDggMCAwIDEtLjUzNDYtMy4wMTM3bC4xNDIuMDg1MiA0Ljc4MyAyLjc1ODJhLjc3MTIuNzcxMiAwIDAgMCAuNzgwNiAwbDUuODQyOC0zLjM2ODV2Mi4zMzI0YS4wODA0LjA4MDQgMCAwIDEtLjAzMzIuMDYxNUw5Ljc0IDE5Ljk1MDJhNC40OTkyIDQuNDk5MiAwIDAgMS02LjE0MDgtMS42NDY0ek0yLjM0MDggNy44OTU2YTQuNDg1IDQuNDg1IDAgMCAxIDIuMzY1NS0xLjk3MjhWMTEuNmEuNzY2NC43NjY0IDAgMCAwIC4zODc5LjY3NjVsNS44MTQ0IDMuMzU0My0yLjAyMDEgMS4xNjg1YS4wNzU3LjA3NTcgMCAwIDEtLjA3MSAwbC00LjgzMDMtMi43ODY1QTQuNTA0IDQuNTA0IDAgMCAxIDIuMzQwOCA3Ljg3MnptMTYuNTk2MyAzLjg1NThMMTMuMTAzOCA4LjM2NCAxNS4xMTkyIDcuMmEuMDc1Ny4wNzU3IDAgMCAxIC4wNzEgMGw0LjgzMDMgMi43OTEzYTQuNDk0NCA0LjQ5NDQgMCAwIDEtLjY3NjUgOC4xMDQydi01LjY3NzJhLjc5Ljc5IDAgMCAwLS40MDctLjY2N3ptMi4wMTA3LTMuMDIzMWwtLjE0Mi0uMDg1Mi00Ljc3MzUtMi43ODE4YS43NzU5Ljc3NTkgMCAwIDAtLjc4NTQgMEw5LjQwOSA5LjIyOTdWNi44OTc0YS4wNjYyLjA2NjIgMCAwIDEgLjAyODQtLjA2MTVsNC44MzAzLTIuNzg2NmE0LjQ5OTIgNC40OTkyIDAgMCAxIDYuNjgwMiA0LjY2ek04LjMwNjUgMTIuODYzbC0yLjAyLTEuMTYzOGEuMDgwNC4wODA0IDAgMCAxLS4wMzgtLjA1NjdWNi4wNzQyYTQuNDk5MiA0LjQ5OTIgMCAwIDEgNy4zNzU3LTMuNDUzN2wtLjE0Mi4wODA1TDguNzA0IDUuNDU5YS43OTQ4Ljc5NDggMCAwIDAtLjM5MjcuNjgxM3ptMS4wOTc2LTIuMzY1NGwyLjYwMi0xLjQ5OTggMi42MDY5IDEuNDk5OHYyLjk5OTRsLTIuNTk3NCAxLjQ5OTctMi42MDY3LTEuNDk5N1oiLz48L3N2Zz4%3D)](https://developers.openai.com/codex/mcp) [![Install in GitHub Copilot](https://img.shields.io/badge/Install_in-GitHub_Copilot-000000?style=for-the-badge&logo=githubcopilot&logoColor=white)](https://vscode.dev/redirect?url=vscode:mcp/install?%7B%22name%22%3A%22libofcongress-mcp-server%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40cyanheads%2Flibofcongress-mcp-server%22%5D%7D)

[![Framework](https://img.shields.io/badge/Built%20on-@cyanheads/mcp--ts--core-67E8F9?style=flat-square)](https://www.npmjs.com/package/@cyanheads/mcp-ts-core)

</div>

<div align="center">

**Public Hosted Server:** [https://libofcongress.caseyjhand.com/mcp](https://libofcongress.caseyjhand.com/mcp)

</div>

---

## Overview

Library of Congress digital collections, Chronicling America historic newspapers, and LC Subject Headings. Search items and newspaper pages, read full metadata and OCR text, resolve subject terms, and browse curated collections.

### Tools

| Tool | Description |
|:-----|:------------|
| `libofcongress_search_items` | Search LOC digital collections by keyword with format, date range, subject, location, contributor, and collection filters. |
| `libofcongress_get_item` | Retrieve item metadata, digital resources and a page inventory. Find passages across searchable book pages. |
| `libofcongress_search_newspapers` | Search historical newspaper pages in the Chronicling America corpus, with an excerpt of each page's opening OCR text. |
| `libofcongress_get_newspaper_page` | Read a newspaper, book or manuscript page or a document transcription in full, in parts, or around a search term. |
| `libofcongress_search_subjects` | Search Library of Congress Subject Headings (LCSH) by keyword. |
| `libofcongress_browse_collections` | List and browse LOC curated digital collections, optionally filtered by keyword. |

### Resources

| Resource | Description |
|:-----|:------------|
| `libofcongress://item/{+item_id}` | LOC digital item metadata by ID — stable URI for injecting item context into agent conversations. |

All resource data is also reachable via `libofcongress_get_item`. Use `libofcongress_search_items` to discover item IDs first.

### Research guide

[`libofcongress-guide`](skills/libofcongress-guide/SKILL.md) covers identifier chains, OCR uncertainty, research coverage, and collection, newspaper, book, and manuscript workflows. It ships with plugin, npm, Docker, and MCPB installs and is also available through MCP skill discovery and resource reads.

## Capability reference

Use `q`, `keyword`, or `keywords` for `query` on the four tools that accept it. Newspaper searches also accept `date1` or `start_date` for `date_start` and `date2` or `end_date` for `date_end`. Item lookups accept `id` for `item_id` and page reads accept `url` for `page_url`. Send only one name for each input.

By default, a request above a page cap returns the capped window with a notice and `effectiveLimit` (`effectivePageLimit` for `page_limit`). Keep that size on subsequent pages. Set `LOC_CLAMP_LIMITS=false` to reject over-cap requests before lookup.

### `libofcongress_search_items` <sub>tool</sub>

- Filters: eight material formats (`photo`, `map`, `newspaper`, `manuscript`, `audio`, `film`, `book`, `notated-music`), inclusive year range (`date_start`/`date_end` take integer years `0–9999`; `> 9999` and `date_end < 0` fail as `invalid_date_range`, and `date_start < 0` clamps to `0000` with a notice because LOC cannot filter BCE years), `subject` (an LCSH heading from `libofcongress_search_subjects` or a facet term; folds typographic dashes before splitting — em dashes and spaced en dashes to `--`, other dashes to `-` — keeps curly right apostrophe `’` unchanged with a notice naming the straight-apostrophe form, and emits a notice with the toggled-period alternate when a comma-separated term ends in one of the 58 US/Canada abbreviated places, with `Del.`, `Miss.`, `Mo.`, and `Tex.` triggering only when dotted), location, `contributor` (a name as LOC indexes it, without dates or roles), and `collection_slug` (from `libofcongress_browse_collections` or `libofcongress_get_item`'s `collections[].slug`, combinable with `format`). Typographic double quotes (curly quotes, guillemets, fullwidth) fold to ASCII `"` on `query`; apostrophes and dashes in `query`, and `location`/`contributor`/`collection_slug` filters stay unchanged. Pages default to 25 results and hold up to 250
- Use `query: "*"` to browse without a keyword. `sort` accepts `relevance` (default), `date` (oldest first), or `date_desc` (newest first); `effectiveSort` echoes the order LOC applies before pagination
- Each result carries `date` as LOC catalogs it and `is_item`: `true` for catalog items whose `id` resolves via `libofcongress_get_item`, `false` for other resources. `is_item: true` rows carry optional `page_total` (total pages across `url`-bearing resources, matching `libofcongress_get_item`; absent for non-items or when unavailable). Newspaper rows include `page_url` for `libofcongress_get_newspaper_page`; retired catalog links carry `link_notice` and retain their original URL. Other non-item rows can be opened at `url`. `contributor_terms` lists the contributors LOC credits a row with, in the form the `contributor` filter accepts
- `include_facets: true` adds `subject_facets`, `location_facets`, and `contributor_facets` (LOC's top 10 terms in each), plus `format_facets` and `date_facets`. Use a bucket's `format` key or its `date_start` and `date_end` years when provided. A record can count in several date bands. Monthly bands have no year bounds. Facets cost extra search time and default to off
- A zero-result notice names the subject terms, location, and contributor applied. Use a returned collection slug. `.` and `..` fail as `invalid_collection_slug`
- A partial response with rows sets `partial: true` with a notice (mentioning facet counts only when `include_facets: true`, and omitting any facet list LOC dropped). A partial response with zero rows on any page fails as `incomplete_results` (`ServiceUnavailable`, `retryable: true`, single request, no auto-retry)
- A subject, location, or contributor value with `|` inside it is rejected as `invalid_filter_value` (a `|` at either end is dropped); a query LOC refuses as too long fails as `query_too_long`

---

### `libofcongress_get_item` <sub>tool</sub>

- Takes a search result's `id` (simple or multi-segment, e.g. `sn95047246/1935-09-05/ed-1`), a loc.gov item link, or an `lccn.loc.gov` permalink; any other URL is rejected as `invalid_item_id` before any request
- Returns the `imprint`, contributors with roles and `contributor_terms` (the names the search `contributor` filter accepts), LCSH `subject_headings`, `subject_terms` (the lowercase terms the search `subject` filter accepts), notes, summary, languages, locations, `rights_information` as plain text, physical description, call number, former IDs, `reproduction_numbers` (`string[]`, empty when absent), `collections` (`[{ slug, title }]`, empty when absent), formats, and `access_restricted`; fields absent upstream are omitted
- `call_number` and `physical_description` retain every entry in catalog order, joined with ` | `. Search results and item records preserve the precision of each end of a compact date range, such as `1860/1942`
- To find pages that mention a term, pass `match` with the same syntax as a page search. For example, `{"item_id":"28029803","match":"gettysburg"}` searches the book independently of `page_offset`. Each entry in `text_matches` gives the page URL, sequence, hit count and passages. Follow `next_match_offset` as `match_offset` for the next ten matching pages
- `match_count` and `match_page_total` cover only the pages scanned. If no pages could be searched, the match fields are absent. After an interruption, follow the retry offset in the notice. If an earlier volume failed, restart at zero for full coverage because new matches can shift later offsets
- `resources` lists every digital resource with its optional `caption`, page count, `image`, `pdf`, `audio` (MP3), `video` (MP4), and `download_restricted`; a recording, tape side, or film reel LOC sends with only its media file has no `url` and no pages. `has_transcription` marks a resource whose document has one transcription, which `libofcongress_get_newspaper_page` returns for any of its pages (or its resource `url` when it has no listed pages); when `match` skips a `has_transcription` resource (including an unpaged one), the skip notice names that `libofcongress_get_newspaper_page` URL. `pages` lists 50 pages at a time by default (`page_offset`, `page_limit`, `page_total`, `next_page_offset`; up to 1,000 per call), each with a `page_url` for `libofcongress_get_newspaper_page`. `has_text` means LOC lists a text file. If the page URL fails, use `include_files: true` to look for a `.txt` download

---

### `libofcongress_search_newspapers` <sub>tool</sub>

- Use `query: "*"` to browse within filters. For example, `{"query":"*","lccn":"SN 88-085488","date_start":1908,"date_end":1909}` browses the Pullman Herald
- Filter by Library of Congress Control Number (`lccn`) alone or together with an exact `newspaper_title`. Both must match when supplied. Copy the optional `lccn` from a newspaper result. Spaces and case are ignored, and a hyphenated serial is padded to six digits. A blank or malformed value fails with `invalid_lccn`
- Filters: keyword (typographic double quotes — curly quotes, guillemets, fullwidth — fold to ASCII `"` on `query`; apostrophes, dashes, and other filters stay unchanged), inclusive date range down to the day (`date_start`/`date_end` take an integer year `0–9999` or a `YYYY`, `YYYY-MM`, or `YYYY-MM-DD` string; integer years `> 9999` and `date_end < 0` fail as `invalid_date_range` — put BCE periods in `query` — and `date_start < 0` clamps to `0000` with a notice), indexed state/province (full name or supported US postal code), `city` (`location_city`), `county` (`location_county`), newspaper title (the exact `newspaper_title` of a search result), `language` (as LOC indexes it, e.g. `german`; a bilingual page matches each of its languages), and `ethnic_press` (`subject_ethnicity`, distinct from `language`). `city`, `county`, and `ethnic_press` pass through trimmed and verbatim (no `"county"` rewriting or abbreviation expansion). Pages default to 25 results and hold up to 250
- `sort` accepts `relevance` (default), `date` (oldest first), or `date_desc` (newest first); `effectiveSort` echoes the applied order
- Each result carries the opening ~500 characters of the page's OCR text, `states`, `cities`, `counties`, `languages`, `ethnic_press`, and the `url` that `libofcongress_get_newspaper_page` takes verbatim
- `include_facets: true` adds `newspaper_title_facets`, `state_facets`, `city_facets`, `county_facets`, `language_facets`, and `ethnic_press_facets` (LOC's top 10 values across all matches, each with LOC's page count), the values the `newspaper_title`, `state`, `city`, `county`, `language`, and `ethnic_press` filters accept unchanged; off by default since LOC's facet block is large. A partial response with rows sets `partial: true` with a notice (mentioning facet counts only when `include_facets: true`, and omitting any facet list LOC dropped); a partial response with zero rows on any page fails as `incomplete_results` (`ServiceUnavailable`, `retryable: true`, single request, no auto-retry). For these six filters, edge pipes and spaces are trimmed. Interior pipes and pipe-only values fail with `invalid_filter_value`. A query LOC refuses as too long fails as `query_too_long`
- The excerpt shows the opening lines. Pass a search term as `match` to `libofcongress_get_newspaper_page` for passages. Omit `match` when browsing because `match: "*"` looks for a literal asterisk

---

### `libofcongress_get_newspaper_page` <sub>tool</sub>

- Use the `url` from a `libofcongress_search_newspapers` result, a `page_url` (or an unpaged `has_transcription` resource `url`) from `libofcongress_get_item`, or a Chronicling America page link. Other hosts, malformed paths and invalid or conflicting `sp` or `seq-N` selectors fail as `invalid_page_url` before any request
- Bare LOC resource links read the first page. When LOC supplies a positive page count, `sequence` is 1. For multiple pages, a notice explains how to select a different page
- Returns the page's text as `ocr_text` with `newspaper_title`, `date`, `place_of_publication`, `states`, `edition`, `sequence`, `segment_count`, `item_title`, and `item_id` (pass it to `libofcongress_get_item` to list the item's pages). When available, `lccn` identifies the catalog record, which can also be a book or manuscript. `ocr_available: false` marks an image-only page, and a `notice` explains an empty result: the text service did not answer (retry), the body could not be read as text, or the page is blank
- Read long texts in parts with `text_limit` and zero-based `text_offset`, both in Unicode code points. Use `next_offset` on the same page to continue. `text_total` gives the full length when known. At or beyond the end of nonempty text, the slice is empty and a notice gives the valid offset range. Omit both inputs for the whole text, and use `match` separately
- A manuscript, printed pamphlet, or oral-history transcript LOC transcribed as one document (the Lincoln papers, Civil Rights History Project, and Veterans History Project, among them) returns that transcription as `ocr_text` on any of its pages — or its resource `url` when unpaged — (in full by default), `text_scope: "document"`, with `text_attribution` when LOC names a transcriber; a page with a text service of its own is `text_scope: "page"`. When the manuscript reading text omits canceled wording or editorial notes, a notice identifies the omissions and points to the source TEI
- `match` searches case-insensitively for any word or double-quoted phrase; ASCII and typographic double quotes both delimit phrases, typographic quotes, apostrophes, and dashes fold 1:1 on both sides, `match` is NFC-normalized (page text is not), and returned passages stay verbatim. Empty quotes alone (ASCII or typographic) fail as `invalid_match` on both page and item reads. Under `match`, `ocr_text` is empty and `match_count` counts occurrences. Blank and image-only pages give zero. A retrieval failure leaves `matches` and `match_count` absent
- `matches` returns up to ten passages by default. Set `match_limit` for a different window, or pass `next_match_offset` as `match_offset` with the same URL and terms. The first group favors rarer terms. Remaining passages follow in page order. Each has about 300 characters of context on each side, with overlapping windows merged up to 1,200 characters. To continue from an item preview, start the page search at offset zero

---

### `libofcongress_search_subjects` <sub>tool</sub>

- Search by keyword for authorized LCSH labels (`label`) and stable LOC identifiers (`uri`). Include a letter or number in any script, or use `*` to browse. A hyphen or typographic dash directly before a word at the start or after whitespace excludes that word (`-jazz`, `music -jazz`); typographic exclusion dashes (`–jazz`, `music –jazz`) normalize to `-`. Standalone punctuation or a query rejected with HTTP 400 gives `invalid_query`. The default `limit` is 10 and the cap is 250
- Start at `offset: 0` (default), then pass `next_offset` to continue. `total` counts this page's headings; the final or past-end page omits `next_offset`. A past-end offset succeeds empty with a recovery notice
- Optional `exact_matches` (`{ label, uri, matched_variant? }[]`) is populated at `offset: 0` (except `*` and leading-exclusion queries) from the top 10 left-anchored hits — authorized-label matches first, then `vLabel` variant or former-heading matches (such as `Cookery` → `Cooking`, `Aliens` → `Noncitizens`), deduplicated by URI, omitted when empty or when `offset > 0`, and separate from `subjects`, `total`, `limit`, and `next_offset`
- An exact match from the first 50 results moves to the start (folding typographic quotes, apostrophes, and dashes on both sides). Subsequent offsets and changed limits preserve that ordering while the upstream results remain unchanged
- Pass the label verbatim as `libofcongress_search_items`'s `subject` filter (when `matched_variant` is present, check both the current heading and the variant if completeness matters; headings ending in an abbreviated place can split item counts across dotted and undotted forms, so check the notice for the alternate form to search separately). A partial word (`aerial photog`) falls back to headings that begin with it

---

### `libofcongress_browse_collections` <sub>tool</sub>

- Optionally filter by keyword on collection name and description; typographic double quotes (curly quotes, guillemets, fullwidth) fold to ASCII `"` on `query` (apostrophes and dashes stay unchanged). Pages default to 25 collections and hold up to 1,000
- Each collection carries a `slug` for `libofcongress_search_items`'s `collection_slug` (taken from the loc.gov route, not derivable from the title); `item_count` is approximate and omitted when LOC doesn't provide it
- A partial response with rows sets `partial: true` with a notice; a partial response with zero rows on any page fails as `incomplete_results` (`ServiceUnavailable`, `retryable: true`, single request, no auto-retry)
- A keyword LOC refuses as too long fails as `query_too_long`

---

### `libofcongress://item/{+item_id}` <sub>resource</sub>

- Returns the same record as `libofcongress_get_item`, as `application/json`, with the first 50 pages and no files; `next_page_offset` marks where `libofcongress_get_item`'s `page_offset` continues
- `item_id` comes from a `libofcongress_search_items` result's `id`; anything that is not an item ID is rejected as `invalid_item_id`. Multi-segment newspaper IDs keep their slashes (`libofcongress://item/sn95047246/1935-09-05/ed-1`)

## Features

Built on [`@cyanheads/mcp-ts-core`](https://github.com/cyanheads/mcp-ts-core): stdio and Streamable HTTP transports, pluggable auth (`none` / `jwt` / `oauth`), swappable storage (`in-memory`, `filesystem`, `Supabase`, `Cloudflare KV/R2/D1`), structured logging with optional OpenTelemetry tracing.

Library of Congress-specific:

- Request queue in front of `www.loc.gov`: calls start in arrival order, at least `LOC_REQUEST_DELAY_MS` apart (default 3100ms, ~19 req/min), never exceeding LOC's 20 per minute. A call that cannot start in time fails as `server_busy` with `retryAfter`
- Rate-limit handling: a 429 triggers LOC's 1-hour block, and calls fail without sending anything until it lifts (never retried); a Cloudflare challenge or HTML page instead of JSON fails as `upstream_unavailable` with `retryAfter: 60`. `libofcongress_search_subjects` (`id.loc.gov`) is unaffected
- The 50-second budget covers queue wait, retries and all text reads. A timeout on the main request returns `request_timed_out`. On the `www.loc.gov` tools, try the same call once more. Other upstream failures return `upstream_unavailable` with a recovery hint
- For a plain HTTP 503 on item search, newspaper search, or collection browsing, retry once unchanged. If it recurs, narrow the search or lower `limit`. If that fails too, wait a few minutes
- For an item lookup, LOC can return HTTP 503 for a missing ID. The tool and item resource recheck a plain 503 once if the budget still allows it. If it persists, verify the ID with `libofcongress_search_items` before retrying later
- Pages past the end of the results or past the retrieval ceiling return an empty result with a notice, not an error
- Newspaper OCR is surfaced as-is; 19th-century or degraded pages may contain garbled text

Agent-friendly output:

- Empty results include a `notice` with recovery hints that echo the applied filters
- Item and newspaper searches carry pagination status (`total`, `page`, `pages`, `has_next`), capped at LOC's ~100,000-item retrieval ceiling; subject searches use `offset` and `next_offset` with a page-local `total`
- `ocr_available` and `is_item` let callers branch without parsing text
- Every typed error carries a recovery hint

## Getting started

Connect Claude Code to the hosted server:

```sh
claude mcp add --transport http libofcongress-mcp-server https://libofcongress.caseyjhand.com/mcp
```

Or run it locally:

```sh
claude mcp add libofcongress-mcp-server -- npx -y @cyanheads/libofcongress-mcp-server
```

For other clients, add this to the MCP config file:

```json
{
  "mcpServers": {
    "libofcongress-mcp-server": {
      "command": "npx",
      "args": ["-y", "@cyanheads/libofcongress-mcp-server"]
    }
  }
}
```

No API key is required. Set `LOC_USER_AGENT` to identify your application to LOC. For Docker or a source build, see [Running the server](#running-the-server).

## Configuration

All configuration is validated at startup via Zod schemas in `src/config/server-config.ts`.

| Variable | Description | Default |
|:---------|:------------|:--------|
| `LOC_USER_AGENT` | User-Agent header sent with LOC API requests. LOC recommends a descriptive value for polite access. | `libofcongress-mcp-server/0.6.5` |
| `LOC_REQUEST_DELAY_MS` | Delay in milliseconds between LOC API requests to stay under the 20 req/min rate limit. | `3100` |
| `LOC_CLAMP_LIMITS` | Serve oversized `limit` and `page_limit` requests at the cap, with a notice, log entry, and counter. Set to `false` for strict validation. | `true` |
| `MCP_TRANSPORT_TYPE` | Transport: `stdio` or `http`. | `stdio` |
| `MCP_HTTP_PORT` | Port for HTTP server. | `3010` |
| `MCP_AUTH_MODE` | Auth mode: `none`, `jwt`, or `oauth`. | `none` |
| `MCP_SESSION_MODE` | HTTP session mode. This server is explicitly stateless. | `stateless` |
| `MCP_LOG_LEVEL` | Log level (RFC 5424). | `info` |
| `LOGS_DIR` | Directory for log files (Node.js only). Relative paths resolve from the installed server package's root. | `<app-root>/logs` |
| `LOG_TOOL_FAILURE_PAYLOADS` | Log each failed tool call's arguments and result, redacted by key name and capped at `LOG_TOOL_FAILURE_PAYLOAD_MAX_BYTES` (default `16384`). A secret inside a free-form value is not redacted. | `false` |
| `STORAGE_PROVIDER_TYPE` | Storage backend. | `in-memory` |
| `OTEL_ENABLED` | Enable [OpenTelemetry instrumentation](https://github.com/cyanheads/mcp-ts-core/tree/main/docs/telemetry) (spans, metrics, completion logs). | `false` |
| `MCP_USAGE_REPORTING` | **Off unless set to `true`.** Opt in to a daily summary of tool-call counts, failure types, and latency, sent to the server's author. Never includes argument values, results, or error messages. Respects `DO_NOT_TRACK`. See [Usage reports](#usage-reports). | unset (off) |

See [`.env.example`](./.env.example) for the full list of optional overrides.

### Usage reports

Usage reports (telemetry) are **off by default**. Nothing is sent unless you set `MCP_USAGE_REPORTING=true`, and `DO_NOT_TRACK` is respected: any value other than `0`, `false`, `no`, or `off` keeps reports off.

When on, the server sends a summary to `https://telemetry.cyanheads.com/v1/reports` once a day and at shutdown: tool-call counts, failure types, latency, the server and runtime versions, OS, and CPU architecture. It identifies the install only by a keyed hash of a random ID and never includes argument values, results, error messages, environment values, or hostnames. Set `MCP_USAGE_REPORTING_ENDPOINT` to use your own receiver. [Full report format](https://github.com/cyanheads/mcp-ts-core/blob/main/framework-skills/api-telemetry/SKILL.md#usage-reports).

## Running the server

### Local development

Requires [Bun v1.4.4](https://bun.sh/) or higher (or Node.js v24+).

```sh
git clone https://github.com/cyanheads/libofcongress-mcp-server.git
cd libofcongress-mcp-server && bun install
cp .env.example .env
# Optionally set LOC_USER_AGENT, LOC_REQUEST_DELAY_MS or LOC_CLAMP_LIMITS.
```

- **Build and run:**

  ```sh
  # One-time build
  bun run rebuild

  # Run the built server
  bun run start:stdio
  # or
  bun run start:http
  ```

- **Run checks and tests:**

  ```sh
  bun run devcheck   # Lint, format, typecheck, security
  bun run test       # Vitest test suite
  bun run lint:mcp   # Validate MCP definitions against spec
  ```

### Docker

```sh
docker run --rm -p 3010:3010 ghcr.io/cyanheads/libofcongress-mcp-server:latest
```

The image defaults to HTTP transport, stateless session mode, and logs to `/var/log/libofcongress-mcp-server`. For stdio in an MCP client, use `"command": "docker"` with `"args": ["run", "-i", "--rm", "-e", "MCP_TRANSPORT_TYPE=stdio", "ghcr.io/cyanheads/libofcongress-mcp-server:latest"]`. Build locally with `docker build -t libofcongress-mcp-server .`; OpenTelemetry peer dependencies are installed by default — build with `--build-arg OTEL_ENABLED=false` to omit them.

## Project structure

| Directory | Purpose |
|:----------|:--------|
| `src/index.ts` | `createApp()` entry point — registers tools, resource, and initializes services. |
| `src/config` | Server-specific environment variable parsing (`LOC_USER_AGENT`, `LOC_REQUEST_DELAY_MS`, `LOC_CLAMP_LIMITS`). |
| `src/mcp-server/tools` | Tool definitions (`*.tool.ts`) — six LOC tools. |
| `src/mcp-server/resources` | Resource definitions — `libofcongress://item/{+item_id}`. |
| `src/services/loc-api` | `LocApiService` wrapping `www.loc.gov` — search, item fetch, page text, collection browser. |
| `src/services/lc-linked-data` | `LcLinkedDataService` wrapping `id.loc.gov` — LCSH subject heading suggest. |
| `tests/` | Unit and integration tests mirroring `src/`. |

## Development guide

See [`CLAUDE.md`](./CLAUDE.md) for development guidelines and architectural rules. The short version:

- Handlers throw, framework catches — no `try/catch` in tool logic
- Use `ctx.log` for request-scoped logging, `ctx.state` for tenant-scoped storage
- Register new tools and resources via the arrays in `src/index.ts`
- Wrap external API calls: validate raw → normalize to domain type → return output schema; never fabricate missing fields

## Contributing

Issues are welcome. Run checks and tests before submitting:

```sh
bun run devcheck
bun run test
```

## License

Apache-2.0 — see [LICENSE](LICENSE) for details.
