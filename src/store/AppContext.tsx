import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from '@lynx-js/react';

import { getMyCv, getProfile } from '../api/auth';
import {
  API_ENDPOINTS,
  DEFAULT_PRODUCTION_API_URL,
  clearOnUnauthorized,
  getApiBaseUrl,
  setApiBaseUrl,
  setAuthToken,
  setOnUnauthorized,
} from '../api/runtime';
import { getNextLocale, translate } from '../i18n';
import { isWinterSnowSeason, msUntilNextLocalMidnight } from '../lib/winterSeason';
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
  extractSafeAreaInsetsFromPayload,
  extractThemeModeFromPayload,
  getGlobalEventEmitter,
  getNativeBridge,
  isAuthFlowRoute,
  isValidHttpsUrl,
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
import type {
  AppContextValue,
  AppProviderProps,
  AuthState,
  BackHandler,
  SystemThemeWindowLike,
} from './app/types';
import { useAppChatState } from './app/useAppChatState';
import { useAppNavigation } from './app/useAppNavigation';
import { useAppNotifications } from './app/useAppNotifications';

export type { AppContextValue, AppProviderProps, AuthState, BackHandler };

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider(props: AppProviderProps) {
  if (__MAIN_THREAD__) {
    return (
      <AppContext.Provider value={createMainThreadAppContext(props)}>
        {props.children}
      </AppContext.Provider>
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

  const [themePreference, setThemePreferenceState] = useState<ThemePreference>(
    () =>
      initialTheme ??
      initialThemePreference ??
      bootProps.themePreference ??
      bootProps.theme ??
      readPersistedThemePreference() ??
      'system',
  );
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

  const clearSession = useCallback(() => {
    const previousToken = tokenRef.current;
    chatResetRef.current?.(previousToken);
    notif.resetNotificationsState();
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
  }, [notif]);

  const refreshProfileInternal = useCallback(
    async (overrideToken?: string): Promise<IUserProfile | null> => {
      const activeToken = overrideToken ?? tokenRef.current;
      if (!activeToken) {
        return null;
      }
      const profile = await getProfile(activeToken);
      const existing = userRef.current;
      let enriched: IUserProfile = {
        ...profile,
        fullName: profile.fullName?.trim() || existing?.fullName?.trim() || '',
        avatarImageUrl:
          profile.avatarImageUrl?.trim() || existing?.avatarImageUrl?.trim() || undefined,
      };
      try {
        const cvRes = await getMyCv(activeToken);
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
      } catch {}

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
    if (route.name !== 'chat') {
      chat.setChatThreadActiveState(false);
      chat.activeChatConversationIdRef.current = null;
      chat.setActiveChatConversationIdState(null);
    }
  }, [route.name, chat.activeChatConversationIdRef, chat.setActiveChatConversationIdState, chat.setChatThreadActiveState]);

  useEffect(() => {
    const cleanups: Array<() => void> = [];
    const applySystemTheme = (next: ThemeMode) => {
      systemThemeRef.current = next;
      setSystemTheme(next);
    };
    try {
      const win =
        typeof window !== 'undefined' ? (window as unknown as SystemThemeWindowLike) : undefined;
      if (win && typeof win.matchMedia === 'function') {
        const mediaQuery = win.matchMedia('(prefers-color-scheme: dark)');
        const onMediaChange = (evt: { matches: boolean }) => {
          applySystemTheme(evt.matches ? 'dark' : 'light');
        };
        if (typeof mediaQuery.addEventListener === 'function') {
          mediaQuery.addEventListener('change', onMediaChange);
          cleanups.push(() => mediaQuery.removeEventListener?.('change', onMediaChange));
        } else if (typeof mediaQuery.addListener === 'function') {
          mediaQuery.addListener(onMediaChange);
          cleanups.push(() => mediaQuery.removeListener?.(onMediaChange));
        }
      }
      if (win) {
        const previousHook = win.__cncSystemThemeChanged;
        const wrappedHook = (next: ThemeMode) => {
          const parsed = extractThemeModeFromPayload(next);
          if (parsed) applySystemTheme(parsed);
          if (typeof previousHook === 'function') previousHook(next);
        };
        win.__cncSystemThemeChanged = wrappedHook;
        cleanups.push(() => {
          if (win.__cncSystemThemeChanged === wrappedHook) {
            if (previousHook) win.__cncSystemThemeChanged = previousHook;
            else delete win.__cncSystemThemeChanged;
          }
        });
      }
    } catch {}
    const emitter = getGlobalEventEmitter();
    if (emitter && typeof emitter.addListener === 'function') {
      const onSystemThemeEvent = (...args: unknown[]) => {
        const parsed = extractThemeModeFromPayload(args[0]);
        if (parsed) applySystemTheme(parsed);
      };
      emitter.addListener('systemThemeChanged', onSystemThemeEvent);
      cleanups.push(() => {
        try {
          emitter.removeListener?.('systemThemeChanged', onSystemThemeEvent);
        } catch {}
      });
    }
    return () => {
      for (const cleanup of cleanups) {
        try {
          cleanup();
        } catch {}
      }
    };
  }, []);

  useEffect(() => {
    const cleanups: Array<() => void> = [];
    const applySafeArea = (nextTop?: number, nextBottom?: number) => {
      if (typeof nextTop === 'number' && Number.isFinite(nextTop) && nextTop >= 0) {
        setSafeAreaTop((prev) => (prev === nextTop ? prev : nextTop));
      }
      if (typeof nextBottom === 'number' && Number.isFinite(nextBottom) && nextBottom >= 0) {
        setSafeAreaBottom((prev) => (prev === nextBottom ? prev : nextBottom));
      }
    };
    const latestProps = readGlobalProps();
    applySafeArea(latestProps.safeAreaTop, latestProps.safeAreaBottom);
    try {
      const win =
        typeof window !== 'undefined' ? (window as unknown as SystemThemeWindowLike) : undefined;
      if (win) {
        const previousHook = win.__cncSafeAreaInsets;
        const wrappedHook = (top: number, bottom: number) => {
          applySafeArea(top, bottom);
          if (typeof previousHook === 'function') previousHook(top, bottom);
        };
        win.__cncSafeAreaInsets = wrappedHook;
        cleanups.push(() => {
          if (win.__cncSafeAreaInsets === wrappedHook) {
            if (previousHook) win.__cncSafeAreaInsets = previousHook;
            else delete win.__cncSafeAreaInsets;
          }
        });
      }
    } catch {}
    const emitter = getGlobalEventEmitter();
    if (emitter && typeof emitter.addListener === 'function') {
      const onSafeAreaEvent = (...args: unknown[]) => {
        const patch = extractSafeAreaInsetsFromPayload(args[0]);
        applySafeArea(patch.safeAreaTop, patch.safeAreaBottom);
      };
      emitter.addListener('safeAreaInsetsChanged', onSafeAreaEvent);
      cleanups.push(() => {
        try {
          emitter.removeListener?.('safeAreaInsetsChanged', onSafeAreaEvent);
        } catch {}
      });
    }
    return () => {
      for (const cleanup of cleanups) {
        try {
          cleanup();
        } catch {}
      }
    };
  }, []);

  useEffect(() => {
    const palette = getPresetPaletteColors(themePreset, theme);
    callNativeBridge('theme.set', {
      theme,
      themePreference,
      themePreset,
      canvasBg: palette.canvasBg,
    });
  }, [theme, themePreference, themePreset]);

  useEffect(() => {
    if (initialWinterSeason !== undefined) {
      return;
    }
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const syncSeason = () => {
      const next = isWinterSnowSeason();
      isWinterSeasonRef.current = next;
      setIsWinterSeason((prev) => (prev === next ? prev : next));
    };
    const scheduleMidnightSync = () => {
      if (timerId !== null) clearTimeout(timerId);
      timerId = setTimeout(() => {
        syncSeason();
        scheduleMidnightSync();
      }, msUntilNextLocalMidnight());
    };
    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        syncSeason();
        scheduleMidnightSync();
      }
    };
    syncSeason();
    scheduleMidnightSync();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    return () => {
      if (timerId !== null) clearTimeout(timerId);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [initialWinterSeason]);

  useEffect(() => {
    callNativeBridge('snowfall.set', { enabled: snowfallEnabled });
    try {
      if (typeof document !== 'undefined' && document.documentElement) {
        document.documentElement.dataset.snowfall =
          isWinterSeason && snowfallEnabled ? 'on' : 'off';
      }
    } catch {}
  }, [isWinterSeason, snowfallEnabled]);

  useEffect(() => {
    callNativeBridge('nav.canGoBack', { canGoBack: canHandleBack });
  }, [canHandleBack]);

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
    if (!bootProps.token) return;
    void refreshProfileInternal(bootProps.token).catch(() => {});
  }, [bootProps.token, refreshProfileInternal]);

  const setThemePreference = useCallback((pref: ThemePreference) => {
    setThemePreferenceState(pref);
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

  const setThemePreset = useCallback(
    (nextPreset: ThemePresetId) => {
      const normalized = normalizeThemePreset(nextPreset);
      setThemePresetState(normalized);
      themePresetRef.current = normalized;
      persistStorageKey('themePreset', normalized);
      const palette = getPresetPaletteColors(normalized, themeRef.current);
      callNativeBridge('theme.set', {
        theme: themeRef.current,
        themePreference,
        themePreset: normalized,
        canvasBg: palette.canvasBg,
      });
    },
    [themePreference],
  );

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
          const timer = setTimeout(() => finish({ launched: true }), 400);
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
    } catch {}
    return { launched: false, fallbackUrl: url };
  }, [bootProps.ssoSupported]);

  const openExternalUrl = useCallback((url: string): boolean => {
    const safeUrl = isValidHttpsUrl(url);
    if (!safeUrl) return false;
    if (callNativeBridge('browser.openUrl', { url: safeUrl })) return true;
    try {
      const win =
        typeof window !== 'undefined' ? (window as unknown as SystemThemeWindowLike) : undefined;
      if (win && typeof win.open === 'function') {
        win.open(safeUrl, '_blank', 'noopener,noreferrer');
        return true;
      }
    } catch {}
    return false;
  }, []);

  const shareNative = useCallback(
    async (payload: { title: string; text?: string; url: string }): Promise<boolean> => {
      const title = payload.title?.trim() || '';
      const text = payload.text?.trim() || title;
      const safeUrl = payload.url ? (isValidHttpsUrl(payload.url) ?? '') : '';
      if (!title && !text && !safeUrl) return false;
      const bridge = getNativeBridge();
      if (bridge && typeof bridge.call === 'function') {
        try {
          const bridgeShared = await new Promise<boolean>((resolve) => {
            let settled = false;
            const finish = (ok: boolean) => {
              if (!settled) {
                settled = true;
                resolve(ok);
              }
            };
            const timer = setTimeout(() => finish(true), 350);
            bridge.call?.('share.native', { title, text, url: safeUrl }, (res: unknown) => {
              clearTimeout(timer);
              if (res === false) {
                finish(false);
                return;
              }
              if (res && typeof res === 'object' && 'shared' in res) {
                finish(Boolean((res as { shared?: unknown }).shared));
                return;
              }
              finish(true);
            });
          });
          if (bridgeShared) return true;
        } catch {}
      }
      try {
        const navObj =
          typeof navigator !== 'undefined'
            ? (navigator as unknown as {
                share?: (data: { title?: string; text?: string; url?: string }) => Promise<void>;
              })
            : undefined;
        if (navObj && typeof navObj.share === 'function') {
          await navObj.share({
            title: title || undefined,
            text: text || undefined,
            url: safeUrl || undefined,
          });
          return true;
        }
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') return true;
      }
      return false;
    },
    [],
  );

  const copyTextToClipboard = useCallback(async (rawText: string): Promise<boolean> => {
    const cleanText = rawText.trim();
    if (!cleanText) return false;
    const bridge = getNativeBridge();
    if (bridge && typeof bridge.call === 'function') {
      try {
        const bridgeCopied = await new Promise<boolean>((resolve) => {
          let settled = false;
          const finish = (ok: boolean) => {
            if (!settled) {
              settled = true;
              resolve(ok);
            }
          };
          const timer = setTimeout(() => finish(true), 350);
          bridge.call?.('clipboard.write', { text: cleanText }, (res: unknown) => {
            clearTimeout(timer);
            if (res === false) {
              finish(false);
              return;
            }
            if (res && typeof res === 'object' && 'copied' in res) {
              finish(Boolean((res as { copied?: unknown }).copied));
              return;
            }
            finish(true);
          });
        });
        if (bridgeCopied) return true;
      } catch {}
    }
    try {
      const navObj =
        typeof navigator !== 'undefined'
          ? (navigator as unknown as {
              clipboard?: { writeText?: (value: string) => Promise<void> };
            })
          : undefined;
      if (navObj?.clipboard && typeof navObj.clipboard.writeText === 'function') {
        await navObj.clipboard.writeText(cleanText);
        return true;
      }
    } catch {}
    try {
      if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
        const textarea = document.createElement('textarea');
        textarea.value = cleanText;
        textarea.setAttribute('readonly', 'true');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        const ok =
          typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
        document.body.removeChild(textarea);
        return ok;
      }
    } catch {}
    return false;
  }, []);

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
      auth,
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
      finishDeletePost: nav.finishDeletePost,
      openChat: nav.openChat,
      clearChatRouteConversation: nav.clearChatRouteConversation,
      openAbout: nav.openAbout,
      navigateAuth: nav.navigateAuth,
      goBack: nav.goBack,
      isChatThreadActive,
      setChatThreadActive: chat.setChatThreadActive,
      isBubbleMode,
      activeChatConversationId: chat.activeChatConversationId,
      setActiveChatConversationId: chat.setActiveChatConversationId,
      chatNavigationNonce,
      postsVersion,
      bumpPostsVersion,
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
      chatConversations: chat.chatConversations,
      totalUnreadChat: chat.totalUnreadChat,
      chatConnected: chat.chatConnected,
      chatLoading: chat.chatLoading,
      chatListError: chat.chatListError,
      chatMessagesByConversation: chat.chatMessagesByConversation,
      presenceByUserId: chat.presenceByUserId,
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
      shareNative,
      copyTextToClipboard,
      dmPostAuthor: chat.dmPostAuthor,
      markChatRead: chat.markChatRead,
      subscribeCallEvents: chat.subscribeCallEvents,
      subscribeCallResync: chat.subscribeCallResync,
      openExternalUrl,
      openDirectChatByUsername: chat.openDirectChatByUsername,
      uploadGroupAvatar: chat.uploadGroupAvatar,
      removeGroupAvatar: chat.removeGroupAvatar,
      updateGroupMemberNickname: chat.updateGroupMemberNickname,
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
      auth,
      nav,
      route,
      canGoBack,
      canHandleBack,
      safeAreaTop,
      safeAreaBottom,
      isChatThreadActive,
      chat,
      isBubbleMode,
      chatNavigationNonce,
      postsVersion,
      bumpPostsVersion,
      notif,
      forwardModalPost,
      forwardModalHint,
      externalSharePost,
      shareNative,
      copyTextToClipboard,
      openExternalUrl,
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
    throw new Error('useApp must be used within an AppProvider');
  }
  return ctx;
}
