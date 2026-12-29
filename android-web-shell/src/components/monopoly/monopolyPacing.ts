import type { GameSpeed } from './monopolyTypes';

export const GAME_SPEED_STORAGE_KEY = 'cnc_monopoly_game_speed';

export interface PacingTimings {
  speed: GameSpeed;
  diceRollMs: number;
  diceRollSec: number;
  tokenStepMs: number;
  tokenStepSec: number;
  tokenLongStepMs: number;
  tokenLongStepSec: number;
  tokenDirectJailMs: number;
  tileDeckGlowMs: number;
  tileDeckGlowSec: number;
  rouletteSpinMs: number;
  cardFlipMs: number;
  botNormalDelayMs: number;
  botCardRevealMinMs: number;
  botCardPostRevealMs: number;
  botConfirmDelayMs: number;
}

const TIMINGS_BY_SPEED: Record<GameSpeed, PacingTimings> = {
  relaxed: {
    speed: 'relaxed',
    diceRollMs: 1350,
    diceRollSec: 1.35,
    tokenStepMs: 215,
    tokenStepSec: 0.215,
    tokenLongStepMs: 145,
    tokenLongStepSec: 0.145,
    tokenDirectJailMs: 420,
    tileDeckGlowMs: 780,
    tileDeckGlowSec: 0.78,
    rouletteSpinMs: 1600,
    cardFlipMs: 760,
    botNormalDelayMs: 1900,
    botCardRevealMinMs: 4600,
    botCardPostRevealMs: 1950,
    botConfirmDelayMs: 1750,
  },
  normal: {
    speed: 'normal',
    diceRollMs: 1080,
    diceRollSec: 1.08,
    tokenStepMs: 165,
    tokenStepSec: 0.165,
    tokenLongStepMs: 115,
    tokenLongStepSec: 0.115,
    tokenDirectJailMs: 320,
    tileDeckGlowMs: 600,
    tileDeckGlowSec: 0.6,
    rouletteSpinMs: 1250,
    cardFlipMs: 680,
    botNormalDelayMs: 1450,
    botCardRevealMinMs: 3750,
    botCardPostRevealMs: 1650,
    botConfirmDelayMs: 1350,
  },
  fast: {
    speed: 'fast',
    diceRollMs: 720,
    diceRollSec: 0.72,
    tokenStepMs: 105,
    tokenStepSec: 0.105,
    tokenLongStepMs: 75,
    tokenLongStepSec: 0.075,
    tokenDirectJailMs: 220,
    tileDeckGlowMs: 400,
    tileDeckGlowSec: 0.4,
    rouletteSpinMs: 820,
    cardFlipMs: 520,
    botNormalDelayMs: 920,
    botCardRevealMinMs: 2550,
    botCardPostRevealMs: 1050,
    botConfirmDelayMs: 880,
  },
};

export function getPacingTimings(speed: GameSpeed): PacingTimings {
  return TIMINGS_BY_SPEED[speed] ?? TIMINGS_BY_SPEED.normal;
}

export function readPersistedGameSpeed(): GameSpeed {
  try {
    const raw = window.localStorage.getItem(GAME_SPEED_STORAGE_KEY);
    if (raw === 'relaxed' || raw === 'normal' || raw === 'fast') return raw;
  } catch {
    // Ignore restricted WebView storage
  }
  return 'normal';
}

export function savePersistedGameSpeed(speed: GameSpeed): void {
  try {
    window.localStorage.setItem(GAME_SPEED_STORAGE_KEY, speed);
  } catch {
    // Ignore restricted WebView storage
  }
}

export function cycleGameSpeed(current: GameSpeed): GameSpeed {
  if (current === 'normal') return 'fast';
  if (current === 'fast') return 'relaxed';
  return 'normal';
}

export function computeHopDurationMs(
  stepCount: number,
  directJail: boolean,
  timings: PacingTimings,
): number {
  if (stepCount <= 0) return 0;
  if (directJail) return timings.tokenDirectJailMs;
  const perStep = stepCount > 12 ? timings.tokenLongStepMs : timings.tokenStepMs;
  return stepCount * perStep;
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}
