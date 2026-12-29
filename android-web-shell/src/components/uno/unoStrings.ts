import type { LocaleCode } from '../../shell/shellTypes';
import type { UnoActiveColor, UnoMode } from './unoTypes';

export interface UnoUiStrings {
  title: string;
  modeClassic: string;
  modeParty: string;
  modeNoMercy: string;
  roundLabel: string;
  targetLabel: string;
  singleRoundLabel: string;
  yourTurn: string;
  waitingTurn: string;
  chooseColorHint: string;
  chooseSwapHint: string;
  challengeTurnHint: string;
  drawnDecisionHint: string;
  drawPileLabel: string;
  takePenaltyBtn: string;
  drawCardBtn: string;
  unoBtn: string;
  unoArmed: string;
  unoSafe: string;
  catchUnoBtn: string;
  jumpInBadge: string;
  sortColor: string;
  sortValue: string;
  cardsSuffix: string;
  mercyDanger: string;
  eliminatedBadge: string;
  stackBanner: string;
  colorRed: string;
  colorYellow: string;
  colorGreen: string;
  colorBlue: string;
  colorPickerTitle: string;
  colorPickerDesc: string;
  challengeTitle: string;
  challengeDesc: string;
  challengePriorColor: string;
  challengeAcceptBtn: string;
  challengeCallBluffBtn: string;
  challengeStackBtn: string;
  challengeGuiltyTitle: string;
  challengeLegalTitle: string;
  challengeProofLabel: string;
  swapTitle: string;
  swapDesc: string;
  drawnTitle: string;
  drawnPlayBtn: string;
  drawnKeepBtn: string;
  rulesTitle: string;
  rulesCloseBtn: string;
  rulesDeck108: string;
  rulesDeck168: string;
  ruleStack2: string;
  ruleStack4: string;
  ruleCrossStack: string;
  ruleSevenZero: string;
  ruleJumpIn: string;
  ruleDrawUntil: string;
  ruleChallenge: string;
  ruleForcePlay: string;
  ruleMercy25: string;
  leaveTitle: string;
  leaveDesc: string;
  stayBtn: string;
  leaveBtn: string;
  roundOverTitle: string;
  matchVictoryTitle: string;
  matchDefeatTitle: string;
  reasonEmptyHand: string;
  reasonLastStanding: string;
  reasonStalemate: string;
  pointsAwardedLabel: string;
  totalScoreLabel: string;
  nextRoundBtn: string;
  playAgainBtn: string;
  backToHubBtn: string;
  muteLabel: string;
  unmuteLabel: string;
  rulesAria: string;
  emotesAria: string;
  leaveAria: string;
  directionCw: string;
  directionCcw: string;
  youBadge: string;
  botBadge: string;
  onlineBadge: string;
  soloBadge: string;
}

const UNO_STRINGS: Record<LocaleCode, UnoUiStrings> = {
  vi: {
    title: 'UNO Đại Chiến',
    modeClassic: 'Classic 108',
    modeParty: 'Party Luật Nhà',
    modeNoMercy: 'No Mercy 168',
    roundLabel: 'Ván',
    targetLabel: 'Mốc',
    singleRoundLabel: '1 Ván',
    yourTurn: 'Lượt của bạn!',
    waitingTurn: 'Đang chờ lượt',
    chooseColorHint: 'Chọn màu chủ đạo',
    chooseSwapHint: 'Chọn người đổi bài',
    challengeTurnHint: 'Tố cáo hay chấp nhận +4?',
    drawnDecisionHint: 'Đánh ngay lá vừa rút?',
    drawPileLabel: 'Chồng Rút',
    takePenaltyBtn: 'Rút phạt',
    drawCardBtn: 'Rút bài',
    unoBtn: 'UNO!',
    unoArmed: 'ĐÃ HÔ UNO',
    unoSafe: 'AN TOÀN',
    catchUnoBtn: 'BẮT UNO! +2',
    jumpInBadge: 'JUMP!',
    sortColor: 'Xếp Màu',
    sortValue: 'Xếp Số',
    cardsSuffix: 'lá',
    mercyDanger: 'NGUY HIỂM KO',
    eliminatedBadge: 'MERCY KO',
    stackBanner: 'CỘNG DỒN',
    colorRed: 'Đỏ',
    colorYellow: 'Vàng',
    colorGreen: 'Xanh Lá',
    colorBlue: 'Xanh Dương',
    colorPickerTitle: 'Chọn Màu Chủ Đạo',
    colorPickerDesc: 'Chạm vào 1 trong 4 màu để tiếp tục vòng đánh.',
    challengeTitle: 'Tố Cáo Wild +4?',
    challengeDesc: 'Nếu đối thủ vẫn còn lá màu cũ, họ phải rút 4 lá. Nếu hợp lệ, bạn rút 6 lá!',
    challengePriorColor: 'Màu trước đó',
    challengeAcceptBtn: 'Chấp nhận rút +4',
    challengeCallBluffBtn: 'Tố cáo Gian Lận!',
    challengeStackBtn: 'Cộng dồn Wild +4!',
    challengeGuiltyTitle: 'BẮT QUẢ TANG GIAN LẬN! Đối thủ rút +4',
    challengeLegalTitle: 'LÁ HỢP LỆ! Người tố cáo rút +6',
    challengeProofLabel: 'Bằng chứng trên tay',
    swapTitle: 'Đổi Toàn Bộ Bài (Lá 7)',
    swapDesc: 'Chọn 1 đối thủ để hoán đổi toàn bộ bài trên tay.',
    drawnTitle: 'Lá vừa rút đánh được ngay!',
    drawnPlayBtn: 'Đánh Ngay',
    drawnKeepBtn: 'Giữ & Qua Lượt',
    rulesTitle: 'Luật Chơi Hiện Tại',
    rulesCloseBtn: 'Đóng',
    rulesDeck108: 'Bộ 108 lá chuẩn Mattel',
    rulesDeck168: 'Bộ 168 lá No Mercy Hỗn Chiến',
    ruleStack2: 'Cộng dồn +2',
    ruleStack4: 'Cộng dồn +4',
    ruleCrossStack: 'Cộng dồn vượt cấp (+2/+4/+6/+10)',
    ruleSevenZero: '7 Đổi bài & 0 Xoay vòng',
    ruleJumpIn: 'Jump-In cướp lượt (trùng màu + số)',
    ruleDrawUntil: 'Rút đến khi đánh được',
    ruleChallenge: 'Tố cáo Wild +4 (+4 / +6)',
    ruleForcePlay: 'Tự động đánh lá vừa rút',
    ruleMercy25: 'Loại trực tiếp khi đạt >= 25 lá',
    leaveTitle: 'Rời khỏi bàn UNO?',
    leaveDesc: 'Ván đấu đang diễn ra sẽ kết thúc nếu bạn quay về sảnh ngay lúc này.',
    stayBtn: 'Ở Lại Đánh Tiếp',
    leaveBtn: 'Rời Bàn',
    roundOverTitle: 'KẾT THÚC VÁN ĐẤU!',
    matchVictoryTitle: 'CHIẾN THẮNG RỰC RỠ!',
    matchDefeatTitle: 'HẸN GẶP LẠI VÁN SAU!',
    reasonEmptyHand: 'Hết bài trên tay',
    reasonLastStanding: 'Sống sót cuối cùng (+250)',
    reasonStalemate: 'Hết chồng rút (Điểm thấp nhất thắng)',
    pointsAwardedLabel: 'Điểm ván',
    totalScoreLabel: 'Tổng điểm',
    nextRoundBtn: 'Ván Tiếp Theo',
    playAgainBtn: 'Đánh Lại',
    backToHubBtn: 'Về Sảnh UNO',
    muteLabel: 'Tắt tiếng',
    unmuteLabel: 'Bật tiếng',
    rulesAria: 'Xem luật chơi',
    emotesAria: 'Biểu cảm nhanh',
    leaveAria: 'Rời bàn',
    directionCw: 'Thuận chiều',
    directionCcw: 'Ngược chiều',
    youBadge: 'BẠN',
    botBadge: 'AI',
    onlineBadge: 'ONLINE',
    soloBadge: 'SOLO AI',
  },
  en: {
    title: 'UNO Showdown',
    modeClassic: 'Classic 108',
    modeParty: 'Party House',
    modeNoMercy: 'No Mercy 168',
    roundLabel: 'Round',
    targetLabel: 'Goal',
    singleRoundLabel: '1 Round',
    yourTurn: 'Your Turn!',
    waitingTurn: 'Waiting for turn',
    chooseColorHint: 'Pick active color',
    chooseSwapHint: 'Choose swap target',
    challengeTurnHint: 'Challenge or accept +4?',
    drawnDecisionHint: 'Play the drawn card?',
    drawPileLabel: 'Draw Pile',
    takePenaltyBtn: 'Take Penalty',
    drawCardBtn: 'Draw Card',
    unoBtn: 'UNO!',
    unoArmed: 'UNO ARMED',
    unoSafe: 'SAFE',
    catchUnoBtn: 'CATCH UNO! +2',
    jumpInBadge: 'JUMP!',
    sortColor: 'By Color',
    sortValue: 'By Value',
    cardsSuffix: 'cards',
    mercyDanger: 'MERCY DANGER',
    eliminatedBadge: 'MERCY KO',
    stackBanner: 'STACK',
    colorRed: 'Red',
    colorYellow: 'Yellow',
    colorGreen: 'Green',
    colorBlue: 'Blue',
    colorPickerTitle: 'Choose Active Color',
    colorPickerDesc: 'Tap one of the four quadrants to set the suit color.',
    challengeTitle: 'Challenge Wild +4?',
    challengeDesc: 'If they held the prior color, they draw 4. If legal, you draw 6!',
    challengePriorColor: 'Prior color',
    challengeAcceptBtn: 'Accept +4',
    challengeCallBluffBtn: 'Challenge Bluff!',
    challengeStackBtn: 'Stack Wild +4!',
    challengeGuiltyTitle: 'BLUFF CAUGHT! Offender draws +4',
    challengeLegalTitle: 'LEGAL PLAY! Challenger draws +6',
    challengeProofLabel: 'Revealed proof card',
    swapTitle: 'Swap Entire Hand (7)',
    swapDesc: 'Pick an opponent to trade hands with immediately.',
    drawnTitle: 'Playable Card Drawn!',
    drawnPlayBtn: 'Play Now',
    drawnKeepBtn: 'Keep & Pass',
    rulesTitle: 'Active Table Rules',
    rulesCloseBtn: 'Close',
    rulesDeck108: '108-card Official Mattel Deck',
    rulesDeck168: '168-card No Mercy Chaos Deck',
    ruleStack2: 'Stack +2 cards',
    ruleStack4: 'Stack +4 cards',
    ruleCrossStack: 'Cross-tier stacking (+2/+4/+6/+10)',
    ruleSevenZero: '7-Swap & 0-Rotate hands',
    ruleJumpIn: 'Jump-In interrupt (exact match)',
    ruleDrawUntil: 'Draw until playable',
    ruleChallenge: 'Wild +4 Bluff Challenge (+4 / +6)',
    ruleForcePlay: 'Force-play drawn card',
    ruleMercy25: 'Mercy Rule KO at >= 25 cards',
    leaveTitle: 'Leave UNO table?',
    leaveDesc: 'Your current match session will end if you return to the hub now.',
    stayBtn: 'Keep Playing',
    leaveBtn: 'Leave Table',
    roundOverTitle: 'ROUND COMPLETE!',
    matchVictoryTitle: 'VICTORY ROYALE!',
    matchDefeatTitle: 'BETTER LUCK NEXT MATCH!',
    reasonEmptyHand: 'Emptied hand first',
    reasonLastStanding: 'Last player standing (+250)',
    reasonStalemate: 'Deck exhausted (Lowest points win)',
    pointsAwardedLabel: 'Round pts',
    totalScoreLabel: 'Total',
    nextRoundBtn: 'Next Round',
    playAgainBtn: 'Play Again',
    backToHubBtn: 'Back to Hub',
    muteLabel: 'Mute',
    unmuteLabel: 'Unmute',
    rulesAria: 'View rules',
    emotesAria: 'Quick emotes',
    leaveAria: 'Leave table',
    directionCw: 'Clockwise',
    directionCcw: 'Counter-CW',
    youBadge: 'YOU',
    botBadge: 'AI',
    onlineBadge: 'ONLINE',
    soloBadge: 'SOLO AI',
  },
  ja: {
    title: 'UNO 大決戦',
    modeClassic: 'クラシック 108',
    modeParty: 'パーティ卓',
    modeNoMercy: 'ノーマーシー 168',
    roundLabel: 'ラウンド',
    targetLabel: '目標',
    singleRoundLabel: '1戦勝負',
    yourTurn: 'あなたの番!',
    waitingTurn: '相手の番',
    chooseColorHint: '色を選択してください',
    chooseSwapHint: '手札交換の相手を選択',
    challengeTurnHint: 'チャレンジか+4を引くか',
    drawnDecisionHint: '引いたカードを出しますか?',
    drawPileLabel: '山札',
    takePenaltyBtn: 'ペナルティを引く',
    drawCardBtn: '山札を引く',
    unoBtn: 'UNO!',
    unoArmed: 'UNO 宣言済',
    unoSafe: 'セーフ',
    catchUnoBtn: 'UNO 指摘! +2',
    jumpInBadge: '割込!',
    sortColor: '色順',
    sortValue: '数字順',
    cardsSuffix: '枚',
    mercyDanger: '脱落危機',
    eliminatedBadge: 'MERCY KO',
    stackBanner: '重ね出し',
    colorRed: '赤',
    colorYellow: '黄',
    colorGreen: '緑',
    colorBlue: '青',
    colorPickerTitle: '色を選んでください',
    colorPickerDesc: '次の場札となる色を4色からタップしてください。',
    challengeTitle: 'ワイルド +4 にチャレンジ?',
    challengeDesc: 'ブラフなら相手が+4。正当ならあなたが+6を引きます!',
    challengePriorColor: '直前の色',
    challengeAcceptBtn: '+4 を受け入れる',
    challengeCallBluffBtn: 'ブラフを指摘!',
    challengeStackBtn: 'ワイルド +4 を重ねる!',
    challengeGuiltyTitle: 'ブラフ看破! 相手が +4',
    challengeLegalTitle: '正当なプレイ! 挑戦者が +6',
    challengeProofLabel: '証拠カード公開',
    swapTitle: '手札を全員交換 (7)',
    swapDesc: '手札を丸ごと交換する相手を選んでください。',
    drawnTitle: '引いたカードが出せます!',
    drawnPlayBtn: 'すぐに出す',
    drawnKeepBtn: '保持してパス',
    rulesTitle: '現在のテーブルルール',
    rulesCloseBtn: '閉じる',
    rulesDeck108: '公式マテル準拠 108枚デッキ',
    rulesDeck168: 'ノーマーシー乱戦 168枚デッキ',
    ruleStack2: '+2 重ね出し',
    ruleStack4: '+4 重ね出し',
    ruleCrossStack: '上位重ね出し (+2/+4/+6/+10)',
    ruleSevenZero: '7交換 & 0全員回転',
    ruleJumpIn: 'ジャンプイン割り込み',
    ruleDrawUntil: '出せるまで引き続ける',
    ruleChallenge: 'ワイルド+4 チャレンジ (+4 / +6)',
    ruleForcePlay: '引いたカードを強制プレイ',
    ruleMercy25: '25枚以上で即時脱落 KO',
    leaveTitle: 'UNO 卓から退出しますか?',
    leaveDesc: '進行中の対戦を終了してハブ画面へ戻ります。',
    stayBtn: '対戦を続ける',
    leaveBtn: '退出する',
    roundOverTitle: 'ラウンド終了!',
    matchVictoryTitle: '完全勝利!',
    matchDefeatTitle: 'また挑戦しよう!',
    reasonEmptyHand: '手札を出し切り勝利',
    reasonLastStanding: '最後の生存者 (+250)',
    reasonStalemate: '山札枯渇 (最小得点勝利)',
    pointsAwardedLabel: '獲得点',
    totalScoreLabel: '合計',
    nextRoundBtn: '次のラウンド',
    playAgainBtn: 'もう一度対戦',
    backToHubBtn: 'ハブへ戻る',
    muteLabel: 'ミュート',
    unmuteLabel: '音声オン',
    rulesAria: 'ルール表示',
    emotesAria: 'クイックスタンプ',
    leaveAria: '退出',
    directionCw: '時計回り',
    directionCcw: '反時計回り',
    youBadge: '自分',
    botBadge: 'AI',
    onlineBadge: 'ONLINE',
    soloBadge: 'SOLO AI',
  },
};

export function getUnoStrings(locale: LocaleCode | string): UnoUiStrings {
  if (locale === 'en') return UNO_STRINGS.en;
  if (locale === 'ja') return UNO_STRINGS.ja;
  return UNO_STRINGS.vi;
}

export function getUnoModeLabel(mode: UnoMode, s: UnoUiStrings): string {
  if (mode === 'party') return s.modeParty;
  if (mode === 'no_mercy') return s.modeNoMercy;
  return s.modeClassic;
}

export function getUnoColorLabel(color: UnoActiveColor, s: UnoUiStrings): string {
  switch (color) {
    case 'R':
      return s.colorRed;
    case 'Y':
      return s.colorYellow;
    case 'G':
      return s.colorGreen;
    case 'B':
      return s.colorBlue;
  }
}
