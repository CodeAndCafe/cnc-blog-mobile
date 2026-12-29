import {
  getNativeStorageItem,
  hydrateNativeStorageKey,
  removeNativeStorageItem,
  setNativeStorageItem,
} from '../lib/nativeStorage';
import type { LanguageCode, ThemeMode, ThemePresetId } from '../types/models';
import {
  API_ENDPOINTS,
  apiRequest,
  getApiBaseUrl,
  getAuthToken,
  getLynxRuntime,
  getNativeModulesRuntime,
} from './runtime';

export type MonopolyTokenId = 'nonla' | 'xichlo' | 'dragon' | 'coffee' | 'lotus' | 'vespa';
export type MonopolyBotDifficulty = 'easy' | 'medium' | 'hard';
export type MonopolyGameMode = 'solo_ai' | 'online_pvp' | 'online_mixed';
export type MonopolyRuleMode = 'official' | 'house';
export type MonopolyLeaderboardFilter = 'all' | 'registered' | 'guest';
export type MonopolyLeaderboardRuleFilter = 'official' | 'all';
export type MonopolyLeaderboardSort = 'elo' | 'best_score' | 'wins' | 'peak_net_worth';

export type MonopolyTurnLimit = 0 | 35 | 60 | 100;
export type MonopolyRulePresetId = 'official' | 'classic_vn' | 'zingplay_quick';

export interface MonopolyRulesConfig {
  freeParkingPot: boolean;
  doubleGoSalary: boolean;
  turnLimit: MonopolyTurnLimit;
  incomeTaxChoice?: boolean;
  noRentInJail?: boolean;
  skipAuctionOnDecline?: boolean;
  vietnamQuickWin?: boolean;
}

export const MONOPOLY_RULE_PRESETS: Record<MonopolyRulePresetId, MonopolyRulesConfig> = {
  official: {
    freeParkingPot: false,
    doubleGoSalary: false,
    turnLimit: 0,
    incomeTaxChoice: false,
    noRentInJail: false,
    skipAuctionOnDecline: false,
    vietnamQuickWin: false,
  },
  classic_vn: {
    freeParkingPot: true,
    doubleGoSalary: true,
    turnLimit: 0,
    incomeTaxChoice: true,
    noRentInJail: true,
    skipAuctionOnDecline: false,
    vietnamQuickWin: false,
  },
  zingplay_quick: {
    freeParkingPot: false,
    doubleGoSalary: true,
    turnLimit: 35,
    incomeTaxChoice: false,
    noRentInJail: false,
    skipAuctionOnDecline: false,
    vietnamQuickWin: true,
  },
};

export interface MiniGameGuestStats {
  elo: number;
  bestScore: number;
  gamesPlayed: number;
  wins: number;
  rank?: number | null;
}

export interface MiniGameGuestProfile {
  id: string;
  displayName: string;
  avatarSeed: string;
  guestToken: string;
  claimedByUserId?: string | null;
  stats?: MiniGameGuestStats;
  isLocalFallback?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MiniGameLeaderboardEntry {
  rank: number;
  playerType: 'user' | 'guest';
  playerId: string;
  displayName: string;
  username?: string | null;
  avatarUrl?: string | null;
  avatarSeed?: string | null;
  elo: number;
  bestScore: number;
  totalScore: number;
  gamesPlayed: number;
  officialGamesPlayed: number;
  wins: number;
  winRate: number;
  peakNetWorth: number;
  bankruptciesInflicted: number;
  bestTurnWin?: number | null;
  lastPlayedAt?: string | null;
}

export interface MiniGameLeaderboardResponse {
  entries: MiniGameLeaderboardEntry[];
  total: number;
  limit: number;
  offset: number;
  filter: MonopolyLeaderboardFilter;
  ruleMode: MonopolyLeaderboardRuleFilter;
  sort: MonopolyLeaderboardSort;
  myEntry: MiniGameLeaderboardEntry | null;
}

export interface MonopolyRoomPlayerSummary {
  id: string;
  playerType: 'user' | 'guest' | 'bot';
  playerId?: string | null;
  displayName: string;
  username?: string | null;
  avatarUrl?: string | null;
  avatarSeed?: string | null;
  tokenId: MonopolyTokenId;
  botDifficulty?: MonopolyBotDifficulty;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
}

export interface MonopolyRoomSummary {
  id: string;
  code: string;
  name: string;
  hostPlayerId: string;
  status: 'waiting' | 'playing' | 'finished';
  mode: MonopolyGameMode;
  ruleMode: MonopolyRuleMode;
  rules: MonopolyRulesConfig;
  maxPlayers: number;
  botDifficulty: MonopolyBotDifficulty;
  players: MonopolyRoomPlayerSummary[];
  gameState: Record<string, unknown> | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateMonopolyRoomPayload {
  name?: string;
  mode: MonopolyGameMode;
  maxPlayers: number;
  botCount?: number;
  botDifficulty?: MonopolyBotDifficulty;
  tokenId?: MonopolyTokenId;
  rules?: Partial<MonopolyRulesConfig>;
}

export interface OpenMonopolyOverlayPayload {
  mode: MonopolyGameMode;
  roomId?: string;
  roomCode?: string;
  apiBaseUrl: string;
  authToken?: string | null;
  guestToken?: string | null;
  playerType: 'user' | 'guest';
  playerId: string;
  playerName: string;
  avatarUrl?: string | null;
  avatarSeed?: string | null;
  tokenId: MonopolyTokenId;
  maxPlayers: number;
  botDifficulty: MonopolyBotDifficulty;
  rules: MonopolyRulesConfig;
  locale: LanguageCode;
  theme: ThemeMode;
  themePreset: ThemePresetId;
  initialGameState?: Record<string, unknown> | null;
}

export interface MinigameScoreUpdatedEvent {
  game?: 'monopoly' | 'gunny';
  winnerId?: string;
  myScore?: number;
  score?: number;
  myNetWorth?: number;
  myEloDelta?: number;
  eloDelta?: number;
  damageDealt?: number;
  pitKos?: number;
  bossCleared?: boolean;
  won?: boolean;
  ruleMode?: MonopolyRuleMode;
  mode?: MonopolyGameMode | 'solo_pvp' | 'boss_raid';
  isOfflineLocal?: boolean;
}

export interface LocalMonopolyStats {
  gamesPlayed: number;
  wins: number;
  bestScore: number;
  peakNetWorth: number;
  elo: number;
}

export const MINIGAME_GUEST_TOKEN_KEY = 'cnc_minigame_guest_token';
export const MINIGAME_GUEST_PROFILE_KEY = 'cnc_minigame_guest_profile';
export const MINIGAME_LOCAL_STATS_KEY = 'cnc_minigame_local_stats';

export const MONOPOLY_TOKEN_OPTIONS: ReadonlyArray<{
  id: MonopolyTokenId;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  accent: string;
  iconPath: string;
}> = [
  {
    id: 'nonla',
    nameVi: 'Nón Lá',
    nameEn: 'Conical Hat',
    nameJa: 'ノンラー',
    accent: '#c88a2e',
    iconPath: './minigames/monopoly/token-nonla.webp',
  },
  {
    id: 'xichlo',
    nameVi: 'Xích Lô',
    nameEn: 'Cyclo',
    nameJa: 'シクロ',
    accent: '#c2410c',
    iconPath: './minigames/monopoly/token-xichlo.webp',
  },
  {
    id: 'dragon',
    nameVi: 'Rồng Vàng',
    nameEn: 'Golden Dragon',
    nameJa: '黄金の龍',
    accent: '#b91c1c',
    iconPath: './minigames/monopoly/token-dragon.webp',
  },
  {
    id: 'coffee',
    nameVi: 'Cà Phê Phin',
    nameEn: 'Phin Coffee',
    nameJa: 'ベトナム珈琲',
    accent: '#78350f',
    iconPath: './minigames/monopoly/token-coffee.webp',
  },
  {
    id: 'lotus',
    nameVi: 'Hoa Sen',
    nameEn: 'Lotus',
    nameJa: '蓮の花',
    accent: '#db2777',
    iconPath: './minigames/monopoly/token-lotus.webp',
  },
  {
    id: 'vespa',
    nameVi: 'Vespa Cổ',
    nameEn: 'Vintage Vespa',
    nameJa: 'ベスパ',
    accent: '#0284c7',
    iconPath: './minigames/monopoly/token-vespa.webp',
  },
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

function normalizeTokenId(raw: unknown): MonopolyTokenId {
  const s = asString(raw).toLowerCase();
  if (
    s === 'nonla' ||
    s === 'xichlo' ||
    s === 'dragon' ||
    s === 'coffee' ||
    s === 'lotus' ||
    s === 'vespa'
  ) {
    return s;
  }
  return 'nonla';
}

function normalizeRules(raw: unknown): MonopolyRulesConfig {
  const rec = asRecord(raw);
  const rawLimit = asNumber(rec?.turnLimit, 0);
  const turnLimit: MonopolyTurnLimit =
    rawLimit === 35 ? 35 : rawLimit === 60 ? 60 : rawLimit === 100 ? 100 : 0;
  return {
    freeParkingPot: asBoolean(rec?.freeParkingPot, false),
    doubleGoSalary: asBoolean(rec?.doubleGoSalary, false),
    turnLimit,
    incomeTaxChoice: asBoolean(rec?.incomeTaxChoice, false),
    noRentInJail: asBoolean(rec?.noRentInJail, false),
    skipAuctionOnDecline: asBoolean(rec?.skipAuctionOnDecline, false),
    vietnamQuickWin: asBoolean(rec?.vietnamQuickWin, false),
  };
}

function generateLocalGuestId(): string {
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `guest-local-${Date.now().toString(36)}-${rand}`;
}

export function createFallbackGuestProfile(displayName?: string): MiniGameGuestProfile {
  const id = generateLocalGuestId();
  const suffix = id.slice(-4).toUpperCase();
  const cleanName = displayName?.trim() || `Tỷ Phú #${suffix}`;
  const now = new Date().toISOString();
  return {
    id,
    displayName: cleanName,
    avatarSeed: suffix,
    guestToken: '',
    isLocalFallback: true,
    stats: {
      elo: 1200,
      bestScore: 0,
      gamesPlayed: 0,
      wins: 0,
      rank: null,
    },
    createdAt: now,
    updatedAt: now,
  };
}

export function readStoredGuestToken(): string | null {
  'background only';
  const raw = getNativeStorageItem(MINIGAME_GUEST_TOKEN_KEY);
  return raw && raw.trim().length > 0 ? raw.trim() : null;
}

export function saveStoredGuestToken(token: string | null): void {
  'background only';
  if (token && token.trim().length > 0) {
    setNativeStorageItem(MINIGAME_GUEST_TOKEN_KEY, token.trim());
  } else {
    removeNativeStorageItem(MINIGAME_GUEST_TOKEN_KEY);
  }
}

export function readStoredGuestProfile(): MiniGameGuestProfile | null {
  'background only';
  const raw = getNativeStorageItem(MINIGAME_GUEST_PROFILE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return normalizeGuestProfile(parsed, readStoredGuestToken() ?? '');
  } catch {
    return null;
  }
}

export function saveStoredGuestProfile(profile: MiniGameGuestProfile | null): void {
  'background only';
  if (!profile) {
    removeNativeStorageItem(MINIGAME_GUEST_PROFILE_KEY);
    return;
  }
  setNativeStorageItem(MINIGAME_GUEST_PROFILE_KEY, JSON.stringify(profile));
  if (profile.guestToken) {
    saveStoredGuestToken(profile.guestToken);
  }
}

export async function hydrateStoredGuestSession(): Promise<{
  token: string | null;
  profile: MiniGameGuestProfile | null;
}> {
  'background only';
  const [tokenRaw, profileRaw] = await Promise.all([
    hydrateNativeStorageKey(MINIGAME_GUEST_TOKEN_KEY),
    hydrateNativeStorageKey(MINIGAME_GUEST_PROFILE_KEY),
  ]);
  const token = tokenRaw && tokenRaw.trim().length > 0 ? tokenRaw.trim() : null;
  let profile: MiniGameGuestProfile | null = null;
  if (profileRaw) {
    try {
      profile = normalizeGuestProfile(JSON.parse(profileRaw), token ?? '');
    } catch {
      profile = null;
    }
  }
  return { token, profile };
}

export function readLocalMonopolyStats(): LocalMonopolyStats {
  'background only';
  const raw = getNativeStorageItem(MINIGAME_LOCAL_STATS_KEY);
  if (!raw) {
    return { gamesPlayed: 0, wins: 0, bestScore: 0, peakNetWorth: 0, elo: 1200 };
  }
  try {
    const rec = asRecord(JSON.parse(raw));
    return {
      gamesPlayed: asNumber(rec?.gamesPlayed, 0),
      wins: asNumber(rec?.wins, 0),
      bestScore: asNumber(rec?.bestScore, 0),
      peakNetWorth: asNumber(rec?.peakNetWorth, 0),
      elo: asNumber(rec?.elo, 1200),
    };
  } catch {
    return { gamesPlayed: 0, wins: 0, bestScore: 0, peakNetWorth: 0, elo: 1200 };
  }
}

export function recordLocalMonopolyResult(evt: MinigameScoreUpdatedEvent): LocalMonopolyStats {
  'background only';
  const prev = readLocalMonopolyStats();
  const next: LocalMonopolyStats = {
    gamesPlayed: prev.gamesPlayed + 1,
    wins: prev.wins + (evt.won ? 1 : 0),
    bestScore: Math.max(prev.bestScore, Math.round(asNumber(evt.myScore, 0))),
    peakNetWorth: Math.max(prev.peakNetWorth, Math.round(asNumber(evt.myNetWorth, 0))),
    elo: Math.max(800, prev.elo + Math.round(asNumber(evt.myEloDelta, evt.won ? 24 : -12))),
  };
  setNativeStorageItem(MINIGAME_LOCAL_STATS_KEY, JSON.stringify(next));
  return next;
}

function normalizeGuestProfile(raw: unknown, fallbackToken = ''): MiniGameGuestProfile | null {
  const root = asRecord(raw);
  if (!root) return null;
  const nested = asRecord(root.guest) ?? asRecord(root.profile) ?? root;
  const id = asString(nested.id || nested.guestId || root.id);
  const displayName = asString(nested.displayName || nested.name || root.displayName);
  if (!id && !displayName) return null;
  const guestToken = asString(root.guestToken || root.token || nested.guestToken, fallbackToken);
  const statsRec = asRecord(nested.stats ?? root.stats);
  const now = new Date().toISOString();
  return {
    id: id || generateLocalGuestId(),
    displayName: displayName || 'Khách Tỷ Phú',
    avatarSeed: asString(nested.avatarSeed, id.slice(-4) || 'VN'),
    guestToken,
    claimedByUserId: asString(nested.claimedByUserId) || null,
    isLocalFallback: asBoolean(nested.isLocalFallback, !guestToken),
    stats: statsRec
      ? {
          elo: asNumber(statsRec.elo, 1200),
          bestScore: asNumber(statsRec.bestScore, 0),
          gamesPlayed: asNumber(statsRec.gamesPlayed, 0),
          wins: asNumber(statsRec.wins, 0),
          rank: typeof statsRec.rank === 'number' ? statsRec.rank : null,
        }
      : undefined,
    createdAt: asString(nested.createdAt, now),
    updatedAt: asString(nested.updatedAt, now),
  };
}

function normalizeLeaderboardEntry(raw: unknown, fallbackRank: number): MiniGameLeaderboardEntry | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const playerType = rec.playerType === 'guest' ? 'guest' : 'user';
  const gamesPlayed = Math.max(0, asNumber(rec.gamesPlayed, 0));
  const wins = Math.max(0, asNumber(rec.wins, 0));
  const winRate =
    typeof rec.winRate === 'number' && Number.isFinite(rec.winRate)
      ? rec.winRate
      : gamesPlayed > 0
        ? Math.round((wins / gamesPlayed) * 100)
        : 0;
  return {
    rank: Math.max(1, asNumber(rec.rank, fallbackRank)),
    playerType,
    playerId: asString(rec.playerId || rec.id),
    displayName: asString(rec.displayName || rec.username, 'Tỷ Phú'),
    username: asString(rec.username) || null,
    avatarUrl: asString(rec.avatarUrl) || null,
    avatarSeed: asString(rec.avatarSeed) || null,
    elo: asNumber(rec.elo, 1200),
    bestScore: asNumber(rec.bestScore, 0),
    totalScore: asNumber(rec.totalScore, 0),
    gamesPlayed,
    officialGamesPlayed: asNumber(rec.officialGamesPlayed, gamesPlayed),
    wins,
    winRate,
    peakNetWorth: asNumber(rec.peakNetWorth, 0),
    bankruptciesInflicted: asNumber(rec.bankruptciesInflicted, 0),
    bestTurnWin: typeof rec.bestTurnWin === 'number' ? rec.bestTurnWin : null,
    lastPlayedAt: asString(rec.lastPlayedAt) || null,
  };
}

function normalizeRoomSummary(raw: unknown): MonopolyRoomSummary | null {
  const root = asRecord(raw);
  if (!root) return null;
  const rec = asRecord(root.room) ?? root;
  const id = asString(rec.id || rec.roomId);
  const code = asString(rec.code || rec.roomCode);
  if (!id && !code) return null;

  const rawPlayers = Array.isArray(rec.players) ? rec.players : [];
  const players: MonopolyRoomPlayerSummary[] = [];
  for (const item of rawPlayers) {
    const p = asRecord(item);
    if (!p) continue;
    const pType = p.playerType === 'user' || p.playerType === 'guest' ? p.playerType : 'bot';
    const diff =
      p.botDifficulty === 'easy' || p.botDifficulty === 'hard' ? p.botDifficulty : 'medium';
    players.push({
      id: asString(p.id),
      playerType: pType,
      playerId: asString(p.playerId) || null,
      displayName: asString(p.displayName, 'Player'),
      username: asString(p.username) || null,
      avatarUrl: asString(p.avatarUrl) || null,
      avatarSeed: asString(p.avatarSeed) || null,
      tokenId: normalizeTokenId(p.tokenId),
      botDifficulty: pType === 'bot' ? diff : undefined,
      isHost: asBoolean(p.isHost, false),
      ready: asBoolean(p.ready, true),
      connected: asBoolean(p.connected, true),
    });
  }

  const rawStatus = asString(rec.status);
  const status: 'waiting' | 'playing' | 'finished' =
    rawStatus === 'playing' || rawStatus === 'finished' ? rawStatus : 'waiting';
  const rawMode = asString(rec.mode);
  const mode: MonopolyGameMode =
    rawMode === 'online_pvp' || rawMode === 'online_mixed' ? rawMode : 'solo_ai';
  const rules = normalizeRules(rec.rules);
  const ruleMode: MonopolyRuleMode =
    rec.ruleMode === 'house' || rules.freeParkingPot || rules.doubleGoSalary || rules.turnLimit > 0
      ? 'house'
      : 'official';
  const diffRaw = asString(rec.botDifficulty);
  const botDifficulty: MonopolyBotDifficulty =
    diffRaw === 'easy' || diffRaw === 'hard' ? diffRaw : 'medium';
  const now = new Date().toISOString();

  return {
    id: id || code,
    code: code || id.slice(0, 6).toUpperCase(),
    name: asString(rec.name, `Phòng ${code || ''}`.trim()),
    hostPlayerId: asString(rec.hostPlayerId),
    status,
    mode,
    ruleMode,
    rules,
    maxPlayers: Math.max(2, Math.min(4, asNumber(rec.maxPlayers, 4))),
    botDifficulty,
    players,
    gameState: asRecord(rec.gameState),
    version: asNumber(rec.version, 1),
    createdAt: asString(rec.createdAt, now),
    updatedAt: asString(rec.updatedAt, now),
  };
}

function buildIdentityHeaders(guestToken?: string | null): Record<string, string> {
  const effectiveGuest = guestToken !== undefined ? guestToken : readStoredGuestToken();
  const headers: Record<string, string> = {};
  if (effectiveGuest && effectiveGuest.trim().length > 0) {
    headers['X-Guest-Token'] = effectiveGuest.trim();
  }
  return headers;
}

export async function ensureGuestSession(
  displayName?: string,
  existingToken?: string | null,
): Promise<MiniGameGuestProfile> {
  'background only';
  const storedToken = existingToken ?? readStoredGuestToken();
  try {
    if (storedToken) {
      const existing = await apiRequest<unknown>(`${API_ENDPOINTS.MINIGAMES}/guest-session`, {
        method: 'GET',
        token: null,
        headers: buildIdentityHeaders(storedToken),
        timeoutMs: 8_000,
      });
      const normalized = normalizeGuestProfile(existing, storedToken);
      if (normalized) {
        saveStoredGuestProfile(normalized);
        return normalized;
      }
    }

    const created = await apiRequest<unknown>(`${API_ENDPOINTS.MINIGAMES}/guest-session`, {
      method: 'POST',
      token: null,
      body: displayName?.trim() ? { displayName: displayName.trim() } : {},
      timeoutMs: 8_000,
    });
    const normalized = normalizeGuestProfile(created, storedToken ?? '');
    if (normalized) {
      saveStoredGuestProfile(normalized);
      return normalized;
    }
  } catch {
    // Graceful offline local guest fallback so Guests can ALWAYS play immediately
  }

  const cached = readStoredGuestProfile();
  if (cached) {
    if (displayName?.trim() && cached.displayName !== displayName.trim()) {
      const updated = { ...cached, displayName: displayName.trim(), updatedAt: new Date().toISOString() };
      saveStoredGuestProfile(updated);
      return updated;
    }
    return cached;
  }
  const fallback = createFallbackGuestProfile(displayName);
  saveStoredGuestProfile(fallback);
  return fallback;
}

export async function updateGuestNickname(
  displayName: string,
  guestToken?: string | null,
): Promise<MiniGameGuestProfile> {
  'background only';
  const trimmed = displayName.trim().slice(0, 28);
  const effectiveToken = guestToken ?? readStoredGuestToken();
  try {
    const res = await apiRequest<unknown>(`${API_ENDPOINTS.MINIGAMES}/guest-session`, {
      method: 'PATCH',
      token: null,
      headers: buildIdentityHeaders(effectiveToken),
      body: { displayName: trimmed },
      timeoutMs: 8_000,
    });
    const normalized = normalizeGuestProfile(res, effectiveToken ?? '');
    if (normalized) {
      saveStoredGuestProfile(normalized);
      return normalized;
    }
  } catch {
    // Persist locally even when offline
  }
  const current = readStoredGuestProfile() ?? createFallbackGuestProfile(trimmed);
  const updated: MiniGameGuestProfile = {
    ...current,
    displayName: trimmed || current.displayName,
    updatedAt: new Date().toISOString(),
  };
  saveStoredGuestProfile(updated);
  return updated;
}

export async function claimGuestSessionToAccount(
  authToken?: string | null,
  guestToken?: string | null,
): Promise<{ claimed: boolean }> {
  'background only';
  const effectiveGuest = guestToken ?? readStoredGuestToken();
  const effectiveAuth = authToken ?? getAuthToken();
  if (!effectiveAuth || !effectiveGuest) {
    return { claimed: false };
  }
  await apiRequest<unknown>(`${API_ENDPOINTS.MINIGAMES}/guest-session/claim`, {
    method: 'POST',
    token: effectiveAuth,
    headers: buildIdentityHeaders(effectiveGuest),
    body: { guestToken: effectiveGuest },
    timeoutMs: 10_000,
  });
  saveStoredGuestToken(null);
  saveStoredGuestProfile(null);
  return { claimed: true };
}

export interface FetchLeaderboardParams {
  filter?: MonopolyLeaderboardFilter;
  ruleMode?: MonopolyLeaderboardRuleFilter;
  sort?: MonopolyLeaderboardSort;
  limit?: number;
  offset?: number;
  authToken?: string | null;
  guestToken?: string | null;
}

export async function getMonopolyLeaderboard(
  params: FetchLeaderboardParams = {},
): Promise<MiniGameLeaderboardResponse> {
  'background only';
  const filter = params.filter ?? 'all';
  const ruleMode = params.ruleMode ?? 'official';
  const sort = params.sort ?? 'elo';
  const limit = params.limit ?? 25;
  const offset = params.offset ?? 0;

  const qs = `filter=${encodeURIComponent(filter)}&ruleMode=${encodeURIComponent(ruleMode)}&sort=${encodeURIComponent(sort)}&limit=${limit}&offset=${offset}`;
  const raw = await apiRequest<unknown>(
    `${API_ENDPOINTS.MINIGAMES}/monopoly/leaderboard?${qs}`,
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
  const entries: MiniGameLeaderboardEntry[] = [];
  for (let i = 0; i < rawEntries.length; i += 1) {
    const entry = normalizeLeaderboardEntry(rawEntries[i], offset + i + 1);
    if (entry) entries.push(entry);
  }
  const myEntry = normalizeLeaderboardEntry(rec?.myEntry ?? rec?.self ?? null, 0);
  return {
    entries,
    total: asNumber(rec?.total, entries.length),
    limit,
    offset,
    filter,
    ruleMode,
    sort,
    myEntry,
  };
}

export async function listMonopolyRooms(
  authToken?: string | null,
  guestToken?: string | null,
): Promise<MonopolyRoomSummary[]> {
  'background only';
  const raw = await apiRequest<unknown>(`${API_ENDPOINTS.MINIGAMES}/monopoly/rooms`, {
    method: 'GET',
    token: authToken,
    headers: buildIdentityHeaders(guestToken),
    timeoutMs: 8_000,
  });
  const rec = asRecord(raw);
  const arr = Array.isArray(rec?.rooms) ? rec.rooms : Array.isArray(raw) ? raw : [];
  const rooms: MonopolyRoomSummary[] = [];
  for (const item of arr) {
    const normalized = normalizeRoomSummary(item);
    if (normalized) rooms.push(normalized);
  }
  return rooms;
}

export async function createMonopolyRoom(
  payload: CreateMonopolyRoomPayload,
  authToken?: string | null,
  guestToken?: string | null,
): Promise<MonopolyRoomSummary> {
  'background only';
  const raw = await apiRequest<unknown>(`${API_ENDPOINTS.MINIGAMES}/monopoly/rooms`, {
    method: 'POST',
    token: authToken,
    headers: buildIdentityHeaders(guestToken),
    body: payload,
    timeoutMs: 10_000,
  });
  const normalized = normalizeRoomSummary(raw);
  if (!normalized) {
    throw new Error('Invalid room response from server');
  }
  return normalized;
}

export async function getMonopolyRoom(
  roomIdOrCode: string,
  authToken?: string | null,
  guestToken?: string | null,
): Promise<MonopolyRoomSummary> {
  'background only';
  const raw = await apiRequest<unknown>(
    `${API_ENDPOINTS.MINIGAMES}/monopoly/rooms/${encodeURIComponent(roomIdOrCode.trim())}`,
    {
      method: 'GET',
      token: authToken,
      headers: buildIdentityHeaders(guestToken),
      timeoutMs: 8_000,
    },
  );
  const normalized = normalizeRoomSummary(raw);
  if (!normalized) {
    throw new Error('Room not found');
  }
  return normalized;
}

export async function joinMonopolyRoom(
  roomIdOrCode: string,
  tokenId: MonopolyTokenId,
  authToken?: string | null,
  guestToken?: string | null,
): Promise<MonopolyRoomSummary> {
  'background only';
  const raw = await apiRequest<unknown>(
    `${API_ENDPOINTS.MINIGAMES}/monopoly/rooms/${encodeURIComponent(roomIdOrCode.trim())}/join`,
    {
      method: 'POST',
      token: authToken,
      headers: buildIdentityHeaders(guestToken),
      body: { tokenId },
      timeoutMs: 10_000,
    },
  );
  const normalized = normalizeRoomSummary(raw);
  if (!normalized) {
    throw new Error('Failed to join room');
  }
  return normalized;
}

export async function startMonopolyRoom(
  roomId: string,
  authToken?: string | null,
  guestToken?: string | null,
  fillBots = false,
): Promise<MonopolyRoomSummary> {
  'background only';
  const raw = await apiRequest<unknown>(
    `${API_ENDPOINTS.MINIGAMES}/monopoly/rooms/${encodeURIComponent(roomId.trim())}/start`,
    {
      method: 'POST',
      token: authToken,
      headers: buildIdentityHeaders(guestToken),
      body: fillBots ? { fillBots: true } : {},
      timeoutMs: 10_000,
    },
  );
  const normalized = normalizeRoomSummary(raw);
  if (!normalized) {
    throw new Error('Failed to start room');
  }
  return normalized;
}

export async function leaveMonopolyRoom(
  roomId: string,
  authToken?: string | null,
  guestToken?: string | null,
): Promise<void> {
  'background only';
  await apiRequest<unknown>(
    `${API_ENDPOINTS.MINIGAMES}/monopoly/rooms/${encodeURIComponent(roomId.trim())}/leave`,
    {
      method: 'POST',
      token: authToken,
      headers: buildIdentityHeaders(guestToken),
      body: {},
      timeoutMs: 6_000,
    },
  );
}

export function openMonopolyOverlay(
  payload: Omit<OpenMonopolyOverlayPayload, 'apiBaseUrl'> & { apiBaseUrl?: string },
): Promise<{ ok: boolean; error?: string }> {
  'background only';
  return new Promise((resolve) => {
    try {
      const bridge = getNativeModulesRuntime()?.bridge;
      if (!bridge || typeof bridge.call !== 'function') {
        resolve({ ok: false, error: 'bridge_unavailable' });
        return;
      }
      const fullPayload: OpenMonopolyOverlayPayload = {
        ...payload,
        apiBaseUrl: payload.apiBaseUrl ?? getApiBaseUrl(),
      };
      bridge.call(
        'minigame.openMonopoly',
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

export function subscribeMinigameHostEvents(handlers: {
  onClosed?: (payload?: { game?: 'monopoly' | 'gunny' }) => void;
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
      const game = rec?.game === 'gunny' ? 'gunny' : 'monopoly';
      handlers.onClosed?.({ game });
    };
    const handleScore = (...args: unknown[]) => {
      const raw = Array.isArray(args[0]) ? args[0][0] : args[0];
      const rec = asRecord(raw);
      if (rec) {
        const game = rec.game === 'gunny' ? 'gunny' : 'monopoly';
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
          won: asBoolean(rec.won, false),
          ruleMode: rec.ruleMode === 'house' ? 'house' : 'official',
          mode:
            rec.mode === 'online_pvp' ||
            rec.mode === 'online_mixed' ||
            rec.mode === 'solo_pvp' ||
            rec.mode === 'boss_raid'
              ? rec.mode
              : 'solo_ai',
          isOfflineLocal: asBoolean(rec.isOfflineLocal, false),
        });
      }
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

export function formatMonopolyVndK(amountK: number): string {
  const safe = Math.round(Number.isFinite(amountK) ? amountK : 0);
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';
  const formatted = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}${formatted}K`;
}
