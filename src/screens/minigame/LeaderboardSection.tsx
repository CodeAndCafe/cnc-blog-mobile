import { memo, useState } from '@lynx-js/react';

import {
  formatMonopolyVndK,
  type LocalMonopolyStats,
  type MiniGameLeaderboardEntry,
  type MonopolyLeaderboardFilter,
  type MonopolyLeaderboardRuleFilter,
  type MonopolyLeaderboardSort,
} from '../../api/minigames';
import { NavIcon } from '../../components/NavIcons';
import type { TranslateFn } from '../../utils/time';

export interface LeaderboardSectionProps {
  t: TranslateFn;
  entries: MiniGameLeaderboardEntry[];
  myEntry: MiniGameLeaderboardEntry | null;
  localStats: LocalMonopolyStats;
  selfDisplayName: string;
  selfIsGuest: boolean;
  filter: MonopolyLeaderboardFilter;
  onChangeFilter: (next: MonopolyLeaderboardFilter) => void;
  ruleMode: MonopolyLeaderboardRuleFilter;
  onChangeRuleMode: (next: MonopolyLeaderboardRuleFilter) => void;
  sort: MonopolyLeaderboardSort;
  onChangeSort: (next: MonopolyLeaderboardSort) => void;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

const FILTERS: ReadonlyArray<{ id: MonopolyLeaderboardFilter; labelKey: string }> = [
  { id: 'all', labelKey: 'minigame.filterAll' },
  { id: 'registered', labelKey: 'minigame.filterRegistered' },
  { id: 'guest', labelKey: 'minigame.filterGuest' },
];

const SORTS: ReadonlyArray<{ id: MonopolyLeaderboardSort; labelKey: string }> = [
  { id: 'elo', labelKey: 'minigame.sortElo' },
  { id: 'best_score', labelKey: 'minigame.sortBestScore' },
  { id: 'wins', labelKey: 'minigame.sortWins' },
  { id: 'peak_net_worth', labelKey: 'minigame.sortNetWorth' },
];

function getInitials(name: string): string {
  const clean = name.trim();
  if (!clean) return 'TP';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function getMetricSummary(
  entry: MiniGameLeaderboardEntry,
  sort: MonopolyLeaderboardSort,
  t: TranslateFn,
): string {
  if (sort === 'best_score') {
    return t('minigame.scoreLabel', { score: entry.bestScore.toLocaleString('en-US') });
  }
  if (sort === 'wins') {
    return t('minigame.winsGames', { wins: entry.wins, games: entry.gamesPlayed });
  }
  if (sort === 'peak_net_worth') {
    return t('minigame.netWorthLabel', { amount: formatMonopolyVndK(entry.peakNetWorth) });
  }
  return t('minigame.eloLabel', { elo: entry.elo });
}

export const LeaderboardSection = memo(function LeaderboardSection({
  t,
  entries,
  myEntry,
  localStats,
  selfDisplayName,
  selfIsGuest,
  filter,
  onChangeFilter,
  ruleMode,
  onChangeRuleMode,
  sort,
  onChangeSort,
  loading,
  error,
  onRefresh,
}: LeaderboardSectionProps) {
  if (__MAIN_THREAD__) return null;

  const [trophyError, setTrophyError] = useState(false);

  const podiumEntries = entries.slice(0, 3);
  const restEntries = entries.slice(3);
  // Display podium in classic visual order: 2nd (left), 1st (center), 3rd (right)
  const orderedPodium: Array<{ entry: MiniGameLeaderboardEntry; tier: 'gold' | 'silver' | 'bronze' }> =
    [];
  if (podiumEntries[1]) orderedPodium.push({ entry: podiumEntries[1], tier: 'silver' });
  if (podiumEntries[0]) orderedPodium.push({ entry: podiumEntries[0], tier: 'gold' });
  if (podiumEntries[2]) orderedPodium.push({ entry: podiumEntries[2], tier: 'bronze' });

  return (
    <view className="card-surface minigame-lb-card">
      <view className="minigame-lb-header">
        <view className="minigame-lb-title-row">
          {!trophyError ? (
            <image
              className="minigame-lb-trophy-img"
              src="./minigames/monopoly/trophy-gold.webp"
              mode="aspectFit"
              binderror={() => setTrophyError(true)}
            />
          ) : (
            <NavIcon name="trophy" size={22} color="var(--brand-amp)" />
          )}
          <text className="minigame-lb-title">{t('minigame.leaderboardTitle')}</text>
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
                active ? 'minigame-seg-btn minigame-seg-btn--active' : 'minigame-seg-btn'
              }
              accessibility-element={true}
              accessibility-label={label}
              accessibility-traits={active ? 'selected' : 'button'}
              bindtap={() => onChangeFilter(f.id)}
            >
              <text
                className={
                  active ? 'minigame-seg-text minigame-seg-text--active' : 'minigame-seg-text'
                }
              >
                {label}
              </text>
            </view>
          );
        })}
      </view>

      {/* Rule filter + Sort strip */}
      <view className="minigame-lb-controls-row">
        <view className="minigame-rule-toggle">
          {(['official', 'all'] as const).map((rm) => {
            const active = ruleMode === rm;
            const label =
              rm === 'official'
                ? t('minigame.ruleFilterOfficial')
                : t('minigame.ruleFilterAll');
            return (
              <view
                key={`rf-${rm}`}
                className={
                  active ? 'minigame-chip-btn minigame-chip-btn--active' : 'minigame-chip-btn'
                }
                accessibility-element={true}
                accessibility-label={label}
                accessibility-traits={active ? 'selected' : 'button'}
                bindtap={() => onChangeRuleMode(rm)}
              >
                <text
                  className={
                    active
                      ? 'minigame-chip-text minigame-chip-text--active'
                      : 'minigame-chip-text'
                  }
                >
                  {label}
                </text>
              </view>
            );
          })}
        </view>

        <scroll-view className="minigame-sort-scroll" scroll-orientation="horizontal">
          <view className="minigame-sort-strip">
            {SORTS.map((s) => {
              const active = sort === s.id;
              const label = t(s.labelKey);
              return (
                <view
                  key={`sort-${s.id}`}
                  className={
                    active ? 'minigame-chip-btn minigame-chip-btn--active' : 'minigame-chip-btn'
                  }
                  accessibility-element={true}
                  accessibility-label={label}
                  accessibility-traits={active ? 'selected' : 'button'}
                  bindtap={() => onChangeSort(s.id)}
                >
                  <text
                    className={
                      active
                        ? 'minigame-chip-text minigame-chip-text--active'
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
      </view>

      {/* Sticky Self Standing Card (Registered User OR Guest) */}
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
              ? `${t('minigame.eloLabel', { elo: myEntry.elo })} · ${t('minigame.winsGames', {
                  wins: myEntry.wins,
                  games: myEntry.gamesPlayed,
                })}`
              : `${t('minigame.eloLabel', { elo: localStats.elo })} · ${t('minigame.winsGames', {
                  wins: localStats.wins,
                  games: localStats.gamesPlayed,
                })}`}
          </text>
        </view>

        <view className="minigame-self-rank-badge">
          <text className="minigame-self-rank-num">
            {myEntry && myEntry.rank > 0
              ? t('minigame.rankHash', { rank: myEntry.rank })
              : t('minigame.unranked')}
          </text>
          <text className="minigame-self-rank-score">
            {t('minigame.scoreLabel', {
              score: (myEntry?.bestScore ?? localStats.bestScore).toLocaleString('en-US'),
            })}
          </text>
        </view>
      </view>

      {/* Body states */}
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
            {t('minigame.leaderboardEmpty')}
          </text>
        </view>
      ) : (
        <view className="minigame-lb-content">
          {/* Top-3 Gold / Silver / Bronze Podium */}
          <view className="minigame-podium-row">
            {orderedPodium.map(({ entry, tier }) => (
              <view
                key={`pod-${entry.playerType}-${entry.playerId}`}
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
                <text className="minigame-podium-metric" text-maxline="1">
                  {getMetricSummary(entry, sort, t)}
                </text>
              </view>
            ))}
          </view>

          {/* Ranked rows #4+ */}
          {restEntries.length > 0 && (
            <view className="minigame-lb-list">
              {restEntries.map((entry) => (
                <view
                  key={`lb-${entry.playerType}-${entry.playerId}`}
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
                      {t('minigame.winsGames', { wins: entry.wins, games: entry.gamesPlayed })} ·{' '}
                      {t('minigame.scoreLabel', {
                        score: entry.bestScore.toLocaleString('en-US'),
                      })}
                    </text>
                  </view>
                  <text className="minigame-lb-row-metric">
                    {getMetricSummary(entry, sort, t)}
                  </text>
                </view>
              ))}
            </view>
          )}
        </view>
      )}
    </view>
  );
});
