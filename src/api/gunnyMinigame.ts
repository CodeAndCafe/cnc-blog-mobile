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

export type GunnyWeaponId =
  | 'lugach'
  | 'samset'
  | 'phao'
  | 'phitieu'
  | 'luudan'
  | 'tulanh'
  | 'boomerang'
  | 'ronglua';

export type GunnyAvatarId = 'knight' | 'mage' | 'ranger' | 'cyber';
export type GunnyMapId = 'bridge' | 'gulu' | 'antcave' | 'icepeak' | 'volcano';
export type GunnyBossId = 'ant_queen' | 'gulu_king' | 'mathias';
export type GunnyGameMode = 'solo_pvp' | 'boss_raid' | 'online_pvp';
export type GunnyBotDifficulty = 'easy' | 'medium' | 'hard';
export type GunnyLeaderboardFilter = 'all' | 'member' | 'guest';
export type GunnyLeaderboardSort = 'elo' | 'wins' | 'boss_clears' | 'pit_kos';

export interface GunnyWeaponOption {
  id: GunnyWeaponId;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  minAngle: number;
  maxAngle: number;
  baseDamage: number;
  craterRadius: number;
  delay: number;
  accent: string;
  powNameVi: string;
  powNameEn: string;
  powNameJa: string;
  iconPath: string;
}

export interface GunnyAvatarOption {
  id: GunnyAvatarId;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  accent: string;
  iconPath: string;
}

export interface GunnyMapOption {
  id: GunnyMapId;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  tagVi: string;
  tagEn: string;
  tagJa: string;
  accent: string;
  bannerPath: string;
}

export interface GunnyBossOption {
  id: GunnyBossId;
  mapId: GunnyMapId;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  subtitleVi: string;
  subtitleEn: string;
  subtitleJa: string;
  maxHp: number;
  stage: 1 | 2 | 3;
  accent: string;
  iconPath: string;
}

export interface GunnyLeaderboardEntry {
  rank: number;
  playerType: 'user' | 'guest';
  playerId: string;
  displayName: string;
  username?: string | null;
  avatarUrl?: string | null;
  elo: number;
  gamesPlayed: number;
  wins: number;
  bossClears: number;
  totalDamage: number;
  pitKos: number;
  bestHit: number;
  bestScore: number;
}

export interface GunnyLeaderboardResponse {
  entries: GunnyLeaderboardEntry[];
  myEntry: GunnyLeaderboardEntry | null;
  total: number;
  filter: GunnyLeaderboardFilter;
  sort: GunnyLeaderboardSort;
}

export interface GunnyRoomPlayerSummary {
  id: string;
  playerType: 'user' | 'guest' | 'bot';
  playerId?: string | null;
  displayName: string;
  team: number;
  weaponId: GunnyWeaponId;
  avatarId: GunnyAvatarId;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
}

export interface GunnyRoomSummary {
  id: string;
  code: string;
  mode: GunnyGameMode;
  status: 'waiting' | 'playing' | 'finished';
  mapId: GunnyMapId;
  bossId?: GunnyBossId | null;
  maxPlayers: number;
  botDifficulty: GunnyBotDifficulty;
  hostPlayerId: string;
  players: GunnyRoomPlayerSummary[];
  gameState: Record<string, unknown> | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateGunnyRoomPayload {
  mode: GunnyGameMode;
  mapId: GunnyMapId;
  bossId?: GunnyBossId;
  maxPlayers: number;
  botDifficulty?: GunnyBotDifficulty;
  weaponId: GunnyWeaponId;
  avatarId: GunnyAvatarId;
  isPrivate?: boolean;
}

export interface OpenGunnyOverlayPayload {
  mode: GunnyGameMode;
  mapId: GunnyMapId;
  bossId?: GunnyBossId;
  weaponId: GunnyWeaponId;
  avatarId: GunnyAvatarId;
  teamSize: 1 | 2;
  botDifficulty: GunnyBotDifficulty;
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

export interface GunnyScoreUpdatedEvent {
  game: 'gunny';
  won?: boolean;
  score?: number;
  damageDealt?: number;
  pitKos?: number;
  bossCleared?: boolean;
  mode?: GunnyGameMode;
  eloDelta?: number;
}

export interface LocalGunnyStats {
  gamesPlayed: number;
  wins: number;
  bossClears: number;
  pitKos: number;
  totalDamage: number;
  bestScore: number;
  elo: number;
}

export const MINIGAME_GUNNY_LOCAL_STATS_KEY = 'cnc_minigame_gunny_stats';

export const GUNNY_WEAPON_OPTIONS: ReadonlyArray<GunnyWeaponOption> = [
  {
    id: 'lugach',
    nameVi: 'Lu Gạch',
    nameEn: 'Stone Brick',
    nameJa: 'レンガ砲',
    minAngle: 15,
    maxAngle: 65,
    baseDamage: 215,
    craterRadius: 44,
    delay: 145,
    accent: '#c2410c',
    powNameVi: 'Mưa Gạch Thiên Thạch',
    powNameEn: 'Meteor Brick Rain',
    powNameJa: 'メテオレンガ雨',
    iconPath: './minigames/gunny/wpn-lugach.webp',
  },
  {
    id: 'samset',
    nameVi: 'Sấm Sét',
    nameEn: 'Thunderbolt',
    nameJa: 'サンダーボルト',
    minAngle: 20,
    maxAngle: 65,
    baseDamage: 220,
    craterRadius: 30,
    delay: 125,
    accent: '#2563eb',
    powNameVi: 'Lôi Đình Cửu Thiên',
    powNameEn: 'Nine Heavens Thunder',
    powNameJa: '九天雷撃',
    iconPath: './minigames/gunny/wpn-samset.webp',
  },
  {
    id: 'phao',
    nameVi: 'Pháo',
    nameEn: 'Royal Cannon',
    nameJa: 'ロイヤル砲',
    minAngle: 15,
    maxAngle: 55,
    baseDamage: 245,
    craterRadius: 40,
    delay: 155,
    accent: '#b91c1c',
    powNameVi: 'Đại Bác Hủy Diệt',
    powNameEn: 'Annihilator Cannon',
    powNameJa: '破壊の大砲',
    iconPath: './minigames/gunny/wpn-phao.webp',
  },
  {
    id: 'phitieu',
    nameVi: 'Phi Tiêu',
    nameEn: 'Ninja Darts',
    nameJa: '手裏剣',
    minAngle: 25,
    maxAngle: 65,
    baseDamage: 200,
    craterRadius: 26,
    delay: 105,
    accent: '#059669',
    powNameVi: 'Bão Phi Tiêu Đoạt Mệnh',
    powNameEn: 'Fatal Shuriken Storm',
    powNameJa: '必殺手裏剣嵐',
    iconPath: './minigames/gunny/wpn-phitieu.webp',
  },
  {
    id: 'luudan',
    nameVi: 'Lựu Đạn',
    nameEn: 'Frag Grenade',
    nameJa: '手榴弾',
    minAngle: 20,
    maxAngle: 65,
    baseDamage: 225,
    craterRadius: 36,
    delay: 130,
    accent: '#15803d',
    powNameVi: 'Liên Hoàn Lựu Đạn',
    powNameEn: 'Cluster Grenade Barrage',
    powNameJa: '連環グレネード',
    iconPath: './minigames/gunny/wpn-luudan.webp',
  },
  {
    id: 'tulanh',
    nameVi: 'Tủ Lạnh',
    nameEn: 'Frost Fridge',
    nameJa: '冷凍キャノン',
    minAngle: 20,
    maxAngle: 55,
    baseDamage: 215,
    craterRadius: 38,
    delay: 145,
    accent: '#0284c7',
    powNameVi: 'Bão Tuyết Băng Hà',
    powNameEn: 'Glacial Blizzard',
    powNameJa: '氷河ブリザード',
    iconPath: './minigames/gunny/wpn-tulanh.webp',
  },
  {
    id: 'boomerang',
    nameVi: 'Boomerang',
    nameEn: 'Wind Boomerang',
    nameJa: '風ブーメラン',
    minAngle: 15,
    maxAngle: 65,
    baseDamage: 235,
    craterRadius: 28,
    delay: 120,
    accent: '#0d9488',
    powNameVi: 'Vòng Xoáy Thần Phong',
    powNameEn: 'Gale Spirit Vortex',
    powNameJa: '神風トルネード',
    iconPath: './minigames/gunny/wpn-boomerang.webp',
  },
  {
    id: 'ronglua',
    nameVi: 'Rồng Lửa',
    nameEn: 'Fire Dragon',
    nameJa: '火炎竜砲',
    minAngle: 20,
    maxAngle: 70,
    baseDamage: 240,
    craterRadius: 38,
    delay: 135,
    accent: '#dc2626',
    powNameVi: 'Hỏa Long Nộ Hống',
    powNameEn: 'Inferno Dragon Roar',
    powNameJa: '火龍の咆哮',
    iconPath: './minigames/gunny/wpn-ronglua.webp',
  },
];

export const GUNNY_AVATAR_OPTIONS: ReadonlyArray<GunnyAvatarOption> = [
  {
    id: 'knight',
    nameVi: 'Hiệp Sĩ Gà',
    nameEn: 'Gulu Knight',
    nameJa: 'チキン騎士',
    accent: '#2563eb',
    iconPath: './minigames/gunny/gunner-knight.webp',
  },
  {
    id: 'mage',
    nameVi: 'Pháp Sư Lửa',
    nameEn: 'Pyro Mage',
    nameJa: '炎の魔導士',
    accent: '#dc2626',
    iconPath: './minigames/gunny/gunner-mage.webp',
  },
  {
    id: 'ranger',
    nameVi: 'Xạ Thủ Gió',
    nameEn: 'Wind Ranger',
    nameJa: '風の狙撃手',
    accent: '#059669',
    iconPath: './minigames/gunny/gunner-ranger.webp',
  },
  {
    id: 'cyber',
    nameVi: 'Chiến Binh Công Nghệ',
    nameEn: 'Cyber Trooper',
    nameJa: 'サイバー兵',
    accent: '#0891b2',
    iconPath: './minigames/gunny/gunner-cyber.webp',
  },
];

export const GUNNY_MAP_OPTIONS: ReadonlyArray<GunnyMapOption> = [
  {
    id: 'bridge',
    nameVi: 'Cầu Treo Gà Rừng',
    nameEn: 'Jungle Suspension Bridge',
    nameJa: '密林の吊り橋',
    tagVi: 'Đào hố cực nhanh',
    tagEn: 'Fast Pit-KO deck',
    tagJa: '落とし穴決戦',
    accent: '#15803d',
    bannerPath: './minigames/gunny/arena-bridge.webp',
  },
  {
    id: 'gulu',
    nameVi: 'Vương Quốc Gà',
    nameEn: 'Gulu Kingdom',
    nameJa: 'グル王国',
    tagVi: 'Thành trì cổ điển',
    tagEn: 'Classic citadel',
    tagJa: '王道キャッスル',
    accent: '#ca8a04',
    bannerPath: './minigames/gunny/arena-gulu.webp',
  },
  {
    id: 'antcave',
    nameVi: 'Hang Kiến Cổ Đại',
    nameEn: 'Ancient Ant Cave',
    nameJa: '古代アリの巣',
    tagVi: 'Địa hình tầng lớp',
    tagEn: 'Layered ledges',
    tagJa: '多層ダンジョン',
    accent: '#b45309',
    bannerPath: './minigames/gunny/arena-antcave.webp',
  },
  {
    id: 'icepeak',
    nameVi: 'Băng Đảo Tuyết Sơn',
    nameEn: 'Frostpeak Glacier',
    nameJa: '極寒の雪山',
    tagVi: 'Gió mạnh biến thiên',
    tagEn: 'High wind variance',
    tagJa: '強風ステージ',
    accent: '#0284c7',
    bannerPath: './minigames/gunny/arena-icepeak.webp',
  },
  {
    id: 'volcano',
    nameVi: 'Pháo Đài Hắc Ám',
    nameEn: 'Dark Obsidian Fortress',
    nameJa: '暗黒火山要塞',
    tagVi: 'Vực dung nham',
    tagEn: 'Magma abyss',
    tagJa: '溶岩の深淵',
    accent: '#b91c1c',
    bannerPath: './minigames/gunny/arena-volcano.webp',
  },
];

export const GUNNY_BOSS_OPTIONS: ReadonlyArray<GunnyBossOption> = [
  {
    id: 'ant_queen',
    mapId: 'antcave',
    nameVi: 'Kiến Chúa',
    nameEn: 'Ant Queen',
    nameJa: '女王アリ',
    subtitleVi: 'Ải 1: Hang Kiến Cổ Đại',
    subtitleEn: 'Stage 1: Ancient Ant Cave',
    subtitleJa: '第1戦: 古代アリの巣',
    maxHp: 4200,
    stage: 1,
    accent: '#b45309',
    iconPath: './minigames/gunny/boss-antqueen.webp',
  },
  {
    id: 'gulu_king',
    mapId: 'gulu',
    nameVi: 'Vua Gà Gulu',
    nameEn: 'Gulu Chicken King',
    nameJa: 'グル国王',
    subtitleVi: 'Ải 2: Tường Băng & Phá Băng',
    subtitleEn: 'Stage 2: Ice Wall & Shatter',
    subtitleJa: '第2戦: 氷壁と氷砕撃',
    maxHp: 5600,
    stage: 2,
    accent: '#d97706',
    iconPath: './minigames/gunny/boss-guluking.webp',
  },
  {
    id: 'mathias',
    mapId: 'volcano',
    nameVi: 'Vua Bom Mathias',
    nameEn: 'Bomb King Mathias',
    nameJa: '爆弾王マティアス',
    subtitleVi: 'Ải 3: Ngắt Cuồng Nộ Điểm Yếu',
    subtitleEn: 'Stage 3: Weak-Point Interrupt',
    subtitleJa: '第3戦: 弱点チャージ阻止',
    maxHp: 6800,
    stage: 3,
    accent: '#dc2626',
    iconPath: './minigames/gunny/boss-mathias.webp',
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

export function normalizeGunnyWeaponId(raw: unknown): GunnyWeaponId {
  const s = asString(raw).toLowerCase();
  if (
    s === 'lugach' ||
    s === 'samset' ||
    s === 'phao' ||
    s === 'phitieu' ||
    s === 'luudan' ||
    s === 'tulanh' ||
    s === 'boomerang' ||
    s === 'ronglua'
  ) {
    return s;
  }
  return 'lugach';
}

export function normalizeGunnyAvatarId(raw: unknown): GunnyAvatarId {
  const s = asString(raw).toLowerCase();
  if (s === 'knight' || s === 'mage' || s === 'ranger' || s === 'cyber') {
    return s;
  }
  return 'knight';
}

export function normalizeGunnyMapId(raw: unknown): GunnyMapId {
  const s = asString(raw).toLowerCase();
  if (s === 'bridge' || s === 'gulu' || s === 'antcave' || s === 'icepeak' || s === 'volcano') {
    return s;
  }
  return 'bridge';
}

export function normalizeGunnyBossId(raw: unknown): GunnyBossId | undefined {
  const s = asString(raw).toLowerCase();
  if (s === 'ant_queen' || s === 'gulu_king' || s === 'mathias') {
    return s;
  }
  return undefined;
}

function buildIdentityHeaders(guestToken?: string | null): Record<string, string> {
  const effective = guestToken !== undefined ? guestToken : readStoredGuestToken();
  const headers: Record<string, string> = {};
  if (effective && effective.trim().length > 0) {
    headers['X-Guest-Token'] = effective.trim();
  }
  return headers;
}

function normalizeLeaderboardEntry(
  raw: unknown,
  fallbackRank: number,
): GunnyLeaderboardEntry | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const playerType = rec.playerType === 'guest' ? 'guest' : 'user';
  return {
    rank: Math.max(1, asNumber(rec.rank, fallbackRank)),
    playerType,
    playerId: asString(rec.playerId || rec.id),
    displayName: asString(rec.displayName || rec.username, 'Xạ Thủ Gà'),
    username: asString(rec.username) || null,
    avatarUrl: asString(rec.avatarUrl) || null,
    elo: asNumber(rec.elo ?? rec.eloRating, 1200),
    gamesPlayed: Math.max(0, asNumber(rec.gamesPlayed, 0)),
    wins: Math.max(0, asNumber(rec.wins, 0)),
    bossClears: Math.max(0, asNumber(rec.bossClears, 0)),
    totalDamage: Math.max(0, asNumber(rec.totalDamage, 0)),
    pitKos: Math.max(0, asNumber(rec.pitKos, 0)),
    bestHit: Math.max(0, asNumber(rec.bestHit, 0)),
    bestScore: Math.max(0, asNumber(rec.bestScore, 0)),
  };
}

function normalizeGunnyRoom(raw: unknown): GunnyRoomSummary | null {
  const root = asRecord(raw);
  if (!root) return null;
  const rec = asRecord(root.room) ?? root;
  const id = asString(rec.id || rec.roomId);
  const code = asString(rec.code || rec.roomCode);
  if (!id && !code) return null;

  const rawMode = asString(rec.mode);
  const mode: GunnyGameMode =
    rawMode === 'boss_raid' || rawMode === 'online_pvp' ? rawMode : 'solo_pvp';
  const rawStatus = asString(rec.status);
  const status: 'waiting' | 'playing' | 'finished' =
    rawStatus === 'playing' || rawStatus === 'finished' ? rawStatus : 'waiting';
  const rawDiff = asString(rec.botDifficulty);
  const botDifficulty: GunnyBotDifficulty =
    rawDiff === 'easy' || rawDiff === 'hard' ? rawDiff : 'medium';

  const rawPlayers = Array.isArray(rec.players) ? rec.players : [];
  const players: GunnyRoomPlayerSummary[] = [];
  for (const item of rawPlayers) {
    const p = asRecord(item);
    if (!p) continue;
    const pType = p.playerType === 'user' || p.playerType === 'guest' ? p.playerType : 'bot';
    players.push({
      id: asString(p.id),
      playerType: pType,
      playerId: asString(p.playerId) || null,
      displayName: asString(p.displayName, 'Gunner'),
      team: asNumber(p.team, 1),
      weaponId: normalizeGunnyWeaponId(p.weaponId),
      avatarId: normalizeGunnyAvatarId(p.avatarId),
      isHost: asBoolean(p.isHost, false),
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
    mapId: normalizeGunnyMapId(rec.mapId),
    bossId: normalizeGunnyBossId(rec.bossId) ?? null,
    maxPlayers: Math.max(2, Math.min(4, asNumber(rec.maxPlayers, 2))),
    botDifficulty,
    hostPlayerId: asString(rec.hostActorId || rec.hostPlayerId),
    players,
    gameState: asRecord(rec.gameState),
    version: asNumber(rec.version, 1),
    createdAt: asString(rec.createdAt, now),
    updatedAt: asString(rec.updatedAt, now),
  };
}

export function readLocalGunnyStats(): LocalGunnyStats {
  'background only';
  const raw = getNativeStorageItem(MINIGAME_GUNNY_LOCAL_STATS_KEY);
  if (!raw) {
    return {
      gamesPlayed: 0,
      wins: 0,
      bossClears: 0,
      pitKos: 0,
      totalDamage: 0,
      bestScore: 0,
      elo: 1200,
    };
  }
  try {
    const rec = asRecord(JSON.parse(raw));
    return {
      gamesPlayed: asNumber(rec?.gamesPlayed, 0),
      wins: asNumber(rec?.wins, 0),
      bossClears: asNumber(rec?.bossClears, 0),
      pitKos: asNumber(rec?.pitKos, 0),
      totalDamage: asNumber(rec?.totalDamage, 0),
      bestScore: asNumber(rec?.bestScore, 0),
      elo: asNumber(rec?.elo, 1200),
    };
  } catch {
    return {
      gamesPlayed: 0,
      wins: 0,
      bossClears: 0,
      pitKos: 0,
      totalDamage: 0,
      bestScore: 0,
      elo: 1200,
    };
  }
}

export function recordLocalGunnyResult(evt: Partial<GunnyScoreUpdatedEvent>): LocalGunnyStats {
  'background only';
  const prev = readLocalGunnyStats();
  const won = Boolean(evt.won);
  const delta =
    typeof evt.eloDelta === 'number' && Number.isFinite(evt.eloDelta)
      ? Math.round(evt.eloDelta)
      : won
        ? 26
        : -12;
  const next: LocalGunnyStats = {
    gamesPlayed: prev.gamesPlayed + 1,
    wins: prev.wins + (won ? 1 : 0),
    bossClears: prev.bossClears + (evt.bossCleared ? 1 : 0),
    pitKos: prev.pitKos + Math.max(0, Math.round(asNumber(evt.pitKos, 0))),
    totalDamage: prev.totalDamage + Math.max(0, Math.round(asNumber(evt.damageDealt, 0))),
    bestScore: Math.max(prev.bestScore, Math.round(asNumber(evt.score, 0))),
    elo: Math.max(800, prev.elo + delta),
  };
  setNativeStorageItem(MINIGAME_GUNNY_LOCAL_STATS_KEY, JSON.stringify(next));
  return next;
}

export interface FetchGunnyLeaderboardParams {
  filter?: GunnyLeaderboardFilter;
  sort?: GunnyLeaderboardSort;
  limit?: number;
  offset?: number;
  authToken?: string | null;
  guestToken?: string | null;
}

export async function getGunnyLeaderboard(
  params: FetchGunnyLeaderboardParams = {},
): Promise<GunnyLeaderboardResponse> {
  'background only';
  const filter = params.filter ?? 'all';
  const sort = params.sort ?? 'elo';
  const limit = params.limit ?? 20;
  const offset = params.offset ?? 0;

  const qs = `filter=${encodeURIComponent(filter)}&sort=${encodeURIComponent(sort)}&limit=${limit}&offset=${offset}`;
  const raw = await apiRequest<unknown>(
    `${API_ENDPOINTS.MINIGAMES}/gunny/leaderboard?${qs}`,
    {
      method: 'GET',
      token: params.authToken,
      headers: buildIdentityHeaders(params.guestToken),
      timeoutMs: 10_000,
    },
  );
  const rec = asRecord(raw);
  const rawEntries = Array.isArray(rec?.entries) ? rec.entries : [];
  const entries: GunnyLeaderboardEntry[] = [];
  for (let i = 0; i < rawEntries.length; i += 1) {
    const entry = normalizeLeaderboardEntry(rawEntries[i], offset + i + 1);
    if (entry) entries.push(entry);
  }
  const myEntry = normalizeLeaderboardEntry(rec?.myEntry ?? rec?.self ?? null, 0);
  return {
    entries,
    myEntry,
    total: asNumber(rec?.total, entries.length),
    filter,
    sort,
  };
}

export async function listGunnyRooms(
  authToken?: string | null,
  guestToken?: string | null,
): Promise<GunnyRoomSummary[]> {
  'background only';
  const raw = await apiRequest<unknown>(`${API_ENDPOINTS.MINIGAMES}/gunny/rooms`, {
    method: 'GET',
    token: authToken,
    headers: buildIdentityHeaders(guestToken),
    timeoutMs: 8_000,
  });
  const rec = asRecord(raw);
  const arr = Array.isArray(rec?.rooms) ? rec.rooms : Array.isArray(raw) ? raw : [];
  const rooms: GunnyRoomSummary[] = [];
  for (const item of arr) {
    const room = normalizeGunnyRoom(item);
    if (room) rooms.push(room);
  }
  return rooms;
}

export async function createGunnyRoom(
  payload: CreateGunnyRoomPayload,
  authToken?: string | null,
  guestToken?: string | null,
): Promise<GunnyRoomSummary> {
  'background only';
  const raw = await apiRequest<unknown>(`${API_ENDPOINTS.MINIGAMES}/gunny/rooms`, {
    method: 'POST',
    token: authToken,
    headers: buildIdentityHeaders(guestToken),
    body: payload,
    timeoutMs: 10_000,
  });
  const room = normalizeGunnyRoom(raw);
  if (!room) throw new Error('Invalid Gunny room response');
  return room;
}

export async function getGunnyRoom(
  roomIdOrCode: string,
  authToken?: string | null,
  guestToken?: string | null,
): Promise<GunnyRoomSummary> {
  'background only';
  const raw = await apiRequest<unknown>(
    `${API_ENDPOINTS.MINIGAMES}/gunny/rooms/${encodeURIComponent(roomIdOrCode.trim())}`,
    {
      method: 'GET',
      token: authToken,
      headers: buildIdentityHeaders(guestToken),
      timeoutMs: 8_000,
    },
  );
  const room = normalizeGunnyRoom(raw);
  if (!room) throw new Error('Gunny room not found');
  return room;
}

export async function joinGunnyRoom(
  roomIdOrCode: string,
  payload: { weaponId: GunnyWeaponId; avatarId: GunnyAvatarId; team?: number },
  authToken?: string | null,
  guestToken?: string | null,
): Promise<GunnyRoomSummary> {
  'background only';
  const raw = await apiRequest<unknown>(
    `${API_ENDPOINTS.MINIGAMES}/gunny/rooms/${encodeURIComponent(roomIdOrCode.trim())}/join`,
    {
      method: 'POST',
      token: authToken,
      headers: buildIdentityHeaders(guestToken),
      body: payload,
      timeoutMs: 10_000,
    },
  );
  const room = normalizeGunnyRoom(raw);
  if (!room) throw new Error('Failed to join Gunny room');
  return room;
}

export async function updateGunnyLoadout(
  roomId: string,
  payload: {
    weaponId?: GunnyWeaponId;
    avatarId?: GunnyAvatarId;
    mapId?: GunnyMapId;
    bossId?: GunnyBossId;
    team?: number;
  },
  authToken?: string | null,
  guestToken?: string | null,
): Promise<GunnyRoomSummary> {
  'background only';
  const raw = await apiRequest<unknown>(
    `${API_ENDPOINTS.MINIGAMES}/gunny/rooms/${encodeURIComponent(roomId.trim())}/loadout`,
    {
      method: 'POST',
      token: authToken,
      headers: buildIdentityHeaders(guestToken),
      body: payload,
      timeoutMs: 8_000,
    },
  );
  const room = normalizeGunnyRoom(raw);
  if (!room) throw new Error('Failed to update Gunny loadout');
  return room;
}

export async function startGunnyRoom(
  roomId: string,
  authToken?: string | null,
  guestToken?: string | null,
): Promise<GunnyRoomSummary> {
  'background only';
  const raw = await apiRequest<unknown>(
    `${API_ENDPOINTS.MINIGAMES}/gunny/rooms/${encodeURIComponent(roomId.trim())}/start`,
    {
      method: 'POST',
      token: authToken,
      headers: buildIdentityHeaders(guestToken),
      body: {},
      timeoutMs: 10_000,
    },
  );
  const room = normalizeGunnyRoom(raw);
  if (!room) throw new Error('Failed to start Gunny room');
  return room;
}

export async function leaveGunnyRoom(
  roomId: string,
  authToken?: string | null,
  guestToken?: string | null,
): Promise<void> {
  'background only';
  await apiRequest<unknown>(
    `${API_ENDPOINTS.MINIGAMES}/gunny/rooms/${encodeURIComponent(roomId.trim())}/leave`,
    {
      method: 'POST',
      token: authToken,
      headers: buildIdentityHeaders(guestToken),
      body: {},
      timeoutMs: 6_000,
    },
  );
}

export function openGunnyOverlay(
  payload: Omit<OpenGunnyOverlayPayload, 'apiBaseUrl'> & { apiBaseUrl?: string },
): Promise<{ ok: boolean; error?: string }> {
  'background only';
  return new Promise((resolve) => {
    try {
      const bridge = getNativeModulesRuntime()?.bridge;
      if (!bridge || typeof bridge.call !== 'function') {
        resolve({ ok: false, error: 'bridge_unavailable' });
        return;
      }
      const fullPayload: OpenGunnyOverlayPayload = {
        ...payload,
        apiBaseUrl: payload.apiBaseUrl ?? getApiBaseUrl(),
      };
      bridge.call(
        'minigame.openGunny',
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
