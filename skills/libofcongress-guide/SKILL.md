---
name: libofcongress-guide
description: Follow collection, item, and page identifiers with libofcongress_* tools. Use for historical newspaper research, collection browsing, subject-led discovery, and reading book or manuscript pages when OCR availability and search coverage affect the conclusion.
license: Apache-2.0
metadata:
  author: "cyanheads"
  version: "1.5"
---

## Scope

Use these tools for Library of Congress digital collections, Chronicling America newspaper pages, and Library of Congress Subject Headings (LCSH). They require no API key. A search result is a discovery lead: it may describe a digital item, a newspaper page, or an external resource rather than readable text.

## Identifiers

| Value | Obtain it from | Next hop |
|:------|:---------------|:---------|
| Collection slug | `libofcongress_browse_collections`, or `collections[].slug` in `libofcongress_get_item` | Scope `libofcongress_search_items` to the collection; never derive a slug from its title |
| Item ID | A `libofcongress_search_items` result with `is_item` true, or the `item_id` returned by `libofcongress_get_newspaper_page` | `libofcongress_get_item` |
| Page URL | `libofcongress_search_newspapers`, a newspaper row's `page_url` in `libofcongress_search_items`, or `pages[].page_url`, `text_matches[].page_url`, or an unpaged `has_transcription` resource's `url` in `libofcongress_get_item` | `libofcongress_get_newspaper_page`; do not construct page URLs |
| Subject label | `libofcongress_search_subjects` (`subjects[].label`, plus `exact_matches[].label` and `matched_variant` for former headings or synonyms at `offset: 0`) | Subject-filter `libofcongress_search_items` with the label, not the authority URI |
| Subject/location/contributor facet value | `subject_facets`, `location_facets`, and `contributor_facets` from `libofcongress_search_items` with `include_facets`; an item's `subject_terms` also supplies subject values, and a search row's or an item's `contributor_terms` supplies contributor values (an item's `contributors` carry dates and roles and match nothing) | Narrow the corresponding item search; a newspaper page or issue credits the institution that digitized it, not an author |
| Newspaper LCCN | A newspaper search row or its page's `lccn`, when present | Use `lccn` in `libofcongress_search_newspapers` to follow the publication across issues. A book or manuscript page can carry its own catalog number |
| Newspaper title, state, city, county, language, or ethnic press | The full `newspaper_title`, `states`, `cities`, `counties`, `languages`, or `ethnic_press` of a `libofcongress_search_newspapers` row, or `newspaper_title_facets`, `state_facets`, `city_facets`, `county_facets`, `language_facets`, and `ethnic_press_facets` with `include_facets` | Restrict another newspaper search to that value unchanged; `city` uses LOC spelling (`saint paul`, not `st. paul`), `county` is not rewritten (check with and without `"county"`), and `ethnic_press` is distinct from `language` |

## Gates

1. **Route the result before fetching.** An `is_item` false row is not a `libofcongress_get_item` target. Use its `page_url` when present for newspaper text. For other rows, inspect the URL and any link notice; a retired catalog link does not establish that the described resource is unavailable.
2. **Read the match before describing the article.** A newspaper search excerpt is the opening of the page, not the passage that matched. Retrieve matching passages before attributing claims to the hit.
3. **Check text state before interpreting a miss.** `ocr_available` describes digitization, not successful retrieval this call. An empty text response with a notice and absent match fields is not evidence of zero occurrences. Follow the notice's retry or image-reading guidance. An image-only page cannot establish textual absence either.
4. **Treat a literal miss as narrower than a search miss.** Page matching does not repair OCR or reproduce LOC's search matching. Try a variant spelling, fewer terms, or read the full page before excluding a plausible hit. Preserve OCR quotations as returned rather than silently correcting them.
5. **Check coverage before claiming completeness.** Follow search pagination and item page offsets. Check `partial: true` and `enrichment.notice`: `total` and `pages` are lower bounds, rows may be missing, `has_next: false` does not prove the end, and with `include_facets` returned facet counts may be low while dropped facet lists are omitted. On `incomplete_results` (`retryable: true`), retry once unchanged, then narrow the query (or add one when browsing collections) or lower `limit`, then wait a few minutes. If a notice reports LOC's retrieval ceiling, partition the search by dates or other applicable filters. A single result page, an out-of-range response, or one text page does not exhaust the collection or volume.
6. **Separate indexed geography from publication place.** A newspaper's indexed `states` and `cities` can include its circulation area (`cities` may list several cities; `city` uses LOC spelling without expanding abbreviations). `counties` is absent when LOC lists none, and `county` is not rewritten — check with and without `"county"`. `ethnic_press` is distinct from `language`. Use the retrieved page's `place_of_publication` when the question is where the newspaper was published.

## Core chain

Discover candidates → resolve the returned item or page identifier → inspect metadata and readable text → follow the item's page inventory when context or a continuation is needed. Keep the source URL, publication date, and publication title with the evidence you report.

## Workflows

### Find early reporting of an event

Use `libofcongress_search_newspapers` with a bounded date range and ascending date order. Relevance order does not establish the earliest report. Read candidate passages with `libofcongress_get_newspaper_page`, then omit passage matching when the full page is needed. For a continued article, pass the page's `item_id` to `libofcongress_get_item` and choose the continuation from its page inventory.

To browse a known paper, try `{"query":"*","lccn":"sn88085488","date_start":1908,"date_end":1909}` for the Pullman Herald. Omit `newspaper_title` unless you intend to require both filters. On the page read, omit `match` because `"*"` there searches for a literal asterisk.

For a keyword search, pass the terms explicitly as `match`. The page reader ignores the query embedded in the URL. Matching is literal and case-insensitive, with whitespace normalized. Double quotes (ASCII or typographic) group a phrase, so `earthquake "san francisco"` finds either term. Typographic quotes, apostrophes, and dashes fold to ASCII during matching and `match` is NFC-normalized, while returned passages remain verbatim. Empty quotes alone (ASCII or typographic) fail with `invalid_match`.

To read every passage, send `next_match_offset` back as `match_offset` with the same `page_url` and `match`. One passage can cover several hits. The first group favors rarer terms, so a later response can quote an earlier part of the page. Read the full text to reconstruct the article in order.

### Explore a collection or subject

Resolve the collection with `libofcongress_browse_collections` (or take a slug from an item's `collections[].slug` in `libofcongress_get_item`), then search inside its returned slug. Use `"*"` to browse without a keyword, and combine collection scope with a material format when needed. Retrieve metadata only for item rows; route newspaper page rows to page text. `libofcongress_search_items` rows with `is_item: true` carry optional `page_total` when available, so you can compare edition lengths before calling `libofcongress_get_item`.

For subject-led discovery, resolve LCSH wording with `libofcongress_search_subjects`, or use facet terms already returned by an item search. Check `exact_matches` first on `offset: 0` calls (e.g., `children's literature`, `cookery`, `aliens`); when `matched_variant` is present, check both the current heading and the variant in `libofcongress_search_items` if completeness matters. A hyphen or typographic dash directly before a word at the start or after whitespace excludes it (`-jazz`, `music -jazz`); typographic exclusion dashes normalize to `-`. Follow `next_offset` when more headings remain. A heading's subdivisions become subject terms that must all match. Curly right apostrophes (`’`) in `subject` stay unchanged with a notice naming the straight-apostrophe form. Headings ending in an abbreviated place can split item counts across dotted and undotted forms; search the alternate form named in the notice separately because LOC ANDs subject filters. Date qualifiers in the heading do not replace an explicit date filter.

For a survey, ask `libofcongress_search_items` for `include_facets` once. To narrow a follow-up, copy a `format` key or the year bounds from a date band when present. Some formats have only a display value, and monthly bands cannot be passed to the year filter. A record spanning several periods can count in each. Use `total` for the overall count and run a filtered search to measure a particular format in a period.

### Read a book or manuscript

To find a name or phrase across a digitized book, pass it as `match` to `libofcongress_get_item`. Follow `next_match_offset` as `match_offset` with the same item and terms. This offset counts matching pages. A sequence number can recur across volumes, so cite the returned `page_url`. Counts cover only the pages searched. Absent counts mean the search could not establish a result. Follow the retry notice after an interrupted scan. If an earlier volume failed, restart at zero for full coverage because its recovery can shift later offsets.

To check a quotation or read beyond an item preview, use `libofcongress_get_newspaper_page` with that `page_url`, the same `match` and `match_offset: 0`. The page text can differ from the book index in spacing and punctuation. For a bare resource link, check the first-page notice and choose the intended page from the item inventory before citing it.

For pages outside the search coverage, follow `next_page_offset` through the inventory. Read pages marked `has_text` with `libofcongress_get_newspaper_page`, despite its newspaper name. For a resource marked `has_transcription`, any page — or its resource `url` when it has no listed pages — can return the same document transcription, even if `has_text` is false. When `libofcongress_get_item` `match` skips a `has_transcription` resource, its skip notice names the `libofcongress_get_newspaper_page` URL to pass (`?sp=1` for multi-page, bare `url` for single-page or unpaged). If `text_scope` is `document`, read it once.

When a notice identifies canceled wording or editorial notes, check the linked TEI transcription before quoting revisions or interpreting a miss. The notice covers the entire manuscript. The selected page can be unrelated to the omitted passage.

If a listed page returns `page_not_found`, repeat the same item window with `include_files: true`. Look in that page’s `files` for a `.txt` download. `has_text` means LOC lists a text file even when the page link fails.

For a long read, omit `match` and choose a `text_limit`. Keep the same page URL, use each `next_offset` as `text_offset` and concatenate the parts without adding spaces or line breaks. For citations, use the item's contributors, title, imprint and cataloged date, retaining uncertainty when a field is absent. Keep both ends of a date range at the precision supplied and retain the entire `call_number` so the citation includes any box or reel.
