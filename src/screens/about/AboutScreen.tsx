import { useCallback, useEffect, useMemo, useRef, useState } from '@lynx-js/react';

import {
  ApiError,
  getAbout,
  getEffectiveApiBaseUrl,
  getHealth,
  getPublicCv,
} from '../../api/client';
import { BrandLogo } from '../../components/BrandLogo';
import {
  TEAM_MEMBER_ORDER,
  TEAM_USERNAMES,
  getAboutArchitectureLayers,
  getAboutTeamMembers,
  sanitizePublicCv,
  type ISanitizedPublicCv,
  type StackLayerId,
  type TeamMemberKey,
} from '../../data/aboutTeam';
import { useApp } from '../../store/AppContext';
import type { IAboutResponse, IHealthResponse } from '../../types/models';
import { AboutArchCard } from './AboutArchCard';
import { AboutTeamSection } from './AboutTeamSection';
import { AboutTelemetryCard } from './AboutTelemetryCard';
import { formatAboutTimestamp } from './aboutFormatters';

export function AboutScreen() {
  if (__MAIN_THREAD__) return null;
  const { t, locale, theme, openExternalUrl, openDirectChatByUsername } = useApp();

  const isDark = theme === 'dark';
  const primaryIconColor = 'var(--color-01)';

  const teamMembers = useMemo(() => getAboutTeamMembers(locale), [locale]);
  const archLayers = useMemo(() => getAboutArchitectureLayers(locale), [locale]);

  const [selectedLayerId, setSelectedLayerId] = useState<StackLayerId>('clients');
  const [hydratedCvs, setHydratedCvs] = useState<Partial<Record<TeamMemberKey, ISanitizedPublicCv>>>(
    {},
  );
  const [failedAvatars, setFailedAvatars] = useState<Record<string, boolean>>({});
  const [dmPendingUser, setDmPendingUser] = useState<string | null>(null);
  const [dmError, setDmError] = useState<string | null>(null);

  const [health, setHealth] = useState<IHealthResponse | null>(null);
  const [about, setAbout] = useState<IAboutResponse | null>(null);
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [checking, setChecking] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);

  const mountedRef = useRef(true);

  const apiBaseInfo = useMemo(() => {
    const base = getEffectiveApiBaseUrl();
    return base || t('pages.about.devProxyLabel');
  }, [t]);

  const selectedLayer = useMemo(
    () => archLayers.find((layer) => layer.id === selectedLayerId) ?? archLayers[0],
    [archLayers, selectedLayerId],
  );

  // Hydrate all 3 equal team members' public CVs in parallel with graceful offline fallback
  useEffect(() => {
    let cancelled = false;
    const keys = TEAM_MEMBER_ORDER;

    Promise.allSettled(keys.map((key) => getPublicCv(TEAM_USERNAMES[key])))
      .then((results) => {
        if (cancelled) {
          return;
        }
        const nextMap: Partial<Record<TeamMemberKey, ISanitizedPublicCv>> = {};
        results.forEach((result, idx) => {
          const memberKey = keys[idx];
          if (memberKey && result.status === 'fulfilled' && result.value) {
            const sanitized = sanitizePublicCv(result.value);
            if (sanitized) {
              nextMap[memberKey] = sanitized;
            }
          }
        });
        setHydratedCvs(nextMap);
      })
      .catch(() => {
        // Keep canonical offline team-data snapshot
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const fetchBackendStatus = useCallback(async () => {
    'background only';
    setChecking(true);
    setStatusError(null);

    const startedAt =
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();

    const [healthRes, aboutRes] = await Promise.allSettled([getHealth(), getAbout()]);

    const endedAt =
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();

    if (!mountedRef.current) {
      return;
    }

    const nextHealth = healthRes.status === 'fulfilled' ? healthRes.value : null;
    const nextAbout = aboutRes.status === 'fulfilled' ? aboutRes.value : null;

    setHealth(nextHealth);
    setAbout(nextAbout);
    setRttMs(nextHealth || nextAbout ? Math.max(1, Math.round(endedAt - startedAt)) : null);

    if (!nextHealth && !nextAbout) {
      const firstErr =
        healthRes.status === 'rejected'
          ? healthRes.reason
          : aboutRes.status === 'rejected'
            ? aboutRes.reason
            : null;
      const errMsg =
        firstErr instanceof ApiError
          ? firstErr.message
          : firstErr instanceof Error
            ? firstErr.message
            : t('pages.about.statusOffline');
      setStatusError(errMsg);
    }

    setChecking(false);
  }, [t]);

  useEffect(() => {
    mountedRef.current = true;
    void fetchBackendStatus();
    return () => {
      mountedRef.current = false;
    };
  }, [fetchBackendStatus]);

  const handleAvatarError = useCallback((memberKey: TeamMemberKey) => {
    'background only';
    setFailedAvatars((prev) => ({ ...prev, [memberKey]: true }));
  }, []);

  const handleDmMember = useCallback(
    async (username: string) => {
      'background only';
      if (dmPendingUser) {
        return;
      }
      setDmPendingUser(username);
      setDmError(null);
      try {
        await openDirectChatByUsername(username);
      } catch (err: unknown) {
        setDmError(
          err instanceof Error && err.message ? err.message : t('chat.startDirectError'),
        );
      } finally {
        if (mountedRef.current) {
          setDmPendingUser(null);
        }
      }
    },
    [dmPendingUser, openDirectChatByUsername, t],
  );

  const isOnline = Boolean(health || about);
  const formattedTimestamp = useMemo(
    () => formatAboutTimestamp(about?.timestamp),
    [about?.timestamp],
  );

  return (
    <scroll-view className="screen-scroll" scroll-orientation="vertical">
      <view className="screen-container write-about-screen">
        {/* 1. Code & Cafe Brand Hero */}
        <view className="about-hero">
          <BrandLogo variant="auth" showTagline tagline={t('common.tagline')} />
          <view className="about-eyebrow">
            <text className="about-eyebrow-text">{t('pages.about.heroBadge')}</text>
          </view>
          <text className="about-hero-title">{t('pages.about.heroTitle')}</text>
          <text className="about-hero-subtitle">{t('pages.about.heroSubtitle')}</text>
        </view>

        {/* 2. 3 Equal Engineer Cards (Strictly Equal Weight) */}
        <AboutTeamSection
          t={t}
          isDark={isDark}
          primaryIconColor={primaryIconColor}
          teamMembers={teamMembers}
          hydratedCvs={hydratedCvs}
          failedAvatars={failedAvatars}
          dmPendingUser={dmPendingUser}
          dmError={dmError}
          onAvatarError={handleAvatarError}
          onDmMember={(username) => {
            'background only';
            void handleDmMember(username);
          }}
          onOpenExternalUrl={openExternalUrl}
        />

        {/* 3. Interactive 5-Layer Code & Cafe Architecture Selector */}
        <AboutArchCard
          t={t}
          isDark={isDark}
          archLayers={archLayers}
          selectedLayer={selectedLayer}
          teamMembers={teamMembers}
          onSelectLayer={setSelectedLayerId}
        />

        {/* 4. Live Go API Telemetry Card */}
        <AboutTelemetryCard
          t={t}
          primaryIconColor={primaryIconColor}
          checking={checking}
          isOnline={isOnline}
          health={health}
          about={about}
          rttMs={rttMs}
          formattedTimestamp={formattedTimestamp}
          apiBaseInfo={apiBaseInfo}
          statusError={statusError}
          onRefreshStatus={() => {
            'background only';
            void fetchBackendStatus();
          }}
          onOpenExternalUrl={openExternalUrl}
        />
      </view>
    </scroll-view>
  );
}
