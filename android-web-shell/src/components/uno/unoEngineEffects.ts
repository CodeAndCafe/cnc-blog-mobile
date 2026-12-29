import {
  applySevenSwap,
  applyZeroPassAll,
  drawMultipleCards,
  finishUnoRound,
  getActivePlayers,
  isActiveColor,
  nextActiveIndex,
  pushUnoLog,
} from './unoEngineCore';
import type {
  UnoActionPayload,
  UnoActiveColor,
  UnoCard,
  UnoMatchState,
} from './unoTypes';

export interface ResolveCardContext {
  chosenColor: UnoActiveColor;
  priorActiveColor: UnoActiveColor;
  pendingDrawBeforePlay: number;
  hadMatchingColorBeforePlay: boolean;
  matchingCardSample: UnoCard | null;
  swapTargetId?: string;
}

function applyImmediatePenaltyDraw(state: UnoMatchState, targetIdx: number): void {
  const penalty = state.pendingDrawCount;
  state.pendingDrawCount = 0;
  state.stackMinPenalty = 0;
  const dr = drawMultipleCards(state, targetIdx, penalty, true);
  if (!dr.roundEnded) {
    state.currentPlayerIndex = nextActiveIndex(state, targetIdx, state.direction, 1);
    state.phase = 'waiting_turn';
  }
}

export function resolvePlayedCardEffect(
  state: UnoMatchState,
  actorIdx: number,
  card: UnoCard,
  ctx: ResolveCardContext,
): void {
  const actor = state.players[actorIdx];
  state.activeColor = card.color === 'W' ? ctx.chosenColor : card.color;

  if (card.code === 'WD4' && state.rules.wild4Challenge && ctx.pendingDrawBeforePlay === 0) {
    state.pendingDrawCount = 4;
    state.stackMinPenalty = 4;
    const nextIdx = nextActiveIndex(state, actorIdx, state.direction, 1);
    state.currentPlayerIndex = nextIdx;
    state.phase = 'awaiting_challenge';
    state.pendingChallenge = {
      offenderId: actor.id,
      challengerId: state.players[nextIdx].id,
      priorActiveColor: ctx.priorActiveColor,
      chosenColor: ctx.chosenColor,
      hadMatchingColorBeforePlay: ctx.hadMatchingColorBeforePlay,
      matchingCardSample: ctx.matchingCardSample,
      offenderHadZeroCards: actor.hand.length === 0,
    };
    pushUnoLog(state, {
      actorId: actor.id,
      actorName: actor.displayName,
      kind: 'stack',
      callout: '+4',
      color: ctx.chosenColor,
      text: `${actor.displayName} played Wild +4 (${ctx.chosenColor}).`,
    });
    return;
  }

  if (actor.hand.length === 0) {
    if (card.drawPenalty > 0) {
      if (card.code === 'WRD4') {
        state.direction = state.direction === 1 ? -1 : 1;
      }
      const totalPenalty = state.pendingDrawCount + card.drawPenalty;
      state.pendingDrawCount = 0;
      state.stackMinPenalty = 0;
      const targetIdx = nextActiveIndex(state, actorIdx, state.direction, 1);
      if (targetIdx !== actorIdx) {
        drawMultipleCards(state, targetIdx, totalPenalty, false);
      }
    }
    finishUnoRound(state, actor.id, 'empty_hand');
    return;
  }

  const activeCount = getActivePlayers(state).length;

  switch (card.code) {
    case 'SKIP':
      state.currentPlayerIndex = nextActiveIndex(state, actorIdx, state.direction, 2);
      pushUnoLog(state, {
        actorId: actor.id,
        actorName: actor.displayName,
        kind: 'action',
        callout: 'SKIP',
        color: card.color,
        text: `${actor.displayName} played Skip!`,
      });
      return;
    case 'SKIPEVERYONE':
      state.currentPlayerIndex = actorIdx;
      pushUnoLog(state, {
        actorId: actor.id,
        actorName: actor.displayName,
        kind: 'action',
        callout: 'SKIP EVERYONE',
        color: card.color,
        text: `${actor.displayName} skipped everyone and plays again!`,
      });
      return;
    case 'REV':
      state.direction = state.direction === 1 ? -1 : 1;
      state.currentPlayerIndex =
        activeCount === 2 ? actorIdx : nextActiveIndex(state, actorIdx, state.direction, 1);
      pushUnoLog(state, {
        actorId: actor.id,
        actorName: actor.displayName,
        kind: 'action',
        callout: 'REVERSE',
        color: card.color,
        text: `${actor.displayName} reversed turn direction!`,
      });
      return;
    case 'DISCARDALL':
      state.currentPlayerIndex = nextActiveIndex(state, actorIdx, state.direction, 1);
      pushUnoLog(state, {
        actorId: actor.id,
        actorName: actor.displayName,
        kind: 'action',
        callout: 'DISCARD ALL',
        color: card.color,
        text: `${actor.displayName} discarded all ${card.color} cards!`,
      });
      return;
    case 'D2': {
      state.pendingDrawCount += 2;
      state.stackMinPenalty = Math.max(state.stackMinPenalty, 2);
      const nextIdx = nextActiveIndex(state, actorIdx, state.direction, 1);
      pushUnoLog(state, {
        actorId: actor.id,
        actorName: actor.displayName,
        kind: 'stack',
        callout: `STACK +${state.pendingDrawCount}`,
        color: card.color,
        text: `${actor.displayName} played Draw +2 (stack +${state.pendingDrawCount})!`,
      });
      if (state.rules.stackDraw2 || state.rules.crossTierStacking) {
        state.currentPlayerIndex = nextIdx;
        state.phase = 'waiting_turn';
      } else {
        applyImmediatePenaltyDraw(state, nextIdx);
      }
      return;
    }
    case 'WRD4': {
      state.direction = state.direction === 1 ? -1 : 1;
      state.pendingDrawCount += 4;
      state.stackMinPenalty = Math.max(state.stackMinPenalty, 4);
      const targetIdx =
        activeCount === 2 ? actorIdx : nextActiveIndex(state, actorIdx, state.direction, 1);
      pushUnoLog(state, {
        actorId: actor.id,
        actorName: actor.displayName,
        kind: 'stack',
        callout: `STACK +${state.pendingDrawCount}`,
        color: ctx.chosenColor,
        text:
          activeCount === 2
            ? `${actor.displayName} played Wild Reverse +4 in 2P and backfired (+${state.pendingDrawCount})!`
            : `${actor.displayName} reversed with Wild +4 (+${state.pendingDrawCount})!`,
      });
      if (state.rules.stackDraw4 || state.rules.crossTierStacking) {
        state.currentPlayerIndex = targetIdx;
        state.phase = 'waiting_turn';
      } else {
        applyImmediatePenaltyDraw(state, targetIdx);
      }
      return;
    }
    case 'WD4':
    case 'WD6':
    case 'WD10': {
      const add = card.drawPenalty;
      state.pendingDrawCount += add;
      state.stackMinPenalty = Math.max(state.stackMinPenalty, add);
      const nextIdx = nextActiveIndex(state, actorIdx, state.direction, 1);
      pushUnoLog(state, {
        actorId: actor.id,
        actorName: actor.displayName,
        kind: 'stack',
        callout: `STACK +${state.pendingDrawCount}`,
        color: ctx.chosenColor,
        text: `${actor.displayName} played Wild +${add} (stack +${state.pendingDrawCount})!`,
      });
      const canChain =
        state.rules.crossTierStacking || (card.code === 'WD4' && state.rules.stackDraw4);
      if (canChain) {
        state.currentPlayerIndex = nextIdx;
        state.phase = 'waiting_turn';
      } else {
        applyImmediatePenaltyDraw(state, nextIdx);
      }
      return;
    }
    case '7': {
      if (state.rules.sevenZeroSwap) {
        const candidates = state.players
          .map((p, idx) => ({ p, idx }))
          .filter(({ p, idx }) => !p.eliminated && idx !== actorIdx);
        if (ctx.swapTargetId) {
          const targetIdx = state.players.findIndex(
            (p, idx) => p.id === ctx.swapTargetId && !p.eliminated && idx !== actorIdx,
          );
          if (targetIdx >= 0) {
            applySevenSwap(state, actorIdx, targetIdx);
            state.currentPlayerIndex = nextActiveIndex(state, actorIdx, state.direction, 1);
            state.phase = 'waiting_turn';
            return;
          }
        }
        if (candidates.length === 1) {
          applySevenSwap(state, actorIdx, candidates[0].idx);
          state.currentPlayerIndex = nextActiveIndex(state, actorIdx, state.direction, 1);
          state.phase = 'waiting_turn';
          return;
        }
        if (candidates.length > 1) {
          state.currentPlayerIndex = actorIdx;
          state.phase = 'awaiting_swap_target';
          state.pendingSwapActorId = actor.id;
          return;
        }
      }
      state.currentPlayerIndex = nextActiveIndex(state, actorIdx, state.direction, 1);
      return;
    }
    case '0':
      if (state.rules.sevenZeroSwap) {
        applyZeroPassAll(state);
      }
      state.currentPlayerIndex = nextActiveIndex(state, actorIdx, state.direction, 1);
      return;
    default:
      state.currentPlayerIndex = nextActiveIndex(state, actorIdx, state.direction, 1);
      return;
  }
}

export function executeCardPlay(
  state: UnoMatchState,
  actorIdx: number,
  cardId: string,
  payload: UnoActionPayload,
  nowMs: number,
  isJumpIn: boolean,
): { ok: boolean; error?: string } {
  const actor = state.players[actorIdx];
  const cardPos = actor.hand.findIndex((c) => c.id === cardId);
  if (cardPos < 0) return { ok: false, error: 'card_not_in_hand' };

  const card = actor.hand[cardPos];
  const priorActiveColor = state.activeColor;
  const pendingDrawBeforePlay = state.pendingDrawCount;
  const matchingCardSample =
    card.code === 'WD4'
      ? (actor.hand.find(
          (c) => c.id !== card.id && c.color !== 'W' && c.color === priorActiveColor,
        ) ?? null)
      : null;
  const hadMatchingColorBeforePlay = matchingCardSample !== null;

  actor.hand.splice(cardPos, 1);

  if (card.code === 'DISCARDALL') {
    const extras: UnoCard[] = [];
    for (let i = actor.hand.length - 1; i >= 0; i -= 1) {
      if (actor.hand[i].color === card.color) {
        extras.push(actor.hand.splice(i, 1)[0]);
      }
    }
    for (const extra of extras) {
      state.discardPile.push(extra);
    }
    state.discardPile.push(card);
    actor.cardsPlayed += 1 + extras.length;
  } else {
    state.discardPile.push(card);
    actor.cardsPlayed += 1;
  }

  state.discardVersion += 1;
  state.turnNumber += 1;
  state.consecutiveNoPlayTurns = 0;
  state.turnStartedAtMs = nowMs;

  if (actor.hand.length === 1) {
    if (actor.unoPreArmed) {
      actor.unoCalled = true;
      actor.unoVulnerable = false;
      actor.unoPreArmed = false;
      pushUnoLog(state, {
        actorId: actor.id,
        actorName: actor.displayName,
        kind: 'uno',
        callout: 'UNO!!',
        text: `${actor.displayName} called UNO!`,
      });
    } else {
      actor.unoCalled = false;
      actor.unoVulnerable = true;
      actor.unoVulnerableSinceMs = nowMs;
    }
  } else {
    actor.unoPreArmed = false;
    actor.unoVulnerable = false;
    if (actor.hand.length > 1) actor.unoCalled = false;
  }

  if (isJumpIn) {
    pushUnoLog(state, {
      actorId: actor.id,
      actorName: actor.displayName,
      kind: 'play',
      callout: 'JUMP IN!',
      color: card.color,
      text: `${actor.displayName} jumped in with ${card.color} ${card.code}!`,
    });
  }

  if (card.color === 'W') {
    const needsChallenge =
      card.code === 'WD4' && state.rules.wild4Challenge && pendingDrawBeforePlay === 0;
    if (actor.hand.length === 0 && !needsChallenge) {
      resolvePlayedCardEffect(state, actorIdx, card, {
        chosenColor: isActiveColor(payload.chosenColor) ? payload.chosenColor : priorActiveColor,
        priorActiveColor,
        pendingDrawBeforePlay,
        hadMatchingColorBeforePlay,
        matchingCardSample,
        swapTargetId: payload.swapTargetId,
      });
      return { ok: true };
    }
    if (!isActiveColor(payload.chosenColor)) {
      state.currentPlayerIndex = actorIdx;
      state.phase = 'awaiting_color';
      state.pendingWild = {
        cardId: card.id,
        context: payload.action === 'play_drawn_card' ? 'play_drawn' : 'play',
        actorId: actor.id,
        priorActiveColor,
        pendingDrawBeforePlay,
        hadMatchingColorBeforePlay,
        matchingCardSample,
      };
      return { ok: true };
    }
    resolvePlayedCardEffect(state, actorIdx, card, {
      chosenColor: payload.chosenColor,
      priorActiveColor,
      pendingDrawBeforePlay,
      hadMatchingColorBeforePlay,
      matchingCardSample,
      swapTargetId: payload.swapTargetId,
    });
    return { ok: true };
  }

  resolvePlayedCardEffect(state, actorIdx, card, {
    chosenColor: card.color,
    priorActiveColor,
    pendingDrawBeforePlay,
    hadMatchingColorBeforePlay,
    matchingCardSample,
    swapTargetId: payload.swapTargetId,
  });
  return { ok: true };
}
