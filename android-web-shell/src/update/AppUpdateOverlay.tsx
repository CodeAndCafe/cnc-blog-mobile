import { useEffect, useState, type CSSProperties } from 'react';
import { formatUpdateSize, type AppUpdateNotice, type UpdateLocale } from './appUpdateNotice';
import { APP_UPDATE_STRINGS } from './appUpdateStrings';
import './AppUpdateOverlay.css';

const TOAST_MS = 3200;
const COLLAPSED_LINES = 2;

export interface AppUpdateOverlayProps {
  notice: AppUpdateNotice;
  locale: UpdateLocale;
  theme: 'dark' | 'light';
  safeAreaBottom: number;
  onUpdate: () => void;
  onLater: () => void;
  onClose: () => void;
}

/** New version card above the tab bar. It never blocks the screen behind it. */
export function AppUpdateOverlay({
  notice,
  locale,
  theme,
  safeAreaBottom,
  onUpdate,
  onLater,
  onClose,
}: AppUpdateOverlayProps) {
  const strings = APP_UPDATE_STRINGS[locale] ?? APP_UPDATE_STRINGS.vi;
  const [expanded, setExpanded] = useState(false);
  const [opened, setOpened] = useState(false);
  const isToast = notice.status !== 'available';

  useEffect(() => {
    setExpanded(false);
    setOpened(false);
  }, [notice.versionCode]);

  useEffect(() => {
    if (!isToast) return;
    const timer = window.setTimeout(onClose, TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [isToast, notice, onClose]);

  const style = { '--update-safe-bottom': `${Math.max(0, safeAreaBottom)}px` } as CSSProperties;
  const layerClass = theme === 'light' ? 'app-update app-update--light' : 'app-update';

  if (isToast) {
    return (
      <div className={layerClass} style={style}>
        <div className="app-update-toast" role="status">
          {notice.status === 'latest' ? strings.latest(notice.installedVersionName) : strings.error}
        </div>
      </div>
    );
  }

  const lines = notice.changelog[locale];
  const visibleLines = expanded ? lines : lines.slice(0, COLLAPSED_LINES);
  const details = [
    notice.installedVersionName ? strings.current(notice.installedVersionName) : '',
    formatUpdateSize(notice.sizeBytes, locale),
  ].filter(Boolean);

  return (
    <div className={layerClass} style={style}>
      <section className="app-update-card" role="dialog" aria-labelledby="app-update-title">
        <div className="app-update-head">
          <span className="app-update-icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 4v11" />
              <path d="m7 10.5 5 5 5-5" />
              <path d="M5 20h14" />
            </svg>
          </span>
          <div className="app-update-heading">
            <h2 id="app-update-title" className="app-update-title">
              {opened ? strings.openedTitle : strings.title(notice.versionName)}
            </h2>
            <p className="app-update-meta">{opened ? strings.openedHint : details.join(' · ')}</p>
          </div>
        </div>

        {!opened && visibleLines.length > 0 && (
          <ul className={expanded ? 'app-update-list app-update-list--all' : 'app-update-list'}>
            {visibleLines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
        {!opened && lines.length > 0 && (
          <button
            type="button"
            className="app-update-more"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
          >
            {expanded ? strings.showLess : strings.showAll}
          </button>
        )}

        <div className="app-update-actions">
          <button
            type="button"
            className="app-update-btn"
            onClick={opened ? onClose : onLater}
          >
            {opened ? strings.close : strings.later}
          </button>
          <button
            type="button"
            className="app-update-btn app-update-btn--primary"
            onClick={() => {
              setOpened(true);
              onUpdate();
            }}
          >
            {opened ? strings.downloadAgain : strings.update}
          </button>
        </div>
      </section>
    </div>
  );
}

export default AppUpdateOverlay;
