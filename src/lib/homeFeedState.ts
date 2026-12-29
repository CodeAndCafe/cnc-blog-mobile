import { getLynxRuntime } from '../api/client';
import {
  getNativeStorageItem,
  setNativeStorageItem,
} from './nativeStorage';

export const HOME_FEED_STATE_STORAGE_KEY = 'home_feed_state_v1';

export interface HomeFeedViewState {
  page: number;
  selectedCategory: string | null;
  searchQuery: string;
  scrollTop: number;
}

const DEFAULT_HOME_FEED_STATE: HomeFeedViewState = {
  page: 1,
  selectedCategory: null,
  searchQuery: '',
  scrollTop: 0,
};

const sessionFeedStates = new WeakMap<object, HomeFeedViewState>();
const sessionScrollOffsets = new WeakMap<object, Map<string, number>>();
let fallbackFeedState: HomeFeedViewState | null = null;
const fallbackScrollOffsets = new Map<string, number>();

function normalizeHomeFeedState(raw: unknown): HomeFeedViewState {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_HOME_FEED_STATE };
  }
  const rec = raw as Record<string, unknown>;
  const page =
    typeof rec.page === 'number' && Number.isFinite(rec.page) && rec.page >= 1
      ? Math.floor(rec.page)
      : 1;
  const selectedCategory =
    typeof rec.selectedCategory === 'string' && rec.selectedCategory.trim().length > 0
      ? rec.selectedCategory.trim()
      : null;
  const searchQuery = typeof rec.searchQuery === 'string' ? rec.searchQuery : '';
  const scrollTop =
    typeof rec.scrollTop === 'number' && Number.isFinite(rec.scrollTop) && rec.scrollTop >= 0
      ? Math.round(rec.scrollTop)
      : 0;
  return { page, selectedCategory, searchQuery, scrollTop };
}

export function readHomeFeedState(sessionAnchor?: object | null): HomeFeedViewState {
  if (__MAIN_THREAD__) {
    return { ...DEFAULT_HOME_FEED_STATE };
  }
  if (sessionAnchor) {
    const existing = sessionFeedStates.get(sessionAnchor);
    if (existing) {
      return { ...existing };
    }
    return { ...DEFAULT_HOME_FEED_STATE };
  }
  if (fallbackFeedState) {
    return { ...fallbackFeedState };
  }
  const raw = getNativeStorageItem(HOME_FEED_STATE_STORAGE_KEY);
  if (raw) {
    try {
      fallbackFeedState = normalizeHomeFeedState(JSON.parse(raw));
      return { ...fallbackFeedState };
    } catch {
      // Ignore corrupt persisted state
    }
  }
  return { ...DEFAULT_HOME_FEED_STATE };
}

export function saveHomeFeedState(
  patch: Partial<HomeFeedViewState>,
  sessionAnchor?: object | null,
): HomeFeedViewState {
  'background only';
  const current = readHomeFeedState(sessionAnchor);
  const next = normalizeHomeFeedState({ ...current, ...patch });
  if (sessionAnchor) {
    sessionFeedStates.set(sessionAnchor, next);
  } else {
    fallbackFeedState = next;
  }
  try {
    setNativeStorageItem(HOME_FEED_STATE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage unavailability
  }
  return { ...next };
}

export function saveScreenScrollOffset(
  screenKey: string,
  scrollTop: number,
  sessionAnchor?: object | null,
): void {
  'background only';
  if (!screenKey) {
    return;
  }
  const safe = Number.isFinite(scrollTop) && scrollTop >= 0 ? Math.round(scrollTop) : 0;
  if (sessionAnchor) {
    let map = sessionScrollOffsets.get(sessionAnchor);
    if (!map) {
      map = new Map<string, number>();
      sessionScrollOffsets.set(sessionAnchor, map);
    }
    map.set(screenKey, safe);
    return;
  }
  fallbackScrollOffsets.set(screenKey, safe);
}

export function readScreenScrollOffset(
  screenKey: string,
  sessionAnchor?: object | null,
): number {
  if (__MAIN_THREAD__) {
    return 0;
  }
  if (sessionAnchor) {
    return sessionScrollOffsets.get(sessionAnchor)?.get(screenKey) ?? 0;
  }
  return fallbackScrollOffsets.get(screenKey) ?? 0;
}

export function restoreScrollViewOffset(elementId: string, scrollTop: number): void {
  'background only';
  if (!elementId || !Number.isFinite(scrollTop) || scrollTop <= 0) {
    return;
  }
  const offset = Math.round(scrollTop);
  try {
    const runtime = getLynxRuntime() as
      | {
          createSelectorQuery?: () => {
            select: (selector: string) => {
              invoke: (args: { method: string; params?: Record<string, unknown> }) => {
                exec: () => void;
              };
            };
          };
        }
      | undefined;
    if (typeof runtime?.createSelectorQuery === 'function') {
      runtime
        .createSelectorQuery()
        .select(`#${elementId}`)
        .invoke({ method: 'scrollTo', params: { offset, smooth: false } })
        .exec();
    }
  } catch {
    // Ignore when SelectorQuery is unavailable
  }
  try {
    if (typeof document !== 'undefined') {
      const el = document.getElementById(elementId) as { scrollTop?: number } | null;
      if (el && typeof el.scrollTop === 'number') {
        el.scrollTop = offset;
      }
    }
  } catch {
    // Ignore DOM access errors in worker contexts
  }
}

export function resetHomeFeedStateForTest(): void {
  fallbackFeedState = null;
  fallbackScrollOffsets.clear();
}
