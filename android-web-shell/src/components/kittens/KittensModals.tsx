import { useEffect, useMemo, useState } from 'react';
import type { LocaleCode } from '../../shell/shellTypes';
import { KittensCardFace } from './KittensCardFace';
import {
  getKittensAvatarUrl,
  isHazardCard,
  KITTENS_CARD_CATALOG,
  KITTENS_REQUESTABLE_CODES,
} from './kittensDecks';
import {
  getKittensCardName,
  getKittensModeLabel,
  type KittensUiStrings,
} from './kittensStrings';
import type {
  KittensCard,
  KittensCardCode,
  KittensMatchState,
  KittensPlayerState,
} from './kittensTypes';

export type KittensTargetPickerContext =
  | { kind: 'card'; cardId: string; cardCode: KittensCardCode; requireCards: boolean }
  | { kind: 'combo_pair'; cardIds: string[] }
  | { kind: 'combo_triple'; cardIds: string[] };

export interface KittensModalsProps {
  state: KittensMatchState;
  locale: LocaleCode;
  myActorId: string;
  myHand: KittensCard[];
  strings: KittensUiStrings;
  showRules: boolean;
  showLeaveConfirm: boolean;
  showDiscardInspector: boolean;
  targetPicker: KittensTargetPickerContext | null;
  tripleCodePicker: { cardIds: string[]; targetPlayerId: string } | null;
  fiveDiscardPicker: { cardIds: string[] } | null;
  onPlaceBomb: (insertIndex: number) => void;
  onPlaceImploding: (insertIndex: number) => void;
  onPlaceBury: (insertIndex: number) => void;
  onCommitAlterFuture: (orderedCardIds: string[]) => void;
  onDismissPeek: () => void;
  onGiveFavorCard: (cardId: string) => void;
  onSelectTarget: (targetPlayerId: string) => void;
  onCancelTargetPicker: () => void;
  onSelectTripleCode: (code: KittensCardCode) => void;
  onCancelTripleCode: () => void;
  onSelectFiveDiscard: (discardCardId: string) => void;
  onCancelFiveDiscard: () => void;
  onCloseDiscardInspector: () => void;
  onCloseRules: () => void;
  onCancelLeave: () => void;
  onConfirmLeave: () => void;
  onPlayAgain: () => void;
  onBackToHub: () => void;
}

function getRequestableCodesForMode(mode: KittensMatchState['mode']): KittensCardCode[] {
  const implodingOnly = new Set<KittensCardCode>([
    'targeted_attack',
    'reverse',
    'alter_future',
    'draw_bottom',
    'feral_cat',
  ]);
  const chaosOnly = new Set<KittensCardCode>([
    'super_skip',
    'swap_top_bottom',
    'bury',
    'catomic_bomb',
    'curse_cat_butt',
    'streaking_kitten',
  ]);
  return KITTENS_REQUESTABLE_CODES.filter((code) => {
    if (mode === 'classic') return !implodingOnly.has(code) && !chaosOnly.has(code);
    if (mode === 'imploding') return !chaosOnly.has(code);
    return true;
  });
}

export function KittensModals({
  state,
  locale,
  myActorId,
  myHand,
  strings,
  showRules,
  showLeaveConfirm,
  showDiscardInspector,
  targetPicker,
  tripleCodePicker,
  fiveDiscardPicker,
  onPlaceBomb,
  onPlaceImploding,
  onPlaceBury,
  onCommitAlterFuture,
  onDismissPeek,
  onGiveFavorCard,
  onSelectTarget,
  onCancelTargetPicker,
  onSelectTripleCode,
  onCancelTripleCode,
  onSelectFiveDiscard,
  onCancelFiveDiscard,
  onCloseDiscardInspector,
  onCloseRules,
  onCancelLeave,
  onConfirmLeave,
  onPlayAgain,
  onBackToHub,
}: KittensModalsProps) {
  const [depthIndex, setDepthIndex] = useState<number>(0);
  const [alterCards, setAlterCards] = useState<KittensCard[]>([]);

  const isMyDefusePlace =
    state.phase === 'awaiting_defuse_place' &&
    (state.pendingActorId === myActorId || state.pendingBombActorId === myActorId);
  const isMyImplodingPlace =
    state.phase === 'awaiting_imploding_place' &&
    (state.pendingActorId === myActorId || state.pendingBombActorId === myActorId);
  const isMyBuryPlace =
    state.phase === 'awaiting_bury_place' && state.currentPlayerId === myActorId;
  const isMyAlterFuture =
    state.phase === 'awaiting_alter_future' &&
    state.currentPlayerId === myActorId &&
    state.privatePeekCards.length > 0;
  const isMySeeFuture =
    state.phase === 'waiting_turn' &&
    state.privatePeekCards.length > 0 &&
    (!state.peekOwnerId || state.peekOwnerId === myActorId);
  const isMyFavorGive =
    state.phase === 'awaiting_favor_give' && state.pendingFavor?.targetId === myActorId;

  useEffect(() => {
    if (isMyDefusePlace || isMyImplodingPlace || isMyBuryPlace) {
      setDepthIndex(0);
    }
  }, [isMyDefusePlace, isMyImplodingPlace, isMyBuryPlace, state.turnNumber]);

  const peekIdsKey = state.privatePeekCards.map((c) => c.id).join(',');
  useEffect(() => {
    if (isMyAlterFuture) {
      setAlterCards(state.privatePeekCards.map((c) => ({ ...c })));
    }
  }, [isMyAlterFuture, peekIdsKey, state.privatePeekCards]);

  const targetCandidates: KittensPlayerState[] = useMemo(() => {
    if (!targetPicker) return [];
    const needCards =
      targetPicker.kind === 'combo_pair' ||
      targetPicker.kind === 'combo_triple' ||
      targetPicker.requireCards;
    return state.players.filter(
      (p) => p.alive && p.id !== myActorId && (!needCards || p.cardCount > 0),
    );
  }, [targetPicker, state.players, myActorId]);

  const nonHazardDiscards = useMemo(
    () => [...state.discardPile].reverse().filter((c) => !isHazardCard(c.code)),
    [state.discardPile],
  );

  const requestableCodes = useMemo(
    () => getRequestableCodesForMode(state.mode),
    [state.mode],
  );

  const moveAlterCard = (idx: number, delta: -1 | 1) => {
    setAlterCards((prev) => {
      const target = idx + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const tmp = copy[idx];
      copy[idx] = copy[target];
      copy[target] = tmp;
      return copy;
    });
  };

  const renderPlacementModal = (
    kind: 'defuse' | 'imploding' | 'bury',
    title: string,
    desc: string,
    previewCard: KittensCard | null,
    onSubmit: (idx: number) => void,
  ) => {
    const maxSlot = Math.max(0, state.drawPileCount);
    const clampedDepth = Math.max(0, Math.min(maxSlot, depthIndex));
    const presets: Array<{ label: string; value: number; testKey: string }> = [
      { label: strings.depthTopLabel, value: 0, testKey: 'top' },
      ...(maxSlot >= 1 ? [{ label: strings.depthSecondLabel, value: 1, testKey: 'pos2' }] : []),
      ...(maxSlot >= 2 ? [{ label: strings.depthThirdLabel, value: 2, testKey: 'pos3' }] : []),
      ...(maxSlot >= 3 ? [{ label: strings.depthFourthLabel, value: 3, testKey: 'pos4' }] : []),
      { label: strings.depthBottomLabel, value: maxSlot, testKey: 'bottom' },
    ];

    return (
      <div className="ek-modal-backdrop" data-testid={`ek-${kind}-modal`}>
        <div className="ek-modal-card ek-modal-card--centered">
          <h3 className="ek-modal-title">{title}</h3>
          <p className="ek-modal-desc">{desc}</p>

          {previewCard && (
            <div className="ek-modal-preview-card">
              <KittensCardFace card={previewCard} mode={state.mode} locale={locale} size="md" />
            </div>
          )}

          <div className="ek-depth-presets">
            {presets.map((p) => (
              <button
                key={p.testKey}
                type="button"
                className={`ek-depth-chip${clampedDepth === p.value ? ' ek-depth-chip--active' : ''}`}
                onClick={() => setDepthIndex(p.value)}
                data-testid={`ek-depth-${p.testKey}`}
              >
                {p.label}
              </button>
            ))}
            <button
              type="button"
              className="ek-depth-chip ek-depth-chip--random"
              onClick={() => onSubmit(-1)}
              data-testid="ek-depth-random"
            >
              🎲 {strings.depthRandomLabel}
            </button>
          </div>

          <div className="ek-slider-box">
            <div className="ek-slider-label-row">
              <span>{strings.depthSliderLabel}</span>
              <strong data-testid="ek-depth-value">
                #{clampedDepth + 1} / {maxSlot + 1}
              </strong>
            </div>
            <input
              type="range"
              min={0}
              max={maxSlot}
              value={clampedDepth}
              onChange={(e) => setDepthIndex(Number(e.target.value))}
              className="ek-depth-slider"
              data-testid="ek-depth-slider"
            />
          </div>

          <button
            type="button"
            className="ek-btn ek-btn--primary ek-btn--full"
            onClick={() => onSubmit(clampedDepth)}
            data-testid="ek-place-confirm-btn"
          >
            {strings.confirmPlaceBtn} (#{clampedDepth + 1})
          </button>
        </div>
      </div>
    );
  };

  const iWon = state.winnerId === myActorId;

  return (
    <>
      {/* 1. Defuse Secret Bomb Placement */}
      {isMyDefusePlace &&
        renderPlacementModal(
          'defuse',
          strings.defuseModalTitle,
          strings.defuseModalDesc,
          { id: 'ek_preview', code: 'exploding_kitten', category: 'hazard' },
          onPlaceBomb,
        )}

      {/* 2. Imploding Kitten Face-Up Placement */}
      {isMyImplodingPlace &&
        renderPlacementModal(
          'imploding',
          strings.implodingModalTitle,
          strings.implodingModalDesc,
          { id: 'ik_preview', code: 'imploding_kitten', category: 'hazard', faceUp: true },
          onPlaceImploding,
        )}

      {/* 3. Bury Private Placement */}
      {isMyBuryPlace &&
        renderPlacementModal(
          'bury',
          strings.buryModalTitle,
          strings.buryModalDesc,
          state.pendingBuryCard ?? state.privatePeekCards[0] ?? null,
          onPlaceBury,
        )}

      {/* 4. Alter the Future Reorder Modal */}
      {isMyAlterFuture && (
        <div className="ek-modal-backdrop" data-testid="ek-alter-future-modal">
          <div className="ek-modal-card ek-modal-card--centered">
            <h3 className="ek-modal-title">✨ {strings.alterFutureTitle}</h3>
            <p className="ek-modal-desc">
              {strings.alterFutureDesc} ({strings.futureTopOrderHint})
            </p>
            <div className="ek-future-row">
              {alterCards.map((card, idx) => (
                <div key={card.id} className="ek-future-slot" data-testid={`ek-alter-slot-${idx}`}>
                  <span className="ek-future-slot-tag">
                    {strings.futureSlotPrefix}
                    {idx + 1}
                  </span>
                  <KittensCardFace card={card} mode={state.mode} locale={locale} size="sm" />
                  <div className="ek-alter-arrows">
                    <button
                      type="button"
                      className="ek-arrow-btn"
                      disabled={idx === 0}
                      onClick={() => moveAlterCard(idx, -1)}
                      data-testid={`ek-alter-left-${idx}`}
                    >
                      ◀
                    </button>
                    <button
                      type="button"
                      className="ek-arrow-btn"
                      disabled={idx === alterCards.length - 1}
                      onClick={() => moveAlterCard(idx, 1)}
                      data-testid={`ek-alter-right-${idx}`}
                    >
                      ▶
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              className="ek-btn ek-btn--primary ek-btn--full"
              onClick={() => onCommitAlterFuture(alterCards.map((c) => c.id))}
              data-testid="ek-alter-confirm-btn"
            >
              {strings.confirmOrderBtn}
            </button>
          </div>
        </div>
      )}

      {/* 5. See the Future Crystal Ball Modal */}
      {isMySeeFuture && (
        <div className="ek-modal-backdrop" data-testid="ek-see-future-modal">
          <div className="ek-modal-card ek-modal-card--centered">
            <h3 className="ek-modal-title">🔮 {strings.seeFutureTitle}</h3>
            <p className="ek-modal-desc">
              {strings.seeFutureDesc} ({strings.futureTopOrderHint})
            </p>
            <div className="ek-future-row">
              {state.privatePeekCards.map((card, idx) => (
                <div key={card.id} className="ek-future-slot">
                  <span className="ek-future-slot-tag">
                    {strings.futureSlotPrefix}
                    {idx + 1}
                  </span>
                  <KittensCardFace card={card} mode={state.mode} locale={locale} size="sm" />
                </div>
              ))}
            </div>
            <button
              type="button"
              className="ek-btn ek-btn--primary ek-btn--full"
              onClick={onDismissPeek}
              data-testid="ek-peek-dismiss-btn"
            >
              {strings.closePeekBtn}
            </button>
          </div>
        </div>
      )}

      {/* 6. Favor Give Card Modal */}
      {isMyFavorGive && (
        <div className="ek-modal-backdrop" data-testid="ek-favor-give-modal">
          <div className="ek-modal-card">
            <h3 className="ek-modal-title">🎁 {strings.favorGiveTitle}</h3>
            <p className="ek-modal-desc">{strings.favorGiveDesc}</p>
            <div className="ek-card-pick-grid">
              {myHand.map((card) => (
                <KittensCardFace
                  key={card.id}
                  card={card}
                  mode={state.mode}
                  locale={locale}
                  size="sm"
                  playable
                  onClick={() => onGiveFavorCard(card.id)}
                  testId={`ek-favor-card-${card.id}`}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 7. Target Opponent Picker Modal */}
      {targetPicker && (
        <div className="ek-modal-backdrop" data-testid="ek-target-modal">
          <div className="ek-modal-card">
            <h3 className="ek-modal-title">{strings.pickTargetTitle}</h3>
            <p className="ek-modal-desc">{strings.pickTargetDesc}</p>
            <div className="ek-target-list">
              {targetCandidates.map((opp) => (
                <button
                  key={opp.id}
                  type="button"
                  className="ek-target-option"
                  onClick={() => onSelectTarget(opp.id)}
                  data-testid={`ek-target-${opp.id}`}
                >
                  <img
                    src={getKittensAvatarUrl(opp.avatarId)}
                    alt={opp.displayName}
                    className="ek-modal-avatar"
                  />
                  <div className="ek-target-meta">
                    <span className="ek-target-name">{opp.displayName}</span>
                    <span className="ek-target-count">
                      {opp.cardCount} {strings.cardsSuffix}
                      {opp.isBlind ? ` | ${strings.blindBadge}` : ''}
                    </span>
                  </div>
                </button>
              ))}
            </div>
            <button
              type="button"
              className="ek-btn ek-btn--ghost ek-btn--full"
              onClick={onCancelTargetPicker}
            >
              {strings.cancelBtn}
            </button>
          </div>
        </div>
      )}

      {/* 8. Triple Combo Card-Code Picker */}
      {tripleCodePicker && (
        <div className="ek-modal-backdrop" data-testid="ek-triple-code-modal">
          <div className="ek-modal-card">
            <h3 className="ek-modal-title">{strings.tripleCodeTitle}</h3>
            <p className="ek-modal-desc">{strings.tripleCodeDesc}</p>
            <div className="ek-code-grid">
              {requestableCodes.map((code) => (
                <button
                  key={code}
                  type="button"
                  className="ek-code-option"
                  onClick={() => onSelectTripleCode(code)}
                  data-testid={`ek-triple-code-${code}`}
                >
                  <span className="ek-code-glyph">{KITTENS_CARD_CATALOG[code]?.glyph ?? '🐱'}</span>
                  <span className="ek-code-label">{getKittensCardName(code, locale)}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              className="ek-btn ek-btn--ghost ek-btn--full"
              onClick={onCancelTripleCode}
            >
              {strings.cancelBtn}
            </button>
          </div>
        </div>
      )}

      {/* 9. 5-Card Discard Pile Picker */}
      {fiveDiscardPicker && (
        <div className="ek-modal-backdrop" data-testid="ek-five-discard-modal">
          <div className="ek-modal-card">
            <h3 className="ek-modal-title">{strings.fiveDiscardTitle}</h3>
            <p className="ek-modal-desc">{strings.fiveDiscardDesc}</p>
            {nonHazardDiscards.length === 0 ? (
              <p className="ek-modal-desc">{strings.discardEmptyText}</p>
            ) : (
              <div className="ek-card-pick-grid">
                {nonHazardDiscards.map((card) => (
                  <KittensCardFace
                    key={card.id}
                    card={card}
                    mode={state.mode}
                    locale={locale}
                    size="sm"
                    playable
                    onClick={() => onSelectFiveDiscard(card.id)}
                    testId={`ek-five-pick-${card.id}`}
                  />
                ))}
              </div>
            )}
            <button
              type="button"
              className="ek-btn ek-btn--ghost ek-btn--full"
              onClick={onCancelFiveDiscard}
            >
              {strings.cancelBtn}
            </button>
          </div>
        </div>
      )}

      {/* 10. Discard Pile Inspector */}
      {showDiscardInspector && (
        <div
          className="ek-modal-backdrop"
          onClick={onCloseDiscardInspector}
          data-testid="ek-discard-inspector-modal"
        >
          <div className="ek-modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 className="ek-modal-title">
              {strings.discardInspectorTitle} ({state.discardCount})
            </h3>
            {state.discardPile.length === 0 ? (
              <p className="ek-modal-desc">{strings.discardEmptyText}</p>
            ) : (
              <div className="ek-card-pick-grid">
                {[...state.discardPile].reverse().map((card) => (
                  <KittensCardFace
                    key={card.id}
                    card={card}
                    mode={state.mode}
                    locale={locale}
                    size="xs"
                  />
                ))}
              </div>
            )}
            <button
              type="button"
              className="ek-btn ek-btn--primary ek-btn--full"
              onClick={onCloseDiscardInspector}
            >
              {strings.rulesCloseBtn}
            </button>
          </div>
        </div>
      )}

      {/* 11. Rules Drawer */}
      {showRules && (
        <div className="ek-modal-backdrop" onClick={onCloseRules} data-testid="ek-rules-drawer">
          <div className="ek-modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 className="ek-modal-title">{strings.rulesTitle}</h3>
            <div className="ek-rules-pill-row">
              <span className="ek-rule-badge ek-rule-badge--mode">
                {getKittensModeLabel(state.mode, strings)}
              </span>
              <span className="ek-rule-badge">
                {state.totalDeckSize} {strings.cardsSuffix}
              </span>
            </div>
            <ul className="ek-rules-list">
              <li>💣 {strings.ruleCoreSummary}</li>
              <li>✋ {strings.ruleNopeSummary}</li>
              <li>🃏 {strings.ruleComboSummary}</li>
              {state.mode !== 'classic' && <li>☢️ {strings.ruleImplodingSummary}</li>}
              {state.mode === 'chaos' && <li>🦸 {strings.ruleChaosSummary}</li>}
            </ul>
            <button
              type="button"
              className="ek-btn ek-btn--primary ek-btn--full"
              onClick={onCloseRules}
            >
              {strings.rulesCloseBtn}
            </button>
          </div>
        </div>
      )}

      {/* 12. Leave Confirm Modal */}
      {showLeaveConfirm && (
        <div className="ek-modal-backdrop" data-testid="ek-leave-modal">
          <div className="ek-modal-card">
            <h3 className="ek-modal-title">{strings.leaveTitle}</h3>
            <p className="ek-modal-desc">{strings.leaveDesc}</p>
            <div className="ek-modal-row-actions">
              <button
                type="button"
                className="ek-btn ek-btn--ghost"
                onClick={onCancelLeave}
                data-testid="ek-leave-stay-btn"
              >
                {strings.stayBtn}
              </button>
              <button
                type="button"
                className="ek-btn ek-btn--danger"
                onClick={onConfirmLeave}
                data-testid="ek-leave-confirm-btn"
              >
                {strings.leaveBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 13. Match Over Scoreboard */}
      {state.phase === 'match_over' && (
        <div className="ek-modal-backdrop" data-testid="ek-scoreboard-modal">
          <div className="ek-modal-card ek-modal-card--centered">
            <div className="ek-scoreboard-badge">{iWon ? '👑' : '💥'}</div>
            <h3 className="ek-modal-title ek-scoreboard-heading">
              {iWon ? strings.victoryTitle : strings.defeatTitle}
            </h3>
            <p className="ek-modal-desc">{strings.winnerSubtitle}</p>

            <div className="ek-standings-list">
              {state.standings.map((row) => (
                <div
                  key={row.playerId}
                  className={`ek-standing-row${
                    row.playerId === myActorId ? ' ek-standing-row--me' : ''
                  }${row.rank === 1 ? ' ek-standing-row--first' : ''}`}
                >
                  <span className="ek-standing-rank">#{row.rank}</span>
                  <img
                    src={getKittensAvatarUrl(row.avatarId)}
                    alt={row.displayName}
                    className="ek-standing-avatar"
                  />
                  <div className="ek-standing-info">
                    <div className="ek-standing-name">
                      <span>{row.displayName}</span>
                      <span className={row.survived ? 'ek-tag-alive' : 'ek-tag-dead'}>
                        {row.survived ? strings.aliveBadge : strings.explodedBadge}
                      </span>
                    </div>
                    <div className="ek-standing-sub">
                      {strings.statDefuse}: {row.defusesUsed} | {strings.statNope}: {row.nopesPlayed} |{' '}
                      {strings.statCombo}: {row.combosPlayed}
                    </div>
                  </div>
                  <div className="ek-standing-elo">
                    <span className={row.eloDelta >= 0 ? 'ek-elo-pos' : 'ek-elo-neg'}>
                      {row.eloDelta >= 0 ? `+${row.eloDelta}` : row.eloDelta} ELO
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="ek-modal-row-actions">
              <button
                type="button"
                className="ek-btn ek-btn--primary"
                onClick={onPlayAgain}
                data-testid="ek-play-again-btn"
              >
                {strings.playAgainBtn}
              </button>
              <button
                type="button"
                className="ek-btn ek-btn--ghost"
                onClick={onBackToHub}
                data-testid="ek-back-hub-btn"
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
