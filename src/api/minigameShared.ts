import { getLynxRuntime } from './runtime';

export type MinigameKind = 'monopoly' | 'gunny' | 'uno' | 'kittens';

export interface MinigameScoreUpdatedEvent {
  game?: MinigameKind;
  winnerId?: string;
  myScore?: number;
  score?: number;
  myNetWorth?: number;
  myEloDelta?: number;
  eloDelta?: number;
  damageDealt?: number;
  pitKos?: number;
  bossCleared?: boolean;
  roundsPlayed?: number;
  unoCatches?: number;
  mercyKos?: number;
  defusesUsed?: number;
  nopesPlayed?: number;
  combosPlayed?: number;
  cardsDrawn?: number;
  survived?: boolean;
  myRank?: number;
  won?: boolean;
  ruleMode?: 'official' | 'house';
  mode?:
    | 'solo_ai'
    | 'online_pvp'
    | 'online_mixed'
    | 'solo_pvp'
    | 'boss_raid'
    | 'classic'
    | 'party'
    | 'no_mercy'
    | 'imploding'
    | 'chaos';
  isOfflineLocal?: boolean;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asBoolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function parseMinigameKind(raw: unknown): MinigameKind {
  if (raw === 'gunny') return 'gunny';
  if (raw === 'uno') return 'uno';
  if (raw === 'kittens') return 'kittens';
  return 'monopoly';
}

export function subscribeMinigameHostEvents(handlers: {
  onClosed?: (payload?: { game?: MinigameKind }) => void;
  onScoreUpdated?: (payload: MinigameScoreUpdatedEvent) => void;
}): () => void {
  'background only';
  try {
    const lynxRuntime = getLynxRuntime();
    const emitter =
      (typeof lynxRuntime?.getJSModule === 'function'
        ? (lynxRuntime.getJSModule('GlobalEventEmitter') as
            | {
                addListener?: (evt: string, fn: (...args: unknown[]) => void) => void;
                removeListener?: (evt: string, fn: (...args: unknown[]) => void) => void;
              }
            | undefined)
        : undefined) ??
      (lynxRuntime?.GlobalEventEmitter as
        | {
            addListener?: (evt: string, fn: (...args: unknown[]) => void) => void;
            removeListener?: (evt: string, fn: (...args: unknown[]) => void) => void;
          }
        | undefined);

    if (!emitter || typeof emitter.addListener !== 'function') {
      return () => {};
    }

    const handleClosed = (...args: unknown[]) => {
      const raw = Array.isArray(args[0]) ? args[0][0] : args[0];
      const rec = asRecord(raw);
      const game = parseMinigameKind(rec?.game);
      handlers.onClosed?.({ game });
    };

    const handleScore = (...args: unknown[]) => {
      const raw = Array.isArray(args[0]) ? args[0][0] : args[0];
      const rec = asRecord(raw);
      if (!rec) return;
      const game = parseMinigameKind(rec.game);
      const rawMode = rec.mode;
      const mode: MinigameScoreUpdatedEvent['mode'] =
        rawMode === 'online_pvp' ||
        rawMode === 'online_mixed' ||
        rawMode === 'solo_pvp' ||
        rawMode === 'boss_raid' ||
        rawMode === 'classic' ||
        rawMode === 'party' ||
        rawMode === 'no_mercy' ||
        rawMode === 'imploding' ||
        rawMode === 'chaos'
          ? rawMode
          : game === 'uno' || game === 'kittens'
            ? 'classic'
            : 'solo_ai';
      handlers.onScoreUpdated?.({
        game,
        winnerId: asString(rec.winnerId) || undefined,
        myScore: asNumber(rec.myScore ?? rec.score, 0),
        score: asNumber(rec.score ?? rec.myScore, 0),
        myNetWorth: asNumber(rec.myNetWorth, 0),
        myEloDelta: asNumber(rec.myEloDelta ?? rec.eloDelta, 0),
        eloDelta: asNumber(rec.eloDelta ?? rec.myEloDelta, 0),
        damageDealt: asNumber(rec.damageDealt, 0),
        pitKos: asNumber(rec.pitKos, 0),
        bossCleared: asBoolean(rec.bossCleared, false),
        roundsPlayed: asNumber(rec.roundsPlayed, 0),
        unoCatches: asNumber(rec.unoCatches, 0),
        mercyKos: asNumber(rec.mercyKos, 0),
        defusesUsed: asNumber(rec.defusesUsed, 0),
        nopesPlayed: asNumber(rec.nopesPlayed, 0),
        combosPlayed: asNumber(rec.combosPlayed, 0),
        cardsDrawn: asNumber(rec.cardsDrawn, 0),
        survived: asBoolean(rec.survived, asBoolean(rec.won, false)),
        myRank: asNumber(rec.myRank, 0),
        won: asBoolean(rec.won, false),
        ruleMode: rec.ruleMode === 'house' ? 'house' : 'official',
        mode,
        isOfflineLocal: asBoolean(rec.isOfflineLocal, false),
      });
    };

    emitter.addListener('minigameClosed', handleClosed);
    emitter.addListener('minigameScoreUpdated', handleScore);
    return () => {
      try {
        emitter.removeListener?.('minigameClosed', handleClosed);
        emitter.removeListener?.('minigameScoreUpdated', handleScore);
      } catch {
        // Ignore emitter teardown errors
      }
    };
  } catch {
    return () => {};
  }
}
