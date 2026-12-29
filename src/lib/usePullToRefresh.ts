import { useCallback, useRef, useState } from '@lynx-js/react';

export interface PullToRefreshEventLike {
  touches?: Array<{ clientY?: number; pageY?: number; y?: number }>;
  changedTouches?: Array<{ clientY?: number; pageY?: number; y?: number }>;
  detail?: { y?: number; scrollTop?: number };
}

export interface UsePullToRefreshOptions {
  onRefresh: () => void;
  disabled?: boolean;
  thresholdPx?: number;
  onScrollTopChange?: (scrollTop: number) => void;
}

function extractTouchY(evt?: PullToRefreshEventLike): number | null {
  if (!evt || typeof evt !== 'object') {
    return null;
  }
  const touch = evt.touches?.[0] ?? evt.changedTouches?.[0];
  const raw = touch?.clientY ?? touch?.pageY ?? touch?.y ?? evt.detail?.y;
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

export function usePullToRefresh({
  onRefresh,
  disabled = false,
  thresholdPx = 56,
  onScrollTopChange,
}: UsePullToRefreshOptions) {
  const [pullDistancePx, setPullDistancePx] = useState<number>(0);
  const [pullReady, setPullReady] = useState<boolean>(false);

  const scrollTopRef = useRef<number>(0);
  const startYRef = useRef<number | null>(null);
  const pullDistanceRef = useRef<number>(0);
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const onScrollTopChangeRef = useRef(onScrollTopChange);
  onScrollTopChangeRef.current = onScrollTopChange;

  const handleScroll = useCallback((evt?: { detail?: { scrollTop?: number } }) => {
    'background only';
    const rawTop = evt?.detail?.scrollTop;
    if (typeof rawTop === 'number' && Number.isFinite(rawTop)) {
      const clamped = Math.max(0, rawTop);
      scrollTopRef.current = clamped;
      onScrollTopChangeRef.current?.(clamped);
    }
  }, []);

  const handleTouchStart = useCallback(
    (evt?: PullToRefreshEventLike) => {
      'background only';
      if (disabled || scrollTopRef.current > 4) {
        startYRef.current = null;
        return;
      }
      startYRef.current = extractTouchY(evt);
      pullDistanceRef.current = 0;
    },
    [disabled],
  );

  const handleTouchMove = useCallback(
    (evt?: PullToRefreshEventLike) => {
      'background only';
      if (disabled || startYRef.current === null || scrollTopRef.current > 4) {
        return;
      }
      const currentY = extractTouchY(evt);
      if (currentY === null) {
        return;
      }
      const delta = currentY - startYRef.current;
      if (delta <= 6) {
        if (pullDistanceRef.current !== 0) {
          pullDistanceRef.current = 0;
          setPullDistancePx(0);
          setPullReady(false);
        }
        return;
      }
      const damped = Math.min(thresholdPx + 32, Math.round(delta * 0.55));
      pullDistanceRef.current = damped;
      setPullDistancePx(damped);
      setPullReady(damped >= thresholdPx);
    },
    [disabled, thresholdPx],
  );

  const handleTouchEnd = useCallback(() => {
    'background only';
    const shouldTrigger = !disabled && pullDistanceRef.current >= thresholdPx;
    startYRef.current = null;
    pullDistanceRef.current = 0;
    setPullDistancePx(0);
    setPullReady(false);
    if (shouldTrigger) {
      onRefreshRef.current();
    }
  }, [disabled, thresholdPx]);

  const handleTouchCancel = useCallback(() => {
    'background only';
    startYRef.current = null;
    pullDistanceRef.current = 0;
    setPullDistancePx(0);
    setPullReady(false);
  }, []);

  return {
    pullDistancePx,
    pullReady,
    handleScroll,
    handleTouchStart,
    handleTouchMove,
    handleTouchEnd,
    handleTouchCancel,
  };
}
