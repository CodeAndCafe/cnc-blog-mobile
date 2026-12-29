import {
  isHazardCard,
  isSinglePlayableAction,
  isValidCardCode,
  KITTENS_EMOTES,
  requiresTarget,
  shuffleKittensCards,
  validateFiveCombo,
  validatePairCombo,
  validateTripleCombo,
} from './kittensDecks';
import {
  allEligiblePassedNope,
  appendKittensLog,
  canActorPassNope,
  canActorPlayNope,
  cardNameVi,
  clearPeek,
  consumeOneTurn,
  emitKittensCallout,
  findCardCodeInHand,
  findCardInHand,
  handleDrawnCard,
  handleExplodingKitten,
  nextAliveIndex,
  playerHasCode,
  playerIndexById,
  rngInt,
  transferCardToPlayer,
} from './kittensEngineCore';
import type {
  KittensActionPayload,
  KittensCard,
  KittensComboKind,
  KittensMatchState,
  KittensPendingAction,
} from './kittensTypes';

function comboLabelVi(kind: KittensComboKind | undefined): string {
  return kind === 'pair' ? 'Combo Đôi (x2)' : kind === 'triple' ? 'Combo Ba (x3)' : kind === 'five' ? 'Combo Ngũ Sắc (x5)' : 'Combo';
}

function comboCalloutLabel(kind: KittensComboKind | undefined): string {
  return kind === 'pair' ? 'COMBO x2!' : kind === 'triple' ? 'COMBO x3!' : kind === 'five' ? 'COMBO x5!' : 'COMBO!';
}

function isValidOpponentTarget(
  state: KittensMatchState,
  actorId: string,
  targetId: string,
  requireCards: boolean,
): boolean {
  if (!targetId || targetId === actorId) return false;
  const idx = playerIndexById(state, targetId);
  if (idx < 0 || !state.players[idx].alive) return false;
  return !requireCards || state.players[idx].hand.length > 0;
}

function pickRandomValidTarget(state: KittensMatchState, actorId: string, requireCards: boolean): string {
  const cands = state.players.filter(
    (p) => p.alive && p.id !== actorId && (!requireCards || p.hand.length > 0),
  );
  return cands.length === 0 ? '' : cands[rngInt(state, cands.length)].id;
}

function resolveBlindOrExactCard(
  state: KittensMatchState,
  playerIdx: number,
  cardId: string | undefined,
): number {
  const player = state.players[playerIdx];
  if (player.hand.length === 0) return -1;
  if (player.isBlind) {
    if (cardId && cardId.startsWith('blind_')) {
      const idx = Number.parseInt(cardId.slice('blind_'.length), 10);
      return Number.isFinite(idx) && idx >= 0 && idx < player.hand.length ? idx : -1;
    }
    if (!cardId) return rngInt(state, player.hand.length);
  }
  return cardId ? findCardInHand(player, cardId) : -1;
}

function enterNopeWindow(state: KittensMatchState, pa: KittensPendingAction): void {
  state.pendingAction = pa;
  state.phase = 'nope_window';
  const actorIdx = playerIndexById(state, pa.actorId);
  const actorName = actorIdx >= 0 ? state.players[actorIdx].displayName : '';
  if (pa.kind === 'card' && pa.cardCode) {
    const tIdx = pa.targetPlayerId ? playerIndexById(state, pa.targetPlayerId) : -1;
    const targetNote = tIdx >= 0 ? ` lên ${state.players[tIdx].displayName}` : '';
    appendKittensLog(state, pa.actorId, actorName, 'play_card', pa.cardCode, pa.targetPlayerId, `${actorName} đánh lá ${cardNameVi(pa.cardCode)}${targetNote}.`);
  } else {
    appendKittensLog(state, pa.actorId, actorName, 'play_combo', undefined, pa.targetPlayerId, `${actorName} kích hoạt ${comboLabelVi(pa.comboKind)}.`);
  }
}

export function applyPlayCardAction(
  state: KittensMatchState,
  actorId: string,
  payload: KittensActionPayload,
  nowMs: number,
): string | null {
  if (state.phase !== 'waiting_turn') return 'invalid_phase';
  const actorIdx = playerIndexById(state, actorId);
  if (actorIdx < 0 || !state.players[actorIdx].alive) return 'player_eliminated';
  if (actorIdx !== state.currentPlayerIndex) return 'not_your_turn';

  const p = state.players[actorIdx];
  const cardIdx = resolveBlindOrExactCard(state, actorIdx, payload.cardId);
  if (cardIdx < 0) return 'card_not_in_hand';

  if (p.isBlind) {
    const [played] = p.hand.splice(cardIdx, 1);
    if (played.code === 'exploding_kitten') {
      appendKittensLog(state, p.id, p.displayName, 'blind_bomb', 'exploding_kitten', undefined, `${p.displayName} đánh mù trúng đúng Mèo Nổ đang giữ trong tay!`);
      handleExplodingKitten(state, actorIdx, played, false, false);
      return null;
    }
    if (!isSinglePlayableAction(played.code)) {
      state.discardPile.push(played);
      appendKittensLog(state, p.id, p.displayName, 'blind_wasted', played.code, undefined, `${p.displayName} đánh mù lá ${cardNameVi(played.code)} nên bị bỏ bài.`);
      return null;
    }
    let targetId = (payload.targetPlayerId ?? '').trim();
    if (requiresTarget(played.code)) {
      const needCards = played.code === 'favor';
      if (!isValidOpponentTarget(state, actorId, targetId, needCards)) {
        targetId = pickRandomValidTarget(state, actorId, needCards);
      }
      if (!targetId) {
        state.discardPile.push(played);
        appendKittensLog(state, p.id, p.displayName, 'blind_wasted', played.code, undefined, `${p.displayName} đánh mù lá ${cardNameVi(played.code)} nhưng không có mục tiêu.`);
        return null;
      }
    }
    if (played.code === 'swap_top_bottom' && state.drawPile.length < 2) {
      state.discardPile.push(played);
      appendKittensLog(state, p.id, p.displayName, 'blind_wasted', played.code, undefined, `${p.displayName} đánh mù lá ${cardNameVi(played.code)} nhưng chồng bài thiếu lá.`);
      return null;
    }
    state.discardPile.push(played);
    enterNopeWindow(state, {
      kind: 'card', actorId, lastActorId: actorId, cardCode: played.code, cardIds: [played.id],
      targetPlayerId: targetId || undefined, nopeCount: 0, isCancelled: false, nopeChain: [],
      passedActorIds: [], deadlineMs: nowMs + state.nopeWindowMs,
    });
    return null;
  }

  const card = p.hand[cardIdx];
  if (!isSinglePlayableAction(card.code)) return 'card_not_playable';
  const targetId = (payload.targetPlayerId ?? '').trim();
  if (requiresTarget(card.code) && !isValidOpponentTarget(state, actorId, targetId, card.code === 'favor')) {
    return 'invalid_target';
  }
  if (card.code === 'swap_top_bottom' && state.drawPile.length < 2) return 'card_not_playable';

  const [played] = p.hand.splice(cardIdx, 1);
  state.discardPile.push(played);
  enterNopeWindow(state, {
    kind: 'card', actorId, lastActorId: actorId, cardCode: played.code, cardIds: [played.id],
    targetPlayerId: targetId || undefined, nopeCount: 0, isCancelled: false, nopeChain: [],
    passedActorIds: [], deadlineMs: nowMs + state.nopeWindowMs,
  });
  return null;
}

export function applyPlayComboAction(
  state: KittensMatchState,
  actorId: string,
  payload: KittensActionPayload,
  nowMs: number,
): string | null {
  if (state.phase !== 'waiting_turn') return 'invalid_phase';
  const actorIdx = playerIndexById(state, actorId);
  if (actorIdx < 0 || !state.players[actorIdx].alive) return 'player_eliminated';
  if (actorIdx !== state.currentPlayerIndex) return 'not_your_turn';

  const p = state.players[actorIdx];
  if (p.isBlind) return 'invalid_combo';

  const selected: KittensCard[] = [];
  const seen = new Set<string>();
  for (const rawId of payload.cardIds ?? []) {
    const cid = rawId.trim();
    if (!cid || seen.has(cid)) return 'invalid_combo';
    const hIdx = findCardInHand(p, cid);
    if (hIdx < 0) return 'card_not_in_hand';
    const c = p.hand[hIdx];
    if (c.code === 'streaking_kitten' && playerHasCode(p, 'exploding_kitten')) return 'invalid_combo';
    seen.add(cid);
    selected.push(c);
  }

  const targetId = (payload.targetPlayerId ?? '').trim();
  const reqCode = payload.requestedCode;
  const discardId = (payload.discardCardId ?? '').trim();
  let paKind: KittensPendingAction['kind'];

  if (payload.comboKind === 'pair') {
    if (!validatePairCombo(selected)) return 'invalid_combo';
    if (!isValidOpponentTarget(state, actorId, targetId, true)) return 'invalid_target';
    paKind = 'combo_pair';
  } else if (payload.comboKind === 'triple') {
    if (!validateTripleCombo(selected)) return 'invalid_combo';
    if (!isValidOpponentTarget(state, actorId, targetId, true)) return 'invalid_target';
    if (!reqCode || !isValidCardCode(reqCode)) return 'invalid_combo';
    paKind = 'combo_triple';
  } else if (payload.comboKind === 'five') {
    if (!validateFiveCombo(selected) || !discardId) return 'invalid_combo';
    const found = state.discardPile.find((dc) => dc.id === discardId);
    if (!found || isHazardCard(found.code)) return 'invalid_combo';
    paKind = 'combo_five';
  } else {
    return 'invalid_combo';
  }

  for (const c of selected) {
    const hIdx = findCardInHand(p, c.id);
    if (hIdx >= 0) state.discardPile.push(p.hand.splice(hIdx, 1)[0]);
  }

  enterNopeWindow(state, {
    kind: paKind, actorId, lastActorId: actorId, cardIds: selected.map((c) => c.id),
    comboKind: payload.comboKind, targetPlayerId: targetId || undefined, requestedCode: reqCode,
    discardCardId: discardId || undefined, nopeCount: 0, isCancelled: false, nopeChain: [],
    passedActorIds: [], deadlineMs: nowMs + state.nopeWindowMs,
  });
  return null;
}

export function applyPlayNopeAction(
  state: KittensMatchState,
  actorId: string,
  payload: KittensActionPayload,
  nowMs: number,
): string | null {
  if (state.phase !== 'nope_window' || !state.pendingAction) return 'invalid_phase';
  if (!canActorPlayNope(state, actorId)) return 'cannot_nope';

  const actorIdx = playerIndexById(state, actorId);
  const p = state.players[actorIdx];
  let nopeIdx = -1;
  if (payload.cardId) {
    const cand = findCardInHand(p, payload.cardId);
    if (cand >= 0 && p.hand[cand].code === 'nope') nopeIdx = cand;
  }
  if (nopeIdx < 0) nopeIdx = findCardCodeInHand(p, 'nope');
  if (nopeIdx < 0) return 'cannot_nope';

  const [nopeCard] = p.hand.splice(nopeIdx, 1);
  state.discardPile.push(nopeCard);
  p.nopesPlayed += 1;
  state.nopesPlayed += 1;

  const pa = state.pendingAction;
  pa.nopeCount += 1;
  pa.isCancelled = pa.nopeCount % 2 === 1;
  pa.lastActorId = actorId;
  pa.passedActorIds = [];
  pa.deadlineMs = nowMs + state.nopeWindowMs;
  const isYup = pa.nopeCount % 2 === 0;
  pa.nopeChain.push({ actorId, actorName: p.displayName, cardId: nopeCard.id, isYup });

  if (isYup) {
    emitKittensCallout(state, 'yup', 'YUP!', 'emerald', actorId);
    appendKittensLog(state, actorId, p.displayName, 'yup', 'nope', undefined, `${p.displayName} phản đòn YUP! (NOPE x${pa.nopeCount}) - phục hồi hành động!`);
  } else {
    emitKittensCallout(state, 'nope', 'NOPE!', 'rose', actorId);
    appendKittensLog(state, actorId, p.displayName, 'nope', 'nope', undefined, `${p.displayName} vỗ lá NOPE! (x${pa.nopeCount}) - chặn đứng hành động!`);
  }
  return null;
}

export function resolvePendingAction(state: KittensMatchState): void {
  const pa = state.pendingAction;
  if (!pa) return;
  state.pendingAction = null;
  state.phase = 'waiting_turn';

  const actorIdx = playerIndexById(state, pa.actorId);
  const actorName = actorIdx >= 0 ? state.players[actorIdx].displayName : '';
  if (pa.nopeCount % 2 === 1) {
    const label = pa.kind === 'card' && pa.cardCode ? cardNameVi(pa.cardCode) : comboLabelVi(pa.comboKind);
    appendKittensLog(state, pa.actorId, actorName, 'nope_cancelled', pa.cardCode, undefined, `Hành động ${label} của ${actorName} bị vô hiệu hóa bởi NOPE!`);
    return;
  }
  if (actorIdx < 0 || !state.players[actorIdx].alive) return;
  if (pa.kind === 'card') executeSingleCard(state, actorIdx, pa);
  else executeCombo(state, actorIdx, pa);
}

export function applyPassNopeAction(state: KittensMatchState, actorId: string): string | null {
  if (state.phase !== 'nope_window' || !state.pendingAction) return 'invalid_phase';
  const idx = playerIndexById(state, actorId);
  if (idx < 0 || !state.players[idx].alive) return 'player_eliminated';
  if (!canActorPassNope(state, actorId)) return null;
  state.pendingAction.passedActorIds.push(actorId);
  if (allEligiblePassedNope(state)) resolvePendingAction(state);
  return null;
}

export function applyResolveNopeAction(
  state: KittensMatchState,
  actorId: string,
  nowMs: number,
  forceResolve = false,
): string | null {
  if (state.phase !== 'nope_window' || !state.pendingAction) return 'invalid_phase';
  if (actorId && playerIndexById(state, actorId) < 0) return 'not_your_turn';
  if (!forceResolve && nowMs < state.pendingAction.deadlineMs && !allEligiblePassedNope(state)) {
    return 'nope_window_active';
  }
  resolvePendingAction(state);
  return null;
}

function executeSingleCard(state: KittensMatchState, actorIdx: number, pa: KittensPendingAction): void {
  const p = state.players[actorIdx];
  switch (pa.cardCode) {
    case 'attack': {
      const nextTurns = state.underAttack ? state.turnsRemaining + 2 : 2;
      state.underAttack = true;
      state.turnsRemaining = nextTurns;
      state.currentPlayerIndex = nextAliveIndex(state, actorIdx, state.direction);
      state.turnNumber += 1;
      const victim = state.players[state.currentPlayerIndex];
      emitKittensCallout(state, 'attack', `ATTACK x${nextTurns}!`, 'orange', p.id);
      appendKittensLog(state, p.id, p.displayName, 'attack', 'attack', victim.id, `${p.displayName} tung Tấn Công! ${victim.displayName} phải đi ${nextTurns} lượt.`);
      break;
    }
    case 'targeted_attack': {
      let tIdx = pa.targetPlayerId ? playerIndexById(state, pa.targetPlayerId) : -1;
      if (tIdx < 0 || !state.players[tIdx].alive) tIdx = nextAliveIndex(state, actorIdx, state.direction);
      const nextTurns = state.underAttack ? state.turnsRemaining + 2 : 2;
      state.underAttack = true;
      state.turnsRemaining = nextTurns;
      state.currentPlayerIndex = tIdx;
      state.turnNumber += 1;
      const victim = state.players[tIdx];
      emitKittensCallout(state, 'targeted_attack', `ATTACK x${nextTurns}!`, 'orange', p.id);
      appendKittensLog(state, p.id, p.displayName, 'targeted_attack', 'targeted_attack', victim.id, `${p.displayName} chỉ định Tấn Công ${victim.displayName} (${nextTurns} lượt)!`);
      break;
    }
    case 'skip':
      appendKittensLog(state, p.id, p.displayName, 'skip', 'skip', undefined, `${p.displayName} dùng Bỏ Lượt, thoát 1 lượt rút bài.`);
      consumeOneTurn(state);
      break;
    case 'super_skip':
      state.turnsRemaining = 1;
      state.underAttack = false;
      emitKittensCallout(state, 'super_skip', 'SUPER SKIP!', 'sky', p.id);
      appendKittensLog(state, p.id, p.displayName, 'super_skip', 'super_skip', undefined, `${p.displayName} tung Siêu Bỏ Lượt, xóa sạch toàn bộ lượt chồng chất!`);
      consumeOneTurn(state);
      break;
    case 'reverse':
      state.direction = state.direction === 1 ? -1 : 1;
      emitKittensCallout(state, 'reverse', 'REVERSE!', 'cyan', p.id);
      appendKittensLog(state, p.id, p.displayName, 'reverse', 'reverse', undefined, `${p.displayName} đảo chiều bàn chơi và kết thúc 1 lượt.`);
      consumeOneTurn(state);
      break;
    case 'favor': {
      const tIdx = pa.targetPlayerId ? playerIndexById(state, pa.targetPlayerId) : -1;
      if (tIdx < 0 || !state.players[tIdx].alive || state.players[tIdx].hand.length === 0) return;
      state.pendingFavor = { requesterId: p.id, targetId: state.players[tIdx].id };
      state.phase = 'awaiting_favor_give';
      appendKittensLog(state, p.id, p.displayName, 'favor', 'favor', state.players[tIdx].id, `${p.displayName} yêu cầu ${state.players[tIdx].displayName} cống nạp 1 lá bài.`);
      break;
    }
    case 'shuffle': {
      const res = shuffleKittensCards(state.drawPile, state.rngState);
      state.drawPile = res.cards;
      state.rngState = res.rngState;
      clearPeek(state);
      appendKittensLog(state, p.id, p.displayName, 'shuffle', 'shuffle', undefined, `${p.displayName} xào lại toàn bộ ${state.drawPile.length} lá trong chồng bài!`);
      break;
    }
    case 'see_future': {
      const k = Math.min(3, state.drawPile.length);
      state.peekOwnerId = p.id;
      state.privatePeekCards = state.drawPile.slice(0, k).map((c) => ({ ...c }));
      appendKittensLog(state, p.id, p.displayName, 'see_future', 'see_future', undefined, `${p.displayName} bí mật soi trước ${k} lá trên cùng.`);
      break;
    }
    case 'alter_future': {
      const k = Math.min(3, state.drawPile.length);
      if (k === 0) return;
      state.peekOwnerId = p.id;
      state.privatePeekCards = state.drawPile.slice(0, k).map((c) => ({ ...c }));
      state.phase = 'awaiting_alter_future';
      appendKittensLog(state, p.id, p.displayName, 'alter_future', 'alter_future', undefined, `${p.displayName} đang bí mật sắp xếp lại ${k} lá trên cùng.`);
      break;
    }
    case 'draw_bottom': {
      if (state.drawPile.length === 0) {
        consumeOneTurn(state);
        return;
      }
      const drawn = state.drawPile.pop()!;
      appendKittensLog(state, p.id, p.displayName, 'draw_bottom', 'draw_bottom', undefined, `${p.displayName} rút lá dưới đáy chồng bài.`);
      handleDrawnCard(state, actorIdx, drawn);
      break;
    }
    case 'swap_top_bottom': {
      if (state.drawPile.length >= 2) {
        const last = state.drawPile.length - 1;
        const tmp = state.drawPile[0];
        state.drawPile[0] = state.drawPile[last];
        state.drawPile[last] = tmp;
        clearPeek(state);
        appendKittensLog(state, p.id, p.displayName, 'swap_top_bottom', 'swap_top_bottom', undefined, `${p.displayName} tráo đổi lá đỉnh và đáy chồng bài.`);
      }
      break;
    }
    case 'bury': {
      if (state.drawPile.length === 0) {
        consumeOneTurn(state);
        return;
      }
      const topCard = state.drawPile.shift()!;
      clearPeek(state);
      if (isHazardCard(topCard.code)) {
        handleDrawnCard(state, actorIdx, topCard);
        return;
      }
      state.pendingBuryCard = { ...topCard };
      state.peekOwnerId = p.id;
      state.privatePeekCards = [{ ...topCard }];
      state.phase = 'awaiting_bury_place';
      appendKittensLog(state, p.id, p.displayName, 'bury', 'bury', undefined, `${p.displayName} bí mật xem lá đầu và chuẩn bị chôn lại.`);
      break;
    }
    case 'catomic_bomb': {
      const bombs = state.drawPile.filter((c) => c.code === 'exploding_kitten');
      const rest = state.drawPile.filter((c) => c.code !== 'exploding_kitten');
      const res = shuffleKittensCards(rest, state.rngState);
      state.rngState = res.rngState;
      state.drawPile = [...bombs, ...res.cards];
      clearPeek(state);
      emitKittensCallout(state, 'catomic_bomb', 'CATOMIC BOMB!', 'rose', p.id);
      appendKittensLog(state, p.id, p.displayName, 'catomic_bomb', 'catomic_bomb', undefined, `${p.displayName} kích hoạt Bom Nguyên Tử Mèo! Đưa ${bombs.length} Mèo Nổ lên đỉnh!`);
      consumeOneTurn(state);
      break;
    }
    case 'curse_cat_butt': {
      const tIdx = pa.targetPlayerId ? playerIndexById(state, pa.targetPlayerId) : -1;
      if (tIdx < 0 || !state.players[tIdx].alive) return;
      state.players[tIdx].isBlind = true;
      emitKittensCallout(state, 'blind_curse', 'BLIND CURSE!', 'purple', p.id);
      appendKittensLog(state, p.id, p.displayName, 'curse_cat_butt', 'curse_cat_butt', state.players[tIdx].id, `${p.displayName} tung Lời Nguyền Mù Bài lên ${state.players[tIdx].displayName}!`);
      break;
    }
    default:
      break;
  }
}

function executeCombo(state: KittensMatchState, actorIdx: number, pa: KittensPendingAction): void {
  const p = state.players[actorIdx];
  p.combosPlayed += 1;
  emitKittensCallout(state, 'combo', comboCalloutLabel(pa.comboKind), 'gold', p.id);

  if (pa.comboKind === 'pair') {
    const tIdx = pa.targetPlayerId ? playerIndexById(state, pa.targetPlayerId) : -1;
    if (tIdx < 0 || !state.players[tIdx].alive || state.players[tIdx].hand.length === 0) return;
    const [stolen] = state.players[tIdx].hand.splice(rngInt(state, state.players[tIdx].hand.length), 1);
    appendKittensLog(state, p.id, p.displayName, 'combo_pair', undefined, state.players[tIdx].id, `${p.displayName} dùng Combo Đôi trộm 1 lá từ ${state.players[tIdx].displayName}!`);
    transferCardToPlayer(state, tIdx, actorIdx, stolen);
  } else if (pa.comboKind === 'triple') {
    const tIdx = pa.targetPlayerId ? playerIndexById(state, pa.targetPlayerId) : -1;
    if (tIdx < 0 || !state.players[tIdx].alive || !pa.requestedCode) return;
    const foundIdx = findCardCodeInHand(state.players[tIdx], pa.requestedCode);
    if (foundIdx < 0) {
      appendKittensLog(state, p.id, p.displayName, 'combo_triple_miss', pa.requestedCode, state.players[tIdx].id, `${p.displayName} đòi ${cardNameVi(pa.requestedCode)} nhưng ${state.players[tIdx].displayName} không có!`);
      return;
    }
    const [stolen] = state.players[tIdx].hand.splice(foundIdx, 1);
    appendKittensLog(state, p.id, p.displayName, 'combo_triple_hit', pa.requestedCode, state.players[tIdx].id, `${p.displayName} cướp thành công ${cardNameVi(pa.requestedCode)} từ ${state.players[tIdx].displayName}!`);
    transferCardToPlayer(state, tIdx, actorIdx, stolen);
  } else if (pa.comboKind === 'five') {
    const pickIdx = state.discardPile.findIndex((dc) => dc.id === pa.discardCardId && !isHazardCard(dc.code));
    if (pickIdx < 0) return;
    const [picked] = state.discardPile.splice(pickIdx, 1);
    p.hand.push(picked);
    appendKittensLog(state, p.id, p.displayName, 'combo_five', picked.code, undefined, `${p.displayName} dùng Combo Ngũ Sắc lấy ${cardNameVi(picked.code)} từ chồng bỏ!`);
  }
}

function resolveInsertIndex(state: KittensMatchState, insertIndex: number | undefined): number | null {
  const maxIdx = state.drawPile.length;
  if (insertIndex === undefined || insertIndex === -1) return rngInt(state, maxIdx + 1);
  return Number.isInteger(insertIndex) && insertIndex >= 0 && insertIndex <= maxIdx ? insertIndex : null;
}

export function applyDrawCardAction(state: KittensMatchState, actorId: string): string | null {
  if (state.phase !== 'waiting_turn') return 'invalid_phase';
  const actorIdx = playerIndexById(state, actorId);
  if (actorIdx < 0 || !state.players[actorIdx].alive) return 'player_eliminated';
  if (actorIdx !== state.currentPlayerIndex) return 'not_your_turn';
  if (state.drawPile.length === 0) {
    consumeOneTurn(state);
    return null;
  }
  handleDrawnCard(state, actorIdx, state.drawPile.shift()!);
  return null;
}

export function applyGiveFavorCardAction(
  state: KittensMatchState,
  actorId: string,
  payload: KittensActionPayload,
): string | null {
  if (state.phase !== 'awaiting_favor_give' || !state.pendingFavor) return 'invalid_phase';
  if (actorId !== state.pendingFavor.targetId) return 'not_your_turn';
  const tIdx = playerIndexById(state, actorId);
  const reqIdx = playerIndexById(state, state.pendingFavor.requesterId);
  if (tIdx < 0 || reqIdx < 0) return 'invalid_target';
  const cardIdx = resolveBlindOrExactCard(state, tIdx, payload.cardId);
  if (cardIdx < 0) return 'card_not_in_hand';

  const [given] = state.players[tIdx].hand.splice(cardIdx, 1);
  state.pendingFavor = null;
  state.phase = 'waiting_turn';
  appendKittensLog(state, actorId, state.players[tIdx].displayName, 'favor_give', undefined, state.players[reqIdx].id, `${state.players[tIdx].displayName} đã đưa 1 lá bài cho ${state.players[reqIdx].displayName}.`);
  transferCardToPlayer(state, tIdx, reqIdx, given);
  return null;
}

export function applyPlaceBombAction(
  state: KittensMatchState,
  actorId: string,
  insertIndex: number | undefined,
): string | null {
  if (state.phase !== 'awaiting_defuse_place' || !state.pendingBombCard) return 'invalid_phase';
  if (actorId !== state.pendingBombActorId) return 'not_your_turn';
  const idx = resolveInsertIndex(state, insertIndex);
  if (idx === null) return 'invalid_index';

  const bomb = state.pendingBombCard;
  const endsTurn = state.pendingBombEndsTurn;
  state.pendingBombCard = null;
  state.pendingBombActorId = '';
  state.pendingBombEndsTurn = false;
  state.drawPile.splice(idx, 0, bomb);
  clearPeek(state);
  state.phase = 'waiting_turn';

  const actorIdx = playerIndexById(state, actorId);
  const actorName = actorIdx >= 0 ? state.players[actorIdx].displayName : '';
  appendKittensLog(state, actorId, actorName, 'place_bomb', undefined, undefined, `${actorName} đã bí mật giấu Mèo Nổ trở lại chồng bài.`);
  if (endsTurn) consumeOneTurn(state);
  return null;
}

export function applyPlaceImplodingAction(
  state: KittensMatchState,
  actorId: string,
  insertIndex: number | undefined,
): string | null {
  if (state.phase !== 'awaiting_imploding_place' || !state.pendingBombCard) return 'invalid_phase';
  if (actorId !== state.pendingBombActorId) return 'not_your_turn';
  const idx = resolveInsertIndex(state, insertIndex);
  if (idx === null) return 'invalid_index';

  const bomb: KittensCard = { ...state.pendingBombCard, faceUp: true };
  const endsTurn = state.pendingBombEndsTurn;
  state.pendingBombCard = null;
  state.pendingBombActorId = '';
  state.pendingBombEndsTurn = false;
  state.drawPile.splice(idx, 0, bomb);
  clearPeek(state);
  state.phase = 'waiting_turn';

  const actorIdx = playerIndexById(state, actorId);
  const actorName = actorIdx >= 0 ? state.players[actorIdx].displayName : '';
  appendKittensLog(state, actorId, actorName, 'place_imploding', 'imploding_kitten', undefined, `${actorName} đã đặt Mèo Tự Hủy đang ngửa trở lại chồng bài.`);
  if (endsTurn) consumeOneTurn(state);
  return null;
}

export function applyCommitAlterFutureAction(
  state: KittensMatchState,
  actorId: string,
  orderedCardIds: string[] | undefined,
): string | null {
  if (state.phase !== 'awaiting_alter_future') return 'invalid_phase';
  const actorIdx = playerIndexById(state, actorId);
  if (actorIdx < 0 || actorIdx !== state.currentPlayerIndex) return 'not_your_turn';
  const k = Math.min(3, state.drawPile.length);
  if (!orderedCardIds || orderedCardIds.length !== k) return 'invalid_order';

  const byId = new Map<string, KittensCard>(state.drawPile.slice(0, k).map((c) => [c.id, c]));
  const used = new Set<string>();
  const reordered: KittensCard[] = [];
  for (const id of orderedCardIds) {
    const c = byId.get(id);
    if (!c || used.has(id)) return 'invalid_order';
    used.add(id);
    reordered.push(c);
  }
  for (let i = 0; i < k; i += 1) state.drawPile[i] = reordered[i];
  clearPeek(state);
  state.phase = 'waiting_turn';
  appendKittensLog(state, actorId, state.players[actorIdx].displayName, 'alter_future_commit', 'alter_future', undefined, `${state.players[actorIdx].displayName} đã sắp xếp lại ${k} lá trên cùng.`);
  return null;
}

export function applyPlaceBuryAction(
  state: KittensMatchState,
  actorId: string,
  insertIndex: number | undefined,
): string | null {
  if (state.phase !== 'awaiting_bury_place' || !state.pendingBuryCard) return 'invalid_phase';
  const actorIdx = playerIndexById(state, actorId);
  if (actorIdx < 0 || actorIdx !== state.currentPlayerIndex) return 'not_your_turn';
  const idx = resolveInsertIndex(state, insertIndex);
  if (idx === null) return 'invalid_index';

  const card = state.pendingBuryCard;
  state.pendingBuryCard = null;
  state.drawPile.splice(idx, 0, card);
  clearPeek(state);
  state.phase = 'waiting_turn';
  appendKittensLog(state, actorId, state.players[actorIdx].displayName, 'place_bury', 'bury', undefined, `${state.players[actorIdx].displayName} đã bí mật chôn lá bài trở lại chồng bài.`);
  consumeOneTurn(state);
  return null;
}

export function applyDismissPeekAction(state: KittensMatchState, actorId: string): string | null {
  if (state.peekOwnerId === actorId && state.phase === 'waiting_turn') clearPeek(state);
  return null;
}

export function applySendEmoteAction(
  state: KittensMatchState,
  actorId: string,
  payload: KittensActionPayload,
  nowMs: number,
): string | null {
  if (!payload.emoteId || !(payload.emoteId in KITTENS_EMOTES)) return 'invalid_action';
  const idx = playerIndexById(state, actorId);
  if (idx < 0) return 'not_your_turn';
  state.emoteSeq += 1;
  state.lastEmote = {
    seq: state.emoteSeq, actorId, playerId: actorId,
    displayName: state.players[idx].displayName, emoteId: payload.emoteId,
    sentAtMs: nowMs, timestampMs: nowMs,
  };
  return null;
}
