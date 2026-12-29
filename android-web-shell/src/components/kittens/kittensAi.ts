import {
  findFiveCandidate,
  findPairCandidate,
  findTripleCandidate,
  isHazardCard,
  nextKittensRng,
} from './kittensDecks';
import { applyKittensAction } from './kittensEngine';
import {
  allEligiblePassedNope,
  canActorPassNope,
  canActorPlayNope,
  countHazardsInDrawPile,
  findCardCodeInHand,
  nextAliveIndex,
  playerHasCode,
  playerIndexById,
} from './kittensEngineCore';
import type {
  KittensActionPayload,
  KittensCardCode,
  KittensMatchState,
  KittensPendingAction,
} from './kittensTypes';

export interface KittensAiStepResult {
  acted: boolean;
  state: KittensMatchState;
  actorId?: string;
  payload?: KittensActionPayload;
}

function aiCardKeepValue(code: KittensCardCode): number {
  switch (code) {
    case 'tacocat':
    case 'catermelon':
    case 'hairy_potato':
    case 'beard_cat':
    case 'rainbow_ralph':
      return 10;
    case 'feral_cat':
      return 20;
    case 'swap_top_bottom':
    case 'shuffle':
      return 30;
    case 'see_future':
    case 'favor':
    case 'curse_cat_butt':
      return 40;
    case 'alter_future':
    case 'bury':
    case 'draw_bottom':
      return 50;
    case 'skip':
    case 'reverse':
      return 60;
    case 'attack':
    case 'targeted_attack':
    case 'super_skip':
    case 'catomic_bomb':
      return 75;
    case 'nope':
      return 85;
    case 'streaking_kitten':
      return 95;
    case 'defuse':
      return 100;
    default:
      return 50;
  }
}

function peekRngPct(state: KittensMatchState, salt: number): number {
  const step = nextKittensRng((state.rngState + salt) >>> 0);
  return Math.floor(step.value * 100);
}

function pickStrongestOpponent(
  state: KittensMatchState,
  actorId: string,
  requireCards: boolean,
): string {
  let bestId = '';
  let bestCards = -1;
  for (const op of state.players) {
    if (!op.alive || op.id === actorId) continue;
    if (requireCards && op.hand.length === 0) continue;
    if (op.hand.length > bestCards) {
      bestCards = op.hand.length;
      bestId = op.id;
    }
  }
  return bestId;
}

function aiShouldNope(state: KittensMatchState, idx: number, pa: KittensPendingAction): boolean {
  const p = state.players[idx];
  const diff = p.aiDifficulty ?? 'medium';
  const currentlyCancelled = pa.nopeCount % 2 === 1;
  if (currentlyCancelled) {
    if (pa.actorId !== p.id || diff === 'easy') return false;
    if (
      pa.cardCode === 'attack' ||
      pa.cardCode === 'targeted_attack' ||
      pa.cardCode === 'super_skip' ||
      pa.cardCode === 'catomic_bomb'
    ) {
      return diff === 'hard' || peekRngPct(state, idx + 11) < 55;
    }
    return false;
  }

  let threatScore = 0;
  const isTargeted = pa.targetPlayerId === p.id;
  const actorIdx = playerIndexById(state, pa.actorId);
  const isNextVictim = actorIdx >= 0 && nextAliveIndex(state, actorIdx, state.direction) === idx;

  if (pa.cardCode === 'targeted_attack' && isTargeted) threatScore = 85;
  else if (pa.cardCode === 'attack' && isNextVictim) threatScore = 75;
  else if (pa.cardCode === 'catomic_bomb' && isNextVictim) threatScore = 95;
  else if (pa.cardCode === 'curse_cat_butt' && isTargeted) threatScore = 70;
  else if (pa.cardCode === 'favor' && isTargeted) threatScore = 60;
  else if (pa.comboKind === 'triple' && isTargeted && pa.requestedCode === 'defuse') threatScore = 90;
  else if (pa.comboKind === 'pair' && isTargeted && p.hand.length <= 3) threatScore = 70;
  else if (pa.comboKind === 'five') threatScore = 55;

  if (threatScore === 0) return false;
  const roll = peekRngPct(state, idx + 37 + pa.nopeCount * 7);
  if (diff === 'easy') return threatScore >= 85 && roll < 35;
  if (diff === 'medium') return roll < threatScore - 15;
  return roll < threatScore;
}

function chooseAiTurnPayload(state: KittensMatchState, idx: number): KittensActionPayload {
  const p = state.players[idx];
  const diff = p.aiDifficulty ?? 'medium';

  if (p.isBlind) return { action: 'draw_card' };

  const bombChance =
    state.drawPile.length > 0 ? countHazardsInDrawPile(state) / state.drawPile.length : 0;
  let knownTopHazard =
    state.drawPile.length > 0 &&
    state.drawPile[0].code === 'imploding_kitten' &&
    Boolean(state.drawPile[0].faceUp);
  if (state.peekOwnerId === p.id && state.privatePeekCards.length > 0 && isHazardCard(state.privatePeekCards[0].code)) {
    knownTopHazard = true;
  }
  const knownTopSafe =
    state.peekOwnerId === p.id &&
    state.privatePeekCards.length > 0 &&
    !isHazardCard(state.privatePeekCards[0].code);

  // 1. Intel first when risk >= 20% or stacked turns
  if (!knownTopHazard && !knownTopSafe && (bombChance >= 0.2 || state.turnsRemaining > 1)) {
    const altIdx = findCardCodeInHand(p, 'alter_future');
    if (altIdx >= 0 && state.drawPile.length >= 2 && diff !== 'easy') {
      return { action: 'play_card', cardId: p.hand[altIdx].id };
    }
    const seeIdx = findCardCodeInHand(p, 'see_future');
    if (seeIdx >= 0 && state.drawPile.length >= 1) {
      return { action: 'play_card', cardId: p.hand[seeIdx].id };
    }
  }

  // 2. Opportunistic combos & harassment (medium/hard)
  if (diff !== 'easy') {
    const fiveIds = findFiveCandidate(p.hand);
    if (fiveIds) {
      const defDiscard = state.discardPile.find((dc) => dc.code === 'defuse');
      if (defDiscard) {
        return { action: 'play_combo', comboKind: 'five', cardIds: fiveIds, discardCardId: defDiscard.id };
      }
    }
    const tripleIds = findTripleCandidate(p.hand);
    if (tripleIds) {
      const target = pickStrongestOpponent(state, p.id, true);
      if (target) {
        return {
          action: 'play_combo',
          comboKind: 'triple',
          cardIds: tripleIds,
          targetPlayerId: target,
          requestedCode: 'defuse',
        };
      }
    }
    const pairIds = findPairCandidate(p.hand);
    if (pairIds) {
      const target = pickStrongestOpponent(state, p.id, true);
      if (target && peekRngPct(state, idx + 53) < 65) {
        return { action: 'play_combo', comboKind: 'pair', cardIds: pairIds, targetPlayerId: target };
      }
    }
    const curseIdx = findCardCodeInHand(p, 'curse_cat_butt');
    if (curseIdx >= 0 && peekRngPct(state, idx + 71) < 55) {
      const victim = state.players.find(
        (op) => op.alive && op.id !== p.id && !op.isBlind && op.hand.length >= 2,
      );
      if (victim) {
        return { action: 'play_card', cardId: p.hand[curseIdx].id, targetPlayerId: victim.id };
      }
    }
    const favorIdx = findCardCodeInHand(p, 'favor');
    if (favorIdx >= 0 && (!playerHasCode(p, 'defuse') || p.hand.length <= 4)) {
      const target = pickStrongestOpponent(state, p.id, true);
      if (target) {
        return { action: 'play_card', cardId: p.hand[favorIdx].id, targetPlayerId: target };
      }
    }
  }

  // 3. Avoid drawing when top is a known hazard or risk is elevated
  const avoidThreshold = diff === 'hard' ? 0.35 : diff === 'easy' ? 0.65 : 0.45;
  if (knownTopHazard || (!knownTopSafe && (bombChance >= avoidThreshold || state.turnsRemaining >= 2))) {
    if (state.turnsRemaining >= 2) {
      const ssIdx = findCardCodeInHand(p, 'super_skip');
      if (ssIdx >= 0) return { action: 'play_card', cardId: p.hand[ssIdx].id };
    }
    const taIdx = findCardCodeInHand(p, 'targeted_attack');
    if (taIdx >= 0) {
      const target = pickStrongestOpponent(state, p.id, false);
      if (target) return { action: 'play_card', cardId: p.hand[taIdx].id, targetPlayerId: target };
    }
    const directEscapes: KittensCardCode[] = [
      'attack',
      'super_skip',
      'skip',
      'reverse',
      'draw_bottom',
      'catomic_bomb',
    ];
    for (const code of directEscapes) {
      const cIdx = findCardCodeInHand(p, code);
      if (cIdx >= 0) return { action: 'play_card', cardId: p.hand[cIdx].id };
    }
    if (knownTopHazard) {
      const swapIdx = findCardCodeInHand(p, 'swap_top_bottom');
      if (swapIdx >= 0 && state.drawPile.length >= 2) {
        return { action: 'play_card', cardId: p.hand[swapIdx].id };
      }
      const shufIdx = findCardCodeInHand(p, 'shuffle');
      if (shufIdx >= 0) return { action: 'play_card', cardId: p.hand[shufIdx].id };
    } else {
      const buryIdx = findCardCodeInHand(p, 'bury');
      if (buryIdx >= 0 && state.drawPile.length >= 1) {
        return { action: 'play_card', cardId: p.hand[buryIdx].id };
      }
    }
  }

  return { action: 'draw_card' };
}

export function stepKittensAiTurn(
  state: KittensMatchState,
  nowMs = Date.now(),
): KittensAiStepResult {
  if (state.phase === 'match_over') return { acted: false, state };

  if (state.phase === 'nope_window' && state.pendingAction) {
    for (let i = 0; i < state.players.length; i += 1) {
      const p = state.players[i];
      if (!p.alive || !p.isAi || !canActorPassNope(state, p.id)) continue;
      const payload: KittensActionPayload =
        canActorPlayNope(state, p.id) && aiShouldNope(state, i, state.pendingAction)
          ? { action: 'play_nope' }
          : { action: 'pass_nope' };
      const res = applyKittensAction(state, p.id, payload, { nowMs });
      if (res.ok) return { acted: true, state: res.state, actorId: p.id, payload };
    }
    if (nowMs >= state.pendingAction.deadlineMs || allEligiblePassedNope(state)) {
      const res = applyKittensAction(
        state,
        state.currentPlayerId,
        { action: 'resolve_nope' },
        { nowMs, forceResolveNope: true },
      );
      if (res.ok) return { acted: true, state: res.state, actorId: state.currentPlayerId, payload: { action: 'resolve_nope' } };
    }
    return { acted: false, state };
  }

  if (state.phase === 'awaiting_favor_give' && state.pendingFavor) {
    const tIdx = playerIndexById(state, state.pendingFavor.targetId);
    if (tIdx < 0 || !state.players[tIdx].isAi) return { acted: false, state };
    const p = state.players[tIdx];
    const diff = p.aiDifficulty ?? 'medium';
    let cardId = p.isBlind ? 'blind_0' : p.hand[0]?.id;
    if (!p.isBlind && p.hand.length > 0) {
      let best = p.hand[0];
      let bestScore = 999;
      for (const c of p.hand) {
        let score = aiCardKeepValue(c.code);
        if (c.code === 'exploding_kitten' && diff === 'hard') score = -100;
        if (score < bestScore) {
          bestScore = score;
          best = c;
        }
      }
      cardId = best.id;
    }
    const payload: KittensActionPayload = { action: 'give_favor_card', cardId };
    const res = applyKittensAction(state, p.id, payload, { nowMs });
    return res.ok ? { acted: true, state: res.state, actorId: p.id, payload } : { acted: false, state };
  }

  if (state.phase === 'awaiting_defuse_place' || state.phase === 'awaiting_imploding_place') {
    const isImploding = state.phase === 'awaiting_imploding_place';
    const idx = playerIndexById(state, state.pendingBombActorId || state.currentPlayerId);
    if (idx < 0 || !state.players[idx].isAi) return { acted: false, state };
    const p = state.players[idx];
    const diff = p.aiDifficulty ?? 'medium';
    const maxIdx = state.drawPile.length;
    let insertIndex = 0;

    if (diff === 'easy') {
      insertIndex = -1;
    } else if (state.turnsRemaining > 1 && state.pendingBombEndsTurn) {
      insertIndex = Math.min(state.turnsRemaining, maxIdx);
    } else if (diff === 'hard' && isImploding && maxIdx >= 1) {
      insertIndex = peekRngPct(state, idx + 19) < 65 ? 1 : 0;
    } else if (diff === 'medium' && maxIdx >= 1) {
      insertIndex = peekRngPct(state, idx + 23) < 50 ? 0 : 1;
    }

    const payload: KittensActionPayload = {
      action: isImploding ? 'place_imploding' : 'place_bomb',
      insertIndex,
    };
    const res = applyKittensAction(state, p.id, payload, { nowMs });
    return res.ok ? { acted: true, state: res.state, actorId: p.id, payload } : { acted: false, state };
  }

  if (state.phase === 'awaiting_alter_future') {
    const p = state.players[state.currentPlayerIndex];
    if (!p || !p.isAi) return { acted: false, state };
    const k = Math.min(3, state.drawPile.length);
    const top = state.drawPile.slice(0, k);
    const hasEscape =
      playerHasCode(p, 'skip') ||
      playerHasCode(p, 'super_skip') ||
      playerHasCode(p, 'attack') ||
      playerHasCode(p, 'targeted_attack') ||
      playerHasCode(p, 'reverse') ||
      playerHasCode(p, 'draw_bottom');
    const ordered = [...top].sort((a, b) => {
      const ha = isHazardCard(a.code);
      const hb = isHazardCard(b.code);
      if (p.aiDifficulty === 'hard' && hasEscape && state.turnsRemaining === 1) {
        if (ha !== hb) return ha ? -1 : 1;
      } else if (ha !== hb) {
        return ha ? 1 : -1;
      }
      return aiCardKeepValue(b.code) - aiCardKeepValue(a.code);
    });
    const payload: KittensActionPayload = {
      action: 'commit_alter_future',
      orderedCardIds: ordered.map((c) => c.id),
    };
    const res = applyKittensAction(state, p.id, payload, { nowMs });
    return res.ok ? { acted: true, state: res.state, actorId: p.id, payload } : { acted: false, state };
  }

  if (state.phase === 'awaiting_bury_place') {
    const p = state.players[state.currentPlayerIndex];
    if (!p || !p.isAi) return { acted: false, state };
    const maxIdx = state.drawPile.length;
    const insertIndex =
      state.pendingBuryCard && aiCardKeepValue(state.pendingBuryCard.code) >= 60 ? maxIdx : -1;
    const payload: KittensActionPayload = { action: 'place_bury', insertIndex };
    const res = applyKittensAction(state, p.id, payload, { nowMs });
    return res.ok ? { acted: true, state: res.state, actorId: p.id, payload } : { acted: false, state };
  }

  if (state.phase === 'waiting_turn') {
    const p = state.players[state.currentPlayerIndex];
    if (!p || !p.isAi || !p.alive) return { acted: false, state };
    const payload = chooseAiTurnPayload(state, state.currentPlayerIndex);
    const res = applyKittensAction(state, p.id, payload, { nowMs });
    return res.ok ? { acted: true, state: res.state, actorId: p.id, payload } : { acted: false, state };
  }

  return { acted: false, state };
}
