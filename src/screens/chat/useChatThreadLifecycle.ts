import { useCallback, useEffect, useRef, useState } from '@lynx-js/react';

import {
  ApiError,
  getChatMessages,
  getChatUsers,
  getLynxRuntime,
} from '../../api/client';
import { getConversationDraft } from '../../lib/chatDraftStore';
import { CHAT_CONVERSATIONS_DEDUPE_MS, type RefreshChatConversationsOptions } from '../../store/app/types';
import type { ChatBubbleContextValue } from '../../store/ChatBubbleContext';
import type {
  IChatConversation,
  IChatMessage,
  IChatReplyPreview,
  IChatUserDirectory,
} from '../../types/models';
import type { TranslateFn } from '../../utils/time';
import { USER_PICKER_DEBOUNCE_MS } from './chatTypes';

export interface ThreadPaginationState {
  hasMore: boolean;
  nextBeforeId: string | null;
  hasNewer: boolean;
  nextAfterId: string | null;
  loadingOlder: boolean;
  loadingAround: boolean;
}

const DEFAULT_PAGINATION_STATE: ThreadPaginationState = {
  hasMore: false,
  nextBeforeId: null,
  hasNewer: false,
  nextAfterId: null,
  loadingOlder: false,
  loadingAround: false,
};

function mergeMessagesChronologically(
  older: readonly IChatMessage[],
  existing: readonly IChatMessage[],
): IChatMessage[] {
  const seen = new Set<string>();
  const merged: IChatMessage[] = [];
  for (let i = 0; i < older.length; i += 1) {
    const msg = older[i];
    if (msg.id && !seen.has(msg.id)) {
      seen.add(msg.id);
      merged.push(msg);
    }
  }
  for (let i = 0; i < existing.length; i += 1) {
    const msg = existing[i];
    if (msg.id && !seen.has(msg.id)) {
      seen.add(msg.id);
      merged.push(msg);
    }
  }
  return merged;
}

export interface UseChatThreadLifecycleOptions {
  t: TranslateFn;
  authIsLoggedIn: boolean;
  authToken: string | null;
  initialConversationId?: string;
  chatNavigationNonce: number;
  isBubbleMode: boolean;
  isThreadOpen: boolean;
  selectedConversationId: string | null;
  selectedConversationIdRef: { current: string | null };
  setSelectedConversationId: (id: string | null) => void;
  activeConversation: IChatConversation | null;
  activeThreadMessagesEntry: IChatMessage[] | undefined;
  activeMessagesRef: { current: IChatMessage[] };
  messagesReloadTick: number;
  setMessagesLoading: (v: boolean) => void;
  setMessagesError: (v: string | null) => void;
  setListError: (v: string | null) => void;
  searchQuery: string;
  setSearchUsers: (users: IChatUserDirectory[]) => void;
  setSearchingUsers: (v: boolean) => void;
  moreMenuOpen: boolean;
  setMoreMenuOpen: (v: boolean) => void;
  newGroupOpen: boolean;
  closeNewGroupSheet: () => void;
  chatInfoOpen: boolean;
  closeChatInfoSheet: () => void;
  addMembersOpen: boolean;
  setAddMembersOpen: (v: boolean) => void;
  setAddMemberSearch: (v: string) => void;
  setAddMembersError: (v: string | null) => void;
  editingNicknameMemberId: string | null;
  setEditingNicknameMemberId: (v: string | null) => void;
  setNicknameDraft: (v: string) => void;
  setNicknameError: (v: string | null) => void;
  emojiPickerOpen: boolean;
  isTraySearchActive: boolean;
  exitTraySearch: () => void;
  reactionPickerMessageId: string | null;
  closeEmojiPicker: () => void;
  quickReactMessageId: string | null;
  setQuickReactMessageId: (v: string | null) => void;
  replyingTo: IChatReplyPreview | null;
  onCancelQuote: () => void;
  restoreConversationQuote: (quote: IChatReplyPreview | null) => void;
  hasStagedMedia: boolean;
  onClearStagedMedia: () => void;
  resetAllOnLogout: () => void;
  restoreConversationDraftText: (conversationId: string | null) => void;
  resetComposerAndPicker: (clearDraft: boolean) => void;
  resetGestureState: (clearQuote?: boolean) => void;
  resetThreadInfoOnSwitch: (hasConversation: boolean) => void;
  resetScrollState: (clearConversationTracking: boolean) => void;
  captureScrollAnchor: () => { scrollHeight: number; scrollTop: number };
  restoreScrollAnchorAfterPrepend: (anchor: { scrollHeight: number; scrollTop: number }) => void;
  scrollMessagesToBottom: (options?: {
    force?: boolean;
    immediate?: boolean;
    smooth?: boolean;
  }) => void;
  setSendError: (v: string | null) => void;
  setAttachmentError: (v: string | null) => void;
  chatBubble: ChatBubbleContextValue | null;
  setChatThreadActive: (active: boolean) => void;
  clearChatRouteConversation: () => void;
  setActiveChatConversationId: (id: string | null) => void;
  registerBackHandler: (id: string, priority: number, handler: () => boolean) => () => void;
  refreshChatConversations: (options?: RefreshChatConversationsOptions) => Promise<void>;
  upsertChatConversation: (conv: IChatConversation) => void;
  setConversationMessages: (
    conversationId: string,
    messages: IChatMessage[],
    options?: { latestPageHasMore?: boolean },
  ) => void;
  markChatRead: (conversationId: string) => Promise<void>;
}

export function useChatThreadLifecycle({
  t,
  authIsLoggedIn,
  authToken,
  initialConversationId,
  chatNavigationNonce,
  isBubbleMode,
  isThreadOpen,
  selectedConversationId,
  selectedConversationIdRef,
  setSelectedConversationId,
  activeConversation,
  activeThreadMessagesEntry,
  activeMessagesRef,
  messagesReloadTick,
  setMessagesLoading,
  setMessagesError,
  setListError,
  searchQuery,
  setSearchUsers,
  setSearchingUsers,
  moreMenuOpen,
  setMoreMenuOpen,
  newGroupOpen,
  closeNewGroupSheet,
  chatInfoOpen,
  closeChatInfoSheet,
  addMembersOpen,
  setAddMembersOpen,
  setAddMemberSearch,
  setAddMembersError,
  editingNicknameMemberId,
  setEditingNicknameMemberId,
  setNicknameDraft,
  setNicknameError,
  emojiPickerOpen,
  isTraySearchActive,
  exitTraySearch,
  reactionPickerMessageId,
  closeEmojiPicker,
  quickReactMessageId,
  setQuickReactMessageId,
  replyingTo,
  onCancelQuote,
  restoreConversationQuote,
  hasStagedMedia,
  onClearStagedMedia,
  resetAllOnLogout,
  restoreConversationDraftText,
  resetComposerAndPicker,
  resetGestureState,
  resetThreadInfoOnSwitch,
  resetScrollState,
  captureScrollAnchor,
  restoreScrollAnchorAfterPrepend,
  scrollMessagesToBottom,
  setSendError,
  setAttachmentError,
  chatBubble,
  setChatThreadActive,
  clearChatRouteConversation,
  setActiveChatConversationId,
  registerBackHandler,
  refreshChatConversations,
  upsertChatConversation,
  setConversationMessages,
  markChatRead,
}: UseChatThreadLifecycleOptions) {
  const [paginationByConv, setPaginationByConv] = useState<Record<string, ThreadPaginationState>>(
    {},
  );
  const paginationByConvRef = useRef<Record<string, ThreadPaginationState>>(paginationByConv);
  paginationByConvRef.current = paginationByConv;

  const lastInitialConvIdRef = useRef<string | undefined>(initialConversationId);
  const lastChatNavNonceRef = useRef<number>(chatNavigationNonce);
  const lastDismissedBubbleConvRef = useRef<string | null>(null);
  const wasLoggedInRef = useRef<boolean>(authIsLoggedIn);
  const lastMarkedReadKeyRef = useRef<string>('');
  const loadingOlderConvRef = useRef<Set<string>>(new Set());

  const activePagination = selectedConversationId
    ? (paginationByConv[selectedConversationId] ?? DEFAULT_PAGINATION_STATE)
    : DEFAULT_PAGINATION_STATE;

  const updateConvPagination = useCallback(
    (convId: string, patch: Partial<ThreadPaginationState>) => {
      'background only';
      setPaginationByConv((prev) => {
        const current = prev[convId] ?? DEFAULT_PAGINATION_STATE;
        return {
          ...prev,
          [convId]: { ...current, ...patch },
        };
      });
    },
    [],
  );

  const handleLoadOlderMessages = useCallback(async () => {
    'background only';
    const convId = selectedConversationIdRef.current;
    if (!authToken || !convId || loadingOlderConvRef.current.has(convId)) {
      return;
    }
    const pageState = paginationByConvRef.current[convId];
    if (!pageState || !pageState.hasMore || !pageState.nextBeforeId) {
      return;
    }

    loadingOlderConvRef.current.add(convId);
    updateConvPagination(convId, { loadingOlder: true });
    const scrollAnchor = captureScrollAnchor();

    try {
      const res = await getChatMessages(convId, 50, authToken, {
        before: pageState.nextBeforeId,
      });
      if (selectedConversationIdRef.current !== convId) {
        return;
      }
      const merged = mergeMessagesChronologically(res.messages, activeMessagesRef.current);
      setConversationMessages(convId, merged);
      updateConvPagination(convId, {
        hasMore: res.hasMore,
        nextBeforeId: res.nextBeforeId,
        loadingOlder: false,
      });
      restoreScrollAnchorAfterPrepend(scrollAnchor);
    } catch {
      updateConvPagination(convId, { loadingOlder: false });
    } finally {
      loadingOlderConvRef.current.delete(convId);
    }
  }, [
    authToken,
    selectedConversationIdRef,
    activeMessagesRef,
    captureScrollAnchor,
    restoreScrollAnchorAfterPrepend,
    setConversationMessages,
    updateConvPagination,
  ]);

  const handleLoadAroundMessage = useCallback(
    async (targetMessageId: string): Promise<boolean> => {
      'background only';
      const convId = selectedConversationIdRef.current;
      const cleanTarget = targetMessageId.trim();
      if (!authToken || !convId || !cleanTarget) {
        return false;
      }
      updateConvPagination(convId, { loadingAround: true });
      try {
        const res = await getChatMessages(convId, 50, authToken, {
          around: cleanTarget,
        });
        if (selectedConversationIdRef.current !== convId) {
          return false;
        }
        if (res.conversation.id) {
          upsertChatConversation(res.conversation);
        }
        setConversationMessages(convId, res.messages);
        updateConvPagination(convId, {
          hasMore: res.hasMore,
          nextBeforeId: res.nextBeforeId,
          hasNewer: res.hasNewer,
          nextAfterId: res.nextAfterId,
          loadingAround: false,
        });
        return res.messages.some((m) => m.id === cleanTarget);
      } catch {
        updateConvPagination(convId, { loadingAround: false });
        return false;
      }
    },
    [
      authToken,
      selectedConversationIdRef,
      upsertChatConversation,
      setConversationMessages,
      updateConvPagination,
    ],
  );

  const handleJumpToLatest = useCallback(async () => {
    'background only';
    const convId = selectedConversationIdRef.current;
    if (!convId) {
      return;
    }
    const pageState = paginationByConvRef.current[convId];
    if (pageState?.hasNewer && authToken) {
      try {
        const res = await getChatMessages(convId, 50, authToken);
        if (selectedConversationIdRef.current === convId) {
          if (res.conversation.id) {
            upsertChatConversation(res.conversation);
          }
          setConversationMessages(convId, res.messages, { latestPageHasMore: res.hasMore });
          updateConvPagination(convId, {
            hasMore: res.hasMore,
            nextBeforeId: res.nextBeforeId,
            hasNewer: false,
            nextAfterId: null,
          });
        }
      } catch {
        // Still scroll to bottom of currently loaded messages
      }
    }
    scrollMessagesToBottom({ force: true, immediate: true, smooth: true });
  }, [
    authToken,
    selectedConversationIdRef,
    upsertChatConversation,
    setConversationMessages,
    updateConvPagination,
    scrollMessagesToBottom,
  ]);

  useEffect(() => {
    'background only';
    const idChanged = initialConversationId !== lastInitialConvIdRef.current;
    const nonceChanged = chatNavigationNonce !== lastChatNavNonceRef.current;
    if (idChanged || nonceChanged) {
      lastInitialConvIdRef.current = initialConversationId;
      lastChatNavNonceRef.current = chatNavigationNonce;
      if (initialConversationId) {
        setSelectedConversationId(initialConversationId);
      }
    }
    if (initialConversationId && !isBubbleMode) {
      clearChatRouteConversation();
    }
  }, [
    initialConversationId,
    chatNavigationNonce,
    isBubbleMode,
    clearChatRouteConversation,
    setSelectedConversationId,
  ]);

  useEffect(() => {
    'background only';
    setChatThreadActive(isThreadOpen);
    return () => {
      'background only';
      setChatThreadActive(false);
    };
  }, [isThreadOpen, setChatThreadActive]);

  useEffect(() => {
    'background only';
    setActiveChatConversationId(authIsLoggedIn ? selectedConversationId : null);
    return () => {
      'background only';
      setActiveChatConversationId(null);
    };
  }, [authIsLoggedIn, selectedConversationId, setActiveChatConversationId]);

  // Opening a chat thread X in the main app dismisses ONLY what X has outside the app: its bubble,
  // or its plain notification on phones where bubbles are off or unavailable.
  useEffect(() => {
    'background only';
    if (isBubbleMode || !authIsLoggedIn || !selectedConversationId) {
      lastDismissedBubbleConvRef.current = null;
      return;
    }
    if (!chatBubble) {
      return;
    }
    if (lastDismissedBubbleConvRef.current === selectedConversationId) {
      return;
    }
    lastDismissedBubbleConvRef.current = selectedConversationId;
    void chatBubble.dismissSystemBubble(selectedConversationId);
  }, [authIsLoggedIn, chatBubble, isBubbleMode, selectedConversationId]);

  // When Android OS Bubble X opens, close thread X in MainActivity if currently viewing X.
  useEffect(() => {
    'background only';
    if (isBubbleMode) {
      return;
    }
    const lynxRuntime = getLynxRuntime() as
      | {
          getJSModule?: (name: string) => {
            addListener?: (eventName: string, fn: (...args: unknown[]) => void) => void;
            removeListener?: (eventName: string, fn: (...args: unknown[]) => void) => void;
          };
          GlobalEventEmitter?: {
            addListener?: (eventName: string, fn: (...args: unknown[]) => void) => void;
            removeListener?: (eventName: string, fn: (...args: unknown[]) => void) => void;
          };
        }
      | undefined;
    const emitter =
      typeof lynxRuntime?.getJSModule === 'function'
        ? lynxRuntime.getJSModule('GlobalEventEmitter')
        : lynxRuntime?.GlobalEventEmitter;
    if (!emitter || typeof emitter.addListener !== 'function') {
      return;
    }
    const handleCloseChatThread = (...args: unknown[]) => {
      'background only';
      const first = Array.isArray(args[0]) ? args[0][0] : args[0];
      let targetConvId = '';
      if (typeof first === 'string') {
        targetConvId = first.trim();
      } else if (first && typeof first === 'object') {
        const rec = first as { conversationId?: unknown };
        if (typeof rec.conversationId === 'string') {
          targetConvId = rec.conversationId.trim();
        }
      }
      if (targetConvId && selectedConversationIdRef.current !== targetConvId) {
        return;
      }
      closeChatInfoSheet();
      setSelectedConversationId(null);
      clearChatRouteConversation();
    };
    emitter.addListener('closeChatThread', handleCloseChatThread);
    return () => {
      'background only';
      try {
        emitter.removeListener?.('closeChatThread', handleCloseChatThread);
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [
    closeChatInfoSheet,
    clearChatRouteConversation,
    isBubbleMode,
    selectedConversationIdRef,
    setSelectedConversationId,
  ]);

  // Android hardware Back priority:
  // lightbox/sheets -> tray search -> emoji/sticker tray -> quick-react -> active quote -> staged media -> exit thread.
  useEffect(() => {
    'background only';
    const hasOverlayOrComposerState =
      moreMenuOpen ||
      newGroupOpen ||
      chatInfoOpen ||
      addMembersOpen ||
      emojiPickerOpen ||
      Boolean(reactionPickerMessageId) ||
      Boolean(quickReactMessageId) ||
      Boolean(replyingTo) ||
      hasStagedMedia;
    if (
      !authIsLoggedIn ||
      (isBubbleMode ? !hasOverlayOrComposerState : !selectedConversationId && !hasOverlayOrComposerState)
    ) {
      return;
    }
    return registerBackHandler('chat-overlays-and-thread', 20, () => {
      'background only';
      if (moreMenuOpen) {
        setMoreMenuOpen(false);
        return true;
      }
      if (isTraySearchActive) {
        exitTraySearch();
        return true;
      }
      if (emojiPickerOpen || reactionPickerMessageId) {
        closeEmojiPicker();
        return true;
      }
      if (quickReactMessageId) {
        setQuickReactMessageId(null);
        return true;
      }
      if (newGroupOpen) {
        closeNewGroupSheet();
        return true;
      }
      if (addMembersOpen) {
        setAddMembersOpen(false);
        setAddMemberSearch('');
        setAddMembersError(null);
        return true;
      }
      if (editingNicknameMemberId) {
        setEditingNicknameMemberId(null);
        setNicknameDraft('');
        setNicknameError(null);
        return true;
      }
      if (chatInfoOpen) {
        closeChatInfoSheet();
        return true;
      }
      if (replyingTo) {
        onCancelQuote();
        return true;
      }
      if (hasStagedMedia) {
        onClearStagedMedia();
        return true;
      }
      if (selectedConversationId && !isBubbleMode) {
        setSelectedConversationId(null);
        clearChatRouteConversation();
        return true;
      }
      return false;
    });
  }, [
    authIsLoggedIn,
    selectedConversationId,
    moreMenuOpen,
    newGroupOpen,
    chatInfoOpen,
    addMembersOpen,
    editingNicknameMemberId,
    emojiPickerOpen,
    isTraySearchActive,
    exitTraySearch,
    reactionPickerMessageId,
    quickReactMessageId,
    replyingTo,
    onCancelQuote,
    hasStagedMedia,
    onClearStagedMedia,
    isBubbleMode,
    setMoreMenuOpen,
    closeEmojiPicker,
    setQuickReactMessageId,
    closeNewGroupSheet,
    setAddMembersOpen,
    setAddMemberSearch,
    setAddMembersError,
    setEditingNicknameMemberId,
    setNicknameDraft,
    setNicknameError,
    closeChatInfoSheet,
    setSelectedConversationId,
    clearChatRouteConversation,
    registerBackHandler,
  ]);

  useEffect(() => {
    'background only';
    if (authIsLoggedIn) {
      void refreshChatConversations({ maxAgeMs: CHAT_CONVERSATIONS_DEDUPE_MS });
    } else if (wasLoggedInRef.current) {
      setSelectedConversationId(null);
      resetAllOnLogout();
      setListError(null);
      setMoreMenuOpen(false);
      resetComposerAndPicker(false);
      resetGestureState(true);
      setAttachmentError(null);
    }
    wasLoggedInRef.current = authIsLoggedIn;
  }, [
    authIsLoggedIn,
    refreshChatConversations,
    setSelectedConversationId,
    resetAllOnLogout,
    setListError,
    setMoreMenuOpen,
    resetComposerAndPicker,
    resetGestureState,
    setAttachmentError,
  ]);

  // Debounced user search for starting new DMs from list view
  useEffect(() => {
    'background only';
    const trimmed = searchQuery.trim();
    if (!authToken || !trimmed) {
      setSearchUsers([]);
      setSearchingUsers(false);
      return;
    }
    let cancelled = false;
    setSearchingUsers(true);

    const timer: ReturnType<typeof setTimeout> = setTimeout(() => {
      'background only';
      getChatUsers(trimmed, 20, authToken ?? undefined)
        .then((res) => {
          'background only';
          if (!cancelled) {
            setSearchUsers(res.users);
          }
        })
        .catch(() => {
          'background only';
          if (!cancelled) {
            setSearchUsers([]);
          }
        })
        .finally(() => {
          'background only';
          if (!cancelled) {
            setSearchingUsers(false);
          }
        });
    }, USER_PICKER_DEBOUNCE_MS);

    return () => {
      'background only';
      cancelled = true;
      clearTimeout(timer);
    };
  }, [authToken, searchQuery, setSearchUsers, setSearchingUsers]);

  // Restore saved per-conversation draft & quote while resetting transient UI overlays on switch
  useEffect(() => {
    'background only';
    restoreConversationDraftText(selectedConversationId);
    const savedQuote = selectedConversationId
      ? getConversationDraft(selectedConversationId).replyingTo
      : null;
    resetGestureState(false);
    restoreConversationQuote(savedQuote);
    setSendError(null);
    setAttachmentError(null);
    setMessagesError(null);
    setMoreMenuOpen(false);
    resetThreadInfoOnSwitch(Boolean(selectedConversationId));
    resetScrollState(!selectedConversationId);
    lastMarkedReadKeyRef.current = '';
  }, [
    selectedConversationId,
    restoreConversationDraftText,
    restoreConversationQuote,
    setSendError,
    setAttachmentError,
    setMessagesError,
    setMoreMenuOpen,
    resetGestureState,
    resetThreadInfoOnSwitch,
    resetScrollState,
  ]);

  // Load thread messages when selecting a conversation or tapping Refresh
  useEffect(() => {
    'background only';
    if (!authToken || !selectedConversationId) {
      return;
    }
    let cancelled = false;
    setMessagesLoading(true);
    setMessagesError(null);

    getChatMessages(selectedConversationId, 50, authToken)
      .then((res) => {
        'background only';
        if (cancelled) {
          return;
        }
        if (res.conversation.id) {
          upsertChatConversation(res.conversation);
        }
        setConversationMessages(selectedConversationId, res.messages, {
          latestPageHasMore: res.hasMore,
        });
        updateConvPagination(selectedConversationId, {
          hasMore: res.hasMore,
          nextBeforeId: res.nextBeforeId,
          hasNewer: res.hasNewer,
          nextAfterId: res.nextAfterId,
          loadingOlder: false,
          loadingAround: false,
        });
      })
      .catch((err: unknown) => {
        'background only';
        if (cancelled) {
          return;
        }
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          setListError(t('chat.accessDeniedNotice'));
          setSelectedConversationId(null);
          closeChatInfoSheet();
          return;
        }
        setMessagesError(
          err instanceof Error && err.message ? err.message : t('chat.loadMessagesError'),
        );
      })
      .finally(() => {
        'background only';
        if (!cancelled) {
          setMessagesLoading(false);
        }
      });

    return () => {
      'background only';
      cancelled = true;
    };
  }, [
    authToken,
    selectedConversationId,
    messagesReloadTick,
    upsertChatConversation,
    setConversationMessages,
    updateConvPagination,
    setMessagesLoading,
    setMessagesError,
    setListError,
    setSelectedConversationId,
    closeChatInfoSheet,
    t,
  ]);

  useEffect(() => {
    'background only';
    if (activeThreadMessagesEntry !== undefined) {
      setMessagesError(null);
    }
  }, [activeThreadMessagesEntry, setMessagesError]);

  // Single deduplicated markChatRead trigger for the active thread
  useEffect(() => {
    'background only';
    if (!activeConversation || activeConversation.unreadCount <= 0) {
      return;
    }
    const markKey = `${activeConversation.id}:${activeConversation.lastMessageAt}:${activeConversation.unreadCount}`;
    if (lastMarkedReadKeyRef.current === markKey) {
      return;
    }
    lastMarkedReadKeyRef.current = markKey;
    void markChatRead(activeConversation.id);
  }, [
    activeConversation?.id,
    activeConversation?.unreadCount,
    activeConversation?.lastMessageAt,
    markChatRead,
  ]);

  return {
    hasMoreOlder: activePagination.hasMore,
    hasNewerMessages: activePagination.hasNewer,
    loadingOlderMessages: activePagination.loadingOlder,
    loadingAroundMessage: activePagination.loadingAround,
    handleLoadOlderMessages,
    handleLoadAroundMessage,
    handleJumpToLatest,
  };
}
