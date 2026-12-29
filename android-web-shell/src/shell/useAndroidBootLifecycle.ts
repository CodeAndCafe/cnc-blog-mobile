import { useEffect, type MutableRefObject } from 'react';
import type { LynxViewElement } from '@lynx-js/web-core/client';
import {
  dismissBootSplashElement,
  extractLynxError,
  getAndroidBridge,
  parseCssPxValue,
  readLiveNativeSafeAreaInsets,
} from './bootProps';
import { readEffectiveKeyboardMetrics } from './keyboardMetrics';
import type { NativeChatBubbleStatus, ShellState } from './shellTypes';

export interface BootPendingQueues {
  pendingOpenConversationRef: MutableRefObject<string | null>;
  pendingCloseChatThreadRef: MutableRefObject<boolean>;
  pendingCloseChatThreadConvIdRef: MutableRefObject<string | null>;
  pendingBubbleStatusRef: MutableRefObject<NativeChatBubbleStatus | null>;
  pendingActiveBubblesRef: MutableRefObject<string[] | null>;
  pendingForegroundStateRef: MutableRefObject<boolean | null>;
}

export function flushPendingShellEvents(
  lynxView: LynxViewElement | null,
  queues: BootPendingQueues,
): void {
  if (!lynxView) return;
  if (queues.pendingOpenConversationRef.current) {
    const queuedConversationId = queues.pendingOpenConversationRef.current;
    queues.pendingOpenConversationRef.current = null;
    queues.pendingCloseChatThreadRef.current = false;
    queues.pendingCloseChatThreadConvIdRef.current = null;
    lynxView.sendGlobalEvent('openConversation', [{ conversationId: queuedConversationId }]);
  } else if (queues.pendingCloseChatThreadRef.current) {
    const targetConvId = queues.pendingCloseChatThreadConvIdRef.current;
    queues.pendingCloseChatThreadRef.current = false;
    queues.pendingCloseChatThreadConvIdRef.current = null;
    lynxView.sendGlobalEvent(
      'closeChatThread',
      targetConvId ? [{ conversationId: targetConvId }] : [],
    );
  }
  if (queues.pendingBubbleStatusRef.current) {
    const queuedStatus = queues.pendingBubbleStatusRef.current;
    queues.pendingBubbleStatusRef.current = null;
    lynxView.sendGlobalEvent('bubbleStatusChanged', [queuedStatus]);
  }
  if (queues.pendingActiveBubblesRef.current) {
    const queuedIds = queues.pendingActiveBubblesRef.current;
    queues.pendingActiveBubblesRef.current = null;
    lynxView.sendGlobalEvent('activeBubblesChanged', [
      { activeBubbleIds: JSON.stringify(queuedIds) },
    ]);
  }
  if (queues.pendingForegroundStateRef.current !== null) {
    const queuedForeground = queues.pendingForegroundStateRef.current;
    queues.pendingForegroundStateRef.current = null;
    lynxView.sendGlobalEvent('appForegroundChanged', [{ isForeground: queuedForeground }]);
  }
}

export interface UseAndroidBootLifecycleOptions {
  reloadKey: number;
  nativeSplash: boolean;
  lynxViewRef: MutableRefObject<LynxViewElement | null>;
  lynxReadyRef: MutableRefObject<boolean>;
  btsReadyRef: MutableRefObject<boolean>;
  callReadyRef: MutableRefObject<boolean>;
  checkReadyRef: MutableRefObject<(() => void) | null>;
  onSafeAreaUpdatedDuringBootRef: MutableRefObject<(() => void) | null>;
  safeAreaRef: MutableRefObject<{ safeAreaTop: number; safeAreaBottom: number }>;
  keyboardMetricsRef: MutableRefObject<{ heightDp: number; visible: boolean; measured: boolean }>;
  imeInsetsRef: MutableRefObject<{ imeBottom: number; imeVisible: boolean }>;
  maxViewportHeightRef: MutableRefObject<number>;
  lastViewportHeightRef: MutableRefObject<number>;
  lastViewportWidthRef: MutableRefObject<number>;
  queues: BootPendingQueues;
  setSafeAreaInsets: (insets: { safeAreaTop: number; safeAreaBottom: number }) => void;
  setShellState: (state: ShellState) => void;
  setOverlayMounted: (mounted: boolean) => void;
  setErrorMessage: (message: string) => void;
  hasShadowCompiledStyles: (sr: ShadowRoot) => boolean;
  notifyNativeHostReady: () => void;
}

export function useAndroidBootLifecycle({
  reloadKey,
  nativeSplash,
  lynxViewRef,
  lynxReadyRef,
  btsReadyRef,
  callReadyRef,
  checkReadyRef,
  onSafeAreaUpdatedDuringBootRef,
  safeAreaRef,
  keyboardMetricsRef,
  imeInsetsRef,
  maxViewportHeightRef,
  lastViewportHeightRef,
  lastViewportWidthRef,
  queues,
  setSafeAreaInsets,
  setShellState,
  setOverlayMounted,
  setErrorMessage,
  hasShadowCompiledStyles,
  notifyNativeHostReady,
}: UseAndroidBootLifecycleOptions): void {
  useEffect(() => {
    const el = lynxViewRef.current;
    if (!el) return;

    lynxReadyRef.current = false;
    btsReadyRef.current = false;
    callReadyRef.current = false;
    setShellState('loading');
    setErrorMessage('');
    const hasStaticBootSplash =
      reloadKey === 0 && !nativeSplash && Boolean(document.getElementById('cnc-boot-splash'));
    setOverlayMounted(!hasStaticBootSplash && !nativeSplash);

    let settled = false;
    let observer: MutationObserver | null = null;
    let pollTimer: number | null = null;
    let fallbackTimer: number | null = null;
    let btsFallbackTimer: number | null = null;
    let overlayUnmountTimer: number | null = null;
    let readyRafId: number | null = null;
    let readyRafId2: number | null = null;
    let lastDispatchedSafeAreaKey = `${safeAreaRef.current.safeAreaTop}:${safeAreaRef.current.safeAreaBottom}`;

    const cancelScheduledReady = () => {
      if (readyRafId !== null) {
        window.cancelAnimationFrame(readyRafId);
        readyRafId = null;
      }
      if (readyRafId2 !== null) {
        window.cancelAnimationFrame(readyRafId2);
        readyRafId2 = null;
      }
    };

    const markReady = () => {
      if (settled) return;
      settled = true;
      lynxReadyRef.current = true;
      checkReadyRef.current = null;
      onSafeAreaUpdatedDuringBootRef.current = null;

      const liveSafe = readLiveNativeSafeAreaInsets();
      if (
        liveSafe &&
        (liveSafe.safeAreaTop !== safeAreaRef.current.safeAreaTop ||
          liveSafe.safeAreaBottom !== safeAreaRef.current.safeAreaBottom)
      ) {
        safeAreaRef.current = liveSafe;
        setSafeAreaInsets(liveSafe);
        lynxViewRef.current?.sendGlobalEvent('safeAreaInsetsChanged', [liveSafe]);
      } else {
        lynxViewRef.current?.sendGlobalEvent('safeAreaInsetsChanged', [safeAreaRef.current]);
      }

      const latestKb = readEffectiveKeyboardMetrics(getAndroidBridge());
      const initialKbHeight = latestKb.heightDp || keyboardMetricsRef.current.heightDp;
      if (initialKbHeight > 0 || latestKb.visible) {
        keyboardMetricsRef.current = {
          heightDp: initialKbHeight,
          visible: latestKb.visible,
          measured: initialKbHeight > 0,
        };
        lynxViewRef.current?.sendGlobalEvent('keyboardMetricsChanged', [
          {
            heightDp: initialKbHeight,
            visible: latestKb.visible,
            measured: initialKbHeight > 0,
            viewportHeight: maxViewportHeightRef.current || lastViewportHeightRef.current,
            viewportWidth: lastViewportWidthRef.current,
          },
        ]);
      }
      if (imeInsetsRef.current.imeVisible || imeInsetsRef.current.imeBottom > 0) {
        lynxViewRef.current?.sendGlobalEvent('imeInsetsChanged', [
          { ...imeInsetsRef.current, viewportHeight: lastViewportHeightRef.current },
        ]);
      }
      flushPendingShellEvents(lynxViewRef.current, queues);

      setShellState('ready');
      dismissBootSplashElement(false);
      notifyNativeHostReady();

      const prefersReduced =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (prefersReduced) {
        setOverlayMounted(false);
      } else {
        overlayUnmountTimer = window.setTimeout(() => setOverlayMounted(false), 210);
      }

      observer?.disconnect();
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
      if (btsFallbackTimer !== null) window.clearTimeout(btsFallbackTimer);
      cancelScheduledReady();
    };

    const hasRenderedContent = (allowWithoutBts = false): boolean => {
      const sr = el.shadowRoot;
      if (!sr) return false;
      if (!hasShadowCompiledStyles(sr)) return false;

      const shadowLinks = Array.from(sr.querySelectorAll('link[rel="stylesheet"]'));
      if (shadowLinks.some((link) => !(link as HTMLLinkElement).sheet)) {
        return false;
      }

      const shell = sr.querySelector('.app-shell') ?? sr.querySelector('[part="page"] > *');
      if (!shell) return false;
      const rect = shell.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;

      if (!allowWithoutBts) {
        if (!btsReadyRef.current) {
          if (btsFallbackTimer === null) {
            btsFallbackTimer = window.setTimeout(() => {
              if (!settled && hasRenderedContent(true)) {
                markReady();
              }
            }, 1400);
          }
          return false;
        }
        const liveSafe = readLiveNativeSafeAreaInsets();
        if (
          liveSafe &&
          (liveSafe.safeAreaTop !== safeAreaRef.current.safeAreaTop ||
            liveSafe.safeAreaBottom !== safeAreaRef.current.safeAreaBottom)
        ) {
          safeAreaRef.current = liveSafe;
          setSafeAreaInsets(liveSafe);
        }
        const expectedTop = Math.round(safeAreaRef.current.safeAreaTop);
        const expectedBottom = Math.round(safeAreaRef.current.safeAreaBottom);
        const cs = window.getComputedStyle(shell);
        const appliedTop = parseCssPxValue(cs.getPropertyValue('--safe-top'));
        const appliedBottom = parseCssPxValue(cs.getPropertyValue('--safe-bottom'));
        if (
          (appliedTop !== null && appliedTop !== expectedTop) ||
          (appliedBottom !== null && appliedBottom !== expectedBottom)
        ) {
          const key = `${expectedTop}:${expectedBottom}`;
          if (lastDispatchedSafeAreaKey !== key) {
            lastDispatchedSafeAreaKey = key;
            el.sendGlobalEvent('safeAreaInsetsChanged', [safeAreaRef.current]);
          }
          return false;
        }
      }
      return true;
    };

    const scheduleMarkReady = () => {
      if (settled || readyRafId !== null || readyRafId2 !== null) return;
      if (typeof window.requestAnimationFrame === 'function') {
        readyRafId = window.requestAnimationFrame(() => {
          readyRafId = null;
          if (settled || !hasRenderedContent()) return;
          readyRafId2 = window.requestAnimationFrame(() => {
            readyRafId2 = null;
            if (settled || !hasRenderedContent()) return;
            markReady();
          });
        });
      } else {
        markReady();
      }
    };

    const markError = (msg: string) => {
      settled = true;
      checkReadyRef.current = null;
      onSafeAreaUpdatedDuringBootRef.current = null;
      setErrorMessage(msg);
      setShellState('error');
      setOverlayMounted(false);
      dismissBootSplashElement(true);
      notifyNativeHostReady();
      observer?.disconnect();
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
      if (btsFallbackTimer !== null) window.clearTimeout(btsFallbackTimer);
      if (overlayUnmountTimer !== null) window.clearTimeout(overlayUnmountTimer);
      cancelScheduledReady();
    };

    const attachShadowObserver = () => {
      if (settled) return;
      if (hasRenderedContent()) {
        scheduleMarkReady();
        return;
      }
      if (el.shadowRoot && !observer) {
        observer = new MutationObserver(() => {
          if (hasRenderedContent()) {
            scheduleMarkReady();
          }
        });
        observer.observe(el.shadowRoot, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['style', 'class'],
        });
      }
    };

    checkReadyRef.current = () => attachShadowObserver();
    onSafeAreaUpdatedDuringBootRef.current = () => {
      if (settled) return;
      cancelScheduledReady();
      lastDispatchedSafeAreaKey = `${safeAreaRef.current.safeAreaTop}:${safeAreaRef.current.safeAreaBottom}`;
      attachShadowObserver();
    };

    const handleError = (evt: Event) => markError(extractLynxError(evt));
    el.addEventListener('error', handleError);
    attachShadowObserver();

    pollTimer = window.setInterval(() => attachShadowObserver(), 50);
    fallbackTimer = window.setTimeout(() => {
      if (!settled && el.shadowRoot) markReady();
    }, 2600);

    return () => {
      checkReadyRef.current = null;
      onSafeAreaUpdatedDuringBootRef.current = null;
      el.removeEventListener('error', handleError);
      observer?.disconnect();
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
      if (btsFallbackTimer !== null) window.clearTimeout(btsFallbackTimer);
      if (overlayUnmountTimer !== null) window.clearTimeout(overlayUnmountTimer);
      cancelScheduledReady();
    };
  }, [
    btsReadyRef,
    callReadyRef,
    checkReadyRef,
    hasShadowCompiledStyles,
    imeInsetsRef,
    keyboardMetricsRef,
    lastViewportHeightRef,
    lastViewportWidthRef,
    lynxReadyRef,
    lynxViewRef,
    maxViewportHeightRef,
    nativeSplash,
    notifyNativeHostReady,
    onSafeAreaUpdatedDuringBootRef,
    queues,
    reloadKey,
    safeAreaRef,
    setErrorMessage,
    setOverlayMounted,
    setSafeAreaInsets,
    setShellState,
  ]);
}
