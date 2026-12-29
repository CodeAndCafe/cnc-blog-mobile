import type {
  KittensOverlayAiDifficulty,
  KittensOverlayAvatarId,
  KittensOverlayConfig,
  KittensOverlayMode,
  KittensOverlayPlayerCount,
  KittensOverlayScoreReport,
  KittensOverlayTableThemeId,
  KittensOverlayTurnTimeoutSec,
} from '../../shell/useMinigameOverlayState';

export type {
  KittensOverlayAiDifficulty,
  KittensOverlayAvatarId,
  KittensOverlayConfig,
  KittensOverlayMode,
  KittensOverlayPlayerCount,
  KittensOverlayScoreReport,
  KittensOverlayTableThemeId,
  KittensOverlayTurnTimeoutSec,
};

export type KittensMode = KittensOverlayMode;
export type KittensAvatarId = KittensOverlayAvatarId;
export type KittensTableTheme = KittensOverlayTableThemeId;
export type KittensDifficulty = KittensOverlayAiDifficulty;
export type KittensPlayerCount = KittensOverlayPlayerCount;
export type KittensTurnTimeoutSec = KittensOverlayTurnTimeoutSec;

export type KittensCardCode =
  | 'exploding_kitten'
  | 'imploding_kitten'
  | 'defuse'
  | 'nope'
  | 'attack'
  | 'targeted_attack'
  | 'skip'
  | 'super_skip'
  | 'reverse'
  | 'favor'
  | 'shuffle'
  | 'see_future'
  | 'alter_future'
  | 'draw_bottom'
  | 'swap_top_bottom'
  | 'bury'
  | 'catomic_bomb'
  | 'curse_cat_butt'
  | 'streaking_kitten'
  | 'feral_cat'
  | 'tacocat'
  | 'catermelon'
  | 'hairy_potato'
  | 'beard_cat'
  | 'rainbow_ralph'
  | 'blind';

export type KittensCardCategory =
  | 'hazard'
  | 'defense'
  | 'interrupt'
  | 'action'
  | 'passive'
  | 'cat'
  | 'blind';

export type KittensPhase =
  | 'waiting_turn'
  | 'nope_window'
  | 'awaiting_favor_give'
  | 'awaiting_defuse_place'
  | 'awaiting_imploding_place'
  | 'awaiting_alter_future'
  | 'awaiting_bury_place'
  | 'match_over';

export type KittensActionType =
  | 'play_card'
  | 'play_combo'
  | 'play_nope'
  | 'pass_nope'
  | 'resolve_nope'
  | 'draw_card'
  | 'give_favor_card'
  | 'place_bomb'
  | 'place_imploding'
  | 'commit_alter_future'
  | 'place_bury'
  | 'dismiss_peek'
  | 'send_emote';

export type KittensComboKind = 'pair' | 'triple' | 'five';
export type KittensPlayerType = 'user' | 'guest' | 'bot';
export type KittensEmoteId = 'sweat' | 'boom' | 'nope' | 'evil' | 'cat' | 'gg';
export type KittensSortMode = 'category' | 'code';
export type KittensRoomStatus = 'waiting' | 'playing' | 'finished';

export interface KittensCard {
  id: string;
  code: KittensCardCode;
  category: KittensCardCategory;
  faceUp?: boolean;
}

export interface KittensCardMeta {
  code: KittensCardCode;
  category: KittensCardCategory;
  glyph: string;
  badge: string;
  artFile?: string;
  sortOrder: number;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  descVi: string;
  descEn: string;
  descJa: string;
}

export interface KittensAvatarSpec {
  id: KittensAvatarId;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  accentColor: string;
  assetFile: string;
}

export interface KittensTableThemeSpec {
  id: KittensTableTheme;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  accentColor: string;
  feltFile: string;
}

export interface KittensEmoteSpec {
  id: KittensEmoteId;
  symbol: string;
  labelVi: string;
  labelEn: string;
  labelJa: string;
}

export interface KittensNopeStep {
  actorId: string;
  actorName: string;
  cardId: string;
  isYup: boolean;
}

export interface KittensPendingAction {
  kind: 'card' | 'combo_pair' | 'combo_triple' | 'combo_five';
  actorId: string;
  lastActorId: string;
  cardCode?: KittensCardCode;
  cardIds?: string[];
  comboKind?: KittensComboKind;
  targetPlayerId?: string;
  requestedCode?: KittensCardCode;
  discardCardId?: string;
  nopeCount: number;
  isCancelled: boolean;
  nopeChain: KittensNopeStep[];
  passedActorIds: string[];
  deadlineMs: number;
  canViewerNope?: boolean;
  canViewerPass?: boolean;
}

export interface KittensPendingFavor {
  requesterId: string;
  targetId: string;
}

export interface KittensEmoteEvent {
  seq: number;
  actorId: string;
  playerId: string;
  displayName: string;
  emoteId: KittensEmoteId;
  sentAtMs: number;
  timestampMs: number;
}

export interface KittensCalloutEvent {
  seq: number;
  kind: string;
  label: string;
  accent?: string;
  actorId?: string;
}

export interface KittensActionLogEntry {
  seq: number;
  turn: number;
  actorId?: string;
  actorName?: string;
  kind: string;
  cardCode?: KittensCardCode;
  targetId?: string;
  text: string;
}

export interface KittensStanding {
  seatIndex: number;
  playerId: string;
  playerType: KittensPlayerType;
  displayName: string;
  username?: string;
  avatarUrl?: string;
  avatarSeed?: string;
  avatarId: KittensAvatarId;
  isAi: boolean;
  aiDifficulty?: KittensDifficulty;
  rank: number;
  finalRank: number;
  survived: boolean;
  eliminated: boolean;
  eliminatedBy?: string;
  defusesUsed: number;
  nopesPlayed: number;
  combosPlayed: number;
  cardsDrawn: number;
  eloBefore: number;
  eloAfter: number;
  eloDelta: number;
}

export interface KittensPlayerState {
  id: string;
  seatIndex: number;
  playerType: KittensPlayerType;
  playerId?: string | null;
  displayName: string;
  username?: string;
  avatarUrl?: string;
  avatarSeed?: string;
  avatarId: KittensAvatarId;
  isAi: boolean;
  aiDifficulty?: KittensDifficulty;
  hand: KittensCard[];
  cardCount: number;
  alive: boolean;
  eliminated: boolean;
  eliminatedOrder: number;
  eliminatedBy?: string;
  isBlind: boolean;
  defusesUsed: number;
  nopesPlayed: number;
  combosPlayed: number;
  cardsDrawn: number;
  initialElo?: number;
  matchesPlayed?: number;
}

export interface KittensMatchState {
  matchId: string;
  roomCode: string;
  mode: KittensMode;
  tableTheme: KittensTableTheme;
  turnTimeoutSec: number;
  nopeWindowMs: number;
  totalDeckSize: number;
  seed: number;
  rngState: number;
  phase: KittensPhase;
  turnNumber: number;
  direction: 1 | -1;
  currentPlayerIndex: number;
  currentPlayerId: string;
  pendingActorId: string;
  turnsRemaining: number;
  underAttack: boolean;
  drawPile: KittensCard[];
  drawPileCount: number;
  explodingRemaining: number;
  bombChancePct: number;
  topCardPublic: KittensCard | null;
  discardPile: KittensCard[];
  discardCount: number;
  topDiscard: KittensCard | null;
  pendingAction: KittensPendingAction | null;
  pendingFavor: KittensPendingFavor | null;
  pendingBombCard: KittensCard | null;
  pendingBombCode?: KittensCardCode;
  pendingBombActorId: string;
  pendingBombEndsTurn: boolean;
  pendingBuryCard: KittensCard | null;
  peekOwnerId: string;
  privatePeekCards: KittensCard[];
  playableCardIds: string[];
  eliminationCount: number;
  nopesPlayed: number;
  defusesUsed: number;
  winnerId: string | null;
  players: KittensPlayerState[];
  standings: KittensStanding[];
  actionLog: KittensActionLogEntry[];
  lastEmote: KittensEmoteEvent | null;
  lastCallout: KittensCalloutEvent | null;
  eventSeq: number;
  emoteSeq: number;
  calloutSeq: number;
}

export interface KittensActionPayload {
  action: KittensActionType;
  cardId?: string;
  cardIds?: string[];
  comboKind?: KittensComboKind;
  targetPlayerId?: string;
  requestedCode?: KittensCardCode;
  discardCardId?: string;
  insertIndex?: number;
  orderedCardIds?: string[];
  emoteId?: KittensEmoteId;
}

export interface KittensActionResult {
  ok: boolean;
  state: KittensMatchState;
  error?: string;
}

export interface KittensRoomSnapshot {
  id: string;
  roomCode: string;
  status: KittensRoomStatus;
  mode: KittensMode;
  tableTheme: KittensTableTheme;
  maxPlayers: KittensPlayerCount;
  aiDifficulty: KittensDifficulty;
  turnTimeoutSec: number;
  nopeWindowMs: number;
  hostActorId: string;
  myActorId: string | null;
  gameState: KittensMatchState | null;
  version: number;
}

export interface KittensConservationResult {
  valid: boolean;
  total: number;
  expected: number;
  uniqueCount: number;
  reason?: string;
}

export interface CreateKittensMatchOptions {
  matchId?: string;
  roomCode?: string;
  mode: KittensMode;
  playerCount: KittensPlayerCount;
  aiDifficulty: KittensDifficulty;
  tableTheme?: KittensTableTheme;
  avatarId?: KittensAvatarId;
  playerId?: string;
  playerName?: string;
  playerType?: 'user' | 'guest';
  turnTimeoutSec?: number;
  nopeWindowMs?: number;
  seed?: number;
}
