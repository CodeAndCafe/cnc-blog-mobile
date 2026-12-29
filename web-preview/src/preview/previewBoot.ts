import {
  normalizeMeasuredKeyboardDp,
  readStoredKeyboardHeightDp,
} from '../../../android-web-shell/src/shell/keyboardMetrics';
import {
  DEFAULT_BUBBLE_STATUS,
  type BubblePreferenceMode,
  type InitialPostListCachePayload,
  type LocaleCode,
  type NativeChatBubbleStatus,
  type ThemeMode,
  type ThemePreference,
  type ThemePresetId,
} from '../../../android-web-shell/src/shell/shellTypes';
import {
  fallbackStorageGet,
  fallbackStorageSet,
  readPreloadedPostListCache,
} from '../../../android-web-shell/src/shell/storageAndCache';
import {
  detectA11yFlags,
  detectSystemTheme,
  normalizeLocale,
  normalizeThemePreference,
  normalizeThemePreset,
  parseSnowfallEnabled,
  resolveTheme,
} from '../../../android-web-shell/src/shell/themeSurface';

export type ViewportMode = 'mobile' | 'fullscreen';
export type BundleStatus = 'loading' | 'ready' | 'error';
export type MockAndroidBubbleMode = 'none' | 'setup' | 'ready' | 'selected';

export type HostGlobalProps = {
  apiBaseUrl?: string;
  token?: string;
  userId?: string;
  chatBubblePrefs?: string;
  theme: ThemeMode;
  themePreference: ThemePreference;
  themePreset: ThemePresetId;
  systemTheme: ThemeMode;
  locale: LocaleCode;
  platform: 'web-preview';
  ssoSupported: boolean;
  safeAreaTop: number;
  safeAreaBottom: number;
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

export const BUNDLE_PATH = '/main.web.bundle';

export function consumeSsoQueryParams(): { token?: string; userId?: string } {
  try {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('token')?.trim();
    const userId = params.get('userId')?.trim();
    if (token) {
      fallbackStorageSet('token', token);
      if (userId) {
        fallbackStorageSet('userId', userId);
      }
      params.delete('token');
      params.delete('userId');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState(null, '', nextUrl);
      return { token, userId: userId || undefined };
    }
  } catch {
    // Ignore URL parsing errors.
  }
  return {};
}

export function readPreviewBubbleQueryParams(): {
  isBubble: boolean;
  initialConversationId?: string;
  mockAndroidBubble: MockAndroidBubbleMode;
} {
  try {
    const params = new URLSearchParams(window.location.search);
    const bubbleRaw = params.get('bubble')?.trim().toLowerCase();
    const isBubble = bubbleRaw === '1' || bubbleRaw === 'true';
    const initialConversationId = params.get('conversationId')?.trim() || undefined;
    const mockRaw = params.get('mockAndroidBubble')?.trim().toLowerCase();
    let mockAndroidBubble: MockAndroidBubbleMode = 'none';
    if (mockRaw === '1' || mockRaw === 'true' || mockRaw === 'setup') {
      mockAndroidBubble = 'setup';
    } else if (mockRaw === 'ready' || mockRaw === 'all') {
      mockAndroidBubble = 'ready';
    } else if (mockRaw === 'selected') {
      mockAndroidBubble = 'selected';
    }
    return {
      isBubble,
      ...(initialConversationId ? { initialConversationId } : {}),
      mockAndroidBubble,
    };
  } catch {
    return { isBubble: false, mockAndroidBubble: 'none' };
  }
}

export function buildInitialMockBubbleStatus(mode: MockAndroidBubbleMode): NativeChatBubbleStatus {
  if (mode === 'ready') {
    return {
      bubblesSupported: true,
      notificationsEnabled: true,
      bubblesAllowed: true,
      bubblePreference: 'all',
      globalBubblesEnabled: true,
      permissionGranted: true,
      serviceRunning: true,
    };
  }
  if (mode === 'selected') {
    return {
      bubblesSupported: true,
      notificationsEnabled: true,
      bubblesAllowed: true,
      bubblePreference: 'selected',
      globalBubblesEnabled: true,
      permissionGranted: true,
      serviceRunning: true,
    };
  }
  if (mode === 'setup') {
    return {
      bubblesSupported: true,
      notificationsEnabled: false,
      bubblesAllowed: false,
      bubblePreference: 'none',
      globalBubblesEnabled: true,
      permissionGranted: false,
      serviceRunning: false,
    };
  }
  return { ...DEFAULT_BUBBLE_STATUS };
}

export function readPreviewInitialGlobalProps(): {
  props: HostGlobalProps;
  initialBubbleStatus: NativeChatBubbleStatus;
  mockAndroidBubble: MockAndroidBubbleMode;
} {
  const sso = consumeSsoQueryParams();
  const queryBubble = readPreviewBubbleQueryParams();
  const initialBubbleStatus = buildInitialMockBubbleStatus(queryBubble.mockAndroidBubble);
  const token = sso.token ?? fallbackStorageGet('token');
  const userId = sso.userId ?? fallbackStorageGet('userId');
  const chatBubblePrefs = fallbackStorageGet('chatBubblePrefs');
  const systemTheme = detectSystemTheme();
  const themePreference = normalizeThemePreference(fallbackStorageGet('theme'));
  const themePreset = normalizeThemePreset(fallbackStorageGet('themePreset'));
  const theme = resolveTheme(themePreference, systemTheme);
  const locale = normalizeLocale(fallbackStorageGet('locale'));
  const host = window.location.hostname;
  const isLocalDev = host === 'localhost' || host === '127.0.0.1';
  const bubblesEnabled =
    initialBubbleStatus.bubblesSupported &&
    initialBubbleStatus.notificationsEnabled &&
    initialBubbleStatus.bubblesAllowed &&
    initialBubbleStatus.permissionGranted;

  const savedSnowfallRaw = fallbackStorageGet('snowfallEnabled');
  const snowfallEnabled =
    savedSnowfallRaw !== undefined ? parseSnowfallEnabled(savedSnowfallRaw) : true;
  const keyboardHeightDp =
    normalizeMeasuredKeyboardDp(window.__CNC_KEYBOARD_HEIGHT_DP__) ||
    readStoredKeyboardHeightDp();

  const effectiveApiBaseUrl = isLocalDev ? '' : 'https://api.codeandcafe.com';
  const initialPostListCache = readPreloadedPostListCache(effectiveApiBaseUrl, token);

  return {
    props: {
      ...(isLocalDev ? {} : { apiBaseUrl: 'https://api.codeandcafe.com' }),
      ...(token ? { token } : {}),
      ...(userId ? { userId } : {}),
      ...(chatBubblePrefs ? { chatBubblePrefs } : {}),
      ...(initialPostListCache ? { initialPostListCache } : {}),
      theme,
      themePreference,
      themePreset,
      systemTheme,
      locale,
      platform: 'web-preview',
      ssoSupported: true,
      safeAreaTop: 0,
      safeAreaBottom: 0,
      isBubble: queryBubble.isBubble,
      ...(queryBubble.initialConversationId
        ? { initialConversationId: queryBubble.initialConversationId }
        : {}),
      bubblesSupported: initialBubbleStatus.bubblesSupported,
      notificationsEnabled: initialBubbleStatus.notificationsEnabled,
      bubblesAllowed: initialBubbleStatus.bubblesAllowed,
      bubblePreference: initialBubbleStatus.bubblePreference,
      globalBubblesEnabled: initialBubbleStatus.globalBubblesEnabled,
      permissionGranted: initialBubbleStatus.permissionGranted,
      bubblesEnabled,
      systemBubbleEnabled: true,
      serviceRunning: initialBubbleStatus.serviceRunning,
      ...detectA11yFlags(),
      snowfallEnabled,
      keyboardHeightDp,
      keyboardVisible: false,
    },
    initialBubbleStatus,
    mockAndroidBubble: queryBubble.mockAndroidBubble,
  };
}

export function extractPreviewErrorMessage(evt: Event): string {
  const detail = (evt as CustomEvent<{ message?: string; error?: unknown }>).detail;
  if (typeof detail?.message === 'string' && detail.message.trim()) {
    return detail.message.trim();
  }
  if (detail?.error instanceof Error && detail.error.message) {
    return detail.error.message;
  }
  if (typeof detail?.error === 'string' && detail.error.trim()) {
    return detail.error.trim();
  }
  return 'Failed to load /main.web.bundle. Run `npm run build` first.';
}

export function dismissPreviewBootCurtain(): void {
  try {
    const curtainEl = document.getElementById('cnc-preview-boot-curtain');
    if (curtainEl) {
      curtainEl.remove();
    }
  } catch {
    // Ignore DOM cleanup errors.
  }
}

export function resolvePreviewResource(src: string): string {
  const trimmed = typeof src === 'string' ? src.trim() : '';
  if (!trimmed) return trimmed;
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:')
  ) {
    return trimmed;
  }
  if (trimmed.startsWith('./')) {
    return `/${trimmed.slice(2)}`;
  }
  return trimmed;
}
