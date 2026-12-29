import {
  getLynxRuntime,
  getNativeModulesRuntime,
  setApiBaseUrl,
  setAuthToken,
} from '../../api/runtime';
import { translate } from '../../i18n';
import { isWinterSnowSeason } from '../../lib/winterSeason';
import { DEFAULT_THEME_PRESET, isValidThemePreset } from '../../styles/themePresets';
import type {
  IChatConversation,
  IChatUserDirectory,
  IChatUserPresence,
  LanguageCode,
  LynxGlobalProps,
  PersistedStorageKey,
  ScreenRoute,
  TabKey,
  ThemeMode,
  ThemePreference,
  ThemePresetId,
} from '../../types/models';
import { generateUuidV7 } from '../../utils/uuid';
import {
  FALLBACK_STORAGE_PREFIX,
  type AppContextValue,
  type AppProviderProps,
  type GlobalEventEmitterLike,
  type NativeBridgeLike,
  type SystemThemeWindowLike,
} from './types';

export function readGlobalProps(): LynxGlobalProps {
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
    if (
      obj.themePreference === 'system' ||
      obj.themePreference === 'dark' ||
      obj.themePreference === 'light'
    ) {
      result.themePreference = obj.themePreference;
    } else if (obj.theme === 'system') {
      result.themePreference = 'system';
    }
    if (obj.systemTheme === 'dark' || obj.systemTheme === 'light') {
      result.systemTheme = obj.systemTheme;
    }
    if (isValidThemePreset(obj.themePreset)) {
      result.themePreset = obj.themePreset;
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
    if (typeof obj.isBubble === 'boolean') {
      result.isBubble = obj.isBubble;
    }
    if (
      typeof obj.initialConversationId === 'string' &&
      obj.initialConversationId.trim().length > 0
    ) {
      result.initialConversationId = obj.initialConversationId.trim();
    } else if (obj.initialConversationId === null) {
      result.initialConversationId = null;
    }
    if (typeof obj.bubblesSupported === 'boolean') {
      result.bubblesSupported = obj.bubblesSupported;
    }
    if (typeof obj.notificationsEnabled === 'boolean') {
      result.notificationsEnabled = obj.notificationsEnabled;
    }
    if (typeof obj.bubblesAllowed === 'boolean') {
      result.bubblesAllowed = obj.bubblesAllowed;
    }
    if (
      obj.bubblePreference === 'all' ||
      obj.bubblePreference === 'selected' ||
      obj.bubblePreference === 'none'
    ) {
      result.bubblePreference = obj.bubblePreference;
    }
    if (typeof obj.permissionGranted === 'boolean') {
      result.permissionGranted = obj.permissionGranted;
    }
    if (typeof obj.bubblesEnabled === 'boolean') {
      result.bubblesEnabled = obj.bubblesEnabled;
    }
    if (typeof obj.systemBubbleEnabled === 'boolean') {
      result.systemBubbleEnabled = obj.systemBubbleEnabled;
    }
    if (typeof obj.serviceRunning === 'boolean') {
      result.serviceRunning = obj.serviceRunning;
    }
    if (typeof obj.chatBubblePrefs === 'string' && obj.chatBubblePrefs.trim().length > 0) {
      result.chatBubblePrefs = obj.chatBubblePrefs.trim();
    }
    if (typeof obj.snowfallEnabled === 'boolean') {
      result.snowfallEnabled = obj.snowfallEnabled;
    }
    if (
      typeof obj.keyboardHeightDp === 'number' &&
      Number.isFinite(obj.keyboardHeightDp) &&
      obj.keyboardHeightDp >= 0
    ) {
      result.keyboardHeightDp = obj.keyboardHeightDp;
    }
    if (typeof obj.keyboardVisible === 'boolean') {
      result.keyboardVisible = obj.keyboardVisible;
    }
    if (Array.isArray(obj.activeBubbleIds)) {
      result.activeBubbleIds = obj.activeBubbleIds.filter(
        (id): id is string => typeof id === 'string' && id.trim().length > 0,
      );
    }
    try {
      const search = typeof window !== 'undefined' ? window.location?.search : '';
      if (search) {
        const params = new URLSearchParams(search);
        if (result.isBubble === undefined) {
          const rawBubble = params.get('bubble');
          if (rawBubble === '1' || rawBubble === 'true') {
            result.isBubble = true;
          }
        }
        if (result.initialConversationId === undefined) {
          const rawConvId = params.get('conversationId')?.trim();
          if (rawConvId) {
            result.initialConversationId = rawConvId;
          }
        }
      }
    } catch {
      // ignore URLSearchParams errors in non-DOM runtimes
    }
    return result;
  } catch {
    return {};
  }
}

export function readPersistedFallback(key: PersistedStorageKey): string | undefined {
  'background only';
  try {
    const win =
      typeof window !== 'undefined' ? (window as unknown as SystemThemeWindowLike) : undefined;
    const val = win?.localStorage?.getItem(`${FALLBACK_STORAGE_PREFIX}${key}`);
    return typeof val === 'string' && val.trim().length > 0 ? val.trim() : undefined;
  } catch {
    return undefined;
  }
}

export function readPersistedLocale(): LanguageCode | undefined {
  'background only';
  const saved = readPersistedFallback('locale');
  if (saved === 'en' || saved === 'vi' || saved === 'ja') {
    return saved;
  }
  return undefined;
}

export function readPersistedThemePreference(): ThemePreference | undefined {
  'background only';
  const saved = readPersistedFallback('theme');
  if (saved === 'system' || saved === 'dark' || saved === 'light') {
    return saved;
  }
  return undefined;
}

export function readPersistedThemePreset(): ThemePresetId | undefined {
  'background only';
  const saved = readPersistedFallback('themePreset');
  if (isValidThemePreset(saved)) {
    return saved;
  }
  return undefined;
}

export function readPersistedSnowfallEnabled(): boolean | undefined {
  'background only';
  const saved = readPersistedFallback('snowfallEnabled');
  if (!saved) {
    return undefined;
  }
  const normalized = saved.toLowerCase();
  if (normalized === 'false' || normalized === '0' || normalized === 'off') {
    return false;
  }
  if (normalized === 'true' || normalized === '1' || normalized === 'on') {
    return true;
  }
  return undefined;
}

export function syncSnowfallDomAndStorage(enabled: boolean, inWinterSeason: boolean): void {
  'background only';
  try {
    const win =
      typeof window !== 'undefined' ? (window as unknown as SystemThemeWindowLike) : undefined;
    win?.localStorage?.setItem(
      `${FALLBACK_STORAGE_PREFIX}snowfallEnabled`,
      enabled ? 'true' : 'false',
    );
  } catch {
    // Ignore storage errors in worker-only runtimes
  }
  try {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.dataset.snowfall = enabled && inWinterSeason ? 'on' : 'off';
    }
  } catch {
    // Ignore DOM dataset errors in worker-only runtimes
  }
  try {
    const win =
      typeof window !== 'undefined'
        ? (window as unknown as {
            dispatchEvent?: (evt: Event) => boolean;
            CustomEvent?: typeof CustomEvent;
          })
        : undefined;
    const CustomEventCtor =
      win?.CustomEvent ?? (typeof CustomEvent === 'function' ? CustomEvent : undefined);
    if (win && typeof win.dispatchEvent === 'function' && typeof CustomEventCtor === 'function') {
      win.dispatchEvent(new CustomEventCtor('cnc-snowfall-changed', { detail: { enabled } }));
    }
  } catch {
    // Ignore CustomEvent errors in non-DOM runtimes
  }
}

export function detectInitialSystemTheme(bootSystemTheme?: ThemeMode): ThemeMode {
  if (bootSystemTheme === 'dark' || bootSystemTheme === 'light') {
    return bootSystemTheme;
  }
  try {
    const win =
      typeof window !== 'undefined' ? (window as unknown as SystemThemeWindowLike) : undefined;
    if (win && typeof win.matchMedia === 'function') {
      return win.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
  } catch {
    // ignore matchMedia failures in non-browser runtimes
  }
  return 'dark';
}

export function extractThemeModeFromPayload(raw: unknown): ThemeMode | null {
  'background only';
  const first = Array.isArray(raw) ? raw[0] : raw;
  if (first === 'dark' || first === 'light') {
    return first;
  }
  if (first && typeof first === 'object') {
    const record = first as { theme?: unknown; systemTheme?: unknown };
    if (record.theme === 'dark' || record.theme === 'light') {
      return record.theme;
    }
    if (record.systemTheme === 'dark' || record.systemTheme === 'light') {
      return record.systemTheme;
    }
  }
  return null;
}

export function extractSafeAreaInsetsFromPayload(
  raw: unknown,
): { safeAreaTop?: number; safeAreaBottom?: number } {
  'background only';
  const first = Array.isArray(raw) ? raw[0] : raw;
  if (!first || typeof first !== 'object') {
    return {};
  }
  const record = first as {
    safeAreaTop?: unknown;
    safeAreaBottom?: unknown;
    top?: unknown;
    bottom?: unknown;
  };
  const rawTop = record.safeAreaTop ?? record.top;
  const rawBottom = record.safeAreaBottom ?? record.bottom;
  const result: { safeAreaTop?: number; safeAreaBottom?: number } = {};
  if (typeof rawTop === 'number' && Number.isFinite(rawTop) && rawTop >= 0) {
    result.safeAreaTop = rawTop;
  }
  if (typeof rawBottom === 'number' && Number.isFinite(rawBottom) && rawBottom >= 0) {
    result.safeAreaBottom = rawBottom;
  }
  return result;
}

export function extractForegroundFlagFromPayload(raw: unknown): boolean | null {
  'background only';
  const first = Array.isArray(raw) ? raw[0] : raw;
  if (typeof first === 'boolean') {
    return first;
  }
  if (first && typeof first === 'object') {
    const rec = first as { isForeground?: unknown; foreground?: unknown; active?: unknown };
    if (typeof rec.isForeground === 'boolean') {
      return rec.isForeground;
    }
    if (typeof rec.foreground === 'boolean') {
      return rec.foreground;
    }
    if (typeof rec.active === 'boolean') {
      return rec.active;
    }
  }
  return null;
}

export function createPresenceSessionId(isBubble: boolean): string {
  'background only';
  const prefix = isBubble ? 'mob-bub' : 'mob-app';
  return `${prefix}-${generateUuidV7()}`.slice(0, 64);
}

export function collectPresenceEntriesFromConversations(
  conversations: IChatConversation[],
): Record<string, IChatUserPresence> {
  'background only';
  const updates: Record<string, IChatUserPresence> = {};
  const recordUser = (user: IChatUserDirectory | null | undefined) => {
    if (!user?.id || typeof user.isOnline !== 'boolean') {
      return;
    }
    updates[user.id] = {
      userId: user.id,
      isOnline: user.isOnline,
      onlineClients: Array.isArray(user.onlineClients) ? user.onlineClients : [],
      lastSeenAt: typeof user.lastSeenAt === 'string' ? user.lastSeenAt : null,
    };
  };
  for (const conv of conversations) {
    recordUser(conv.peerUser);
    for (const member of conv.members) {
      recordUser(member);
    }
  }
  return updates;
}

export function patchConversationPresence(
  conv: IChatConversation,
  update: IChatUserPresence,
): IChatConversation {
  'background only';
  let changed = false;
  let nextPeer = conv.peerUser ?? null;
  if (
    nextPeer &&
    nextPeer.id === update.userId &&
    (nextPeer.isOnline !== update.isOnline ||
      nextPeer.lastSeenAt !== update.lastSeenAt ||
      (nextPeer.onlineClients?.join(',') ?? '') !== update.onlineClients.join(','))
  ) {
    changed = true;
    nextPeer = {
      ...nextPeer,
      isOnline: update.isOnline,
      lastSeenAt: update.lastSeenAt,
      onlineClients: update.onlineClients,
    };
  }

  let membersChanged = false;
  const nextMembers = conv.members.map((member) => {
    if (member.id !== update.userId) {
      return member;
    }
    if (
      member.isOnline === update.isOnline &&
      member.lastSeenAt === update.lastSeenAt &&
      (member.onlineClients?.join(',') ?? '') === update.onlineClients.join(',')
    ) {
      return member;
    }
    membersChanged = true;
    return {
      ...member,
      isOnline: update.isOnline,
      lastSeenAt: update.lastSeenAt,
      onlineClients: update.onlineClients,
    };
  });

  if (!changed && !membersChanged) {
    return conv;
  }
  return {
    ...conv,
    peerUser: nextPeer,
    members: membersChanged ? nextMembers : conv.members,
  };
}

export function getNativeBridge(): NativeBridgeLike | null {
  'background only';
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

export function callNativeBridge(
  name: string,
  data: Record<string, unknown>,
  callback?: (...args: unknown[]) => void,
): boolean {
  'background only';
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

export function persistStorageKey(key: PersistedStorageKey, value: string): void {
  'background only';
  callNativeBridge('storage.set', { key, value });
}

export function removeStorageKey(key: PersistedStorageKey): void {
  'background only';
  callNativeBridge('storage.remove', { key });
}

export function getGlobalEventEmitter(): GlobalEventEmitterLike | null {
  'background only';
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

export function isAuthFlowRoute(name: ScreenRoute['name'] | undefined): boolean {
  return name === 'login' || name === 'register' || name === 'forgot-password';
}

export function routeToTab(route: ScreenRoute): TabKey {
  switch (route.name) {
    case 'home':
    case 'post-detail':
    case 'edit-post':
      return 'home';
    case 'minigame':
      return 'minigame';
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

export function rootRouteForTab(tab: TabKey, loggedIn: boolean): ScreenRoute {
  switch (tab) {
    case 'home':
      return { name: 'home' };
    case 'minigame':
      return { name: 'minigame' };
    case 'chat':
      return { name: 'chat' };
    case 'write':
      return { name: 'write' };
    case 'account':
      return loggedIn ? { name: 'profile' } : { name: 'login' };
  }
}

export function createInitialTabStacks(
  initialRoute: ScreenRoute,
  loggedIn: boolean,
): Record<TabKey, ScreenRoute[]> {
  const normalizedInitial: ScreenRoute =
    initialRoute.name === 'post-detail' && !initialRoute.routeKey
      ? { ...initialRoute, routeKey: 'pd-init-0' }
      : initialRoute;
  const initialTab = routeToTab(normalizedInitial);
  return {
    home: initialTab === 'home' ? [normalizedInitial] : [{ name: 'home' }],
    minigame: initialTab === 'minigame' ? [normalizedInitial] : [{ name: 'minigame' }],
    chat: initialTab === 'chat' ? [normalizedInitial] : [{ name: 'chat' }],
    write: initialTab === 'write' ? [normalizedInitial] : [{ name: 'write' }],
    account:
      initialTab === 'account'
        ? [normalizedInitial]
        : [rootRouteForTab('account', loggedIn)],
  };
}

export function isValidHttpsUrl(raw: string): string | null {
  'background only';
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed || !/^https:\/\/[^\s]+$/i.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

const NOOP = () => {};
const NOOP_UNSUB = () => NOOP;
const ASYNC_VOID = async () => {};
const ASYNC_FALSE = async () => false;

export function createMainThreadAppContext(
  props: Omit<AppProviderProps, 'children'>,
): AppContextValue {
  const raw = (getLynxRuntime()?.__globalProps ?? {}) as Record<string, unknown>;
  const apiBaseUrl =
    typeof raw.apiBaseUrl === 'string' && raw.apiBaseUrl.trim() ? raw.apiBaseUrl.trim() : undefined;
  const token =
    typeof raw.token === 'string' && raw.token.trim() ? raw.token.trim() : null;
  const userId =
    typeof raw.userId === 'string' && raw.userId.trim() ? raw.userId.trim() : null;
  if (apiBaseUrl) {
    setApiBaseUrl(apiBaseUrl);
  }
  if (token) {
    setAuthToken(token);
  }
  const isBubbleMode = raw.isBubble === true;
  const initConvId =
    typeof raw.initialConversationId === 'string' && raw.initialConversationId.trim()
      ? raw.initialConversationId.trim()
      : undefined;
  const route: ScreenRoute =
    props.initialRoute ??
    (initConvId
      ? { name: 'chat', conversationId: initConvId }
      : isBubbleMode
        ? { name: 'chat' }
        : { name: 'home' });
  const rawPref = raw.themePreference ?? raw.theme;
  const bootPref: ThemePreference | undefined =
    rawPref === 'system' || rawPref === 'dark' || rawPref === 'light' ? rawPref : undefined;
  const themePreference: ThemePreference =
    props.initialTheme ?? props.initialThemePreference ?? bootPref ?? 'system';
  const sysTheme: ThemeMode = raw.systemTheme === 'light' ? 'light' : 'dark';
  const theme: ThemeMode = themePreference === 'system' ? sysTheme : themePreference;
  const themePreset: ThemePresetId =
    props.initialThemePreset ??
    (isValidThemePreset(raw.themePreset) ? raw.themePreset : DEFAULT_THEME_PRESET);
  const isWinterSeason = props.initialWinterSeason ?? isWinterSnowSeason();
  const snowfallEnabled =
    props.initialSnowfallEnabled ??
    (typeof raw.snowfallEnabled === 'boolean' ? raw.snowfallEnabled : true);
  const bootLocale: LanguageCode | undefined =
    raw.locale === 'en' || raw.locale === 'vi' || raw.locale === 'ja' ? raw.locale : undefined;
  const locale: LanguageCode = props.initialLocale ?? bootLocale ?? 'vi';
  const activeTab = routeToTab(route);
  const safeAreaTop =
    typeof raw.safeAreaTop === 'number' && Number.isFinite(raw.safeAreaTop) && raw.safeAreaTop >= 0
      ? raw.safeAreaTop
      : 0;
  const safeAreaBottom =
    typeof raw.safeAreaBottom === 'number' &&
    Number.isFinite(raw.safeAreaBottom) &&
    raw.safeAreaBottom >= 0
      ? raw.safeAreaBottom
      : 0;
  const asyncNull = ASYNC_VOID as unknown as () => Promise<null>;
  const asyncObj = ASYNC_VOID as unknown as () => Promise<never>;

  return {
    theme,
    themePreference,
    themePreset,
    setThemePreference: NOOP,
    setThemePreset: NOOP,
    setTheme: NOOP,
    toggleTheme: NOOP,
    isWinterSeason,
    snowfallEnabled,
    setSnowfallEnabled: NOOP,
    toggleSnowfall: NOOP,
    locale,
    setLocale: NOOP,
    cycleLocale: NOOP,
    t: (key, params) => translate(locale, key, params),
    auth: {
      token,
      userId,
      user: null,
      isLoggedIn: Boolean(token),
      sessionExpired: false,
      dismissSessionExpired: NOOP,
      openRauthySso: asyncObj,
      setSession: NOOP,
      clearSession: NOOP,
      refreshProfile: asyncNull,
    },
    activeTab,
    route,
    canGoBack: false,
    canHandleBack: !isBubbleMode && activeTab !== 'home',
    safeAreaTop,
    safeAreaBottom,
    navigateTab: NOOP,
    navigateReplace: NOOP,
    registerBackHandler: NOOP_UNSUB,
    openPost: NOOP,
    openEditPost: NOOP,
    finishEditPost: NOOP,
    syncPostRouteSlug: NOOP,
    finishDeletePost: NOOP,
    openChat: NOOP,
    clearChatRouteConversation: NOOP,
    openAbout: NOOP,
    navigateAuth: NOOP,
    goBack: NOOP,
    isChatThreadActive: false,
    setChatThreadActive: NOOP,
    isBubbleMode,
    activeChatConversationId: null,
    setActiveChatConversationId: NOOP,
    chatNavigationNonce: 0,
    postsVersion: 0,
    bumpPostsVersion: NOOP,
    notifications: [],
    unreadNotifications: 0,
    notificationsLoading: false,
    notificationsOpen: false,
    openNotifications: NOOP,
    closeNotifications: NOOP,
    toggleNotifications: NOOP,
    notificationsConnected: false,
    isMarkingAllNotifications: false,
    latestNotificationToast: null,
    dismissNotificationToast: NOOP,
    refreshNotifications: ASYNC_VOID,
    markNotificationAsRead: ASYNC_VOID,
    markAllNotificationsAsRead: ASYNC_VOID,
    chatConversations: [],
    totalUnreadChat: 0,
    chatConnected: false,
    chatLoading: false,
    chatListError: null,
    chatMessagesByConversation: {},
    presenceByUserId: {},
    refreshChatConversations: ASYNC_VOID,
    upsertChatConversation: NOOP,
    appendChatMessage: NOOP,
    replaceOptimisticChatMessage: NOOP,
    removeChatMessage: NOOP,
    updateChatMessageReactions: NOOP,
    setConversationMessages: NOOP,
    forwardModalPost: null,
    forwardModalHint: null,
    openForwardPost: NOOP,
    closeForwardPost: NOOP,
    externalSharePost: null,
    openExternalShare: NOOP,
    closeExternalShare: NOOP,
    shareNative: ASYNC_FALSE,
    copyTextToClipboard: ASYNC_FALSE,
    dmPostAuthor: ASYNC_VOID,
    markChatRead: ASYNC_VOID,
    subscribeCallEvents: NOOP_UNSUB,
    subscribeCallResync: NOOP_UNSUB,
    openExternalUrl: () => false,
    openDirectChatByUsername: ASYNC_VOID,
    uploadGroupAvatar: asyncObj,
    removeGroupAvatar: asyncObj,
    updateGroupMemberNickname: asyncObj,
  };
}
