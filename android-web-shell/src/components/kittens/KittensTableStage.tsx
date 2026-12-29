import type { CSSProperties } from 'react';
import type { LocaleCode } from '../../shell/shellTypes';
import { KittensCardFace } from './KittensCardFace';
import {
  getKittensAvatarUrl,
  getKittensCardBackUrl,
  getKittensFeltUrl,
  KITTENS_EMOTE_LIST,
  KITTENS_EMOTES,
} from './kittensDecks';
import {
  getKittensCardName,
  getKittensComboLabel,
  getKittensModeLabel,
  type KittensUiStrings,
} from './kittensStrings';
import type {
  KittensCard,
  KittensComboKind,
  KittensEmoteId,
  KittensMatchState,
  KittensPlayerState,
  KittensSortMode,
} from './kittensTypes';

export interface KittensTableStageProps {
  state: KittensMatchState;
  locale: LocaleCode;
  myActorId: string;
  myHand: KittensCard[];
  playableIds: Set<string>;
  selectedCardIds: string[];
  detectedCombo: KittensComboKind | null;
  comboMode: boolean;
  sortMode: KittensSortMode;
  turnSecondsLeft: number;
  nopeRemainingMs: number;
  canViewerNope: boolean;
  canViewerPassNope: boolean;
  muted: boolean;
  isOnline: boolean;
  showEmoteBar: boolean;
  activeCallout: { text: string; accent: string } | null;
  activeEmote: { playerId: string; emoteId: KittensEmoteId } | null;
  strings: KittensUiStrings;
  onCardClick: (card: KittensCard) => void;
  onDrawClick: () => void;
  onPlayNope: () => void;
  onPassNope: () => void;
  onTriggerCombo: () => void;
  onClearSelection: () => void;
  onToggleComboMode: () => void;
  onToggleSort: () => void;
  onOpenDiscardInspector: () => void;
  onToggleMute: () => void;
  onToggleRules: () => void;
  onToggleEmotes: () => void;
  onSendEmote: (emoteId: KittensEmoteId) => void;
  onRequestLeave: () => void;
}

function getOrderedOpponents(state: KittensMatchState, myActorId: string): KittensPlayerState[] {
  const myIdx = Math.max(
    0,
    state.players.findIndex((p) => p.id === myActorId),
  );
  const out: KittensPlayerState[] = [];
  for (let offset = 1; offset < state.players.length; offset += 1) {
    out.push(state.players[(myIdx + offset) % state.players.length]);
  }
  return out;
}

function getComboCtaLabel(combo: KittensComboKind, s: KittensUiStrings): string {
  if (combo === 'pair') return s.comboPairCta;
  if (combo === 'triple') return s.comboTripleCta;
  return s.comboFiveCta;
}

export function KittensTableStage({
  state,
  locale,
  myActorId,
  myHand,
  playableIds,
  selectedCardIds,
  detectedCombo,
  comboMode,
  sortMode,
  turnSecondsLeft,
  nopeRemainingMs,
  canViewerNope,
  canViewerPassNope,
  muted,
  isOnline,
  showEmoteBar,
  activeCallout,
  activeEmote,
  strings,
  onCardClick,
  onDrawClick,
  onPlayNope,
  onPassNope,
  onTriggerCombo,
  onClearSelection,
  onToggleComboMode,
  onToggleSort,
  onOpenDiscardInspector,
  onToggleMute,
  onToggleRules,
  onToggleEmotes,
  onSendEmote,
  onRequestLeave,
}: KittensTableStageProps) {
  const myPlayer = state.players.find((p) => p.id === myActorId) ?? state.players[0];
  const opponents = getOrderedOpponents(state, myActorId);
  const isMyTurn = state.phase === 'waiting_turn' && state.currentPlayerId === myActorId;
  const canDraw = isMyTurn && Boolean(myPlayer?.alive);
  const activePlayer = state.players.find((p) => p.id === state.currentPlayerId);
  const selectedSet = new Set(selectedCardIds);

  const bombPct = Math.max(0, Math.min(100, Math.round(state.bombChancePct)));
  const dangerLevel =
    state.topCardPublic || bombPct >= 45
      ? 'high'
      : bombPct >= 20
        ? 'mid'
        : 'low';

  const nopeRatio =
    state.phase === 'nope_window' && state.nopeWindowMs > 0
      ? Math.max(0, Math.min(100, Math.round((nopeRemainingMs / state.nopeWindowMs) * 100)))
      : 0;
  const pa = state.pendingAction;
  const paActor = pa ? state.players.find((p) => p.id === pa.actorId) : null;
  const paLabel = pa
    ? pa.kind === 'card' && pa.cardCode
      ? getKittensCardName(pa.cardCode, locale)
      : getKittensComboLabel(pa.comboKind, strings)
    : '';
  const isNopeCancelled = Boolean(pa && pa.nopeCount % 2 === 1);
  const myAlreadyPassed = Boolean(pa && pa.passedActorIds.includes(myActorId));

  const latestLog =
    state.actionLog.length > 0
      ? state.actionLog[state.actionLog.length - 1].text
      : strings.actionLogEmpty;

  const feltStyle = {
    backgroundImage: `url("${getKittensFeltUrl(state.tableTheme)}")`,
  } as CSSProperties;

  return (
    <div
      className={`ek-stage ek-stage--theme-${state.tableTheme} ek-stage--danger-${dangerLevel}`}
      style={feltStyle}
    >
      {/* Dynamic Bomb Tension Ambient Aura */}
      <div
        className={`ek-danger-aura ek-danger-aura--${dangerLevel}`}
        aria-hidden="true"
      />

      {/* Top HUD Bar */}
      <header className="ek-topbar">
        <button
          type="button"
          className="ek-orb-btn"
          onClick={onRequestLeave}
          aria-label={strings.leaveAria}
          data-testid="ek-leave-btn"
        >
          ←
        </button>

        <div className="ek-topbar-center">
          <div className="ek-mode-pill">
            <span className="ek-mode-name">{getKittensModeLabel(state.mode, strings)}</span>
            <span className="ek-mode-sep">|</span>
            <span>
              {strings.turnLabel} #{state.turnNumber}
            </span>
          </div>
          <div className="ek-status-pill" data-testid="ek-turn-status">
            <span
              className={`ek-risk-dot ek-risk-dot--${dangerLevel}`}
              aria-hidden="true"
            />
            <span className="ek-status-risk">{bombPct}%</span>
            <span
              className="ek-status-dir"
              title={state.direction === 1 ? strings.directionCw : strings.directionCcw}
            >
              {state.direction === 1 ? '↻' : '↺'}
            </span>
            <span className="ek-status-timer">{turnSecondsLeft}s</span>
            <span className="ek-net-tag">{isOnline ? strings.onlineBadge : strings.soloBadge}</span>
          </div>
        </div>

        <div className="ek-topbar-right">
          <button
            type="button"
            className="ek-orb-btn"
            onClick={onToggleRules}
            aria-label={strings.rulesAria}
            data-testid="ek-rules-btn"
          >
            ?
          </button>
          <button
            type="button"
            className="ek-orb-btn"
            onClick={onToggleMute}
            aria-label={muted ? strings.unmuteLabel : strings.muteLabel}
            data-testid="ek-mute-btn"
          >
            {muted ? '🔇' : '🔊'}
          </button>
          <button
            type="button"
            className={`ek-orb-btn${showEmoteBar ? ' ek-orb-btn--active' : ''}`}
            onClick={onToggleEmotes}
            aria-label={strings.emotesAria}
            data-testid="ek-emotes-btn"
          >
            😺
          </button>
        </div>
      </header>

      {/* Opponent Seats Top Arc (1..4 opponents) */}
      <section
        className={`ek-opponents-layer${opponents.length >= 4 ? ' ek-opponents-layer--quad' : ''}`}
        aria-label="Opponents"
      >
        {opponents.map((opp) => {
          const isActive = state.currentPlayerId === opp.id && state.phase !== 'match_over';
          const oppEmote = activeEmote?.playerId === opp.id ? KITTENS_EMOTES[activeEmote.emoteId] : null;
          return (
            <div
              key={opp.id}
              className={`ek-seat${isActive ? ' ek-seat--active' : ''}${
                opp.eliminated ? ' ek-seat--dead' : ''
              }${opp.isBlind ? ' ek-seat--blind' : ''}`}
              data-testid={`ek-seat-${opp.id}`}
            >
              <div className="ek-seat-avatar-wrap">
                <img
                  src={getKittensAvatarUrl(opp.avatarId)}
                  alt={opp.displayName}
                  className="ek-seat-avatar"
                  draggable={false}
                />
                {isActive && <span className="ek-seat-timer">{turnSecondsLeft}s</span>}
                {opp.eliminated && (
                  <span className="ek-seat-skull" title={strings.explodedBadge}>
                    💀
                  </span>
                )}
                {opp.isBlind && !opp.eliminated && (
                  <span className="ek-seat-blind-pill" title={strings.blindBadge}>
                    🙈
                  </span>
                )}
              </div>

              <div className="ek-seat-meta">
                <div className="ek-seat-name">{opp.displayName}</div>
                <div className="ek-seat-sub">
                  {opp.eliminated ? (
                    <span className="ek-seat-dead-tag">{strings.explodedBadge}</span>
                  ) : (
                    <>
                      <span className="ek-seat-count">
                        🃏 {opp.cardCount}
                      </span>
                      {isActive && state.turnsRemaining > 1 && (
                        <span className="ek-seat-atk-tag">x{state.turnsRemaining}</span>
                      )}
                    </>
                  )}
                </div>
              </div>

              {oppEmote && (
                <div className="ek-emote-bubble" role="status">
                  {oppEmote.symbol}
                </div>
              )}
            </div>
          );
        })}
      </section>

      {/* Center Bomb-Tension Tabletop Arena */}
      <main className="ek-center-arena">
        {/* Live Bomb Tension Meter */}
        <div className={`ek-tension-meter ek-tension-meter--${dangerLevel}`} data-testid="ek-tension-meter">
          <div className="ek-tension-row">
            <span className="ek-tension-label">
              💣 {strings.bombRiskLabel}: <strong>{bombPct}%</strong>
            </span>
            <span className="ek-tension-sub">
              {strings.hazardsLeftLabel}: {state.explodingRemaining} | {strings.drawPileLabel}:{' '}
              {state.drawPileCount}
            </span>
          </div>
          <div className="ek-tension-track">
            <div className="ek-tension-fill" style={{ width: `${Math.max(4, bombPct)}%` }} />
          </div>
        </div>

        {/* Public Face-Up Imploding Kitten Warning */}
        {state.topCardPublic && (
          <div className="ek-imploding-alert" data-testid="ek-imploding-top-warning" role="alert">
            ☢️ {strings.implodingTopWarning}
          </div>
        )}

        {/* Live NOPE! / YUP! Interrupt Banner */}
        {state.phase === 'nope_window' && pa && (
          <div
            className={`ek-nope-banner${isNopeCancelled ? ' ek-nope-banner--cancelled' : ''}`}
            data-testid="ek-nope-banner"
            role="region"
            aria-label={strings.nopeBannerTitle}
          >
            <div className="ek-nope-head">
              <span className="ek-nope-title">
                {paActor?.displayName ?? ''}: <strong>{paLabel}</strong>
              </span>
              <span className={`ek-nope-state-chip${isNopeCancelled ? ' ek-nope-state-chip--cancel' : ''}`}>
                {pa.nopeCount > 0
                  ? `${isNopeCancelled ? 'NOPE' : 'YUP'} x${pa.nopeCount} -> ${
                      isNopeCancelled ? strings.nopeCancelledState : strings.nopeActiveState
                    }`
                  : strings.nopeActiveState}
              </span>
            </div>

            <div className="ek-nope-timer-track">
              <div className="ek-nope-timer-fill" style={{ width: `${nopeRatio}%` }} />
            </div>

            <div className="ek-nope-actions">
              {canViewerNope && (
                <button
                  type="button"
                  className="ek-nope-slap-btn"
                  onClick={onPlayNope}
                  data-testid="ek-nope-btn"
                >
                  ✋ {isNopeCancelled ? strings.yupSlapBtn : strings.nopeSlapBtn}
                </button>
              )}
              {canViewerPassNope ? (
                <button
                  type="button"
                  className="ek-nope-pass-btn"
                  onClick={onPassNope}
                  data-testid="ek-pass-nope-btn"
                >
                  {strings.passNopeBtn}
                </button>
              ) : myAlreadyPassed ? (
                <span className="ek-nope-passed-tag">{strings.passedNopeBadge}</span>
              ) : null}
            </div>
          </div>
        )}

        {/* Draw Pile + Discard Stack + Big Tactile DRAW Button */}
        <div className="ek-piles-cluster">
          <div className="ek-draw-pile-wrap">
            <button
              type="button"
              className={`ek-draw-pile-card${canDraw ? ' ek-draw-pile-card--ready' : ''}${
                state.topCardPublic ? ' ek-draw-pile-card--imploding' : ''
              }`}
              disabled={!canDraw}
              onClick={onDrawClick}
              aria-label={strings.drawBtn}
              data-testid="ek-draw-pile-btn"
            >
              <span className="ek-draw-stack-shadow" aria-hidden="true" />
              {state.topCardPublic ? (
                <KittensCardFace card={state.topCardPublic} locale={locale} size="lg" />
              ) : (
                <img
                  src={getKittensCardBackUrl(state.mode)}
                  alt={strings.drawPileLabel}
                  className="ek-draw-pile-img"
                  draggable={false}
                />
              )}
              <span className="ek-draw-count-pill">{state.drawPileCount}</span>
              <span className={`ek-draw-risk-pill ek-draw-risk-pill--${dangerLevel}`}>
                💣 {bombPct}%
              </span>
            </button>
          </div>

          <div className="ek-center-actions">
            <button
              type="button"
              className={`ek-draw-cta-btn${canDraw ? ' ek-draw-cta-btn--active' : ''}${
                state.turnsRemaining > 1 ? ' ek-draw-cta-btn--attacked' : ''
              }`}
              disabled={!canDraw}
              onClick={onDrawClick}
              data-testid="ek-draw-btn"
            >
              <span className="ek-draw-cta-main">
                {state.turnsRemaining > 1 ? strings.drawAttackedBtn : strings.drawBtn}
              </span>
              {state.turnsRemaining > 1 && (
                <span className="ek-draw-cta-turns" data-testid="ek-turns-remaining-badge">
                  {strings.turnsRemainingLabel}: x{state.turnsRemaining}
                </span>
              )}
            </button>

            <button
              type="button"
              className="ek-discard-btn"
              onClick={onOpenDiscardInspector}
              aria-label={strings.discardInspectorTitle}
              data-testid="ek-discard-pile-btn"
            >
              {state.topDiscard ? (
                <>
                  <KittensCardFace card={state.topDiscard} locale={locale} size="sm" />
                  <span className="ek-discard-count-pill">{state.discardCount}</span>
                </>
              ) : (
                <span className="ek-discard-empty-slot">
                  <span>{strings.discardPileLabel}</span>
                  <strong>0</strong>
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Live Action Feed Ticker */}
        <div className="ek-log-ticker" data-testid="ek-action-ticker">
          {latestLog}
        </div>

        {/* Kinetic Callout Banner */}
        {activeCallout && (
          <div
            className={`ek-callout-banner ek-callout-banner--${activeCallout.accent}`}
            data-testid="ek-callout-banner"
            role="status"
          >
            {activeCallout.text}
          </div>
        )}
      </main>

      {/* Quick Emote Popover Bar */}
      {showEmoteBar && (
        <div className="ek-emote-bar" data-testid="ek-emote-bar">
          {KITTENS_EMOTE_LIST.map((em) => (
            <button
              key={em.id}
              type="button"
              className="ek-emote-chip"
              onClick={() => onSendEmote(em.id)}
              data-testid={`ek-emote-${em.id}`}
            >
              <span>{em.symbol}</span>
            </button>
          ))}
        </div>
      )}

      {/* Bottom Ergonomic Player Dock & Fanned Hand */}
      <footer className="ek-player-dock">
        {/* Combo Selection Bar */}
        {(selectedCardIds.length > 0 || comboMode) && isMyTurn && !myPlayer?.isBlind && (
          <div className="ek-combo-bar" data-testid="ek-combo-bar">
            {detectedCombo ? (
              <button
                type="button"
                className="ek-combo-fire-btn"
                onClick={onTriggerCombo}
                data-testid="ek-play-combo-btn"
              >
                ✨ {getComboCtaLabel(detectedCombo, strings)}
              </button>
            ) : (
              <span className="ek-combo-hint">
                {selectedCardIds.length > 0
                  ? `${selectedCardIds.length} ${strings.cardsSuffix} - ${strings.comboHintInvalid}`
                  : strings.comboHintInvalid}
              </span>
            )}
            <button
              type="button"
              className="ek-combo-clear-btn"
              onClick={onClearSelection}
              data-testid="ek-combo-clear-btn"
            >
              {strings.comboClearBtn}
            </button>
          </div>
        )}

        {/* Blind Curse Alert */}
        {myPlayer?.isBlind && (
          <div className="ek-blind-banner" data-testid="ek-blind-banner">
            🙈 {strings.blindHandNotice}
          </div>
        )}

        <div className="ek-dock-strip">
          <div className="ek-me-pill">
            <img
              src={getKittensAvatarUrl(myPlayer?.avatarId ?? 'bomber')}
              alt={myPlayer?.displayName ?? 'You'}
              className="ek-me-avatar"
              draggable={false}
            />
            <div className="ek-me-info">
              <div className="ek-me-name-row">
                <span className="ek-me-name">{myPlayer?.displayName}</span>
                <span className="ek-me-count">
                  {myHand.length} {strings.cardsSuffix}
                </span>
              </div>
              <div className="ek-me-turn-hint">
                {isMyTurn
                  ? `${strings.yourTurn}${state.turnsRemaining > 1 ? ` (x${state.turnsRemaining})` : ''}`
                  : `${strings.waitingTurn}: ${activePlayer?.displayName ?? ''}`}
              </div>
            </div>
            {activeEmote?.playerId === myActorId && (
              <span className="ek-emote-bubble ek-emote-bubble--me">
                {KITTENS_EMOTES[activeEmote.emoteId].symbol}
              </span>
            )}
          </div>

          <div className="ek-dock-controls">
            {isMyTurn && !myPlayer?.isBlind && (
              <button
                type="button"
                className={`ek-chip-btn${comboMode ? ' ek-chip-btn--active' : ''}`}
                onClick={onToggleComboMode}
                data-testid="ek-combo-toggle-btn"
              >
                🃏 {comboMode ? strings.comboModeOnBtn : strings.comboModeBtn}
              </button>
            )}
            <button
              type="button"
              className="ek-chip-btn"
              onClick={onToggleSort}
              data-testid="ek-sort-btn"
            >
              ⇅ {sortMode === 'category' ? strings.sortCategory : strings.sortCode}
            </button>
          </div>
        </div>

        {/* Ergonomic Fanned Hand */}
        <div className="ek-hand-scroller" data-testid="ek-player-hand">
          <div className={`ek-hand-fan${myHand.length > 8 ? ' ek-hand-fan--dense' : ''}`}>
            {myHand.map((card, idx) => {
              const isSelected = selectedSet.has(card.id);
              const isPlayable = playableIds.has(card.id);
              const centerIdx = (myHand.length - 1) / 2;
              const spread = myHand.length > 1 ? (idx - centerIdx) / Math.max(1, centerIdx) : 0;
              const fanRot = myHand.length <= 10 ? spread * 4.5 : spread * 2.5;
              const fanArcY = Math.abs(spread) * (myHand.length <= 10 ? 4 : 2);
              const cardStyle = {
                '--ek-fan-rot': `${fanRot.toFixed(1)}deg`,
                '--ek-fan-y': `${fanArcY.toFixed(1)}px`,
                zIndex: isSelected ? 45 : isPlayable ? 16 + idx : idx + 1,
              } as CSSProperties;

              return (
                <KittensCardFace
                  key={card.id}
                  card={card}
                  mode={state.mode}
                  locale={locale}
                  size="md"
                  playable={isPlayable && !comboMode}
                  selected={isSelected}
                  dimmed={
                    !isSelected &&
                    !comboMode &&
                    isMyTurn &&
                    !isPlayable &&
                    card.category !== 'cat'
                  }
                  style={cardStyle}
                  className="ek-hand-card"
                  testId={`ek-hand-card-${card.id}`}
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
