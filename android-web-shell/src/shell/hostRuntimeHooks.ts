import { useEffect, type MutableRefObject } from 'react';
import type { LynxViewElement } from '@lynx-js/web-core/client';
import {
  measureHostViewportHeight,
  measureHostViewportWidth,
  normalizeMeasuredKeyboardDp,
  persistStoredKeyboardHeightDp,
  syncKeyboardCssAndGlobal,
} from './keyboardMetrics';
import {
  MIN_MEASURED_KEYBOARD_DP,
  SNOWFALL_EVENT_NAME,
  STORAGE_PREFIX,
  VIEWPORT_WIDTH_RESET_THRESHOLD_PX,
  type ExtendedAndroidBridge,
  type NativeChatBubbleStatus,
  type ThemeMode,
} from './shellTypes';
import {
  applySnowfallDomState,
  parseSnowfallEnabled,
} from './themeSurface';
import { isWinterSnowSeason, msUntilNextLocalMidnight } from '../winter/winterSeason';

export function useWinterSeasonSync(
  snowfallEnabledRef: MutableRefObject<boolean>,
  setInWinterSeason: (updater: (prev: boolean) => boolean) => void,
): void {
  useEffect(() => {
    let timerId: number | null = null;
    const syncSeason = () => {
      const next = isWinterSnowSeason();
      setInWinterSeason((prev) => (prev === next ? prev : next));
      applySnowfallDomState(snowfallEnabledRef.current);
    };
    const scheduleMidnight = () => {
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        syncSeason();
        scheduleMidnight();
      }, msUntilNextLocalMidnight());
    };
    const onVis = () => {
      if (!document.hidden) {
        syncSeason();
        scheduleMidnight();
      }
    };
    scheduleMidnight();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [setInWinterSeason, snowfallEnabledRef]);
}

export function createHostKeyboardAndViewportController(params: {
  el: LynxViewElement;
  lynxViewRef: MutableRefObject<LynxViewElement | null>;
  keyboardMetricsRef: MutableRefObject<{ heightDp: number; visible: boolean; measured: boolean }>;
  imeInsetsRef: MutableRefObject<{ imeBottom: number; imeVisible: boolean }>;
  maxViewportHeightRef: MutableRefObject<number>;
  lastViewportHeightRef: MutableRefObject<number>;
  lastViewportWidthRef: MutableRefObject<number>;
  preferElementWidth: boolean;
  getBridge?: () => ExtendedAndroidBridge | undefined;
  isEditableFocused: (el: LynxViewElement | null) => boolean;
  emitImeInsets: (imeBottomRaw: number, imeVisibleRaw: boolean, syncGlobalProps: boolean) => void;
}) {
  const {
    el,
    lynxViewRef,
    keyboardMetricsRef,
    imeInsetsRef,
    maxViewportHeightRef,
    lastViewportHeightRef,
    lastViewportWidthRef,
    preferElementWidth,
    getBridge,
    isEditableFocused,
    emitImeInsets,
  } = params;

  lastViewportHeightRef.current = measureHostViewportHeight(el);
  lastViewportWidthRef.current = measureHostViewportWidth(el, preferElementWidth);
  maxViewportHeightRef.current = Math.max(
    maxViewportHeightRef.current,
    lastViewportHeightRef.current,
    !preferElementWidth &&
      typeof window.innerHeight === 'number' &&
      Number.isFinite(window.innerHeight)
      ? Math.round(window.innerHeight)
      : 0,
  );

  const publishKeyboardMetrics = (
    heightDpRaw: number,
    visible: boolean,
    measured: boolean,
    persist: boolean,
  ) => {
    const normalized = normalizeMeasuredKeyboardDp(heightDpRaw);
    const nextHeight = normalized > 0 ? normalized : keyboardMetricsRef.current.heightDp;
    if (persist && normalized > 0) {
      persistStoredKeyboardHeightDp(normalized);
      syncKeyboardCssAndGlobal(normalized);
    }
    const nextMeasured = measured || nextHeight > 0;
    keyboardMetricsRef.current = { heightDp: nextHeight, visible, measured: nextMeasured };
    if (lynxViewRef.current) {
      lynxViewRef.current.globalProps = {
        ...(lynxViewRef.current.globalProps as Record<string, unknown> | undefined),
        keyboardHeightDp: nextHeight,
        keyboardVisible: visible,
      };
      lynxViewRef.current.sendGlobalEvent('keyboardMetricsChanged', [
        {
          heightDp: nextHeight,
          visible,
          measured: nextMeasured,
          viewportHeight: measureHostViewportHeight(el),
          viewportWidth: measureHostViewportWidth(el, preferElementWidth),
        },
      ]);
    }
  };

  const handleNativeKeyboardMetrics = (evt: Event) => {
    const detail = (
      evt as CustomEvent<{ heightDp?: unknown; visible?: unknown; measured?: unknown }>
    ).detail;
    if (!detail || typeof detail !== 'object') return;
    const nextHeight = normalizeMeasuredKeyboardDp(detail.heightDp);
    const nextMeasured =
      typeof detail.measured === 'boolean' ? detail.measured : nextHeight > 0;
    publishKeyboardMetrics(nextHeight, Boolean(detail.visible), nextMeasured, nextHeight > 0);
  };

  const handleHostViewportResize = () => {
    const nextHeight = measureHostViewportHeight(el);
    if (nextHeight <= 0) return;
    const nextWidth = measureHostViewportWidth(el, preferElementWidth);
    const vvHeight =
      typeof window.visualViewport?.height === 'number' &&
      Number.isFinite(window.visualViewport.height) &&
      window.visualViewport.height > 0
        ? Math.round(window.visualViewport.height)
        : nextHeight;

    if (
      nextWidth > 0 &&
      lastViewportWidthRef.current > 0 &&
      Math.abs(nextWidth - lastViewportWidthRef.current) > VIEWPORT_WIDTH_RESET_THRESHOLD_PX
    ) {
      lastViewportWidthRef.current = nextWidth;
      maxViewportHeightRef.current = preferElementWidth ? nextHeight : vvHeight;
      publishKeyboardMetrics(
        keyboardMetricsRef.current.heightDp,
        false,
        keyboardMetricsRef.current.measured,
        false,
      );
      if (nextHeight !== lastViewportHeightRef.current) {
        emitImeInsets(imeInsetsRef.current.imeBottom, imeInsetsRef.current.imeVisible, false);
      }
      return;
    }
    if (nextWidth > 0 && lastViewportWidthRef.current <= 0) {
      lastViewportWidthRef.current = nextWidth;
    }

    const measureTargetHeight = preferElementWidth ? nextHeight : vvHeight;
    if (measureTargetHeight > maxViewportHeightRef.current) {
      maxViewportHeightRef.current = measureTargetHeight;
    }
    const bridge = getBridge?.();
    const hasNativeKeyboardMetric =
      typeof bridge?.getKeyboardHeightDp === 'function' &&
      normalizeMeasuredKeyboardDp(bridge.getKeyboardHeightDp()) > 0;
    const winHeight =
      typeof window.innerHeight === 'number' &&
      Number.isFinite(window.innerHeight) &&
      window.innerHeight > 0
        ? Math.round(window.innerHeight)
        : 0;
    const canMeasureFallback =
      (winHeight > 0 ? winHeight - vvHeight : 0) >= MIN_MEASURED_KEYBOARD_DP ||
      isEditableFocused(lynxViewRef.current);
    const delta = maxViewportHeightRef.current - measureTargetHeight;

    if (!hasNativeKeyboardMetric && delta >= MIN_MEASURED_KEYBOARD_DP && canMeasureFallback) {
      publishKeyboardMetrics(delta, true, true, true);
    } else if (!hasNativeKeyboardMetric && keyboardMetricsRef.current.visible && delta < 80) {
      publishKeyboardMetrics(
        keyboardMetricsRef.current.heightDp,
        false,
        keyboardMetricsRef.current.measured,
        false,
      );
    }
    if (nextHeight !== lastViewportHeightRef.current) {
      emitImeInsets(imeInsetsRef.current.imeBottom, imeInsetsRef.current.imeVisible, false);
    }
  };

  return {
    handleNativeKeyboardMetrics,
    handleHostViewportResize,
  };
}

export function attachSnowfallAndMediaListeners(params: {
  lynxViewRef: MutableRefObject<LynxViewElement | null>;
  snowfallEnabledRef: MutableRefObject<boolean>;
  setSnowfallEnabled: (enabled: boolean) => void;
  syncGlobalPropsOnStorage: boolean;
  onSystemThemeChange: (theme: ThemeMode) => void;
  onA11yChange: () => void;
}): () => void {
  const {
    lynxViewRef,
    snowfallEnabledRef,
    setSnowfallEnabled,
    syncGlobalPropsOnStorage,
    onSystemThemeChange,
    onA11yChange,
  } = params;

  const handleSnowfallStorageEvent = (evt: StorageEvent) => {
    if (evt.key !== `${STORAGE_PREFIX}snowfallEnabled`) return;
    const nextEnabled = parseSnowfallEnabled(evt.newValue);
    snowfallEnabledRef.current = nextEnabled;
    setSnowfallEnabled(nextEnabled);
    applySnowfallDomState(nextEnabled);
    if (syncGlobalPropsOnStorage && lynxViewRef.current) {
      lynxViewRef.current.globalProps = {
        ...(lynxViewRef.current.globalProps as Record<string, unknown> | undefined),
        snowfallEnabled: nextEnabled,
      };
    }
  };

  const handleSnowfallWindowEvent = (evt: Event) => {
    const detail = (evt as CustomEvent<{ enabled?: unknown }>).detail;
    if (!detail || typeof detail.enabled !== 'boolean') return;
    if (snowfallEnabledRef.current !== detail.enabled) {
      snowfallEnabledRef.current = detail.enabled;
      setSnowfallEnabled(detail.enabled);
      applySnowfallDomState(detail.enabled);
    }
  };

  window.addEventListener('storage', handleSnowfallStorageEvent);
  window.addEventListener(SNOWFALL_EVENT_NAME, handleSnowfallWindowEvent);

  let mediaQuery: MediaQueryList | null = null;
  const handleMediaChange = (evt: MediaQueryListEvent) => {
    onSystemThemeChange(evt.matches ? 'dark' : 'light');
  };
  const a11yQueries: MediaQueryList[] = [];
  try {
    if (typeof window.matchMedia === 'function') {
      mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      mediaQuery.addEventListener?.('change', handleMediaChange);
      for (const query of [
        '(prefers-reduced-transparency: reduce)',
        '(prefers-reduced-motion: reduce)',
        '(prefers-contrast: more)',
      ]) {
        const mq = window.matchMedia(query);
        if (typeof mq.addEventListener === 'function') {
          mq.addEventListener('change', onA11yChange);
        } else if (typeof mq.addListener === 'function') {
          mq.addListener(onA11yChange);
        }
        a11yQueries.push(mq);
      }
    }
  } catch {
    // Ignore matchMedia listener errors in older WebViews.
  }

  return () => {
    window.removeEventListener('storage', handleSnowfallStorageEvent);
    window.removeEventListener(SNOWFALL_EVENT_NAME, handleSnowfallWindowEvent);
    mediaQuery?.removeEventListener?.('change', handleMediaChange);
    for (const mq of a11yQueries) {
      if (typeof mq.removeEventListener === 'function') {
        mq.removeEventListener('change', onA11yChange);
      } else if (typeof mq.removeListener === 'function') {
        mq.removeListener(onA11yChange);
      }
    }
  };
}

export function applyBubbleStatusGlobalUpdate(
  lynxView: LynxViewElement | null,
  lynxReady: boolean,
  parsedStatus: NativeChatBubbleStatus,
  pendingBubbleStatusRef: MutableRefObject<NativeChatBubbleStatus | null>,
): void {
  const bubblesEnabled =
    parsedStatus.bubblesSupported &&
    parsedStatus.notificationsEnabled &&
    parsedStatus.bubblesAllowed &&
    parsedStatus.permissionGranted;
  if (lynxView) {
    lynxView.globalProps = {
      ...(lynxView.globalProps as Record<string, unknown> | undefined),
      ...parsedStatus,
      bubblesEnabled,
    };
  }
  if (lynxReady && lynxView) {
    lynxView.sendGlobalEvent('bubbleStatusChanged', [parsedStatus]);
  } else {
    pendingBubbleStatusRef.current = parsedStatus;
  }
}

export function applyActiveBubblesGlobalUpdate(
  lynxView: LynxViewElement | null,
  lynxReady: boolean,
  activeBubbleIds: string[],
  pendingActiveBubblesRef: MutableRefObject<string[] | null>,
): void {
  const serializedIds = JSON.stringify(activeBubbleIds);
  if (lynxView) {
    lynxView.globalProps = {
      ...(lynxView.globalProps as Record<string, unknown> | undefined),
      activeBubbleIds: serializedIds,
    };
  }
  if (lynxReady && lynxView) {
    lynxView.sendGlobalEvent('activeBubblesChanged', [{ activeBubbleIds: serializedIds }]);
  } else {
    pendingActiveBubblesRef.current = activeBubbleIds;
  }
}
