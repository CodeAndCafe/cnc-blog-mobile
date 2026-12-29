import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { LocaleCode } from '../../shell/shellTypes';
import {
  CHANCE_CARDS,
  COMMUNITY_CHEST_CARDS,
  formatVndK,
  resolveCardSentiment,
  resolveMonopolyAssetUrl,
} from './boardData';
import { playMonopolySound } from './MonopolyAiAndOnline';
import { getPlayerById } from './MonopolyEngine';
import { getPacingTimings, prefersReducedMotion } from './monopolyPacing';
import { getMonopolyStrings } from './monopolyStrings';
import type {
  ActionPayload,
  CardSentiment,
  GameSpeed,
  MonopolyCardSpec,
  MonopolyGameState,
} from './monopolyTypes';

function getCardTitle(card: MonopolyCardSpec, locale: LocaleCode): string {
  if (locale === 'en') return card.titleEn;
  if (locale === 'ja') return card.titleJa;
  return card.titleVi;
}

function getCardText(card: MonopolyCardSpec, locale: LocaleCode): string {
  if (locale === 'en') return card.textEn;
  if (locale === 'ja') return card.textJa;
  return card.textVi;
}

/** Decelerating roulette step weights summing to 1.0 (~10 ticks for crisp wheel deceleration). */
const ROULETTE_STEP_WEIGHTS = [0.044, 0.048, 0.056, 0.066, 0.078, 0.094, 0.114, 0.14, 0.172, 0.188] as const;

export interface CardFlipModalProps {
  state: MonopolyGameState;
  locale: LocaleCode;
  gameSpeed: GameSpeed;
  muted: boolean;
  canAcknowledge: boolean;
  onAcknowledge: () => void;
  onPhaseChange?: (stage: 'roulette' | 'flipping' | 'revealed', sentiment: CardSentiment, tileIndex?: number) => void;
}

export const CardFlipModal = memo(function CardFlipModal({
  state,
  locale,
  gameSpeed,
  muted,
  canAcknowledge,
  onAcknowledge,
  onPhaseChange,
}: CardFlipModalProps) {
  const drawn = state.lastDrawnCard;
  const cardKey = drawn ? `${drawn.card.id}-${drawn.playerId}-${drawn.tileIndex ?? -1}` : 'none';
  const reducedMotion = prefersReducedMotion();
  const [stage, setStage] = useState<'roulette' | 'flipping' | 'revealed'>(
    reducedMotion ? 'revealed' : 'roulette',
  );
  const [rouletteIdx, setRouletteIdx] = useState<number>(0);
  const [lockFlash, setLockFlash] = useState<boolean>(false);

  const onPhaseChangeRef = useRef(onPhaseChange);
  onPhaseChangeRef.current = onPhaseChange;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const timingsRef = useRef(getPacingTimings(gameSpeed));
  timingsRef.current = getPacingTimings(gameSpeed);

  const sentiment: CardSentiment = useMemo(() => {
    if (!drawn) return 'neutral';
    return drawn.sentiment ?? resolveCardSentiment(state, drawn.card, drawn.playerId);
  }, [drawn, state]);

  const deckCards = useMemo(() => {
    if (!drawn) return CHANCE_CARDS;
    return drawn.card.deck === 'chance' ? CHANCE_CARDS : COMMUNITY_CHEST_CARDS;
  }, [drawn?.card.deck]);

  // Run Stage 2 Decelerating Random Card Roulette -> Lock Flash -> 3D Flip -> Stage 3 Mood Reveal
  useEffect(() => {
    if (!drawn || state.phase !== 'card_reveal') return;
    const isReduced = prefersReducedMotion();
    if (isReduced) {
      setStage('revealed');
      setLockFlash(false);
      onPhaseChangeRef.current?.('revealed', sentiment, drawn.tileIndex);
      return;
    }

    const timings = timingsRef.current;
    const timers: number[] = [];
    setStage('roulette');
    setLockFlash(false);
    onPhaseChangeRef.current?.('roulette', sentiment, drawn.tileIndex);

    const pool = deckCards.filter((c) => c.id !== drawn.card.id);
    const totalSteps = ROULETTE_STEP_WEIGHTS.length;
    let accumMs = 0;

    for (let step = 0; step < totalSteps; step += 1) {
      const progress = step / Math.max(1, totalSteps - 1);
      const fireAt = Math.round(accumMs);
      const pickedIdx = (step * 3 + drawn.card.id.charCodeAt(drawn.card.id.length - 1)) % Math.max(1, pool.length);
      timers.push(
        window.setTimeout(() => {
          setRouletteIdx(pickedIdx);
          playMonopolySound('card_roulette_tick', mutedRef.current, progress);
        }, fireAt),
      );
      accumMs += ROULETTE_STEP_WEIGHTS[step] * timings.rouletteSpinMs;
    }

    const lockAt = Math.max(120, Math.round(timings.rouletteSpinMs) - 110);
    timers.push(
      window.setTimeout(() => {
        setLockFlash(true);
      }, lockAt),
    );

    const flipAt = Math.round(timings.rouletteSpinMs);
    timers.push(
      window.setTimeout(() => {
        setLockFlash(false);
        setStage('flipping');
        onPhaseChangeRef.current?.('flipping', sentiment, drawn.tileIndex);
      }, flipAt),
    );

    const revealAt = flipAt + Math.round(timings.cardFlipMs * 0.72);
    timers.push(
      window.setTimeout(() => {
        setStage('revealed');
        if (sentiment === 'positive') {
          playMonopolySound('card_positive', mutedRef.current);
        } else if (sentiment === 'negative') {
          playMonopolySound('card_negative', mutedRef.current);
        } else {
          playMonopolySound('card', mutedRef.current);
        }
        onPhaseChangeRef.current?.('revealed', sentiment, drawn.tileIndex);
      }, revealAt),
    );

    return () => {
      for (const id of timers) window.clearTimeout(id);
    };
  }, [cardKey, state.phase, deckCards, sentiment]);

  if (state.phase !== 'card_reveal' || !drawn) return null;
  const str = getMonopolyStrings(locale);
  const isChance = drawn.card.deck === 'chance';
  const title = getCardTitle(drawn.card, locale);
  const text = getCardText(drawn.card, locale);
  const player = getPlayerById(state, drawn.playerId);
  const backImg = resolveMonopolyAssetUrl(isChance ? 'deck-chance.webp' : 'deck-chest.webp');

  const pool = deckCards.filter((c) => c.id !== drawn.card.id);
  const activeRouletteCard = pool[rouletteIdx % Math.max(1, pool.length)] ?? drawn.card;
  const rouletteTitle = getCardTitle(activeRouletteCard, locale);

  const moodClass =
    stage === 'revealed'
      ? sentiment === 'positive'
        ? 'mp-card-stage--positive'
        : sentiment === 'negative'
          ? 'mp-card-stage--negative'
          : 'mp-card-stage--neutral'
      : '';

  const sentimentBadge =
    sentiment === 'positive'
      ? str.cardPositiveBadge
      : sentiment === 'negative'
        ? str.cardNegativeBadge
        : str.cardNeutralBadge;

  const isFlipped = stage === 'flipping' || stage === 'revealed';

  return (
    <div className="mp-modal-backdrop" data-card-stage={stage} data-card-sentiment={sentiment}>
      <div className={`mp-card-flip-stage ${moodClass}`}>
        {stage === 'revealed' && sentiment === 'positive' && (
          <div className="mp-card-aura mp-card-aura--positive" aria-hidden="true">
            <span className="mp-card-star mp-card-star--1">✦</span>
            <span className="mp-card-star mp-card-star--2">★</span>
            <span className="mp-card-star mp-card-star--3">✦</span>
            <span className="mp-card-star mp-card-star--4">★</span>
          </div>
        )}
        {stage === 'revealed' && sentiment === 'negative' && (
          <div className="mp-card-aura mp-card-aura--negative" aria-hidden="true">
            <span className="mp-card-lightning" />
          </div>
        )}

        <div
          key={cardKey}
          className={[
            'mp-flip-card-3d',
            isFlipped ? 'mp-flip-card-3d--flipped' : 'mp-flip-card-3d--roulette',
            lockFlash ? 'mp-flip-card-3d--lock' : '',
            stage === 'revealed' && sentiment === 'negative' ? 'mp-card-shake' : '',
          ]
            .filter(Boolean)
            .join(' ')}
        >
          {/* Back Face: authentic deck artwork + decelerating random card roulette drum */}
          <div
            className={
              isChance
                ? 'mp-flip-face mp-flip-face--back mp-flip-card--chance'
                : 'mp-flip-face mp-flip-face--back mp-flip-card--chest'
            }
            aria-hidden={isFlipped}
          >
            <img
              src={backImg}
              alt=""
              className="mp-flip-back-art"
              decoding="async"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
            <div className="mp-roulette-scrim" />
            <div className="mp-roulette-box">
              <span className="mp-flip-back-badge">
                {isChance ? str.deckChance : str.deckChest}
              </span>
              <span className="mp-roulette-label">{str.cardRouletteLabel}</span>
              <div className="mp-roulette-slot" data-testid="mp-card-roulette-title">
                <strong key={rouletteIdx} className="mp-roulette-title">
                  {rouletteTitle}
                </strong>
              </div>
            </div>
          </div>

          {/* Front Face: revealed card with Positive / Negative Mood Badge & Accept CTA */}
          <div
            className={[
              'mp-flip-face mp-flip-face--front mp-flip-card',
              isChance ? 'mp-flip-card--chance' : 'mp-flip-card--chest',
              stage === 'revealed' ? `mp-flip-card--${sentiment}` : '',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            <span className="mp-flip-eyebrow">
              {isChance ? str.cardChanceEyebrow : str.cardChestEyebrow} · {player?.displayName}
            </span>
            <span
              className={`mp-sentiment-badge mp-sentiment-badge--${sentiment}`}
              data-testid="mp-card-sentiment-badge"
            >
              {sentiment === 'positive' ? '✨ ' : sentiment === 'negative' ? '⚡ ' : '🧭 '}
              {sentimentBadge}
            </span>
            <h3 className="mp-flip-title">{title}</h3>
            <p className="mp-flip-text">{text}</p>
            {canAcknowledge && (
              <button
                type="button"
                className="mp-btn mp-btn--primary mp-card-accept-btn"
                disabled={stage === 'roulette'}
                onClick={onAcknowledge}
              >
                {str.cardAcceptBtn}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

export const JailEntryConfirmModal = memo(function JailEntryConfirmModal({
  state,
  localPlayerId,
  locale,
  onAction,
}: {
  state: MonopolyGameState;
  localPlayerId: string;
  locale: LocaleCode;
  onAction: (action: ActionPayload) => void;
}) {
  const entry = state.pendingJailEntry;
  if (state.phase !== 'jail_entry_confirm' || !entry || entry.playerId !== localPlayerId) {
    return null;
  }
  const str = getMonopolyStrings(locale);
  const triggerLabel =
    entry.source === 'card'
      ? str.jailTriggerCard
      : entry.source === 'three_doubles'
        ? str.jailTriggerDoubles
        : str.jailTriggerTile;

  return (
    <div className="mp-modal-backdrop" data-testid="mp-jail-entry-confirm-modal">
      <div className="mp-modal-card mp-jail-entry-card">
        <div className="mp-modal-header">
          <div>
            <span className="mp-deed-eyebrow">{str.jailEntryEyebrow}</span>
            <h3 className="mp-modal-title">{str.jailEntryTitle}</h3>
          </div>
          <span className="mp-goojf-count-pill">🔑 x{entry.goojfCount}</span>
        </div>

        <div className="mp-modal-body">
          <div className="mp-jail-trigger-pill">{triggerLabel}</div>
          <p className="mp-modal-desc mp-jail-entry-question">{str.jailEntryQuestion}</p>
          <div className="mp-deed-meta-row">
            <span>{str.jailEntryHoldPrefix}</span>
            <strong>{entry.goojfCount} {str.goojfShortBadge}</strong>
          </div>
        </div>

        <div className="mp-modal-footer mp-modal-footer--col">
          <button
            type="button"
            className="mp-btn mp-btn--primary"
            onClick={() => onAction({ type: 'confirm_jail_use_goojf' })}
          >
            🔑 {str.jailEntryUseNowBtn}
          </button>
          <button
            type="button"
            className="mp-btn mp-btn--gold"
            onClick={() => onAction({ type: 'confirm_jail_enter' })}
          >
            🔒 {str.jailEntryKeepBtn}
          </button>
        </div>
      </div>
    </div>
  );
});

export const TaxChoiceModal = memo(function TaxChoiceModal({
  state,
  localPlayerId,
  locale,
  onAction,
}: {
  state: MonopolyGameState;
  localPlayerId: string;
  locale: LocaleCode;
  onAction: (action: ActionPayload) => void;
}) {
  const tc = state.pendingTaxChoice;
  if (state.phase !== 'tax_choice' || !tc || tc.playerId !== localPlayerId) {
    return null;
  }
  const str = getMonopolyStrings(locale);
  const percentCheaper = tc.percentAmount < tc.fixedAmount;

  return (
    <div className="mp-modal-backdrop" data-testid="mp-tax-choice-modal">
      <div className="mp-modal-card">
        <div className="mp-modal-header">
          <div>
            <span className="mp-deed-eyebrow">{str.taxChoiceEyebrow}</span>
            <h3 className="mp-modal-title">{str.taxChoiceTitle}</h3>
          </div>
        </div>
        <div className="mp-modal-body">
          <p className="mp-modal-desc">{str.taxChoiceDesc}</p>
        </div>
        <div className="mp-modal-footer mp-modal-footer--col">
          <button
            type="button"
            className={!percentCheaper ? 'mp-btn mp-btn--primary mp-tax-btn' : 'mp-btn mp-btn--secondary mp-tax-btn'}
            onClick={() => onAction({ type: 'choose_income_tax', taxChoice: 'fixed' })}
          >
            <span>{str.taxChoiceFixedBtn}: {formatVndK(tc.fixedAmount)}</span>
            {!percentCheaper && <span className="mp-tax-save-tag">{str.taxChoiceCheaperTag}</span>}
          </button>
          <button
            type="button"
            className={percentCheaper ? 'mp-btn mp-btn--primary mp-tax-btn' : 'mp-btn mp-btn--secondary mp-tax-btn'}
            onClick={() => onAction({ type: 'choose_income_tax', taxChoice: 'percent' })}
          >
            <span>{str.taxChoicePercentBtn}: {formatVndK(tc.percentAmount)}</span>
            {percentCheaper && <span className="mp-tax-save-tag">{str.taxChoiceCheaperTag}</span>}
          </button>
        </div>
      </div>
    </div>
  );
});

export const UtilityCardRollModal = memo(function UtilityCardRollModal({
  state,
  localPlayerId,
  locale,
  onAction,
}: {
  state: MonopolyGameState;
  localPlayerId: string;
  locale: LocaleCode;
  onAction: (action: ActionPayload) => void;
}) {
  const cur = state.players[state.currentPlayerIndex];
  if (state.phase !== 'utility_card_roll' || cur?.id !== localPlayerId) {
    return null;
  }
  const str = getMonopolyStrings(locale);
  return (
    <div className="mp-modal-backdrop" data-testid="mp-utility-roll-modal">
      <div className="mp-modal-card">
        <div className="mp-modal-header">
          <div>
            <span className="mp-deed-eyebrow">{str.cardChanceEyebrow}</span>
            <h3 className="mp-modal-title">{str.utilityRollTitle}</h3>
          </div>
        </div>
        <div className="mp-modal-body">
          <p className="mp-modal-desc">{str.utilityRollDesc}</p>
        </div>
        <div className="mp-modal-footer">
          <button
            type="button"
            className="mp-btn mp-btn--gold"
            onClick={() => onAction({ type: 'roll_utility_dice' })}
          >
            🎲 {str.utilityRollBtn}
          </button>
        </div>
      </div>
    </div>
  );
});
