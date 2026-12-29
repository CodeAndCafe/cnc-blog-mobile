import { useCallback, useEffect, useMemo, useRef, useState } from '@lynx-js/react';

import {
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  subscribeNotifications,
} from '../../api/commentsAndNotifications';
import type {
  INotificationItem,
  IPostItem,
  NotificationStreamPayload,
} from '../../types/models';
import { NOTIFICATION_TOAST_DURATION_MS } from './types';

export interface UseAppNotificationsParams {
  token: string | null;
  tokenRef: { current: string | null };
  isBubbleMode: boolean;
  startupReady: boolean;
  onForceStartupReady: () => void;
  setForwardModalPost: (post: IPostItem | null) => void;
  setForwardModalHint: (hint: string | null) => void;
}

export function useAppNotifications({
  token,
  tokenRef,
  isBubbleMode,
  startupReady,
  onForceStartupReady,
  setForwardModalPost,
  setForwardModalHint,
}: UseAppNotificationsParams) {
  const [notifications, setNotifications] = useState<INotificationItem[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState<number>(0);
  const [notificationsLoading, setNotificationsLoading] = useState<boolean>(false);
  const [notificationsOpen, setNotificationsOpen] = useState<boolean>(false);
  const [notificationsConnected, setNotificationsConnected] = useState<boolean>(false);
  const [isMarkingAllNotifications, setIsMarkingAllNotifications] = useState<boolean>(false);
  const [latestNotificationToast, setLatestNotificationToast] =
    useState<INotificationItem | null>(null);

  const notificationsRef = useRef<INotificationItem[]>(notifications);
  notificationsRef.current = notifications;
  const unreadNotificationsRef = useRef<number>(unreadNotifications);
  unreadNotificationsRef.current = unreadNotifications;
  const notificationsOpenRef = useRef<boolean>(notificationsOpen);
  notificationsOpenRef.current = notificationsOpen;
  const isMarkingAllNotificationsRef = useRef<boolean>(isMarkingAllNotifications);
  isMarkingAllNotificationsRef.current = isMarkingAllNotifications;
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearToastTimer = useCallback(() => {
    if (toastTimerRef.current !== null) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  const dismissNotificationToast = useCallback(() => {
    clearToastTimer();
    setLatestNotificationToast(null);
  }, [clearToastTimer]);

  const resetNotificationsState = useCallback(() => {
    clearToastTimer();
    setNotifications([]);
    setUnreadNotifications(0);
    setNotificationsLoading(false);
    setNotificationsOpen(false);
    setNotificationsConnected(false);
    setIsMarkingAllNotifications(false);
    isMarkingAllNotificationsRef.current = false;
    setLatestNotificationToast(null);
  }, [clearToastTimer]);

  useEffect(() => {
    return () => {
      clearToastTimer();
    };
  }, [clearToastTimer]);

  const refreshNotifications = useCallback(async (): Promise<void> => {
    if (!token || isBubbleMode) {
      setNotifications([]);
      setUnreadNotifications(0);
      return;
    }
    setNotificationsLoading(true);
    try {
      const res = await getNotifications(30, token);
      setNotifications(res.notifications);
      setUnreadNotifications(res.unreadCount);
    } catch {
      // Keep existing state if notification fetch fails
    } finally {
      setNotificationsLoading(false);
    }
  }, [token, isBubbleMode]);

  const openNotifications = useCallback(() => {
    if (!tokenRef.current) {
      return;
    }
    onForceStartupReady();
    setForwardModalPost(null);
    setForwardModalHint(null);
    dismissNotificationToast();
    setNotificationsOpen(true);
    void refreshNotifications();
  }, [
    dismissNotificationToast,
    onForceStartupReady,
    refreshNotifications,
    setForwardModalHint,
    setForwardModalPost,
    tokenRef,
  ]);

  const closeNotifications = useCallback(() => {
    setNotificationsOpen(false);
  }, []);

  const toggleNotifications = useCallback(() => {
    if (notificationsOpenRef.current) {
      closeNotifications();
    } else {
      openNotifications();
    }
  }, [closeNotifications, openNotifications]);

  const markNotificationAsRead = useCallback(
    async (id: string): Promise<void> => {
      if (!token || !id) {
        return;
      }
      const existing = notificationsRef.current.find((item) => item.id === id);
      setNotifications((prev) =>
        prev.map((item) => (item.id === id ? { ...item, isRead: true } : item)),
      );
      if (existing && !existing.isRead) {
        setUnreadNotifications((count) => Math.max(0, count - 1));
      }

      try {
        const res = await markNotificationRead(id, token);
        setUnreadNotifications(res.unreadCount);
      } catch {
        // Non-fatal on network error
      }
    },
    [token],
  );

  const markAllNotificationsAsRead = useCallback(async (): Promise<void> => {
    if (!token || isMarkingAllNotificationsRef.current) {
      return;
    }
    isMarkingAllNotificationsRef.current = true;
    setIsMarkingAllNotifications(true);

    const prevNotifications = notificationsRef.current;
    const prevUnread = unreadNotificationsRef.current;

    setNotifications((prev) => prev.map((item) => ({ ...item, isRead: true })));
    setUnreadNotifications(0);

    try {
      const res = await markAllNotificationsRead(token);
      setUnreadNotifications(res.unreadCount);
    } catch {
      setNotifications(prevNotifications);
      setUnreadNotifications(prevUnread);
    } finally {
      isMarkingAllNotificationsRef.current = false;
      setIsMarkingAllNotifications(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token || isBubbleMode) {
      resetNotificationsState();
      return;
    }
    if (!startupReady) {
      return;
    }

    let cancelled = false;
    setNotificationsLoading(true);

    const fetchLatestNotifications = () => {
      getNotifications(30, token)
        .then((res) => {
          if (cancelled) {
            return;
          }
          setNotifications(res.notifications);
          setUnreadNotifications(res.unreadCount);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) {
            setNotificationsLoading(false);
          }
        });
    };

    fetchLatestNotifications();

    const handleStreamEvent = (payload: NotificationStreamPayload) => {
      if (cancelled) {
        return;
      }
      if (payload.kind === 'notification_created') {
        if (payload.notification && payload.notification.id) {
          const incoming = payload.notification;
          const alreadyKnown = notificationsRef.current.some((item) => item.id === incoming.id);
          setNotifications((prev) =>
            [incoming, ...prev.filter((item) => item.id !== incoming.id)].slice(0, 50),
          );
          if (!notificationsOpenRef.current && !incoming.isRead && !alreadyKnown) {
            clearToastTimer();
            setLatestNotificationToast(incoming);
            toastTimerRef.current = setTimeout(() => {
              toastTimerRef.current = null;
              setLatestNotificationToast((current) =>
                current?.id === incoming.id ? null : current,
              );
            }, NOTIFICATION_TOAST_DURATION_MS);
          }
        }
        setUnreadNotifications(payload.unreadCount);
      } else if (payload.kind === 'notification_read') {
        if (payload.notificationId) {
          setNotifications((prev) =>
            prev.map((item) =>
              item.id === payload.notificationId ? { ...item, isRead: true } : item,
            ),
          );
        }
        setUnreadNotifications(payload.unreadCount);
      } else if (payload.kind === 'notifications_read_all') {
        setNotifications((prev) => prev.map((item) => ({ ...item, isRead: true })));
        setUnreadNotifications(payload.unreadCount);
      }
    };

    const unsubscribe = subscribeNotifications(
      token,
      handleStreamEvent,
      (connected) => {
        if (!cancelled) {
          setNotificationsConnected(connected);
        }
      },
      (connectedUnreadCount) => {
        if (!cancelled) {
          setUnreadNotifications(connectedUnreadCount);
        }
      },
      () => {
        if (!cancelled) {
          fetchLatestNotifications();
        }
      },
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [token, isBubbleMode, startupReady, clearToastTimer, resetNotificationsState]);

  return useMemo(
    () => ({
      notifications,
      unreadNotifications,
      notificationsLoading,
      notificationsOpen,
      setNotificationsOpen,
      notificationsConnected,
      isMarkingAllNotifications,
      latestNotificationToast,
      dismissNotificationToast,
      refreshNotifications,
      openNotifications,
      closeNotifications,
      toggleNotifications,
      markNotificationAsRead,
      markAllNotificationsAsRead,
      resetNotificationsState,
    }),
    [
      notifications,
      unreadNotifications,
      notificationsLoading,
      notificationsOpen,
      notificationsConnected,
      isMarkingAllNotifications,
      latestNotificationToast,
      dismissNotificationToast,
      refreshNotifications,
      openNotifications,
      closeNotifications,
      toggleNotifications,
      markNotificationAsRead,
      markAllNotificationsAsRead,
      resetNotificationsState,
    ],
  );
}
