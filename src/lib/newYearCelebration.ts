export const NEW_YEAR_STORAGE_KEY_PREFIX = 'cnc_new_year_celebration_seen_';
export const MIN_PREVIEW_NEW_YEAR = 2000;
export const MAX_PREVIEW_NEW_YEAR = 2999;

export interface YearDigitTransition {
  index: number;
  oldDigit: string;
  newDigit: string;
  changed: boolean;
}

export interface YearTransition {
  oldYear: number;
  newYear: number;
  digits: YearDigitTransition[];
}

/**
 * Returns true when `date` falls on January 1st in the client's local timezone.
 */
export function isNewYearsDay(date: Date = new Date()): boolean {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return false;
  }
  return date.getMonth() === 0 && date.getDate() === 1;
}

/**
 * Builds the per-year persistence key (`cnc_new_year_celebration_seen_${newYear}`).
 */
export function getNewYearStorageKey(newYear: number): string {
  return `${NEW_YEAR_STORAGE_KEY_PREFIX}${Math.trunc(newYear)}`;
}

/**
 * Computes the dynamic digit-by-digit transition from `newYear - 1` to `newYear`
 * (e.g. 2026 -> 2027, 2029 -> 2030, 2099 -> 2100). Never hardcodes a year.
 */
export function computeYearTransition(newYear: number): YearTransition {
  const safeNewYear = Number.isFinite(newYear) ? Math.trunc(newYear) : new Date().getFullYear();
  const oldYear = safeNewYear - 1;
  const rawOld = String(oldYear);
  const rawNew = String(safeNewYear);
  const padLen = Math.max(4, rawOld.length, rawNew.length);
  const oldPadded = rawOld.padStart(padLen, '0');
  const newPadded = rawNew.padStart(padLen, '0');

  const digits: YearDigitTransition[] = [];
  for (let index = 0; index < padLen; index += 1) {
    const oldDigit = oldPadded[index] ?? '0';
    const newDigit = newPadded[index] ?? '0';
    digits.push({
      index,
      oldDigit,
      newDigit,
      changed: oldDigit !== newDigit,
    });
  }

  return {
    oldYear,
    newYear: safeNewYear,
    digits,
  };
}

/**
 * Builds a deterministic 10-digit odometer reel sequence ending on `newDigit`.
 * Example: for '7' -> ['8', '9', '0', '1', '2', '3', '4', '5', '6', '7'].
 */
export function buildDigitReelSequence(newDigit: string): string[] {
  const parsed = Number.parseInt(newDigit, 10);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 9) {
    return ['1', '2', '3', '4', '5', '6', '7', '8', '9', newDigit];
  }
  const start = (parsed + 1) % 10;
  const sequence: string[] = [];
  for (let step = 0; step < 10; step += 1) {
    sequence.push(String((start + step) % 10));
  }
  return sequence;
}

export function isValidPreviewYear(year: unknown): year is number {
  return (
    typeof year === 'number' &&
    Number.isInteger(year) &&
    year >= MIN_PREVIEW_NEW_YEAR &&
    year <= MAX_PREVIEW_NEW_YEAR
  );
}

/**
 * Parses `?previewNewYear=1` / `?previewNewYear=true` / `?previewNewYear=2027`
 * from a URL query string. Returns the target `newYear` or `null` if inactive.
 */
export function parsePreviewNewYearParam(
  search?: string,
  now: Date = new Date(),
): number | null {
  let rawSearch = search;
  if (rawSearch === undefined) {
    try {
      rawSearch = typeof window !== 'undefined' ? window.location.search : '';
    } catch {
      rawSearch = '';
    }
  }
  if (!rawSearch) {
    return null;
  }

  try {
    const params = new URLSearchParams(rawSearch);
    const rawVal = params.get('previewNewYear')?.trim().toLowerCase();
    if (!rawVal) {
      return null;
    }

    if (rawVal === '1' || rawVal === 'true') {
      const safeNow =
        now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
      return isNewYearsDay(safeNow) ? safeNow.getFullYear() : safeNow.getFullYear() + 1;
    }

    if (/^\d{4}$/.test(rawVal)) {
      const parsed = Number.parseInt(rawVal, 10);
      if (isValidPreviewYear(parsed)) {
        return parsed;
      }
    }
  } catch {
    return null;
  }

  return null;
}
