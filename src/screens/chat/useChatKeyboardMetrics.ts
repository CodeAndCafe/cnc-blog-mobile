import { useEffect, useRef, useState } from '@lynx-js/react';

import {
  KEYBOARD_METRICS_EVENT,
  VIEWPORT_WIDTH_RESET_THRESHOLD_PX,
  hydratePersistedKeyboardHeight,
  isEditableElementFocused,
  normalizeMeasuredKeyboardHeight,
  parseKeyboardMetricsPayload,
  persistKeyboardHeight,
  readInitialKeyboardMetrics,
  requestHostKeyboardMetrics,
  type KeyboardMetricsDetail,
} from '../../lib/keyboardMetrics';
import { getChatGlobalEventEmitter } from './chatHelpers';

export interface UseChatKeyboardMetricsOptions {
  isThreadOpen: boolean;
  selectedConversationId: string | null;
  onKeyboardMetricsUpdate?: (metrics: KeyboardMetricsDetail) => void;
}

export function useChatKeyboardMetrics({
  isThreadOpen,
  selectedConversationId,
  onKeyboardMetricsUpdate,
}: UseChatKeyboardMetricsOptions) {
  const initialKeyboardMetricsRef = useRef<KeyboardMetricsDetail | null>(null);
  if (initialKeyboardMetricsRef.current === null) {
    initialKeyboardMetricsRef.current = readInitialKeyboardMetrics();
  }
  const [measuredKeyboardHeightDp, setMeasuredKeyboardHeightDp] = useState<number>(
    () => initialKeyboardMetricsRef.current?.heightDp ?? 0,
  );
  const [liveImeHeightDp, setLiveImeHeightDp] = useState<number>(
    () => initialKeyboardMetricsRef.current?.liveHeightDp ?? 0,
  );
  const [imeVisible, setImeVisible] = useState<boolean>(
    () => Boolean(initialKeyboardMetricsRef.current?.visible),
  );
  const [imeAnimating, setImeAnimating] = useState<boolean>(false);
  const [threadViewportHeightPx, setThreadViewportHeightPx] = useState<number>(() => {
    try {
      if (typeof window !== 'undefined') {
        const candidate = window.innerHeight || window.visualViewport?.height || 0;
        if (Number.isFinite(candidate) && candidate > 0) {
          return Math.round(candidate);
        }
      }
    } catch {
      // Ignore in worker-only runtimes
    }
    return 0;
  });
  const maxThreadViewportHeightRef = useRef<number>(threadViewportHeightPx);
  const lastThreadWidthRef = useRef<number>(
    (() => {
      try {
        if (typeof window !== 'undefined') {
          const w = window.visualViewport?.width || window.innerWidth || 0;
          if (Number.isFinite(w) && w > 0) {
            return Math.round(w);
          }
        }
      } catch {
        // Ignore in worker-only runtimes
      }
      return 0;
    })(),
  );
  const imeVisibleRef = useRef<boolean>(Boolean(initialKeyboardMetricsRef.current?.visible));
  const onUpdateRef = useRef(onKeyboardMetricsUpdate);
  onUpdateRef.current = onKeyboardMetricsUpdate;

  // Sync real device keyboard height from AndroidBridge, NativeStorage, CSS var, CustomEvent,
  // GlobalEventEmitter, and visualViewport delta fallback so inline tray matches system keyboard.
  useEffect(() => {
    'background only';
    if (!isThreadOpen || !selectedConversationId) {
      return;
    }

    let disposed = false;

    const applyKeyboardMetrics = (metrics: KeyboardMetricsDetail | null) => {
      'background only';
      if (!metrics || disposed) {
        return;
      }
      imeVisibleRef.current = metrics.visible;
      setImeVisible((prev) => (prev === metrics.visible ? prev : metrics.visible));
      if (typeof metrics.animating === 'boolean') {
        setImeAnimating((prev) => (prev === metrics.animating ? prev : Boolean(metrics.animating)));
      } else {
        setImeAnimating(false);
      }

      if (metrics.heightDp > 0) {
        persistKeyboardHeight(metrics.heightDp);
        setMeasuredKeyboardHeightDp((prev) =>
          prev === metrics.heightDp ? prev : metrics.heightDp,
        );
      }

      const resolvedLive =
        typeof metrics.liveHeightDp === 'number' && Number.isFinite(metrics.liveHeightDp)
          ? Math.max(0, Math.round(metrics.liveHeightDp))
          : metrics.visible
            ? metrics.heightDp
            : 0;
      setLiveImeHeightDp((prev) => (prev === resolvedLive ? prev : resolvedLive));

      const nextWidth =
        metrics.viewportWidth && metrics.viewportWidth > 0
          ? Math.round(metrics.viewportWidth)
          : 0;
      const widthChanged =
        nextWidth > 0 &&
        lastThreadWidthRef.current > 0 &&
        Math.abs(nextWidth - lastThreadWidthRef.current) > VIEWPORT_WIDTH_RESET_THRESHOLD_PX;

      if (metrics.viewportHeight && metrics.viewportHeight > 0) {
        const rounded = Math.round(metrics.viewportHeight);
        if (widthChanged) {
          lastThreadWidthRef.current = nextWidth;
          maxThreadViewportHeightRef.current = rounded;
          setThreadViewportHeightPx(rounded);
        } else {
          if (nextWidth > 0 && lastThreadWidthRef.current <= 0) {
            lastThreadWidthRef.current = nextWidth;
          }
          if (rounded > maxThreadViewportHeightRef.current) {
            maxThreadViewportHeightRef.current = rounded;
            setThreadViewportHeightPx(rounded);
          }
        }
      } else if (widthChanged) {
        lastThreadWidthRef.current = nextWidth;
      }

      const resolvedViewportHeight =
        maxThreadViewportHeightRef.current > 0
          ? maxThreadViewportHeightRef.current
          : metrics.viewportHeight;

      onUpdateRef.current?.({
        ...metrics,
        liveHeightDp: resolvedLive,
        ...(resolvedViewportHeight && resolvedViewportHeight > 0
          ? { viewportHeight: resolvedViewportHeight }
          : {}),
      });
    };

    const initial = readInitialKeyboardMetrics();
    applyKeyboardMetrics(initial);
    requestHostKeyboardMetrics(applyKeyboardMetrics);
    void hydratePersistedKeyboardHeight().then((hydratedDp) => {
      'background only';
      if (!disposed && hydratedDp && hydratedDp > 0) {
        setMeasuredKeyboardHeightDp((prev) => (prev > 0 ? prev : hydratedDp));
      }
    });

    const cleanups: Array<() => void> = [];

    const emitter = getChatGlobalEventEmitter();
    if (emitter && typeof emitter.addListener === 'function') {
      const onKeyboardMetricsChanged = (...args: unknown[]) => {
        'background only';
        applyKeyboardMetrics(parseKeyboardMetricsPayload(args[0]));
      };
      emitter.addListener('keyboardMetricsChanged', onKeyboardMetricsChanged);
      cleanups.push(() => {
        'background only';
        try {
          emitter.removeListener?.('keyboardMetricsChanged', onKeyboardMetricsChanged);
        } catch {
          // Ignore emitter cleanup failures
        }
      });
    }

    try {
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        const onWindowKeyboardMetrics = (evt: Event) => {
          'background only';
          const detail = (evt as CustomEvent<unknown>).detail;
          applyKeyboardMetrics(parseKeyboardMetricsPayload(detail));
        };
        window.addEventListener(KEYBOARD_METRICS_EVENT, onWindowKeyboardMetrics);
        cleanups.push(() => {
          'background only';
          window.removeEventListener(KEYBOARD_METRICS_EVENT, onWindowKeyboardMetrics);
        });

        let baselineHeight = Math.max(
          maxThreadViewportHeightRef.current,
          typeof window.innerHeight === 'number' && window.innerHeight > 0
            ? Math.round(window.innerHeight)
            : 0,
          typeof window.visualViewport?.height === 'number' && window.visualViewport.height > 0
            ? Math.round(window.visualViewport.height)
            : 0,
        );
        let baselineWidth =
          (typeof window.visualViewport?.width === 'number' &&
          Number.isFinite(window.visualViewport.width) &&
          window.visualViewport.width > 0
            ? Math.round(window.visualViewport.width)
            : 0) ||
          (typeof window.innerWidth === 'number' &&
          Number.isFinite(window.innerWidth) &&
          window.innerWidth > 0
            ? Math.round(window.innerWidth)
            : 0) ||
          lastThreadWidthRef.current;

        if (baselineHeight > 0) {
          maxThreadViewportHeightRef.current = baselineHeight;
          setThreadViewportHeightPx(baselineHeight);
        }
        if (baselineWidth > 0) {
          lastThreadWidthRef.current = baselineWidth;
        }

        const handleViewportMetricsFallback = () => {
          'background only';
          const vvHeight =
            typeof window.visualViewport?.height === 'number' &&
            Number.isFinite(window.visualViewport.height) &&
            window.visualViewport.height > 0
              ? Math.round(window.visualViewport.height)
              : 0;
          const winHeight =
            typeof window.innerHeight === 'number' &&
            Number.isFinite(window.innerHeight) &&
            window.innerHeight > 0
              ? Math.round(window.innerHeight)
              : 0;
          const vvWidth =
            typeof window.visualViewport?.width === 'number' &&
            Number.isFinite(window.visualViewport.width) &&
            window.visualViewport.width > 0
              ? Math.round(window.visualViewport.width)
              : 0;
          const winWidth =
            typeof window.innerWidth === 'number' &&
            Number.isFinite(window.innerWidth) &&
            window.innerWidth > 0
              ? Math.round(window.innerWidth)
              : 0;
          const currentHeight = vvHeight || winHeight;
          const currentWidth = vvWidth || winWidth;
          if (currentHeight <= 0) {
            return;
          }

          if (
            currentWidth > 0 &&
            baselineWidth > 0 &&
            Math.abs(currentWidth - baselineWidth) > VIEWPORT_WIDTH_RESET_THRESHOLD_PX
          ) {
            baselineWidth = currentWidth;
            baselineHeight = currentHeight;
            lastThreadWidthRef.current = currentWidth;
            maxThreadViewportHeightRef.current = currentHeight;
            setThreadViewportHeightPx(currentHeight);
            imeVisibleRef.current = false;
            setImeVisible(false);
            setLiveImeHeightDp(0);
            onUpdateRef.current?.({
              heightDp: 0,
              liveHeightDp: 0,
              visible: false,
              measured: false,
              viewportHeight: currentHeight,
              viewportWidth: currentWidth,
            });
            return;
          }
          if (currentWidth > 0 && baselineWidth <= 0) {
            baselineWidth = currentWidth;
            lastThreadWidthRef.current = currentWidth;
          }

          if (currentHeight > baselineHeight) {
            baselineHeight = currentHeight;
          }
          const delta = baselineHeight - currentHeight;
          const innerVvDelta = winHeight > 0 && vvHeight > 0 ? winHeight - vvHeight : 0;
          const bridge = (
            window as unknown as {
              AndroidBridge?: { getKeyboardHeightDp?: () => number };
            }
          ).AndroidBridge;
          const nativeHeight =
            typeof bridge?.getKeyboardHeightDp === 'function'
              ? normalizeMeasuredKeyboardHeight(bridge.getKeyboardHeightDp())
              : null;
          const canMeasureFallback = innerVvDelta >= 120 || isEditableElementFocused();

          if (!nativeHeight && delta >= 120 && canMeasureFallback) {
            const measured = normalizeMeasuredKeyboardHeight(delta);
            if (measured) {
              applyKeyboardMetrics({
                heightDp: measured,
                liveHeightDp: measured,
                visible: true,
                measured: true,
              });
            }
          } else if (delta < 80) {
            imeVisibleRef.current = false;
            setImeVisible(false);
            setLiveImeHeightDp(0);
            if (currentHeight > maxThreadViewportHeightRef.current) {
              maxThreadViewportHeightRef.current = currentHeight;
              setThreadViewportHeightPx(currentHeight);
            }
          }
        };

        window.visualViewport?.addEventListener?.('resize', handleViewportMetricsFallback);
        window.addEventListener('resize', handleViewportMetricsFallback);
        cleanups.push(() => {
          'background only';
          window.visualViewport?.removeEventListener?.('resize', handleViewportMetricsFallback);
          window.removeEventListener('resize', handleViewportMetricsFallback);
        });
      }
    } catch {
      // Ignore DOM listener errors in worker-only runtimes
    }

    return () => {
      'background only';
      disposed = true;
      for (const cleanup of cleanups) {
        try {
          cleanup();
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, [isThreadOpen, selectedConversationId]);

  return {
    measuredKeyboardHeightDp,
    liveImeHeightDp,
    imeVisible,
    imeAnimating,
    threadViewportHeightPx,
    setThreadViewportHeightPx,
    maxThreadViewportHeightRef,
    lastThreadWidthRef,
    imeVisibleRef,
  };
}
