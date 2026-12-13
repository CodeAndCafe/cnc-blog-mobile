import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { LynxViewElement } from '@lynx-js/web-core/client';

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
  | 'rose-noir';
type LocaleCode = 'en' | 'vi' | 'ja';

type HostGlobalProps = {
  apiBaseUrl?: string;
  token?: string;
  userId?: string;
  theme: ThemeMode;
  themePreference: ThemePreference;
  themePreset: ThemePresetId;
  systemTheme: ThemeMode;
  locale: LocaleCode;
  platform: 'web-preview';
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

const BUNDLE_PATH = '/main.web.bundle';
const STORAGE_PREFIX = 'codeandcafe_mobile_';
const ALLOWED_STORAGE_KEYS = new Set(['token', 'userId', 'theme', 'themePreset', 'locale']);

const PRESET_CANVAS: Record<ThemePresetId, { light: string; dark: string }> = {
  'apple-glass': { light: '#f2f2f7', dark: '#07080c' },
  'espresso-roast': { light: '#f6f1ea', dark: '#110d0b' },
  'cyber-indigo': { light: '#f4f5fb', dark: '#090d1f' },
  'matcha-zen': { light: '#f2f5f0', dark: '#0b120e' },
  'nordic-aurora': { light: '#eef3f8', dark: '#0c131d' },
  'rose-noir': { light: '#faf2f4', dark: '#141019' },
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

function readInitialGlobalProps(): HostGlobalProps {
  const sso = consumeSsoQueryParams();
  const token = sso.token ?? safeGetStorage('token');
  const userId = sso.userId ?? safeGetStorage('userId');
  const systemTheme = detectSystemTheme();
  const themePreference = normalizeThemePreference(safeGetStorage('theme'));
  const themePreset = normalizeThemePreset(safeGetStorage('themePreset'));
  const theme = resolveTheme(themePreference, systemTheme);
  const locale = normalizeLocale(safeGetStorage('locale'));
  const host = window.location.hostname;
  const isLocalDev = host === 'localhost' || host === '127.0.0.1';

  return {
    ...(isLocalDev ? {} : { apiBaseUrl: 'https://api.codeandcafe.com' }),
    ...(token ? { token } : {}),
    ...(userId ? { userId } : {}),
    theme,
    themePreference,
    themePreset,
    systemTheme,
    locale,
    platform: 'web-preview',
    ssoSupported: true,
    safeAreaTop: 0,
    safeAreaBottom: 0,
    ...detectA11yFlags(),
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

  const initialProps = useMemo(() => readInitialGlobalProps(), [reloadKey]);
  const initialPropsJson = useMemo(() => JSON.stringify(initialProps), [initialProps]);
  const [viewportTheme, setViewportTheme] = useState<ThemeMode>(initialProps.theme);
  const [viewportPreset, setViewportPreset] = useState<ThemePresetId>(initialProps.themePreset);
  const themePreferenceRef = useRef<ThemePreference>(initialProps.themePreference);
  const systemThemeRef = useRef<ThemeMode>(initialProps.systemTheme);
  const imeInsetsRef = useRef<{ imeBottom: number; imeVisible: boolean }>({
    imeBottom: 0,
    imeVisible: false,
  });
  const lastViewportHeightRef = useRef<number>(0);

  useLayoutEffect(() => {
    themePreferenceRef.current = initialProps.themePreference;
    systemThemeRef.current = initialProps.systemTheme;
    setViewportTheme(initialProps.theme);
    setViewportPreset(initialProps.themePreset);
  }, [initialProps.theme, initialProps.themePreference, initialProps.themePreset, initialProps.systemTheme]);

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
            }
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
          setCanGoBack(Boolean(data?.canGoBack));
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

    const dispatchSystemTheme = (resolvedSystemTheme: ThemeMode) => {
      const normalized = normalizeThemeMode(resolvedSystemTheme);
      systemThemeRef.current = normalized;
      if (themePreferenceRef.current === 'system') {
        setViewportTheme(normalized);
      }
      lynxViewRef.current?.sendGlobalEvent('systemThemeChanged', [{ theme: normalized }]);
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
      // Ignore matchMedia errors.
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
    };
  }, [reloadKey]);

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
