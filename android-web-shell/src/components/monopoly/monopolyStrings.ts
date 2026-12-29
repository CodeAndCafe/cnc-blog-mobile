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
  fxPositiveCard: string;
  fxNegativeCard: string;
  fxRentWaived: string;
  fxQuickWin: string;
  speedSlow: string;
  speedNormal: string;
  speedFast: string;
  speedAria: string;
  goojfShortBadge: string;
  cardChanceEyebrow: string;
  cardChestEyebrow: string;
  cardDrawingChance: string;
  cardDrawingChest: string;
  cardRouletteLabel: string;
  cardPositiveBadge: string;
  cardNegativeBadge: string;
  cardNeutralBadge: string;
  cardAcceptBtn: string;
  cardContinue: string;
  utilityRollTitle: string;
  utilityRollDesc: string;
  utilityRollBtn: string;
  jailResolveDockBtn: string;
  jailModalEyebrowPrefix: string;
  jailModalTitle: string;
  jailModalDesc: string;
  jailModalNoRentNote: string;
  jailModalTurn3Warn: string;
  jailRollDoublesBtn: string;
  jailPayBailBtn: string;
  jailUseGoojfBtn: string;
  jailConfirmGoojfAsk: string;
  jailConfirmGoojfYes: string;
  jailConfirmGoojfNo: string;
  jailEntryEyebrow: string;
  jailEntryTitle: string;
  jailEntryQuestion: string;
  jailEntryHoldPrefix: string;
  jailEntryUseNowBtn: string;
  jailEntryKeepBtn: string;
  jailTriggerTile: string;
  jailTriggerCard: string;
  jailTriggerDoubles: string;
  taxChoiceEyebrow: string;
  taxChoiceTitle: string;
  taxChoiceDesc: string;
  taxChoiceFixedBtn: string;
  taxChoicePercentBtn: string;
  taxChoiceCheaperTag: string;
  skipBuyBtn: string;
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
    fxPositiveCard: 'LỘC PHÁT!',
    fxNegativeCard: 'RỦI RO!',
    fxRentWaived: 'MIỄN THUÊ!',
    fxQuickWin: 'THẮNG NHANH!',
    speedSlow: '0.7x Chậm',
    speedNormal: '1x Vừa',
    speedFast: '1.5x Nhanh',
    speedAria: 'Đổi tốc độ ván cờ',
    goojfShortBadge: 'Miễn Tù',
    cardChanceEyebrow: 'THẺ CƠ HỘI',
    cardChestEyebrow: 'THẺ KHÍ VẬN',
    cardDrawingChance: 'Đang bốc lá bài Cơ Hội...',
    cardDrawingChest: 'Đang bốc lá bài Khí Vận...',
    cardRouletteLabel: 'ĐANG BỐC THẺ NGẪU NHIÊN...',
    cardPositiveBadge: 'LỘC PHÁT · MAY MẮN',
    cardNegativeBadge: 'RỦI RO · BẤT LỢI',
    cardNeutralBadge: 'BIẾN ĐỘNG BÀN CỜ',
    cardAcceptBtn: 'Nhận Thẻ',
    cardContinue: 'Nhận Thẻ',
    utilityRollTitle: 'Tung Xúc Xắc Công Ty Tiện Ích',
    utilityRollDesc: 'Tung 2 viên xúc xắc mới để tính tiền thuê 100K x tổng điểm cho chủ sở hữu.',
    utilityRollBtn: 'Tung Xúc Xắc (100K x điểm)',
    jailResolveDockBtn: 'Giải Quyết Nhà Tù',
    jailModalEyebrowPrefix: 'NHÀ TÙ · LƯỢT',
    jailModalTitle: 'Chọn cách ra Tù',
    jailModalDesc: 'Trong Tù bạn vẫn có thể xem bàn cờ, tham gia đấu giá, giao dịch và xây dựng.',
    jailModalNoRentNote: 'Luật ở Tù không thu tiền thuê đang bật: bạn sẽ không thu được tiền thuê khi ở trong Tù.',
    jailModalTurn3Warn: 'Lượt 3/3 cuối cùng! Nếu không tung được Đôi, bạn sẽ bắt buộc nộp 500K bảo lãnh.',
    jailRollDoublesBtn: 'Tung xúc xắc tìm Đôi ra Tù',
    jailPayBailBtn: 'Nộp bảo lãnh 500K',
    jailUseGoojfBtn: 'Dùng Thẻ Ra Tù Miễn Phí',
    jailConfirmGoojfAsk: 'Xác nhận dùng 1 Thẻ Ra Tù Miễn Phí ngay bây giờ? Thẻ sẽ trả về đáy bộ bài gốc.',
    jailConfirmGoojfYes: 'Xác Nhận Dùng Thẻ',
    jailConfirmGoojfNo: 'Hủy (Giữ Thẻ)',
    jailEntryEyebrow: 'LỆNH VÀO NHÀ TÙ',
    jailEntryTitle: 'Dùng Thẻ Ra Tù Miễn Phí?',
    jailEntryQuestion: 'Bạn có muốn dùng Thẻ Ra Tù Miễn Phí ngay hay giữ lại?',
    jailEntryHoldPrefix: 'Đang sở hữu',
    jailEntryUseNowBtn: 'Dùng Thẻ Miễn Tù Ngay',
    jailEntryKeepBtn: 'Giữ Lại Thẻ (Vào Tù)',
    jailTriggerTile: 'Dừng tại ô Vào Tù (Ô 30)',
    jailTriggerCard: 'Lệnh Tạm Giam từ bộ thẻ',
    jailTriggerDoubles: 'Tung Đôi 3 lần liên tiếp',
    taxChoiceEyebrow: 'THUẾ THU NHẬP · Ô 04',
    taxChoiceTitle: 'Chọn Mức Nộp Thuế Thu Nhập',
    taxChoiceDesc: 'Luật Cờ Tỷ Phú Việt Nam cho phép chọn nộp mức cố định 2.000K hoặc 10% tổng giá trị tài sản.',
    taxChoiceFixedBtn: 'Nộp cố định',
    taxChoicePercentBtn: 'Nộp 10% tài sản',
    taxChoiceCheaperTag: 'Tiết kiệm hơn',
    skipBuyBtn: 'Bỏ Qua',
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
    fxPositiveCard: 'LUCKY!',
    fxNegativeCard: 'HAZARD!',
    fxRentWaived: 'RENT WAIVED!',
    fxQuickWin: 'QUICK WIN!',
    speedSlow: '0.7x Slow',
    speedNormal: '1x Normal',
    speedFast: '1.5x Fast',
    speedAria: 'Change game speed',
    goojfShortBadge: 'GOOJF',
    cardChanceEyebrow: 'CHANCE CARD',
    cardChestEyebrow: 'COMMUNITY CHEST',
    cardDrawingChance: 'Drawing a Chance card...',
    cardDrawingChest: 'Drawing a Community Chest card...',
    cardRouletteLabel: 'SPINNING RANDOM CARD...',
    cardPositiveBadge: 'FORTUNE · LUCKY',
    cardNegativeBadge: 'RISK · SETBACK',
    cardNeutralBadge: 'BOARD SHIFT',
    cardAcceptBtn: 'Accept Card',
    cardContinue: 'Accept Card',
    utilityRollTitle: 'Utility Card Dice Roll',
    utilityRollDesc: 'Roll 2 fresh dice and pay 100K times the total to the utility owner.',
    utilityRollBtn: 'Roll Dice (100K x sum)',
    jailResolveDockBtn: 'Resolve Jail Turn',
    jailModalEyebrowPrefix: 'JAIL · TURN',
    jailModalTitle: 'Choose How to Leave Jail',
    jailModalDesc: 'While in Jail you can still inspect the board, bid in auctions, trade, and build.',
    jailModalNoRentNote: 'No Rent in Jail rule is active: you will not collect rent while staying in Jail.',
    jailModalTurn3Warn: 'Final turn 3/3! Failing to roll doubles requires paying mandatory 500K bail.',
    jailRollDoublesBtn: 'Roll Dice for Doubles',
    jailPayBailBtn: 'Pay 500K Bail',
    jailUseGoojfBtn: 'Use Get Out of Jail Free',
    jailConfirmGoojfAsk: 'Confirm using 1 Get Out of Jail Free card now? It returns to its origin deck.',
    jailConfirmGoojfYes: 'Confirm Use Card',
    jailConfirmGoojfNo: 'Cancel (Keep Card)',
    jailEntryEyebrow: 'SENT TO JAIL',
    jailEntryTitle: 'Use Get Out of Jail Free?',
    jailEntryQuestion: 'Do you want to use your Get Out of Jail Free card now or save it?',
    jailEntryHoldPrefix: 'Currently holding',
    jailEntryUseNowBtn: 'Use Free Card Now',
    jailEntryKeepBtn: 'Keep Card (Enter Jail)',
    jailTriggerTile: 'Landed on Go To Jail (Tile 30)',
    jailTriggerCard: 'Go Directly to Jail card',
    jailTriggerDoubles: 'Rolled 3 consecutive doubles',
    taxChoiceEyebrow: 'INCOME TAX · TILE 04',
    taxChoiceTitle: 'Choose Income Tax Method',
    taxChoiceDesc: 'Classic Vietnam rule: pay a fixed 2,000K or 10% of your total net worth.',
    taxChoiceFixedBtn: 'Pay Fixed',
    taxChoicePercentBtn: 'Pay 10% Net Worth',
    taxChoiceCheaperTag: 'Saves cash',
    skipBuyBtn: 'Skip',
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
    fxPositiveCard: '大吉!',
    fxNegativeCard: '不運!',
    fxRentWaived: '家賃免除!',
    fxQuickWin: '速攻勝利!',
    speedSlow: '0.7x ゆっくり',
    speedNormal: '1x 標準',
    speedFast: '1.5x 高速',
    speedAria: 'ゲーム速度を切替',
    goojfShortBadge: '釈放券',
    cardChanceEyebrow: 'チャンスカード',
    cardChestEyebrow: '共同基金カード',
    cardDrawingChance: 'チャンスカードを抽選中...',
    cardDrawingChest: '共同基金カードを抽選中...',
    cardRouletteLabel: 'ランダム抽選中...',
    cardPositiveBadge: '幸運 · ラッキー',
    cardNegativeBadge: 'リスク · ピンチ',
    cardNeutralBadge: 'ボード移動',
    cardAcceptBtn: 'カードを受け取る',
    cardContinue: 'カードを受け取る',
    utilityRollTitle: '公共会社ダイス判定',
    utilityRollDesc: '新しいサイコロを2個振り、合計×100Kを所有者に支払います。',
    utilityRollBtn: 'サイコロを振る (100K x 合計)',
    jailResolveDockBtn: '刑務所ターンを解決',
    jailModalEyebrowPrefix: '刑務所 · ターン',
    jailModalTitle: '出所方法を選択',
    jailModalDesc: '収監中でも盤面確認、競売参加、取引、建設は可能です。',
    jailModalNoRentNote: '収監中家賃なしルール有効: 刑務所にいる間は家賃収入を得られません。',
    jailModalTurn3Warn: '最終3/3ターン! ゾロ目が出ない場合は500K保釈金が必須になります。',
    jailRollDoublesBtn: 'ゾロ目を狙って振る',
    jailPayBailBtn: '保釈金 500K を支払う',
    jailUseGoojfBtn: '釈放カードを使う',
    jailConfirmGoojfAsk: '釈放カードを1枚使用しますか？カードは元の山札の下に戻ります。',
    jailConfirmGoojfYes: 'カード使用を確定',
    jailConfirmGoojfNo: 'キャンセル (温存)',
    jailEntryEyebrow: '収監コマンド',
    jailEntryTitle: '釈放カードを今すぐ使う？',
    jailEntryQuestion: '釈放カードを今すぐ使用しますか？それとも温存しますか？',
    jailEntryHoldPrefix: '所持枚数',
    jailEntryUseNowBtn: '今すぐ釈放カードを使う',
    jailEntryKeepBtn: '温存して刑務所へ入る',
    jailTriggerTile: '刑務所へ行くマス (マス30)',
    jailTriggerCard: '刑務所直行カード',
    jailTriggerDoubles: '3回連続ゾロ目',
    taxChoiceEyebrow: '所得税 · マス04',
    taxChoiceTitle: '所得税の納付方法を選択',
    taxChoiceDesc: '固定2,000Kまたは総資産の10%から有利な方を選べます。',
    taxChoiceFixedBtn: '固定額を支払う',
    taxChoicePercentBtn: '総資産の10%を支払う',
    taxChoiceCheaperTag: 'お得',
    skipBuyBtn: 'パス',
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
