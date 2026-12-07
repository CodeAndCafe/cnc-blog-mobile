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
  API_ENDPOINTS,
  DEFAULT_PRODUCTION_API_URL,
  clearOnUnauthorized,
  forwardPostToChat,
  getApiBaseUrl,
  getChatConversations,
  getChatMessages,
  getLynxRuntime,
  getMyCv,
  getNativeModulesRuntime,
  getNotifications,
  getProfile,
  markAllNotificationsRead,
  markChatConversationRead,
  markNotificationRead,
  setApiBaseUrl,
  setAuthToken,
  setOnUnauthorized,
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
  LynxGlobalProps,
  NotificationStreamPayload,
  PersistedStorageKey,
  RauthySsoLaunchResult,
  ReplaceableRoute,
  ScreenRoute,
  SsoSessionEventPayload,
  TabKey,
  ThemeMode,
} from '../types/models';

export type BackHandler = () => boolean;

export interface AuthState {
  token: string | null;
  userId: string | null;
  user: IUserProfile | null;
  isLoggedIn: boolean;
  sessionExpired: boolean;
  dismissSessionExpired: () => void;
  openRauthySso: () => Promise<RauthySsoLaunchResult>;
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
  canHandleBack: boolean;
  safeAreaTop: number;
  safeAreaBottom: number;
  navigateTab: (tab: TabKey) => void;
  navigateReplace: (route: ReplaceableRoute) => void;
  registerBackHandler: (id: string, priority: number, handler: BackHandler) => () => void;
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

interface NativeBridgeLike {
  call?: (
    name: string,
    data: Record<string, unknown>,
    callback?: (...args: unknown[]) => void,
  ) => void;
}

interface GlobalEventEmitterLike {
  addListener?: (eventName: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (eventName: string, listener: (...args: unknown[]) => void) => void;
}

interface RegisteredBackHandler {
  id: string;
  priority: number;
  handler: BackHandler;
}

function readGlobalProps(): LynxGlobalProps {
  try {
    const raw = getLynxRuntime()?.__globalProps;
    if (!raw || typeof raw !== 'object') {
      return {};
    }
    const obj = raw as Record<string, unknown>;
    const result: LynxGlobalProps = {};
    if (typeof obj.apiBaseUrl === 'string' && obj.apiBaseUrl.trim().length > 0) {
      result.apiBaseUrl = obj.apiBaseUrl.trim();
    }
    if (typeof obj.token === 'string' && obj.token.trim().length > 0) {
      result.token = obj.token.trim();
    }
    if (typeof obj.userId === 'string' && obj.userId.trim().length > 0) {
      result.userId = obj.userId.trim();
    }
    if (obj.theme === 'dark' || obj.theme === 'light') {
      result.theme = obj.theme;
    }
    if (obj.locale === 'en' || obj.locale === 'vi' || obj.locale === 'ja') {
      result.locale = obj.locale;
    }
    if (
      obj.platform === 'android' ||
      obj.platform === 'web-preview' ||
      obj.platform === 'lynx'
    ) {
      result.platform = obj.platform;
    }
    if (typeof obj.ssoSupported === 'boolean') {
      result.ssoSupported = obj.ssoSupported;
    }
    if (
      typeof obj.safeAreaTop === 'number' &&
      Number.isFinite(obj.safeAreaTop) &&
      obj.safeAreaTop >= 0
    ) {
      result.safeAreaTop = obj.safeAreaTop;
    }
    if (
      typeof obj.safeAreaBottom === 'number' &&
      Number.isFinite(obj.safeAreaBottom) &&
      obj.safeAreaBottom >= 0
    ) {
      result.safeAreaBottom = obj.safeAreaBottom;
    }
    return result;
  } catch {
    return {};
  }
}

function getNativeBridge(): NativeBridgeLike | null {
  try {
    const nm = getNativeModulesRuntime();
    if (nm && nm.bridge && typeof nm.bridge.call === 'function') {
      return nm.bridge;
    }
  } catch {
    // ignore in runtimes without NativeModules
  }
  return null;
}

function callNativeBridge(
  name: string,
  data: Record<string, unknown>,
  callback?: (...args: unknown[]) => void,
): boolean {
  const bridge = getNativeBridge();
  if (!bridge || typeof bridge.call !== 'function') {
    return false;
  }
  try {
    bridge.call(name, data, callback ?? (() => {}));
    return true;
  } catch {
    return false;
  }
}

function persistStorageKey(key: PersistedStorageKey, value: string): void {
  callNativeBridge('storage.set', { key, value });
}

function removeStorageKey(key: PersistedStorageKey): void {
  callNativeBridge('storage.remove', { key });
}

function getGlobalEventEmitter(): GlobalEventEmitterLike | null {
  try {
    const lynxRuntime = getLynxRuntime();
    if (!lynxRuntime) {
      return null;
    }
    if (typeof lynxRuntime.getJSModule === 'function') {
      const emitter = lynxRuntime.getJSModule('GlobalEventEmitter') as
        | GlobalEventEmitterLike
        | undefined;
      if (emitter && typeof emitter.addListener === 'function') {
        return emitter;
      }
    }
    const directEmitter = lynxRuntime.GlobalEventEmitter as GlobalEventEmitterLike | undefined;
    if (directEmitter && typeof directEmitter.addListener === 'function') {
      return directEmitter;
    }
  } catch {
    // ignore in runtimes without GlobalEventEmitter
  }
  return null;
}

function isAuthFlowRoute(name: ScreenRoute['name'] | undefined): boolean {
  return name === 'login' || name === 'register' || name === 'forgot-password';
}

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
  initialTheme,
  initialLocale,
  initialRoute = { name: 'home' },
}: AppProviderProps) {
  // Read lynx.__globalProps synchronously on initial mount so apiBaseUrl & auth token
  // are applied before any child screen fires initial data fetches.
  const [bootProps] = useState<LynxGlobalProps>(() => {
    const props = readGlobalProps();
    if (props.apiBaseUrl) {
      setApiBaseUrl(props.apiBaseUrl);
    }
    if (props.token) {
      setAuthToken(props.token);
    }
    return props;
  });

  const [theme, setThemeState] = useState<ThemeMode>(
    () => initialTheme ?? bootProps.theme ?? 'dark',
  );
  const [locale, setLocaleState] = useState<LanguageCode>(
    () => initialLocale ?? bootProps.locale ?? 'en',
  );
  const [token, setToken] = useState<string | null>(() => bootProps.token ?? null);
  const [userId, setUserId] = useState<string | null>(() => bootProps.userId ?? null);
  const [user, setUser] = useState<IUserProfile | null>(null);
  const [sessionExpired, setSessionExpired] = useState<boolean>(false);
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

  const backHandlersRef = useRef<Map<string, RegisteredBackHandler>>(new Map());
  const [backHandlerCount, setBackHandlerCount] = useState<number>(0);

  const chatConversationsRef = useRef<IChatConversation[]>(chatConversations);
  chatConversationsRef.current = chatConversations;
  const chatMessagesRef = useRef<Record<string, IChatMessage[]>>(chatMessagesByConversation);
  chatMessagesRef.current = chatMessagesByConversation;
  const tokenRef = useRef<string | null>(token);
  tokenRef.current = token;
  const userIdRef = useRef<string | null>(userId);
  userIdRef.current = userId;
  const routeStackRef = useRef<ScreenRoute[]>(routeStack);
  routeStackRef.current = routeStack;

  const route = routeStack[routeStack.length - 1] ?? { name: 'home' };
  const activeTab = routeToTab(route);
  const activeTabRef = useRef<TabKey>(activeTab);
  activeTabRef.current = activeTab;

  const isLoggedIn = Boolean(token);
  const isChatThreadActive = route.name === 'chat' && chatThreadActiveState;
  const canGoBack = routeStack.length > 1;
  const canHandleBack = backHandlerCount > 0 || canGoBack || activeTab !== 'home';
  const safeAreaTop = bootProps.safeAreaTop ?? 0;
  const safeAreaBottom = bootProps.safeAreaBottom ?? 0;

  useEffect(() => {
    if (route.name !== 'chat') {
      setChatThreadActiveState(false);
    }
  }, [route.name]);

  // Keep host chrome background/status-bar synced with theme
  useEffect(() => {
    callNativeBridge('theme.set', { theme });
  }, [theme]);

  // Keep Android OnBackPressedCallback synced with back-navigation availability
  useEffect(() => {
    callNativeBridge('nav.canGoBack', { canGoBack: canHandleBack });
  }, [canHandleBack]);

  const setChatThreadActive = useCallback((active: boolean) => {
    setChatThreadActiveState(active);
  }, []);

  const setTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
    persistStorageKey('theme', mode);
    callNativeBridge('theme.set', { theme: mode });
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      persistStorageKey('theme', next);
      callNativeBridge('theme.set', { theme: next });
      return next;
    });
  }, []);

  const setLocale = useCallback((lang: LanguageCode) => {
    setLocaleState(lang);
    persistStorageKey('locale', lang);
  }, []);

  const cycleLocale = useCallback(() => {
    setLocaleState((prev) => {
      const next = getNextLocale(prev);
      persistStorageKey('locale', next);
      return next;
    });
  }, []);

  const t = useCallback(
    (key: string, params?: Record<string, string | number>) => translate(locale, key, params),
    [locale],
  );

  const dismissSessionExpired = useCallback(() => {
    setSessionExpired(false);
  }, []);

  const setSession = useCallback(
    (nextToken: string, nextUserId: string, nextUser: IUserProfile | null = null) => {
      setAuthToken(nextToken);
      tokenRef.current = nextToken;
      userIdRef.current = nextUserId;
      setToken(nextToken);
      setUserId(nextUserId);
      setUser(nextUser);
      setSessionExpired(false);
      persistStorageKey('token', nextToken);
      if (nextUserId) {
        persistStorageKey('userId', nextUserId);
      }
    },
    [],
  );

  const clearSession = useCallback(() => {
    setAuthToken(null);
    tokenRef.current = null;
    userIdRef.current = null;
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
    removeStorageKey('token');
    removeStorageKey('userId');
  }, []);

  const refreshProfileInternal = useCallback(
    async (overrideToken?: string): Promise<IUserProfile | null> => {
      const activeToken = overrideToken ?? tokenRef.current;
      if (!activeToken) {
        return null;
      }
      const profile = await getProfile(activeToken);
      let enriched: IUserProfile = profile;

      if (!enriched.fullName || !enriched.avatarImageUrl) {
        try {
          const cvRes = await getMyCv(activeToken);
          const cvUser = cvRes.user;
          if (cvUser) {
            enriched = {
              ...enriched,
              ...(cvUser.fullName && !enriched.fullName ? { fullName: cvUser.fullName } : {}),
              ...(cvUser.avatarImageUrl && !enriched.avatarImageUrl
                ? { avatarImageUrl: cvUser.avatarImageUrl }
                : {}),
            };
          }
        } catch {
          // Non-fatal: keep base JWT profile if /api/me/cv is unavailable
        }
      }

      if (tokenRef.current !== activeToken) {
        return null;
      }

      setUser(enriched);
      if (typeof enriched.id === 'string' && enriched.id) {
        userIdRef.current = enriched.id;
        setUserId(enriched.id);
        persistStorageKey('userId', enriched.id);
      }
      return enriched;
    },
    [],
  );

  const refreshProfile = useCallback((): Promise<IUserProfile | null> => {
    return refreshProfileInternal();
  }, [refreshProfileInternal]);

  const openRauthySso = useCallback(async (): Promise<RauthySsoLaunchResult> => {
    const url = `${getApiBaseUrl() || DEFAULT_PRODUCTION_API_URL}${API_ENDPOINTS.AUTH_RAUTHY}`;

    const bridge = getNativeBridge();
    if (bridge && typeof bridge.call === 'function') {
      if (bootProps.ssoSupported === false) {
        return { launched: false, fallbackUrl: url };
      }
      try {
        return await new Promise<RauthySsoLaunchResult>((resolve) => {
          let settled = false;
          const finish = (result: RauthySsoLaunchResult) => {
            if (!settled) {
              settled = true;
              resolve(result);
            }
          };
          const timer = setTimeout(() => {
            finish({ launched: true });
          }, 400);

          bridge.call?.('auth.openSso', { url }, (res: unknown) => {
            clearTimeout(timer);
            if (res === false) {
              finish({ launched: false, fallbackUrl: url });
              return;
            }
            if (res && typeof res === 'object' && 'launched' in res) {
              const launched = Boolean((res as { launched?: unknown }).launched);
              finish(launched ? { launched: true } : { launched: false, fallbackUrl: url });
              return;
            }
            finish({ launched: true });
          });
        });
      } catch {
        return { launched: false, fallbackUrl: url };
      }
    }

    try {
      if (
        typeof window !== 'undefined' &&
        window.location &&
        typeof window.location.assign === 'function' &&
        typeof window.location.origin === 'string' &&
        window.location.origin.startsWith('http')
      ) {
        window.location.assign(url);
        return { launched: true };
      }
    } catch {
      // Fall back to returning the URL when direct browser navigation is unavailable
    }

    return { launched: false, fallbackUrl: url };
  }, [bootProps.ssoSupported]);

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

  const navigateReplace = useCallback((target: ReplaceableRoute) => {
    const nextRoute: ScreenRoute =
      typeof target === 'string' ? ({ name: target } as ScreenRoute) : target;
    setRouteStack((prev) => {
      if (prev.length <= 1) {
        return [nextRoute];
      }
      const base = prev.slice(0, -1);
      const newTop = base[base.length - 1];
      if (
        newTop &&
        newTop.name === nextRoute.name &&
        nextRoute.name !== 'post-detail' &&
        nextRoute.name !== 'chat'
      ) {
        return base;
      }
      if (nextRoute.name === 'profile') {
        let trimIdx = base.length;
        while (trimIdx > 0 && isAuthFlowRoute(base[trimIdx - 1]?.name)) {
          trimIdx -= 1;
        }
        return [...base.slice(0, trimIdx), nextRoute];
      }
      return [...base, nextRoute];
    });
  }, []);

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

  const registerBackHandler = useCallback(
    (id: string, priority: number, handler: BackHandler): (() => void) => {
      const entry: RegisteredBackHandler = { id, priority, handler };
      backHandlersRef.current.set(id, entry);
      setBackHandlerCount(backHandlersRef.current.size);

      return () => {
        if (backHandlersRef.current.get(id) === entry) {
          backHandlersRef.current.delete(id);
          setBackHandlerCount(backHandlersRef.current.size);
        }
      };
    },
    [],
  );

  // Register global 401 unauthorized handler before cold-start profile/notifications/chat fetches
  useEffect(() => {
    const handleUnauthorized = () => {
      if (!tokenRef.current) {
        return;
      }
      clearSession();
      setSessionExpired(true);
      navigateReplace('login');
    };
    setOnUnauthorized(handleUnauthorized);
    return () => {
      clearOnUnauthorized(handleUnauthorized);
    };
  }, [clearSession, navigateReplace]);

  // Verify and enrich profile on cold start when a persisted token was injected via __globalProps
  useEffect(() => {
    if (!bootProps.token) {
      return;
    }
    void refreshProfileInternal(bootProps.token).catch(() => {
      // 401 is handled centrally by setOnUnauthorized; transient offline errors keep cached token
    });
  }, [bootProps.token, refreshProfileInternal]);

  // Subscribe to host -> Lynx GlobalEventEmitter events ('androidBack' & 'ssoSession')
  useEffect(() => {
    const emitter = getGlobalEventEmitter();
    if (!emitter || typeof emitter.addListener !== 'function') {
      return;
    }

    const handleAndroidBack = () => {
      const entries = Array.from(backHandlersRef.current.values()).sort(
        (a, b) => b.priority - a.priority,
      );
      for (const entry of entries) {
        try {
          if (entry.handler()) {
            return;
          }
        } catch {
          // Continue to next handler if a back handler throws
        }
      }
      if (routeStackRef.current.length > 1) {
        goBack();
        return;
      }
      if (activeTabRef.current !== 'home') {
        setRouteStack([{ name: 'home' }]);
      }
    };

    const handleSsoSession = (...args: unknown[]) => {
      const first = args[0];
      const raw = Array.isArray(first) ? first[0] : first;
      if (!raw || typeof raw !== 'object') {
        return;
      }
      const payload = raw as Partial<SsoSessionEventPayload>;
      const nextToken = typeof payload.token === 'string' ? payload.token.trim() : '';
      const nextUserId = typeof payload.userId === 'string' ? payload.userId.trim() : '';
      if (!nextToken) {
        return;
      }

      setSession(nextToken, nextUserId);
      void refreshProfileInternal(nextToken).catch(() => {
        // Keep session active even if profile refresh hits a transient network error
      });

      setRouteStack((prev) => {
        const top = prev[prev.length - 1];
        if (!top || !isAuthFlowRoute(top.name)) {
          return prev;
        }
        let trimIdx = prev.length;
        while (trimIdx > 0 && isAuthFlowRoute(prev[trimIdx - 1]?.name)) {
          trimIdx -= 1;
        }
        const below = prev.slice(0, trimIdx);
        if (below.length > 0 && below[below.length - 1]?.name !== 'home') {
          return below;
        }
        return [...below, { name: 'profile' }];
      });
    };

    emitter.addListener('androidBack', handleAndroidBack);
    emitter.addListener('ssoSession', handleSsoSession);

    return () => {
      try {
        emitter.removeListener?.('androidBack', handleAndroidBack);
        emitter.removeListener?.('ssoSession', handleSsoSession);
      } catch {
        // ignore listener cleanup errors
      }
    };
  }, [goBack, setSession, refreshProfileInternal]);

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

          // When polling fallback detects a newer message on an already-loaded thread,
          // refresh that thread's messages automatically so open chats stay live without SSE.
          const cached = chatMessagesRef.current[incomingConv.id];
          if (cached && incomingConv.lastMessageAt) {
            const incomingTs = Date.parse(incomingConv.lastMessageAt) || 0;
            const latestCachedTs =
              cached.length > 0 ? Date.parse(cached[cached.length - 1]?.createdAt || '') || 0 : 0;
            if (incomingTs > latestCachedTs) {
              getChatMessages(incomingConv.id, 50, token)
                .then((msgRes) => {
                  if (!cancelled && msgRes.messages.length > 0) {
                    setChatMessagesByConversation((prev) => ({
                      ...prev,
                      [incomingConv.id]: mergeMessagesChronologically(
                        prev[incomingConv.id] ?? [],
                        msgRes.messages,
                      ),
                    }));
                  }
                })
                .catch(() => {
                  // Non-fatal if background poll message resync fails
                });
            }
          }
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
      sessionExpired,
      dismissSessionExpired,
      openRauthySso,
      setSession,
      clearSession,
      refreshProfile,
    }),
    [
      token,
      userId,
      user,
      isLoggedIn,
      sessionExpired,
      dismissSessionExpired,
      openRauthySso,
      setSession,
      clearSession,
      refreshProfile,
    ],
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
      canGoBack,
      canHandleBack,
      safeAreaTop,
      safeAreaBottom,
      navigateTab,
      navigateReplace,
      registerBackHandler,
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
      setTheme,
      toggleTheme,
      locale,
      setLocale,
      cycleLocale,
      t,
      auth,
      activeTab,
      route,
      canGoBack,
      canHandleBack,
      safeAreaTop,
      safeAreaBottom,
      navigateTab,
      navigateReplace,
      registerBackHandler,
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
