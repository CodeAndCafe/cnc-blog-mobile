import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from '@lynx-js/react';

import { getMyCv, getProfile } from '../api/auth';
import {
  clearOnUnauthorized,
  setApiBaseUrl,
  setAuthToken,
  setOnUnauthorized,
} from '../api/runtime';
import { getNextLocale, translate } from '../i18n';
import { isWinterSnowSeason } from '../lib/winterSeason';
import {
  DEFAULT_THEME_PRESET,
  getPresetPaletteColors,
  normalizeThemePreset,
} from '../styles/themePresets';
import type {
  IPostItem,
  IUserProfile,
  LanguageCode,
  LynxGlobalProps,
  RauthySsoLaunchResult,
  ScreenRoute,
  ThemeMode,
  ThemePreference,
  ThemePresetId,
} from '../types/models';
import {
  callNativeBridge,
  createMainThreadAppContext,
  detectInitialSystemTheme,
  isAuthFlowRoute,
  persistStorageKey,
  readGlobalProps,
  readPersistedLocale,
  readPersistedSnowfallEnabled,
  readPersistedThemePreference,
  readPersistedThemePreset,
  removeStorageKey,
  rootRouteForTab,
  syncSnowfallDomAndStorage,
} from './app/bootHelpers';
import {
  AppContext,
  AppOverlayStateContext,
  AuthContext,
  CallBridgeCallbacksContext,
  ChatStoreContext,
  ChatUnreadContext,
  MarkStartupReadyContext,
  NavigationContext,
  NotificationsContext,
  StartupReadyContext,
  ThemeLocaleContext,
  useApp,
  useAppOverlayState,
  useAuth,
  useCallBridgeCallbacks,
  useChatStore,
  useChatUnreadCount,
  useMarkStartupServicesReady,
  useNavigation,
  useNotifications,
  useOptionalApp,
  useOptionalAuth,
  useOptionalChatStore,
  useOptionalNavigation,
  useOptionalNotifications,
  useOptionalThemeLocale,
  useStartupServicesReady,
  useThemeLocale,
} from './app/contexts';
import {
  launchRauthySso,
  openExternalHttpsUrl,
  performClipboardCopy,
  performNativeShare,
} from './app/nativeBridgeActions';
import {
  COLD_STARTUP_DEFER_MS,
  type AppContextValue,
  type AppOverlayStateValue,
  type AppProviderProps,
  type AuthState,
  type BackHandler,
  type CallBridgeCallbacksValue,
  type ChatStoreContextValue,
  type NavigationContextValue,
  type NotificationsContextValue,
  type RefreshChatConversationsOptions,
  type ThemeLocaleContextValue,
} from './app/types';
import { useAppChatState } from './app/useAppChatState';
import { useAppNavigation } from './app/useAppNavigation';
import { useAppNotifications } from './app/useAppNotifications';
import { useHostEnvironmentSync } from './app/useHostEnvironmentSync';

export type {
  AppContextValue,
  AppOverlayStateValue,
  AppProviderProps,
  AuthState,
  BackHandler,
  CallBridgeCallbacksValue,
  ChatStoreContextValue,
  NavigationContextValue,
  NotificationsContextValue,
  RefreshChatConversationsOptions,
  ThemeLocaleContextValue,
};

export {
  useApp,
  useAppOverlayState,
  useAuth,
  useCallBridgeCallbacks,
  useChatStore,
  useChatUnreadCount,
  useMarkStartupServicesReady,
  useNavigation,
  useNotifications,
  useOptionalApp,
  useOptionalAuth,
  useOptionalChatStore,
  useOptionalNavigation,
  useOptionalNotifications,
  useOptionalThemeLocale,
  useStartupServicesReady,
  useThemeLocale,
};

export function AppProvider(props: AppProviderProps) {
  if (__MAIN_THREAD__) {
    const mtsCtx = createMainThreadAppContext(props);
    return (
      <ThemeLocaleContext.Provider value={mtsCtx}>
        <AuthContext.Provider value={mtsCtx.auth}>
          <NavigationContext.Provider value={mtsCtx}>
            <NotificationsContext.Provider value={mtsCtx}>
              <AppContext.Provider value={mtsCtx}>{props.children}</AppContext.Provider>
            </NotificationsContext.Provider>
          </NavigationContext.Provider>
        </AuthContext.Provider>
      </ThemeLocaleContext.Provider>
    );
  }

  const {
    children,
    initialTheme,
    initialThemePreference,
    initialThemePreset,
    initialWinterSeason,
    initialSnowfallEnabled,
    initialLocale,
    initialRoute,
    deferColdStartup = false,
  } = props;

  const [bootProps] = useState<LynxGlobalProps>(() => {
    const bp = readGlobalProps();
    if (bp.apiBaseUrl) {
      setApiBaseUrl(bp.apiBaseUrl);
    }
    if (bp.token) {
      setAuthToken(bp.token);
    }
    return bp;
  });

  const isBubbleMode = Boolean(bootProps.isBubble);

  const [resolvedInitialRoute] = useState<ScreenRoute>(() => {
    if (initialRoute) {
      return initialRoute;
    }
    if (bootProps.initialConversationId) {
      return { name: 'chat', conversationId: bootProps.initialConversationId };
    }
    if (bootProps.isBubble) {
      return { name: 'chat' };
    }
    return { name: 'home' };
  });

  // On cold logged-in boot onto HomeScreen (via App), give GET /api/posts exclusive network
  // priority until the primary feed settles (or ceiling elapses) before launching secondary
  // background requests & SSE streams.
  const [startupServicesReady, setStartupServicesReady] = useState<boolean>(
    () =>
      !(
        deferColdStartup &&
        Boolean(bootProps.token) &&
        !isBubbleMode &&
        resolvedInitialRoute.name === 'home'
      ),
  );
  const markStartupServicesReady = useCallback(() => {
    setStartupServicesReady((prev) => (prev ? prev : true));
  }, []);

  useEffect(() => {
    if (startupServicesReady) {
      return;
    }
    const timer = setTimeout(() => {
      setStartupServicesReady(true);
    }, COLD_STARTUP_DEFER_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [startupServicesReady]);

  const [themePreference, setThemePreferenceState] = useState<ThemePreference>(
    () =>
      initialTheme ??
      initialThemePreference ??
      bootProps.themePreference ??
      bootProps.theme ??
      readPersistedThemePreference() ??
      'system',
  );
  const themePreferenceRef = useRef<ThemePreference>(themePreference);
  themePreferenceRef.current = themePreference;

  const [systemTheme, setSystemTheme] = useState<ThemeMode>(() =>
    detectInitialSystemTheme(bootProps.systemTheme),
  );
  const systemThemeRef = useRef<ThemeMode>(systemTheme);
  systemThemeRef.current = systemTheme;

  const theme: ThemeMode = themePreference === 'system' ? systemTheme : themePreference;
  const themeRef = useRef<ThemeMode>(theme);
  themeRef.current = theme;

  const [themePreset, setThemePresetState] = useState<ThemePresetId>(
    () =>
      initialThemePreset ??
      bootProps.themePreset ??
      readPersistedThemePreset() ??
      DEFAULT_THEME_PRESET,
  );
  const themePresetRef = useRef<ThemePresetId>(themePreset);
  themePresetRef.current = themePreset;

  const [isWinterSeason, setIsWinterSeason] = useState<boolean>(
    () => initialWinterSeason ?? isWinterSnowSeason(),
  );
  const isWinterSeasonRef = useRef<boolean>(isWinterSeason);
  isWinterSeasonRef.current = isWinterSeason;

  const [snowfallEnabled, setSnowfallEnabledState] = useState<boolean>(
    () =>
      initialSnowfallEnabled ??
      bootProps.snowfallEnabled ??
      readPersistedSnowfallEnabled() ??
      true,
  );
  const snowfallEnabledRef = useRef<boolean>(snowfallEnabled);
  snowfallEnabledRef.current = snowfallEnabled;

  const [locale, setLocaleState] = useState<LanguageCode>(
    () => initialLocale ?? bootProps.locale ?? readPersistedLocale() ?? 'vi',
  );
  const localeRef = useRef<LanguageCode>(locale);
  localeRef.current = locale;

  const [token, setToken] = useState<string | null>(() => bootProps.token ?? null);
  const [userId, setUserId] = useState<string | null>(() => bootProps.userId ?? null);
  const [user, setUser] = useState<IUserProfile | null>(null);
  const [sessionExpired, setSessionExpired] = useState<boolean>(false);
  const [postsVersion, setPostsVersion] = useState<number>(0);
  const [forwardModalPost, setForwardModalPost] = useState<IPostItem | null>(null);
  const [forwardModalHint, setForwardModalHint] = useState<string | null>(null);
  const [externalSharePost, setExternalSharePost] = useState<IPostItem | null>(null);
  const [chatNavigationNonce, setChatNavigationNonce] = useState<number>(0);
  const [safeAreaTop, setSafeAreaTop] = useState<number>(() => bootProps.safeAreaTop ?? 0);
  const [safeAreaBottom, setSafeAreaBottom] = useState<number>(() => bootProps.safeAreaBottom ?? 0);

  const tokenRef = useRef<string | null>(token);
  tokenRef.current = token;
  const userIdRef = useRef<string | null>(userId);
  userIdRef.current = userId;
  const userRef = useRef<IUserProfile | null>(user);
  userRef.current = user;
  const isLoggedIn = Boolean(token);
  const isLoggedInRef = useRef<boolean>(isLoggedIn);
  isLoggedInRef.current = isLoggedIn;

  const t = useCallback(
    (key: string, params?: Record<string, string | number>) => translate(locale, key, params),
    [locale],
  );

  const notif = useAppNotifications({
    token,
    tokenRef,
    isBubbleMode,
    startupReady: startupServicesReady,
    onForceStartupReady: markStartupServicesReady,
    setForwardModalPost,
    setForwardModalHint,
  });

  const navRef = useRef<{
    activeTabRef: { current: string };
    setTabStacks: (updater: (prev: Record<string, ScreenRoute[]>) => Record<string, ScreenRoute[]>) => void;
    navigateReplace: (target: 'login') => void;
  } | null>(null);

  const chatResetRef = useRef<((previousToken: string | null) => void) | null>(null);

  const setSession = useCallback(
    (nextToken: string, nextUserId: string, nextUser: IUserProfile | null = null) => {
      setAuthToken(nextToken);
      tokenRef.current = nextToken;
      isLoggedInRef.current = true;
      userIdRef.current = nextUserId;
      userRef.current = nextUser;
      setToken(nextToken);
      setUserId(nextUserId);
      setUser(nextUser);
      setSessionExpired(false);
      setStartupServicesReady(true);
      persistStorageKey('token', nextToken);
      if (nextUserId) {
        persistStorageKey('userId', nextUserId);
      }
      if (navRef.current && navRef.current.activeTabRef.current !== 'account') {
        navRef.current.setTabStacks((prev) => {
          const accountStack = prev.account;
          const top = accountStack[accountStack.length - 1];
          if (accountStack.length === 1 && isAuthFlowRoute(top?.name)) {
            return { ...prev, account: [{ name: 'profile' }] };
          }
          return prev;
        });
      }
    },
    [],
  );

  const resetNotificationsState = notif.resetNotificationsState;
  const clearSession = useCallback(() => {
    const previousToken = tokenRef.current;
    chatResetRef.current?.(previousToken);
    resetNotificationsState();
    setAuthToken(null);
    tokenRef.current = null;
    isLoggedInRef.current = false;
    userIdRef.current = null;
    userRef.current = null;
    setToken(null);
    setUserId(null);
    setUser(null);
    navRef.current?.setTabStacks((prev) => {
      const accountTop = prev.account[prev.account.length - 1];
      if (accountTop?.name === 'profile') {
        return { ...prev, account: [{ name: 'login' }] };
      }
      return prev;
    });
    removeStorageKey('token');
    removeStorageKey('userId');
  }, [resetNotificationsState]);

  const refreshProfileInternal = useCallback(
    async (overrideToken?: string): Promise<IUserProfile | null> => {
      const activeToken = overrideToken ?? tokenRef.current;
      if (!activeToken) {
        return null;
      }
      const [profile, cvRes] = await Promise.all([
        getProfile(activeToken),
        getMyCv(activeToken).catch(() => null),
      ]);
      const existing = userRef.current;
      let enriched: IUserProfile = {
        ...profile,
        fullName: profile.fullName?.trim() || existing?.fullName?.trim() || '',
        avatarImageUrl:
          profile.avatarImageUrl?.trim() || existing?.avatarImageUrl?.trim() || undefined,
      };
      if (cvRes) {
        const cvUser = cvRes.user;
        const cvFullName =
          typeof cvRes.cv?.fullName === 'string' ? cvRes.cv.fullName.trim() : '';
        const cvAvatarUrl =
          typeof cvRes.cv?.avatarUrl === 'string' ? cvRes.cv.avatarUrl.trim() : '';
        const preferredFullName =
          cvFullName ||
          cvUser?.fullName?.trim() ||
          profile.fullName?.trim() ||
          existing?.fullName?.trim() ||
          '';
        const preferredAvatar =
          cvAvatarUrl ||
          cvUser?.avatarImageUrl?.trim() ||
          profile.avatarImageUrl?.trim() ||
          existing?.avatarImageUrl?.trim() ||
          '';
        enriched = {
          ...enriched,
          ...(preferredFullName ? { fullName: preferredFullName } : {}),
          ...(preferredAvatar ? { avatarImageUrl: preferredAvatar } : {}),
        };
      }

      if (tokenRef.current !== activeToken) {
        return null;
      }
      userRef.current = enriched;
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

  const nav = useAppNavigation({
    resolvedInitialRoute,
    initialLoggedIn: Boolean(bootProps.token),
    isBubbleMode,
    isLoggedInRef,
    setNotificationsOpen: notif.setNotificationsOpen,
    setExternalSharePost,
    setForwardModalPost,
    setForwardModalHint,
    setPostsVersion,
    setChatNavigationNonce,
    setSession,
    refreshProfileInternal,
  });

  navRef.current = {
    activeTabRef: nav.activeTabRef,
    setTabStacks: nav.setTabStacks as unknown as (
      updater: (prev: Record<string, ScreenRoute[]>) => Record<string, ScreenRoute[]>,
    ) => void,
    navigateReplace: nav.navigateReplace,
  };

  const chat = useAppChatState({
    token,
    userId,
    tokenRef,
    userIdRef,
    userRef,
    localeRef,
    isBubbleMode,
    startupReady: startupServicesReady,
    onForceStartupReady: markStartupServicesReady,
    t,
    setNotificationsOpen: notif.setNotificationsOpen,
    navigateAuth: nav.navigateAuth,
    openChat: nav.openChat,
    setForwardModalPost,
    setForwardModalHint,
    setExternalSharePost,
  });
  chatResetRef.current = chat.resetChatOnLogout;

  const currentStack = nav.tabStacks[nav.activeTab] ?? [rootRouteForTab(nav.activeTab, isLoggedIn)];
  const route = currentStack[currentStack.length - 1] ?? rootRouteForTab(nav.activeTab, isLoggedIn);
  const isChatThreadActive = route.name === 'chat' && chat.chatThreadActiveState;
  const canGoBack = currentStack.length > 1;
  const canHandleBack = isBubbleMode
    ? nav.backHandlerCount > 0 || canGoBack
    : nav.backHandlerCount > 0 || canGoBack || nav.activeTab !== 'home';

  useEffect(() => {
    if (!startupServicesReady && route.name !== 'home') {
      setStartupServicesReady(true);
    }
  }, [route.name, startupServicesReady]);

  useEffect(() => {
    if (route.name !== 'chat') {
      chat.setChatThreadActiveState(false);
      chat.activeChatConversationIdRef.current = null;
      chat.setActiveChatConversationIdState(null);
    }
  }, [
    route.name,
    chat.activeChatConversationIdRef,
    chat.setActiveChatConversationIdState,
    chat.setChatThreadActiveState,
  ]);

  useHostEnvironmentSync({
    theme,
    themePreference,
    themePreset,
    isWinterSeason,
    snowfallEnabled,
    canHandleBack,
    initialWinterSeason,
    systemThemeRef,
    isWinterSeasonRef,
    setSystemTheme,
    setSafeAreaTop,
    setSafeAreaBottom,
    setIsWinterSeason,
  });

  useEffect(() => {
    const handleUnauthorized = () => {
      if (!tokenRef.current) return;
      clearSession();
      setSessionExpired(true);
      nav.navigateReplace('login');
    };
    setOnUnauthorized(handleUnauthorized);
    return () => {
      clearOnUnauthorized(handleUnauthorized);
    };
  }, [clearSession, nav.navigateReplace]);

  useEffect(() => {
    if (!bootProps.token || !startupServicesReady) return;
    void refreshProfileInternal(bootProps.token).catch(() => {});
  }, [bootProps.token, startupServicesReady, refreshProfileInternal]);

  const setThemePreference = useCallback((pref: ThemePreference) => {
    setThemePreferenceState(pref);
    themePreferenceRef.current = pref;
    persistStorageKey('theme', pref);
    const resolved: ThemeMode = pref === 'system' ? systemThemeRef.current : pref;
    themeRef.current = resolved;
    const palette = getPresetPaletteColors(themePresetRef.current, resolved);
    callNativeBridge('theme.set', {
      theme: resolved,
      themePreference: pref,
      themePreset: themePresetRef.current,
      canvasBg: palette.canvasBg,
    });
  }, []);

  const setThemePreset = useCallback((nextPreset: ThemePresetId) => {
    const normalized = normalizeThemePreset(nextPreset);
    setThemePresetState(normalized);
    themePresetRef.current = normalized;
    persistStorageKey('themePreset', normalized);
    const palette = getPresetPaletteColors(normalized, themeRef.current);
    callNativeBridge('theme.set', {
      theme: themeRef.current,
      themePreference: themePreferenceRef.current,
      themePreset: normalized,
      canvasBg: palette.canvasBg,
    });
  }, []);

  const setTheme = useCallback((mode: ThemeMode) => setThemePreference(mode), [setThemePreference]);
  const toggleTheme = useCallback(
    () => setThemePreference(themeRef.current === 'dark' ? 'light' : 'dark'),
    [setThemePreference],
  );

  const setSnowfallEnabled = useCallback((enabled: boolean) => {
    const next = Boolean(enabled);
    setSnowfallEnabledState(next);
    snowfallEnabledRef.current = next;
    persistStorageKey('snowfallEnabled', next ? 'true' : 'false');
    callNativeBridge('snowfall.set', { enabled: next });
    syncSnowfallDomAndStorage(next, isWinterSeasonRef.current);
  }, []);

  const toggleSnowfall = useCallback(
    () => setSnowfallEnabled(!snowfallEnabledRef.current),
    [setSnowfallEnabled],
  );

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

  const dismissSessionExpired = useCallback(() => setSessionExpired(false), []);
  const refreshProfile = useCallback(() => refreshProfileInternal(), [refreshProfileInternal]);
  const bumpPostsVersion = useCallback(() => setPostsVersion((prev) => prev + 1), []);

  const openRauthySso = useCallback(
    (): Promise<RauthySsoLaunchResult> => launchRauthySso(bootProps.ssoSupported),
    [bootProps.ssoSupported],
  );
  const openExternalUrl = useCallback((url: string): boolean => openExternalHttpsUrl(url), []);
  const shareNative = useCallback(
    (payload: { title: string; text?: string; url: string }): Promise<boolean> =>
      performNativeShare(payload),
    [],
  );
  const copyTextToClipboard = useCallback(
    (rawText: string): Promise<boolean> => performClipboardCopy(rawText),
    [],
  );

  const themeLocaleValue = useMemo<ThemeLocaleContextValue>(
    () => ({
      theme,
      themePreference,
      themePreset,
      setThemePreference,
      setThemePreset,
      setTheme,
      toggleTheme,
      isWinterSeason,
      snowfallEnabled,
      setSnowfallEnabled,
      toggleSnowfall,
      locale,
      setLocale,
      cycleLocale,
      t,
    }),
    [
      theme,
      themePreference,
      themePreset,
      setThemePreference,
      setThemePreset,
      setTheme,
      toggleTheme,
      isWinterSeason,
      snowfallEnabled,
      setSnowfallEnabled,
      toggleSnowfall,
      locale,
      setLocale,
      cycleLocale,
      t,
    ],
  );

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

  const navigationValue = useMemo<NavigationContextValue>(
    () => ({
      activeTab: nav.activeTab,
      route,
      canGoBack,
      canHandleBack,
      safeAreaTop,
      safeAreaBottom,
      navigateTab: nav.navigateTab,
      navigateReplace: nav.navigateReplace,
      registerBackHandler: nav.registerBackHandler,
      openPost: nav.openPost,
      openEditPost: nav.openEditPost,
      finishEditPost: nav.finishEditPost,
      syncPostRouteSlug: nav.syncPostRouteSlug,
      finishDeletePost: nav.finishDeletePost,
      openChat: nav.openChat,
      clearChatRouteConversation: nav.clearChatRouteConversation,
      openAbout: nav.openAbout,
      navigateAuth: nav.navigateAuth,
      goBack: nav.goBack,
      isChatThreadActive,
      isBubbleMode,
      chatNavigationNonce,
      postsVersion,
      bumpPostsVersion,
      openExternalUrl,
      shareNative,
      copyTextToClipboard,
    }),
    [
      nav,
      route,
      canGoBack,
      canHandleBack,
      safeAreaTop,
      safeAreaBottom,
      isChatThreadActive,
      isBubbleMode,
      chatNavigationNonce,
      postsVersion,
      bumpPostsVersion,
      openExternalUrl,
      shareNative,
      copyTextToClipboard,
    ],
  );

  const notificationsValue = useMemo<NotificationsContextValue>(
    () => ({
      notifications: notif.notifications,
      unreadNotifications: notif.unreadNotifications,
      notificationsLoading: notif.notificationsLoading,
      notificationsOpen: notif.notificationsOpen,
      openNotifications: notif.openNotifications,
      closeNotifications: notif.closeNotifications,
      toggleNotifications: notif.toggleNotifications,
      notificationsConnected: notif.notificationsConnected,
      isMarkingAllNotifications: notif.isMarkingAllNotifications,
      latestNotificationToast: notif.latestNotificationToast,
      dismissNotificationToast: notif.dismissNotificationToast,
      refreshNotifications: notif.refreshNotifications,
      markNotificationAsRead: notif.markNotificationAsRead,
      markAllNotificationsAsRead: notif.markAllNotificationsAsRead,
    }),
    [notif],
  );

  const callBridgeCallbacksValue = useMemo<CallBridgeCallbacksValue>(
    () => ({
      subscribeCallEvents: chat.subscribeCallEvents,
      subscribeCallResync: chat.subscribeCallResync,
    }),
    [chat.subscribeCallEvents, chat.subscribeCallResync],
  );

  const chatStoreValue = useMemo<ChatStoreContextValue>(
    () => ({
      chatConversations: chat.chatConversations,
      totalUnreadChat: chat.totalUnreadChat,
      chatConnected: chat.chatConnected,
      chatLoading: chat.chatLoading,
      chatListError: chat.chatListError,
      chatMessagesByConversation: chat.chatMessagesByConversation,
      presenceByUserId: chat.presenceByUserId,
      setChatThreadActive: chat.setChatThreadActive,
      activeChatConversationId: chat.activeChatConversationId,
      setActiveChatConversationId: chat.setActiveChatConversationId,
      refreshChatConversations: chat.refreshChatConversations,
      upsertChatConversation: chat.upsertChatConversation,
      appendChatMessage: chat.appendChatMessage,
      replaceOptimisticChatMessage: chat.replaceOptimisticChatMessage,
      removeChatMessage: chat.removeChatMessage,
      updateChatMessageReactions: chat.updateChatMessageReactions,
      setConversationMessages: chat.setConversationMessages,
      forwardModalPost,
      forwardModalHint,
      openForwardPost: chat.openForwardPost,
      closeForwardPost: chat.closeForwardPost,
      externalSharePost,
      openExternalShare: chat.openExternalShare,
      closeExternalShare: chat.closeExternalShare,
      dmPostAuthor: chat.dmPostAuthor,
      markChatRead: chat.markChatRead,
      subscribeCallEvents: chat.subscribeCallEvents,
      subscribeCallResync: chat.subscribeCallResync,
      openDirectChatByUsername: chat.openDirectChatByUsername,
      uploadGroupAvatar: chat.uploadGroupAvatar,
      removeGroupAvatar: chat.removeGroupAvatar,
      updateGroupMemberNickname: chat.updateGroupMemberNickname,
    }),
    [chat, forwardModalPost, forwardModalHint, externalSharePost],
  );

  const hasNotificationToast = Boolean(notif.latestNotificationToast);
  const hasForwardModalPost = Boolean(forwardModalPost);
  const hasExternalSharePost = Boolean(externalSharePost);
  const overlayStateValue = useMemo<AppOverlayStateValue>(
    () => ({
      notificationsOpen: notif.notificationsOpen,
      hasNotificationToast,
      hasForwardModalPost,
      hasExternalSharePost,
    }),
    [notif.notificationsOpen, hasNotificationToast, hasForwardModalPost, hasExternalSharePost],
  );

  const value = useMemo<AppContextValue>(
    () => ({
      ...themeLocaleValue,
      auth,
      ...navigationValue,
      ...notificationsValue,
      ...chatStoreValue,
    }),
    [themeLocaleValue, auth, navigationValue, notificationsValue, chatStoreValue],
  );

  return (
    <StartupReadyContext.Provider value={startupServicesReady}>
      <MarkStartupReadyContext.Provider value={markStartupServicesReady}>
        <ThemeLocaleContext.Provider value={themeLocaleValue}>
          <AuthContext.Provider value={auth}>
            <NavigationContext.Provider value={navigationValue}>
              <NotificationsContext.Provider value={notificationsValue}>
                <ChatUnreadContext.Provider value={chat.totalUnreadChat}>
                  <CallBridgeCallbacksContext.Provider value={callBridgeCallbacksValue}>
                    <ChatStoreContext.Provider value={chatStoreValue}>
                      <AppOverlayStateContext.Provider value={overlayStateValue}>
                        <AppContext.Provider value={value}>{children}</AppContext.Provider>
                      </AppOverlayStateContext.Provider>
                    </ChatStoreContext.Provider>
                  </CallBridgeCallbacksContext.Provider>
                </ChatUnreadContext.Provider>
              </NotificationsContext.Provider>
            </NavigationContext.Provider>
          </AuthContext.Provider>
        </ThemeLocaleContext.Provider>
      </MarkStartupReadyContext.Provider>
    </StartupReadyContext.Provider>
  );
}
