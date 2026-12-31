import type { ReactNode } from '@lynx-js/react';

import type {
  AuthScreenName,
  ChatStreamPayload,
  IChatConversation,
  IChatMessage,
  IChatReactionSummary,
  IChatUserPresence,
  INotificationItem,
  IPostItem,
  IUserProfile,
  LanguageCode,
  RauthySsoLaunchResult,
  ReplaceableRoute,
  ScreenRoute,
  TabKey,
  ThemeMode,
  ThemePreference,
  ThemePresetId,
} from '../../types/models';

export type BackHandler = () => boolean;
export type PostRefInput = string | readonly (string | null | undefined)[];
export interface FinishDeletePostOptions {
  navigateHome?: boolean;
}
export interface RefreshChatConversationsOptions {
  force?: boolean;
  maxAgeMs?: number;
}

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
  finishEditPost: (updatedPost: IPostItem, previousRefs?: PostRefInput) => void;
  syncPostRouteSlug: (currentSlugOrTitle: string, canonicalPost: IPostItem) => void;
  finishDeletePost: (deletedIdOrSlug?: PostRefInput, options?: FinishDeletePostOptions) => void;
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
  refreshChatConversations: (options?: RefreshChatConversationsOptions) => Promise<void>;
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
  setConversationMessages: (
    conversationId: string,
    messages: IChatMessage[],
    options?: { latestPageHasMore?: boolean },
  ) => void;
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

export interface AppProviderProps {
  children: ReactNode;
  initialTheme?: ThemeMode;
  initialThemePreference?: ThemePreference;
  initialThemePreset?: ThemePresetId;
  initialWinterSeason?: boolean;
  initialSnowfallEnabled?: boolean;
  initialLocale?: LanguageCode;
  initialRoute?: ScreenRoute;
  deferColdStartup?: boolean;
}

export interface NativeBridgeLike {
  call?: (
    name: string,
    data: Record<string, unknown>,
    callback?: (...args: unknown[]) => void,
  ) => void;
}

export interface GlobalEventEmitterLike {
  addListener?: (eventName: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (eventName: string, listener: (...args: unknown[]) => void) => void;
}

export interface RegisteredBackHandler {
  id: string;
  priority: number;
  handler: BackHandler;
}

export interface SystemThemeWindowLike {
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

export const NOTIFICATION_TOAST_DURATION_MS = 5_000;
export const PRESENCE_HEARTBEAT_INTERVAL_MS = 20_000;
export const COLD_STARTUP_DEFER_MS = 220;
export const CHAT_CONVERSATIONS_DEDUPE_MS = 15_000;
export const FALLBACK_STORAGE_PREFIX = 'codeandcafe_mobile_';

export type ThemeLocaleContextValue = Pick<
  AppContextValue,
  | 'theme'
  | 'themePreference'
  | 'themePreset'
  | 'setThemePreference'
  | 'setThemePreset'
  | 'setTheme'
  | 'toggleTheme'
  | 'isWinterSeason'
  | 'snowfallEnabled'
  | 'setSnowfallEnabled'
  | 'toggleSnowfall'
  | 'locale'
  | 'setLocale'
  | 'cycleLocale'
  | 't'
>;

export type NavigationContextValue = Pick<
  AppContextValue,
  | 'activeTab'
  | 'route'
  | 'canGoBack'
  | 'canHandleBack'
  | 'safeAreaTop'
  | 'safeAreaBottom'
  | 'navigateTab'
  | 'navigateReplace'
  | 'registerBackHandler'
  | 'openPost'
  | 'openEditPost'
  | 'finishEditPost'
  | 'syncPostRouteSlug'
  | 'finishDeletePost'
  | 'openChat'
  | 'clearChatRouteConversation'
  | 'openAbout'
  | 'navigateAuth'
  | 'goBack'
  | 'isChatThreadActive'
  | 'isBubbleMode'
  | 'chatNavigationNonce'
  | 'postsVersion'
  | 'bumpPostsVersion'
  | 'openExternalUrl'
  | 'shareNative'
  | 'copyTextToClipboard'
>;

export type NotificationsContextValue = Pick<
  AppContextValue,
  | 'notifications'
  | 'unreadNotifications'
  | 'notificationsLoading'
  | 'notificationsOpen'
  | 'openNotifications'
  | 'closeNotifications'
  | 'toggleNotifications'
  | 'notificationsConnected'
  | 'isMarkingAllNotifications'
  | 'latestNotificationToast'
  | 'dismissNotificationToast'
  | 'refreshNotifications'
  | 'markNotificationAsRead'
  | 'markAllNotificationsAsRead'
>;

export type ChatStoreContextValue = Pick<
  AppContextValue,
  | 'chatConversations'
  | 'totalUnreadChat'
  | 'chatConnected'
  | 'chatLoading'
  | 'chatListError'
  | 'chatMessagesByConversation'
  | 'presenceByUserId'
  | 'setChatThreadActive'
  | 'activeChatConversationId'
  | 'setActiveChatConversationId'
  | 'refreshChatConversations'
  | 'upsertChatConversation'
  | 'appendChatMessage'
  | 'replaceOptimisticChatMessage'
  | 'removeChatMessage'
  | 'updateChatMessageReactions'
  | 'setConversationMessages'
  | 'forwardModalPost'
  | 'forwardModalHint'
  | 'openForwardPost'
  | 'closeForwardPost'
  | 'externalSharePost'
  | 'openExternalShare'
  | 'closeExternalShare'
  | 'dmPostAuthor'
  | 'markChatRead'
  | 'subscribeCallEvents'
  | 'subscribeCallResync'
  | 'openDirectChatByUsername'
  | 'uploadGroupAvatar'
  | 'removeGroupAvatar'
  | 'updateGroupMemberNickname'
>;

export interface AppOverlayStateValue {
  notificationsOpen: boolean;
  hasNotificationToast: boolean;
  hasForwardModalPost: boolean;
  hasExternalSharePost: boolean;
}

export type CallBridgeCallbacksValue = Pick<
  AppContextValue,
  'subscribeCallEvents' | 'subscribeCallResync'
>;
