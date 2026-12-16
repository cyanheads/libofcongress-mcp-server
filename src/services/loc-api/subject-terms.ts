/**
 * @fileoverview The `subject` filter grammar of LOC item searches: an LCSH heading or a facet term
 * becomes the lowercase, date-free terms LOC's subject facet indexes, plus the closed check for
 * abbreviated-place endings whose items LOC splits across dotted and undotted forms.
 * @module services/loc-api/subject-terms
 */

/** A year or year range: `1861`, `1861-1865`, or the open `1945-`. */
const YEARS = String.raw`\d{3,4}(?:-\d{0,4})?`;
const DATE_ONLY = new RegExp(`^${YEARS}$`);
const TRAILING_DATE = new RegExp(`,\\s*${YEARS}$`);
const HAS_TYPOGRAPHIC_DASH = /[\u2010-\u2014\u2212]/;
const WHITESPACE = /\s/;

/** Abbreviations that match only with a trailing period so bare words in personal names (`avery, tex`) stay quiet. */
const PERIOD_ONLY_PLACE_ABBREVIATIONS = new Set(['del.', 'miss.', 'mo.', 'tex.']);

/** Closed 58-entry lowercase NFC set of US/Canada place abbreviations indexed with and without a final period. */
const PLACE_ABBREVIATIONS = new Set([
  'ala.',
  'alta.',
  'ariz.',
  'ark.',
  'b.c.',
  'calif.',
  'colo.',
  'conn.',
  'd.c.',
  'del.',
  'fla.',
  'ga.',
  'ill.',
  'ind.',
  'kan.',
  'ky.',
  'la.',
  'man.',
  'mass.',
  'md.',
  'me.',
  'mich.',
  'minn.',
  'miss.',
  'mo.',
  'mont.',
  'n.b.',
  'n.c.',
  'n.d.',
  'n.h.',
  'n.j.',
  'n.m.',
  'n.s.',
  'n.w.t.',
  'n.y.',
  'neb.',
  'nev.',
  'nfld.',
  'okla.',
  'ont.',
  'or.',
  'p.e.i.',
  'p.r.',
  'pa.',
  'qu\u00e9.',
  'r.i.',
  's.c.',
  's.d.',
  'sask.',
  'tenn.',
  'tex.',
  'v.i.',
  'va.',
  'vt.',
  'w. va.',
  'wash.',
  'wis.',
  'wyo.',
]);

/** The 54 entries of {@link PLACE_ABBREVIATIONS} that also match without their trailing period. */
const BARE_PLACE_ABBREVIATIONS = new Set(
  [...PLACE_ABBREVIATIONS]
    .filter((abbr) => !PERIOD_ONLY_PLACE_ABBREVIATIONS.has(abbr))
    .map((abbr) => abbr.slice(0, -1)),
);

function isWhitespace(code: number): boolean {
  if (code < 128) return code === 32 || (code >= 9 && code <= 13);
  return WHITESPACE.test(String.fromCharCode(code));
}

function isSubdivisionDash(text: string, index: number, precededByWhitespace: boolean): boolean {
  const code = text.charCodeAt(index);
  if (code === 0x2014) return true;
  return (
    code === 0x2013 &&
    precededByWhitespace &&
    index + 1 < text.length &&
    isWhitespace(text.charCodeAt(index + 1))
  );
}

/**
 * Fold typographic dashes in one forward pass before splitting: any em dash (U+2014, spaced or
 * not) and any spaced en dash (`\s+\u2013\s+`) collapse with their surrounding whitespace to `--`,
 * then remaining U+2010–U+2013 and U+2212 fold to `-`. Leaves spaced ASCII `-` and U+2015 intact.
 * Runs in a single forward pass in linear time.
 */
function foldSubjectDashes(subject: string): string {
  if (!HAS_TYPOGRAPHIC_DASH.test(subject)) return subject;
  const parts: string[] = [];
  const len = subject.length;
  let i = 0;
  let chunkStart = 0;
  const flush = (end: number) => {
    if (end > chunkStart) parts.push(subject.slice(chunkStart, end));
  };
  while (i < len) {
    const code = subject.charCodeAt(i);
    if (isWhitespace(code)) {
      const wsStart = i;
      while (i < len && isWhitespace(subject.charCodeAt(i))) i++;
      if (i < len && isSubdivisionDash(subject, i, true)) {
        flush(wsStart);
        parts.push('--');
        i++;
        while (i < len && isWhitespace(subject.charCodeAt(i))) i++;
        chunkStart = i;
      }
    } else if (isSubdivisionDash(subject, i, i > 0 && isWhitespace(subject.charCodeAt(i - 1)))) {
      flush(i);
      parts.push('--');
      i++;
      while (i < len && isWhitespace(subject.charCodeAt(i))) i++;
      chunkStart = i;
    } else if ((code >= 0x2010 && code <= 0x2013) || code === 0x2212) {
      flush(i);
      parts.push('-');
      i++;
      chunkStart = i;
    } else {
      i++;
    }
  }
  flush(len);
  return parts.join('');
}

/**
 * The terms to AND into `fa=subject:…`. LOC indexes each heading's components, lowercased and
 * without date qualifiers — `United States--History--Civil War, 1861-1865` is filed under
 * `united states`, `history`, and `civil war` — and matches no full heading. Folds typographic
 * dashes first (em dashes and spaced en dashes to `--`, other U+2010–U+2013 and U+2212 to `-`),
 * splits at `--` with or without surrounding spaces, strips a trailing `, <year or range>`,
 * lowercases, and drops components that are only a date. A value with no term left (a bare date)
 * is kept whole after dash folding, trimmed and lowercased, so the filter still applies rather
 * than silently widening the search.
 */
export function subjectFacetTerms(subject: string): string[] {
  const folded = foldSubjectDashes(subject);
  // Split on literal `--` and trim each part in linear time.
  const terms = folded
    .split('--')
    .map((part) => part.trim().replace(TRAILING_DATE, '').toLowerCase())
    .filter((term) => term !== '' && !DATE_ONLY.test(term));
  return terms.length > 0 ? terms : [folded.trim().toLowerCase()];
}

/**
 * Unique alternate subject terms whose trailing abbreviated-place period is toggled (added or
 * removed), preserving internal periods (e.g., `w. va.` ↔ `w. va`) and input order. Runs after
 * {@link subjectFacetTerms}; matches only comma-separated terms with non-empty text before the
 * last comma whose trimmed tail is in the closed 58-entry set (54 when undotted; `del.`, `miss.`,
 * `mo.`, and `tex.` require the final period).
 */
export function alternateAbbreviatedPlaceTerms(terms: readonly string[]): string[] {
  const seen = new Set<string>();
  for (const raw of terms) {
    const term = raw.trim();
    const comma = term.lastIndexOf(',');
    if (comma <= 0) continue;
    const tail = term
      .slice(comma + 1)
      .trim()
      .toLowerCase();
    const dotted = tail.endsWith('.');
    const matches = dotted ? PLACE_ABBREVIATIONS.has(tail) : BARE_PLACE_ABBREVIATIONS.has(tail);
    if (!matches) continue;
    seen.add(dotted ? term.slice(0, -1) : `${term}.`);
  }
  return [...seen];
}
