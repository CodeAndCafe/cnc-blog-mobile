import type { CSSProperties } from 'react';
import { BrandMarkSvg } from './BrandMarkSvg';
import type { ShellState, ThemeMode } from './shellTypes';

export function ShellSplashAndErrorOverlays({
  shellState,
  overlayMounted,
  activeTheme,
  activeSurfaceStyle,
  errorMessage,
  onReload,
}: {
  shellState: ShellState;
  overlayMounted: boolean;
  activeTheme: ThemeMode;
  activeSurfaceStyle: CSSProperties;
  errorMessage: string;
  onReload: () => void;
}) {
  const overlayClassName =
    activeTheme === 'light'
      ? 'shell-overlay shell-overlay--light'
      : 'shell-overlay shell-overlay--dark';

  return (
    <>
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
          <button type="button" className="shell-reload-btn" onClick={onReload}>
            Reload
          </button>
        </div>
      )}
    </>
  );
}
