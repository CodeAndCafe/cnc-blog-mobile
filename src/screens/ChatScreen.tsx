import { useCallback, useEffect, useMemo, useRef, useState } from '@lynx-js/react';

import {
  addGroupMembers,
  createGroupChat,
  getChatMessages,
  getChatUsers,
  openDirectChat,
  resolveMediaUrl,
  sendChatMessage,
} from '../api/client';
import { CategoryTag } from '../components/CategoryTag';
import { LynxInput } from '../components/LynxInput';
import { useApp } from '../store/AppContext';
import type { IChatConversation, IChatUserDirectory, ISharedPostPreview } from '../types/models';
import { formatRelativeTime, getAuthorInitials, type TranslateFn } from '../utils/time';
import './ChatScreen.scss';

export interface ChatScreenProps {
  initialConversationId?: string;
}

type ConversationFilter = 'all' | 'groups' | 'unread';

export const MAX_GROUP_MEMBERS = 50;
const USER_PICKER_DEBOUNCE_MS = 200;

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

function scrollMessagesToBottom(): void {
  try {
    const g = globalThis as unknown as {
      lynx?: {
        createSelectorQuery?: () => {
          select: (selector: string) => {
            invoke: (args: { method: string; params: Record<string, unknown> }) => {
              exec: () => void;
            };
          };
        };
      };
    };
    if (typeof g.lynx?.createSelectorQuery === 'function') {
      g.lynx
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
    auth,
    navigateAuth,
    openPost,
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

  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(
    initialConversationId ?? null,
  );
  const [filter, setFilter] = useState<ConversationFilter>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchUsers, setSearchUsers] = useState<IChatUserDirectory[]>([]);
  const [searchingUsers, setSearchingUsers] = useState<boolean>(false);
  const [listError, setListError] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  // New group inline panel state
  const [newGroupOpen, setNewGroupOpen] = useState<boolean>(false);
  const [newGroupMemberSearch, setNewGroupMemberSearch] = useState<string>('');
  const [directoryUsers, setDirectoryUsers] = useState<IChatUserDirectory[]>([]);
  const [directoryLoading, setDirectoryLoading] = useState<boolean>(false);
  const [newGroupTitle, setNewGroupTitle] = useState<string>('');
  const [newGroupMemberIds, setNewGroupMemberIds] = useState<string[]>([]);
  const [newGroupSubmitting, setNewGroupSubmitting] = useState<boolean>(false);
  const [newGroupError, setNewGroupError] = useState<string | null>(null);

  // Active thread state
  const [messagesLoading, setMessagesLoading] = useState<boolean>(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [messagesReloadTick, setMessagesReloadTick] = useState<number>(0);
  const [messageDraft, setMessageDraft] = useState<string>('');
  const [sendingMessage, setSendingMessage] = useState<boolean>(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // Group members roster & add-members inline panels inside group thread
  const [membersPanelOpen, setMembersPanelOpen] = useState<boolean>(false);
  const [addMembersOpen, setAddMembersOpen] = useState<boolean>(false);
  const [addMemberSearch, setAddMemberSearch] = useState<string>('');
  const [addMemberIds, setAddMemberIds] = useState<string[]>([]);
  const [addingMembers, setAddingMembers] = useState<boolean>(false);
  const [addMembersError, setAddMembersError] = useState<string | null>(null);

  const lastMarkedReadKeyRef = useRef<string>('');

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

  // Android back handler (priority 10): dismiss thread overlays or return to conversation list
  useEffect(() => {
    if (!auth.isLoggedIn || !selectedConversationId) {
      return;
    }
    return registerBackHandler('chat-active-thread', 10, () => {
      if (addMembersOpen) {
        setAddMembersOpen(false);
        return true;
      }
      if (membersPanelOpen) {
        setMembersPanelOpen(false);
        return true;
      }
      setSelectedConversationId(null);
      return true;
    });
  }, [
    auth.isLoggedIn,
    selectedConversationId,
    addMembersOpen,
    membersPanelOpen,
    registerBackHandler,
  ]);

  const wasLoggedInRef = useRef<boolean>(auth.isLoggedIn);
  useEffect(() => {
    if (auth.isLoggedIn) {
      void refreshChatConversations();
    } else if (wasLoggedInRef.current) {
      setSelectedConversationId(null);
      setNewGroupOpen(false);
      setAddMembersOpen(false);
      setMembersPanelOpen(false);
      setListError(null);
    }
    wasLoggedInRef.current = auth.isLoggedIn;
  }, [auth.isLoggedIn, refreshChatConversations]);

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

  // Reset thread UI panels when switching conversations
  useEffect(() => {
    setSendError(null);
    setMessagesError(null);
    setMembersPanelOpen(false);
    setAddMembersOpen(false);
    setAddMemberIds([]);
    setAddMemberSearch('');
    setAddMembersError(null);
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
        if (!cancelled) {
          setMessagesError(
            err instanceof Error && err.message ? err.message : t('chat.loadMessagesError'),
          );
        }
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

  // Auto-scroll thread to newest message on open, send, or incoming stream message
  useEffect(() => {
    if (!selectedConversationId || activeMessages.length === 0) {
      return;
    }
    scrollMessagesToBottom();
  }, [selectedConversationId, activeMessages.length]);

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
    const existingIds = new Set(activeConversation.members.map((m) => m.id));
    return directoryUsers.filter((u) => !existingIds.has(u.id));
  }, [activeConversation, directoryUsers]);

  const handleImageError = useCallback((key: string) => {
    setFailedImages((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  }, []);

  const handleToggleNewGroupMember = useCallback(
    (memberId: string) => {
      setNewGroupError(null);
      setNewGroupMemberIds((prev) => {
        if (prev.includes(memberId)) {
          return prev.filter((id) => id !== memberId);
        }
        // Creator + selected members cannot exceed MAX_GROUP_MEMBERS
        if (prev.length + 1 >= MAX_GROUP_MEMBERS) {
          setNewGroupError(t('chat.maxMembersReached', { max: MAX_GROUP_MEMBERS }));
          return prev;
        }
        return [...prev, memberId];
      });
    },
    [t],
  );

  const handleCreateGroup = useCallback(async () => {
    if (!auth.token || newGroupSubmitting) {
      return;
    }
    const trimmedTitle = newGroupTitle.trim();
    if (!trimmedTitle) {
      setNewGroupError(t('chat.validationGroupTitle'));
      return;
    }
    if (newGroupMemberIds.length === 0) {
      setNewGroupError(t('chat.validationGroupMembers'));
      return;
    }
    if (newGroupMemberIds.length + 1 > MAX_GROUP_MEMBERS) {
      setNewGroupError(t('chat.maxMembersReached', { max: MAX_GROUP_MEMBERS }));
      return;
    }

    setNewGroupSubmitting(true);
    setNewGroupError(null);
    try {
      const res = await createGroupChat(trimmedTitle, newGroupMemberIds, auth.token);
      if (res.conversation.id) {
        upsertChatConversation(res.conversation);
        setNewGroupTitle('');
        setNewGroupMemberIds([]);
        setNewGroupMemberSearch('');
        setNewGroupOpen(false);
        setSelectedConversationId(res.conversation.id);
      }
    } catch (err: unknown) {
      setNewGroupError(err instanceof Error && err.message ? err.message : t('common.error'));
    } finally {
      setNewGroupSubmitting(false);
    }
  }, [auth.token, newGroupSubmitting, newGroupTitle, newGroupMemberIds, t, upsertChatConversation]);

  const handleStartDirectChat = useCallback(
    async (user: IChatUserDirectory) => {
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

  const handleToggleAddMember = useCallback(
    (memberId: string) => {
      setAddMembersError(null);
      const existingCount =
        activeConversation?.members.length || activeConversation?.memberCount || 0;
      setAddMemberIds((prev) => {
        if (prev.includes(memberId)) {
          return prev.filter((id) => id !== memberId);
        }
        if (existingCount + prev.length + 1 > MAX_GROUP_MEMBERS) {
          setAddMembersError(t('chat.maxMembersReached', { max: MAX_GROUP_MEMBERS }));
          return prev;
        }
        return [...prev, memberId];
      });
    },
    [activeConversation?.members.length, activeConversation?.memberCount, t],
  );

  const handleSubmitAddMembers = useCallback(async () => {
    if (!auth.token || !selectedConversationId || addMemberIds.length === 0 || addingMembers) {
      return;
    }
    const existingCount =
      activeConversation?.members.length || activeConversation?.memberCount || 0;
    if (existingCount + addMemberIds.length > MAX_GROUP_MEMBERS) {
      setAddMembersError(t('chat.maxMembersReached', { max: MAX_GROUP_MEMBERS }));
      return;
    }

    setAddingMembers(true);
    setAddMembersError(null);
    try {
      const res = await addGroupMembers(selectedConversationId, addMemberIds, auth.token);
      if (res.conversation.id) {
        upsertChatConversation(res.conversation);
      }
      setAddMemberIds([]);
      setAddMemberSearch('');
      setAddMembersOpen(false);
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
    addMemberIds,
    addingMembers,
    activeConversation?.members.length,
    activeConversation?.memberCount,
    upsertChatConversation,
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
    t,
  ]);

  const handleOpenSharedPost = useCallback(
    (sharedPost: ISharedPostPreview) => {
      const target = sharedPost.slug || sharedPost.id;
      if (target) {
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
            <view className="btn-primary chat-auth-btn" bindtap={() => navigateAuth('login')}>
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
    const membersList = activeConversation?.members ?? [];
    const effectiveMemberCount = membersList.length || activeConversation?.memberCount || 0;
    const headerSubtitle = isGroup
      ? t('chat.membersCount', { count: effectiveMemberCount })
      : convDisplay.subtitle;
    const resolvedHeaderAvatar = resolveMediaUrl(convDisplay.avatarUrl);
    const headerAvatarKey = `thread-header-${selectedConversationId}`;

    return (
      <view className="chat-thread-shell">
        <view className="chat-thread-header">
          <view className="chat-thread-header-left">
            <view
              className="chat-back-btn"
              bindtap={() => {
                setSelectedConversationId(null);
                setAddMembersOpen(false);
                setMembersPanelOpen(false);
              }}
            >
              <text className="chat-back-text">{`← ${t('chat.backToList')}`}</text>
            </view>

            {resolvedHeaderAvatar && !failedImages[headerAvatarKey] ? (
              <image
                className="chat-avatar chat-avatar--sm"
                src={resolvedHeaderAvatar}
                mode="aspectFill"
                binderror={() => handleImageError(headerAvatarKey)}
              />
            ) : (
              <view
                className={
                  isGroup
                    ? 'chat-avatar chat-avatar--sm chat-avatar--group'
                    : 'chat-avatar chat-avatar--sm chat-avatar--fallback'
                }
              >
                <text className="chat-avatar-text">{convDisplay.initials}</text>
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

          <view className="chat-thread-header-right">
            <view
              className={
                chatConnected ? 'chat-live-dot chat-live-dot--active' : 'chat-live-dot'
              }
            />
            <view
              className={
                messagesLoading
                  ? 'chat-refresh-icon-btn chat-refresh-icon-btn--loading'
                  : 'chat-refresh-icon-btn'
              }
              bindtap={handleRefreshMessages}
            >
              <text className="chat-refresh-icon-text">↻</text>
            </view>
            {isGroup && (
              <view
                className={
                  membersPanelOpen
                    ? 'chat-header-action-pill chat-header-action-pill--active'
                    : 'chat-header-action-pill'
                }
                bindtap={() => {
                  setMembersPanelOpen((prev) => !prev);
                  setAddMembersOpen(false);
                }}
              >
                <text
                  className={
                    membersPanelOpen
                      ? 'chat-header-action-text chat-header-action-text--active'
                      : 'chat-header-action-text'
                  }
                >
                  {t('chat.members')}
                </text>
              </view>
            )}
            {isGroup && (
              <view
                className={
                  addMembersOpen
                    ? 'chat-header-action-pill chat-header-action-pill--active'
                    : 'chat-header-action-pill'
                }
                bindtap={() => {
                  setAddMembersOpen((prev) => !prev);
                  setMembersPanelOpen(false);
                  setAddMembersError(null);
                }}
              >
                <text
                  className={
                    addMembersOpen
                      ? 'chat-header-action-text chat-header-action-text--active'
                      : 'chat-header-action-text'
                  }
                >
                  {t('chat.addMembers')}
                </text>
              </view>
            )}
          </view>
        </view>

        {isGroup && membersPanelOpen && (
          <view className="chat-inline-panel chat-members-panel">
            <view className="chat-members-panel-header">
              <text className="chat-panel-label">
                {t('chat.groupMembersTitle', { count: effectiveMemberCount })}
              </text>
              <view
                className="chat-members-close-btn"
                bindtap={() => setMembersPanelOpen(false)}
              >
                <text className="chat-members-close-text">×</text>
              </view>
            </view>

            {membersList.length === 0 ? (
              <text className="muted-text">{t('common.empty')}</text>
            ) : (
              <view className="chat-members-roster">
                {membersList.map((member) => {
                  const memberAvatar = resolveMediaUrl(member.avatarUrl);
                  const memberImgKey = `member-${selectedConversationId}-${member.id}`;
                  const memberInitials = getAuthorInitials(member.fullName, member.username);
                  const isAdmin = member.role === 'admin' || member.role === 'owner';

                  return (
                    <view key={member.id} className="chat-member-roster-row">
                      {memberAvatar && !failedImages[memberImgKey] ? (
                        <image
                          className="chat-avatar chat-avatar--xs"
                          src={memberAvatar}
                          mode="aspectFill"
                          binderror={() => handleImageError(memberImgKey)}
                        />
                      ) : (
                        <view className="chat-avatar chat-avatar--xs chat-avatar--fallback">
                          <text className="chat-avatar-text chat-avatar-text--xs">
                            {memberInitials}
                          </text>
                        </view>
                      )}

                      <view className="chat-member-roster-meta">
                        <text className="chat-member-roster-name" text-maxline="1">
                          {member.fullName || member.username}
                        </text>
                        <text className="chat-member-roster-handle" text-maxline="1">
                          {`@${member.username}`}
                        </text>
                      </view>

                      {isAdmin && (
                        <view className="chat-member-admin-badge">
                          <text className="chat-member-admin-badge-text">
                            {t('chat.adminBadge')}
                          </text>
                        </view>
                      )}
                    </view>
                  );
                })}
              </view>
            )}
          </view>
        )}

        {isGroup && addMembersOpen && (
          <view className="chat-inline-panel">
            <text className="chat-panel-label">{t('chat.selectMembers')}</text>

            <LynxInput
              id="chat-add-members-search"
              value={addMemberSearch}
              onChange={setAddMemberSearch}
              placeholder={t('chat.searchUsersPlaceholder')}
              confirmType="search"
            />

            {directoryLoading && addableGroupUsers.length === 0 ? (
              <text className="muted-text">{t('common.loading')}</text>
            ) : addableGroupUsers.length === 0 ? (
              <text className="muted-text">{t('common.empty')}</text>
            ) : (
              <view className="chat-member-picker">
                {addableGroupUsers.map((user) => {
                  const selected = addMemberIds.includes(user.id);
                  return (
                    <view
                      key={user.id}
                      className={
                        selected
                          ? 'chat-member-chip chat-member-chip--selected'
                          : 'chat-member-chip'
                      }
                      bindtap={() => handleToggleAddMember(user.id)}
                    >
                      <text className="chat-member-check">{selected ? '☑' : '☐'}</text>
                      <text className="chat-member-name">
                        {user.fullName || `@${user.username}`}
                      </text>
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
                bindtap={() => {
                  setAddMembersOpen(false);
                  setAddMemberIds([]);
                  setAddMemberSearch('');
                  setAddMembersError(null);
                }}
              >
                <text className="chat-secondary-btn-text">{t('common.cancel')}</text>
              </view>
              <view
                className={
                  addMemberIds.length === 0 || addingMembers
                    ? 'btn-primary chat-compact-primary btn-primary--disabled'
                    : 'btn-primary chat-compact-primary'
                }
                bindtap={() => {
                  void handleSubmitAddMembers();
                }}
              >
                <text className="btn-primary-text">{t('chat.addSelected')}</text>
              </view>
            </view>
          </view>
        )}

        <scroll-view
          id="chat-messages-scroll"
          className="chat-messages-scroll"
          scroll-orientation="vertical"
        >
          <view className="chat-messages-list">
            {!!messagesError && (
              <view className="status-banner status-banner--error chat-thread-error-banner">
                <text className="status-banner-text status-banner-text--error">
                  {messagesError}
                </text>
                <view className="chat-secondary-btn chat-error-retry-btn" bindtap={handleRefreshMessages}>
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
              activeMessages.map((msg) => {
                const isOwn = Boolean(auth.userId && msg.sender.id === auth.userId);
                const senderName = msg.sender.fullName || msg.sender.username;
                const senderInitials = getAuthorInitials(msg.sender.fullName, msg.sender.username);
                const senderAvatar = resolveMediaUrl(msg.sender.avatarUrl);
                const senderAvatarKey = `msg-avatar-${msg.id}`;
                const timeLabel = formatRelativeTime(msg.createdAt, t);
                const shared = msg.sharedPost;
                const sharedImg = shared ? resolveMediaUrl(shared.image) : '';
                const sharedImgKey = `msg-shared-${msg.id}`;

                return (
                  <view
                    key={msg.id}
                    className={
                      isOwn ? 'chat-msg-row chat-msg-row--own' : 'chat-msg-row chat-msg-row--peer'
                    }
                  >
                    {isGroup && !isOwn && <text className="chat-msg-sender">{senderName}</text>}

                    <view
                      className={
                        isOwn
                          ? 'chat-msg-body-row chat-msg-body-row--own'
                          : 'chat-msg-body-row chat-msg-body-row--peer'
                      }
                    >
                      {!isOwn &&
                        (senderAvatar && !failedImages[senderAvatarKey] ? (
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
                        ))}

                      <view
                        className={
                          isOwn
                            ? 'chat-msg-col chat-msg-col--own'
                            : 'chat-msg-col chat-msg-col--peer'
                        }
                      >
                        {!!msg.content && (
                          <view
                            className={
                              isOwn
                                ? 'chat-bubble chat-bubble--own'
                                : 'chat-bubble chat-bubble--peer'
                            }
                          >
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
                              <text className="chat-shared-post-author">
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

                        {!!timeLabel && <text className="chat-msg-time">{timeLabel}</text>}
                      </view>
                    </view>
                  </view>
                );
              })
            )}
          </view>
        </scroll-view>

        <view className="chat-composer">
          {!!sendError && (
            <view className="status-banner status-banner--error">
              <text className="status-banner-text status-banner-text--error">{sendError}</text>
            </view>
          )}

          <view className="chat-composer-row">
            <view className="chat-composer-input-wrap">
              <LynxInput
                id="chat-message-input"
                value={messageDraft}
                onChange={setMessageDraft}
                placeholder={t('chat.messagePlaceholder')}
                maxLength={4000}
                confirmType="send"
                disabled={sendingMessage}
                onConfirm={() => {
                  void handleSendMessage();
                }}
              />
            </view>

            <view
              className={
                !messageDraft.trim() || sendingMessage
                  ? 'btn-primary chat-send-btn btn-primary--disabled'
                  : 'btn-primary chat-send-btn'
              }
              bindtap={() => {
                void handleSendMessage();
              }}
            >
              <text className="btn-primary-text">
                {sendingMessage ? t('chat.sending') : t('chat.send')}
              </text>
            </view>
          </view>

          <view className="chat-deferred-row">
            <text className="chat-deferred-icons">😊  📎</text>
            <text className="chat-deferred-text">{t('chat.deferredHint')}</text>
          </view>
        </view>
      </view>
    );
  }

  // Conversation List View
  return (
    <view className="chat-list-shell">
      <view className="chat-topbar">
        <view className="chat-topbar-left">
          <text className="chat-screen-title" text-maxline="1">
            {t('chat.title')}
          </text>
          <view
            className={
              chatConnected ? 'chat-live-pill chat-live-pill--active' : 'chat-live-pill'
            }
          >
            <view
              className={
                chatConnected ? 'chat-live-dot chat-live-dot--active' : 'chat-live-dot'
              }
            />
            <text
              className={
                chatConnected ? 'chat-live-text chat-live-text--active' : 'chat-live-text'
              }
            >
              {chatConnected ? t('chat.live') : t('chat.offline')}
            </text>
          </view>
        </view>

        <view className="chat-topbar-actions">
          <view
            className={
              chatLoading
                ? 'chat-refresh-icon-btn chat-refresh-icon-btn--loading'
                : 'chat-refresh-icon-btn'
            }
            bindtap={handleRefreshConversations}
          >
            <text className="chat-refresh-icon-text">↻</text>
          </view>

          <view
            className="chat-new-group-btn"
            bindtap={() => {
              setNewGroupOpen((prev) => !prev);
              setNewGroupError(null);
            }}
          >
            <text className="chat-new-group-text">{t('chat.newGroup')}</text>
          </view>
        </view>
      </view>

      <scroll-view className="screen-scroll" scroll-orientation="vertical">
        <view className="screen-container chat-list-container">
          {!!listError && (
            <view className="status-banner status-banner--error">
              <text className="status-banner-text status-banner-text--error">{listError}</text>
            </view>
          )}

          {newGroupOpen && (
            <view className="card-surface chat-new-group-panel">
              <text className="chat-panel-title">{t('chat.createGroup')}</text>

              <LynxInput
                id="chat-new-group-name"
                value={newGroupTitle}
                onChange={setNewGroupTitle}
                placeholder={t('chat.groupNamePlaceholder')}
                maxLength={80}
              />

              <text className="chat-panel-label">
                {`${t('chat.selectMembers')} (${newGroupMemberIds.length + 1}/${MAX_GROUP_MEMBERS})`}
              </text>

              <LynxInput
                id="chat-new-group-member-search"
                value={newGroupMemberSearch}
                onChange={setNewGroupMemberSearch}
                placeholder={t('chat.searchUsersPlaceholder')}
                confirmType="search"
              />

              {directoryLoading && directoryUsers.length === 0 ? (
                <text className="muted-text">{t('common.loading')}</text>
              ) : directoryUsers.length === 0 ? (
                <text className="muted-text">{t('common.empty')}</text>
              ) : (
                <view className="chat-member-picker">
                  {directoryUsers.map((user) => {
                    const selected = newGroupMemberIds.includes(user.id);
                    return (
                      <view
                        key={user.id}
                        className={
                          selected
                            ? 'chat-member-chip chat-member-chip--selected'
                            : 'chat-member-chip'
                        }
                        bindtap={() => handleToggleNewGroupMember(user.id)}
                      >
                        <text className="chat-member-check">{selected ? '☑' : '☐'}</text>
                        <text className="chat-member-name">
                          {user.fullName || `@${user.username}`}
                        </text>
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

              <view className="chat-panel-actions">
                <view
                  className="chat-secondary-btn"
                  bindtap={() => {
                    setNewGroupOpen(false);
                    setNewGroupMemberSearch('');
                    setNewGroupError(null);
                  }}
                >
                  <text className="chat-secondary-btn-text">{t('common.cancel')}</text>
                </view>
                <view
                  className={
                    newGroupSubmitting
                      ? 'btn-primary chat-compact-primary btn-primary--disabled'
                      : 'btn-primary chat-compact-primary'
                  }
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
          )}

          <view className="chat-search-box">
            <LynxInput
              id="chat-search-input"
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder={t('chat.searchPlaceholder')}
              confirmType="search"
            />
          </view>

          <view className="chat-filter-row">
            <view
              className={
                filter === 'all' ? 'chat-filter-pill chat-filter-pill--active' : 'chat-filter-pill'
              }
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
                          <text className="chat-person-name">
                            {user.fullName || user.username}
                          </text>
                          <text className="chat-person-handle">{`@${user.username}`}</text>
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
                        ? 'chat-conv-item chat-conv-item--unread'
                        : 'chat-conv-item'
                    }
                    bindtap={() => {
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
    </view>
  );
}
