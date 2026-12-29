import {
  buildHazardCards,
  buildSafeBaseDeck,
  getDefaultThemeForKittensMode,
  getTotalDefuseCount,
  isHazardCard,
  isSinglePlayableAction,
  KITTENS_AVATAR_ORDER,
  KITTENS_BOT_NAMES,
  KITTENS_CARD_CATALOG,
  KITTENS_DEFAULT_NOPE_WINDOW_MS,
  KITTENS_DEFAULT_TURN_TIMEOUT_SEC,
  KITTENS_INITIAL_SAFE_DEAL,
  KITTENS_MAX_ACTION_LOG,
  makeKittensCard,
  nextKittensRng,
  requiresTarget,
  shuffleKittensCards,
} from './kittensDecks';
import type {
  CreateKittensMatchOptions,
  KittensCard,
  KittensCardCode,
  KittensConservationResult,
  KittensDifficulty,
  KittensMatchState,
  KittensMode,
  KittensOverlayConfig,
  KittensPlayerState,
  KittensStanding,
} from './kittensTypes';

export function cloneKittensState(state: KittensMatchState): KittensMatchState {
  return {
    ...state,
    drawPile: state.drawPile.map((c) => ({ ...c })),
    discardPile: state.discardPile.map((c) => ({ ...c })),
    topCardPublic: state.topCardPublic ? { ...state.topCardPublic } : null,
    topDiscard: state.topDiscard ? { ...state.topDiscard } : null,
    pendingAction: state.pendingAction
      ? {
          ...state.pendingAction,
          cardIds: state.pendingAction.cardIds ? [...state.pendingAction.cardIds] : undefined,
          nopeChain: state.pendingAction.nopeChain.map((n) => ({ ...n })),
          passedActorIds: [...state.pendingAction.passedActorIds],
        }
      : null,
    pendingFavor: state.pendingFavor ? { ...state.pendingFavor } : null,
    pendingBombCard: state.pendingBombCard ? { ...state.pendingBombCard } : null,
    pendingBuryCard: state.pendingBuryCard ? { ...state.pendingBuryCard } : null,
    privatePeekCards: state.privatePeekCards.map((c) => ({ ...c })),
    playableCardIds: [...state.playableCardIds],
    players: state.players.map((p) => ({ ...p, hand: p.hand.map((c) => ({ ...c })) })),
    standings: state.standings.map((s) => ({ ...s })),
    actionLog: state.actionLog.map((e) => ({ ...e })),
    lastEmote: state.lastEmote ? { ...state.lastEmote } : null,
    lastCallout: state.lastCallout ? { ...state.lastCallout } : null,
  };
}

export function rngInt(state: KittensMatchState, maxExclusive: number): number {
  if (maxExclusive <= 1) return 0;
  const step = nextKittensRng(state.rngState);
  state.rngState = step.rngState;
  return Math.floor(step.value * maxExclusive);
}
export function cardNameVi(code: KittensCardCode): string {
  return KITTENS_CARD_CATALOG[code]?.nameVi ?? code;
}
export function playerIndexById(state: KittensMatchState, id: string): number {
  return state.players.findIndex((p) => p.id === id);
}
export function aliveCount(state: KittensMatchState): number {
  return state.players.reduce((acc, p) => acc + (p.alive ? 1 : 0), 0);
}
export function nextAliveIndex(state: KittensMatchState, from: number, dir: 1 | -1): number {
  const n = state.players.length;
  if (n === 0) return 0;
  for (let step = 1; step <= n; step += 1) {
    const idx = (((from + step * dir) % n) + n) % n;
    if (state.players[idx].alive) return idx;
  }
  return from;
}
export function hasAnyAliveOpponent(state: KittensMatchState, actorId: string): boolean {
  return state.players.some((p) => p.alive && p.id !== actorId);
}
export function hasAnyTargetWithCards(state: KittensMatchState, actorId: string): boolean {
  return state.players.some((p) => p.alive && p.id !== actorId && p.hand.length > 0);
}
export function countHazardsInDrawPile(state: KittensMatchState): number {
  return state.drawPile.reduce((acc, c) => acc + (isHazardCard(c.code) ? 1 : 0), 0);
}
export function findCardInHand(player: KittensPlayerState, cardId: string): number {
  return player.hand.findIndex((c) => c.id === cardId);
}
export function findCardCodeInHand(player: KittensPlayerState, code: KittensCardCode): number {
  return player.hand.findIndex((c) => c.code === code);
}
export function playerHasCode(player: KittensPlayerState, code: KittensCardCode): boolean {
  return findCardCodeInHand(player, code) >= 0;
}
export function clearPeek(state: KittensMatchState): void {
  state.peekOwnerId = '';
  state.privatePeekCards = [];
}

export function appendKittensLog(
  state: KittensMatchState,
  actorId: string,
  actorName: string,
  kind: string,
  cardCode: KittensCardCode | undefined,
  targetId: string | undefined,
  text: string,
): void {
  state.eventSeq += 1;
  state.actionLog.push({
    seq: state.eventSeq,
    turn: state.turnNumber,
    ...(actorId ? { actorId } : {}),
    ...(actorName ? { actorName } : {}),
    kind,
    ...(cardCode ? { cardCode } : {}),
    ...(targetId ? { targetId } : {}),
    text,
  });
  if (state.actionLog.length > KITTENS_MAX_ACTION_LOG) {
    state.actionLog = state.actionLog.slice(state.actionLog.length - KITTENS_MAX_ACTION_LOG);
  }
}

export function emitKittensCallout(
  state: KittensMatchState,
  kind: string,
  label: string,
  accent: string,
  actorId?: string,
): void {
  state.calloutSeq += 1;
  state.lastCallout = { seq: state.calloutSeq, kind, label, accent, actorId };
}

export function canActorPlayNope(state: KittensMatchState, actorId: string): boolean {
  if (state.phase !== 'nope_window' || !state.pendingAction || !actorId) return false;
  if (actorId === state.pendingAction.lastActorId) return false;
  const idx = playerIndexById(state, actorId);
  if (idx < 0 || !state.players[idx].alive || state.players[idx].isBlind) return false;
  return playerHasCode(state.players[idx], 'nope');
}

export function canActorPassNope(state: KittensMatchState, actorId: string): boolean {
  if (state.phase !== 'nope_window' || !state.pendingAction || !actorId) return false;
  if (actorId === state.pendingAction.lastActorId) return false;
  const idx = playerIndexById(state, actorId);
  if (idx < 0 || !state.players[idx].alive) return false;
  return !state.pendingAction.passedActorIds.includes(actorId);
}

export function allEligiblePassedNope(state: KittensMatchState): boolean {
  if (!state.pendingAction) return true;
  const passed = new Set(state.pendingAction.passedActorIds);
  for (const p of state.players) {
    if (!p.alive || p.id === state.pendingAction.lastActorId) continue;
    if (!passed.has(p.id)) return false;
  }
  return true;
}

export function consumeOneTurn(state: KittensMatchState): void {
  if (state.phase === 'match_over') return;
  state.turnsRemaining -= 1;
  if (state.turnsRemaining <= 0) {
    state.turnsRemaining = 1;
    state.underAttack = false;
    state.currentPlayerIndex = nextAliveIndex(state, state.currentPlayerIndex, state.direction);
  }
  state.turnNumber += 1;
}

function botEloAnchor(diff: KittensDifficulty | undefined): number {
  return diff === 'easy' ? 1000 : diff === 'hard' ? 1450 : 1200;
}
function modeEloMultiplier(mode: KittensMode): number {
  return mode === 'chaos' ? 1.2 : mode === 'imploding' ? 1.1 : 1.0;
}
function playerKFactor(matchesPlayed: number, elo: number): number {
  return matchesPlayed < 30 ? 40 : elo < 2100 ? 24 : 16;
}

export function computeFinalStandings(state: KittensMatchState): KittensStanding[] {
  const n = state.players.length;
  if (n === 0) return [];
  const sorted = [...state.players].sort((a, b) => {
    const aWin = a.id === state.winnerId;
    const bWin = b.id === state.winnerId;
    if (aWin !== bWin) return aWin ? -1 : 1;
    const aSurv = a.alive && !a.eliminated;
    const bSurv = b.alive && !b.eliminated;
    if (aSurv !== bSurv) return aSurv ? -1 : 1;
    if (a.eliminatedOrder !== b.eliminatedOrder) return b.eliminatedOrder - a.eliminatedOrder;
    if (a.defusesUsed !== b.defusesUsed) return b.defusesUsed - a.defusesUsed;
    if (a.nopesPlayed !== b.nopesPlayed) return b.nopesPlayed - a.nopesPlayed;
    return a.seatIndex - b.seatIndex;
  });

  const standings: KittensStanding[] = sorted.map((p, idx) => {
    const eloBefore = p.isAi
      ? botEloAnchor(p.aiDifficulty)
      : p.initialElo && p.initialElo > 0
        ? p.initialElo
        : 1200;
    return {
      seatIndex: p.seatIndex,
      playerId: p.id,
      playerType: p.playerType,
      displayName: p.displayName,
      username: p.username,
      avatarUrl: p.avatarUrl,
      avatarSeed: p.avatarSeed,
      avatarId: p.avatarId,
      isAi: p.isAi,
      aiDifficulty: p.aiDifficulty,
      rank: idx + 1,
      finalRank: idx + 1,
      survived: p.alive && !p.eliminated,
      eliminated: p.eliminated,
      eliminatedBy: p.eliminatedBy,
      defusesUsed: p.defusesUsed,
      nopesPlayed: p.nopesPlayed,
      combosPlayed: p.combosPlayed,
      cardsDrawn: p.cardsDrawn,
      eloBefore,
      eloAfter: eloBefore,
      eloDelta: 0,
    };
  });

  if (n < 2) return standings;
  const mult = modeEloMultiplier(state.mode);
  const denom = n - 1;
  for (let i = 0; i < standings.length; i += 1) {
    if (standings[i].isAi) continue;
    const k = playerKFactor(sorted[i].matchesPlayed ?? 0, standings[i].eloBefore);
    let sumDiff = 0;
    for (let j = 0; j < standings.length; j += 1) {
      if (i === j) continue;
      const expected = 1 / (1 + Math.pow(10, (standings[j].eloBefore - standings[i].eloBefore) / 400));
      const actual = standings[i].finalRank < standings[j].finalRank ? 1 : standings[i].finalRank > standings[j].finalRank ? 0 : 0.5;
      sumDiff += actual - expected;
    }
    let delta = Math.round(((k * mult) / denom) * sumDiff);
    let after = standings[i].eloBefore + delta;
    if (after < 100) {
      after = 100;
      delta = after - standings[i].eloBefore;
    }
    standings[i].eloDelta = delta;
    standings[i].eloAfter = after;
  }
  return standings;
}

export function eliminatePlayer(
  state: KittensMatchState,
  idx: number,
  hazard: KittensCard,
  reason: string,
): void {
  const p = state.players[idx];
  state.discardPile.push(hazard);
  if (p.hand.length > 0) {
    state.discardPile.push(...p.hand);
    p.hand = [];
  }
  p.alive = false;
  p.eliminated = true;
  p.isBlind = false;
  state.eliminationCount += 1;
  p.eliminatedOrder = state.eliminationCount;
  p.eliminatedBy = reason;
  if (state.peekOwnerId === p.id) clearPeek(state);

  if (aliveCount(state) <= 1) {
    const winnerIdx = state.players.findIndex((cand) => cand.alive);
    if (winnerIdx >= 0) {
      state.winnerId = state.players[winnerIdx].id;
      state.currentPlayerIndex = winnerIdx;
      emitKittensCallout(state, 'victory', 'VICTORY!', 'gold', state.winnerId);
      appendKittensLog(state, state.winnerId, state.players[winnerIdx].displayName, 'victory', undefined, undefined, `${state.players[winnerIdx].displayName} là chiến binh mèo sống sót cuối cùng và giành chiến thắng!`);
    }
    state.phase = 'match_over';
    state.pendingAction = null;
    state.pendingFavor = null;
    state.pendingBombCard = null;
    state.pendingBombActorId = '';
    state.pendingBombEndsTurn = false;
    state.pendingBuryCard = null;
    state.standings = computeFinalStandings(state);
    return;
  }

  state.phase = 'waiting_turn';
  if (idx === state.currentPlayerIndex) {
    state.turnsRemaining = 1;
    state.underAttack = false;
    state.currentPlayerIndex = nextAliveIndex(state, idx, state.direction);
    state.turnNumber += 1;
  }
}

export function handleExplodingKitten(
  state: KittensMatchState,
  actorIdx: number,
  card: KittensCard,
  allowStreaking: boolean,
  endsTurn: boolean,
): void {
  const p = state.players[actorIdx];
  if (allowStreaking && playerHasCode(p, 'streaking_kitten') && !playerHasCode(p, 'exploding_kitten')) {
    p.hand.push(card);
    p.isBlind = false;
    if (endsTurn) {
      appendKittensLog(state, p.id, p.displayName, 'draw_safe', undefined, undefined, `${p.displayName} rút 1 lá bài an toàn.`);
      consumeOneTurn(state);
    } else {
      state.phase = 'waiting_turn';
    }
    return;
  }

  const defIdx = findCardCodeInHand(p, 'defuse');
  if (defIdx >= 0) {
    const [defCard] = p.hand.splice(defIdx, 1);
    state.discardPile.push(defCard);
    p.defusesUsed += 1;
    state.defusesUsed += 1;
    p.isBlind = false;
    state.pendingBombCard = { ...card };
    state.pendingBombActorId = p.id;
    state.pendingBombEndsTurn = endsTurn;
    state.phase = 'awaiting_defuse_place';
    emitKittensCallout(state, 'defused', 'DEFUSED!', 'emerald', p.id);
    appendKittensLog(state, p.id, p.displayName, 'defuse', 'defuse', undefined, `${p.displayName} kích hoạt Gỡ Bom kịp thời! Đang bí mật nhét lại Mèo Nổ vào chồng bài.`);
    return;
  }

  emitKittensCallout(state, 'kaboom', 'KA-BOOM!', 'rose', p.id);
  appendKittensLog(state, p.id, p.displayName, 'explode', 'exploding_kitten', undefined, `${p.displayName} không có Gỡ Bom và đã nổ tung bởi Mèo Nổ!`);
  eliminatePlayer(state, actorIdx, card, 'exploding_kitten');
}

export function handleDrawnCard(state: KittensMatchState, actorIdx: number, card: KittensCard): void {
  const p = state.players[actorIdx];
  p.cardsDrawn += 1;
  clearPeek(state);

  if (card.code === 'imploding_kitten') {
    if (!card.faceUp) {
      p.isBlind = false;
      state.pendingBombCard = { ...card, faceUp: true };
      state.pendingBombActorId = p.id;
      state.pendingBombEndsTurn = true;
      state.phase = 'awaiting_imploding_place';
      emitKittensCallout(state, 'imploding_reveal', 'IMPLODING!', 'purple', p.id);
      appendKittensLog(state, p.id, p.displayName, 'imploding_reveal', 'imploding_kitten', undefined, `${p.displayName} rút trúng Mèo Tự Hủy úp! Lật ngửa lá bài và đặt lại vào chồng bài.`);
      return;
    }
    emitKittensCallout(state, 'imploding_ko', 'IMPLODING!', 'purple', p.id);
    appendKittensLog(state, p.id, p.displayName, 'imploding_ko', 'imploding_kitten', undefined, `${p.displayName} rút phải Mèo Tự Hủy đang ngửa và bị loại ngay lập tức!`);
    eliminatePlayer(state, actorIdx, card, 'imploding_kitten');
    return;
  }

  if (card.code === 'exploding_kitten') {
    handleExplodingKitten(state, actorIdx, card, true, true);
    return;
  }

  p.hand.push(card);
  const wasBlind = p.isBlind;
  p.isBlind = false;
  appendKittensLog(
    state,
    p.id,
    p.displayName,
    'draw_safe',
    undefined,
    undefined,
    wasBlind ? `${p.displayName} rút 1 lá bài an toàn và hóa giải Lời Nguyền Mù Bài.` : `${p.displayName} rút 1 lá bài an toàn.`,
  );
  consumeOneTurn(state);
}

export function transferCardToPlayer(
  state: KittensMatchState,
  fromIdx: number,
  toIdx: number,
  card: KittensCard,
): void {
  if (card.code === 'exploding_kitten') {
    handleExplodingKitten(state, toIdx, card, true, false);
    return;
  }
  state.players[toIdx].hand.push(card);
  if (card.code === 'streaking_kitten') {
    const bombIdx = findCardCodeInHand(state.players[fromIdx], 'exploding_kitten');
    if (bombIdx >= 0) {
      const [bomb] = state.players[fromIdx].hand.splice(bombIdx, 1);
      appendKittensLog(state, state.players[fromIdx].id, state.players[fromIdx].displayName, 'streaking_lost_bomb', 'exploding_kitten', undefined, `${state.players[fromIdx].displayName} vừa mất Mèo Trần Truồng nên Mèo Nổ trong tay lập tức kích hoạt!`);
      handleExplodingKitten(state, fromIdx, bomb, false, false);
    }
  }
}

export function getPlayableCardIds(state: KittensMatchState, viewerActorId: string): string[] {
  if (!viewerActorId || state.phase === 'match_over') return [];
  const idx = playerIndexById(state, viewerActorId);
  if (idx < 0 || !state.players[idx].alive) return [];
  const p = state.players[idx];

  if (state.phase === 'nope_window') {
    if (p.isBlind || !canActorPlayNope(state, viewerActorId)) return [];
    return p.hand.filter((c) => c.code === 'nope').map((c) => c.id);
  }
  if (state.phase === 'awaiting_favor_give') {
    if (!state.pendingFavor || state.pendingFavor.targetId !== viewerActorId) return [];
    return p.hand.map((c, i) => (p.isBlind ? `blind_${i}` : c.id));
  }
  if (state.phase === 'waiting_turn') {
    if (idx !== state.currentPlayerIndex) return [];
    if (p.isBlind) return p.hand.map((_c, i) => `blind_${i}`);
    const out: string[] = [];
    for (const c of p.hand) {
      if (!isSinglePlayableAction(c.code)) continue;
      if (c.code === 'favor' && !hasAnyTargetWithCards(state, viewerActorId)) continue;
      if (requiresTarget(c.code) && !hasAnyAliveOpponent(state, viewerActorId)) continue;
      if (c.code === 'swap_top_bottom' && state.drawPileCount < 2) continue;
      out.push(c.id);
    }
    return out;
  }
  return [];
}

export function syncDerivedKittensState(state: KittensMatchState): void {
  for (const p of state.players) p.cardCount = p.hand.length;
  state.currentPlayerId = state.players[state.currentPlayerIndex]?.id ?? '';
  let pendingActor = '';
  if (state.phase === 'waiting_turn' || state.phase === 'awaiting_alter_future' || state.phase === 'awaiting_bury_place') {
    pendingActor = state.currentPlayerId;
  } else if (state.phase === 'awaiting_favor_give') {
    pendingActor = state.pendingFavor?.targetId ?? '';
  } else if (state.phase === 'awaiting_defuse_place' || state.phase === 'awaiting_imploding_place') {
    pendingActor = state.pendingBombActorId || state.currentPlayerId;
  }
  state.pendingActorId = pendingActor;
  state.drawPileCount = state.drawPile.length;
  state.explodingRemaining = countHazardsInDrawPile(state);
  state.bombChancePct =
    state.drawPileCount > 0 ? Math.round((state.explodingRemaining / state.drawPileCount) * 1000) / 10 : 0;
  state.topCardPublic =
    state.drawPile.length > 0 && state.drawPile[0].code === 'imploding_kitten' && Boolean(state.drawPile[0].faceUp)
      ? { ...state.drawPile[0] }
      : null;
  state.discardCount = state.discardPile.length;
  state.topDiscard = state.discardPile.length > 0 ? { ...state.discardPile[state.discardPile.length - 1] } : null;
  state.pendingBombCode = state.pendingBombCard?.code;
  if (state.pendingAction) state.pendingAction.isCancelled = state.pendingAction.nopeCount % 2 === 1;
  state.playableCardIds = getPlayableCardIds(state, state.currentPlayerId);
}

export function createKittensMatch(opts: CreateKittensMatchOptions): KittensMatchState {
  const n = Math.max(2, Math.min(5, opts.playerCount));
  const mode = opts.mode;
  const theme = opts.tableTheme ?? getDefaultThemeForKittensMode(mode);
  const seed = (opts.seed ?? Date.now()) >>> 0;
  const shuffledSafe = shuffleKittensCards(buildSafeBaseDeck(mode), seed || 1);
  let rngState = shuffledSafe.rngState;
  const safeDeck = shuffledSafe.cards;

  const myAvatar = opts.avatarId ?? 'bomber';
  const botAvatars = KITTENS_AVATAR_ORDER.filter((a) => a !== myAvatar);
  const players: KittensPlayerState[] = [];
  let cursor = 0;
  let defuseCopy = 1;

  for (let i = 0; i < n; i += 1) {
    const hand = safeDeck.slice(cursor, cursor + KITTENS_INITIAL_SAFE_DEAL);
    cursor += KITTENS_INITIAL_SAFE_DEAL;
    hand.push(makeKittensCard('defuse', defuseCopy));
    defuseCopy += 1;

    const isHuman = i === 0;
    players.push({
      id: isHuman ? opts.playerId || 'p1' : `bot_${i}`,
      seatIndex: i,
      playerType: isHuman ? opts.playerType ?? 'guest' : 'bot',
      playerId: isHuman ? opts.playerId || 'p1' : null,
      displayName: isHuman ? opts.playerName || 'Cao Thủ Mèo Nổ' : KITTENS_BOT_NAMES[(i - 1) % KITTENS_BOT_NAMES.length],
      avatarId: isHuman ? myAvatar : botAvatars[(i - 1) % botAvatars.length],
      isAi: !isHuman,
      aiDifficulty: isHuman ? undefined : opts.aiDifficulty,
      hand,
      cardCount: hand.length,
      alive: true,
      eliminated: false,
      eliminatedOrder: 0,
      isBlind: false,
      defusesUsed: 0,
      nopesPlayed: 0,
      combosPlayed: 0,
      cardsDrawn: 0,
      initialElo: 1200,
      matchesPlayed: 0,
    });
  }

  const extraDraw: KittensCard[] = safeDeck.slice(cursor);
  const totalDefuses = getTotalDefuseCount(n);
  while (defuseCopy <= totalDefuses) {
    extraDraw.push(makeKittensCard('defuse', defuseCopy));
    defuseCopy += 1;
  }
  extraDraw.push(...buildHazardCards(mode, n));
  const shuffledDraw = shuffleKittensCards(extraDraw, rngState);
  rngState = shuffledDraw.rngState;
  const drawPile = shuffledDraw.cards;
  const totalDeckSize = drawPile.length + players.reduce((acc, p) => acc + p.hand.length, 0);

  const state: KittensMatchState = {
    matchId: opts.matchId ?? `kittens_${seed}`,
    roomCode: opts.roomCode ?? 'SOLO',
    mode,
    tableTheme: theme,
    turnTimeoutSec:
      opts.turnTimeoutSec === 15 || opts.turnTimeoutSec === 30 ? opts.turnTimeoutSec : KITTENS_DEFAULT_TURN_TIMEOUT_SEC,
    nopeWindowMs:
      opts.nopeWindowMs && opts.nopeWindowMs >= 500 && opts.nopeWindowMs <= 10000
        ? opts.nopeWindowMs
        : KITTENS_DEFAULT_NOPE_WINDOW_MS,
    totalDeckSize,
    seed,
    rngState,
    phase: 'waiting_turn',
    turnNumber: 1,
    direction: 1,
    currentPlayerIndex: 0,
    currentPlayerId: players[0].id,
    pendingActorId: players[0].id,
    turnsRemaining: 1,
    underAttack: false,
    drawPile,
    drawPileCount: drawPile.length,
    explodingRemaining: 0,
    bombChancePct: 0,
    topCardPublic: null,
    discardPile: [],
    discardCount: 0,
    topDiscard: null,
    pendingAction: null,
    pendingFavor: null,
    pendingBombCard: null,
    pendingBombActorId: '',
    pendingBombEndsTurn: false,
    pendingBuryCard: null,
    peekOwnerId: '',
    privatePeekCards: [],
    playableCardIds: [],
    eliminationCount: 0,
    nopesPlayed: 0,
    defusesUsed: 0,
    winnerId: null,
    players,
    standings: [],
    actionLog: [],
    lastEmote: null,
    lastCallout: null,
    eventSeq: 0,
    emoteSeq: 0,
    calloutSeq: 0,
  };

  appendKittensLog(state, '', '', 'match_start', undefined, undefined, `Ván Mèo Nổ Đại Chiến bắt đầu! ${n} người chơi cùng ${drawPile.length} lá trong chồng bài.`);
  syncDerivedKittensState(state);
  return state;
}

export function createLocalKittensMatchFromOverlay(
  config: KittensOverlayConfig,
  seed?: number,
): KittensMatchState {
  return createKittensMatch({
    matchId: config.roomId || `kittens_local_${Date.now()}`,
    roomCode: config.roomCode || 'SOLO',
    mode: config.mode,
    playerCount: config.maxPlayers,
    aiDifficulty: config.aiDifficulty,
    tableTheme: config.tableTheme,
    avatarId: config.avatarId,
    playerId: config.myPlayerId || config.playerId || 'p1',
    playerName: config.playerName || 'Cao Thủ Mèo Nổ',
    playerType: config.playerType,
    turnTimeoutSec: config.turnTimeoutSec,
    nopeWindowMs: config.nopeWindowMs,
    seed,
  });
}

export function projectKittensStateForViewer(
  state: KittensMatchState,
  viewerActorId: string,
): KittensMatchState {
  const projected = cloneKittensState(state);
  syncDerivedKittensState(projected);
  projected.drawPile = [];
  projected.players = projected.players.map((p) => {
    if (viewerActorId && p.id === viewerActorId) {
      if (p.isBlind) {
        return {
          ...p,
          hand: p.hand.map((_c, idx) => ({ id: `blind_${idx}`, code: 'blind' as const, category: 'blind' as const })),
        };
      }
      return p;
    }
    return { ...p, hand: [] };
  });
  if (projected.peekOwnerId !== viewerActorId) projected.privatePeekCards = [];
  if (projected.phase !== 'awaiting_bury_place' || projected.currentPlayerId !== viewerActorId) {
    projected.pendingBuryCard = null;
  }
  projected.pendingBombCard = null;
  if (projected.pendingAction) {
    projected.pendingAction = {
      ...projected.pendingAction,
      canViewerNope: canActorPlayNope(state, viewerActorId),
      canViewerPass: canActorPassNope(state, viewerActorId),
    };
  }
  projected.playableCardIds = getPlayableCardIds(state, viewerActorId);
  return projected;
}

export function verifyKittensConservation(state: KittensMatchState): KittensConservationResult {
  const seen = new Set<string>();
  let total = 0;
  const track = (c: KittensCard, loc: string): string | null => {
    total += 1;
    if (!c.id) return `empty card ID in ${loc}`;
    if (seen.has(c.id)) return `duplicate card ID ${c.id} in ${loc}`;
    seen.add(c.id);
    return null;
  };
  for (const c of state.drawPile) {
    const err = track(c, 'drawPile');
    if (err) return { valid: false, total, expected: state.totalDeckSize, uniqueCount: seen.size, reason: err };
  }
  for (const c of state.discardPile) {
    const err = track(c, 'discardPile');
    if (err) return { valid: false, total, expected: state.totalDeckSize, uniqueCount: seen.size, reason: err };
  }
  for (const p of state.players) {
    for (const c of p.hand) {
      const err = track(c, `player:${p.id}`);
      if (err) return { valid: false, total, expected: state.totalDeckSize, uniqueCount: seen.size, reason: err };
    }
  }
  if (state.pendingBombCard) {
    const err = track(state.pendingBombCard, 'pendingBombCard');
    if (err) return { valid: false, total, expected: state.totalDeckSize, uniqueCount: seen.size, reason: err };
  }
  if (state.pendingBuryCard) {
    const err = track(state.pendingBuryCard, 'pendingBuryCard');
    if (err) return { valid: false, total, expected: state.totalDeckSize, uniqueCount: seen.size, reason: err };
  }
  const valid = total === state.totalDeckSize && seen.size === state.totalDeckSize;
  return {
    valid,
    total,
    expected: state.totalDeckSize,
    uniqueCount: seen.size,
    ...(valid ? {} : { reason: `total=${total} expected=${state.totalDeckSize} unique=${seen.size}` }),
  };
}
