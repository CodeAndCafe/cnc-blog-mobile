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

export type KittensGameMode = 'classic' | 'imploding' | 'chaos';
export type KittensTableThemeId = 'cat_cafe' | 'neon_lab' | 'bomb_bunker';
export type KittensAvatarId = 'bomber' | 'defuser' | 'ninja' | 'wizard' | 'taco' | 'king';
export type KittensAiDifficulty = 'easy' | 'medium' | 'hard';
export type KittensPlayerCount = 2 | 3 | 4 | 5;
export type KittensTurnTimeoutSec = 15 | 20 | 30;
export type KittensLeaderboardModeFilter = 'all' | KittensGameMode;

export interface KittensModeOption {
  id: KittensGameMode;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  descVi: string;
  descEn: string;
  descJa: string;
  deckSize: 56 | 75 | 89;
  defaultTheme: KittensTableThemeId;
  accent: string;
}

export interface KittensTableThemeOption {
  id: KittensTableThemeId;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  tagVi: string;
  tagEn: string;
  tagJa: string;
  accent: string;
  feltPath: string;
}

export interface KittensAvatarOption {
  id: KittensAvatarId;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  accent: string;
  iconPath: string;
}

export interface KittensLeaderboardEntry {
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
  implodingWins: number;
  chaosWins: number;
  defusesUsed: number;
  nopesPlayed: number;
  combosPlayed: number;
  currentStreak: number;
  bestStreak: number;
  lastPlayedAt?: string | null;
}

export interface KittensLeaderboardResponse {
  entries: KittensLeaderboardEntry[];
  myEntry: KittensLeaderboardEntry | null;
  total: number;
  mode: KittensLeaderboardModeFilter;
  limit: number;
  offset: number;
}

export interface KittensMatchHistoryItem {
  id: string;
  roomCode: string;
  mode: KittensGameMode;
  status: string;
  turnsPlayed: number;
  nopesPlayed: number;
  defusesUsed: number;
  winnerName: string;
  winnerPlayerId: string;
  durationSec: number;
  myRank: number;
  survived: boolean;
  myDefusesUsed: number;
  myNopesPlayed: number;
  myCombosPlayed: number;
  eliminatedBy: string;
  myEloDelta: number;
  won: boolean;
  finishedAt: string;
}

export interface KittensRoomPlayerSummary {
  id: string;
  seatIndex: number;
  playerType: 'user' | 'guest' | 'ai';
  playerId?: string | null;
  displayName: string;
  avatarId: KittensAvatarId;
  isAi: boolean;
  aiDifficulty?: KittensAiDifficulty;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
}

export interface KittensRoomSummary {
  id: string;
  code: string;
  mode: KittensGameMode;
  status: 'waiting' | 'playing' | 'finished';
  maxPlayers: KittensPlayerCount;
  tableTheme: KittensTableThemeId;
  aiDifficulty: KittensAiDifficulty;
  turnTimeoutSec: KittensTurnTimeoutSec;
  nopeWindowMs: number;
  hostPlayerId: string;
  players: KittensRoomPlayerSummary[];
  gameState: Record<string, unknown> | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateKittensRoomPayload {
  mode: KittensGameMode;
  maxPlayers: KittensPlayerCount;
  tableTheme: KittensTableThemeId;
  avatarId: KittensAvatarId;
  isSoloAi?: boolean;
  aiCount?: number;
  aiDifficulty: KittensAiDifficulty;
  turnTimeoutSec: KittensTurnTimeoutSec;
}

export interface OpenKittensOverlayPayload {
  mode: KittensGameMode;
  maxPlayers: KittensPlayerCount;
  turnTimeoutSec: KittensTurnTimeoutSec;
  nopeWindowMs: number;
  aiDifficulty: KittensAiDifficulty;
  tableTheme: KittensTableThemeId;
  avatarId: KittensAvatarId;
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

export interface KittensScoreUpdatedEvent {
  game: 'kittens';
  mode?: KittensGameMode;
  won?: boolean;
  survived?: boolean;
  myRank?: number;
  eloDelta?: number;
  defusesUsed?: number;
  nopesPlayed?: number;
  combosPlayed?: number;
  cardsDrawn?: number;
  isOfflineLocal?: boolean;
}

export interface LocalKittensStats {
  matchesPlayed: number;
  wins: number;
  classicWins: number;
  implodingWins: number;
  chaosWins: number;
  defusesUsed: number;
  nopesPlayed: number;
  combosPlayed: number;
  eloRating: number;
  currentStreak: number;
  bestStreak: number;
}

export const MINIGAME_KITTENS_LOCAL_STATS_KEY = 'cnc_minigame_kittens_stats';
export const KITTENS_DEFAULT_NOPE_WINDOW_MS = 4000;

export const KITTENS_MODE_OPTIONS: ReadonlyArray<KittensModeOption> = [
  {
    id: 'classic', nameVi: 'Bản Gốc 56 Lá', nameEn: 'Base Original', nameJa: 'クラシック公式',
    descVi: 'Mèo Nổ kinh điển 2-5 người: Gỡ Bom, Nope chồng lệnh, Combo 2/3/5 lá',
    descEn: 'Official 2-5P deck: Defuse, stackable Nope wars, 2/3/5-card combos',
    descJa: '公式2-5人戦: 解除・Nope連打・2/3/5枚コンボの王道ルール',
    deckSize: 56, defaultTheme: 'cat_cafe', accent: '#ea580c',
  },
  {
    id: 'imploding', nameVi: 'Mèo Tự Hủy', nameEn: 'Imploding Kittens', nameJa: 'インプローディング',
    descVi: 'Thêm Mèo Tự Hủy 2 pha không thể gỡ, Đảo Chiều, Rút Đáy, Mèo Hoang, Sửa Tương Lai',
    descEn: 'Adds unavoidable Imploding Kitten, Reverse, Draw Bottom, Feral Cat, Alter Future',
    descJa: '解除不可の自爆ねこ・リバース・底引き・野生ねこ・未来改変を追加',
    deckSize: 75, defaultTheme: 'neon_lab', accent: '#7c3aed',
  },
  {
    id: 'chaos', nameVi: 'Hỗn Chiến Pro', nameEn: 'Streaking & Chaos Pro', nameJa: 'カオスプロ完全版',
    descVi: 'Full bộ bài: Streaking ôm bom, Siêu Bỏ Lượt, Chôn Bài, Bom Nguyên Tử, Lời Nguyền Mù Bài',
    descEn: 'Full arsenal: Streaking Kitten, Super Skip, Bury, Catomic Bomb, Blind Hand curse',
    descJa: '全収録: ストリーキング・超スキップ・埋葬・核ボム・目隠し呪い',
    deckSize: 89, defaultTheme: 'bomb_bunker', accent: '#e11d48',
  },
];

export const KITTENS_TABLE_THEME_OPTIONS: ReadonlyArray<KittensTableThemeOption> = [
  {
    id: 'cat_cafe', nameVi: 'Quán Cà Phê Mèo', nameEn: 'Cat Cafe Lounge', nameJa: '猫カフェ卓',
    tagVi: 'Ấm cúng kiểu Classic', tagEn: 'Warm classic felt', tagJa: '温かな王道卓',
    accent: '#ea580c', feltPath: './minigames/kittens/table_cat_cafe.webp',
  },
  {
    id: 'neon_lab', nameVi: 'Phòng Thí Nghiệm Neon', nameEn: 'Neon Cyber Lab', nameJa: 'ネオン実験室',
    tagVi: 'Tím điện tử Imploding', tagEn: 'Imploding cyber glow', tagJa: '電脳サイバー卓',
    accent: '#7c3aed', feltPath: './minigames/kittens/table_neon_lab.webp',
  },
  {
    id: 'bomb_bunker', nameVi: 'Hầm Bom Chiến Thuật', nameEn: 'Tactical Bomb Bunker', nameJa: '戦術バンカー卓',
    tagVi: 'Căng thẳng cấp Chaos', tagEn: 'High-voltage chaos', tagJa: '緊張のカオス卓',
    accent: '#e11d48', feltPath: './minigames/kittens/table_bomb_bunker.webp',
  },
];

export const KITTENS_AVATAR_OPTIONS: ReadonlyArray<KittensAvatarOption> = [
  { id: 'bomber', nameVi: 'Mèo Phá Bom', nameEn: 'Bomber Cat', nameJa: 'ボマー猫', accent: '#e11d48', iconPath: './minigames/kittens/avatar_cat_bomber.webp' },
  { id: 'defuser', nameVi: 'Mèo Công Binh', nameEn: 'Defuser Cat', nameJa: '解除班猫', accent: '#059669', iconPath: './minigames/kittens/avatar_cat_defuser.webp' },
  { id: 'ninja', nameVi: 'Mèo Ninja', nameEn: 'Ninja Cat', nameJa: 'ニンジャ猫', accent: '#4f46e5', iconPath: './minigames/kittens/avatar_cat_ninja.webp' },
  { id: 'wizard', nameVi: 'Mèo Tiên Tri', nameEn: 'Wizard Cat', nameJa: '予言猫', accent: '#7c3aed', iconPath: './minigames/kittens/avatar_cat_wizard.webp' },
  { id: 'taco', nameVi: 'Mèo Tacocat', nameEn: 'Tacocat', nameJa: 'タコキャット', accent: '#ea580c', iconPath: './minigames/kittens/avatar_cat_taco.webp' },
  { id: 'king', nameVi: 'Hoàng Thượng', nameEn: 'King Cat', nameJa: 'キング猫', accent: '#eab308', iconPath: './minigames/kittens/avatar_cat_king.webp' },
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

export function normalizeKittensMode(raw: unknown): KittensGameMode {
  const s = asString(raw).toLowerCase();
  if (s === 'imploding' || s === 'chaos') return s;
  return 'classic';
}

export function normalizeKittensAvatarId(raw: unknown): KittensAvatarId {
  const s = asString(raw).toLowerCase();
  if (
    s === 'bomber' ||
    s === 'defuser' ||
    s === 'ninja' ||
    s === 'wizard' ||
    s === 'taco' ||
    s === 'king'
  ) {
    return s;
  }
  return 'bomber';
}

export function getDefaultKittensThemeForMode(mode: KittensGameMode): KittensTableThemeId {
  if (mode === 'imploding') return 'neon_lab';
  if (mode === 'chaos') return 'bomb_bunker';
  return 'cat_cafe';
}

export function normalizeKittensTableTheme(
  raw: unknown,
  modeFallback?: KittensGameMode,
): KittensTableThemeId {
  const s = asString(raw).toLowerCase();
  if (s === 'cat_cafe' || s === 'neon_lab' || s === 'bomb_bunker') {
    return s;
  }
  return getDefaultKittensThemeForMode(modeFallback ?? 'classic');
}

export function normalizeKittensAiDifficulty(raw: unknown): KittensAiDifficulty {
  const s = asString(raw).toLowerCase();
  if (s === 'easy' || s === 'hard') return s;
  return 'medium';
}

export function normalizeKittensMaxPlayers(raw: unknown): KittensPlayerCount {
  const n = Math.round(asNumber(raw, 4));
  if (n <= 2) return 2;
  if (n === 3) return 3;
  if (n >= 5) return 5;
  return 4;
}

export function normalizeKittensTurnTimeout(raw: unknown): KittensTurnTimeoutSec {
  const n = asNumber(raw, 20);
  if (n === 15) return 15;
  if (n === 30) return 30;
  return 20;
}

function buildIdentityHeaders(guestToken?: string | null): Record<string, string> {
  const effective = guestToken !== undefined ? guestToken : readStoredGuestToken();
  const headers: Record<string, string> = {};
  if (effective && effective.trim().length > 0) {
    headers['X-Guest-Token'] = effective.trim();
  }
  return headers;
}

function normalizeKittensLeaderboardEntry(
  raw: unknown,
  fallbackRank: number,
): KittensLeaderboardEntry | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const playerType = rec.playerType === 'guest' ? 'guest' : 'user';
  return {
    rank: Math.max(1, asNumber(rec.rank, fallbackRank)),
    playerType,
    playerId: asString(rec.playerId || rec.id),
    displayName: asString(rec.displayName || rec.username, 'Kittens Player'),
    username: asString(rec.username) || null,
    avatarUrl: asString(rec.avatarUrl) || null,
    avatarSeed: asString(rec.avatarSeed) || null,
    eloRating: asNumber(rec.eloRating ?? rec.elo, 1200),
    peakElo: asNumber(rec.peakElo ?? rec.eloRating ?? rec.elo, 1200),
    matchesPlayed: Math.max(0, asNumber(rec.matchesPlayed ?? rec.gamesPlayed, 0)),
    wins: Math.max(0, asNumber(rec.wins, 0)),
    losses: Math.max(0, asNumber(rec.losses, 0)),
    classicWins: Math.max(0, asNumber(rec.classicWins, 0)),
    implodingWins: Math.max(0, asNumber(rec.implodingWins, 0)),
    chaosWins: Math.max(0, asNumber(rec.chaosWins, 0)),
    defusesUsed: Math.max(0, asNumber(rec.defusesUsed, 0)),
    nopesPlayed: Math.max(0, asNumber(rec.nopesPlayed, 0)),
    combosPlayed: Math.max(0, asNumber(rec.combosPlayed, 0)),
    currentStreak: Math.max(0, asNumber(rec.currentStreak, 0)),
    bestStreak: Math.max(0, asNumber(rec.bestStreak, 0)),
    lastPlayedAt: asString(rec.lastPlayedAt) || null,
  };
}

function normalizeKittensHistoryItem(raw: unknown): KittensMatchHistoryItem | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const id = asString(rec.id || rec.matchId);
  if (!id) return null;
  const myRank = Math.max(1, asNumber(rec.myRank ?? rec.finalRank, 1));
  const won = typeof rec.won === 'boolean' ? rec.won : myRank === 1;
  return {
    id,
    roomCode: asString(rec.roomCode, id.slice(0, 6).toUpperCase()),
    mode: normalizeKittensMode(rec.mode),
    status: asString(rec.status, 'finished'),
    turnsPlayed: Math.max(0, asNumber(rec.turnsPlayed, 0)),
    nopesPlayed: Math.max(0, asNumber(rec.nopesPlayed, 0)),
    defusesUsed: Math.max(0, asNumber(rec.defusesUsed, 0)),
    winnerName: asString(rec.winnerName, 'Survivor'),
    winnerPlayerId: asString(rec.winnerPlayerId),
    durationSec: Math.max(0, asNumber(rec.durationSec, 0)),
    myRank,
    survived: typeof rec.survived === 'boolean' ? rec.survived : won,
    myDefusesUsed: Math.max(0, asNumber(rec.myDefusesUsed ?? rec.defusesUsed, 0)),
    myNopesPlayed: Math.max(0, asNumber(rec.myNopesPlayed ?? rec.nopesPlayed, 0)),
    myCombosPlayed: Math.max(0, asNumber(rec.myCombosPlayed ?? rec.combosPlayed, 0)),
    eliminatedBy: asString(rec.eliminatedBy),
    myEloDelta: asNumber(rec.myEloDelta ?? rec.eloDelta, 0),
    won,
    finishedAt: asString(rec.finishedAt || rec.createdAt, new Date().toISOString()),
  };
}

function normalizeKittensRoom(raw: unknown): KittensRoomSummary | null {
  const root = asRecord(raw);
  if (!root) return null;
  const rec = asRecord(root.room) ?? root;
  const id = asString(rec.id || rec.roomId);
  const code = asString(rec.code || rec.roomCode);
  if (!id && !code) return null;

  const mode = normalizeKittensMode(rec.mode);
  const rawStatus = asString(rec.status);
  const status: 'waiting' | 'playing' | 'finished' =
    rawStatus === 'playing' || rawStatus === 'finished' ? rawStatus : 'waiting';
  const maxPlayers = normalizeKittensMaxPlayers(rec.maxPlayers);
  const aiDifficulty = normalizeKittensAiDifficulty(rec.aiDifficulty ?? rec.botDifficulty);
  const turnTimeoutSec = normalizeKittensTurnTimeout(rec.turnTimeoutSec);
  const nopeWindowMs = Math.max(
    1500,
    Math.min(10000, Math.round(asNumber(rec.nopeWindowMs, KITTENS_DEFAULT_NOPE_WINDOW_MS))),
  );
  const tableTheme = normalizeKittensTableTheme(rec.tableTheme, mode);

  const rawPlayers = Array.isArray(rec.players) ? rec.players : [];
  const players: KittensRoomPlayerSummary[] = [];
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
      avatarId: normalizeKittensAvatarId(p.avatarId),
      isAi,
      aiDifficulty: isAi ? normalizeKittensAiDifficulty(p.aiDifficulty ?? aiDifficulty) : undefined,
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
    maxPlayers,
    tableTheme,
    aiDifficulty,
    turnTimeoutSec,
    nopeWindowMs,
    hostPlayerId: asString(rec.hostActorId || rec.hostPlayerId),
    players,
    gameState: asRecord(rec.gameState ?? root.gameState ?? root.state),
    version: asNumber(rec.version, 1),
    createdAt: asString(rec.createdAt, now),
    updatedAt: asString(rec.updatedAt, now),
  };
}

function defaultLocalKittensStats(): LocalKittensStats {
  return {
    matchesPlayed: 0,
    wins: 0,
    classicWins: 0,
    implodingWins: 0,
    chaosWins: 0,
    defusesUsed: 0,
    nopesPlayed: 0,
    combosPlayed: 0,
    eloRating: 1200,
    currentStreak: 0,
    bestStreak: 0,
  };
}

export function readLocalKittensStats(): LocalKittensStats {
  'background only';
  const raw = getNativeStorageItem(MINIGAME_KITTENS_LOCAL_STATS_KEY);
  if (!raw) return defaultLocalKittensStats();
  try {
    const rec = asRecord(JSON.parse(raw));
    return {
      matchesPlayed: asNumber(rec?.matchesPlayed, 0),
      wins: asNumber(rec?.wins, 0),
      classicWins: asNumber(rec?.classicWins, 0),
      implodingWins: asNumber(rec?.implodingWins, 0),
      chaosWins: asNumber(rec?.chaosWins, 0),
      defusesUsed: asNumber(rec?.defusesUsed, 0),
      nopesPlayed: asNumber(rec?.nopesPlayed, 0),
      combosPlayed: asNumber(rec?.combosPlayed, 0),
      eloRating: asNumber(rec?.eloRating, 1200),
      currentStreak: asNumber(rec?.currentStreak, 0),
      bestStreak: asNumber(rec?.bestStreak, 0),
    };
  } catch {
    return defaultLocalKittensStats();
  }
}

export function recordLocalKittensResult(
  evt: Partial<KittensScoreUpdatedEvent>,
): LocalKittensStats {
  'background only';
  const prev = readLocalKittensStats();
  const won = Boolean(evt.won ?? evt.survived);
  const mode = normalizeKittensMode(evt.mode);
  const delta =
    typeof evt.eloDelta === 'number' && Number.isFinite(evt.eloDelta)
      ? Math.round(evt.eloDelta)
      : won
        ? 24
        : -12;
  const nextStreak = won ? prev.currentStreak + 1 : 0;
  const next: LocalKittensStats = {
    matchesPlayed: prev.matchesPlayed + 1,
    wins: prev.wins + (won ? 1 : 0),
    classicWins: prev.classicWins + (won && mode === 'classic' ? 1 : 0),
    implodingWins: prev.implodingWins + (won && mode === 'imploding' ? 1 : 0),
    chaosWins: prev.chaosWins + (won && mode === 'chaos' ? 1 : 0),
    defusesUsed: prev.defusesUsed + Math.max(0, Math.round(asNumber(evt.defusesUsed, 0))),
    nopesPlayed: prev.nopesPlayed + Math.max(0, Math.round(asNumber(evt.nopesPlayed, 0))),
    combosPlayed: prev.combosPlayed + Math.max(0, Math.round(asNumber(evt.combosPlayed, 0))),
    eloRating: Math.max(100, prev.eloRating + delta),
    currentStreak: nextStreak,
    bestStreak: Math.max(prev.bestStreak, nextStreak),
  };
  setNativeStorageItem(MINIGAME_KITTENS_LOCAL_STATS_KEY, JSON.stringify(next));
  return next;
}

export interface FetchKittensLeaderboardParams {
  mode?: KittensLeaderboardModeFilter;
  search?: string;
  limit?: number;
  offset?: number;
  authToken?: string | null;
  guestToken?: string | null;
}

export async function getKittensLeaderboard(
  params: FetchKittensLeaderboardParams = {},
): Promise<KittensLeaderboardResponse> {
  'background only';
  const mode = params.mode ?? 'all';
  const limit = params.limit ?? 20;
  const offset = params.offset ?? 0;
  const parts = [`limit=${limit}`, `offset=${offset}`];
  if (mode !== 'all') parts.push(`mode=${encodeURIComponent(mode)}`);
  if (params.search?.trim()) parts.push(`search=${encodeURIComponent(params.search.trim())}`);

  const raw = await apiRequest<unknown>(
    `${API_ENDPOINTS.MINIGAMES}/kittens/leaderboard?${parts.join('&')}`,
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
  const entries: KittensLeaderboardEntry[] = [];
  for (let i = 0; i < rawEntries.length; i += 1) {
    const entry = normalizeKittensLeaderboardEntry(rawEntries[i], offset + i + 1);
    if (entry) entries.push(entry);
  }
  const myEntry = normalizeKittensLeaderboardEntry(rec?.myEntry ?? rec?.self ?? null, 0);
  return {
    entries,
    myEntry,
    total: asNumber(rec?.total, entries.length),
    mode,
    limit,
    offset,
  };
}

export async function getKittensHistory(
  params: { limit?: number; authToken?: string | null; guestToken?: string | null } = {},
): Promise<KittensMatchHistoryItem[]> {
  'background only';
  const limit = params.limit ?? 10;
  const raw = await apiRequest<unknown>(
    `${API_ENDPOINTS.MINIGAMES}/kittens/history?limit=${limit}`,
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
  const items: KittensMatchHistoryItem[] = [];
  for (const item of arr) {
    const normalized = normalizeKittensHistoryItem(item);
    if (normalized) items.push(normalized);
  }
  return items;
}

export async function listKittensRooms(
  authToken?: string | null,
  guestToken?: string | null,
): Promise<KittensRoomSummary[]> {
  'background only';
  const raw = await apiRequest<unknown>(`${API_ENDPOINTS.MINIGAMES}/kittens/rooms`, {
    method: 'GET',
    token: authToken,
    headers: buildIdentityHeaders(guestToken),
    timeoutMs: 8_000,
  });
  const rec = asRecord(raw);
  const arr = Array.isArray(rec?.rooms) ? rec.rooms : Array.isArray(raw) ? raw : [];
  const rooms: KittensRoomSummary[] = [];
  for (const item of arr) {
    const room = normalizeKittensRoom(item);
    if (room) rooms.push(room);
  }
  return rooms;
}

async function kittensRoomRequest(
  suffix: string,
  method: 'GET' | 'POST',
  body: Record<string, unknown> | undefined,
  authToken: string | null | undefined,
  guestToken: string | null | undefined,
  timeoutMs: number,
  errorMsg: string,
): Promise<KittensRoomSummary> {
  'background only';
  const raw = await apiRequest<unknown>(`${API_ENDPOINTS.MINIGAMES}/kittens/rooms${suffix}`, {
    method,
    token: authToken,
    headers: buildIdentityHeaders(guestToken),
    ...(body !== undefined ? { body } : {}),
    timeoutMs,
  });
  const room = normalizeKittensRoom(raw);
  if (!room) throw new Error(errorMsg);
  return room;
}

export async function createKittensRoom(
  payload: CreateKittensRoomPayload,
  authToken?: string | null,
  guestToken?: string | null,
): Promise<KittensRoomSummary> {
  return kittensRoomRequest('', 'POST', payload as unknown as Record<string, unknown>, authToken, guestToken, 10_000, 'Invalid Kittens room response');
}

export async function getKittensRoom(
  roomIdOrCode: string,
  authToken?: string | null,
  guestToken?: string | null,
): Promise<KittensRoomSummary> {
  return kittensRoomRequest(`/${encodeURIComponent(roomIdOrCode.trim())}`, 'GET', undefined, authToken, guestToken, 8_000, 'Kittens room not found');
}

export async function joinKittensRoom(
  roomIdOrCode: string,
  payload: { avatarId?: KittensAvatarId } = {},
  authToken?: string | null,
  guestToken?: string | null,
): Promise<KittensRoomSummary> {
  return kittensRoomRequest(`/${encodeURIComponent(roomIdOrCode.trim())}/join`, 'POST', payload, authToken, guestToken, 10_000, 'Failed to join Kittens room');
}

export async function updateKittensRoomConfig(
  roomId: string,
  payload: {
    mode?: KittensGameMode;
    tableTheme?: KittensTableThemeId;
    avatarId?: KittensAvatarId;
    aiDifficulty?: KittensAiDifficulty;
    turnTimeoutSec?: KittensTurnTimeoutSec;
    ready?: boolean;
  },
  authToken?: string | null,
  guestToken?: string | null,
): Promise<KittensRoomSummary> {
  return kittensRoomRequest(`/${encodeURIComponent(roomId.trim())}/config`, 'POST', payload, authToken, guestToken, 8_000, 'Failed to update Kittens room config');
}

export async function startKittensRoom(
  roomId: string,
  authToken?: string | null,
  guestToken?: string | null,
  fillAi = true,
): Promise<KittensRoomSummary> {
  return kittensRoomRequest(`/${encodeURIComponent(roomId.trim())}/start`, 'POST', { fillAi }, authToken, guestToken, 10_000, 'Failed to start Kittens room');
}

export async function leaveKittensRoom(
  roomId: string,
  authToken?: string | null,
  guestToken?: string | null,
): Promise<void> {
  'background only';
  await apiRequest<unknown>(
    `${API_ENDPOINTS.MINIGAMES}/kittens/rooms/${encodeURIComponent(roomId.trim())}/leave`,
    {
      method: 'POST',
      token: authToken,
      headers: buildIdentityHeaders(guestToken),
      body: {},
      timeoutMs: 6_000,
    },
  );
}

export function openKittensOverlay(
  payload: Omit<OpenKittensOverlayPayload, 'apiBaseUrl'> & { apiBaseUrl?: string },
): Promise<{ ok: boolean; error?: string }> {
  'background only';
  return new Promise((resolve) => {
    try {
      const bridge = getNativeModulesRuntime()?.bridge;
      if (!bridge || typeof bridge.call !== 'function') {
        resolve({ ok: false, error: 'bridge_unavailable' });
        return;
      }
      const fullPayload: OpenKittensOverlayPayload = {
        ...payload,
        apiBaseUrl: payload.apiBaseUrl ?? getApiBaseUrl(),
      };
      bridge.call(
        'minigame.openKittens',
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
