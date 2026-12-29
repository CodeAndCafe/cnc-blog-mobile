import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { playMonopolySound } from './MonopolyAiAndOnline';
import { computeTileStepPath } from './monopolyBoardMath';
import { computeHopDurationMs, getPacingTimings, prefersReducedMotion } from './monopolyPacing';
import type {
  CardDeckType,
  CardSentiment,
  GameSpeed,
  MonopolyGameState,
} from './monopolyTypes';
import type { CardMoodBurstEffect, CardSpotlightEffect } from './MobileBoardCanvas';

export interface MonopolySequenceLockResult {
  isRollingDice: boolean;
  diceRollNonce: number;
  isSequenceLocked: boolean;
  isCardRouletting: boolean;
  cardSpotlight: CardSpotlightEffect | null;
  cardMoodBurst: CardMoodBurstEffect | null;
  cardRevealEnteredAtMs: number;
  triggerDiceSpin: () => void;
  handleCardStageChange: (
    stage: 'roulette' | 'flipping' | 'revealed',
    sentiment: CardSentiment,
    tileIndex?: number,
  ) => void;
  resetSequenceState: (state: MonopolyGameState) => void;
}

export function useMonopolySequenceLock(
  gameState: MonopolyGameState,
  gameSpeed: GameSpeed,
  muted: boolean,
): MonopolySequenceLockResult {
  const [isRollingDice, setIsRollingDice] = useState(false);
  const [diceRollNonce, setDiceRollNonce] = useState(0);
  const [isSequenceLocked, setIsSequenceLocked] = useState(false);
  const [isCardRouletting, setIsCardRouletting] = useState(false);
  const [cardSpotlight, setCardSpotlight] = useState<CardSpotlightEffect | null>(null);
  const [cardMoodBurst, setCardMoodBurst] = useState<CardMoodBurstEffect | null>(null);

  const cardRevealEnteredAtRef = useRef<number>(performance.now());
  const rollTimerRef = useRef<number | null>(null);
  const seqTimersRef = useRef<number[]>([]);
  const lastRollTriggerMsRef = useRef<number>(0);
  const spotNonceRef = useRef<number>(0);
  const moodNonceRef = useRef<number>(0);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const timingsRef = useRef(getPacingTimings(gameSpeed));
  timingsRef.current = getPacingTimings(gameSpeed);

  const initialLastSeq =
    gameState.events.length > 0 ? gameState.events[gameState.events.length - 1].seq : 0;
  const [processedSeq, setProcessedSeq] = useState<number>(initialLastSeq);
  const lastSeqRef = useRef<number>(initialLastSeq);
  const prevPositionsRef = useRef<Map<string, { pos: number; inJail: boolean }>>(
    new Map(gameState.players.map((p) => [p.id, { pos: p.position, inJail: p.inJail }])),
  );

  const clearSeqTimers = useCallback(() => {
    for (const id of seqTimersRef.current) window.clearTimeout(id);
    seqTimersRef.current = [];
  }, []);

  const triggerDiceSpin = useCallback(() => {
    const dur = timingsRef.current.diceRollMs;
    lastRollTriggerMsRef.current = performance.now();
    if (!prefersReducedMotion()) {
      setIsSequenceLocked(true);
    }
    setIsRollingDice(true);
    setDiceRollNonce((n) => n + 1);
    if (rollTimerRef.current !== null) window.clearTimeout(rollTimerRef.current);
    rollTimerRef.current = window.setTimeout(() => {
      rollTimerRef.current = null;
      setIsRollingDice(false);
      if (seqTimersRef.current.length === 0) {
        setIsSequenceLocked(false);
      }
    }, dur);
  }, []);

  const resetSequenceState = useCallback(
    (state: MonopolyGameState) => {
      clearSeqTimers();
      if (rollTimerRef.current !== null) {
        window.clearTimeout(rollTimerRef.current);
        rollTimerRef.current = null;
      }
      setIsRollingDice(false);
      setIsSequenceLocked(false);
      setIsCardRouletting(false);
      setCardSpotlight(null);
      setCardMoodBurst(null);
      const nextLastSeq =
        state.events.length > 0 ? state.events[state.events.length - 1].seq : 0;
      lastSeqRef.current = nextLastSeq;
      setProcessedSeq(nextLastSeq);
      prevPositionsRef.current = new Map(
        state.players.map((p) => [p.id, { pos: p.position, inJail: p.inJail }]),
      );
      cardRevealEnteredAtRef.current = performance.now();
    },
    [clearSeqTimers],
  );

  // Track card_reveal phase entry timestamp and clear roulette/spotlight once leaving card_reveal
  const prevPhaseRef = useRef(gameState.phase);
  useEffect(() => {
    if (gameState.phase === 'card_reveal' && prevPhaseRef.current !== 'card_reveal') {
      cardRevealEnteredAtRef.current = performance.now();
    }
    if (gameState.phase !== 'card_reveal') {
      setIsCardRouletting(false);
      setCardSpotlight(null);
    }
    prevPhaseRef.current = gameState.phase;
  }, [gameState.phase]);

  // Scan ALL newly arrived events before paint (useLayoutEffect) for audio cues & Sequence Lock
  useLayoutEffect(() => {
    const newEvents = [];
    for (let i = gameState.events.length - 1; i >= 0; i -= 1) {
      const ev = gameState.events[i];
      if (ev.seq <= lastSeqRef.current) break;
      newEvents.push(ev);
    }

    // Measure max token movement distance since previous state BEFORE updating prevPositionsRef
    let maxStepCount = 0;
    let sawDirectJail = false;
    for (const p of gameState.players) {
      const prev = prevPositionsRef.current.get(p.id);
      if (prev && (prev.pos !== p.position || prev.inJail !== p.inJail)) {
        const directJail = p.position === 10 && p.inJail && !prev.inJail;
        const steps = computeTileStepPath(prev.pos, p.position, { directJail });
        if (steps.length > maxStepCount) {
          maxStepCount = steps.length;
          sawDirectJail = directJail;
        }
      }
    }
    prevPositionsRef.current = new Map(
      gameState.players.map((p) => [p.id, { pos: p.position, inJail: p.inJail }]),
    );

    if (newEvents.length === 0) return;
    lastSeqRef.current = newEvents[0].seq;
    setProcessedSeq(newEvents[0].seq);
    newEvents.reverse();

    let sawDiceRolled = false;
    let sawCardDrawn = false;
    let cardTileIdx = gameState.lastDrawnCard?.tileIndex;
    let cardDeck: CardDeckType | undefined = gameState.lastDrawnCard?.card.deck;
    let sawJailConfirmPrompt = false;
    let soundKind: Parameters<typeof playMonopolySound>[0] | null = null;

    for (const ev of newEvents) {
      if (ev.type === 'dice_rolled') {
        sawDiceRolled = true;
        if (!soundKind) soundKind = 'dice';
      } else if (ev.type === 'vietnam_quick_win') {
        soundKind = 'vn_quick_win';
      } else if (ev.type === 'game_over') {
        if (soundKind !== 'vn_quick_win') soundKind = 'win';
      } else if (ev.type === 'jail_entry_prompt') {
        sawJailConfirmPrompt = true;
      } else if (ev.type === 'sent_to_jail') {
        soundKind = 'jail';
      } else if (ev.type === 'auction_won' || ev.type === 'auction_started') {
        soundKind = 'gavel';
      } else if (ev.type === 'house_built') {
        soundKind = 'build';
      } else if (ev.type === 'card_drawn') {
        sawCardDrawn = true;
        if (ev.tileIndex !== undefined) cardTileIdx = ev.tileIndex;
        if (ev.deck) cardDeck = ev.deck;
      } else if (
        ev.type === 'passed_go' ||
        ev.type === 'rent_paid' ||
        ev.type === 'property_bought' ||
        ev.type === 'free_parking_won'
      ) {
        soundKind = 'cash';
      }
    }

    if (sawDiceRolled && performance.now() - lastRollTriggerMsRef.current > 240) {
      triggerDiceSpin();
    }
    if (soundKind) {
      playMonopolySound(soundKind, mutedRef.current);
    }

    // Reduced motion: skip cinematic wait delays cleanly
    if (prefersReducedMotion()) {
      if (sawJailConfirmPrompt) playMonopolySound('jail_confirm_prompt', mutedRef.current);
      if (sawCardDrawn && gameState.phase === 'card_reveal') {
        playMonopolySound('card_tile_glow', mutedRef.current);
      }
      return;
    }

    const timings = timingsRef.current;
    const hopMs = computeHopDurationMs(maxStepCount, sawDirectJail, timings);
    const shouldLockForRoll = sawDiceRolled;
    const shouldLockForCard =
      sawCardDrawn &&
      gameState.phase === 'card_reveal' &&
      Boolean(gameState.lastDrawnCard);

    if (!shouldLockForRoll && !shouldLockForCard) {
      if (sawJailConfirmPrompt) {
        playMonopolySound('jail_confirm_prompt', mutedRef.current);
      }
      return;
    }

    clearSeqTimers();
    const diceWaitMs = shouldLockForRoll ? timings.diceRollMs : 0;
    const hopDelayMs = shouldLockForRoll ? Math.round(timings.diceRollMs * 0.72) : 0;
    const landingDoneMs = Math.max(diceWaitMs, hopDelayMs + hopMs);

    setIsSequenceLocked(true);

    if (shouldLockForCard) {
      const resolvedTile =
        cardTileIdx ??
        gameState.lastDrawnCard?.tileIndex ??
        gameState.players[gameState.currentPlayerIndex]?.position ??
        7;
      const resolvedDeck: CardDeckType =
        cardDeck ?? gameState.lastDrawnCard?.card.deck ?? 'chance';

      const tGlow = window.setTimeout(() => {
        spotNonceRef.current += 1;
        setCardSpotlight({
          tileIndex: resolvedTile,
          deck: resolvedDeck,
          nonce: spotNonceRef.current,
        });
        playMonopolySound('card_tile_glow', mutedRef.current);
      }, landingDoneMs);

      const tOpenModal = window.setTimeout(() => {
        cardRevealEnteredAtRef.current = performance.now();
        setIsSequenceLocked(false);
        setIsCardRouletting(true);
      }, landingDoneMs + timings.tileDeckGlowMs);

      seqTimersRef.current.push(tGlow, tOpenModal);
    } else {
      const tUnlock = window.setTimeout(() => {
        setIsSequenceLocked(false);
        if (sawJailConfirmPrompt) {
          playMonopolySound('jail_confirm_prompt', mutedRef.current);
        }
      }, landingDoneMs);
      seqTimersRef.current.push(tUnlock);
    }
  }, [gameState, triggerDiceSpin, clearSeqTimers]);

  useEffect(() => {
    return () => {
      clearSeqTimers();
      if (rollTimerRef.current !== null) window.clearTimeout(rollTimerRef.current);
    };
  }, [clearSeqTimers]);

  const handleCardStageChange = useCallback(
    (
      stage: 'roulette' | 'flipping' | 'revealed',
      sentiment: CardSentiment,
      tileIndex?: number,
    ) => {
      if (stage === 'roulette' || stage === 'flipping') {
        setIsCardRouletting(true);
      } else {
        setIsCardRouletting(false);
        setCardSpotlight(null);
        moodNonceRef.current += 1;
        const fallbackTile =
          tileIndex ?? gameState.players[gameState.currentPlayerIndex]?.position ?? 7;
        setCardMoodBurst({
          tileIndex: fallbackTile,
          sentiment,
          nonce: moodNonceRef.current,
        });
      }
    },
    [gameState.players, gameState.currentPlayerIndex],
  );

  // Synchronous render-time lock so ZERO modals ever flash even 1 frame before useLayoutEffect runs!
  const hasUnprocessedLockingEvent =
    !prefersReducedMotion() &&
    gameState.events.some(
      (ev) =>
        ev.seq > processedSeq &&
        (ev.type === 'dice_rolled' || ev.type === 'card_drawn'),
    );
  const effectiveSequenceLocked =
    isSequenceLocked || isRollingDice || hasUnprocessedLockingEvent;

  return {
    isRollingDice,
    diceRollNonce,
    isSequenceLocked: effectiveSequenceLocked,
    isCardRouletting,
    cardSpotlight,
    cardMoodBurst,
    cardRevealEnteredAtMs: cardRevealEnteredAtRef.current,
    triggerDiceSpin,
    handleCardStageChange,
    resetSequenceState,
  };
}
