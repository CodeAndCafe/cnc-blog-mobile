import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  buildDigitReelSequence,
  computeYearTransition,
  getNewYearStorageKey,
  isNewYearsDay,
  isValidPreviewYear,
  NEW_YEAR_STORAGE_KEY_PREFIX,
  parsePreviewNewYearParam,
} from '../lib/newYearCelebration';
import {
  getNewYearCopy,
  NEW_YEAR_LOCALE_TEMPLATES,
} from '../../android-web-shell/src/newYear/newYearStrings';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

describe('Annual January 1st New Year Celebration logic, i18n parity & single-mount guard', () => {
  it('detects January 1st in client local time and rejects surrounding dates', () => {
    expect(isNewYearsDay(new Date(2027, 0, 1, 0, 0, 0))).toBe(true);
    expect(isNewYearsDay(new Date(2027, 0, 1, 23, 59, 59))).toBe(true);
    expect(isNewYearsDay(new Date(2028, 0, 1, 12, 0, 0))).toBe(true);
    expect(isNewYearsDay(new Date(2030, 0, 1, 8, 30, 0))).toBe(true);

    expect(isNewYearsDay(new Date(2026, 11, 31, 23, 59, 59))).toBe(false);
    expect(isNewYearsDay(new Date(2027, 0, 2, 0, 0, 0))).toBe(false);
    expect(isNewYearsDay(new Date(2027, 1, 1, 12, 0, 0))).toBe(false);
    expect(isNewYearsDay(new Date('invalid'))).toBe(false);
  });

  it('computes dynamic year transitions across single-digit, decade, century, and millennium rollovers', () => {
    expect(computeYearTransition(2027)).toEqual({
      oldYear: 2026,
      newYear: 2027,
      digits: [
        { index: 0, oldDigit: '2', newDigit: '2', changed: false },
        { index: 1, oldDigit: '0', newDigit: '0', changed: false },
        { index: 2, oldDigit: '2', newDigit: '2', changed: false },
        { index: 3, oldDigit: '6', newDigit: '7', changed: true },
      ],
    });

    expect(computeYearTransition(2028).digits.filter((d) => d.changed)).toEqual([
      { index: 3, oldDigit: '7', newDigit: '8', changed: true },
    ]);

    expect(computeYearTransition(2030)).toEqual({
      oldYear: 2029,
      newYear: 2030,
      digits: [
        { index: 0, oldDigit: '2', newDigit: '2', changed: false },
        { index: 1, oldDigit: '0', newDigit: '0', changed: false },
        { index: 2, oldDigit: '2', newDigit: '3', changed: true },
        { index: 3, oldDigit: '9', newDigit: '0', changed: true },
      ],
    });

    expect(computeYearTransition(2100).digits.map((d) => d.changed)).toEqual([
      false,
      true,
      true,
      true,
    ]);

    expect(computeYearTransition(3000).digits.map((d) => d.changed)).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });

  it('builds a 10-step sequential odometer reel sequence landing cleanly on any target digit', () => {
    for (let digit = 0; digit <= 9; digit += 1) {
      const target = String(digit);
      const reel = buildDigitReelSequence(target);
      expect(reel).toHaveLength(10);
      expect(reel[reel.length - 1]).toBe(target);
      expect(new Set(reel).size).toBe(10);
    }
  });

  it('builds per-year storage keys and parses ?previewNewYear query parameters cleanly', () => {
    expect(getNewYearStorageKey(2027)).toBe(`${NEW_YEAR_STORAGE_KEY_PREFIX}2027`);
    expect(getNewYearStorageKey(2030)).toBe('cnc_new_year_celebration_seen_2030');

    expect(isValidPreviewYear(2027)).toBe(true);
    expect(isValidPreviewYear(2000)).toBe(true);
    expect(isValidPreviewYear(2999)).toBe(true);
    expect(isValidPreviewYear(1999)).toBe(false);
    expect(isValidPreviewYear(3000)).toBe(false);
    expect(isValidPreviewYear(2027.5)).toBe(false);

    // ?previewNewYear=1 transitions currentYear -> currentYear + 1 on non-Jan-1 (e.g. Dec 31)
    expect(parsePreviewNewYearParam('?previewNewYear=1', new Date(2026, 11, 31, 20, 0))).toBe(
      2027,
    );
    // ?previewNewYear=1 on Jan 1 transitions (currentYear - 1) -> currentYear
    expect(parsePreviewNewYearParam('?previewNewYear=1', new Date(2027, 0, 1, 9, 0))).toBe(2027);
    expect(parsePreviewNewYearParam('?previewNewYear=true', new Date(2026, 5, 10))).toBe(2027);
    expect(parsePreviewNewYearParam('?foo=bar&previewNewYear=2030', new Date(2026, 5, 10))).toBe(
      2030,
    );
    expect(parsePreviewNewYearParam('?previewNewYear=0', new Date(2026, 11, 31))).toBeNull();
    expect(parsePreviewNewYearParam('?previewNewYear=1999', new Date(2026, 11, 31))).toBeNull();
    expect(parsePreviewNewYearParam('?previewNewYear=abc', new Date(2026, 11, 31))).toBeNull();
    expect(parsePreviewNewYearParam('', new Date(2026, 11, 31))).toBeNull();
  });

  it('keeps vi/en/ja New Year locale strings 1:1 synchronized between src/locales/*.json and shell strings with zero em/en dashes', () => {
    for (const lang of ['vi', 'en', 'ja'] as const) {
      const rawJson = fs.readFileSync(
        path.join(PROJECT_ROOT, 'src', 'locales', `${lang}.json`),
        'utf8',
      );
      expect(rawJson).not.toContain('\u2014');
      expect(rawJson).not.toContain('\u2013');
      const parsed = JSON.parse(rawJson) as {
        newYear?: Record<string, string>;
      };
      expect(parsed.newYear).toEqual(NEW_YEAR_LOCALE_TEMPLATES[lang]);
    }

    const viCopy = getNewYearCopy('vi', 2026, 2027);
    expect(viCopy.farewell).toBe('Tạm biệt 2026');
    expect(viCopy.greeting).toBe('Chúc Mừng Năm Mới 2027!');
    expect(viCopy.skip).toBe('Bỏ qua');

    const enCopy = getNewYearCopy('en', 2026, 2027);
    expect(enCopy.farewell).toBe('Farewell 2026');
    expect(enCopy.greeting).toBe('Happy New Year 2027!');
    expect(enCopy.skip).toBe('Skip');

    const jaCopy = getNewYearCopy('ja', 2026, 2027);
    expect(jaCopy.farewell).toBe('さようなら 2026');
    expect(jaCopy.greeting).toBe('あけましておめでとう 2027！');
    expect(jaCopy.skip).toBe('スキップ');
  });

  it('mounts NewYearCelebrationOverlay strictly ONCE per shell host and never inside ReactLynx src/App.tsx', () => {
    const lynxAppSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'App.tsx'), 'utf8');
    const androidShellAppSrc = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell', 'src', 'App.tsx'),
      'utf8',
    );
    const webPreviewAppSrc = fs.readFileSync(
      path.join(PROJECT_ROOT, 'web-preview', 'src', 'App.tsx'),
      'utf8',
    );

    expect(lynxAppSrc).not.toContain('NewYearCelebrationOverlay');
    expect(androidShellAppSrc.match(/<NewYearCelebrationOverlay\b/g) ?? []).toHaveLength(1);
    expect(webPreviewAppSrc.match(/<NewYearCelebrationOverlay\b/g) ?? []).toHaveLength(1);
  });
});
