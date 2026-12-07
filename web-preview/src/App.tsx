import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { LynxViewElement } from '@lynx-js/web-core/client';

type ViewportMode = 'mobile' | 'fullscreen';
type BundleStatus = 'loading' | 'ready' | 'error';
type ThemeMode = 'dark' | 'light';
type LocaleCode = 'en' | 'vi' | 'ja';

type HostGlobalProps = {
  apiBaseUrl?: string;
  token?: string;
  userId?: string;
  theme: ThemeMode;
  locale: LocaleCode;
  platform: 'web-preview';
  ssoSupported: boolean;
  safeAreaTop: number;
  safeAreaBottom: number;
};

const BUNDLE_PATH = '/main.web.bundle';
const STORAGE_PREFIX = 'codeandcafe_mobile_';
const ALLOWED_STORAGE_KEYS = new Set(['token', 'userId', 'theme', 'locale']);

declare global {
  interface Window {
    __cncAndroidBack?: () => void;
    __cncSsoSession?: (token: string, userId: string) => void;
  }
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

function normalizeTheme(raw?: string): ThemeMode {
  return raw === 'light' ? 'light' : 'dark';
}

function normalizeLocale(raw?: string): LocaleCode {
  if (raw === 'vi' || raw === 'ja') return raw;
  return 'en';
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

function readInitialGlobalProps(): HostGlobalProps {
  const sso = consumeSsoQueryParams();
  const token = sso.token ?? safeGetStorage('token');
  const userId = sso.userId ?? safeGetStorage('userId');
  const theme = normalizeTheme(safeGetStorage('theme'));
  const locale = normalizeLocale(safeGetStorage('locale'));
  const host = window.location.hostname;
  const isLocalDev = host === 'localhost' || host === '127.0.0.1';

  return {
    ...(isLocalDev ? {} : { apiBaseUrl: 'https://api.codeandcafe.com' }),
    ...(token ? { token } : {}),
    ...(userId ? { userId } : {}),
    theme,
    locale,
    platform: 'web-preview',
    ssoSupported: true,
    safeAreaTop: 0,
    safeAreaBottom: 0,
  };
}

function extractErrorMessage(evt: Event): string {
  const detail = (evt as CustomEvent<{ message?: string; error?: unknown }>).detail;
  if (typeof detail?.message === 'string' && detail.message.trim()) {
    return detail.message;
  }
  if (detail?.error instanceof Error && detail.error.message) {
    return detail.error.message;
  }
  if (typeof detail?.error === 'string' && detail.error.trim()) {
    return detail.error;
  }
  return 'Failed to load /main.web.bundle — run `npm run build` first.';
}

export function App() {
  const [mode, setMode] = useState<ViewportMode>('mobile');
  const [status, setStatus] = useState<BundleStatus>('loading');
  const [statusDetail, setStatusDetail] = useState<string>('Mounting main.web.bundle…');
  const [reloadKey, setReloadKey] = useState<number>(0);
  const [canGoBack, setCanGoBack] = useState<boolean>(false);
  const [viewportTheme, setViewportTheme] = useState<ThemeMode>(() =>
    normalizeTheme(safeGetStorage('theme')),
  );
  const lynxViewRef = useRef<LynxViewElement | null>(null);

  const initialProps = useMemo(() => readInitialGlobalProps(), [reloadKey]);
  const initialPropsJson = useMemo(() => JSON.stringify(initialProps), [initialProps]);

  const handleNativeModulesCall = useCallback(
    (name: string, data: Record<string, unknown> | undefined, moduleName: string) => {
      if (moduleName !== 'bridge') return undefined;

      switch (name) {
        case 'storage.set': {
          const key = typeof data?.key === 'string' ? data.key : '';
          const value = typeof data?.value === 'string' ? data.value : String(data?.value ?? '');
          if (key) {
            safeSetStorage(key, value);
          }
          return { ok: true };
        }
        case 'storage.remove': {
          const key = typeof data?.key === 'string' ? data.key : '';
          if (key) {
            safeRemoveStorage(key);
          }
          return { ok: true };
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
        case 'nav.canGoBack': {
          setCanGoBack(Boolean(data?.canGoBack));
          return { ok: true };
        }
        case 'theme.set': {
          const nextTheme = normalizeTheme(typeof data?.theme === 'string' ? data.theme : undefined);
          safeSetStorage('theme', nextTheme);
          setViewportTheme(nextTheme);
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

    window.__cncAndroidBack = () => {
      lynxViewRef.current?.sendGlobalEvent('androidBack', []);
    };
    window.__cncSsoSession = (token: string, userId: string) => {
      safeSetStorage('token', token);
      if (userId) {
        safeSetStorage('userId', userId);
      }
      lynxViewRef.current?.sendGlobalEvent('ssoSession', [{ token, userId }]);
    };

    return () => {
      delete window.__cncAndroidBack;
      delete window.__cncSsoSession;
    };
  }, [initialProps, handleNativeModulesCall, reloadKey]);

  useEffect(() => {
    const el = lynxViewRef.current;
    if (!el) {
      return;
    }

    setStatus('loading');
    setStatusDetail('Loading /main.web.bundle…');

    const handleError = (evt: Event) => {
      setStatus('error');
      setStatusDetail(extractErrorMessage(evt));
    };

    el.addEventListener('error', handleError);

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
          setStatusDetail(`HTTP ${res.status} loading /main.web.bundle — run npm run build`);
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
    };
  }, [reloadKey]);

  const handleReload = () => {
    setReloadKey((k) => k + 1);
  };

  const handleSimulateBack = () => {
    window.__cncAndroidBack?.();
  };

  return (
    <div className="preview-root">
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
            style={{ backgroundColor: viewportTheme === 'light' ? '#ffffff' : '#090d1f' }}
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
                height: '100%',
                display: 'flex',
              }}
            />
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;
