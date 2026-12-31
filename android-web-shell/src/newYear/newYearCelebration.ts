import {
  computeYearTransition,
  getNewYearStorageKey,
  isNewYearsDay,
  isValidPreviewYear,
  parsePreviewNewYearParam,
  type YearTransition,
} from '../../../src/lib/newYearCelebration';
import type { ExtendedAndroidBridge } from '../shell/shellTypes';
import { appStorageGet, appStorageSet } from '../shell/storageAndCache';

export {
  buildDigitReelSequence,
  computeYearTransition,
  getNewYearStorageKey,
  isNewYearsDay,
  isValidPreviewYear,
  MAX_PREVIEW_NEW_YEAR,
  MIN_PREVIEW_NEW_YEAR,
  NEW_YEAR_STORAGE_KEY_PREFIX,
  parsePreviewNewYearParam,
  type YearDigitTransition,
  type YearTransition,
} from '../../../src/lib/newYearCelebration';

const inMemorySeenKeys = new Set<string>();

/**
 * Clears the process-local in-memory fallback set (intended for unit tests).
 */
export function resetInMemoryNewYearSeenCache(): void {
  inMemorySeenKeys.clear();
}

function isSeenValue(raw: string | null | undefined): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim().toLowerCase();
  return trimmed === '1' || trimmed === 'true' || trimmed === 'seen';
}

/**
 * Checks whether the New Year celebration for `newYear` has already been seen
 * using in-memory fallback, Android native storage bridge, and localStorage.
 */
export function hasSeenNewYearCelebration(
  newYear: number,
  bridge?: ExtendedAndroidBridge,
): boolean {
  const key = getNewYearStorageKey(newYear);
  if (inMemorySeenKeys.has(key)) {
    return true;
  }

  try {
    const stored = appStorageGet(bridge, key);
    if (stored.ok && isSeenValue(stored.value)) {
      inMemorySeenKeys.add(key);
      return true;
    }
  } catch {
    // Fall through to direct localStorage probe.
  }

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const direct = window.localStorage.getItem(key);
      if (isSeenValue(direct)) {
        inMemorySeenKeys.add(key);
        return true;
      }
    }
  } catch {
    // Ignore storage access errors in restricted WebViews.
  }

  return false;
}

/**
 * Persists the per-year seen marker across in-memory fallback, Android native
 * storage bridge, and direct localStorage key `cnc_new_year_celebration_seen_${newYear}`.
 */
export function markNewYearCelebrationSeen(
  newYear: number,
  bridge?: ExtendedAndroidBridge,
): boolean {
  const key = getNewYearStorageKey(newYear);
  inMemorySeenKeys.add(key);

  try {
    appStorageSet(bridge, key, '1');
  } catch {
    // Ignore native bridge or prefixed storage errors.
  }

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, '1');
    }
  } catch {
    // Ignore WebView localStorage quota/security errors; in-memory fallback remains set.
  }

  return true;
}

/**
 * Fast, side-effect-free eligibility check used by the shell hosts to decide
 * whether to load the lazy New Year overlay chunk on boot.
 */
export function isNewYearOverlayCandidate(
  now: Date = new Date(),
  search?: string,
  forcePreviewYear?: number,
): boolean {
  if (isValidPreviewYear(forcePreviewYear)) {
    return true;
  }
  if (parsePreviewNewYearParam(search, now) !== null) {
    return true;
  }
  return isNewYearsDay(now);
}

export interface NewYearTriggerOptions {
  now?: Date;
  search?: string;
  forcePreviewYear?: number;
  bridge?: ExtendedAndroidBridge;
}

export interface NewYearTriggerResolution {
  shouldShow: boolean;
  isPreview: boolean;
  transition: YearTransition | null;
}

/**
 * Resolves whether the overlay should run now, whether it is in QA preview mode,
 * and which dynamic `(oldYear -> newYear)` digit transition to animate.
 * Preview mode NEVER reads or writes persistence storage.
 */
export function resolveNewYearTrigger(
  options: NewYearTriggerOptions = {},
): NewYearTriggerResolution {
  const now =
    options.now instanceof Date && !Number.isNaN(options.now.getTime())
      ? options.now
      : new Date();

  if (isValidPreviewYear(options.forcePreviewYear)) {
    return {
      shouldShow: true,
      isPreview: true,
      transition: computeYearTransition(options.forcePreviewYear),
    };
  }

  const queryPreviewYear = parsePreviewNewYearParam(options.search, now);
  if (queryPreviewYear !== null) {
    return {
      shouldShow: true,
      isPreview: true,
      transition: computeYearTransition(queryPreviewYear),
    };
  }

  if (!isNewYearsDay(now)) {
    return {
      shouldShow: false,
      isPreview: false,
      transition: null,
    };
  }

  const targetYear = now.getFullYear();
  if (hasSeenNewYearCelebration(targetYear, options.bridge)) {
    return {
      shouldShow: false,
      isPreview: false,
      transition: null,
    };
  }

  return {
    shouldShow: true,
    isPreview: false,
    transition: computeYearTransition(targetYear),
  };
}
