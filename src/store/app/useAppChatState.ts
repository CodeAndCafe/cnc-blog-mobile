import { useCallback, useEffect, useRef, useState } from '@lynx-js/react';

import {
  subscribeChatStream,
  type ChatStreamSubscription,
} from '../../api/callsAndStream';
import {
  createDirectConversation,
  forwardPostToChat,
  getChatConversations,
  getChatMessages,
  getChatUsers,
  markChatConversationRead,
  pickAndUploadGroupAvatar as apiPickAndUploadGroupAvatar,
  removeGroupAvatar as apiRemoveGroupAvatar,
  sendPresenceHeartbeat,
  updateGroupMemberNickname as apiUpdateGroupMemberNickname,
} from '../../api/chatActions';
import { translate } from '../../i18n';
import type {
  AuthScreenName,
  ChatStreamPayload,
  IChatConversation,
  IChatMessage,
  IChatReactionSummary,
  IChatUserPresence,
  IPostItem,
  IUserProfile,
  LanguageCode,
} from '../../types/models';
import {
  collectPresenceEntriesFromConversations,
  createPresenceSessionId,
  patchConversationPresence,
} from './bootHelpers';
import {
  mergeConversationList,
  mergeMessagesWithOptimisticReconciliation,
  reconcileIncomingMessage,
  replaceOptimisticMessageInList,
  sortConversations,
} from './chatReconciliation';
import { useAppPresenceAndResume } from './useAppPresenceAndResume';

export interface UseAppChatStateParams {
  token: string | null;
  userId: string | null;
  tokenRef: { current: string | null };
  userIdRef: { current: string | null };
  userRef: { current: IUserProfile | null };
  localeRef: { current: LanguageCode };
  isBubbleMode: boolean;
  t: (key: string, params?: Record<string, string | number>) => string;
  setNotificationsOpen: (open: boolean) => void;
  navigateAuth: (screen: AuthScreenName) => void;
  openChat: (conversationId?: string) => void;
  setForwardModalPost: (post: IPostItem | null) => void;
  setForwardModalHint: (hint: string | null) => void;
  setExternalSharePost: (post: IPostItem | null) => void;
}

export function useAppChatState({
  token,
  userId,
  tokenRef,
  userIdRef,
  userRef,
  localeRef,
  isBubbleMode,
  t,
  setNotificationsOpen,
  navigateAuth,
  openChat,
  setForwardModalPost,
  setForwardModalHint,
  setExternalSharePost,
}: UseAppChatStateParams) {
  const [chatConversations, setChatConversations] = useState<IChatConversation[]>([]);
  const [totalUnreadChat, setTotalUnreadChat] = useState<number>(0);
  const [chatConnected, setChatConnected] = useState<boolean>(false);
  const [chatLoading, setChatLoading] = useState<boolean>(false);
  const [chatListError, setChatListError] = useState<string | null>(null);
  const [chatMessagesByConversation, setChatMessagesByConversation] = useState<
    Record<string, IChatMessage[]>
  >({});
  const [presenceByUserId, setPresenceByUserId] = useState<Record<string, IChatUserPresence>>({});
  const [chatThreadActiveState, setChatThreadActiveState] = useState<boolean>(false);
  const [activeChatConversationId, setActiveChatConversationIdState] = useState<string | null>(null);

  const callEventListenersRef = useRef<Set<(payload: ChatStreamPayload) => void>>(new Set());
  const callResyncListenersRef = useRef<Set<() => void>>(new Set());
  const chatStreamSubRef = useRef<ChatStreamSubscription | null>(null);
  const lastAppResumedSyncRef = useRef<number>(0);
  const presenceSessionIdRef = useRef<string>(createPresenceSessionId(isBubbleMode));
  const isForegroundRef = useRef<boolean>(
    typeof document === 'undefined' ? true : document.visibilityState !== 'hidden',
  );
  const hasSentActivePresenceRef = useRef<boolean>(false);

  const chatConversationsRef = useRef<IChatConversation[]>(chatConversations);
  chatConversationsRef.current = chatConversations;
  const chatListErrorRef = useRef<string | null>(chatListError);
  chatListErrorRef.current = chatListError;
  const chatMessagesRef = useRef<Record<string, IChatMessage[]>>(chatMessagesByConversation);
  chatMessagesRef.current = chatMessagesByConversation;
  const activeChatConversationIdRef = useRef<string | null>(activeChatConversationId);
  activeChatConversationIdRef.current = activeChatConversationId;
  const chatListInFlightRef = useRef<{
    token: string;
    seq: number;
    promise: Promise<void>;
  } | null>(null);
  const chatListRequestSeqRef = useRef<number>(0);

  const subscribeCallEvents = useCallback(
    (listener: (payload: ChatStreamPayload) => void) => {
      callEventListenersRef.current.add(listener);
      return () => {
        callEventListenersRef.current.delete(listener);
      };
    },
    [],
  );

  const subscribeCallResync = useCallback((listener: () => void) => {
    callResyncListenersRef.current.add(listener);
    return () => {
      callResyncListenersRef.current.delete(listener);
    };
  }, []);

  const setChatThreadActive = useCallback((active: boolean) => {
    setChatThreadActiveState(active);
  }, []);

  const setActiveChatConversationId = useCallback((id: string | null) => {
    const normalized = id && id.trim().length > 0 ? id.trim() : null;
    activeChatConversationIdRef.current = normalized;
    setActiveChatConversationIdState(normalized);
  }, []);

  const resetChatOnLogout = useCallback((previousToken: string | null) => {
    if (previousToken) {
      hasSentActivePresenceRef.current = false;
      void sendPresenceHeartbeat(presenceSessionIdRef.current, false, previousToken, {
        keepalive: true,
        client: 'mobile',
      }).catch(() => {});
    }
    chatListRequestSeqRef.current += 1;
    chatListInFlightRef.current = null;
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
    setChatThreadActiveState(false);
    activeChatConversationIdRef.current = null;
    setActiveChatConversationIdState(null);
  }, [setForwardModalHint, setForwardModalPost]);

  const loadChatConversations = useCallback(
    async (activeToken: string, options?: { force?: boolean }): Promise<void> => {
      if (!activeToken) {
        return;
      }
      if (
        !options?.force &&
        chatListInFlightRef.current &&
        chatListInFlightRef.current.token === activeToken
      ) {
        return chatListInFlightRef.current.promise;
      }

      const seq = ++chatListRequestSeqRef.current;
      chatListErrorRef.current = null;
      setChatListError(null);
      setChatLoading(true);

      const promise = (async () => {
        try {
          const res = await getChatConversations(50, activeToken);
          if (tokenRef.current !== activeToken || chatListRequestSeqRef.current !== seq) {
            return;
          }
          setChatConversations(sortConversations(res.conversations));
          setTotalUnreadChat(res.totalUnread);
          const seededPresence = collectPresenceEntriesFromConversations(res.conversations);
          if (Object.keys(seededPresence).length > 0) {
            setPresenceByUserId((prev) => ({ ...prev, ...seededPresence }));
          }
          chatListErrorRef.current = null;
          setChatListError(null);
        } catch (err: unknown) {
          if (tokenRef.current !== activeToken || chatListRequestSeqRef.current !== seq) {
            return;
          }
          const message =
            err instanceof Error && err.message.trim().length > 0
              ? err.message.trim()
              : translate(localeRef.current, 'chat.loadConversationsError');
          chatListErrorRef.current = message;
          setChatListError(message);
        } finally {
          if (chatListInFlightRef.current?.seq === seq) {
            chatListInFlightRef.current = null;
          }
          if (chatListRequestSeqRef.current === seq) {
            setChatLoading(false);
          }
        }
      })();

      chatListInFlightRef.current = { token: activeToken, seq, promise };
      return promise;
    },
    [localeRef, tokenRef],
  );

  const refreshChatConversations = useCallback(async (): Promise<void> => {
    if (!token) {
      chatListRequestSeqRef.current += 1;
      chatListInFlightRef.current = null;
      chatListErrorRef.current = null;
      setChatListError(null);
      setChatConversations([]);
      setTotalUnreadChat(0);
      return;
    }
    await loadChatConversations(token);
  }, [token, loadChatConversations]);

  const syncConversationNicknamesToMessages = useCallback((conversation: IChatConversation) => {
    if (!conversation.id || conversation.kind !== 'group') {
      return;
    }
    const nicknameByMemberId = new Map<string, string | null>();
    for (const member of conversation.members) {
      if (member.id) {
        const cleanNick = typeof member.nickname === 'string' ? member.nickname.trim() : '';
        nicknameByMemberId.set(member.id, cleanNick.length > 0 ? cleanNick : null);
      }
    }
    if (nicknameByMemberId.size === 0) {
      return;
    }
    setChatMessagesByConversation((prev) => {
      const existing = prev[conversation.id];
      if (!existing || existing.length === 0) {
        return prev;
      }
      let changed = false;
      const next = existing.map((msg) => {
        let nextMsg = msg;
        if (msg.sender?.id && nicknameByMemberId.has(msg.sender.id)) {
          const nextNick = nicknameByMemberId.get(msg.sender.id) ?? null;
          const prevNick =
            typeof msg.sender.nickname === 'string' && msg.sender.nickname.trim().length > 0
              ? msg.sender.nickname.trim()
              : null;
          if (nextNick !== prevNick) {
            changed = true;
            nextMsg = { ...nextMsg, sender: { ...nextMsg.sender, nickname: nextNick } };
          }
        }
        if (msg.replyTo?.sender?.id && nicknameByMemberId.has(msg.replyTo.sender.id)) {
          const nextReplyNick = nicknameByMemberId.get(msg.replyTo.sender.id) ?? null;
          const prevReplyNick =
            typeof msg.replyTo.sender.nickname === 'string' &&
            msg.replyTo.sender.nickname.trim().length > 0
              ? msg.replyTo.sender.nickname.trim()
              : null;
          if (nextReplyNick !== prevReplyNick) {
            changed = true;
            nextMsg = {
              ...nextMsg,
              replyTo: {
                ...msg.replyTo,
                sender: { ...msg.replyTo.sender, nickname: nextReplyNick },
              },
            };
          }
        }
        return nextMsg;
      });
      return changed ? { ...prev, [conversation.id]: next } : prev;
    });
  }, []);

  const applyPresenceUpdate = useCallback((update: IChatUserPresence) => {
    if (!update.userId) {
      return;
    }
    setPresenceByUserId((prev) => {
      const existing = prev[update.userId];
      if (
        existing &&
        existing.isOnline === update.isOnline &&
        existing.lastSeenAt === update.lastSeenAt &&
        existing.onlineClients.join(',') === update.onlineClients.join(',')
      ) {
        return prev;
      }
      return { ...prev, [update.userId]: update };
    });
    setChatConversations((prev) => {
      let anyChanged = false;
      const next = prev.map((conv) => {
        const patched = patchConversationPresence(conv, update);
        if (patched !== conv) {
          anyChanged = true;
        }
        return patched;
      });
      return anyChanged ? next : prev;
    });
  }, []);

  const upsertChatConversation = useCallback(
    (conversation: IChatConversation) => {
      if (!conversation.id) {
        return;
      }
      setChatConversations((prev) => mergeConversationList(prev, conversation));
      const seededPresence = collectPresenceEntriesFromConversations([conversation]);
      if (Object.keys(seededPresence).length > 0) {
        setPresenceByUserId((prev) => ({ ...prev, ...seededPresence }));
      }
      syncConversationNicknamesToMessages(conversation);
    },
    [syncConversationNicknamesToMessages],
  );

  const uploadGroupAvatar = useCallback(
    async (
      conversationId: string,
    ): Promise<{
      cancelled: boolean;
      ok: boolean;
      conversation?: IChatConversation;
      error?: string;
    }> => {
      const activeToken = tokenRef.current;
      if (!activeToken || !conversationId) {
        return { cancelled: false, ok: false, error: 'unauthorized' };
      }
      const res = await apiPickAndUploadGroupAvatar(conversationId, activeToken);
      if (res.ok && res.conversation && res.conversation.id) {
        upsertChatConversation(res.conversation);
      }
      return {
        cancelled: res.cancelled,
        ok: res.ok,
        ...(res.conversation ? { conversation: res.conversation } : {}),
        ...(res.error ? { error: res.error } : {}),
      };
    },
    [tokenRef, upsertChatConversation],
  );

  const removeGroupAvatar = useCallback(
    async (conversationId: string): Promise<IChatConversation> => {
      const activeToken = tokenRef.current;
      if (!activeToken || !conversationId) {
        throw new Error('Unauthorized');
      }
      const res = await apiRemoveGroupAvatar(conversationId, activeToken);
      if (res.conversation.id) {
        upsertChatConversation(res.conversation);
      }
      return res.conversation;
    },
    [tokenRef, upsertChatConversation],
  );

  const updateGroupMemberNickname = useCallback(
    async (
      conversationId: string,
      memberId: string,
      nickname: string | null,
    ): Promise<IChatConversation> => {
      const activeToken = tokenRef.current;
      if (!activeToken || !conversationId || !memberId) {
        throw new Error('Unauthorized');
      }
      const res = await apiUpdateGroupMemberNickname(
        conversationId,
        memberId,
        nickname,
        activeToken,
      );
      if (res.conversation.id) {
        upsertChatConversation(res.conversation);
      }
      return res.conversation;
    },
    [tokenRef, upsertChatConversation],
  );

  const appendChatMessage = useCallback(
    (conversationId: string, message: IChatMessage) => {
      if (!conversationId || !message.id) {
        return;
      }
      setChatMessagesByConversation((prev) => ({
        ...prev,
        [conversationId]: reconcileIncomingMessage(
          prev[conversationId] ?? [],
          message,
          userIdRef.current,
        ),
      }));
    },
    [userIdRef],
  );

  const replaceOptimisticChatMessage = useCallback(
    (conversationId: string, optimisticId: string, message: IChatMessage) => {
      if (!conversationId || !message.id) {
        return;
      }
      setChatMessagesByConversation((prev) => ({
        ...prev,
        [conversationId]: replaceOptimisticMessageInList(
          prev[conversationId] ?? [],
          optimisticId,
          message,
        ),
      }));
    },
    [],
  );

  const removeChatMessage = useCallback((conversationId: string, messageId: string) => {
    if (!conversationId || !messageId) {
      return;
    }
    setChatMessagesByConversation((prev) => {
      const existing = prev[conversationId];
      if (!existing || existing.length === 0) {
        return prev;
      }
      const next = existing.filter((msg) => msg.id !== messageId);
      return next.length === existing.length ? prev : { ...prev, [conversationId]: next };
    });
  }, []);

  const updateChatMessageReactions = useCallback(
    (conversationId: string, messageId: string, reactions: IChatReactionSummary[]) => {
      if (!messageId) {
        return;
      }
      setChatMessagesByConversation((prev) => {
        const patchList = (list: IChatMessage[] | undefined): IChatMessage[] | null => {
          if (!list || list.length === 0) {
            return null;
          }
          let changed = false;
          const next = list.map((msg) => {
            if (msg.id !== messageId) {
              return msg;
            }
            changed = true;
            if (reactions.length === 0) {
              const copy: IChatMessage = { ...msg };
              delete copy.reactions;
              return copy;
            }
            return { ...msg, reactions };
          });
          return changed ? next : null;
        };

        if (conversationId) {
          const patched = patchList(prev[conversationId]);
          return patched ? { ...prev, [conversationId]: patched } : prev;
        }

        let updated: Record<string, IChatMessage[]> | null = null;
        for (const [convKey, list] of Object.entries(prev)) {
          const patched = patchList(list);
          if (patched) {
            updated = { ...(updated ?? prev), [convKey]: patched };
          }
        }
        return updated ?? prev;
      });
    },
    [],
  );

  const setConversationMessages = useCallback(
    (conversationId: string, messages: IChatMessage[]) => {
      if (!conversationId) {
        return;
      }
      setChatMessagesByConversation((prev) => ({
        ...prev,
        [conversationId]: mergeMessagesWithOptimisticReconciliation(
          prev[conversationId] ?? [],
          messages,
          userIdRef.current,
        ),
      }));
    },
    [userIdRef],
  );

  const openForwardPost = useCallback(
    (post: IPostItem, hint: string | null = null) => {
      setNotificationsOpen(false);
      setExternalSharePost(null);
      if (!token) {
        navigateAuth('login');
        return;
      }
      setForwardModalPost(post);
      setForwardModalHint(hint);
    },
    [token, navigateAuth, setExternalSharePost, setForwardModalHint, setForwardModalPost, setNotificationsOpen],
  );

  const closeForwardPost = useCallback(() => {
    setForwardModalPost(null);
    setForwardModalHint(null);
  }, [setForwardModalHint, setForwardModalPost]);

  const openExternalShare = useCallback(
    (post: IPostItem) => {
      setNotificationsOpen(false);
      setForwardModalPost(null);
      setForwardModalHint(null);
      setExternalSharePost(post);
    },
    [setExternalSharePost, setForwardModalHint, setForwardModalPost, setNotificationsOpen],
  );

  const closeExternalShare = useCallback(() => {
    setExternalSharePost(null);
  }, [setExternalSharePost]);

  const markChatRead = useCallback(
    async (conversationId: string): Promise<void> => {
      if (!token || !conversationId) {
        return;
      }
      const existing = chatConversationsRef.current.find((item) => item.id === conversationId);
      const prevUnread = existing?.unreadCount ?? 0;
      if (prevUnread > 0) {
        setChatConversations((prev) =>
          prev.map((item) => (item.id === conversationId ? { ...item, unreadCount: 0 } : item)),
        );
        setTotalUnreadChat((count) => Math.max(0, count - prevUnread));
      }

      try {
        const res = await markChatConversationRead(conversationId, token);
        setTotalUnreadChat(res.totalUnread);
        setChatConversations((prev) =>
          prev.map((item) =>
            item.id === conversationId ? { ...item, unreadCount: res.unreadCount } : item,
          ),
        );
      } catch {
        // Non-fatal on network error
      }
    },
    [token],
  );

  const dmPostAuthor = useCallback(
    async (post: IPostItem): Promise<void> => {
      setNotificationsOpen(false);
      if (!token) {
        navigateAuth('login');
        return;
      }
      const authorUserId = post.authorProfile?.id || post.user_id || '';
      if (!authorUserId) {
        setForwardModalPost(post);
        setForwardModalHint(t('chat.authorUnavailableHint'));
        return;
      }
      if (userId && authorUserId === userId) {
        setForwardModalPost(post);
        setForwardModalHint(t('chat.ownPostHint'));
        return;
      }
      const postRef = post.id || post._id || post.slug;
      if (!postRef) {
        setForwardModalPost(post);
        setForwardModalHint(t('chat.forwardError'));
        return;
      }
      try {
        const res = await forwardPostToChat({ postRef, dmAuthor: true }, token);
        for (const conv of res.conversations) {
          upsertChatConversation(conv);
        }
        for (const msg of res.messages) {
          appendChatMessage(msg.conversationId, msg);
        }
        openChat(res.conversations[0]?.id);
      } catch (err: unknown) {
        const fallbackHint =
          err instanceof Error && err.message ? err.message : t('chat.ownPostHint');
        setForwardModalPost(post);
        setForwardModalHint(fallbackHint);
      }
    },
    [
      token,
      userId,
      navigateAuth,
      t,
      upsertChatConversation,
      appendChatMessage,
      openChat,
      setForwardModalHint,
      setForwardModalPost,
      setNotificationsOpen,
    ],
  );

  const openDirectChatByUsername = useCallback(
    async (username: string): Promise<void> => {
      setNotificationsOpen(false);
      const activeToken = tokenRef.current;
      if (!activeToken) {
        navigateAuth('login');
        return;
      }
      const cleanUsername = typeof username === 'string' ? username.trim().replace(/^@+/, '') : '';
      if (!cleanUsername) {
        openChat();
        return;
      }
      const lowerTarget = cleanUsername.toLowerCase();
      if (userRef.current?.username?.trim().toLowerCase() === lowerTarget) {
        openChat();
        return;
      }
      let matchedUserId: string | undefined;
      try {
        const usersRes = await getChatUsers(cleanUsername, 10, activeToken);
        const exact = usersRes.users.find(
          (candidate) => candidate.username.trim().toLowerCase() === lowerTarget,
        );
        if (exact) {
          if (userIdRef.current && exact.id === userIdRef.current) {
            openChat();
            return;
          }
          matchedUserId = exact.id;
        }
      } catch {
        // Fall through to direct creation by username
      }
      try {
        const directRes = await createDirectConversation(
          matchedUserId ? { recipientUserId: matchedUserId } : { recipientUsername: cleanUsername },
          activeToken,
        );
        if (directRes.conversation.id) {
          upsertChatConversation(directRes.conversation);
          openChat(directRes.conversation.id);
          return;
        }
      } catch {
        const existing = chatConversationsRef.current.find(
          (conv) =>
            conv.kind === 'direct' &&
            conv.peerUser?.username.trim().toLowerCase() === lowerTarget,
        );
        if (existing?.id) {
          openChat(existing.id);
          return;
        }
      }
      openChat();
    },
    [navigateAuth, openChat, setNotificationsOpen, tokenRef, upsertChatConversation, userIdRef, userRef],
  );

  useEffect(() => {
    if (!token) {
      chatListRequestSeqRef.current += 1;
      chatListInFlightRef.current = null;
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

    let cancelled = false;
    let hasConnectedOnce = false;
    const threadResyncInFlight = new Set<string>();
    setChatMessagesByConversation({});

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
          setChatMessagesByConversation((prev) => ({
            ...prev,
            [convId]: mergeMessagesWithOptimisticReconciliation(
              prev[convId] ?? [],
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
          if (activeConvId && chatMessagesRef.current[activeConvId] === undefined) {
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
            if (activeConvId && chatMessagesRef.current[activeConvId] === undefined) {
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
        if (activeConvId && (hasConnectedOnce || chatMessagesRef.current[activeConvId] === undefined)) {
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
    loadChatConversations,
    updateChatMessageReactions,
    syncConversationNicknamesToMessages,
    applyPresenceUpdate,
    setForwardModalHint,
    setForwardModalPost,
    userIdRef,
  ]);

  useAppPresenceAndResume({
    token,
    tokenRef,
    presenceSessionIdRef,
    isForegroundRef,
    hasSentActivePresenceRef,
    chatStreamSubRef,
    lastAppResumedSyncRef,
    chatListErrorRef,
    callResyncListenersRef,
    loadChatConversations,
  });

  return {
    chatConversations,
    totalUnreadChat,
    chatConnected,
    chatLoading,
    chatListError,
    chatMessagesByConversation,
    presenceByUserId,
    chatThreadActiveState,
    setChatThreadActiveState,
    setChatThreadActive,
    activeChatConversationId,
    activeChatConversationIdRef,
    setActiveChatConversationIdState,
    setActiveChatConversationId,
    subscribeCallEvents,
    subscribeCallResync,
    refreshChatConversations,
    upsertChatConversation,
    uploadGroupAvatar,
    removeGroupAvatar,
    updateGroupMemberNickname,
    appendChatMessage,
    replaceOptimisticChatMessage,
    removeChatMessage,
    updateChatMessageReactions,
    setConversationMessages,
    openForwardPost,
    closeForwardPost,
    openExternalShare,
    closeExternalShare,
    markChatRead,
    dmPostAuthor,
    openDirectChatByUsername,
    resetChatOnLogout,
  };
}
