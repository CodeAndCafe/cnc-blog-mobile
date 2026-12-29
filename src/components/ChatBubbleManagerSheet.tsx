import { useCallback, useEffect, useMemo, useRef, useState } from '@lynx-js/react';

import { resolveMediaUrl } from '../api/client';
import { useApp } from '../store/AppContext';
import {
  sortConversationsForBubblePicker,
  useOptionalChatBubble,
} from '../store/ChatBubbleContext';
import type { IChatConversation } from '../types/models';
import { getAuthorInitials } from '../utils/time';
import { LynxInput } from './LynxInput';
import { NavIcon } from './NavIcons';
import './ChatBubbleManagerSheet.scss';

type BubblePickerFilter = 'all' | 'direct' | 'group';

const DISMISS_SWIPE_THRESHOLD_PX = 72;
const FEEDBACK_DURATION_MS = 4000;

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

function resolvePickerDisplay(
  conv: IChatConversation,
  defaultGroupTitle: string,
  defaultDirectTitle: string,
): { title: string; subtitle: string; avatarUrl: string; initials: string } {
  if (conv.kind === 'group') {
    const title = conv.title?.trim() || defaultGroupTitle;
    return {
      title,
      subtitle: '',
      avatarUrl: resolveMediaUrl(conv.avatarUrl) || '',
      initials: getAuthorInitials(title, 'GR'),
    };
  }
  const peer = conv.peerUser;
  const title = conv.title?.trim() || peer?.fullName?.trim() || peer?.username?.trim() || defaultDirectTitle;
  return {
    title,
    subtitle: peer?.username ? `@${peer.username}` : '',
    avatarUrl: resolveMediaUrl(peer?.avatarUrl) || '',
    initials: getAuthorInitials(peer?.fullName || title, peer?.username || 'U'),
  };
}

export function ChatBubbleManagerSheet() {
  if (__MAIN_THREAD__) return null;
  const {
    t,
    auth,
    isBubbleMode,
    chatConversations,
    chatLoading,
    presenceByUserId,
    refreshChatConversations,
    registerBackHandler,
    navigateAuth,
  } = useApp();
  const chatBubble = useOptionalChatBubble();

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filter, setFilter] = useState<BubblePickerFilter>('all');
  const [failedAvatars, setFailedAvatars] = useState<Record<string, boolean>>({});
  const [busyConvId, setBusyConvId] = useState<string | null>(null);
  const [closingAll, setClosingAll] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragStartYRef = useRef<number | null>(null);
  const dragOffsetRef = useRef<number>(0);

  const isOpen = Boolean(chatBubble?.bubbleManagerOpen) && !isBubbleMode;
  const closeBubbleManager = chatBubble?.closeBubbleManager;
  const refreshActiveBubbleIds = chatBubble?.refreshActiveBubbleIds;
  const refreshNativeBubbleStatus = chatBubble?.refreshNativeBubbleStatus;

  const showFeedback = useCallback((message: string) => {
    if (feedbackTimerRef.current !== null) {
      clearTimeout(feedbackTimerRef.current);
    }
    setFeedback(message);
    feedbackTimerRef.current = setTimeout(() => {
      setFeedback(null);
      feedbackTimerRef.current = null;
    }, FEEDBACK_DURATION_MS);
  }, []);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen || !closeBubbleManager) {
      return;
    }
    return registerBackHandler('chat-bubble-manager-sheet', 45, () => {
      closeBubbleManager();
      return true;
    });
  }, [closeBubbleManager, isOpen, registerBackHandler]);

  useEffect(() => {
    if (!isOpen) {
      setSearchQuery('');
      setFilter('all');
      setFeedback(null);
      setBusyConvId(null);
      setClosingAll(false);
      return;
    }
    void refreshNativeBubbleStatus?.();
    void refreshActiveBubbleIds?.();
    if (auth.isLoggedIn && chatConversations.length === 0 && !chatLoading) {
      void refreshChatConversations();
    }
  }, [
    auth.isLoggedIn,
    chatConversations.length,
    chatLoading,
    isOpen,
    refreshActiveBubbleIds,
    refreshChatConversations,
    refreshNativeBubbleStatus,
  ]);

  const handleGrabberTouchStart = useCallback((e: TouchLikeEvent) => {
    const y = getTouchY(e);
    if (y !== null) {
      dragStartYRef.current = y;
      dragOffsetRef.current = 0;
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
    dragOffsetRef.current = Math.max(0, y - dragStartYRef.current);
  }, []);

  const handleGrabberTouchEnd = useCallback(() => {
    const shouldDismiss = dragOffsetRef.current > DISMISS_SWIPE_THRESHOLD_PX;
    dragStartYRef.current = null;
    dragOffsetRef.current = 0;
    if (shouldDismiss) {
      closeBubbleManager?.();
    }
  }, [closeBubbleManager]);

  const activeBubbleIds = chatBubble?.activeBubbleIds ?? [];
  const maxActiveBubbles = chatBubble?.maxActiveBubbles ?? 3;
  const selectedIds = chatBubble?.preferences.selectedConversationIds ?? [];
  const nativeStatus = chatBubble?.nativeBubbleStatus;

  const activeBubbleSet = useMemo(() => new Set(activeBubbleIds), [activeBubbleIds]);
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const conversationById = useMemo(() => {
    const map = new Map<string, IChatConversation>();
    for (const conv of chatConversations) {
      map.set(conv.id, conv);
    }
    return map;
  }, [chatConversations]);

  const sortedAndFilteredConversations = useMemo(() => {
    const sorted = sortConversationsForBubblePicker(
      chatConversations,
      activeBubbleIds,
      selectedIds,
    );
    const query = searchQuery.trim().toLowerCase();
    return sorted.filter((conv) => {
      if (filter === 'direct' && conv.kind !== 'direct') {
        return false;
      }
      if (filter === 'group' && conv.kind !== 'group') {
        return false;
      }
      if (!query) {
        return true;
      }
      const haystack = [
        conv.title,
        conv.peerUser?.fullName ?? '',
        conv.peerUser?.username ?? '',
        ...conv.members.map((m) => `${m.nickname ?? ''} ${m.fullName} ${m.username}`),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [activeBubbleIds, chatConversations, filter, searchQuery, selectedIds]);

  const directCount = useMemo(
    () => chatConversations.filter((c) => c.kind === 'direct').length,
    [chatConversations],
  );
  const groupCount = useMemo(
    () => chatConversations.filter((c) => c.kind === 'group').length,
    [chatConversations],
  );

  const handleToggleBubble = useCallback(
    async (convId: string) => {
      if (!chatBubble || !convId || busyConvId) {
        return;
      }
      const isCurrentlyActive = activeBubbleSet.has(convId);
      setBusyConvId(convId);
      try {
        if (isCurrentlyActive) {
          const dismissed = await chatBubble.dismissSystemBubble(convId);
          if (dismissed) {
            showFeedback(t('chatBubble.closeBubbleSuccess'));
          }
          return;
        }
        const willReplaceOldest = activeBubbleIds.length >= maxActiveBubbles;
        const result = await chatBubble.openNativeBubble(convId);
        if (result === 'opened') {
          showFeedback(
            willReplaceOldest
              ? t('chatBubble.openBubbleReplacedOldest')
              : t('chatBubble.openBubbleSuccess'),
          );
        } else if (result === 'needs_notification_permission') {
          showFeedback(t('chatBubble.openBubbleNeedsNotification'));
        } else if (result === 'needs_bubble_setting') {
          showFeedback(t('chatBubble.openBubbleNeedsSetting'));
        }
      } finally {
        setBusyConvId(null);
      }
    },
    [activeBubbleIds.length, activeBubbleSet, busyConvId, chatBubble, maxActiveBubbles, showFeedback, t],
  );

  const handleDismissSingleChip = useCallback(
    async (convId: string) => {
      if (!chatBubble || !convId || busyConvId) {
        return;
      }
      setBusyConvId(convId);
      try {
        const dismissed = await chatBubble.dismissSystemBubble(convId);
        if (dismissed) {
          showFeedback(t('chatBubble.closeBubbleSuccess'));
        }
      } finally {
        setBusyConvId(null);
      }
    },
    [busyConvId, chatBubble, showFeedback, t],
  );

  const handleDismissAll = useCallback(async () => {
    if (!chatBubble || closingAll || activeBubbleIds.length === 0) {
      return;
    }
    setClosingAll(true);
    try {
      const dismissed = await chatBubble.dismissAllSystemBubbles();
      if (dismissed) {
        showFeedback(t('chatBubble.managerClosedAllFeedback'));
      }
    } finally {
      setClosingAll(false);
    }
  }, [activeBubbleIds.length, chatBubble, closingAll, showFeedback, t]);

  if (!isOpen || !chatBubble || !nativeStatus) {
    return null;
  }

  const primaryIconColor = 'var(--color-01)';
  const mutedIconColor = 'var(--ink-muted)';
  const notifGranted = nativeStatus.permissionGranted && nativeStatus.notificationsEnabled;
  const bubblesAllowed = nativeStatus.bubblesAllowed;
  const isSelectedMode = nativeStatus.bubblePreference === 'selected';

  return (
    <view className="chat-sheet-overlay bubble-manager-overlay">
      <view className="chat-sheet-backdrop" bindtap={chatBubble.closeBubbleManager} />
      <view className="chat-sheet-card bubble-manager-card" catchtap={() => {}}>
        <view
          className="chat-sheet-grabber-area"
          bindtouchstart={handleGrabberTouchStart}
          bindtouchmove={handleGrabberTouchMove}
          bindtouchend={handleGrabberTouchEnd}
        >
          <view className="chat-sheet-grabber" />
        </view>

        <view className="chat-sheet-header">
          <view className="bubble-manager-header-meta">
            <text className="chat-sheet-title" text-maxline="1">
              {t('chatBubble.managerTitle')}
            </text>
            <text className="bubble-manager-header-sub" text-maxline="1">
              {t('chatBubble.managerMaxHint', { max: maxActiveBubbles })}
            </text>
          </view>
          <view
            className="chat-sheet-close-btn"
            accessibility-element={true}
            accessibility-label={t('header.close')}
            accessibility-traits="button"
            bindtap={chatBubble.closeBubbleManager}
          >
            <NavIcon name="close" size={18} color={primaryIconColor} />
          </view>
        </view>

        <scroll-view className="chat-sheet-scroll" scroll-orientation="vertical">
          <view className="bubble-manager-body">
            {/* Active bubbles summary strip */}
            <view className="bubble-manager-summary-card">
              <view className="bubble-manager-summary-top">
                <view className="bubble-manager-summary-title-row">
                  <NavIcon
                    name="bubble"
                    size={16}
                    color={activeBubbleIds.length > 0 ? 'var(--accent-ink)' : mutedIconColor}
                    filled={activeBubbleIds.length > 0}
                  />
                  <text className="bubble-manager-summary-label" text-maxline="1">
                    {t('chatBubble.managerActiveSummary', {
                      active: activeBubbleIds.length,
                      max: maxActiveBubbles,
                    })}
                  </text>
                </view>
                {activeBubbleIds.length > 0 && (
                  <view
                    className={
                      closingAll
                        ? 'bubble-manager-clear-all-btn bubble-manager-btn--disabled'
                        : 'bubble-manager-clear-all-btn'
                    }
                    accessibility-element={true}
                    accessibility-label={t('chatBubble.managerCloseAll')}
                    accessibility-traits="button"
                    bindtap={() => {
                      void handleDismissAll();
                    }}
                  >
                    <text className="bubble-manager-clear-all-text" text-maxline="1">
                      {t('chatBubble.managerCloseAll')}
                    </text>
                  </view>
                )}
              </view>

              {activeBubbleIds.length === 0 ? (
                <text className="bubble-manager-empty-active-text">
                  {t('chatBubble.managerNoActiveHint')}
                </text>
              ) : (
                <view className="bubble-manager-chips-row">
                  {activeBubbleIds.map((convId) => {
                    const conv = conversationById.get(convId);
                    const display = conv
                      ? resolvePickerDisplay(
                          conv,
                          t('chat.groupChatDefault'),
                          t('chat.directChatDefault'),
                        )
                      : {
                          title: t('chat.title'),
                          subtitle: '',
                          avatarUrl: '',
                          initials: 'CH',
                        };
                    const isGroup = conv?.kind === 'group';
                    const isChipPeerOnline = Boolean(
                      !isGroup &&
                        conv?.peerUser &&
                        (presenceByUserId[conv.peerUser.id]?.isOnline ?? conv.peerUser.isOnline),
                    );
                    const chipAvatarKey = `bm-chip-${convId}-${display.avatarUrl}`;
                    return (
                      <view key={`bm-chip-${convId}`} className="bubble-manager-active-chip">
                        <view className="bubble-manager-avatar-wrap">
                          {display.avatarUrl && !failedAvatars[chipAvatarKey] ? (
                            <image
                              className="bubble-manager-chip-avatar"
                              src={display.avatarUrl}
                              mode="aspectFill"
                              binderror={() =>
                                setFailedAvatars((prev) =>
                                  prev[chipAvatarKey] ? prev : { ...prev, [chipAvatarKey]: true },
                                )
                              }
                            />
                          ) : (
                            <view
                              className={
                                isGroup
                                  ? 'bubble-manager-chip-avatar bubble-manager-chip-avatar--group'
                                  : 'bubble-manager-chip-avatar bubble-manager-chip-avatar--fallback'
                              }
                            >
                              <text className="bubble-manager-chip-avatar-text">
                                {display.initials}
                              </text>
                            </view>
                          )}
                          {isChipPeerOnline && (
                            <view
                              className="bubble-manager-online-dot bubble-manager-online-dot--chip"
                              accessibility-label={t('chat.onlineA11y')}
                            />
                          )}
                        </view>
                        <text className="bubble-manager-chip-name" text-maxline="1">
                          {display.title}
                        </text>
                        <view
                          className="bubble-manager-chip-remove"
                          accessibility-element={true}
                          accessibility-label={`${t('chatBubble.closeWindow')} ${display.title}`}
                          accessibility-traits="button"
                          bindtap={() => {
                            void handleDismissSingleChip(convId);
                          }}
                        >
                          <NavIcon name="close" size={13} color={mutedIconColor} />
                        </view>
                      </view>
                    );
                  })}
                </view>
              )}
            </view>

            {/* Permission / Android Bubble Settings helper banner if not ready */}
            {(!notifGranted || !bubblesAllowed) && (
              <view className="bubble-manager-setup-card">
                <text className="bubble-manager-setup-text">
                  {!notifGranted
                    ? t('chatBubble.openBubbleNeedsNotification')
                    : t('chatBubble.openBubbleNeedsSetting')}
                </text>
                <view
                  className="btn-primary bubble-manager-setup-btn"
                  accessibility-element={true}
                  accessibility-label={
                    !notifGranted
                      ? t('chatBubble.grantNotificationPermissionBtn')
                      : t('chatBubble.openBubbleSettingsBtn')
                  }
                  accessibility-traits="button"
                  bindtap={() => {
                    if (!notifGranted) {
                      void chatBubble.requestNativeNotificationPermission();
                    } else {
                      void chatBubble.openNativeBubbleSettings();
                    }
                  }}
                >
                  <text className="btn-primary-text" text-maxline="1">
                    {!notifGranted
                      ? t('chatBubble.grantNotificationPermissionBtn')
                      : t('chatBubble.openBubbleSettingsBtn')}
                  </text>
                </view>
              </view>
            )}

            {!!feedback && (
              <view className="status-banner bubble-manager-feedback-banner">
                <text className="status-banner-text">{feedback}</text>
              </view>
            )}

            {!auth.isLoggedIn ? (
              <view className="bubble-manager-empty-box">
                <text className="muted-text">{t('chat.loginRequired')}</text>
                <view
                  className="btn-primary bubble-manager-login-btn"
                  accessibility-element={true}
                  accessibility-label={t('chat.signInAction')}
                  accessibility-traits="button"
                  bindtap={() => {
                    chatBubble.closeBubbleManager();
                    navigateAuth('login');
                  }}
                >
                  <text className="btn-primary-text">{t('chat.signInAction')}</text>
                </view>
              </view>
            ) : (
              <>
                <LynxInput
                  id="bubble-manager-search"
                  variant="glass-pill"
                  leadingIcon="search"
                  value={searchQuery}
                  onChange={setSearchQuery}
                  placeholder={t('chatBubble.managerSearchPlaceholder')}
                  confirmType="search"
                  clearable
                />

                <view className="bubble-manager-filter-row">
                  <view
                    className={
                      filter === 'all'
                        ? 'bubble-manager-filter-pill bubble-manager-filter-pill--active'
                        : 'bubble-manager-filter-pill'
                    }
                    accessibility-element={true}
                    accessibility-label={t('chatBubble.managerFilterAll')}
                    accessibility-traits={filter === 'all' ? 'selected' : 'button'}
                    bindtap={() => setFilter('all')}
                  >
                    <text
                      className={
                        filter === 'all'
                          ? 'bubble-manager-filter-text bubble-manager-filter-text--active'
                          : 'bubble-manager-filter-text'
                      }
                    >
                      {t('chatBubble.managerFilterAll')}
                    </text>
                  </view>

                  <view
                    className={
                      filter === 'direct'
                        ? 'bubble-manager-filter-pill bubble-manager-filter-pill--active'
                        : 'bubble-manager-filter-pill'
                    }
                    accessibility-element={true}
                    accessibility-label={t('chatBubble.managerFilterDirect')}
                    accessibility-traits={filter === 'direct' ? 'selected' : 'button'}
                    bindtap={() => setFilter('direct')}
                  >
                    <text
                      className={
                        filter === 'direct'
                          ? 'bubble-manager-filter-text bubble-manager-filter-text--active'
                          : 'bubble-manager-filter-text'
                      }
                    >
                      {directCount > 0
                        ? `${t('chatBubble.managerFilterDirect')} (${directCount})`
                        : t('chatBubble.managerFilterDirect')}
                    </text>
                  </view>

                  <view
                    className={
                      filter === 'group'
                        ? 'bubble-manager-filter-pill bubble-manager-filter-pill--active'
                        : 'bubble-manager-filter-pill'
                    }
                    accessibility-element={true}
                    accessibility-label={t('chatBubble.managerFilterGroup')}
                    accessibility-traits={filter === 'group' ? 'selected' : 'button'}
                    bindtap={() => setFilter('group')}
                  >
                    <text
                      className={
                        filter === 'group'
                          ? 'bubble-manager-filter-text bubble-manager-filter-text--active'
                          : 'bubble-manager-filter-text'
                      }
                    >
                      {groupCount > 0
                        ? `${t('chatBubble.managerFilterGroup')} (${groupCount})`
                        : t('chatBubble.managerFilterGroup')}
                    </text>
                  </view>
                </view>

                {isSelectedMode && (
                  <view className="bubble-manager-selected-hint-row">
                    <NavIcon name="star" size={14} color="var(--accent-ink)" filled />
                    <text className="bubble-manager-selected-hint-text">
                      {t('chatBubble.managerSelectedHint')}
                    </text>
                  </view>
                )}

                {chatLoading && chatConversations.length === 0 ? (
                  <view className="bubble-manager-empty-box">
                    <text className="muted-text">{t('chat.loadingConversations')}</text>
                  </view>
                ) : sortedAndFilteredConversations.length === 0 ? (
                  <view className="bubble-manager-empty-box">
                    <text className="muted-text">{t('chatBubble.managerEmptyList')}</text>
                  </view>
                ) : (
                  <view className="bubble-manager-list">
                    {sortedAndFilteredConversations.map((conv) => {
                      const isGroup = conv.kind === 'group';
                      const display = resolvePickerDisplay(
                        conv,
                        t('chat.groupChatDefault'),
                        t('chat.directChatDefault'),
                      );
                      const isActive = activeBubbleSet.has(conv.id);
                      const isAutoSelected = selectedIdSet.has(conv.id);
                      const isBusy = busyConvId === conv.id;
                      const avatarKey = `bm-row-${conv.id}-${display.avatarUrl}`;
                      const isPeerOnline = Boolean(
                        !isGroup &&
                          conv.peerUser &&
                          (presenceByUserId[conv.peerUser.id]?.isOnline ?? conv.peerUser.isOnline),
                      );
                      const subLabel = isGroup
                        ? t('chat.membersCount', { count: conv.memberCount })
                        : isPeerOnline
                          ? t('chat.onlineNow')
                          : display.subtitle || conv.lastMessagePreview || t('chat.direct');
                      const unreadText = conv.unreadCount > 99 ? '99+' : String(conv.unreadCount);

                      return (
                        <view
                          key={conv.id}
                          className={
                            isActive
                              ? 'bubble-manager-row bubble-manager-row--active'
                              : 'bubble-manager-row'
                          }
                        >
                          <view className="bubble-manager-avatar-wrap">
                            {display.avatarUrl && !failedAvatars[avatarKey] ? (
                              <image
                                className="bubble-manager-row-avatar"
                                src={display.avatarUrl}
                                mode="aspectFill"
                                binderror={() =>
                                  setFailedAvatars((prev) =>
                                    prev[avatarKey] ? prev : { ...prev, [avatarKey]: true },
                                  )
                                }
                              />
                            ) : (
                              <view
                                className={
                                  isGroup
                                    ? 'bubble-manager-row-avatar bubble-manager-row-avatar--group'
                                    : 'bubble-manager-row-avatar bubble-manager-row-avatar--fallback'
                                }
                              >
                                <text className="bubble-manager-row-avatar-text">
                                  {display.initials}
                                </text>
                              </view>
                            )}
                            {isPeerOnline && (
                              <view
                                className="bubble-manager-online-dot"
                                accessibility-label={t('chat.onlineA11y')}
                              />
                            )}
                          </view>

                          <view className="bubble-manager-row-meta">
                            <view className="bubble-manager-row-title-line">
                              <text className="bubble-manager-row-title" text-maxline="1">
                                {display.title}
                              </text>
                              {conv.unreadCount > 0 && (
                                <view className="bubble-manager-unread-badge">
                                  <text className="bubble-manager-unread-text">{unreadText}</text>
                                </view>
                              )}
                            </view>
                            <text
                              className={
                                isPeerOnline
                                  ? 'bubble-manager-row-sub bubble-manager-row-sub--online'
                                  : 'bubble-manager-row-sub'
                              }
                              text-maxline="1"
                            >
                              {subLabel}
                            </text>
                          </view>

                          <view className="bubble-manager-row-actions">
                            {isSelectedMode && (
                              <view
                                className={
                                  isAutoSelected
                                    ? 'bubble-manager-star-btn bubble-manager-star-btn--active'
                                    : 'bubble-manager-star-btn'
                                }
                                accessibility-element={true}
                                accessibility-label={
                                  isAutoSelected
                                    ? t('chatBubble.managerAutoPopOffAction')
                                    : t('chatBubble.managerAutoPopOnAction')
                                }
                                accessibility-traits={isAutoSelected ? 'selected' : 'button'}
                                bindtap={() => {
                                  chatBubble.toggleSelectedBubbleConversation(conv.id);
                                }}
                              >
                                <NavIcon
                                  name="star"
                                  size={16}
                                  color={isAutoSelected ? 'var(--accent-ink)' : mutedIconColor}
                                  filled={isAutoSelected}
                                />
                              </view>
                            )}

                            <view
                              className={[
                                'bubble-manager-toggle-btn',
                                isActive ? 'bubble-manager-toggle-btn--active' : '',
                                isBusy ? 'bubble-manager-btn--disabled' : '',
                              ]
                                .filter(Boolean)
                                .join(' ')}
                              accessibility-element={true}
                              accessibility-label={
                                isActive
                                  ? `${t('chatBubble.managerStatusOpen')} ${display.title}`
                                  : `${t('chatBubble.managerOpenBtn')} ${display.title}`
                              }
                              accessibility-traits={isActive ? 'selected' : 'button'}
                              bindtap={() => {
                                void handleToggleBubble(conv.id);
                              }}
                            >
                              <text
                                className={
                                  isActive
                                    ? 'bubble-manager-toggle-text bubble-manager-toggle-text--active'
                                    : 'bubble-manager-toggle-text'
                                }
                                text-maxline="1"
                              >
                                {isActive
                                  ? t('chatBubble.managerStatusOpen')
                                  : t('chatBubble.managerOpenBtn')}
                              </text>
                            </view>
                          </view>
                        </view>
                      );
                    })}
                  </view>
                )}
              </>
            )}
          </view>
        </scroll-view>
      </view>
    </view>
  );
}
