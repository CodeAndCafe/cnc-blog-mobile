import {
  buildUnoDeckForMode,
  scoreHandPoints,
  scoreOpponentsHands,
  shuffleUnoCards,
  UNO_INITIAL_HAND_SIZE,
  UNO_LAST_STANDING_BONUS,
} from './unoDecks';
import type {
  UnoActionLogEntry,
  UnoActiveColor,
  UnoCard,
  UnoCardCode,
  UnoColor,
  UnoMatchState,
  UnoPlayerState,
  UnoSortMode,
  UnoStanding,
} from './unoTypes';

const COLOR_SORT_RANK: Record<UnoColor, number> = {
  R: 0,
  Y: 1,
  G: 2,
  B: 3,
  W: 4,
};

const CODE_SORT_RANK: Record<UnoCardCode, number> = {
  '0': 0,
  '1': 1,
  '2': 2,
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
  '7': 7,
  '8': 8,
  '9': 9,
  SKIP: 10,
  REV: 11,
  D2: 12,
  SKIPEVERYONE: 13,
  DISCARDALL: 14,
  WILD: 15,
  WD4: 16,
  WRD4: 17,
  WD6: 18,
  WD10: 19,
};

const MAX_ACTION_LOG = 60;

export function isActiveColor(raw: unknown): raw is UnoActiveColor {
  return raw === 'R' || raw === 'Y' || raw === 'G' || raw === 'B';
}

export function isWildDrawCard(card: UnoCard): boolean {
  return (
    card.code === 'WD4' ||
    card.code === 'WRD4' ||
    card.code === 'WD6' ||
    card.code === 'WD10'
  );
}

export function sortUnoHand(hand: readonly UnoCard[], by: UnoSortMode = 'color'): UnoCard[] {
  return [...hand].sort((a, b) => {
    if (by === 'value') {
      const vr = CODE_SORT_RANK[a.code] - CODE_SORT_RANK[b.code];
      if (vr !== 0) return vr;
      const cr = COLOR_SORT_RANK[a.color] - COLOR_SORT_RANK[b.color];
      if (cr !== 0) return cr;
      return a.id.localeCompare(b.id);
    }
    const cr = COLOR_SORT_RANK[a.color] - COLOR_SORT_RANK[b.color];
    if (cr !== 0) return cr;
    const vr = CODE_SORT_RANK[a.code] - CODE_SORT_RANK[b.code];
    if (vr !== 0) return vr;
    return a.id.localeCompare(b.id);
  });
}

export function cloneUnoState(state: UnoMatchState): UnoMatchState {
  return {
    ...state,
    rules: { ...state.rules },
    pendingWild: state.pendingWild
      ? {
          ...state.pendingWild,
          matchingCardSample: state.pendingWild.matchingCardSample
            ? { ...state.pendingWild.matchingCardSample }
            : null,
        }
      : null,
    pendingChallenge: state.pendingChallenge
      ? {
          ...state.pendingChallenge,
          matchingCardSample: state.pendingChallenge.matchingCardSample
            ? { ...state.pendingChallenge.matchingCardSample }
            : null,
        }
      : null,
    lastChallengeResult: state.lastChallengeResult
      ? {
          ...state.lastChallengeResult,
          revealedColorMatch: state.lastChallengeResult.revealedColorMatch
            ? { ...state.lastChallengeResult.revealedColorMatch }
            : null,
        }
      : null,
    drawPile: state.drawPile.map((c) => ({ ...c })),
    discardPile: state.discardPile.map((c) => ({ ...c })),
    discardPreview: state.discardPreview.map((c) => ({ ...c })),
    topDiscard: state.topDiscard ? { ...state.topDiscard } : null,
    players: state.players.map((p) => ({
      ...p,
      hand: p.hand.map((c) => ({ ...c })),
    })),
    standings: state.standings.map((s) => ({ ...s })),
    lastEmote: state.lastEmote ? { ...state.lastEmote } : null,
    lastCallout: state.lastCallout ? { ...state.lastCallout } : null,
    actionLog: state.actionLog.map((e) => ({ ...e })),
  };
}

export function getActivePlayers(state: UnoMatchState): UnoPlayerState[] {
  return state.players.filter((p) => !p.eliminated);
}

export function nextActiveIndex(
  state: UnoMatchState,
  fromIndex: number,
  direction: 1 | -1,
  steps = 1,
): number {
  const n = state.players.length;
  if (n === 0) return 0;
  let idx = ((fromIndex % n) + n) % n;
  let remaining = Math.max(0, steps);
  let guard = 0;
  while (remaining > 0 && guard < n * 4) {
    idx = (idx + direction + n) % n;
    guard += 1;
    if (!state.players[idx].eliminated) {
      remaining -= 1;
    }
  }
  return idx;
}

export function pushUnoLog(
  state: UnoMatchState,
  entry: Omit<UnoActionLogEntry, 'seq' | 'turn'>,
): void {
  const prevSeq =
    state.actionLog.length > 0 ? state.actionLog[state.actionLog.length - 1].seq : 0;
  const seq = prevSeq + 1;
  state.actionLog.push({ seq, turn: state.turnNumber, ...entry });
  if (state.actionLog.length > MAX_ACTION_LOG) {
    state.actionLog.splice(0, state.actionLog.length - MAX_ACTION_LOG);
  }
  if (entry.callout) {
    state.lastCallout = {
      seq,
      kind: entry.kind,
      label: entry.callout,
      color: entry.color,
      actorId: entry.actorId,
    };
  }
}

function buildStandings(state: UnoMatchState): UnoStanding[] {
  const sorted = [...state.players].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.id === state.roundWinnerId) return -1;
    if (b.id === state.roundWinnerId) return 1;
    if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
    const pa = scoreHandPoints(a.hand);
    const pb = scoreHandPoints(b.hand);
    if (pa !== pb) return pa - pb;
    if (a.hand.length !== b.hand.length) return a.hand.length - b.hand.length;
    return a.seatIndex - b.seatIndex;
  });

  return sorted.map((p, idx) => ({
    playerId: p.id,
    displayName: p.displayName,
    avatarId: p.avatarId,
    rank: idx + 1,
    score: p.score,
    roundScore: p.roundScore,
    cardsRemaining: p.hand.length,
    eliminated: p.eliminated,
    isAi: p.isAi,
  }));
}

export function syncUnoDerived(state: UnoMatchState): UnoMatchState {
  for (const p of state.players) {
    p.cardCount = p.hand.length;
  }
  state.currentPlayerId = state.players[state.currentPlayerIndex]?.id ?? '';
  state.drawPileCount = state.drawPile.length;
  state.discardCount = state.discardPile.length;
  state.topDiscard =
    state.discardPile.length > 0 ? state.discardPile[state.discardPile.length - 1] : null;
  state.discardPreview = state.discardPile.slice(-5);
  if (state.phase === 'round_over' || state.phase === 'match_over') {
    state.standings = buildStandings(state);
  }
  return state;
}

export function canPlayCardNormal(state: UnoMatchState, card: UnoCard): boolean {
  if (card.color === 'W') return true;
  if (card.color === state.activeColor) return true;
  if (state.topDiscard && card.code === state.topDiscard.code) return true;
  return false;
}

export function canStackCard(state: UnoMatchState, card: UnoCard): boolean {
  if (state.pendingDrawCount <= 0 || card.drawPenalty <= 0) return false;
  if (state.rules.crossTierStacking) {
    return card.drawPenalty >= state.stackMinPenalty;
  }
  if (state.stackMinPenalty === 2) {
    return state.rules.stackDraw2 && card.code === 'D2';
  }
  if (state.stackMinPenalty === 4) {
    return state.rules.stackDraw4 && (card.code === 'WD4' || card.code === 'WRD4');
  }
  return false;
}

export function canJumpInCard(state: UnoMatchState, playerId: string, card: UnoCard): boolean {
  if (state.phase !== 'waiting_turn') return false;
  if (!state.rules.jumpIn || state.pendingDrawCount > 0) return false;
  if (state.currentPlayerId === playerId) return false;
  const player = state.players.find((p) => p.id === playerId);
  if (!player || player.eliminated) return false;
  if (!state.topDiscard || card.color === 'W') return false;
  return card.color === state.topDiscard.color && card.code === state.topDiscard.code;
}

export function getJumpInCardIds(state: UnoMatchState, playerId: string): string[] {
  const player = state.players.find((p) => p.id === playerId);
  if (!player || player.eliminated) return [];
  return player.hand.filter((card) => canJumpInCard(state, playerId, card)).map((card) => card.id);
}

export function getPlayableCardIds(state: UnoMatchState, playerId: string): string[] {
  const player = state.players.find((p) => p.id === playerId);
  if (!player || player.eliminated) return [];

  if (state.phase === 'awaiting_challenge') {
    const ch = state.pendingChallenge;
    if (
      !ch ||
      ch.challengerId !== playerId ||
      ch.offenderHadZeroCards ||
      !state.rules.stackDraw4
    ) {
      return [];
    }
    return player.hand.filter((c) => c.code === 'WD4').map((c) => c.id);
  }

  if (state.phase === 'awaiting_drawn_decision') {
    if (state.currentPlayerId !== playerId || !state.pendingDrawnCardId) return [];
    const card = player.hand.find((c) => c.id === state.pendingDrawnCardId);
    if (!card || !canPlayCardNormal(state, card)) return [];
    return [card.id];
  }

  if (state.phase !== 'waiting_turn') return [];
  if (state.currentPlayerId !== playerId) return getJumpInCardIds(state, playerId);

  if (state.pendingDrawCount > 0) {
    return player.hand.filter((c) => canStackCard(state, c)).map((c) => c.id);
  }
  return player.hand.filter((c) => canPlayCardNormal(state, c)).map((c) => c.id);
}

export function reshuffleDiscardIntoDraw(state: UnoMatchState): boolean {
  if (state.drawPile.length > 0) return true;
  if (state.discardPile.length <= 1) return false;
  const top = state.discardPile[state.discardPile.length - 1];
  const rest = state.discardPile.slice(0, -1);
  const shuffled = shuffleUnoCards(rest, state.rngState);
  state.drawPile = shuffled.cards;
  state.rngState = shuffled.rngState;
  state.discardPile = [top];
  return true;
}

export function finishUnoRound(
  state: UnoMatchState,
  winnerId: string,
  reason: 'empty_hand' | 'last_standing' | 'stalemate',
): void {
  const winner = state.players.find((p) => p.id === winnerId);
  if (!winner) return;

  for (const p of state.players) {
    p.roundScore = 0;
    p.unoVulnerable = false;
    p.unoPreArmed = false;
  }

  const opponentsPts = scoreOpponentsHands(state.players, winnerId);
  const bonus = reason === 'last_standing' ? UNO_LAST_STANDING_BONUS : 0;
  const awarded = opponentsPts + bonus;

  winner.roundScore = awarded;
  winner.score += awarded;
  state.roundWinnerId = winnerId;
  state.roundWinReason = reason;
  state.roundPointsAwarded = awarded;
  state.pendingDrawCount = 0;
  state.stackMinPenalty = 0;
  state.pendingWild = null;
  state.pendingDrawnCardId = null;
  state.pendingChallenge = null;
  state.pendingSwapActorId = null;

  const reachedTarget = state.rules.targetScore <= 0 || winner.score >= state.rules.targetScore;
  if (reachedTarget) {
    state.phase = 'match_over';
    state.matchWinnerId = winnerId;
    state.finishedAt = new Date().toISOString();
    pushUnoLog(state, {
      actorId: winner.id,
      actorName: winner.displayName,
      kind: 'match',
      callout: 'VICTORY',
      text: `${winner.displayName} won the match with ${winner.score} pts (+${awarded})!`,
    });
  } else {
    state.phase = 'round_over';
    pushUnoLog(state, {
      actorId: winner.id,
      actorName: winner.displayName,
      kind: 'round',
      callout: 'ROUND WIN',
      text: `${winner.displayName} won Round ${state.roundNumber} (+${awarded} pts).`,
    });
  }
}

export function resolveUnoStalemate(state: UnoMatchState): void {
  const active = getActivePlayers(state);
  if (active.length === 0) return;
  const sorted = [...active].sort((a, b) => {
    const pa = scoreHandPoints(a.hand);
    const pb = scoreHandPoints(b.hand);
    if (pa !== pb) return pa - pb;
    if (a.hand.length !== b.hand.length) return a.hand.length - b.hand.length;
    return a.seatIndex - b.seatIndex;
  });
  finishUnoRound(state, sorted[0].id, 'stalemate');
}

export function drawOneCard(
  state: UnoMatchState,
  playerIndex: number,
  checkMercy = true,
): { card: UnoCard | null; eliminated: boolean; roundEnded: boolean } {
  if (state.drawPile.length === 0 && !reshuffleDiscardIntoDraw(state)) {
    return { card: null, eliminated: false, roundEnded: false };
  }
  const card = state.drawPile.pop();
  if (!card) return { card: null, eliminated: false, roundEnded: false };

  const player = state.players[playerIndex];
  player.hand.push(card);
  player.unoCalled = false;
  player.unoPreArmed = false;
  player.unoVulnerable = false;

  if (checkMercy && state.rules.mercyLimit > 0 && player.hand.length >= state.rules.mercyLimit) {
    player.eliminated = true;
    const returned = player.hand.splice(0, player.hand.length);
    state.drawPile.push(...returned);
    const shuffled = shuffleUnoCards(state.drawPile, state.rngState);
    state.drawPile = shuffled.cards;
    state.rngState = shuffled.rngState;
    state.pendingDrawCount = 0;
    state.stackMinPenalty = 0;
    state.mercyKoCount = (state.mercyKoCount ?? 0) + 1;

    pushUnoLog(state, {
      actorId: player.id,
      actorName: player.displayName,
      kind: 'mercy',
      callout: 'MERCY KO',
      text: `${player.displayName} reached ${state.rules.mercyLimit} cards and suffered Mercy KO!`,
    });

    const survivors = getActivePlayers(state);
    if (survivors.length === 1) {
      finishUnoRound(state, survivors[0].id, 'last_standing');
      return { card, eliminated: true, roundEnded: true };
    }
    return { card, eliminated: true, roundEnded: false };
  }

  return { card, eliminated: false, roundEnded: false };
}

export function drawMultipleCards(
  state: UnoMatchState,
  playerIndex: number,
  count: number,
  checkMercy = true,
): { drawnCount: number; eliminated: boolean; roundEnded: boolean } {
  let drawnCount = 0;
  for (let i = 0; i < count; i += 1) {
    const res = drawOneCard(state, playerIndex, checkMercy);
    if (!res.card) break;
    drawnCount += 1;
    if (res.eliminated || res.roundEnded) {
      return { drawnCount, eliminated: res.eliminated, roundEnded: res.roundEnded };
    }
  }
  return { drawnCount, eliminated: false, roundEnded: false };
}

export function closeOtherUnoWindows(state: UnoMatchState, actorId: string): void {
  for (const p of state.players) {
    if (p.id !== actorId && p.unoVulnerable) {
      p.unoVulnerable = false;
    }
  }
}

function applyPassiveUnoSafety(player: UnoPlayerState): void {
  player.unoCalled = player.hand.length === 1;
  player.unoVulnerable = false;
  player.unoPreArmed = false;
}

export function applyZeroPassAll(state: UnoMatchState): void {
  const activeIndices = state.players
    .map((p, idx) => (p.eliminated ? -1 : idx))
    .filter((idx) => idx >= 0);
  if (activeIndices.length <= 1) return;

  const snapshotHands = activeIndices.map((idx) => state.players[idx].hand);
  const len = activeIndices.length;
  for (let i = 0; i < len; i += 1) {
    const receiverPos = state.direction === 1 ? (i + 1) % len : (i - 1 + len) % len;
    const receiver = state.players[activeIndices[receiverPos]];
    receiver.hand = snapshotHands[i];
    applyPassiveUnoSafety(receiver);
  }
  pushUnoLog(state, {
    actorId: state.players[state.currentPlayerIndex]?.id,
    actorName: state.players[state.currentPlayerIndex]?.displayName,
    kind: 'swap',
    callout: '0-PASS',
    text: 'All active players rotated hands in turn direction!',
  });
}

export function applySevenSwap(state: UnoMatchState, actorIdx: number, targetIdx: number): void {
  const actor = state.players[actorIdx];
  const target = state.players[targetIdx];
  const tmp = actor.hand;
  actor.hand = target.hand;
  target.hand = tmp;
  applyPassiveUnoSafety(actor);
  applyPassiveUnoSafety(target);

  pushUnoLog(state, {
    actorId: actor.id,
    actorName: actor.displayName,
    kind: 'swap',
    callout: '7-SWAP',
    text: `${actor.displayName} swapped hands with ${target.displayName}!`,
  });
}

export function initRoundDeckAndFirstDiscard(state: UnoMatchState): void {
  const freshDeck = buildUnoDeckForMode(state.mode);
  const shuffled = shuffleUnoCards(freshDeck, state.rngState);
  state.drawPile = shuffled.cards;
  state.rngState = shuffled.rngState;
  state.discardPile = [];
  state.direction = 1;
  state.pendingDrawCount = 0;
  state.stackMinPenalty = 0;
  state.pendingWild = null;
  state.pendingDrawnCardId = null;
  state.pendingChallenge = null;
  state.lastChallengeResult = null;
  state.pendingSwapActorId = null;
  state.consecutiveNoPlayTurns = 0;
  state.roundWinnerId = null;
  state.roundWinReason = null;
  state.roundPointsAwarded = 0;
  state.phase = 'waiting_turn';

  for (const p of state.players) {
    p.hand = [];
    p.cardCount = 0;
    p.roundScore = 0;
    p.eliminated = false;
    p.unoCalled = false;
    p.unoPreArmed = false;
    p.unoVulnerable = false;
    p.unoVulnerableSinceMs = undefined;
  }

  for (let c = 0; c < UNO_INITIAL_HAND_SIZE; c += 1) {
    for (let i = 0; i < state.players.length; i += 1) {
      const card = state.drawPile.pop();
      if (card) state.players[i].hand.push(card);
    }
  }

  let first = state.drawPile.pop()!;
  let guard = 0;
  while (isWildDrawCard(first) && guard < 120) {
    state.drawPile.unshift(first);
    const reshuffled = shuffleUnoCards(state.drawPile, state.rngState);
    state.drawPile = reshuffled.cards;
    state.rngState = reshuffled.rngState;
    first = state.drawPile.pop()!;
    guard += 1;
  }

  state.discardPile.push(first);
  state.discardVersion += 1;

  const firstSeat = (state.dealerIndex + 1) % state.players.length;
  state.activeColor = first.color === 'W' ? 'R' : first.color;

  if (first.code === 'WILD') {
    state.currentPlayerIndex = firstSeat;
    state.phase = 'awaiting_color';
    state.pendingWild = {
      cardId: first.id,
      context: 'first_discard',
      actorId: state.players[firstSeat].id,
      priorActiveColor: 'R',
      pendingDrawBeforePlay: 0,
      hadMatchingColorBeforePlay: false,
      matchingCardSample: null,
    };
  } else if (first.code === 'SKIP') {
    state.currentPlayerIndex = nextActiveIndex(state, firstSeat, 1, 1);
    pushUnoLog(state, {
      kind: 'system',
      callout: 'SKIP',
      color: first.color,
      text: `Opening Skip! ${state.players[firstSeat].displayName} is skipped.`,
    });
  } else if (first.code === 'SKIPEVERYONE') {
    state.currentPlayerIndex = state.dealerIndex;
    pushUnoLog(state, {
      kind: 'system',
      callout: 'SKIP EVERYONE',
      color: first.color,
      text: `Opening Skip Everyone! ${state.players[state.dealerIndex].displayName} starts.`,
    });
  } else if (first.code === 'REV') {
    state.direction = -1;
    state.currentPlayerIndex = state.dealerIndex;
    pushUnoLog(state, {
      kind: 'system',
      callout: 'REVERSE',
      color: first.color,
      text: `Opening Reverse! ${state.players[state.dealerIndex].displayName} starts.`,
    });
  } else if (first.code === 'D2') {
    drawMultipleCards(state, firstSeat, 2, true);
    state.currentPlayerIndex = nextActiveIndex(state, firstSeat, 1, 1);
    pushUnoLog(state, {
      kind: 'system',
      callout: '+2',
      color: first.color,
      text: `Opening +2! ${state.players[firstSeat].displayName} draws 2 and is skipped.`,
    });
  } else {
    state.currentPlayerIndex = firstSeat;
  }

  syncUnoDerived(state);
}

export function projectUnoStateForViewer(
  state: UnoMatchState,
  viewerActorId: string | null,
): UnoMatchState {
  const projected = cloneUnoState(state);
  projected.drawPile = [];
  projected.drawPileCount = state.drawPile.length;
  projected.discardPile = state.discardPile.slice(-5);
  projected.discardPreview = state.discardPile.slice(-5);
  projected.discardCount = state.discardPile.length;
  projected.topDiscard =
    state.discardPile.length > 0 ? { ...state.discardPile[state.discardPile.length - 1] } : null;

  for (const p of projected.players) {
    p.cardCount = p.hand.length;
    if (!viewerActorId || p.id !== viewerActorId) {
      p.hand = [];
    }
  }
  return projected;
}

export function verifyUnoConservation(state: UnoMatchState): {
  valid: boolean;
  total: number;
  expected: number;
  duplicates: string[];
} {
  const seen = new Set<string>();
  const duplicates: string[] = [];
  const track = (cards: readonly UnoCard[]) => {
    for (const c of cards) {
      if (seen.has(c.id)) duplicates.push(c.id);
      seen.add(c.id);
    }
  };
  track(state.drawPile);
  track(state.discardPile);
  for (const p of state.players) {
    track(p.hand);
  }
  const total =
    state.drawPile.length +
    state.discardPile.length +
    state.players.reduce((sum, p) => sum + p.hand.length, 0);
  return {
    valid: total === state.deckSize && duplicates.length === 0,
    total,
    expected: state.deckSize,
    duplicates,
  };
}
