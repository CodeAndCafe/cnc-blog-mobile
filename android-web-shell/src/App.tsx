import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { LynxViewElement } from '@lynx-js/web-core/client';
import type { NativeAndroidBridge } from './lynx-view';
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
} from './call/callBridgeTypes';
import { LiveKitCallOverlay } from './call/LiveKitCallOverlay';
import { startIncomingRingtone, stopCallTone } from './call/callRingtone';
import {
  deliverFileUploadResult,
  downloadFileInBrowser,
  parseFileDownloadRequest,
  parseFilePickAndUploadRequest,
  pickAndUploadFileInBrowser,
  requestNativeFilePickAndUpload,
} from './file/fileBridgeHelper';
import {
  parseMediaViewerRequest,
  type MediaViewerItem,
  type MediaViewerState,
} from './media/mediaBridgeTypes';
import { MediaViewerOverlay } from './media/MediaViewerOverlay';
import { WinterSnowfallOverlay } from './winter/WinterSnowfallOverlay';
import { isWinterSnowSeason } from './winter/winterSeason';
import {
  DEFAULT_CHAT_INPUT_SELECTOR,
  createInputCaretController,
  type InputCaretController,
} from './input/inputCaretBridge';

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
type ShellState = 'loading' | 'ready' | 'error';

interface ExtendedAndroidBridge extends NativeAndroidBridge {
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
  pickAndUploadFile?: (requestJson: string) => boolean;
  downloadFile?: (requestJson: string) => boolean;
  getKeyboardHeightDp?: () => number;
  hideKeyboard?: () => boolean | void;
  hideKeyboardKeepingFocus?: () => boolean | void;
  isKeyboardVisible?: () => boolean;
  notifyWebReady?: () => void;
  getSafeAreaInsetsJson?: () => string;
}

type BubblePreferenceMode = 'all' | 'selected' | 'none';

type NativeChatBubbleStatus = {
  bubblesSupported: boolean;
  notificationsEnabled: boolean;
  bubblesAllowed: boolean;
  bubblePreference: BubblePreferenceMode;
  globalBubblesEnabled: boolean;
  permissionGranted: boolean;
  serviceRunning: boolean;
};

declare global {
  interface Window {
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
    __cncFileUploadResult?: (payloadJson: string) => void;
    __CNC_KEYBOARD_HEIGHT_DP__?: number;
    __cncPendingSafeArea?: { safeAreaTop: number; safeAreaBottom: number } | null;
  }
}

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

type AndroidGlobalProps = {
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

type A11yFlags = {
  reduceTransparency: boolean;
  reduceMotion: boolean;
  moreContrast: boolean;
};

const DEFAULT_API_BASE_URL = 'https://api.codeandcafe.com';
const MOBILE_PREFIX = '/_mobile/';
const BUNDLE_URL = '/_mobile/main.web.bundle';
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

const PRESET_CANVAS: Record<ThemePresetId, { light: string; dark: string; fgLight: string; fgDark: string }> = {
  'apple-glass': { light: '#f2f2f7', dark: '#07080c', fgLight: '#1c1c1e', fgDark: '#f5f5f7' },
  'espresso-roast': { light: '#f6f1ea', dark: '#110d0b', fgLight: '#261b14', fgDark: '#f5ede4' },
  'cyber-indigo': { light: '#f4f5fb', dark: '#090d1f', fgLight: '#111322', fgDark: '#f4f6ff' },
  'matcha-zen': { light: '#f2f5f0', dark: '#0b120e', fgLight: '#19241b', fgDark: '#ecf4ee' },
  'nordic-aurora': { light: '#eef3f8', dark: '#0c131d', fgLight: '#14202e', fgDark: '#edf4fb' },
  'rose-noir': { light: '#faf2f4', dark: '#141019', fgLight: '#281820', fgDark: '#f7eef3' },
  catppuccin: { light: '#eff1f5', dark: '#181825', fgLight: '#353852', fgDark: '#cdd6f4' },
  'tokyo-night': { light: '#eceef5', dark: '#1a1b26', fgLight: '#1f2c52', fgDark: '#c0caf5' },
  dracula: { light: '#f5f0dc', dark: '#21222c', fgLight: '#1f1f1f', fgDark: '#f8f8f2' },
  gruvbox: { light: '#f5edcc', dark: '#1d2021', fgLight: '#282828', fgDark: '#ebdbb2' },
  solarized: { light: '#fdf6e3', dark: '#002b36', fgLight: '#173c47', fgDark: '#e4ecea' },
  kanagawa: { light: '#f2ecbc', dark: '#1f1f28', fgLight: '#2d2d3d', fgDark: '#dcd7ba' },
  'monokai-pro': { light: '#f5efec', dark: '#2d2a2e', fgLight: '#29242a', fgDark: '#fcfcfa' },
  'geist-mono': { light: '#fafafa', dark: '#000000', fgLight: '#171717', fgDark: '#ededed' },
};

function normalizeThemePreset(raw: unknown): ThemePresetId {
  if (typeof raw === 'string' && raw in PRESET_CANVAS) {
    return raw as ThemePresetId;
  }
  return 'apple-glass';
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

function normalizeThemeMode(raw: unknown): ThemeMode {
  return raw === 'light' ? 'light' : 'dark';
}

function normalizeThemePreference(raw: unknown): ThemePreference {
  if (raw === 'light' || raw === 'dark' || raw === 'system') {
    return raw;
  }
  return 'system';
}

function resolveTheme(preference: ThemePreference, systemTheme: ThemeMode): ThemeMode {
  return preference === 'system' ? systemTheme : preference;
}

function normalizeLocale(raw: unknown): LocaleCode {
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

function fallbackCopyToClipboard(text: string): boolean {
  if (!text) return false;
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === 'function'
    ) {
      void navigator.clipboard.writeText(text).catch(() => {});
      return true;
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
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function getAndroidBridge(): ExtendedAndroidBridge | undefined {
  return window.AndroidBridge as ExtendedAndroidBridge | undefined;
}

function applyDocumentTheme(theme: ThemeMode, preset: ThemePresetId = 'apple-glass'): void {
  const colors = PRESET_CANVAS[preset] ?? PRESET_CANVAS['apple-glass'];
  const bg = theme === 'light' ? colors.light : colors.dark;
  const fg = theme === 'light' ? colors.fgLight : colors.fgDark;
  document.documentElement.dataset.bootTheme = theme;
  document.documentElement.style.setProperty('--boot-bg', bg);
  document.documentElement.style.setProperty('--boot-fg', fg);
  document.documentElement.style.backgroundColor = bg;
  document.documentElement.style.color = fg;
  document.body.style.backgroundColor = bg;
  document.body.style.color = fg;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', bg);
  }
}

function fallbackStorageGet(key: string): string | undefined {
  if (!ALLOWED_STORAGE_KEYS.has(key)) return undefined;
  try {
    const value = window.localStorage.getItem(`${STORAGE_PREFIX}${key}`);
    return value !== null && value !== '' ? value : undefined;
  } catch {
    return undefined;
  }
}

function fallbackStorageSet(key: string, value: string): void {
  if (!ALLOWED_STORAGE_KEYS.has(key)) return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${key}`, value);
  } catch {
    // Ignore WebView storage restrictions.
  }
}

function fallbackStorageRemove(key: string): void {
  if (!ALLOWED_STORAGE_KEYS.has(key)) return;
  try {
    window.localStorage.removeItem(`${STORAGE_PREFIX}${key}`);
  } catch {
    // Ignore WebView storage restrictions.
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
  apiBaseUrl: string,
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

function readLiveNativeSafeAreaInsets(): { safeAreaTop: number; safeAreaBottom: number } | null {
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

function dismissBootSplashElement(immediate = false): void {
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

function parseCssPxValue(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number.parseFloat(trimmed);
  return Number.isFinite(parsed) ? Math.round(parsed) : null;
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
      // Ignore WebView storage restrictions.
    }
  }
  return normalized;
}

function readEffectiveKeyboardMetrics(rawInitial?: Record<string, unknown>): {
  heightDp: number;
  visible: boolean;
  measured: boolean;
} {
  const bridge = getAndroidBridge();
  let fromBridge = 0;
  let visible = false;
  try {
    if (bridge && typeof bridge.getKeyboardHeightDp === 'function') {
      fromBridge = normalizeMeasuredKeyboardDp(bridge.getKeyboardHeightDp());
    }
    if (bridge && typeof bridge.isKeyboardVisible === 'function') {
      visible = Boolean(bridge.isKeyboardVisible());
    }
  } catch {
    // Ignore bridge read errors.
  }

  const fromGlobal = normalizeMeasuredKeyboardDp(window.__CNC_KEYBOARD_HEIGHT_DP__);
  let fromCss = 0;
  try {
    fromCss = normalizeMeasuredKeyboardDp(
      document.documentElement.style.getPropertyValue('--cnc-keyboard-height'),
    );
  } catch {
    fromCss = 0;
  }
  const fromProps = normalizeMeasuredKeyboardDp(rawInitial?.keyboardHeightDp);
  const fromStorage = readStoredKeyboardHeightDp();
  const heightDp = fromBridge || fromGlobal || fromCss || fromProps || fromStorage;
  const propsVisible = Boolean(rawInitial?.keyboardVisible);
  return {
    heightDp,
    visible: visible || propsVisible,
    measured: heightDp > 0,
  };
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

function readBubbleQueryParams(): { isBubble?: boolean; initialConversationId?: string } {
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

function readInitialGlobalProps(): AndroidGlobalProps {
  let raw: Record<string, unknown> = {};
  const bridge = getAndroidBridge();

  if (bridge && typeof bridge.getInitialPropsJson === 'function') {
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
  const liveNativeSafeArea = readLiveNativeSafeAreaInsets();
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
  const nativeSplash = raw.nativeSplash === true;
  const initialPostListCache = readPreloadedPostListCache(apiBaseUrl, token);
  const isBubble =
    typeof raw.isBubble === 'boolean' ? raw.isBubble : Boolean(queryBubble.isBubble);
  const initialConversationId =
    typeof raw.initialConversationId === 'string' && raw.initialConversationId.trim().length > 0
      ? raw.initialConversationId.trim()
      : queryBubble.initialConversationId;
  let liveStatus: NativeChatBubbleStatus | null = null;
  if (bridge && typeof bridge.getBubbleStatus === 'function') {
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
  const keyboardMetrics = readEffectiveKeyboardMetrics(raw);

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

function resolveMobileResource(src: string, apiBaseUrl: string): string {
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

function extractLynxError(evt: Event): string {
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

function BrandMarkSvg({ theme }: { theme: ThemeMode }) {
  const leftBracket = theme === 'light' ? '#1c1c1e' : '#f5f5f7';
  const rightBracket = theme === 'light' ? '#636366' : '#a1a1a6';
  const beanHighlight = theme === 'light' ? '#c46d22' : '#e89c5e';
  const beanBase = theme === 'light' ? '#a85218' : '#d9823b';

  return (
    <svg width="46" height="46" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path
        d="M 17.5 18 L 5.5 32 L 17.5 46"
        stroke={leftBracket}
        strokeWidth="5.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 46.5 18 L 58.5 32 L 46.5 46"
        stroke={rightBracket}
        strokeWidth="5.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 36.7 14.37 C 30.92 13.65 26.45 20.47 23.49 29.07 C 20.53 37.67 19.85 45.79 24.85 48.79 C 24.73 42.51 26.72 36.74 30.77 31.58 C 34.82 26.41 36.81 20.65 36.7 14.37 Z"
        fill={beanHighlight}
      />
      <path
        d="M 39.15 15.21 C 44.15 18.21 43.47 26.33 40.51 34.93 C 37.55 43.53 33.08 50.35 27.3 49.63 C 27.19 43.35 29.18 37.59 33.23 32.42 C 37.28 27.26 39.27 21.49 39.15 15.21 Z"
        fill={beanBase}
      />
    </svg>
  );
}

export function App() {
  const [reloadKey, setReloadKey] = useState<number>(0);
  const [shellState, setShellState] = useState<ShellState>('loading');
  const [overlayMounted, setOverlayMounted] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const lynxViewRef = useRef<LynxViewElement | null>(null);
  const inputCaretControllerRef = useRef<InputCaretController | null>(null);
  const btsReadyRef = useRef<boolean>(false);
  const checkReadyRef = useRef<(() => void) | null>(null);
  const onSafeAreaUpdatedDuringBootRef = useRef<(() => void) | null>(null);
  const nativeReadyNotifiedRef = useRef<boolean>(false);

  const initialProps = useMemo(() => readInitialGlobalProps(), [reloadKey]);
  const initialPropsJson = useMemo(() => JSON.stringify(initialProps), [initialProps]);
  const [activeTheme, setActiveTheme] = useState<ThemeMode>(initialProps.theme);
  const [activePreset, setActivePreset] = useState<ThemePresetId>(initialProps.themePreset);
  const activeThemeRef = useRef<ThemeMode>(activeTheme);
  activeThemeRef.current = activeTheme;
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
  const themePreferenceRef = useRef<ThemePreference>(initialProps.themePreference);
  const themePresetRef = useRef<ThemePresetId>(initialProps.themePreset);
  const systemThemeRef = useRef<ThemeMode>(initialProps.systemTheme);
  const activeLocaleRef = useRef<LocaleCode>(initialProps.locale);
  const safeAreaRef = useRef<{ safeAreaTop: number; safeAreaBottom: number }>({
    safeAreaTop: initialProps.safeAreaTop,
    safeAreaBottom: initialProps.safeAreaBottom,
  });
  const [safeAreaInsets, setSafeAreaInsets] = useState<{ safeAreaTop: number; safeAreaBottom: number }>({
    safeAreaTop: initialProps.safeAreaTop,
    safeAreaBottom: initialProps.safeAreaBottom,
  });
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

  const syncAndroidCanGoBack = useCallback(() => {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.setCanGoBack === 'function') {
      const overlayBlocksBack =
        (Boolean(callSessionRef.current) && !callMinimizedRef.current) ||
        Boolean(mediaViewerStateRef.current);
      bridge.setCanGoBack(lynxCanGoBackRef.current || overlayBlocksBack);
    }
  }, []);

  useEffect(() => {
    syncAndroidCanGoBack();
  }, [callSession, callMinimized, mediaViewerState, syncAndroidCanGoBack]);

  useLayoutEffect(() => {
    themePreferenceRef.current = initialProps.themePreference;
    themePresetRef.current = initialProps.themePreset;
    systemThemeRef.current = initialProps.systemTheme;
    activeLocaleRef.current = initialProps.locale;
    safeAreaRef.current = {
      safeAreaTop: initialProps.safeAreaTop,
      safeAreaBottom: initialProps.safeAreaBottom,
    };
    setSafeAreaInsets({
      safeAreaTop: initialProps.safeAreaTop,
      safeAreaBottom: initialProps.safeAreaBottom,
    });
    setActiveTheme(initialProps.theme);
    setActivePreset(initialProps.themePreset);
    setSnowfallEnabled(initialProps.snowfallEnabled);
    applySnowfallDomState(initialProps.snowfallEnabled);
    if (initialProps.keyboardHeightDp > 0) {
      syncKeyboardCssAndGlobal(initialProps.keyboardHeightDp);
    }
    applyDocumentTheme(initialProps.theme, initialProps.themePreset);
  }, [
    initialProps.theme,
    initialProps.themePreference,
    initialProps.themePreset,
    initialProps.systemTheme,
    initialProps.locale,
    initialProps.safeAreaTop,
    initialProps.safeAreaBottom,
    initialProps.snowfallEnabled,
    initialProps.keyboardHeightDp,
  ]);

  const handleNativeModulesCall = useCallback(
    (name: string, data: Record<string, unknown> | undefined, moduleName: string) => {
      if (moduleName !== 'bridge') return undefined;

      const bridge = getAndroidBridge();

      switch (name) {
        case 'storage.set': {
          const key = typeof data?.key === 'string' ? data.key : '';
          const value = typeof data?.value === 'string' ? data.value : String(data?.value ?? '');
          if (!key) return { ok: false };
          if (key === 'theme') {
            const pref = normalizeThemePreference(value);
            themePreferenceRef.current = pref;
            const resolved = resolveTheme(pref, systemThemeRef.current);
            setActiveTheme(resolved);
            applyDocumentTheme(resolved, themePresetRef.current);
          } else if (key === 'themePreset') {
            const preset = normalizeThemePreset(value);
            themePresetRef.current = preset;
            setActivePreset(preset);
            const resolved = resolveTheme(themePreferenceRef.current, systemThemeRef.current);
            applyDocumentTheme(resolved, preset);
          } else if (key === 'locale') {
            activeLocaleRef.current = normalizeLocale(value);
          } else if (key === 'snowfallEnabled') {
            const nextEnabled = parseSnowfallEnabled(value);
            fallbackStorageSet('snowfallEnabled', nextEnabled ? 'true' : 'false');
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
            return { ok: true };
          }
          if (bridge && typeof bridge.setStorage === 'function') {
            bridge.setStorage(key, value);
          } else {
            fallbackStorageSet(key, value);
          }
          return { ok: true };
        }

        case 'snowfall.set': {
          const nextEnabled = parseSnowfallEnabled(data?.enabled);
          fallbackStorageSet('snowfallEnabled', nextEnabled ? 'true' : 'false');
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
            const hideKeepingFocus =
              bridge && typeof bridge.hideKeyboardKeepingFocus === 'function'
                ? () => {
                    try {
                      bridge.hideKeyboardKeepingFocus?.();
                    } catch {
                      // Ignore native IME hide errors.
                    }
                  }
                : bridge && typeof bridge.hideKeyboard === 'function'
                  ? () => {
                      try {
                        bridge.hideKeyboard?.();
                      } catch {
                        // Ignore native IME hide errors.
                      }
                    }
                  : undefined;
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
              hideNativeKeyboard: hideKeepingFocus,
            });
          }
          blurFocusedElements(lynxViewRef.current);
          if (bridge && typeof bridge.hideKeyboard === 'function') {
            try {
              bridge.hideKeyboard();
            } catch {
              // Ignore native IME hide errors.
            }
          }
          return { ok: true };
        }

        case 'input.setCaretMode': {
          const selector =
            typeof data?.selector === 'string' && data.selector.trim()
              ? data.selector.trim()
              : DEFAULT_CHAT_INPUT_SELECTOR;
          const inputMode = data?.inputMode === 'none' ? 'none' : 'text';
          const keepFocus = typeof data?.keepFocus === 'boolean' ? data.keepFocus : true;
          const dismissSoftKeyboardFlag = Boolean(data?.dismissSoftKeyboard);
          const hideNativeIme =
            dismissSoftKeyboardFlag && keepFocus && bridge && typeof bridge.hideKeyboardKeepingFocus === 'function'
              ? () => {
                  try {
                    bridge.hideKeyboardKeepingFocus?.();
                  } catch {
                    // Ignore native IME hide errors.
                  }
                }
              : dismissSoftKeyboardFlag && bridge && typeof bridge.hideKeyboard === 'function'
                ? () => {
                    try {
                      bridge.hideKeyboard?.();
                    } catch {
                      // Ignore native IME hide errors.
                    }
                  }
                : undefined;
          return (
            inputCaretControllerRef.current?.setCaretMode({
              selector,
              inputMode,
              keepFocus,
              dismissSoftKeyboard: dismissSoftKeyboardFlag,
              reopenKeyboard: Boolean(data?.reopenKeyboard),
              preserveExistingSelection: Boolean(data?.preserveExistingSelection),
              value: typeof data?.value === 'string' ? data.value : undefined,
              selectionStart:
                typeof data?.selectionStart === 'number' ? data.selectionStart : undefined,
              selectionEnd:
                typeof data?.selectionEnd === 'number' ? data.selectionEnd : undefined,
              hideNativeKeyboard: hideNativeIme,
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
          const live = readEffectiveKeyboardMetrics();
          const effectiveHeight = live.heightDp || keyboardMetricsRef.current.heightDp;
          const visible = live.visible || imeInsetsRef.current.imeVisible;
          const viewportHeight =
            maxViewportHeightRef.current ||
            lastViewportHeightRef.current ||
            (typeof window.innerHeight === 'number' ? Math.round(window.innerHeight) : 0);
          const viewportWidth =
            lastViewportWidthRef.current ||
            (typeof window.innerWidth === 'number' ? Math.round(window.innerWidth) : 0);
          return {
            heightDp: effectiveHeight,
            visible,
            measured: effectiveHeight > 0,
            viewportHeight,
            viewportWidth,
          };
        }

        case 'storage.remove': {
          const key = typeof data?.key === 'string' ? data.key : '';
          if (!key) return { ok: false };
          if (bridge && typeof bridge.removeStorage === 'function') {
            bridge.removeStorage(key);
          } else {
            fallbackStorageRemove(key);
          }
          return { ok: true };
        }

        case 'cache.get': {
          const value = postCacheGet(data?.key);
          return { value };
        }

        case 'cache.set': {
          const ok = postCacheSet(data?.key, data?.value);
          return { ok };
        }

        case 'cache.remove': {
          const ok = postCacheRemove(data?.key);
          return { ok };
        }

        case 'cache.clear': {
          const ok = postCacheClear(data?.prefix);
          return { ok };
        }

        case 'auth.openSso': {
          const url = typeof data?.url === 'string' ? data.url.trim() : '';
          if (!url) return { launched: false };
          if (bridge && typeof bridge.openRauthySso === 'function') {
            bridge.openRauthySso(url);
            return { launched: true };
          }
          if (url.startsWith('https://') || url.startsWith('http://')) {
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
          if (bridge && typeof bridge.openExternalUrl === 'function') {
            const opened = Boolean(bridge.openExternalUrl(url));
            return { opened };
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
          if (bridge && typeof bridge.shareText === 'function') {
            const shared = Boolean(bridge.shareText(title, text, url));
            return { shared };
          }
          if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
            void navigator.share({ title, text: text || title, url }).catch(() => {});
            return { shared: true };
          }
          const copied = fallbackCopyToClipboard(url || text || title);
          return { shared: copied, copiedFallback: true };
        }

        case 'clipboard.write': {
          const text = typeof data?.text === 'string' ? data.text.trim() : '';
          if (!text) {
            return { copied: false };
          }
          if (bridge && typeof bridge.copyToClipboard === 'function') {
            const copied = Boolean(bridge.copyToClipboard(text));
            return { copied };
          }
          return { copied: fallbackCopyToClipboard(text) };
        }

        case 'nav.canGoBack': {
          lynxCanGoBackRef.current = Boolean(data?.canGoBack);
          syncAndroidCanGoBack();
          return { ok: true };
        }

        case 'theme.set': {
          const rawPref = data?.themePreference;
          if (rawPref === 'system' || rawPref === 'light' || rawPref === 'dark') {
            themePreferenceRef.current = rawPref;
            if (bridge && typeof bridge.setThemePreference === 'function') {
              bridge.setThemePreference(rawPref);
            } else {
              fallbackStorageSet('theme', rawPref);
            }
          }

          if (typeof data?.themePreset === 'string') {
            const nextPreset = normalizeThemePreset(data.themePreset);
            themePresetRef.current = nextPreset;
            setActivePreset(nextPreset);
            if (bridge && typeof bridge.setThemePreset === 'function') {
              bridge.setThemePreset(nextPreset);
            } else {
              fallbackStorageSet('themePreset', nextPreset);
            }
          }

          const nextTheme: ThemeMode =
            data?.theme === 'light' || data?.theme === 'dark'
              ? data.theme
              : resolveTheme(themePreferenceRef.current, systemThemeRef.current);

          setActiveTheme(nextTheme);
          applyDocumentTheme(nextTheme, themePresetRef.current);
          if (bridge && typeof bridge.setTheme === 'function') {
            bridge.setTheme(nextTheme);
          } else if (rawPref === undefined && typeof data?.theme === 'string') {
            fallbackStorageSet('theme', normalizeThemePreference(data.theme));
          }
          return { ok: true };
        }

        case 'chat.getBubbleStatus': {
          if (bridge && typeof bridge.getBubbleStatus === 'function') {
            try {
              return parseBubbleStatus(bridge.getBubbleStatus());
            } catch {
              return { ...DEFAULT_BUBBLE_STATUS };
            }
          }
          return { ...DEFAULT_BUBBLE_STATUS };
        }

        case 'chat.getActiveBubbleIds': {
          if (bridge && typeof bridge.getActiveBubbleIds === 'function') {
            try {
              const parsed = JSON.parse(bridge.getActiveBubbleIds());
              if (Array.isArray(parsed)) {
                return {
                  activeBubbleIds: parsed.filter(
                    (id): id is string => typeof id === 'string' && id.trim().length > 0,
                  ),
                };
              }
            } catch {
              return { activeBubbleIds: [] };
            }
          }
          return { activeBubbleIds: [] };
        }

        case 'chat.syncBubbleMetadata': {
          const conversationId =
            typeof data?.conversationId === 'string' ? data.conversationId.trim() : '';
          if (!conversationId) {
            return { ok: false };
          }
          if (bridge && typeof bridge.syncBubbleMetadata === 'function') {
            try {
              const payloadJson = JSON.stringify({
                conversationId,
                title: typeof data?.title === 'string' ? data.title : '',
                senderName: typeof data?.senderName === 'string' ? data.senderName : '',
                ...(typeof data?.avatarUrl === 'string' && data.avatarUrl.trim().length > 0
                  ? { avatarUrl: data.avatarUrl.trim() }
                  : {}),
                isGroup: Boolean(data?.isGroup),
                ...(typeof data?.unreadCount === 'number' && Number.isFinite(data.unreadCount)
                  ? { unreadCount: Math.max(0, Math.round(data.unreadCount)) }
                  : {}),
              });
              const ok = Boolean(bridge.syncBubbleMetadata(payloadJson));
              return { ok };
            } catch {
              return { ok: false };
            }
          }
          return { ok: false };
        }

        case 'chat.requestNotificationPermission': {
          if (bridge && typeof bridge.requestNotificationPermission === 'function') {
            const requested = Boolean(bridge.requestNotificationPermission());
            return { requested };
          }
          return { requested: false };
        }

        case 'chat.openBubbleSettings': {
          if (bridge && typeof bridge.openBubbleSettings === 'function') {
            const opened = Boolean(bridge.openBubbleSettings());
            return { opened };
          }
          return { opened: false };
        }

        case 'chat.setSystemBubbleEnabled': {
          const enabled = Boolean(data?.enabled);
          if (lynxViewRef.current) {
            lynxViewRef.current.globalProps = {
              ...(lynxViewRef.current.globalProps as Record<string, unknown> | undefined),
              systemBubbleEnabled: enabled,
            };
          }
          if (bridge && typeof bridge.setSystemBubbleEnabled === 'function') {
            const applied = Boolean(bridge.setSystemBubbleEnabled(enabled));
            let status: NativeChatBubbleStatus | undefined;
            if (typeof bridge.getBubbleStatus === 'function') {
              try {
                status = parseBubbleStatus(bridge.getBubbleStatus());
              } catch {
                status = undefined;
              }
            }
            return {
              enabled: applied ? enabled : !enabled,
              ...(status ? { status } : {}),
            };
          }
          return { enabled: false };
        }

        case 'chat.showBubble': {
          const conversationId =
            typeof data?.conversationId === 'string' ? data.conversationId.trim() : '';
          if (!conversationId) {
            return { shown: false };
          }
          if (bridge && typeof bridge.showChatBubble === 'function') {
            try {
              const payloadJson = JSON.stringify({
                conversationId,
                title: typeof data?.title === 'string' ? data.title : '',
                senderName: typeof data?.senderName === 'string' ? data.senderName : '',
                messageText: typeof data?.messageText === 'string' ? data.messageText : '',
                ...(typeof data?.avatarUrl === 'string' && data.avatarUrl.trim().length > 0
                  ? { avatarUrl: data.avatarUrl.trim() }
                  : {}),
                isGroup: Boolean(data?.isGroup),
                autoExpand: Boolean(data?.autoExpand),
                ...(typeof data?.unreadCount === 'number' && Number.isFinite(data.unreadCount)
                  ? { unreadCount: Math.max(0, Math.round(data.unreadCount)) }
                  : {}),
                ...(typeof data?.timestampMs === 'number' && Number.isFinite(data.timestampMs)
                  ? { timestampMs: data.timestampMs }
                  : {}),
              });
              const shown = Boolean(bridge.showChatBubble(payloadJson));
              return { shown };
            } catch {
              return { shown: false };
            }
          }
          return { shown: false };
        }

        case 'chat.dismissBubble': {
          const conversationId =
            typeof data?.conversationId === 'string' ? data.conversationId.trim() : '';
          if (!conversationId) {
            return { dismissed: false };
          }
          if (bridge && typeof bridge.dismissChatBubble === 'function') {
            const dismissed = Boolean(bridge.dismissChatBubble(conversationId));
            return { dismissed };
          }
          return { dismissed: false };
        }

        case 'chat.openInMainApp': {
          const conversationId =
            typeof data?.conversationId === 'string' ? data.conversationId.trim() : '';
          if (!conversationId) {
            return { opened: false };
          }
          if (bridge && typeof bridge.openConversationInMainApp === 'function') {
            const opened = Boolean(bridge.openConversationInMainApp(conversationId));
            return { opened };
          }
          return { opened: false };
        }

        case 'chat.closeBubble': {
          if (bridge && typeof bridge.closeBubble === 'function') {
            const closed = Boolean(bridge.closeBubble());
            return { closed };
          }
          return { closed: false };
        }

        case 'app.ready': {
          btsReadyRef.current = true;
          const liveSafeArea = readLiveNativeSafeAreaInsets();
          if (
            liveSafeArea &&
            (liveSafeArea.safeAreaTop !== safeAreaRef.current.safeAreaTop ||
              liveSafeArea.safeAreaBottom !== safeAreaRef.current.safeAreaBottom)
          ) {
            safeAreaRef.current = liveSafeArea;
            setSafeAreaInsets(liveSafeArea);
            if (lynxViewRef.current) {
              lynxViewRef.current.globalProps = {
                ...(lynxViewRef.current.globalProps as Record<string, unknown> | undefined),
                ...liveSafeArea,
              };
            }
          }
          const reportedTop =
            typeof data?.safeAreaTop === 'number' && Number.isFinite(data.safeAreaTop)
              ? Math.round(data.safeAreaTop)
              : null;
          const reportedBottom =
            typeof data?.safeAreaBottom === 'number' && Number.isFinite(data.safeAreaBottom)
              ? Math.round(data.safeAreaBottom)
              : null;
          if (
            lynxViewRef.current &&
            (reportedTop !== safeAreaRef.current.safeAreaTop ||
              reportedBottom !== safeAreaRef.current.safeAreaBottom)
          ) {
            lynxViewRef.current.sendGlobalEvent('safeAreaInsetsChanged', [safeAreaRef.current]);
          }
          checkReadyRef.current?.();
          return { ok: true };
        }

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
          if (bridge && typeof bridge.setIncomingCallAlert === 'function') {
            stopCallTone();
            try {
              const ok = Boolean(bridge.setIncomingCallAlert(active));
              return { ok };
            } catch {
              return { ok: false };
            }
          }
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
          try {
            bridge?.setIncomingCallAlert?.(false);
          } catch {
            // Ignore native alert stop errors.
          }
          const enriched: CallJoinSessionPayload = {
            ...parsed,
            theme: parsed.theme ?? activeThemeRef.current,
            themePreset: parsed.themePreset ?? themePresetRef.current,
          };
          callSessionRef.current = enriched;
          callMinimizedRef.current = false;
          setCallSession(enriched);
          setCallMinimized(false);
          syncAndroidCanGoBack();
          return { ok: true };
        }

        case 'call.endSession': {
          const targetId = typeof data?.callId === 'string' ? data.callId.trim() : '';
          stopCallTone();
          try {
            bridge?.setIncomingCallAlert?.(false);
          } catch {
            // Ignore native alert stop errors.
          }
          if (!targetId || callSessionRef.current?.call.id === targetId) {
            callSessionRef.current = null;
            callMinimizedRef.current = false;
            setCallSession(null);
            setCallMinimized(false);
            syncAndroidCanGoBack();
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
              try {
                bridge?.setIncomingCallAlert?.(false);
              } catch {
                // Ignore native alert stop errors.
              }
              callSessionRef.current = null;
              callMinimizedRef.current = false;
              setCallSession(null);
              setCallMinimized(false);
              syncAndroidCanGoBack();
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
          if (bridge && typeof bridge.openCallInMainApp === 'function') {
            const opened = Boolean(bridge.openCallInMainApp(JSON.stringify(parsed)));
            return { opened };
          }
          return { opened: false };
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
          if (bridge && typeof bridge.pickAndUploadFile === 'function') {
            return requestNativeFilePickAndUpload(bridge, req);
          }
          return pickAndUploadFileInBrowser(req);
        }

        case 'file.download': {
          const req = parseFileDownloadRequest(data);
          if (!req) {
            return { ok: false, error: 'invalid_url' };
          }
          if (bridge && typeof bridge.downloadFile === 'function') {
            const ok = Boolean(bridge.downloadFile(JSON.stringify(req)));
            return { ok, ...(ok ? {} : { error: 'download_failed' }) };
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
          syncAndroidCanGoBack();
          return { ok: true };
        }

        default:
          return undefined;
      }
    },
    [syncAndroidCanGoBack],
  );

  useLayoutEffect(() => {
    const el = lynxViewRef.current;
    if (!el) return;

    el.globalProps = initialProps;
    el.onNativeModulesCall = handleNativeModulesCall;
    el.resolveResource = (src: string) => resolveMobileResource(src, initialProps.apiBaseUrl);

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

    const dispatchSystemTheme = (resolvedSystemTheme: ThemeMode) => {
      const normalized = normalizeThemeMode(resolvedSystemTheme);
      systemThemeRef.current = normalized;
      if (themePreferenceRef.current === 'system') {
        setActiveTheme(normalized);
        applyDocumentTheme(normalized, themePresetRef.current);
      }
      lynxViewRef.current?.sendGlobalEvent('systemThemeChanged', [{ theme: normalized }]);
    };

    window.__cncAndroidBack = () => {
      if (callSessionRef.current && !callMinimizedRef.current) {
        callMinimizedRef.current = true;
        setCallMinimized(true);
        syncAndroidCanGoBack();
        return;
      }
      if (mediaViewerStateRef.current) {
        mediaViewerStateRef.current = null;
        setMediaViewerState(null);
        syncAndroidCanGoBack();
        return;
      }
      lynxViewRef.current?.sendGlobalEvent('androidBack', []);
    };
    window.__cncCallPermissionsResult = (statusJson: string) => {
      deliverCallPermissionsResult(statusJson);
    };
    window.__cncFileUploadResult = (payloadJson: string) => {
      deliverFileUploadResult(payloadJson);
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
      const serializedIds = JSON.stringify(activeBubbleIds);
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
        pendingActiveBubblesRef.current = activeBubbleIds;
      }
    };
    window.__cncBubbleStatusChanged = (statusJson: string) => {
      const parsedStatus = parseBubbleStatus(statusJson);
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
      const changed =
        safeAreaRef.current.safeAreaTop !== safeAreaTop ||
        safeAreaRef.current.safeAreaBottom !== safeAreaBottom;
      safeAreaRef.current = { safeAreaTop, safeAreaBottom };
      setSafeAreaInsets({ safeAreaTop, safeAreaBottom });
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
      if (changed) {
        onSafeAreaUpdatedDuringBootRef.current?.();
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
      const vvWidth =
        typeof window.visualViewport?.width === 'number' &&
        Number.isFinite(window.visualViewport.width) &&
        window.visualViewport.width > 0
          ? window.visualViewport.width
          : 0;
      const elWidth = el.clientWidth > 0 ? el.clientWidth : 0;
      const winWidth =
        typeof window.innerWidth === 'number' &&
        Number.isFinite(window.innerWidth) &&
        window.innerWidth > 0
          ? window.innerWidth
          : 0;
      return Math.round(vvWidth || elWidth || winWidth);
    };

    lastViewportHeightRef.current = measureHostViewportHeight();
    lastViewportWidthRef.current = measureHostViewportWidth();
    maxViewportHeightRef.current = Math.max(
      maxViewportHeightRef.current,
      lastViewportHeightRef.current,
      typeof window.innerHeight === 'number' && Number.isFinite(window.innerHeight)
        ? Math.round(window.innerHeight)
        : 0,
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
      if (lynxViewRef.current) {
        lynxViewRef.current.globalProps = {
          ...(lynxViewRef.current.globalProps as Record<string, unknown> | undefined),
          snowfallEnabled: nextEnabled,
        };
      }
    };

    const handleSnowfallWindowEvent = (evt: Event) => {
      const detail = (evt as CustomEvent<{ enabled?: unknown }>).detail;
      if (!detail || typeof detail.enabled !== 'boolean') {
        return;
      }
      const nextEnabled = detail.enabled;
      if (snowfallEnabledRef.current !== nextEnabled) {
        snowfallEnabledRef.current = nextEnabled;
        setSnowfallEnabled(nextEnabled);
        applySnowfallDomState(nextEnabled);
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
        maxViewportHeightRef.current = vvHeight;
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

      if (vvHeight > maxViewportHeightRef.current) {
        maxViewportHeightRef.current = vvHeight;
      }
      const bridge = getAndroidBridge();
      const hasNativeKeyboardMetric =
        typeof bridge?.getKeyboardHeightDp === 'function' &&
        normalizeMeasuredKeyboardDp(bridge.getKeyboardHeightDp()) > 0;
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
      const delta = maxViewportHeightRef.current - vvHeight;

      if (!hasNativeKeyboardMetric && delta >= MIN_MEASURED_KEYBOARD_DP && canMeasureFallback) {
        publishKeyboardMetrics(delta, true, true, true);
      } else if (
        !hasNativeKeyboardMetric &&
        keyboardMetricsRef.current.visible &&
        delta < 80
      ) {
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
      // Ignore matchMedia listener errors in older WebViews.
    }

    const syncLiveBubbleStatus = () => {
      const bridge = getAndroidBridge();
      if (bridge && typeof bridge.getBubbleStatus === 'function') {
        try {
          window.__cncBubbleStatusChanged?.(bridge.getBubbleStatus());
        } catch {
          // Ignore transient bridge errors during activity focus transitions.
        }
      }
      if (bridge && typeof bridge.getActiveBubbleIds === 'function') {
        try {
          window.__cncActiveBubblesChanged?.(bridge.getActiveBubbleIds());
        } catch {
          // Ignore transient bridge errors during activity focus transitions.
        }
      }
    };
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
    const handleResumeSignal = () => {
      syncLiveBubbleStatus();
      emitAppResumed();
    };
    window.__cncAppResumed = () => {
      handleResumeSignal();
    };
    window.__cncAppForegroundChanged = (isForeground: boolean) => {
      const flag = Boolean(isForeground);
      if (flag) {
        syncLiveBubbleStatus();
      }
      emitAppForegroundChanged(flag);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        handleResumeSignal();
        emitAppForegroundChanged(true);
      } else {
        emitAppForegroundChanged(false);
      }
    };
    const handlePageHide = () => {
      emitAppForegroundChanged(false);
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleResumeSignal);
    window.addEventListener('online', emitAppResumed);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      inputCaretController.detach();
      if (inputCaretControllerRef.current === inputCaretController) {
        inputCaretControllerRef.current = null;
      }
      stopCallTone();
      try {
        getAndroidBridge()?.setIncomingCallAlert?.(false);
      } catch {
        // Ignore teardown alert cleanup errors.
      }
      delete window.__cncAndroidBack;
      delete window.__cncCallPermissionsResult;
      delete window.__cncFileUploadResult;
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
      window.removeEventListener('focus', handleResumeSignal);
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
    if (!el) return;

    lynxReadyRef.current = false;
    btsReadyRef.current = false;
    callReadyRef.current = false;
    setShellState('loading');
    setErrorMessage('');
    const hasStaticBootSplash =
      reloadKey === 0 &&
      !initialProps.nativeSplash &&
      Boolean(document.getElementById('cnc-boot-splash'));
    setOverlayMounted(!hasStaticBootSplash && !initialProps.nativeSplash);

    let settled = false;
    let observer: MutationObserver | null = null;
    let pollTimer: number | null = null;
    let fallbackTimer: number | null = null;
    let btsFallbackTimer: number | null = null;
    let overlayUnmountTimer: number | null = null;
    let readyRafId: number | null = null;
    let readyRafId2: number | null = null;
    let lastDispatchedSafeAreaKey = `${safeAreaRef.current.safeAreaTop}:${safeAreaRef.current.safeAreaBottom}`;

    const cancelScheduledReady = () => {
      if (readyRafId !== null) {
        window.cancelAnimationFrame(readyRafId);
        readyRafId = null;
      }
      if (readyRafId2 !== null) {
        window.cancelAnimationFrame(readyRafId2);
        readyRafId2 = null;
      }
    };

    const notifyNativeHostReady = () => {
      if (nativeReadyNotifiedRef.current) return;
      nativeReadyNotifiedRef.current = true;
      try {
        getAndroidBridge()?.notifyWebReady?.();
      } catch {
        // Ignore bridge notification errors.
      }
    };

    const markReady = () => {
      if (settled) return;
      settled = true;
      lynxReadyRef.current = true;
      checkReadyRef.current = null;
      onSafeAreaUpdatedDuringBootRef.current = null;

      // Sync latest safe-area & keyboard metrics before dismissing splash
      const liveSafe = readLiveNativeSafeAreaInsets();
      if (
        liveSafe &&
        (liveSafe.safeAreaTop !== safeAreaRef.current.safeAreaTop ||
          liveSafe.safeAreaBottom !== safeAreaRef.current.safeAreaBottom)
      ) {
        safeAreaRef.current = liveSafe;
        setSafeAreaInsets(liveSafe);
        lynxViewRef.current?.sendGlobalEvent('safeAreaInsetsChanged', [liveSafe]);
      } else {
        lynxViewRef.current?.sendGlobalEvent('safeAreaInsetsChanged', [safeAreaRef.current]);
      }

      const latestKb = readEffectiveKeyboardMetrics();
      const initialKbHeight = latestKb.heightDp || keyboardMetricsRef.current.heightDp;
      if (initialKbHeight > 0 || latestKb.visible) {
        keyboardMetricsRef.current = {
          heightDp: initialKbHeight,
          visible: latestKb.visible,
          measured: initialKbHeight > 0,
        };
        lynxViewRef.current?.sendGlobalEvent('keyboardMetricsChanged', [
          {
            heightDp: initialKbHeight,
            visible: latestKb.visible,
            measured: initialKbHeight > 0,
            viewportHeight: maxViewportHeightRef.current || lastViewportHeightRef.current,
            viewportWidth: lastViewportWidthRef.current,
          },
        ]);
      }
      if (imeInsetsRef.current.imeVisible || imeInsetsRef.current.imeBottom > 0) {
        lynxViewRef.current?.sendGlobalEvent('imeInsetsChanged', [
          {
            ...imeInsetsRef.current,
            viewportHeight: lastViewportHeightRef.current,
          },
        ]);
      }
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

      setShellState('ready');
      dismissBootSplashElement(false);
      notifyNativeHostReady();

      const prefersReduced =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (prefersReduced) {
        setOverlayMounted(false);
      } else {
        overlayUnmountTimer = window.setTimeout(() => {
          setOverlayMounted(false);
        }, 210);
      }

      observer?.disconnect();
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
      if (btsFallbackTimer !== null) window.clearTimeout(btsFallbackTimer);
      cancelScheduledReady();
    };

    const scheduleMarkReady = () => {
      if (settled || readyRafId !== null || readyRafId2 !== null) return;
      if (typeof window.requestAnimationFrame === 'function') {
        // Double-rAF ensures the browser compositor has painted the final BTS-hydrated
        // and safe-area-settled layout before fading out the boot splash overlay.
        readyRafId = window.requestAnimationFrame(() => {
          readyRafId = null;
          if (settled || !hasRenderedContent()) return;
          readyRafId2 = window.requestAnimationFrame(() => {
            readyRafId2 = null;
            if (settled || !hasRenderedContent()) return;
            markReady();
          });
        });
      } else {
        markReady();
      }
    };

    const markError = (msg: string) => {
      settled = true;
      checkReadyRef.current = null;
      onSafeAreaUpdatedDuringBootRef.current = null;
      setErrorMessage(msg);
      setShellState('error');
      setOverlayMounted(false);
      dismissBootSplashElement(true);
      notifyNativeHostReady();
      observer?.disconnect();
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
      if (btsFallbackTimer !== null) window.clearTimeout(btsFallbackTimer);
      if (overlayUnmountTimer !== null) window.clearTimeout(overlayUnmountTimer);
      cancelScheduledReady();
    };

    const hasRenderedContent = (allowWithoutBts = false): boolean => {
      const sr = el.shadowRoot;
      if (!sr) return false;
      const hasCompiledStyles =
        (Array.isArray(sr.adoptedStyleSheets) && sr.adoptedStyleSheets.length > 0) ||
        Array.from(sr.querySelectorAll('style')).some(
          (styleEl) => (styleEl.textContent?.length ?? 0) > 100,
        );
      if (!hasCompiledStyles) return false;

      // Ensure Lynx shadow base stylesheet link (in_shadow.css) has loaded
      const shadowLinks = Array.from(sr.querySelectorAll('link[rel="stylesheet"]'));
      if (shadowLinks.some((link) => !(link as HTMLLinkElement).sheet)) {
        return false;
      }

      const shell = sr.querySelector('.app-shell') ?? sr.querySelector('[part="page"] > *');
      if (!shell) return false;
      const rect = shell.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;

      if (!allowWithoutBts) {
        if (!btsReadyRef.current) {
          // Arm a bounded fallback timer once MTS has painted so splash never deadlocks
          if (btsFallbackTimer === null) {
            btsFallbackTimer = window.setTimeout(() => {
              if (!settled && hasRenderedContent(true)) {
                markReady();
              }
            }, 1400);
          }
          return false;
        }

        // Verify the latest safe-area insets are actually reflected on .app-shell in DOM
        const liveSafe = readLiveNativeSafeAreaInsets();
        if (
          liveSafe &&
          (liveSafe.safeAreaTop !== safeAreaRef.current.safeAreaTop ||
            liveSafe.safeAreaBottom !== safeAreaRef.current.safeAreaBottom)
        ) {
          safeAreaRef.current = liveSafe;
          setSafeAreaInsets(liveSafe);
        }
        const expectedTop = Math.round(safeAreaRef.current.safeAreaTop);
        const expectedBottom = Math.round(safeAreaRef.current.safeAreaBottom);
        const cs = window.getComputedStyle(shell);
        const appliedTop = parseCssPxValue(cs.getPropertyValue('--safe-top'));
        const appliedBottom = parseCssPxValue(cs.getPropertyValue('--safe-bottom'));
        if (
          (appliedTop !== null && appliedTop !== expectedTop) ||
          (appliedBottom !== null && appliedBottom !== expectedBottom)
        ) {
          const key = `${expectedTop}:${expectedBottom}`;
          if (lastDispatchedSafeAreaKey !== key) {
            lastDispatchedSafeAreaKey = key;
            el.sendGlobalEvent('safeAreaInsetsChanged', [safeAreaRef.current]);
          }
          return false;
        }
      }

      return true;
    };

    const attachShadowObserver = () => {
      if (settled) return;
      if (hasRenderedContent()) {
        scheduleMarkReady();
        return;
      }
      if (el.shadowRoot && !observer) {
        observer = new MutationObserver(() => {
          if (hasRenderedContent()) {
            scheduleMarkReady();
          }
        });
        observer.observe(el.shadowRoot, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['style', 'class'],
        });
      }
    };

    checkReadyRef.current = () => {
      attachShadowObserver();
    };
    onSafeAreaUpdatedDuringBootRef.current = () => {
      if (settled) return;
      cancelScheduledReady();
      lastDispatchedSafeAreaKey = `${safeAreaRef.current.safeAreaTop}:${safeAreaRef.current.safeAreaBottom}`;
      attachShadowObserver();
    };

    const handleError = (evt: Event) => {
      markError(extractLynxError(evt));
    };

    el.addEventListener('error', handleError);
    attachShadowObserver();

    pollTimer = window.setInterval(() => {
      attachShadowObserver();
    }, 50);

    fallbackTimer = window.setTimeout(() => {
      if (!settled && el.shadowRoot) {
        markReady();
      }
    }, 2600);

    return () => {
      checkReadyRef.current = null;
      onSafeAreaUpdatedDuringBootRef.current = null;
      el.removeEventListener('error', handleError);
      observer?.disconnect();
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
      if (btsFallbackTimer !== null) window.clearTimeout(btsFallbackTimer);
      if (overlayUnmountTimer !== null) window.clearTimeout(overlayUnmountTimer);
      cancelScheduledReady();
    };
  }, [reloadKey, initialProps.nativeSplash]);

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
    syncAndroidCanGoBack();
  }, [syncAndroidCanGoBack]);

  const handleCloseMediaViewer = useCallback(() => {
    mediaViewerStateRef.current = null;
    setMediaViewerState(null);
    syncAndroidCanGoBack();
  }, [syncAndroidCanGoBack]);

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
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.downloadFile === 'function') {
      const ok = Boolean(bridge.downloadFile(JSON.stringify(req)));
      return { ok, ...(ok ? {} : { error: 'download_failed' }) };
    }
    return downloadFileInBrowser(req);
  }, []);

  const handleReload = () => {
    setReloadKey((prev) => prev + 1);
  };

  const overlayClassName =
    activeTheme === 'light'
      ? 'shell-overlay shell-overlay--light'
      : 'shell-overlay shell-overlay--dark';
  const activeCanvas = PRESET_CANVAS[activePreset] ?? PRESET_CANVAS['apple-glass'];
  const activeSurfaceStyle = {
    backgroundColor: activeTheme === 'light' ? activeCanvas.light : activeCanvas.dark,
    color: activeTheme === 'light' ? activeCanvas.fgLight : activeCanvas.fgDark,
  };

  return (
    <div
      className={activeTheme === 'light' ? 'shell-root shell-root--light' : 'shell-root shell-root--dark'}
      style={activeSurfaceStyle}
    >
      <lynx-view
        key={reloadKey}
        ref={lynxViewRef}
        url={BUNDLE_URL}
        global-props={initialPropsJson}
        transform-vw=""
        transform-vh=""
        style={{
          width: '100%',
          minWidth: '100%',
          height: '100%',
          display: 'flex',
        }}
      />

      <WinterSnowfallOverlay
        enabled={snowfallEnabled && shellState === 'ready'}
        theme={activeTheme}
        containerMode="viewport"
      />

      {overlayMounted && shellState !== 'error' && (
        <div
          className={
            shellState === 'ready'
              ? `${overlayClassName} shell-overlay--hidden`
              : overlayClassName
          }
          style={activeSurfaceStyle}
          role="status"
          aria-live="polite"
        >
          <div className="shell-logo-badge">
            <BrandMarkSvg theme={activeTheme} />
          </div>
          <h1 className="shell-wordmark">
            Code <span className="shell-wordmark-amp">&amp;</span> Cafe
          </h1>
          <p className="shell-tagline">Brewing Ideas. Building Futures.</p>
          <div className="shell-spinner" aria-hidden="true" />
        </div>
      )}

      {shellState === 'error' && (
        <div className={overlayClassName} style={activeSurfaceStyle} role="alert">
          <div className="shell-logo-badge">
            <BrandMarkSvg theme={activeTheme} />
          </div>
          <h2 className="shell-error-title">Unable to load Code &amp; Cafe</h2>
          <p className="shell-error-message">
            {errorMessage || 'An unexpected error occurred while starting the app.'}
          </p>
          <button type="button" className="shell-reload-btn" onClick={handleReload}>
            Reload
          </button>
        </div>
      )}

      <MediaViewerOverlay
        state={mediaViewerState}
        onClose={handleCloseMediaViewer}
        onDownload={handleDownloadMediaItem}
        containerMode="viewport"
        safeAreaTop={safeAreaInsets.safeAreaTop}
        safeAreaBottom={safeAreaInsets.safeAreaBottom}
      />

      <LiveKitCallOverlay
        session={callSession}
        minimized={callMinimized}
        onMinimizedChange={setCallMinimized}
        onSessionState={handleCallSessionState}
        onActionRequested={handleCallActionRequested}
        onCloseOverlay={handleCloseCallOverlay}
        getAndroidBridge={getAndroidBridge}
        containerMode="viewport"
        safeAreaTop={safeAreaInsets.safeAreaTop}
        safeAreaBottom={safeAreaInsets.safeAreaBottom}
      />
    </div>
  );
}

export default App;
