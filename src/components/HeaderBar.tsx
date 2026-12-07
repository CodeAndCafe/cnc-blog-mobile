import { useCallback, useEffect, useState } from '@lynx-js/react';

import { resolveMediaUrl } from '../api/client';
import { useApp } from '../store/AppContext';
import type { INotificationItem, ScreenRoute } from '../types/models';
import { formatRelativeTime, getAuthorInitials, type TranslateFn } from '../utils/time';
import { BrandLogo } from './BrandLogo';
import './HeaderBar.scss';

function formatNotificationSummary(item: INotificationItem, t: TranslateFn): string {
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

function getChildHeaderTitle(routeName: ScreenRoute['name'], t: TranslateFn): string | null {
  switch (routeName) {
    case 'post-detail':
      return t('header.article');
    case 'register':
      return t('pages.register.title');
    case 'forgot-password':
      return t('pages.forgotPassword.title');
    case 'about':
      return t('pages.about.title');
    default:
      return null;
  }
}

export function HeaderBar() {
  const {
    t,
    auth,
    route,
    canGoBack,
    goBack,
    navigateTab,
    navigateAuth,
    openPost,
    registerBackHandler,
    notifications,
    unreadNotifications,
    notificationsLoading,
    refreshNotifications,
    markNotificationAsRead,
    markAllNotificationsAsRead,
  } = useApp();

  const [panelOpen, setPanelOpen] = useState(false);
  const [failedAvatars, setFailedAvatars] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!auth.isLoggedIn && panelOpen) {
      setPanelOpen(false);
    }
  }, [auth.isLoggedIn, panelOpen]);

  useEffect(() => {
    if (!auth.isLoggedIn || !panelOpen) {
      return;
    }
    return registerBackHandler('header-notifications', 20, () => {
      setPanelOpen(false);
      return true;
    });
  }, [auth.isLoggedIn, panelOpen, registerBackHandler]);

  const handleTogglePanel = useCallback(() => {
    const next = !panelOpen;
    setPanelOpen(next);
    if (next && auth.isLoggedIn) {
      void refreshNotifications();
    }
  }, [panelOpen, auth.isLoggedIn, refreshNotifications]);

  const handleClosePanel = useCallback(() => {
    setPanelOpen(false);
  }, []);

  const handleMarkAllRead = useCallback(() => {
    void markAllNotificationsAsRead();
  }, [markAllNotificationsAsRead]);

  const handleSelectNotification = useCallback(
    (item: INotificationItem) => {
      if (!item.isRead) {
        void markNotificationAsRead(item.id);
      }
      setPanelOpen(false);
      const targetSlug = item.postSlug || item.postId;
      if (targetSlug) {
        openPost(targetSlug, undefined, item.commentId || undefined);
      }
    },
    [markNotificationAsRead, openPost],
  );

  const handleBrandTap = useCallback(() => {
    setPanelOpen(false);
    navigateTab('home');
  }, [navigateTab]);

  const handleBack = useCallback(() => {
    setPanelOpen(false);
    if (canGoBack) {
      goBack();
      return;
    }
    if (route.name === 'register' || route.name === 'forgot-password') {
      navigateAuth('login');
      return;
    }
    navigateTab('home');
  }, [canGoBack, goBack, route.name, navigateAuth, navigateTab]);

  const handleOpenLogin = useCallback(() => {
    setPanelOpen(false);
    navigateAuth('login');
  }, [navigateAuth]);

  const handleAvatarError = useCallback((notifId: string) => {
    setFailedAvatars((prev) => (prev[notifId] ? prev : { ...prev, [notifId]: true }));
  }, []);

  const childTitle = getChildHeaderTitle(route.name, t);
  const unreadLabel = unreadNotifications > 99 ? '99+' : String(unreadNotifications);
  const showGuestSignIn =
    !auth.isLoggedIn &&
    route.name !== 'login' &&
    route.name !== 'register' &&
    route.name !== 'forgot-password';

  return (
    <view className="header-wrapper">
      <view className="header-bar">
        {childTitle !== null ? (
          <view className="header-child-left">
            <view className="header-back-btn" bindtap={handleBack}>
              <text className="header-back-text">{`← ${t('header.back')}`}</text>
            </view>
            <text className="header-child-title" text-maxline="1">
              {childTitle}
            </text>
          </view>
        ) : (
          <view className="header-brand" bindtap={handleBrandTap}>
            <BrandLogo variant="header" />
          </view>
        )}

        <view className="header-actions">
          {auth.isLoggedIn ? (
            <view
              className={
                unreadNotifications > 0
                  ? 'header-pill header-notif-btn header-notif-btn--unread'
                  : 'header-pill header-notif-btn'
              }
              bindtap={handleTogglePanel}
            >
              <text className="header-notif-icon">🔔</text>
              {unreadNotifications > 0 && (
                <view className="header-notif-badge">
                  <text className="header-notif-badge-text">{unreadLabel}</text>
                </view>
              )}
            </view>
          ) : (
            showGuestSignIn && (
              <view className="header-auth" bindtap={handleOpenLogin}>
                <text className="header-auth-text" text-maxline="1">
                  {t('pages.login.submitBtn')}
                </text>
              </view>
            )
          )}
        </view>
      </view>

      {auth.isLoggedIn && panelOpen && (
        <view className="header-notif-panel">
          <view className="header-notif-panel-header">
            <view className="header-notif-title-row">
              <text className="header-notif-title">{t('notifications.title')}</text>
              {unreadNotifications > 0 && (
                <view className="header-notif-count-pill">
                  <text className="header-notif-count-text">{unreadLabel}</text>
                </view>
              )}
            </view>

            <view className="header-notif-panel-actions">
              {unreadNotifications > 0 && (
                <view className="header-notif-action-btn" bindtap={handleMarkAllRead}>
                  <text className="header-notif-action-text">
                    {t('notifications.markAllRead')}
                  </text>
                </view>
              )}
              <view className="header-notif-close-btn" bindtap={handleClosePanel}>
                <text className="header-notif-close-text">×</text>
              </view>
            </view>
          </view>

          {notificationsLoading && notifications.length === 0 ? (
            <view className="header-notif-empty">
              <text className="muted-text">{t('notifications.loading')}</text>
            </view>
          ) : notifications.length === 0 ? (
            <view className="header-notif-empty">
              <text className="muted-text">{t('notifications.empty')}</text>
            </view>
          ) : (
            <scroll-view className="header-notif-list" scroll-orientation="vertical">
              <view className="header-notif-items">
                {notifications.map((item) => {
                  const resolvedAvatar = resolveMediaUrl(item.actor.avatarUrl);
                  const showAvatar = Boolean(resolvedAvatar) && !failedAvatars[item.id];
                  const initials = getAuthorInitials(item.actor.fullName, item.actor.username);
                  const summary = formatNotificationSummary(item, t);
                  const relativeTime = formatRelativeTime(item.createdAt, t);

                  return (
                    <view
                      key={item.id}
                      className={
                        item.isRead
                          ? 'header-notif-item'
                          : 'header-notif-item header-notif-item--unread'
                      }
                      bindtap={() => handleSelectNotification(item)}
                    >
                      {showAvatar ? (
                        <image
                          className="header-notif-avatar"
                          src={resolvedAvatar}
                          mode="aspectFill"
                          binderror={() => handleAvatarError(item.id)}
                        />
                      ) : (
                        <view className="header-notif-avatar header-notif-avatar--fallback">
                          <text className="header-notif-avatar-text">{initials}</text>
                        </view>
                      )}

                      <view className="header-notif-item-body">
                        <text className="header-notif-item-summary" text-maxline="2">
                          {summary}
                        </text>
                        {!!item.postTitle && (
                          <text className="header-notif-item-post" text-maxline="1">
                            {item.postTitle}
                          </text>
                        )}
                        {!!item.preview && (
                          <text className="header-notif-item-preview" text-maxline="2">
                            {item.preview}
                          </text>
                        )}
                        {!!relativeTime && (
                          <text className="header-notif-item-time">{relativeTime}</text>
                        )}
                      </view>

                      {!item.isRead && <view className="header-notif-dot" />}
                    </view>
                  );
                })}
              </view>
            </scroll-view>
          )}
        </view>
      )}
    </view>
  );
}
