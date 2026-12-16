/**
 * @fileoverview Tests for LOC text normalization — character references decoded once, and the HTML
 * `item.rights` statement reduced to plain text — including worst-case scan timing.
 * @module tests/services/loc-text.test
 */

import { describe, expect, it } from 'vitest';
import {
  decodeText,
  foldDashes,
  foldDoubleQuotes,
  foldSingleQuotes,
  foldTypographicPunctuation,
  htmlToText,
  normalizeExclusionDashes,
} from '@/services/loc-api/loc-text.js';
import {
  JAZZ_ENTITY_ROWS,
  MANUSCRIPT_RIGHTS_MM77093930,
  MAP_RIGHTS_98688514,
  NEWSPAPER_RIGHTS_SN83030214,
} from '../fixtures/loc-text.js';
import { cpuScaling, repeatTo } from '../helpers/cpu-scaling.js';

/** A semicolon-closed character reference — what no normalized string may still carry. */
const CHARACTER_REFERENCE = /&(?:[A-Za-z][A-Za-z0-9]*|#\d+|#[xX][0-9A-Fa-f]+);/;

describe('decodeText', () => {
  it.each([
    ['named', 'the &hellip;', 'the …'],
    ['decimal', 'Jazz&#8217;s', 'Jazz’s'],
    ['hex, either case', 'lead.&#xA0; St&#xe8;phane', 'lead.  Stèphane'],
    ['no-break space by name', '&nbsp; Thanks', '  Thanks'],
    ['once: an escaped reference stays one reference', '&amp;lt;b&amp;gt;', '&lt;b&gt;'],
    ['an escaped tag becomes the literal tag text', '&lt;b&gt;', '<b>'],
    [
      'unterminated references stay as written',
      'a=1&copy=2 &c. AT&T &nbsp',
      'a=1&copy=2 &c. AT&T &nbsp',
    ],
    ['an unknown name stays as written', '&notaname; &notit;', '&notaname; &notit;'],
    ['plain text is untouched', '1866-<1899>.', '1866-<1899>.'],
  ])('%s', (_name, raw, decoded) => {
    expect(decodeText(raw)).toBe(decoded);
  });

  it('leaves no reference in the captured search descriptions', () => {
    for (const row of JAZZ_ENTITY_ROWS) {
      const raw = row.description.join(' ');
      expect(raw).toMatch(CHARACTER_REFERENCE);
      expect(decodeText(raw)).not.toMatch(CHARACTER_REFERENCE);
    }
    expect(decodeText(JAZZ_ENTITY_ROWS[1]!.description[0]!)).toContain(
      'Jazz’s greatest drummer once earned D’s in music in school, once wrote an essay entitled “I Hate Jazz” and',
    );
  });
});

describe('htmlToText', () => {
  it('reduces the captured manuscript rights to one plain paragraph with absolute link targets', () => {
    expect(htmlToText(MANUSCRIPT_RIGHTS_MM77093930.join(' '))).toBe(
      'The contents of the Library of Congress Betty Herndon Maury Maury collection are in the public domain and are free to use and reuse. Credit Line: Library of Congress, Manuscript Division, Betty Herndon Maury Maury Diary. More about Copyright and other Restrictions (https://www.loc.gov/legal/). For guidance about compiling full citations consult Citing Primary Sources (https://www.loc.gov/teachers/usingprimarysources/citing.html).',
    );
  });

  it('drops inline markup and resolves every relative link (captured map rights)', () => {
    expect(htmlToText(MAP_RIGHTS_98688514.join(' '))).toBe(
      'The content of the Library of Congress Geography and Map Division digitized collections is free to use and reuse unless a Rights Advisory statement is present that indicates otherwise. Credit Line: Library of Congress, Geography and Map Division. More about Copyright and other Restrictions (https://www.loc.gov/legal/). For guidance about compiling full citations consult Citing Primary Sources (https://www.loc.gov/programs/teachers/getting-started-with-primary-sources/citing/).',
    );
  });

  it('writes a link whose text is its own URL once (captured newspaper rights)', () => {
    expect(htmlToText(NEWSPAPER_RIGHTS_SN83030214.join(' '))).toBe(
      'The Library of Congress believes that the newspapers in Chronicling America are in the public domain or have no known copyright restrictions. Newspapers published in the United States more than 95 years ago are in the public domain in their entirety. Any newspapers in Chronicling America that were published less than 95 years ago are also believed to be in the public domain, but may contain some copyrighted third party materials. Researchers using newspapers published less than 95 years ago should be alert for modern content (for example, registered and renewed for copyright and published with notice) that may be copyrighted. Responsibility for making an independent legal assessment of an item and securing any necessary permissions ultimately rests with persons desiring to use the item. The NEH awardee responsible for producing each digital object is presented in the Chronicling America page display, below the page image – e.g. Image produced by the Library of Congress. For more information on current NDNP awardees, see https://www.loc.gov/ndnp/listawardees.html. For more information on Library of Congress policies and disclaimers regarding rights and reproductions, see https://www.loc.gov/homepage/legal.html',
    );
  });

  it.each([
    [
      'decodes references after the tags are gone, once',
      '<p>P&amp;P &amp;lt;b&amp;gt;</p>',
      'P&P &lt;b&gt;',
    ],
    ['keeps an escaped tag as text', '<p>&lt;b&gt;bold&lt;/b&gt;</p>', '<b>bold</b>'],
    ['keeps a `<` that opens no tag', '<p>1866-<1899>. a < b</p>', '1866-<1899>. a < b'],
    [
      'collapses no-break spaces and line breaks',
      'one&nbsp;&nbsp; two\r\n\r\nthree four',
      'one two three four',
    ],
    ['separates paragraphs and breaks', '<p>one</p><p>two<br/>three</p>', 'one two three'],
    ['joins inline markup without a gap', 'w<em>or</em>d', 'word'],
    [
      'takes a single-quoted or bare href',
      "<a href='/a/'>A</a> <a href=/b/>B</a>",
      'A (https://www.loc.gov/a/) B (https://www.loc.gov/b/)',
    ],
    [
      'decodes a reference inside an href',
      '<a href="/s/?a=1&amp;b=2">S</a>',
      'S (https://www.loc.gov/s/?a=1&b=2)',
    ],
    ['keeps a mailto target', '<a href="mailto:x@loc.gov">write</a>', 'write (mailto:x@loc.gov)'],
    ['drops a script target', '<a href="javascript:alert(1)">run</a>', 'run'],
    ['drops a link with no href', '<a name="top">Top</a>', 'Top'],
    [
      'reads an unclosed tag to the end as text',
      'Credit <a href="/legal/" class',
      'Credit <a href="/legal/" class',
    ],
    ['ends a tag at its first `>`', '<a<a<a>>>x', '>>x'],
    ['empty input', '', ''],
  ])('%s', (_name, html, text) => {
    expect(htmlToText(html)).toBe(text);
  });
});

describe('scan time stays linear in the input (5k → 320k characters)', () => {
  const worstCases: Array<[string, (length: number) => string]> = [
    ['repeated `<` that opens no tag', (n) => repeatTo('<', n)],
    ['repeated tag opener with no closer', (n) => repeatTo('<a', n)],
    ['nested openers closed once at the end', (n) => `${repeatTo('<a', n - 3)}>>>`],
    ['repeated href attributes in one tag', (n) => `<a ${repeatTo('href=', n - 4)}>`],
    ['repeated links', (n) => repeatTo('<a href="/x">t</a>', n)],
    ['one link around many tags', (n) => `<a href="/x">${repeatTo('y</b>', n - 17)}</a>`],
    ['repeated references', (n) => repeatTo('&amp;', n)],
    ['repeated unterminated references', (n) => repeatTo('&a', n)],
  ];

  it.each(worstCases)('htmlToText: %s', (_name, make) => {
    const { largeMs, ratio } = cpuScaling(htmlToText, make);
    expect(ratio).toBeLessThan(256);
    expect(largeMs).toBeLessThan(250);
  });

  it.each(worstCases)('decodeText: %s', (_name, make) => {
    const { largeMs, ratio } = cpuScaling(decodeText, make);
    expect(ratio).toBeLessThan(256);
    expect(largeMs).toBeLessThan(250);
  });
});

describe('typographic punctuation folding and exclusion dashes (#114)', () => {
  const doubleQuotes = [
    '\u201c',
    '\u201d',
    '\u201e',
    '\u201f',
    '\u00ab',
    '\u00bb',
    '\uff02',
  ] as const;
  const singleQuotes = ['\u2018', '\u2019', '\u201a', '\u201b', '\uff07'] as const;
  const dashes = ['\u2010', '\u2011', '\u2012', '\u2013', '\u2014', '\u2212'] as const;
  const untouched = 'a"\'- \u2015 \u2039 \u203a \u{1f58b}';

  it('folds exactly the 7 double quotes 1:1 and is idempotent', () => {
    const sample = doubleQuotes.join('');
    expect(foldDoubleQuotes(sample)).toBe('"'.repeat(7));
    expect(foldDoubleQuotes(foldDoubleQuotes(sample))).toBe('"'.repeat(7));
    expect(foldDoubleQuotes(singleQuotes.join('') + dashes.join('') + untouched)).toBe(
      singleQuotes.join('') + dashes.join('') + untouched,
    );
  });

  it('folds exactly the 5 single quotes 1:1 and is idempotent', () => {
    const sample = singleQuotes.join('');
    expect(foldSingleQuotes(sample)).toBe("'".repeat(5));
    expect(foldSingleQuotes(foldSingleQuotes(sample))).toBe("'".repeat(5));
    expect(foldSingleQuotes(doubleQuotes.join('') + dashes.join('') + untouched)).toBe(
      doubleQuotes.join('') + dashes.join('') + untouched,
    );
  });

  it('folds exactly the 6 dashes 1:1 (excluding U+2015) and is idempotent', () => {
    const sample = dashes.join('');
    expect(foldDashes(sample)).toBe('-'.repeat(6));
    expect(foldDashes(foldDashes(sample))).toBe('-'.repeat(6));
    expect(foldDashes(doubleQuotes.join('') + singleQuotes.join('') + untouched)).toBe(
      doubleQuotes.join('') + singleQuotes.join('') + untouched,
    );
  });

  it('foldTypographicPunctuation folds all 18 chars in one pass preserving UTF-16 length', () => {
    const all = `${doubleQuotes.join('')}${singleQuotes.join('')}${dashes.join('')}${untouched}`;
    const folded = foldTypographicPunctuation(all);
    expect(folded.length).toBe(all.length);
    expect(folded).toBe(`${'"'.repeat(7)}${"'".repeat(5)}${'-'.repeat(6)}${untouched}`);
    expect(foldTypographicPunctuation(folded)).toBe(folded);
  });

  it.each([
    ...dashes.map((d): [string, string] => [`${d}jazz`, '-jazz']),
    ...dashes.map((d): [string, string] => [`music ${d}jazz`, 'music -jazz']),
    ['music\t\u20131914', 'music\t-1914'],
    ['music\n\u2014\u65e5\u672c', 'music\n-\u65e5\u672c'],
    ['music\u00a0\u2013\u0663', 'music\u00a0-\u0663'],
    ['World War, 1939\u20131945', 'World War, 1939\u20131945'],
    ['A \u2014 B', 'A \u2014 B'],
    ['A\u2014B', 'A\u2014B'],
    ['jazz \u2013', 'jazz \u2013'],
    ['\u2013\u2013jazz', '\u2013\u2013jazz'],
    ['\u2013', '\u2013'],
    ['\u2015jazz', '\u2015jazz'],
    ['\u201c\u2013jazz\u201d', '\u201c\u2013jazz\u201d'],
    ['-jazz', '-jazz'],
  ])('normalizeExclusionDashes(%j) → %j (idempotent)', (input, expected) => {
    expect(normalizeExclusionDashes(input)).toBe(expected);
    expect(normalizeExclusionDashes(expected)).toBe(expected);
  });

  const punctuationWorstCases: Array<[string, (length: number) => string]> = [
    ['section prefix with newline', (n) => `${repeatTo('\u00a71 x', n - 2)}\ny`],
    ['CRLF whitespace', (n) => repeatTo('  \r\n', n)],
    ['spaces', (n) => ' '.repeat(n)],
    ['em dashes', (n) => '\u2014'.repeat(n)],
    ['spaced en dashes', (n) => repeatTo(' \u2013 ', n)],
    ['en dashes', (n) => '\u2013'.repeat(n)],
    ['exclusion dash before letter', (n) => repeatTo(' \u2013a', n)],
    ['repeated typographic mix', (n) => repeatTo('\u201c\u201d\u2019\u2014', n)],
  ];

  it.each(punctuationWorstCases)(
    'foldTypographicPunctuation stays linear: %s',
    { timeout: 0 },
    (_name, make) => {
      const { largeMs, ratio } = cpuScaling(foldTypographicPunctuation, make);
      expect(ratio).toBeLessThan(256);
      expect(largeMs).toBeLessThan(250);
    },
  );

  it.each(punctuationWorstCases)(
    'normalizeExclusionDashes stays linear: %s',
    { timeout: 0 },
    (_name, make) => {
      const { largeMs, ratio } = cpuScaling(normalizeExclusionDashes, make);
      expect(ratio).toBeLessThan(256);
      expect(largeMs).toBeLessThan(250);
    },
  );
});
