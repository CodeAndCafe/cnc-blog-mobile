import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { LynxViewElement } from '@lynx-js/web-core/client';

type ThemeMode = 'dark' | 'light';
type LocaleCode = 'en' | 'vi' | 'ja';
type ShellState = 'loading' | 'ready' | 'error';

type AndroidGlobalProps = {
  apiBaseUrl: string;
  token?: string;
  userId?: string;
  theme: ThemeMode;
  locale: LocaleCode;
  platform: 'android';
  ssoSupported: boolean;
  safeAreaTop: number;
  safeAreaBottom: number;
};

const DEFAULT_API_BASE_URL = 'https://api.codeandcafe.com';
const MOBILE_PREFIX = '/_mobile/';
const BUNDLE_URL = '/_mobile/main.web.bundle';
const STORAGE_PREFIX = 'codeandcafe_mobile_';
const ALLOWED_STORAGE_KEYS = new Set(['token', 'userId', 'theme', 'locale']);

function normalizeTheme(raw: unknown): ThemeMode {
  return raw === 'light' ? 'light' : 'dark';
}

function normalizeLocale(raw: unknown): LocaleCode {
  if (raw === 'vi' || raw === 'ja') return raw;
  return 'en';
}

function applyDocumentTheme(theme: ThemeMode): void {
  const bg = theme === 'light' ? '#ffffff' : '#090d1f';
  document.documentElement.style.backgroundColor = bg;
  document.body.style.backgroundColor = bg;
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
  const bridge = window.AndroidBridge;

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
      theme: fallbackStorageGet('theme'),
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
  const theme = normalizeTheme(raw.theme);
  const locale = normalizeLocale(raw.locale);
  const ssoSupported = typeof raw.ssoSupported === 'boolean' ? raw.ssoSupported : true;
  const safeAreaTop = typeof raw.safeAreaTop === 'number' && Number.isFinite(raw.safeAreaTop)
    ? raw.safeAreaTop
    : 0;
  const safeAreaBottom =
    typeof raw.safeAreaBottom === 'number' && Number.isFinite(raw.safeAreaBottom)
      ? raw.safeAreaBottom
      : 0;

  return {
    apiBaseUrl,
    ...(token ? { token } : {}),
    ...(userId ? { userId } : {}),
    theme,
    locale,
    platform: 'android',
    ssoSupported,
    safeAreaTop,
    safeAreaBottom,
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

function BrandMarkSvg() {
  return (
    <svg width="46" height="46" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path
        d="M 16.3 22.8 C 14 19.7 18.3 17.1 16.1 13.6"
        stroke="#f59e0b"
        strokeWidth="2.7"
        strokeLinecap="round"
      />
      <path
        d="M 36.7 22.8 C 34.4 19.7 38.7 17.1 36.5 13.6"
        stroke="#f59e0b"
        strokeWidth="2.7"
        strokeLinecap="round"
      />
      <path
        d="M 23.21 5.21 C 20.93 6.1 20.29 9.52 21.68 12.95 C 23.06 16.38 25.9 18.4 28.16 17.45 C 27.92 13.17 22.85 9.73 23.21 5.21 Z"
        fill="#f59e0b"
      />
      <path
        d="M 29.79 16.79 C 32.07 15.9 32.71 12.48 31.32 9.05 C 29.94 5.62 27.1 3.6 24.84 4.55 C 25.08 8.83 30.15 12.27 29.79 16.79 Z"
        fill="#fbbf24"
      />
      <path
        d="M 43.3 29 L 47.7 29 C 52.3 29 55.5 32.1 55.5 36.6 C 55.5 41.1 52.3 44.2 47.5 44.2 L 40.7 44.2 L 42.1 40.3 L 47.3 40.3 C 49.8 40.3 51.5 38.8 51.5 36.6 C 51.5 34.4 49.8 32.9 47.3 32.9 L 43.3 32.9 Z"
        fill="#e2e8f0"
      />
      <path
        d="M 11.7 25.8 L 41.3 25.8 Q 44.5 25.8 44.5 29 L 44.5 36 C 44.5 47.2 37.3 53.8 26.5 53.8 C 15.7 53.8 8.5 47.2 8.5 36 L 8.5 29 Q 8.5 25.8 11.7 25.8 Z M 14.74 38.6 L 19.74 33.8 A 1.38 1.38 0 0 1 21.66 35.8 L 17.69 39.6 L 21.66 43.4 A 1.38 1.38 0 0 1 19.74 45.4 L 14.74 40.6 A 1.38 1.38 0 0 1 14.74 38.6 Z M 30.04 33.97 L 25.44 46.17 A 1.32 1.32 0 0 1 22.96 45.23 L 27.56 33.03 A 1.32 1.32 0 0 1 30.04 33.97 Z M 38.26 40.6 L 33.26 45.4 A 1.38 1.38 0 0 1 31.34 43.4 L 35.31 39.6 L 31.34 35.8 A 1.38 1.38 0 0 1 33.26 33.8 L 38.26 38.6 A 1.38 1.38 0 0 1 38.26 40.6 Z"
        fill="#ffffff"
        fillRule="evenodd"
      />
      <rect x="12.5" y="56.6" width="28" height="3.4" rx="1.7" fill="#a78bfa" />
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

  useLayoutEffect(() => {
    applyDocumentTheme(initialProps.theme);
  }, [initialProps.theme]);

  const handleNativeModulesCall = useCallback(
    (name: string, data: Record<string, unknown> | undefined, moduleName: string) => {
      if (moduleName !== 'bridge') return undefined;

      const bridge = window.AndroidBridge;

      switch (name) {
        case 'storage.set': {
          const key = typeof data?.key === 'string' ? data.key : '';
          const value = typeof data?.value === 'string' ? data.value : String(data?.value ?? '');
          if (!key) return { ok: false };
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

        case 'nav.canGoBack': {
          const canGoBack = Boolean(data?.canGoBack);
          if (bridge && typeof bridge.setCanGoBack === 'function') {
            bridge.setCanGoBack(canGoBack);
          }
          return { ok: true };
        }

        case 'theme.set': {
          const nextTheme = normalizeTheme(data?.theme);
          applyDocumentTheme(nextTheme);
          if (bridge && typeof bridge.setTheme === 'function') {
            bridge.setTheme(nextTheme);
          } else {
            fallbackStorageSet('theme', nextTheme);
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

    window.__cncAndroidBack = () => {
      lynxViewRef.current?.sendGlobalEvent('androidBack', []);
    };
    window.__cncSsoSession = (token: string, userId: string) => {
      lynxViewRef.current?.sendGlobalEvent('ssoSession', [{ token, userId }]);
    };

    return () => {
      delete window.__cncAndroidBack;
      delete window.__cncSsoSession;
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

  return (
    <div className="shell-root">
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
          display: 'block',
        }}
      />

      {shellState === 'loading' && (
        <div className="shell-overlay" role="status" aria-live="polite">
          <div className="shell-logo-badge">
            <BrandMarkSvg />
          </div>
          <h1 className="shell-wordmark">
            Code <span className="shell-wordmark-amp">&amp;</span> Cafe
          </h1>
          <p className="shell-tagline">Brewing Ideas. Building Futures.</p>
          <div className="shell-spinner" aria-hidden="true" />
        </div>
      )}

      {shellState === 'error' && (
        <div className="shell-overlay" role="alert">
          <div className="shell-logo-badge">
            <BrandMarkSvg />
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
