import { useCallback, useEffect, useRef, useState } from '@lynx-js/react';

import { getLynxRuntime } from '../../api/client';
import {
  VIEWPORT_WIDTH_RESET_THRESHOLD_PX,
  type KeyboardMetricsDetail,
} from '../../lib/keyboardMetrics';
import {
  extractImeInsetsPayload,
  findChatScrollElement,
  getChatGlobalEventEmitter,
  scrollMessagesToBottomImmediate,
} from './chatHelpers';
import {
  CHAT_BOTTOM_THRESHOLD_PX,
  SHRINK_GUARD_WINDOW_MS,
  type ChatScrollEventLike,
  type ChatViewportWindowLike,
  type ImeInsetsPayload,
  type ScrollContainerElementLike,
  type ScrollMetricsLike,
  type SelectorQueryRuntimeLike,
} from './chatTypes';
import { useChatKeyboardMetrics } from './useChatKeyboardMetrics';

const TOP_PAGINATION_THRESHOLD_PX = 80;

export interface UseChatScrollAndKeyboardOptions {
  isThreadOpen: boolean;
  selectedConversationId: string | null;
  latestMessageId: string | null;
  latestMessageSenderId: string | null;
  currentUserId: string | null;
  onUserScrollStart: () => void;
  onNearTop?: () => void;
  onKeyboardMetricsUpdate?: (metrics: KeyboardMetricsDetail) => void;
}

export function useChatScrollAndKeyboard({
  isThreadOpen,
  selectedConversationId,
  latestMessageId,
  latestMessageSenderId,
  currentUserId,
  onUserScrollStart,
  onNearTop,
  onKeyboardMetricsUpdate,
}: UseChatScrollAndKeyboardOptions) {
  const {
    measuredKeyboardHeightDp,
    liveImeHeightDp,
    imeVisible,
    imeAnimating,
    threadViewportHeightPx,
    setThreadViewportHeightPx,
    maxThreadViewportHeightRef,
    lastThreadWidthRef,
    imeVisibleRef,
  } = useChatKeyboardMetrics({
    isThreadOpen,
    selectedConversationId,
    onKeyboardMetricsUpdate,
  });

  const [isScrolledUp, setIsScrolledUp] = useState<boolean>(false);
  const [unreadWhileScrolledUp, setUnreadWhileScrolledUp] = useState<number>(0);

  const repinRafRef = useRef<number | null>(null);
  const onNearTopRef = useRef(onNearTop);
  onNearTopRef.current = onNearTop;
  const onKeyboardMetricsUpdateRef = useRef(onKeyboardMetricsUpdate);
  onKeyboardMetricsUpdateRef.current = onKeyboardMetricsUpdate;

  // Track whether user is pinned at the latest message without falling into the
  // viewport-shrink race condition when Android IME shrinks clientHeight.
  const isAtBottomRef = useRef<boolean>(true);
  const lastClientHeightRef = useRef<number>(0);
  const preShrinkClientHeightRef = useRef<number>(0);
  const lastScrollHeightRef = useRef<number>(0);
  const lastScrollTopRef = useRef<number>(0);
  const shrinkGuardUntilRef = useRef<number>(0);
  const lastScrolledConversationIdRef = useRef<string | null>(null);
  const lastRenderedMessageIdRef = useRef<string | null>(null);

  const syncScrolledUpState = useCallback((atBottom: boolean) => {
    'background only';
    isAtBottomRef.current = atBottom;
    setIsScrolledUp((prev) => (prev === !atBottom ? prev : !atBottom));
    if (atBottom) {
      setUnreadWhileScrolledUp((prev) => (prev === 0 ? prev : 0));
    }
  }, []);

  const clearScheduledRepins = useCallback(() => {
    'background only';
    if (repinRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(repinRafRef.current);
      repinRafRef.current = null;
    }
  }, []);

  const performImmediatePinToBottom = useCallback((smooth = false) => {
    'background only';
    scrollMessagesToBottomImmediate(smooth, lastScrollHeightRef.current);
    const el = findChatScrollElement();
    if (el && typeof el.scrollHeight === 'number') {
      if (el.scrollHeight > 0) {
        lastScrollHeightRef.current = el.scrollHeight;
      }
      if (typeof el.clientHeight === 'number' && el.clientHeight > 0) {
        lastClientHeightRef.current = el.clientHeight;
      }
      lastScrollTopRef.current = Math.max(0, el.scrollTop);
    } else if (lastScrollHeightRef.current > 0 && lastClientHeightRef.current > 0) {
      lastScrollTopRef.current = Math.max(
        0,
        lastScrollHeightRef.current - lastClientHeightRef.current,
      );
    }
  }, []);

  // Deterministic pin: immediate scroll + single rAF post-layout commit (0 blind setTimeout loops).
  const scheduleKeyboardPinToBottom = useCallback(() => {
    'background only';
    if (!isAtBottomRef.current) {
      return;
    }
    clearScheduledRepins();
    shrinkGuardUntilRef.current = Math.max(
      shrinkGuardUntilRef.current,
      Date.now() + SHRINK_GUARD_WINDOW_MS,
    );

    performImmediatePinToBottom(false);

    if (typeof requestAnimationFrame === 'function') {
      repinRafRef.current = requestAnimationFrame(() => {
        'background only';
        repinRafRef.current = null;
        if (isAtBottomRef.current) {
          performImmediatePinToBottom(false);
        }
      });
    }
  }, [clearScheduledRepins, performImmediatePinToBottom]);

  const scrollMessagesToBottom = useCallback(
    (options?: { force?: boolean; immediate?: boolean; smooth?: boolean }) => {
      'background only';
      const force = options?.force ?? false;
      const immediate = options?.immediate ?? false;
      const smooth = options?.smooth ?? false;
      if (force) {
        syncScrolledUpState(true);
      }
      if (!isAtBottomRef.current) {
        return;
      }
      clearScheduledRepins();
      performImmediatePinToBottom(smooth);
      if (!immediate && typeof requestAnimationFrame === 'function') {
        repinRafRef.current = requestAnimationFrame(() => {
          'background only';
          repinRafRef.current = null;
          if (isAtBottomRef.current) {
            performImmediatePinToBottom(smooth);
          }
        });
      }
    },
    [clearScheduledRepins, performImmediatePinToBottom, syncScrolledUpState],
  );

  const captureScrollAnchor = useCallback(() => {
    'background only';
    const el = findChatScrollElement();
    if (!el) {
      return {
        scrollHeight: lastScrollHeightRef.current,
        scrollTop: lastScrollTopRef.current,
      };
    }
    return {
      scrollHeight: el.scrollHeight,
      scrollTop: el.scrollTop,
    };
  }, []);

  const restoreScrollAnchorAfterPrepend = useCallback(
    (anchor: { scrollHeight: number; scrollTop: number }) => {
      'background only';
      const apply = () => {
        'background only';
        const el = findChatScrollElement();
        if (!el || el.scrollHeight <= anchor.scrollHeight) {
          return;
        }
        const delta = el.scrollHeight - anchor.scrollHeight;
        const nextTop = Math.max(0, anchor.scrollTop + delta);
        el.scrollTop = nextTop;
        lastScrollHeightRef.current = el.scrollHeight;
        lastScrollTopRef.current = nextTop;
      };
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(apply);
      } else {
        apply();
      }
    },
    [],
  );

  const measureScrollContainerHeight = useCallback(() => {
    'background only';
    const domEl = findChatScrollElement();
    if (domEl && typeof domEl.clientHeight === 'number' && domEl.clientHeight > 0) {
      if (lastClientHeightRef.current <= 0) {
        lastClientHeightRef.current = domEl.clientHeight;
      }
      if (typeof domEl.scrollHeight === 'number' && domEl.scrollHeight > 0) {
        lastScrollHeightRef.current = domEl.scrollHeight;
      }
      if (typeof domEl.scrollTop === 'number' && domEl.scrollTop >= 0) {
        lastScrollTopRef.current = domEl.scrollTop;
      }
      return;
    }
    try {
      const lynxRuntime = getLynxRuntime() as SelectorQueryRuntimeLike | undefined;
      if (typeof lynxRuntime?.createSelectorQuery === 'function') {
        lynxRuntime
          .createSelectorQuery()
          .select('#chat-messages-scroll')
          .invoke({
            method: 'boundingClientRect',
            params: {},
            success: (res: unknown) => {
              'background only';
              const rect = res as { height?: unknown } | null | undefined;
              if (
                typeof rect?.height === 'number' &&
                Number.isFinite(rect.height) &&
                rect.height > 0 &&
                lastClientHeightRef.current <= 0
              ) {
                lastClientHeightRef.current = rect.height;
              }
            },
          })
          .exec();
      }
    } catch {
      // Ignore when SelectorQuery is unavailable
    }
  }, []);

  const handleViewportHeightChange = useCallback(
    (nextHeight: number) => {
      'background only';
      if (!Number.isFinite(nextHeight) || nextHeight <= 0) {
        return;
      }
      const prevHeight = lastClientHeightRef.current;
      if (prevHeight <= 0) {
        lastClientHeightRef.current = nextHeight;
        return;
      }
      if (nextHeight < prevHeight - 1) {
        preShrinkClientHeightRef.current = Math.max(preShrinkClientHeightRef.current, prevHeight);
        lastClientHeightRef.current = nextHeight;
        shrinkGuardUntilRef.current = Date.now() + SHRINK_GUARD_WINDOW_MS;
        if (isAtBottomRef.current) {
          scheduleKeyboardPinToBottom();
        }
        return;
      }
      if (nextHeight > prevHeight + 1) {
        lastClientHeightRef.current = nextHeight;
        preShrinkClientHeightRef.current = 0;
        shrinkGuardUntilRef.current = 0;
        const domEl = findChatScrollElement();
        const scrollHeight =
          domEl && typeof domEl.scrollHeight === 'number' && domEl.scrollHeight > 0
            ? domEl.scrollHeight
            : lastScrollHeightRef.current;
        const scrollTop =
          domEl && typeof domEl.scrollTop === 'number' && Number.isFinite(domEl.scrollTop)
            ? Math.max(0, domEl.scrollTop)
            : lastScrollTopRef.current;
        if (scrollHeight > 0 && scrollHeight - scrollTop - nextHeight <= CHAT_BOTTOM_THRESHOLD_PX) {
          syncScrolledUpState(true);
        }
      }
    },
    [scheduleKeyboardPinToBottom, syncScrolledUpState],
  );

  const handleThreadLayoutChange = useCallback(
    (event: { detail?: { height?: number; width?: number } }) => {
      'background only';
      const nextHeight = event?.detail?.height;
      const nextWidth = event?.detail?.width;
      if (typeof nextHeight === 'number' && Number.isFinite(nextHeight) && nextHeight > 0) {
        const roundedHeight = Math.round(nextHeight);
        const hasWidth =
          typeof nextWidth === 'number' && Number.isFinite(nextWidth) && nextWidth > 0;
        const roundedWidth = hasWidth ? Math.round(nextWidth) : 0;
        const widthChanged =
          roundedWidth > 0 &&
          lastThreadWidthRef.current > 0 &&
          Math.abs(roundedWidth - lastThreadWidthRef.current) > VIEWPORT_WIDTH_RESET_THRESHOLD_PX;

        if (widthChanged) {
          lastThreadWidthRef.current = roundedWidth;
          maxThreadViewportHeightRef.current = roundedHeight;
          setThreadViewportHeightPx(roundedHeight);
        } else {
          if (roundedWidth > 0 && lastThreadWidthRef.current <= 0) {
            lastThreadWidthRef.current = roundedWidth;
          }
          if (roundedHeight > maxThreadViewportHeightRef.current) {
            maxThreadViewportHeightRef.current = roundedHeight;
            setThreadViewportHeightPx(roundedHeight);
          }
        }
        handleViewportHeightChange(nextHeight);
      }
    },
    [
      handleViewportHeightChange,
      lastThreadWidthRef,
      maxThreadViewportHeightRef,
      setThreadViewportHeightPx,
    ],
  );

  const handleMessagesScroll = useCallback(
    (event?: ChatScrollEventLike) => {
      'background only';
      onUserScrollStart();
      const domEl = findChatScrollElement();
      const detail = event?.detail;
      const rawTarget = event?.target ?? event?.currentTarget;
      const target =
        rawTarget && typeof rawTarget === 'object' ? (rawTarget as ScrollMetricsLike) : undefined;

      const rawScrollTop =
        typeof detail?.scrollTop === 'number' && Number.isFinite(detail.scrollTop)
          ? detail.scrollTop
          : typeof target?.scrollTop === 'number' && Number.isFinite(target.scrollTop)
            ? target.scrollTop
            : domEl && typeof domEl.scrollTop === 'number' && Number.isFinite(domEl.scrollTop)
              ? domEl.scrollTop
              : null;

      const rawScrollHeight =
        typeof detail?.scrollHeight === 'number' &&
        Number.isFinite(detail.scrollHeight) &&
        detail.scrollHeight > 0
          ? detail.scrollHeight
          : typeof target?.scrollHeight === 'number' &&
              Number.isFinite(target.scrollHeight) &&
              target.scrollHeight > 0
            ? target.scrollHeight
            : domEl &&
                typeof domEl.scrollHeight === 'number' &&
                Number.isFinite(domEl.scrollHeight) &&
                domEl.scrollHeight > 0
              ? domEl.scrollHeight
              : null;

      const measuredClientHeight =
        typeof detail?.clientHeight === 'number' &&
        Number.isFinite(detail.clientHeight) &&
        detail.clientHeight > 0
          ? detail.clientHeight
          : typeof detail?.height === 'number' &&
              Number.isFinite(detail.height) &&
              detail.height > 0
            ? detail.height
            : typeof target?.clientHeight === 'number' &&
                Number.isFinite(target.clientHeight) &&
                target.clientHeight > 0
              ? target.clientHeight
              : domEl &&
                  typeof domEl.clientHeight === 'number' &&
                  Number.isFinite(domEl.clientHeight) &&
                  domEl.clientHeight > 0
                ? domEl.clientHeight
                : 0;

      if (rawScrollTop === null || rawScrollHeight === null) {
        return;
      }

      // @lynx-js/web-elements ScrollViewEvents subtracts scrollHeight/2 when scrollTop === 0.
      const scrollTop = Math.max(0, rawScrollTop);
      const scrollHeight = rawScrollHeight;
      const prevClientHeight = lastClientHeightRef.current;
      const prevScrollTop = lastScrollTopRef.current;
      const deltaY =
        typeof detail?.deltaY === 'number' && Number.isFinite(detail.deltaY)
          ? detail.deltaY
          : scrollTop - prevScrollTop;

      if (
        prevClientHeight > 0 &&
        measuredClientHeight > 0 &&
        measuredClientHeight < prevClientHeight - 1
      ) {
        preShrinkClientHeightRef.current = Math.max(
          preShrinkClientHeightRef.current,
          prevClientHeight,
        );
        lastClientHeightRef.current = measuredClientHeight;
        lastScrollHeightRef.current = scrollHeight;
        lastScrollTopRef.current = scrollTop;
        shrinkGuardUntilRef.current = Date.now() + SHRINK_GUARD_WINDOW_MS;
        if (isAtBottomRef.current) {
          scheduleKeyboardPinToBottom();
        }
        return;
      }

      const effectiveClientHeight =
        measuredClientHeight > 0 ? measuredClientHeight : prevClientHeight;

      if (measuredClientHeight > 0) {
        lastClientHeightRef.current = measuredClientHeight;
      }
      lastScrollHeightRef.current = scrollHeight;
      lastScrollTopRef.current = scrollTop;

      if (effectiveClientHeight <= 0) {
        if (deltaY < -4 && scrollHeight > CHAT_BOTTOM_THRESHOLD_PX) {
          syncScrolledUpState(false);
          preShrinkClientHeightRef.current = 0;
          shrinkGuardUntilRef.current = 0;
          clearScheduledRepins();
        }
        return;
      }

      const now = Date.now();
      if (now >= shrinkGuardUntilRef.current) {
        preShrinkClientHeightRef.current = 0;
      }

      const distanceFromBottom = scrollHeight - scrollTop - effectiveClientHeight;
      const userScrolledUp = scrollTop < prevScrollTop - 2 || deltaY < -2;

      if (
        isAtBottomRef.current &&
        !userScrolledUp &&
        now < shrinkGuardUntilRef.current &&
        preShrinkClientHeightRef.current > effectiveClientHeight &&
        scrollHeight - scrollTop - preShrinkClientHeightRef.current <= CHAT_BOTTOM_THRESHOLD_PX
      ) {
        return;
      }

      const nextIsAtBottom = distanceFromBottom <= CHAT_BOTTOM_THRESHOLD_PX;
      syncScrolledUpState(nextIsAtBottom);
      if (!nextIsAtBottom) {
        preShrinkClientHeightRef.current = 0;
        shrinkGuardUntilRef.current = 0;
        clearScheduledRepins();
      }

      if (
        userScrolledUp &&
        scrollTop <= TOP_PAGINATION_THRESHOLD_PX &&
        scrollHeight > effectiveClientHeight + 40
      ) {
        onNearTopRef.current?.();
      }
    },
    [clearScheduledRepins, onUserScrollStart, scheduleKeyboardPinToBottom, syncScrolledUpState],
  );

  const resetScrollState = useCallback(
    (clearConversationTracking: boolean) => {
      'background only';
      clearScheduledRepins();
      syncScrolledUpState(true);
      lastClientHeightRef.current = 0;
      preShrinkClientHeightRef.current = 0;
      lastScrollHeightRef.current = 0;
      lastScrollTopRef.current = 0;
      shrinkGuardUntilRef.current = 0;
      if (clearConversationTracking) {
        lastScrolledConversationIdRef.current = null;
        lastRenderedMessageIdRef.current = null;
      }
    },
    [clearScheduledRepins, syncScrolledUpState],
  );

  useEffect(() => {
    'background only';
    return () => {
      'background only';
      clearScheduledRepins();
    };
  }, [clearScheduledRepins]);

  // Keep newest messages visible when Android IME opens or viewport shrinks ONLY when
  // the user is already at the bottom of the thread.
  useEffect(() => {
    'background only';
    if (!isThreadOpen || !selectedConversationId) {
      return;
    }

    let disposed = false;
    let attachedScrollEl: ScrollContainerElementLike | null = null;
    let domScrollCleanup: (() => void) | null = null;
    let domResizeObserver: ResizeObserver | null = null;
    let attachRafId: number | null = null;

    const cleanups: Array<() => void> = [];

    const attachDomObservers = (): boolean => {
      'background only';
      const domEl = findChatScrollElement();
      if (!domEl) {
        return false;
      }
      if (attachedScrollEl === domEl) {
        return true;
      }
      domScrollCleanup?.();
      domScrollCleanup = null;
      domResizeObserver?.disconnect();
      domResizeObserver = null;
      attachedScrollEl = domEl;

      measureScrollContainerHeight();

      if (typeof domEl.addEventListener === 'function') {
        const onDomScroll = (evt: Event) => {
          'background only';
          handleMessagesScroll(evt as unknown as ChatScrollEventLike);
        };
        domEl.addEventListener('scroll', onDomScroll);
        domScrollCleanup = () => {
          'background only';
          domEl.removeEventListener?.('scroll', onDomScroll);
        };
      }

      const ResizeObserverCtor =
        typeof ResizeObserver === 'function'
          ? ResizeObserver
          : typeof window !== 'undefined' &&
              typeof (window as unknown as { ResizeObserver?: typeof ResizeObserver })
                .ResizeObserver === 'function'
            ? (window as unknown as { ResizeObserver: typeof ResizeObserver }).ResizeObserver
            : undefined;

      if (typeof ResizeObserverCtor === 'function') {
        try {
          domResizeObserver = new ResizeObserverCtor((entries) => {
            'background only';
            const entryHeight = entries[0]?.contentRect?.height;
            const nextHeight =
              typeof entryHeight === 'number' && Number.isFinite(entryHeight) && entryHeight > 0
                ? entryHeight
                : domEl.clientHeight;
            if (typeof nextHeight === 'number' && nextHeight > 0) {
              handleViewportHeightChange(nextHeight);
            }
          });
          domResizeObserver.observe(domEl as unknown as Element);
        } catch {
          domResizeObserver = null;
        }
      }

      return true;
    };

    measureScrollContainerHeight();
    if (typeof document !== 'undefined' && !attachDomObservers()) {
      const tryAttachSoon = () => {
        'background only';
        if (disposed || attachedScrollEl) {
          return;
        }
        if (!attachDomObservers() && typeof requestAnimationFrame === 'function') {
          attachRafId = requestAnimationFrame(() => {
            'background only';
            attachRafId = null;
            if (!disposed && !attachedScrollEl) {
              attachDomObservers();
            }
          });
        }
      };
      if (typeof queueMicrotask === 'function') {
        queueMicrotask(tryAttachSoon);
      } else {
        tryAttachSoon();
      }
    }

    cleanups.push(() => {
      'background only';
      disposed = true;
      if (attachRafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(attachRafId);
        attachRafId = null;
      }
      domScrollCleanup?.();
      domScrollCleanup = null;
      domResizeObserver?.disconnect();
      domResizeObserver = null;
      attachedScrollEl = null;
    });

    const handleImeInsetsPayload = (payload: ImeInsetsPayload | null) => {
      'background only';
      if (!payload) {
        return;
      }
      imeVisibleRef.current = payload.imeVisible;
      const highestKnown = Math.max(
        maxThreadViewportHeightRef.current,
        payload.previousViewportHeight ? Math.round(payload.previousViewportHeight) : 0,
        payload.viewportHeight ? Math.round(payload.viewportHeight) : 0,
      );
      if (highestKnown > maxThreadViewportHeightRef.current) {
        maxThreadViewportHeightRef.current = highestKnown;
        setThreadViewportHeightPx(highestKnown);
      }
      onKeyboardMetricsUpdateRef.current?.({
        heightDp: payload.imeBottom > 0 ? payload.imeBottom : 0,
        liveHeightDp: payload.imeVisible ? payload.imeBottom : 0,
        visible: payload.imeVisible,
        measured: payload.imeBottom > 0,
        ...(highestKnown > 0 ? { viewportHeight: highestKnown } : {}),
      });
      if (
        payload.previousViewportHeight &&
        payload.viewportHeight &&
        payload.viewportHeight < payload.previousViewportHeight - 1
      ) {
        preShrinkClientHeightRef.current = Math.max(
          preShrinkClientHeightRef.current,
          lastClientHeightRef.current || payload.previousViewportHeight,
        );
      }
      if (payload.viewportHeight) {
        handleViewportHeightChange(payload.viewportHeight);
      }
      if (payload.imeVisible || payload.shrunk) {
        shrinkGuardUntilRef.current = Date.now() + SHRINK_GUARD_WINDOW_MS;
        if (isAtBottomRef.current) {
          scheduleKeyboardPinToBottom();
        }
      }
    };

    const emitter = getChatGlobalEventEmitter();
    if (emitter && typeof emitter.addListener === 'function') {
      const onImeEvent = (...args: unknown[]) => {
        'background only';
        handleImeInsetsPayload(extractImeInsetsPayload(args[0]));
      };
      emitter.addListener('imeInsetsChanged', onImeEvent);
      cleanups.push(() => {
        'background only';
        try {
          emitter.removeListener?.('imeInsetsChanged', onImeEvent);
        } catch {
          // Ignore emitter cleanup failures
        }
      });
    }

    try {
      const win =
        typeof window !== 'undefined' ? (window as unknown as ChatViewportWindowLike) : undefined;
      if (win) {
        let lastVvHeight =
          typeof win.visualViewport?.height === 'number' &&
          Number.isFinite(win.visualViewport.height) &&
          win.visualViewport.height > 0
            ? win.visualViewport.height
            : 0;
        let lastWinHeight =
          typeof win.innerHeight === 'number' &&
          Number.isFinite(win.innerHeight) &&
          win.innerHeight > 0
            ? win.innerHeight
            : 0;

        const handleHostResize = (source: 'vv' | 'window') => {
          'background only';
          const currentEl = findChatScrollElement();
          const currentDomHeight =
            currentEl && typeof currentEl.clientHeight === 'number' && currentEl.clientHeight > 0
              ? currentEl.clientHeight
              : 0;
          const prevKnownClientHeight = lastClientHeightRef.current;

          if (
            currentDomHeight > 0 &&
            prevKnownClientHeight > 0 &&
            Math.abs(currentDomHeight - prevKnownClientHeight) > 1
          ) {
            handleViewportHeightChange(currentDomHeight);
          }

          if (source === 'vv') {
            const nextVvHeight =
              typeof win.visualViewport?.height === 'number' &&
              Number.isFinite(win.visualViewport.height) &&
              win.visualViewport.height > 0
                ? win.visualViewport.height
                : 0;
            if (nextVvHeight > 0) {
              const prevVvHeight = lastVvHeight;
              lastVvHeight = nextVvHeight;
              if (prevVvHeight > 0 && nextVvHeight < prevVvHeight - 1) {
                preShrinkClientHeightRef.current = Math.max(
                  preShrinkClientHeightRef.current,
                  lastClientHeightRef.current || prevVvHeight,
                );
                shrinkGuardUntilRef.current = Date.now() + SHRINK_GUARD_WINDOW_MS;
                if (isAtBottomRef.current) {
                  scheduleKeyboardPinToBottom();
                }
              } else if (
                prevVvHeight > 0 &&
                nextVvHeight > prevVvHeight + 1 &&
                currentDomHeight <= 0
              ) {
                handleViewportHeightChange(nextVvHeight);
              }
            }
          } else {
            const nextWinHeight =
              typeof win.innerHeight === 'number' &&
              Number.isFinite(win.innerHeight) &&
              win.innerHeight > 0
                ? win.innerHeight
                : 0;
            if (nextWinHeight > 0) {
              const prevWinHeight = lastWinHeight;
              lastWinHeight = nextWinHeight;
              if (prevWinHeight > 0 && nextWinHeight < prevWinHeight - 1) {
                preShrinkClientHeightRef.current = Math.max(
                  preShrinkClientHeightRef.current,
                  lastClientHeightRef.current || prevWinHeight,
                );
                shrinkGuardUntilRef.current = Date.now() + SHRINK_GUARD_WINDOW_MS;
                if (isAtBottomRef.current) {
                  scheduleKeyboardPinToBottom();
                }
              } else if (
                prevWinHeight > 0 &&
                nextWinHeight > prevWinHeight + 1 &&
                currentDomHeight <= 0
              ) {
                handleViewportHeightChange(nextWinHeight);
              }
            }
          }
        };

        const vv = win.visualViewport;
        if (vv && typeof vv.addEventListener === 'function') {
          const onVvResize = () => {
            'background only';
            handleHostResize('vv');
          };
          vv.addEventListener('resize', onVvResize);
          cleanups.push(() => {
            'background only';
            vv.removeEventListener?.('resize', onVvResize);
          });
        }

        if (typeof win.addEventListener === 'function') {
          const onWinResize = () => {
            'background only';
            handleHostResize('window');
          };
          win.addEventListener('resize', onWinResize);
          cleanups.push(() => {
            'background only';
            win.removeEventListener?.('resize', onWinResize);
          });
        }

        const previousImeHook = win.__cncImeInsets;
        const wrappedImeHook = (imeBottomDp: number, nextVisible: boolean) => {
          'background only';
          handleImeInsetsPayload(
            extractImeInsetsPayload({ imeBottom: imeBottomDp, imeVisible: nextVisible }),
          );
          if (typeof previousImeHook === 'function') {
            previousImeHook(imeBottomDp, nextVisible);
          }
        };
        win.__cncImeInsets = wrappedImeHook;
        cleanups.push(() => {
          'background only';
          if (win.__cncImeInsets === wrappedImeHook) {
            if (previousImeHook) {
              win.__cncImeInsets = previousImeHook;
            } else {
              delete win.__cncImeInsets;
            }
          }
        });
      }
    } catch {
      // Ignore browser viewport listener failures in non-DOM runtimes
    }

    return () => {
      'background only';
      for (const cleanup of cleanups) {
        try {
          cleanup();
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, [
    isThreadOpen,
    selectedConversationId,
    measureScrollContainerHeight,
    handleMessagesScroll,
    handleViewportHeightChange,
    scheduleKeyboardPinToBottom,
    imeVisibleRef,
    maxThreadViewportHeightRef,
    setThreadViewportHeightPx,
  ]);

  // Auto-scroll thread to newest message on initial open, own sent message,
  // or incoming peer SSE message ONLY when the user is already at the bottom.
  useEffect(() => {
    'background only';
    if (!selectedConversationId || !latestMessageId) {
      return;
    }
    const isInitialConversationLoad =
      lastScrolledConversationIdRef.current !== selectedConversationId;
    if (isInitialConversationLoad) {
      lastScrolledConversationIdRef.current = selectedConversationId;
      lastRenderedMessageIdRef.current = latestMessageId;
      scrollMessagesToBottom({ force: true, smooth: false });
      return;
    }
    if (latestMessageId === lastRenderedMessageIdRef.current) {
      return;
    }
    lastRenderedMessageIdRef.current = latestMessageId;
    const isOwnMessage = Boolean(currentUserId && latestMessageSenderId === currentUserId);
    if (isOwnMessage) {
      scrollMessagesToBottom({ force: true, smooth: false });
    } else if (isAtBottomRef.current) {
      scrollMessagesToBottom({ smooth: false });
    } else {
      setUnreadWhileScrolledUp((prev) => prev + 1);
    }
  }, [
    selectedConversationId,
    latestMessageId,
    latestMessageSenderId,
    currentUserId,
    scrollMessagesToBottom,
  ]);

  return {
    measuredKeyboardHeightDp,
    liveImeHeightDp,
    imeVisible,
    imeAnimating,
    threadViewportHeightPx,
    maxThreadViewportHeightRef,
    isAtBottomRef,
    isScrolledUp,
    unreadWhileScrolledUp,
    scheduleKeyboardPinToBottom,
    scrollMessagesToBottom,
    captureScrollAnchor,
    restoreScrollAnchorAfterPrepend,
    handleThreadLayoutChange,
    handleMessagesScroll,
    resetScrollState,
  };
}
