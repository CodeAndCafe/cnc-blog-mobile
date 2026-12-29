import { memo, useState } from '@lynx-js/react';

import type {
  LocalUnoStats,
  UnoGameMode,
  UnoLeaderboardEntry,
  UnoLeaderboardModeFilter,
  UnoMatchHistoryItem,
} from '../../api/unoMinigame';
import { NavIcon } from '../../components/NavIcons';
import type { TranslateFn } from '../../utils/time';

export interface UnoLeaderboardSectionProps {
  t: TranslateFn;
  entries: UnoLeaderboardEntry[];
  myEntry: UnoLeaderboardEntry | null;
  localStats: LocalUnoStats;
  history: UnoMatchHistoryItem[];
  historyLoading: boolean;
  selfDisplayName: string;
  selfIsGuest: boolean;
  modeFilter: UnoLeaderboardModeFilter;
  onChangeModeFilter: (next: UnoLeaderboardModeFilter) => void;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

const MODE_FILTERS: ReadonlyArray<{ id: UnoLeaderboardModeFilter; labelKey: string }> = [
  { id: 'all', labelKey: 'minigame.uno.filterAll' },
  { id: 'classic', labelKey: 'minigame.uno.filterClassic' },
  { id: 'party', labelKey: 'minigame.uno.filterParty' },
  { id: 'no_mercy', labelKey: 'minigame.uno.filterNoMercy' },
];

function getInitials(name: string): string {
  const clean = name.trim();
  if (!clean) return 'UN';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function getModeLabel(mode: UnoGameMode, t: TranslateFn): string {
  if (mode === 'party') return t('minigame.uno.modeParty');
  if (mode === 'no_mercy') return t('minigame.uno.modeNoMercy');
  return t('minigame.uno.modeClassic');
}

function getWinsForMode(entry: UnoLeaderboardEntry, filter: UnoLeaderboardModeFilter): number {
  if (filter === 'classic') return entry.classicWins;
  if (filter === 'party') return entry.partyWins;
  if (filter === 'no_mercy') return entry.noMercyWins;
  return entry.wins;
}

export const UnoLeaderboardSection = memo(function UnoLeaderboardSection({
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
}: UnoLeaderboardSectionProps) {
  if (__MAIN_THREAD__) return null;

  const [emblemError, setEmblemError] = useState(false);

  const podiumEntries = entries.slice(0, 3);
  const restEntries = entries.slice(3);
  const orderedPodium: Array<{ entry: UnoLeaderboardEntry; tier: 'gold' | 'silver' | 'bronze' }> =
    [];
  if (podiumEntries[1]) orderedPodium.push({ entry: podiumEntries[1], tier: 'silver' });
  if (podiumEntries[0]) orderedPodium.push({ entry: podiumEntries[0], tier: 'gold' });
  if (podiumEntries[2]) orderedPodium.push({ entry: podiumEntries[2], tier: 'bronze' });

  const selfElo = myEntry?.eloRating ?? localStats.eloRating;
  const selfCatches = myEntry?.unoCatches ?? localStats.unoCatches;
  const selfMercyKos = myEntry?.mercyKos ?? localStats.mercyKos;
  const selfWins = myEntry ? getWinsForMode(myEntry, modeFilter) : localStats.wins;
  const selfGames = myEntry?.matchesPlayed ?? localStats.matchesPlayed;

  return (
    <view className="card-surface minigame-lb-card uno-lb-card">
      <view className="minigame-lb-header">
        <view className="minigame-lb-title-row">
          {!emblemError ? (
            <image
              className="minigame-lb-trophy-img"
              src="./minigames/uno/emblem_uno_crown_callout.webp"
              mode="aspectFit"
              binderror={() => setEmblemError(true)}
            />
          ) : (
            <NavIcon name="trophy" size={22} color="#e11d48" />
          )}
          <text className="minigame-lb-title">{t('minigame.uno.leaderboardTitle')}</text>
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

      {/* Mode Filter: All / Classic / Party / No Mercy */}
      <view className="minigame-seg-row">
        {MODE_FILTERS.map((f) => {
          const active = modeFilter === f.id;
          const label = t(f.labelKey);
          return (
            <view
              key={`ulb-${f.id}`}
              className={active ? 'minigame-seg-btn uno-seg-btn--active' : 'minigame-seg-btn'}
              accessibility-element={true}
              accessibility-label={label}
              accessibility-traits={active ? 'selected' : 'button'}
              bindtap={() => onChangeModeFilter(f.id)}
            >
              <text
                className={
                  active ? 'minigame-seg-text uno-seg-text--active' : 'minigame-seg-text'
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
            {`${t('minigame.eloLabel', { elo: selfElo })} | ${t('minigame.uno.catchesVal', {
              count: selfCatches,
            })} | ${t('minigame.uno.mercyKosVal', { count: selfMercyKos })}`}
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
            {t('minigame.uno.leaderboardEmpty')}
          </text>
        </view>
      ) : (
        <view className="minigame-lb-content">
          <view className="minigame-podium-row">
            {orderedPodium.map(({ entry, tier }) => (
              <view
                key={`upod-${entry.playerType}-${entry.playerId}`}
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
                  key={`ulb-row-${entry.playerType}-${entry.playerId}`}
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
                      })} | ${t('minigame.uno.catchesVal', { count: entry.unoCatches })} | ${t(
                        'minigame.uno.mercyKosVal',
                        { count: entry.mercyKos },
                      )}`}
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
      <view className="uno-history-section">
        <text className="uno-history-heading">{t('minigame.uno.historyTitle')}</text>
        {historyLoading && history.length === 0 ? (
          <text className="muted-text">{t('common.loading')}</text>
        ) : history.length === 0 ? (
          <text className="muted-text">{t('minigame.uno.historyEmpty')}</text>
        ) : (
          <view className="uno-history-list">
            {history.slice(0, 6).map((item) => {
              const deltaPrefix = item.myEloDelta > 0 ? '+' : '';
              return (
                <view key={item.id} className="uno-history-row">
                  <view className="uno-history-main">
                    <view className="uno-history-top">
                      <text
                        className={
                          item.won
                            ? 'uno-history-result uno-history-result--won'
                            : 'uno-history-result uno-history-result--lost'
                        }
                      >
                        {item.won
                          ? t('minigame.uno.historyWon')
                          : t('minigame.uno.historyLost', { rank: item.myRank })}
                      </text>
                      <view className="uno-history-mode-pill">
                        <text className="uno-history-mode-text">
                          {getModeLabel(item.mode, t)}
                        </text>
                      </view>
                      {item.mercyEliminated && (
                        <view className="uno-history-mode-pill">
                          <text className="uno-history-mode-text">
                            {t('minigame.uno.historyMercyKo')}
                          </text>
                        </view>
                      )}
                    </view>
                    <text className="uno-history-sub" text-maxline="1">
                      {`#${item.roomCode} | ${t('minigame.uno.historyRounds', {
                        rounds: item.roundsPlayed,
                      })} | ${item.winnerName}`}
                    </text>
                  </view>

                  <view className="uno-history-right">
                    <text
                      className={
                        item.myEloDelta > 0
                          ? 'uno-history-elo uno-history-elo--pos'
                          : item.myEloDelta < 0
                            ? 'uno-history-elo uno-history-elo--neg'
                            : 'uno-history-elo'
                      }
                    >
                      {`${deltaPrefix}${item.myEloDelta} ELO`}
                    </text>
                    <text className="uno-history-score">
                      {t('minigame.scoreLabel', { score: item.myScore })}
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
