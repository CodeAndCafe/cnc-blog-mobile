import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from '@lynx-js/react';

import {
  forwardPostToChat,
  getChatConversations,
  getNotifications,
  getProfile,
  markAllNotificationsRead,
  markChatConversationRead,
  markNotificationRead,
  setAuthToken,
  subscribeChatStream,
  subscribeNotifications,
} from '../api/client';
import { getNextLocale, translate } from '../i18n';
import type {
  AuthScreenName,
  ChatStreamPayload,
  IChatConversation,
  IChatMessage,
  INotificationItem,
  IPostItem,
  IUserProfile,
  LanguageCode,
  NotificationStreamPayload,
  ScreenRoute,
  TabKey,
  ThemeMode,
} from '../types/models';

export interface AuthState {
  token: string | null;
  userId: string | null;
  user: IUserProfile | null;
  isLoggedIn: boolean;
  setSession: (token: string, userId: string, user?: IUserProfile | null) => void;
  clearSession: () => void;
  refreshProfile: () => Promise<IUserProfile | null>;
}

export interface AppContextValue {
  theme: ThemeMode;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  locale: LanguageCode;
  setLocale: (lang: LanguageCode) => void;
  cycleLocale: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
  auth: AuthState;
  activeTab: TabKey;
  route: ScreenRoute;
  canGoBack: boolean;
  navigateTab: (tab: TabKey) => void;
  openPost: (slugOrTitle: string, post?: IPostItem, highlightCommentId?: string) => void;
  openChat: (conversationId?: string) => void;
  openAbout: () => void;
  navigateAuth: (screen: AuthScreenName) => void;
  goBack: () => void;
  isChatThreadActive: boolean;
  setChatThreadActive: (active: boolean) => void;
  postsVersion: number;
  bumpPostsVersion: () => void;
  notifications: INotificationItem[];
  unreadNotifications: number;
  notificationsLoading: boolean;
  refreshNotifications: () => Promise<void>;
  markNotificationAsRead: (id: string) => Promise<void>;
  markAllNotificationsAsRead: () => Promise<void>;
  chatConversations: IChatConversation[];
  totalUnreadChat: number;
  chatConnected: boolean;
  chatLoading: boolean;
  chatMessagesByConversation: Record<string, IChatMessage[]>;
  refreshChatConversations: () => Promise<void>;
  upsertChatConversation: (conversation: IChatConversation) => void;
  appendChatMessage: (conversationId: string, message: IChatMessage) => void;
  setConversationMessages: (conversationId: string, messages: IChatMessage[]) => void;
  forwardModalPost: IPostItem | null;
  forwardModalHint: string | null;
  openForwardPost: (post: IPostItem, hint?: string | null) => void;
  closeForwardPost: () => void;
  dmPostAuthor: (post: IPostItem) => Promise<void>;
  markChatRead: (conversationId: string) => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

function sortConversations(list: IChatConversation[]): IChatConversation[] {
  return [...list].sort((a, b) => {
    const timeA = Date.parse(a.lastMessageAt || a.updatedAt || a.createdAt || '') || 0;
    const timeB = Date.parse(b.lastMessageAt || b.updatedAt || b.createdAt || '') || 0;
    if (timeB !== timeA) {
      return timeB - timeA;
    }
    return b.id.localeCompare(a.id);
  });
}

function mergeConversationList(
  prev: IChatConversation[],
  incoming: IChatConversation,
): IChatConversation[] {
  if (!incoming.id) {
    return prev;
  }
  const rest = prev.filter((item) => item.id !== incoming.id);
  return sortConversations([incoming, ...rest]);
}

function mergeMessagesChronologically(
  existing: IChatMessage[],
  incoming: IChatMessage[],
): IChatMessage[] {
  const byId = new Map<string, IChatMessage>();
  for (const msg of existing) {
    if (msg.id) {
      byId.set(msg.id, msg);
    }
  }
  for (const msg of incoming) {
    if (msg.id) {
      byId.set(msg.id, msg);
    }
  }
  return Array.from(byId.values()).sort((a, b) => {
    const timeA = Date.parse(a.createdAt || '') || 0;
    const timeB = Date.parse(b.createdAt || '') || 0;
    if (timeA !== timeB) {
      return timeA - timeB;
    }
    return a.id.localeCompare(b.id);
  });
}

function mergeMessageList(prev: IChatMessage[], incoming: IChatMessage): IChatMessage[] {
  if (!incoming.id) {
    return prev;
  }
  return mergeMessagesChronologically(prev, [incoming]);
}

function routeToTab(route: ScreenRoute): TabKey {
  switch (route.name) {
    case 'home':
    case 'post-detail':
      return 'home';
    case 'chat':
      return 'chat';
    case 'write':
      return 'write';
    case 'login':
    case 'register':
    case 'forgot-password':
    case 'profile':
    case 'about':
      return 'account';
  }
}

export interface AppProviderProps {
  children: ReactNode;
  initialTheme?: ThemeMode;
  initialLocale?: LanguageCode;
  initialRoute?: ScreenRoute;
}

export function AppProvider({
  children,
  initialTheme = 'dark',
  initialLocale = 'en',
  initialRoute = { name: 'home' },
}: AppProviderProps) {
  const [theme, setTheme] = useState<ThemeMode>(initialTheme);
  const [locale, setLocale] = useState<LanguageCode>(initialLocale);
  const [token, setToken] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [user, setUser] = useState<IUserProfile | null>(null);
  const [routeStack, setRouteStack] = useState<ScreenRoute[]>([initialRoute]);
  const [postsVersion, setPostsVersion] = useState<number>(0);
  const [notifications, setNotifications] = useState<INotificationItem[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState<number>(0);
  const [notificationsLoading, setNotificationsLoading] = useState<boolean>(false);
  const notificationsRef = useRef<INotificationItem[]>(notifications);
  notificationsRef.current = notifications;

  const [chatConversations, setChatConversations] = useState<IChatConversation[]>([]);
  const [totalUnreadChat, setTotalUnreadChat] = useState<number>(0);
  const [chatConnected, setChatConnected] = useState<boolean>(false);
  const [chatLoading, setChatLoading] = useState<boolean>(false);
  const [chatMessagesByConversation, setChatMessagesByConversation] = useState<
    Record<string, IChatMessage[]>
  >({});
  const [forwardModalPost, setForwardModalPost] = useState<IPostItem | null>(null);
  const [forwardModalHint, setForwardModalHint] = useState<string | null>(null);
  const [chatThreadActiveState, setChatThreadActiveState] = useState<boolean>(false);

  const chatConversationsRef = useRef<IChatConversation[]>(chatConversations);
  chatConversationsRef.current = chatConversations;
  const userIdRef = useRef<string | null>(userId);
  userIdRef.current = userId;

  const route = routeStack[routeStack.length - 1] ?? { name: 'home' };
  const activeTab = routeToTab(route);
  const isLoggedIn = Boolean(token);
  const isChatThreadActive = route.name === 'chat' && chatThreadActiveState;

  useEffect(() => {
    if (route.name !== 'chat') {
      setChatThreadActiveState(false);
    }
  }, [route.name]);

  const setChatThreadActive = useCallback((active: boolean) => {
    setChatThreadActiveState(active);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const cycleLocale = useCallback(() => {
    setLocale((prev) => getNextLocale(prev));
  }, []);

  const t = useCallback(
    (key: string, params?: Record<string, string | number>) => translate(locale, key, params),
    [locale],
  );

  const setSession = useCallback(
    (nextToken: string, nextUserId: string, nextUser: IUserProfile | null = null) => {
      setAuthToken(nextToken);
      setToken(nextToken);
      setUserId(nextUserId);
      setUser(nextUser);
    },
    [],
  );

  const clearSession = useCallback(() => {
    setAuthToken(null);
    setToken(null);
    setUserId(null);
    setUser(null);
    setNotifications([]);
    setUnreadNotifications(0);
    setNotificationsLoading(false);
    setChatConversations([]);
    setTotalUnreadChat(0);
    setChatConnected(false);
    setChatLoading(false);
    setChatMessagesByConversation({});
    setForwardModalPost(null);
    setForwardModalHint(null);
    setChatThreadActiveState(false);
  }, []);

  const refreshProfile = useCallback(async (): Promise<IUserProfile | null> => {
    if (!token) {
      return null;
    }
    const profile = await getProfile(token);
    setUser(profile);
    if (typeof profile.id === 'string' && profile.id) {
      setUserId(profile.id);
    }
    return profile;
  }, [token]);

  const navigateTab = useCallback(
    (tab: TabKey) => {
      let target: ScreenRoute;
      switch (tab) {
        case 'home':
          target = { name: 'home' };
          break;
        case 'chat':
          target = { name: 'chat' };
          break;
        case 'write':
          target = { name: 'write' };
          break;
        case 'account':
          target = isLoggedIn ? { name: 'profile' } : { name: 'login' };
          break;
      }
      setRouteStack([target]);
    },
    [isLoggedIn],
  );

  const openPost = useCallback(
    (slugOrTitle: string, post?: IPostItem, highlightCommentId?: string) => {
      setRouteStack((prev) => [
        ...prev,
        { name: 'post-detail', slugOrTitle, initialPost: post, highlightCommentId },
      ]);
    },
    [],
  );

  const openChat = useCallback((conversationId?: string) => {
    setRouteStack((prev) => {
      const top = prev[prev.length - 1];
      if (top && top.name === 'chat') {
        return [...prev.slice(0, -1), { name: 'chat', conversationId }];
      }
      return [...prev, { name: 'chat', conversationId }];
    });
  }, []);

  const openAbout = useCallback(() => {
    setRouteStack((prev) => {
      const top = prev[prev.length - 1];
      if (top && top.name === 'about') {
        return prev;
      }
      return [...prev, { name: 'about' }];
    });
  }, []);

  const navigateAuth = useCallback((screen: AuthScreenName) => {
    setRouteStack((prev) => {
      const top = prev[prev.length - 1];
      if (top && top.name === screen) {
        return prev;
      }
      return [...prev, { name: screen }];
    });
  }, []);

  const goBack = useCallback(() => {
    setRouteStack((prev) => {
      if (prev.length <= 1) {
        return [{ name: 'home' }];
      }
      return prev.slice(0, -1);
    });
  }, []);

  const bumpPostsVersion = useCallback(() => {
    setPostsVersion((prev) => prev + 1);
  }, []);

  const refreshNotifications = useCallback(async (): Promise<void> => {
    if (!token) {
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
  }, [token]);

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
    if (!token) {
      return;
    }
    setNotifications((prev) => prev.map((item) => ({ ...item, isRead: true })));
    setUnreadNotifications(0);
    try {
      const res = await markAllNotificationsRead(token);
      setUnreadNotifications(res.unreadCount);
    } catch {
      // Non-fatal on network error
    }
  }, [token]);

  const refreshChatConversations = useCallback(async (): Promise<void> => {
    if (!token) {
      setChatConversations([]);
      setTotalUnreadChat(0);
      return;
    }
    setChatLoading(true);
    try {
      const res = await getChatConversations(50, token);
      setChatConversations(sortConversations(res.conversations));
      setTotalUnreadChat(res.totalUnread);
    } catch {
      // Keep existing state if chat fetch fails
    } finally {
      setChatLoading(false);
    }
  }, [token]);

  const upsertChatConversation = useCallback((conversation: IChatConversation) => {
    if (!conversation.id) {
      return;
    }
    setChatConversations((prev) => mergeConversationList(prev, conversation));
  }, []);

  const appendChatMessage = useCallback((conversationId: string, message: IChatMessage) => {
    if (!conversationId || !message.id) {
      return;
    }
    setChatMessagesByConversation((prev) => ({
      ...prev,
      [conversationId]: mergeMessageList(prev[conversationId] ?? [], message),
    }));
  }, []);

  const setConversationMessages = useCallback(
    (conversationId: string, messages: IChatMessage[]) => {
      if (!conversationId) {
        return;
      }
      setChatMessagesByConversation((prev) => ({
        ...prev,
        [conversationId]: mergeMessagesChronologically(prev[conversationId] ?? [], messages),
      }));
    },
    [],
  );

  const openForwardPost = useCallback(
    (post: IPostItem, hint: string | null = null) => {
      if (!token) {
        navigateAuth('login');
        return;
      }
      setForwardModalPost(post);
      setForwardModalHint(hint);
    },
    [token, navigateAuth],
  );

  const closeForwardPost = useCallback(() => {
    setForwardModalPost(null);
    setForwardModalHint(null);
  }, []);

  const markChatRead = useCallback(
    async (conversationId: string): Promise<void> => {
      if (!token || !conversationId) {
        return;
      }
      const existing = chatConversationsRef.current.find((item) => item.id === conversationId);
      const prevUnread = existing?.unreadCount ?? 0;
      if (prevUnread > 0) {
        setChatConversations((prev) =>
          prev.map((item) =>
            item.id === conversationId ? { ...item, unreadCount: 0 } : item,
          ),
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
        const res = await forwardPostToChat(
          {
            postRef,
            dmAuthor: true,
          },
          token,
        );
        for (const conv of res.conversations) {
          upsertChatConversation(conv);
        }
        for (const msg of res.messages) {
          appendChatMessage(msg.conversationId, msg);
        }
        const targetConversationId = res.conversations[0]?.id;
        openChat(targetConversationId);
      } catch (err: unknown) {
        const fallbackHint =
          err instanceof Error && err.message ? err.message : t('chat.ownPostHint');
        setForwardModalPost(post);
        setForwardModalHint(fallbackHint);
      }
    },
    [token, userId, navigateAuth, t, upsertChatConversation, appendChatMessage, openChat],
  );

  useEffect(() => {
    if (!token) {
      setNotifications([]);
      setUnreadNotifications(0);
      setNotificationsLoading(false);
      return;
    }

    let cancelled = false;
    setNotificationsLoading(true);

    getNotifications(30, token)
      .then((res) => {
        if (cancelled) {
          return;
        }
        setNotifications(res.notifications);
        setUnreadNotifications(res.unreadCount);
      })
      .catch(() => {
        // Silently ignore if notifications endpoint is temporarily unreachable
      })
      .finally(() => {
        if (!cancelled) {
          setNotificationsLoading(false);
        }
      });

    const handleStreamEvent = (payload: NotificationStreamPayload) => {
      if (cancelled) {
        return;
      }
      if (payload.kind === 'notification_created') {
        if (payload.notification && payload.notification.id) {
          const incoming = payload.notification;
          setNotifications((prev) =>
            [incoming, ...prev.filter((item) => item.id !== incoming.id)].slice(0, 50),
          );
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
      undefined,
      (connectedUnreadCount) => {
        if (!cancelled) {
          setUnreadNotifications(connectedUnreadCount);
        }
      },
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [token]);

  useEffect(() => {
    if (!token) {
      setChatConversations([]);
      setTotalUnreadChat(0);
      setChatConnected(false);
      setChatLoading(false);
      setChatMessagesByConversation({});
      setForwardModalPost(null);
      setForwardModalHint(null);
      return;
    }

    let cancelled = false;
    let hasConnectedOnce = false;
    setChatMessagesByConversation({});
    setChatLoading(true);

    getChatConversations(50, token)
      .then((res) => {
        if (cancelled) {
          return;
        }
        setChatConversations(sortConversations(res.conversations));
        setTotalUnreadChat(res.totalUnread);
      })
      .catch(() => {
        // Silently ignore if chat endpoint is temporarily unreachable
      })
      .finally(() => {
        if (!cancelled) {
          setChatLoading(false);
        }
      });

    const handleChatEvent = (payload: ChatStreamPayload) => {
      if (cancelled) {
        return;
      }
      setTotalUnreadChat(payload.totalUnread);

      if (
        payload.kind === 'conversation_created' ||
        payload.kind === 'conversation_updated'
      ) {
        if (payload.conversation && payload.conversation.id) {
          const incomingConv = payload.conversation;
          setChatConversations((prev) => mergeConversationList(prev, incomingConv));
        }
      } else if (payload.kind === 'message_created') {
        if (payload.conversation && payload.conversation.id) {
          const incomingConv = payload.conversation;
          setChatConversations((prev) => mergeConversationList(prev, incomingConv));
        }
        if (payload.message && payload.message.id && payload.message.conversationId) {
          const incomingMsg = payload.message;
          setChatMessagesByConversation((prev) => ({
            ...prev,
            [incomingMsg.conversationId]: mergeMessageList(
              prev[incomingMsg.conversationId] ?? [],
              incomingMsg,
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
      }
    };

    const unsubscribe = subscribeChatStream(
      token,
      handleChatEvent,
      (connected) => {
        if (!cancelled) {
          setChatConnected(connected);
        }
      },
      (connectedTotalUnread) => {
        if (cancelled) {
          return;
        }
        setTotalUnreadChat(connectedTotalUnread);
        if (hasConnectedOnce) {
          getChatConversations(50, token)
            .then((res) => {
              if (!cancelled) {
                setChatConversations(sortConversations(res.conversations));
                setTotalUnreadChat(res.totalUnread);
              }
            })
            .catch(() => {
              // Ignore transient resync failure on reconnect
            });
        }
        hasConnectedOnce = true;
      },
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [token]);

  const auth = useMemo<AuthState>(
    () => ({
      token,
      userId,
      user,
      isLoggedIn,
      setSession,
      clearSession,
      refreshProfile,
    }),
    [token, userId, user, isLoggedIn, setSession, clearSession, refreshProfile],
  );

  const value = useMemo<AppContextValue>(
    () => ({
      theme,
      setTheme,
      toggleTheme,
      locale,
      setLocale,
      cycleLocale,
      t,
      auth,
      activeTab,
      route,
      canGoBack: routeStack.length > 1,
      navigateTab,
      openPost,
      openChat,
      openAbout,
      navigateAuth,
      goBack,
      isChatThreadActive,
      setChatThreadActive,
      postsVersion,
      bumpPostsVersion,
      notifications,
      unreadNotifications,
      notificationsLoading,
      refreshNotifications,
      markNotificationAsRead,
      markAllNotificationsAsRead,
      chatConversations,
      totalUnreadChat,
      chatConnected,
      chatLoading,
      chatMessagesByConversation,
      refreshChatConversations,
      upsertChatConversation,
      appendChatMessage,
      setConversationMessages,
      forwardModalPost,
      forwardModalHint,
      openForwardPost,
      closeForwardPost,
      dmPostAuthor,
      markChatRead,
    }),
    [
      theme,
      toggleTheme,
      locale,
      cycleLocale,
      t,
      auth,
      activeTab,
      route,
      routeStack.length,
      navigateTab,
      openPost,
      openChat,
      openAbout,
      navigateAuth,
      goBack,
      isChatThreadActive,
      setChatThreadActive,
      postsVersion,
      bumpPostsVersion,
      notifications,
      unreadNotifications,
      notificationsLoading,
      refreshNotifications,
      markNotificationAsRead,
      markAllNotificationsAsRead,
      chatConversations,
      totalUnreadChat,
      chatConnected,
      chatLoading,
      chatMessagesByConversation,
      refreshChatConversations,
      upsertChatConversation,
      appendChatMessage,
      setConversationMessages,
      forwardModalPost,
      forwardModalHint,
      openForwardPost,
      closeForwardPost,
      dmPostAuthor,
      markChatRead,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useOptionalApp(): AppContextValue | null {
  return useContext(AppContext);
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside <AppProvider>');
  }
  return ctx;
}
