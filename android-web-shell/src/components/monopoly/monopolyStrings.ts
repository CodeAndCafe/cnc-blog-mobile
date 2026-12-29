import type { LocaleCode } from '../../shell/shellTypes';
import type { GameEvent } from './monopolyTypes';

export interface MonopolyUiStrings {
  gameTitle: string;
  boardEyebrow: string;
  exitAria: string;
  muteOnAria: string;
  muteOffAria: string;
  logAria: string;
  turnPrefix: string;
  botAiTag: string;
  officialRuleTag: string;
  houseRuleTag: string;
  inJailSuffix: string;
  bankruptLabel: string;
  tilesUnit: string;
  hint3d: string;
  hint25d: string;
  hintZoomed: string;
  hint2d: string;
  cam3d: string;
  cam25d: string;
  cam2d: string;
  resetCam: string;
  followOn: string;
  followOff: string;
  loading3d: string;
  webglBadge: string;
  canvas3dBadge: string;
  supplyHouses: string;
  supplyHotels: string;
  supplyPot: string;
  deckChance: string;
  deckChest: string;
  mortgagedStamp: string;
  jailCellLabel: string;
  jailVisitLabel: string;
  tapToRoll: string;
  rollDiceBtn: string;
  doublesBonusTag: string;
  buyBtnPrefix: string;
  auctionBtn: string;
  endTurnBtn: string;
  waitingTurnPrefix: string;
  dockPortfolio: string;
  dockTrade: string;
  dockCurrentTile: string;
  logTitle: string;
  fxDoubles: string;
  fxJail: string;
  fxMonopoly: string;
  fxBankrupt: string;
  fxWin: string;
  cardChanceEyebrow: string;
  cardChestEyebrow: string;
  cardContinue: string;
  deedEyebrow: string;
  deedBuyPrice: string;
  deedOwner: string;
  deedMortgagedTag: string;
  deedRentRows: readonly [string, string, string, string, string, string];
  deedBuildCost: string;
  deedRailroadPrefix: string;
  deedRailroadSuffix: string;
  deedUtilityOne: string;
  deedUtilityOneFormula: string;
  deedUtilityBoth: string;
  deedUtilityBothFormula: string;
  deedMortgageLabel: string;
  deedBuyNow: string;
  deedMandatoryAuction: string;
  deedBuildHotel: string;
  deedBuildHouse: string;
  deedSellBuilding: string;
  deedMortgageBtn: string;
  deedUnmortgageBtn: string;
  leaveTitle: string;
  leaveDesc: string;
  leaveStay: string;
  leaveConfirm: string;
}

const STRINGS: Record<LocaleCode, MonopolyUiStrings> = {
  vi: {
    gameTitle: 'Ai Là Tỷ Phú?',
    boardEyebrow: 'VIỆT NAM 40 Ô',
    exitAria: 'Thoát',
    muteOnAria: 'Bật âm thanh',
    muteOffAria: 'Tắt âm thanh',
    logAria: 'Nhật ký',
    turnPrefix: 'Lượt',
    botAiTag: 'Bot AI',
    officialRuleTag: 'Luật Chuẩn',
    houseRuleTag: 'Luật Tự Do',
    inJailSuffix: ' (Tù)',
    bankruptLabel: 'Phá sản',
    tilesUnit: 'ô',
    hint3d: 'Kéo xoay 3D · Chụm phóng · Chạm đúp đặt lại',
    hint25d: 'Chạm ô xem Sổ Đỏ · Chụm để phóng to',
    hintZoomed: 'Kéo để di chuyển · Chạm đúp thu gọn',
    hint2d: 'Chạm bất kỳ ô nào để xem Sổ Đỏ',
    cam3d: '3D',
    cam25d: '2.5D',
    cam2d: '2D',
    resetCam: 'Đặt lại',
    followOn: 'Theo lượt',
    followOff: 'Tự do',
    loading3d: 'Đang khởi tạo bàn cờ 3D...',
    webglBadge: 'WebGL2 3D',
    canvas3dBadge: '3D Iso',
    supplyHouses: 'Nhà',
    supplyHotels: 'KS',
    supplyPot: 'Quỹ',
    deckChance: 'CƠ HỘI',
    deckChest: 'KHÍ VẬN',
    mortgagedStamp: 'THẾ CHẤP',
    jailCellLabel: 'TÙ',
    jailVisitLabel: 'THĂM',
    tapToRoll: 'Chạm tung xúc xắc',
    rollDiceBtn: 'Tung Xúc Xắc',
    doublesBonusTag: '(Lượt Đôi!)',
    buyBtnPrefix: 'Mua',
    auctionBtn: 'Đấu Giá',
    endTurnBtn: 'Kết Thúc Lượt ->',
    waitingTurnPrefix: 'Đang tới lượt',
    dockPortfolio: 'Sổ Đỏ & Xây',
    dockTrade: 'Giao Dịch',
    dockCurrentTile: 'Xem Ô Hiện Tại',
    logTitle: 'Nhật Ký Ván Đấu',
    fxDoubles: 'TUNG ĐÔI!',
    fxJail: 'VÀO TÙ!',
    fxMonopoly: 'ĐỘC QUYỀN!',
    fxBankrupt: 'PHÁ SẢN!',
    fxWin: 'CHIẾN THẮNG!',
    cardChanceEyebrow: 'THẺ CƠ HỘI',
    cardChestEyebrow: 'THẺ KHÍ VẬN',
    cardContinue: 'Tiếp tục',
    deedEyebrow: 'SỔ ĐỎ ĐỊA DANH',
    deedBuyPrice: 'Giá mua',
    deedOwner: 'Chủ sở hữu',
    deedMortgagedTag: '(Đang thế chấp)',
    deedRentRows: ['Đất trống', '1 Nhà', '2 Nhà', '3 Nhà', '4 Nhà', 'Khách Sạn'],
    deedBuildCost: 'Chi phí xây mỗi nhà / KS',
    deedRailroadPrefix: 'Sở hữu',
    deedRailroadSuffix: 'Nhà Ga',
    deedUtilityOne: 'Sở hữu 1 Công Ty',
    deedUtilityOneFormula: '40K x tổng xúc xắc',
    deedUtilityBoth: 'Sở hữu cả 2 Công Ty',
    deedUtilityBothFormula: '100K x tổng xúc xắc',
    deedMortgageLabel: 'Giá trị thế chấp / Chuộc (+10%)',
    deedBuyNow: 'Mua ngay',
    deedMandatoryAuction: 'Đấu Giá Bắt Buộc',
    deedBuildHotel: '+ Xây Khách Sạn',
    deedBuildHouse: '+ Xây Nhà',
    deedSellBuilding: 'Bán công trình',
    deedMortgageBtn: 'Thế chấp',
    deedUnmortgageBtn: 'Chuộc đất',
    leaveTitle: 'Rời khỏi ván cờ?',
    leaveDesc: 'Bạn có chắc chắn muốn thoát về sảnh Mini Game không?',
    leaveStay: 'Ở lại bàn cờ',
    leaveConfirm: 'Thoát ra sảnh',
  },
  en: {
    gameTitle: 'Vietnam Tycoon',
    boardEyebrow: 'VIETNAM 40 TILES',
    exitAria: 'Exit',
    muteOnAria: 'Unmute audio',
    muteOffAria: 'Mute audio',
    logAria: 'Match log',
    turnPrefix: 'Turn',
    botAiTag: 'Bot AI',
    officialRuleTag: 'Official Rules',
    houseRuleTag: 'House Rules',
    inJailSuffix: ' (Jail)',
    bankruptLabel: 'Bankrupt',
    tilesUnit: 'tiles',
    hint3d: 'Drag to orbit 3D · Pinch to zoom · Double-tap reset',
    hint25d: 'Tap any tile for Deed · Pinch to zoom',
    hintZoomed: 'Drag to pan · Double-tap to reset',
    hint2d: 'Tap any tile to inspect Title Deed',
    cam3d: '3D',
    cam25d: '2.5D',
    cam2d: '2D',
    resetCam: 'Reset',
    followOn: 'Follow',
    followOff: 'Free',
    loading3d: 'Loading 3D tabletop...',
    webglBadge: 'WebGL2 3D',
    canvas3dBadge: '3D Iso',
    supplyHouses: 'Houses',
    supplyHotels: 'Hotels',
    supplyPot: 'Pot',
    deckChance: 'CHANCE',
    deckChest: 'CHEST',
    mortgagedStamp: 'MORTGAGED',
    jailCellLabel: 'JAIL',
    jailVisitLabel: 'VISIT',
    tapToRoll: 'Tap to roll dice',
    rollDiceBtn: 'Roll Dice',
    doublesBonusTag: '(Doubles!)',
    buyBtnPrefix: 'Buy',
    auctionBtn: 'Auction',
    endTurnBtn: 'End Turn ->',
    waitingTurnPrefix: 'Waiting for',
    dockPortfolio: 'Deeds & Build',
    dockTrade: 'Trade',
    dockCurrentTile: 'Current Tile',
    logTitle: 'Match Log',
    fxDoubles: 'DOUBLES!',
    fxJail: 'JAILED!',
    fxMonopoly: 'MONOPOLY!',
    fxBankrupt: 'BANKRUPT!',
    fxWin: 'VICTORY!',
    cardChanceEyebrow: 'CHANCE CARD',
    cardChestEyebrow: 'COMMUNITY CHEST',
    cardContinue: 'Continue',
    deedEyebrow: 'TITLE DEED',
    deedBuyPrice: 'Purchase price',
    deedOwner: 'Owner',
    deedMortgagedTag: '(Mortgaged)',
    deedRentRows: ['Unimproved', '1 House', '2 Houses', '3 Houses', '4 Houses', 'Hotel'],
    deedBuildCost: 'House / Hotel cost',
    deedRailroadPrefix: 'Own',
    deedRailroadSuffix: 'Stations',
    deedUtilityOne: 'Own 1 Utility',
    deedUtilityOneFormula: '40K x dice total',
    deedUtilityBoth: 'Own both Utilities',
    deedUtilityBothFormula: '100K x dice total',
    deedMortgageLabel: 'Mortgage / Unmortgage (+10%)',
    deedBuyNow: 'Buy now',
    deedMandatoryAuction: 'Mandatory Auction',
    deedBuildHotel: '+ Build Hotel',
    deedBuildHouse: '+ Build House',
    deedSellBuilding: 'Sell building',
    deedMortgageBtn: 'Mortgage',
    deedUnmortgageBtn: 'Unmortgage',
    leaveTitle: 'Leave match?',
    leaveDesc: 'Are you sure you want to return to the Mini Game hub?',
    leaveStay: 'Stay on board',
    leaveConfirm: 'Leave match',
  },
  ja: {
    gameTitle: 'ベトナム大富豪',
    boardEyebrow: 'ベトナム 40マス',
    exitAria: '終了',
    muteOnAria: 'ミュート解除',
    muteOffAria: 'ミュート',
    logAria: '対戦ログ',
    turnPrefix: 'ターン',
    botAiTag: 'ボットAI',
    officialRuleTag: '公式ルール',
    houseRuleTag: 'ハウスルール',
    inJailSuffix: ' (収監)',
    bankruptLabel: '破産',
    tilesUnit: 'マス',
    hint3d: 'ドラッグで3D回転 · ピンチ拡大 · ダブルタップ復元',
    hint25d: 'マスをタップで権利書 · ピンチ拡大',
    hintZoomed: 'ドラッグで移動 · ダブルタップ復元',
    hint2d: 'マスをタップして権利書を確認',
    cam3d: '3D',
    cam25d: '2.5D',
    cam2d: '2D',
    resetCam: 'リセット',
    followOn: '追従',
    followOff: '自由',
    loading3d: '3Dボードを読み込み中...',
    webglBadge: 'WebGL2 3D',
    canvas3dBadge: '3D Iso',
    supplyHouses: '家',
    supplyHotels: 'ホテル',
    supplyPot: '基金',
    deckChance: 'チャンス',
    deckChest: '共同基金',
    mortgagedStamp: '抵当',
    jailCellLabel: '収監',
    jailVisitLabel: '見学',
    tapToRoll: 'タップして振る',
    rollDiceBtn: 'サイコロを振る',
    doublesBonusTag: '(ゾロ目!)',
    buyBtnPrefix: '購入',
    auctionBtn: '競売',
    endTurnBtn: 'ターン終了 ->',
    waitingTurnPrefix: '手番:',
    dockPortfolio: '権利書・建設',
    dockTrade: '取引',
    dockCurrentTile: '現在マス',
    logTitle: '対戦ログ',
    fxDoubles: 'ゾロ目!',
    fxJail: '刑務所!',
    fxMonopoly: '独占!',
    fxBankrupt: '破産!',
    fxWin: '優勝!',
    cardChanceEyebrow: 'チャンスカード',
    cardChestEyebrow: '共同基金カード',
    cardContinue: '続ける',
    deedEyebrow: '土地権利書',
    deedBuyPrice: '購入価格',
    deedOwner: '所有者',
    deedMortgagedTag: '(抵当設定中)',
    deedRentRows: ['更地', '家1軒', '家2軒', '家3軒', '家4軒', 'ホテル'],
    deedBuildCost: '建設費 (家/ホテル)',
    deedRailroadPrefix: '鉄道',
    deedRailroadSuffix: '駅所有',
    deedUtilityOne: '公共会社1社所有',
    deedUtilityOneFormula: '40K x 出目合計',
    deedUtilityBoth: '公共会社2社所有',
    deedUtilityBothFormula: '100K x 出目合計',
    deedMortgageLabel: '抵当額 / 解除 (+10%)',
    deedBuyNow: '今すぐ購入',
    deedMandatoryAuction: '強制オークション',
    deedBuildHotel: '+ ホテル建設',
    deedBuildHouse: '+ 家を建てる',
    deedSellBuilding: '建物を売却',
    deedMortgageBtn: '抵当に入れる',
    deedUnmortgageBtn: '抵当解除',
    leaveTitle: '対戦を終了しますか？',
    leaveDesc: 'ミニゲームハブへ戻りますか？',
    leaveStay: '対戦を続ける',
    leaveConfirm: '退出する',
  },
};

export function getMonopolyStrings(locale: LocaleCode): MonopolyUiStrings {
  return STRINGS[locale] ?? STRINGS.vi;
}

export function getEventMessage(evt: GameEvent | undefined, locale: LocaleCode): string {
  if (!evt) return '';
  if (locale === 'ja') return evt.messageJa || evt.messageEn || evt.messageVi;
  if (locale === 'en') return evt.messageEn || evt.messageVi;
  return evt.messageVi;
}
