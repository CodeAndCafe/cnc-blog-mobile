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
  createDirectConversation,
  forwardPostToChat,
  getApiBaseUrl,
  getChatConversations,
  getChatMessages,
  getChatUsers,
  getLynxRuntime,
  getMyCv,
  getNativeModulesRuntime,
  getNotifications,
  getProfile,
  markAllNotificationsRead,
  markChatConversationRead,
  markNotificationRead,
  pickAndUploadGroupAvatar as apiPickAndUploadGroupAvatar,
  removeGroupAvatar as apiRemoveGroupAvatar,
  sendPresenceHeartbeat,
  setApiBaseUrl,
  setAuthToken,
  setOnUnauthorized,
  subscribeChatStream,
  subscribeNotifications,
  updateGroupMemberNickname as apiUpdateGroupMemberNickname,
  type ChatStreamSubscription,
} from '../api/client';
import { getNextLocale, translate } from '../i18n';
import {
  isOptimisticChatMessageId,
  isOptimisticStickerMessageId,
  isOptimisticTextMessageId,
} from '../lib/chatStickers';
import { isWinterSnowSeason, msUntilNextLocalMidnight } from '../lib/winterSeason';
import {
  DEFAULT_THEME_PRESET,
  getPresetPaletteColors,
  isValidThemePreset,
  normalizeThemePreset,
} from '../styles/themePresets';
import { generateUuidV7 } from '../utils/uuid';
import type {
  AuthScreenName,
  ChatStreamPayload,
  IChatConversation,
  IChatMessage,
  IChatReactionSummary,
  IChatUserDirectory,
  IChatUserPresence,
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
  ThemePreference,
  ThemePresetId,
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
  themePreference: ThemePreference;
  themePreset: ThemePresetId;
  setThemePreference: (pref: ThemePreference) => void;
  setThemePreset: (preset: ThemePresetId) => void;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  isWinterSeason: boolean;
  snowfallEnabled: boolean;
  setSnowfallEnabled: (enabled: boolean) => void;
  toggleSnowfall: () => void;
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
  openEditPost: (post: IPostItem) => void;
  finishEditPost: (updatedPost: IPostItem) => void;
  finishDeletePost: (deletedIdOrSlug?: string) => void;
  openChat: (conversationId?: string) => void;
  clearChatRouteConversation: () => void;
  openAbout: () => void;
  navigateAuth: (screen: AuthScreenName) => void;
  goBack: () => void;
  isChatThreadActive: boolean;
  setChatThreadActive: (active: boolean) => void;
  isBubbleMode: boolean;
  activeChatConversationId: string | null;
  setActiveChatConversationId: (id: string | null) => void;
  chatNavigationNonce: number;
  postsVersion: number;
  bumpPostsVersion: () => void;
  notifications: INotificationItem[];
  unreadNotifications: number;
  notificationsLoading: boolean;
  notificationsOpen: boolean;
  openNotifications: () => void;
  closeNotifications: () => void;
  toggleNotifications: () => void;
  notificationsConnected: boolean;
  isMarkingAllNotifications: boolean;
  latestNotificationToast: INotificationItem | null;
  dismissNotificationToast: () => void;
  refreshNotifications: () => Promise<void>;
  markNotificationAsRead: (id: string) => Promise<void>;
  markAllNotificationsAsRead: () => Promise<void>;
  chatConversations: IChatConversation[];
  totalUnreadChat: number;
  chatConnected: boolean;
  chatLoading: boolean;
  chatListError: string | null;
  chatMessagesByConversation: Record<string, IChatMessage[]>;
  presenceByUserId: Record<string, IChatUserPresence>;
  refreshChatConversations: () => Promise<void>;
  upsertChatConversation: (conversation: IChatConversation) => void;
  appendChatMessage: (conversationId: string, message: IChatMessage) => void;
  replaceOptimisticChatMessage: (
    conversationId: string,
    optimisticId: string,
    message: IChatMessage,
  ) => void;
  removeChatMessage: (conversationId: string, messageId: string) => void;
  updateChatMessageReactions: (
    conversationId: string,
    messageId: string,
    reactions: IChatReactionSummary[],
  ) => void;
  setConversationMessages: (conversationId: string, messages: IChatMessage[]) => void;
  forwardModalPost: IPostItem | null;
  forwardModalHint: string | null;
  openForwardPost: (post: IPostItem, hint?: string | null) => void;
  closeForwardPost: () => void;
  externalSharePost: IPostItem | null;
  openExternalShare: (post: IPostItem) => void;
  closeExternalShare: () => void;
  shareNative: (payload: { title: string; text?: string; url: string }) => Promise<boolean>;
  copyTextToClipboard: (text: string) => Promise<boolean>;
  dmPostAuthor: (post: IPostItem) => Promise<void>;
  markChatRead: (conversationId: string) => Promise<void>;
  subscribeCallEvents: (listener: (payload: ChatStreamPayload) => void) => () => void;
  subscribeCallResync: (listener: () => void) => () => void;
  openExternalUrl: (url: string) => boolean;
  openDirectChatByUsername: (username: string) => Promise<void>;
  uploadGroupAvatar: (
    conversationId: string,
  ) => Promise<{ cancelled: boolean; ok: boolean; conversation?: IChatConversation; error?: string }>;
  removeGroupAvatar: (conversationId: string) => Promise<IChatConversation>;
  updateGroupMemberNickname: (
    conversationId: string,
    memberId: string,
    nickname: string | null,
  ) => Promise<IChatConversation>;
}

const AppContext = createContext<AppContextValue | null>(null);

const NOTIFICATION_TOAST_DURATION_MS = 5_000;
const PRESENCE_HEARTBEAT_INTERVAL_MS = 20_000;
const FALLBACK_STORAGE_PREFIX = 'codeandcafe_mobile_';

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

interface SystemThemeWindowLike {
  __cncSystemThemeChanged?: (theme: ThemeMode) => void;
  __cncSafeAreaInsets?: (top: number, bottom: number) => void;
  __cncAppForegroundChanged?: (isForeground: boolean) => void;
  matchMedia?: (query: string) => {
    matches: boolean;
    addEventListener?: (type: string, listener: (evt: { matches: boolean }) => void) => void;
    removeEventListener?: (type: string, listener: (evt: { matches: boolean }) => void) => void;
    addListener?: (listener: (evt: { matches: boolean }) => void) => void;
    removeListener?: (listener: (evt: { matches: boolean }) => void) => void;
  };
  localStorage?: Storage;
  open?: (url?: string | URL, target?: string, features?: string) => Window | null;
  location?: Location;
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
    if (typeof obj.initialConversationId === 'string' && obj.initialConversationId.trim().length > 0) {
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

function readPersistedFallback(key: PersistedStorageKey): string | undefined {
  try {
    const win =
      typeof window !== 'undefined' ? (window as unknown as SystemThemeWindowLike) : undefined;
    const val = win?.localStorage?.getItem(`${FALLBACK_STORAGE_PREFIX}${key}`);
    return typeof val === 'string' && val.trim().length > 0 ? val.trim() : undefined;
  } catch {
    return undefined;
  }
}

function readPersistedLocale(): LanguageCode | undefined {
  const saved = readPersistedFallback('locale');
  if (saved === 'en' || saved === 'vi' || saved === 'ja') {
    return saved;
  }
  return undefined;
}

function readPersistedThemePreference(): ThemePreference | undefined {
  const saved = readPersistedFallback('theme');
  if (saved === 'system' || saved === 'dark' || saved === 'light') {
    return saved;
  }
  return undefined;
}

function readPersistedThemePreset(): ThemePresetId | undefined {
  const saved = readPersistedFallback('themePreset');
  if (isValidThemePreset(saved)) {
    return saved;
  }
  return undefined;
}

function readPersistedSnowfallEnabled(): boolean | undefined {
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

function syncSnowfallDomAndStorage(enabled: boolean, inWinterSeason: boolean): void {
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

function detectInitialSystemTheme(bootSystemTheme?: ThemeMode): ThemeMode {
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

function extractThemeModeFromPayload(raw: unknown): ThemeMode | null {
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

function extractSafeAreaInsetsFromPayload(
  raw: unknown,
): { safeAreaTop?: number; safeAreaBottom?: number } {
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

function extractForegroundFlagFromPayload(raw: unknown): boolean | null {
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

function createPresenceSessionId(isBubble: boolean): string {
  const prefix = isBubble ? 'mob-bub' : 'mob-app';
  return `${prefix}-${generateUuidV7()}`.slice(0, 64);
}

function collectPresenceEntriesFromConversations(
  conversations: IChatConversation[],
): Record<string, IChatUserPresence> {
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

function patchConversationPresence(
  conv: IChatConversation,
  update: IChatUserPresence,
): IChatConversation {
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

function preserveExistingReactions(
  existing: IChatMessage | undefined,
  incoming: IChatMessage,
): IChatMessage {
  let result = incoming;
  if (
    existing &&
    (existing.reactions?.length ?? 0) > 0 &&
    !(result.reactions && result.reactions.length > 0)
  ) {
    result = { ...result, reactions: existing.reactions };
  }
  if (
    existing &&
    existing.replyTo &&
    !result.replyTo &&
    (!result.replyToMessageId || result.replyToMessageId === existing.replyTo.id)
  ) {
    result = {
      ...result,
      replyToMessageId: result.replyToMessageId || existing.replyToMessageId || existing.replyTo.id,
      replyTo: existing.replyTo,
    };
  }
  return result;
}

function replaceOptimisticMessageInList(
  prev: IChatMessage[],
  optimisticId: string,
  realMessage: IChatMessage,
): IChatMessage[] {
  if (!realMessage.id) {
    return prev;
  }
  const existingRealIdx = prev.findIndex((msg) => msg.id === realMessage.id);
  const optIdx = optimisticId ? prev.findIndex((msg) => msg.id === optimisticId) : -1;
  const optMsg = optIdx !== -1 ? prev[optIdx] : undefined;

  if (existingRealIdx !== -1) {
    const mergedReal = preserveExistingReactions(
      prev[existingRealIdx],
      preserveExistingReactions(optMsg, realMessage),
    );
    return prev
      .map((msg, idx) => (idx === existingRealIdx ? mergedReal : msg))
      .filter((msg) => !optimisticId || msg.id !== optimisticId);
  }

  if (optIdx !== -1) {
    const mergedReal = preserveExistingReactions(optMsg, realMessage);
    return prev.map((msg, idx) => (idx === optIdx ? mergedReal : msg));
  }

  return mergeMessageList(prev, realMessage);
}

function reconcileIncomingMessage(
  prev: IChatMessage[],
  incoming: IChatMessage,
  currentUserId: string | null,
): IChatMessage[] {
  if (!incoming.id) {
    return prev;
  }

  // If this real server ID is already in the list (e.g. HTTP POST resolved before SSE),
  // update it in place without touching any other pending optimistic placeholders.
  const existingIdx = prev.findIndex((msg) => msg.id === incoming.id);
  if (existingIdx !== -1) {
    const merged = preserveExistingReactions(prev[existingIdx], incoming);
    return prev.map((msg, idx) => (idx === existingIdx ? merged : msg));
  }

  // If SSE message_created arrives BEFORE the HTTP POST resolves for an optimistic sticker
  // sent by the current user, replace the oldest matching opt-sticker-* entry in place.
  if (
    !isOptimisticChatMessageId(incoming.id) &&
    incoming.sticker &&
    currentUserId &&
    incoming.sender.id === currentUserId
  ) {
    const incomingPackId = incoming.sticker.packId;
    const incomingStickerId = incoming.sticker.id;
    const optIdx = prev.findIndex(
      (msg) =>
        isOptimisticStickerMessageId(msg.id) &&
        msg.sender.id === currentUserId &&
        msg.sticker?.packId === incomingPackId &&
        msg.sticker?.id === incomingStickerId,
    );
    if (optIdx !== -1) {
      const merged = preserveExistingReactions(prev[optIdx], incoming);
      return prev.map((msg, idx) => (idx === optIdx ? merged : msg));
    }
  }

  // If SSE message_created arrives BEFORE the HTTP POST resolves for an optimistic text
  // message sent by the current user, replace the oldest matching opt-text-* entry in place.
  if (
    !isOptimisticChatMessageId(incoming.id) &&
    !incoming.sticker &&
    incoming.content &&
    currentUserId &&
    incoming.sender.id === currentUserId
  ) {
    const incomingReplyId = incoming.replyToMessageId || incoming.replyTo?.id || '';
    const optIdx = prev.findIndex(
      (msg) =>
        isOptimisticTextMessageId(msg.id) &&
        msg.sender.id === currentUserId &&
        msg.content === incoming.content &&
        (msg.replyToMessageId || msg.replyTo?.id || '') === incomingReplyId,
    );
    if (optIdx !== -1) {
      const merged = preserveExistingReactions(prev[optIdx], incoming);
      return prev.map((msg, idx) => (idx === optIdx ? merged : msg));
    }
  }

  return mergeMessageList(prev, incoming);
}

function mergeMessagesWithOptimisticReconciliation(
  existing: IChatMessage[],
  incoming: IChatMessage[],
  currentUserId: string | null,
): IChatMessage[] {
  if (!currentUserId || !existing.some((msg) => isOptimisticChatMessageId(msg.id))) {
    return mergeMessagesChronologically(existing, incoming);
  }

  const existingIds = new Set(existing.map((msg) => msg.id));
  const consumedOptimisticIds = new Set<string>();
  const latestExistingRealTs = existing.reduce((maxTs, msg) => {
    if (isOptimisticChatMessageId(msg.id)) {
      return maxTs;
    }
    const ts = Date.parse(msg.createdAt || '') || 0;
    return ts > maxTs ? ts : maxTs;
  }, 0);

  for (const msg of incoming) {
    if (
      !msg.id ||
      existingIds.has(msg.id) ||
      isOptimisticChatMessageId(msg.id) ||
      msg.sender.id !== currentUserId
    ) {
      continue;
    }
    const msgTs = Date.parse(msg.createdAt || '') || 0;
    const match = existing.find((candidate) => {
      if (consumedOptimisticIds.has(candidate.id) || candidate.sender.id !== currentUserId) {
        return false;
      }
      const matchesSticker =
        Boolean(msg.sticker) &&
        isOptimisticStickerMessageId(candidate.id) &&
        candidate.sticker?.packId === msg.sticker?.packId &&
        candidate.sticker?.id === msg.sticker?.id;
      const matchesText =
        !msg.sticker &&
        Boolean(msg.content) &&
        isOptimisticTextMessageId(candidate.id) &&
        candidate.content === msg.content &&
        (candidate.replyToMessageId || candidate.replyTo?.id || '') ===
          (msg.replyToMessageId || msg.replyTo?.id || '');
      if (!matchesSticker && !matchesText) {
        return false;
      }
      if (latestExistingRealTs > 0 && msgTs >= latestExistingRealTs) {
        return true;
      }
      const optTs = Date.parse(candidate.createdAt || '') || 0;
      return optTs > 0 && msgTs > 0 && Math.abs(msgTs - optTs) <= 120_000;
    });
    if (match) {
      consumedOptimisticIds.add(match.id);
    }
  }

  const remainingExisting =
    consumedOptimisticIds.size > 0
      ? existing.filter((msg) => !consumedOptimisticIds.has(msg.id))
      : existing;
  return mergeMessagesChronologically(remainingExisting, incoming);
}

function routeToTab(route: ScreenRoute): TabKey {
  switch (route.name) {
    case 'home':
    case 'post-detail':
    case 'edit-post':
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

function rootRouteForTab(tab: TabKey, loggedIn: boolean): ScreenRoute {
  switch (tab) {
    case 'home':
      return { name: 'home' };
    case 'chat':
      return { name: 'chat' };
    case 'write':
      return { name: 'write' };
    case 'account':
      return loggedIn ? { name: 'profile' } : { name: 'login' };
  }
}

function createInitialTabStacks(
  initialRoute: ScreenRoute,
  loggedIn: boolean,
): Record<TabKey, ScreenRoute[]> {
  const initialTab = routeToTab(initialRoute);
  return {
    home: initialTab === 'home' ? [initialRoute] : [{ name: 'home' }],
    chat: initialTab === 'chat' ? [initialRoute] : [{ name: 'chat' }],
    write: initialTab === 'write' ? [initialRoute] : [{ name: 'write' }],
    account:
      initialTab === 'account'
        ? [initialRoute]
        : [rootRouteForTab('account', loggedIn)],
  };
}

function isValidHttpsUrl(raw: string): string | null {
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

export interface AppProviderProps {
  children: ReactNode;
  initialTheme?: ThemeMode;
  initialThemePreference?: ThemePreference;
  initialThemePreset?: ThemePresetId;
  initialWinterSeason?: boolean;
  initialSnowfallEnabled?: boolean;
  initialLocale?: LanguageCode;
  initialRoute?: ScreenRoute;
}

export function AppProvider({
  children,
  initialTheme,
  initialThemePreference,
  initialThemePreset,
  initialWinterSeason,
  initialSnowfallEnabled,
  initialLocale,
  initialRoute,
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

  const [activeTab, setActiveTab] = useState<TabKey>(() => routeToTab(resolvedInitialRoute));
  const [tabStacks, setTabStacks] = useState<Record<TabKey, ScreenRoute[]>>(() =>
    createInitialTabStacks(resolvedInitialRoute, Boolean(bootProps.token)),
  );

  const [postsVersion, setPostsVersion] = useState<number>(0);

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

  const [chatConversations, setChatConversations] = useState<IChatConversation[]>([]);
  const [totalUnreadChat, setTotalUnreadChat] = useState<number>(0);
  const [chatConnected, setChatConnected] = useState<boolean>(false);
  const [chatLoading, setChatLoading] = useState<boolean>(false);
  const [chatListError, setChatListError] = useState<string | null>(null);
  const [chatMessagesByConversation, setChatMessagesByConversation] = useState<
    Record<string, IChatMessage[]>
  >({});
  const [presenceByUserId, setPresenceByUserId] = useState<Record<string, IChatUserPresence>>({});
  const [forwardModalPost, setForwardModalPost] = useState<IPostItem | null>(null);
  const [forwardModalHint, setForwardModalHint] = useState<string | null>(null);
  const [externalSharePost, setExternalSharePost] = useState<IPostItem | null>(null);
  const [chatThreadActiveState, setChatThreadActiveState] = useState<boolean>(false);
  const [activeChatConversationId, setActiveChatConversationIdState] = useState<string | null>(null);
  const [chatNavigationNonce, setChatNavigationNonce] = useState<number>(0);

  const backHandlersRef = useRef<Map<string, RegisteredBackHandler>>(new Map());
  const [backHandlerCount, setBackHandlerCount] = useState<number>(0);
  const callEventListenersRef = useRef<Set<(payload: ChatStreamPayload) => void>>(new Set());
  const callResyncListenersRef = useRef<Set<() => void>>(new Set());
  const chatStreamSubRef = useRef<ChatStreamSubscription | null>(null);
  const lastAppResumedSyncRef = useRef<number>(0);
  const presenceSessionIdRef = useRef<string>(createPresenceSessionId(isBubbleMode));
  const isForegroundRef = useRef<boolean>(
    typeof document === 'undefined' ? true : document.visibilityState !== 'hidden',
  );
  const hasSentActivePresenceRef = useRef<boolean>(false);

  const subscribeCallEvents = useCallback(
    (listener: (payload: ChatStreamPayload) => void) => {
      callEventListenersRef.current.add(listener);
      return () => {
        callEventListenersRef.current.delete(listener);
      };
    },
    [],
  );

  const subscribeCallResync = useCallback((listener: () => void) => {
    callResyncListenersRef.current.add(listener);
    return () => {
      callResyncListenersRef.current.delete(listener);
    };
  }, []);

  const chatConversationsRef = useRef<IChatConversation[]>(chatConversations);
  chatConversationsRef.current = chatConversations;
  const chatListErrorRef = useRef<string | null>(chatListError);
  chatListErrorRef.current = chatListError;
  const chatMessagesRef = useRef<Record<string, IChatMessage[]>>(chatMessagesByConversation);
  chatMessagesRef.current = chatMessagesByConversation;
  const activeChatConversationIdRef = useRef<string | null>(activeChatConversationId);
  activeChatConversationIdRef.current = activeChatConversationId;
  const chatListInFlightRef = useRef<{
    token: string;
    seq: number;
    promise: Promise<void>;
  } | null>(null);
  const chatListRequestSeqRef = useRef<number>(0);
  const tokenRef = useRef<string | null>(token);
  tokenRef.current = token;
  const userIdRef = useRef<string | null>(userId);
  userIdRef.current = userId;
  const userRef = useRef<IUserProfile | null>(user);
  userRef.current = user;
  const activeTabRef = useRef<TabKey>(activeTab);
  activeTabRef.current = activeTab;
  const tabStacksRef = useRef<Record<TabKey, ScreenRoute[]>>(tabStacks);
  tabStacksRef.current = tabStacks;

  const isLoggedIn = Boolean(token);
  const isLoggedInRef = useRef<boolean>(isLoggedIn);
  isLoggedInRef.current = isLoggedIn;

  const currentStack = tabStacks[activeTab] ?? [rootRouteForTab(activeTab, isLoggedIn)];
  const route = currentStack[currentStack.length - 1] ?? rootRouteForTab(activeTab, isLoggedIn);
  const isChatThreadActive = route.name === 'chat' && chatThreadActiveState;
  const canGoBack = currentStack.length > 1;
  const canHandleBack = isBubbleMode
    ? backHandlerCount > 0 || canGoBack
    : backHandlerCount > 0 || canGoBack || activeTab !== 'home';
  const [safeAreaTop, setSafeAreaTop] = useState<number>(() => bootProps.safeAreaTop ?? 0);
  const [safeAreaBottom, setSafeAreaBottom] = useState<number>(() => bootProps.safeAreaBottom ?? 0);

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

  useEffect(() => {
    return () => {
      clearToastTimer();
    };
  }, [clearToastTimer]);

  useEffect(() => {
    if (route.name !== 'chat') {
      setChatThreadActiveState(false);
      activeChatConversationIdRef.current = null;
      setActiveChatConversationIdState(null);
    }
  }, [route.name]);

  // Listen for OS system dark/light theme changes across matchMedia, window hook, and GlobalEventEmitter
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
          if (parsed) {
            applySystemTheme(parsed);
          }
          if (typeof previousHook === 'function') {
            previousHook(next);
          }
        };
        win.__cncSystemThemeChanged = wrappedHook;
        cleanups.push(() => {
          if (win.__cncSystemThemeChanged === wrappedHook) {
            if (previousHook) {
              win.__cncSystemThemeChanged = previousHook;
            } else {
              delete win.__cncSystemThemeChanged;
            }
          }
        });
      }
    } catch {
      // ignore non-DOM runtime differences
    }

    const emitter = getGlobalEventEmitter();
    if (emitter && typeof emitter.addListener === 'function') {
      const onSystemThemeEvent = (...args: unknown[]) => {
        const parsed = extractThemeModeFromPayload(args[0]);
        if (parsed) {
          applySystemTheme(parsed);
        }
      };
      emitter.addListener('systemThemeChanged', onSystemThemeEvent);
      cleanups.push(() => {
        try {
          emitter.removeListener?.('systemThemeChanged', onSystemThemeEvent);
        } catch {
          // ignore cleanup errors
        }
      });
    }

    return () => {
      for (const cleanup of cleanups) {
        try {
          cleanup();
        } catch {
          // ignore cleanup errors
        }
      }
    };
  }, []);

  // Listen for live safe-area inset updates from native edge-to-edge host (status bar / nav bar / IME)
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
          if (typeof previousHook === 'function') {
            previousHook(top, bottom);
          }
        };
        win.__cncSafeAreaInsets = wrappedHook;
        cleanups.push(() => {
          if (win.__cncSafeAreaInsets === wrappedHook) {
            if (previousHook) {
              win.__cncSafeAreaInsets = previousHook;
            } else {
              delete win.__cncSafeAreaInsets;
            }
          }
        });
      }
    } catch {
      // ignore non-DOM runtime differences
    }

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
        } catch {
          // ignore cleanup errors
        }
      });
    }

    return () => {
      for (const cleanup of cleanups) {
        try {
          cleanup();
        } catch {
          // ignore cleanup errors
        }
      }
    };
  }, []);

  // Keep host chrome background/status-bar synced with resolved theme, preference & preset
  useEffect(() => {
    const palette = getPresetPaletteColors(themePreset, theme);
    callNativeBridge('theme.set', {
      theme,
      themePreference,
      themePreset,
      canvasBg: palette.canvasBg,
    });
  }, [theme, themePreference, themePreset]);

  // Refresh annual winter snowfall window (Dec 10 - Jan 6) at local midnight and foreground resume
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
      if (timerId !== null) {
        clearTimeout(timerId);
      }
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
      if (timerId !== null) {
        clearTimeout(timerId);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [initialWinterSeason]);

  // Keep host snowfall overlay synced with persisted snowfall preference and seasonal window
  useEffect(() => {
    callNativeBridge('snowfall.set', { enabled: snowfallEnabled });
    try {
      if (typeof document !== 'undefined' && document.documentElement) {
        document.documentElement.dataset.snowfall =
          isWinterSeason && snowfallEnabled ? 'on' : 'off';
      }
    } catch {
      // Ignore DOM dataset errors in worker-only runtimes
    }
  }, [isWinterSeason, snowfallEnabled]);

  // Keep Android OnBackPressedCallback synced with back-navigation availability
  useEffect(() => {
    callNativeBridge('nav.canGoBack', { canGoBack: canHandleBack });
  }, [canHandleBack]);

  const setChatThreadActive = useCallback((active: boolean) => {
    setChatThreadActiveState(active);
  }, []);

  const setActiveChatConversationId = useCallback((id: string | null) => {
    const normalized = id && id.trim().length > 0 ? id.trim() : null;
    activeChatConversationIdRef.current = normalized;
    setActiveChatConversationIdState(normalized);
  }, []);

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

  const setThemePreset = useCallback((nextPreset: ThemePresetId) => {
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
  }, [themePreference]);

  const setTheme = useCallback(
    (mode: ThemeMode) => {
      setThemePreference(mode);
    },
    [setThemePreference],
  );

  const toggleTheme = useCallback(() => {
    const next: ThemeMode = themeRef.current === 'dark' ? 'light' : 'dark';
    setThemePreference(next);
  }, [setThemePreference]);

  const setSnowfallEnabled = useCallback((enabled: boolean) => {
    const next = Boolean(enabled);
    setSnowfallEnabledState(next);
    snowfallEnabledRef.current = next;
    persistStorageKey('snowfallEnabled', next ? 'true' : 'false');
    callNativeBridge('snowfall.set', { enabled: next });
    syncSnowfallDomAndStorage(next, isWinterSeasonRef.current);
  }, []);

  const toggleSnowfall = useCallback(() => {
    setSnowfallEnabled(!snowfallEnabledRef.current);
  }, [setSnowfallEnabled]);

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
      if (activeTabRef.current !== 'account') {
        setTabStacks((prev) => {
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
    if (previousToken) {
      hasSentActivePresenceRef.current = false;
      void sendPresenceHeartbeat(presenceSessionIdRef.current, false, previousToken, {
        keepalive: true,
        client: 'mobile',
      }).catch(() => {});
    }
    clearToastTimer();
    setAuthToken(null);
    tokenRef.current = null;
    isLoggedInRef.current = false;
    userIdRef.current = null;
    userRef.current = null;
    setToken(null);
    setUserId(null);
    setUser(null);
    setNotifications([]);
    setUnreadNotifications(0);
    setNotificationsLoading(false);
    setNotificationsOpen(false);
    setNotificationsConnected(false);
    setIsMarkingAllNotifications(false);
    isMarkingAllNotificationsRef.current = false;
    setLatestNotificationToast(null);
    chatListRequestSeqRef.current += 1;
    chatListInFlightRef.current = null;
    chatListErrorRef.current = null;
    setChatListError(null);
    setChatConversations([]);
    setTotalUnreadChat(0);
    setChatConnected(false);
    setChatLoading(false);
    setChatMessagesByConversation({});
    setPresenceByUserId({});
    setForwardModalPost(null);
    setForwardModalHint(null);
    setChatThreadActiveState(false);
    activeChatConversationIdRef.current = null;
    setActiveChatConversationIdState(null);
    setTabStacks((prev) => {
      const accountTop = prev.account[prev.account.length - 1];
      if (accountTop?.name === 'profile') {
        return { ...prev, account: [{ name: 'login' }] };
      }
      return prev;
    });
    removeStorageKey('token');
    removeStorageKey('userId');
  }, [clearToastTimer]);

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
      } catch {
        // Non-fatal: keep base profile if /api/me/cv is unavailable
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

  const openExternalUrl = useCallback((url: string): boolean => {
    const safeUrl = isValidHttpsUrl(url);
    if (!safeUrl) {
      return false;
    }

    if (callNativeBridge('browser.openUrl', { url: safeUrl })) {
      return true;
    }

    try {
      const win =
        typeof window !== 'undefined' ? (window as unknown as SystemThemeWindowLike) : undefined;
      if (win && typeof win.open === 'function') {
        win.open(safeUrl, '_blank', 'noopener,noreferrer');
        return true;
      }
    } catch {
      // ignore popup/window errors
    }

    return false;
  }, []);

  const shareNative = useCallback(
    async (payload: { title: string; text?: string; url: string }): Promise<boolean> => {
      const title = payload.title?.trim() || '';
      const text = payload.text?.trim() || title;
      const safeUrl = payload.url ? (isValidHttpsUrl(payload.url) ?? '') : '';
      if (!title && !text && !safeUrl) {
        return false;
      }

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
          if (bridgeShared) {
            return true;
          }
        } catch {
          // Fall through to Web Share API
        }
      }

      try {
        const nav =
          typeof navigator !== 'undefined'
            ? (navigator as unknown as {
                share?: (data: { title?: string; text?: string; url?: string }) => Promise<void>;
              })
            : undefined;
        if (nav && typeof nav.share === 'function') {
          await nav.share({
            title: title || undefined,
            text: text || undefined,
            url: safeUrl || undefined,
          });
          return true;
        }
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') {
          return true;
        }
      }

      return false;
    },
    [],
  );

  const copyTextToClipboard = useCallback(async (rawText: string): Promise<boolean> => {
    const cleanText = rawText.trim();
    if (!cleanText) {
      return false;
    }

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
        if (bridgeCopied) {
          return true;
        }
      } catch {
        // Fall through to clipboard API
      }
    }

    try {
      const nav =
        typeof navigator !== 'undefined'
          ? (navigator as unknown as {
              clipboard?: { writeText?: (value: string) => Promise<void> };
            })
          : undefined;
      if (nav?.clipboard && typeof nav.clipboard.writeText === 'function') {
        await nav.clipboard.writeText(cleanText);
        return true;
      }
    } catch {
      // Fall through to execCommand fallback
    }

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
    } catch {
      // Ignore DOM clipboard fallback errors
    }

    return false;
  }, []);

  const navigateTab = useCallback((tab: TabKey) => {
    setNotificationsOpen(false);
    setExternalSharePost(null);
    const currentTab = activeTabRef.current;
    const loggedIn = isLoggedInRef.current;

    if (tab === currentTab) {
      setTabStacks((prev) => {
        const nextRoot = rootRouteForTab(tab, loggedIn);
        const existing = prev[tab];
        const alreadyAtCleanRoot =
          existing.length === 1 &&
          existing[0]?.name === nextRoot.name &&
          !(existing[0]?.name === 'chat' && existing[0].conversationId);
        if (alreadyAtCleanRoot) {
          return prev;
        }
        return {
          ...prev,
          [tab]: [nextRoot],
        };
      });
      return;
    }

    activeTabRef.current = tab;
    setActiveTab(tab);

    if (tab === 'chat' && !isBubbleMode) {
      setTabStacks((prev) => {
        const stack = prev.chat ?? [{ name: 'chat' }];
        let changed = false;
        const cleaned = stack.map((entry) => {
          if (entry.name === 'chat' && entry.conversationId) {
            changed = true;
            return { name: 'chat' as const };
          }
          return entry;
        });
        return changed ? { ...prev, chat: cleaned } : prev;
      });
    }

    if (tab === 'account') {
      setTabStacks((prev) => {
        const stack = prev.account;
        const top = stack[stack.length - 1];
        if (loggedIn && isAuthFlowRoute(top?.name)) {
          return { ...prev, account: [{ name: 'profile' }] };
        }
        if (!loggedIn && top?.name === 'profile') {
          return { ...prev, account: [{ name: 'login' }] };
        }
        return prev;
      });
    }
  }, [isBubbleMode]);

  const navigateReplace = useCallback((target: ReplaceableRoute) => {
    setNotificationsOpen(false);
    const nextRoute: ScreenRoute =
      typeof target === 'string' ? ({ name: target } as ScreenRoute) : target;

    const currentTab = activeTabRef.current;

    if (nextRoute.name === 'profile' && currentTab !== 'account') {
      setTabStacks((prev) => {
        const cur = prev[currentTab];
        let trimIdx = cur.length;
        while (trimIdx > 0 && isAuthFlowRoute(cur[trimIdx - 1]?.name)) {
          trimIdx -= 1;
        }
        const cleanedCurrent =
          trimIdx > 0 ? cur.slice(0, trimIdx) : [rootRouteForTab(currentTab, isLoggedInRef.current)];
        return {
          ...prev,
          [currentTab]: cleanedCurrent,
          account: [{ name: 'profile' }],
        };
      });
      activeTabRef.current = 'account';
      setActiveTab('account');
      return;
    }

    if (nextRoute.name === 'login' && currentTab !== 'account') {
      setTabStacks((prev) => {
        const cur = prev[currentTab];
        let trimIdx = cur.length;
        while (trimIdx > 0 && isAuthFlowRoute(cur[trimIdx - 1]?.name)) {
          trimIdx -= 1;
        }
        const cleanedCurrent =
          trimIdx > 0 ? cur.slice(0, trimIdx) : [rootRouteForTab(currentTab, false)];
        return {
          ...prev,
          [currentTab]: cleanedCurrent,
          account: [nextRoute],
        };
      });
      activeTabRef.current = 'account';
      setActiveTab('account');
      return;
    }

    setTabStacks((prev) => {
      const stack = prev[currentTab] ?? [rootRouteForTab(currentTab, isLoggedInRef.current)];
      if (stack.length <= 1) {
        return { ...prev, [currentTab]: [nextRoute] };
      }
      const base = stack.slice(0, -1);
      const newTop = base[base.length - 1];
      if (
        newTop &&
        newTop.name === nextRoute.name &&
        nextRoute.name !== 'post-detail' &&
        nextRoute.name !== 'edit-post' &&
        nextRoute.name !== 'chat'
      ) {
        if (nextRoute.name === 'login' && nextRoute.prefillUsername) {
          return { ...prev, [currentTab]: [...base.slice(0, -1), nextRoute] };
        }
        return { ...prev, [currentTab]: base };
      }
      if (nextRoute.name === 'profile') {
        let trimIdx = base.length;
        while (trimIdx > 0 && isAuthFlowRoute(base[trimIdx - 1]?.name)) {
          trimIdx -= 1;
        }
        return { ...prev, [currentTab]: [...base.slice(0, trimIdx), nextRoute] };
      }
      return { ...prev, [currentTab]: [...base, nextRoute] };
    });
  }, []);

  const openPost = useCallback(
    (slugOrTitle: string, post?: IPostItem, highlightCommentId?: string) => {
      setNotificationsOpen(false);
      const tab = activeTabRef.current;
      setTabStacks((prev) => {
        const stack = prev[tab] ?? [rootRouteForTab(tab, isLoggedInRef.current)];
        return {
          ...prev,
          [tab]: [
            ...stack,
            { name: 'post-detail', slugOrTitle, initialPost: post, highlightCommentId },
          ],
        };
      });
    },
    [],
  );

  const openEditPost = useCallback((post: IPostItem) => {
    setNotificationsOpen(false);
    const slugOrId = post.id || post.slug || post._id;
    if (!slugOrId) {
      return;
    }
    const tab = activeTabRef.current;
    setTabStacks((prev) => {
      const stack = prev[tab] ?? [rootRouteForTab(tab, isLoggedInRef.current)];
      const top = stack[stack.length - 1];
      if (top && top.name === 'edit-post' && top.slugOrId === slugOrId) {
        return prev;
      }
      return {
        ...prev,
        [tab]: [...stack, { name: 'edit-post', slugOrId, initialPost: post }],
      };
    });
  }, []);

  const finishEditPost = useCallback((updatedPost: IPostItem) => {
    setNotificationsOpen(false);
    setPostsVersion((prev) => prev + 1);
    const canonicalRef = updatedPost.slug || updatedPost.id || updatedPost._id;
    const tab = activeTabRef.current;
    setTabStacks((prev) => {
      const stack = prev[tab] ?? [rootRouteForTab(tab, isLoggedInRef.current)];
      const top = stack[stack.length - 1];
      const below = stack.length >= 2 ? stack[stack.length - 2] : undefined;

      if (top?.name === 'edit-post' && below?.name === 'post-detail') {
        return {
          ...prev,
          [tab]: [
            ...stack.slice(0, -2),
            {
              ...below,
              slugOrTitle: canonicalRef || below.slugOrTitle,
              initialPost: updatedPost,
            },
          ],
        };
      }

      if (top?.name === 'edit-post') {
        const base = stack.slice(0, -1);
        return {
          ...prev,
          [tab]: [
            ...base,
            {
              name: 'post-detail',
              slugOrTitle: canonicalRef,
              initialPost: updatedPost,
            },
          ],
        };
      }

      return {
        ...prev,
        [tab]: [
          ...stack,
          {
            name: 'post-detail',
            slugOrTitle: canonicalRef,
            initialPost: updatedPost,
          },
        ],
      };
    });
  }, []);

  const finishDeletePost = useCallback((deletedIdOrSlug?: string) => {
    setNotificationsOpen(false);
    setExternalSharePost(null);
    setForwardModalPost(null);
    setForwardModalHint(null);
    setPostsVersion((prev) => prev + 1);

    const normalizedTarget =
      typeof deletedIdOrSlug === 'string' && deletedIdOrSlug.trim().length > 0
        ? deletedIdOrSlug.trim().toLowerCase()
        : null;
    const originTab = activeTabRef.current;

    const matchesDeleted = (entry: ScreenRoute): boolean => {
      if (entry.name !== 'post-detail' && entry.name !== 'edit-post') {
        return false;
      }
      if (!normalizedTarget) {
        return true;
      }
      const candidates: Array<string | undefined> =
        entry.name === 'post-detail'
          ? [
              entry.slugOrTitle,
              entry.initialPost?.id,
              entry.initialPost?._id,
              entry.initialPost?.slug,
            ]
          : [
              entry.slugOrId,
              entry.initialPost?.id,
              entry.initialPost?._id,
              entry.initialPost?.slug,
            ];
      return candidates.some(
        (candidate) =>
          typeof candidate === 'string' && candidate.trim().toLowerCase() === normalizedTarget,
      );
    };

    const scrubStack = (tabKey: TabKey, stack: ScreenRoute[]): ScreenRoute[] => {
      const cleaned = stack.filter((entry) => !matchesDeleted(entry));
      if (tabKey === originTab) {
        while (
          cleaned.length > 0 &&
          (cleaned[cleaned.length - 1]?.name === 'edit-post' ||
            cleaned[cleaned.length - 1]?.name === 'post-detail')
        ) {
          cleaned.pop();
        }
      }
      return cleaned.length > 0 ? cleaned : [rootRouteForTab(tabKey, isLoggedInRef.current)];
    };

    setTabStacks((prev) => ({
      home: [{ name: 'home' }],
      chat: scrubStack('chat', prev.chat ?? []),
      write: scrubStack('write', prev.write ?? []),
      account: scrubStack('account', prev.account ?? []),
    }));
    activeTabRef.current = 'home';
    setActiveTab('home');
  }, []);

  const openChat = useCallback((conversationId?: string) => {
    setNotificationsOpen(false);
    activeTabRef.current = 'chat';
    setActiveTab('chat');
    setTabStacks((prev) => ({
      ...prev,
      chat: [{ name: 'chat', conversationId }],
    }));
    setChatNavigationNonce((prev) => prev + 1);
  }, []);

  const clearChatRouteConversation = useCallback(() => {
    if (isBubbleMode) {
      return;
    }
    setTabStacks((prev) => {
      const stack = prev.chat ?? [{ name: 'chat' }];
      let changed = false;
      const cleaned = stack.map((entry) => {
        if (entry.name === 'chat' && entry.conversationId) {
          changed = true;
          return { name: 'chat' as const };
        }
        return entry;
      });
      return changed ? { ...prev, chat: cleaned } : prev;
    });
  }, [isBubbleMode]);

  const openAbout = useCallback(() => {
    setNotificationsOpen(false);
    const tab = activeTabRef.current;
    setTabStacks((prev) => {
      const stack = prev[tab] ?? [rootRouteForTab(tab, isLoggedInRef.current)];
      const top = stack[stack.length - 1];
      if (top && top.name === 'about') {
        return prev;
      }
      return {
        ...prev,
        [tab]: [...stack, { name: 'about' }],
      };
    });
  }, []);

  const navigateAuth = useCallback((screen: AuthScreenName) => {
    setNotificationsOpen(false);
    const tab = activeTabRef.current;
    setTabStacks((prev) => {
      const stack = prev[tab] ?? [rootRouteForTab(tab, isLoggedInRef.current)];
      const top = stack[stack.length - 1];
      if (top && top.name === screen) {
        return prev;
      }
      return {
        ...prev,
        [tab]: [...stack, { name: screen }],
      };
    });
  }, []);

  const goBack = useCallback(() => {
    const tab = activeTabRef.current;
    const stack = tabStacksRef.current[tab] ?? [];
    if (stack.length > 1) {
      setTabStacks((prev) => {
        const cur = prev[tab] ?? [];
        if (cur.length <= 1) {
          return prev;
        }
        return {
          ...prev,
          [tab]: cur.slice(0, -1),
        };
      });
      return;
    }

    if (isBubbleMode) {
      return;
    }

    if (tab !== 'home') {
      activeTabRef.current = 'home';
      setActiveTab('home');
      return;
    }

    setTabStacks((prev) => ({
      ...prev,
      home: [{ name: 'home' }],
    }));
  }, [isBubbleMode]);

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
      const curTab = activeTabRef.current;
      const curStack = tabStacksRef.current[curTab] ?? [];
      if (curStack.length > 1) {
        goBack();
        return;
      }
      if (!isBubbleMode && curTab !== 'home') {
        activeTabRef.current = 'home';
        setActiveTab('home');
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

      const curTab = activeTabRef.current;
      const curStack = tabStacksRef.current[curTab] ?? [];
      const top = curStack[curStack.length - 1];
      if (!top || !isAuthFlowRoute(top.name)) {
        return;
      }

      let trimIdx = curStack.length;
      while (trimIdx > 0 && isAuthFlowRoute(curStack[trimIdx - 1]?.name)) {
        trimIdx -= 1;
      }
      const below = curStack.slice(0, trimIdx);
      if (below.length > 0 && below[below.length - 1]?.name !== 'home') {
        setTabStacks((prev) => ({
          ...prev,
          [curTab]: below,
        }));
        return;
      }

      setTabStacks((prev) => ({
        ...prev,
        ...(curTab !== 'account'
          ? { [curTab]: below.length > 0 ? below : [rootRouteForTab(curTab, true)] }
          : {}),
        account: [{ name: 'profile' }],
      }));
      activeTabRef.current = 'account';
      setActiveTab('account');
    };

    const handleOpenConversation = (...args: unknown[]) => {
      const first = args[0];
      const raw = Array.isArray(first) ? first[0] : first;
      let conversationId = '';
      if (typeof raw === 'string') {
        conversationId = raw.trim();
      } else if (raw && typeof raw === 'object') {
        const payload = raw as { conversationId?: unknown };
        if (typeof payload.conversationId === 'string') {
          conversationId = payload.conversationId.trim();
        }
      }
      if (!conversationId) {
        return;
      }
      openChat(conversationId);
    };

    emitter.addListener('androidBack', handleAndroidBack);
    emitter.addListener('ssoSession', handleSsoSession);
    emitter.addListener('openConversation', handleOpenConversation);

    return () => {
      try {
        emitter.removeListener?.('androidBack', handleAndroidBack);
        emitter.removeListener?.('ssoSession', handleSsoSession);
        emitter.removeListener?.('openConversation', handleOpenConversation);
      } catch {
        // ignore listener cleanup errors
      }
    };
  }, [goBack, isBubbleMode, setSession, refreshProfileInternal, openChat]);

  const bumpPostsVersion = useCallback(() => {
    setPostsVersion((prev) => prev + 1);
  }, []);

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
    setForwardModalPost(null);
    setForwardModalHint(null);
    dismissNotificationToast();
    setNotificationsOpen(true);
    void refreshNotifications();
  }, [dismissNotificationToast, refreshNotifications]);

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

  const loadChatConversations = useCallback(
    async (activeToken: string, options?: { force?: boolean }): Promise<void> => {
      if (!activeToken) {
        return;
      }
      if (
        !options?.force &&
        chatListInFlightRef.current &&
        chatListInFlightRef.current.token === activeToken
      ) {
        return chatListInFlightRef.current.promise;
      }

      const seq = ++chatListRequestSeqRef.current;
      chatListErrorRef.current = null;
      setChatListError(null);
      setChatLoading(true);

      const promise = (async () => {
        try {
          const res = await getChatConversations(50, activeToken);
          if (tokenRef.current !== activeToken || chatListRequestSeqRef.current !== seq) {
            return;
          }
          setChatConversations(sortConversations(res.conversations));
          setTotalUnreadChat(res.totalUnread);
          const seededPresence = collectPresenceEntriesFromConversations(res.conversations);
          if (Object.keys(seededPresence).length > 0) {
            setPresenceByUserId((prev) => ({ ...prev, ...seededPresence }));
          }
          chatListErrorRef.current = null;
          setChatListError(null);
        } catch (err: unknown) {
          if (tokenRef.current !== activeToken || chatListRequestSeqRef.current !== seq) {
            return;
          }
          const message =
            err instanceof Error && err.message.trim().length > 0
              ? err.message.trim()
              : translate(localeRef.current, 'chat.loadConversationsError');
          chatListErrorRef.current = message;
          setChatListError(message);
        } finally {
          if (chatListInFlightRef.current?.seq === seq) {
            chatListInFlightRef.current = null;
          }
          if (chatListRequestSeqRef.current === seq) {
            setChatLoading(false);
          }
        }
      })();

      chatListInFlightRef.current = { token: activeToken, seq, promise };
      return promise;
    },
    [],
  );

  const refreshChatConversations = useCallback(async (): Promise<void> => {
    if (!token) {
      chatListRequestSeqRef.current += 1;
      chatListInFlightRef.current = null;
      chatListErrorRef.current = null;
      setChatListError(null);
      setChatConversations([]);
      setTotalUnreadChat(0);
      return;
    }
    await loadChatConversations(token);
  }, [token, loadChatConversations]);

  const syncConversationNicknamesToMessages = useCallback((conversation: IChatConversation) => {
    if (!conversation.id || conversation.kind !== 'group') {
      return;
    }
    const nicknameByMemberId = new Map<string, string | null>();
    for (const member of conversation.members) {
      if (member.id) {
        const cleanNick = typeof member.nickname === 'string' ? member.nickname.trim() : '';
        nicknameByMemberId.set(member.id, cleanNick.length > 0 ? cleanNick : null);
      }
    }
    if (nicknameByMemberId.size === 0) {
      return;
    }
    setChatMessagesByConversation((prev) => {
      const existing = prev[conversation.id];
      if (!existing || existing.length === 0) {
        return prev;
      }
      let changed = false;
      const next = existing.map((msg) => {
        let nextMsg = msg;
        if (msg.sender?.id && nicknameByMemberId.has(msg.sender.id)) {
          const nextNick = nicknameByMemberId.get(msg.sender.id) ?? null;
          const prevNick =
            typeof msg.sender.nickname === 'string' && msg.sender.nickname.trim().length > 0
              ? msg.sender.nickname.trim()
              : null;
          if (nextNick !== prevNick) {
            changed = true;
            nextMsg = {
              ...nextMsg,
              sender: {
                ...nextMsg.sender,
                nickname: nextNick,
              },
            };
          }
        }
        if (msg.replyTo?.sender?.id && nicknameByMemberId.has(msg.replyTo.sender.id)) {
          const nextReplyNick = nicknameByMemberId.get(msg.replyTo.sender.id) ?? null;
          const prevReplyNick =
            typeof msg.replyTo.sender.nickname === 'string' &&
            msg.replyTo.sender.nickname.trim().length > 0
              ? msg.replyTo.sender.nickname.trim()
              : null;
          if (nextReplyNick !== prevReplyNick) {
            changed = true;
            nextMsg = {
              ...nextMsg,
              replyTo: {
                ...msg.replyTo,
                sender: {
                  ...msg.replyTo.sender,
                  nickname: nextReplyNick,
                },
              },
            };
          }
        }
        return nextMsg;
      });
      if (!changed) {
        return prev;
      }
      return {
        ...prev,
        [conversation.id]: next,
      };
    });
  }, []);

  const applyPresenceUpdate = useCallback((update: IChatUserPresence) => {
    if (!update.userId) {
      return;
    }
    setPresenceByUserId((prev) => {
      const existing = prev[update.userId];
      if (
        existing &&
        existing.isOnline === update.isOnline &&
        existing.lastSeenAt === update.lastSeenAt &&
        existing.onlineClients.join(',') === update.onlineClients.join(',')
      ) {
        return prev;
      }
      return {
        ...prev,
        [update.userId]: update,
      };
    });
    setChatConversations((prev) => {
      let anyChanged = false;
      const next = prev.map((conv) => {
        const patched = patchConversationPresence(conv, update);
        if (patched !== conv) {
          anyChanged = true;
        }
        return patched;
      });
      return anyChanged ? next : prev;
    });
  }, []);

  const upsertChatConversation = useCallback(
    (conversation: IChatConversation) => {
      if (!conversation.id) {
        return;
      }
      setChatConversations((prev) => mergeConversationList(prev, conversation));
      const seededPresence = collectPresenceEntriesFromConversations([conversation]);
      if (Object.keys(seededPresence).length > 0) {
        setPresenceByUserId((prev) => ({ ...prev, ...seededPresence }));
      }
      syncConversationNicknamesToMessages(conversation);
    },
    [syncConversationNicknamesToMessages],
  );

  const uploadGroupAvatar = useCallback(
    async (
      conversationId: string,
    ): Promise<{
      cancelled: boolean;
      ok: boolean;
      conversation?: IChatConversation;
      error?: string;
    }> => {
      const activeToken = tokenRef.current;
      if (!activeToken || !conversationId) {
        return { cancelled: false, ok: false, error: 'unauthorized' };
      }
      const res = await apiPickAndUploadGroupAvatar(conversationId, activeToken);
      if (res.ok && res.conversation && res.conversation.id) {
        upsertChatConversation(res.conversation);
      }
      return {
        cancelled: res.cancelled,
        ok: res.ok,
        ...(res.conversation ? { conversation: res.conversation } : {}),
        ...(res.error ? { error: res.error } : {}),
      };
    },
    [upsertChatConversation],
  );

  const removeGroupAvatar = useCallback(
    async (conversationId: string): Promise<IChatConversation> => {
      const activeToken = tokenRef.current;
      if (!activeToken || !conversationId) {
        throw new Error('Unauthorized');
      }
      const res = await apiRemoveGroupAvatar(conversationId, activeToken);
      if (res.conversation.id) {
        upsertChatConversation(res.conversation);
      }
      return res.conversation;
    },
    [upsertChatConversation],
  );

  const updateGroupMemberNickname = useCallback(
    async (
      conversationId: string,
      memberId: string,
      nickname: string | null,
    ): Promise<IChatConversation> => {
      const activeToken = tokenRef.current;
      if (!activeToken || !conversationId || !memberId) {
        throw new Error('Unauthorized');
      }
      const res = await apiUpdateGroupMemberNickname(
        conversationId,
        memberId,
        nickname,
        activeToken,
      );
      if (res.conversation.id) {
        upsertChatConversation(res.conversation);
      }
      return res.conversation;
    },
    [upsertChatConversation],
  );

  const appendChatMessage = useCallback((conversationId: string, message: IChatMessage) => {
    if (!conversationId || !message.id) {
      return;
    }
    setChatMessagesByConversation((prev) => ({
      ...prev,
      [conversationId]: reconcileIncomingMessage(
        prev[conversationId] ?? [],
        message,
        userIdRef.current,
      ),
    }));
  }, []);

  const replaceOptimisticChatMessage = useCallback(
    (conversationId: string, optimisticId: string, message: IChatMessage) => {
      if (!conversationId || !message.id) {
        return;
      }
      setChatMessagesByConversation((prev) => ({
        ...prev,
        [conversationId]: replaceOptimisticMessageInList(
          prev[conversationId] ?? [],
          optimisticId,
          message,
        ),
      }));
    },
    [],
  );

  const removeChatMessage = useCallback((conversationId: string, messageId: string) => {
    if (!conversationId || !messageId) {
      return;
    }
    setChatMessagesByConversation((prev) => {
      const existing = prev[conversationId];
      if (!existing || existing.length === 0) {
        return prev;
      }
      const next = existing.filter((msg) => msg.id !== messageId);
      if (next.length === existing.length) {
        return prev;
      }
      return {
        ...prev,
        [conversationId]: next,
      };
    });
  }, []);

  const updateChatMessageReactions = useCallback(
    (conversationId: string, messageId: string, reactions: IChatReactionSummary[]) => {
      if (!messageId) {
        return;
      }
      setChatMessagesByConversation((prev) => {
        const patchList = (list: IChatMessage[] | undefined): IChatMessage[] | null => {
          if (!list || list.length === 0) {
            return null;
          }
          let changed = false;
          const next = list.map((msg) => {
            if (msg.id !== messageId) {
              return msg;
            }
            changed = true;
            if (reactions.length === 0) {
              const copy: IChatMessage = { ...msg };
              delete copy.reactions;
              return copy;
            }
            return { ...msg, reactions };
          });
          return changed ? next : null;
        };

        if (conversationId) {
          const patched = patchList(prev[conversationId]);
          if (!patched) {
            return prev;
          }
          return {
            ...prev,
            [conversationId]: patched,
          };
        }

        let updated: Record<string, IChatMessage[]> | null = null;
        for (const [convKey, list] of Object.entries(prev)) {
          const patched = patchList(list);
          if (patched) {
            updated = { ...(updated ?? prev), [convKey]: patched };
          }
        }
        return updated ?? prev;
      });
    },
    [],
  );

  const setConversationMessages = useCallback(
    (conversationId: string, messages: IChatMessage[]) => {
      if (!conversationId) {
        return;
      }
      setChatMessagesByConversation((prev) => ({
        ...prev,
        [conversationId]: mergeMessagesWithOptimisticReconciliation(
          prev[conversationId] ?? [],
          messages,
          userIdRef.current,
        ),
      }));
    },
    [],
  );

  const openForwardPost = useCallback(
    (post: IPostItem, hint: string | null = null) => {
      setNotificationsOpen(false);
      setExternalSharePost(null);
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

  const openExternalShare = useCallback((post: IPostItem) => {
    setNotificationsOpen(false);
    setForwardModalPost(null);
    setForwardModalHint(null);
    setExternalSharePost(post);
  }, []);

  const closeExternalShare = useCallback(() => {
    setExternalSharePost(null);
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
      setNotificationsOpen(false);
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

  const openDirectChatByUsername = useCallback(
    async (username: string): Promise<void> => {
      setNotificationsOpen(false);
      const activeToken = tokenRef.current;
      if (!activeToken) {
        navigateAuth('login');
        return;
      }

      const cleanUsername = typeof username === 'string' ? username.trim().replace(/^@+/, '') : '';
      if (!cleanUsername) {
        openChat();
        return;
      }

      const lowerTarget = cleanUsername.toLowerCase();
      if (userRef.current?.username?.trim().toLowerCase() === lowerTarget) {
        openChat();
        return;
      }

      let matchedUserId: string | undefined;
      try {
        const usersRes = await getChatUsers(cleanUsername, 10, activeToken);
        const exact = usersRes.users.find(
          (candidate) => candidate.username.trim().toLowerCase() === lowerTarget,
        );
        if (exact) {
          if (userIdRef.current && exact.id === userIdRef.current) {
            openChat();
            return;
          }
          matchedUserId = exact.id;
        }
      } catch {
        // Fall through to direct creation by username if directory search fails
      }

      try {
        const directRes = await createDirectConversation(
          matchedUserId ? { recipientUserId: matchedUserId } : { recipientUsername: cleanUsername },
          activeToken,
        );
        if (directRes.conversation.id) {
          upsertChatConversation(directRes.conversation);
          openChat(directRes.conversation.id);
          return;
        }
      } catch {
        const existing = chatConversationsRef.current.find(
          (conv) =>
            conv.kind === 'direct' &&
            conv.peerUser?.username.trim().toLowerCase() === lowerTarget,
        );
        if (existing?.id) {
          openChat(existing.id);
          return;
        }
      }

      openChat();
    },
    [navigateAuth, openChat, upsertChatConversation],
  );

  useEffect(() => {
    if (!token || isBubbleMode) {
      clearToastTimer();
      setNotifications([]);
      setUnreadNotifications(0);
      setNotificationsLoading(false);
      setNotificationsOpen(false);
      setNotificationsConnected(false);
      setIsMarkingAllNotifications(false);
      isMarkingAllNotificationsRef.current = false;
      setLatestNotificationToast(null);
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
        .catch(() => {
          // Silently ignore if notifications endpoint is temporarily unreachable
        })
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
  }, [token, isBubbleMode, clearToastTimer]);

  useEffect(() => {
    if (!token) {
      chatListRequestSeqRef.current += 1;
      chatListInFlightRef.current = null;
      chatListErrorRef.current = null;
      setChatListError(null);
      setChatConversations([]);
      setTotalUnreadChat(0);
      setChatConnected(false);
      setChatLoading(false);
      setChatMessagesByConversation({});
      setPresenceByUserId({});
      setForwardModalPost(null);
      setForwardModalHint(null);
      activeChatConversationIdRef.current = null;
      setActiveChatConversationIdState(null);
      return;
    }

    let cancelled = false;
    let hasConnectedOnce = false;
    const threadResyncInFlight = new Set<string>();
    setChatMessagesByConversation({});

    void loadChatConversations(token);

    const resyncThreadMessages = (convId: string) => {
      if (cancelled || !convId || threadResyncInFlight.has(convId)) {
        return;
      }
      threadResyncInFlight.add(convId);
      getChatMessages(convId, 50, token)
        .then((msgRes) => {
          if (cancelled) {
            return;
          }
          if (msgRes.conversation.id) {
            setChatConversations((prev) => mergeConversationList(prev, msgRes.conversation));
          }
          setChatMessagesByConversation((prev) => ({
            ...prev,
            [convId]: mergeMessagesWithOptimisticReconciliation(
              prev[convId] ?? [],
              msgRes.messages,
              userIdRef.current,
            ),
          }));
        })
        .catch(() => {
          // Non-fatal if background resync fails
        })
        .finally(() => {
          threadResyncInFlight.delete(convId);
        });
    };

    const handleChatEvent = (payload: ChatStreamPayload) => {
      if (cancelled) {
        return;
      }
      if (payload.kind === 'message_reaction_updated') {
        const targetMsgId = typeof payload.messageId === 'string' ? payload.messageId : '';
        if (targetMsgId) {
          const nextReactions = Array.isArray(payload.reactions) ? payload.reactions : [];
          updateChatMessageReactions(payload.conversationId ?? '', targetMsgId, nextReactions);
        }
        return;
      }
      if (payload.kind === 'presence_updated') {
        const targetUserId = typeof payload.userId === 'string' ? payload.userId.trim() : '';
        if (targetUserId) {
          applyPresenceUpdate({
            userId: targetUserId,
            isOnline: Boolean(payload.isOnline),
            onlineClients: Array.isArray(payload.onlineClients) ? payload.onlineClients : [],
            lastSeenAt: typeof payload.lastSeenAt === 'string' ? payload.lastSeenAt : null,
          });
        }
        return;
      }
      if (chatListErrorRef.current !== null) {
        chatListErrorRef.current = null;
        setChatListError(null);
      }
      setTotalUnreadChat(payload.totalUnread);

      if (
        payload.kind === 'conversation_created' ||
        payload.kind === 'conversation_updated'
      ) {
        if (payload.conversation && payload.conversation.id) {
          const incomingConv = payload.conversation;
          setChatConversations((prev) => mergeConversationList(prev, incomingConv));
          const seededPresence = collectPresenceEntriesFromConversations([incomingConv]);
          if (Object.keys(seededPresence).length > 0) {
            setPresenceByUserId((prev) => ({ ...prev, ...seededPresence }));
          }
          syncConversationNicknamesToMessages(incomingConv);

          // Recover/refresh thread messages when polling fallback or SSE detects newer activity
          // OR when the active open thread had a previously failed initial load (!cached).
          const cached = chatMessagesRef.current[incomingConv.id];
          const isActiveThread = activeChatConversationIdRef.current === incomingConv.id;
          const incomingTs = incomingConv.lastMessageAt
            ? Date.parse(incomingConv.lastMessageAt) || 0
            : 0;
          const latestCachedTs =
            cached && cached.length > 0
              ? Date.parse(cached[cached.length - 1]?.createdAt || '') || 0
              : 0;
          const needsActiveRecovery = isActiveThread && cached === undefined;
          const hasNewerMessage =
            Boolean(incomingConv.lastMessageAt) &&
            (cached !== undefined || isActiveThread) &&
            incomingTs > latestCachedTs;

          if (needsActiveRecovery || hasNewerMessage) {
            resyncThreadMessages(incomingConv.id);
          }
        } else {
          const activeConvId = activeChatConversationIdRef.current;
          if (activeConvId && chatMessagesRef.current[activeConvId] === undefined) {
            resyncThreadMessages(activeConvId);
          }
        }
      } else if (payload.kind === 'message_created') {
        const incomingConv =
          payload.conversation && payload.conversation.id ? payload.conversation : null;
        const incomingMsg =
          payload.message && payload.message.id && payload.message.conversationId
            ? payload.message
            : null;

        if (incomingConv) {
          setChatConversations((prev) => mergeConversationList(prev, incomingConv));
        }
        if (incomingMsg) {
          setChatMessagesByConversation((prev) => ({
            ...prev,
            [incomingMsg.conversationId]: reconcileIncomingMessage(
              prev[incomingMsg.conversationId] ?? [],
              incomingMsg,
              userIdRef.current,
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
      } else if (
        payload.kind === 'call_started' ||
        payload.kind === 'call_updated' ||
        payload.kind === 'call_ended'
      ) {
        for (const listener of Array.from(callEventListenersRef.current)) {
          try {
            listener(payload);
          } catch {
            // Isolate call listener errors from chat SSE pipeline
          }
        }
      }
    };

    const subscription = subscribeChatStream(
      token,
      handleChatEvent,
      (connected) => {
        if (!cancelled) {
          setChatConnected(connected);
          if (connected) {
            const activeConvId = activeChatConversationIdRef.current;
            if (activeConvId && chatMessagesRef.current[activeConvId] === undefined) {
              resyncThreadMessages(activeConvId);
            }
          }
        }
      },
      (connectedTotalUnread) => {
        if (cancelled) {
          return;
        }
        setTotalUnreadChat(connectedTotalUnread);
        const shouldResyncList = hasConnectedOnce || chatListErrorRef.current !== null;
        if (shouldResyncList) {
          void loadChatConversations(token, { force: true });
        }
        const activeConvId = activeChatConversationIdRef.current;
        if (activeConvId && (hasConnectedOnce || chatMessagesRef.current[activeConvId] === undefined)) {
          resyncThreadMessages(activeConvId);
        }
        if (hasConnectedOnce) {
          for (const listener of Array.from(callResyncListenersRef.current)) {
            try {
              listener();
            } catch {
              // Ignore call resync listener errors
            }
          }
        }
        hasConnectedOnce = true;
      },
      () => {
        if (cancelled) {
          return;
        }
        void loadChatConversations(token, { force: true });
        const activeConvId = activeChatConversationIdRef.current;
        if (activeConvId) {
          resyncThreadMessages(activeConvId);
        }
        for (const listener of Array.from(callResyncListenersRef.current)) {
          try {
            listener();
          } catch {
            // Ignore call resync listener errors
          }
        }
      },
      { presence: 'active', sessionId: presenceSessionIdRef.current },
    );
    chatStreamSubRef.current = subscription;

    return () => {
      cancelled = true;
      if (chatStreamSubRef.current === subscription) {
        chatStreamSubRef.current = null;
      }
      subscription();
    };
  }, [
    token,
    loadChatConversations,
    updateChatMessageReactions,
    syncConversationNicknamesToMessages,
    applyPresenceUpdate,
  ]);

  // Foreground-only online presence heartbeats (main app + open bubble window only, never background service)
  useEffect(() => {
    if (!token) {
      hasSentActivePresenceRef.current = false;
      return;
    }

    let disposed = false;
    const sessionId = presenceSessionIdRef.current;

    const sendHeartbeat = (active: boolean) => {
      if (disposed || tokenRef.current !== token) {
        return;
      }
      hasSentActivePresenceRef.current = active;
      void sendPresenceHeartbeat(sessionId, active, token, {
        keepalive: !active,
        client: 'mobile',
      }).catch(() => {
        // Non-fatal: next heartbeat or SSE reconnect reconciles presence
      });
    };

    const handleForegroundChanged = (nextForeground: boolean) => {
      const wasForeground = isForegroundRef.current;
      isForegroundRef.current = nextForeground;
      if (nextForeground) {
        sendHeartbeat(true);
      } else if (wasForeground || hasSentActivePresenceRef.current) {
        sendHeartbeat(false);
      }
    };

    if (typeof document !== 'undefined' && typeof document.visibilityState === 'string') {
      isForegroundRef.current = document.visibilityState !== 'hidden';
    }
    if (isForegroundRef.current) {
      sendHeartbeat(true);
    }

    const heartbeatTimer = setInterval(() => {
      if (!disposed && isForegroundRef.current && tokenRef.current === token) {
        sendHeartbeat(true);
      }
    }, PRESENCE_HEARTBEAT_INTERVAL_MS);

    const cleanups: Array<() => void> = [];

    const emitter = getGlobalEventEmitter();
    if (emitter && typeof emitter.addListener === 'function') {
      const onForegroundEvent = (...args: unknown[]) => {
        const parsed = extractForegroundFlagFromPayload(args[0]);
        if (parsed !== null) {
          handleForegroundChanged(parsed);
        }
      };
      emitter.addListener('appForegroundChanged', onForegroundEvent);
      cleanups.push(() => {
        try {
          emitter.removeListener?.('appForegroundChanged', onForegroundEvent);
        } catch {
          // Ignore emitter cleanup errors
        }
      });
    }

    try {
      const win =
        typeof window !== 'undefined' ? (window as unknown as SystemThemeWindowLike) : undefined;
      if (win) {
        const previousHook = win.__cncAppForegroundChanged;
        const wrappedHook = (isForeground: boolean) => {
          handleForegroundChanged(Boolean(isForeground));
          if (typeof previousHook === 'function') {
            previousHook(isForeground);
          }
        };
        win.__cncAppForegroundChanged = wrappedHook;
        cleanups.push(() => {
          if (win.__cncAppForegroundChanged === wrappedHook) {
            if (previousHook) {
              win.__cncAppForegroundChanged = previousHook;
            } else {
              delete win.__cncAppForegroundChanged;
            }
          }
        });
      }

      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        const onVisibility = () => {
          handleForegroundChanged(document.visibilityState === 'visible');
        };
        document.addEventListener('visibilitychange', onVisibility);
        cleanups.push(() => {
          document.removeEventListener('visibilitychange', onVisibility);
        });
      }

      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        const onPageHide = () => {
          handleForegroundChanged(false);
        };
        window.addEventListener('pagehide', onPageHide);
        cleanups.push(() => {
          window.removeEventListener('pagehide', onPageHide);
        });
      }
    } catch {
      // Ignore DOM listener errors in worker-only runtimes
    }

    return () => {
      disposed = true;
      clearInterval(heartbeatTimer);
      for (const cleanup of cleanups) {
        try {
          cleanup();
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, [token]);

  // Recover SSE and resync incoming/active calls immediately when the app resumes or regains network
  useEffect(() => {
    const handleAppResumed = () => {
      const now = Date.now();
      if (now - lastAppResumedSyncRef.current < 800) {
        return;
      }
      lastAppResumedSyncRef.current = now;
      const activeToken = tokenRef.current;
      if (!activeToken) {
        return;
      }
      chatStreamSubRef.current?.reconnect();
      for (const listener of Array.from(callResyncListenersRef.current)) {
        try {
          listener();
        } catch {
          // Ignore call resync listener errors
        }
      }
      if (chatListErrorRef.current !== null) {
        void loadChatConversations(activeToken, { force: true });
      }
    };

    const emitter = getGlobalEventEmitter();
    if (emitter && typeof emitter.addListener === 'function') {
      emitter.addListener('appResumed', handleAppResumed);
    }

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        handleAppResumed();
      }
    };
    const handleOnline = () => {
      handleAppResumed();
    };
    try {
      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        document.addEventListener('visibilitychange', handleVisibilityChange);
      }
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('online', handleOnline);
      }
    } catch {
      // Ignore DOM listener errors in worker-only runtimes
    }

    return () => {
      try {
        emitter?.removeListener?.('appResumed', handleAppResumed);
      } catch {
        // Ignore emitter cleanup errors
      }
      try {
        if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
          document.removeEventListener('visibilitychange', handleVisibilityChange);
        }
        if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
          window.removeEventListener('online', handleOnline);
        }
      } catch {
        // Ignore DOM cleanup errors
      }
    };
  }, [loadChatConversations]);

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
      openEditPost,
      finishEditPost,
      finishDeletePost,
      openChat,
      clearChatRouteConversation,
      openAbout,
      navigateAuth,
      goBack,
      isChatThreadActive,
      setChatThreadActive,
      isBubbleMode,
      activeChatConversationId,
      setActiveChatConversationId,
      chatNavigationNonce,
      postsVersion,
      bumpPostsVersion,
      notifications,
      unreadNotifications,
      notificationsLoading,
      notificationsOpen,
      openNotifications,
      closeNotifications,
      toggleNotifications,
      notificationsConnected,
      isMarkingAllNotifications,
      latestNotificationToast,
      dismissNotificationToast,
      refreshNotifications,
      markNotificationAsRead,
      markAllNotificationsAsRead,
      chatConversations,
      totalUnreadChat,
      chatConnected,
      chatLoading,
      chatListError,
      chatMessagesByConversation,
      presenceByUserId,
      refreshChatConversations,
      upsertChatConversation,
      appendChatMessage,
      replaceOptimisticChatMessage,
      removeChatMessage,
      updateChatMessageReactions,
      setConversationMessages,
      forwardModalPost,
      forwardModalHint,
      openForwardPost,
      closeForwardPost,
      externalSharePost,
      openExternalShare,
      closeExternalShare,
      shareNative,
      copyTextToClipboard,
      dmPostAuthor,
      markChatRead,
      subscribeCallEvents,
      subscribeCallResync,
      openExternalUrl,
      openDirectChatByUsername,
      uploadGroupAvatar,
      removeGroupAvatar,
      updateGroupMemberNickname,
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
      openEditPost,
      finishEditPost,
      finishDeletePost,
      openChat,
      clearChatRouteConversation,
      openAbout,
      navigateAuth,
      goBack,
      isChatThreadActive,
      setChatThreadActive,
      isBubbleMode,
      activeChatConversationId,
      setActiveChatConversationId,
      chatNavigationNonce,
      postsVersion,
      bumpPostsVersion,
      notifications,
      unreadNotifications,
      notificationsLoading,
      notificationsOpen,
      openNotifications,
      closeNotifications,
      toggleNotifications,
      notificationsConnected,
      isMarkingAllNotifications,
      latestNotificationToast,
      dismissNotificationToast,
      refreshNotifications,
      markNotificationAsRead,
      markAllNotificationsAsRead,
      chatConversations,
      totalUnreadChat,
      chatConnected,
      chatLoading,
      chatListError,
      chatMessagesByConversation,
      presenceByUserId,
      refreshChatConversations,
      upsertChatConversation,
      appendChatMessage,
      replaceOptimisticChatMessage,
      removeChatMessage,
      updateChatMessageReactions,
      setConversationMessages,
      forwardModalPost,
      forwardModalHint,
      openForwardPost,
      closeForwardPost,
      externalSharePost,
      openExternalShare,
      closeExternalShare,
      shareNative,
      copyTextToClipboard,
      dmPostAuthor,
      markChatRead,
      subscribeCallEvents,
      subscribeCallResync,
      openExternalUrl,
      openDirectChatByUsername,
      uploadGroupAvatar,
      removeGroupAvatar,
      updateGroupMemberNickname,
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
