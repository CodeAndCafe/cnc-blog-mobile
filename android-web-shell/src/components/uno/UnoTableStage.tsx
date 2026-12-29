import type { CSSProperties } from 'react';
import { UnoCardFace } from './UnoCardFace';
import {
  getUnoAvatarUrl,
  getUnoCardBackUrl,
  getUnoEmblemUrl,
  getUnoFeltUrl,
  UNO_EMOTE_LIST,
  UNO_EMOTES,
} from './unoDecks';
import { getUnoColorLabel, getUnoModeLabel, type UnoUiStrings } from './unoStrings';
import type {
  UnoCard,
  UnoEmoteId,
  UnoMatchState,
  UnoPlayerState,
  UnoSortMode,
} from './unoTypes';

export interface UnoTableStageProps {
  state: UnoMatchState;
  myActorId: string;
  myHand: UnoCard[];
  playableIds: Set<string>;
  jumpInIds: Set<string>;
  selectedCardId: string | null;
  sortMode: UnoSortMode;
  turnSecondsLeft: number;
  muted: boolean;
  isOnline: boolean;
  showEmoteBar: boolean;
  activeCalloutText: string | null;
  activeCalloutColor: string | null;
  activeEmote: { playerId: string; emoteId: UnoEmoteId } | null;
  strings: UnoUiStrings;
  onCardClick: (card: UnoCard) => void;
  onDrawClick: () => void;
  onCallUno: () => void;
  onCatchUno: (targetPlayerId: string) => void;
  onToggleSort: () => void;
  onToggleMute: () => void;
  onToggleRules: () => void;
  onToggleEmotes: () => void;
  onSendEmote: (emoteId: UnoEmoteId) => void;
  onRequestLeave: () => void;
}

function getOrderedOpponents(state: UnoMatchState, myActorId: string): UnoPlayerState[] {
  const myIdx = Math.max(
    0,
    state.players.findIndex((p) => p.id === myActorId),
  );
  const out: UnoPlayerState[] = [];
  for (let offset = 1; offset < state.players.length; offset += 1) {
    out.push(state.players[(myIdx + offset) % state.players.length]);
  }
  return out;
}

function getSeatSlotClass(index: number, totalOpponents: number): string {
  if (totalOpponents <= 1) return 'uno-seat--top';
  if (totalOpponents === 2) return index === 0 ? 'uno-seat--top-left' : 'uno-seat--top-right';
  if (index === 0) return 'uno-seat--left';
  if (index === 1) return 'uno-seat--top';
  return 'uno-seat--right';
}

function getPhaseBannerText(
  state: UnoMatchState,
  myActorId: string,
  strings: UnoUiStrings,
): string {
  const isMine = state.currentPlayerId === myActorId;
  const activePlayer = state.players.find((p) => p.id === state.currentPlayerId);
  if (
    state.phase === 'awaiting_color' &&
    (state.pendingWild ? state.pendingWild.actorId === myActorId : isMine)
  ) {
    return strings.chooseColorHint;
  }
  if (state.phase === 'awaiting_swap_target' && state.pendingSwapActorId === myActorId) {
    return strings.chooseSwapHint;
  }
  if (state.phase === 'awaiting_challenge' && state.pendingChallenge?.challengerId === myActorId) {
    return strings.challengeTurnHint;
  }
  if (state.phase === 'awaiting_drawn_decision' && isMine) {
    return strings.drawnDecisionHint;
  }
  if (isMine) return strings.yourTurn;
  return `${strings.waitingTurn}: ${activePlayer?.displayName ?? ''}`;
}

export function UnoTableStage({
  state,
  myActorId,
  myHand,
  playableIds,
  jumpInIds,
  selectedCardId,
  sortMode,
  turnSecondsLeft,
  muted,
  isOnline,
  showEmoteBar,
  activeCalloutText,
  activeCalloutColor,
  activeEmote,
  strings,
  onCardClick,
  onDrawClick,
  onCallUno,
  onCatchUno,
  onToggleSort,
  onToggleMute,
  onToggleRules,
  onToggleEmotes,
  onSendEmote,
  onRequestLeave,
}: UnoTableStageProps) {
  const myPlayer = state.players.find((p) => p.id === myActorId) ?? state.players[0];
  const opponents = getOrderedOpponents(state, myActorId);
  const isMyTurn = state.phase === 'waiting_turn' && state.currentPlayerId === myActorId;
  const canDraw = isMyTurn && !myPlayer?.eliminated;
  const canCallUno =
    Boolean(myPlayer) &&
    !myPlayer.eliminated &&
    ((isMyTurn && myPlayer.hand.length === 2 && !myPlayer.unoPreArmed) ||
      (myPlayer.hand.length === 1 && myPlayer.unoVulnerable));

  const mercyLimit = state.rules.mercyLimit;
  const myMercyRatio = mercyLimit > 0 && myPlayer ? Math.min(1, myPlayer.cardCount / mercyLimit) : 0;
  const myMercyDanger = mercyLimit > 0 && myPlayer && myPlayer.cardCount >= mercyLimit - 5;

  const feltStyle = {
    backgroundImage: `url("${getUnoFeltUrl(state.tableTheme)}")`,
  } as CSSProperties;

  const discardCards =
    state.discardPreview.length > 0
      ? state.discardPreview
      : state.topDiscard
        ? [state.topDiscard]
        : [];

  return (
    <div
      className={`uno-stage uno-stage--color-${state.activeColor.toLowerCase()} uno-stage--theme-${state.tableTheme}`}
      style={feltStyle}
    >
      {/* Dynamic Ambient Color Aura */}
      <div
        className={`uno-ambient-aura uno-ambient-aura--${state.activeColor.toLowerCase()}`}
        aria-hidden="true"
      />

      {/* Top HUD Bar */}
      <header className="uno-topbar">
        <button
          type="button"
          className="uno-orb-btn"
          onClick={onRequestLeave}
          aria-label={strings.leaveAria}
          data-testid="uno-leave-btn"
        >
          ←
        </button>

        <div className="uno-topbar-center">
          <div className="uno-mode-pill">
            <span className="uno-mode-name">{getUnoModeLabel(state.mode, strings)}</span>
            <span className="uno-mode-sep">|</span>
            <span>
              {strings.roundLabel} {state.roundNumber}
              {state.rules.targetScore > 0
                ? ` / ${state.rules.targetScore}`
                : ` (${strings.singleRoundLabel})`}
            </span>
          </div>
          <div className="uno-status-pill" data-testid="uno-turn-status">
            <span
              className={`uno-color-dot uno-color-dot--${state.activeColor.toLowerCase()}`}
              aria-hidden="true"
            />
            <span className="uno-status-color">{getUnoColorLabel(state.activeColor, strings)}</span>
            <span className="uno-status-dir" title={state.direction === 1 ? strings.directionCw : strings.directionCcw}>
              {state.direction === 1 ? '↻' : '↺'}
            </span>
            <span className="uno-status-timer">{turnSecondsLeft}s</span>
            <span className="uno-net-tag">{isOnline ? strings.onlineBadge : strings.soloBadge}</span>
          </div>
        </div>

        <div className="uno-topbar-right">
          <button
            type="button"
            className="uno-orb-btn"
            onClick={onToggleRules}
            aria-label={strings.rulesAria}
            data-testid="uno-rules-btn"
          >
            ?
          </button>
          <button
            type="button"
            className="uno-orb-btn"
            onClick={onToggleMute}
            aria-label={muted ? strings.unmuteLabel : strings.muteLabel}
            data-testid="uno-mute-btn"
          >
            {muted ? '🔇' : '🔊'}
          </button>
          <button
            type="button"
            className={`uno-orb-btn${showEmoteBar ? ' uno-orb-btn--active' : ''}`}
            onClick={onToggleEmotes}
            aria-label={strings.emotesAria}
            data-testid="uno-emotes-btn"
          >
            😊
          </button>
        </div>
      </header>

      {/* Opponent Seats */}
      <section className="uno-opponents-layer" aria-label="Opponents">
        {opponents.map((opp, idx) => {
          const isActive = state.currentPlayerId === opp.id && state.phase !== 'round_over' && state.phase !== 'match_over';
          const oppMercyDanger = mercyLimit > 0 && opp.cardCount >= mercyLimit - 5 && !opp.eliminated;
          const oppMercyPct = mercyLimit > 0 ? Math.min(100, Math.round((opp.cardCount / mercyLimit) * 100)) : 0;
          const oppEmote = activeEmote?.playerId === opp.id ? UNO_EMOTES[activeEmote.emoteId] : null;
          const slotCls = getSeatSlotClass(idx, opponents.length);

          return (
            <div
              key={opp.id}
              className={`uno-seat ${slotCls}${isActive ? ' uno-seat--active' : ''}${
                opp.eliminated ? ' uno-seat--ko' : ''
              }${oppMercyDanger ? ' uno-seat--mercy-danger' : ''}`}
              data-testid={`uno-seat-${opp.id}`}
            >
              <div className="uno-seat-avatar-wrap">
                <img
                  src={getUnoAvatarUrl(opp.avatarId)}
                  alt={opp.displayName}
                  className="uno-seat-avatar"
                  draggable={false}
                />
                {isActive && <span className="uno-seat-timer-pill">{turnSecondsLeft}s</span>}
                {opp.unoCalled && opp.cardCount === 1 && !opp.eliminated && (
                  <span className="uno-seat-uno-flame" title="UNO">
                    UNO!
                  </span>
                )}
                {opp.eliminated && (
                  <span className="uno-seat-ko-stamp">{strings.eliminatedBadge}</span>
                )}
              </div>

              <div className="uno-seat-meta">
                <div className="uno-seat-name">{opp.displayName}</div>
                <div className="uno-seat-count-row">
                  <span className="uno-mini-fan" aria-hidden="true">
                    <img src={getUnoCardBackUrl(state.mode)} alt="" className="uno-mini-card" />
                  </span>
                  <span className="uno-seat-count">
                    {opp.cardCount} {strings.cardsSuffix}
                  </span>
                  {state.rules.targetScore > 0 && (
                    <span className="uno-seat-pts">{opp.score}p</span>
                  )}
                </div>
                {mercyLimit > 0 && !opp.eliminated && (
                  <div className="uno-mercy-track" aria-label={`Mercy ${opp.cardCount}/${mercyLimit}`}>
                    <div
                      className={`uno-mercy-fill${oppMercyDanger ? ' uno-mercy-fill--danger' : ''}`}
                      style={{ width: `${oppMercyPct}%` }}
                    />
                  </div>
                )}
              </div>

              {opp.unoVulnerable && !opp.eliminated && (
                <button
                  type="button"
                  className="uno-catch-btn"
                  onClick={() => onCatchUno(opp.id)}
                  data-testid={`uno-catch-btn-${opp.id}`}
                >
                  {strings.catchUnoBtn}
                </button>
              )}

              {oppEmote && (
                <div className="uno-emote-bubble" role="status">
                  <span>{oppEmote.symbol}</span>
                </div>
              )}
            </div>
          );
        })}
      </section>

      {/* Center Tabletop Arena */}
      <main className="uno-center-arena">
        <div
          className={`uno-direction-ring uno-direction-ring--${state.activeColor.toLowerCase()} ${
            state.direction === 1 ? 'uno-direction-ring--cw' : 'uno-direction-ring--ccw'
          }`}
          aria-hidden="true"
        >
          <span className="uno-dir-arrow uno-dir-arrow--n">{state.direction === 1 ? '➤' : '⮜'}</span>
          <span className="uno-dir-arrow uno-dir-arrow--s">{state.direction === 1 ? '⮜' : '➤'}</span>
        </div>

        <div className="uno-piles-cluster">
          {/* Interactive Draw Pile */}
          <div className="uno-draw-zone">
            <button
              type="button"
              className={`uno-draw-pile-btn${canDraw ? ' uno-draw-pile-btn--ready' : ''}${
                canDraw && state.pendingDrawCount > 0 ? ' uno-draw-pile-btn--penalty' : ''
              }`}
              disabled={!canDraw}
              onClick={onDrawClick}
              aria-label={
                state.pendingDrawCount > 0
                  ? `${strings.takePenaltyBtn} +${state.pendingDrawCount}`
                  : strings.drawCardBtn
              }
              data-testid="uno-draw-pile-btn"
            >
              <span className="uno-draw-stack-shadow" aria-hidden="true" />
              <img
                src={getUnoCardBackUrl(state.mode)}
                alt={strings.drawPileLabel}
                className="uno-draw-pile-img"
                draggable={false}
              />
              <span className="uno-draw-count-badge">{state.drawPileCount}</span>
              {canDraw && (
                <span className="uno-draw-cta">
                  {state.pendingDrawCount > 0
                    ? `${strings.takePenaltyBtn} +${state.pendingDrawCount}`
                    : strings.drawCardBtn}
                </span>
              )}
            </button>
          </div>

          {/* Fanned Discard Pile + Active Stack Badge */}
          <div className="uno-discard-zone" data-testid="uno-discard-pile">
            {discardCards.map((card, i) => {
              const isTop = i === discardCards.length - 1;
              const angle = ((card.id.charCodeAt(0) + i * 11) % 21) - 10;
              const offsetX = isTop ? 0 : (i - (discardCards.length - 1)) * 4;
              const offsetY = isTop ? 0 : (i - (discardCards.length - 1)) * 2;
              return (
                <div
                  key={isTop ? `${card.id}-${state.discardVersion}` : card.id}
                  className={`uno-discard-layer${isTop ? ' uno-discard-layer--top' : ''}`}
                  style={{
                    transform: `translate(${offsetX}px, ${offsetY}px) rotate(${isTop ? angle * 0.45 : angle}deg)`,
                    zIndex: i + 1,
                  }}
                >
                  <UnoCardFace card={card} size="lg" />
                </div>
              );
            })}

            {state.pendingDrawCount > 0 && (
              <div className="uno-stack-badge" data-testid="uno-stack-badge">
                <span className="uno-stack-eyebrow">{strings.stackBanner}</span>
                <strong>+{state.pendingDrawCount}</strong>
              </div>
            )}
          </div>
        </div>

        {/* Kinetic Action Callout Banner */}
        {activeCalloutText && (
          <div
            className={`uno-callout-banner${
              activeCalloutColor ? ` uno-callout-banner--${activeCalloutColor.toLowerCase()}` : ''
            }`}
            data-testid="uno-callout-banner"
            role="status"
          >
            {activeCalloutText}
          </div>
        )}
      </main>

      {/* Quick Emote Popover Bar */}
      {showEmoteBar && (
        <div className="uno-emote-bar" data-testid="uno-emote-bar">
          {UNO_EMOTE_LIST.map((em) => (
            <button
              key={em.id}
              type="button"
              className="uno-emote-chip"
              onClick={() => onSendEmote(em.id)}
              data-testid={`uno-emote-${em.id}`}
            >
              <span className="uno-emote-symbol">{em.symbol}</span>
            </button>
          ))}
        </div>
      )}

      {/* Bottom Ergonomic Player Dock & Curved Fan Hand */}
      <footer className="uno-player-dock">
        <div className="uno-dock-strip">
          <div className="uno-me-pill">
            <img
              src={getUnoAvatarUrl(myPlayer?.avatarId ?? 'fox')}
              alt={myPlayer?.displayName ?? 'You'}
              className="uno-me-avatar"
              draggable={false}
            />
            <div className="uno-me-info">
              <div className="uno-me-name-row">
                <span className="uno-me-name">{myPlayer?.displayName}</span>
                <span className="uno-me-count">
                  {myHand.length} {strings.cardsSuffix}
                </span>
              </div>
              <div className="uno-me-turn-hint">
                {getPhaseBannerText(state, myActorId, strings)}
              </div>
              {mercyLimit > 0 && myPlayer && (
                <div className="uno-mercy-track uno-mercy-track--me">
                  <div
                    className={`uno-mercy-fill${myMercyDanger ? ' uno-mercy-fill--danger' : ''}`}
                    style={{ width: `${Math.round(myMercyRatio * 100)}%` }}
                  />
                  <span className="uno-mercy-label">
                    {myPlayer.cardCount}/{mercyLimit}
                    {myMercyDanger ? ` ${strings.mercyDanger}` : ''}
                  </span>
                </div>
              )}
            </div>
            {activeEmote?.playerId === myActorId && (
              <span className="uno-emote-bubble uno-emote-bubble--me">
                {UNO_EMOTES[activeEmote.emoteId].symbol}
              </span>
            )}
          </div>

          <div className="uno-dock-controls">
            <button
              type="button"
              className="uno-chip-btn"
              onClick={onToggleSort}
              data-testid="uno-sort-btn"
            >
              ⇅ {sortMode === 'color' ? strings.sortColor : strings.sortValue}
            </button>

            {canCallUno ? (
              <button
                type="button"
                className="uno-panic-btn"
                onClick={onCallUno}
                data-testid="uno-call-btn"
              >
                <img src={getUnoEmblemUrl('unoCrown')} alt="" className="uno-panic-crown" />
                <span>{strings.unoBtn}</span>
              </button>
            ) : myPlayer?.unoPreArmed ? (
              <span className="uno-armed-pill" data-testid="uno-armed-badge">
                {strings.unoArmed}
              </span>
            ) : myPlayer?.unoCalled && myHand.length === 1 ? (
              <span className="uno-armed-pill uno-armed-pill--safe">{strings.unoSafe}</span>
            ) : null}
          </div>
        </div>

        {/* Ergonomic Curved Fan Hand */}
        <div className="uno-hand-scroller" data-testid="uno-player-hand">
          <div className={`uno-hand-fan${myHand.length > 9 ? ' uno-hand-fan--dense' : ''}`}>
            {myHand.map((card, idx) => {
              const isPlayable = playableIds.has(card.id);
              const isJumpIn = jumpInIds.has(card.id);
              const isSelected = selectedCardId === card.id;
              const centerIdx = (myHand.length - 1) / 2;
              const spread = myHand.length > 1 ? (idx - centerIdx) / Math.max(1, centerIdx) : 0;
              const fanRot = myHand.length <= 12 ? spread * 8 : spread * 4;
              const fanArcY = Math.abs(spread) * (myHand.length <= 12 ? 9 : 4);
              const cardStyle = {
                '--uno-fan-rot': `${fanRot.toFixed(1)}deg`,
                '--uno-fan-y': `${fanArcY.toFixed(1)}px`,
                zIndex: isSelected ? 40 : isPlayable ? 15 + idx : idx + 1,
              } as CSSProperties;

              return (
                <UnoCardFace
                  key={card.id}
                  card={card}
                  size="md"
                  playable={isPlayable}
                  jumpIn={isJumpIn}
                  selected={isSelected}
                  dimmed={!isPlayable && (isMyTurn || state.phase === 'awaiting_drawn_decision')}
                  jumpInLabel={strings.jumpInBadge}
                  style={cardStyle}
                  className="uno-hand-card"
                  testId={`uno-hand-card-${card.id}`}
                  onClick={() => onCardClick(card)}
                />
              );
            })}
          </div>
        </div>
      </footer>
    </div>
  );
}
