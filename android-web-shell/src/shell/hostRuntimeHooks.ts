import { useEffect, type MutableRefObject } from 'react';
import type { LynxViewElement } from '@lynx-js/web-core/client';
import {
  measureHostViewportHeight,
  measureHostViewportWidth,
  normalizeMeasuredKeyboardDp,
  persistStoredKeyboardHeightDp,
  syncKeyboardCssAndGlobal,
} from './keyboardMetrics';
import { isPictureInPictureActive } from './pictureInPicture';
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
import {
  isAccountSurfacePresent,
  isChatSurfacePresent,
  isSnowfallSuppressedSurfacePresent,
} from '../winter/snowfallSurface';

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
  keyboardMetricsRef: MutableRefObject<{
    heightDp: number;
    liveHeightDp: number;
    visible: boolean;
    animating: boolean;
    progress: number;
    measured: boolean;
  }>;
  imeInsetsRef: MutableRefObject<{ imeBottom: number; imeVisible: boolean }>;
  maxViewportHeightRef: MutableRefObject<number>;
  lastViewportHeightRef: MutableRefObject<number>;
  lastViewportWidthRef: MutableRefObject<number>;
  preferElementWidth: boolean;
  getBridge?: () => ExtendedAndroidBridge | undefined;
  isEditableFocused: (el: LynxViewElement | null) => boolean;
  emitImeInsets: (
    imeBottomRaw: number,
    imeVisibleRaw: boolean,
    syncGlobalProps: boolean,
    liveHeightRaw?: number,
    animatingRaw?: boolean,
    progressRaw?: number,
  ) => void;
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
    liveHeightDpRaw?: number,
    animating = false,
    progress?: number,
  ) => {
    const normalized = normalizeMeasuredKeyboardDp(heightDpRaw);
    const nextHeight = normalized > 0 ? normalized : keyboardMetricsRef.current.heightDp;
    const nextLiveHeight =
      typeof liveHeightDpRaw === 'number' && Number.isFinite(liveHeightDpRaw) && liveHeightDpRaw >= 0
        ? Math.round(liveHeightDpRaw)
        : visible
          ? nextHeight
          : 0;
    const nextProgress =
      typeof progress === 'number' && Number.isFinite(progress)
        ? Math.max(0, Math.min(1, progress))
        : visible
          ? 1
          : 0;
    if (persist && normalized > 0) {
      persistStoredKeyboardHeightDp(normalized);
      syncKeyboardCssAndGlobal(normalized, nextLiveHeight);
    } else {
      syncKeyboardCssAndGlobal(nextHeight, nextLiveHeight);
    }
    const nextMeasured = measured || nextHeight > 0;
    const prev = keyboardMetricsRef.current;
    const nextViewportHeight = measureHostViewportHeight(el);
    const nextViewportWidth = measureHostViewportWidth(el, preferElementWidth);
    const unchanged =
      prev.heightDp === nextHeight &&
      prev.liveHeightDp === nextLiveHeight &&
      prev.visible === visible &&
      prev.animating === animating &&
      prev.measured === nextMeasured &&
      nextViewportHeight === lastViewportHeightRef.current &&
      nextViewportWidth === lastViewportWidthRef.current;
    if (unchanged) {
      return;
    }
    const globalPropsChanged = prev.heightDp !== nextHeight || prev.visible !== visible;
    keyboardMetricsRef.current = {
      heightDp: nextHeight,
      liveHeightDp: nextLiveHeight,
      visible,
      animating,
      progress: nextProgress,
      measured: nextMeasured,
    };
    if (lynxViewRef.current) {
      if (globalPropsChanged) {
        lynxViewRef.current.globalProps = {
          ...(lynxViewRef.current.globalProps as Record<string, unknown> | undefined),
          keyboardHeightDp: nextHeight,
          keyboardVisible: visible,
        };
      }
      lynxViewRef.current.sendGlobalEvent('keyboardMetricsChanged', [
        {
          heightDp: nextHeight,
          liveHeightDp: nextLiveHeight,
          visible,
          animating,
          progress: nextProgress,
          measured: nextMeasured,
          viewportHeight: nextViewportHeight,
          viewportWidth: nextViewportWidth,
        },
      ]);
    }
  };

  const handleNativeKeyboardMetrics = (evt: Event) => {
    if (isPictureInPictureActive()) return;
    const detail = (
      evt as CustomEvent<{
        heightDp?: unknown;
        liveHeightDp?: unknown;
        visible?: unknown;
        animating?: unknown;
        progress?: unknown;
        measured?: unknown;
      }>
    ).detail;
    if (!detail || typeof detail !== 'object') return;
    const nextHeight = normalizeMeasuredKeyboardDp(detail.heightDp);
    const nextVisible = Boolean(detail.visible);
    const nextLive =
      typeof detail.liveHeightDp === 'number' && Number.isFinite(detail.liveHeightDp)
        ? Math.max(0, Math.round(detail.liveHeightDp))
        : nextVisible
          ? nextHeight || keyboardMetricsRef.current.heightDp
          : 0;
    const nextAnimating = Boolean(detail.animating);
    const nextProgress =
      typeof detail.progress === 'number' && Number.isFinite(detail.progress)
        ? Math.max(0, Math.min(1, detail.progress))
        : nextVisible
          ? 1
          : 0;
    const nextMeasured =
      typeof detail.measured === 'boolean' ? detail.measured : nextHeight > 0;
    publishKeyboardMetrics(
      nextHeight,
      nextVisible,
      nextMeasured,
      nextHeight > 0 && !nextAnimating,
      nextLive,
      nextAnimating,
      nextProgress,
    );
  };

  let resizeRafId: number | null = null;

  const flushHostViewportResize = () => {
    if (isPictureInPictureActive()) return;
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
        0,
        false,
        0,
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
    const delta = maxViewportHeightRef.current - measureTargetHeight;
    const needsFallbackEval =
      delta >= MIN_MEASURED_KEYBOARD_DP || (keyboardMetricsRef.current.visible && delta < 80);

    if (needsFallbackEval) {
      const bridge = getBridge?.();
      const hasNativeKeyboardMetric =
        keyboardMetricsRef.current.measured ||
        (typeof bridge?.getKeyboardHeightDp === 'function' &&
          normalizeMeasuredKeyboardDp(bridge.getKeyboardHeightDp()) > 0);
      const winHeight =
        typeof window.innerHeight === 'number' &&
        Number.isFinite(window.innerHeight) &&
        window.innerHeight > 0
          ? Math.round(window.innerHeight)
          : 0;
      const canMeasureFallback =
        (winHeight > 0 ? winHeight - vvHeight : 0) >= MIN_MEASURED_KEYBOARD_DP ||
        isEditableFocused(lynxViewRef.current);

      if (!hasNativeKeyboardMetric && delta >= MIN_MEASURED_KEYBOARD_DP && canMeasureFallback) {
        publishKeyboardMetrics(delta, true, true, true, delta, false, 1);
      } else if (!hasNativeKeyboardMetric && keyboardMetricsRef.current.visible && delta < 80) {
        publishKeyboardMetrics(
          keyboardMetricsRef.current.heightDp,
          false,
          keyboardMetricsRef.current.measured,
          false,
          0,
          false,
          0,
        );
      }
    }
    if (nextHeight !== lastViewportHeightRef.current) {
      emitImeInsets(imeInsetsRef.current.imeBottom, imeInsetsRef.current.imeVisible, false);
    }
  };

  // Coalesce burst resize signals (ResizeObserver + visualViewport.resize + window.resize)
  // into a single frame so keyboard transitions never fire redundant Lynx worker IPC bursts.
  const handleHostViewportResize = () => {
    if (typeof window.requestAnimationFrame !== 'function') {
      flushHostViewportResize();
      return;
    }
    if (resizeRafId !== null) return;
    resizeRafId = window.requestAnimationFrame(() => {
      resizeRafId = null;
      flushHostViewportResize();
    });
  };

  const dispose = () => {
    if (resizeRafId !== null && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(resizeRafId);
      resizeRafId = null;
    }
  };

  return {
    handleNativeKeyboardMetrics,
    handleHostViewportResize,
    dispose,
  };
}

export function detectShadowChatSurfaceActive(lynxView: LynxViewElement | null): boolean {
  try {
    return isChatSurfacePresent(lynxView?.shadowRoot);
  } catch {
    return false;
  }
}

export function detectShadowAccountSurfaceActive(lynxView: LynxViewElement | null): boolean {
  try {
    return isAccountSurfacePresent(lynxView?.shadowRoot);
  } catch {
    return false;
  }
}

export function detectShadowSnowfallSuppressedSurface(lynxView: LynxViewElement | null): boolean {
  try {
    return isSnowfallSuppressedSurfacePresent(lynxView?.shadowRoot);
  } catch {
    return false;
  }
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
