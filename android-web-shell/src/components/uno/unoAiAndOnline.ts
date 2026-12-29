import { nextUnoRng, UNO_COLORS } from './unoDecks';
import { applyUnoAction, getJumpInCardIds, getPlayableCardIds } from './unoEngine';
import type {
  UnoActionPayload,
  UnoActiveColor,
  UnoCard,
  UnoDifficulty,
  UnoMatchState,
  UnoPlayerState,
} from './unoTypes';

export {
  fetchUnoRoomSnapshot,
  normalizeServerUnoMatchState,
  normalizeServerUnoSnapshot,
  postUnoLeaveRoom,
  postUnoOnlineAction,
  postUnoStepAi,
  subscribeUnoRoomStream,
} from './unoOnlineClient';

export interface UnoAiDecision {
  actorId: string;
  payload: UnoActionPayload;
}

export interface UnoAiStepResult {
  acted: boolean;
  state: UnoMatchState;
  decision: UnoAiDecision | null;
  error?: string;
}

function getNextOpponent(state: UnoMatchState, actorId: string): UnoPlayerState | null {
  const idx = state.players.findIndex((p) => p.id === actorId);
  if (idx < 0) return null;
  const n = state.players.length;
  let cur = idx;
  for (let i = 0; i < n; i += 1) {
    cur = (cur + state.direction + n) % n;
    if (!state.players[cur].eliminated && cur !== idx) {
      return state.players[cur];
    }
  }
  return null;
}

function aiRand(state: UnoMatchState, salt: number): number {
  return nextUnoRng((state.rngState ^ (salt * 2654435761)) >>> 0).value;
}

export function chooseUnoAiColor(
  hand: readonly UnoCard[],
  difficulty: UnoDifficulty,
  state?: UnoMatchState,
): UnoActiveColor {
  const scores: Record<UnoActiveColor, number> = { R: 0, Y: 0, G: 0, B: 0 };

  for (const card of hand) {
    if (card.color === 'W') continue;
    scores[card.color] += 10;
    if (difficulty === 'hard') {
      if (card.code === 'DISCARDALL') scores[card.color] += 16;
      else if (card.code === 'D2' || card.code === 'SKIPEVERYONE') scores[card.color] += 6;
      else scores[card.color] += card.points * 0.25;
    }
  }

  if (difficulty === 'hard' && state) {
    for (const c of state.discardPreview) {
      if (c.color !== 'W') scores[c.color] += 1.5;
    }
  }

  if (difficulty === 'easy' && state && aiRand(state, 17) < 0.25) {
    return UNO_COLORS[Math.floor(aiRand(state, 23) * UNO_COLORS.length)];
  }

  let best: UnoActiveColor = 'R';
  let bestScore = -1;
  for (const color of UNO_COLORS) {
    if (scores[color] > bestScore) {
      bestScore = scores[color];
      best = color;
    }
  }
  return best;
}

export function chooseUnoAiSwapTarget(
  state: UnoMatchState,
  actorId: string,
  difficulty: UnoDifficulty,
): string | null {
  const opponents = state.players.filter((p) => !p.eliminated && p.id !== actorId);
  if (opponents.length === 0) return null;

  if (difficulty === 'easy' && aiRand(state, 31) < 0.4) {
    return opponents[Math.floor(aiRand(state, 37) * opponents.length)].id;
  }

  const sorted = [...opponents].sort((a, b) => {
    if (a.cardCount !== b.cardCount) return a.cardCount - b.cardCount;
    if (b.score !== a.score) return b.score - a.score;
    return a.seatIndex - b.seatIndex;
  });
  return sorted[0].id;
}

export function shouldAiChallengeWild4(
  state: UnoMatchState,
  challengerId: string,
  difficulty: UnoDifficulty,
): boolean {
  const ch = state.pendingChallenge;
  if (!ch || ch.challengerId !== challengerId) return false;

  if (ch.offenderHadZeroCards) {
    return difficulty === 'easy' ? aiRand(state, 41) < 0.5 : true;
  }

  const roll = aiRand(state, 43 + state.turnNumber);
  if (difficulty === 'easy') return roll < 0.25;

  const offender = state.players.find((p) => p.id === ch.offenderId);
  const offenderCards = offender?.cardCount ?? 4;
  const challenger = state.players.find((p) => p.id === challengerId);
  const myPriorColorCount =
    challenger?.hand.filter((c) => c.color === ch.priorActiveColor).length ?? 0;

  let prob = 0.28 + Math.min(0.45, offenderCards * 0.065) - myPriorColorCount * 0.04;
  if (difficulty === 'hard') prob += 0.06;
  return roll < Math.max(0.12, Math.min(0.82, prob));
}

export function scoreUnoAiCard(
  state: UnoMatchState,
  actor: UnoPlayerState,
  card: UnoCard,
  difficulty: UnoDifficulty,
): number {
  const activeCount = state.players.filter((p) => !p.eliminated).length;
  const nextOpp = getNextOpponent(state, actor.id);
  const nextLow = nextOpp ? nextOpp.cardCount <= 2 : false;
  let score = card.points;

  if (state.pendingDrawCount > 0) {
    return difficulty === 'hard' ? 200 - card.drawPenalty * 10 : 100 + card.drawPenalty * 2;
  }

  if (card.code === 'DISCARDALL') {
    const sameColorCount = actor.hand.filter(
      (c) => c.id !== card.id && c.color === card.color,
    ).length;
    score += 35 + sameColorCount * 28;
  }
  if (card.code === 'SKIPEVERYONE') score += nextLow ? 70 : 48;
  if (card.code === 'SKIP' || card.code === 'REV') score += nextLow ? 55 : 22;
  if (card.code === 'D2') score += nextLow ? 68 : 26;

  if (card.code === 'WRD4' && activeCount === 2) {
    const hasCounterStack = actor.hand.some((c) => c.id !== card.id && c.drawPenalty >= 4);
    if (actor.hand.length > 1) {
      score -= hasCounterStack ? 35 : 180;
    } else {
      score += 120;
    }
  }

  if (card.color === 'W') {
    if (difficulty === 'hard') score -= actor.hand.length > 2 ? 45 : -25;
    else if (difficulty === 'medium') score -= actor.hand.length > 2 ? 25 : -10;
  }

  if (card.code === '7' && state.rules.sevenZeroSwap) {
    const minOppCards = Math.min(
      ...state.players.filter((p) => !p.eliminated && p.id !== actor.id).map((p) => p.cardCount),
    );
    if (minOppCards + 1 < actor.hand.length) score += 65;
    else if (actor.hand.length <= 2) score -= 80;
  }

  if (card.code === '0' && state.rules.sevenZeroSwap && actor.hand.length <= 2) {
    score -= 60;
  }

  if (difficulty === 'easy') {
    score += (aiRand(state, card.id.length * 13 + state.turnNumber) - 0.5) * 45;
  }
  return score;
}

export function chooseUnoAiCard(
  state: UnoMatchState,
  actorId: string,
  playableIds: readonly string[],
  difficulty: UnoDifficulty,
): UnoCard | null {
  const actor = state.players.find((p) => p.id === actorId);
  if (!actor || playableIds.length === 0) return null;
  const candidates = actor.hand.filter((c) => playableIds.includes(c.id));
  if (candidates.length === 0) return null;

  let bestCard = candidates[0];
  let bestScore = -Infinity;
  for (const card of candidates) {
    const s = scoreUnoAiCard(state, actor, card, difficulty);
    if (s > bestScore) {
      bestScore = s;
      bestCard = card;
    }
  }
  return bestCard;
}

function maybeBuildCatchOrUnoDecision(state: UnoMatchState, nowMs?: number): UnoAiDecision | null {
  for (const p of state.players) {
    if (!p.isAi || p.eliminated) continue;
    if (p.hand.length === 1 && p.unoVulnerable) {
      return { actorId: p.id, payload: { action: 'call_uno' } };
    }
  }

  for (const target of state.players) {
    if (target.eliminated || !target.unoVulnerable) continue;
    if (
      nowMs !== undefined &&
      target.unoVulnerableSinceMs !== undefined &&
      nowMs - target.unoVulnerableSinceMs < 1_300
    ) {
      continue;
    }
    const catcher = state.players.find((p) => p.isAi && !p.eliminated && p.id !== target.id);
    if (catcher) {
      const diff = catcher.aiDifficulty ?? 'medium';
      const chance = diff === 'hard' ? 0.92 : diff === 'medium' ? 0.65 : 0.3;
      if (aiRand(state, 59 + state.turnNumber) < chance) {
        return {
          actorId: catcher.id,
          payload: { action: 'catch_uno', targetPlayerId: target.id },
        };
      }
    }
  }
  return null;
}

export function decideUnoAiAction(
  state: UnoMatchState,
  explicitActorId?: string,
  nowMs?: number,
): UnoAiDecision | null {
  if (state.phase === 'round_over' || state.phase === 'match_over') return null;

  if (!explicitActorId) {
    const reactive = maybeBuildCatchOrUnoDecision(state, nowMs);
    if (reactive) return reactive;
  }

  const actorId = explicitActorId ?? state.currentPlayerId;
  const actor = state.players.find((p) => p.id === actorId);
  if (!actor || !actor.isAi || actor.eliminated) {
    if (!explicitActorId && state.rules.jumpIn && state.phase === 'waiting_turn') {
      for (const bot of state.players) {
        if (!bot.isAi || bot.eliminated || bot.id === state.currentPlayerId) continue;
        const diff = bot.aiDifficulty ?? 'medium';
        if (diff === 'easy') continue;
        const jumpIds = getJumpInCardIds(state, bot.id);
        if (jumpIds.length > 0 && aiRand(state, 71 + state.discardVersion) < 0.55) {
          return {
            actorId: bot.id,
            payload: {
              action: 'jump_in',
              cardId: jumpIds[0],
              expectedDiscardVersion: state.discardVersion,
            },
          };
        }
      }
    }
    return null;
  }

  const difficulty: UnoDifficulty = actor.aiDifficulty ?? 'medium';

  if (state.phase === 'awaiting_color') {
    return {
      actorId: actor.id,
      payload: {
        action: 'select_color',
        chosenColor: chooseUnoAiColor(actor.hand, difficulty, state),
      },
    };
  }

  if (state.phase === 'awaiting_swap_target') {
    const targetId = chooseUnoAiSwapTarget(state, actor.id, difficulty);
    if (!targetId) return null;
    return {
      actorId: actor.id,
      payload: { action: 'select_swap_target', swapTargetId: targetId },
    };
  }

  if (state.phase === 'awaiting_challenge') {
    const stackIds = getPlayableCardIds(state, actor.id);
    if (stackIds.length > 0 && difficulty !== 'easy') {
      return {
        actorId: actor.id,
        payload: {
          action: 'play_card',
          cardId: stackIds[0],
          chosenColor: chooseUnoAiColor(
            actor.hand.filter((c) => c.id !== stackIds[0]),
            difficulty,
            state,
          ),
        },
      };
    }
    if (shouldAiChallengeWild4(state, actor.id, difficulty)) {
      return { actorId: actor.id, payload: { action: 'challenge_wild4' } };
    }
    return { actorId: actor.id, payload: { action: 'accept_draw4' } };
  }

  if (state.phase === 'awaiting_drawn_decision') {
    const drawn = actor.hand.find((c) => c.id === state.pendingDrawnCardId);
    if (!drawn) return { actorId: actor.id, payload: { action: 'keep_and_pass' } };
    const remaining = actor.hand.filter((c) => c.id !== drawn.id);
    return {
      actorId: actor.id,
      payload: {
        action: 'play_drawn_card',
        ...(drawn.color === 'W'
          ? { chosenColor: chooseUnoAiColor(remaining, difficulty, state) }
          : {}),
        ...(drawn.code === '7' && state.rules.sevenZeroSwap
          ? { swapTargetId: chooseUnoAiSwapTarget(state, actor.id, difficulty) ?? undefined }
          : {}),
      },
    };
  }

  const playableIds = getPlayableCardIds(state, actor.id);
  if (actor.hand.length === 2 && playableIds.length > 0 && !actor.unoPreArmed) {
    const preArmChance = difficulty === 'hard' ? 0.98 : difficulty === 'medium' ? 0.85 : 0.55;
    if (aiRand(state, 89 + state.turnNumber) < preArmChance) {
      return { actorId: actor.id, payload: { action: 'call_uno' } };
    }
  }

  if (playableIds.length === 0) {
    return { actorId: actor.id, payload: { action: 'draw_card' } };
  }

  const chosen = chooseUnoAiCard(state, actor.id, playableIds, difficulty);
  if (!chosen) return { actorId: actor.id, payload: { action: 'draw_card' } };

  const remaining = actor.hand.filter((c) => c.id !== chosen.id);
  return {
    actorId: actor.id,
    payload: {
      action: 'play_card',
      cardId: chosen.id,
      ...(chosen.color === 'W'
        ? { chosenColor: chooseUnoAiColor(remaining, difficulty, state) }
        : {}),
      ...(chosen.code === '7' && state.rules.sevenZeroSwap && remaining.length > 0
        ? { swapTargetId: chooseUnoAiSwapTarget(state, actor.id, difficulty) ?? undefined }
        : {}),
    },
  };
}

export function stepUnoAiTurn(
  state: UnoMatchState,
  explicitActorId?: string,
  nowMs?: number,
): UnoAiStepResult {
  const decision = decideUnoAiAction(state, explicitActorId, nowMs);
  if (!decision) return { acted: false, state, decision: null };
  const res = applyUnoAction(state, decision.actorId, decision.payload, { nowMs });
  return { acted: res.ok, state: res.state, decision, error: res.error };
}
