import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { LynxViewElement } from '@lynx-js/web-core/client';
import {
  deliverCallPermissionsResult,
  isTerminalCallStatus,
  parseCallDeepLinkPayload,
  parseCallJoinSessionPayload,
  type CallActionRequestedPayload,
  type CallDeepLinkPayload,
  type CallJoinSessionPayload,
  type CallSessionStatePayload,
  type ChatCallDto,
} from '../../android-web-shell/src/call/callBridgeTypes';
import { LiveKitCallOverlay } from '../../android-web-shell/src/call/LiveKitCallOverlay';
import {
  startIncomingRingtone,
  stopCallTone,
} from '../../android-web-shell/src/call/callRingtone';
import {
  downloadFileInBrowser,
  parseFileDownloadRequest,
  parseFilePickAndUploadRequest,
  pickAndUploadFileInBrowser,
} from '../../android-web-shell/src/file/fileBridgeHelper';
import {
  parseMediaViewerRequest,
  type MediaViewerItem,
  type MediaViewerState,
} from '../../android-web-shell/src/media/mediaBridgeTypes';
import { MediaViewerOverlay } from '../../android-web-shell/src/media/MediaViewerOverlay';
import { WinterSnowfallOverlay } from '../../android-web-shell/src/winter/WinterSnowfallOverlay';
import { isWinterSnowSeason } from '../../android-web-shell/src/winter/winterSeason';
import {
  DEFAULT_CHAT_INPUT_SELECTOR,
  createInputCaretController,
  type InputCaretController,
} from '../../android-web-shell/src/input/inputCaretBridge';

type ViewportMode = 'mobile' | 'fullscreen';
type BundleStatus = 'loading' | 'ready' | 'error';
type ThemeMode = 'dark' | 'light';
type ThemePreference = 'system' | 'dark' | 'light';
type ThemePresetId =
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
type LocaleCode = 'en' | 'vi' | 'ja';

type BubblePreferenceMode = 'all' | 'selected' | 'none';
type MockAndroidBubbleMode = 'none' | 'setup' | 'ready' | 'selected';

type InitialPostListCachePayload = {
  persistKey: string;
  savedAt: number;
  data: {
    posts: unknown[];
    totalPosts: number;
    totalPage: number;
    currentPage: number;
  };
};

type HostGlobalProps = {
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
  initialPostListCache?: string;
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

type NativeChatBubbleStatus = {
  bubblesSupported: boolean;
  notificationsEnabled: boolean;
  bubblesAllowed: boolean;
  bubblePreference: BubblePreferenceMode;
  globalBubblesEnabled: boolean;
  permissionGranted: boolean;
  serviceRunning: boolean;
};

type A11yFlags = {
  reduceTransparency: boolean;
  reduceMotion: boolean;
  moreContrast: boolean;
};

const BUNDLE_PATH = '/main.web.bundle';
const STORAGE_PREFIX = 'codeandcafe_mobile_';
const POST_CACHE_PREFIX = 'cnc_post_cache_v1_';
const POST_CACHE_MAX_KEYS = 24;
const POST_CACHE_MAX_CHARS = 120_000;
const POST_LIST_STALE_MS = 15 * 60_000;
const POST_LIST_PAGE_SIZE = 6;
const KEYBOARD_HEIGHT_STORAGE_KEY = 'cnc_mobile_keyboard_height_dp';
const SNOWFALL_EVENT_NAME = 'cnc-snowfall-changed';
const KEYBOARD_METRICS_EVENT_NAME = 'cnc-keyboard-metrics';
const MIN_MEASURED_KEYBOARD_DP = 120;
const MAX_MEASURED_KEYBOARD_DP = 520;
const VIEWPORT_WIDTH_RESET_THRESHOLD_PX = 40;
const ALLOWED_STORAGE_KEYS = new Set([
  'token',
  'userId',
  'theme',
  'themePreset',
  'locale',
  'chatBubblePrefs',
  'snowfallEnabled',
]);
const DEFAULT_BUBBLE_STATUS: NativeChatBubbleStatus = {
  bubblesSupported: false,
  notificationsEnabled: false,
  bubblesAllowed: false,
  bubblePreference: 'none',
  globalBubblesEnabled: false,
  permissionGranted: false,
  serviceRunning: false,
};

const PRESET_CANVAS: Record<ThemePresetId, { light: string; dark: string }> = {
  'apple-glass': { light: '#f2f2f7', dark: '#07080c' },
  'espresso-roast': { light: '#f6f1ea', dark: '#110d0b' },
  'cyber-indigo': { light: '#f4f5fb', dark: '#090d1f' },
  'matcha-zen': { light: '#f2f5f0', dark: '#0b120e' },
  'nordic-aurora': { light: '#eef3f8', dark: '#0c131d' },
  'rose-noir': { light: '#faf2f4', dark: '#141019' },
  catppuccin: { light: '#eff1f5', dark: '#181825' },
  'tokyo-night': { light: '#eceef5', dark: '#1a1b26' },
  dracula: { light: '#f5f0dc', dark: '#21222c' },
  gruvbox: { light: '#f5edcc', dark: '#1d2021' },
  solarized: { light: '#fdf6e3', dark: '#002b36' },
  kanagawa: { light: '#f2ecbc', dark: '#1f1f28' },
  'monokai-pro': { light: '#f5efec', dark: '#2d2a2e' },
  'geist-mono': { light: '#fafafa', dark: '#000000' },
};

function normalizeThemePreset(raw?: string): ThemePresetId {
  if (raw && raw in PRESET_CANVAS) {
    return raw as ThemePresetId;
  }
  return 'apple-glass';
}

declare global {
  interface Window {
    __cncAndroidBack?: () => void;
    __cncSsoSession?: (token: string, userId: string) => void;
    __cncSystemThemeChanged?: (theme: ThemeMode) => void;
    __cncSafeAreaInsets?: (top: number, bottom: number) => void;
    __cncImeInsets?: (imeBottomDp: number, imeVisible: boolean) => void;
    __cncOpenConversation?: (conversationId: string) => void;
    __cncCloseChatThread?: (conversationId?: string) => void;
    __cncBubbleStatusChanged?: (statusJson: string) => void;
    __cncActiveBubblesChanged?: (idsJson: string) => void;
    __cncCallPermissionsResult?: (statusJson: string) => void;
    __cncCallAction?: (payloadJson: string) => void;
    __cncAppResumed?: () => void;
    __cncAppForegroundChanged?: (isForeground: boolean) => void;
    __CNC_KEYBOARD_HEIGHT_DP__?: number;
  }
}

function detectSystemTheme(): ThemeMode {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
  } catch {
    // Fall back to dark when matchMedia is unavailable.
  }
  return 'dark';
}

function detectA11yFlags(): A11yFlags {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return {
        reduceTransparency: window.matchMedia('(prefers-reduced-transparency: reduce)').matches,
        reduceMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        moreContrast: window.matchMedia('(prefers-contrast: more)').matches,
      };
    }
  } catch {
    // Fall back to false when matchMedia is unavailable.
  }
  return {
    reduceTransparency: false,
    reduceMotion: false,
    moreContrast: false,
  };
}

function safeGetStorage(key: string): string | undefined {
  if (!ALLOWED_STORAGE_KEYS.has(key)) return undefined;
  try {
    const val = window.localStorage.getItem(`${STORAGE_PREFIX}${key}`);
    return val !== null && val !== '' ? val : undefined;
  } catch {
    return undefined;
  }
}

function safeSetStorage(key: string, value: string): void {
  if (!ALLOWED_STORAGE_KEYS.has(key)) return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${key}`, value);
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

function safeRemoveStorage(key: string): void {
  if (!ALLOWED_STORAGE_KEYS.has(key)) return;
  try {
    window.localStorage.removeItem(`${STORAGE_PREFIX}${key}`);
  } catch {
    // Ignore storage errors.
  }
}

function sanitizeCacheKey(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 128 || !/^[a-zA-Z0-9_.:-]+$/.test(trimmed)) {
    return '';
  }
  return trimmed;
}

function postCacheGet(rawKey: unknown): string | null {
  const key = sanitizeCacheKey(rawKey);
  if (!key) return null;
  try {
    const val = window.localStorage.getItem(`${POST_CACHE_PREFIX}${key}`);
    return typeof val === 'string' && val.length > 0 ? val : null;
  } catch {
    return null;
  }
}

function postCacheSet(rawKey: unknown, rawValue: unknown): boolean {
  const key = sanitizeCacheKey(rawKey);
  const value = typeof rawValue === 'string' ? rawValue : '';
  if (!key || !value || value.length > POST_CACHE_MAX_CHARS) {
    return false;
  }
  try {
    const fullKey = `${POST_CACHE_PREFIX}${key}`;
    const existingKeys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(POST_CACHE_PREFIX) && k !== fullKey) {
        existingKeys.push(k);
      }
    }
    while (existingKeys.length >= POST_CACHE_MAX_KEYS) {
      const oldest = existingKeys.shift();
      if (oldest) {
        window.localStorage.removeItem(oldest);
      }
    }
    window.localStorage.setItem(fullKey, value);
    return true;
  } catch {
    return false;
  }
}

function postCacheRemove(rawKey: unknown): boolean {
  const key = sanitizeCacheKey(rawKey);
  if (!key) return false;
  try {
    window.localStorage.removeItem(`${POST_CACHE_PREFIX}${key}`);
    return true;
  } catch {
    return false;
  }
}

function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function readPreloadedPostListCache(
  apiBaseUrl?: string,
  token?: string,
): string | undefined {
  const normalizedBase = (apiBaseUrl || '').trim().replace(/\/+$/, '').toLowerCase();
  const baseScope = normalizedBase ? fnv1aHash(normalizedBase) : 'rel';
  const trimmedToken = typeof token === 'string' ? token.trim() : '';
  const authScope = trimmedToken ? `u_${fnv1aHash(trimmedToken)}` : 'anon';
  const persistKey = `list_${baseScope}_${authScope}_1_${POST_LIST_PAGE_SIZE}`;
  const raw = postCacheGet(persistKey);
  if (!raw) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(raw) as {
      v?: unknown;
      savedAt?: unknown;
      data?: {
        posts?: unknown;
        totalPosts?: unknown;
        totalPage?: unknown;
        currentPage?: unknown;
      };
    };
    if (
      !parsed ||
      parsed.v !== 1 ||
      typeof parsed.savedAt !== 'number' ||
      !Number.isFinite(parsed.savedAt) ||
      !parsed.data ||
      !Array.isArray(parsed.data.posts)
    ) {
      return undefined;
    }
    const age = Date.now() - parsed.savedAt;
    if (age < 0 || age > POST_LIST_STALE_MS) {
      return undefined;
    }
    const payload: InitialPostListCachePayload = {
      persistKey,
      savedAt: parsed.savedAt,
      data: {
        posts: parsed.data.posts,
        totalPosts:
          typeof parsed.data.totalPosts === 'number' && Number.isFinite(parsed.data.totalPosts)
            ? parsed.data.totalPosts
            : parsed.data.posts.length,
        totalPage:
          typeof parsed.data.totalPage === 'number' && Number.isFinite(parsed.data.totalPage)
            ? parsed.data.totalPage
            : 1,
        currentPage:
          typeof parsed.data.currentPage === 'number' && Number.isFinite(parsed.data.currentPage)
            ? parsed.data.currentPage
            : 1,
      },
    };
    return JSON.stringify(payload);
  } catch {
    return undefined;
  }
}

function postCacheClear(rawPrefix?: unknown): boolean {
  const subPrefix = sanitizeCacheKey(rawPrefix);
  const targetPrefix = `${POST_CACHE_PREFIX}${subPrefix}`;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(targetPrefix)) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) {
      window.localStorage.removeItem(k);
    }
    return true;
  } catch {
    return false;
  }
}

function parseSnowfallEnabled(raw: unknown): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (normalized === 'false' || normalized === '0' || normalized === 'off') {
      return false;
    }
    if (normalized === 'true' || normalized === '1' || normalized === 'on') {
      return true;
    }
  }
  return true;
}

function applySnowfallDomState(enabled: boolean): void {
  try {
    document.documentElement.dataset.snowfall =
      enabled && isWinterSnowSeason() ? 'on' : 'off';
  } catch {
    // Ignore DOM attribute errors.
  }
}

function normalizeMeasuredKeyboardDp(raw: unknown): number {
  let num = 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    num = Math.round(raw);
  } else if (typeof raw === 'string') {
    const parsed = Number.parseFloat(raw.trim().replace(/px$/i, ''));
    if (Number.isFinite(parsed)) {
      num = Math.round(parsed);
    }
  }
  if (num < MIN_MEASURED_KEYBOARD_DP) return 0;
  return Math.min(MAX_MEASURED_KEYBOARD_DP, num);
}

function readStoredKeyboardHeightDp(): number {
  try {
    return normalizeMeasuredKeyboardDp(window.localStorage.getItem(KEYBOARD_HEIGHT_STORAGE_KEY));
  } catch {
    return 0;
  }
}

function persistStoredKeyboardHeightDp(heightDp: number): number {
  const normalized = normalizeMeasuredKeyboardDp(heightDp);
  if (normalized > 0) {
    try {
      window.localStorage.setItem(KEYBOARD_HEIGHT_STORAGE_KEY, String(normalized));
    } catch {
      // Ignore storage errors.
    }
  }
  return normalized;
}

function syncKeyboardCssAndGlobal(heightDp: number): void {
  const normalized = normalizeMeasuredKeyboardDp(heightDp);
  try {
    window.__CNC_KEYBOARD_HEIGHT_DP__ = normalized;
    if (normalized > 0) {
      document.documentElement.style.setProperty('--cnc-keyboard-height', `${normalized}px`);
    } else {
      document.documentElement.style.removeProperty('--cnc-keyboard-height');
    }
  } catch {
    // Ignore DOM errors.
  }
}

function isEditableDomNode(node: unknown): boolean {
  if (!node || typeof node !== 'object') return false;
  const el = node as {
    tagName?: unknown;
    isContentEditable?: unknown;
    getAttribute?: (name: string) => string | null;
    shadowRoot?: { activeElement?: unknown } | null;
  };
  if (el.shadowRoot?.activeElement && isEditableDomNode(el.shadowRoot.activeElement)) {
    return true;
  }
  try {
    const inputMode = el.getAttribute?.('inputmode');
    if (typeof inputMode === 'string' && inputMode.trim().toLowerCase() === 'none') {
      return false;
    }
  } catch {
    // Ignore attribute errors.
  }
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'X-INPUT' || tag === 'X-TEXTAREA') {
    return true;
  }
  if (el.isContentEditable === true) {
    return true;
  }
  try {
    const ce = el.getAttribute?.('contenteditable');
    if (ce !== null && ce !== undefined && ce !== 'false') {
      return true;
    }
  } catch {
    // Ignore attribute errors.
  }
  return false;
}

function isEditableElementFocused(lynxView: LynxViewElement | null): boolean {
  try {
    if (isEditableDomNode(lynxView?.shadowRoot?.activeElement)) {
      return true;
    }
    if (isEditableDomNode(document.activeElement)) {
      return true;
    }
  } catch {
    // Ignore focus lookup errors.
  }
  return false;
}

function blurFocusedElements(lynxView: LynxViewElement | null): void {
  try {
    const srActive = lynxView?.shadowRoot?.activeElement as { blur?: () => void } | null | undefined;
    if (srActive && typeof srActive.blur === 'function') {
      srActive.blur();
    }
  } catch {
    // Ignore shadowRoot blur errors.
  }
  try {
    const active = document.activeElement as { blur?: () => void } | null;
    if (active && typeof active.blur === 'function') {
      active.blur();
    }
  } catch {
    // Ignore document blur errors.
  }
}

function normalizeThemeMode(raw?: string): ThemeMode {
  return raw === 'light' ? 'light' : 'dark';
}

function normalizeThemePreference(raw?: string): ThemePreference {
  if (raw === 'light' || raw === 'dark' || raw === 'system') {
    return raw;
  }
  return 'system';
}

function resolveTheme(preference: ThemePreference, systemTheme: ThemeMode): ThemeMode {
  return preference === 'system' ? systemTheme : preference;
}

function normalizeLocale(raw?: string): LocaleCode {
  if (raw === 'en' || raw === 'ja') return raw;
  return 'vi';
}

function isSafeHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function consumeSsoQueryParams(): { token?: string; userId?: string } {
  try {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('token')?.trim();
    const userId = params.get('userId')?.trim();
    if (token) {
      safeSetStorage('token', token);
      if (userId) {
        safeSetStorage('userId', userId);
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

function normalizeBubblePreference(raw: unknown): BubblePreferenceMode {
  if (raw === 'all' || raw === 'selected' || raw === 'none') {
    return raw;
  }
  return 'none';
}

function parseBubbleStatus(raw: unknown): NativeChatBubbleStatus {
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

function readBubbleQueryParams(): {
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

function buildInitialMockBubbleStatus(mode: MockAndroidBubbleMode): NativeChatBubbleStatus {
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

function readInitialGlobalProps(): {
  props: HostGlobalProps;
  initialBubbleStatus: NativeChatBubbleStatus;
  mockAndroidBubble: MockAndroidBubbleMode;
} {
  const sso = consumeSsoQueryParams();
  const queryBubble = readBubbleQueryParams();
  const initialBubbleStatus = buildInitialMockBubbleStatus(queryBubble.mockAndroidBubble);
  const token = sso.token ?? safeGetStorage('token');
  const userId = sso.userId ?? safeGetStorage('userId');
  const chatBubblePrefs = safeGetStorage('chatBubblePrefs');
  const systemTheme = detectSystemTheme();
  const themePreference = normalizeThemePreference(safeGetStorage('theme'));
  const themePreset = normalizeThemePreset(safeGetStorage('themePreset'));
  const theme = resolveTheme(themePreference, systemTheme);
  const locale = normalizeLocale(safeGetStorage('locale'));
  const host = window.location.hostname;
  const isLocalDev = host === 'localhost' || host === '127.0.0.1';
  const bubblesEnabled =
    initialBubbleStatus.bubblesSupported &&
    initialBubbleStatus.notificationsEnabled &&
    initialBubbleStatus.bubblesAllowed &&
    initialBubbleStatus.permissionGranted;

  const savedSnowfallRaw = safeGetStorage('snowfallEnabled');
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

function extractErrorMessage(evt: Event): string {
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

export function App() {
  const [mode, setMode] = useState<ViewportMode>('mobile');
  const [status, setStatus] = useState<BundleStatus>('loading');
  const [statusDetail, setStatusDetail] = useState<string>('Mounting main.web.bundle…');
  const [reloadKey, setReloadKey] = useState<number>(0);
  const [canGoBack, setCanGoBack] = useState<boolean>(false);
  const lynxViewRef = useRef<LynxViewElement | null>(null);
  const inputCaretControllerRef = useRef<InputCaretController | null>(null);

  const bootConfig = useMemo(() => readInitialGlobalProps(), [reloadKey]);
  const initialProps = bootConfig.props;
  const initialPropsJson = useMemo(() => JSON.stringify(initialProps), [initialProps]);
  const [viewportTheme, setViewportTheme] = useState<ThemeMode>(initialProps.theme);
  const [viewportPreset, setViewportPreset] = useState<ThemePresetId>(initialProps.themePreset);
  const [snowfallEnabled, setSnowfallEnabled] = useState<boolean>(initialProps.snowfallEnabled);
  const snowfallEnabledRef = useRef<boolean>(snowfallEnabled);
  snowfallEnabledRef.current = snowfallEnabled;
  const keyboardMetricsRef = useRef<{ heightDp: number; visible: boolean; measured: boolean }>({
    heightDp: initialProps.keyboardHeightDp,
    visible: initialProps.keyboardVisible,
    measured: initialProps.keyboardHeightDp > 0,
  });
  const maxViewportHeightRef = useRef<number>(0);
  const lastViewportWidthRef = useRef<number>(0);
  const viewportThemeRef = useRef<ThemeMode>(viewportTheme);
  viewportThemeRef.current = viewportTheme;
  const viewportPresetRef = useRef<ThemePresetId>(viewportPreset);
  viewportPresetRef.current = viewportPreset;
  const isBubbleRef = useRef<boolean>(initialProps.isBubble);
  isBubbleRef.current = initialProps.isBubble;
  const themePreferenceRef = useRef<ThemePreference>(initialProps.themePreference);
  const systemThemeRef = useRef<ThemeMode>(initialProps.systemTheme);
  const activeLocaleRef = useRef<LocaleCode>(initialProps.locale);
  const mockBubbleStatusRef = useRef<NativeChatBubbleStatus>(bootConfig.initialBubbleStatus);
  const mockSystemEnabledRef = useRef<boolean>(initialProps.systemBubbleEnabled);
  const mockAndroidBubbleEnabledRef = useRef<boolean>(bootConfig.mockAndroidBubble !== 'none');
  const mockActiveBubbleIdsRef = useRef<string[]>([]);
  const imeInsetsRef = useRef<{ imeBottom: number; imeVisible: boolean }>({
    imeBottom: 0,
    imeVisible: false,
  });
  const lastViewportHeightRef = useRef<number>(0);
  const lynxReadyRef = useRef<boolean>(false);
  const callReadyRef = useRef<boolean>(false);
  const lastAppResumedEmitRef = useRef<number>(0);
  const pendingOpenConversationRef = useRef<string | null>(null);
  const pendingCloseChatThreadRef = useRef<boolean>(false);
  const pendingCloseChatThreadConvIdRef = useRef<string | null>(null);
  const pendingBubbleStatusRef = useRef<NativeChatBubbleStatus | null>(null);
  const pendingActiveBubblesRef = useRef<string[] | null>(null);
  const pendingCallActionRef = useRef<CallDeepLinkPayload | null>(null);
  const pendingForegroundStateRef = useRef<boolean | null>(null);
  const lynxCanGoBackRef = useRef<boolean>(false);
  const [callSession, setCallSession] = useState<CallJoinSessionPayload | null>(null);
  const [callMinimized, setCallMinimized] = useState<boolean>(false);
  const callSessionRef = useRef<CallJoinSessionPayload | null>(callSession);
  callSessionRef.current = callSession;
  const callMinimizedRef = useRef<boolean>(callMinimized);
  callMinimizedRef.current = callMinimized;
  const [mediaViewerState, setMediaViewerState] = useState<MediaViewerState | null>(null);
  const mediaViewerStateRef = useRef<MediaViewerState | null>(mediaViewerState);
  mediaViewerStateRef.current = mediaViewerState;

  const syncPreviewCanGoBack = useCallback(() => {
    const overlayBlocksBack =
      (Boolean(callSessionRef.current) && !callMinimizedRef.current) ||
      Boolean(mediaViewerStateRef.current);
    setCanGoBack(lynxCanGoBackRef.current || overlayBlocksBack);
  }, []);

  useEffect(() => {
    syncPreviewCanGoBack();
  }, [callSession, callMinimized, mediaViewerState, syncPreviewCanGoBack]);

  useLayoutEffect(() => {
    themePreferenceRef.current = initialProps.themePreference;
    systemThemeRef.current = initialProps.systemTheme;
    activeLocaleRef.current = initialProps.locale;
    mockBubbleStatusRef.current = { ...bootConfig.initialBubbleStatus };
    mockSystemEnabledRef.current = initialProps.systemBubbleEnabled;
    mockAndroidBubbleEnabledRef.current = bootConfig.mockAndroidBubble !== 'none';
    setViewportTheme(initialProps.theme);
    setViewportPreset(initialProps.themePreset);
    setSnowfallEnabled(initialProps.snowfallEnabled);
    applySnowfallDomState(initialProps.snowfallEnabled);
    if (initialProps.keyboardHeightDp > 0) {
      syncKeyboardCssAndGlobal(initialProps.keyboardHeightDp);
    }
  }, [
    bootConfig.initialBubbleStatus,
    bootConfig.mockAndroidBubble,
    initialProps.systemBubbleEnabled,
    initialProps.theme,
    initialProps.themePreference,
    initialProps.themePreset,
    initialProps.systemTheme,
    initialProps.locale,
    initialProps.snowfallEnabled,
    initialProps.keyboardHeightDp,
  ]);

  const handleNativeModulesCall = useCallback(
    (name: string, data: Record<string, unknown> | undefined, moduleName: string) => {
      if (moduleName !== 'bridge') return undefined;

      switch (name) {
        case 'storage.set': {
          const key = typeof data?.key === 'string' ? data.key : '';
          const value = typeof data?.value === 'string' ? data.value : String(data?.value ?? '');
          if (key) {
            safeSetStorage(key, value);
            if (key === 'theme') {
              const pref = normalizeThemePreference(value);
              themePreferenceRef.current = pref;
              setViewportTheme(resolveTheme(pref, systemThemeRef.current));
            } else if (key === 'themePreset') {
              setViewportPreset(normalizeThemePreset(value));
            } else if (key === 'locale') {
              activeLocaleRef.current = normalizeLocale(value);
            } else if (key === 'snowfallEnabled') {
              const nextEnabled = parseSnowfallEnabled(value);
              snowfallEnabledRef.current = nextEnabled;
              setSnowfallEnabled(nextEnabled);
              applySnowfallDomState(nextEnabled);
              if (lynxViewRef.current) {
                lynxViewRef.current.globalProps = {
                  ...(lynxViewRef.current.globalProps as Record<string, unknown> | undefined),
                  snowfallEnabled: nextEnabled,
                };
              }
              window.dispatchEvent(
                new CustomEvent(SNOWFALL_EVENT_NAME, { detail: { enabled: nextEnabled } }),
              );
            }
          }
          return { ok: true };
        }
        case 'snowfall.set': {
          const nextEnabled = parseSnowfallEnabled(data?.enabled);
          safeSetStorage('snowfallEnabled', nextEnabled ? 'true' : 'false');
          snowfallEnabledRef.current = nextEnabled;
          setSnowfallEnabled(nextEnabled);
          applySnowfallDomState(nextEnabled);
          if (lynxViewRef.current) {
            lynxViewRef.current.globalProps = {
              ...(lynxViewRef.current.globalProps as Record<string, unknown> | undefined),
              snowfallEnabled: nextEnabled,
            };
          }
          window.dispatchEvent(
            new CustomEvent(SNOWFALL_EVENT_NAME, { detail: { enabled: nextEnabled } }),
          );
          return { ok: true, enabled: nextEnabled };
        }
        case 'keyboard.hide': {
          const selector =
            typeof data?.selector === 'string' && data.selector.trim()
              ? data.selector.trim()
              : DEFAULT_CHAT_INPUT_SELECTOR;
          if (data?.keepCaretFocus && inputCaretControllerRef.current) {
            return inputCaretControllerRef.current.setCaretMode({
              selector,
              inputMode: 'none',
              keepFocus: true,
              dismissSoftKeyboard: true,
              value: typeof data?.value === 'string' ? data.value : undefined,
              selectionStart:
                typeof data?.selectionStart === 'number' ? data.selectionStart : undefined,
              selectionEnd:
                typeof data?.selectionEnd === 'number' ? data.selectionEnd : undefined,
            });
          }
          blurFocusedElements(lynxViewRef.current);
          return { ok: true };
        }
        case 'input.setCaretMode': {
          const selector =
            typeof data?.selector === 'string' && data.selector.trim()
              ? data.selector.trim()
              : DEFAULT_CHAT_INPUT_SELECTOR;
          const inputMode = data?.inputMode === 'none' ? 'none' : 'text';
          return (
            inputCaretControllerRef.current?.setCaretMode({
              selector,
              inputMode,
              keepFocus: typeof data?.keepFocus === 'boolean' ? data.keepFocus : true,
              dismissSoftKeyboard: Boolean(data?.dismissSoftKeyboard),
              reopenKeyboard: Boolean(data?.reopenKeyboard),
              preserveExistingSelection: Boolean(data?.preserveExistingSelection),
              value: typeof data?.value === 'string' ? data.value : undefined,
              selectionStart:
                typeof data?.selectionStart === 'number' ? data.selectionStart : undefined,
              selectionEnd:
                typeof data?.selectionEnd === 'number' ? data.selectionEnd : undefined,
            }) ?? { ok: false }
          );
        }
        case 'input.syncCaret': {
          const selector =
            typeof data?.selector === 'string' && data.selector.trim()
              ? data.selector.trim()
              : DEFAULT_CHAT_INPUT_SELECTOR;
          return (
            inputCaretControllerRef.current?.syncCaret({
              selector,
              value: typeof data?.value === 'string' ? data.value : undefined,
              selectionStart:
                typeof data?.selectionStart === 'number' ? data.selectionStart : 0,
              selectionEnd:
                typeof data?.selectionEnd === 'number' ? data.selectionEnd : undefined,
              inputMode:
                data?.inputMode === 'none' || data?.inputMode === 'text'
                  ? data.inputMode
                  : undefined,
              keepFocus: typeof data?.keepFocus === 'boolean' ? data.keepFocus : true,
              scrollToCaret:
                typeof data?.scrollToCaret === 'boolean' ? data.scrollToCaret : true,
            }) ?? { ok: false }
          );
        }
        case 'keyboard.getMetrics': {
          const effectiveHeight =
            normalizeMeasuredKeyboardDp(window.__CNC_KEYBOARD_HEIGHT_DP__) ||
            keyboardMetricsRef.current.heightDp ||
            readStoredKeyboardHeightDp();
          return {
            heightDp: effectiveHeight,
            visible: keyboardMetricsRef.current.visible || imeInsetsRef.current.imeVisible,
            measured: effectiveHeight > 0,
            viewportHeight: maxViewportHeightRef.current || lastViewportHeightRef.current,
            viewportWidth: lastViewportWidthRef.current,
          };
        }
        case 'storage.remove': {
          const key = typeof data?.key === 'string' ? data.key : '';
          if (key) {
            safeRemoveStorage(key);
          }
          return { ok: true };
        }
        case 'cache.get': {
          return { value: postCacheGet(data?.key) };
        }
        case 'cache.set': {
          return { ok: postCacheSet(data?.key, data?.value) };
        }
        case 'cache.remove': {
          return { ok: postCacheRemove(data?.key) };
        }
        case 'cache.clear': {
          return { ok: postCacheClear(data?.prefix) };
        }
        case 'auth.openSso': {
          const url = typeof data?.url === 'string' ? data.url.trim() : '';
          if (
            url.startsWith('https://') ||
            url.startsWith('http://') ||
            url.startsWith('/auth/')
          ) {
            window.location.assign(url);
            return { launched: true };
          }
          return { launched: false };
        }
        case 'browser.openUrl': {
          const url = typeof data?.url === 'string' ? data.url.trim() : '';
          if (!url || !isSafeHttpsUrl(url)) {
            return { opened: false };
          }
          window.open(url, '_blank', 'noopener,noreferrer');
          return { opened: true };
        }
        case 'share.native': {
          const title = typeof data?.title === 'string' ? data.title.trim() : '';
          const text = typeof data?.text === 'string' ? data.text.trim() : '';
          const url = typeof data?.url === 'string' ? data.url.trim() : '';
          if (url && !isSafeHttpsUrl(url)) {
            return { shared: false };
          }
          if (!title && !text && !url) {
            return { shared: false };
          }
          if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
            void navigator.share({ title, text: text || title, url }).catch(() => {});
            return { shared: true };
          }
          try {
            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
              void navigator.clipboard.writeText(url || text || title).catch(() => {});
              return { shared: true, copiedFallback: true };
            }
          } catch {
            // Fall through to execCommand fallback.
          }
          try {
            const textarea = document.createElement('textarea');
            textarea.value = url || text || title;
            textarea.setAttribute('readonly', 'true');
            textarea.style.position = 'fixed';
            textarea.style.opacity = '0';
            document.body.appendChild(textarea);
            textarea.select();
            const copied = document.execCommand('copy');
            document.body.removeChild(textarea);
            return { shared: copied, copiedFallback: true };
          } catch {
            return { shared: false };
          }
        }
        case 'clipboard.write': {
          const text = typeof data?.text === 'string' ? data.text.trim() : '';
          if (!text) {
            return { copied: false };
          }
          try {
            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
              void navigator.clipboard.writeText(text).catch(() => {});
              return { copied: true };
            }
          } catch {
            // Fall through to execCommand fallback.
          }
          try {
            const textarea = document.createElement('textarea');
            textarea.value = text;
            textarea.setAttribute('readonly', 'true');
            textarea.style.position = 'fixed';
            textarea.style.opacity = '0';
            document.body.appendChild(textarea);
            textarea.select();
            const copied = document.execCommand('copy');
            document.body.removeChild(textarea);
            return { copied };
          } catch {
            return { copied: false };
          }
        }
        case 'nav.canGoBack': {
          lynxCanGoBackRef.current = Boolean(data?.canGoBack);
          syncPreviewCanGoBack();
          return { ok: true };
        }
        case 'theme.set': {
          const rawPref = data?.themePreference;
          if (rawPref === 'system' || rawPref === 'light' || rawPref === 'dark') {
            themePreferenceRef.current = rawPref;
            safeSetStorage('theme', rawPref);
          }
          if (typeof data?.themePreset === 'string') {
            const nextPreset = normalizeThemePreset(data.themePreset);
            safeSetStorage('themePreset', nextPreset);
            setViewportPreset(nextPreset);
          }
          const nextTheme: ThemeMode =
            data?.theme === 'light' || data?.theme === 'dark'
              ? data.theme
              : resolveTheme(themePreferenceRef.current, systemThemeRef.current);
          setViewportTheme(nextTheme);
          return { ok: true };
        }
        case 'chat.getBubbleStatus':
          return { ...mockBubbleStatusRef.current };
        case 'chat.requestNotificationPermission': {
          if (!mockAndroidBubbleEnabledRef.current) {
            return { requested: false };
          }
          const next: NativeChatBubbleStatus = {
            ...mockBubbleStatusRef.current,
            permissionGranted: true,
            notificationsEnabled: true,
            serviceRunning:
              mockSystemEnabledRef.current && mockBubbleStatusRef.current.bubblesAllowed,
          };
          mockBubbleStatusRef.current = next;
          window.__cncBubbleStatusChanged?.(JSON.stringify(next));
          return { requested: true };
        }
        case 'chat.openBubbleSettings': {
          if (!mockAndroidBubbleEnabledRef.current) {
            return { opened: false };
          }
          const nextPreference: BubblePreferenceMode =
            mockBubbleStatusRef.current.bubblePreference === 'all' ? 'selected' : 'all';
          const next: NativeChatBubbleStatus = {
            ...mockBubbleStatusRef.current,
            bubblesAllowed: true,
            bubblePreference: nextPreference,
            serviceRunning:
              mockSystemEnabledRef.current &&
              mockBubbleStatusRef.current.permissionGranted &&
              mockBubbleStatusRef.current.notificationsEnabled,
          };
          mockBubbleStatusRef.current = next;
          window.__cncBubbleStatusChanged?.(JSON.stringify(next));
          return { opened: true };
        }
        case 'chat.setSystemBubbleEnabled': {
          const enabled = Boolean(data?.enabled);
          mockSystemEnabledRef.current = enabled;
          if (!mockAndroidBubbleEnabledRef.current) {
            return { enabled, status: { ...DEFAULT_BUBBLE_STATUS } };
          }
          const cur = mockBubbleStatusRef.current;
          const next: NativeChatBubbleStatus = {
            ...cur,
            serviceRunning:
              enabled && cur.permissionGranted && cur.notificationsEnabled && cur.bubblesAllowed,
          };
          mockBubbleStatusRef.current = next;
          window.__cncBubbleStatusChanged?.(JSON.stringify(next));
          return { enabled, status: next };
        }
        case 'chat.getActiveBubbleIds': {
          return { activeBubbleIds: [...mockActiveBubbleIdsRef.current] };
        }
        case 'chat.syncBubbleMetadata': {
          const convId =
            typeof data?.conversationId === 'string' ? data.conversationId.trim() : '';
          return {
            ok:
              mockAndroidBubbleEnabledRef.current &&
              Boolean(convId) &&
              mockActiveBubbleIdsRef.current.includes(convId),
          };
        }
        case 'chat.showBubble': {
          if (!mockAndroidBubbleEnabledRef.current) {
            return { shown: false };
          }
          const cur = mockBubbleStatusRef.current;
          const convId =
            typeof data?.conversationId === 'string' ? data.conversationId.trim() : '';
          const shown =
            Boolean(convId) &&
            cur.bubblesSupported &&
            cur.permissionGranted &&
            cur.notificationsEnabled &&
            cur.bubblesAllowed;
          if (shown) {
            const nextIds = [
              ...mockActiveBubbleIdsRef.current.filter((id) => id !== convId),
              convId,
            ].slice(-3);
            mockActiveBubbleIdsRef.current = nextIds;
            window.__cncActiveBubblesChanged?.(JSON.stringify(nextIds));
          }
          return { shown };
        }
        case 'chat.dismissBubble': {
          const convId =
            typeof data?.conversationId === 'string' ? data.conversationId.trim() : '';
          const dismissed = mockAndroidBubbleEnabledRef.current && convId.length > 0;
          if (dismissed) {
            const nextIds =
              convId === '*'
                ? []
                : mockActiveBubbleIdsRef.current.filter((id) => id !== convId);
            mockActiveBubbleIdsRef.current = nextIds;
            window.__cncActiveBubblesChanged?.(JSON.stringify(nextIds));
          }
          return { dismissed };
        }
        case 'chat.openInMainApp':
          return {
            opened:
              mockAndroidBubbleEnabledRef.current &&
              typeof data?.conversationId === 'string' &&
              data.conversationId.trim().length > 0,
          };
        case 'chat.closeBubble':
          return { closed: mockAndroidBubbleEnabledRef.current };
        case 'call.ready': {
          callReadyRef.current = true;
          if (pendingCallActionRef.current && lynxViewRef.current) {
            const queuedCallAction = pendingCallActionRef.current;
            pendingCallActionRef.current = null;
            lynxViewRef.current.sendGlobalEvent('callDeepLink', [queuedCallAction]);
          }
          return { ok: true };
        }
        case 'call.setIncomingAlert': {
          const active = Boolean(data?.active);
          if (active) {
            startIncomingRingtone();
          } else {
            stopCallTone();
          }
          return { ok: true };
        }
        case 'call.joinSession': {
          const parsed = parseCallJoinSessionPayload(data);
          if (!parsed) {
            return { ok: false };
          }
          stopCallTone();
          const enriched: CallJoinSessionPayload = {
            ...parsed,
            theme: parsed.theme ?? viewportThemeRef.current,
            themePreset: parsed.themePreset ?? viewportPresetRef.current,
          };
          callSessionRef.current = enriched;
          callMinimizedRef.current = false;
          setCallSession(enriched);
          setCallMinimized(false);
          syncPreviewCanGoBack();
          return { ok: true };
        }
        case 'call.endSession': {
          const targetId = typeof data?.callId === 'string' ? data.callId.trim() : '';
          stopCallTone();
          if (!targetId || callSessionRef.current?.call.id === targetId) {
            callSessionRef.current = null;
            callMinimizedRef.current = false;
            setCallSession(null);
            setCallMinimized(false);
            syncPreviewCanGoBack();
          }
          return { ok: true };
        }
        case 'call.updateState': {
          const incomingCall =
            data?.call && typeof data.call === 'object' ? (data.call as ChatCallDto) : null;
          if (!incomingCall || typeof incomingCall.id !== 'string' || !incomingCall.id) {
            return { ok: false };
          }
          if (callSessionRef.current?.call.id === incomingCall.id) {
            if (isTerminalCallStatus(incomingCall.status)) {
              stopCallTone();
              callSessionRef.current = null;
              callMinimizedRef.current = false;
              setCallSession(null);
              setCallMinimized(false);
              syncPreviewCanGoBack();
            } else {
              const updated: CallJoinSessionPayload = {
                ...callSessionRef.current,
                call: incomingCall,
              };
              callSessionRef.current = updated;
              setCallSession(updated);
            }
          }
          return { ok: true };
        }
        case 'call.openInMainApp': {
          const parsed = parseCallDeepLinkPayload(data);
          if (!parsed) {
            return { opened: false };
          }
          return { opened: mockAndroidBubbleEnabledRef.current || isBubbleRef.current };
        }
        case 'file.pickAndUpload': {
          const req = parseFilePickAndUploadRequest(data);
          if (!req) {
            return {
              requestId: typeof data?.requestId === 'string' ? data.requestId : '',
              cancelled: false,
              ok: false,
              error: 'invalid_url',
            };
          }
          return pickAndUploadFileInBrowser(req);
        }
        case 'file.download': {
          const req = parseFileDownloadRequest(data);
          if (!req) {
            return { ok: false, error: 'invalid_url' };
          }
          return downloadFileInBrowser(req);
        }
        case 'media.openViewer': {
          const parsed = parseMediaViewerRequest(data, activeLocaleRef.current);
          if (!parsed) {
            return { ok: false, error: 'invalid_media' };
          }
          mediaViewerStateRef.current = parsed;
          setMediaViewerState(parsed);
          syncPreviewCanGoBack();
          return { ok: true };
        }
        default:
          return undefined;
      }
    },
    [syncPreviewCanGoBack],
  );

  useLayoutEffect(() => {
    const el = lynxViewRef.current;
    if (!el) return;

    el.globalProps = initialProps;
    el.onNativeModulesCall = handleNativeModulesCall;
    const inputCaretController = createInputCaretController({
      getRoot: () => lynxViewRef.current?.shadowRoot ?? document,
      getShadowHost: () => lynxViewRef.current,
      onSelectionChanged: (payload) => {
        lynxViewRef.current?.sendGlobalEvent('inputSelectionChanged', [payload]);
      },
      onUserRequestKeyboard: (payload) => {
        lynxViewRef.current?.sendGlobalEvent('composerInputRestoreKeyboard', [payload]);
      },
    });
    inputCaretControllerRef.current = inputCaretController;
    inputCaretController.attach();
    el.resolveResource = (src: string) => {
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
    };

    const dispatchSystemTheme = (resolvedSystemTheme: ThemeMode) => {
      const normalized = normalizeThemeMode(resolvedSystemTheme);
      systemThemeRef.current = normalized;
      if (themePreferenceRef.current === 'system') {
        setViewportTheme(normalized);
      }
      lynxViewRef.current?.sendGlobalEvent('systemThemeChanged', [{ theme: normalized }]);
    };

    window.__cncAndroidBack = () => {
      if (callSessionRef.current && !callMinimizedRef.current) {
        callMinimizedRef.current = true;
        setCallMinimized(true);
        syncPreviewCanGoBack();
        return;
      }
      if (mediaViewerStateRef.current) {
        mediaViewerStateRef.current = null;
        setMediaViewerState(null);
        syncPreviewCanGoBack();
        return;
      }
      lynxViewRef.current?.sendGlobalEvent('androidBack', []);
    };
    window.__cncCallPermissionsResult = (statusJson: string) => {
      deliverCallPermissionsResult(statusJson);
    };
    window.__cncCallAction = (payloadJson: string) => {
      const parsed = parseCallDeepLinkPayload(payloadJson);
      if (!parsed) return;
      if (callReadyRef.current && lynxViewRef.current) {
        lynxViewRef.current.sendGlobalEvent('callDeepLink', [parsed]);
      } else {
        pendingCallActionRef.current = parsed;
      }
    };
    window.__cncSsoSession = (token: string, userId: string) => {
      safeSetStorage('token', token);
      if (userId) {
        safeSetStorage('userId', userId);
      }
      lynxViewRef.current?.sendGlobalEvent('ssoSession', [{ token, userId }]);
    };
    window.__cncOpenConversation = (conversationId: string) => {
      const cleanId = typeof conversationId === 'string' ? conversationId.trim() : '';
      if (!cleanId) return;
      pendingCloseChatThreadRef.current = false;
      pendingCloseChatThreadConvIdRef.current = null;
      if (lynxReadyRef.current && lynxViewRef.current) {
        lynxViewRef.current.sendGlobalEvent('openConversation', [{ conversationId: cleanId }]);
      } else {
        pendingOpenConversationRef.current = cleanId;
      }
    };
    window.__cncCloseChatThread = (conversationId?: string) => {
      const cleanId = typeof conversationId === 'string' ? conversationId.trim() : '';
      if (!cleanId || pendingOpenConversationRef.current === cleanId) {
        pendingOpenConversationRef.current = null;
      }
      if (lynxReadyRef.current && lynxViewRef.current) {
        lynxViewRef.current.sendGlobalEvent(
          'closeChatThread',
          cleanId ? [{ conversationId: cleanId }] : [],
        );
      } else {
        pendingCloseChatThreadRef.current = true;
        pendingCloseChatThreadConvIdRef.current = cleanId || null;
      }
    };
    window.__cncActiveBubblesChanged = (idsJson: string) => {
      let activeBubbleIds: string[] = [];
      try {
        const parsed = JSON.parse(idsJson);
        if (Array.isArray(parsed)) {
          activeBubbleIds = parsed.filter(
            (id): id is string => typeof id === 'string' && id.trim().length > 0,
          );
        }
      } catch {
        return;
      }
      mockActiveBubbleIdsRef.current = activeBubbleIds.slice(-3);
      const serializedIds = JSON.stringify(mockActiveBubbleIdsRef.current);
      if (lynxViewRef.current) {
        lynxViewRef.current.globalProps = {
          ...(lynxViewRef.current.globalProps as Record<string, unknown> | undefined),
          activeBubbleIds: serializedIds,
        };
      }
      if (lynxReadyRef.current && lynxViewRef.current) {
        lynxViewRef.current.sendGlobalEvent('activeBubblesChanged', [
          { activeBubbleIds: serializedIds },
        ]);
      } else {
        pendingActiveBubblesRef.current = mockActiveBubbleIdsRef.current;
      }
    };
    window.__cncBubbleStatusChanged = (statusJson: string) => {
      const parsedStatus = parseBubbleStatus(statusJson);
      mockBubbleStatusRef.current = parsedStatus;
      const bubblesEnabled =
        parsedStatus.bubblesSupported &&
        parsedStatus.notificationsEnabled &&
        parsedStatus.bubblesAllowed &&
        parsedStatus.permissionGranted;
      if (lynxViewRef.current) {
        lynxViewRef.current.globalProps = {
          ...(lynxViewRef.current.globalProps as Record<string, unknown> | undefined),
          bubblesSupported: parsedStatus.bubblesSupported,
          notificationsEnabled: parsedStatus.notificationsEnabled,
          bubblesAllowed: parsedStatus.bubblesAllowed,
          bubblePreference: parsedStatus.bubblePreference,
          globalBubblesEnabled: parsedStatus.globalBubblesEnabled,
          permissionGranted: parsedStatus.permissionGranted,
          bubblesEnabled,
          serviceRunning: parsedStatus.serviceRunning,
        };
      }
      if (lynxReadyRef.current && lynxViewRef.current) {
        lynxViewRef.current.sendGlobalEvent('bubbleStatusChanged', [parsedStatus]);
      } else {
        pendingBubbleStatusRef.current = parsedStatus;
      }
    };
    window.__cncSystemThemeChanged = (nextSystemTheme: ThemeMode) => {
      dispatchSystemTheme(nextSystemTheme);
    };
    window.__cncSafeAreaInsets = (top: number, bottom: number) => {
      const safeAreaTop = typeof top === 'number' && Number.isFinite(top) && top >= 0 ? top : 0;
      const safeAreaBottom =
        typeof bottom === 'number' && Number.isFinite(bottom) && bottom >= 0 ? bottom : 0;
      if (lynxViewRef.current) {
        lynxViewRef.current.globalProps = {
          ...(lynxViewRef.current.globalProps as Record<string, unknown> | undefined),
          safeAreaTop,
          safeAreaBottom,
        };
        lynxViewRef.current.sendGlobalEvent('safeAreaInsetsChanged', [
          { safeAreaTop, safeAreaBottom },
        ]);
      }
    };

    const measureHostViewportHeight = (): number => {
      const elHeight = el.clientHeight > 0 ? el.clientHeight : 0;
      const vvHeight =
        typeof window.visualViewport?.height === 'number' &&
        Number.isFinite(window.visualViewport.height) &&
        window.visualViewport.height > 0
          ? window.visualViewport.height
          : 0;
      const winHeight =
        typeof window.innerHeight === 'number' &&
        Number.isFinite(window.innerHeight) &&
        window.innerHeight > 0
          ? window.innerHeight
          : 0;
      if (elHeight > 0 && vvHeight > 0) {
        return Math.round(Math.min(elHeight, vvHeight));
      }
      return Math.round(elHeight || vvHeight || winHeight);
    };

    const measureHostViewportWidth = (): number => {
      const elWidth = el.clientWidth > 0 ? el.clientWidth : 0;
      const vvWidth =
        typeof window.visualViewport?.width === 'number' &&
        Number.isFinite(window.visualViewport.width) &&
        window.visualViewport.width > 0
          ? window.visualViewport.width
          : 0;
      const winWidth =
        typeof window.innerWidth === 'number' &&
        Number.isFinite(window.innerWidth) &&
        window.innerWidth > 0
          ? window.innerWidth
          : 0;
      return Math.round(elWidth || vvWidth || winWidth);
    };

    lastViewportHeightRef.current = measureHostViewportHeight();
    lastViewportWidthRef.current = measureHostViewportWidth();
    maxViewportHeightRef.current = Math.max(
      maxViewportHeightRef.current,
      lastViewportHeightRef.current,
    );

    const publishKeyboardMetrics = (
      heightDpRaw: number,
      visible: boolean,
      measured: boolean,
      persist: boolean,
    ) => {
      const normalized = normalizeMeasuredKeyboardDp(heightDpRaw);
      const nextHeight = normalized > 0 ? normalized : keyboardMetricsRef.current.heightDp;
      if (persist && normalized > 0) {
        persistStoredKeyboardHeightDp(normalized);
        syncKeyboardCssAndGlobal(normalized);
      }
      const nextMeasured = measured || nextHeight > 0;
      keyboardMetricsRef.current = {
        heightDp: nextHeight,
        visible,
        measured: nextMeasured,
      };
      const viewportHeight = measureHostViewportHeight();
      const viewportWidth = measureHostViewportWidth();
      if (lynxViewRef.current) {
        lynxViewRef.current.globalProps = {
          ...(lynxViewRef.current.globalProps as Record<string, unknown> | undefined),
          keyboardHeightDp: nextHeight,
          keyboardVisible: visible,
        };
        lynxViewRef.current.sendGlobalEvent('keyboardMetricsChanged', [
          {
            heightDp: nextHeight,
            visible,
            measured: nextMeasured,
            viewportHeight,
            viewportWidth,
          },
        ]);
      }
    };

    const handleNativeKeyboardMetrics = (evt: Event) => {
      const detail = (
        evt as CustomEvent<{ heightDp?: unknown; visible?: unknown; measured?: unknown }>
      ).detail;
      if (!detail || typeof detail !== 'object') {
        return;
      }
      const nextHeight = normalizeMeasuredKeyboardDp(detail.heightDp);
      const nextVisible = Boolean(detail.visible);
      const nextMeasured =
        typeof detail.measured === 'boolean' ? detail.measured : nextHeight > 0;
      publishKeyboardMetrics(nextHeight, nextVisible, nextMeasured, nextHeight > 0);
    };

    const handleSnowfallStorageEvent = (evt: StorageEvent) => {
      if (evt.key !== `${STORAGE_PREFIX}snowfallEnabled`) {
        return;
      }
      const nextEnabled = parseSnowfallEnabled(evt.newValue);
      snowfallEnabledRef.current = nextEnabled;
      setSnowfallEnabled(nextEnabled);
      applySnowfallDomState(nextEnabled);
    };

    const handleSnowfallWindowEvent = (evt: Event) => {
      const detail = (evt as CustomEvent<{ enabled?: unknown }>).detail;
      if (!detail || typeof detail.enabled !== 'boolean') {
        return;
      }
      if (snowfallEnabledRef.current !== detail.enabled) {
        snowfallEnabledRef.current = detail.enabled;
        setSnowfallEnabled(detail.enabled);
        applySnowfallDomState(detail.enabled);
      }
    };

    window.addEventListener(KEYBOARD_METRICS_EVENT_NAME, handleNativeKeyboardMetrics);
    window.addEventListener('storage', handleSnowfallStorageEvent);
    window.addEventListener(SNOWFALL_EVENT_NAME, handleSnowfallWindowEvent);

    const emitImeInsets = (
      imeBottomRaw: number,
      imeVisibleRaw: boolean,
      syncGlobalProps: boolean,
    ) => {
      const imeBottom =
        typeof imeBottomRaw === 'number' && Number.isFinite(imeBottomRaw) && imeBottomRaw >= 0
          ? imeBottomRaw
          : 0;
      const imeVisible = Boolean(imeVisibleRaw) || imeBottom > 0;
      const viewportHeight = measureHostViewportHeight();
      const previousViewportHeight = lastViewportHeightRef.current;
      if (viewportHeight > 0) {
        lastViewportHeightRef.current = viewportHeight;
      }
      const shrunk =
        previousViewportHeight > 0 &&
        viewportHeight > 0 &&
        viewportHeight < previousViewportHeight - 1;
      const imeChanged =
        imeInsetsRef.current.imeBottom !== imeBottom ||
        imeInsetsRef.current.imeVisible !== imeVisible;
      imeInsetsRef.current = { imeBottom, imeVisible };

      if (lynxViewRef.current) {
        if (syncGlobalProps || imeChanged) {
          lynxViewRef.current.globalProps = {
            ...(lynxViewRef.current.globalProps as Record<string, unknown> | undefined),
            imeBottom,
            imeVisible,
          };
        }
        lynxViewRef.current.sendGlobalEvent('imeInsetsChanged', [
          {
            imeBottom,
            imeVisible,
            viewportHeight,
            previousViewportHeight,
            shrunk,
          },
        ]);
      }
    };

    window.__cncImeInsets = (imeBottomDp: number, imeVisible: boolean) => {
      emitImeInsets(imeBottomDp, imeVisible, true);
    };

    const handleHostViewportResize = () => {
      const nextHeight = measureHostViewportHeight();
      if (nextHeight <= 0) {
        return;
      }
      const nextWidth = measureHostViewportWidth();
      const vvHeight =
        typeof window.visualViewport?.height === 'number' &&
        Number.isFinite(window.visualViewport.height) &&
        window.visualViewport.height > 0
          ? Math.round(window.visualViewport.height)
          : nextHeight;

      if (
        nextWidth > 0 &&
        lastViewportWidthRef.current > 0 &&
        Math.abs(nextWidth - lastViewportWidthRef.current) > VIEWPORT_WIDTH_RESET_THRESHOLD_PX
      ) {
        lastViewportWidthRef.current = nextWidth;
        maxViewportHeightRef.current = nextHeight;
        publishKeyboardMetrics(
          keyboardMetricsRef.current.heightDp,
          false,
          keyboardMetricsRef.current.measured,
          false,
        );
        if (nextHeight !== lastViewportHeightRef.current) {
          emitImeInsets(imeInsetsRef.current.imeBottom, imeInsetsRef.current.imeVisible, false);
        }
        return;
      }
      if (nextWidth > 0 && lastViewportWidthRef.current <= 0) {
        lastViewportWidthRef.current = nextWidth;
      }

      if (nextHeight > maxViewportHeightRef.current) {
        maxViewportHeightRef.current = nextHeight;
      }
      const winHeight =
        typeof window.innerHeight === 'number' &&
        Number.isFinite(window.innerHeight) &&
        window.innerHeight > 0
          ? Math.round(window.innerHeight)
          : 0;
      const innerVvDelta = winHeight > 0 ? winHeight - vvHeight : 0;
      const canMeasureFallback =
        innerVvDelta >= MIN_MEASURED_KEYBOARD_DP ||
        isEditableElementFocused(lynxViewRef.current);
      const delta = maxViewportHeightRef.current - nextHeight;

      if (delta >= MIN_MEASURED_KEYBOARD_DP && canMeasureFallback) {
        publishKeyboardMetrics(delta, true, true, true);
      } else if (keyboardMetricsRef.current.visible && delta < 80) {
        publishKeyboardMetrics(
          keyboardMetricsRef.current.heightDp,
          false,
          keyboardMetricsRef.current.measured,
          false,
        );
      }
      if (nextHeight === lastViewportHeightRef.current) {
        return;
      }
      emitImeInsets(imeInsetsRef.current.imeBottom, imeInsetsRef.current.imeVisible, false);
    };

    const visualViewport = window.visualViewport;
    visualViewport?.addEventListener?.('resize', handleHostViewportResize);
    window.addEventListener('resize', handleHostViewportResize);

    let hostResizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      try {
        hostResizeObserver = new ResizeObserver(() => {
          handleHostViewportResize();
        });
        hostResizeObserver.observe(el);
      } catch {
        hostResizeObserver = null;
      }
    }

    let mediaQuery: MediaQueryList | null = null;
    const handleMediaChange = (evt: MediaQueryListEvent) => {
      dispatchSystemTheme(evt.matches ? 'dark' : 'light');
    };
    const a11yQueries: MediaQueryList[] = [];
    const handleA11yChange = () => {
      const nextFlags = detectA11yFlags();
      if (lynxViewRef.current) {
        lynxViewRef.current.globalProps = {
          ...(lynxViewRef.current.globalProps as Record<string, unknown> | undefined),
          ...nextFlags,
        };
        lynxViewRef.current.sendGlobalEvent('a11yChanged', [nextFlags]);
      }
    };
    try {
      if (typeof window.matchMedia === 'function') {
        mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
        mediaQuery.addEventListener?.('change', handleMediaChange);
        for (const query of [
          '(prefers-reduced-transparency: reduce)',
          '(prefers-reduced-motion: reduce)',
          '(prefers-contrast: more)',
        ]) {
          const mq = window.matchMedia(query);
          if (typeof mq.addEventListener === 'function') {
            mq.addEventListener('change', handleA11yChange);
          } else if (typeof mq.addListener === 'function') {
            mq.addListener(handleA11yChange);
          }
          a11yQueries.push(mq);
        }
      }
    } catch {
      // Ignore matchMedia errors.
    }

    const emitAppResumed = () => {
      const now = Date.now();
      if (now - lastAppResumedEmitRef.current < 1000) {
        return;
      }
      lastAppResumedEmitRef.current = now;
      if (lynxReadyRef.current && lynxViewRef.current) {
        lynxViewRef.current.sendGlobalEvent('appResumed', [{ ts: now }]);
      }
    };
    const emitAppForegroundChanged = (isForeground: boolean) => {
      const flag = Boolean(isForeground);
      if (lynxReadyRef.current && lynxViewRef.current) {
        lynxViewRef.current.sendGlobalEvent('appForegroundChanged', [{ isForeground: flag }]);
      } else {
        pendingForegroundStateRef.current = flag;
      }
    };
    window.__cncAppResumed = emitAppResumed;
    window.__cncAppForegroundChanged = emitAppForegroundChanged;
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        emitAppResumed();
        emitAppForegroundChanged(true);
      } else {
        emitAppForegroundChanged(false);
      }
    };
    const handlePageHide = () => {
      emitAppForegroundChanged(false);
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', emitAppResumed);
    window.addEventListener('online', emitAppResumed);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      inputCaretController.detach();
      if (inputCaretControllerRef.current === inputCaretController) {
        inputCaretControllerRef.current = null;
      }
      stopCallTone();
      delete window.__cncAndroidBack;
      delete window.__cncCallPermissionsResult;
      delete window.__cncCallAction;
      delete window.__cncAppResumed;
      delete window.__cncAppForegroundChanged;
      delete window.__cncSsoSession;
      delete window.__cncOpenConversation;
      delete window.__cncCloseChatThread;
      delete window.__cncBubbleStatusChanged;
      delete window.__cncActiveBubblesChanged;
      delete window.__cncSystemThemeChanged;
      delete window.__cncSafeAreaInsets;
      delete window.__cncImeInsets;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', emitAppResumed);
      window.removeEventListener('online', emitAppResumed);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener(KEYBOARD_METRICS_EVENT_NAME, handleNativeKeyboardMetrics);
      window.removeEventListener('storage', handleSnowfallStorageEvent);
      window.removeEventListener(SNOWFALL_EVENT_NAME, handleSnowfallWindowEvent);
      visualViewport?.removeEventListener?.('resize', handleHostViewportResize);
      window.removeEventListener('resize', handleHostViewportResize);
      hostResizeObserver?.disconnect();
      mediaQuery?.removeEventListener?.('change', handleMediaChange);
      for (const mq of a11yQueries) {
        if (typeof mq.removeEventListener === 'function') {
          mq.removeEventListener('change', handleA11yChange);
        } else if (typeof mq.removeListener === 'function') {
          mq.removeListener(handleA11yChange);
        }
      }
    };
  }, [initialProps, handleNativeModulesCall, reloadKey]);

  useEffect(() => {
    const el = lynxViewRef.current;
    if (!el) {
      return;
    }

    lynxReadyRef.current = false;
    callReadyRef.current = false;
    setStatus('loading');
    setStatusDetail('Loading /main.web.bundle…');

    let observer: MutationObserver | null = null;
    let pollTimer: number | null = null;
    let fallbackTimer: number | null = null;

    const flushPendingEvents = () => {
      if (lynxReadyRef.current) return;
      lynxReadyRef.current = true;
      if (pendingOpenConversationRef.current) {
        const queuedConversationId = pendingOpenConversationRef.current;
        pendingOpenConversationRef.current = null;
        pendingCloseChatThreadRef.current = false;
        pendingCloseChatThreadConvIdRef.current = null;
        lynxViewRef.current?.sendGlobalEvent('openConversation', [
          { conversationId: queuedConversationId },
        ]);
      } else if (pendingCloseChatThreadRef.current) {
        const targetConvId = pendingCloseChatThreadConvIdRef.current;
        pendingCloseChatThreadRef.current = false;
        pendingCloseChatThreadConvIdRef.current = null;
        lynxViewRef.current?.sendGlobalEvent(
          'closeChatThread',
          targetConvId ? [{ conversationId: targetConvId }] : [],
        );
      }
      if (pendingBubbleStatusRef.current) {
        const queuedStatus = pendingBubbleStatusRef.current;
        pendingBubbleStatusRef.current = null;
        lynxViewRef.current?.sendGlobalEvent('bubbleStatusChanged', [queuedStatus]);
      }
      if (pendingActiveBubblesRef.current) {
        const queuedIds = pendingActiveBubblesRef.current;
        pendingActiveBubblesRef.current = null;
        lynxViewRef.current?.sendGlobalEvent('activeBubblesChanged', [
          { activeBubbleIds: JSON.stringify(queuedIds) },
        ]);
      }
      if (pendingForegroundStateRef.current !== null) {
        const queuedForeground = pendingForegroundStateRef.current;
        pendingForegroundStateRef.current = null;
        lynxViewRef.current?.sendGlobalEvent('appForegroundChanged', [
          { isForeground: queuedForeground },
        ]);
      }
      if (keyboardMetricsRef.current.heightDp > 0 || keyboardMetricsRef.current.visible) {
        lynxViewRef.current?.sendGlobalEvent('keyboardMetricsChanged', [
          {
            ...keyboardMetricsRef.current,
            viewportHeight: maxViewportHeightRef.current || lastViewportHeightRef.current,
            viewportWidth: lastViewportWidthRef.current,
          },
        ]);
      }
      observer?.disconnect();
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
    };

    const hasRenderedContent = (): boolean => {
      const sr = el.shadowRoot;
      if (!sr) return false;
      const hasCompiledStyles =
        (Array.isArray(sr.adoptedStyleSheets) && sr.adoptedStyleSheets.length > 0) ||
        Array.from(sr.querySelectorAll('style')).some(
          (styleEl) => (styleEl.textContent?.length ?? 0) > 100,
        );
      if (!hasCompiledStyles) return false;
      const shell = sr.querySelector('.app-shell') ?? sr.querySelector('[part="page"] > *');
      if (!shell) return false;
      const rect = shell.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const attachShadowObserver = () => {
      if (lynxReadyRef.current) return;
      if (hasRenderedContent()) {
        flushPendingEvents();
        return;
      }
      if (el.shadowRoot && !observer) {
        observer = new MutationObserver(() => {
          if (hasRenderedContent()) {
            flushPendingEvents();
          }
        });
        observer.observe(el.shadowRoot, { childList: true, subtree: true });
      }
    };

    const handleError = (evt: Event) => {
      setStatus('error');
      setStatusDetail(extractErrorMessage(evt));
    };

    el.addEventListener('error', handleError);
    attachShadowObserver();
    pollTimer = window.setInterval(() => {
      attachShadowObserver();
    }, 60);
    fallbackTimer = window.setTimeout(() => {
      if (!lynxReadyRef.current && el.shadowRoot) {
        flushPendingEvents();
      }
    }, 2500);

    let cancelled = false;
    fetch(BUNDLE_PATH, { method: 'HEAD' })
      .then((res) => {
        if (cancelled) return;
        if (res.ok) {
          setStatus('ready');
          const sizeBytes = Number(res.headers.get('content-length') || 0);
          const kbLabel = sizeBytes > 0 ? ` (${(sizeBytes / 1024).toFixed(1)} kB)` : '';
          setStatusDetail(`main.web.bundle${kbLabel}`);
        } else {
          setStatus('error');
          setStatusDetail(`HTTP ${res.status} loading /main.web.bundle. Run npm run build.`);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : 'Network error';
        setStatus('error');
        setStatusDetail(`Failed to fetch /main.web.bundle (${msg})`);
      });

    return () => {
      cancelled = true;
      el.removeEventListener('error', handleError);
      observer?.disconnect();
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
    };
  }, [reloadKey]);

  const handleCallSessionState = useCallback((state: CallSessionStatePayload) => {
    lynxViewRef.current?.sendGlobalEvent('callSessionState', [state]);
  }, []);

  const handleCallActionRequested = useCallback((action: CallActionRequestedPayload) => {
    lynxViewRef.current?.sendGlobalEvent('callActionRequested', [action]);
  }, []);

  const handleCloseCallOverlay = useCallback(() => {
    callSessionRef.current = null;
    callMinimizedRef.current = false;
    setCallSession(null);
    setCallMinimized(false);
    syncPreviewCanGoBack();
  }, [syncPreviewCanGoBack]);

  const handleCloseMediaViewer = useCallback(() => {
    mediaViewerStateRef.current = null;
    setMediaViewerState(null);
    syncPreviewCanGoBack();
  }, [syncPreviewCanGoBack]);

  const handleDownloadMediaItem = useCallback(async (item: MediaViewerItem) => {
    const req = parseFileDownloadRequest({
      url: item.downloadUrl,
      filename: item.fileName,
      mimeType: item.mimeType,
      token: item.token,
    });
    if (!req) {
      return { ok: false, error: 'invalid_url' };
    }
    return downloadFileInBrowser(req);
  }, []);

  const handleReload = () => {
    setReloadKey((k) => k + 1);
  };

  const handleSimulateBack = () => {
    window.__cncAndroidBack?.();
  };

  return (
    <div className={`preview-root preview-root--${viewportTheme}`}>
      <header className="preview-header">
        <div className="preview-brand">
          <span className="preview-dot" />
          <span className="preview-title">
            Code <span className="preview-amp">&amp;</span> Cafe
          </span>
          <span className="preview-badge">Mobile Preview</span>
        </div>

        <div className="preview-status-group">
          <span className={`preview-status preview-status--${status}`}>
            <span className="preview-status-dot" />
            <span>{statusDetail}</span>
          </span>

          <span className="preview-proxy-pill">Proxy → :3001</span>

          {canGoBack && (
            <button type="button" className="preview-btn" onClick={handleSimulateBack}>
              ← Back
            </button>
          )}

          <button type="button" className="preview-btn" onClick={handleReload}>
            ↻ Reload
          </button>

          <button
            type="button"
            className="preview-btn preview-btn--primary"
            onClick={() => setMode((prev) => (prev === 'mobile' ? 'fullscreen' : 'mobile'))}
          >
            {mode === 'mobile' ? 'Full Screen' : 'Mobile Frame (390×844)'}
          </button>
        </div>
      </header>

      <main className={`preview-stage preview-stage--${mode}`}>
        <div className={mode === 'mobile' ? 'phone-bezel' : 'fullscreen-frame'}>
          {mode === 'mobile' && (
            <div className="phone-notch-bar" aria-hidden="true">
              <div className="phone-notch-pill" />
            </div>
          )}

          <div
            className="lynx-viewport"
            style={{
              position: 'relative',
              backgroundColor:
                viewportTheme === 'light'
                  ? PRESET_CANVAS[viewportPreset].light
                  : PRESET_CANVAS[viewportPreset].dark,
            }}
          >
            <lynx-view
              key={reloadKey}
              ref={lynxViewRef}
              url={BUNDLE_PATH}
              global-props={initialPropsJson}
              transform-vh=""
              transform-vw=""
              style={{
                width: '100%',
                minWidth: '100%',
                height: '100%',
                display: 'flex',
              }}
            />

            <WinterSnowfallOverlay
              enabled={snowfallEnabled}
              theme={viewportTheme}
              containerMode="contained"
            />

            <MediaViewerOverlay
              state={mediaViewerState}
              onClose={handleCloseMediaViewer}
              onDownload={handleDownloadMediaItem}
              containerMode="contained"
            />

            <LiveKitCallOverlay
              session={callSession}
              minimized={callMinimized}
              onMinimizedChange={setCallMinimized}
              onSessionState={handleCallSessionState}
              onActionRequested={handleCallActionRequested}
              onCloseOverlay={handleCloseCallOverlay}
              containerMode="contained"
            />
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;
