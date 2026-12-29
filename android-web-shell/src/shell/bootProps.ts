import { readEffectiveKeyboardMetrics } from './keyboardMetrics';
import {
  DEFAULT_API_BASE_URL,
  DEFAULT_BUBBLE_STATUS,
  MOBILE_PREFIX,
  type AndroidGlobalProps,
  type BubblePreferenceMode,
  type ExtendedAndroidBridge,
  type NativeChatBubbleStatus,
  type ThemeMode,
} from './shellTypes';
import { fallbackStorageGet, readPreloadedPostListCache } from './storageAndCache';
import {
  detectA11yFlags,
  detectSystemTheme,
  normalizeLocale,
  normalizeThemePreference,
  normalizeThemePreset,
  parseSnowfallEnabled,
  resolveTheme,
} from './themeSurface';

export function getAndroidBridge(): ExtendedAndroidBridge | undefined {
  return window.AndroidBridge as ExtendedAndroidBridge | undefined;
}

export function normalizeBubblePreference(raw: unknown): BubblePreferenceMode {
  if (raw === 'all' || raw === 'selected' || raw === 'none') {
    return raw;
  }
  return 'none';
}

export function parseBubbleStatus(raw: unknown): NativeChatBubbleStatus {
  try {
    const obj =
      typeof raw === 'string' && raw.trim().length > 0
        ? (JSON.parse(raw) as Record<string, unknown>)
        : raw && typeof raw === 'object'
          ? (raw as Record<string, unknown>)
          : null;
    if (!obj) {
      return { ...DEFAULT_BUBBLE_STATUS };
    }
    const bubblesSupported = Boolean(obj.bubblesSupported ?? obj.supported);
    const notificationsEnabled = Boolean(obj.notificationsEnabled);
    const bubblesAllowed = Boolean(obj.bubblesAllowed);
    const bubblePreference = normalizeBubblePreference(obj.bubblePreference);
    const globalBubblesEnabled =
      typeof obj.globalBubblesEnabled === 'boolean'
        ? obj.globalBubblesEnabled
        : bubblesSupported;
    const permissionGranted =
      typeof obj.permissionGranted === 'boolean' ? obj.permissionGranted : notificationsEnabled;
    const serviceRunning = Boolean(obj.serviceRunning);
    return {
      bubblesSupported,
      notificationsEnabled,
      bubblesAllowed,
      bubblePreference,
      globalBubblesEnabled,
      permissionGranted,
      serviceRunning,
    };
  } catch {
    return { ...DEFAULT_BUBBLE_STATUS };
  }
}

export function readBubbleQueryParams(): { isBubble?: boolean; initialConversationId?: string } {
  try {
    const params = new URLSearchParams(window.location.search);
    const bubbleRaw = params.get('bubble')?.trim().toLowerCase();
    const isBubble = bubbleRaw === '1' || bubbleRaw === 'true';
    const conversationId = params.get('conversationId')?.trim() || undefined;
    return {
      ...(bubbleRaw !== undefined ? { isBubble } : {}),
      ...(conversationId ? { initialConversationId: conversationId } : {}),
    };
  } catch {
    return {};
  }
}

export function readLiveNativeSafeAreaInsets(): {
  safeAreaTop: number;
  safeAreaBottom: number;
} | null {
  const bridge = getAndroidBridge();
  if (!bridge || typeof bridge.getSafeAreaInsetsJson !== 'function') {
    return null;
  }
  try {
    const raw = bridge.getSafeAreaInsetsJson();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { safeAreaTop?: unknown; safeAreaBottom?: unknown };
    const safeAreaTop =
      typeof parsed.safeAreaTop === 'number' &&
      Number.isFinite(parsed.safeAreaTop) &&
      parsed.safeAreaTop >= 0
        ? parsed.safeAreaTop
        : 0;
    const safeAreaBottom =
      typeof parsed.safeAreaBottom === 'number' &&
      Number.isFinite(parsed.safeAreaBottom) &&
      parsed.safeAreaBottom >= 0
        ? parsed.safeAreaBottom
        : 0;
    return { safeAreaTop, safeAreaBottom };
  } catch {
    return null;
  }
}

export function dismissBootSplashElement(immediate = false): void {
  try {
    const bootEl = document.getElementById('cnc-boot-splash');
    if (!bootEl) return;
    const prefersReduced =
      immediate ||
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (prefersReduced) {
      bootEl.remove();
      return;
    }
    if (!bootEl.classList.contains('shell-overlay--hidden')) {
      bootEl.classList.add('shell-overlay--hidden');
      window.setTimeout(() => {
        try {
          bootEl.remove();
        } catch {
          // Ignore removal errors.
        }
      }, 210);
    }
  } catch {
    // Ignore DOM cleanup errors.
  }
}

export function parseCssPxValue(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number.parseFloat(trimmed);
  return Number.isFinite(parsed) ? Math.round(parsed) : null;
}

export function resolveMobileResource(src: string, apiBaseUrl: string): string {
  if (typeof src !== 'string') return '';
  const trimmed = src.trim();
  if (!trimmed) return trimmed;

  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:')
  ) {
    return trimmed;
  }

  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return '';
  }

  if (trimmed.startsWith(MOBILE_PREFIX)) {
    return trimmed;
  }

  if (trimmed.startsWith('/images/')) {
    return `${apiBaseUrl}${trimmed}`;
  }

  if (trimmed.startsWith('/')) {
    return `${MOBILE_PREFIX}${trimmed.slice(1)}`;
  }

  if (trimmed.startsWith('./')) {
    return `${MOBILE_PREFIX}${trimmed.slice(2)}`;
  }

  return `${MOBILE_PREFIX}${trimmed}`;
}

export function extractLynxError(evt: Event): string {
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
  return 'Unable to initialize Code & Cafe mobile runtime.';
}

export function readInitialGlobalProps(): AndroidGlobalProps {
  let raw: Record<string, unknown> = {};
  const bridge = getAndroidBridge();
  const cachedBootProps = window.__cncBootProps;
  const cachedSplashVisible = window.__cncBootNativeSplashVisible;
  let usedCachedBootProps = false;

  if (cachedBootProps && typeof cachedBootProps === 'object') {
    raw = cachedBootProps;
    window.__cncBootProps = null;
    window.__cncBootNativeSplashVisible = null;
    usedCachedBootProps = true;
  } else if (bridge && typeof bridge.getInitialPropsJson === 'function') {
    try {
      const json = bridge.getInitialPropsJson();
      if (json) {
        const parsed: unknown = JSON.parse(json);
        if (parsed && typeof parsed === 'object') {
          raw = parsed as Record<string, unknown>;
        }
      }
    } catch {
      // Fall back to safe defaults if native JSON parsing fails.
    }
  } else {
    raw = {
      token: fallbackStorageGet('token'),
      userId: fallbackStorageGet('userId'),
      chatBubblePrefs: fallbackStorageGet('chatBubblePrefs'),
      themePreference: fallbackStorageGet('theme'),
      themePreset: fallbackStorageGet('themePreset'),
      locale: fallbackStorageGet('locale'),
    };
  }

  const queryBubble = readBubbleQueryParams();
  const apiBaseUrl =
    typeof raw.apiBaseUrl === 'string' && raw.apiBaseUrl.trim().length > 0
      ? raw.apiBaseUrl.trim().replace(/\/+$/, '')
      : DEFAULT_API_BASE_URL;
  const token = typeof raw.token === 'string' && raw.token.trim().length > 0 ? raw.token : undefined;
  const userId =
    typeof raw.userId === 'string' && raw.userId.trim().length > 0 ? raw.userId : undefined;
  const chatBubblePrefs =
    typeof raw.chatBubblePrefs === 'string' && raw.chatBubblePrefs.trim().length > 0
      ? raw.chatBubblePrefs
      : fallbackStorageGet('chatBubblePrefs');

  const systemTheme: ThemeMode =
    raw.systemTheme === 'light' || raw.systemTheme === 'dark'
      ? raw.systemTheme
      : detectSystemTheme();
  const themePreference = normalizeThemePreference(raw.themePreference ?? raw.theme);
  const themePreset = normalizeThemePreset(raw.themePreset);
  const theme = resolveTheme(themePreference, systemTheme);
  const locale = normalizeLocale(raw.locale);
  const ssoSupported = typeof raw.ssoSupported === 'boolean' ? raw.ssoSupported : true;
  const pendingSafeArea = window.__cncPendingSafeArea ?? null;
  if (pendingSafeArea) {
    window.__cncPendingSafeArea = null;
  }
  const hasRawSafeArea =
    typeof raw.safeAreaTop === 'number' &&
    Number.isFinite(raw.safeAreaTop) &&
    raw.safeAreaTop >= 0 &&
    typeof raw.safeAreaBottom === 'number' &&
    Number.isFinite(raw.safeAreaBottom) &&
    raw.safeAreaBottom >= 0;
  // Avoid redundant sync AndroidBridge.getSafeAreaInsetsJson() when getInitialPropsJson() already
  // supplied safeAreaTop/safeAreaBottom (live updates arrive via window.__cncSafeAreaInsets).
  const liveNativeSafeArea =
    pendingSafeArea !== null || hasRawSafeArea ? null : readLiveNativeSafeAreaInsets();
  const rawSafeTop =
    typeof raw.safeAreaTop === 'number' && Number.isFinite(raw.safeAreaTop) && raw.safeAreaTop >= 0
      ? raw.safeAreaTop
      : 0;
  const rawSafeBottom =
    typeof raw.safeAreaBottom === 'number' &&
    Number.isFinite(raw.safeAreaBottom) &&
    raw.safeAreaBottom >= 0
      ? raw.safeAreaBottom
      : 0;
  const safeAreaTop =
    pendingSafeArea !== null
      ? pendingSafeArea.safeAreaTop
      : liveNativeSafeArea !== null && (liveNativeSafeArea.safeAreaTop > 0 || rawSafeTop === 0)
        ? liveNativeSafeArea.safeAreaTop
        : rawSafeTop;
  const safeAreaBottom =
    pendingSafeArea !== null
      ? pendingSafeArea.safeAreaBottom
      : liveNativeSafeArea !== null &&
          (liveNativeSafeArea.safeAreaBottom > 0 || rawSafeBottom === 0)
        ? liveNativeSafeArea.safeAreaBottom
        : rawSafeBottom;
  const nativeSplash =
    usedCachedBootProps && typeof cachedSplashVisible === 'boolean'
      ? cachedSplashVisible
      : raw.nativeSplash === true &&
        (!bridge ||
          typeof bridge.isNativeSplashVisible !== 'function' ||
          bridge.isNativeSplashVisible() === true);
  const initialPostListCache = readPreloadedPostListCache(apiBaseUrl, token);
  const isBubble =
    typeof raw.isBubble === 'boolean' ? raw.isBubble : Boolean(queryBubble.isBubble);
  const initialConversationId =
    typeof raw.initialConversationId === 'string' && raw.initialConversationId.trim().length > 0
      ? raw.initialConversationId.trim()
      : queryBubble.initialConversationId;

  const hasRawBubbleStatus =
    typeof raw.bubblesSupported === 'boolean' &&
    typeof raw.notificationsEnabled === 'boolean' &&
    typeof raw.bubblePreference === 'string' &&
    typeof raw.globalBubblesEnabled === 'boolean' &&
    typeof raw.bubblesAllowed === 'boolean' &&
    typeof raw.permissionGranted === 'boolean' &&
    typeof raw.serviceRunning === 'boolean';

  let liveStatus: NativeChatBubbleStatus | null = null;
  if (!hasRawBubbleStatus && bridge && typeof bridge.getBubbleStatus === 'function') {
    try {
      liveStatus = parseBubbleStatus(bridge.getBubbleStatus());
    } catch {
      liveStatus = null;
    }
  }

  const bubblesSupported =
    typeof raw.bubblesSupported === 'boolean'
      ? raw.bubblesSupported
      : (liveStatus?.bubblesSupported ?? false);
  const notificationsEnabled =
    typeof raw.notificationsEnabled === 'boolean'
      ? raw.notificationsEnabled
      : (liveStatus?.notificationsEnabled ?? false);
  const bubblePreference =
    typeof raw.bubblePreference === 'string'
      ? normalizeBubblePreference(raw.bubblePreference)
      : (liveStatus?.bubblePreference ?? 'none');
  const globalBubblesEnabled =
    typeof raw.globalBubblesEnabled === 'boolean'
      ? raw.globalBubblesEnabled
      : (liveStatus?.globalBubblesEnabled ?? bubblesSupported);
  const bubblesAllowed =
    typeof raw.bubblesAllowed === 'boolean'
      ? raw.bubblesAllowed
      : (liveStatus?.bubblesAllowed ??
        (typeof raw.bubblesEnabled === 'boolean' ? raw.bubblesEnabled : false));
  const permissionGranted =
    typeof raw.permissionGranted === 'boolean'
      ? raw.permissionGranted
      : (liveStatus?.permissionGranted ?? notificationsEnabled);
  const bubblesEnabled =
    typeof raw.bubblesEnabled === 'boolean'
      ? raw.bubblesEnabled
      : bubblesSupported && notificationsEnabled && bubblesAllowed && permissionGranted;
  const systemBubbleEnabled =
    typeof raw.systemBubbleEnabled === 'boolean' ? raw.systemBubbleEnabled : true;
  const serviceRunning =
    typeof raw.serviceRunning === 'boolean'
      ? raw.serviceRunning
      : (liveStatus?.serviceRunning ?? false);

  let activeBubbleIds: string[] = [];
  if (Array.isArray(raw.activeBubbleIds)) {
    activeBubbleIds = raw.activeBubbleIds.filter(
      (id): id is string => typeof id === 'string' && id.trim().length > 0,
    );
  } else if (bridge && typeof bridge.getActiveBubbleIds === 'function') {
    try {
      const parsedIds = JSON.parse(bridge.getActiveBubbleIds());
      if (Array.isArray(parsedIds)) {
        activeBubbleIds = parsedIds.filter(
          (id): id is string => typeof id === 'string' && id.trim().length > 0,
        );
      }
    } catch {
      activeBubbleIds = [];
    }
  }

  const savedSnowfallRaw = fallbackStorageGet('snowfallEnabled');
  const snowfallEnabled =
    savedSnowfallRaw !== undefined
      ? parseSnowfallEnabled(savedSnowfallRaw)
      : parseSnowfallEnabled(raw.snowfallEnabled);
  const keyboardMetrics = readEffectiveKeyboardMetrics(bridge, raw, true);

  return {
    apiBaseUrl,
    ...(token ? { token } : {}),
    ...(userId ? { userId } : {}),
    ...(chatBubblePrefs ? { chatBubblePrefs } : {}),
    theme,
    themePreference,
    themePreset,
    systemTheme,
    locale,
    platform: 'android',
    ssoSupported,
    safeAreaTop,
    safeAreaBottom,
    ...(nativeSplash ? { nativeSplash } : {}),
    ...(initialPostListCache ? { initialPostListCache } : {}),
    isBubble,
    ...(initialConversationId ? { initialConversationId } : {}),
    bubblesSupported,
    notificationsEnabled,
    bubblesAllowed,
    bubblePreference,
    globalBubblesEnabled,
    permissionGranted,
    bubblesEnabled,
    systemBubbleEnabled,
    serviceRunning,
    activeBubbleIds: JSON.stringify(activeBubbleIds),
    ...detectA11yFlags(),
    snowfallEnabled,
    keyboardHeightDp: keyboardMetrics.heightDp,
    keyboardVisible: keyboardMetrics.visible,
  };
}
