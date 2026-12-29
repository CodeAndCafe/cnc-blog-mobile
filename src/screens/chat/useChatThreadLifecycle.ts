import { useEffect, useRef } from '@lynx-js/react';

import {
  ApiError,
  getChatMessages,
  getChatUsers,
  getLynxRuntime,
} from '../../api/client';
import type { ChatBubbleContextValue } from '../../store/ChatBubbleContext';
import type {
  IChatConversation,
  IChatMessage,
  IChatUserDirectory,
} from '../../types/models';
import type { TranslateFn } from '../../utils/time';
import { USER_PICKER_DEBOUNCE_MS } from './chatTypes';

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
  reactionPickerMessageId: string | null;
  closeEmojiPicker: () => void;
  quickReactMessageId: string | null;
  setQuickReactMessageId: (v: string | null) => void;
  resetAllOnLogout: () => void;
  resetComposerAndPicker: (clearDraft: boolean) => void;
  resetGestureState: () => void;
  resetThreadInfoOnSwitch: (hasConversation: boolean) => void;
  resetScrollState: (clearConversationTracking: boolean) => void;
  setSendError: (v: string | null) => void;
  setAttachmentError: (v: string | null) => void;
  chatBubble: ChatBubbleContextValue | null;
  setChatThreadActive: (active: boolean) => void;
  clearChatRouteConversation: () => void;
  setActiveChatConversationId: (id: string | null) => void;
  registerBackHandler: (id: string, priority: number, handler: () => boolean) => () => void;
  refreshChatConversations: () => Promise<void>;
  upsertChatConversation: (conv: IChatConversation) => void;
  setConversationMessages: (conversationId: string, messages: IChatMessage[]) => void;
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
  reactionPickerMessageId,
  closeEmojiPicker,
  quickReactMessageId,
  setQuickReactMessageId,
  resetAllOnLogout,
  resetComposerAndPicker,
  resetGestureState,
  resetThreadInfoOnSwitch,
  resetScrollState,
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
  const lastInitialConvIdRef = useRef<string | undefined>(initialConversationId);
  const lastChatNavNonceRef = useRef<number>(chatNavigationNonce);
  const lastDismissedBubbleConvRef = useRef<string | null>(null);
  const wasLoggedInRef = useRef<boolean>(authIsLoggedIn);
  const lastMarkedReadKeyRef = useRef<string>('');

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

  // Opening a chat thread X in the main app dismisses ONLY bubble X.
  useEffect(() => {
    'background only';
    if (isBubbleMode || !authIsLoggedIn || !selectedConversationId) {
      lastDismissedBubbleConvRef.current = null;
      return;
    }
    if (!chatBubble || !chatBubble.nativeBubbleStatus.bubblesSupported) {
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

  // Android back handler for all overlays and thread exit.
  useEffect(() => {
    'background only';
    const hasSheetOpen =
      moreMenuOpen ||
      newGroupOpen ||
      chatInfoOpen ||
      addMembersOpen ||
      emojiPickerOpen ||
      Boolean(reactionPickerMessageId) ||
      Boolean(quickReactMessageId);
    if (!authIsLoggedIn || (isBubbleMode ? !hasSheetOpen : !selectedConversationId && !hasSheetOpen)) {
      return;
    }
    return registerBackHandler('chat-overlays-and-thread', 20, () => {
      'background only';
      if (moreMenuOpen) {
        setMoreMenuOpen(false);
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
    reactionPickerMessageId,
    quickReactMessageId,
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
      void refreshChatConversations();
    } else if (wasLoggedInRef.current) {
      setSelectedConversationId(null);
      resetAllOnLogout();
      setListError(null);
      setMoreMenuOpen(false);
      resetComposerAndPicker(false);
      resetGestureState();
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

  // Reset thread UI overlays and scroll state when switching conversations
  useEffect(() => {
    'background only';
    resetComposerAndPicker(true);
    setSendError(null);
    setAttachmentError(null);
    setMessagesError(null);
    setMoreMenuOpen(false);
    resetGestureState();
    resetThreadInfoOnSwitch(Boolean(selectedConversationId));
    resetScrollState(!selectedConversationId);
    lastMarkedReadKeyRef.current = '';
  }, [
    selectedConversationId,
    resetComposerAndPicker,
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
        setConversationMessages(selectedConversationId, res.messages);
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
}
