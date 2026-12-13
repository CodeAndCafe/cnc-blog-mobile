import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { LynxViewElement } from '@lynx-js/web-core/client';
import type { NativeAndroidBridge } from './lynx-view';

type ThemeMode = 'dark' | 'light';
type ThemePreference = 'system' | 'dark' | 'light';
type ThemePresetId =
  | 'apple-glass'
  | 'espresso-roast'
  | 'cyber-indigo'
  | 'matcha-zen'
  | 'nordic-aurora'
  | 'rose-noir';
type LocaleCode = 'en' | 'vi' | 'ja';
type ShellState = 'loading' | 'ready' | 'error';

interface ExtendedAndroidBridge extends NativeAndroidBridge {
  setThemePreference?: (pref: string) => void;
  setThemePreset?: (preset: string) => void;
  openExternalUrl?: (url: string) => boolean;
  shareText?: (title: string, text: string, url: string) => boolean;
  copyToClipboard?: (text: string) => boolean;
}

declare global {
  interface Window {
    __cncSystemThemeChanged?: (theme: ThemeMode) => void;
    __cncSafeAreaInsets?: (top: number, bottom: number) => void;
    __cncImeInsets?: (imeBottomDp: number, imeVisible: boolean) => void;
  }
}

type AndroidGlobalProps = {
  apiBaseUrl: string;
  token?: string;
  userId?: string;
  theme: ThemeMode;
  themePreference: ThemePreference;
  themePreset: ThemePresetId;
  systemTheme: ThemeMode;
  locale: LocaleCode;
  platform: 'android';
  ssoSupported: boolean;
  safeAreaTop: number;
  safeAreaBottom: number;
  reduceTransparency: boolean;
  reduceMotion: boolean;
  moreContrast: boolean;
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
const ALLOWED_STORAGE_KEYS = new Set(['token', 'userId', 'theme', 'themePreset', 'locale']);

const PRESET_CANVAS: Record<ThemePresetId, { light: string; dark: string; fgLight: string; fgDark: string }> = {
  'apple-glass': { light: '#f2f2f7', dark: '#07080c', fgLight: '#1c1c1e', fgDark: '#f5f5f7' },
  'espresso-roast': { light: '#f6f1ea', dark: '#110d0b', fgLight: '#261b14', fgDark: '#f5ede4' },
  'cyber-indigo': { light: '#f4f5fb', dark: '#090d1f', fgLight: '#111322', fgDark: '#f4f6ff' },
  'matcha-zen': { light: '#f2f5f0', dark: '#0b120e', fgLight: '#19241b', fgDark: '#ecf4ee' },
  'nordic-aurora': { light: '#eef3f8', dark: '#0c131d', fgLight: '#14202e', fgDark: '#edf4fb' },
  'rose-noir': { light: '#faf2f4', dark: '#141019', fgLight: '#281820', fgDark: '#f7eef3' },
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
      themePreference: fallbackStorageGet('theme'),
      themePreset: fallbackStorageGet('themePreset'),
      locale: fallbackStorageGet('locale'),
    };
  }

  const apiBaseUrl =
    typeof raw.apiBaseUrl === 'string' && raw.apiBaseUrl.trim().length > 0
      ? raw.apiBaseUrl.trim().replace(/\/+$/, '')
      : DEFAULT_API_BASE_URL;
  const token = typeof raw.token === 'string' && raw.token.trim().length > 0 ? raw.token : undefined;
  const userId =
    typeof raw.userId === 'string' && raw.userId.trim().length > 0 ? raw.userId : undefined;

  const systemTheme: ThemeMode =
    raw.systemTheme === 'light' || raw.systemTheme === 'dark'
      ? raw.systemTheme
      : detectSystemTheme();
  const themePreference = normalizeThemePreference(raw.themePreference ?? raw.theme);
  const themePreset = normalizeThemePreset(raw.themePreset);
  const theme = resolveTheme(themePreference, systemTheme);
  const locale = normalizeLocale(raw.locale);
  const ssoSupported = typeof raw.ssoSupported === 'boolean' ? raw.ssoSupported : true;
  const safeAreaTop =
    typeof raw.safeAreaTop === 'number' && Number.isFinite(raw.safeAreaTop) ? raw.safeAreaTop : 0;
  const safeAreaBottom =
    typeof raw.safeAreaBottom === 'number' && Number.isFinite(raw.safeAreaBottom)
      ? raw.safeAreaBottom
      : 0;

  return {
    apiBaseUrl,
    ...(token ? { token } : {}),
    ...(userId ? { userId } : {}),
    theme,
    themePreference,
    themePreset,
    systemTheme,
    locale,
    platform: 'android',
    ssoSupported,
    safeAreaTop,
    safeAreaBottom,
    ...detectA11yFlags(),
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
  const [errorMessage, setErrorMessage] = useState<string>('');
  const lynxViewRef = useRef<LynxViewElement | null>(null);

  const initialProps = useMemo(() => readInitialGlobalProps(), [reloadKey]);
  const initialPropsJson = useMemo(() => JSON.stringify(initialProps), [initialProps]);
  const [activeTheme, setActiveTheme] = useState<ThemeMode>(initialProps.theme);
  const themePreferenceRef = useRef<ThemePreference>(initialProps.themePreference);
  const themePresetRef = useRef<ThemePresetId>(initialProps.themePreset);
  const systemThemeRef = useRef<ThemeMode>(initialProps.systemTheme);
  const safeAreaRef = useRef<{ safeAreaTop: number; safeAreaBottom: number }>({
    safeAreaTop: initialProps.safeAreaTop,
    safeAreaBottom: initialProps.safeAreaBottom,
  });
  const imeInsetsRef = useRef<{ imeBottom: number; imeVisible: boolean }>({
    imeBottom: 0,
    imeVisible: false,
  });
  const lastViewportHeightRef = useRef<number>(0);

  useLayoutEffect(() => {
    themePreferenceRef.current = initialProps.themePreference;
    themePresetRef.current = initialProps.themePreset;
    systemThemeRef.current = initialProps.systemTheme;
    safeAreaRef.current = {
      safeAreaTop: initialProps.safeAreaTop,
      safeAreaBottom: initialProps.safeAreaBottom,
    };
    setActiveTheme(initialProps.theme);
    applyDocumentTheme(initialProps.theme, initialProps.themePreset);
  }, [
    initialProps.theme,
    initialProps.themePreference,
    initialProps.themePreset,
    initialProps.systemTheme,
    initialProps.safeAreaTop,
    initialProps.safeAreaBottom,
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
            const resolved = resolveTheme(themePreferenceRef.current, systemThemeRef.current);
            applyDocumentTheme(resolved, preset);
          }
          if (bridge && typeof bridge.setStorage === 'function') {
            bridge.setStorage(key, value);
          } else {
            fallbackStorageSet(key, value);
          }
          return { ok: true };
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
          const canGoBack = Boolean(data?.canGoBack);
          if (bridge && typeof bridge.setCanGoBack === 'function') {
            bridge.setCanGoBack(canGoBack);
          }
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

        default:
          return undefined;
      }
    },
    [],
  );

  useLayoutEffect(() => {
    const el = lynxViewRef.current;
    if (!el) return;

    el.globalProps = initialProps;
    el.onNativeModulesCall = handleNativeModulesCall;
    el.resolveResource = (src: string) => resolveMobileResource(src, initialProps.apiBaseUrl);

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
      lynxViewRef.current?.sendGlobalEvent('androidBack', []);
    };
    window.__cncSsoSession = (token: string, userId: string) => {
      lynxViewRef.current?.sendGlobalEvent('ssoSession', [{ token, userId }]);
    };
    window.__cncSystemThemeChanged = (nextSystemTheme: ThemeMode) => {
      dispatchSystemTheme(nextSystemTheme);
    };
    window.__cncSafeAreaInsets = (top: number, bottom: number) => {
      const safeAreaTop = typeof top === 'number' && Number.isFinite(top) && top >= 0 ? top : 0;
      const safeAreaBottom =
        typeof bottom === 'number' && Number.isFinite(bottom) && bottom >= 0 ? bottom : 0;
      safeAreaRef.current = { safeAreaTop, safeAreaBottom };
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

    lastViewportHeightRef.current = measureHostViewportHeight();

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
      if (nextHeight <= 0 || nextHeight === lastViewportHeightRef.current) {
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

    return () => {
      delete window.__cncAndroidBack;
      delete window.__cncSsoSession;
      delete window.__cncSystemThemeChanged;
      delete window.__cncSafeAreaInsets;
      delete window.__cncImeInsets;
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

    setShellState('loading');
    setErrorMessage('');

    let settled = false;
    let observer: MutationObserver | null = null;
    let pollTimer: number | null = null;
    let fallbackTimer: number | null = null;

    const markReady = () => {
      if (settled) return;
      settled = true;
      setShellState('ready');
      lynxViewRef.current?.sendGlobalEvent('safeAreaInsetsChanged', [safeAreaRef.current]);
      if (imeInsetsRef.current.imeVisible || imeInsetsRef.current.imeBottom > 0) {
        lynxViewRef.current?.sendGlobalEvent('imeInsetsChanged', [
          {
            ...imeInsetsRef.current,
            viewportHeight: lastViewportHeightRef.current,
          },
        ]);
      }
      observer?.disconnect();
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
    };

    const markError = (msg: string) => {
      settled = true;
      setErrorMessage(msg);
      setShellState('error');
      observer?.disconnect();
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
    };

    const hasRenderedContent = (): boolean => {
      const sr = el.shadowRoot;
      if (!sr) return false;
      const page = sr.querySelector('[part="page"]');
      if (page && page.childNodes.length > 0) return true;
      return sr.children.length > 2;
    };

    const attachShadowObserver = () => {
      if (settled) return;
      if (hasRenderedContent()) {
        markReady();
        return;
      }
      if (el.shadowRoot && !observer) {
        observer = new MutationObserver(() => {
          if (hasRenderedContent()) {
            markReady();
          }
        });
        observer.observe(el.shadowRoot, { childList: true, subtree: true });
      }
    };

    const handleError = (evt: Event) => {
      markError(extractLynxError(evt));
    };

    el.addEventListener('error', handleError);
    attachShadowObserver();

    pollTimer = window.setInterval(() => {
      attachShadowObserver();
    }, 60);

    fallbackTimer = window.setTimeout(() => {
      if (!settled && el.shadowRoot) {
        markReady();
      }
    }, 2500);

    return () => {
      el.removeEventListener('error', handleError);
      observer?.disconnect();
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
    };
  }, [reloadKey]);

  const handleReload = () => {
    setReloadKey((prev) => prev + 1);
  };

  const overlayClassName =
    activeTheme === 'light'
      ? 'shell-overlay shell-overlay--light'
      : 'shell-overlay shell-overlay--dark';

  return (
    <div className={activeTheme === 'light' ? 'shell-root shell-root--light' : 'shell-root shell-root--dark'}>
      <lynx-view
        key={reloadKey}
        ref={lynxViewRef}
        url={BUNDLE_URL}
        global-props={initialPropsJson}
        transform-vw=""
        transform-vh=""
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
        }}
      />

      {shellState === 'loading' && (
        <div className={overlayClassName} role="status" aria-live="polite">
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
        <div className={overlayClassName} role="alert">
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
    </div>
  );
}

export default App;
