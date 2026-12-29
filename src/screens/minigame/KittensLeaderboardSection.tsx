import { memo, useState } from '@lynx-js/react';

import type {
  KittensGameMode,
  KittensLeaderboardEntry,
  KittensLeaderboardModeFilter,
  KittensMatchHistoryItem,
  LocalKittensStats,
} from '../../api/kittensMinigame';
import { NavIcon } from '../../components/NavIcons';
import type { TranslateFn } from '../../utils/time';

export interface KittensLeaderboardSectionProps {
  t: TranslateFn;
  entries: KittensLeaderboardEntry[];
  myEntry: KittensLeaderboardEntry | null;
  localStats: LocalKittensStats;
  history: KittensMatchHistoryItem[];
  historyLoading: boolean;
  selfDisplayName: string;
  selfIsGuest: boolean;
  modeFilter: KittensLeaderboardModeFilter;
  onChangeModeFilter: (next: KittensLeaderboardModeFilter) => void;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

const MODE_FILTERS: ReadonlyArray<{ id: KittensLeaderboardModeFilter; labelKey: string }> = [
  { id: 'all', labelKey: 'minigame.kittens.filterAll' },
  { id: 'classic', labelKey: 'minigame.kittens.filterClassic' },
  { id: 'imploding', labelKey: 'minigame.kittens.filterImploding' },
  { id: 'chaos', labelKey: 'minigame.kittens.filterChaos' },
];

function getInitials(name: string): string {
  const clean = name.trim();
  if (!clean) return 'EK';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function getModeLabel(mode: KittensGameMode, t: TranslateFn): string {
  if (mode === 'imploding') return t('minigame.kittens.modeImploding');
  if (mode === 'chaos') return t('minigame.kittens.modeChaos');
  return t('minigame.kittens.modeClassic');
}

function getWinsForMode(
  entry: KittensLeaderboardEntry,
  filter: KittensLeaderboardModeFilter,
): number {
  if (filter === 'classic') return entry.classicWins;
  if (filter === 'imploding') return entry.implodingWins;
  if (filter === 'chaos') return entry.chaosWins;
  return entry.wins;
}

export const KittensLeaderboardSection = memo(function KittensLeaderboardSection({
  t,
  entries,
  myEntry,
  localStats,
  history,
  historyLoading,
  selfDisplayName,
  selfIsGuest,
  modeFilter,
  onChangeModeFilter,
  loading,
  error,
  onRefresh,
}: KittensLeaderboardSectionProps) {
  if (__MAIN_THREAD__) return null;

  const [emblemError, setEmblemError] = useState(false);

  const podiumEntries = entries.slice(0, 3);
  const restEntries = entries.slice(3);
  const orderedPodium: Array<{
    entry: KittensLeaderboardEntry;
    tier: 'gold' | 'silver' | 'bronze';
  }> = [];
  if (podiumEntries[1]) orderedPodium.push({ entry: podiumEntries[1], tier: 'silver' });
  if (podiumEntries[0]) orderedPodium.push({ entry: podiumEntries[0], tier: 'gold' });
  if (podiumEntries[2]) orderedPodium.push({ entry: podiumEntries[2], tier: 'bronze' });

  const selfElo = myEntry?.eloRating ?? localStats.eloRating;
  const selfDefuses = myEntry?.defusesUsed ?? localStats.defusesUsed;
  const selfNopes = myEntry?.nopesPlayed ?? localStats.nopesPlayed;
  const selfWins = myEntry ? getWinsForMode(myEntry, modeFilter) : localStats.wins;
  const selfGames = myEntry?.matchesPlayed ?? localStats.matchesPlayed;

  return (
    <view className="card-surface minigame-lb-card kittens-lb-card">
      <view className="minigame-lb-header">
        <view className="minigame-lb-title-row">
          {!emblemError ? (
            <image
              className="minigame-lb-trophy-img"
              src="./minigames/kittens/art_exploding_kitten.webp"
              mode="aspectFit"
              binderror={() => setEmblemError(true)}
            />
          ) : (
            <NavIcon name="trophy" size={22} color="#ea580c" />
          )}
          <text className="minigame-lb-title">{t('minigame.kittens.leaderboardTitle')}</text>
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

      {/* Mode Filter: All / Classic / Imploding / Chaos */}
      <view className="minigame-seg-row">
        {MODE_FILTERS.map((f) => {
          const active = modeFilter === f.id;
          const label = t(f.labelKey);
          return (
            <view
              key={`eklb-${f.id}`}
              className={
                active ? 'minigame-seg-btn kittens-seg-btn--active' : 'minigame-seg-btn'
              }
              accessibility-element={true}
              accessibility-label={label}
              accessibility-traits={active ? 'selected' : 'button'}
              bindtap={() => onChangeModeFilter(f.id)}
            >
              <text
                className={
                  active ? 'minigame-seg-text kittens-seg-text--active' : 'minigame-seg-text'
                }
                text-maxline="1"
              >
                {label}
              </text>
            </view>
          );
        })}
      </view>

      {/* My Standing Card */}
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
            {`${t('minigame.eloLabel', { elo: selfElo })} | ${t('minigame.kittens.defusesVal', {
              count: selfDefuses,
            })} | ${t('minigame.kittens.nopesVal', { count: selfNopes })}`}
          </text>
        </view>

        <view className="minigame-self-rank-badge">
          <text className="minigame-self-rank-num">
            {myEntry && myEntry.rank > 0
              ? t('minigame.rankHash', { rank: myEntry.rank })
              : t('minigame.unranked')}
          </text>
          <text className="minigame-self-rank-score">
            {t('minigame.winsGames', { wins: selfWins, games: selfGames })}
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
            {t('minigame.kittens.leaderboardEmpty')}
          </text>
        </view>
      ) : (
        <view className="minigame-lb-content">
          <view className="minigame-podium-row">
            {orderedPodium.map(({ entry, tier }) => (
              <view
                key={`ekpod-${entry.playerType}-${entry.playerId}`}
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
                  {t('minigame.eloLabel', { elo: entry.eloRating })}
                </text>
              </view>
            ))}
          </view>

          {restEntries.length > 0 && (
            <view className="minigame-lb-list">
              {restEntries.map((entry) => (
                <view
                  key={`eklb-row-${entry.playerType}-${entry.playerId}`}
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
                      {`${t('minigame.winsGames', {
                        wins: getWinsForMode(entry, modeFilter),
                        games: entry.matchesPlayed,
                      })} | ${t('minigame.kittens.defusesVal', {
                        count: entry.defusesUsed,
                      })} | ${t('minigame.kittens.nopesVal', { count: entry.nopesPlayed })}`}
                    </text>
                  </view>
                  <text className="minigame-lb-row-metric">
                    {t('minigame.eloLabel', { elo: entry.eloRating })}
                  </text>
                </view>
              ))}
            </view>
          )}
        </view>
      )}

      {/* Recent Match History */}
      <view className="kittens-history-section">
        <text className="kittens-history-heading">{t('minigame.kittens.historyTitle')}</text>
        {historyLoading && history.length === 0 ? (
          <text className="muted-text">{t('common.loading')}</text>
        ) : history.length === 0 ? (
          <text className="muted-text">{t('minigame.kittens.historyEmpty')}</text>
        ) : (
          <view className="kittens-history-list">
            {history.slice(0, 6).map((item) => {
              const deltaPrefix = item.myEloDelta > 0 ? '+' : '';
              const koLabel =
                item.eliminatedBy === 'imploding_kitten'
                  ? t('minigame.kittens.historyImploded')
                  : item.eliminatedBy === 'exploding_kitten'
                    ? t('minigame.kittens.historyBoom')
                    : '';
              return (
                <view key={item.id} className="kittens-history-row">
                  <view className="kittens-history-main">
                    <view className="kittens-history-top">
                      <text
                        className={
                          item.won
                            ? 'kittens-history-result kittens-history-result--won'
                            : 'kittens-history-result kittens-history-result--lost'
                        }
                      >
                        {item.won
                          ? t('minigame.kittens.historyWon')
                          : t('minigame.kittens.historyLost', { rank: item.myRank })}
                      </text>
                      <view className="kittens-history-mode-pill">
                        <text className="kittens-history-mode-text">
                          {getModeLabel(item.mode, t)}
                        </text>
                      </view>
                      {!!koLabel && (
                        <view className="kittens-history-mode-pill">
                          <text className="kittens-history-mode-text">{koLabel}</text>
                        </view>
                      )}
                    </view>
                    <text className="kittens-history-sub" text-maxline="1">
                      {`#${item.roomCode} | ${t('minigame.kittens.historyTurns', {
                        turns: item.turnsPlayed,
                      })} | ${item.winnerName}`}
                    </text>
                  </view>

                  <view className="kittens-history-right">
                    <text
                      className={
                        item.myEloDelta > 0
                          ? 'kittens-history-elo kittens-history-elo--pos'
                          : item.myEloDelta < 0
                            ? 'kittens-history-elo kittens-history-elo--neg'
                            : 'kittens-history-elo'
                      }
                    >
                      {`${deltaPrefix}${item.myEloDelta} ELO`}
                    </text>
                    <text className="kittens-history-stats">
                      {`${t('minigame.kittens.defusesVal', {
                        count: item.myDefusesUsed,
                      })} | ${t('minigame.kittens.nopesVal', { count: item.myNopesPlayed })}`}
                    </text>
                  </view>
                </view>
              );
            })}
          </view>
        )}
      </view>
    </view>
  );
});
