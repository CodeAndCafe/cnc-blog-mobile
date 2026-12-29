import { useCallback, useEffect, useMemo, useRef, useState } from '@lynx-js/react';

import { createGroupChat, forwardPostToChat, getChatUsers, resolveMediaUrl } from '../api/client';
import { useApp } from '../store/AppContext';
import type { IChatUserDirectory } from '../types/models';
import { resolveLocalizedPost } from '../utils/postLocalization';
import { getAuthorInitials } from '../utils/time';
import { BrandLogo } from './BrandLogo';
import { LynxInput } from './LynxInput';
import { NavIcon } from './NavIcons';
import './ForwardPostSheet.scss';

type TargetTab = 'groups' | 'direct';

const DISMISS_SWIPE_THRESHOLD_PX = 72;

interface TouchLikeEvent {
  touches?: Array<{ clientY?: number; pageY?: number }>;
  changedTouches?: Array<{ clientY?: number; pageY?: number }>;
  detail?: { y?: number };
}

function getTouchY(e: TouchLikeEvent): number | null {
  const firstTouch = e.touches?.[0] ?? e.changedTouches?.[0];
  if (typeof firstTouch?.clientY === 'number' && Number.isFinite(firstTouch.clientY)) {
    return firstTouch.clientY;
  }
  if (typeof firstTouch?.pageY === 'number' && Number.isFinite(firstTouch.pageY)) {
    return firstTouch.pageY;
  }
  if (typeof e.detail?.y === 'number' && Number.isFinite(e.detail.y)) {
    return e.detail.y;
  }
  return null;
}

export function ForwardPostSheet() {
  if (__MAIN_THREAD__) return null;
  const {
    t,
    locale,
    auth,
    chatConversations,
    forwardModalPost,
    forwardModalHint,
    closeForwardPost,
    registerBackHandler,
    upsertChatConversation,
    appendChatMessage,
    openChat,
  } = useApp();

  const [activeTab, setActiveTab] = useState<TargetTab>('groups');
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [caption, setCaption] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [thumbError, setThumbError] = useState<boolean>(false);
  const [failedGroupAvatars, setFailedGroupAvatars] = useState<Record<string, boolean>>({});
  const [dragOffsetY, setDragOffsetY] = useState<number>(0);

  const dragStartYRef = useRef<number | null>(null);
  const dragOffsetRef = useRef<number>(0);

  // Directory & inline group creator
  const [users, setUsers] = useState<IChatUserDirectory[]>([]);
  const [usersLoading, setUsersLoading] = useState<boolean>(false);
  const [creatingGroupOpen, setCreatingGroupOpen] = useState<boolean>(false);
  const [newGroupTitle, setNewGroupTitle] = useState<string>('');
  const [newGroupMemberIds, setNewGroupMemberIds] = useState<string[]>([]);
  const [creatingGroup, setCreatingGroup] = useState<boolean>(false);
  const [createGroupError, setCreateGroupError] = useState<string | null>(null);

  const post = forwardModalPost;

  useEffect(() => {
    if (!post || !auth.isLoggedIn) {
      setDragOffsetY(0);
      dragStartYRef.current = null;
      dragOffsetRef.current = 0;
      return;
    }
    return registerBackHandler('forward-post-sheet', 30, () => {
      closeForwardPost();
      return true;
    });
  }, [post, auth.isLoggedIn, registerBackHandler, closeForwardPost]);

  useEffect(() => {
    if (!post || !auth.token) {
      return;
    }
    setActiveTab('groups');
    setSelectedGroupIds([]);
    setSelectedUserIds([]);
    setCaption('');
    setSubmitError(null);
    setThumbError(false);
    setCreatingGroupOpen(false);
    setNewGroupTitle('');
    setNewGroupMemberIds([]);
    setCreateGroupError(null);
    setDragOffsetY(0);
    dragStartYRef.current = null;
    dragOffsetRef.current = 0;

    let cancelled = false;
    setUsersLoading(true);
    getChatUsers('', 20, auth.token)
      .then((res) => {
        if (!cancelled) {
          setUsers(res.users);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setUsers([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setUsersLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [post, auth.token]);

  const groupConversations = useMemo(
    () => chatConversations.filter((c) => c.kind === 'group'),
    [chatConversations],
  );

  const toggleGroup = useCallback((conversationId: string) => {
    setSelectedGroupIds((prev) =>
      prev.includes(conversationId)
        ? prev.filter((id) => id !== conversationId)
        : [...prev, conversationId],
    );
  }, []);

  const toggleUser = useCallback((userId: string) => {
    setSelectedUserIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  }, []);

  const toggleNewGroupMember = useCallback((userId: string) => {
    setNewGroupMemberIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  }, []);

  const handleGrabberTouchStart = useCallback((e: TouchLikeEvent) => {
    const y = getTouchY(e);
    if (y !== null) {
      dragStartYRef.current = y;
      dragOffsetRef.current = 0;
      setDragOffsetY(0);
    }
  }, []);

  const handleGrabberTouchMove = useCallback((e: TouchLikeEvent) => {
    if (dragStartYRef.current === null) {
      return;
    }
    const y = getTouchY(e);
    if (y === null) {
      return;
    }
    const delta = Math.max(0, y - dragStartYRef.current);
    dragOffsetRef.current = delta;
    setDragOffsetY(delta);
  }, []);

  const handleGrabberTouchEnd = useCallback(() => {
    const shouldDismiss = dragOffsetRef.current > DISMISS_SWIPE_THRESHOLD_PX;
    dragStartYRef.current = null;
    dragOffsetRef.current = 0;
    setDragOffsetY(0);
    if (shouldDismiss) {
      closeForwardPost();
    }
  }, [closeForwardPost]);

  const handleInlineCreateGroup = useCallback(async () => {
    if (!auth.token || creatingGroup) {
      return;
    }
    const trimmed = newGroupTitle.trim();
    if (!trimmed) {
      setCreateGroupError(t('chat.validationGroupTitle'));
      return;
    }
    if (newGroupMemberIds.length === 0) {
      setCreateGroupError(t('chat.validationGroupMembers'));
      return;
    }

    setCreatingGroup(true);
    setCreateGroupError(null);
    try {
      const res = await createGroupChat(trimmed, newGroupMemberIds, auth.token);
      if (res.conversation.id) {
        upsertChatConversation(res.conversation);
        setSelectedGroupIds((prev) =>
          prev.includes(res.conversation.id) ? prev : [...prev, res.conversation.id],
        );
        setNewGroupTitle('');
        setNewGroupMemberIds([]);
        setCreatingGroupOpen(false);
      }
    } catch (err: unknown) {
      setCreateGroupError(err instanceof Error && err.message ? err.message : t('common.error'));
    } finally {
      setCreatingGroup(false);
    }
  }, [
    auth.token,
    creatingGroup,
    newGroupTitle,
    newGroupMemberIds,
    t,
    upsertChatConversation,
  ]);

  const totalSelected = selectedGroupIds.length + selectedUserIds.length;

  const handleSubmitForward = useCallback(async () => {
    if (!post || !auth.token || totalSelected === 0 || submitting) {
      return;
    }
    const postRef = post.id || post._id || post.slug;
    if (!postRef) {
      setSubmitError(t('chat.forwardError'));
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await forwardPostToChat(
        {
          postRef,
          conversationIds: selectedGroupIds.length > 0 ? selectedGroupIds : undefined,
          recipientUserIds: selectedUserIds.length > 0 ? selectedUserIds : undefined,
          content: caption.trim() || undefined,
        },
        auth.token,
      );
      for (const conv of res.conversations) {
        upsertChatConversation(conv);
      }
      for (const msg of res.messages) {
        appendChatMessage(msg.conversationId, msg);
      }
      const targetConvId = res.conversations[0]?.id ?? selectedGroupIds[0];
      closeForwardPost();
      openChat(targetConvId);
    } catch (err: unknown) {
      setSubmitError(err instanceof Error && err.message ? err.message : t('chat.forwardError'));
    } finally {
      setSubmitting(false);
    }
  }, [
    post,
    auth.token,
    totalSelected,
    submitting,
    selectedGroupIds,
    selectedUserIds,
    caption,
    t,
    upsertChatConversation,
    appendChatMessage,
    closeForwardPost,
    openChat,
  ]);

  if (!post || !auth.isLoggedIn) {
    return null;
  }

  const localizedPost = resolveLocalizedPost(post, locale);
  const authorDisplay =
    post.authorProfile?.fullName || post.authorProfile?.username || post.author || '';
  const resolvedThumb = resolveMediaUrl(post.image);
  const closeIconColor = 'var(--color-01)';

  return (
    <view className="forward-sheet-overlay">
      <view
        className="forward-sheet-backdrop"
        accessibility-element={true}
        accessibility-label={t('header.close')}
        accessibility-traits="button"
        bindtap={closeForwardPost}
      />

      <view
        className="forward-sheet-card"
        style={
          dragOffsetY > 0
            ? { transform: `translateY(${Math.min(dragOffsetY, 320)}px)` }
            : undefined
        }
        catchtap={() => {}}
      >
        <view
          className="forward-sheet-grabber-hit"
          bindtouchstart={handleGrabberTouchStart}
          bindtouchmove={handleGrabberTouchMove}
          bindtouchend={handleGrabberTouchEnd}
          bindtouchcancel={handleGrabberTouchEnd}
        >
          <view className="forward-sheet-grabber" />
        </view>

        <view className="forward-sheet-header">
          <text className="forward-sheet-title" text-maxline="1">
            {t('chat.forwardTitle')}
          </text>
          <view
            className="forward-sheet-close"
            accessibility-element={true}
            accessibility-label={t('header.close')}
            accessibility-traits="button"
            bindtap={closeForwardPost}
          >
            <NavIcon name="close" size={18} color={closeIconColor} />
          </view>
        </view>

        <scroll-view className="forward-sheet-body" scroll-orientation="vertical">
          <view className="forward-sheet-content">
            {!!forwardModalHint && (
              <view className="status-banner forward-sheet-hint-banner">
                <text className="status-banner-text">{forwardModalHint}</text>
              </view>
            )}

            <view className="forward-post-preview">
              {resolvedThumb && !thumbError ? (
                <image
                  className="forward-post-thumb"
                  src={resolvedThumb}
                  mode="aspectFill"
                  binderror={() => setThumbError(true)}
                />
              ) : (
                <view className="forward-post-thumb forward-post-thumb--fallback">
                  <BrandLogo variant="badge" compact />
                </view>
              )}
              <view className="forward-post-preview-meta">
                <text className="forward-post-preview-title" text-maxline="2">
                  {localizedPost?.title || post.title}
                </text>
                {!!(localizedPost?.description || post.description) && (
                  <text className="forward-post-preview-desc" text-maxline="1">
                    {localizedPost?.description || post.description}
                  </text>
                )}
                {!!authorDisplay && (
                  <text className="forward-post-preview-author" text-maxline="1">
                    {authorDisplay}
                  </text>
                )}
              </view>
            </view>

            <view className="forward-tabs-row">
              <view
                className={
                  activeTab === 'groups'
                    ? 'forward-tab-pill forward-tab-pill--active'
                    : 'forward-tab-pill'
                }
                accessibility-element={true}
                accessibility-label={`${t('chat.groups')} (${groupConversations.length})`}
                accessibility-traits={activeTab === 'groups' ? 'selected' : 'button'}
                bindtap={() => setActiveTab('groups')}
              >
                <text
                  className={
                    activeTab === 'groups'
                      ? 'forward-tab-text forward-tab-text--active'
                      : 'forward-tab-text'
                  }
                  text-maxline="1"
                >
                  {`${t('chat.groups')} (${groupConversations.length})`}
                </text>
              </view>

              <view
                className={
                  activeTab === 'direct'
                    ? 'forward-tab-pill forward-tab-pill--active'
                    : 'forward-tab-pill'
                }
                accessibility-element={true}
                accessibility-label={t('chat.direct')}
                accessibility-traits={activeTab === 'direct' ? 'selected' : 'button'}
                bindtap={() => setActiveTab('direct')}
              >
                <text
                  className={
                    activeTab === 'direct'
                      ? 'forward-tab-text forward-tab-text--active'
                      : 'forward-tab-text'
                  }
                  text-maxline="1"
                >
                  {t('chat.direct')}
                </text>
              </view>
            </view>

            {activeTab === 'groups' ? (
              <view className="forward-target-section">
                {groupConversations.length === 0 ? (
                  <text className="muted-text">{t('chat.forwardNoGroups')}</text>
                ) : (
                  <view className="forward-target-list">
                    {groupConversations.map((group) => {
                      const checked = selectedGroupIds.includes(group.id);
                      const groupAvatar = resolveMediaUrl(group.avatarUrl);
                      const groupAvatarKey = `${group.id}-${groupAvatar}`;
                      const groupInitials = getAuthorInitials(group.title, 'GR');
                      return (
                        <view
                          key={group.id}
                          className={
                            checked
                              ? 'forward-target-row forward-target-row--checked'
                              : 'forward-target-row'
                          }
                          accessibility-element={true}
                          accessibility-label={group.title}
                          accessibility-traits={checked ? 'selected' : 'button'}
                          bindtap={() => toggleGroup(group.id)}
                        >
                          <view
                            className={
                              checked
                                ? 'forward-target-check forward-target-check--checked'
                                : 'forward-target-check'
                            }
                          >
                            {checked && <NavIcon name="check" size={13} color="#ffffff" />}
                          </view>
                          {groupAvatar && !failedGroupAvatars[groupAvatarKey] ? (
                            <image
                              className="forward-target-avatar"
                              src={groupAvatar}
                              mode="aspectFill"
                              binderror={() =>
                                setFailedGroupAvatars((prev) =>
                                  prev[groupAvatarKey] ? prev : { ...prev, [groupAvatarKey]: true },
                                )
                              }
                            />
                          ) : (
                            <view className="forward-target-avatar forward-target-avatar--group">
                              <text className="forward-target-avatar-text">{groupInitials}</text>
                            </view>
                          )}
                          <view className="forward-target-info">
                            <text className="forward-target-name" text-maxline="1">
                              {group.title}
                            </text>
                            <text className="forward-target-sub" text-maxline="1">
                              {t('chat.membersCount', { count: group.memberCount })}
                            </text>
                          </view>
                        </view>
                      );
                    })}
                  </view>
                )}

                <view
                  className="forward-new-group-toggle"
                  accessibility-element={true}
                  accessibility-label={t('chat.newGroup')}
                  accessibility-traits="button"
                  bindtap={() => {
                    setCreatingGroupOpen((prev) => !prev);
                    setCreateGroupError(null);
                  }}
                >
                  <text className="forward-new-group-toggle-text">{t('chat.newGroup')}</text>
                </view>

                {creatingGroupOpen && (
                  <view className="forward-inline-group-box">
                    <LynxInput
                      id="forward-new-group-name"
                      value={newGroupTitle}
                      onChange={setNewGroupTitle}
                      placeholder={t('chat.groupNamePlaceholder')}
                      maxLength={80}
                      clearable
                    />

                    <text className="forward-field-label">{t('chat.selectMembers')}</text>

                    {usersLoading && users.length === 0 ? (
                      <text className="muted-text">{t('common.loading')}</text>
                    ) : (
                      <view className="forward-member-chips">
                        {users.map((u) => {
                          const picked = newGroupMemberIds.includes(u.id);
                          const displayName = u.fullName || `@${u.username}`;
                          return (
                            <view
                              key={u.id}
                              className={
                                picked
                                  ? 'forward-member-chip forward-member-chip--picked'
                                  : 'forward-member-chip'
                              }
                              accessibility-element={true}
                              accessibility-label={displayName}
                              accessibility-traits={picked ? 'selected' : 'button'}
                              bindtap={() => toggleNewGroupMember(u.id)}
                            >
                              <view
                                className={
                                  picked
                                    ? 'forward-chip-check forward-chip-check--picked'
                                    : 'forward-chip-check'
                                }
                              >
                                {picked && <NavIcon name="check" size={11} color="#ffffff" />}
                              </view>
                              <text className="forward-member-chip-text" text-maxline="1">
                                {displayName}
                              </text>
                            </view>
                          );
                        })}
                      </view>
                    )}

                    {!!createGroupError && (
                      <view className="status-banner status-banner--error">
                        <text className="status-banner-text status-banner-text--error">
                          {createGroupError}
                        </text>
                      </view>
                    )}

                    <view
                      className={
                        creatingGroup
                          ? 'btn-primary forward-create-btn btn-primary--disabled'
                          : 'btn-primary forward-create-btn'
                      }
                      accessibility-element={true}
                      accessibility-label={t('chat.createGroup')}
                      accessibility-traits={creatingGroup ? 'disabled' : 'button'}
                      bindtap={() => {
                        void handleInlineCreateGroup();
                      }}
                    >
                      <text className="btn-primary-text">
                        {creatingGroup ? t('chat.creatingGroup') : t('chat.createGroup')}
                      </text>
                    </view>
                  </view>
                )}
              </view>
            ) : (
              <view className="forward-target-section">
                {usersLoading && users.length === 0 ? (
                  <text className="muted-text">{t('common.loading')}</text>
                ) : users.length === 0 ? (
                  <text className="muted-text">{t('common.empty')}</text>
                ) : (
                  <view className="forward-target-list">
                    {users.map((user) => {
                      const checked = selectedUserIds.includes(user.id);
                      const displayName = user.fullName || user.username;
                      return (
                        <view
                          key={user.id}
                          className={
                            checked
                              ? 'forward-target-row forward-target-row--checked'
                              : 'forward-target-row'
                          }
                          accessibility-element={true}
                          accessibility-label={displayName}
                          accessibility-traits={checked ? 'selected' : 'button'}
                          bindtap={() => toggleUser(user.id)}
                        >
                          <view
                            className={
                              checked
                                ? 'forward-target-check forward-target-check--checked'
                                : 'forward-target-check'
                            }
                          >
                            {checked && <NavIcon name="check" size={13} color="#ffffff" />}
                          </view>
                          <view className="forward-target-info">
                            <text className="forward-target-name" text-maxline="1">
                              {displayName}
                            </text>
                            <text className="forward-target-sub" text-maxline="1">
                              {`@${user.username}`}
                            </text>
                          </view>
                        </view>
                      );
                    })}
                  </view>
                )}
              </view>
            )}

            <LynxInput
              id="forward-caption-input"
              value={caption}
              onChange={setCaption}
              placeholder={t('chat.forwardHintPlaceholder')}
              maxLength={1000}
              clearable
            />

            {!!submitError && (
              <view className="status-banner status-banner--error">
                <text className="status-banner-text status-banner-text--error">{submitError}</text>
              </view>
            )}
          </view>
        </scroll-view>

        <view className="forward-sheet-footer">
          <view
            className="btn-outline forward-cancel-btn"
            accessibility-element={true}
            accessibility-label={t('common.cancel')}
            accessibility-traits="button"
            bindtap={closeForwardPost}
          >
            <text className="btn-outline-text">{t('common.cancel')}</text>
          </view>

          <view
            className={
              totalSelected === 0 || submitting
                ? 'btn-primary forward-submit-btn btn-primary--disabled'
                : 'btn-primary forward-submit-btn'
            }
            accessibility-element={true}
            accessibility-label={t('chat.forwardSend')}
            accessibility-traits={totalSelected === 0 || submitting ? 'disabled' : 'button'}
            bindtap={() => {
              void handleSubmitForward();
            }}
          >
            <text className="btn-primary-text">
              {submitting
                ? t('chat.forwarding')
                : totalSelected > 0
                  ? `${t('chat.forwardSend')} (${totalSelected})`
                  : t('chat.forwardSend')}
            </text>
          </view>
        </view>
      </view>
    </view>
  );
}
