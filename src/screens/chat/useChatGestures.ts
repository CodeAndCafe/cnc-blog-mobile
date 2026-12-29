import { useCallback, useEffect, useRef, useState } from '@lynx-js/react';

import { getLynxRuntime } from '../../api/client';
import { setConversationDraftQuote } from '../../lib/chatDraftStore';
import { isOptimisticChatMessageId } from '../../lib/chatStickers';
import type { IChatConversation, IChatMessage, IChatReplyPreview } from '../../types/models';
import {
  buildReplyPreviewFromMessage,
  extractPressPoint,
  findChatScrollElement,
  findDomElementByIdOrSelector,
} from './chatHelpers';
import {
  LONG_PRESS_DURATION_MS,
  LONG_PRESS_MOVE_CANCEL_PX,
  LONG_PRESS_TAP_SUPPRESS_MS,
  LONG_PRESS_TOUCH_MOUSE_GUARD_MS,
  QUOTED_HIGHLIGHT_DURATION_MS,
  SWIPE_QUOTE_LOCK_MIN_PX,
  SWIPE_QUOTE_MAX_OFFSET_PX,
  SWIPE_QUOTE_RATIO,
  SWIPE_QUOTE_TRIGGER_PX,
  TOP_FLIP_THRESHOLD_PX,
  type ActiveSwipeState,
  type MessagePressEventLike,
  type SelectorQueryRuntimeLike,
} from './chatTypes';

const SWIPE_EDGE_GUARD_PX = 16;

export interface UseChatGesturesOptions {
  safeAreaTop: number;
  selectedConversationIdRef: { current: string | null };
  activeMessagesRef: { current: IChatMessage[] };
  activeConversationRef: { current: IChatConversation | null };
  onClearSendError: () => void;
  onLoadAroundMessage?: (targetMessageId: string) => Promise<boolean>;
}

export function useChatGestures({
  safeAreaTop,
  selectedConversationIdRef,
  activeMessagesRef,
  activeConversationRef,
  onClearSendError,
  onLoadAroundMessage,
}: UseChatGesturesOptions) {
  const [quickReactMessageId, setQuickReactMessageId] = useState<string | null>(null);
  const [quickReactPlacement, setQuickReactPlacement] = useState<'top' | 'bottom'>('top');
  const [replyingTo, setReplyingTo] = useState<IChatReplyPreview | null>(null);
  const [activeSwipe, setActiveSwipe] = useState<ActiveSwipeState | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);

  const onLoadAroundMessageRef = useRef(onLoadAroundMessage);
  onLoadAroundMessageRef.current = onLoadAroundMessage;

  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressOriginRef = useRef<{
    msgId: string;
    x: number | null;
    y: number | null;
    source: 'touch' | 'mouse';
  } | null>(null);
  const lastTouchStartAtRef = useRef<number>(0);
  const longPressCancelledRef = useRef<boolean>(false);
  const longPressCancelledAtRef = useRef<number>(0);
  const longPressCancelledMsgIdRef = useRef<string | null>(null);
  const suppressTapUntilRef = useRef<number>(0);
  const suppressTapMsgIdRef = useRef<string | null>(null);
  const quickReactMessageIdRef = useRef<string | null>(quickReactMessageId);
  quickReactMessageIdRef.current = quickReactMessageId;
  const replyingToRef = useRef<IChatReplyPreview | null>(replyingTo);
  replyingToRef.current = replyingTo;
  const swipeStateRef = useRef<{
    msgId: string;
    startX: number;
    startY: number;
    axis: 'pending' | 'horizontal' | 'vertical';
    offsetX: number;
    hapticFired: boolean;
  } | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearLongPressTimer = useCallback((markCancelled = false) => {
    'background only';
    const cancelledId = longPressOriginRef.current?.msgId ?? null;
    if (longPressTimerRef.current !== null) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
    if (markCancelled) {
      longPressCancelledRef.current = true;
      longPressCancelledMsgIdRef.current = cancelledId;
      longPressCancelledAtRef.current = Date.now();
    }
  }, []);

  const clearSwipeGesture = useCallback(() => {
    'background only';
    swipeStateRef.current = null;
    setActiveSwipe((prev) => (prev === null ? null : null));
  }, []);

  const handleContainerScrollCancelGestures = useCallback(() => {
    'background only';
    clearLongPressTimer(true);
    if (swipeStateRef.current && swipeStateRef.current.axis !== 'horizontal') {
      clearSwipeGesture();
    }
  }, [clearLongPressTimer, clearSwipeGesture]);

  const restoreConversationQuote = useCallback((quote: IChatReplyPreview | null) => {
    'background only';
    replyingToRef.current = quote;
    setReplyingTo(quote);
  }, []);

  const handleStartQuoteMessage = useCallback(
    (msg: IChatMessage) => {
      'background only';
      if (!msg.id || isOptimisticChatMessageId(msg.id)) {
        return;
      }
      const preview = buildReplyPreviewFromMessage(msg, activeConversationRef.current);
      replyingToRef.current = preview;
      setReplyingTo(preview);
      const convId = selectedConversationIdRef.current;
      if (convId) {
        setConversationDraftQuote(convId, preview);
      }
      setQuickReactMessageId(null);
      onClearSendError();
    },
    [activeConversationRef, onClearSendError, selectedConversationIdRef],
  );

  const handleCancelQuote = useCallback(() => {
    'background only';
    replyingToRef.current = null;
    setReplyingTo(null);
    const convId = selectedConversationIdRef.current;
    if (convId) {
      setConversationDraftQuote(convId, null);
    }
  }, [selectedConversationIdRef]);

  const startMessageSwipe = useCallback((msgId: string, event?: MessagePressEventLike) => {
    'background only';
    if (!msgId || isOptimisticChatMessageId(msgId) || quickReactMessageIdRef.current === msgId) {
      return;
    }
    const point = extractPressPoint(event);
    if (point.x === null || point.y === null) {
      return;
    }
    // Avoid colliding with Android edge-swipe Back gesture near x=0.
    if (point.x < SWIPE_EDGE_GUARD_PX) {
      return;
    }
    swipeStateRef.current = {
      msgId,
      startX: point.x,
      startY: point.y,
      axis: 'pending',
      offsetX: 0,
      hapticFired: false,
    };
  }, []);

  const moveActiveSwipe = useCallback(
    (event?: MessagePressEventLike, expectedMsgId?: string) => {
      'background only';
      const state = swipeStateRef.current;
      if (!state) {
        return;
      }
      if (expectedMsgId && state.msgId !== expectedMsgId) {
        return;
      }
      if (state.axis === 'vertical') {
        return;
      }
      const point = extractPressPoint(event);
      if (point.x === null || point.y === null) {
        return;
      }
      const dx = point.x - state.startX;
      const dy = point.y - state.startY;

      if (state.axis === 'pending') {
        if (Math.abs(dy) > SWIPE_QUOTE_LOCK_MIN_PX && Math.abs(dy) >= Math.abs(dx)) {
          state.axis = 'vertical';
          return;
        }
        if (dx < -SWIPE_QUOTE_LOCK_MIN_PX) {
          state.axis = 'vertical';
          return;
        }
        if (dx > SWIPE_QUOTE_LOCK_MIN_PX && dx > Math.abs(dy) * SWIPE_QUOTE_RATIO) {
          state.axis = 'horizontal';
          if (longPressTimerRef.current !== null) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
          }
          longPressOriginRef.current = null;
          longPressCancelledRef.current = true;
          longPressCancelledMsgIdRef.current = state.msgId;
          longPressCancelledAtRef.current = Date.now();
        } else {
          return;
        }
      }

      const rawDx = Math.max(0, dx);
      const damped =
        rawDx <= 56
          ? rawDx
          : Math.min(SWIPE_QUOTE_MAX_OFFSET_PX, 56 + (rawDx - 56) * 0.25);
      state.offsetX = damped;
      const ready = damped >= SWIPE_QUOTE_TRIGGER_PX;
      if (ready && !state.hapticFired) {
        state.hapticFired = true;
        try {
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate(12);
          }
        } catch {
          // Ignore vibrate failures in unsupported runtimes
        }
      }
      const rounded = Math.round(damped);
      setActiveSwipe((prev) =>
        prev && prev.msgId === state.msgId && prev.offsetX === rounded && prev.ready === ready
          ? prev
          : { msgId: state.msgId, offsetX: rounded, ready },
      );
    },
    [],
  );

  const endActiveSwipe = useCallback(
    (cancelled: boolean, expectedMsgId?: string) => {
      'background only';
      const state = swipeStateRef.current;
      if (!state) {
        return;
      }
      if (expectedMsgId && state.msgId !== expectedMsgId) {
        return;
      }
      swipeStateRef.current = null;
      setActiveSwipe(null);
      if (state.axis === 'horizontal') {
        longPressCancelledRef.current = false;
        longPressCancelledMsgIdRef.current = null;
        longPressCancelledAtRef.current = 0;
      }
      if (!cancelled && state.axis === 'horizontal' && state.offsetX >= SWIPE_QUOTE_TRIGGER_PX) {
        const matched = activeMessagesRef.current.find((item) => item.id === state.msgId);
        if (matched) {
          suppressTapUntilRef.current = Date.now() + 300;
          suppressTapMsgIdRef.current = matched.id;
          handleStartQuoteMessage(matched);
        }
      }
    },
    [activeMessagesRef, handleStartQuoteMessage],
  );

  const scrollAndHighlightMessage = useCallback((cleanId: string) => {
    'background only';
    if (highlightTimerRef.current !== null) {
      clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
    setHighlightedMessageId(cleanId);
    highlightTimerRef.current = setTimeout(() => {
      'background only';
      highlightTimerRef.current = null;
      setHighlightedMessageId((prev) => (prev === cleanId ? null : prev));
    }, QUOTED_HIGHLIGHT_DURATION_MS);

    const runScroll = () => {
      'background only';
      try {
        const targetEl = findDomElementByIdOrSelector(`#chat-msg-${cleanId}`);
        if (targetEl) {
          if (typeof targetEl.scrollIntoView === 'function') {
            targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          } else {
            const scrollEl = findChatScrollElement();
            if (scrollEl) {
              const targetRect = targetEl.getBoundingClientRect();
              const scrollDomEl = scrollEl as unknown as HTMLElement;
              if (typeof scrollDomEl.getBoundingClientRect === 'function') {
                const containerRect = scrollDomEl.getBoundingClientRect();
                const delta =
                  targetRect.top -
                  containerRect.top -
                  Math.max(0, (scrollEl.clientHeight - targetRect.height) / 2);
                scrollEl.scrollTop = Math.max(0, scrollEl.scrollTop + delta);
              }
            }
          }
        }
      } catch {
        // Ignore DOM scroll errors in worker-only runtimes
      }

      try {
        const lynxRuntime = getLynxRuntime() as SelectorQueryRuntimeLike | undefined;
        if (typeof lynxRuntime?.createSelectorQuery === 'function') {
          lynxRuntime
            .createSelectorQuery()
            .select(`#chat-msg-${cleanId}`)
            .invoke({
              method: 'scrollIntoView',
              params: {
                scrollIntoViewOptions: {
                  behavior: 'smooth',
                  block: 'center',
                },
              },
            })
            .exec();
        }
      } catch {
        // Ignore when SelectorQuery is unavailable
      }
    };

    runScroll();
  }, []);

  const handleJumpToQuotedMessage = useCallback(
    (targetMessageId: string) => {
      'background only';
      const cleanId = targetMessageId.trim();
      if (!cleanId) {
        return;
      }
      const existsInThread = activeMessagesRef.current.some((item) => item.id === cleanId);
      if (existsInThread) {
        scrollAndHighlightMessage(cleanId);
        return;
      }
      // Target is older than the currently loaded 50-message window: fetch ?around=<id>.
      const loadAround = onLoadAroundMessageRef.current;
      if (!loadAround) {
        return;
      }
      void loadAround(cleanId).then((loaded) => {
        'background only';
        if (!loaded) {
          return;
        }
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => {
            'background only';
            scrollAndHighlightMessage(cleanId);
          });
        } else {
          scrollAndHighlightMessage(cleanId);
        }
      });
    },
    [activeMessagesRef, scrollAndHighlightMessage],
  );

  const resolveQuickReactPlacement = useCallback(
    (msgId: string, pointerY: number | null, msgIndex?: number): 'top' | 'bottom' => {
      'background only';
      const msgEl = findDomElementByIdOrSelector(`#chat-msg-${msgId}`);
      if (msgEl) {
        const msgRect = msgEl.getBoundingClientRect();
        if (msgRect.height > 0) {
          const shellEl = findDomElementByIdOrSelector('.chat-thread-shell');
          const shellRect = shellEl ? shellEl.getBoundingClientRect() : null;
          const containerTop = shellRect && shellRect.height > 0 ? shellRect.top : 0;
          const relativeTop = msgRect.top - containerTop;
          return relativeTop < TOP_FLIP_THRESHOLD_PX + safeAreaTop ? 'bottom' : 'top';
        }
      }
      if (pointerY !== null) {
        return pointerY < TOP_FLIP_THRESHOLD_PX + 15 + safeAreaTop ? 'bottom' : 'top';
      }
      if (msgIndex === 0) {
        return 'bottom';
      }
      return 'top';
    },
    [safeAreaTop],
  );

  const activateMessageQuickReact = useCallback(
    (msgId: string, pointerY: number | null, msgIndex?: number) => {
      'background only';
      if (!msgId || isOptimisticChatMessageId(msgId)) {
        return;
      }
      clearLongPressTimer();
      suppressTapUntilRef.current = Date.now() + LONG_PRESS_TAP_SUPPRESS_MS;
      suppressTapMsgIdRef.current = msgId;
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(15);
        }
      } catch {
        // Ignore vibrate failures in unsupported runtimes
      }
      setQuickReactPlacement(resolveQuickReactPlacement(msgId, pointerY, msgIndex));
      setQuickReactMessageId(msgId);
    },
    [clearLongPressTimer, resolveQuickReactPlacement],
  );

  const startMessageLongPress = useCallback(
    (
      msgId: string,
      source: 'touch' | 'mouse',
      event?: MessagePressEventLike,
      msgIndex?: number,
    ) => {
      'background only';
      if (!msgId || isOptimisticChatMessageId(msgId) || quickReactMessageIdRef.current === msgId) {
        return;
      }
      const now = Date.now();
      if (source === 'touch') {
        lastTouchStartAtRef.current = now;
      } else {
        if (now - lastTouchStartAtRef.current < LONG_PRESS_TOUCH_MOUSE_GUARD_MS) {
          return;
        }
        if (typeof event?.button === 'number' && event.button !== 0) {
          return;
        }
      }
      if (longPressOriginRef.current?.msgId === msgId && longPressTimerRef.current !== null) {
        return;
      }
      clearLongPressTimer(false);
      longPressCancelledRef.current = false;
      const point = extractPressPoint(event);
      longPressOriginRef.current = { msgId, x: point.x, y: point.y, source };
      longPressTimerRef.current = setTimeout(() => {
        'background only';
        longPressTimerRef.current = null;
        const origin = longPressOriginRef.current;
        longPressOriginRef.current = null;
        if (!longPressCancelledRef.current && origin && origin.msgId === msgId) {
          activateMessageQuickReact(msgId, origin.y, msgIndex);
        }
      }, LONG_PRESS_DURATION_MS);
    },
    [activateMessageQuickReact, clearLongPressTimer],
  );

  const moveAnyActiveLongPress = useCallback(
    (event?: MessagePressEventLike, expectedMsgId?: string) => {
      'background only';
      const origin = longPressOriginRef.current;
      if (!origin || longPressTimerRef.current === null) {
        return;
      }
      if (expectedMsgId && origin.msgId !== expectedMsgId) {
        return;
      }
      if (
        origin.source === 'mouse' &&
        typeof event?.buttons === 'number' &&
        event.buttons === 0
      ) {
        clearLongPressTimer(true);
        return;
      }
      const point = extractPressPoint(event);
      if (origin.x === null || origin.y === null || point.x === null || point.y === null) {
        return;
      }
      const dx = point.x - origin.x;
      const dy = point.y - origin.y;
      if (Math.hypot(dx, dy) > LONG_PRESS_MOVE_CANCEL_PX) {
        clearLongPressTimer(true);
      }
    },
    [clearLongPressTimer],
  );

  const handleNativeLongPress = useCallback(
    (msgId: string, event: MessagePressEventLike, msgIndex: number) => {
      'background only';
      const sameCancelledMsg =
        !longPressCancelledMsgIdRef.current || longPressCancelledMsgIdRef.current === msgId;
      if (
        sameCancelledMsg &&
        (longPressCancelledRef.current || Date.now() - longPressCancelledAtRef.current < 600)
      ) {
        return;
      }
      activateMessageQuickReact(msgId, extractPressPoint(event).y, msgIndex);
    },
    [activateMessageQuickReact],
  );

  const shouldSuppressMessageTap = useCallback((msgId: string): boolean => {
    'background only';
    if (quickReactMessageIdRef.current === msgId) {
      return true;
    }
    return (
      Date.now() <= suppressTapUntilRef.current && suppressTapMsgIdRef.current === msgId
    );
  }, []);

  const resetGestureState = useCallback(
    (clearQuote = true) => {
      'background only';
      setQuickReactMessageId(null);
      setQuickReactPlacement('top');
      clearLongPressTimer();
      clearSwipeGesture();
      if (clearQuote) {
        replyingToRef.current = null;
        setReplyingTo(null);
      }
      setHighlightedMessageId(null);
      if (highlightTimerRef.current !== null) {
        clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = null;
      }
    },
    [clearLongPressTimer, clearSwipeGesture],
  );

  useEffect(() => {
    'background only';
    return () => {
      'background only';
      clearLongPressTimer();
      if (highlightTimerRef.current !== null) {
        clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = null;
      }
    };
  }, [clearLongPressTimer]);

  useEffect(() => {
    'background only';
    if (!quickReactMessageId && !replyingTo) {
      return;
    }
    try {
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        const onKeyDown = (evt: KeyboardEvent) => {
          'background only';
          if (evt.key === 'Escape') {
            if (quickReactMessageIdRef.current) {
              setQuickReactMessageId(null);
            } else if (replyingToRef.current) {
              handleCancelQuote();
            }
          }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => {
          'background only';
          window.removeEventListener('keydown', onKeyDown);
        };
      }
    } catch {
      // Ignore keyboard listener errors in worker-only runtimes
    }
    return undefined;
  }, [quickReactMessageId, replyingTo, handleCancelQuote]);

  return {
    quickReactMessageId,
    setQuickReactMessageId,
    quickReactPlacement,
    replyingTo,
    setReplyingTo,
    replyingToRef,
    activeSwipe,
    highlightedMessageId,
    clearLongPressTimer,
    clearSwipeGesture,
    handleContainerScrollCancelGestures,
    restoreConversationQuote,
    handleStartQuoteMessage,
    handleCancelQuote,
    startMessageSwipe,
    moveActiveSwipe,
    endActiveSwipe,
    handleJumpToQuotedMessage,
    startMessageLongPress,
    moveAnyActiveLongPress,
    handleNativeLongPress,
    shouldSuppressMessageTap,
    resetGestureState,
  };
}
