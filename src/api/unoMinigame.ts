import {
  getNativeStorageItem,
  setNativeStorageItem,
} from '../lib/nativeStorage';
import type { LanguageCode, ThemeMode, ThemePresetId } from '../types/models';
import { readStoredGuestToken } from './minigames';
import {
  API_ENDPOINTS,
  apiRequest,
  getApiBaseUrl,
  getNativeModulesRuntime,
} from './runtime';

export type UnoGameMode = 'classic' | 'party' | 'no_mercy';
export type UnoAvatarId = 'fox' | 'shiba' | 'oni' | 'panda' | 'cat' | 'owl';
export type UnoTableThemeId = 'emerald' | 'arcade' | 'obsidian' | 'royal';
export type UnoAiDifficulty = 'easy' | 'medium' | 'hard';
export type UnoTargetScore = 0 | 200 | 500;
export type UnoTurnTimeoutSec = 15 | 20 | 30;
export type UnoLeaderboardModeFilter = 'all' | UnoGameMode;

export type UnoPartyRuleFlagKey =
  | 'stackDraw2'
  | 'stackDraw4'
  | 'sevenZeroSwap'
  | 'jumpIn'
  | 'drawUntilPlayable'
  | 'wild4Challenge'
  | 'forcePlay';

export interface UnoRulesConfig {
  mode: UnoGameMode;
  stackDraw2: boolean;
  stackDraw4: boolean;
  crossTierStacking: boolean;
  sevenZeroSwap: boolean;
  jumpIn: boolean;
  drawUntilPlayable: boolean;
  wild4Challenge: boolean;
  forcePlay: boolean;
  mercyLimit: number;
  targetScore: UnoTargetScore;
  turnTimeoutSec: UnoTurnTimeoutSec;
}

export interface UnoModeOption {
  id: UnoGameMode;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  descVi: string;
  descEn: string;
  descJa: string;
  deckSize: 108 | 168;
  defaultTheme: UnoTableThemeId;
  accent: string;
}

export interface UnoTableThemeOption {
  id: UnoTableThemeId;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  tagVi: string;
  tagEn: string;
  tagJa: string;
  accent: string;
  feltPath: string;
}

export interface UnoAvatarOption {
  id: UnoAvatarId;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  accent: string;
  iconPath: string;
}

export interface UnoLeaderboardEntry {
  rank: number;
  playerType: 'user' | 'guest';
  playerId: string;
  displayName: string;
  username?: string | null;
  avatarUrl?: string | null;
  avatarSeed?: string | null;
  eloRating: number;
  peakElo: number;
  matchesPlayed: number;
  wins: number;
  losses: number;
  classicWins: number;
  partyWins: number;
  noMercyWins: number;
  unoCatches: number;
  mercyKos: number;
  bestRoundScore: number;
  totalPoints: number;
  currentStreak: number;
  bestStreak: number;
  lastPlayedAt?: string | null;
}

export interface UnoLeaderboardResponse {
  entries: UnoLeaderboardEntry[];
  myEntry: UnoLeaderboardEntry | null;
  total: number;
  mode: UnoLeaderboardModeFilter;
  limit: number;
  offset: number;
}

export interface UnoMatchHistoryItem {
  id: string;
  roomCode: string;
  mode: UnoGameMode;
  status: string;
  roundsPlayed: number;
  turnsPlayed: number;
  winnerName: string;
  winnerPlayerId: string;
  winningScore: number;
  durationSec: number;
  myRank: number;
  myScore: number;
  myEloDelta: number;
  won: boolean;
  mercyEliminated: boolean;
  finishedAt: string;
}

export interface UnoRoomPlayerSummary {
  id: string;
  seatIndex: number;
  playerType: 'user' | 'guest' | 'ai';
  playerId?: string | null;
  displayName: string;
  avatarId: UnoAvatarId;
  isAi: boolean;
  aiDifficulty?: UnoAiDifficulty;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
}

export interface UnoRoomSummary {
  id: string;
  code: string;
  mode: UnoGameMode;
  status: 'waiting' | 'playing' | 'finished';
  rules: UnoRulesConfig;
  maxPlayers: 2 | 3 | 4;
  tableTheme: UnoTableThemeId;
  aiDifficulty: UnoAiDifficulty;
  targetScore: UnoTargetScore;
  turnTimeoutSec: UnoTurnTimeoutSec;
  hostPlayerId: string;
  players: UnoRoomPlayerSummary[];
  gameState: Record<string, unknown> | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateUnoRoomPayload {
  mode: UnoGameMode;
  rules: UnoRulesConfig;
  maxPlayers: 2 | 3 | 4;
  tableTheme: UnoTableThemeId;
  avatarId: UnoAvatarId;
  isSoloAi?: boolean;
  aiCount?: number;
  aiDifficulty: UnoAiDifficulty;
  targetScore: UnoTargetScore;
  turnTimeoutSec: UnoTurnTimeoutSec;
}

export interface OpenUnoOverlayPayload {
  mode: UnoGameMode;
  rules: UnoRulesConfig;
  maxPlayers: 2 | 3 | 4;
  targetScore: UnoTargetScore;
  turnTimeoutSec: UnoTurnTimeoutSec;
  aiDifficulty: UnoAiDifficulty;
  tableTheme: UnoTableThemeId;
  avatarId: UnoAvatarId;
  isSoloAi: boolean;
  playerType: 'user' | 'guest';
  playerId: string;
  playerName: string;
  isGuest: boolean;
  accessToken?: string | null;
  guestToken?: string | null;
  apiBaseUrl: string;
  roomId?: string;
  roomCode?: string;
  myPlayerId?: string;
  initialState?: Record<string, unknown> | null;
  locale: LanguageCode;
  theme: ThemeMode;
  themePreset: ThemePresetId;
}

export interface UnoScoreUpdatedEvent {
  game: 'uno';
  mode?: UnoGameMode;
  won?: boolean;
  score?: number;
  eloDelta?: number;
  roundsPlayed?: number;
  unoCatches?: number;
  mercyKos?: number;
  isOfflineLocal?: boolean;
}

export interface LocalUnoStats {
  matchesPlayed: number;
  wins: number;
  classicWins: number;
  partyWins: number;
  noMercyWins: number;
  unoCatches: number;
  mercyKos: number;
  bestRoundScore: number;
  eloRating: number;
  currentStreak: number;
  bestStreak: number;
}

export const MINIGAME_UNO_LOCAL_STATS_KEY = 'cnc_minigame_uno_stats';

export const UNO_DEFAULT_RULES: Record<UnoGameMode, UnoRulesConfig> = {
  classic: {
    mode: 'classic', stackDraw2: false, stackDraw4: false, crossTierStacking: false,
    sevenZeroSwap: false, jumpIn: false, drawUntilPlayable: false, wild4Challenge: true,
    forcePlay: false, mercyLimit: 0, targetScore: 0, turnTimeoutSec: 20,
  },
  party: {
    mode: 'party', stackDraw2: true, stackDraw4: true, crossTierStacking: false,
    sevenZeroSwap: true, jumpIn: true, drawUntilPlayable: false, wild4Challenge: true,
    forcePlay: false, mercyLimit: 0, targetScore: 0, turnTimeoutSec: 20,
  },
  no_mercy: {
    mode: 'no_mercy', stackDraw2: true, stackDraw4: true, crossTierStacking: true,
    sevenZeroSwap: true, jumpIn: false, drawUntilPlayable: true, wild4Challenge: false,
    forcePlay: true, mercyLimit: 25, targetScore: 0, turnTimeoutSec: 20,
  },
};

export const UNO_MODE_OPTIONS: ReadonlyArray<UnoModeOption> = [
  {
    id: 'classic', nameVi: 'Classic Chuẩn', nameEn: 'Classic Official', nameJa: 'クラシック公式',
    descVi: 'Chuẩn Mattel 108 lá, tố cáo Wild +4 minh bạch',
    descEn: 'Official 108-card Mattel rules with Wild +4 bluff challenge',
    descJa: '公式108枚・ワイルド+4チャレンジ対応の王道ルール',
    deckSize: 108, defaultTheme: 'emerald', accent: '#059669',
  },
  {
    id: 'party', nameVi: 'Luật Nhà Party', nameEn: 'Party House Rules', nameJa: 'パーティールール',
    descVi: '108 lá tùy biến 7 luật nhà: cộng dồn, đổi bài 7-0, Jump-In',
    descEn: '108 cards with 7 toggleable house rules: stacking, 7-0 swap, Jump-In',
    descJa: '108枚・7種のハウスルールを自由にカスタム',
    deckSize: 108, defaultTheme: 'arcade', accent: '#2563eb',
  },
  {
    id: 'no_mercy', nameVi: 'No Mercy 168', nameEn: 'No Mercy Chaos', nameJa: 'ノーマーシー168',
    descVi: '168 lá cực gắt: +6/+10, bỏ hết cùng màu, 25 lá loại ngay',
    descEn: '168-card chaos: +6/+10 stacks, Discard All, instant KO at 25 cards',
    descJa: '168枚カオス: +6/+10重ね・25枚即脱落の限界バトル',
    deckSize: 168, defaultTheme: 'obsidian', accent: '#e11d48',
  },
];

export const UNO_TABLE_THEME_OPTIONS: ReadonlyArray<UnoTableThemeOption> = [
  {
    id: 'emerald', nameVi: 'Thảm Ngọc Lục', nameEn: 'Classic Emerald', nameJa: 'エメラルド卓',
    tagVi: 'Chuẩn sòng bài cổ điển', tagEn: 'Classic felt tabletop', tagJa: '王道クラシック卓',
    accent: '#047857', feltPath: './minigames/uno/felt_classic_emerald.webp',
  },
  {
    id: 'arcade', nameVi: 'Đấu Trường Neon', nameEn: 'Party Arcade', nameJa: 'アーケード卓',
    tagVi: 'Sôi động rực rỡ', tagEn: 'Vibrant arcade glow', tagJa: 'ポップなパーティー卓',
    accent: '#2563eb', feltPath: './minigames/uno/felt_party_arcade.webp',
  },
  {
    id: 'obsidian', nameVi: 'Hắc Diện Nộ Hỏa', nameEn: 'No Mercy Obsidian', nameJa: '黒曜カオス卓',
    tagVi: 'Khí chất No Mercy', tagEn: 'High-stakes obsidian', tagJa: 'ノーマーシー漆黒卓',
    accent: '#be123c', feltPath: './minigames/uno/felt_nomercy_obsidian.webp',
  },
  {
    id: 'royal', nameVi: 'Hoàng Gia Giải Đấu', nameEn: 'Royal Championship', nameJa: 'ロイヤル大会卓',
    tagVi: 'Đẳng cấp giải vô địch', tagEn: 'Championship velvet', tagJa: '王者トーナメント卓',
    accent: '#7c3aed', feltPath: './minigames/uno/felt_tournament_royal.webp',
  },
];

export const UNO_AVATAR_OPTIONS: ReadonlyArray<UnoAvatarOption> = [
  { id: 'fox', nameVi: 'Cáo Tinh Ranh', nameEn: 'Sly Fox', nameJa: 'キツネ', accent: '#ea580c', iconPath: './minigames/uno/avatar_chibi_fox.webp' },
  { id: 'shiba', nameVi: 'Shiba May Mắn', nameEn: 'Lucky Shiba', nameJa: 'シバ犬', accent: '#d97706', iconPath: './minigames/uno/avatar_chibi_shiba.webp' },
  { id: 'oni', nameVi: 'Tiểu Quỷ Đỏ', nameEn: 'Crimson Oni', nameJa: '赤鬼', accent: '#dc2626', iconPath: './minigames/uno/avatar_chibi_oni.webp' },
  { id: 'panda', nameVi: 'Gấu Trúc Zen', nameEn: 'Zen Panda', nameJa: 'パンダ', accent: '#059669', iconPath: './minigames/uno/avatar_chibi_panda.webp' },
  { id: 'cat', nameVi: 'Mèo Mũ Phù Thủy', nameEn: 'Mystic Cat', nameJa: 'まほう猫', accent: '#7c3aed', iconPath: './minigames/uno/avatar_chibi_cat.webp' },
  { id: 'owl', nameVi: 'Cú Chiến Thuật', nameEn: 'Tactician Owl', nameJa: 'フクロウ', accent: '#0284c7', iconPath: './minigames/uno/avatar_chibi_owl.webp' },
];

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

export function normalizeUnoMode(raw: unknown): UnoGameMode {
  const s = asString(raw).toLowerCase();
  if (s === 'party' || s === 'no_mercy') return s;
  return 'classic';
}

export function normalizeUnoAvatarId(raw: unknown): UnoAvatarId {
  const s = asString(raw).toLowerCase();
  if (s === 'fox' || s === 'shiba' || s === 'oni' || s === 'panda' || s === 'cat' || s === 'owl') {
    return s;
  }
  return 'fox';
}

export function normalizeUnoTableTheme(raw: unknown, modeFallback?: UnoGameMode): UnoTableThemeId {
  const s = asString(raw).toLowerCase();
  if (s === 'emerald' || s === 'arcade' || s === 'obsidian' || s === 'royal') {
    return s;
  }
  return getDefaultUnoThemeForMode(modeFallback ?? 'classic');
}

export function getDefaultUnoThemeForMode(mode: UnoGameMode): UnoTableThemeId {
  if (mode === 'party') return 'arcade';
  if (mode === 'no_mercy') return 'obsidian';
  return 'emerald';
}

export function normalizeUnoAiDifficulty(raw: unknown): UnoAiDifficulty {
  const s = asString(raw).toLowerCase();
  if (s === 'easy' || s === 'hard') return s;
  return 'medium';
}

export function normalizeUnoTargetScore(raw: unknown): UnoTargetScore {
  const n = asNumber(raw, 0);
  if (n === 200) return 200;
  if (n === 500) return 500;
  return 0;
}

export function normalizeUnoTurnTimeout(raw: unknown): UnoTurnTimeoutSec {
  const n = asNumber(raw, 20);
  if (n === 15) return 15;
  if (n === 30) return 30;
  return 20;
}

export function normalizeUnoRules(raw: unknown, modeHint?: UnoGameMode): UnoRulesConfig {
  const rec = asRecord(raw);
  const mode = normalizeUnoMode(rec?.mode ?? modeHint);
  const defaults = UNO_DEFAULT_RULES[mode];
  return {
    mode,
    stackDraw2: asBoolean(rec?.stackDraw2, defaults.stackDraw2),
    stackDraw4: asBoolean(rec?.stackDraw4, defaults.stackDraw4),
    crossTierStacking: asBoolean(rec?.crossTierStacking, defaults.crossTierStacking),
    sevenZeroSwap: asBoolean(rec?.sevenZeroSwap, defaults.sevenZeroSwap),
    jumpIn: asBoolean(rec?.jumpIn, defaults.jumpIn),
    drawUntilPlayable: asBoolean(rec?.drawUntilPlayable, defaults.drawUntilPlayable),
    wild4Challenge: asBoolean(rec?.wild4Challenge, defaults.wild4Challenge),
    forcePlay: asBoolean(rec?.forcePlay, defaults.forcePlay),
    mercyLimit: Math.max(0, Math.round(asNumber(rec?.mercyLimit, defaults.mercyLimit))),
    targetScore: normalizeUnoTargetScore(rec?.targetScore ?? defaults.targetScore),
    turnTimeoutSec: normalizeUnoTurnTimeout(rec?.turnTimeoutSec ?? defaults.turnTimeoutSec),
  };
}

function buildIdentityHeaders(guestToken?: string | null): Record<string, string> {
  const effective = guestToken !== undefined ? guestToken : readStoredGuestToken();
  const headers: Record<string, string> = {};
  if (effective && effective.trim().length > 0) {
    headers['X-Guest-Token'] = effective.trim();
  }
  return headers;
}

function normalizeUnoLeaderboardEntry(
  raw: unknown,
  fallbackRank: number,
): UnoLeaderboardEntry | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const playerType = rec.playerType === 'guest' ? 'guest' : 'user';
  return {
    rank: Math.max(1, asNumber(rec.rank, fallbackRank)),
    playerType,
    playerId: asString(rec.playerId || rec.id),
    displayName: asString(rec.displayName || rec.username, 'UNO Player'),
    username: asString(rec.username) || null,
    avatarUrl: asString(rec.avatarUrl) || null,
    avatarSeed: asString(rec.avatarSeed) || null,
    eloRating: asNumber(rec.eloRating ?? rec.elo, 1200),
    peakElo: asNumber(rec.peakElo ?? rec.eloRating ?? rec.elo, 1200),
    matchesPlayed: Math.max(0, asNumber(rec.matchesPlayed ?? rec.gamesPlayed, 0)),
    wins: Math.max(0, asNumber(rec.wins, 0)),
    losses: Math.max(0, asNumber(rec.losses, 0)),
    classicWins: Math.max(0, asNumber(rec.classicWins, 0)),
    partyWins: Math.max(0, asNumber(rec.partyWins, 0)),
    noMercyWins: Math.max(0, asNumber(rec.noMercyWins, 0)),
    unoCatches: Math.max(0, asNumber(rec.unoCatches, 0)),
    mercyKos: Math.max(0, asNumber(rec.mercyKos, 0)),
    bestRoundScore: Math.max(0, asNumber(rec.bestRoundScore ?? rec.bestScore, 0)),
    totalPoints: Math.max(0, asNumber(rec.totalPoints, 0)),
    currentStreak: Math.max(0, asNumber(rec.currentStreak, 0)),
    bestStreak: Math.max(0, asNumber(rec.bestStreak, 0)),
    lastPlayedAt: asString(rec.lastPlayedAt) || null,
  };
}

function normalizeUnoHistoryItem(raw: unknown): UnoMatchHistoryItem | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const id = asString(rec.id || rec.matchId);
  if (!id) return null;
  const myRank = Math.max(1, asNumber(rec.myRank ?? rec.finalRank, 1));
  return {
    id,
    roomCode: asString(rec.roomCode, id.slice(0, 6).toUpperCase()),
    mode: normalizeUnoMode(rec.mode),
    status: asString(rec.status, 'finished'),
    roundsPlayed: Math.max(1, asNumber(rec.roundsPlayed, 1)),
    turnsPlayed: Math.max(0, asNumber(rec.turnsPlayed, 0)),
    winnerName: asString(rec.winnerName, 'UNO Winner'),
    winnerPlayerId: asString(rec.winnerPlayerId),
    winningScore: Math.max(0, asNumber(rec.winningScore, 0)),
    durationSec: Math.max(0, asNumber(rec.durationSec, 0)),
    myRank,
    myScore: Math.max(0, asNumber(rec.myScore ?? rec.finalScore, 0)),
    myEloDelta: asNumber(rec.myEloDelta ?? rec.eloDelta, 0),
    won: typeof rec.won === 'boolean' ? rec.won : myRank === 1,
    mercyEliminated: asBoolean(rec.mercyEliminated, false),
    finishedAt: asString(rec.finishedAt || rec.createdAt, new Date().toISOString()),
  };
}

function normalizeUnoRoom(raw: unknown): UnoRoomSummary | null {
  const root = asRecord(raw);
  if (!root) return null;
  const rec = asRecord(root.room) ?? root;
  const id = asString(rec.id || rec.roomId);
  const code = asString(rec.code || rec.roomCode);
  if (!id && !code) return null;

  const mode = normalizeUnoMode(rec.mode);
  const rules = normalizeUnoRules(rec.rules, mode);
  const rawStatus = asString(rec.status);
  const status: 'waiting' | 'playing' | 'finished' =
    rawStatus === 'playing' || rawStatus === 'finished' ? rawStatus : 'waiting';
  const rawMax = asNumber(rec.maxPlayers, 4);
  const maxPlayers: 2 | 3 | 4 = rawMax <= 2 ? 2 : rawMax === 3 ? 3 : 4;
  const aiDifficulty = normalizeUnoAiDifficulty(rec.aiDifficulty ?? rec.botDifficulty);
  const targetScore = normalizeUnoTargetScore(rec.targetScore ?? rules.targetScore);
  const turnTimeoutSec = normalizeUnoTurnTimeout(rec.turnTimeoutSec ?? rules.turnTimeoutSec);
  const tableTheme = normalizeUnoTableTheme(rec.tableTheme, mode);

  const rawPlayers = Array.isArray(rec.players) ? rec.players : [];
  const players: UnoRoomPlayerSummary[] = [];
  for (let i = 0; i < rawPlayers.length; i += 1) {
    const p = asRecord(rawPlayers[i]);
    if (!p) continue;
    const rawType = asString(p.playerType).toLowerCase();
    const isAi = asBoolean(p.isAi, rawType === 'ai' || rawType === 'bot');
    const playerType: 'user' | 'guest' | 'ai' = isAi
      ? 'ai'
      : rawType === 'guest'
        ? 'guest'
        : 'user';
    players.push({
      id: asString(p.id, `seat-${i}`),
      seatIndex: Math.max(0, asNumber(p.seatIndex, i)),
      playerType,
      playerId: asString(p.playerId) || null,
      displayName: asString(p.displayName, `Seat ${i + 1}`),
      avatarId: normalizeUnoAvatarId(p.avatarId),
      isAi,
      aiDifficulty: isAi ? normalizeUnoAiDifficulty(p.aiDifficulty ?? aiDifficulty) : undefined,
      isHost: asBoolean(p.isHost, i === 0),
      ready: asBoolean(p.ready, true),
      connected: asBoolean(p.connected, true),
    });
  }

  const now = new Date().toISOString();
  return {
    id: id || code,
    code: code || id.slice(0, 6).toUpperCase(),
    mode,
    status,
    rules: { ...rules, targetScore, turnTimeoutSec },
    maxPlayers,
    tableTheme,
    aiDifficulty,
    targetScore,
    turnTimeoutSec,
    hostPlayerId: asString(rec.hostActorId || rec.hostPlayerId),
    players,
    gameState: asRecord(rec.gameState ?? root.gameState ?? root.state),
    version: asNumber(rec.version, 1),
    createdAt: asString(rec.createdAt, now),
    updatedAt: asString(rec.updatedAt, now),
  };
}

function defaultLocalUnoStats(): LocalUnoStats {
  return {
    matchesPlayed: 0,
    wins: 0,
    classicWins: 0,
    partyWins: 0,
    noMercyWins: 0,
    unoCatches: 0,
    mercyKos: 0,
    bestRoundScore: 0,
    eloRating: 1200,
    currentStreak: 0,
    bestStreak: 0,
  };
}

export function readLocalUnoStats(): LocalUnoStats {
  'background only';
  const raw = getNativeStorageItem(MINIGAME_UNO_LOCAL_STATS_KEY);
  if (!raw) return defaultLocalUnoStats();
  try {
    const rec = asRecord(JSON.parse(raw));
    return {
      matchesPlayed: asNumber(rec?.matchesPlayed, 0),
      wins: asNumber(rec?.wins, 0),
      classicWins: asNumber(rec?.classicWins, 0),
      partyWins: asNumber(rec?.partyWins, 0),
      noMercyWins: asNumber(rec?.noMercyWins, 0),
      unoCatches: asNumber(rec?.unoCatches, 0),
      mercyKos: asNumber(rec?.mercyKos, 0),
      bestRoundScore: asNumber(rec?.bestRoundScore, 0),
      eloRating: asNumber(rec?.eloRating, 1200),
      currentStreak: asNumber(rec?.currentStreak, 0),
      bestStreak: asNumber(rec?.bestStreak, 0),
    };
  } catch {
    return defaultLocalUnoStats();
  }
}

export function recordLocalUnoResult(evt: Partial<UnoScoreUpdatedEvent>): LocalUnoStats {
  'background only';
  const prev = readLocalUnoStats();
  const won = Boolean(evt.won);
  const mode = normalizeUnoMode(evt.mode);
  const delta =
    typeof evt.eloDelta === 'number' && Number.isFinite(evt.eloDelta)
      ? Math.round(evt.eloDelta)
      : won
        ? 24
        : -12;
  const nextStreak = won ? prev.currentStreak + 1 : 0;
  const next: LocalUnoStats = {
    matchesPlayed: prev.matchesPlayed + 1,
    wins: prev.wins + (won ? 1 : 0),
    classicWins: prev.classicWins + (won && mode === 'classic' ? 1 : 0),
    partyWins: prev.partyWins + (won && mode === 'party' ? 1 : 0),
    noMercyWins: prev.noMercyWins + (won && mode === 'no_mercy' ? 1 : 0),
    unoCatches: prev.unoCatches + Math.max(0, Math.round(asNumber(evt.unoCatches, 0))),
    mercyKos: prev.mercyKos + Math.max(0, Math.round(asNumber(evt.mercyKos, 0))),
    bestRoundScore: Math.max(prev.bestRoundScore, Math.round(asNumber(evt.score, 0))),
    eloRating: Math.max(100, prev.eloRating + delta),
    currentStreak: nextStreak,
    bestStreak: Math.max(prev.bestStreak, nextStreak),
  };
  setNativeStorageItem(MINIGAME_UNO_LOCAL_STATS_KEY, JSON.stringify(next));
  return next;
}

export interface FetchUnoLeaderboardParams {
  mode?: UnoLeaderboardModeFilter;
  search?: string;
  limit?: number;
  offset?: number;
  authToken?: string | null;
  guestToken?: string | null;
}

export async function getUnoLeaderboard(
  params: FetchUnoLeaderboardParams = {},
): Promise<UnoLeaderboardResponse> {
  'background only';
  const mode = params.mode ?? 'all';
  const limit = params.limit ?? 20;
  const offset = params.offset ?? 0;
  const parts = [`limit=${limit}`, `offset=${offset}`];
  if (mode !== 'all') parts.push(`mode=${encodeURIComponent(mode)}`);
  if (params.search?.trim()) parts.push(`search=${encodeURIComponent(params.search.trim())}`);

  const raw = await apiRequest<unknown>(
    `${API_ENDPOINTS.MINIGAMES}/uno/leaderboard?${parts.join('&')}`,
    {
      method: 'GET',
      token: params.authToken,
      headers: buildIdentityHeaders(params.guestToken),
      timeoutMs: 10_000,
    },
  );
  const rec = asRecord(raw);
  const rawEntries = Array.isArray(rec?.entries)
    ? rec.entries
    : Array.isArray(rec?.leaderboard)
      ? rec.leaderboard
      : [];
  const entries: UnoLeaderboardEntry[] = [];
  for (let i = 0; i < rawEntries.length; i += 1) {
    const entry = normalizeUnoLeaderboardEntry(rawEntries[i], offset + i + 1);
    if (entry) entries.push(entry);
  }
  const myEntry = normalizeUnoLeaderboardEntry(rec?.myEntry ?? rec?.self ?? null, 0);
  return {
    entries,
    myEntry,
    total: asNumber(rec?.total, entries.length),
    mode,
    limit,
    offset,
  };
}

export async function getUnoHistory(
  params: { limit?: number; authToken?: string | null; guestToken?: string | null } = {},
): Promise<UnoMatchHistoryItem[]> {
  'background only';
  const limit = params.limit ?? 10;
  const raw = await apiRequest<unknown>(
    `${API_ENDPOINTS.MINIGAMES}/uno/history?limit=${limit}`,
    {
      method: 'GET',
      token: params.authToken,
      headers: buildIdentityHeaders(params.guestToken),
      timeoutMs: 8_000,
    },
  );
  const rec = asRecord(raw);
  const arr = Array.isArray(rec?.matches)
    ? rec.matches
    : Array.isArray(rec?.history)
      ? rec.history
      : Array.isArray(raw)
        ? raw
        : [];
  const items: UnoMatchHistoryItem[] = [];
  for (const item of arr) {
    const normalized = normalizeUnoHistoryItem(item);
    if (normalized) items.push(normalized);
  }
  return items;
}

export async function listUnoRooms(
  authToken?: string | null,
  guestToken?: string | null,
): Promise<UnoRoomSummary[]> {
  'background only';
  const raw = await apiRequest<unknown>(`${API_ENDPOINTS.MINIGAMES}/uno/rooms`, {
    method: 'GET',
    token: authToken,
    headers: buildIdentityHeaders(guestToken),
    timeoutMs: 8_000,
  });
  const rec = asRecord(raw);
  const arr = Array.isArray(rec?.rooms) ? rec.rooms : Array.isArray(raw) ? raw : [];
  const rooms: UnoRoomSummary[] = [];
  for (const item of arr) {
    const room = normalizeUnoRoom(item);
    if (room) rooms.push(room);
  }
  return rooms;
}

async function unoRoomRequest(
  suffix: string,
  method: 'GET' | 'POST',
  body: Record<string, unknown> | undefined,
  authToken: string | null | undefined,
  guestToken: string | null | undefined,
  timeoutMs: number,
  errorMsg: string,
): Promise<UnoRoomSummary> {
  'background only';
  const raw = await apiRequest<unknown>(`${API_ENDPOINTS.MINIGAMES}/uno/rooms${suffix}`, {
    method,
    token: authToken,
    headers: buildIdentityHeaders(guestToken),
    ...(body !== undefined ? { body } : {}),
    timeoutMs,
  });
  const room = normalizeUnoRoom(raw);
  if (!room) throw new Error(errorMsg);
  return room;
}

export async function createUnoRoom(
  payload: CreateUnoRoomPayload,
  authToken?: string | null,
  guestToken?: string | null,
): Promise<UnoRoomSummary> {
  return unoRoomRequest(
    '',
    'POST',
    payload as unknown as Record<string, unknown>,
    authToken,
    guestToken,
    10_000,
    'Invalid UNO room response',
  );
}

export async function getUnoRoom(
  roomIdOrCode: string,
  authToken?: string | null,
  guestToken?: string | null,
): Promise<UnoRoomSummary> {
  return unoRoomRequest(
    `/${encodeURIComponent(roomIdOrCode.trim())}`,
    'GET',
    undefined,
    authToken,
    guestToken,
    8_000,
    'UNO room not found',
  );
}

export async function joinUnoRoom(
  roomIdOrCode: string,
  payload: { avatarId?: UnoAvatarId } = {},
  authToken?: string | null,
  guestToken?: string | null,
): Promise<UnoRoomSummary> {
  return unoRoomRequest(
    `/${encodeURIComponent(roomIdOrCode.trim())}/join`,
    'POST',
    payload,
    authToken,
    guestToken,
    10_000,
    'Failed to join UNO room',
  );
}

export async function updateUnoRoomConfig(
  roomId: string,
  payload: {
    mode?: UnoGameMode;
    rules?: Partial<UnoRulesConfig>;
    tableTheme?: UnoTableThemeId;
    avatarId?: UnoAvatarId;
    aiDifficulty?: UnoAiDifficulty;
    ready?: boolean;
  },
  authToken?: string | null,
  guestToken?: string | null,
): Promise<UnoRoomSummary> {
  return unoRoomRequest(
    `/${encodeURIComponent(roomId.trim())}/config`,
    'POST',
    payload,
    authToken,
    guestToken,
    8_000,
    'Failed to update UNO room config',
  );
}

export async function startUnoRoom(
  roomId: string,
  authToken?: string | null,
  guestToken?: string | null,
  fillAi = true,
): Promise<UnoRoomSummary> {
  return unoRoomRequest(
    `/${encodeURIComponent(roomId.trim())}/start`,
    'POST',
    { fillAi },
    authToken,
    guestToken,
    10_000,
    'Failed to start UNO room',
  );
}

export async function leaveUnoRoom(
  roomId: string,
  authToken?: string | null,
  guestToken?: string | null,
): Promise<void> {
  'background only';
  await apiRequest<unknown>(
    `${API_ENDPOINTS.MINIGAMES}/uno/rooms/${encodeURIComponent(roomId.trim())}/leave`,
    {
      method: 'POST',
      token: authToken,
      headers: buildIdentityHeaders(guestToken),
      body: {},
      timeoutMs: 6_000,
    },
  );
}

export function openUnoOverlay(
  payload: Omit<OpenUnoOverlayPayload, 'apiBaseUrl'> & { apiBaseUrl?: string },
): Promise<{ ok: boolean; error?: string }> {
  'background only';
  return new Promise((resolve) => {
    try {
      const bridge = getNativeModulesRuntime()?.bridge;
      if (!bridge || typeof bridge.call !== 'function') {
        resolve({ ok: false, error: 'bridge_unavailable' });
        return;
      }
      const fullPayload: OpenUnoOverlayPayload = {
        ...payload,
        apiBaseUrl: payload.apiBaseUrl ?? getApiBaseUrl(),
      };
      bridge.call(
        'minigame.openUno',
        fullPayload as unknown as Record<string, unknown>,
        (raw: unknown) => {
          const first = Array.isArray(raw) ? raw[0] : raw;
          const rec = asRecord(first);
          if (rec && rec.ok === false) {
            resolve({ ok: false, error: asString(rec.error, 'open_failed') });
            return;
          }
          resolve({ ok: true });
        },
      );
    } catch {
      resolve({ ok: false, error: 'bridge_error' });
    }
  });
}
