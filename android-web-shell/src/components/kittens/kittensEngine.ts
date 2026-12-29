import {
  applyCommitAlterFutureAction,
  applyDismissPeekAction,
  applyDrawCardAction,
  applyGiveFavorCardAction,
  applyPassNopeAction,
  applyPlaceBombAction,
  applyPlaceBuryAction,
  applyPlaceImplodingAction,
  applyPlayCardAction,
  applyPlayComboAction,
  applyPlayNopeAction,
  applyResolveNopeAction,
  applySendEmoteAction,
} from './kittensEngineActions';
import {
  allEligiblePassedNope,
  canActorPassNope,
  canActorPlayNope,
  cloneKittensState,
  createKittensMatch,
  createLocalKittensMatchFromOverlay,
  getPlayableCardIds,
  projectKittensStateForViewer,
  syncDerivedKittensState,
  verifyKittensConservation,
} from './kittensEngineCore';
import type {
  KittensActionPayload,
  KittensActionResult,
  KittensMatchState,
} from './kittensTypes';

export {
  allEligiblePassedNope,
  canActorPassNope,
  canActorPlayNope,
  cloneKittensState,
  createKittensMatch,
  createLocalKittensMatchFromOverlay,
  getPlayableCardIds,
  projectKittensStateForViewer,
  syncDerivedKittensState,
  verifyKittensConservation,
};

export interface ApplyKittensOptions {
  nowMs?: number;
  forceResolveNope?: boolean;
}

export function applyKittensAction(
  state: KittensMatchState,
  actorId: string,
  payload: KittensActionPayload,
  options?: ApplyKittensOptions,
): KittensActionResult {
  const nowMs = options?.nowMs ?? Date.now();
  const next = cloneKittensState(state);

  if (payload.action === 'send_emote') {
    const err = applySendEmoteAction(next, actorId, payload, nowMs);
    if (err) return { ok: false, state, error: err };
    syncDerivedKittensState(next);
    return { ok: true, state: next };
  }

  if (next.phase === 'match_over') {
    return { ok: false, state, error: 'game_already_over' };
  }

  let err: string | null = null;
  switch (payload.action) {
    case 'play_card':
      err = applyPlayCardAction(next, actorId, payload, nowMs);
      break;
    case 'play_combo':
      err = applyPlayComboAction(next, actorId, payload, nowMs);
      break;
    case 'play_nope':
      err = applyPlayNopeAction(next, actorId, payload, nowMs);
      break;
    case 'pass_nope':
      err = applyPassNopeAction(next, actorId);
      break;
    case 'resolve_nope':
      err = applyResolveNopeAction(next, actorId, nowMs, Boolean(options?.forceResolveNope));
      break;
    case 'draw_card':
      err = applyDrawCardAction(next, actorId);
      break;
    case 'give_favor_card':
      err = applyGiveFavorCardAction(next, actorId, payload);
      break;
    case 'place_bomb':
      err = applyPlaceBombAction(next, actorId, payload.insertIndex);
      break;
    case 'place_imploding':
      err = applyPlaceImplodingAction(next, actorId, payload.insertIndex);
      break;
    case 'commit_alter_future':
      err = applyCommitAlterFutureAction(next, actorId, payload.orderedCardIds);
      break;
    case 'place_bury':
      err = applyPlaceBuryAction(next, actorId, payload.insertIndex);
      break;
    case 'dismiss_peek':
      err = applyDismissPeekAction(next, actorId);
      break;
    default:
      err = 'invalid_action';
      break;
  }

  if (err) return { ok: false, state, error: err };
  syncDerivedKittensState(next);
  return { ok: true, state: next };
}
