/**
 * @fileoverview Tests for the LOC date-range grammar — bound parsing, normalization, open-side
 * fills, and the range checks that run before any request.
 * @module tests/services/date-range.test
 */

import { describe, expect, it, vi } from 'vitest';
import {
  type DateBound,
  parseDateBound,
  resolveDateRange,
  yearBound,
} from '@/services/loc-api/date-range.js';

/** Parses a bound the test expects to be valid. */
function bound(value: number | string): DateBound {
  const parsed = parseDateBound(value);
  if (!parsed.ok) throw new Error(`expected ${value} to parse: ${parsed.problem}`);
  return parsed.bound;
}

describe('parseDateBound', () => {
  it.each([
    [1912, '1912'],
    [500, '500'],
    ['1912', '1912'],
    ['1912-04', '1912-04'],
    ['1912-4', '1912-04'],
    ['1912-04-16', '1912-04-16'],
    ['1912-4-6', '1912-04-06'],
    ['0000', '0000'],
    ['1912-02-29', '1912-02-29'],
    ['2000-02-29', '2000-02-29'],
  ])('sends %j as %s', (value, text) => {
    expect(bound(value).text).toBe(text);
  });

  it('keeps the value as given for error reporting', () => {
    expect(bound('1912-4-6').given).toBe('1912-4-6');
    expect(bound(1912).given).toBe(1912);
  });

  it.each([
    ['1912-13', 'month 13 is not between 01 and 12'],
    ['1912-00', 'month 00 is not between 01 and 12'],
    ['1912-0-5', 'month 0 is not between 01 and 12'],
    ['1912-02-30', '1912-02 has 29 days'],
    ['1913-02-29', '1913-02 has 28 days'],
    ['1900-02-29', '1900-02 has 28 days'],
    ['1912-04-31', '1912-04 has 30 days'],
    ['1912-04-00', '1912-04 has 30 days'],
    ['1912-04-16T00', 'it is not in YYYY, YYYY-MM, or YYYY-MM-DD form'],
  ])('rejects %s: %s', (value, problem) => {
    expect(parseDateBound(value)).toEqual({ ok: false, problem });
  });

  it('spans the first through last day of its precision', () => {
    expect(bound('1912')).toMatchObject({ first: 19120101, last: 19121231 });
    expect(bound('1912-02')).toMatchObject({ first: 19120201, last: 19120229 });
    expect(bound('1912-04-16')).toMatchObject({ first: 19120416, last: 19120416 });
    expect(bound(1912)).toMatchObject({ first: 19120101, last: 19121231 });
  });
});

describe('resolveDateRange', () => {
  it('sends nothing when neither bound is set', () => {
    expect(resolveDateRange(undefined, undefined, 2026)).toEqual({ ok: true });
  });

  it.each([
    [yearBound(1920), yearBound(1933), '1920/1933'],
    [undefined, yearBound(1769), '0000/1769'],
    [undefined, yearBound(500), '0000/500'],
    [undefined, bound('1912-04-16'), '0000/1912-04-16'],
    [yearBound(1970), undefined, '1970/2026'],
    [bound('1912-04-16'), undefined, '1912-04-16/2026'],
    [yearBound(2026), undefined, '2026/2026'],
    [bound('2026-12-31'), undefined, '2026-12-31/2026'],
    [bound('1912'), bound('1912-04-16'), '1912/1912-04-16'],
    [bound('1912-04'), bound('1912-04-16'), '1912-04/1912-04-16'],
    [bound('1912-04-16'), bound('1912-04'), '1912-04-16/1912-04'],
    [bound('1912-04-16'), bound('1912-04-16'), '1912-04-16/1912-04-16'],
  ])('sends %j to %j as %s (current year 2026)', (start, end, dates) => {
    expect(resolveDateRange(start, end, 2026)).toEqual({ ok: true, dates });
  });

  it('rejects a start after the end, comparing the start’s first day to the end’s last', () => {
    expect(resolveDateRange(yearBound(1930), yearBound(1900), 2026)).toEqual({
      ok: false,
      message: 'date_start (1930) is later than date_end (1900).',
      data: { field: 'date_start', date_start: 1930, date_end: 1900 },
    });
    expect(resolveDateRange(bound('1912-4-17'), bound('1912-04-16'), 2026)).toEqual({
      ok: false,
      message: 'date_start (1912-04-17) is later than date_end (1912-04-16).',
      data: { field: 'date_start', date_start: '1912-4-17', date_end: '1912-04-16' },
    });
    expect(resolveDateRange(bound('1912-05'), bound('1912-04-30'), 2026).ok).toBe(false);
    expect(resolveDateRange(bound(1913), bound('1912-12-31'), 2026).ok).toBe(false);
  });

  it('rejects a lone start after the current year, naming the year', () => {
    expect(resolveDateRange(yearBound(2030), undefined, 2026)).toEqual({
      ok: false,
      message:
        'date_start (2030) is later than the current year (2026), so the open-ended range it starts can match nothing.',
      data: { field: 'date_start', date_start: 2030, current_year: 2026 },
    });
    expect(resolveDateRange(bound('2027-01-01'), undefined, 2026).ok).toBe(false);
  });

  it('defaults the current year to the clock', () => {
    vi.useFakeTimers({ now: new Date('2031-06-15T12:00:00Z') });
    try {
      expect(resolveDateRange(yearBound(1900), undefined)).toEqual({
        ok: true,
        dates: '1900/2031',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  // Characterization: boundary years within 0–9999 stay unpadded with no clamp flag.
  it.each([
    [yearBound(0), yearBound(0), '0/0'],
    [yearBound(0), undefined, '0/2026'],
    [undefined, yearBound(0), '0000/0'],
    [yearBound(0), yearBound(100), '0/100'],
    [yearBound(100), yearBound(500), '100/500'],
    [yearBound(999), yearBound(1000), '999/1000'],
    [yearBound(9999), yearBound(9999), '9999/9999'],
    [bound('0000'), yearBound(1942), '0000/1942'],
  ])('keeps in-range boundary %j to %j unpadded and unclamped as %s', (start, end, dates) => {
    const resolved = resolveDateRange(start, end, 2026);
    expect(resolved).toEqual({ ok: true, dates });
    expect(resolved).not.toHaveProperty('clampedStart');
  });

  it('rejects 100 to 0 as inverted and lone 9999 as later than current year without problem tag', () => {
    expect(resolveDateRange(yearBound(100), yearBound(0), 2026)).toEqual({
      ok: false,
      message: 'date_start (100) is later than date_end (0).',
      data: { field: 'date_start', date_start: 100, date_end: 0 },
    });
    expect(resolveDateRange(yearBound(9999), undefined, 2026)).toEqual({
      ok: false,
      message:
        'date_start (9999) is later than the current year (2026), so the open-ended range it starts can match nothing.',
      data: { field: 'date_start', date_start: 9999, current_year: 2026 },
    });
  });

  // #115: integer year bounds 0–9999 checked before dayKey(), inversion, and current-year checks.
  it.each([
    ['date_start > 9999 lone', yearBound(10_000), undefined, 'date_start', 10_000],
    ['date_start 8-digit pair', yearBound(19420101), yearBound(19421231), 'date_start', 19420101],
    ['both > 9999 (start wins)', yearBound(10_000), yearBound(10_001), 'date_start', 10_000],
    ['start > 9999 beats negative end', yearBound(10_000), yearBound(-50), 'date_start', 10_000],
    [
      'MAX_SAFE_INTEGER precision',
      yearBound(Number.MAX_SAFE_INTEGER),
      yearBound(Number.MAX_SAFE_INTEGER - 1),
      'date_start',
      Number.MAX_SAFE_INTEGER,
    ],
    ['date_end > 9999 lone', undefined, yearBound(10_000), 'date_end', 10_000],
    ['date_end 8-digit', yearBound(1942), yearBound(19421231), 'date_end', 19421231],
    [
      'date_end > 9999 beats negative start',
      yearBound(-100),
      yearBound(19420101),
      'date_end',
      19420101,
    ],
  ] as const)('rejects %s as year_above_max (#115)', (_label, start, end, field, value) => {
    const resolved = resolveDateRange(start, end, 2026);
    expect(resolved).toMatchObject({
      ok: false,
      problem: 'year_above_max',
      data: { field, [field]: value },
    });
    if (!resolved.ok) {
      expect(resolved.message).toContain(field);
      expect(resolved.message).toContain(String(value));
    }
  });

  it.each([
    ['BCE pair', yearBound(-100), yearBound(-50), -50],
    ['inverted BCE pair', yearBound(-100), yearBound(-200), -200],
    ['lone negative end', undefined, yearBound(-50), -50],
    ['zero start with -1 end', yearBound(0), yearBound(-1), -1],
    [
      'MIN_SAFE_INTEGER end',
      undefined,
      yearBound(Number.MIN_SAFE_INTEGER),
      Number.MIN_SAFE_INTEGER,
    ],
  ] as const)(
    'rejects %s as end_before_zero naming date_end (#115)',
    (_label, start, end, value) => {
      const resolved = resolveDateRange(start, end, 2026);
      expect(resolved).toMatchObject({
        ok: false,
        problem: 'end_before_zero',
        data: { field: 'date_end', date_end: value },
      });
      if (!resolved.ok) {
        expect(resolved.message).toContain('date_end');
        expect(resolved.message).toContain('BCE');
      }
    },
  );

  it.each([
    [yearBound(-100), yearBound(1942), '0000/1942'],
    [yearBound(-100), yearBound(0), '0000/0'],
    [yearBound(-100), yearBound(100), '0000/100'],
    [yearBound(-1), yearBound(9999), '0000/9999'],
    [yearBound(-100), undefined, '0000/2026'],
    [yearBound(-100), bound('1912-04-16'), '0000/1912-04-16'],
    [yearBound(-100), bound('0000-01-01'), '0000/0000-01-01'],
    [yearBound(Number.MIN_SAFE_INTEGER), yearBound(0), '0000/0'],
  ])('clamps negative start %j with end %j to %s (#115)', (start, end, dates) => {
    expect(resolveDateRange(start, end, 2026)).toEqual({
      ok: true,
      dates,
      clampedStart: true,
    });
  });
});
