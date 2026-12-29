import type { LocaleCode, ThemeMode, ThemePresetId } from '../../shell/shellTypes';

export const GUNNY_WORLD = {
  WIDTH: 1600,
  HEIGHT: 900,
  ABYSS_Y: 885,
  CELL_SIZE: 2,
  GRID_W: 800,
  GRID_H: 450,
  DT: 0.04,
  MAX_SIM_STEPS: 250,
  MAP_WEIGHT: 70.0,
  MAP_DRAG: 1.0,
  STEP_X: 2,
  MAX_CLIMB_Y: 7,
  MAX_DROP_STEP_Y: 12,
  WALK_ENERGY_PER_STEP: 2,
  GUIDE_LOCK_RADIUS: 160,
  GUIDE_LOCK_SPEED: 950,
  MAX_DANDER: 200,
  TURN_DURATION_SEC: 20,
} as const;

export type WeaponId =
  | 'lugach'
  | 'samset'
  | 'phao'
  | 'phitieu'
  | 'luudan'
  | 'tulanh'
  | 'boomerang'
  | 'ronglua';

export type ItemId =
  | 'add_two'
  | 'add_one'
  | 'triple'
  | 'dmg_50'
  | 'dmg_40'
  | 'dmg_30'
  | 'dmg_20'
  | 'dmg_10'
  | 'fly'
  | 'frost'
  | 'heal'
  | 'hide'
  | 'guide'
  | 'pierce'
  | 'no_hole'
  | 'vane';

export type MapId = 'bridge' | 'gulu' | 'antcave' | 'icepeak' | 'volcano';
export type BossId = 'ant_queen' | 'gulu_king' | 'mathias';
export type AvatarId = 'knight' | 'mage' | 'ranger' | 'cyber';
export type GunnyMode = 'solo_pvp' | 'boss_raid' | 'online_pvp';
export type BotDifficulty = 'easy' | 'medium' | 'hard';
export type ActorKind = 'player' | 'bot' | 'boss' | 'minion';
export type MinionKind = 'worker_ant' | 'gulu_guard' | 'bombling';

export interface WeaponSpec {
  id: WeaponId;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  minAngle: number;
  maxAngle: number;
  baseDamage: number;
  atkBonus: number;
  defBonus: number;
  agiBonus: number;
  lukBonus: number;
  delay: number;
  craterRadius: number;
  blastRadius: number;
  weight: number;
  wind: number;
  drag: number;
  mass: number;
  powMultiplier: number;
  powCraterRadius: number;
  powExtraShots: number;
  powCritBonusPct: number;
  powAppliesFrost?: boolean;
  powAppliesBurn?: boolean;
  powNameVi: string;
  powNameEn: string;
  powNameJa: string;
  accentHex: string;
  trailHex: string;
  assetFile: string;
}

export interface ItemSpec {
  id: ItemId;
  row: 1 | 2;
  shortLabel: string;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  energyCost: number;
  delayCost: number;
  cooldownTurns?: number;
  maxCharges?: number;
  accentHex: string;
}

export interface MapSpec {
  id: MapId;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  weight: number;
  drag: number;
  windSpread: number;
  skyTopHex: string;
  skyBottomHex: string;
  crustHex: string;
  soilHex: string;
  deepSoilHex: string;
  bedrockHex: string;
  abyssHex: string;
  backdropFile: string;
  team1Spawns: ReadonlyArray<{ x: number; y: number }>;
  team2Spawns: ReadonlyArray<{ x: number; y: number }>;
  bossSpawn: { x: number; y: number };
}

export interface BossSpec {
  id: BossId;
  mapId: MapId;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  maxHp: number;
  baseDamage: number;
  attack: number;
  defence: number;
  agility: number;
  lucky: number;
  baseGuard: number;
  delay: number;
  minionKind: MinionKind;
  minionHp: number;
  hitboxHalfW: number;
  hitboxHeight: number;
  accentHex: string;
  assetFile: string;
}

export interface AvatarSpec {
  id: AvatarId;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  accentHex: string;
  assetFile: string;
}

export interface CraterRecord {
  x: number;
  y: number;
  radius: number;
}

export interface GunnyCrystalWall {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  hp: number;
  maxHp: number;
}

export interface GunnyActorStatus {
  frozenTurns: number;
  stealthTurns: number;
  noHoleTurns: number;
  burnTurns: number;
  burnDamage: number;
  sealTurns: number;
  fatigueTurns: number;
}

export interface GunnyActor {
  id: string;
  name: string;
  kind: ActorKind;
  team: 1 | 2;
  alive: boolean;
  koReason?: 'damage' | 'abyss' | null;
  x: number;
  y: number;
  facing: -1 | 1;
  angle: number;
  hp: number;
  maxHp: number;
  energy: number;
  maxEnergy: number;
  dander: number;
  delay: number;
  grade: number;
  baseDamage: number;
  baseGuard: number;
  attack: number;
  defence: number;
  agility: number;
  lucky: number;
  weaponId: WeaponId;
  avatarId: AvatarId;
  bossId?: BossId;
  minionKind?: MinionKind;
  bossCycleIndex?: number;
  rageState?: 'idle' | 'charging' | 'stunned';
  rageDamageTaken?: number;
  sweepSide?: -1 | 1;
  hitboxHalfW: number;
  hitboxHeight: number;
  status: GunnyActorStatus;
  flyCooldown: number;
  itemCharges: Partial<Record<ItemId, number>>;
  // Per-turn active combat modifiers (reset each turn)
  turnItemsUsed: ItemId[];
  turnShootCount: number;
  turnBallCount: number;
  turnDamagePlus: number;
  turnShootMinus: number;
  turnControlBall: boolean;
  turnIgnoreArmor: boolean;
  turnPowActive: boolean;
  turnSpecialBall: 'normal' | 'fly' | 'frost';
  // Match stats
  damageDealt: number;
  kills: number;
  pitKos: number;
  bestHit: number;
  botDifficulty?: BotDifficulty;
}

export interface GunnyProjectileHit {
  targetId: string;
  damage: number;
  isCrit: boolean;
  thawed?: boolean;
  froze?: boolean;
  burned?: boolean;
  sealed?: boolean;
  killed?: boolean;
  abyssKo?: boolean;
  newHp: number;
  newX: number;
  newY: number;
}

export interface GunnyReplayProjectile {
  index: number;
  delayMs: number;
  ballStyle: 'normal' | 'pow' | 'fly' | 'frost' | 'acid' | 'boss_cannon';
  guidedLock?: boolean;
  points: Array<{ x: number; y: number; t: number }>;
  impact: {
    x: number;
    y: number;
    hitType: 'terrain' | 'entity' | 'out_of_bounds' | 'wall';
    craterRadius: number;
    dug: boolean;
    hits: GunnyProjectileHit[];
  };
}

export interface GunnyBossEvent {
  kind:
    | 'quake'
    | 'summon'
    | 'crystal_wall'
    | 'shatter'
    | 'sweep'
    | 'rage_charge'
    | 'rage_interrupt'
    | 'rage_wipe'
    | 'heal'
    | 'bombling_explode';
  label: string;
  x?: number;
  y?: number;
  damage?: number;
  targetIds?: string[];
}

export interface GunnyShotReplay {
  seq: number;
  shooterId: string;
  shooterName: string;
  weaponId: WeaponId;
  usedItems: ItemId[];
  isPow: boolean;
  isFly: boolean;
  isFrost: boolean;
  angle: number;
  power: number;
  facing: -1 | 1;
  windBefore: number;
  projectiles: GunnyReplayProjectile[];
  bossEvents?: GunnyBossEvent[];
}

export interface GunnyGameState {
  matchId: string;
  mode: GunnyMode;
  mapId: MapId;
  bossId?: BossId | null;
  terrainSeed: number;
  phase: 'playing' | 'finished';
  turnNumber: number;
  activeActorId: string;
  windTenths: number;
  nextWindTenths: number;
  actors: GunnyActor[];
  craters: CraterRecord[];
  crystalWalls: GunnyCrystalWall[];
  lastShotReplay: GunnyShotReplay | null;
  telegraphBanner: string | null;
  winnerTeam: 1 | 2 | null;
  bossCleared: boolean;
  version: number;
  rngState: number;
}

export type GunnyAction =
  | { type: 'move'; direction: -1 | 1; steps: number }
  | { type: 'use_item'; itemId: ItemId }
  | { type: 'toggle_pow' }
  | { type: 'fire'; angle: number; power: number; facing?: -1 | 1; turnSecondsUsed?: number }
  | { type: 'skip' };

export interface GunnyLaunchConfig {
  mode: GunnyMode;
  mapId: MapId;
  bossId?: BossId;
  weaponId: WeaponId;
  avatarId: AvatarId;
  teamSize: 1 | 2;
  botDifficulty: BotDifficulty;
  playerName: string;
  isGuest: boolean;
  accessToken?: string | null;
  guestToken?: string | null;
  apiBaseUrl: string;
  roomId?: string;
  roomCode?: string;
  myPlayerId?: string;
  initialState?: Record<string, unknown> | null;
  locale: LocaleCode;
  theme: ThemeMode;
  themePreset: ThemePresetId;
}

export interface GunnyScoreReport {
  game: 'gunny';
  won: boolean;
  score: number;
  damageDealt: number;
  pitKos: number;
  bossCleared: boolean;
  mode: GunnyMode;
  eloDelta: number;
}

export function parseGunnyLaunchConfig(
  data: Record<string, unknown> | undefined,
  defaults: {
    locale: LocaleCode;
    theme: ThemeMode;
    themePreset: ThemePresetId;
    apiBaseUrl: string;
  },
): GunnyLaunchConfig {
  const rec = data ?? {};
  const rawMode = typeof rec.mode === 'string' ? rec.mode : 'solo_pvp';
  const mode: GunnyMode =
    rawMode === 'boss_raid' || rawMode === 'online_pvp' ? rawMode : 'solo_pvp';
  const rawMap = typeof rec.mapId === 'string' ? rec.mapId : 'bridge';
  const mapId: MapId =
    rawMap === 'gulu' || rawMap === 'antcave' || rawMap === 'icepeak' || rawMap === 'volcano'
      ? rawMap
      : 'bridge';
  const rawBoss = typeof rec.bossId === 'string' ? rec.bossId : '';
  const bossId: BossId | undefined =
    rawBoss === 'ant_queen' || rawBoss === 'gulu_king' || rawBoss === 'mathias'
      ? rawBoss
      : mode === 'boss_raid'
        ? 'ant_queen'
        : undefined;
  const rawWeapon = typeof rec.weaponId === 'string' ? rec.weaponId : 'lugach';
  const weaponId: WeaponId =
    rawWeapon === 'samset' ||
    rawWeapon === 'phao' ||
    rawWeapon === 'phitieu' ||
    rawWeapon === 'luudan' ||
    rawWeapon === 'tulanh' ||
    rawWeapon === 'boomerang' ||
    rawWeapon === 'ronglua'
      ? rawWeapon
      : 'lugach';
  const rawAvatar = typeof rec.avatarId === 'string' ? rec.avatarId : 'knight';
  const avatarId: AvatarId =
    rawAvatar === 'mage' || rawAvatar === 'ranger' || rawAvatar === 'cyber'
      ? rawAvatar
      : 'knight';
  const rawDiff = typeof rec.botDifficulty === 'string' ? rec.botDifficulty : 'medium';
  const botDifficulty: BotDifficulty =
    rawDiff === 'easy' || rawDiff === 'hard' ? rawDiff : 'medium';
  const teamSize: 1 | 2 = rec.teamSize === 2 ? 2 : 1;
  const locale: LocaleCode =
    rec.locale === 'en' || rec.locale === 'ja' || rec.locale === 'vi'
      ? rec.locale
      : defaults.locale;
  const theme: ThemeMode =
    rec.theme === 'light' || rec.theme === 'dark' ? rec.theme : defaults.theme;
  const themePreset: ThemePresetId =
    typeof rec.themePreset === 'string' && rec.themePreset.trim()
      ? (rec.themePreset as ThemePresetId)
      : defaults.themePreset;

  return {
    mode,
    mapId,
    ...(bossId ? { bossId } : {}),
    weaponId,
    avatarId,
    teamSize,
    botDifficulty,
    playerName:
      typeof rec.playerName === 'string' && rec.playerName.trim()
        ? rec.playerName.trim()
        : 'Xạ Thủ Gà',
    isGuest: Boolean(rec.isGuest),
    accessToken:
      typeof rec.accessToken === 'string' && rec.accessToken.trim()
        ? rec.accessToken.trim()
        : null,
    guestToken:
      typeof rec.guestToken === 'string' && rec.guestToken.trim() ? rec.guestToken.trim() : null,
    apiBaseUrl:
      typeof rec.apiBaseUrl === 'string' && rec.apiBaseUrl.trim()
        ? rec.apiBaseUrl.trim().replace(/\/+$/, '')
        : defaults.apiBaseUrl,
    ...(typeof rec.roomId === 'string' && rec.roomId.trim() ? { roomId: rec.roomId.trim() } : {}),
    ...(typeof rec.roomCode === 'string' && rec.roomCode.trim()
      ? { roomCode: rec.roomCode.trim() }
      : {}),
    ...(typeof rec.myPlayerId === 'string' && rec.myPlayerId.trim()
      ? { myPlayerId: rec.myPlayerId.trim() }
      : {}),
    initialState:
      rec.initialState && typeof rec.initialState === 'object'
        ? (rec.initialState as Record<string, unknown>)
        : null,
    locale,
    theme,
    themePreset,
  };
}
