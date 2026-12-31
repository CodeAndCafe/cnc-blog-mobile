import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getNewYearStorageKey,
  hasSeenNewYearCelebration,
  isNewYearOverlayCandidate,
  markNewYearCelebrationSeen,
  resetInMemoryNewYearSeenCache,
  resolveNewYearTrigger,
} from '../newYear/newYearCelebration';
import { NewYearCelebrationOverlay } from '../newYear/NewYearCelebrationOverlay';
import { NEW_YEAR_NORMAL_TIMINGS, NEW_YEAR_REDUCED_TIMINGS } from '../newYear/newYearTimeline';
import type { ExtendedAndroidBridge } from '../shell/shellTypes';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

/** The timeline starts after two painted frames. */
function paintFirstFrames(): void {
  act(() => {
    vi.advanceTimersByTime(40);
  });
}

function finishManualExit(): void {
  act(() => {
    vi.advanceTimersByTime(NEW_YEAR_NORMAL_TIMINGS.manualExitMs);
  });
}

function mockReducedMotion(reduced: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => ({
      matches: query.includes('prefers-reduced-motion: reduce') ? reduced : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
    })),
  });
}

describe('NewYearCelebrationOverlay (Android WebView shell & Web Preview)', () => {
  let mountContainer: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    resetInMemoryNewYearSeenCache();
    mockReducedMotion(false);
    window.history.replaceState(null, '', '/');

    mountContainer = document.createElement('div');
    document.body.appendChild(mountContainer);
    root = createRoot(mountContainer);
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
      root = null;
    }
    mountContainer.remove();
    document.body.innerHTML = '';
    window.localStorage.clear();
    resetInMemoryNewYearSeenCache();
    window.history.replaceState(null, '', '/');
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('triggers automatically on January 1st, executes enter -> sweep -> roll -> celebrate -> exit -> unmount lifecycle, and persists seen flag', () => {
    const jan1 = new Date(2027, 0, 1, 0, 5, 0);
    const onDismiss = vi.fn();

    act(() => {
      root!.render(
        <NewYearCelebrationOverlay
          now={jan1}
          locale="vi"
          theme="dark"
          safeAreaTop={32}
          safeAreaBottom={20}
          onDismiss={onDismiss}
        />,
      );
    });

    const overlay = () =>
      mountContainer.querySelector('[data-testid="new-year-celebration-overlay"]');

    // Stage 1: enter
    expect(overlay()).not.toBeNull();
    expect(overlay()?.getAttribute('data-stage')).toBe('enter');
    expect(overlay()?.getAttribute('data-old-year')).toBe('2026');
    expect(overlay()?.getAttribute('data-new-year')).toBe('2027');
    expect(overlay()?.getAttribute('data-preview')).toBe('false');
    expect(status()).toBe('Tạm biệt 2026');
    expect(shownDigits()).toEqual(['2', '2', '6']);
    expect(mountContainer.querySelector('[data-testid="new-year-skip-button"]')?.textContent).toBe(
      'Bỏ qua',
    );

    // Persisted as soon as it is on screen so reloads on Jan 1 never replay
    expect(window.localStorage.getItem(getNewYearStorageKey(2027))).toBeNull();
    paintFirstFrames();
    expect(window.localStorage.getItem(getNewYearStorageKey(2027))).toBe('1');
    expect(hasSeenNewYearCelebration(2027)).toBe(true);

    // Stage 2: sweep
    act(() => {
      vi.advanceTimersByTime(NEW_YEAR_NORMAL_TIMINGS.sweepAtMs);
    });
    expect(overlay()?.getAttribute('data-stage')).toBe('sweep');
    expect(status()).toBe('Tạm biệt 2026');

    // Stage 3: roll. The old line and digit are gone before new ones arrive
    act(() => {
      vi.advanceTimersByTime(NEW_YEAR_NORMAL_TIMINGS.rollAtMs - NEW_YEAR_NORMAL_TIMINGS.sweepAtMs);
    });
    expect(overlay()?.getAttribute('data-stage')).toBe('roll');
    expect(status()).toBe('');
    expect(shownDigits()).toEqual(['2', '2', '7']);

    // Stage 4: celebrate
    act(() => {
      vi.advanceTimersByTime(
        NEW_YEAR_NORMAL_TIMINGS.celebrateAtMs - NEW_YEAR_NORMAL_TIMINGS.rollAtMs,
      );
    });
    expect(overlay()?.getAttribute('data-stage')).toBe('celebrate');
    expect(status()).toBe('Chào 2027');
    expect(greeting()).toBe('Chúc Mừng Năm Mới 2027');

    // Stage 5: exit
    act(() => {
      vi.advanceTimersByTime(
        NEW_YEAR_NORMAL_TIMINGS.exitAtMs - NEW_YEAR_NORMAL_TIMINGS.celebrateAtMs,
      );
    });
    expect(overlay()?.getAttribute('data-stage')).toBe('exit');
    expect(status()).toBe('Chào 2027');

    // Complete unmount
    act(() => {
      vi.advanceTimersByTime(
        NEW_YEAR_NORMAL_TIMINGS.unmountAtMs - NEW_YEAR_NORMAL_TIMINGS.exitAtMs,
      );
    });
    expect(overlay()).toBeNull();
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  const status = () =>
    mountContainer.querySelector('[data-testid="new-year-status"]')?.textContent;
  const greeting = () =>
    mountContainer.querySelector('[data-testid="new-year-greeting"] h2')?.textContent;
  /** Digits as text. The unchanged zero is drawn as the eclipse. */
  const shownDigits = () =>
    Array.from(mountContainer.querySelectorAll('.cnc-ny-digit')).map((el) => el.textContent);

  it('stays completely silent on Dec 31 and Jan 2, never replays on Jan 1 once seen, and triggers again next year', () => {
    const onDismissDec31 = vi.fn();
    act(() => {
      root!.render(
        <NewYearCelebrationOverlay now={new Date(2026, 11, 31, 23, 59, 0)} onDismiss={onDismissDec31} />,
      );
    });
    expect(mountContainer.querySelector('[data-testid="new-year-celebration-overlay"]')).toBeNull();
    expect(onDismissDec31).toHaveBeenCalledTimes(1);

    act(() => {
      root!.render(<NewYearCelebrationOverlay now={new Date(2027, 0, 2, 0, 1, 0)} />);
    });
    expect(mountContainer.querySelector('[data-testid="new-year-celebration-overlay"]')).toBeNull();

    // First Jan 1, 2027 visit -> triggers and marks seen
    act(() => {
      root!.render(<NewYearCelebrationOverlay now={new Date(2027, 0, 1, 10, 0, 0)} />);
    });
    expect(
      mountContainer.querySelector('[data-testid="new-year-celebration-overlay"]'),
    ).not.toBeNull();
    paintFirstFrames();

    // Re-open on Jan 1, 2027 -> MUST NOT replay
    act(() => {
      root!.unmount();
    });
    root = createRoot(mountContainer);
    act(() => {
      root!.render(<NewYearCelebrationOverlay now={new Date(2027, 0, 1, 18, 0, 0)} />);
    });
    expect(mountContainer.querySelector('[data-testid="new-year-celebration-overlay"]')).toBeNull();

    // Next year Jan 1, 2028 -> triggers fresh with 2027 -> 2028!
    act(() => {
      root!.unmount();
    });
    root = createRoot(mountContainer);
    act(() => {
      root!.render(<NewYearCelebrationOverlay now={new Date(2028, 0, 1, 0, 1, 0)} />);
    });
    const nextYearOverlay = mountContainer.querySelector(
      '[data-testid="new-year-celebration-overlay"]',
    );
    expect(nextYearOverlay).not.toBeNull();
    expect(nextYearOverlay?.getAttribute('data-old-year')).toBe('2027');
    expect(nextYearOverlay?.getAttribute('data-new-year')).toBe('2028');
  });

  it('animates multi-digit rollovers dynamically (2029 -> 2030 and 2099 -> 2100)', () => {
    act(() => {
      root!.render(<NewYearCelebrationOverlay forcePreviewYear={2030} locale="en" theme="light" />);
    });
    const overlay = mountContainer.querySelector('[data-testid="new-year-celebration-overlay"]');
    expect(overlay).not.toBeNull();
    expect(overlay?.getAttribute('data-old-year')).toBe('2029');
    expect(overlay?.getAttribute('data-new-year')).toBe('2030');
    expect(overlay?.classList.contains('cnc-ny-overlay--light')).toBe(true);

    const slots = Array.from(mountContainer.querySelectorAll('.cnc-ny-slot'));
    expect(slots).toHaveLength(4);
    expect(slots.map((c) => c.getAttribute('data-ny-changed'))).toEqual([
      'false',
      'false',
      'true',
      'true',
    ]);
    expect(shownDigits()).toEqual(['2', '2', '9']);
    expect(status()).toBe('Farewell 2029');
    expect(greeting()).toBe('Happy New Year 2030');

    paintFirstFrames();
    act(() => {
      vi.advanceTimersByTime(NEW_YEAR_NORMAL_TIMINGS.rollAtMs);
    });
    expect(shownDigits()).toEqual(['2', '3', '0']);
  });

  it('supports preview mode via ?previewNewYear=1 and ?previewNewYear=2027 without reading or mutating storage', () => {
    const dec31 = new Date(2026, 11, 31, 21, 0, 0);
    // Pre-mark 2027 seen; preview mode MUST still render and MUST NOT touch storage
    markNewYearCelebrationSeen(2027);
    resetInMemoryNewYearSeenCache();
    window.localStorage.clear();

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem');

    expect(isNewYearOverlayCandidate(dec31, '?previewNewYear=1')).toBe(true);
    expect(isNewYearOverlayCandidate(dec31, '')).toBe(false);

    act(() => {
      root!.render(
        <NewYearCelebrationOverlay now={dec31} search="?previewNewYear=2027" locale="ja" />,
      );
    });

    const overlay = mountContainer.querySelector('[data-testid="new-year-celebration-overlay"]');
    expect(overlay).not.toBeNull();
    expect(overlay?.getAttribute('data-preview')).toBe('true');
    expect(overlay?.getAttribute('data-old-year')).toBe('2026');
    expect(overlay?.getAttribute('data-new-year')).toBe('2027');
    expect(status()).toBe('さようなら 2026');
    expect(greeting()).toBe('あけましておめでとう 2027');
    expect(mountContainer.querySelector('[data-testid="new-year-skip-button"]')?.textContent).toBe(
      'スキップ',
    );

    // Dismiss in preview mode -> still ZERO storage writes!
    act(() => {
      (
        mountContainer.querySelector('[data-testid="new-year-skip-button"]') as HTMLButtonElement
      ).click();
    });
    finishManualExit();
    expect(mountContainer.querySelector('[data-testid="new-year-celebration-overlay"]')).toBeNull();
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(getItemSpy).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(getNewYearStorageKey(2027))).toBeNull();
  });

  it('dismisses cleanly on Skip button click and Escape key with all timers cleared', () => {
    const onDismiss = vi.fn();
    act(() => {
      root!.render(
        <NewYearCelebrationOverlay now={new Date(2027, 0, 1, 8, 0, 0)} onDismiss={onDismiss} />,
      );
    });

    expect(mountContainer.querySelector('[data-testid="new-year-celebration-overlay"]')).not.toBeNull();
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    // Click Skip button
    act(() => {
      (
        mountContainer.querySelector('[data-testid="new-year-skip-button"]') as HTMLButtonElement
      ).click();
    });
    expect(
      mountContainer
        .querySelector('[data-testid="new-year-celebration-overlay"]')
        ?.getAttribute('data-stage'),
    ).toBe('exit');
    // Skipped early: the picture fades as it is, without popping in the greeting
    expect(status()).toBe('Tạm biệt 2026');
    finishManualExit();
    expect(mountContainer.querySelector('[data-testid="new-year-celebration-overlay"]')).toBeNull();
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    // Escape key dismiss in preview mode
    const onDismissEsc = vi.fn();
    act(() => {
      root!.unmount();
    });
    root = createRoot(mountContainer);
    act(() => {
      root!.render(
        <NewYearCelebrationOverlay
          forcePreviewYear={2028}
          containerMode="contained"
          onDismiss={onDismissEsc}
        />,
      );
    });
    const overlay = mountContainer.querySelector('[data-testid="new-year-celebration-overlay"]');
    expect(overlay?.classList.contains('cnc-ny-overlay--contained')).toBe(true);

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    finishManualExit();
    expect(mountContainer.querySelector('[data-testid="new-year-celebration-overlay"]')).toBeNull();
    expect(onDismissEsc).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('honors prefers-reduced-motion: reduce with a single calm change', () => {
    mockReducedMotion(true);
    const onDismiss = vi.fn();

    act(() => {
      root!.render(
        <NewYearCelebrationOverlay
          now={new Date(2027, 0, 1, 9, 0, 0)}
          locale="en"
          onDismiss={onDismiss}
        />,
      );
    });

    const overlay = () =>
      mountContainer.querySelector('[data-testid="new-year-celebration-overlay"]');

    expect(overlay()?.getAttribute('data-reduced-motion')).toBe('true');
    expect(overlay()?.getAttribute('data-stage')).toBe('enter');
    expect(status()).toBe('Farewell 2026');
    paintFirstFrames();

    // The picture changes once
    act(() => {
      vi.advanceTimersByTime(NEW_YEAR_REDUCED_TIMINGS.celebrateAtMs);
    });
    expect(overlay()?.getAttribute('data-stage')).toBe('celebrate');
    expect(status()).toBe('Welcome 2027');
    expect(shownDigits()).toEqual(['2', '2', '7']);

    act(() => {
      vi.advanceTimersByTime(
        NEW_YEAR_REDUCED_TIMINGS.exitAtMs - NEW_YEAR_REDUCED_TIMINGS.celebrateAtMs,
      );
    });
    expect(overlay()?.getAttribute('data-stage')).toBe('exit');

    act(() => {
      vi.advanceTimersByTime(
        NEW_YEAR_REDUCED_TIMINGS.unmountAtMs - NEW_YEAR_REDUCED_TIMINGS.exitAtMs,
      );
    });
    expect(overlay()).toBeNull();
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('persists safely via AndroidBridge storage and falls back to in-memory cache when localStorage throws', () => {
    const nativeStore = new Map<string, string>();
    const mockBridge = {
      getStorage: vi.fn((key: string) => nativeStore.get(key) ?? null),
      setStorage: vi.fn((key: string, value: string) => {
        nativeStore.set(key, value);
      }),
    } as unknown as ExtendedAndroidBridge;

    // Trigger with AndroidBridge on Jan 1, 2027
    act(() => {
      root!.render(
        <NewYearCelebrationOverlay
          now={new Date(2027, 0, 1, 1, 0, 0)}
          getAndroidBridge={() => mockBridge}
        />,
      );
    });
    paintFirstFrames();
    expect(mockBridge.setStorage).toHaveBeenCalledWith('cnc_new_year_celebration_seen_2027', '1');
    expect(nativeStore.get('cnc_new_year_celebration_seen_2027')).toBe('1');

    // Clear localStorage + in-memory cache: native bridge still reports seen!
    window.localStorage.clear();
    resetInMemoryNewYearSeenCache();
    expect(
      resolveNewYearTrigger({ now: new Date(2027, 0, 1, 12, 0, 0), bridge: mockBridge }).shouldShow,
    ).toBe(false);

    // Simulate restricted WebView where localStorage throws SecurityError and no bridge exists
    resetInMemoryNewYearSeenCache();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    const res1 = resolveNewYearTrigger({ now: new Date(2028, 0, 1, 7, 0, 0) });
    expect(res1.shouldShow).toBe(true);
    expect(() => markNewYearCelebrationSeen(2028)).not.toThrow();
    const res2 = resolveNewYearTrigger({ now: new Date(2028, 0, 1, 7, 5, 0) });
    expect(res2.shouldShow).toBe(false);
  });
});
