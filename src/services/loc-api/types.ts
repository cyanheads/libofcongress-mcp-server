/**
 * @fileoverview Domain types for the LOC JSON API service.
 * @module services/loc-api/types
 */

/** Raw result item from LOC /search/ and format-specific endpoints */
export type RawLocSearchResult = {
  id?: string;
  url?: string;
  title?: string | string[];
  date?: string;
  description?: string | string[];
  original_format?: string[];
  online_format?: string[];
  subject?: string[];
  /**
   * Every contributor LOC credits the result with, in the contributor facet's form ("lange,
   * dorothea", "wgbh (television station : boston, mass.)"). On a newspaper page, the institution
   * that digitized it. Absent, never empty, when LOC credits none.
   */
  contributor?: string[];
  location?: string[];
  /**
   * State-level location facet (e.g. ["georgia", "south carolina"]) — more precise than
   * location[] for newspapers. Multi-valued: a title indexed against several states lists each.
   */
  location_state?: string[];
  /**
   * City-level location facet (e.g. ["lynden", "everson"]) — multi-valued: a title indexed
   * against its circulation area can list several cities.
   */
  location_city?: string[];
  /**
   * County-level location facet (e.g. ["king"], ["cook county"]) — multi-valued and absent on
   * independent cities.
   */
  location_county?: string[];
  /** Ethnic press facet (e.g. ["african american", "german"]), distinct from `language`. */
  subject_ethnicity?: string[];
  /**
   * Language names as LOC's `language` facet indexes them (e.g. ["english", "german"]); a
   * bilingual newspaper page lists each.
   */
  language?: string[];
  number_lccn?: unknown;
  /** Canonical publication title for Chronicling America results (e.g. "The Evening World") */
  partof_title?: string[];
  /** Hierarchy of containing collections/publications */
  partof?: string[];
  /**
   * Number of items in the collection, on /collections/ browse results. Distinct from the
   * nested `item.total` / `item.digitized`, which report different figures for the same
   * result — read `count` for a collection's size, never `item.*`.
   */
  count?: number;
  /**
   * Per-result detail block (e.g. `total`, `digitized`); shape varies by endpoint. On item search
   * rows, `date` is the date as cataloged ("c1915 Feb. 19.") where the top-level `date` can be a
   * padded sort key ("1915-01-01"); a compact range ("18600000/19420000") or sort number
   * ("18631100", "18630000") where the top-level `date` is padded to a day ("1863-11-01",
   * "1863-01-01"); or a MARC placeholder ("185u", "uuuu") where the top-level `date` is the
   * readable one ("185?") or absent.
   */
  item?: { date?: unknown; [key: string]: unknown };
  /**
   * Resource entries on `/search/` rows; unlike `/item/` records, `files` is a per-resource
   * page/file count rather than an array of file groups. Typed loose because entries can omit
   * `url` (media-only recordings) or `files`.
   */
  resources?: Array<{ url?: unknown; files?: unknown; [key: string]: unknown }>;
};

/** Raw pagination object from LOC search responses */
export type RawLocPagination = {
  from?: number;
  to?: number;
  /**
   * Total *page* count for the query — despite the name, NOT the item count. LOC's live
   * /search/, /newspapers/, and /collections/ envelopes report the item count in `of` and the
   * page count here (e.g. `of: 1_780_109`, `total: 17_802`, `perpage: 100`). Read `of` for the
   * result total; this only stands in when `of` is absent (mocked/legacy shapes).
   */
  total?: number;
  perpage?: number;
  /**
   * Display range for the current page ("1 - 3") despite the numeric-sounding name — LOC
   * sends a string on the /search/, /collections/, and /collections/{slug}/ endpoints.
   * Only stands in for a missing total when it is genuinely numeric.
   */
  results?: number | string;
  page?: number;
  last?: number | string;
  /** Total number of matching items ("… of 1,780,109") — the authoritative result count. */
  of?: number;
  pages?: number;
  next?: string;
  previous?: string;
};

/**
 * One facet of a search response under `at=…,facets`: its `type` (`subject`, `location`,
 * `partof`, …) and its top values, each with `value` (the filter value), `count` (matching items),
 * a display `title`, and `on`/`off`/`not` filter links.
 */
export type RawLocFacet = {
  type?: string;
  filters?: Array<{ value?: string; count?: number; title?: string; on?: string | null }>;
};

/** Raw LOC search API response envelope */
export type RawLocSearchResponse = {
  results?: RawLocSearchResult[];
  pagination?: RawLocPagination;
  /** Present only when the request's `at` names `facets`. */
  facets?: RawLocFacet[];
  /**
   * Literal dotted top-level key returned when `at` names `options.is_partial`. LOC sends `true`
   * when index shards time out and `{}` (truthy) when complete — test with `=== true`.
   */
  'options.is_partial'?: unknown;
  content?: {
    results?: RawLocSearchResult[];
    pagination?: RawLocPagination;
  };
};

/**
 * A related-record reference. LOC sends plain strings on some records and `{ title, url }`
 * (sometimes with `id`) objects on others — normalize with `relatedItemRef`.
 */
export type RawLocRelatedItem = string | { id?: string; url?: string; title?: string };

/** Raw LOC item detail response */
export type RawLocItemResponse = {
  item?: {
    id?: string;
    title?: string | string[];
    /**
     * A padded sort key on Prints & Photographs records ("1936-01-01") and on records cataloged to
     * a month or year ("1863-11-01"); elsewhere the date as cataloged, or a coded catalog value
     * ("uuuu", "||||", "0w0 d1804 d1806").
     */
    date?: string;
    /** The date as cataloged ("1936 Apr.", "1909-1911."); sent on Prints & Photographs records. */
    created_published_date?: string;
    /**
     * The catalog record's own block. Its `date` is LOC's compact sort number ("18631100",
     * "19660000") or range ("18600000/19420000") on manuscripts, scores, recordings, and films,
     * cataloged text or a plain year
     * ("1936 Apr.", "1894") elsewhere, and the same coded value as `date` where that is coded
     * ("||||"). Only a string `date` is read.
     */
    item?: { date?: unknown };
    /**
     * The imprint as cataloged — place, publisher, and date ("Boston : Estes and Lauriat, 1894."),
     * or a date alone on photos and manuscripts ("1936 Apr."). An array on most records, with a
     * second entry for a copyright or phonogram date ("℗2017").
     */
    created_published?: string | string[];
    /**
     * Contributor names as cataloged, often with dates and a role: "Rothstein, Arthur, 1915-1985,
     * photographer", "Washington, George, 1732-1799 (Author)", "Lange, Dorothea.".
     */
    contributor_names?: string[];
    /**
     * The same contributors in the contributor facet's form, each a single-key object mapping that
     * form to LOC's search link for it (`{ "rothstein, arthur": "https://www.loc.gov/search/?fa=…" }`).
     * An array, in an order of its own, on every captured record; a lone object reads as one entry.
     */
    contributors?: Array<Record<string, string>> | Record<string, string>;
    /** Subject facet terms: lowercase heading components without dates (e.g. "civil war"). */
    subject?: string[];
    /** LCSH headings as cataloged (e.g. "United States--History--Civil War, 1861-1865"). */
    subject_headings?: string[];
    notes?: string[];
    rights?: string | string[];
    rights_information?: string | string[];
    medium?: string | string[];
    physical_description?: string | string[];
    summary?: string | string[];
    language?: string[];
    location?: string[];
    related_items?: RawLocRelatedItem[];
    url?: string;
    other_title?: string[];
    number_former_id?: string[];
    /** A shelf mark or an ordered list, which may include separate series and box entries. */
    call_number?: string | string[];
    /** Reproduction numbers for ordering or citing surrogates; often newline-separated in one string. */
    reproduction_number?: string | string[];
    /** Parent collections, divisions, and catalog links; typed loose because entries vary in shape. */
    partof?: unknown;
    type?: string[];
    format?: string[];
    original_format?: string[];
    access_restricted?: boolean;
    online_format?: string[];
  };
  /**
   * The item's digital resources (a photo, a scanned volume, a recording). `files` holds one file
   * group per page, in page order: page N is addressed as `url` + `?sp=N`.
   */
  resources?: Array<{
    /**
     * Absent on a sound recording or film part (a recording, a tape side, a reel) LOC sends with
     * only its `audio` or `video`, which can be every resource of the item; its one file group is
     * the player config and that file.
     */
    url?: string;
    caption?: string | null;
    /** Representative image; protocol-relative (`//tile.loc.gov/…`) or root-relative on some records. */
    image?: string;
    /** Whole-resource PDF. */
    pdf?: string;
    /** Audio stream (MP3) of a sound recording. */
    audio?: string;
    /** Video file (MP4) of a film or video recording. */
    video?: string;
    /** LOC's download restriction on the media file, as sent; `false` is a fact, kept. */
    download_restricted?: boolean;
    /**
     * The whole resource's text file: a TEI transcription (`…/4356500.xml`, `…/sr0001.xml`) on
     * American Memory manuscripts and Veterans History Project oral histories, or a `.txt` volume
     * text on books and crowd transcriptions.
     */
    fulltext_file?: string;
    /**
     * Alternate key for a whole-resource TEI transcription URL on some collections (such as the
     * Civil Rights History Project). Typed loose; only eligible tile.loc.gov `.xml` strings pass.
     */
    fulltext?: unknown;
    /** A separate page-indexed OCR file on some digitized books. Never a public result field. */
    fulltext_derivative?: unknown;
    /**
     * One group per page: every derivative of that page (IIIF sizes, JP2, TIFF master, text).
     * A `text/plain` entry carries the page's text service; it may have no `url` of its own.
     */
    files?: Array<Array<{ url?: string; mimetype?: string; fulltext_service?: string }>>;
  }>;
  related_items?: Array<Exclude<RawLocRelatedItem, string>>;
};

/**
 * Raw LOC page response under `?fo=json&at=item,resource,fulltext_service`. `item` carries the
 * publication metadata; `resource` the page count; `fulltext_service` the page's text service.
 * Neither block carries the page's sequence, and `resource` carries no date — both are derived
 * from the page URL.
 */
export type RawLocNewspaperPageResponse = {
  item?: {
    /**
     * Title of the item the page belongs to, on every page type (e.g. "Betty Herndon Maury Maury
     * diary,", or "New-York tribune (New York [N.Y.]), April 16, 1912" for a newspaper issue).
     */
    title?: string | string[];
    number_lccn?: unknown;
    /** Display-cased title (e.g. ["Southern Christian advocate"]). */
    newspaper_title?: string[];
    /** Lowercased title with place and run (e.g. ["southern christian advocate (charleston, s.c.) 1837-1948"]). */
    partof_title?: string[];
    location_state?: string[];
    /** Scalar on the records observed (e.g. "Charleston, S.C."). */
    place_of_publication?: string | string[];
    /** Edition number of the issue (e.g. ["1"]). */
    number_edition?: string[];
    date_issued?: string;
    /**
     * The `/item/` link of the item the page belongs to, on every page type (e.g.
     * "https://www.loc.gov/item/mm77093930/" for a page of `mss93930.mss93930-001`). LCCN-keyed
     * records send their permalink protocol-relative ("//lccn.loc.gov/2005567251").
     */
    url?: string;
  };
  resource?: {
    url?: string;
    /**
     * Read only on a page without `fulltext_service`, and only when it is a TEI transcription on
     * tile.loc.gov (`https://tile.loc.gov/…/<id>.xml`, the whole document's, the same for every
     * page). Checked before `fulltext`. Otherwise not read: on books and By the People manuscripts
     * it is the whole volume's `.txt` file, the same for every page; on newspaper pages it equals
     * the top-level `fulltext_service`.
     */
    fulltext_file?: string;
    /**
     * Fallback key checked when `fulltext_file` is absent or ineligible (used by Civil Rights
     * History Project oral-history transcripts). Same tile.loc.gov `.xml` rules apply.
     */
    fulltext?: unknown;
    /**
     * Who transcribed the `fulltext_file` or `fulltext` (e.g. "Transcribed and annotated by the
     * Lincoln Studies Center, Knox College. Galesburg, Illinois.").
     */
    fulltext_attribution?: string;
    /** Number of pages (segments) in the issue. */
    segment_count?: number;
  };
  /**
   * Text-service URL for the requested page (`sp`), present under `at=…,fulltext_service` when
   * the page has OCR or transcribed text. Answers `{ "<segment>": { "full_text": "…" } }`. A page
   * with no text of its own — image-only, or one whose document's transcription is
   * `resource.fulltext_file` or `resource.fulltext` — carries an empty object (`{}`) here instead
   * of a URL.
   */
  fulltext_service?: string | Record<string, unknown> | null;
};

/**
 * Why a page with text returned none: `unavailable` — the text service or transcription file
 * failed, answered with an HTML page, or the call ran out of time (a retry can help);
 * `unparseable` — the service answered with another body that is not its JSON text shape, or the
 * transcription file is not a `<tei2>` or `<TEI.2>` transcription or does not parse (a retry cannot).
 */
export type OcrMiss = 'unavailable' | 'unparseable';

/** Normalized item summary returned from search */
export type LocItemSummary = {
  id: string;
  title: string;
  date?: string;
  description?: string;
  format?: string;
  /**
   * True when this result is a catalog item whose `id` resolves through getItem: an `/item/` row,
   * or a row keyed by an `lccn.loc.gov` permalink (its `id` the bare LCCN). False for collection
   * landing pages, exhibit and guide pages, newspaper pages, `catalog.loc.gov` records, and
   * `hdl.loc.gov` finding aids, which have no `/item/` record.
   */
  is_item: boolean;
  /**
   * Total pages across the item's `url`-bearing resources, matching `libofcongress_get_item`'s
   * `page_total`. Present only on `is_item: true` rows when every `url`-bearing entry in
   * `resources` supplies a non-negative safe integer `files` count.
   */
  page_total?: number;
  /**
   * The raw row `contributor` list, decoded and whole, in LOC order: values the search contributor
   * filter takes. Absent when LOC sends none.
   */
  contributor_terms?: string[];
  url: string;
  /** Accepted newspaper page URL for getNewspaperPage; the original url stays intact. */
  page_url?: string;
  /** Explains why the original catalog URL no longer opens its record. */
  link_notice?: string;
};

/** One facet value of a search, with the number of matching items that carry it. */
export type LocFacetValue = { value: string; count: number };

/**
 * LOC's top search terms and separate, potentially overlapping format and date counts. Individual
 * lists are omitted on partial responses when LOC drops that facet (or sends only grouping headers
 * for `dates`); complete and out-of-range responses populate every list (`[]` when none).
 */
export type LocSearchFacets = {
  subject?: LocFacetValue[];
  location?: LocFacetValue[];
  contributor?: LocFacetValue[];
  format?: Array<LocFacetValue & { format?: string }>;
  date?: Array<{ label: string; count: number; date_start?: number; date_end?: number }>;
};

/** Normalized pagination info */
export type LocPagination = {
  total: number;
  page: number;
  perPage: number;
  pages: number;
  hasNext: boolean;
  /**
   * True when the match set is larger than LOC will page through (~100,000 items): `pages`/
   * `hasNext` are capped to the retrieval ceiling, or the requested page already lies beyond it.
   * Handlers surface this as a recovery notice — partition by date/facet to reach the rest.
   */
  ceilingReached: boolean;
};

/** Normalized full item record */
export type LocItemDetail = {
  item_id: string;
  title: string;
  date?: string;
  /** The imprint (place, publisher, date) as cataloged, entries space-joined. Absent when LOC sends none. */
  imprint?: string;
  /** Contributor names as cataloged, from the raw `contributor_names`. */
  contributors: string[];
  /**
   * The keys of the raw `item.contributors`, in LOC order: values the item search's contributor
   * filter matches, which `contributors` entries do not.
   */
  contributor_terms: string[];
  /** LCSH headings as cataloged, from the raw `subject_headings`. */
  subject_headings: string[];
  /** Subject facet terms, from the raw `subject` — values the item search's subject filter matches. */
  subject_terms: string[];
  notes: string[];
  summary?: string;
  rights_information?: string;
  physical_description?: string;
  call_number?: string;
  languages: string[];
  locations: string[];
  /** Superseded catalog identifiers, from the raw singular `number_former_id` key. */
  former_ids: string[];
  /** Reproduction numbers for ordering or citing surrogates, one entry per line. Empty when absent. */
  reproduction_numbers: string[];
  /** Curated LOC collections from `item.partof` links to `/collections/<slug>/`, deduplicated by slug. */
  collections: Array<{ slug: string; title: string }>;
  original_formats: string[];
  online_formats: string[];
  /** Whether LOC restricts access to the original. Absent when upstream omits it. */
  access_restricted?: boolean;
  resources: LocItemResource[];
  /** The requested window of the item's pages, across every resource in order. */
  pages: LocItemPage[];
  /** Pages across every resource. */
  page_total: number;
  /** Offset of the page after this window. Absent when the window reaches the last page. */
  next_page_offset?: number;
  /** Totals cover the scanned pages only. Omitted if no page could be scanned. */
  match_count?: number;
  match_page_total?: number;
  text_matches?: Array<{
    page_url: string;
    sequence: number;
    match_count: number;
    passages: string[];
  }>;
  next_match_offset?: number;
  /** Service-only coverage and passage disclosures, delivered as tool enrichment. */
  matchNotices?: string[];
  related_items: string[];
  url: string;
};

/**
 * One digital resource of an item, e.g. a photo, a scanned volume, or a recording. A recording side
 * or film reel LOC sends without a `url` has no pages (`page_count` 0); its media file identifies it.
 */
export type LocItemResource = {
  url?: string;
  /** Label distinguishing this resource from siblings, decoded and trimmed. Absent when blank or omitted. */
  caption?: string;
  page_count: number;
  image?: string;
  pdf?: string;
  audio?: string;
  video?: string;
  download_restricted?: boolean;
  /** Set when the resource's document has a transcription: a `.xml` `fulltext_file` or `fulltext` on tile.loc.gov. */
  has_transcription?: true;
};

/** One page of an item resource. */
export type LocItemPage = {
  /** The page's `/resource/` URL — the resource URL plus `?sp=N`, bare for a one-page resource. */
  page_url: string;
  /** True when the page's file group carries a `text/plain` entry. */
  has_text: boolean;
  /** URL of every file of the page that has one. Present only when files were requested. */
  files?: string[];
};

/** Normalized newspaper page search result */
export type LocNewspaperPage = {
  url: string;
  title: string;
  description?: string;
  date?: string;
  /** Every state in LOC's location_state facet, in LOC order. Absent when LOC sends none. */
  states?: string[];
  /** Every city in LOC's location_city facet, in LOC order. Absent when LOC sends none. */
  cities?: string[];
  /** Every county in LOC's location_county facet, in LOC order. Absent when LOC sends none. */
  counties?: string[];
  newspaper_title?: string;
  lccn?: string;
  /** Every language LOC tags the page with, in LOC order. Absent when LOC sends none. */
  languages?: string[];
  /** Every ethnic press value in LOC's subject_ethnicity facet, in LOC order. Absent when LOC sends none. */
  ethnic_press?: string[];
};

/**
 * The facets of a newspaper search that feed its filters, each LOC's top values: `newspaper_title`
 * from `partof_title`, `state` from `location_state`, `city` from `location_city`, `county` from
 * `location_county`, `language` from `language`, and `ethnic_press` from `subject_ethnicity`.
 * Individual lists are omitted on partial responses when LOC drops that facet; complete and
 * out-of-range responses populate every list (`[]` when none).
 */
export type LocNewspaperFacets = {
  newspaper_title?: LocFacetValue[];
  state?: LocFacetValue[];
  city?: LocFacetValue[];
  county?: LocFacetValue[];
  language?: LocFacetValue[];
  ethnic_press?: LocFacetValue[];
};

/** Normalized newspaper page full detail */
export type LocNewspaperPageDetail = {
  page_url: string;
  /** ID of the item the page belongs to (issue, volume, or folder), as getItem takes it. */
  item_id?: string;
  /** Title of that item, decoded — the issue, book, or manuscript title. */
  item_title?: string;
  lccn?: string;
  newspaper_title?: string;
  date?: string;
  /** Every state in LOC's location_state facet, in LOC order. Absent when LOC sends none. */
  states?: string[];
  place_of_publication?: string;
  edition?: string;
  sequence?: number;
  /** Number of pages in the issue. */
  segment_count?: number;
  ocr_text: string;
  ocr_available: boolean;
  /**
   * What `ocr_text` covers, set whenever `ocr_available` is: `page` — the page's own text, from
   * its text service; `document` — the whole document's TEI transcription, the same on every page.
   */
  text_scope?: 'page' | 'document';
  /** Who transcribed a `document`-scope text, decoded. Absent when LOC names no one. */
  text_attribution?: string;
  /** Internal evidence for the document notice, present only for substantive omissions. */
  omissions?: { source: string; canceled: boolean; editorial: boolean };
};

/** Normalized collection record */
export type LocCollection = {
  slug: string;
  title: string;
  description?: string;
  item_count?: number;
  url: string;
};
