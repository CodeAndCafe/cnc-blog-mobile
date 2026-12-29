import type { LocaleCode } from '../../shell/shellTypes';
import type {
  BoardTileSpec,
  CardSentiment,
  ColorGroup,
  ColorGroupPalette,
  GameRulesConfig,
  MonopolyCardSpec,
  MonopolyGameState,
  RegionKey,
  TokenId,
  TokenSpec,
} from './monopolyTypes';

export const MONOPOLY_CONSTANTS = {
  BOARD_SIZE: 40,
  STARTING_CASH: 15_000,
  GO_SALARY: 2_000,
  DOUBLE_GO_SALARY: 4_000,
  JAIL_TILE: 10,
  GO_TO_JAIL_TILE: 30,
  FREE_PARKING_TILE: 20,
  JAIL_BAIL: 500,
  MAX_JAIL_TURNS: 3,
  MAX_CONSECUTIVE_DOUBLES: 3,
  AUCTION_MIN_BID: 10,
  AUCTION_MIN_INCREMENT: 10,
  MAX_BANK_HOUSES: 32,
  MAX_BANK_HOTELS: 12,
  MAX_HOUSES_PER_TILE: 4,
  RAILROAD_RENTS: [250, 500, 1_000, 2_000] as const,
  UTILITY_SINGLE_MULTIPLIER: 40,
  UTILITY_BOTH_MULTIPLIER: 100,
  RAILROAD_TILES: [5, 15, 25, 35] as const,
  UTILITY_TILES: [12, 28] as const,
  EVENT_LOG_LIMIT: 100,
} as const;

export const DEFAULT_GAME_RULES: GameRulesConfig = {
  freeParkingPot: false,
  doubleGoSalary: false,
  turnLimit: 0,
  incomeTaxChoice: false,
  noRentInJail: false,
  skipAuctionOnDecline: false,
  vietnamQuickWin: false,
};

export function resolveMonopolyAssetUrl(fileName: string): string {
  const clean = fileName.replace(/^\/+/, '');
  try {
    if (typeof window !== 'undefined' && window.location?.pathname?.startsWith('/_mobile')) {
      return `/_mobile/minigames/monopoly/${clean}`;
    }
  } catch {
    // Fallback to relative path below
  }
  return `./minigames/monopoly/${clean}`;
}

export const REGION_MONUMENT_FILE: Record<RegionKey, string> = {
  north: 'monument-north.webp',
  central: 'monument-central.webp',
  south: 'monument-south.webp',
};

export const PLAYER_COLORS = ['#0071e3', '#dc2626', '#16a34a', '#9333ea'] as const;

export const COLOR_GROUP_PALETTES: Record<ColorGroup, ColorGroupPalette> = {
  brown: {
    id: 'brown',
    nameVi: 'Nâu Phù Sa',
    nameEn: 'Delta Brown',
    nameJa: 'デルタブラウン',
    hex: '#8B5A2B',
    lightHex: '#F3E6D8',
    textHex: '#FFFFFF',
    tileIndices: [1, 3],
    houseCost: 500,
  },
  light_blue: {
    id: 'light_blue',
    nameVi: 'Lam Cao Nguyên',
    nameEn: 'Highland Sky',
    nameJa: '高原スカイ',
    hex: '#38BDF8',
    lightHex: '#E0F2FE',
    textHex: '#0F172A',
    tileIndices: [6, 8, 9],
    houseCost: 500,
  },
  pink: {
    id: 'pink',
    nameVi: 'Hồng Di Sản',
    nameEn: 'Heritage Rose',
    nameJa: 'ヘリテージローズ',
    hex: '#EC4899',
    lightHex: '#FCE7F3',
    textHex: '#FFFFFF',
    tileIndices: [11, 13, 14],
    houseCost: 1_000,
  },
  orange: {
    id: 'orange',
    nameVi: 'Cam Biển Đảo',
    nameEn: 'Coastal Orange',
    nameJa: 'コースタルオレンジ',
    hex: '#EA580C',
    lightHex: '#FFEDD5',
    textHex: '#FFFFFF',
    tileIndices: [16, 18, 19],
    houseCost: 1_000,
  },
  red: {
    id: 'red',
    nameVi: 'Đỏ Kỳ Quan',
    nameEn: 'Wonder Crimson',
    nameJa: 'ワンダークリムゾン',
    hex: '#DC2626',
    lightHex: '#FEE2E2',
    textHex: '#FFFFFF',
    tileIndices: [21, 23, 24],
    houseCost: 1_500,
  },
  yellow: {
    id: 'yellow',
    nameVi: 'Vàng Thăng Long',
    nameEn: 'Imperial Gold',
    nameJa: 'インペリアルゴールド',
    hex: '#CA8A04',
    lightHex: '#FEF9C3',
    textHex: '#FFFFFF',
    tileIndices: [26, 27, 29],
    houseCost: 1_500,
  },
  green: {
    id: 'green',
    nameVi: 'Ngọc Sài Gòn',
    nameEn: 'Saigon Emerald',
    nameJa: 'サイゴンエメラルド',
    hex: '#16A34A',
    lightHex: '#DCFCE7',
    textHex: '#FFFFFF',
    tileIndices: [31, 32, 34],
    houseCost: 2_000,
  },
  dark_blue: {
    id: 'dark_blue',
    nameVi: 'Lam Hoàng Gia',
    nameEn: 'Royal Sapphire',
    nameJa: 'ロイヤルサファイア',
    hex: '#1D4ED8',
    lightHex: '#DBEAFE',
    textHex: '#FFFFFF',
    tileIndices: [37, 39],
    houseCost: 2_000,
  },
};

export const COLOR_GROUP_ORDER: readonly ColorGroup[] = [
  'brown',
  'light_blue',
  'pink',
  'orange',
  'red',
  'yellow',
  'green',
  'dark_blue',
];

export const TOKEN_SPECS: readonly TokenSpec[] = [
  {
    id: 'nonla',
    nameVi: 'Nón Lá',
    nameEn: 'Conical Hat',
    nameJa: 'ノンラー',
    artworkFile: 'token-nonla.webp',
    accentColor: '#c88a2e',
    symbol: 'NL',
  },
  {
    id: 'xichlo',
    nameVi: 'Xích Lô',
    nameEn: 'Cyclo',
    nameJa: 'シクロ',
    artworkFile: 'token-xichlo.webp',
    accentColor: '#c2410c',
    symbol: 'XL',
  },
  {
    id: 'dragon',
    nameVi: 'Rồng Vàng',
    nameEn: 'Golden Dragon',
    nameJa: '黄金の龍',
    artworkFile: 'token-dragon.webp',
    accentColor: '#b91c1c',
    symbol: 'RV',
  },
  {
    id: 'coffee',
    nameVi: 'Cà Phê Phin',
    nameEn: 'Phin Coffee',
    nameJa: 'ベトナム珈琲',
    artworkFile: 'token-coffee.webp',
    accentColor: '#78350f',
    symbol: 'CF',
  },
  {
    id: 'lotus',
    nameVi: 'Hoa Sen',
    nameEn: 'Lotus',
    nameJa: '蓮の花',
    artworkFile: 'token-lotus.webp',
    accentColor: '#db2777',
    symbol: 'HS',
  },
  {
    id: 'vespa',
    nameVi: 'Vespa Cổ',
    nameEn: 'Vintage Vespa',
    nameJa: 'ベスパ',
    artworkFile: 'token-vespa.webp',
    accentColor: '#0284c7',
    symbol: 'VP',
  },
];

export const TOKEN_BY_ID: Record<TokenId, TokenSpec> = Object.fromEntries(
  TOKEN_SPECS.map((t) => [t.id, t]),
) as Record<TokenId, TokenSpec>;

export const BOARD_TILES: readonly BoardTileSpec[] = [
  { index: 0, code: 'GO', type: 'go', nameVi: 'Bắt Đầu', nameEn: 'GO', nameJa: 'スタート', shortNameVi: 'Bắt Đầu', artworkFile: 'corner-go.webp' },
  { index: 1, code: 'BR1', type: 'property', nameVi: 'Chợ Nổi Cái Răng', nameEn: 'Cai Rang Floating Market', nameJa: 'カイラン水上市場', shortNameVi: 'Cái Răng', colorGroup: 'brown', region: 'south', price: 600, mortgageValue: 300, houseCost: 500, rents: [20, 100, 300, 900, 1600, 2500] },
  { index: 2, code: 'CC1', type: 'community_chest', nameVi: 'Khí Vận', nameEn: 'Community Chest', nameJa: '共同基金', shortNameVi: 'Khí Vận', artworkFile: 'deck-chest.webp' },
  { index: 3, code: 'BR2', type: 'property', nameVi: 'Đất Mũi Cà Mau', nameEn: 'Ca Mau Cape', nameJa: 'カマウ岬', shortNameVi: 'Cà Mau', colorGroup: 'brown', region: 'south', price: 600, mortgageValue: 300, houseCost: 500, rents: [40, 200, 600, 1800, 3200, 4500] },
  { index: 4, code: 'TX1', type: 'tax', nameVi: 'Thuế Thu Nhập', nameEn: 'Income Tax', nameJa: '所得税', shortNameVi: 'Thuế TN', taxAmount: 2000, artworkFile: 'tile-tax.webp' },
  { index: 5, code: 'RR1', type: 'railroad', nameVi: 'Ga Hà Nội', nameEn: 'Hanoi Station', nameJa: 'ハノイ駅', shortNameVi: 'Ga HN', region: 'north', price: 2000, mortgageValue: 1000, artworkFile: 'tile-station.webp' },
  { index: 6, code: 'LB1', type: 'property', nameVi: 'Buôn Ma Thuột', nameEn: 'Buon Ma Thuot', nameJa: 'バンメトート', shortNameVi: 'BMT', colorGroup: 'light_blue', region: 'central', price: 1000, mortgageValue: 500, houseCost: 500, rents: [60, 300, 900, 2700, 4000, 5500] },
  { index: 7, code: 'CH1', type: 'chance', nameVi: 'Cơ Hội', nameEn: 'Chance', nameJa: 'チャンス', shortNameVi: 'Cơ Hội', artworkFile: 'deck-chance.webp' },
  { index: 8, code: 'LB2', type: 'property', nameVi: 'Đồi Chè Cầu Đất', nameEn: 'Cau Dat Tea Hill', nameJa: 'カウダット茶畑', shortNameVi: 'Cầu Đất', colorGroup: 'light_blue', region: 'central', price: 1000, mortgageValue: 500, houseCost: 500, rents: [60, 300, 900, 2700, 4000, 5500] },
  { index: 9, code: 'LB3', type: 'property', nameVi: 'Hồ Xuân Hương', nameEn: 'Xuan Huong Lake', nameJa: 'スアンフーン湖', shortNameVi: 'Xuân Hương', colorGroup: 'light_blue', region: 'central', price: 1200, mortgageValue: 600, houseCost: 500, rents: [80, 400, 1000, 3000, 4500, 6000] },
  { index: 10, code: 'JAIL', type: 'jail', nameVi: 'Nhà Tù / Thăm Tù', nameEn: 'Jail / Just Visiting', nameJa: '刑務所 / 見学', shortNameVi: 'Nhà Tù', artworkFile: 'corner-jail.webp' },
  { index: 11, code: 'PK1', type: 'property', nameVi: 'Cố Đô Huế', nameEn: 'Imperial City Hue', nameJa: 'フエ王宮', shortNameVi: 'Huế', colorGroup: 'pink', region: 'central', price: 1400, mortgageValue: 700, houseCost: 1000, rents: [100, 500, 1500, 4500, 6250, 7500] },
  { index: 12, code: 'UT1', type: 'utility', nameVi: 'Công Ty Điện Lực', nameEn: 'Power Company', nameJa: '電力会社', shortNameVi: 'Điện Lực', price: 1500, mortgageValue: 750, artworkFile: 'tile-electric.webp' },
  { index: 13, code: 'PK2', type: 'property', nameVi: 'Phố Cổ Hội An', nameEn: 'Hoi An Ancient Town', nameJa: 'ホイアン旧市街', shortNameVi: 'Hội An', colorGroup: 'pink', region: 'central', price: 1400, mortgageValue: 700, houseCost: 1000, rents: [100, 500, 1500, 4500, 6250, 7500] },
  { index: 14, code: 'PK3', type: 'property', nameVi: 'Bà Nà Hills', nameEn: 'Ba Na Hills', nameJa: 'バナヒルズ', shortNameVi: 'Bà Nà', colorGroup: 'pink', region: 'central', price: 1600, mortgageValue: 800, houseCost: 1000, rents: [120, 600, 1800, 5000, 7000, 9000] },
  { index: 15, code: 'RR2', type: 'railroad', nameVi: 'Ga Huế', nameEn: 'Hue Station', nameJa: 'フエ駅', shortNameVi: 'Ga Huế', region: 'central', price: 2000, mortgageValue: 1000, artworkFile: 'tile-station.webp' },
  { index: 16, code: 'OR1', type: 'property', nameVi: 'Biển Mỹ Khê', nameEn: 'My Khe Beach', nameJa: 'ミーケービーチ', shortNameVi: 'Mỹ Khê', colorGroup: 'orange', region: 'central', price: 1800, mortgageValue: 900, houseCost: 1000, rents: [140, 700, 2000, 5500, 7500, 9500] },
  { index: 17, code: 'CC2', type: 'community_chest', nameVi: 'Khí Vận', nameEn: 'Community Chest', nameJa: '共同基金', shortNameVi: 'Khí Vận', artworkFile: 'deck-chest.webp' },
  { index: 18, code: 'OR2', type: 'property', nameVi: 'Vịnh Nha Trang', nameEn: 'Nha Trang Bay', nameJa: 'ニャチャン湾', shortNameVi: 'Nha Trang', colorGroup: 'orange', region: 'central', price: 1800, mortgageValue: 900, houseCost: 1000, rents: [140, 700, 2000, 5500, 7500, 9500] },
  { index: 19, code: 'OR3', type: 'property', nameVi: 'Đảo Ngọc Phú Quốc', nameEn: 'Phu Quoc Island', nameJa: 'フーコック島', shortNameVi: 'Phú Quốc', colorGroup: 'orange', region: 'south', price: 2000, mortgageValue: 1000, houseCost: 1000, rents: [160, 800, 2200, 6000, 8000, 10000] },
  { index: 20, code: 'FP', type: 'free_parking', nameVi: 'Đỗ Xe Miễn Phí', nameEn: 'Free Parking', nameJa: '無料駐車場', shortNameVi: 'Đỗ Xe', artworkFile: 'corner-parking.webp' },
  { index: 21, code: 'RD1', type: 'property', nameVi: 'Sa Pa - Fansipan', nameEn: 'Sa Pa - Fansipan', nameJa: 'サパ・ファンシーパン', shortNameVi: 'Sa Pa', colorGroup: 'red', region: 'north', price: 2200, mortgageValue: 1100, houseCost: 1500, rents: [180, 900, 2500, 7000, 8750, 10500] },
  { index: 22, code: 'CH2', type: 'chance', nameVi: 'Cơ Hội', nameEn: 'Chance', nameJa: 'チャンス', shortNameVi: 'Cơ Hội', artworkFile: 'deck-chance.webp' },
  { index: 23, code: 'RD2', type: 'property', nameVi: 'Cảng Hải Phòng', nameEn: 'Hai Phong Port', nameJa: 'ハイフォン港', shortNameVi: 'Hải Phòng', colorGroup: 'red', region: 'north', price: 2200, mortgageValue: 1100, houseCost: 1500, rents: [180, 900, 2500, 7000, 8750, 10500] },
  { index: 24, code: 'RD3', type: 'property', nameVi: 'Vịnh Hạ Long', nameEn: 'Ha Long Bay', nameJa: 'ハロン湾', shortNameVi: 'Hạ Long', colorGroup: 'red', region: 'north', price: 2400, mortgageValue: 1200, houseCost: 1500, rents: [200, 1000, 3000, 7500, 9250, 11000] },
  { index: 25, code: 'RR3', type: 'railroad', nameVi: 'Ga Đà Nẵng', nameEn: 'Da Nang Station', nameJa: 'ダナン駅', shortNameVi: 'Ga ĐN', region: 'central', price: 2000, mortgageValue: 1000, artworkFile: 'tile-station.webp' },
  { index: 26, code: 'YL1', type: 'property', nameVi: 'Phố Cổ Hà Nội', nameEn: 'Hanoi Old Quarter', nameJa: 'ハノイ旧市街', shortNameVi: 'Phố Cổ HN', colorGroup: 'yellow', region: 'north', price: 2600, mortgageValue: 1300, houseCost: 1500, rents: [220, 1100, 3300, 8000, 9750, 11500] },
  { index: 27, code: 'YL2', type: 'property', nameVi: 'Hồ Tây', nameEn: 'West Lake', nameJa: '西湖', shortNameVi: 'Hồ Tây', colorGroup: 'yellow', region: 'north', price: 2600, mortgageValue: 1300, houseCost: 1500, rents: [220, 1100, 3300, 8000, 9750, 11500] },
  { index: 28, code: 'UT2', type: 'utility', nameVi: 'Công Ty Cấp Nước', nameEn: 'Water Works', nameJa: '水道局', shortNameVi: 'Cấp Nước', price: 1500, mortgageValue: 750, artworkFile: 'tile-water.webp' },
  { index: 29, code: 'YL3', type: 'property', nameVi: 'Hồ Hoàn Kiếm', nameEn: 'Hoan Kiem Lake', nameJa: 'ホアンキエム湖', shortNameVi: 'Hoàn Kiếm', colorGroup: 'yellow', region: 'north', price: 2800, mortgageValue: 1400, houseCost: 1500, rents: [240, 1200, 3600, 8500, 10250, 12000] },
  { index: 30, code: 'GTJ', type: 'go_to_jail', nameVi: 'Vào Tù', nameEn: 'Go To Jail', nameJa: '刑務所へ行く', shortNameVi: 'Vào Tù', artworkFile: 'corner-gotojail.webp' },
  { index: 31, code: 'GR1', type: 'property', nameVi: 'Chợ Bến Thành', nameEn: 'Ben Thanh Market', nameJa: 'ベンタイン市場', shortNameVi: 'Bến Thành', colorGroup: 'green', region: 'south', price: 3000, mortgageValue: 1500, houseCost: 2000, rents: [260, 1300, 3900, 9000, 11000, 12750] },
  { index: 32, code: 'GR2', type: 'property', nameVi: 'Phố Đi Bộ Nguyễn Huệ', nameEn: 'Nguyen Hue Walking Street', nameJa: 'グエンフエ通り', shortNameVi: 'Nguyễn Huệ', colorGroup: 'green', region: 'south', price: 3000, mortgageValue: 1500, houseCost: 2000, rents: [260, 1300, 3900, 9000, 11000, 12750] },
  { index: 33, code: 'CC3', type: 'community_chest', nameVi: 'Khí Vận', nameEn: 'Community Chest', nameJa: '共同基金', shortNameVi: 'Khí Vận', artworkFile: 'deck-chest.webp' },
  { index: 34, code: 'GR3', type: 'property', nameVi: 'Đường Đồng Khởi', nameEn: 'Dong Khoi Street', nameJa: 'ドンコイ通り', shortNameVi: 'Đồng Khởi', colorGroup: 'green', region: 'south', price: 3200, mortgageValue: 1600, houseCost: 2000, rents: [280, 1500, 4500, 10000, 12000, 14000] },
  { index: 35, code: 'RR4', type: 'railroad', nameVi: 'Ga Sài Gòn', nameEn: 'Saigon Station', nameJa: 'サイゴン駅', shortNameVi: 'Ga SG', region: 'south', price: 2000, mortgageValue: 1000, artworkFile: 'tile-station.webp' },
  { index: 36, code: 'CH3', type: 'chance', nameVi: 'Cơ Hội', nameEn: 'Chance', nameJa: 'チャンス', shortNameVi: 'Cơ Hội', artworkFile: 'deck-chance.webp' },
  { index: 37, code: 'DB1', type: 'property', nameVi: 'Quảng Trường Ba Đình', nameEn: 'Ba Dinh Square', nameJa: 'バーディン広場', shortNameVi: 'Ba Đình', colorGroup: 'dark_blue', region: 'north', price: 3500, mortgageValue: 1750, houseCost: 2000, rents: [350, 1750, 5000, 11000, 13000, 15000] },
  { index: 38, code: 'TX2', type: 'tax', nameVi: 'Thuế Đặc Biệt', nameEn: 'Luxury Tax', nameJa: '贅沢税', shortNameVi: 'Thuế ĐB', taxAmount: 1000, artworkFile: 'tile-tax.webp' },
  { index: 39, code: 'DB2', type: 'property', nameVi: 'Landmark 81', nameEn: 'Landmark 81', nameJa: 'ランドマーク81', shortNameVi: 'Landmark 81', colorGroup: 'dark_blue', region: 'south', price: 4000, mortgageValue: 2000, houseCost: 2000, rents: [500, 2000, 6000, 14000, 17000, 20000] },
];

export const OWNABLE_TILE_INDICES: readonly number[] = BOARD_TILES.filter(
  (t) => t.type === 'property' || t.type === 'railroad' || t.type === 'utility',
).map((t) => t.index);

export const CHANCE_CARDS: readonly MonopolyCardSpec[] = [
  { id: 'CH01', deck: 'chance', titleVi: 'Tiến Về Bắt Đầu', titleEn: 'Advance to GO', titleJa: 'スタートへ進む', textVi: 'Di chuyển thẳng tới ô Bắt Đầu và nhận 2.000K lương.', textEn: 'Advance to GO and collect 2,000K.', textJa: 'スタートに進み、2,000Kを受け取る。', effect: 'move_to', sentiment: 'positive', targetTile: 0, passGoSalary: true },
  { id: 'CH02', deck: 'chance', titleVi: 'Du Ngoạn Vịnh Hạ Long', titleEn: 'Visit Ha Long Bay', titleJa: 'ハロン湾へ進む', textVi: 'Tiến tới Vịnh Hạ Long (ô 24). Qua Bắt Đầu nhận 2.000K.', textEn: 'Advance to Ha Long Bay (tile 24). Pass GO to collect 2,000K.', textJa: 'ハロン湾（24）へ進む。スタート通過で2,000K。', effect: 'move_to', sentiment: 'neutral', targetTile: 24, passGoSalary: true },
  { id: 'CH03', deck: 'chance', titleVi: 'Về Cố Đô Huế', titleEn: 'Advance to Imperial Hue', titleJa: 'フエ王宮へ進む', textVi: 'Tiến tới Cố Đô Huế (ô 11). Qua Bắt Đầu nhận 2.000K.', textEn: 'Advance to Imperial City Hue (tile 11). Pass GO to collect 2,000K.', textJa: 'フエ王宮（11）へ進む。スタート通過で2,000K。', effect: 'move_to', sentiment: 'neutral', targetTile: 11, passGoSalary: true },
  { id: 'CH04', deck: 'chance', titleVi: 'Chinh Phục Landmark 81', titleEn: 'Advance to Landmark 81', titleJa: 'ランドマーク81へ', textVi: 'Tiến thẳng tới Landmark 81 (ô 39).', textEn: 'Advance directly to Landmark 81 (tile 39).', textJa: 'ランドマーク81（39）へ直接進む。', effect: 'move_to', sentiment: 'neutral', targetTile: 39, passGoSalary: false },
  { id: 'CH05', deck: 'chance', titleVi: 'Chuyến Tàu Về Ga Hà Nội', titleEn: 'Trip to Hanoi Station', titleJa: 'ハノイ駅へ進む', textVi: 'Tiến tới Ga Hà Nội (ô 5). Nếu đi qua Bắt Đầu, nhận 2.000K.', textEn: 'Take a trip to Hanoi Station (tile 5). Pass GO to collect 2,000K.', textJa: 'ハノイ駅（5）へ進む。スタート通過で2,000K。', effect: 'move_to', sentiment: 'neutral', targetTile: 5, passGoSalary: true },
  { id: 'CH06', deck: 'chance', titleVi: 'Tàu Tốc Hành (1)', titleEn: 'Express Railroad (1)', titleJa: '最寄りの駅へ (1)', textVi: 'Tiến tới Nhà Ga gần nhất. Nếu đã có chủ, trả gấp đôi tiền thuê!', textEn: 'Advance to nearest Railroad. Pay double rent if owned!', textJa: '最寄りの駅へ進む。所有者がいる場合は家賃2倍！', effect: 'move_nearest_railroad', sentiment: 'neutral', passGoSalary: true },
  { id: 'CH07', deck: 'chance', titleVi: 'Tàu Tốc Hành (2)', titleEn: 'Express Railroad (2)', titleJa: '最寄りの駅へ (2)', textVi: 'Tiến tới Nhà Ga gần nhất. Nếu đã có chủ, trả gấp đôi tiền thuê!', textEn: 'Advance to nearest Railroad. Pay double rent if owned!', textJa: '最寄りの駅へ進む。所有者がいる場合は家賃2倍！', effect: 'move_nearest_railroad', sentiment: 'neutral', passGoSalary: true },
  { id: 'CH08', deck: 'chance', titleVi: 'Công Ty Tiện Ích Gần Nhất', titleEn: 'Nearest Utility', titleJa: '最寄りの公共会社へ', textVi: 'Tiến tới Công Ty Điện/Nước gần nhất. Nếu có chủ, tung xúc xắc mới và trả 100K x tổng điểm!', textEn: 'Advance to nearest Utility. If owned, roll 2 dice and pay 100K times roll!', textJa: '最寄りの電力・水道会社へ進む。所有時は新ダイス×100K支払い！', effect: 'move_nearest_utility', sentiment: 'neutral', passGoSalary: true },
  { id: 'CH09', deck: 'chance', titleVi: 'Cổ Tức Ngân Hàng', titleEn: 'Bank Dividend', titleJa: '銀行配当', textVi: 'Ngân hàng trả cổ tức 500K cho bạn.', textEn: 'Bank pays you a dividend of 500K.', textJa: '銀行から配当金500Kを受け取る。', effect: 'collect_bank', sentiment: 'positive', amount: 500 },
  { id: 'CH10', deck: 'chance', titleVi: 'Thẻ Ra Tù Miễn Phí', titleEn: 'Get Out of Jail Free', titleJa: '釈放カード', textVi: 'Giữ thẻ này để ra Tù miễn phí hoặc giao dịch với người chơi khác.', textEn: 'Keep this card to leave Jail free or trade it.', textJa: '刑務所から無料で出られるカード。取引も可能。', effect: 'get_out_of_jail_free', sentiment: 'positive' },
  { id: 'CH11', deck: 'chance', titleVi: 'Lùi Lại 3 Ô', titleEn: 'Go Back 3 Spaces', titleJa: '3マス戻る', textVi: 'Lùi lại 3 ô và thực hiện hiệu ứng của ô mới dừng.', textEn: 'Go back 3 spaces and resolve the tile.', textJa: '3マス戻り、止まったマスの効果を適用する。', effect: 'move_back', sentiment: 'neutral', steps: 3 },
  { id: 'CH12', deck: 'chance', titleVi: 'Lệnh Tạm Giam', titleEn: 'Go Directly to Jail', titleJa: '刑務所へ直行', textVi: 'Vào thẳng Nhà Tù. Không qua Bắt Đầu, không nhận 2.000K.', textEn: 'Go directly to Jail. Do not pass GO, do not collect 2,000K.', textJa: '刑務所へ直行。スタート通過ボーナスなし。', effect: 'go_to_jail', sentiment: 'negative' },
  { id: 'CH13', deck: 'chance', titleVi: 'Bảo Trì Toàn Bộ Bất Động Sản', titleEn: 'General Property Repairs', titleJa: '不動産の修繕費', textVi: 'Nộp 250K cho mỗi Nhà và 1.000K cho mỗi Khách Sạn bạn đang sở hữu.', textEn: 'Pay 250K per House and 1,000K per Hotel.', textJa: '家1軒につき250K、ホテル1軒につき1,000Kを支払う。', effect: 'street_repairs', sentiment: 'negative', perHouse: 250, perHotel: 1000 },
  { id: 'CH14', deck: 'chance', titleVi: 'Phạt Tốc Độ', titleEn: 'Speeding Fine', titleJa: 'スピード違反罰金', textVi: 'Nộp phạt vi phạm giao thông 150K.', textEn: 'Pay a speeding fine of 150K.', textJa: '交通違反の罰金150Kを支払う。', effect: 'pay_bank', sentiment: 'negative', amount: 150 },
  { id: 'CH15', deck: 'chance', titleVi: 'Chủ Tịch Hội Đồng', titleEn: 'Chairman of the Board', titleJa: '取締役会長に就任', textVi: 'Bạn được bầu làm Chủ Tịch! Mời mỗi người chơi khác 500K.', textEn: 'Elected Chairman! Pay every other player 500K.', textJa: '会長に就任！他の全プレイヤーに500Kずつ支払う。', effect: 'pay_each_player', sentiment: 'negative', amount: 500 },
  { id: 'CH16', deck: 'chance', titleVi: 'Đáo Hạn Quỹ Đầu Tư', titleEn: 'Building Loan Matures', titleJa: '投資信託が満期', textVi: 'Quỹ đầu tư bất động sản đáo hạn. Nhận ngay 1.500K!', textEn: 'Your building loan matures. Collect 1,500K!', textJa: '不動産ローンが満期を迎え、1,500Kを受け取る！', effect: 'collect_bank', sentiment: 'positive', amount: 1500 },
];

export const COMMUNITY_CHEST_CARDS: readonly MonopolyCardSpec[] = [
  { id: 'CC01', deck: 'community_chest', titleVi: 'Tiến Về Bắt Đầu', titleEn: 'Advance to GO', titleJa: 'スタートへ進む', textVi: 'Tiến thẳng về ô Bắt Đầu và nhận 2.000K.', textEn: 'Advance to GO and collect 2,000K.', textJa: 'スタートに進み2,000Kを受け取る。', effect: 'move_to', sentiment: 'positive', targetTile: 0, passGoSalary: true },
  { id: 'CC02', deck: 'community_chest', titleVi: 'Lỗi Ngân Hàng Có Lợi', titleEn: 'Bank Error in Your Favor', titleJa: '銀行の手違い', textVi: 'Ngân hàng chuyển nhầm có lợi cho bạn. Nhận 2.000K!', textEn: 'Bank error in your favor. Collect 2,000K!', textJa: '銀行の計算ミスで2,000Kを受け取る！', effect: 'collect_bank', sentiment: 'positive', amount: 2000 },
  { id: 'CC03', deck: 'community_chest', titleVi: 'Phí Khám Sức Khỏe', titleEn: 'Doctor Fee', titleJa: '診察料', textVi: 'Thanh toán phí khám sức khỏe định kỳ 500K.', textEn: 'Pay doctor fee of 500K.', textJa: '診察料500Kを支払う。', effect: 'pay_bank', sentiment: 'negative', amount: 500 },
  { id: 'CC04', deck: 'community_chest', titleVi: 'Chốt Lời Cổ Phiếu', titleEn: 'Stock Sale Profit', titleJa: '株式売却益', textVi: 'Bán cổ phiếu công nghệ thu lời 500K.', textEn: 'From sale of stock you get 500K.', textJa: '株式の売却で500Kを得る。', effect: 'collect_bank', sentiment: 'positive', amount: 500 },
  { id: 'CC05', deck: 'community_chest', titleVi: 'Thẻ Ra Tù Miễn Phí', titleEn: 'Get Out of Jail Free', titleJa: '釈放カード', textVi: 'Giữ thẻ này để ra Tù miễn phí hoặc giao dịch.', textEn: 'Keep this card to leave Jail free or trade it.', textJa: '刑務所から無料で出られるカード。', effect: 'get_out_of_jail_free', sentiment: 'positive' },
  { id: 'CC06', deck: 'community_chest', titleVi: 'Lệnh Tạm Giam', titleEn: 'Go Directly to Jail', titleJa: '刑務所へ直行', textVi: 'Vào thẳng Nhà Tù. Không qua Bắt Đầu, không nhận lương.', textEn: 'Go directly to Jail. Do not pass GO.', textJa: '刑務所へ直行。スタート通過なし。', effect: 'go_to_jail', sentiment: 'negative' },
  { id: 'CC07', deck: 'community_chest', titleVi: 'Quỹ Nghỉ Dưỡng Đáo Hạn', titleEn: 'Holiday Fund Matures', titleJa: '旅行積立が満期', textVi: 'Quỹ tiết kiệm nghỉ dưỡng đến kỳ tất toán: nhận 1.000K.', textEn: 'Holiday fund matures. Receive 1,000K!', textJa: '旅行積立が満期となり1,000Kを受け取る！', effect: 'collect_bank', sentiment: 'positive', amount: 1000 },
  { id: 'CC08', deck: 'community_chest', titleVi: 'Hoàn Thuế Thu Nhập', titleEn: 'Income Tax Refund', titleJa: '所得税還付', textVi: 'Nhận tiền hoàn thuế thu nhập cá nhân 200K.', textEn: 'Income tax refund. Collect 200K.', textJa: '所得税の還付金200Kを受け取る。', effect: 'collect_bank', sentiment: 'positive', amount: 200 },
  { id: 'CC09', deck: 'community_chest', titleVi: 'Chúc Mừng Sinh Nhật', titleEn: 'It Is Your Birthday', titleJa: '誕生日おめでとう', textVi: 'Hôm nay là sinh nhật bạn! Nhận 100K từ mỗi người chơi khác.', textEn: 'Happy birthday! Collect 100K from every other player.', textJa: 'お誕生日！他の全プレイヤーから100Kずつ受け取る。', effect: 'collect_each_player', sentiment: 'positive', amount: 100 },
  { id: 'CC10', deck: 'community_chest', titleVi: 'Bảo Hiểm Nhân Thọ Đáo Hạn', titleEn: 'Life Insurance Matures', titleJa: '生命保険が満期', textVi: 'Hợp đồng bảo hiểm nhân thọ đáo hạn: nhận 1.000K.', textEn: 'Life insurance matures. Collect 1,000K.', textJa: '生命保険が満期となり1,000Kを受け取る。', effect: 'collect_bank', sentiment: 'positive', amount: 1000 },
  { id: 'CC11', deck: 'community_chest', titleVi: 'Đóng Học Phí', titleEn: 'School Fees', titleJa: '学費の支払い', textVi: 'Đóng học phí khóa đào tạo quản trị: trả 500K.', textEn: 'Pay school fees of 500K.', textJa: '学費500Kを支払う。', effect: 'pay_bank', sentiment: 'negative', amount: 500 },
  { id: 'CC12', deck: 'community_chest', titleVi: 'Phí Tư Vấn Pháp Lý', titleEn: 'Consultancy Fee', titleJa: 'コンサルティング報酬', textVi: 'Nhận thù lao tư vấn dự án 250K.', textEn: 'Receive 250K consultancy fee.', textJa: 'コンサルティング報酬250Kを受け取る。', effect: 'collect_bank', sentiment: 'positive', amount: 250 },
  { id: 'CC13', deck: 'community_chest', titleVi: 'Khám Sức Khỏe Tổng Quát', titleEn: 'Hospital Fees', titleJa: '健康診断・入院費', textVi: 'Thanh toán gói khám sức khỏe cao cấp 1.000K.', textEn: 'Pay hospital fees of 1,000K.', textJa: '病院の費用1,000Kを支払う。', effect: 'pay_bank', sentiment: 'negative', amount: 1000 },
  { id: 'CC14', deck: 'community_chest', titleVi: 'Chỉnh Trang Đô Thị', titleEn: 'Street Repairs Assessment', titleJa: '道路修繕費', textVi: 'Nộp 400K cho mỗi Nhà và 1.150K cho mỗi Khách Sạn.', textEn: 'Pay 400K per House and 1,150K per Hotel.', textJa: '家1軒につき400K、ホテル1軒につき1,150Kを支払う。', effect: 'street_repairs', sentiment: 'negative', perHouse: 400, perHotel: 1150 },
  { id: 'CC15', deck: 'community_chest', titleVi: 'Giải Nhì Kiến Trúc', titleEn: 'Architecture Award', titleJa: '建築賞2位', textVi: 'Đoạt giải Nhì kiến trúc xanh. Nhận 100K!', textEn: 'Won second prize in green architecture. Collect 100K!', textJa: 'グリーン建築賞2位で100Kを受け取る！', effect: 'collect_bank', sentiment: 'positive', amount: 100 },
  { id: 'CC16', deck: 'community_chest', titleVi: 'Thừa Kế Gia Sản', titleEn: 'You Inherit 1,000K', titleJa: '遺産相続', textVi: 'Bạn được thừa kế 1.000K từ quỹ gia đình.', textEn: 'You inherit 1,000K.', textJa: '遺産として1,000Kを受け取る。', effect: 'collect_bank', sentiment: 'positive', amount: 1000 },
];

export const CARD_BY_ID: Record<string, MonopolyCardSpec> = Object.fromEntries(
  [...CHANCE_CARDS, ...COMMUNITY_CHEST_CARDS].map((c) => [c.id, c]),
);

/**
 * Evaluates runtime card sentiment so travel cards dynamically reflect whether the
 * player is heading into an opponent's unmortgaged rent trap ('negative') vs
 * passing GO / landing on an unowned or self-owned tile ('positive').
 */
export function resolveCardSentiment(
  state: MonopolyGameState,
  card: MonopolyCardSpec,
  playerId: string,
): CardSentiment {
  if (card.effect === 'go_to_jail' || card.effect === 'pay_bank' || card.effect === 'pay_each_player') {
    return 'negative';
  }
  if (
    card.effect === 'collect_bank' ||
    card.effect === 'collect_each_player' ||
    card.effect === 'get_out_of_jail_free'
  ) {
    return 'positive';
  }
  if (card.effect === 'street_repairs') {
    let totalCost = 0;
    for (const idx of OWNABLE_TILE_INDICES) {
      const prop = state.properties[idx];
      if (prop?.ownerId === playerId) {
        totalCost += prop.hotel ? card.perHotel ?? 0 : prop.houses * (card.perHouse ?? 0);
      }
    }
    return totalCost > 0 ? 'negative' : 'neutral';
  }

  const player = state.players.find((p) => p.id === playerId);
  if (!player) return card.sentiment;

  let dest = player.position;
  if (card.effect === 'move_to') {
    dest = card.targetTile ?? 0;
  } else if (card.effect === 'move_nearest_railroad') {
    dest = MONOPOLY_CONSTANTS.RAILROAD_TILES.find((i) => i > player.position) ?? MONOPOLY_CONSTANTS.RAILROAD_TILES[0];
  } else if (card.effect === 'move_nearest_utility') {
    dest = MONOPOLY_CONSTANTS.UTILITY_TILES.find((i) => i > player.position) ?? MONOPOLY_CONSTANTS.UTILITY_TILES[0];
  } else if (card.effect === 'move_back') {
    dest = (player.position - (card.steps ?? 3) + 40) % 40;
  }

  if (dest === 0) return 'positive';
  if (dest === 30 || dest === 4 || dest === 38) return 'negative';

  const prop = state.properties[dest];
  if (prop && prop.ownerId) {
    if (prop.ownerId === playerId || prop.mortgaged) return 'positive';
    const owner = state.players.find((p) => p.id === prop.ownerId);
    if (owner && !owner.bankrupt) {
      if (state.rules.noRentInJail && owner.inJail) return 'neutral';
      return 'negative';
    }
  }
  if (prop && !prop.ownerId) return 'positive';
  if (card.passGoSalary !== false && dest < player.position) return 'positive';
  return card.sentiment;
}

export function getTileSpec(index: number): BoardTileSpec {
  const safe = ((index % 40) + 40) % 40;
  return BOARD_TILES[safe];
}

export function getTileName(tile: BoardTileSpec, locale: LocaleCode): string {
  if (locale === 'en') return tile.nameEn;
  if (locale === 'ja') return tile.nameJa;
  return tile.nameVi;
}

const TILE_SHORT_EN: Readonly<Record<number, string>> = {
  0: 'GO',
  1: 'Cai Rang',
  2: 'Chest',
  3: 'Ca Mau',
  4: 'Inc. Tax',
  5: 'Hanoi Stn',
  6: 'Buon Ma T.',
  7: 'Chance',
  8: 'Cau Dat',
  9: 'Xuan Huong',
  10: 'Jail',
  11: 'Hue City',
  12: 'Power Co.',
  13: 'Hoi An',
  14: 'Ba Na',
  15: 'Hue Stn',
  16: 'My Khe',
  17: 'Chest',
  18: 'Nha Trang',
  19: 'Phu Quoc',
  20: 'Parking',
  21: 'Sa Pa',
  22: 'Chance',
  23: 'Hai Phong',
  24: 'Ha Long',
  25: 'Da Nang Stn',
  26: 'Old Qtr',
  27: 'West Lake',
  28: 'Water Wks',
  29: 'Hoan Kiem',
  30: 'Go To Jail',
  31: 'Ben Thanh',
  32: 'Nguyen Hue',
  33: 'Chest',
  34: 'Dong Khoi',
  35: 'Saigon Stn',
  36: 'Chance',
  37: 'Ba Dinh',
  38: 'Lux. Tax',
  39: 'Landmark 81',
};

const TILE_SHORT_JA: Readonly<Record<number, string>> = {
  0: 'スタート',
  1: 'カイラン',
  2: '共同基金',
  3: 'カマウ岬',
  4: '所得税',
  5: 'ハノイ駅',
  6: 'バンメト',
  7: 'チャンス',
  8: 'カウダット',
  9: 'スアンフン',
  10: '刑務所',
  11: 'フエ王宮',
  12: '電力会社',
  13: 'ホイアン',
  14: 'バナヒル',
  15: 'フエ駅',
  16: 'ミーケー',
  17: '共同基金',
  18: 'ニャチャン',
  19: 'フーコック',
  20: '駐車場',
  21: 'サパ',
  22: 'チャンス',
  23: 'ハイフォン',
  24: 'ハロン湾',
  25: 'ダナン駅',
  26: 'ハノイ旧街',
  27: '西湖',
  28: '水道局',
  29: 'ホアンキエム',
  30: '刑務所行',
  31: 'ベンタイン',
  32: 'グエンフエ',
  33: '共同基金',
  34: 'ドンコイ',
  35: 'サイゴン駅',
  36: 'チャンス',
  37: 'バーディン',
  38: '贅沢税',
  39: 'LM 81',
};

export function getTileShortName(tile: BoardTileSpec, locale: LocaleCode): string {
  if (locale === 'en') return TILE_SHORT_EN[tile.index] ?? tile.nameEn;
  if (locale === 'ja') return TILE_SHORT_JA[tile.index] ?? tile.nameJa;
  return tile.shortNameVi;
}

export function getGroupTileIndices(group: ColorGroup): readonly number[] {
  return COLOR_GROUP_PALETTES[group].tileIndices;
}

export function formatVndK(amountK: number): string {
  const safe = Math.round(Number.isFinite(amountK) ? amountK : 0);
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';
  return `${sign}${abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}K`;
}
