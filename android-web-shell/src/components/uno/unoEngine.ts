import {
  getDefaultThemeForMode,
  getDefaultUnoRules,
  UNO_AVATAR_LIST,
  UNO_BOT_NAMES,
  UNO_GRACE_WINDOW_MS,
} from './unoDecks';
import {
  applySevenSwap,
  canJumpInCard,
  canPlayCardNormal,
  canStackCard,
  cloneUnoState,
  closeOtherUnoWindows,
  drawMultipleCards,
  drawOneCard,
  finishUnoRound,
  getActivePlayers,
  getJumpInCardIds,
  getPlayableCardIds,
  initRoundDeckAndFirstDiscard,
  isActiveColor,
  nextActiveIndex,
  projectUnoStateForViewer,
  pushUnoLog,
  resolveUnoStalemate,
  sortUnoHand,
  syncUnoDerived,
  verifyUnoConservation,
} from './unoEngineCore';
import { executeCardPlay, resolvePlayedCardEffect } from './unoEngineEffects';
import type {
  UnoActionPayload,
  UnoActionResult,
  UnoAvatarId,
  UnoCard,
  UnoLocalLaunchConfig,
  UnoMatchState,
  UnoOverlayConfig,
  UnoPlayerState,
} from './unoTypes';

export {
  canJumpInCard,
  canPlayCardNormal,
  canStackCard,
  getActivePlayers,
  getJumpInCardIds,
  getPlayableCardIds,
  isActiveColor,
  projectUnoStateForViewer,
  sortUnoHand,
  verifyUnoConservation,
};

export interface ApplyUnoActionOptions {
  nowMs?: number;
  enforceUnoGrace?: boolean;
}

export function createLocalUnoMatchFromOverlay(
  config: UnoOverlayConfig,
  seed?: number,
): UnoMatchState {
  return createUnoMatch({
    mode: config.mode,
    rules: config.rules,
    playerCount: config.maxPlayers,
    aiDifficulty: config.aiDifficulty,
    tableTheme: config.tableTheme,
    avatarId: config.avatarId,
    playerName: config.playerName,
    playerId: config.myPlayerId || config.playerId || 'p1',
    playerType: config.playerType,
    targetScore: config.targetScore,
    turnTimeoutSec: config.turnTimeoutSec,
    seed,
  });
}

export function createUnoMatch(config: UnoLocalLaunchConfig): UnoMatchState {
  const rules = getDefaultUnoRules(config.mode, {
    ...config.rules,
    ...(config.targetScore !== undefined ? { targetScore: config.targetScore } : {}),
    ...(config.turnTimeoutSec !== undefined ? { turnTimeoutSec: config.turnTimeoutSec } : {}),
  });
  const tableTheme = config.tableTheme ?? getDefaultThemeForMode(config.mode);
  const deckSize: 108 | 168 = config.mode === 'no_mercy' ? 168 : 108;
  const seed =
    (config.seed !== undefined ? config.seed : Math.floor(Date.now() % 2_147_483_647)) >>> 0;
  const playerCount = Math.max(2, Math.min(4, config.playerCount));
  const humanId = config.playerId?.trim() || 'p1';

  const botAvatars: UnoAvatarId[] = UNO_AVATAR_LIST.map((a) => a.id).filter(
    (id) => id !== config.avatarId,
  );

  const players: UnoPlayerState[] = [
    {
      id: humanId,
      seatIndex: 0,
      playerType: config.playerType ?? 'guest',
      playerId: humanId,
      displayName: config.playerName.trim() || 'Player',
      avatarId: config.avatarId,
      isAi: false,
      hand: [],
      cardCount: 0,
      score: 0,
      roundScore: 0,
      eliminated: false,
      unoCalled: false,
      unoPreArmed: false,
      unoVulnerable: false,
      cardsPlayed: 0,
      unoCalls: 0,
      unoCatches: 0,
      connected: true,
      ready: true,
      isHost: true,
    },
  ];

  for (let i = 1; i < playerCount; i += 1) {
    players.push({
      id: `bot_${i}`,
      seatIndex: i,
      playerType: 'bot',
      playerId: null,
      displayName: UNO_BOT_NAMES[(i - 1) % UNO_BOT_NAMES.length],
      avatarId: botAvatars[(i - 1) % botAvatars.length],
      isAi: true,
      aiDifficulty: config.aiDifficulty,
      hand: [],
      cardCount: 0,
      score: 0,
      roundScore: 0,
      eliminated: false,
      unoCalled: false,
      unoPreArmed: false,
      unoVulnerable: false,
      cardsPlayed: 0,
      unoCalls: 0,
      unoCatches: 0,
      connected: true,
      ready: true,
      isHost: false,
    });
  }

  const state: UnoMatchState = {
    matchId: `uno_local_${seed}`,
    mode: config.mode,
    rules,
    tableTheme,
    deckSize,
    seed,
    rngState: seed || 1,
    phase: 'waiting_turn',
    roundNumber: 1,
    turnNumber: 0,
    discardVersion: 0,
    direction: 1,
    dealerIndex: playerCount - 1,
    currentPlayerIndex: 0,
    currentPlayerId: humanId,
    activeColor: 'R',
    pendingDrawCount: 0,
    stackMinPenalty: 0,
    pendingWild: null,
    pendingDrawnCardId: null,
    pendingChallenge: null,
    lastChallengeResult: null,
    pendingSwapActorId: null,
    consecutiveNoPlayTurns: 0,
    drawPile: [],
    drawPileCount: 0,
    discardPile: [],
    topDiscard: null,
    discardPreview: [],
    discardCount: 0,
    players,
    roundWinnerId: null,
    roundWinReason: null,
    roundPointsAwarded: 0,
    matchWinnerId: null,
    standings: [],
    lastEmote: null,
    lastCallout: null,
    actionLog: [],
    turnStartedAtMs: Date.now(),
    startedAt: new Date().toISOString(),
    finishedAt: null,
    mercyKoCount: 0,
  };

  initRoundDeckAndFirstDiscard(state);
  return state;
}

function handleChallengeAction(
  prevState: UnoMatchState,
  state: UnoMatchState,
  actorIdx: number,
  action: 'challenge_wild4' | 'accept_draw4',
): UnoActionResult {
  const actor = state.players[actorIdx];
  if (state.phase !== 'awaiting_challenge' || !state.pendingChallenge) {
    return { ok: false, state: prevState, error: 'not_awaiting_challenge' };
  }
  const ch = state.pendingChallenge;
  if (ch.challengerId !== actor.id) {
    return { ok: false, state: prevState, error: 'not_challenger' };
  }
  const offenderIdx = state.players.findIndex((p) => p.id === ch.offenderId);
  state.pendingChallenge = null;
  state.pendingDrawCount = 0;
  state.stackMinPenalty = 0;
  state.turnNumber += 1;

  if (action === 'accept_draw4') {
    const dr = drawMultipleCards(state, actorIdx, 4, true);
    if (!dr.roundEnded) {
      if (ch.offenderHadZeroCards && offenderIdx >= 0) {
        finishUnoRound(state, ch.offenderId, 'empty_hand');
      } else {
        state.currentPlayerIndex = nextActiveIndex(state, actorIdx, state.direction, 1);
        state.phase = 'waiting_turn';
      }
    }
    return { ok: true, state: syncUnoDerived(state) };
  }

  const prevSeq = state.lastChallengeResult?.seq ?? 0;
  if (ch.hadMatchingColorBeforePlay && offenderIdx >= 0) {
    state.lastChallengeResult = {
      seq: prevSeq + 1,
      offenderId: ch.offenderId,
      challengerId: ch.challengerId,
      guilty: true,
      penaltyCards: 4,
      revealedColorMatch: ch.matchingCardSample,
      priorActiveColor: ch.priorActiveColor,
    };
    pushUnoLog(state, {
      actorId: actor.id,
      actorName: actor.displayName,
      kind: 'challenge',
      callout: 'BLUFF CAUGHT!',
      color: ch.priorActiveColor,
      text: `Bluff caught! ${state.players[offenderIdx].displayName} draws 4.`,
    });
    const dr = drawMultipleCards(state, offenderIdx, 4, true);
    if (!dr.roundEnded) {
      state.currentPlayerIndex = actorIdx;
      state.phase = 'waiting_turn';
    }
    return { ok: true, state: syncUnoDerived(state) };
  }

  state.lastChallengeResult = {
    seq: prevSeq + 1,
    offenderId: ch.offenderId,
    challengerId: ch.challengerId,
    guilty: false,
    penaltyCards: 6,
    revealedColorMatch: null,
    priorActiveColor: ch.priorActiveColor,
  };
  pushUnoLog(state, {
    actorId: actor.id,
    actorName: actor.displayName,
    kind: 'challenge',
    callout: 'CHALLENGE FAILED +6',
    color: ch.chosenColor,
    text: `Wild +4 was legal! ${actor.displayName} draws 6.`,
  });
  const dr = drawMultipleCards(state, actorIdx, 6, true);
  if (!dr.roundEnded) {
    if (ch.offenderHadZeroCards && offenderIdx >= 0) {
      finishUnoRound(state, ch.offenderId, 'empty_hand');
    } else {
      state.currentPlayerIndex = nextActiveIndex(state, actorIdx, state.direction, 1);
      state.phase = 'waiting_turn';
    }
  }
  return { ok: true, state: syncUnoDerived(state) };
}

function handleDrawAction(
  prevState: UnoMatchState,
  state: UnoMatchState,
  actorIdx: number,
  nowMs: number,
): UnoActionResult {
  const actor = state.players[actorIdx];
  if (state.phase !== 'waiting_turn' || state.currentPlayerId !== actor.id) {
    return { ok: false, state: prevState, error: 'cannot_draw_now' };
  }
  closeOtherUnoWindows(state, actor.id);
  state.turnNumber += 1;
  state.turnStartedAtMs = nowMs;

  if (state.pendingDrawCount > 0) {
    const penalty = state.pendingDrawCount;
    state.pendingDrawCount = 0;
    state.stackMinPenalty = 0;
    state.consecutiveNoPlayTurns = 0;
    pushUnoLog(state, {
      actorId: actor.id,
      actorName: actor.displayName,
      kind: 'draw',
      callout: `DRAW +${penalty}`,
      text: `${actor.displayName} drew ${penalty} penalty cards.`,
    });
    const dr = drawMultipleCards(state, actorIdx, penalty, true);
    if (!dr.roundEnded) {
      state.currentPlayerIndex = nextActiveIndex(state, actorIdx, state.direction, 1);
    }
    return { ok: true, state: syncUnoDerived(state) };
  }

  let drawnCard: UnoCard | null = null;
  let eliminated = false;
  let roundEnded = false;
  const maxDraws = state.rules.drawUntilPlayable ? state.deckSize : 1;

  for (let i = 0; i < maxDraws; i += 1) {
    const step = drawOneCard(state, actorIdx, true);
    if (!step.card) break;
    drawnCard = step.card;
    eliminated = step.eliminated;
    roundEnded = step.roundEnded;
    if (eliminated || roundEnded) break;
    if (canPlayCardNormal(state, step.card)) break;
  }

  if (roundEnded) return { ok: true, state: syncUnoDerived(state) };
  if (eliminated) {
    state.currentPlayerIndex = nextActiveIndex(state, actorIdx, state.direction, 1);
    return { ok: true, state: syncUnoDerived(state) };
  }

  if (drawnCard && canPlayCardNormal(state, drawnCard)) {
    if (state.rules.forcePlay) {
      const res = executeCardPlay(
        state,
        actorIdx,
        drawnCard.id,
        { action: 'play_drawn_card' },
        nowMs,
        false,
      );
      if (!res.ok) return { ok: false, state: prevState, error: res.error };
      return { ok: true, state: syncUnoDerived(state) };
    }
    state.phase = 'awaiting_drawn_decision';
    state.pendingDrawnCardId = drawnCard.id;
    return { ok: true, state: syncUnoDerived(state) };
  }

  state.consecutiveNoPlayTurns += 1;
  if (state.consecutiveNoPlayTurns >= getActivePlayers(state).length) {
    resolveUnoStalemate(state);
  } else {
    state.currentPlayerIndex = nextActiveIndex(state, actorIdx, state.direction, 1);
  }
  return { ok: true, state: syncUnoDerived(state) };
}

export function applyUnoAction(
  prevState: UnoMatchState,
  actorId: string,
  payload: UnoActionPayload,
  options?: ApplyUnoActionOptions,
): UnoActionResult {
  const nowMs = options?.nowMs ?? Date.now();
  const state = cloneUnoState(prevState);
  const actorIdx = state.players.findIndex((p) => p.id === actorId);

  if (payload.action === 'send_emote') {
    if (actorIdx < 0 || !payload.emoteId) {
      return { ok: false, state: prevState, error: 'invalid_emote' };
    }
    const actor = state.players[actorIdx];
    state.lastEmote = {
      seq: (state.lastEmote?.seq ?? 0) + 1,
      playerId: actor.id,
      displayName: actor.displayName,
      emoteId: payload.emoteId,
      timestampMs: nowMs,
    };
    return { ok: true, state: syncUnoDerived(state) };
  }

  if (payload.action === 'next_round') {
    if (state.phase !== 'round_over') {
      return { ok: false, state: prevState, error: 'round_not_over' };
    }
    state.roundNumber += 1;
    state.dealerIndex = (state.dealerIndex + 1) % state.players.length;
    initRoundDeckAndFirstDiscard(state);
    return { ok: true, state };
  }

  if (actorIdx < 0) return { ok: false, state: prevState, error: 'unknown_actor' };
  const actor = state.players[actorIdx];
  if (actor.eliminated) return { ok: false, state: prevState, error: 'actor_eliminated' };
  if (state.phase === 'round_over' || state.phase === 'match_over') {
    return { ok: false, state: prevState, error: 'round_already_ended' };
  }

  switch (payload.action) {
    case 'call_uno': {
      const canPreArm =
        state.currentPlayerId === actorId && actor.hand.length === 2 && !actor.unoPreArmed;
      const canClear = actor.hand.length === 1 && actor.unoVulnerable;
      if (!canPreArm && !canClear) {
        return { ok: false, state: prevState, error: 'cannot_call_uno' };
      }
      if (canPreArm) {
        actor.unoPreArmed = true;
      } else {
        actor.unoVulnerable = false;
        actor.unoCalled = true;
      }
      actor.unoCalls += 1;
      pushUnoLog(state, {
        actorId: actor.id,
        actorName: actor.displayName,
        kind: 'uno',
        callout: 'UNO!!',
        text: `${actor.displayName} shouted UNO!`,
      });
      return { ok: true, state: syncUnoDerived(state) };
    }
    case 'catch_uno': {
      const targetIdx = state.players.findIndex(
        (p) => p.id === payload.targetPlayerId && p.id !== actorId,
      );
      if (targetIdx < 0) return { ok: false, state: prevState, error: 'invalid_catch_target' };
      const target = state.players[targetIdx];
      if (target.eliminated || !target.unoVulnerable) {
        return { ok: false, state: prevState, error: 'target_not_vulnerable' };
      }
      if (
        options?.enforceUnoGrace &&
        target.unoVulnerableSinceMs !== undefined &&
        nowMs - target.unoVulnerableSinceMs < UNO_GRACE_WINDOW_MS
      ) {
        return { ok: false, state: prevState, error: 'uno_grace_period' };
      }
      target.unoVulnerable = false;
      target.unoCalled = false;
      actor.unoCatches += 1;
      pushUnoLog(state, {
        actorId: actor.id,
        actorName: actor.displayName,
        kind: 'catch',
        callout: 'CATCH! +2',
        text: `${actor.displayName} caught ${target.displayName} not calling UNO (+2)!`,
      });
      drawMultipleCards(state, targetIdx, 2, true);
      return { ok: true, state: syncUnoDerived(state) };
    }
    case 'jump_in': {
      if (
        payload.expectedDiscardVersion !== undefined &&
        payload.expectedDiscardVersion !== state.discardVersion
      ) {
        return { ok: false, state: prevState, error: 'stale_discard_version' };
      }
      const card = actor.hand.find((c) => c.id === payload.cardId);
      if (!card || !canJumpInCard(state, actorId, card)) {
        return { ok: false, state: prevState, error: 'invalid_jump_in' };
      }
      closeOtherUnoWindows(state, actorId);
      state.currentPlayerIndex = actorIdx;
      const res = executeCardPlay(state, actorIdx, card.id, payload, nowMs, true);
      return res.ok
        ? { ok: true, state: syncUnoDerived(state) }
        : { ok: false, state: prevState, error: res.error };
    }
    case 'select_color': {
      if (state.phase !== 'awaiting_color' || !state.pendingWild) {
        return { ok: false, state: prevState, error: 'not_awaiting_color' };
      }
      if (state.pendingWild.actorId !== actorId) {
        return { ok: false, state: prevState, error: 'not_your_turn' };
      }
      if (!isActiveColor(payload.chosenColor)) {
        return { ok: false, state: prevState, error: 'invalid_color' };
      }
      const meta = state.pendingWild;
      state.pendingWild = null;
      state.activeColor = payload.chosenColor;
      if (meta.context === 'first_discard') {
        state.phase = 'waiting_turn';
        state.currentPlayerIndex = actorIdx;
        return { ok: true, state: syncUnoDerived(state) };
      }
      const playedCard = state.discardPile[state.discardPile.length - 1];
      state.phase = 'waiting_turn';
      resolvePlayedCardEffect(state, actorIdx, playedCard, {
        chosenColor: payload.chosenColor,
        priorActiveColor: meta.priorActiveColor,
        pendingDrawBeforePlay: meta.pendingDrawBeforePlay,
        hadMatchingColorBeforePlay: meta.hadMatchingColorBeforePlay,
        matchingCardSample: meta.matchingCardSample,
      });
      return { ok: true, state: syncUnoDerived(state) };
    }
    case 'select_swap_target': {
      if (state.phase !== 'awaiting_swap_target' || state.pendingSwapActorId !== actorId) {
        return { ok: false, state: prevState, error: 'not_awaiting_swap' };
      }
      const targetIdx = state.players.findIndex(
        (p, idx) => p.id === payload.swapTargetId && !p.eliminated && idx !== actorIdx,
      );
      if (targetIdx < 0) return { ok: false, state: prevState, error: 'invalid_swap_target' };
      state.pendingSwapActorId = null;
      applySevenSwap(state, actorIdx, targetIdx);
      state.currentPlayerIndex = nextActiveIndex(state, actorIdx, state.direction, 1);
      state.phase = 'waiting_turn';
      return { ok: true, state: syncUnoDerived(state) };
    }
    case 'challenge_wild4':
    case 'accept_draw4':
      return handleChallengeAction(prevState, state, actorIdx, payload.action);
    case 'play_drawn_card':
    case 'keep_and_pass': {
      if (
        state.phase !== 'awaiting_drawn_decision' ||
        state.currentPlayerId !== actorId ||
        !state.pendingDrawnCardId
      ) {
        return { ok: false, state: prevState, error: 'not_awaiting_drawn' };
      }
      const drawnId = state.pendingDrawnCardId;
      state.pendingDrawnCardId = null;
      state.phase = 'waiting_turn';
      if (payload.action === 'keep_and_pass') {
        state.consecutiveNoPlayTurns += 1;
        if (state.consecutiveNoPlayTurns >= getActivePlayers(state).length) {
          resolveUnoStalemate(state);
        } else {
          state.currentPlayerIndex = nextActiveIndex(state, actorIdx, state.direction, 1);
        }
        return { ok: true, state: syncUnoDerived(state) };
      }
      const res = executeCardPlay(state, actorIdx, drawnId, payload, nowMs, false);
      return res.ok
        ? { ok: true, state: syncUnoDerived(state) }
        : { ok: false, state: prevState, error: res.error };
    }
    case 'play_card': {
      if (!payload.cardId) return { ok: false, state: prevState, error: 'missing_card_id' };
      const playable = getPlayableCardIds(state, actorId);
      if (!playable.includes(payload.cardId)) {
        return { ok: false, state: prevState, error: 'card_not_playable' };
      }
      if (state.phase === 'awaiting_challenge') {
        state.pendingChallenge = null;
        state.phase = 'waiting_turn';
      } else if (state.currentPlayerId !== actorId) {
        return { ok: false, state: prevState, error: 'not_your_turn' };
      }
      closeOtherUnoWindows(state, actorId);
      const res = executeCardPlay(state, actorIdx, payload.cardId, payload, nowMs, false);
      return res.ok
        ? { ok: true, state: syncUnoDerived(state) }
        : { ok: false, state: prevState, error: res.error };
    }
    case 'draw_card':
      return handleDrawAction(prevState, state, actorIdx, nowMs);
  }
}
