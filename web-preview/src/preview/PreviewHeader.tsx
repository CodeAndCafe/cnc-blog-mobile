import type { BundleStatus, ViewportMode } from './previewBoot';

export function PreviewHeader({
  status,
  statusDetail,
  canGoBack,
  mode,
  onSimulateBack,
  onReload,
  onToggleMode,
}: {
  status: BundleStatus;
  statusDetail: string;
  canGoBack: boolean;
  mode: ViewportMode;
  onSimulateBack: () => void;
  onReload: () => void;
  onToggleMode: () => void;
}) {
  return (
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

        <span className="preview-proxy-pill">Proxy -&gt; :3001</span>

        {canGoBack && (
          <button type="button" className="preview-btn" onClick={onSimulateBack}>
            Back
          </button>
        )}

        <button type="button" className="preview-btn" onClick={onReload}>
          Reload
        </button>

        <button
          type="button"
          className="preview-btn preview-btn--primary"
          onClick={onToggleMode}
        >
          {mode === 'mobile' ? 'Full Screen' : 'Mobile Frame (390x844)'}
        </button>
      </div>
    </header>
  );
}
