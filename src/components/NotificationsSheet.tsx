import { useCallback, useEffect, useMemo, useRef, useState } from '@lynx-js/react';

import { resolveMediaUrl } from '../api/client';
import { useApp } from '../store/AppContext';
import type { INotificationItem, NotificationKind } from '../types/models';
import { formatRelativeTime, getAuthorInitials, type TranslateFn } from '../utils/time';
import { NavIcon, type NavIconName } from './NavIcons';
import './NotificationsSheet.scss';

type FilterTab = 'all' | 'unread';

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

export function formatNotificationSummary(item: INotificationItem, t: TranslateFn): string {
  const actor = item.actor.fullName || item.actor.username || 'User';
  switch (item.kind) {
    case 'reply':
      return t('notifications.kindReply', { actor });
    case 'mention':
      return t('notifications.kindMention', { actor });
    case 'comment_like':
      return t('notifications.kindCommentLike', { actor });
    case 'post_comment':
    default:
      return t('notifications.kindPostComment', { actor });
  }
}

export function getNotificationKindBadgeMeta(kind: NotificationKind): {
  icon: NavIconName;
  modifier: string;
} {
  switch (kind) {
    case 'reply':
      return { icon: 'reply', modifier: 'notif-kind-badge--reply' };
    case 'mention':
      return { icon: 'mention', modifier: 'notif-kind-badge--mention' };
    case 'comment_like':
      return { icon: 'heart-filled', modifier: 'notif-kind-badge--like' };
    case 'post_comment':
    default:
      return { icon: 'comment', modifier: 'notif-kind-badge--comment' };
  }
}

export function NotificationsSheet() {
  if (__MAIN_THREAD__) return null;
  const {
    t,
    auth,
    notificationsOpen,
    closeNotifications,
    notifications,
    unreadNotifications,
    notificationsLoading,
    notificationsConnected,
    isMarkingAllNotifications,
    refreshNotifications,
    markNotificationAsRead,
    markAllNotificationsAsRead,
    openPost,
    registerBackHandler,
  } = useApp();

  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [failedAvatars, setFailedAvatars] = useState<Record<string, boolean>>({});
  const [dragOffsetY, setDragOffsetY] = useState<number>(0);

  const dragStartYRef = useRef<number | null>(null);
  const dragOffsetRef = useRef<number>(0);

  useEffect(() => {
    if (!notificationsOpen || !auth.isLoggedIn) {
      setDragOffsetY(0);
      dragStartYRef.current = null;
      dragOffsetRef.current = 0;
      return;
    }
    void refreshNotifications();
  }, [notificationsOpen, auth.isLoggedIn, refreshNotifications]);

  useEffect(() => {
    if (!notificationsOpen || !auth.isLoggedIn) {
      return;
    }
    return registerBackHandler('notifications-sheet', 30, () => {
      closeNotifications();
      return true;
    });
  }, [notificationsOpen, auth.isLoggedIn, registerBackHandler, closeNotifications]);

  const filteredNotifications = useMemo(() => {
    if (activeTab === 'unread') {
      return notifications.filter((item) => !item.isRead);
    }
    return notifications;
  }, [notifications, activeTab]);

  const handleMarkAllRead = useCallback(() => {
    if (isMarkingAllNotifications || unreadNotifications === 0) {
      return;
    }
    void markAllNotificationsAsRead();
  }, [isMarkingAllNotifications, unreadNotifications, markAllNotificationsAsRead]);

  const handleSelectNotification = useCallback(
    (item: INotificationItem) => {
      if (!item.isRead) {
        void markNotificationAsRead(item.id);
      }
      closeNotifications();
      const targetSlug = item.postSlug || item.postId;
      if (targetSlug) {
        openPost(targetSlug, undefined, item.commentId || undefined);
      }
    },
    [markNotificationAsRead, closeNotifications, openPost],
  );

  const handleAvatarError = useCallback((notifId: string) => {
    setFailedAvatars((prev) => (prev[notifId] ? prev : { ...prev, [notifId]: true }));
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
      closeNotifications();
    }
  }, [closeNotifications]);

  if (!notificationsOpen || !auth.isLoggedIn) {
    return null;
  }

  const unreadLabel = unreadNotifications > 99 ? '99+' : String(unreadNotifications);
  const primaryIconColor = 'var(--color-01)';
  const mutedIconColor = 'var(--ink-muted)';

  return (
    <view className="notif-sheet-overlay">
      <view
        className="notif-sheet-backdrop"
        accessibility-element={true}
        accessibility-label={t('notifications.close')}
        accessibility-traits="button"
        bindtap={closeNotifications}
      />

      <view
        className="notif-sheet-card"
        style={
          dragOffsetY > 0
            ? { transform: `translateY(${Math.min(dragOffsetY, 320)}px)` }
            : undefined
        }
        catchtap={() => {}}
      >
        <view
          className="notif-sheet-grabber-hit"
          bindtouchstart={handleGrabberTouchStart}
          bindtouchmove={handleGrabberTouchMove}
          bindtouchend={handleGrabberTouchEnd}
          bindtouchcancel={handleGrabberTouchEnd}
        >
          <view className="notif-sheet-grabber" />
        </view>

        <view className="notif-sheet-header">
          <view className="notif-sheet-title-group">
            <text className="notif-sheet-title" text-maxline="1">
              {t('notifications.title')}
            </text>
            <view
              className={
                notificationsConnected
                  ? 'notif-sheet-status notif-sheet-status--live'
                  : 'notif-sheet-status notif-sheet-status--offline'
              }
            >
              <view
                className={
                  notificationsConnected
                    ? 'notif-sheet-status-dot notif-sheet-status-dot--live'
                    : 'notif-sheet-status-dot'
                }
              />
              <text
                className={
                  notificationsConnected
                    ? 'notif-sheet-status-text notif-sheet-status-text--live'
                    : 'notif-sheet-status-text'
                }
                text-maxline="1"
              >
                {notificationsConnected ? t('notifications.live') : t('notifications.offline')}
              </text>
            </view>
          </view>

          <view className="notif-sheet-header-actions">
            {unreadNotifications > 0 && (
              <view
                className={
                  isMarkingAllNotifications
                    ? 'notif-sheet-mark-all notif-sheet-mark-all--disabled'
                    : 'notif-sheet-mark-all'
                }
                accessibility-element={true}
                accessibility-label={t('notifications.markAllRead')}
                accessibility-traits={isMarkingAllNotifications ? 'disabled' : 'button'}
                bindtap={handleMarkAllRead}
              >
                <text className="notif-sheet-mark-all-text" text-maxline="1">
                  {isMarkingAllNotifications
                    ? t('notifications.markingAll')
                    : t('notifications.markAllRead')}
                </text>
              </view>
            )}

            <view
              className="notif-sheet-close-btn"
              accessibility-element={true}
              accessibility-label={t('notifications.close')}
              accessibility-traits="button"
              bindtap={closeNotifications}
            >
              <NavIcon name="close" size={18} color={primaryIconColor} />
            </view>
          </view>
        </view>

        <view className="notif-sheet-tabs">
          <view
            className={
              activeTab === 'all'
                ? 'notif-sheet-tab notif-sheet-tab--active'
                : 'notif-sheet-tab'
            }
            accessibility-element={true}
            accessibility-label={t('notifications.allTab')}
            accessibility-traits={activeTab === 'all' ? 'selected' : 'button'}
            bindtap={() => setActiveTab('all')}
          >
            <text
              className={
                activeTab === 'all'
                  ? 'notif-sheet-tab-text notif-sheet-tab-text--active'
                  : 'notif-sheet-tab-text'
              }
              text-maxline="1"
            >
              {t('notifications.allTab')}
            </text>
          </view>

          <view
            className={
              activeTab === 'unread'
                ? 'notif-sheet-tab notif-sheet-tab--active'
                : 'notif-sheet-tab'
            }
            accessibility-element={true}
            accessibility-label={
              unreadNotifications > 0
                ? `${t('notifications.unreadTab')} (${unreadLabel})`
                : t('notifications.unreadTab')
            }
            accessibility-traits={activeTab === 'unread' ? 'selected' : 'button'}
            bindtap={() => setActiveTab('unread')}
          >
            <text
              className={
                activeTab === 'unread'
                  ? 'notif-sheet-tab-text notif-sheet-tab-text--active'
                  : 'notif-sheet-tab-text'
              }
              text-maxline="1"
            >
              {t('notifications.unreadTab')}
            </text>
            {unreadNotifications > 0 && (
              <view className="notif-sheet-tab-badge">
                <text className="notif-sheet-tab-badge-text">{unreadLabel}</text>
              </view>
            )}
          </view>
        </view>

        <scroll-view className="notif-sheet-list" scroll-orientation="vertical">
          {notificationsLoading && notifications.length === 0 ? (
            <view className="notif-sheet-skeleton-list">
              {[0, 1, 2, 3].map((idx) => (
                <view key={idx} className="notif-sheet-skeleton-row">
                  <view className="skeleton-block notif-sheet-skeleton-avatar" />
                  <view className="notif-sheet-skeleton-lines">
                    <view className="skeleton-block notif-sheet-skeleton-line-lg" />
                    <view className="skeleton-block notif-sheet-skeleton-line-md" />
                    <view className="skeleton-block notif-sheet-skeleton-line-sm" />
                  </view>
                </view>
              ))}
            </view>
          ) : filteredNotifications.length === 0 ? (
            <view className="notif-sheet-empty">
              <NavIcon name="bell" size={32} color={mutedIconColor} />
              <text className="notif-sheet-empty-text">
                {activeTab === 'unread'
                  ? t('notifications.emptyUnread')
                  : t('notifications.empty')}
              </text>
            </view>
          ) : (
            <view className="notif-sheet-items">
              {filteredNotifications.map((item) => {
                const resolvedAvatar = resolveMediaUrl(item.actor.avatarUrl);
                const avatarFailureKey = `${item.id}-${resolvedAvatar}`;
                const showAvatar = Boolean(resolvedAvatar) && !failedAvatars[avatarFailureKey];
                const initials = getAuthorInitials(item.actor.fullName, item.actor.username);
                const summary = formatNotificationSummary(item, t);
                const relativeTime = formatRelativeTime(item.createdAt, t);
                const badgeMeta = getNotificationKindBadgeMeta(item.kind);

                return (
                  <view
                    key={item.id}
                    className={
                      item.isRead
                        ? 'notif-sheet-item'
                        : 'notif-sheet-item notif-sheet-item--unread'
                    }
                    accessibility-element={true}
                    accessibility-label={summary}
                    accessibility-traits="button"
                    bindtap={() => handleSelectNotification(item)}
                  >
                    <view className="notif-sheet-avatar-wrap">
                      {showAvatar ? (
                        <image
                          className="notif-sheet-avatar"
                          src={resolvedAvatar}
                          mode="aspectFill"
                          binderror={() => handleAvatarError(avatarFailureKey)}
                        />
                      ) : (
                        <view className="notif-sheet-avatar notif-sheet-avatar--fallback">
                          <text className="notif-sheet-avatar-text">{initials}</text>
                        </view>
                      )}
                      <view className={`notif-kind-badge ${badgeMeta.modifier}`}>
                        <NavIcon name={badgeMeta.icon} size={10} color="#ffffff" />
                      </view>
                    </view>

                    <view className="notif-sheet-item-body">
                      <text className="notif-sheet-item-summary" text-maxline="2">
                        {summary}
                      </text>
                      {!!item.preview && (
                        <text className="notif-sheet-item-preview" text-maxline="2">
                          {item.preview}
                        </text>
                      )}
                      <view className="notif-sheet-item-meta">
                        {!!relativeTime && (
                          <text
                            className={
                              item.isRead
                                ? 'notif-sheet-item-time'
                                : 'notif-sheet-item-time notif-sheet-item-time--unread'
                            }
                            text-maxline="1"
                          >
                            {relativeTime}
                          </text>
                        )}
                        {!!item.postTitle && (
                          <text className="notif-sheet-item-post" text-maxline="1">
                            {`· ${item.postTitle}`}
                          </text>
                        )}
                      </view>
                    </view>

                    {!item.isRead && <view className="notif-sheet-unread-dot" />}
                  </view>
                );
              })}
            </view>
          )}
        </scroll-view>
      </view>
    </view>
  );
}
