import { useEffect, type Dispatch, type SetStateAction } from '@lynx-js/react';

import { getChatMessages } from '../../api/chatActions';
import type { IChatConversation, IChatMessage } from '../../types/models';
import { mergeMessagesWithOptimisticReconciliation } from './chatReconciliation';
import {
  CHAT_SNAPSHOT_SAVE_DEBOUNCE_MS,
  dropDisconnectedHistory,
  readChatSnapshot,
  writeChatSnapshot,
} from './chatSnapshotCache';

const PREFETCH_THREAD_COUNT = 4;
const PREFETCH_MESSAGE_LIMIT = 30;

type Setter<T> = Dispatch<SetStateAction<T>>;

export interface UseChatSnapshotSyncParams {
  token: string | null;
  isBubbleMode: boolean;
  /** Token whose conversation list has been loaded from the network, or null. */
  listLoadedToken: string | null;
  tokenRef: { current: string | null };
  userIdRef: { current: string | null };
  chatConversations: IChatConversation[];
  totalUnreadChat: number;
  chatMessagesByConversation: Record<string, IChatMessage[]>;
  chatConversationsRef: { current: IChatConversation[] };
  chatMessagesRef: { current: Record<string, IChatMessage[]> };
  activeChatConversationIdRef: { current: string | null };
  lastChatListSuccessRef: { current: { token: string; at: number } };
  /** Threads restored from disk that no network response has confirmed yet. */
  unconfirmedThreadsRef: { current: Set<string> };
  setChatConversations: Setter<IChatConversation[]>;
  setTotalUnreadChat: Setter<number>;
  setChatMessagesByConversation: Setter<Record<string, IChatMessage[]>>;
}

/**
 * Makes chat open without waiting for the network: restores the last snapshot from disk,
 * prefetches the most recent threads, and saves changes back.
 * Must run before useAppChatStream, because it resets messages when the token changes.
 */
export function useChatSnapshotSync({
  token,
  isBubbleMode,
  listLoadedToken,
  tokenRef,
  userIdRef,
  chatConversations,
  totalUnreadChat,
  chatMessagesByConversation,
  chatConversationsRef,
  chatMessagesRef,
  activeChatConversationIdRef,
  lastChatListSuccessRef,
  unconfirmedThreadsRef,
  setChatConversations,
  setTotalUnreadChat,
  setChatMessagesByConversation,
}: UseChatSnapshotSyncParams): void {
  useEffect(() => {
    'background only';
    unconfirmedThreadsRef.current = new Set();
    setChatMessagesByConversation({});
    if (!token) {
      return;
    }
    let cancelled = false;
    void readChatSnapshot(token).then((snapshot) => {
      if (cancelled || !snapshot) {
        return;
      }
      for (const convId of Object.keys(snapshot.messages)) {
        if (chatMessagesRef.current[convId] === undefined) {
          unconfirmedThreadsRef.current.add(convId);
        }
      }
      setChatMessagesByConversation((prev) => ({ ...snapshot.messages, ...prev }));
      if (lastChatListSuccessRef.current.token !== token) {
        setChatConversations((prev) => (prev.length > 0 ? prev : snapshot.conversations));
        setTotalUnreadChat((prev) => (prev > 0 ? prev : snapshot.totalUnread));
      }
    });
    return () => {
      'background only';
      cancelled = true;
    };
  }, [
    token,
    chatMessagesRef,
    lastChatListSuccessRef,
    unconfirmedThreadsRef,
    setChatConversations,
    setTotalUnreadChat,
    setChatMessagesByConversation,
  ]);

  useEffect(() => {
    'background only';
    if (!token || isBubbleMode || listLoadedToken !== token) {
      return;
    }
    let cancelled = false;
    void (async () => {
      const recent = chatConversationsRef.current.slice(0, PREFETCH_THREAD_COUNT);
      for (const { id, lastMessageAt } of recent) {
        const cached = chatMessagesRef.current[id];
        const cachedTs = Date.parse(cached?.[cached.length - 1]?.createdAt ?? '') || 0;
        const isCurrent = cached !== undefined && cachedTs >= (Date.parse(lastMessageAt) || 0);
        // The open thread is already loaded by the chat screen.
        if (isCurrent || activeChatConversationIdRef.current === id) {
          continue;
        }
        try {
          const res = await getChatMessages(id, PREFETCH_MESSAGE_LIMIT, token);
          if (cancelled) {
            return;
          }
          // If the user opened this thread meanwhile, its own (larger) page wins.
          if (activeChatConversationIdRef.current === id) {
            continue;
          }
          unconfirmedThreadsRef.current.delete(id);
          setChatMessagesByConversation((prev) => ({
            ...prev,
            [id]: mergeMessagesWithOptimisticReconciliation(
              dropDisconnectedHistory(prev[id] ?? [], res.messages, res.hasMore),
              res.messages,
              userIdRef.current,
            ),
          }));
        } catch {
          // Prefetch is best effort; opening the thread loads it and reports errors.
          return;
        }
        if (cancelled) {
          return;
        }
      }
    })();
    return () => {
      'background only';
      cancelled = true;
    };
  }, [
    token,
    isBubbleMode,
    listLoadedToken,
    chatConversationsRef,
    chatMessagesRef,
    activeChatConversationIdRef,
    unconfirmedThreadsRef,
    userIdRef,
    setChatMessagesByConversation,
  ]);

  useEffect(() => {
    'background only';
    if (!token || isBubbleMode || listLoadedToken !== token) {
      return;
    }
    const timer = setTimeout(() => {
      'background only';
      if (tokenRef.current !== token) {
        return;
      }
      writeChatSnapshot(token, {
        conversations: chatConversations,
        totalUnread: totalUnreadChat,
        messages: chatMessagesByConversation,
      });
    }, CHAT_SNAPSHOT_SAVE_DEBOUNCE_MS);
    return () => {
      'background only';
      clearTimeout(timer);
    };
  }, [
    token,
    isBubbleMode,
    listLoadedToken,
    tokenRef,
    chatConversations,
    totalUnreadChat,
    chatMessagesByConversation,
  ]);
}
