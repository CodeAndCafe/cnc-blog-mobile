import { useEffect, useRef, useState } from 'react';
import type { LynxViewElement } from '@lynx-js/web-core/client';

type ViewportMode = 'mobile' | 'fullscreen';
type BundleStatus = 'loading' | 'ready' | 'error';

const BUNDLE_PATH = '/main.web.bundle';

export function App() {
  const [mode, setMode] = useState<ViewportMode>('mobile');
  const [status, setStatus] = useState<BundleStatus>('loading');
  const [statusDetail, setStatusDetail] = useState<string>('Mounting main.web.bundle…');
  const [reloadKey, setReloadKey] = useState<number>(0);
  const lynxViewRef = useRef<LynxViewElement | null>(null);

  useEffect(() => {
    const el = lynxViewRef.current;
    if (!el) {
      return;
    }

    setStatus('loading');
    setStatusDetail('Loading /main.web.bundle…');

    const handleError = (evt: Event) => {
      const detail = (evt as CustomEvent<{ message?: string }>).detail;
      setStatus('error');
      setStatusDetail(
        detail?.message || 'Failed to load /main.web.bundle — run `npm run build` first.',
      );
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
      .catch(() => {
        if (cancelled) return;
        setStatus('ready');
        setStatusDetail('main.web.bundle');
      });

    return () => {
      cancelled = true;
      el.removeEventListener('error', handleError);
    };
  }, [reloadKey]);

  const handleReload = () => {
    setReloadKey((k) => k + 1);
  };

  return (
    <div className="preview-root">
      <header className="preview-header">
        <div className="preview-brand">
          <span className="preview-dot" />
          <span className="preview-title">CNC Blog Mobile</span>
          <span className="preview-badge">Lynx Web Preview</span>
        </div>

        <div className="preview-status-group">
          <span className={`preview-status preview-status--${status}`}>
            <span className="preview-status-dot" />
            <span>{statusDetail}</span>
          </span>

          <span className="preview-proxy-pill">Proxy → :3001</span>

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

          <div className="lynx-viewport">
            <lynx-view
              key={reloadKey}
              ref={lynxViewRef}
              url={BUNDLE_PATH}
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
