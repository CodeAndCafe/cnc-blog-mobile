import { useEffect } from '@lynx-js/react';

import {
  subscribeChatStream,
  type ChatStreamSubscription,
} from '../../api/callsAndStream';
import { getChatMessages } from '../../api/chatActions';
import type {
  ChatStreamPayload,
  IChatConversation,
  IChatMessage,
  IChatReactionSummary,
  IChatUserPresence,
  IPostItem,
} from '../../types/models';
import { collectPresenceEntriesFromConversations } from './bootHelpers';
import { dropDisconnectedHistory } from './chatSnapshotCache';
import {
  mergeConversationList,
  mergeMessagesWithOptimisticReconciliation,
  reconcileIncomingMessage,
} from './chatReconciliation';
import type { RefreshChatConversationsOptions } from './types';

export interface UseAppChatStreamParams {
  token: string | null;
  unconfirmedThreadsRef: { current: Set<string> };
  startupReady: boolean;
  userIdRef: { current: string | null };
  presenceSessionIdRef: { current: string };
  chatStreamSubRef: { current: ChatStreamSubscription | null };
  chatListRequestSeqRef: { current: number };
  chatListInFlightRef: {
    current: { token: string; seq: number; promise: Promise<void> } | null;
  };
  lastChatListSuccessRef: { current: { token: string; at: number } };
  chatListErrorRef: { current: string | null };
  chatMessagesRef: { current: Record<string, IChatMessage[]> };
  activeChatConversationIdRef: { current: string | null };
  callEventListenersRef: { current: Set<(payload: ChatStreamPayload) => void> };
  callResyncListenersRef: { current: Set<() => void> };
  setChatListError: (err: string | null) => void;
  setChatConversations: (
    updater: IChatConversation[] | ((prev: IChatConversation[]) => IChatConversation[]),
  ) => void;
  setTotalUnreadChat: (count: number) => void;
  setChatConnected: (connected: boolean) => void;
  setChatLoading: (loading: boolean) => void;
  setChatMessagesByConversation: (
    updater:
      | Record<string, IChatMessage[]>
      | ((prev: Record<string, IChatMessage[]>) => Record<string, IChatMessage[]>),
  ) => void;
  setPresenceByUserId: (
    updater:
      | Record<string, IChatUserPresence>
      | ((prev: Record<string, IChatUserPresence>) => Record<string, IChatUserPresence>),
  ) => void;
  setForwardModalPost: (post: IPostItem | null) => void;
  setForwardModalHint: (hint: string | null) => void;
  setActiveChatConversationIdState: (id: string | null) => void;
  loadChatConversations: (
    activeToken: string,
    options?: RefreshChatConversationsOptions,
  ) => Promise<void>;
  updateChatMessageReactions: (
    conversationId: string,
    messageId: string,
    reactions: IChatReactionSummary[],
  ) => void;
  syncConversationNicknamesToMessages: (conversation: IChatConversation) => void;
  applyPresenceUpdate: (update: IChatUserPresence) => void;
}

export function useAppChatStream({
  token,
  unconfirmedThreadsRef,
  startupReady,
  userIdRef,
  presenceSessionIdRef,
  chatStreamSubRef,
  chatListRequestSeqRef,
  chatListInFlightRef,
  lastChatListSuccessRef,
  chatListErrorRef,
  chatMessagesRef,
  activeChatConversationIdRef,
  callEventListenersRef,
  callResyncListenersRef,
  setChatListError,
  setChatConversations,
  setTotalUnreadChat,
  setChatConnected,
  setChatLoading,
  setChatMessagesByConversation,
  setPresenceByUserId,
  setForwardModalPost,
  setForwardModalHint,
  setActiveChatConversationIdState,
  loadChatConversations,
  updateChatMessageReactions,
  syncConversationNicknamesToMessages,
  applyPresenceUpdate,
}: UseAppChatStreamParams) {
  useEffect(() => {
    if (!token) {
      chatListRequestSeqRef.current += 1;
      chatListInFlightRef.current = null;
      lastChatListSuccessRef.current = { token: '', at: 0 };
      chatListErrorRef.current = null;
      setChatListError(null);
      setChatConversations([]);
      setTotalUnreadChat(0);
      setChatConnected(false);
      setChatLoading(false);
      setChatMessagesByConversation({});
      setPresenceByUserId({});
      setForwardModalPost(null);
      setForwardModalHint(null);
      activeChatConversationIdRef.current = null;
      setActiveChatConversationIdState(null);
      return;
    }
    if (!startupReady) {
      return;
    }

    let cancelled = false;
    let hasConnectedOnce = false;
    const threadResyncInFlight = new Set<string>();
    const needsThreadLoad = (convId: string) =>
      chatMessagesRef.current[convId] === undefined ||
      unconfirmedThreadsRef.current.has(convId);

    void loadChatConversations(token);

    const resyncThreadMessages = (convId: string) => {
      if (cancelled || !convId || threadResyncInFlight.has(convId)) {
        return;
      }
      threadResyncInFlight.add(convId);
      getChatMessages(convId, 50, token)
        .then((msgRes) => {
          if (cancelled) {
            return;
          }
          if (msgRes.conversation.id) {
            setChatConversations((prev) => mergeConversationList(prev, msgRes.conversation));
          }
          // Confirmed threads keep their loaded history, because the thread's pagination
          // cursor continues from it.
          const wasUnconfirmed = unconfirmedThreadsRef.current.delete(convId);
          setChatMessagesByConversation((prev) => ({
            ...prev,
            [convId]: mergeMessagesWithOptimisticReconciliation(
              dropDisconnectedHistory(
                prev[convId] ?? [],
                msgRes.messages,
                wasUnconfirmed && msgRes.hasMore,
              ),
              msgRes.messages,
              userIdRef.current,
            ),
          }));
        })
        .catch(() => {})
        .finally(() => {
          threadResyncInFlight.delete(convId);
        });
    };

    const handleChatEvent = (payload: ChatStreamPayload) => {
      if (cancelled) {
        return;
      }
      if (payload.kind === 'message_reaction_updated') {
        const targetMsgId = typeof payload.messageId === 'string' ? payload.messageId : '';
        if (targetMsgId) {
          const nextReactions = Array.isArray(payload.reactions) ? payload.reactions : [];
          updateChatMessageReactions(payload.conversationId ?? '', targetMsgId, nextReactions);
        }
        return;
      }
      if (payload.kind === 'presence_updated') {
        const targetUserId = typeof payload.userId === 'string' ? payload.userId.trim() : '';
        if (targetUserId) {
          applyPresenceUpdate({
            userId: targetUserId,
            isOnline: Boolean(payload.isOnline),
            onlineClients: Array.isArray(payload.onlineClients) ? payload.onlineClients : [],
            lastSeenAt: typeof payload.lastSeenAt === 'string' ? payload.lastSeenAt : null,
          });
        }
        return;
      }
      if (chatListErrorRef.current !== null) {
        chatListErrorRef.current = null;
        setChatListError(null);
      }
      setTotalUnreadChat(payload.totalUnread);

      if (payload.kind === 'conversation_created' || payload.kind === 'conversation_updated') {
        if (payload.conversation && payload.conversation.id) {
          const incomingConv = payload.conversation;
          setChatConversations((prev) => mergeConversationList(prev, incomingConv));
          const seededPresence = collectPresenceEntriesFromConversations([incomingConv]);
          if (Object.keys(seededPresence).length > 0) {
            setPresenceByUserId((prev) => ({ ...prev, ...seededPresence }));
          }
          syncConversationNicknamesToMessages(incomingConv);

          const cached = chatMessagesRef.current[incomingConv.id];
          const isActiveThread = activeChatConversationIdRef.current === incomingConv.id;
          const incomingTs = incomingConv.lastMessageAt
            ? Date.parse(incomingConv.lastMessageAt) || 0
            : 0;
          const latestCachedTs =
            cached && cached.length > 0
              ? Date.parse(cached[cached.length - 1]?.createdAt || '') || 0
              : 0;
          const needsActiveRecovery = isActiveThread && cached === undefined;
          const hasNewerMessage =
            Boolean(incomingConv.lastMessageAt) &&
            (cached !== undefined || isActiveThread) &&
            incomingTs > latestCachedTs;

          if (needsActiveRecovery || hasNewerMessage) {
            resyncThreadMessages(incomingConv.id);
          }
        } else {
          const activeConvId = activeChatConversationIdRef.current;
          if (activeConvId && needsThreadLoad(activeConvId)) {
            resyncThreadMessages(activeConvId);
          }
        }
      } else if (payload.kind === 'message_created') {
        const incomingConv =
          payload.conversation && payload.conversation.id ? payload.conversation : null;
        const incomingMsg =
          payload.message && payload.message.id && payload.message.conversationId
            ? payload.message
            : null;
        if (incomingConv) {
          setChatConversations((prev) => mergeConversationList(prev, incomingConv));
        }
        if (incomingMsg) {
          setChatMessagesByConversation((prev) => ({
            ...prev,
            [incomingMsg.conversationId]: reconcileIncomingMessage(
              prev[incomingMsg.conversationId] ?? [],
              incomingMsg,
              userIdRef.current,
            ),
          }));
        }
      } else if (payload.kind === 'conversation_read') {
        const targetId = payload.conversationId;
        if (
          targetId &&
          (!payload.readerUserId || payload.readerUserId === userIdRef.current)
        ) {
          setChatConversations((prev) =>
            prev.map((item) => (item.id === targetId ? { ...item, unreadCount: 0 } : item)),
          );
        }
      } else if (
        payload.kind === 'call_started' ||
        payload.kind === 'call_updated' ||
        payload.kind === 'call_ended'
      ) {
        for (const listener of Array.from(callEventListenersRef.current)) {
          try {
            listener(payload);
          } catch {
            // Isolate call listener errors
          }
        }
      }
    };

    const subscription = subscribeChatStream(
      token,
      handleChatEvent,
      (connected) => {
        if (!cancelled) {
          setChatConnected(connected);
          if (connected) {
            const activeConvId = activeChatConversationIdRef.current;
            if (activeConvId && needsThreadLoad(activeConvId)) {
              resyncThreadMessages(activeConvId);
            }
          }
        }
      },
      (connectedTotalUnread) => {
        if (cancelled) {
          return;
        }
        setTotalUnreadChat(connectedTotalUnread);
        const shouldResyncList = hasConnectedOnce || chatListErrorRef.current !== null;
        if (shouldResyncList) {
          void loadChatConversations(token, { force: true });
        }
        const activeConvId = activeChatConversationIdRef.current;
        if (activeConvId && (hasConnectedOnce || needsThreadLoad(activeConvId))) {
          resyncThreadMessages(activeConvId);
        }
        if (hasConnectedOnce) {
          for (const listener of Array.from(callResyncListenersRef.current)) {
            try {
              listener();
            } catch {
              // Ignore call resync errors
            }
          }
        }
        hasConnectedOnce = true;
      },
      () => {
        if (cancelled) {
          return;
        }
        void loadChatConversations(token, { force: true });
        const activeConvId = activeChatConversationIdRef.current;
        if (activeConvId) {
          resyncThreadMessages(activeConvId);
        }
        for (const listener of Array.from(callResyncListenersRef.current)) {
          try {
            listener();
          } catch {
            // Ignore call resync errors
          }
        }
      },
      { presence: 'active', sessionId: presenceSessionIdRef.current },
    );
    chatStreamSubRef.current = subscription;

    return () => {
      cancelled = true;
      if (chatStreamSubRef.current === subscription) {
        chatStreamSubRef.current = null;
      }
      subscription();
    };
  }, [
    token,
    startupReady,
    activeChatConversationIdRef,
    applyPresenceUpdate,
    callEventListenersRef,
    callResyncListenersRef,
    chatListErrorRef,
    chatListInFlightRef,
    chatListRequestSeqRef,
    chatMessagesRef,
    chatStreamSubRef,
    lastChatListSuccessRef,
    loadChatConversations,
    presenceSessionIdRef,
    setActiveChatConversationIdState,
    setChatConnected,
    setChatConversations,
    setChatListError,
    setChatLoading,
    setChatMessagesByConversation,
    setForwardModalHint,
    setForwardModalPost,
    setPresenceByUserId,
    setTotalUnreadChat,
    syncConversationNicknamesToMessages,
    unconfirmedThreadsRef,
    updateChatMessageReactions,
    userIdRef,
  ]);
}
