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
        d="M 17.5 18 L 5.5 32 L 17.5 46"
        stroke="#f8fafc"
        strokeWidth="5.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 46.5 18 L 58.5 32 L 46.5 46"
        stroke="#cbd5e1"
        strokeWidth="5.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 36.7 14.37 C 30.92 13.65 26.45 20.47 23.49 29.07 C 20.53 37.67 19.85 45.79 24.85 48.79 C 24.73 42.51 26.72 36.74 30.77 31.58 C 34.82 26.41 36.81 20.65 36.7 14.37 Z"
        fill="#f6be7a"
      />
      <path
        d="M 39.15 15.21 C 44.15 18.21 43.47 26.33 40.51 34.93 C 37.55 43.53 33.08 50.35 27.3 49.63 C 27.19 43.35 29.18 37.59 33.23 32.42 C 37.28 27.26 39.27 21.49 39.15 15.21 Z"
        fill="#d98334"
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
