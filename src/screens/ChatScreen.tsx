import { useCallback, useEffect, useMemo, useRef, useState } from '@lynx-js/react';

import {
  addGroupMembers,
  createGroupChat,
  getChatMessages,
  getChatUsers,
  openDirectChat,
  sendChatMessage,
} from '../api/client';
import { CategoryTag } from '../components/CategoryTag';
import { LynxInput } from '../components/LynxInput';
import { useApp } from '../store/AppContext';
import type { IChatConversation, IChatUserDirectory, ISharedPostPreview } from '../types/models';
import { formatRelativeTime, getAuthorInitials, isValidAvatarUrl } from '../utils/time';
import './ChatScreen.scss';

export interface ChatScreenProps {
  initialConversationId?: string;
}

type ConversationFilter = 'all' | 'groups' | 'unread';

function resolveConversationDisplay(conv: IChatConversation): {
  title: string;
  avatarUrl: string;
  initials: string;
  subtitle: string;
} {
  if (conv.kind === 'group') {
    const title = conv.title || 'Group Chat';
    return {
      title,
      avatarUrl: '',
      initials: getAuthorInitials(title, 'GR'),
      subtitle: '',
    };
  }
  const peer = conv.peerUser;
  const title = conv.title || peer?.fullName || peer?.username || 'Direct Chat';
  return {
    title,
    avatarUrl: peer?.avatarUrl || '',
    initials: getAuthorInitials(peer?.fullName || title, peer?.username || 'U'),
    subtitle: peer?.username ? `@${peer.username}` : '',
  };
}

export function ChatScreen({ initialConversationId }: ChatScreenProps) {
  const {
    t,
    auth,
    navigateAuth,
    openPost,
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

  // New group inline panel state
  const [newGroupOpen, setNewGroupOpen] = useState<boolean>(false);
  const [directoryUsers, setDirectoryUsers] = useState<IChatUserDirectory[]>([]);
  const [directoryLoading, setDirectoryLoading] = useState<boolean>(false);
  const [newGroupTitle, setNewGroupTitle] = useState<string>('');
  const [newGroupMemberIds, setNewGroupMemberIds] = useState<string[]>([]);
  const [newGroupSubmitting, setNewGroupSubmitting] = useState<boolean>(false);
  const [newGroupError, setNewGroupError] = useState<string | null>(null);

  // Active thread state
  const [messagesLoading, setMessagesLoading] = useState<boolean>(false);
  const [messageDraft, setMessageDraft] = useState<string>('');
  const [sendingMessage, setSendingMessage] = useState<boolean>(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // Add members inline panel inside group thread
  const [addMembersOpen, setAddMembersOpen] = useState<boolean>(false);
  const [addMemberIds, setAddMemberIds] = useState<string[]>([]);
  const [addingMembers, setAddingMembers] = useState<boolean>(false);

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

  const wasLoggedInRef = useRef<boolean>(auth.isLoggedIn);
  useEffect(() => {
    if (auth.isLoggedIn) {
      void refreshChatConversations();
    } else if (wasLoggedInRef.current) {
      setSelectedConversationId(null);
      setNewGroupOpen(false);
      setAddMembersOpen(false);
    }
    wasLoggedInRef.current = auth.isLoggedIn;
  }, [auth.isLoggedIn, refreshChatConversations]);

  // Fetch user directory when creating a group or adding group members
  useEffect(() => {
    if (!auth.token || (!newGroupOpen && !addMembersOpen)) {
      return;
    }
    let cancelled = false;
    setDirectoryLoading(true);
    getChatUsers('', 30, auth.token)
      .then((res) => {
        if (!cancelled) {
          setDirectoryUsers(res.users);
        }
      })
      .catch(() => {
        // Keep existing directory
      })
      .finally(() => {
        if (!cancelled) {
          setDirectoryLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [auth.token, newGroupOpen, addMembersOpen]);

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
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [auth.token, searchQuery]);

  // Load thread messages when selecting a conversation
  useEffect(() => {
    if (!auth.token || !selectedConversationId) {
      return;
    }
    let cancelled = false;
    setMessagesLoading(true);
    setSendError(null);
    setAddMembersOpen(false);
    setAddMemberIds([]);

    getChatMessages(selectedConversationId, 50, auth.token)
      .then((res) => {
        if (cancelled) {
          return;
        }
        if (res.conversation.id) {
          upsertChatConversation(res.conversation);
        }
        setConversationMessages(selectedConversationId, res.messages);
        if (res.conversation.unreadCount > 0) {
          void markChatRead(selectedConversationId);
        }
      })
      .catch(() => {
        // Keep cached messages on error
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
    upsertChatConversation,
    setConversationMessages,
    markChatRead,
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

  // Auto-mark-read if viewing an active thread with incoming unread count
  useEffect(() => {
    if (activeConversation && activeConversation.unreadCount > 0) {
      void markChatRead(activeConversation.id);
    }
  }, [activeConversation, markChatRead]);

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

  const handleToggleNewGroupMember = useCallback((memberId: string) => {
    setNewGroupMemberIds((prev) =>
      prev.includes(memberId) ? prev.filter((id) => id !== memberId) : [...prev, memberId],
    );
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
    if (newGroupMemberIds.length === 0) {
      setNewGroupError(t('chat.validationGroupMembers'));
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
      try {
        const res = await openDirectChat({ recipientUserId: user.id }, auth.token);
        if (res.conversation.id) {
          upsertChatConversation(res.conversation);
          setSearchQuery('');
          setSearchUsers([]);
          setSelectedConversationId(res.conversation.id);
        }
      } catch {
        // Ignore transient DM creation errors
      }
    },
    [auth.token, upsertChatConversation],
  );

  const handleToggleAddMember = useCallback((memberId: string) => {
    setAddMemberIds((prev) =>
      prev.includes(memberId) ? prev.filter((id) => id !== memberId) : [...prev, memberId],
    );
  }, []);

  const handleSubmitAddMembers = useCallback(async () => {
    if (!auth.token || !selectedConversationId || addMemberIds.length === 0 || addingMembers) {
      return;
    }
    setAddingMembers(true);
    try {
      const res = await addGroupMembers(selectedConversationId, addMemberIds, auth.token);
      if (res.conversation.id) {
        upsertChatConversation(res.conversation);
      }
      setAddMemberIds([]);
      setAddMembersOpen(false);
    } catch {
      // Ignore add-member failure gracefully
    } finally {
      setAddingMembers(false);
    }
  }, [auth.token, selectedConversationId, addMemberIds, addingMembers, upsertChatConversation]);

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
      ? resolveConversationDisplay(activeConversation)
      : { title: t('chat.title'), avatarUrl: '', initials: 'CH', subtitle: '' };
    const isGroup = activeConversation?.kind === 'group';
    const headerSubtitle = isGroup
      ? t('chat.membersCount', { count: activeConversation?.memberCount ?? 0 })
      : convDisplay.subtitle;

    return (
      <view className="chat-thread-shell">
        <view className="chat-thread-header">
          <view className="chat-thread-header-left">
            <view
              className="chat-back-btn"
              bindtap={() => {
                setSelectedConversationId(null);
                setAddMembersOpen(false);
              }}
            >
              <text className="chat-back-text">{`← ${t('chat.backToList')}`}</text>
            </view>

            {isValidAvatarUrl(convDisplay.avatarUrl) ? (
              <image
                className="chat-avatar chat-avatar--sm"
                src={convDisplay.avatarUrl}
                mode="aspectFill"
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
            {isGroup && (
              <view
                className="chat-header-action-pill"
                bindtap={() => setAddMembersOpen((prev) => !prev)}
              >
                <text className="chat-header-action-text">{t('chat.addMembers')}</text>
              </view>
            )}
          </view>
        </view>

        {isGroup && addMembersOpen && (
          <view className="chat-inline-panel">
            <text className="chat-panel-label">{t('chat.selectMembers')}</text>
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
            <view className="chat-panel-actions">
              <view
                className="chat-secondary-btn"
                bindtap={() => {
                  setAddMembersOpen(false);
                  setAddMemberIds([]);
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

        <scroll-view className="chat-messages-scroll" scroll-orientation="vertical">
          <view className="chat-messages-list">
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
                const timeLabel = formatRelativeTime(msg.createdAt, t);
                const shared = msg.sharedPost;

                return (
                  <view
                    key={msg.id}
                    className={
                      isOwn ? 'chat-msg-row chat-msg-row--own' : 'chat-msg-row chat-msg-row--peer'
                    }
                  >
                    {!isOwn && <text className="chat-msg-sender">{senderName}</text>}

                    <view
                      className={
                        isOwn
                          ? 'chat-msg-body-row chat-msg-body-row--own'
                          : 'chat-msg-body-row chat-msg-body-row--peer'
                      }
                    >
                      {!isOwn &&
                        (isValidAvatarUrl(msg.sender.avatarUrl) ? (
                          <image
                            className="chat-avatar chat-avatar--xs chat-msg-avatar"
                            src={msg.sender.avatarUrl}
                            mode="aspectFill"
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

                            {isValidAvatarUrl(shared.image) && (
                              <image
                                className="chat-shared-post-image"
                                src={shared.image}
                                mode="aspectFill"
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

      <scroll-view className="screen-scroll" scroll-orientation="vertical">
        <view className="screen-container chat-list-container">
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

              <text className="chat-panel-label">{t('chat.selectMembers')}</text>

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
                    return (
                      <view
                        key={user.id}
                        className="chat-person-row"
                        bindtap={() => {
                          void handleStartDirectChat(user);
                        }}
                      >
                        {isValidAvatarUrl(user.avatarUrl) ? (
                          <image
                            className="chat-avatar chat-avatar--sm"
                            src={user.avatarUrl}
                            mode="aspectFill"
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
                const display = resolveConversationDisplay(conv);
                const isGroup = conv.kind === 'group';
                const timeLabel = formatRelativeTime(conv.lastMessageAt || conv.updatedAt, t);
                const unreadText = conv.unreadCount > 99 ? '99+' : String(conv.unreadCount);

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
                      if (conv.unreadCount > 0) {
                        void markChatRead(conv.id);
                      }
                    }}
                  >
                    {isValidAvatarUrl(display.avatarUrl) ? (
                      <image
                        className="chat-avatar"
                        src={display.avatarUrl}
                        mode="aspectFill"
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
