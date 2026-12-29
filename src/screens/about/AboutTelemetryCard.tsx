import { NavIcon } from '../../components/NavIcons';
import { CODE_AND_CAFE_WEB_URL } from '../../data/aboutTeam';
import type { IAboutResponse, IHealthResponse } from '../../types/models';
import type { TranslateFn } from '../../utils/time';
import { formatUptime } from './aboutFormatters';

export interface AboutTelemetryCardProps {
  t: TranslateFn;
  primaryIconColor: string;
  checking: boolean;
  isOnline: boolean;
  health: IHealthResponse | null;
  about: IAboutResponse | null;
  rttMs: number | null;
  formattedTimestamp: string | null;
  apiBaseInfo: string;
  statusError: string | null;
  onRefreshStatus: () => void;
  onOpenExternalUrl: (url: string) => void;
}

export function AboutTelemetryCard({
  t,
  primaryIconColor,
  checking,
  isOnline,
  health,
  about,
  rttMs,
  formattedTimestamp,
  apiBaseInfo,
  statusError,
  onRefreshStatus,
  onOpenExternalUrl,
}: AboutTelemetryCardProps) {
  if (__MAIN_THREAD__) return null;

  return (
    <view className="card-surface about-status-card">
      <view className="about-status-header">
        <text className="about-card-title">{t('pages.about.statusTitle')}</text>
        <view
          className={
            checking && !isOnline
              ? 'about-status-pill about-status-pill--checking'
              : isOnline
                ? 'about-status-pill about-status-pill--online'
                : 'about-status-pill about-status-pill--offline'
          }
        >
          <view
            className={
              checking && !isOnline
                ? 'about-status-dot about-status-dot--checking'
                : isOnline
                  ? 'about-status-dot about-status-dot--online'
                  : 'about-status-dot about-status-dot--offline'
            }
          />
          <text
            className={
              checking && !isOnline
                ? 'about-status-pill-text about-status-pill-text--checking'
                : isOnline
                  ? 'about-status-pill-text about-status-pill-text--online'
                  : 'about-status-pill-text about-status-pill-text--offline'
            }
          >
            {checking && !isOnline
              ? t('pages.about.statusChecking')
              : isOnline
                ? t('pages.about.statusOnline')
                : t('pages.about.statusOffline')}
          </text>
        </view>
      </view>

      <view className="about-kv-list">
        <view className="about-kv-row">
          <text className="about-kv-label">{t('pages.about.serviceLabel')}</text>
          <text className="about-kv-value">
            {about?.name || (isOnline ? 'Code & Cafe Go API' : '-')}
          </text>
        </view>

        <view className="about-kv-row">
          <text className="about-kv-label">{t('pages.about.statusRtt')}</text>
          <text className="about-kv-value">
            {rttMs !== null && isOnline ? `${rttMs} ms` : '-'}
          </text>
        </view>

        <view className="about-kv-row">
          <text className="about-kv-label">{t('pages.about.uptimeLabel')}</text>
          <text className="about-kv-value">{health ? formatUptime(health.uptime) : '-'}</text>
        </view>

        {!!formattedTimestamp && (
          <view className="about-kv-row">
            <text className="about-kv-label">{t('pages.about.timestampLabel')}</text>
            <text className="about-kv-value">{formattedTimestamp}</text>
          </view>
        )}

        <view className="about-kv-row about-kv-row--stacked">
          <text className="about-kv-label">{t('pages.about.apiBaseLabel')}</text>
          <text className="about-kv-value about-kv-value--stacked about-kv-value--mono">
            {apiBaseInfo}
          </text>
        </view>
      </view>

      {!!statusError && !isOnline && (
        <view className="status-banner status-banner--error">
          <text className="status-banner-text status-banner-text--error">{statusError}</text>
        </view>
      )}

      <view className="about-telemetry-actions">
        <view
          className={
            checking
              ? 'btn-outline about-refresh-btn btn-primary--disabled'
              : 'btn-outline about-refresh-btn'
          }
          accessibility-element
          accessibility-label={t('pages.about.refreshStatus')}
          bindtap={() => {
            'background only';
            if (!checking) {
              onRefreshStatus();
            }
          }}
        >
          <NavIcon name="refresh" size={16} color={primaryIconColor} />
          <text className="btn-outline-text">
            {checking ? t('pages.about.statusChecking') : t('pages.about.refreshStatus')}
          </text>
        </view>

        <view
          className="btn-primary about-web-link-btn"
          accessibility-element
          accessibility-label={t('pages.about.openWebAbout')}
          bindtap={() => {
            'background only';
            onOpenExternalUrl(`${CODE_AND_CAFE_WEB_URL}/about`);
          }}
        >
          <NavIcon name="external-link" size={16} color="#ffffff" />
          <text className="btn-primary-text">{t('pages.about.openWebAbout')}</text>
        </view>
      </view>
    </view>
  );
}
