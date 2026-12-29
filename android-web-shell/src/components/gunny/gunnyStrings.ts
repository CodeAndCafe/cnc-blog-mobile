import type { LocaleCode } from '../../shell/shellTypes';

export interface GunnyUiStrings {
  title: string;
  windLabel: string;
  turnLabel: string;
  yourTurn: string;
  enemyTurn: string;
  fireHold: string;
  charging: string;
  skipBtn: string;
  powReady: string;
  powActive: string;
  energyLabel: string;
  angleLabel: string;
  victoryTitle: string;
  defeatTitle: string;
  damageStat: string;
  pitKoStat: string;
  scoreStat: string;
  playAgain: string;
  exitArena: string;
  leaveTitle: string;
  leaveDesc: string;
  stayBtn: string;
  leaveBtn: string;
  recenterBtn: string;
  muteBtn: string;
  unmuteBtn: string;
  frozenNotice: string;
  sealedNotice: string;
  weakPointWarn: string;
  pitKoPopup: string;
  critPopup: string;
  thawedPopup: string;
  frozenPopup: string;
}

const GUNNY_STRINGS: Record<LocaleCode, GunnyUiStrings> = {
  vi: {
    title: 'Gunny II: Huyền Thoại Gà',
    windLabel: 'GIÓ',
    turnLabel: 'Lượt',
    yourTurn: 'Lượt của bạn',
    enemyTurn: 'Lượt đối thủ',
    fireHold: 'GIỮ BẮN',
    charging: 'ĐANG NẠP',
    skipBtn: 'Bỏ lượt',
    powReady: 'POW Sẵn Sàng!',
    powActive: 'POW KÍCH HOẠT',
    energyLabel: 'Thể lực',
    angleLabel: 'Góc',
    victoryTitle: 'CHIẾN THẮNG RỰC RỠ!',
    defeatTitle: 'THẤT BẠI ĐÁNG TIẾC!',
    damageStat: 'Tổng sát thương',
    pitKoStat: 'Đào hố KO',
    scoreStat: 'Điểm trận',
    playAgain: 'Bắn Lại',
    exitArena: 'Về Sảnh',
    leaveTitle: 'Rời khỏi chiến trường?',
    leaveDesc: 'Tiến độ trận đấu hiện tại sẽ kết thúc nếu bạn thoát ngay bây giờ.',
    stayBtn: 'Ở Lại Bắn Tiếp',
    leaveBtn: 'Thoát Trận',
    recenterBtn: 'Tâm Camera',
    muteBtn: 'Tắt tiếng',
    unmuteBtn: 'Bật tiếng',
    frozenNotice: 'Đang bị Đóng Băng! Lượt tự bỏ qua.',
    sealedNotice: 'Bị Phong Ấn đạo cụ lượt này!',
    weakPointWarn: 'Bắn trúng điểm yếu hoặc đóng Băng để ngắt chiêu!',
    pitKoPopup: 'ĐÀO HỐ KO!',
    critPopup: 'BẠO KÍCH!',
    thawedPopup: 'PHÁ BĂNG!',
    frozenPopup: 'ĐÓNG BĂNG!',
  },
  en: {
    title: 'Gunny II: Chicken Legend',
    windLabel: 'WIND',
    turnLabel: 'Turn',
    yourTurn: 'Your Turn',
    enemyTurn: 'Enemy Turn',
    fireHold: 'HOLD FIRE',
    charging: 'CHARGING',
    skipBtn: 'Skip',
    powReady: 'POW Ready!',
    powActive: 'POW ACTIVE',
    energyLabel: 'Energy',
    angleLabel: 'Angle',
    victoryTitle: 'GLORIOUS VICTORY!',
    defeatTitle: 'DEFEATED!',
    damageStat: 'Total Damage',
    pitKoStat: 'Pit KOs',
    scoreStat: 'Match Score',
    playAgain: 'Rematch',
    exitArena: 'Exit Hub',
    leaveTitle: 'Leave battle arena?',
    leaveDesc: 'Your current match progress will end if you exit now.',
    stayBtn: 'Keep Fighting',
    leaveBtn: 'Leave Match',
    recenterBtn: 'Center Camera',
    muteBtn: 'Mute Audio',
    unmuteBtn: 'Unmute Audio',
    frozenNotice: 'Frozen solid! Turn automatically skipped.',
    sealedNotice: 'Battle items sealed this turn!',
    weakPointWarn: 'Hit the glowing weak-point or Freeze to interrupt!',
    pitKoPopup: 'PIT KO!',
    critPopup: 'CRIT!',
    thawedPopup: 'THAWED!',
    frozenPopup: 'FROZEN!',
  },
  ja: {
    title: 'Gunny II: 伝説のチキン砲',
    windLabel: '風速',
    turnLabel: 'ターン',
    yourTurn: 'あなたのターン',
    enemyTurn: '相手のターン',
    fireHold: '長押し発射',
    charging: 'チャージ中',
    skipBtn: 'パス',
    powReady: 'POW準備完了!',
    powActive: 'POW発動中',
    energyLabel: '体力',
    angleLabel: '角度',
    victoryTitle: '華麗なる勝利!',
    defeatTitle: '敗北...',
    damageStat: '総ダメージ',
    pitKoStat: '落下KO',
    scoreStat: 'スコア',
    playAgain: '再戦する',
    exitArena: 'ロビーへ戻る',
    leaveTitle: '戦場から離脱しますか?',
    leaveDesc: '今退出すると現在の対戦は終了します。',
    stayBtn: '戦闘を続ける',
    leaveBtn: '退出する',
    recenterBtn: 'カメラ中央',
    muteBtn: '消音',
    unmuteBtn: '音声オン',
    frozenNotice: '凍結中! ターンがスキップされます。',
    sealedNotice: 'このターンはアイテム封印中!',
    weakPointWarn: '弱点を撃つか氷結させてチャージを阻止せよ!',
    pitKoPopup: '落下KO!',
    critPopup: '会心!',
    thawedPopup: '解凍!',
    frozenPopup: '凍結!',
  },
};

export function getGunnyStrings(locale: LocaleCode): GunnyUiStrings {
  return GUNNY_STRINGS[locale] ?? GUNNY_STRINGS.vi;
}
