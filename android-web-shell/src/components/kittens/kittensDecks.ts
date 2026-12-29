import type {
  KittensAvatarId,
  KittensAvatarSpec,
  KittensCard,
  KittensCardCategory,
  KittensCardCode,
  KittensCardMeta,
  KittensComboKind,
  KittensEmoteId,
  KittensEmoteSpec,
  KittensMatchState,
  KittensMode,
  KittensOverlayScoreReport,
  KittensSortMode,
  KittensTableTheme,
  KittensTableThemeSpec,
} from './kittensTypes';

export const KITTENS_INITIAL_SAFE_DEAL = 7;
export const KITTENS_DEFAULT_NOPE_WINDOW_MS = 4000;
export const KITTENS_DEFAULT_TURN_TIMEOUT_SEC = 20;
export const KITTENS_MAX_ACTION_LOG = 60;

export const KITTENS_ALL_ASSET_FILES = [
  'poster_kittens_studio_hd.webp',
  'table_cat_cafe.webp',
  'table_neon_lab.webp',
  'table_bomb_bunker.webp',
  'cardback_kittens_classic.webp',
  'cardback_kittens_chaos.webp',
  'avatar_cat_bomber.webp',
  'avatar_cat_defuser.webp',
  'avatar_cat_ninja.webp',
  'avatar_cat_wizard.webp',
  'avatar_cat_taco.webp',
  'avatar_cat_king.webp',
  'art_exploding_kitten.webp',
  'art_defuse.webp',
  'art_nope.webp',
  'art_attack.webp',
  'art_see_future.webp',
  'art_imploding_kitten.webp',
  'art_catomic_bomb.webp',
  'art_feral_cat.webp',
] as const;

export function resolveKittensAssetUrl(fileName: string): string {
  const clean = fileName.replace(/^\/+/, '');
  try {
    if (typeof window !== 'undefined' && window.location?.pathname?.startsWith('/_mobile')) {
      return `/_mobile/minigames/kittens/${clean}`;
    }
  } catch {
    // Fallback to relative asset path
  }
  return `./minigames/kittens/${clean}`;
}

export function getKittensCardBackUrl(mode: KittensMode): string {
  return resolveKittensAssetUrl(
    mode === 'chaos' ? 'cardback_kittens_chaos.webp' : 'cardback_kittens_classic.webp',
  );
}

export const KITTENS_AVATARS: Record<KittensAvatarId, KittensAvatarSpec> = {
  bomber: { id: 'bomber', nameVi: 'Mèo Phá Bom', nameEn: 'Bomber Cat', nameJa: 'ボマー猫', accentColor: '#e11d48', assetFile: 'avatar_cat_bomber.webp' },
  defuser: { id: 'defuser', nameVi: 'Mèo Công Binh', nameEn: 'Defuser Cat', nameJa: '解除班猫', accentColor: '#059669', assetFile: 'avatar_cat_defuser.webp' },
  ninja: { id: 'ninja', nameVi: 'Mèo Ninja', nameEn: 'Ninja Cat', nameJa: 'ニンジャ猫', accentColor: '#4f46e5', assetFile: 'avatar_cat_ninja.webp' },
  wizard: { id: 'wizard', nameVi: 'Mèo Tiên Tri', nameEn: 'Wizard Cat', nameJa: '予言猫', accentColor: '#7c3aed', assetFile: 'avatar_cat_wizard.webp' },
  taco: { id: 'taco', nameVi: 'Mèo Tacocat', nameEn: 'Tacocat', nameJa: 'タコキャット', accentColor: '#ea580c', assetFile: 'avatar_cat_taco.webp' },
  king: { id: 'king', nameVi: 'Hoàng Thượng', nameEn: 'King Cat', nameJa: 'キング猫', accentColor: '#eab308', assetFile: 'avatar_cat_king.webp' },
};

export const KITTENS_AVATAR_ORDER: readonly KittensAvatarId[] = [
  'bomber',
  'defuser',
  'ninja',
  'wizard',
  'taco',
  'king',
];

export function getKittensAvatarUrl(avatarId: KittensAvatarId): string {
  return resolveKittensAssetUrl((KITTENS_AVATARS[avatarId] ?? KITTENS_AVATARS.bomber).assetFile);
}

export const KITTENS_TABLE_THEMES: Record<KittensTableTheme, KittensTableThemeSpec> = {
  cat_cafe: { id: 'cat_cafe', nameVi: 'Quán Cà Phê Mèo', nameEn: 'Cat Cafe Lounge', nameJa: '猫カフェ卓', accentColor: '#ea580c', feltFile: 'table_cat_cafe.webp' },
  neon_lab: { id: 'neon_lab', nameVi: 'Phòng Thí Nghiệm Neon', nameEn: 'Neon Cyber Lab', nameJa: 'ネオン実験室', accentColor: '#7c3aed', feltFile: 'table_neon_lab.webp' },
  bomb_bunker: { id: 'bomb_bunker', nameVi: 'Hầm Bom Chiến Thuật', nameEn: 'Tactical Bomb Bunker', nameJa: '戦術バンカー卓', accentColor: '#e11d48', feltFile: 'table_bomb_bunker.webp' },
};

export function getDefaultThemeForKittensMode(mode: KittensMode): KittensTableTheme {
  if (mode === 'imploding') return 'neon_lab';
  if (mode === 'chaos') return 'bomb_bunker';
  return 'cat_cafe';
}

export function getKittensFeltUrl(theme: KittensTableTheme): string {
  return resolveKittensAssetUrl((KITTENS_TABLE_THEMES[theme] ?? KITTENS_TABLE_THEMES.cat_cafe).feltFile);
}

export const KITTENS_EMOTES: Record<KittensEmoteId, KittensEmoteSpec> = {
  sweat: { id: 'sweat', symbol: '😰', labelVi: 'Toát mồ hôi!', labelEn: 'Sweating!', labelJa: 'ヒヤヒヤ!' },
  boom: { id: 'boom', symbol: '💥', labelVi: 'KA-BOOM!', labelEn: 'KA-BOOM!', labelJa: 'ドカン!' },
  nope: { id: 'nope', symbol: '🚫', labelVi: 'NOPE!', labelEn: 'NOPE!', labelJa: 'NOPE!' },
  evil: { id: 'evil', symbol: '😈', labelVi: 'Bẫy gài sẵn!', labelEn: 'Trap set!', labelJa: '罠あり!' },
  cat: { id: 'cat', symbol: '🐱', labelVi: 'Meow!', labelEn: 'Meow!', labelJa: 'ニャー!' },
  gg: { id: 'gg', symbol: '🏆', labelVi: 'GG!', labelEn: 'GG!', labelJa: 'GG!' },
};

export const KITTENS_EMOTE_LIST: readonly KittensEmoteSpec[] = [
  KITTENS_EMOTES.sweat,
  KITTENS_EMOTES.boom,
  KITTENS_EMOTES.nope,
  KITTENS_EMOTES.evil,
  KITTENS_EMOTES.cat,
  KITTENS_EMOTES.gg,
];

export const KITTENS_BOT_NAMES = [
  'Mèo Công Binh',
  'Mèo Ninja',
  'Mèo Tiên Tri',
  'Hoàng Thượng AI',
] as const;

function meta(
  code: KittensCardCode,
  category: KittensCardCategory,
  glyph: string,
  badge: string,
  sortOrder: number,
  names: [string, string, string],
  descs: [string, string, string],
  artFile?: string,
): KittensCardMeta {
  return {
    code,
    category,
    glyph,
    badge,
    sortOrder,
    nameVi: names[0],
    nameEn: names[1],
    nameJa: names[2],
    descVi: descs[0],
    descEn: descs[1],
    descJa: descs[2],
    ...(artFile ? { artFile } : {}),
  };
}

export const KITTENS_CARD_CATALOG: Record<KittensCardCode, KittensCardMeta> = {
  exploding_kitten: meta(
    'exploding_kitten', 'hazard', '💣', 'BOOM', 1,
    ['Mèo Nổ', 'Exploding Kitten', 'こねこばくだん'],
    ['Phải dùng Gỡ Bom ngay (hoặc giữ Mèo Trần Truồng), nếu không sẽ nổ tung!', 'Must Defuse immediately (or hold Streaking Kitten), or explode!', '即座に解除(またはストリーキング所持)しないと爆発して脱落!'],
    'art_exploding_kitten.webp',
  ),
  imploding_kitten: meta(
    'imploding_kitten', 'hazard', '☢️', 'KO', 2,
    ['Mèo Tự Hủy', 'Imploding Kitten', '自爆ねこ'],
    ['Lần 1 úp: lật ngửa đặt lại chồng bài. Lần 2 ngửa: loại ngay, không thể Gỡ Bom!', '1st draw face-down: flip face-up into deck. 2nd draw face-up: instant KO!', '初回は表向きで山札へ戻す。2回目表向きは解除不可で即脱落!'],
    'art_imploding_kitten.webp',
  ),
  defuse: meta(
    'defuse', 'defense', '🔧', 'DEF', 10,
    ['Gỡ Bom', 'Defuse', '解除'],
    ['Vô hiệu hóa Mèo Nổ và bí mật nhét bom vào bất kỳ vị trí nào trong chồng bài.', 'Defuse an Exploding Kitten and secretly place it anywhere in the draw pile.', 'こねこばくだんを解除し山札の好きな位置へ密かに戻す。'],
    'art_defuse.webp',
  ),
  nope: meta(
    'nope', 'interrupt', '✋', 'NOPE', 20,
    ['Không Đâu (NOPE)', 'Nope!', 'ノー!'],
    ['Chặn đứng lá hành động/combo bất kỳ (chồng thành YUP!). Không chặn Gỡ Bom.', 'Cancel any action or combo (stacks into YUP!). Cannot cancel Defuse/Hazards.', '行動やコンボを無効化(重ねるとYUP!)。解除や爆弾には不可。'],
    'art_nope.webp',
  ),
  attack: meta(
    'attack', 'action', '⚡', 'x2', 30,
    ['Tấn Công x2', 'Attack x2', 'アタック x2'],
    ['Kết thúc lượt không cần rút; người kế tiếp đi chồng thêm +2 lượt.', 'End turn without drawing; next player takes +2 stacked turns.', '引かずに手番終了。次のプレイヤーに+2ターンを押し付ける。'],
    'art_attack.webp',
  ),
  targeted_attack: meta(
    'targeted_attack', 'action', '🎯', 'T+2', 31,
    ['Tấn Công Chỉ Định', 'Targeted Attack', '狙撃アタック'],
    ['Chọn 1 đối thủ bất kỳ gánh chồng +2 lượt và chuyển vòng đánh sang họ.', 'Pick any opponent to take +2 stacked turns immediately.', '指定した相手1人に+2ターンを押し付け手番を移す。'],
    'art_attack.webp',
  ),
  skip: meta(
    'skip', 'action', '⏭️', 'SKIP', 32,
    ['Bỏ Lượt', 'Skip', 'スキップ'],
    ['Kết thúc ngay 1 lượt của bạn mà không cần rút bài.', 'Immediately end 1 of your turns without drawing.', '山札を引かずに自分の1ターンを終了する。'],
  ),
  super_skip: meta(
    'super_skip', 'action', '⏩', 'ALL', 33,
    ['Siêu Bỏ Lượt', 'Super Skip', '超スキップ'],
    ['Xóa sạch toàn bộ lượt tấn công đang chồng lên bạn mà không cần rút bài!', 'End ALL stacked turns immediately without drawing a single card!', '積み重なった全ターンを一気にスキップする!'],
  ),
  reverse: meta(
    'reverse', 'action', '🔄', 'REV', 34,
    ['Đảo Chiều', 'Reverse', 'リバース'],
    ['Đảo ngược chiều đánh và kết thúc 1 lượt không cần rút bài.', 'Reverse play direction and end 1 turn without drawing.', '進行方向を逆転し引かずに1ターン終了。'],
  ),
  see_future: meta(
    'see_future', 'action', '🔮', 'SEE3', 35,
    ['Nhìn Tương Lai', 'See the Future', '未来予知'],
    ['Bí mật xem trước 3 lá trên cùng của chồng bài rút.', 'Privately inspect the top 3 cards of the draw pile.', '山札の上から3枚をこっそり確認する。'],
    'art_see_future.webp',
  ),
  alter_future: meta(
    'alter_future', 'action', '✨', 'ALT3', 36,
    ['Đổi Tương Lai', 'Alter the Future', '未来改変'],
    ['Bí mật xem và sắp xếp lại thứ tự 3 lá trên cùng của chồng bài!', 'Privately view and reorder the top 3 cards of the draw pile!', '山札の上3枚を見て好きな順番に並び替える!'],
    'art_see_future.webp',
  ),
  favor: meta(
    'favor', 'action', '🎁', 'FAV', 37,
    ['Xin Xỏ', 'Favor', 'お願い'],
    ['Ép 1 đối thủ phải chọn 1 lá bài trên tay giao nộp cho bạn.', 'Force a chosen opponent to give you 1 card from their hand.', '指定した相手から手札を1枚選ばせて譲り受ける。'],
  ),
  shuffle: meta(
    'shuffle', 'action', '🔀', 'SHUF', 38,
    ['Xào Bài', 'Shuffle', 'シャッフル'],
    ['Xào trộn toàn bộ chồng bài rút ngay lập tức.', 'Shuffle the entire draw pile thoroughly.', '山札をランダムにシャッフルする。'],
  ),
  draw_bottom: meta(
    'draw_bottom', 'action', '⬇️', 'BTM', 39,
    ['Rút Đáy', 'Draw from Bottom', '底引き'],
    ['Kết thúc lượt bằng cách rút lá dưới đáy chồng bài thay vì trên đỉnh.', 'End your turn by drawing the bottom card instead of the top card.', '山札の一番下から1枚引いてターンを終了する。'],
  ),
  swap_top_bottom: meta(
    'swap_top_bottom', 'action', '⇅', 'SWAP', 40,
    ['Tráo Đỉnh & Đáy', 'Swap Top & Bottom', '上下入替'],
    ['Hoán đổi bí mật lá trên đỉnh và lá dưới đáy chồng bài rút.', 'Secretly swap the top and bottom cards of the draw pile.', '山札の一番上と一番下を中身を見ずに入れ替える。'],
  ),
  bury: meta(
    'bury', 'action', '⛏️', 'BURY', 41,
    ['Chôn Bài', 'Bury', '埋葬'],
    ['Rút xem bí mật lá đầu (nếu là bom sẽ nổ!), rồi nhét lại vào vị trí bất kỳ.', 'Peek top card (hazards trigger!), then secretly bury it anywhere in deck.', '山札の上を見て(爆弾は発動!)任意の場所へ戻しターン終了。'],
  ),
  catomic_bomb: meta(
    'catomic_bomb', 'action', '☢️', 'ATOM', 42,
    ['Bom Nguyên Tử Mèo', 'Catomic Bomb', 'ねこ核爆弾'],
    ['Xào bài rồi đưa TOÀN BỘ Mèo Nổ lên ngay đỉnh chồng bài và kết thúc lượt!', 'Shuffle deck, place ALL Exploding Kittens on TOP, and end turn!', '全こねこばくだんを山札の一番上に乗せてターン終了!'],
    'art_catomic_bomb.webp',
  ),
  curse_cat_butt: meta(
    'curse_cat_butt', 'action', '🙈', 'BLIND', 43,
    ['Lời Nguyền Mù Bài', 'Curse of Cat Butt', '目隠しの呪い'],
    ['Úp kín bài trên tay đối thủ cho đến khi họ rút thành công 1 lá bài!', 'Turn target hand face-down until they safely draw a card!', '相手が手札を安全に引くまで全て裏向きに封印する!'],
  ),
  streaking_kitten: meta(
    'streaking_kitten', 'passive', '🦸', 'HOLD', 50,
    ['Mèo Trần Truồng', 'Streaking Kitten', 'ストリーキング猫'],
    ['Nội tại: cho phép ôm bí mật 1 Mèo Nổ trên tay mà không phát nổ!', 'Passive: safely hold up to 1 Exploding Kitten in hand without exploding!', 'パッシブ: 手札にこねこばくだんを1枚まで安全に保持できる!'],
  ),
  feral_cat: meta(
    'feral_cat', 'cat', '🐆', 'WILD', 60,
    ['Mèo Hoang Đa Năng', 'Feral Cat', '野生ねこ'],
    ['Mèo Wildcard ghép cặp với mọi lá Mèo khác để tung Combo x2 hoặc x3!', 'Wildcard Cat that pairs with any Cat card for x2 or x3 combos!', 'どのねこカードとも組めるワイルドねこ(x2/x3コンボ用)!'],
    'art_feral_cat.webp',
  ),
  tacocat: meta(
    'tacocat', 'cat', '🌮', 'TACO', 61,
    ['Mèo Taco', 'Tacocat', 'タコキャット'],
    ['Lá Mèo dùng ghép Combo x2 (trộm mù), x3 (đòi lá) hoặc x5 (lấy từ chồng bỏ).', 'Cat card for x2 (blind steal), x3 (name card), or x5 (discard pick) combos.', '2枚/3枚/5枚コンボ用のねこカード。'],
  ),
  catermelon: meta(
    'catermelon', 'cat', '🍉', 'MELON', 62,
    ['Mèo Dưa Hấu', 'Catermelon', 'スイカ猫'],
    ['Lá Mèo dùng ghép Combo x2, x3 hoặc x5.', 'Cat card for x2, x3, or x5 special combos.', '2枚/3枚/5枚コンボ用のねこカード。'],
  ),
  hairy_potato: meta(
    'hairy_potato', 'cat', '🥔', 'SPUD', 63,
    ['Mèo Khoai Tây', 'Hairy Potato Cat', 'じゃが猫'],
    ['Lá Mèo dùng ghép Combo x2, x3 hoặc x5.', 'Cat card for x2, x3, or x5 special combos.', '2枚/3枚/5枚コンボ用のねこカード。'],
  ),
  beard_cat: meta(
    'beard_cat', 'cat', '🧔', 'BEARD', 64,
    ['Mèo Râu Rậm', 'Beard Cat', 'ヒゲ猫'],
    ['Lá Mèo dùng ghép Combo x2, x3 hoặc x5.', 'Cat card for x2, x3, or x5 special combos.', '2枚/3枚/5枚コンボ用のねこカード。'],
  ),
  rainbow_ralph: meta(
    'rainbow_ralph', 'cat', '🌈', 'RAIN', 65,
    ['Mèo Cầu Vồng', 'Rainbow Ralphing Cat', 'レインボー猫'],
    ['Lá Mèo dùng ghép Combo x2, x3 hoặc x5.', 'Cat card for x2, x3, or x5 special combos.', '2枚/3枚/5枚コンボ用のねこカード。'],
  ),
  blind: meta(
    'blind', 'blind', '❓', 'BLIND', 99,
    ['Lá Bị Nguyền Mù', 'Blinded Card', '封印カード'],
    ['Bạn đang dính Lời Nguyền Mù Bài! Rút 1 lá an toàn để hóa giải.', 'You are Blinded! Draw a safe card to lift the curse.', '目隠しの呪い中! 安全に1枚引くと解除されます。'],
  ),
};

export const KITTENS_REQUESTABLE_CODES: readonly KittensCardCode[] = [
  'defuse', 'nope', 'attack', 'skip', 'see_future', 'favor', 'shuffle',
  'targeted_attack', 'reverse', 'alter_future', 'draw_bottom',
  'super_skip', 'swap_top_bottom', 'bury', 'catomic_bomb', 'curse_cat_butt',
  'streaking_kitten', 'feral_cat', 'tacocat', 'catermelon',
  'hairy_potato', 'beard_cat', 'rainbow_ralph',
];

export function getKittensCardArtUrl(code: KittensCardCode): string | null {
  const file = KITTENS_CARD_CATALOG[code]?.artFile;
  return file ? resolveKittensAssetUrl(file) : null;
}
export function getCategoryForCode(code: KittensCardCode): KittensCardCategory {
  return KITTENS_CARD_CATALOG[code]?.category ?? 'action';
}
export function isValidCardCode(code: string): code is KittensCardCode {
  return code in KITTENS_CARD_CATALOG && code !== 'blind';
}
export function isHazardCard(code: KittensCardCode): boolean {
  return code === 'exploding_kitten' || code === 'imploding_kitten';
}
export function isCatCard(code: KittensCardCode): boolean {
  return getCategoryForCode(code) === 'cat';
}
export function isSinglePlayableAction(code: KittensCardCode): boolean {
  return getCategoryForCode(code) === 'action';
}
export function requiresTarget(code: KittensCardCode): boolean {
  return code === 'favor' || code === 'targeted_attack' || code === 'curse_cat_butt';
}
export function makeKittensCard(code: KittensCardCode, copyIndex: number): KittensCard {
  return { id: `${code}_${copyIndex}`, code, category: getCategoryForCode(code) };
}

/** Exact 1:1 non-hazard, non-defuse base deck matching Go Backend decks.go. */
export function buildSafeBaseDeck(mode: KittensMode): KittensCard[] {
  const entries: Array<[KittensCardCode, number]> = [
    ['nope', mode === 'chaos' ? 6 : 5],
    ['attack', 4],
    ['skip', 4],
    ['favor', 4],
    ['shuffle', 4],
    ['see_future', 5],
    ['tacocat', 4],
    ['catermelon', 4],
    ['hairy_potato', 4],
    ['beard_cat', 4],
    ['rainbow_ralph', 4],
  ];
  if (mode === 'imploding' || mode === 'chaos') {
    entries.push(
      ['targeted_attack', 3],
      ['reverse', 4],
      ['alter_future', 4],
      ['draw_bottom', 4],
      ['feral_cat', 4],
    );
  }
  if (mode === 'chaos') {
    entries.push(
      ['super_skip', 2],
      ['swap_top_bottom', 3],
      ['bury', 3],
      ['catomic_bomb', 1],
      ['curse_cat_butt', 2],
      ['streaking_kitten', 1],
    );
  }
  const cards: KittensCard[] = [];
  for (const [code, count] of entries) {
    for (let i = 1; i <= count; i += 1) cards.push(makeKittensCard(code, i));
  }
  return cards;
}

export function getTotalDefuseCount(numPlayers: number): number {
  return numPlayers <= 2 ? 4 : numPlayers + Math.max(1, 6 - numPlayers);
}

export function buildHazardCards(mode: KittensMode, numPlayers: number): KittensCard[] {
  const hazards: KittensCard[] = [];
  if (mode === 'imploding') {
    for (let i = 1; i <= Math.max(1, numPlayers - 2); i += 1) {
      hazards.push(makeKittensCard('exploding_kitten', i));
    }
    hazards.push({ ...makeKittensCard('imploding_kitten', 1), faceUp: false });
  } else if (mode === 'chaos') {
    for (let i = 1; i <= numPlayers; i += 1) hazards.push(makeKittensCard('exploding_kitten', i));
    hazards.push({ ...makeKittensCard('imploding_kitten', 1), faceUp: false });
  } else {
    for (let i = 1; i <= Math.max(1, numPlayers - 1); i += 1) {
      hazards.push(makeKittensCard('exploding_kitten', i));
    }
  }
  return hazards;
}

export function getExpectedDeckSize(mode: KittensMode, numPlayers: number): number {
  return (
    buildSafeBaseDeck(mode).length +
    getTotalDefuseCount(numPlayers) +
    buildHazardCards(mode, numPlayers).length
  );
}

export function validatePairCombo(cards: readonly KittensCard[]): boolean {
  if (cards.length !== 2) return false;
  const [a, b] = cards;
  if (isHazardCard(a.code) || isHazardCard(b.code) || a.code === 'blind' || b.code === 'blind') return false;
  if (a.code === b.code) return true;
  return (a.code === 'feral_cat' && isCatCard(b.code)) || (b.code === 'feral_cat' && isCatCard(a.code));
}

export function validateTripleCombo(cards: readonly KittensCard[]): boolean {
  if (cards.length !== 3) return false;
  let baseCode: KittensCardCode | null = null;
  let hasFeral = false;
  for (const c of cards) {
    if (isHazardCard(c.code) || c.code === 'blind') return false;
    if (c.code === 'feral_cat') {
      hasFeral = true;
      continue;
    }
    if (!baseCode) baseCode = c.code;
    else if (c.code !== baseCode) return false;
  }
  return !(hasFeral && baseCode && !isCatCard(baseCode));
}

export function validateFiveCombo(cards: readonly KittensCard[]): boolean {
  if (cards.length !== 5) return false;
  const seen = new Set<KittensCardCode>();
  for (const c of cards) {
    if (isHazardCard(c.code) || c.code === 'blind' || seen.has(c.code)) return false;
    seen.add(c.code);
  }
  return true;
}

export function detectValidCombo(selectedCards: readonly KittensCard[]): KittensComboKind | null {
  if (validatePairCombo(selectedCards)) return 'pair';
  if (validateTripleCombo(selectedCards)) return 'triple';
  if (validateFiveCombo(selectedCards)) return 'five';
  return null;
}

export function findPairCandidate(hand: readonly KittensCard[]): string[] | null {
  const byCat = new Map<KittensCardCode, string[]>();
  const ferals: string[] = [];
  for (const c of hand) {
    if (c.code === 'feral_cat') ferals.push(c.id);
    else if (isCatCard(c.code)) byCat.set(c.code, [...(byCat.get(c.code) ?? []), c.id]);
  }
  for (const ids of byCat.values()) if (ids.length >= 2) return [ids[0], ids[1]];
  if (ferals.length >= 1) {
    for (const ids of byCat.values()) if (ids.length >= 1) return [ids[0], ferals[0]];
  }
  return ferals.length >= 2 ? [ferals[0], ferals[1]] : null;
}

export function findTripleCandidate(hand: readonly KittensCard[]): string[] | null {
  const byCat = new Map<KittensCardCode, string[]>();
  const ferals: string[] = [];
  for (const c of hand) {
    if (c.code === 'feral_cat') ferals.push(c.id);
    else if (isCatCard(c.code)) byCat.set(c.code, [...(byCat.get(c.code) ?? []), c.id]);
  }
  for (const ids of byCat.values()) {
    if (ids.length >= 3) return [ids[0], ids[1], ids[2]];
    if (ids.length + ferals.length >= 3) return [...ids, ...ferals.slice(0, 3 - ids.length)];
  }
  return ferals.length >= 3 ? [ferals[0], ferals[1], ferals[2]] : null;
}

export function findFiveCandidate(hand: readonly KittensCard[]): string[] | null {
  const seen = new Set<KittensCardCode>();
  const out: string[] = [];
  for (const c of hand) {
    if (
      isHazardCard(c.code) ||
      c.code === 'blind' ||
      c.code === 'defuse' ||
      c.code === 'nope' ||
      c.code === 'streaking_kitten'
    ) continue;
    if (!seen.has(c.code)) {
      seen.add(c.code);
      out.push(c.id);
      if (out.length === 5) return out;
    }
  }
  return null;
}

export function nextKittensRng(state: number): { value: number; rngState: number } {
  const next = (state + 0x6d2b79f5) >>> 0;
  let t = Math.imul(next ^ (next >>> 15), 1 | next);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return { value: ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296, rngState: next };
}

export function shuffleKittensCards(
  cards: readonly KittensCard[],
  seedState: number,
): { cards: KittensCard[]; rngState: number } {
  const copy = [...cards];
  let rngState = seedState >>> 0;
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const step = nextKittensRng(rngState);
    rngState = step.rngState;
    const j = Math.floor(step.value * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return { cards: copy, rngState };
}

export function sortKittensHand(hand: readonly KittensCard[], mode: KittensSortMode): KittensCard[] {
  return [...hand].sort((a, b) => {
    if (mode === 'code') {
      const cmp = a.code.localeCompare(b.code);
      return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
    }
    const orderA = KITTENS_CARD_CATALOG[a.code]?.sortOrder ?? 90;
    const orderB = KITTENS_CARD_CATALOG[b.code]?.sortOrder ?? 90;
    return orderA !== orderB ? orderA - orderB : a.id.localeCompare(b.id);
  });
}

export function buildKittensScoreReport(
  state: KittensMatchState,
  myActorId: string,
  isOfflineLocal: boolean,
): KittensOverlayScoreReport {
  const myStanding = state.standings.find((s) => s.playerId === myActorId);
  const myPlayer = state.players.find((p) => p.id === myActorId);
  const won = state.winnerId === myActorId || myStanding?.rank === 1;
  const myRank = myStanding?.finalRank ?? (won ? 1 : state.players.length);
  const modeMult = state.mode === 'chaos' ? 1.2 : state.mode === 'imploding' ? 1.1 : 1.0;
  const fallbackDelta = Math.round((won ? 26 : myRank === 2 ? 4 : -14) * modeMult);

  return {
    game: 'kittens',
    mode: state.mode,
    won,
    survived: myStanding ? myStanding.survived : Boolean(myPlayer?.alive && !myPlayer.eliminated),
    myRank,
    eloDelta: typeof myStanding?.eloDelta === 'number' ? myStanding.eloDelta : fallbackDelta,
    defusesUsed: myStanding?.defusesUsed ?? myPlayer?.defusesUsed ?? 0,
    nopesPlayed: myStanding?.nopesPlayed ?? myPlayer?.nopesPlayed ?? 0,
    combosPlayed: myStanding?.combosPlayed ?? myPlayer?.combosPlayed ?? 0,
    cardsDrawn: myStanding?.cardsDrawn ?? myPlayer?.cardsDrawn ?? 0,
    isOfflineLocal,
  };
}
