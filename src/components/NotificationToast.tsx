import { useCallback, useEffect, useState } from '@lynx-js/react';

import { resolveMediaUrl } from '../api/client';
import { useApp } from '../store/AppContext';
import { formatRelativeTime, getAuthorInitials } from '../utils/time';
import { NavIcon } from './NavIcons';
import { formatNotificationSummary, getNotificationKindBadgeMeta } from './NotificationsSheet';
import './NotificationToast.scss';

export function NotificationToast() {
  if (__MAIN_THREAD__) return null;
  const {
    t,
    auth,
    notificationsOpen,
    latestNotificationToast,
    dismissNotificationToast,
    markNotificationAsRead,
    openPost,
  } = useApp();

  const [avatarFailed, setAvatarFailed] = useState(false);
  const item = latestNotificationToast;

  useEffect(() => {
    setAvatarFailed(false);
  }, [item?.id]);

  const handleOpenToast = useCallback(() => {
    if (!item) {
      return;
    }
    if (!item.isRead) {
      void markNotificationAsRead(item.id);
    }
    dismissNotificationToast();
    const targetSlug = item.postSlug || item.postId;
    if (targetSlug) {
      openPost(targetSlug, undefined, item.commentId || undefined);
    }
  }, [item, markNotificationAsRead, dismissNotificationToast, openPost]);

  const handleDismiss = useCallback(() => {
    dismissNotificationToast();
  }, [dismissNotificationToast]);

  if (!auth.isLoggedIn || !item || notificationsOpen) {
    return null;
  }

  const resolvedAvatar = resolveMediaUrl(item.actor.avatarUrl);
  const showAvatar = Boolean(resolvedAvatar) && !avatarFailed;
  const initials = getAuthorInitials(item.actor.fullName, item.actor.username);
  const summary = formatNotificationSummary(item, t);
  const relativeTime = formatRelativeTime(item.createdAt, t);
  const badgeMeta = getNotificationKindBadgeMeta(item.kind);
  const closeIconColor = 'var(--color-01)';

  return (
    <view className="notif-toast-container">
      <view
        className="notif-toast-card"
        accessibility-element={true}
        accessibility-label={summary}
        accessibility-traits="button"
        bindtap={handleOpenToast}
      >
        <view className="notif-toast-avatar-wrap">
          {showAvatar ? (
            <image
              className="notif-toast-avatar"
              src={resolvedAvatar}
              mode="aspectFill"
              binderror={() => setAvatarFailed(true)}
            />
          ) : (
            <view className="notif-toast-avatar notif-toast-avatar--fallback">
              <text className="notif-toast-avatar-text">{initials}</text>
            </view>
          )}
          <view className={`notif-toast-kind-badge ${badgeMeta.modifier}`}>
            <NavIcon name={badgeMeta.icon} size={9} color="#ffffff" />
          </view>
        </view>

        <view className="notif-toast-body">
          <text className="notif-toast-summary" text-maxline="2">
            {summary}
          </text>
          {!!item.preview && (
            <text className="notif-toast-preview" text-maxline="1">
              {item.preview}
            </text>
          )}
          {!!relativeTime && (
            <text className="notif-toast-time" text-maxline="1">
              {relativeTime}
            </text>
          )}
        </view>

        <view
          className="notif-toast-dismiss-btn"
          accessibility-element={true}
          accessibility-label={t('notifications.dismissToast')}
          accessibility-traits="button"
          catchtap={handleDismiss}
        >
          <NavIcon name="close" size={16} color={closeIconColor} />
        </view>
      </view>
    </view>
  );
}
