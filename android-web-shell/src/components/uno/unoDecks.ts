import type {
  UnoActiveColor,
  UnoAvatarId,
  UnoAvatarSpec,
  UnoCard,
  UnoCardCode,
  UnoColor,
  UnoEmoteId,
  UnoEmoteSpec,
  UnoMatchState,
  UnoMode,
  UnoOverlayScoreReport,
  UnoPlayerState,
  UnoRulesConfig,
  UnoTableTheme,
  UnoTableThemeSpec,
} from './unoTypes';

export const UNO_COLORS: readonly UnoActiveColor[] = ['R', 'Y', 'G', 'B'];

export const UNO_INITIAL_HAND_SIZE = 7;

export const UNO_GRACE_WINDOW_MS = 1_200;

export const UNO_LAST_STANDING_BONUS = 250;

export const UNO_ALL_ASSET_FILES = [
  'poster_uno_studio_hd.webp',
  'felt_classic_emerald.webp',
  'felt_party_arcade.webp',
  'felt_nomercy_obsidian.webp',
  'felt_tournament_royal.webp',
  'cardback_studio_classic.webp',
  'cardback_nomercy_chaos.webp',
  'avatar_chibi_fox.webp',
  'avatar_chibi_shiba.webp',
  'avatar_chibi_oni.webp',
  'avatar_chibi_panda.webp',
  'avatar_chibi_cat.webp',
  'avatar_chibi_owl.webp',
  'emblem_wild_prism.webp',
  'emblem_nomercy_skullflame.webp',
  'emblem_chaos_vortex.webp',
  'emblem_skip_everyone_bolt.webp',
  'emblem_reverse_draw_shield.webp',
  'emblem_uno_crown_callout.webp',
] as const;

export function resolveUnoAssetUrl(fileName: string): string {
  const clean = fileName.replace(/^\/+/, '');
  try {
    if (typeof window !== 'undefined' && window.location?.pathname?.startsWith('/_mobile')) {
      return `/_mobile/minigames/uno/${clean}`;
    }
  } catch {
    // Fallback to relative asset path
  }
  return `./minigames/uno/${clean}`;
}

export const UNO_EMBLEM_FILES = {
  wildPrism: 'emblem_wild_prism.webp',
  noMercySkull: 'emblem_nomercy_skullflame.webp',
  chaosVortex: 'emblem_chaos_vortex.webp',
  skipEveryoneBolt: 'emblem_skip_everyone_bolt.webp',
  reverseDrawShield: 'emblem_reverse_draw_shield.webp',
  unoCrown: 'emblem_uno_crown_callout.webp',
} as const;

export type UnoEmblemKey = keyof typeof UNO_EMBLEM_FILES;

export function getUnoEmblemUrl(key: UnoEmblemKey): string {
  return resolveUnoAssetUrl(UNO_EMBLEM_FILES[key]);
}

export function getUnoCardBackUrl(mode: UnoMode): string {
  return resolveUnoAssetUrl(
    mode === 'no_mercy' ? 'cardback_nomercy_chaos.webp' : 'cardback_studio_classic.webp',
  );
}

export const UNO_AVATARS: Record<UnoAvatarId, UnoAvatarSpec> = {
  fox: {
    id: 'fox',
    nameVi: 'Cáo Lửa',
    nameEn: 'Blaze Fox',
    nameJa: 'ブレイズフォックス',
    accentColor: '#e11d48',
    assetFile: 'avatar_chibi_fox.webp',
  },
  shiba: {
    id: 'shiba',
    nameVi: 'Shiba Vàng',
    nameEn: 'Lucky Shiba',
    nameJa: 'ラッキー柴',
    accentColor: '#d97706',
    assetFile: 'avatar_chibi_shiba.webp',
  },
  oni: {
    id: 'oni',
    nameVi: 'Tiểu Quỷ Oni',
    nameEn: 'Chaos Oni',
    nameJa: 'カオス鬼',
    accentColor: '#9333ea',
    assetFile: 'avatar_chibi_oni.webp',
  },
  panda: {
    id: 'panda',
    nameVi: 'Gấu Trúc Zen',
    nameEn: 'Zen Panda',
    nameJa: '禅パンダ',
    accentColor: '#059669',
    assetFile: 'avatar_chibi_panda.webp',
  },
  cat: {
    id: 'cat',
    nameVi: 'Mèo Tốc Độ',
    nameEn: 'Turbo Cat',
    nameJa: 'ターボキャット',
    accentColor: '#0284c7',
    assetFile: 'avatar_chibi_cat.webp',
  },
  owl: {
    id: 'owl',
    nameVi: 'Cú Học Giả',
    nameEn: 'Sage Owl',
    nameJa: '賢者フクロウ',
    accentColor: '#4f46e5',
    assetFile: 'avatar_chibi_owl.webp',
  },
};

export const UNO_AVATAR_LIST: readonly UnoAvatarSpec[] = [
  UNO_AVATARS.fox,
  UNO_AVATARS.shiba,
  UNO_AVATARS.oni,
  UNO_AVATARS.panda,
  UNO_AVATARS.cat,
  UNO_AVATARS.owl,
];

export function getUnoAvatarUrl(avatarId: UnoAvatarId): string {
  const spec = UNO_AVATARS[avatarId] ?? UNO_AVATARS.fox;
  return resolveUnoAssetUrl(spec.assetFile);
}

export const UNO_TABLE_THEMES: Record<UnoTableTheme, UnoTableThemeSpec> = {
  emerald: {
    id: 'emerald',
    nameVi: 'Thảm Ngọc Lục Bảo',
    nameEn: 'Classic Emerald',
    nameJa: 'クラシック・エメラルド',
    accentColor: '#059669',
    feltFile: 'felt_classic_emerald.webp',
  },
  arcade: {
    id: 'arcade',
    nameVi: 'Sàn Đấu Party Neon',
    nameEn: 'Party Arcade',
    nameJa: 'パーティ・アーケード',
    accentColor: '#0284c7',
    feltFile: 'felt_party_arcade.webp',
  },
  obsidian: {
    id: 'obsidian',
    nameVi: 'Hắc Diện No Mercy',
    nameEn: 'No Mercy Obsidian',
    nameJa: 'ノーマーシー・オブシディアン',
    accentColor: '#e11d48',
    feltFile: 'felt_nomercy_obsidian.webp',
  },
  royal: {
    id: 'royal',
    nameVi: 'Hoàng Gia Vô Địch',
    nameEn: 'Tournament Royal',
    nameJa: 'ロイヤル・トーナメント',
    accentColor: '#d97706',
    feltFile: 'felt_tournament_royal.webp',
  },
};

export function getUnoFeltUrl(theme: UnoTableTheme): string {
  const spec = UNO_TABLE_THEMES[theme] ?? UNO_TABLE_THEMES.emerald;
  return resolveUnoAssetUrl(spec.feltFile);
}

export const UNO_EMOTES: Record<UnoEmoteId, UnoEmoteSpec> = {
  nice: {
    id: 'nice',
    symbol: '🔥',
    labelVi: 'Đỉnh đấy!',
    labelEn: 'Nice play!',
    labelJa: 'ナイス!',
  },
  gg: {
    id: 'gg',
    symbol: '🏆',
    labelVi: 'GG!',
    labelEn: 'GG!',
    labelJa: 'GG!',
  },
  sweat: {
    id: 'sweat',
    symbol: '😅',
    labelVi: 'Căng quá!',
    labelEn: 'Sweating!',
    labelJa: 'ピンチ!',
  },
  boom: {
    id: 'boom',
    symbol: '💥',
    labelVi: 'Nổ tung!',
    labelEn: 'BOOM!',
    labelJa: 'ドカン!',
  },
  uno: {
    id: 'uno',
    symbol: '👑',
    labelVi: 'UNO!',
    labelEn: 'UNO!',
    labelJa: 'UNO!',
  },
  laugh: {
    id: 'laugh',
    symbol: '😂',
    labelVi: 'Haha!',
    labelEn: 'Haha!',
    labelJa: 'ハハ!',
  },
};

export const UNO_EMOTE_LIST: readonly UnoEmoteSpec[] = [
  UNO_EMOTES.nice,
  UNO_EMOTES.gg,
  UNO_EMOTES.sweat,
  UNO_EMOTES.boom,
  UNO_EMOTES.uno,
  UNO_EMOTES.laugh,
];

export const UNO_BOT_NAMES = [
  'Cáo Chiến Thuật',
  'Shiba Tốc Độ',
  'Oni Khắc Tinh',
  'Cú Đếm Bài',
] as const;

export function getDefaultThemeForMode(mode: UnoMode): UnoTableTheme {
  if (mode === 'party') return 'arcade';
  if (mode === 'no_mercy') return 'obsidian';
  return 'emerald';
}

export function normalizeTargetScore(raw: number): 0 | 200 | 500 {
  if (raw === 200 || raw === 500) return raw;
  return 0;
}

export function normalizeTurnTimeout(raw: number): 15 | 20 | 30 {
  if (raw === 15 || raw === 30) return raw;
  return 20;
}

export function getDefaultUnoRules(
  mode: UnoMode,
  overrides?: Partial<UnoRulesConfig>,
): UnoRulesConfig {
  const base: UnoRulesConfig =
    mode === 'classic'
      ? {
          mode: 'classic',
          stackDraw2: false,
          stackDraw4: false,
          crossTierStacking: false,
          sevenZeroSwap: false,
          jumpIn: false,
          drawUntilPlayable: false,
          wild4Challenge: true,
          forcePlay: false,
          mercyLimit: 0,
          targetScore: 0,
          turnTimeoutSec: 20,
        }
      : mode === 'no_mercy'
        ? {
            mode: 'no_mercy',
            stackDraw2: true,
            stackDraw4: true,
            crossTierStacking: true,
            sevenZeroSwap: true,
            jumpIn: false,
            drawUntilPlayable: true,
            wild4Challenge: false,
            forcePlay: true,
            mercyLimit: 25,
            targetScore: 0,
            turnTimeoutSec: 20,
          }
        : {
            mode: 'party',
            stackDraw2: true,
            stackDraw4: true,
            crossTierStacking: false,
            sevenZeroSwap: true,
            jumpIn: true,
            drawUntilPlayable: false,
            wild4Challenge: true,
            forcePlay: false,
            mercyLimit: 0,
            targetScore: 0,
            turnTimeoutSec: 20,
          };

  if (!overrides) return base;
  const merged: UnoRulesConfig = { ...base, ...overrides, mode };
  if (mode === 'classic') {
    return {
      ...base,
      targetScore: normalizeTargetScore(merged.targetScore),
      turnTimeoutSec: normalizeTurnTimeout(merged.turnTimeoutSec),
    };
  }
  if (mode === 'no_mercy') {
    return {
      ...base,
      targetScore: normalizeTargetScore(merged.targetScore),
      turnTimeoutSec: normalizeTurnTimeout(merged.turnTimeoutSec),
      mercyLimit: merged.mercyLimit > 0 ? Math.floor(merged.mercyLimit) : 25,
    };
  }
  return {
    ...merged,
    targetScore: normalizeTargetScore(merged.targetScore),
    turnTimeoutSec: normalizeTurnTimeout(merged.turnTimeoutSec),
    mercyLimit: Math.max(0, Math.floor(merged.mercyLimit)),
  };
}

export function getCardDrawPenalty(code: UnoCardCode): number {
  switch (code) {
    case 'D2':
      return 2;
    case 'WD4':
    case 'WRD4':
      return 4;
    case 'WD6':
      return 6;
    case 'WD10':
      return 10;
    default:
      return 0;
  }
}

export function getCardPoints(code: UnoCardCode): number {
  switch (code) {
    case '0':
      return 0;
    case '1':
      return 1;
    case '2':
      return 2;
    case '3':
      return 3;
    case '4':
      return 4;
    case '5':
      return 5;
    case '6':
      return 6;
    case '7':
      return 7;
    case '8':
      return 8;
    case '9':
      return 9;
    case 'SKIP':
    case 'REV':
    case 'D2':
      return 20;
    case 'SKIPEVERYONE':
    case 'DISCARDALL':
      return 30;
    case 'WILD':
    case 'WD4':
    case 'WRD4':
      return 50;
    case 'WD6':
      return 60;
    case 'WD10':
      return 100;
  }
}

function makeCard(color: UnoColor, code: UnoCardCode, copy: number): UnoCard {
  return {
    id: `${color}_${code}_${copy}`,
    color,
    code,
    drawPenalty: getCardDrawPenalty(code),
    points: getCardPoints(code),
  };
}

/** Exact 108-card Official Mattel deck (Classic & Party). */
export function buildClassicDeck(): UnoCard[] {
  const deck: UnoCard[] = [];
  const nums: readonly UnoCardCode[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
  const actions: readonly UnoCardCode[] = ['SKIP', 'REV', 'D2'];

  for (const color of UNO_COLORS) {
    deck.push(makeCard(color, '0', 1));
    for (const num of nums) {
      deck.push(makeCard(color, num, 1));
      deck.push(makeCard(color, num, 2));
    }
    for (const act of actions) {
      deck.push(makeCard(color, act, 1));
      deck.push(makeCard(color, act, 2));
    }
  }
  for (let i = 1; i <= 4; i += 1) {
    deck.push(makeCard('W', 'WILD', i));
  }
  for (let i = 1; i <= 4; i += 1) {
    deck.push(makeCard('W', 'WD4', i));
  }
  return deck;
}

/** Exact 168-card No Mercy Chaos deck. */
export function buildNoMercyDeck(): UnoCard[] {
  const deck: UnoCard[] = [];
  const nums: readonly UnoCardCode[] = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

  for (const color of UNO_COLORS) {
    for (const num of nums) {
      deck.push(makeCard(color, num, 1));
      deck.push(makeCard(color, num, 2));
    }
    for (let i = 1; i <= 3; i += 1) {
      deck.push(makeCard(color, 'SKIP', i));
      deck.push(makeCard(color, 'REV', i));
      deck.push(makeCard(color, 'SKIPEVERYONE', i));
      deck.push(makeCard(color, 'DISCARDALL', i));
    }
    for (let i = 1; i <= 4; i += 1) {
      deck.push(makeCard(color, 'D2', i));
    }
  }
  for (let i = 1; i <= 4; i += 1) {
    deck.push(makeCard('W', 'WILD', i));
  }
  for (let i = 1; i <= 8; i += 1) {
    deck.push(makeCard('W', 'WRD4', i));
  }
  for (let i = 1; i <= 8; i += 1) {
    deck.push(makeCard('W', 'WD6', i));
  }
  for (let i = 1; i <= 4; i += 1) {
    deck.push(makeCard('W', 'WD10', i));
  }
  return deck;
}

export function buildUnoDeckForMode(mode: UnoMode): UnoCard[] {
  return mode === 'no_mercy' ? buildNoMercyDeck() : buildClassicDeck();
}

export function scoreHandPoints(hand: readonly UnoCard[]): number {
  let total = 0;
  for (const card of hand) {
    total += card.points;
  }
  return total;
}

export function scoreOpponentsHands(players: readonly UnoPlayerState[], winnerId: string): number {
  let total = 0;
  for (const p of players) {
    if (p.id === winnerId) continue;
    total += scoreHandPoints(p.hand);
  }
  return total;
}

/** Pure deterministic Mulberry32 PRNG step. */
export function nextUnoRng(state: number): { value: number; rngState: number } {
  const next = (state + 0x6d2b79f5) >>> 0;
  let t = Math.imul(next ^ (next >>> 15), 1 | next);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const value = ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  return { value, rngState: next };
}

export function shuffleUnoCards(
  cards: readonly UnoCard[],
  seedState: number,
): { cards: UnoCard[]; rngState: number } {
  const copy = [...cards];
  let rngState = seedState >>> 0;
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const step = nextUnoRng(rngState);
    rngState = step.rngState;
    const j = Math.floor(step.value * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return { cards: copy, rngState };
}

export function buildUnoScoreReport(
  state: UnoMatchState,
  myActorId: string,
  isOfflineLocal: boolean,
): UnoOverlayScoreReport {
  const myStanding = state.standings.find((s) => s.playerId === myActorId);
  const myPlayer = state.players.find((p) => p.id === myActorId);
  const won = state.matchWinnerId === myActorId || myStanding?.rank === 1;
  const modeMult = state.mode === 'no_mercy' ? 1.15 : state.mode === 'party' ? 0.75 : 1.0;
  const rank = myStanding?.rank ?? (won ? 1 : state.players.length);
  const estimatedDelta =
    typeof myStanding?.eloDelta === 'number'
      ? myStanding.eloDelta
      : Math.round((won ? 24 : rank === 2 ? 4 : -14) * modeMult);

  return {
    game: 'uno',
    mode: state.mode,
    won,
    score: myStanding?.score ?? myPlayer?.score ?? 0,
    eloDelta: estimatedDelta,
    roundsPlayed: state.roundNumber,
    unoCatches: myPlayer?.unoCatches ?? 0,
    mercyKos:
      state.mode === 'no_mercy'
        ? state.players.filter((p) => p.eliminated && p.id !== myActorId).length
        : 0,
    isOfflineLocal,
  };
}
