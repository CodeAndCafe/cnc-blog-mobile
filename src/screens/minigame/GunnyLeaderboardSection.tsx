import { memo, useState } from '@lynx-js/react';

import type {
  GunnyLeaderboardEntry,
  GunnyLeaderboardFilter,
  GunnyLeaderboardSort,
  LocalGunnyStats,
} from '../../api/gunnyMinigame';
import { NavIcon } from '../../components/NavIcons';
import type { TranslateFn } from '../../utils/time';

export interface GunnyLeaderboardSectionProps {
  t: TranslateFn;
  entries: GunnyLeaderboardEntry[];
  myEntry: GunnyLeaderboardEntry | null;
  localStats: LocalGunnyStats;
  selfDisplayName: string;
  selfIsGuest: boolean;
  filter: GunnyLeaderboardFilter;
  onChangeFilter: (next: GunnyLeaderboardFilter) => void;
  sort: GunnyLeaderboardSort;
  onChangeSort: (next: GunnyLeaderboardSort) => void;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

const FILTERS: ReadonlyArray<{ id: GunnyLeaderboardFilter; labelKey: string }> = [
  { id: 'all', labelKey: 'minigame.gunny.filterAll' },
  { id: 'member', labelKey: 'minigame.gunny.filterMember' },
  { id: 'guest', labelKey: 'minigame.gunny.filterGuest' },
];

const SORTS: ReadonlyArray<{ id: GunnyLeaderboardSort; labelKey: string }> = [
  { id: 'elo', labelKey: 'minigame.gunny.sortElo' },
  { id: 'wins', labelKey: 'minigame.gunny.sortWins' },
  { id: 'boss_clears', labelKey: 'minigame.gunny.sortBossClears' },
  { id: 'pit_kos', labelKey: 'minigame.gunny.sortPitKos' },
];

function getInitials(name: string): string {
  const clean = name.trim();
  if (!clean) return 'GN';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function getMetricText(
  entry: GunnyLeaderboardEntry,
  sort: GunnyLeaderboardSort,
  t: TranslateFn,
): string {
  if (sort === 'wins') {
    return t('minigame.winsGames', { wins: entry.wins, games: entry.gamesPlayed });
  }
  if (sort === 'boss_clears') {
    return t('minigame.gunny.bossClearsVal', { count: entry.bossClears });
  }
  if (sort === 'pit_kos') {
    return t('minigame.gunny.pitKosVal', { count: entry.pitKos });
  }
  return t('minigame.eloLabel', { elo: entry.elo });
}

export const GunnyLeaderboardSection = memo(function GunnyLeaderboardSection({
  t,
  entries,
  myEntry,
  localStats,
  selfDisplayName,
  selfIsGuest,
  filter,
  onChangeFilter,
  sort,
  onChangeSort,
  loading,
  error,
  onRefresh,
}: GunnyLeaderboardSectionProps) {
  if (__MAIN_THREAD__) return null;

  const [trophyError, setTrophyError] = useState(false);

  const podiumEntries = entries.slice(0, 3);
  const restEntries = entries.slice(3);
  const orderedPodium: Array<{ entry: GunnyLeaderboardEntry; tier: 'gold' | 'silver' | 'bronze' }> =
    [];
  if (podiumEntries[1]) orderedPodium.push({ entry: podiumEntries[1], tier: 'silver' });
  if (podiumEntries[0]) orderedPodium.push({ entry: podiumEntries[0], tier: 'gold' });
  if (podiumEntries[2]) orderedPodium.push({ entry: podiumEntries[2], tier: 'bronze' });

  return (
    <view className="card-surface minigame-lb-card gunny-lb-card">
      <view className="minigame-lb-header">
        <view className="minigame-lb-title-row">
          {!trophyError ? (
            <image
              className="minigame-lb-trophy-img"
              src="./minigames/gunny/trophy.webp"
              mode="aspectFit"
              binderror={() => setTrophyError(true)}
            />
          ) : (
            <NavIcon name="trophy" size={22} color="#ea580c" />
          )}
          <text className="minigame-lb-title">{t('minigame.gunny.leaderboardTitle')}</text>
        </view>

        <view
          className="minigame-icon-btn"
          accessibility-element={true}
          accessibility-label={t('minigame.leaderboardRefresh')}
          accessibility-traits="button"
          bindtap={onRefresh}
        >
          <NavIcon name="refresh" size={17} color="var(--color-01)" />
        </view>
      </view>

      {/* Filter: All / Members / Guests */}
      <view className="minigame-seg-row">
        {FILTERS.map((f) => {
          const active = filter === f.id;
          const label = t(f.labelKey);
          return (
            <view
              key={f.id}
              className={
                active ? 'minigame-seg-btn gunny-seg-btn--active' : 'minigame-seg-btn'
              }
              accessibility-element={true}
              accessibility-label={label}
              accessibility-traits={active ? 'selected' : 'button'}
              bindtap={() => onChangeFilter(f.id)}
            >
              <text
                className={
                  active ? 'minigame-seg-text gunny-seg-text--active' : 'minigame-seg-text'
                }
              >
                {label}
              </text>
            </view>
          );
        })}
      </view>

      {/* Sort pills: ELO / Wins / Boss Clears / Pit KOs */}
      <scroll-view className="minigame-sort-scroll" scroll-orientation="horizontal">
        <view className="minigame-sort-strip">
          {SORTS.map((s) => {
            const active = sort === s.id;
            const label = t(s.labelKey);
            return (
              <view
                key={`gsort-${s.id}`}
                className={
                  active ? 'minigame-chip-btn gunny-chip-btn--active' : 'minigame-chip-btn'
                }
                accessibility-element={true}
                accessibility-label={label}
                accessibility-traits={active ? 'selected' : 'button'}
                bindtap={() => onChangeSort(s.id)}
              >
                <text
                  className={
                    active
                      ? 'minigame-chip-text gunny-chip-text--active'
                      : 'minigame-chip-text'
                  }
                >
                  {label}
                </text>
              </view>
            );
          })}
        </view>
      </scroll-view>

      {/* Self Standing Card */}
      <view className="minigame-self-rank-card">
        <view className="minigame-self-rank-left">
          <text className="minigame-self-rank-eyebrow">{t('minigame.yourRankTitle')}</text>
          <view className="minigame-self-rank-name-row">
            <text className="minigame-self-rank-name" text-maxline="1">
              {myEntry?.displayName || selfDisplayName}
            </text>
            <view
              className={
                selfIsGuest
                  ? 'minigame-role-pill minigame-role-pill--guest'
                  : 'minigame-role-pill minigame-role-pill--member'
              }
            >
              <text
                className={
                  selfIsGuest
                    ? 'minigame-role-pill-text minigame-role-pill-text--guest'
                    : 'minigame-role-pill-text minigame-role-pill-text--member'
                }
              >
                {selfIsGuest ? t('minigame.guestBadge') : t('minigame.memberBadge')}
              </text>
            </view>
          </view>
          <text className="minigame-self-rank-meta">
            {myEntry
              ? `${t('minigame.eloLabel', { elo: myEntry.elo })} | ${t('minigame.gunny.bossClearsVal', {
                  count: myEntry.bossClears,
                })} | ${t('minigame.gunny.pitKosVal', { count: myEntry.pitKos })}`
              : `${t('minigame.eloLabel', { elo: localStats.elo })} | ${t('minigame.gunny.bossClearsVal', {
                  count: localStats.bossClears,
                })} | ${t('minigame.gunny.pitKosVal', { count: localStats.pitKos })}`}
          </text>
        </view>

        <view className="minigame-self-rank-badge">
          <text className="minigame-self-rank-num">
            {myEntry && myEntry.rank > 0
              ? t('minigame.rankHash', { rank: myEntry.rank })
              : t('minigame.unranked')}
          </text>
          <text className="minigame-self-rank-score">
            {t('minigame.winsGames', {
              wins: myEntry?.wins ?? localStats.wins,
              games: myEntry?.gamesPlayed ?? localStats.gamesPlayed,
            })}
          </text>
        </view>
      </view>

      {loading && entries.length === 0 ? (
        <view className="minigame-lb-skeleton">
          <view className="skeleton-block minigame-lb-skel-row" />
          <view className="skeleton-block minigame-lb-skel-row" />
          <view className="skeleton-block minigame-lb-skel-row" />
        </view>
      ) : error && entries.length === 0 ? (
        <view className="minigame-lb-empty">
          <text className="muted-text">{t('minigame.leaderboardError')}</text>
          <view className="btn-outline minigame-retry-btn" bindtap={onRefresh}>
            <text className="btn-outline-text">{t('common.retry')}</text>
          </view>
        </view>
      ) : entries.length === 0 ? (
        <view className="minigame-lb-empty">
          <NavIcon name="trophy" size={28} color="var(--ink-muted)" />
          <text className="muted-text minigame-lb-empty-text">
            {t('minigame.gunny.leaderboardEmpty')}
          </text>
        </view>
      ) : (
        <view className="minigame-lb-content">
          <view className="minigame-podium-row">
            {orderedPodium.map(({ entry, tier }) => (
              <view
                key={`gpod-${entry.playerType}-${entry.playerId}`}
                className={`minigame-podium-card minigame-podium-card--${tier}`}
              >
                <view className={`minigame-podium-medal minigame-podium-medal--${tier}`}>
                  <text className="minigame-podium-medal-text">
                    {t('minigame.rankHash', { rank: entry.rank })}
                  </text>
                </view>
                <view className="minigame-podium-avatar">
                  <text className="minigame-podium-initials">
                    {getInitials(entry.displayName)}
                  </text>
                </view>
                <text className="minigame-podium-name" text-maxline="1">
                  {entry.displayName}
                </text>
                <text className="minigame-podium-metric" text-maxline="1">
                  {getMetricText(entry, sort, t)}
                </text>
              </view>
            ))}
          </view>

          {restEntries.length > 0 && (
            <view className="minigame-lb-list">
              {restEntries.map((entry) => (
                <view
                  key={`glb-${entry.playerType}-${entry.playerId}`}
                  className="minigame-lb-row"
                >
                  <text className="minigame-lb-row-rank">
                    {t('minigame.rankHash', { rank: entry.rank })}
                  </text>
                  <view className="minigame-lb-row-avatar">
                    <text className="minigame-lb-row-initials">
                      {getInitials(entry.displayName)}
                    </text>
                  </view>
                  <view className="minigame-lb-row-main">
                    <view className="minigame-lb-row-name-line">
                      <text className="minigame-lb-row-name" text-maxline="1">
                        {entry.displayName}
                      </text>
                      <view
                        className={
                          entry.playerType === 'guest'
                            ? 'minigame-role-pill minigame-role-pill--guest'
                            : 'minigame-role-pill minigame-role-pill--member'
                        }
                      >
                        <text
                          className={
                            entry.playerType === 'guest'
                              ? 'minigame-role-pill-text minigame-role-pill-text--guest'
                              : 'minigame-role-pill-text minigame-role-pill-text--member'
                          }
                        >
                          {entry.playerType === 'guest'
                            ? t('minigame.guestBadge')
                            : t('minigame.memberBadge')}
                        </text>
                      </view>
                    </view>
                    <text className="minigame-lb-row-sub">
                      {t('minigame.winsGames', { wins: entry.wins, games: entry.gamesPlayed })} |{' '}
                      {t('minigame.gunny.bossClearsVal', { count: entry.bossClears })} |{' '}
                      {t('minigame.gunny.pitKosVal', { count: entry.pitKos })}
                    </text>
                  </view>
                  <text className="minigame-lb-row-metric">{getMetricText(entry, sort, t)}</text>
                </view>
              ))}
            </view>
          )}
        </view>
      )}
    </view>
  );
});
