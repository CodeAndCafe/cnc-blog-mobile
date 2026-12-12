import { useCallback, useEffect, useMemo, useRef, useState } from '@lynx-js/react';

import {
  ApiError,
  addGroupMembers,
  createGroupChat,
  getChatMessages,
  getChatUsers,
  getLynxRuntime,
  openDirectChat,
  resolveMediaUrl,
  sendChatMessage,
} from '../api/client';
import { CategoryTag } from '../components/CategoryTag';
import { LynxInput } from '../components/LynxInput';
import { NavIcon } from '../components/NavIcons';
import { useApp } from '../store/AppContext';
import type {
  IChatConversation,
  IChatMessage,
  IChatParticipant,
  IChatUserDirectory,
  ISharedPostPreview,
} from '../types/models';
import { formatRelativeTime, getAuthorInitials, type TranslateFn } from '../utils/time';
import './ChatScreen.scss';

export interface ChatScreenProps {
  initialConversationId?: string;
}

type ConversationFilter = 'all' | 'groups' | 'unread';

export const MAX_GROUP_MEMBERS = 50;
const USER_PICKER_DEBOUNCE_MS = 200;
const SHEET_SWIPE_DISMISS_THRESHOLD_PX = 72;
const MEMBER_FEEDBACK_DURATION_MS = 4000;
const MESSAGE_BURST_WINDOW_MS = 5 * 60 * 1000;
const PUBLIC_WEB_ORIGIN = 'https://codeandcafe.com';

function parseMessageTimestampMs(iso: string | undefined): number | null {
  if (!iso) {
    return null;
  }
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function areMessagesInSameBurst(
  a: IChatMessage | undefined,
  b: IChatMessage | undefined,
): boolean {
  if (!a || !b) {
    return false;
  }
  if (!a.sender.id || a.sender.id !== b.sender.id) {
    return false;
  }
  if (a.sharedPost || b.sharedPost) {
    return false;
  }
  const tA = parseMessageTimestampMs(a.createdAt);
  const tB = parseMessageTimestampMs(b.createdAt);
  if (tA === null || tB === null) {
    return false;
  }
  return Math.abs(tA - tB) <= MESSAGE_BURST_WINDOW_MS;
}

interface SelectorQueryRuntimeLike {
  createSelectorQuery?: () => {
    select: (selector: string) => {
      invoke: (args: { method: string; params: Record<string, unknown> }) => {
        exec: () => void;
      };
    };
  };
}

interface TouchPointLike {
  clientY?: number;
  pageY?: number;
  y?: number;
}

interface SheetTouchEventLike {
  touches?: TouchPointLike[];
  changedTouches?: TouchPointLike[];
  detail?: { y?: number };
}

function extractTouchY(event: SheetTouchEventLike): number | null {
  const firstTouch = event.touches?.[0] ?? event.changedTouches?.[0];
  const candidate = firstTouch?.clientY ?? firstTouch?.pageY ?? firstTouch?.y ?? event.detail?.y;
  return typeof candidate === 'number' && Number.isFinite(candidate) ? candidate : null;
}

function useSheetSwipeDismiss(onDismiss: () => void) {
  const startYRef = useRef<number | null>(null);
  const lastYRef = useRef<number | null>(null);

  const onTouchStart = useCallback((event: SheetTouchEventLike) => {
    const y = extractTouchY(event);
    startYRef.current = y;
    lastYRef.current = y;
  }, []);

  const onTouchMove = useCallback((event: SheetTouchEventLike) => {
    const y = extractTouchY(event);
    if (y !== null) {
      lastYRef.current = y;
    }
  }, []);

  const onTouchEnd = useCallback(
    (event: SheetTouchEventLike) => {
      const endY = extractTouchY(event) ?? lastYRef.current;
      const startY = startYRef.current;
      startYRef.current = null;
      lastYRef.current = null;
      if (startY !== null && endY !== null && endY - startY > SHEET_SWIPE_DISMISS_THRESHOLD_PX) {
        onDismiss();
      }
    },
    [onDismiss],
  );

  return { onTouchStart, onTouchMove, onTouchEnd };
}

function resolveConversationDisplay(
  conv: IChatConversation,
  t: TranslateFn,
): {
  title: string;
  avatarUrl: string;
  initials: string;
  subtitle: string;
} {
  if (conv.kind === 'group') {
    const title = conv.title || t('chat.groupChatDefault');
    return {
      title,
      avatarUrl: '',
      initials: getAuthorInitials(title, 'GR'),
      subtitle: '',
    };
  }
  const peer = conv.peerUser;
  const title = conv.title || peer?.fullName || peer?.username || t('chat.directChatDefault');
  return {
    title,
    avatarUrl: peer?.avatarUrl || '',
    initials: getAuthorInitials(peer?.fullName || title, peer?.username || 'U'),
    subtitle: peer?.username ? `@${peer.username}` : '',
  };
}

function scrollMessagesToBottomImmediate(): void {
  try {
    const lynxRuntime = getLynxRuntime() as SelectorQueryRuntimeLike | undefined;
    if (typeof lynxRuntime?.createSelectorQuery === 'function') {
      lynxRuntime
        .createSelectorQuery()
        .select('#chat-messages-scroll')
        .invoke({
          method: 'scrollTo',
          params: { offset: 999999, smooth: true },
        })
        .exec();
    }
  } catch {
    // Ignore when SelectorQuery is unavailable
  }
  try {
    if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
      const el = document.getElementById('chat-messages-scroll') as
        | (HTMLElement & { scrollTop: number; scrollHeight: number })
        | null;
      if (el && typeof el.scrollHeight === 'number') {
        el.scrollTop = el.scrollHeight;
      }
    }
  } catch {
    // Ignore when DOM scrollTop is unavailable
  }
}

export function ChatScreen({ initialConversationId }: ChatScreenProps) {
  const {
    t,
    theme,
    auth,
    navigateAuth,
    openPost,
    openExternalUrl,
    registerBackHandler,
    setChatThreadActive,
    chatConversations,
    chatConnected,
    chatLoading,
    chatMessagesByConversation,
    refreshChatConversations,
    upsertChatConversation,
    appendChatMessage,
    setConversationMessages,
    markChatRead,
  } = useApp();

  const primaryIconColor = 'var(--color-01)';
  const mutedIconColor = 'var(--ink-muted)';
  const selectedPillIconColor = theme === 'dark' ? '#111318' : '#ffffff';

  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(
    initialConversationId ?? null,
  );
  const [filter, setFilter] = useState<ConversationFilter>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchUsers, setSearchUsers] = useState<IChatUserDirectory[]>([]);
  const [searchingUsers, setSearchingUsers] = useState<boolean>(false);
  const [listError, setListError] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  // Floating New Group sheet state
  const [newGroupOpen, setNewGroupOpen] = useState<boolean>(false);
  const [newGroupMemberSearch, setNewGroupMemberSearch] = useState<string>('');
  const [directoryUsers, setDirectoryUsers] = useState<IChatUserDirectory[]>([]);
  const [directoryLoading, setDirectoryLoading] = useState<boolean>(false);
  const [newGroupTitle, setNewGroupTitle] = useState<string>('');
  const [newGroupSelectedUsers, setNewGroupSelectedUsers] = useState<IChatUserDirectory[]>([]);
  const [newGroupSubmitting, setNewGroupSubmitting] = useState<boolean>(false);
  const [newGroupError, setNewGroupError] = useState<string | null>(null);

  // Active thread state
  const [messagesLoading, setMessagesLoading] = useState<boolean>(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [messagesReloadTick, setMessagesReloadTick] = useState<number>(0);
  const [messageDraft, setMessageDraft] = useState<string>('');
  const [sendingMessage, setSendingMessage] = useState<boolean>(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // Unified Floating Chat Info & Members sheet + embedded Add Members picker
  const [chatInfoOpen, setChatInfoOpen] = useState<boolean>(false);
  const [addMembersOpen, setAddMembersOpen] = useState<boolean>(false);
  const [addMemberSearch, setAddMemberSearch] = useState<string>('');
  const [selectedAddUsers, setSelectedAddUsers] = useState<IChatUserDirectory[]>([]);
  const [addingMembers, setAddingMembers] = useState<boolean>(false);
  const [addMembersError, setAddMembersError] = useState<string | null>(null);
  const [memberFeedback, setMemberFeedback] = useState<string | null>(null);

  const lastMarkedReadKeyRef = useRef<string>('');
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scrollMessagesToBottom = useCallback(() => {
    if (scrollTimerRef.current !== null) {
      clearTimeout(scrollTimerRef.current);
    }
    scrollTimerRef.current = setTimeout(() => {
      scrollTimerRef.current = null;
      scrollMessagesToBottomImmediate();
    }, 60);
  }, []);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current !== null) {
        clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }
      if (feedbackTimerRef.current !== null) {
        clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }
    };
  }, []);

  const showMemberFeedback = useCallback((message: string) => {
    if (feedbackTimerRef.current !== null) {
      clearTimeout(feedbackTimerRef.current);
    }
    setMemberFeedback(message);
    feedbackTimerRef.current = setTimeout(() => {
      setMemberFeedback(null);
      feedbackTimerRef.current = null;
    }, MEMBER_FEEDBACK_DURATION_MS);
  }, []);

  const closeNewGroupSheet = useCallback(() => {
    setNewGroupOpen(false);
    setNewGroupMemberSearch('');
    setNewGroupError(null);
  }, []);

  const handleOpenChatInfo = useCallback(() => {
    setChatInfoOpen(true);
  }, []);

  const closeChatInfoSheet = useCallback(() => {
    setChatInfoOpen(false);
    setAddMembersOpen(false);
    setAddMemberSearch('');
    setSelectedAddUsers([]);
    setAddMembersError(null);
  }, []);

  const newGroupSwipe = useSheetSwipeDismiss(closeNewGroupSheet);
  const chatInfoSwipe = useSheetSwipeDismiss(closeChatInfoSheet);

  const lastInitialConvIdRef = useRef<string | undefined>(initialConversationId);
  useEffect(() => {
    if (initialConversationId !== lastInitialConvIdRef.current) {
      lastInitialConvIdRef.current = initialConversationId;
      if (initialConversationId) {
        setSelectedConversationId(initialConversationId);
      }
    }
  }, [initialConversationId]);

  const isThreadOpen = auth.isLoggedIn && Boolean(selectedConversationId);
  useEffect(() => {
    setChatThreadActive(isThreadOpen);
    return () => {
      setChatThreadActive(false);
    };
  }, [isThreadOpen, setChatThreadActive]);

  // Android back handler for ALL sheets (newGroupOpen, chatInfoOpen, addMembersOpen) and thread exit
  useEffect(() => {
    if (!auth.isLoggedIn || (!selectedConversationId && !newGroupOpen)) {
      return;
    }
    return registerBackHandler('chat-overlays-and-thread', 20, () => {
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
      if (chatInfoOpen) {
        closeChatInfoSheet();
        return true;
      }
      if (selectedConversationId) {
        setSelectedConversationId(null);
        return true;
      }
      return false;
    });
  }, [
    auth.isLoggedIn,
    selectedConversationId,
    newGroupOpen,
    chatInfoOpen,
    addMembersOpen,
    closeNewGroupSheet,
    closeChatInfoSheet,
    registerBackHandler,
  ]);

  const wasLoggedInRef = useRef<boolean>(auth.isLoggedIn);
  useEffect(() => {
    if (auth.isLoggedIn) {
      void refreshChatConversations();
    } else if (wasLoggedInRef.current) {
      setSelectedConversationId(null);
      setNewGroupOpen(false);
      setNewGroupSelectedUsers([]);
      setChatInfoOpen(false);
      setAddMembersOpen(false);
      setSelectedAddUsers([]);
      setMemberFeedback(null);
      setListError(null);
    }
    wasLoggedInRef.current = auth.isLoggedIn;
  }, [auth.isLoggedIn, refreshChatConversations]);

  // Keep newest messages visible when Android IME resizes visualViewport
  useEffect(() => {
    if (!selectedConversationId) {
      return;
    }
    try {
      const vv =
        typeof window !== 'undefined'
          ? (
              window as unknown as {
                visualViewport?: {
                  addEventListener?: (event: string, listener: () => void) => void;
                  removeEventListener?: (event: string, listener: () => void) => void;
                };
              }
            ).visualViewport
          : undefined;
      if (!vv || typeof vv.addEventListener !== 'function') {
        return;
      }
      const handleResize = () => {
        scrollMessagesToBottom();
      };
      vv.addEventListener('resize', handleResize);
      return () => {
        vv.removeEventListener?.('resize', handleResize);
      };
    } catch {
      return;
    }
  }, [selectedConversationId, scrollMessagesToBottom]);

  // Debounced user directory search when creating a group or adding group members
  const activePickerQuery = addMembersOpen ? addMemberSearch : newGroupMemberSearch;
  useEffect(() => {
    if (!auth.token || (!newGroupOpen && !addMembersOpen)) {
      return;
    }
    let cancelled = false;
    setDirectoryLoading(true);
    const trimmed = activePickerQuery.trim();
    const delay = trimmed ? USER_PICKER_DEBOUNCE_MS : 0;

    const timer: ReturnType<typeof setTimeout> = setTimeout(() => {
      getChatUsers(trimmed, 30, auth.token ?? undefined)
        .then((res) => {
          if (!cancelled) {
            setDirectoryUsers(res.users);
          }
        })
        .catch(() => {
          // Keep existing directory snapshot on transient search error
        })
        .finally(() => {
          if (!cancelled) {
            setDirectoryLoading(false);
          }
        });
    }, delay);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [auth.token, newGroupOpen, addMembersOpen, activePickerQuery]);

  // Debounced user search for starting new DMs from list view
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!auth.token || !trimmed) {
      setSearchUsers([]);
      setSearchingUsers(false);
      return;
    }
    let cancelled = false;
    setSearchingUsers(true);

    const timer: ReturnType<typeof setTimeout> = setTimeout(() => {
      getChatUsers(trimmed, 20, auth.token ?? undefined)
        .then((res) => {
          if (!cancelled) {
            setSearchUsers(res.users);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setSearchUsers([]);
          }
        })
        .finally(() => {
          if (!cancelled) {
            setSearchingUsers(false);
          }
        });
    }, USER_PICKER_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [auth.token, searchQuery]);

  // Reset thread UI overlays when switching conversations
  useEffect(() => {
    setSendError(null);
    setMessagesError(null);
    setChatInfoOpen(false);
    setAddMembersOpen(false);
    setSelectedAddUsers([]);
    setAddMemberSearch('');
    setAddMembersError(null);
    setMemberFeedback(null);
    if (feedbackTimerRef.current !== null) {
      clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
    lastMarkedReadKeyRef.current = '';
  }, [selectedConversationId]);

  // Load thread messages when selecting a conversation or tapping Refresh
  useEffect(() => {
    if (!auth.token || !selectedConversationId) {
      return;
    }
    let cancelled = false;
    setMessagesLoading(true);
    setMessagesError(null);

    getChatMessages(selectedConversationId, 50, auth.token)
      .then((res) => {
        if (cancelled) {
          return;
        }
        if (res.conversation.id) {
          upsertChatConversation(res.conversation);
        }
        setConversationMessages(selectedConversationId, res.messages);
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return;
        }
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          setListError(t('chat.accessDeniedNotice'));
          setSelectedConversationId(null);
          setChatInfoOpen(false);
          setAddMembersOpen(false);
          return;
        }
        setMessagesError(
          err instanceof Error && err.message ? err.message : t('chat.loadMessagesError'),
        );
      })
      .finally(() => {
        if (!cancelled) {
          setMessagesLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    auth.token,
    selectedConversationId,
    messagesReloadTick,
    upsertChatConversation,
    setConversationMessages,
    t,
  ]);

  const activeConversation = useMemo(() => {
    if (!selectedConversationId) {
      return null;
    }
    return chatConversations.find((c) => c.id === selectedConversationId) ?? null;
  }, [chatConversations, selectedConversationId]);

  const activeMessages = useMemo(() => {
    if (!selectedConversationId) {
      return [];
    }
    return chatMessagesByConversation[selectedConversationId] ?? [];
  }, [chatMessagesByConversation, selectedConversationId]);

  const existingMemberIds = useMemo(() => {
    const ids = new Set<string>();
    if (auth.userId) {
      ids.add(auth.userId);
    }
    for (const member of activeConversation?.members ?? []) {
      if (member.id) {
        ids.add(member.id);
      }
    }
    return ids;
  }, [activeConversation?.members, auth.userId]);

  const effectiveGroupMemberCount = useMemo(() => {
    if (!activeConversation) {
      return 0;
    }
    return Math.max(activeConversation.members.length, activeConversation.memberCount || 0);
  }, [activeConversation]);

  const remainingGroupSlots = useMemo(
    () => Math.max(0, MAX_GROUP_MEMBERS - effectiveGroupMemberCount),
    [effectiveGroupMemberCount],
  );

  // Prune users who were concurrently added to the group via SSE
  useEffect(() => {
    if (!activeConversation || activeConversation.kind !== 'group') {
      return;
    }
    setSelectedAddUsers((prev) => {
      const pruned = prev.filter((u) => !existingMemberIds.has(u.id));
      return pruned.length === prev.length ? prev : pruned;
    });
  }, [activeConversation, existingMemberIds]);

  const sharedPostsInThread = useMemo<ISharedPostPreview[]>(() => {
    const seen = new Set<string>();
    const posts: ISharedPostPreview[] = [];
    for (let i = activeMessages.length - 1; i >= 0; i -= 1) {
      const sp = activeMessages[i]?.sharedPost;
      if (!sp) {
        continue;
      }
      const key = sp.id || sp.slug;
      if (!key || seen.has(key)) {
        continue;
      }
      seen.add(key);
      posts.push(sp);
    }
    return posts;
  }, [activeMessages]);

  // Auto-scroll thread to newest message on open, send, or incoming stream message
  useEffect(() => {
    if (!selectedConversationId || activeMessages.length === 0) {
      return;
    }
    scrollMessagesToBottom();
  }, [selectedConversationId, activeMessages.length, scrollMessagesToBottom]);

  // Single deduplicated markChatRead trigger for the active thread
  useEffect(() => {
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

  const filteredConversations = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return chatConversations.filter((conv) => {
      if (filter === 'groups' && conv.kind !== 'group') {
        return false;
      }
      if (filter === 'unread' && conv.unreadCount <= 0) {
        return false;
      }
      if (!query) {
        return true;
      }
      const haystack = [
        conv.title,
        conv.peerUser?.fullName ?? '',
        conv.peerUser?.username ?? '',
        ...conv.members.map((m) => `${m.fullName} ${m.username}`),
        conv.lastMessagePreview,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [chatConversations, filter, searchQuery]);

  const groupCount = useMemo(
    () => chatConversations.filter((c) => c.kind === 'group').length,
    [chatConversations],
  );

  const unreadConvCount = useMemo(
    () => chatConversations.filter((c) => c.unreadCount > 0).length,
    [chatConversations],
  );

  const addableGroupUsers = useMemo(() => {
    if (!activeConversation || activeConversation.kind !== 'group') {
      return [];
    }
    return directoryUsers.filter((u) => !existingMemberIds.has(u.id));
  }, [activeConversation, directoryUsers, existingMemberIds]);

  const newGroupCandidates = useMemo(() => {
    if (!auth.userId) {
      return directoryUsers;
    }
    return directoryUsers.filter((u) => u.id !== auth.userId);
  }, [directoryUsers, auth.userId]);

  const selectedAddIdSet = useMemo(
    () => new Set(selectedAddUsers.map((u) => u.id)),
    [selectedAddUsers],
  );

  const newGroupSelectedIdSet = useMemo(
    () => new Set(newGroupSelectedUsers.map((u) => u.id)),
    [newGroupSelectedUsers],
  );

  const handleImageError = useCallback((key: string) => {
    setFailedImages((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  }, []);

  const handleToggleNewGroupMember = useCallback(
    (user: IChatUserDirectory) => {
      setNewGroupError(null);
      setNewGroupSelectedUsers((prev) => {
        if (prev.some((item) => item.id === user.id)) {
          return prev.filter((item) => item.id !== user.id);
        }
        if (prev.length + 1 >= MAX_GROUP_MEMBERS) {
          setNewGroupError(t('chat.maxMembersReached', { max: MAX_GROUP_MEMBERS }));
          return prev;
        }
        return [...prev, user];
      });
    },
    [t],
  );

  const handleRemoveNewGroupMember = useCallback((userId: string) => {
    setNewGroupError(null);
    setNewGroupSelectedUsers((prev) => prev.filter((item) => item.id !== userId));
  }, []);

  const handleCreateGroup = useCallback(async () => {
    if (!auth.token || newGroupSubmitting) {
      return;
    }
    const trimmedTitle = newGroupTitle.trim();
    if (!trimmedTitle) {
      setNewGroupError(t('chat.validationGroupTitle'));
      return;
    }
    if (newGroupSelectedUsers.length === 0) {
      setNewGroupError(t('chat.validationGroupMembers'));
      return;
    }
    if (newGroupSelectedUsers.length + 1 > MAX_GROUP_MEMBERS) {
      setNewGroupError(t('chat.maxMembersReached', { max: MAX_GROUP_MEMBERS }));
      return;
    }

    const memberIds = newGroupSelectedUsers.map((u) => u.id);
    setNewGroupSubmitting(true);
    setNewGroupError(null);
    try {
      const res = await createGroupChat(trimmedTitle, memberIds, auth.token);
      if (res.conversation.id) {
        upsertChatConversation(res.conversation);
        setNewGroupTitle('');
        setNewGroupSelectedUsers([]);
        setNewGroupMemberSearch('');
        setNewGroupOpen(false);
        setSelectedConversationId(res.conversation.id);
      }
    } catch (err: unknown) {
      setNewGroupError(err instanceof Error && err.message ? err.message : t('common.error'));
    } finally {
      setNewGroupSubmitting(false);
    }
  }, [
    auth.token,
    newGroupSubmitting,
    newGroupTitle,
    newGroupSelectedUsers,
    t,
    upsertChatConversation,
  ]);

  const handleStartDirectChat = useCallback(
    async (user: IChatUserDirectory | IChatParticipant) => {
      if (!auth.token || !user.id) {
        return;
      }
      setListError(null);
      try {
        const res = await openDirectChat({ recipientUserId: user.id }, auth.token);
        if (res.conversation.id) {
          upsertChatConversation(res.conversation);
          setSearchQuery('');
          setSearchUsers([]);
          setChatInfoOpen(false);
          setAddMembersOpen(false);
          setSelectedConversationId(res.conversation.id);
        }
      } catch (err: unknown) {
        setListError(
          err instanceof Error && err.message ? err.message : t('chat.startDirectError'),
        );
      }
    },
    [auth.token, upsertChatConversation, t],
  );

  const handleOpenMemberCv = useCallback(
    (username: string) => {
      const clean = username.trim();
      if (!clean) {
        return;
      }
      openExternalUrl(`${PUBLIC_WEB_ORIGIN}/${encodeURIComponent(clean)}`);
    },
    [openExternalUrl],
  );

  const handleToggleAddMember = useCallback(
    (user: IChatUserDirectory) => {
      setAddMembersError(null);
      setSelectedAddUsers((prev) => {
        if (prev.some((item) => item.id === user.id)) {
          return prev.filter((item) => item.id !== user.id);
        }
        if (prev.length >= remainingGroupSlots) {
          setAddMembersError(t('chat.maxMembersReached', { max: MAX_GROUP_MEMBERS }));
          return prev;
        }
        return [...prev, user];
      });
    },
    [remainingGroupSlots, t],
  );

  const handleRemoveSelectedAddMember = useCallback((userId: string) => {
    setAddMembersError(null);
    setSelectedAddUsers((prev) => prev.filter((item) => item.id !== userId));
  }, []);

  const handleSubmitAddMembers = useCallback(async () => {
    if (!auth.token || !selectedConversationId || selectedAddUsers.length === 0 || addingMembers) {
      return;
    }
    if (selectedAddUsers.length > remainingGroupSlots) {
      setAddMembersError(t('chat.maxMembersReached', { max: MAX_GROUP_MEMBERS }));
      return;
    }

    const memberIds = selectedAddUsers.map((u) => u.id);
    setAddingMembers(true);
    setAddMembersError(null);
    try {
      const res = await addGroupMembers(selectedConversationId, memberIds, auth.token);
      if (res.conversation.id) {
        upsertChatConversation(res.conversation);
      }
      setSelectedAddUsers([]);
      setAddMemberSearch('');
      setAddMembersOpen(false);
      showMemberFeedback(t('chat.addedMembersSuccess', { count: memberIds.length }));
    } catch (err: unknown) {
      setAddMembersError(
        err instanceof Error && err.message ? err.message : t('chat.addMembersError'),
      );
    } finally {
      setAddingMembers(false);
    }
  }, [
    auth.token,
    selectedConversationId,
    selectedAddUsers,
    addingMembers,
    remainingGroupSlots,
    upsertChatConversation,
    showMemberFeedback,
    t,
  ]);

  const handleRefreshMessages = useCallback(() => {
    if (messagesLoading) {
      return;
    }
    setMessagesReloadTick((prev) => prev + 1);
  }, [messagesLoading]);

  const handleRefreshConversations = useCallback(() => {
    if (chatLoading) {
      return;
    }
    setListError(null);
    void refreshChatConversations();
  }, [chatLoading, refreshChatConversations]);

  const handleSendMessage = useCallback(async () => {
    if (!auth.token || !selectedConversationId || sendingMessage) {
      return;
    }
    const trimmed = messageDraft.trim();
    if (!trimmed) {
      return;
    }

    setSendingMessage(true);
    setSendError(null);
    try {
      const res = await sendChatMessage(
        selectedConversationId,
        { content: trimmed },
        auth.token,
      );
      if (res.message.id) {
        appendChatMessage(selectedConversationId, res.message);
      }
      if (res.conversation.id) {
        upsertChatConversation(res.conversation);
      }
      setMessageDraft('');
      scrollMessagesToBottom();
    } catch (err: unknown) {
      setSendError(err instanceof Error && err.message ? err.message : t('chat.sendError'));
    } finally {
      setSendingMessage(false);
    }
  }, [
    auth.token,
    selectedConversationId,
    sendingMessage,
    messageDraft,
    appendChatMessage,
    upsertChatConversation,
    scrollMessagesToBottom,
    t,
  ]);

  const handleOpenSharedPost = useCallback(
    (sharedPost: ISharedPostPreview) => {
      const target = sharedPost.slug || sharedPost.id;
      if (target) {
        setChatInfoOpen(false);
        openPost(target);
      }
    },
    [openPost],
  );

  // Auth gate when logged out
  if (!auth.isLoggedIn) {
    return (
      <scroll-view className="screen-scroll" scroll-orientation="vertical">
        <view className="screen-container chat-auth-gate">
          <view className="card-surface chat-auth-card">
            <text className="section-heading">{t('chat.title')}</text>
            <text className="muted-text">{t('chat.loginRequired')}</text>
            <view
              className="btn-primary chat-auth-btn"
              accessibility-element
              accessibility-label={t('chat.signInAction')}
              bindtap={() => navigateAuth('login')}
            >
              <text className="btn-primary-text">{t('chat.signInAction')}</text>
            </view>
          </view>
        </view>
      </scroll-view>
    );
  }

  // Active Thread View
  if (selectedConversationId) {
    const convDisplay = activeConversation
      ? resolveConversationDisplay(activeConversation, t)
      : { title: t('chat.title'), avatarUrl: '', initials: 'CH', subtitle: '' };
    const isGroup = activeConversation?.kind === 'group';
    const peerUser = activeConversation?.peerUser ?? null;
    const membersList = activeConversation?.members ?? [];
    const headerSubtitle = isGroup
      ? t('chat.membersCount', { count: effectiveGroupMemberCount })
      : convDisplay.subtitle;
    const resolvedHeaderAvatar = resolveMediaUrl(convDisplay.avatarUrl);
    const headerAvatarKey = `thread-header-${selectedConversationId}`;
    const hasDraft = messageDraft.trim().length > 0;
    const isSendActive = hasDraft && !sendingMessage;
    const messagesListClass = [
      'chat-messages-list',
      !chatConnected ? 'chat-messages-list--offline' : '',
      messagesError ? 'chat-messages-list--has-error' : '',
      sendError ? 'chat-messages-list--has-send-error' : '',
    ]
      .filter(Boolean)
      .join(' ');

    return (
      <view className="chat-thread-shell">
        <view className="chat-thread-header">
          <view className="chat-scroll-fade-top" />
          <view className="chat-thread-header-row">
            <view
              className="chat-header-orb chat-back-btn chat-thread-back"
              accessibility-element={true}
              accessibility-label={t('chat.backToList')}
              accessibility-traits="button"
              bindtap={() => {
                setSelectedConversationId(null);
                closeChatInfoSheet();
              }}
            >
              <NavIcon name="back" size={20} color={primaryIconColor} />
            </view>

            <view
              className="chat-header-pill chat-thread-identity"
              accessibility-element={true}
              accessibility-label={convDisplay.title}
              accessibility-traits="button"
              bindtap={handleOpenChatInfo}
            >
              {resolvedHeaderAvatar && !failedImages[headerAvatarKey] ? (
                <image
                  className="chat-avatar chat-avatar--header"
                  src={resolvedHeaderAvatar}
                  mode="aspectFill"
                  binderror={() => handleImageError(headerAvatarKey)}
                />
              ) : (
                <view
                  className={
                    isGroup
                      ? 'chat-avatar chat-avatar--header chat-avatar--group'
                      : 'chat-avatar chat-avatar--header chat-avatar--fallback'
                  }
                >
                  <text className="chat-avatar-text chat-avatar-text--header">
                    {convDisplay.initials}
                  </text>
                </view>
              )}

              <view className="chat-thread-title-wrap">
                <text className="chat-thread-title" text-maxline="1">
                  {convDisplay.title}
                </text>
                {!!headerSubtitle && (
                  <text className="chat-thread-subtitle" text-maxline="1">
                    {headerSubtitle}
                  </text>
                )}
              </view>
            </view>

            <view
              className={
                chatInfoOpen
                  ? 'chat-header-orb chat-header-icon-btn chat-thread-info-btn chat-header-icon-btn--active'
                  : 'chat-header-orb chat-header-icon-btn chat-thread-info-btn'
              }
              accessibility-element={true}
              accessibility-label={t('chat.infoTitle')}
              accessibility-traits="button"
              bindtap={() => {
                if (chatInfoOpen) {
                  closeChatInfoSheet();
                } else {
                  handleOpenChatInfo();
                }
              }}
            >
              <NavIcon
                name={isGroup ? 'users' : 'info'}
                size={20}
                color={chatInfoOpen ? selectedPillIconColor : primaryIconColor}
              />
            </view>
          </view>

          {!chatConnected && (
            <view className="chat-header-offline-pill">
              <view className="chat-offline-dot" />
              <text className="chat-offline-text" text-maxline="1">
                {t('chat.offlineStatus')}
              </text>
            </view>
          )}
        </view>

        <scroll-view
          id="chat-messages-scroll"
          className="chat-messages-scroll"
          scroll-orientation="vertical"
        >
          <view className={messagesListClass}>
            {!!messagesError && (
              <view className="status-banner status-banner--error chat-thread-error-banner">
                <text className="status-banner-text status-banner-text--error">
                  {messagesError}
                </text>
                <view
                  className="chat-secondary-btn chat-error-retry-btn"
                  accessibility-element={true}
                  accessibility-label={t('chat.refresh')}
                  bindtap={handleRefreshMessages}
                >
                  <text className="chat-secondary-btn-text">{t('chat.refresh')}</text>
                </view>
              </view>
            )}

            {messagesLoading && activeMessages.length === 0 ? (
              <view className="chat-empty-box">
                <text className="muted-text">{t('chat.loadingMessages')}</text>
              </view>
            ) : activeMessages.length === 0 ? (
              <view className="chat-empty-box">
                <text className="muted-text">{t('chat.emptyMessages')}</text>
              </view>
            ) : (
              activeMessages.map((msg, index) => {
                const isOwn = Boolean(auth.userId && msg.sender.id === auth.userId);
                const prevMsg = index > 0 ? activeMessages[index - 1] : undefined;
                const nextMsg =
                  index < activeMessages.length - 1 ? activeMessages[index + 1] : undefined;
                const isFirstInGroup = !areMessagesInSameBurst(prevMsg, msg);
                const isLastInGroup = !areMessagesInSameBurst(msg, nextMsg);
                const senderName = msg.sender.fullName || msg.sender.username;
                const senderInitials = getAuthorInitials(msg.sender.fullName, msg.sender.username);
                const senderAvatar = resolveMediaUrl(msg.sender.avatarUrl);
                const senderAvatarKey = `msg-avatar-${msg.id}`;
                const timeLabel = formatRelativeTime(msg.createdAt, t);
                const shared = msg.sharedPost;
                const sharedImg = shared ? resolveMediaUrl(shared.image) : '';
                const sharedImgKey = `msg-shared-${msg.id}`;

                const rowClassName = [
                  'chat-msg-row',
                  isOwn ? 'chat-msg-row--own' : 'chat-msg-row--peer',
                  index > 0
                    ? isFirstInGroup
                      ? 'chat-msg-row--group-start'
                      : 'chat-msg-row--grouped'
                    : '',
                ]
                  .filter(Boolean)
                  .join(' ');

                const bubbleClassName = [
                  'chat-bubble',
                  isOwn ? 'chat-bubble--own' : 'chat-bubble--peer',
                  isLastInGroup ? 'chat-bubble--tail' : '',
                ]
                  .filter(Boolean)
                  .join(' ');

                return (
                  <view key={msg.id} className={rowClassName}>
                    {isGroup && !isOwn && isFirstInGroup && (
                      <text className="chat-msg-sender" text-maxline="1">
                        {senderName}
                      </text>
                    )}

                    <view
                      className={
                        isOwn
                          ? 'chat-msg-bubble-row chat-msg-bubble-row--own'
                          : 'chat-msg-bubble-row chat-msg-bubble-row--peer'
                      }
                    >
                      {!isOwn &&
                        (isLastInGroup ? (
                          senderAvatar && !failedImages[senderAvatarKey] ? (
                            <image
                              className="chat-avatar chat-avatar--xs chat-msg-avatar"
                              src={senderAvatar}
                              mode="aspectFill"
                              binderror={() => handleImageError(senderAvatarKey)}
                            />
                          ) : (
                            <view className="chat-avatar chat-avatar--xs chat-avatar--fallback chat-msg-avatar">
                              <text className="chat-avatar-text chat-avatar-text--xs">
                                {senderInitials}
                              </text>
                            </view>
                          )
                        ) : (
                          <view className="chat-msg-avatar-spacer" />
                        ))}

                      <view
                        className={
                          isOwn
                            ? 'chat-msg-col chat-msg-col--own'
                            : 'chat-msg-col chat-msg-col--peer'
                        }
                      >
                        {!!msg.content && (
                          <view className={bubbleClassName}>
                            <text
                              className={
                                isOwn
                                  ? 'chat-bubble-text chat-bubble-text--own'
                                  : 'chat-bubble-text'
                              }
                            >
                              {msg.content}
                            </text>
                          </view>
                        )}

                        {shared && (
                          <view
                            className="chat-shared-post-card"
                            accessibility-element={true}
                            accessibility-label={shared.title}
                            bindtap={() => handleOpenSharedPost(shared)}
                          >
                            <view className="chat-shared-post-badge">
                              <text className="chat-shared-post-badge-text">
                                {t('chat.sharedPost')}
                              </text>
                            </view>

                            {sharedImg && !failedImages[sharedImgKey] && (
                              <image
                                className="chat-shared-post-image"
                                src={sharedImg}
                                mode="aspectFill"
                                binderror={() => handleImageError(sharedImgKey)}
                              />
                            )}

                            <text className="chat-shared-post-title" text-maxline="2">
                              {shared.title}
                            </text>

                            {!!shared.description && (
                              <text className="chat-shared-post-desc" text-maxline="2">
                                {shared.description}
                              </text>
                            )}

                            {(!!shared.authorFullName || !!shared.authorUsername) && (
                              <text className="chat-shared-post-author" text-maxline="1">
                                {shared.authorFullName || `@${shared.authorUsername}`}
                              </text>
                            )}

                            {shared.categories.length > 0 && (
                              <view className="chat-shared-post-tags">
                                {shared.categories.slice(0, 2).map((cat, idx) => (
                                  <CategoryTag key={`${shared.id}-${cat}-${idx}`} name={cat} />
                                ))}
                              </view>
                            )}

                            <view className="chat-shared-post-cta">
                              <text className="chat-shared-post-cta-text">{t('chat.openPost')}</text>
                            </view>
                          </view>
                        )}
                      </view>
                    </view>

                    {isLastInGroup && !!timeLabel && (
                      <text
                        className={
                          isOwn
                            ? 'chat-msg-time chat-msg-time--own'
                            : 'chat-msg-time chat-msg-time--peer'
                        }
                      >
                        {timeLabel}
                      </text>
                    )}
                  </view>
                );
              })
            )}
          </view>
        </scroll-view>

        <view className="chat-composer">
          <view className="chat-scroll-fade-bottom" />
          {!!sendError && (
            <view className="status-banner status-banner--error chat-composer-error">
              <text className="status-banner-text status-banner-text--error">{sendError}</text>
            </view>
          )}

          <view className="chat-composer-row">
            <view className="chat-composer-input-wrap">
              <LynxInput
                id="chat-message-input"
                variant="glass-pill"
                value={messageDraft}
                onChange={setMessageDraft}
                placeholder={t('chat.messagePlaceholder')}
                maxLength={4000}
                confirmType="send"
                disabled={sendingMessage}
                onFocus={scrollMessagesToBottom}
                onConfirm={() => {
                  void handleSendMessage();
                }}
              />
            </view>

            <view
              className={
                isSendActive
                  ? 'chat-send-btn chat-composer-send chat-send-btn--active'
                  : sendingMessage
                    ? 'chat-send-btn chat-composer-send chat-send-btn--sending'
                    : 'chat-send-btn chat-composer-send chat-send-btn--idle'
              }
              accessibility-element={true}
              accessibility-label={t('chat.send')}
              accessibility-traits="button"
              bindtap={() => {
                void handleSendMessage();
              }}
            >
              {sendingMessage ? (
                <text className="chat-send-dots">···</text>
              ) : (
                <NavIcon
                  name="send"
                  size={20}
                  color={isSendActive ? '#ffffff' : 'var(--ink-muted)'}
                />
              )}
              <text className="chat-sr-only">
                {sendingMessage ? t('chat.sending') : t('chat.send')}
              </text>
            </view>
          </view>
        </view>

        {chatInfoOpen && (
          <view className="chat-sheet-overlay">
            <view className="chat-sheet-backdrop" bindtap={closeChatInfoSheet} />
            <view className="chat-sheet-card" catchtap={() => {}}>
              <view
                className="chat-sheet-grabber-area"
                bindtouchstart={chatInfoSwipe.onTouchStart}
                bindtouchmove={chatInfoSwipe.onTouchMove}
                bindtouchend={chatInfoSwipe.onTouchEnd}
              >
                <view className="chat-sheet-grabber" />
              </view>

              <view className="chat-sheet-header">
                <text className="chat-sheet-title" text-maxline="1">
                  {t('chat.infoTitle')}
                </text>
                <view
                  className="chat-sheet-close-btn"
                  accessibility-element
                  accessibility-label={t('header.close')}
                  bindtap={closeChatInfoSheet}
                >
                  <NavIcon name="close" size={18} color={primaryIconColor} />
                </view>
              </view>

              <scroll-view className="chat-sheet-scroll" scroll-orientation="vertical">
                <view className="chat-sheet-body">
                  {/* Conversation Summary */}
                  <view className="chat-info-summary">
                    {resolvedHeaderAvatar && !failedImages[headerAvatarKey] ? (
                      <image
                        className="chat-avatar chat-avatar--lg"
                        src={resolvedHeaderAvatar}
                        mode="aspectFill"
                        binderror={() => handleImageError(headerAvatarKey)}
                      />
                    ) : (
                      <view
                        className={
                          isGroup
                            ? 'chat-avatar chat-avatar--lg chat-avatar--group'
                            : 'chat-avatar chat-avatar--lg chat-avatar--fallback'
                        }
                      >
                        <text className="chat-avatar-text chat-avatar-text--lg">
                          {convDisplay.initials}
                        </text>
                      </view>
                    )}

                    <text className="chat-info-title" text-maxline="2">
                      {convDisplay.title}
                    </text>

                    {!!headerSubtitle && (
                      <text className="chat-info-subtitle" text-maxline="1">
                        {headerSubtitle}
                      </text>
                    )}

                    <view
                      className={
                        chatConnected
                          ? 'chat-status-pill chat-status-pill--live'
                          : 'chat-status-pill chat-status-pill--offline'
                      }
                    >
                      <view
                        className={
                          chatConnected
                            ? 'chat-status-dot chat-status-dot--live'
                            : 'chat-status-dot chat-status-dot--offline'
                        }
                      />
                      <text
                        className={
                          chatConnected
                            ? 'chat-status-text chat-status-text--live'
                            : 'chat-status-text chat-status-text--offline'
                        }
                      >
                        {chatConnected ? t('chat.live') : t('chat.offlineStatus')}
                      </text>
                    </view>

                    <view className="chat-info-quick-actions">
                      <view
                        className={
                          messagesLoading
                            ? 'chat-info-action-btn chat-info-action-btn--disabled'
                            : 'chat-info-action-btn'
                        }
                        accessibility-element
                        accessibility-label={t('chat.refresh')}
                        bindtap={handleRefreshMessages}
                      >
                        <NavIcon name="refresh" size={16} color={primaryIconColor} />
                        <text className="chat-info-action-text">{t('chat.refresh')}</text>
                      </view>

                      {!isGroup && !!peerUser?.username && (
                        <view
                          className="chat-info-action-btn chat-info-action-btn--accent"
                          accessibility-element
                          accessibility-label={`${t('chat.viewCv')} @${peerUser.username}`}
                          bindtap={() => handleOpenMemberCv(peerUser.username)}
                        >
                          <NavIcon name="external-link" size={16} color={primaryIconColor} />
                          <text className="chat-info-action-text" text-maxline="1">
                            {`${t('chat.viewCv')} (@${peerUser.username})`}
                          </text>
                        </view>
                      )}
                    </view>
                  </view>

                  {/* Group Members Roster + Embedded Add Members Picker */}
                  {isGroup && (
                    <view className="chat-info-section">
                      <view className="chat-info-section-header">
                        <text className="chat-panel-label" text-maxline="1">
                          {t('chat.groupMembersTitle', { count: effectiveGroupMemberCount })}
                        </text>

                        <view
                          className={
                            addMembersOpen
                              ? 'chat-add-trigger-btn chat-add-trigger-btn--active'
                              : 'chat-add-trigger-btn'
                          }
                          accessibility-element
                          accessibility-label={t('chat.addMembersAction')}
                          bindtap={() => {
                            setAddMembersOpen((prev) => !prev);
                            setAddMembersError(null);
                          }}
                        >
                          <NavIcon
                            name="user-plus"
                            size={15}
                            color={addMembersOpen ? selectedPillIconColor : primaryIconColor}
                          />
                          <text
                            className={
                              addMembersOpen
                                ? 'chat-add-trigger-text chat-add-trigger-text--active'
                                : 'chat-add-trigger-text'
                            }
                          >
                            {t('chat.addMembersAction')}
                          </text>
                        </view>
                      </view>

                      {!!memberFeedback && (
                        <view className="status-banner status-banner--success chat-feedback-banner">
                          <text className="status-banner-text status-banner-text--success">
                            {memberFeedback}
                          </text>
                          <view
                            className="chat-feedback-close"
                            accessibility-element
                            accessibility-label={t('header.close')}
                            bindtap={() => setMemberFeedback(null)}
                          >
                            <NavIcon name="close" size={14} color={mutedIconColor} />
                          </view>
                        </view>
                      )}

                      {addMembersOpen && (
                        <view className="chat-add-picker-card">
                          {remainingGroupSlots <= 0 ? (
                            <view className="status-banner">
                              <text className="status-banner-text">
                                {t('chat.groupFullBanner', { max: MAX_GROUP_MEMBERS })}
                              </text>
                            </view>
                          ) : (
                            <>
                              <LynxInput
                                id="chat-add-members-search"
                                value={addMemberSearch}
                                onChange={setAddMemberSearch}
                                placeholder={t('chat.searchUsersPlaceholder')}
                                confirmType="search"
                                clearable
                              />

                              {selectedAddUsers.length > 0 && (
                                <view className="chat-selected-chips-strip">
                                  {selectedAddUsers.map((user) => (
                                    <view
                                      key={`sel-add-${user.id}`}
                                      className="chat-member-chip chat-member-chip--selected"
                                      accessibility-element
                                      accessibility-label={user.fullName || user.username}
                                      bindtap={() => handleRemoveSelectedAddMember(user.id)}
                                    >
                                      <text className="chat-member-name" text-maxline="1">
                                        {user.fullName || `@${user.username}`}
                                      </text>
                                      <NavIcon name="close" size={13} color={primaryIconColor} />
                                    </view>
                                  ))}
                                </view>
                              )}

                              {directoryLoading && addableGroupUsers.length === 0 ? (
                                <text className="muted-text">{t('common.loading')}</text>
                              ) : addableGroupUsers.length === 0 ? (
                                <text className="muted-text">{t('common.empty')}</text>
                              ) : (
                                <view className="chat-candidate-list">
                                  {addableGroupUsers.map((user) => {
                                    const selected = selectedAddIdSet.has(user.id);
                                    const atLimit =
                                      !selected && selectedAddUsers.length >= remainingGroupSlots;
                                    const candAvatar = resolveMediaUrl(user.avatarUrl);
                                    const candImgKey = `add-cand-${user.id}`;
                                    const candInitials = getAuthorInitials(
                                      user.fullName,
                                      user.username,
                                    );
                                    return (
                                      <view
                                        key={user.id}
                                        className={
                                          selected
                                            ? 'chat-candidate-row chat-candidate-row--selected'
                                            : atLimit
                                              ? 'chat-candidate-row chat-candidate-row--disabled'
                                              : 'chat-candidate-row'
                                        }
                                        accessibility-element
                                        accessibility-label={user.fullName || user.username}
                                        bindtap={() => {
                                          if (!atLimit) {
                                            handleToggleAddMember(user);
                                          }
                                        }}
                                      >
                                        {candAvatar && !failedImages[candImgKey] ? (
                                          <image
                                            className="chat-avatar chat-avatar--xs"
                                            src={candAvatar}
                                            mode="aspectFill"
                                            binderror={() => handleImageError(candImgKey)}
                                          />
                                        ) : (
                                          <view className="chat-avatar chat-avatar--xs chat-avatar--fallback">
                                            <text className="chat-avatar-text chat-avatar-text--xs">
                                              {candInitials}
                                            </text>
                                          </view>
                                        )}

                                        <view className="chat-member-roster-meta">
                                          <text
                                            className="chat-member-roster-name"
                                            text-maxline="1"
                                          >
                                            {user.fullName || user.username}
                                          </text>
                                          <text
                                            className="chat-member-roster-handle"
                                            text-maxline="1"
                                          >
                                            {`@${user.username}`}
                                          </text>
                                        </view>

                                        <view
                                          className={
                                            selected
                                              ? 'chat-check-box chat-check-box--checked'
                                              : 'chat-check-box'
                                          }
                                        >
                                          {selected && (
                                            <NavIcon name="check" size={14} color="#ffffff" />
                                          )}
                                        </view>
                                      </view>
                                    );
                                  })}
                                </view>
                              )}

                              {!!addMembersError && (
                                <view className="status-banner status-banner--error">
                                  <text className="status-banner-text status-banner-text--error">
                                    {addMembersError}
                                  </text>
                                </view>
                              )}

                              <view className="chat-panel-actions">
                                <view
                                  className="chat-secondary-btn"
                                  accessibility-element
                                  accessibility-label={t('common.cancel')}
                                  bindtap={() => {
                                    setAddMembersOpen(false);
                                    setSelectedAddUsers([]);
                                    setAddMemberSearch('');
                                    setAddMembersError(null);
                                  }}
                                >
                                  <text className="chat-secondary-btn-text">
                                    {t('common.cancel')}
                                  </text>
                                </view>
                                <view
                                  className={
                                    selectedAddUsers.length === 0 || addingMembers
                                      ? 'btn-primary chat-compact-primary btn-primary--disabled'
                                      : 'btn-primary chat-compact-primary'
                                  }
                                  accessibility-element
                                  accessibility-label={t('chat.addSelectedCount', {
                                    count: selectedAddUsers.length,
                                  })}
                                  bindtap={() => {
                                    void handleSubmitAddMembers();
                                  }}
                                >
                                  <text className="btn-primary-text">
                                    {selectedAddUsers.length > 0
                                      ? t('chat.addSelectedCount', {
                                          count: selectedAddUsers.length,
                                        })
                                      : t('chat.addSelected')}
                                  </text>
                                </view>
                              </view>
                            </>
                          )}
                        </view>
                      )}

                      {membersList.length === 0 ? (
                        <text className="muted-text">{t('common.empty')}</text>
                      ) : (
                        <view className="chat-members-roster">
                          {membersList.map((member) => {
                            const memberAvatar = resolveMediaUrl(member.avatarUrl);
                            const memberImgKey = `member-${selectedConversationId}-${member.id}`;
                            const memberInitials = getAuthorInitials(
                              member.fullName,
                              member.username,
                            );
                            const isAdmin = member.role === 'admin' || member.role === 'owner';
                            const isSelf = Boolean(auth.userId && member.id === auth.userId);

                            return (
                              <view key={member.id} className="chat-member-roster-row">
                                {memberAvatar && !failedImages[memberImgKey] ? (
                                  <image
                                    className="chat-avatar chat-avatar--sm"
                                    src={memberAvatar}
                                    mode="aspectFill"
                                    binderror={() => handleImageError(memberImgKey)}
                                  />
                                ) : (
                                  <view className="chat-avatar chat-avatar--sm chat-avatar--fallback">
                                    <text className="chat-avatar-text">{memberInitials}</text>
                                  </view>
                                )}

                                <view className="chat-member-roster-meta">
                                  <view className="chat-member-name-row">
                                    <text className="chat-member-roster-name" text-maxline="1">
                                      {member.fullName || member.username}
                                    </text>
                                    {isAdmin && (
                                      <view className="chat-member-admin-badge">
                                        <text className="chat-member-admin-badge-text">
                                          {t('chat.adminBadge')}
                                        </text>
                                      </view>
                                    )}
                                  </view>
                                  <text className="chat-member-roster-handle" text-maxline="1">
                                    {`@${member.username}`}
                                  </text>
                                </view>

                                <view className="chat-member-row-actions">
                                  {!isSelf && (
                                    <view
                                      className="chat-member-action-icon"
                                      accessibility-element
                                      accessibility-label={`${t('chat.direct')} ${member.fullName || member.username}`}
                                      catchtap={() => {
                                        void handleStartDirectChat(member);
                                      }}
                                    >
                                      <NavIcon name="chat" size={17} color={primaryIconColor} />
                                    </view>
                                  )}
                                  {!!member.username && (
                                    <view
                                      className="chat-member-action-icon"
                                      accessibility-element
                                      accessibility-label={`${t('chat.viewCv')} @${member.username}`}
                                      catchtap={() => handleOpenMemberCv(member.username)}
                                    >
                                      <NavIcon
                                        name="external-link"
                                        size={17}
                                        color={mutedIconColor}
                                      />
                                    </view>
                                  )}
                                </view>
                              </view>
                            );
                          })}
                        </view>
                      )}
                    </view>
                  )}

                  {/* Shared Posts in Thread */}
                  <view className="chat-info-section">
                    <text className="chat-panel-label">
                      {`${t('chat.sharedPostsTitle')} (${sharedPostsInThread.length})`}
                    </text>

                    {sharedPostsInThread.length === 0 ? (
                      <view className="chat-shared-empty-card">
                        <text className="muted-text">{t('chat.sharedPostsEmpty')}</text>
                      </view>
                    ) : (
                      <view className="chat-shared-sheet-list">
                        {sharedPostsInThread.map((post) => {
                          const postThumb = resolveMediaUrl(post.image);
                          const thumbKey = `sheet-post-${post.id || post.slug}`;
                          return (
                            <view
                              key={post.id || post.slug}
                              className="chat-shared-sheet-row"
                              accessibility-element
                              accessibility-label={post.title}
                              bindtap={() => handleOpenSharedPost(post)}
                            >
                              {postThumb && !failedImages[thumbKey] ? (
                                <image
                                  className="chat-shared-sheet-thumb"
                                  src={postThumb}
                                  mode="aspectFill"
                                  binderror={() => handleImageError(thumbKey)}
                                />
                              ) : (
                                <view className="chat-shared-sheet-thumb chat-shared-sheet-thumb--fallback">
                                  <NavIcon name="share" size={18} color={primaryIconColor} />
                                </view>
                              )}

                              <view className="chat-shared-sheet-meta">
                                <text className="chat-shared-sheet-title" text-maxline="2">
                                  {post.title}
                                </text>
                                {(!!post.authorFullName || !!post.authorUsername) && (
                                  <text className="chat-shared-sheet-author" text-maxline="1">
                                    {post.authorFullName || `@${post.authorUsername}`}
                                  </text>
                                )}
                              </view>
                            </view>
                          );
                        })}
                      </view>
                    )}
                  </view>
                </view>
              </scroll-view>

              <view className="chat-sheet-footer">
                <view
                  className="chat-secondary-btn chat-sheet-done-btn"
                  accessibility-element
                  accessibility-label={t('header.close')}
                  bindtap={closeChatInfoSheet}
                >
                  <text className="chat-secondary-btn-text">{t('header.close')}</text>
                </view>
              </view>
            </view>
          </view>
        )}
      </view>
    );
  }

  // Conversation List View (no duplicate top bar repeating HeaderBar)
  return (
    <view className="chat-list-shell">
      <view className="chat-list-toolbar">
        <view className="chat-toolbar-search">
          <LynxInput
            id="chat-search-input"
            variant="glass-pill"
            leadingIcon="search"
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder={t('chat.searchPlaceholder')}
            confirmType="search"
            clearable
          />
        </view>

        <view
          className={
            chatLoading
              ? 'chat-toolbar-icon-btn chat-toolbar-icon-btn--loading'
              : 'chat-toolbar-icon-btn'
          }
          accessibility-element={true}
          accessibility-label={t('chat.refresh')}
          accessibility-traits="button"
          bindtap={handleRefreshConversations}
        >
          <NavIcon name="refresh" size={18} color={primaryIconColor} />
        </view>

        <view
          className="chat-toolbar-primary-btn"
          accessibility-element={true}
          accessibility-label={t('chat.newGroup')}
          accessibility-traits="button"
          bindtap={() => {
            setNewGroupOpen(true);
            setNewGroupError(null);
          }}
        >
          <NavIcon name="plus" size={20} color={primaryIconColor} />
        </view>
      </view>

      <scroll-view className="screen-scroll" scroll-orientation="vertical">
        <view className="screen-container chat-list-container">
          {!!listError && (
            <view className="status-banner status-banner--error">
              <text className="status-banner-text status-banner-text--error">{listError}</text>
            </view>
          )}

          <view className="chat-filter-row">
            <view
              className={
                filter === 'all' ? 'chat-filter-pill chat-filter-pill--active' : 'chat-filter-pill'
              }
              accessibility-element
              accessibility-label={t('chat.all')}
              bindtap={() => setFilter('all')}
            >
              <text
                className={
                  filter === 'all'
                    ? 'chat-filter-text chat-filter-text--active'
                    : 'chat-filter-text'
                }
              >
                {t('chat.all')}
              </text>
            </view>

            <view
              className={
                filter === 'groups'
                  ? 'chat-filter-pill chat-filter-pill--active'
                  : 'chat-filter-pill'
              }
              accessibility-element
              accessibility-label={t('chat.groups')}
              bindtap={() => setFilter('groups')}
            >
              <text
                className={
                  filter === 'groups'
                    ? 'chat-filter-text chat-filter-text--active'
                    : 'chat-filter-text'
                }
              >
                {groupCount > 0 ? `${t('chat.groups')} (${groupCount})` : t('chat.groups')}
              </text>
            </view>

            <view
              className={
                filter === 'unread'
                  ? 'chat-filter-pill chat-filter-pill--active'
                  : 'chat-filter-pill'
              }
              accessibility-element
              accessibility-label={t('chat.unread')}
              bindtap={() => setFilter('unread')}
            >
              <text
                className={
                  filter === 'unread'
                    ? 'chat-filter-text chat-filter-text--active'
                    : 'chat-filter-text'
                }
              >
                {unreadConvCount > 0
                  ? `${t('chat.unread')} (${unreadConvCount})`
                  : t('chat.unread')}
              </text>
            </view>

            {!chatConnected && (
              <view className="chat-offline-chip">
                <view className="chat-offline-dot" />
                <text className="chat-offline-text" text-maxline="1">
                  {t('chat.offlineStatus')}
                </text>
              </view>
            )}
          </view>

          {searchQuery.trim().length > 0 && (
            <view className="card-surface chat-people-box">
              <text className="chat-panel-label">{t('chat.peopleResults')}</text>
              {searchingUsers ? (
                <text className="muted-text">{t('common.loading')}</text>
              ) : searchUsers.length === 0 ? (
                <text className="muted-text">{t('common.empty')}</text>
              ) : (
                <view className="chat-people-list">
                  {searchUsers.map((user) => {
                    const initials = getAuthorInitials(user.fullName, user.username);
                    const userAvatar = resolveMediaUrl(user.avatarUrl);
                    const userImgKey = `search-user-${user.id}`;
                    return (
                      <view
                        key={user.id}
                        className="chat-person-row"
                        accessibility-element
                        accessibility-label={user.fullName || user.username}
                        bindtap={() => {
                          void handleStartDirectChat(user);
                        }}
                      >
                        {userAvatar && !failedImages[userImgKey] ? (
                          <image
                            className="chat-avatar chat-avatar--sm"
                            src={userAvatar}
                            mode="aspectFill"
                            binderror={() => handleImageError(userImgKey)}
                          />
                        ) : (
                          <view className="chat-avatar chat-avatar--sm chat-avatar--fallback">
                            <text className="chat-avatar-text">{initials}</text>
                          </view>
                        )}
                        <view className="chat-person-meta">
                          <text className="chat-person-name" text-maxline="1">
                            {user.fullName || user.username}
                          </text>
                          <text className="chat-person-handle" text-maxline="1">
                            {`@${user.username}`}
                          </text>
                        </view>
                        <text className="chat-person-cta">{t('chat.direct')}</text>
                      </view>
                    );
                  })}
                </view>
              )}
            </view>
          )}

          {chatLoading && chatConversations.length === 0 ? (
            <view className="chat-empty-box">
              <text className="muted-text">{t('chat.loadingConversations')}</text>
            </view>
          ) : filteredConversations.length === 0 ? (
            <view className="empty-state">
              <text className="muted-text">{t('chat.emptyConversations')}</text>
              <view
                className="btn-primary chat-empty-new-group-btn"
                accessibility-element
                accessibility-label={t('chat.newGroup')}
                bindtap={() => {
                  setNewGroupOpen(true);
                  setNewGroupError(null);
                }}
              >
                <text className="btn-primary-text">{t('chat.newGroup')}</text>
              </view>
            </view>
          ) : (
            <view className="chat-conv-list">
              {filteredConversations.map((conv) => {
                const display = resolveConversationDisplay(conv, t);
                const isGroup = conv.kind === 'group';
                const timeLabel = formatRelativeTime(conv.lastMessageAt || conv.updatedAt, t);
                const unreadText = conv.unreadCount > 99 ? '99+' : String(conv.unreadCount);
                const convAvatar = resolveMediaUrl(display.avatarUrl);
                const convImgKey = `conv-${conv.id}`;

                return (
                  <view
                    key={conv.id}
                    className={
                      conv.unreadCount > 0
                        ? 'chat-conv-item chat-conv-card chat-conv-item--unread'
                        : 'chat-conv-item chat-conv-card'
                    }
                    accessibility-element
                    accessibility-label={display.title}
                    bindtap={() => {
                      setListError(null);
                      setSelectedConversationId(conv.id);
                    }}
                  >
                    {convAvatar && !failedImages[convImgKey] ? (
                      <image
                        className="chat-avatar"
                        src={convAvatar}
                        mode="aspectFill"
                        binderror={() => handleImageError(convImgKey)}
                      />
                    ) : (
                      <view
                        className={
                          isGroup
                            ? 'chat-avatar chat-avatar--group'
                            : 'chat-avatar chat-avatar--fallback'
                        }
                      >
                        <text className="chat-avatar-text">{display.initials}</text>
                      </view>
                    )}

                    <view className="chat-conv-body">
                      <view className="chat-conv-top-row">
                        <view className="chat-conv-title-group">
                          <text className="chat-conv-title" text-maxline="1">
                            {display.title}
                          </text>
                          {isGroup && (
                            <view className="chat-kind-pill">
                              <text className="chat-kind-pill-text">
                                {t('chat.membersCount', { count: conv.memberCount })}
                              </text>
                            </view>
                          )}
                        </view>
                        {!!timeLabel && <text className="chat-conv-time">{timeLabel}</text>}
                      </view>

                      <view className="chat-conv-bottom-row">
                        <text
                          className={
                            conv.unreadCount > 0
                              ? 'chat-conv-preview chat-conv-preview--unread'
                              : 'chat-conv-preview'
                          }
                          text-maxline="1"
                        >
                          {conv.lastMessagePreview || t('chat.emptyMessages')}
                        </text>

                        {conv.unreadCount > 0 && (
                          <view className="chat-unread-badge">
                            <text className="chat-unread-badge-text">{unreadText}</text>
                          </view>
                        )}
                      </view>
                    </view>
                  </view>
                );
              })}
            </view>
          )}
        </view>
      </scroll-view>

      {newGroupOpen && (
        <view className="chat-sheet-overlay">
          <view className="chat-sheet-backdrop" bindtap={closeNewGroupSheet} />
          <view className="chat-sheet-card" catchtap={() => {}}>
            <view
              className="chat-sheet-grabber-area"
              bindtouchstart={newGroupSwipe.onTouchStart}
              bindtouchmove={newGroupSwipe.onTouchMove}
              bindtouchend={newGroupSwipe.onTouchEnd}
            >
              <view className="chat-sheet-grabber" />
            </view>

            <view className="chat-sheet-header">
              <text className="chat-sheet-title" text-maxline="1">
                {t('chat.createGroup')}
              </text>
              <view
                className="chat-sheet-close-btn"
                accessibility-element
                accessibility-label={t('header.close')}
                bindtap={closeNewGroupSheet}
              >
                <NavIcon name="close" size={18} color={primaryIconColor} />
              </view>
            </view>

            <scroll-view className="chat-sheet-scroll" scroll-orientation="vertical">
              <view className="chat-sheet-body">
                <LynxInput
                  id="chat-new-group-name"
                  value={newGroupTitle}
                  onChange={setNewGroupTitle}
                  placeholder={t('chat.groupNamePlaceholder')}
                  maxLength={80}
                  clearable
                />

                <text className="chat-panel-label">
                  {`${t('chat.selectMembers')} (${newGroupSelectedUsers.length + 1}/${MAX_GROUP_MEMBERS})`}
                </text>

                <LynxInput
                  id="chat-new-group-member-search"
                  value={newGroupMemberSearch}
                  onChange={setNewGroupMemberSearch}
                  placeholder={t('chat.searchUsersPlaceholder')}
                  confirmType="search"
                  clearable
                />

                {newGroupSelectedUsers.length > 0 && (
                  <view className="chat-selected-chips-strip">
                    {newGroupSelectedUsers.map((user) => (
                      <view
                        key={`ng-sel-${user.id}`}
                        className="chat-member-chip chat-member-chip--selected"
                        accessibility-element
                        accessibility-label={user.fullName || user.username}
                        bindtap={() => handleRemoveNewGroupMember(user.id)}
                      >
                        <text className="chat-member-name" text-maxline="1">
                          {user.fullName || `@${user.username}`}
                        </text>
                        <NavIcon name="close" size={13} color={primaryIconColor} />
                      </view>
                    ))}
                  </view>
                )}

                {directoryLoading && newGroupCandidates.length === 0 ? (
                  <text className="muted-text">{t('common.loading')}</text>
                ) : newGroupCandidates.length === 0 ? (
                  <text className="muted-text">{t('common.empty')}</text>
                ) : (
                  <view className="chat-candidate-list">
                    {newGroupCandidates.map((user) => {
                      const selected = newGroupSelectedIdSet.has(user.id);
                      const atLimit =
                        !selected && newGroupSelectedUsers.length + 1 >= MAX_GROUP_MEMBERS;
                      const candAvatar = resolveMediaUrl(user.avatarUrl);
                      const candImgKey = `ng-cand-${user.id}`;
                      const candInitials = getAuthorInitials(user.fullName, user.username);

                      return (
                        <view
                          key={user.id}
                          className={
                            selected
                              ? 'chat-candidate-row chat-candidate-row--selected'
                              : atLimit
                                ? 'chat-candidate-row chat-candidate-row--disabled'
                                : 'chat-candidate-row'
                          }
                          accessibility-element
                          accessibility-label={user.fullName || user.username}
                          bindtap={() => {
                            if (!atLimit) {
                              handleToggleNewGroupMember(user);
                            }
                          }}
                        >
                          {candAvatar && !failedImages[candImgKey] ? (
                            <image
                              className="chat-avatar chat-avatar--xs"
                              src={candAvatar}
                              mode="aspectFill"
                              binderror={() => handleImageError(candImgKey)}
                            />
                          ) : (
                            <view className="chat-avatar chat-avatar--xs chat-avatar--fallback">
                              <text className="chat-avatar-text chat-avatar-text--xs">
                                {candInitials}
                              </text>
                            </view>
                          )}

                          <view className="chat-member-roster-meta">
                            <text className="chat-member-roster-name" text-maxline="1">
                              {user.fullName || user.username}
                            </text>
                            <text className="chat-member-roster-handle" text-maxline="1">
                              {`@${user.username}`}
                            </text>
                          </view>

                          <view
                            className={
                              selected
                                ? 'chat-check-box chat-check-box--checked'
                                : 'chat-check-box'
                            }
                          >
                            {selected && <NavIcon name="check" size={14} color="#ffffff" />}
                          </view>
                        </view>
                      );
                    })}
                  </view>
                )}

                {!!newGroupError && (
                  <view className="status-banner status-banner--error">
                    <text className="status-banner-text status-banner-text--error">
                      {newGroupError}
                    </text>
                  </view>
                )}
              </view>
            </scroll-view>

            <view className="chat-sheet-footer">
              <view
                className="chat-secondary-btn"
                accessibility-element
                accessibility-label={t('common.cancel')}
                bindtap={closeNewGroupSheet}
              >
                <text className="chat-secondary-btn-text">{t('common.cancel')}</text>
              </view>
              <view
                className={
                  newGroupSubmitting
                    ? 'btn-primary chat-compact-primary btn-primary--disabled'
                    : 'btn-primary chat-compact-primary'
                }
                accessibility-element
                accessibility-label={t('chat.createGroup')}
                bindtap={() => {
                  void handleCreateGroup();
                }}
              >
                <text className="btn-primary-text">
                  {newGroupSubmitting ? t('chat.creatingGroup') : t('chat.createGroup')}
                </text>
              </view>
            </view>
          </view>
        </view>
      )}
    </view>
  );
}
