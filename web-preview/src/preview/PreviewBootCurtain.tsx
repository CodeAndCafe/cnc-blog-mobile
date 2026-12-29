import type { CSSProperties } from 'react';
import { BrandMarkSvg } from '../../../android-web-shell/src/shell/BrandMarkSvg';
import type { ThemeMode } from '../../../android-web-shell/src/shell/shellTypes';
import type { BundleStatus } from './previewBoot';

export function PreviewBootCurtain({
  status,
  curtainMounted,
  viewportReady,
  activeTheme,
  surfaceStyle,
  statusDetail,
  onReload,
}: {
  status: BundleStatus;
  curtainMounted: boolean;
  viewportReady: boolean;
  activeTheme: ThemeMode;
  surfaceStyle: CSSProperties;
  statusDetail: string;
  onReload: () => void;
}) {
  const baseClass =
    activeTheme === 'light'
      ? 'preview-viewport-curtain preview-viewport-curtain--light'
      : 'preview-viewport-curtain preview-viewport-curtain--dark';

  if (status === 'error') {
    return (
      <div className={baseClass} style={surfaceStyle} role="alert">
        <div className="preview-curtain-badge">
          <BrandMarkSvg theme={activeTheme} />
        </div>
        <h2 className="preview-curtain-error-title">Unable to load Code &amp; Cafe</h2>
        <p className="preview-curtain-error-message">{statusDetail}</p>
        <button type="button" className="preview-btn preview-btn--primary" onClick={onReload}>
          Reload
        </button>
      </div>
    );
  }

  if (!curtainMounted) {
    return null;
  }

  return (
    <div
      className={
        viewportReady ? `${baseClass} preview-viewport-curtain--hidden` : baseClass
      }
      style={surfaceStyle}
      role="status"
      aria-live="polite"
    >
      <div className="preview-curtain-badge">
        <BrandMarkSvg theme={activeTheme} />
      </div>
      <h1 className="preview-curtain-wordmark">
        Code <span className="preview-curtain-amp">&amp;</span> Cafe
      </h1>
      <p className="preview-curtain-tagline">Brewing Ideas. Building Futures.</p>
      <div className="preview-curtain-spinner" aria-hidden="true" />
    </div>
  );
}
