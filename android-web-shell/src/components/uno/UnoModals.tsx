import { UnoCardFace } from './UnoCardFace';
import { getUnoAvatarUrl, getUnoEmblemUrl } from './unoDecks';
import { getUnoColorLabel, getUnoModeLabel, type UnoUiStrings } from './unoStrings';
import type {
  UnoActiveColor,
  UnoCard,
  UnoChallengeResult,
  UnoMatchState,
  UnoPlayerState,
} from './unoTypes';

export interface UnoModalsProps {
  state: UnoMatchState;
  myActorId: string;
  strings: UnoUiStrings;
  showRules: boolean;
  showLeaveConfirm: boolean;
  activeChallengeProof: UnoChallengeResult | null;
  stackableChallengeCardId: string | null;
  onSelectColor: (color: UnoActiveColor) => void;
  onChallengeBluff: () => void;
  onAcceptDraw4: () => void;
  onStackWild4: (cardId: string) => void;
  onSelectSwapTarget: (targetId: string) => void;
  onPlayDrawnCard: () => void;
  onKeepAndPass: () => void;
  onDismissProof: () => void;
  onCloseRules: () => void;
  onCancelLeave: () => void;
  onConfirmLeave: () => void;
  onNextRound: () => void;
  onPlayAgain: () => void;
  onBackToHub: () => void;
}

const COLOR_QUADRANTS: readonly { id: UnoActiveColor; cls: string }[] = [
  { id: 'R', cls: 'uno-wheel-btn--r' },
  { id: 'Y', cls: 'uno-wheel-btn--y' },
  { id: 'G', cls: 'uno-wheel-btn--g' },
  { id: 'B', cls: 'uno-wheel-btn--b' },
];

function getRoundReasonLabel(
  reason: UnoMatchState['roundWinReason'],
  s: UnoUiStrings,
): string {
  if (reason === 'last_standing') return s.reasonLastStanding;
  if (reason === 'stalemate') return s.reasonStalemate;
  return s.reasonEmptyHand;
}

export function UnoModals({
  state,
  myActorId,
  strings,
  showRules,
  showLeaveConfirm,
  activeChallengeProof,
  stackableChallengeCardId,
  onSelectColor,
  onChallengeBluff,
  onAcceptDraw4,
  onStackWild4,
  onSelectSwapTarget,
  onPlayDrawnCard,
  onKeepAndPass,
  onDismissProof,
  onCloseRules,
  onCancelLeave,
  onConfirmLeave,
  onNextRound,
  onPlayAgain,
  onBackToHub,
}: UnoModalsProps) {
  const myPlayer = state.players.find((p) => p.id === myActorId) ?? null;

  const showColorWheel =
    state.phase === 'awaiting_color' &&
    (state.pendingWild ? state.pendingWild.actorId === myActorId : state.currentPlayerId === myActorId);

  const showChallengeModal =
    state.phase === 'awaiting_challenge' &&
    state.pendingChallenge?.challengerId === myActorId;

  const showSwapModal =
    state.phase === 'awaiting_swap_target' && state.pendingSwapActorId === myActorId;

  const showDrawnBanner =
    state.phase === 'awaiting_drawn_decision' &&
    state.currentPlayerId === myActorId &&
    Boolean(state.pendingDrawnCardId);

  const drawnCard: UnoCard | null = showDrawnBanner && myPlayer
    ? (myPlayer.hand.find((c) => c.id === state.pendingDrawnCardId) ?? null)
    : null;

  const challengeOffender: UnoPlayerState | null = state.pendingChallenge
    ? (state.players.find((p) => p.id === state.pendingChallenge?.offenderId) ?? null)
    : null;

  const swapCandidates = state.players.filter((p) => !p.eliminated && p.id !== myActorId);
  const showScoreboard = state.phase === 'round_over' || state.phase === 'match_over';
  const iWonMatch = state.matchWinnerId === myActorId;

  const activeRulePills: string[] = [];
  if (state.rules.stackDraw2) activeRulePills.push(strings.ruleStack2);
  if (state.rules.stackDraw4) activeRulePills.push(strings.ruleStack4);
  if (state.rules.crossTierStacking) activeRulePills.push(strings.ruleCrossStack);
  if (state.rules.sevenZeroSwap) activeRulePills.push(strings.ruleSevenZero);
  if (state.rules.jumpIn) activeRulePills.push(strings.ruleJumpIn);
  if (state.rules.drawUntilPlayable) activeRulePills.push(strings.ruleDrawUntil);
  if (state.rules.wild4Challenge) activeRulePills.push(strings.ruleChallenge);
  if (state.rules.forcePlay) activeRulePills.push(strings.ruleForcePlay);
  if (state.rules.mercyLimit > 0) activeRulePills.push(strings.ruleMercy25);

  return (
    <>
      {/* Challenge Proof Toast */}
      {activeChallengeProof && (
        <div
          className={`uno-proof-toast ${
            activeChallengeProof.guilty ? 'uno-proof-toast--guilty' : 'uno-proof-toast--legal'
          }`}
          data-testid="uno-challenge-proof"
          onClick={onDismissProof}
          role="status"
        >
          <div className="uno-proof-copy">
            <strong>
              {activeChallengeProof.guilty
                ? strings.challengeGuiltyTitle
                : strings.challengeLegalTitle}
            </strong>
            {activeChallengeProof.revealedColorMatch && (
              <span>{strings.challengeProofLabel}</span>
            )}
          </div>
          {activeChallengeProof.revealedColorMatch && (
            <UnoCardFace card={activeChallengeProof.revealedColorMatch} size="xs" />
          )}
        </div>
      )}

      {/* Drawn Card Play / Keep Floating Banner */}
      {showDrawnBanner && drawnCard && (
        <div className="uno-drawn-banner" data-testid="uno-drawn-modal">
          <UnoCardFace card={drawnCard} size="sm" playable />
          <div className="uno-drawn-info">
            <div className="uno-drawn-title">{strings.drawnTitle}</div>
            <div className="uno-drawn-actions">
              <button
                type="button"
                className="uno-btn uno-btn--primary"
                onClick={onPlayDrawnCard}
                data-testid="uno-drawn-play-btn"
              >
                {strings.drawnPlayBtn}
              </button>
              <button
                type="button"
                className="uno-btn uno-btn--ghost"
                onClick={onKeepAndPass}
                data-testid="uno-drawn-keep-btn"
              >
                {strings.drawnKeepBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4-Quadrant Wild Color Picker Wheel */}
      {showColorWheel && (
        <div className="uno-modal-backdrop" data-testid="uno-color-picker-modal">
          <div className="uno-modal-card uno-modal-card--wheel">
            <h3 className="uno-modal-title">{strings.colorPickerTitle}</h3>
            <p className="uno-modal-desc">{strings.colorPickerDesc}</p>
            <div className="uno-color-wheel">
              {COLOR_QUADRANTS.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  className={`uno-wheel-btn ${q.cls}`}
                  onClick={() => onSelectColor(q.id)}
                  data-testid={`uno-pick-color-${q.id}`}
                >
                  <span>{getUnoColorLabel(q.id, strings)}</span>
                </button>
              ))}
              <div className="uno-wheel-hub" aria-hidden="true">
                <img src={getUnoEmblemUrl('wildPrism')} alt="" className="uno-wheel-hub-img" />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Wild +4 Bluff Challenge Modal */}
      {showChallengeModal && state.pendingChallenge && (
        <div className="uno-modal-backdrop" data-testid="uno-challenge-modal">
          <div className="uno-modal-card">
            <div className="uno-challenge-head">
              {challengeOffender && (
                <img
                  src={getUnoAvatarUrl(challengeOffender.avatarId)}
                  alt={challengeOffender.displayName}
                  className="uno-modal-avatar"
                />
              )}
              <div>
                <h3 className="uno-modal-title">{strings.challengeTitle}</h3>
                <p className="uno-modal-sub">
                  {challengeOffender?.displayName ?? 'Opponent'} | {strings.challengePriorColor}:{' '}
                  <span
                    className={`uno-color-dot uno-color-dot--${state.pendingChallenge.priorActiveColor.toLowerCase()}`}
                  />{' '}
                  {getUnoColorLabel(state.pendingChallenge.priorActiveColor, strings)}
                </p>
              </div>
            </div>
            <p className="uno-modal-desc">{strings.challengeDesc}</p>
            <div className="uno-modal-stack-actions">
              <button
                type="button"
                className="uno-btn uno-btn--danger"
                onClick={onChallengeBluff}
                data-testid="uno-challenge-bluff-btn"
              >
                {strings.challengeCallBluffBtn}
              </button>
              {stackableChallengeCardId && (
                <button
                  type="button"
                  className="uno-btn uno-btn--accent"
                  onClick={() => onStackWild4(stackableChallengeCardId)}
                  data-testid="uno-challenge-stack-btn"
                >
                  {strings.challengeStackBtn}
                </button>
              )}
              <button
                type="button"
                className="uno-btn uno-btn--ghost"
                onClick={onAcceptDraw4}
                data-testid="uno-challenge-accept-btn"
              >
                {strings.challengeAcceptBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 7-Swap Target Picker */}
      {showSwapModal && (
        <div className="uno-modal-backdrop" data-testid="uno-swap-modal">
          <div className="uno-modal-card">
            <h3 className="uno-modal-title">{strings.swapTitle}</h3>
            <p className="uno-modal-desc">{strings.swapDesc}</p>
            <div className="uno-swap-grid">
              {swapCandidates.map((opp) => (
                <button
                  key={opp.id}
                  type="button"
                  className="uno-swap-option"
                  onClick={() => onSelectSwapTarget(opp.id)}
                  data-testid={`uno-swap-target-${opp.id}`}
                >
                  <img
                    src={getUnoAvatarUrl(opp.avatarId)}
                    alt={opp.displayName}
                    className="uno-modal-avatar"
                  />
                  <div className="uno-swap-meta">
                    <span className="uno-swap-name">{opp.displayName}</span>
                    <span className="uno-swap-count">
                      {opp.cardCount} {strings.cardsSuffix}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Rules Reference Drawer */}
      {showRules && (
        <div className="uno-modal-backdrop" onClick={onCloseRules} data-testid="uno-rules-drawer">
          <div className="uno-modal-card uno-rules-card" onClick={(e) => e.stopPropagation()}>
            <h3 className="uno-modal-title">{strings.rulesTitle}</h3>
            <div className="uno-rules-header-pills">
              <span className="uno-rule-badge uno-rule-badge--mode">
                {getUnoModeLabel(state.mode, strings)}
              </span>
              <span className="uno-rule-badge">
                {state.deckSize === 168 ? strings.rulesDeck168 : strings.rulesDeck108}
              </span>
            </div>
            <ul className="uno-rules-list">
              {activeRulePills.map((ruleText) => (
                <li key={ruleText} className="uno-rules-item">
                  <span className="uno-rules-check" aria-hidden="true">
                    ✓
                  </span>
                  <span>{ruleText}</span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="uno-btn uno-btn--primary uno-btn--full"
              onClick={onCloseRules}
            >
              {strings.rulesCloseBtn}
            </button>
          </div>
        </div>
      )}

      {/* Leave Confirmation Modal */}
      {showLeaveConfirm && (
        <div className="uno-modal-backdrop" data-testid="uno-leave-modal">
          <div className="uno-modal-card">
            <h3 className="uno-modal-title">{strings.leaveTitle}</h3>
            <p className="uno-modal-desc">{strings.leaveDesc}</p>
            <div className="uno-modal-row-actions">
              <button
                type="button"
                className="uno-btn uno-btn--ghost"
                onClick={onCancelLeave}
                data-testid="uno-leave-stay-btn"
              >
                {strings.stayBtn}
              </button>
              <button
                type="button"
                className="uno-btn uno-btn--danger"
                onClick={onConfirmLeave}
                data-testid="uno-leave-confirm-btn"
              >
                {strings.leaveBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Round Over / Match Victory Scoreboard */}
      {showScoreboard && (
        <div className="uno-modal-backdrop" data-testid="uno-scoreboard-modal">
          <div className="uno-modal-card uno-scoreboard-card">
            <img
              src={getUnoEmblemUrl('unoCrown')}
              alt=""
              className="uno-scoreboard-crown"
              draggable={false}
            />
            <h3 className="uno-modal-title uno-scoreboard-heading">
              {state.phase === 'round_over'
                ? strings.roundOverTitle
                : iWonMatch
                  ? strings.matchVictoryTitle
                  : strings.matchDefeatTitle}
            </h3>
            <p className="uno-modal-desc">
              {getRoundReasonLabel(state.roundWinReason, strings)} (+{state.roundPointsAwarded}{' '}
              {strings.pointsAwardedLabel})
            </p>

            <div className="uno-standings-list">
              {state.standings.map((row) => (
                <div
                  key={row.playerId}
                  className={`uno-standing-row${
                    row.playerId === myActorId ? ' uno-standing-row--me' : ''
                  }${row.rank === 1 ? ' uno-standing-row--first' : ''}`}
                >
                  <span className="uno-standing-rank">#{row.rank}</span>
                  <img
                    src={getUnoAvatarUrl(row.avatarId)}
                    alt={row.displayName}
                    className="uno-standing-avatar"
                  />
                  <div className="uno-standing-info">
                    <div className="uno-standing-name">
                      {row.displayName}
                      {row.eliminated && (
                        <span className="uno-standing-ko">{strings.eliminatedBadge}</span>
                      )}
                    </div>
                    <div className="uno-standing-sub">
                      {row.cardsRemaining} {strings.cardsSuffix}
                      {row.roundScore > 0 ? ` | +${row.roundScore}` : ''}
                    </div>
                  </div>
                  <div className="uno-standing-score">
                    <strong>{row.score}</strong>
                    {typeof row.eloDelta === 'number' && (
                      <span
                        className={
                          row.eloDelta >= 0 ? 'uno-elo-pos' : 'uno-elo-neg'
                        }
                      >
                        {row.eloDelta >= 0 ? `+${row.eloDelta}` : row.eloDelta} ELO
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="uno-modal-row-actions">
              {state.phase === 'round_over' ? (
                <button
                  type="button"
                  className="uno-btn uno-btn--primary"
                  onClick={onNextRound}
                  data-testid="uno-next-round-btn"
                >
                  {strings.nextRoundBtn}
                </button>
              ) : (
                <button
                  type="button"
                  className="uno-btn uno-btn--primary"
                  onClick={onPlayAgain}
                  data-testid="uno-play-again-btn"
                >
                  {strings.playAgainBtn}
                </button>
              )}
              <button
                type="button"
                className="uno-btn uno-btn--ghost"
                onClick={onBackToHub}
                data-testid="uno-back-hub-btn"
              >
                {strings.backToHubBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
