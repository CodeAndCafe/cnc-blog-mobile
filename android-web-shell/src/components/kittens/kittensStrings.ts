import type { LocaleCode } from '../../shell/shellTypes';
import { KITTENS_CARD_CATALOG, KITTENS_EMOTES } from './kittensDecks';
import type { KittensCardCode, KittensComboKind, KittensEmoteId, KittensMode } from './kittensTypes';

export interface KittensUiStrings {
  title: string;
  modeClassic: string;
  modeImploding: string;
  modeChaos: string;
  turnLabel: string;
  yourTurn: string;
  waitingTurn: string;
  turnsRemainingLabel: string;
  bombRiskLabel: string;
  hazardsLeftLabel: string;
  drawPileLabel: string;
  discardPileLabel: string;
  drawBtn: string;
  drawAttackedBtn: string;
  implodingTopWarning: string;
  nopeBannerTitle: string;
  nopeCancelledState: string;
  nopeActiveState: string;
  nopeSlapBtn: string;
  yupSlapBtn: string;
  passNopeBtn: string;
  passedNopeBadge: string;
  comboModeBtn: string;
  comboModeOnBtn: string;
  comboPairCta: string;
  comboTripleCta: string;
  comboFiveCta: string;
  comboHintInvalid: string;
  comboClearBtn: string;
  sortCategory: string;
  sortCode: string;
  cardsSuffix: string;
  aliveBadge: string;
  explodedBadge: string;
  blindBadge: string;
  blindHandNotice: string;
  defuseModalTitle: string;
  defuseModalDesc: string;
  implodingModalTitle: string;
  implodingModalDesc: string;
  buryModalTitle: string;
  buryModalDesc: string;
  depthTopLabel: string;
  depthSecondLabel: string;
  depthThirdLabel: string;
  depthFourthLabel: string;
  depthBottomLabel: string;
  depthRandomLabel: string;
  depthSliderLabel: string;
  confirmPlaceBtn: string;
  seeFutureTitle: string;
  seeFutureDesc: string;
  alterFutureTitle: string;
  alterFutureDesc: string;
  futureTopOrderHint: string;
  futureSlotPrefix: string;
  confirmOrderBtn: string;
  closePeekBtn: string;
  favorGiveTitle: string;
  favorGiveDesc: string;
  pickTargetTitle: string;
  pickTargetDesc: string;
  tripleCodeTitle: string;
  tripleCodeDesc: string;
  fiveDiscardTitle: string;
  fiveDiscardDesc: string;
  discardInspectorTitle: string;
  discardEmptyText: string;
  rulesTitle: string;
  rulesCloseBtn: string;
  ruleCoreSummary: string;
  ruleNopeSummary: string;
  ruleComboSummary: string;
  ruleImplodingSummary: string;
  ruleChaosSummary: string;
  leaveTitle: string;
  leaveDesc: string;
  stayBtn: string;
  leaveBtn: string;
  victoryTitle: string;
  defeatTitle: string;
  winnerSubtitle: string;
  statDefuse: string;
  statNope: string;
  statCombo: string;
  playAgainBtn: string;
  backToHubBtn: string;
  cancelBtn: string;
  muteLabel: string;
  unmuteLabel: string;
  rulesAria: string;
  emotesAria: string;
  leaveAria: string;
  onlineBadge: string;
  soloBadge: string;
  directionCw: string;
  directionCcw: string;
  actionLogEmpty: string;
  comboPairName: string;
  comboTripleName: string;
  comboFiveName: string;
}

const KITTENS_STRINGS: Record<LocaleCode, KittensUiStrings> = {
  vi: {
    title: 'Mèo Nổ Đại Chiến',
    modeClassic: 'Bản Gốc 56',
    modeImploding: 'Mèo Tự Hủy',
    modeChaos: 'Hỗn Chiến Pro',
    turnLabel: 'Lượt',
    yourTurn: 'Lượt của bạn!',
    waitingTurn: 'Đang chờ',
    turnsRemainingLabel: 'Lượt còn lại',
    bombRiskLabel: 'Tỷ Lệ Nổ',
    hazardsLeftLabel: 'Bom còn',
    drawPileLabel: 'Chồng Rút',
    discardPileLabel: 'Chồng Bỏ',
    drawBtn: 'RÚT BÀI',
    drawAttackedBtn: 'RÚT BÀI',
    implodingTopWarning: 'CẢNH BÁO: MÈO TỰ HỦY NGỬA TRÊN ĐỈNH!',
    nopeBannerTitle: 'CỬA SỔ PHẢN ĐÒN NOPE!',
    nopeCancelledState: 'ĐANG HỦY!',
    nopeActiveState: 'HIỆU LỰC!',
    nopeSlapBtn: 'NOPE! CHẶN!',
    yupSlapBtn: 'YUP! PHẢN ĐÒN!',
    passNopeBtn: 'Cho Qua',
    passedNopeBadge: 'Đã cho qua',
    comboModeBtn: 'Ghép Combo',
    comboModeOnBtn: 'Đang chọn',
    comboPairCta: 'ĐÁNH COMBO x2 (Trộm bài)',
    comboTripleCta: 'ĐÁNH COMBO x3 (Đòi lá)',
    comboFiveCta: 'ĐÁNH COMBO x5 (Lấy chồng bỏ)',
    comboHintInvalid: 'Chọn 2 giống / 3 giống / 5 khác loại',
    comboClearBtn: 'Bỏ chọn',
    sortCategory: 'Xếp Loại',
    sortCode: 'Xếp Tên',
    cardsSuffix: 'lá',
    aliveBadge: 'CÒN SỐNG',
    explodedBadge: 'NỔ TUNG',
    blindBadge: 'MÙ BÀI',
    blindHandNotice: 'Dính Lời Nguyền Mù Bài - chạm 1 lá bất kỳ hoặc Rút Bài để hóa giải!',
    defuseModalTitle: 'GỠ BOM THÀNH CÔNG!',
    defuseModalDesc: 'Bí mật chọn vị trí nhét Mèo Nổ trở lại chồng bài rút:',
    implodingModalTitle: 'MÈO TỰ HỦY ĐÃ LẬT NGỬA!',
    implodingModalDesc: 'Đặt lại Mèo Tự Hủy đang ngửa vào chồng bài. Ai rút tiếp sẽ bị loại ngay!',
    buryModalTitle: 'CHÔN BÀI BÍ MẬT',
    buryModalDesc: 'Chỉ mình bạn thấy lá bài này. Chọn vị trí nhét lại vào chồng bài:',
    depthTopLabel: 'Đỉnh #1',
    depthSecondLabel: 'Vị trí #2',
    depthThirdLabel: 'Vị trí #3',
    depthFourthLabel: 'Vị trí #4',
    depthBottomLabel: 'Đáy chồng',
    depthRandomLabel: 'Ngẫu nhiên',
    depthSliderLabel: 'Vị trí chèn (0 = Đỉnh)',
    confirmPlaceBtn: 'Xác Nhận Vị Trí',
    seeFutureTitle: 'NHÌN THẤU TƯƠNG LAI',
    seeFutureDesc: '3 lá trên cùng của chồng bài (từ trên xuống dưới):',
    alterFutureTitle: 'ĐỔI TƯƠNG LAI (x3)',
    alterFutureDesc: 'Nhấn mũi tên để đổi thứ tự 3 lá trên cùng rồi xác nhận:',
    futureTopOrderHint: '#1 là lá rút tiếp theo',
    futureSlotPrefix: 'Vị trí #',
    confirmOrderBtn: 'Lưu Thứ Tự Mới',
    closePeekBtn: 'Đã Hiểu',
    favorGiveTitle: 'BỊ ĐÒI XIN XỎ!',
    favorGiveDesc: 'Chọn 1 lá bài trên tay để giao nộp cho đối thủ:',
    pickTargetTitle: 'Chọn Mục Tiêu',
    pickTargetDesc: 'Chạm vào 1 đối thủ còn sống để áp dụng hiệu ứng:',
    tripleCodeTitle: 'Combo x3 - Chọn Tên Lá Bài',
    tripleCodeDesc: 'Nếu đối thủ có lá này trên tay, họ buộc phải giao cho bạn!',
    fiveDiscardTitle: 'Combo x5 - Chọn Lá Từ Chồng Bỏ',
    fiveDiscardDesc: 'Chọn bất kỳ lá bài không phải bom nào để lấy về tay:',
    discardInspectorTitle: 'Chồng Bài Đã Đánh',
    discardEmptyText: 'Chưa có lá nào trong chồng bỏ.',
    rulesTitle: 'Luật Chơi Mèo Nổ Đại Chiến',
    rulesCloseBtn: 'Đóng',
    ruleCoreSummary: 'Đánh bao nhiêu lá tùy thích rồi Rút Bài kết thúc lượt. Dính Mèo Nổ mà không có Gỡ Bom sẽ bị loại!',
    ruleNopeSummary: 'NOPE chặn mọi lá hành động & combo (chồng lẻ = HỦY, chẵn = YUP!). Không chặn được Gỡ Bom hoặc Bom.',
    ruleComboSummary: 'Combo x2 (2 lá giống / Mèo Hoang): trộm 1 lá mù. x3: đòi đúng tên lá. x5 (5 lá khác nhau): nhặt từ chồng bỏ.',
    ruleImplodingSummary: 'Mèo Tự Hủy lần 1 úp -> lật ngửa nhét lại; lần 2 ngửa -> KO tức thì không thể Gỡ Bom!',
    ruleChaosSummary: 'Mèo Trần Truồng ôm bí mật 1 Mèo Nổ! Bom Nguyên Tử đẩy toàn bộ Mèo Nổ lên đỉnh; Mù Bài úp kín tay đối thủ.',
    leaveTitle: 'Rời khỏi bàn Mèo Nổ?',
    leaveDesc: 'Ván đấu hiện tại sẽ kết thúc nếu bạn quay về sảnh ngay lúc này.',
    stayBtn: 'Ở Lại Chơi Tiếp',
    leaveBtn: 'Rời Bàn',
    victoryTitle: 'SỐNG SÓT CUỐI CÙNG!',
    defeatTitle: 'BẠN ĐÃ NỔ TUNG!',
    winnerSubtitle: 'Chiến binh mèo vô địch bàn đấu',
    statDefuse: 'Gỡ Bom',
    statNope: 'NOPE',
    statCombo: 'Combo',
    playAgainBtn: 'Chơi Ván Mới',
    backToHubBtn: 'Về Sảnh',
    cancelBtn: 'Hủy',
    muteLabel: 'Tắt tiếng',
    unmuteLabel: 'Bật tiếng',
    rulesAria: 'Xem luật chơi',
    emotesAria: 'Biểu cảm nhanh',
    leaveAria: 'Rời bàn',
    onlineBadge: 'ONLINE',
    soloBadge: 'SOLO AI',
    directionCw: 'Thuận chiều',
    directionCcw: 'Ngược chiều',
    actionLogEmpty: 'Trận đấu đã sẵn sàng!',
    comboPairName: 'Combo Đôi x2',
    comboTripleName: 'Combo Ba x3',
    comboFiveName: 'Combo Ngũ Sắc x5',
  },
  en: {
    title: 'Exploding Kittens HD',
    modeClassic: 'Classic 56',
    modeImploding: 'Imploding',
    modeChaos: 'Chaos Pro',
    turnLabel: 'Turn',
    yourTurn: 'Your Turn!',
    waitingTurn: 'Waiting',
    turnsRemainingLabel: 'Turns left',
    bombRiskLabel: 'Bomb Risk',
    hazardsLeftLabel: 'Bombs',
    drawPileLabel: 'Draw Pile',
    discardPileLabel: 'Discard',
    drawBtn: 'DRAW CARD',
    drawAttackedBtn: 'DRAW',
    implodingTopWarning: 'DANGER: FACE-UP IMPLODING KITTEN ON TOP!',
    nopeBannerTitle: 'NOPE! INTERRUPT WINDOW',
    nopeCancelledState: 'CANCELLED!',
    nopeActiveState: 'ACTIVE!',
    nopeSlapBtn: 'NOPE! STOP IT!',
    yupSlapBtn: 'YUP! COUNTER!',
    passNopeBtn: 'Pass',
    passedNopeBadge: 'Passed',
    comboModeBtn: 'Build Combo',
    comboModeOnBtn: 'Selecting',
    comboPairCta: 'PLAY COMBO x2 (Steal)',
    comboTripleCta: 'PLAY COMBO x3 (Name Card)',
    comboFiveCta: 'PLAY COMBO x5 (Discard Pick)',
    comboHintInvalid: 'Select 2 matching / 3 matching / 5 distinct',
    comboClearBtn: 'Clear',
    sortCategory: 'By Type',
    sortCode: 'By Name',
    cardsSuffix: 'cards',
    aliveBadge: 'ALIVE',
    explodedBadge: 'EXPLODED',
    blindBadge: 'BLIND',
    blindHandNotice: 'Curse of Cat Butt active - tap any blind card or Draw to lift!',
    defuseModalTitle: 'BOMB DEFUSED!',
    defuseModalDesc: 'Secretly choose where to reinsert the Exploding Kitten:',
    implodingModalTitle: 'IMPLODING KITTEN REVEALED!',
    implodingModalDesc: 'Place it face-up back into the deck. Next draw is an unavoidable KO!',
    buryModalTitle: 'SECRET BURY',
    buryModalDesc: 'Only you can see this card. Pick where to bury it in the draw pile:',
    depthTopLabel: 'Top #1',
    depthSecondLabel: 'Slot #2',
    depthThirdLabel: 'Slot #3',
    depthFourthLabel: 'Slot #4',
    depthBottomLabel: 'Bottom',
    depthRandomLabel: 'Random',
    depthSliderLabel: 'Insert depth (0 = Top)',
    confirmPlaceBtn: 'Confirm Position',
    seeFutureTitle: 'SEE THE FUTURE',
    seeFutureDesc: 'Top 3 cards of the draw pile (top to bottom):',
    alterFutureTitle: 'ALTER THE FUTURE (x3)',
    alterFutureDesc: 'Use arrows to reorder the top 3 cards, then confirm:',
    futureTopOrderHint: '#1 will be drawn next',
    futureSlotPrefix: 'Slot #',
    confirmOrderBtn: 'Confirm Order',
    closePeekBtn: 'Got It',
    favorGiveTitle: 'FAVOR DEMANDED!',
    favorGiveDesc: 'Choose 1 card from your hand to hand over:',
    pickTargetTitle: 'Choose Opponent',
    pickTargetDesc: 'Tap an alive opponent to target:',
    tripleCodeTitle: 'Combo x3 - Name a Card',
    tripleCodeDesc: 'If the target holds this card, they must surrender it to you!',
    fiveDiscardTitle: 'Combo x5 - Pick from Discard',
    fiveDiscardDesc: 'Pick any non-hazard card from the discard pile:',
    discardInspectorTitle: 'Discard Pile History',
    discardEmptyText: 'No cards discarded yet.',
    rulesTitle: 'Exploding Kittens Rules',
    rulesCloseBtn: 'Close',
    ruleCoreSummary: 'Play as many cards as you like, then Draw to end your turn. Draw a bomb without Defuse and you explode!',
    ruleNopeSummary: 'NOPE cancels any action or combo (odd = CANCELLED, even = YUP!). Cannot cancel Defuse or Hazards.',
    ruleComboSummary: 'x2 Pair (matching or Feral): blind steal. x3 Triple: name a card. x5 Distinct: pick any discard.',
    ruleImplodingSummary: 'Imploding Kitten 1st draw flips face-up into deck; 2nd face-up draw is an unavoidable KO!',
    ruleChaosSummary: 'Streaking Kitten safely holds 1 bomb! Catomic Bomb puts all bombs on top; Blind Curse flips hand face-down.',
    leaveTitle: 'Leave Exploding Kittens?',
    leaveDesc: 'Your current match session will end if you return to the hub now.',
    stayBtn: 'Keep Playing',
    leaveBtn: 'Leave Table',
    victoryTitle: 'LAST SURVIVOR!',
    defeatTitle: 'YOU EXPLODED!',
    winnerSubtitle: 'Match Survivor Champion',
    statDefuse: 'Defuse',
    statNope: 'NOPE',
    statCombo: 'Combo',
    playAgainBtn: 'Play Again',
    backToHubBtn: 'Back to Hub',
    cancelBtn: 'Cancel',
    muteLabel: 'Mute',
    unmuteLabel: 'Unmute',
    rulesAria: 'View rules',
    emotesAria: 'Quick emotes',
    leaveAria: 'Leave table',
    onlineBadge: 'ONLINE',
    soloBadge: 'SOLO AI',
    directionCw: 'Clockwise',
    directionCcw: 'Counter-CW',
    actionLogEmpty: 'Match ready!',
    comboPairName: 'Pair Combo x2',
    comboTripleName: 'Triple Combo x3',
    comboFiveName: 'Five-Card Combo x5',
  },
  ja: {
    title: '爆発ねこ大決戦 HD',
    modeClassic: 'クラシック 56',
    modeImploding: '自爆ねこ',
    modeChaos: 'カオスプロ',
    turnLabel: 'ターン',
    yourTurn: 'あなたの番!',
    waitingTurn: '待機中',
    turnsRemainingLabel: '残り手番',
    bombRiskLabel: '爆発率',
    hazardsLeftLabel: '爆弾残',
    drawPileLabel: '山札',
    discardPileLabel: '捨て札',
    drawBtn: '山札を引く',
    drawAttackedBtn: '引く',
    implodingTopWarning: '警告: 表向きの自爆ねこが一番上にあります!',
    nopeBannerTitle: 'NOPE! 割り込み受付中',
    nopeCancelledState: '無効化中!',
    nopeActiveState: '発動中!',
    nopeSlapBtn: 'NOPE! 阻止!',
    yupSlapBtn: 'YUP! 反撃!',
    passNopeBtn: 'パス',
    passedNopeBadge: 'パス済',
    comboModeBtn: 'コンボ選択',
    comboModeOnBtn: '選択中',
    comboPairCta: 'コンボ x2 発動 (1枚強奪)',
    comboTripleCta: 'コンボ x3 発動 (指定強奪)',
    comboFiveCta: 'コンボ x5 発動 (捨て札回収)',
    comboHintInvalid: '同じ2枚 / 同じ3枚 / 異なる5枚を選択',
    comboClearBtn: '解除',
    sortCategory: '種類順',
    sortCode: '名前順',
    cardsSuffix: '枚',
    aliveBadge: '生存',
    explodedBadge: '爆発KO',
    blindBadge: '目隠し',
    blindHandNotice: '目隠しの呪い発動中 - 適当な1枚を出すか山札を引くと解除!',
    defuseModalTitle: '爆弾解除に成功!',
    defuseModalDesc: 'こねこばくだんを戻す位置を密かに選択してください:',
    implodingModalTitle: '自爆ねこが表向きに!',
    implodingModalDesc: '表向きで山札へ戻します。次に引いた人は解除不可で即脱落!',
    buryModalTitle: '埋葬 - 密かに戻す',
    buryModalDesc: 'あなただけが見たこのカードを山札の好きな位置へ戻します:',
    depthTopLabel: '一番上 #1',
    depthSecondLabel: '2枚目 #2',
    depthThirdLabel: '3枚目 #3',
    depthFourthLabel: '4枚目 #4',
    depthBottomLabel: '一番下',
    depthRandomLabel: 'ランダム',
    depthSliderLabel: '挿入位置 (0 = 一番上)',
    confirmPlaceBtn: 'この位置に決定',
    seeFutureTitle: '未来予知 (上3枚)',
    seeFutureDesc: '山札の上から3枚 (上から順):',
    alterFutureTitle: '未来改変 (上3枚)',
    alterFutureDesc: '矢印で上3枚の順番を入れ替えて確定してください:',
    futureTopOrderHint: '#1 が次に引かれるカード',
    futureSlotPrefix: '位置 #',
    confirmOrderBtn: '順番を確定',
    closePeekBtn: '閉じる',
    favorGiveTitle: 'お願いカード!',
    favorGiveDesc: '相手へ渡すカードを1枚選んでください:',
    pickTargetTitle: 'ターゲット選択',
    pickTargetDesc: '生存中の相手から1人選んでください:',
    tripleCodeTitle: 'コンボ x3 - カード名を指定',
    tripleCodeDesc: '相手がそのカードを持っていれば奪えます!',
    fiveDiscardTitle: 'コンボ x5 - 捨て札から回収',
    fiveDiscardDesc: '爆弾以外の好きなカードを1枚選んでください:',
    discardInspectorTitle: '捨て札一覧',
    discardEmptyText: 'まだ捨て札はありません。',
    rulesTitle: '爆発ねこ大決戦 ルール',
    rulesCloseBtn: '閉じる',
    ruleCoreSummary: '好きなだけ行動し山札を引いて終了。解除なしで爆弾を引くと脱落!',
    ruleNopeSummary: 'NOPEで行動やコンボを阻止(奇数=無効 / 偶数=YUP発動)。解除と爆弾は不可。',
    ruleComboSummary: 'x2ペア: 1枚ランダム強奪 / x3トリプル: 指定カード強奪 / x5異種: 捨て札から回収。',
    ruleImplodingSummary: '自爆ねこ1回目は表向きで戻し、2回目表向きは解除不可で即KO!',
    ruleChaosSummary: 'ストリーキング猫は爆弾1枚保持可能! ねこ核爆弾は全爆弾を最上位へ配置。',
    leaveTitle: '爆発ねこ卓から退出しますか?',
    leaveDesc: '進行中の対戦を終了してハブ画面へ戻ります。',
    stayBtn: '対戦を続ける',
    leaveBtn: '退出する',
    victoryTitle: '最後の生存者!',
    defeatTitle: '爆発して脱落!',
    winnerSubtitle: 'サバイバル勝者',
    statDefuse: '解除',
    statNope: 'NOPE',
    statCombo: 'コンボ',
    playAgainBtn: 'もう一度対戦',
    backToHubBtn: 'ハブへ戻る',
    cancelBtn: 'キャンセル',
    muteLabel: 'ミュート',
    unmuteLabel: '音声オン',
    rulesAria: 'ルール表示',
    emotesAria: 'スタンプ',
    leaveAria: '退出',
    onlineBadge: 'ONLINE',
    soloBadge: 'SOLO AI',
    directionCw: '時計回り',
    directionCcw: '反時計回り',
    actionLogEmpty: '対戦開始!',
    comboPairName: 'ペアコンボ x2',
    comboTripleName: 'トリプルコンボ x3',
    comboFiveName: '5種コンボ x5',
  },
};

export function getKittensStrings(locale: LocaleCode | string): KittensUiStrings {
  if (locale === 'en') return KITTENS_STRINGS.en;
  if (locale === 'ja') return KITTENS_STRINGS.ja;
  return KITTENS_STRINGS.vi;
}

export function getKittensModeLabel(mode: KittensMode, s: KittensUiStrings): string {
  if (mode === 'imploding') return s.modeImploding;
  if (mode === 'chaos') return s.modeChaos;
  return s.modeClassic;
}

export function getKittensCardName(code: KittensCardCode, locale: LocaleCode | string): string {
  const meta = KITTENS_CARD_CATALOG[code];
  if (!meta) return code;
  if (locale === 'en') return meta.nameEn;
  if (locale === 'ja') return meta.nameJa;
  return meta.nameVi;
}

export function getKittensCardDesc(code: KittensCardCode, locale: LocaleCode | string): string {
  const meta = KITTENS_CARD_CATALOG[code];
  if (!meta) return '';
  if (locale === 'en') return meta.descEn;
  if (locale === 'ja') return meta.descJa;
  return meta.descVi;
}

export function getKittensComboLabel(kind: KittensComboKind | undefined, s: KittensUiStrings): string {
  if (kind === 'pair') return s.comboPairName;
  if (kind === 'triple') return s.comboTripleName;
  if (kind === 'five') return s.comboFiveName;
  return 'Combo';
}

export function getKittensEmoteLabel(id: KittensEmoteId, locale: LocaleCode | string): string {
  const em = KITTENS_EMOTES[id];
  if (!em) return id;
  if (locale === 'en') return em.labelEn;
  if (locale === 'ja') return em.labelJa;
  return em.labelVi;
}
