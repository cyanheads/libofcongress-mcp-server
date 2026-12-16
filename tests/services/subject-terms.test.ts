/**
 * @fileoverview Tests for the `subject` filter normalization — an LCSH heading or a facet term
 * becomes the lowercase, date-free terms LOC's subject facet indexes.
 * @module tests/services/subject-terms.test
 */

import { describe, expect, it } from 'vitest';
import {
  alternateAbbreviatedPlaceTerms,
  subjectFacetTerms,
} from '@/services/loc-api/subject-terms.js';
import { cpuScaling, repeatTo } from '../helpers/cpu-scaling.js';

describe('subjectFacetTerms', () => {
  it.each([
    ['World War, 1939-1945', ['world war']],
    ['world war', ['world war']],
    ['United States--History--Civil War, 1861-1865', ['united states', 'history', 'civil war']],
    ['Transportation--Oklahoma--Maps', ['transportation', 'oklahoma', 'maps']],
    ['World War, 1939-1945 -- Personal Narratives', ['world war', 'personal narratives']],
    ['Dust storms --Oklahoma', ['dust storms', 'oklahoma']],
    [
      'United States--Politics and government--1861-1865',
      ['united states', 'politics and government'],
    ],
    ['United States--History--1945-', ['united states', 'history']],
    ['Washington (D.C.)--1812', ['washington (d.c.)']],
    ['Fort Reno (Okla.)', ['fort reno (okla.)']],
    ['  Jazz  ', ['jazz']],
  ])('%j → %j', (subject, terms) => {
    expect(subjectFacetTerms(subject)).toEqual(terms);
  });

  it('keeps a comma that is not followed by a date', () => {
    expect(subjectFacetTerms('Photography, Aerial')).toEqual(['photography, aerial']);
  });

  it('keeps a century, which is not a year or year range', () => {
    expect(subjectFacetTerms('Chicago (Ill.)--History--19th century')).toEqual([
      'chicago (ill.)',
      'history',
      '19th century',
    ]);
  });

  it('keeps a value that is only a date whole, so the filter never silently widens', () => {
    expect(subjectFacetTerms('1861-1865')).toEqual(['1861-1865']);
  });

  it('drops empty components left by doubled or edge separators', () => {
    expect(subjectFacetTerms('--Civil war----Religious aspects--')).toEqual([
      'civil war',
      'religious aspects',
    ]);
  });

  it.each([
    ['A\u2014B', ['a', 'b']],
    ['A \u2014 B', ['a', 'b']],
    ['A\u2014 B', ['a', 'b']],
    ['A \u2014B', ['a', 'b']],
    ['A \u2013 B', ['a', 'b']],
    ['A\u00a0\u2013\u00a0B', ['a', 'b']],
    ['A \u2013\u2013 B', ['a', 'b']],
    ['A \u2013 \u2013 B', ['a', 'b']],
    ['A \u2014 \u2013 B', ['a', 'b']],
    ['A\u2013B', ['a-b']],
    ['A \u2013B', ['a -b']],
    ['A\u2013 B', ['a- b']],
    ['A - B', ['a - b']],
    ['Sino\u2013Japanese War', ['sino-japanese war']],
    ['Sino\u2010Japanese War', ['sino-japanese war']],
    ['Sino\u2011Japanese War', ['sino-japanese war']],
    ['Sino\u2012Japanese War', ['sino-japanese war']],
    ['Sino\u2212Japanese War', ['sino-japanese war']],
    ['A\u2015B', ['a\u2015b']],
    [
      'United States\u2014History\u2014Civil War, 1861\u20131865',
      ['united states', 'history', 'civil war'],
    ],
    [
      'United States \u2014 History \u2014 Civil War, 1861\u20131865',
      ['united states', 'history', 'civil war'],
    ],
    [
      'United States \u2013 History \u2013 Civil War, 1861\u20131865',
      ['united states', 'history', 'civil war'],
    ],
    ['United States\u2014History\u20141945\u2013', ['united states', 'history']],
    ['1861\u20131865', ['1861-1865']],
    ['  1861\u20131865  ', ['1861-1865']],
    ['\u2014', ['--']],
    [' \u2013 ', ['--']],
    ['1861 \u2014 1865', ['1861--1865']],
    ['\u201cquoted\u201d', ['\u201cquoted\u201d']],
    ['Women\u2019s rights', ['women\u2019s rights']],
  ])(
    'folds typographic dashes before splitting and leaves quotes intact: %j → %j',
    (subject, terms) => {
      expect(subjectFacetTerms(subject)).toEqual(terms);
    },
  );
});

describe('alternateAbbreviatedPlaceTerms (#116)', () => {
  const ALL_58 = [
    'Ala.',
    'Alta.',
    'Ariz.',
    'Ark.',
    'B.C.',
    'Calif.',
    'Colo.',
    'Conn.',
    'D.C.',
    'Del.',
    'Fla.',
    'Ga.',
    'Ill.',
    'Ind.',
    'Kan.',
    'Ky.',
    'La.',
    'Man.',
    'Mass.',
    'Md.',
    'Me.',
    'Mich.',
    'Minn.',
    'Miss.',
    'Mo.',
    'Mont.',
    'N.B.',
    'N.C.',
    'N.D.',
    'N.H.',
    'N.J.',
    'N.M.',
    'N.S.',
    'N.W.T.',
    'N.Y.',
    'Neb.',
    'Nev.',
    'Nfld.',
    'Okla.',
    'Ont.',
    'Or.',
    'P.E.I.',
    'P.R.',
    'Pa.',
    'Qu\u00e9.',
    'R.I.',
    'S.C.',
    'S.D.',
    'Sask.',
    'Tenn.',
    'Tex.',
    'V.I.',
    'Va.',
    'Vt.',
    'W. Va.',
    'Wash.',
    'Wis.',
    'Wyo.',
  ] as const;
  const PERIOD_ONLY = new Set(['del.', 'miss.', 'mo.', 'tex.']);

  it('has exactly 58 unique entries (4 period-only, 54 both-forms) and matches case-insensitively', () => {
    expect(ALL_58).toHaveLength(58);
    expect(new Set(ALL_58.map((a) => a.toLowerCase())).size).toBe(58);
    let periodOnlyCount = 0;
    for (const abbr of ALL_58) {
      const lower = abbr.toLowerCase();
      const bare = lower.slice(0, -1);
      expect(alternateAbbreviatedPlaceTerms([`place, ${lower}`])).toEqual([`place, ${bare}`]);
      expect(alternateAbbreviatedPlaceTerms([`Place, ${abbr}`])).toEqual([
        `Place, ${abbr.slice(0, -1)}`,
      ]);
      if (PERIOD_ONLY.has(lower)) {
        periodOnlyCount++;
        expect(alternateAbbreviatedPlaceTerms([`place, ${bare}`])).toEqual([]);
        expect(alternateAbbreviatedPlaceTerms([`Avery, ${abbr.slice(0, -1)}`])).toEqual([]);
      } else {
        expect(alternateAbbreviatedPlaceTerms([`place, ${bare}`])).toEqual([`place, ${lower}`]);
      }
    }
    expect(periodOnlyCount).toBe(4);
  });

  it.each([
    'pa.',
    'pa',
    'man',
    'mass',
    'ill',
    'or',
    ', pa.',
    '   , pa.',
    'gettysburg, ',
    'gettysburg, pa..',
    'avery, tex',
    'truman, harry s.',
    'washington (d.c.)',
    'fort reno (okla.)',
    'gettysburg, battle of, gettysburg, pa., 1863, in art',
    'maps',
    '',
  ])('returns no alternate for %j', (term) => {
    expect(alternateAbbreviatedPlaceTerms([term])).toEqual([]);
  });

  it('trims surrounding whitespace, preserves internal periods, and composes with subjectFacetTerms', () => {
    expect(alternateAbbreviatedPlaceTerms([])).toEqual([]);
    expect(alternateAbbreviatedPlaceTerms(['  harpers ferry, w. va.  '])).toEqual([
      'harpers ferry, w. va',
    ]);
    expect(alternateAbbreviatedPlaceTerms(['harpers ferry, w. va'])).toEqual([
      'harpers ferry, w. va.',
    ]);
    expect(
      alternateAbbreviatedPlaceTerms(
        subjectFacetTerms('Gettysburg, Battle of, Gettysburg, Pa., 1863'),
      ),
    ).toEqual(['gettysburg, battle of, gettysburg, pa']);
    expect(
      alternateAbbreviatedPlaceTerms(subjectFacetTerms('Gettysburg, Battle of, Gettysburg, Pa.')),
    ).toEqual(['gettysburg, battle of, gettysburg, pa']);
    expect(alternateAbbreviatedPlaceTerms(subjectFacetTerms('Montr\u00e9al, Qu\u00e9.'))).toEqual([
      'montr\u00e9al, qu\u00e9',
    ]);
    expect(
      alternateAbbreviatedPlaceTerms(
        subjectFacetTerms(
          'Gettysburg, Pa.\u2014Gettysburg, Pa., 1863\u2014Maps\u2014Antietam, Md.',
        ),
      ),
    ).toEqual(['gettysburg, pa', 'antietam, md']);
  });
});

describe('subjectFacetTerms scan time (5k → 320k characters)', () => {
  const worstCases: Array<[string, (length: number) => string]> = [
    ['section prefix with newline', (n) => `${repeatTo('\u00a71 x', n - 2)}\ny`],
    ['CRLF whitespace', (n) => repeatTo('  \r\n', n)],
    ['CRLF whitespace ending in en dash', (n) => `${repeatTo('  \r\n', n - 1)}\u2013`],
    ['spaces', (n) => ' '.repeat(n)],
    ['spaces ending in em dash', (n) => `${' '.repeat(n - 1)}\u2014`],
    ['em dashes', (n) => '\u2014'.repeat(n)],
    ['spaced en dashes', (n) => repeatTo(' \u2013 ', n)],
    ['en dashes', (n) => '\u2013'.repeat(n)],
    ['repeated commas', (n) => repeatTo(', ', n)],
  ];

  it.each(worstCases)('grows linearly: %s', { timeout: 0 }, (_name, make) => {
    const { largeMs, ratio } = cpuScaling(subjectFacetTerms, make);
    expect(ratio).toBeLessThan(256);
    expect(largeMs).toBeLessThan(250);
  });
});
