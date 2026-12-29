import { useEffect } from '@lynx-js/react';

import { isWinterSnowSeason, msUntilNextLocalMidnight } from '../../lib/winterSeason';
import { getPresetPaletteColors } from '../../styles/themePresets';
import type { ThemeMode, ThemePreference, ThemePresetId } from '../../types/models';
import {
  callNativeBridge,
  extractSafeAreaInsetsFromPayload,
  extractThemeModeFromPayload,
  getGlobalEventEmitter,
  readGlobalProps,
} from './bootHelpers';
import type { SystemThemeWindowLike } from './types';

export interface UseHostEnvironmentSyncParams {
  theme: ThemeMode;
  themePreference: ThemePreference;
  themePreset: ThemePresetId;
  isWinterSeason: boolean;
  snowfallEnabled: boolean;
  canHandleBack: boolean;
  initialWinterSeason: boolean | undefined;
  systemThemeRef: { current: ThemeMode };
  isWinterSeasonRef: { current: boolean };
  setSystemTheme: (mode: ThemeMode) => void;
  setSafeAreaTop: (updater: (prev: number) => number) => void;
  setSafeAreaBottom: (updater: (prev: number) => number) => void;
  setIsWinterSeason: (updater: (prev: boolean) => boolean) => void;
}

export function useHostEnvironmentSync({
  theme,
  themePreference,
  themePreset,
  isWinterSeason,
  snowfallEnabled,
  canHandleBack,
  initialWinterSeason,
  systemThemeRef,
  isWinterSeasonRef,
  setSystemTheme,
  setSafeAreaTop,
  setSafeAreaBottom,
  setIsWinterSeason,
}: UseHostEnvironmentSyncParams) {
  useEffect(() => {
    const cleanups: Array<() => void> = [];
    const applySystemTheme = (next: ThemeMode) => {
      systemThemeRef.current = next;
      setSystemTheme(next);
    };
    try {
      const win =
        typeof window !== 'undefined' ? (window as unknown as SystemThemeWindowLike) : undefined;
      if (win && typeof win.matchMedia === 'function') {
        const mediaQuery = win.matchMedia('(prefers-color-scheme: dark)');
        const onMediaChange = (evt: { matches: boolean }) => {
          applySystemTheme(evt.matches ? 'dark' : 'light');
        };
        if (typeof mediaQuery.addEventListener === 'function') {
          mediaQuery.addEventListener('change', onMediaChange);
          cleanups.push(() => mediaQuery.removeEventListener?.('change', onMediaChange));
        } else if (typeof mediaQuery.addListener === 'function') {
          mediaQuery.addListener(onMediaChange);
          cleanups.push(() => mediaQuery.removeListener?.(onMediaChange));
        }
      }
      if (win) {
        const previousHook = win.__cncSystemThemeChanged;
        const wrappedHook = (next: ThemeMode) => {
          const parsed = extractThemeModeFromPayload(next);
          if (parsed) applySystemTheme(parsed);
          if (typeof previousHook === 'function') previousHook(next);
        };
        win.__cncSystemThemeChanged = wrappedHook;
        cleanups.push(() => {
          if (win.__cncSystemThemeChanged === wrappedHook) {
            if (previousHook) win.__cncSystemThemeChanged = previousHook;
            else delete win.__cncSystemThemeChanged;
          }
        });
      }
    } catch {}
    const emitter = getGlobalEventEmitter();
    if (emitter && typeof emitter.addListener === 'function') {
      const onSystemThemeEvent = (...args: unknown[]) => {
        const parsed = extractThemeModeFromPayload(args[0]);
        if (parsed) applySystemTheme(parsed);
      };
      emitter.addListener('systemThemeChanged', onSystemThemeEvent);
      cleanups.push(() => {
        try {
          emitter.removeListener?.('systemThemeChanged', onSystemThemeEvent);
        } catch {}
      });
    }
    return () => {
      for (const cleanup of cleanups) {
        try {
          cleanup();
        } catch {}
      }
    };
  }, [setSystemTheme, systemThemeRef]);

  useEffect(() => {
    const cleanups: Array<() => void> = [];
    const applySafeArea = (nextTop?: number, nextBottom?: number) => {
      if (typeof nextTop === 'number' && Number.isFinite(nextTop) && nextTop >= 0) {
        setSafeAreaTop((prev) => (prev === nextTop ? prev : nextTop));
      }
      if (typeof nextBottom === 'number' && Number.isFinite(nextBottom) && nextBottom >= 0) {
        setSafeAreaBottom((prev) => (prev === nextBottom ? prev : nextBottom));
      }
    };
    const latestProps = readGlobalProps();
    applySafeArea(latestProps.safeAreaTop, latestProps.safeAreaBottom);
    try {
      const win =
        typeof window !== 'undefined' ? (window as unknown as SystemThemeWindowLike) : undefined;
      if (win) {
        const previousHook = win.__cncSafeAreaInsets;
        const wrappedHook = (top: number, bottom: number) => {
          applySafeArea(top, bottom);
          if (typeof previousHook === 'function') previousHook(top, bottom);
        };
        win.__cncSafeAreaInsets = wrappedHook;
        cleanups.push(() => {
          if (win.__cncSafeAreaInsets === wrappedHook) {
            if (previousHook) win.__cncSafeAreaInsets = previousHook;
            else delete win.__cncSafeAreaInsets;
          }
        });
      }
    } catch {}
    const emitter = getGlobalEventEmitter();
    if (emitter && typeof emitter.addListener === 'function') {
      const onSafeAreaEvent = (...args: unknown[]) => {
        const patch = extractSafeAreaInsetsFromPayload(args[0]);
        applySafeArea(patch.safeAreaTop, patch.safeAreaBottom);
      };
      emitter.addListener('safeAreaInsetsChanged', onSafeAreaEvent);
      cleanups.push(() => {
        try {
          emitter.removeListener?.('safeAreaInsetsChanged', onSafeAreaEvent);
        } catch {}
      });
    }
    return () => {
      for (const cleanup of cleanups) {
        try {
          cleanup();
        } catch {}
      }
    };
  }, [setSafeAreaBottom, setSafeAreaTop]);

  useEffect(() => {
    const palette = getPresetPaletteColors(themePreset, theme);
    callNativeBridge('theme.set', {
      theme,
      themePreference,
      themePreset,
      canvasBg: palette.canvasBg,
    });
  }, [theme, themePreference, themePreset]);

  useEffect(() => {
    if (initialWinterSeason !== undefined) {
      return;
    }
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const syncSeason = () => {
      const next = isWinterSnowSeason();
      isWinterSeasonRef.current = next;
      setIsWinterSeason((prev) => (prev === next ? prev : next));
    };
    const scheduleMidnightSync = () => {
      if (timerId !== null) clearTimeout(timerId);
      timerId = setTimeout(() => {
        syncSeason();
        scheduleMidnightSync();
      }, msUntilNextLocalMidnight());
    };
    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        syncSeason();
        scheduleMidnightSync();
      }
    };
    syncSeason();
    scheduleMidnightSync();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    return () => {
      if (timerId !== null) clearTimeout(timerId);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [initialWinterSeason, isWinterSeasonRef, setIsWinterSeason]);

  useEffect(() => {
    callNativeBridge('snowfall.set', { enabled: snowfallEnabled });
    try {
      if (typeof document !== 'undefined' && document.documentElement) {
        document.documentElement.dataset.snowfall =
          isWinterSeason && snowfallEnabled ? 'on' : 'off';
      }
    } catch {}
  }, [isWinterSeason, snowfallEnabled]);

  useEffect(() => {
    callNativeBridge('nav.canGoBack', { canGoBack: canHandleBack });
  }, [canHandleBack]);
}
