import type { NativeAndroidBridge } from '../lynx-view';

export type ThemeMode = 'dark' | 'light';
export type ThemePreference = 'system' | 'dark' | 'light';
export type ThemePresetId =
  | 'apple-glass'
  | 'espresso-roast'
  | 'cyber-indigo'
  | 'matcha-zen'
  | 'nordic-aurora'
  | 'rose-noir'
  | 'catppuccin'
  | 'tokyo-night'
  | 'dracula'
  | 'gruvbox'
  | 'solarized'
  | 'kanagawa'
  | 'monokai-pro'
  | 'geist-mono';
export type LocaleCode = 'en' | 'vi' | 'ja';
export type ShellState = 'loading' | 'ready' | 'error';
export type BubblePreferenceMode = 'all' | 'selected' | 'none';

export interface ExtendedAndroidBridge extends NativeAndroidBridge {
  getStorage?: (key: string) => string | null;
  setThemePreference?: (pref: string) => void;
  setThemePreset?: (preset: string) => void;
  openExternalUrl?: (url: string) => boolean;
  shareText?: (title: string, text: string, url: string) => boolean;
  copyToClipboard?: (text: string) => boolean;
  getBubbleStatus?: () => string;
  getActiveBubbleIds?: () => string;
  requestNotificationPermission?: () => boolean;
  openBubbleSettings?: () => boolean;
  setSystemBubbleEnabled?: (enabled: boolean) => boolean;
  showChatBubble?: (payloadJson: string) => boolean;
  syncBubbleMetadata?: (payloadJson: string) => boolean;
  dismissChatBubble?: (conversationId: string) => boolean;
  openConversationInMainApp?: (conversationId: string) => boolean;
  closeBubble?: () => boolean;
  getCallPermissionsStatus?: () => string;
  requestCallPermissions?: (requireCamera: boolean) => boolean;
  setCallAudioMode?: (active: boolean, speakerOn: boolean) => boolean;
  setSpeakerphone?: (enabled: boolean) => boolean;
  setKeepScreenOn?: (enabled: boolean) => boolean;
  setIncomingCallAlert?: (active: boolean) => boolean;
  openCallInMainApp?: (payloadJson: string) => boolean;
  isCallPictureInPictureSupported?: () => boolean;
  enterCallPictureInPicture?: () => boolean;
  setCallSurfaceState?: (
    isVideo: boolean,
    micEnabled: boolean,
    videoWidth: number,
    videoHeight: number,
  ) => boolean;
  checkAppUpdate?: () => boolean;
  startAppUpdate?: () => boolean;
  snoozeAppUpdate?: () => boolean;
  pickAndUploadFile?: (requestJson: string) => boolean;
  stageMediaPick?: (requestJson: string) => boolean;
  uploadStagedMedia?: (requestJson: string) => boolean;
  cancelUpload?: (requestJson: string) => boolean;
  discardStagedMedia?: (requestJson: string) => boolean;
  downloadFile?: (requestJson: string) => boolean;
  getKeyboardHeightDp?: () => number;
  getLiveKeyboardHeightDp?: () => number;
  setKeyboardSlotState?: (payloadJson: string) => boolean;
  hideKeyboard?: () => boolean | void;
  hideKeyboardKeepingFocus?: () => boolean | void;
  isKeyboardVisible?: () => boolean;
  isNativeSplashVisible?: () => boolean;
  notifyWebReady?: () => void;
  getSafeAreaInsetsJson?: () => string;
}

export type NativeChatBubbleStatus = {
  bubblesSupported: boolean;
  notificationsEnabled: boolean;
  bubblesAllowed: boolean;
  bubblePreference: BubblePreferenceMode;
  globalBubblesEnabled: boolean;
  permissionGranted: boolean;
  serviceRunning: boolean;
};

export type InitialPostListCachePayload = {
  persistKey: string;
  savedAt: number;
  data: {
    posts: unknown[];
    totalPosts: number;
    totalPage: number;
    currentPage: number;
  };
};

export type A11yFlags = {
  reduceTransparency: boolean;
  reduceMotion: boolean;
  moreContrast: boolean;
};

export type KeyboardMetricsSnapshot = {
  heightDp: number;
  liveHeightDp: number;
  visible: boolean;
  animating: boolean;
  progress: number;
  measured: boolean;
};

export type AndroidGlobalProps = {
  apiBaseUrl: string;
  token?: string;
  userId?: string;
  chatBubblePrefs?: string;
  theme: ThemeMode;
  themePreference: ThemePreference;
  themePreset: ThemePresetId;
  systemTheme: ThemeMode;
  locale: LocaleCode;
  platform: 'android';
  ssoSupported: boolean;
  safeAreaTop: number;
  safeAreaBottom: number;
  nativeSplash?: boolean;
  initialPostListCache?: InitialPostListCachePayload | string;
  isBubble: boolean;
  initialConversationId?: string;
  bubblesSupported: boolean;
  notificationsEnabled: boolean;
  bubblesAllowed: boolean;
  bubblePreference: BubblePreferenceMode;
  globalBubblesEnabled: boolean;
  permissionGranted: boolean;
  bubblesEnabled: boolean;
  systemBubbleEnabled: boolean;
  serviceRunning: boolean;
  activeBubbleIds?: string;
  reduceTransparency: boolean;
  reduceMotion: boolean;
  moreContrast: boolean;
  snowfallEnabled: boolean;
  keyboardHeightDp: number;
  keyboardVisible: boolean;
};

declare global {
  interface Window {
    __cncSystemThemeChanged?: (theme: ThemeMode) => void;
    __cncSafeAreaInsets?: (top: number, bottom: number) => void;
    __cncImeInsets?: (
      imeBottomDp: number,
      imeVisible: boolean,
      liveHeightDp?: number,
      animating?: boolean,
      progress?: number,
    ) => void;
    __cncOpenConversation?: (conversationId: string) => void;
    __cncCloseChatThread?: (conversationId?: string) => void;
    __cncBubbleStatusChanged?: (statusJson: string) => void;
    __cncActiveBubblesChanged?: (idsJson: string) => void;
    __cncCallPermissionsResult?: (statusJson: string) => void;
    __cncCallAction?: (payloadJson: string) => void;
    __cncAppResumed?: () => void;
    __cncPictureInPicture?: (active: boolean) => void;
    __cncCallControl?: (control: string) => void;
    __cncAppUpdate?: (updateJson: string) => void;
    __cncAppForegroundChanged?: (isForeground: boolean) => void;
    __cncFileUploadResult?: (payloadJson: string) => void;
    __cncStagedMediaResult?: (payloadJson: string) => void;
    __cncUploadProgress?: (payloadJson: string) => void;
    __CNC_KEYBOARD_HEIGHT_DP__?: number;
    __CNC_IME_LIVE_HEIGHT_DP__?: number;
    __cncPendingSafeArea?: { safeAreaTop: number; safeAreaBottom: number } | null;
    __cncBootProps?: Record<string, unknown> | null;
    __cncBootNativeSplashVisible?: boolean | null;
  }
}

declare const __CNC_BUNDLE_URL__: string | undefined;

export const DEFAULT_API_BASE_URL = 'https://api.codeandcafe.com';
export const MOBILE_PREFIX = '/_mobile/';
export const BUNDLE_URL =
  typeof __CNC_BUNDLE_URL__ === 'string' && __CNC_BUNDLE_URL__.length > 0
    ? __CNC_BUNDLE_URL__
    : '/_mobile/main.web.bundle';
export const STORAGE_PREFIX = 'codeandcafe_mobile_';
export const POST_CACHE_PREFIX = 'cnc_post_cache_v1_';
export const POST_CACHE_MAX_KEYS = 24;
export const POST_CACHE_MAX_CHARS = 120_000;
export const POST_LIST_STALE_MS = 15 * 60_000;
export const POST_LIST_PAGE_SIZE = 6;
export const KEYBOARD_HEIGHT_STORAGE_KEY = 'cnc_mobile_keyboard_height_dp';
export const SNOWFALL_EVENT_NAME = 'cnc-snowfall-changed';
export const KEYBOARD_METRICS_EVENT_NAME = 'cnc-keyboard-metrics';
export const MIN_MEASURED_KEYBOARD_DP = 120;
export const MAX_MEASURED_KEYBOARD_DP = 520;
export const VIEWPORT_WIDTH_RESET_THRESHOLD_PX = 40;

export const ALLOWED_STORAGE_KEYS = new Set([
  'token',
  'userId',
  'theme',
  'themePreset',
  'locale',
  'chatBubblePrefs',
  'snowfallEnabled',
]);

export const DEFAULT_BUBBLE_STATUS: NativeChatBubbleStatus = {
  bubblesSupported: false,
  notificationsEnabled: false,
  bubblesAllowed: false,
  bubblePreference: 'none',
  globalBubblesEnabled: false,
  permissionGranted: false,
  serviceRunning: false,
};
