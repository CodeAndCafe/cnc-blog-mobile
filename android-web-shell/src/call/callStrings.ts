import type { CallJoinSessionPayload, CallLocaleCode } from './callBridgeTypes';

export interface CallStrings {
  connecting: string;
  ringing: string;
  reconnecting: string;
  you: string;
  waitingAnswer: string;
  participantsCount: (n: number) => string;
  micPermissionDenied: string;
  cameraPermissionFallback: string;
  connectError: string;
  close: string;
  minimize: string;
  expand: string;
  floatOutside: string;
  flipCamera: string;
  muteMic: string;
  unmuteMic: string;
  turnOffCam: string;
  turnOnCam: string;
  speakerOn: string;
  earpieceOn: string;
  leaveCall: string;
  endForAll: string;
  screenShareSuffix: string;
  fitModeLabel: string;
  fillModeLabel: string;
  switchToFill: string;
  switchToFit: string;
}

export const CALL_STRINGS: Record<CallLocaleCode, CallStrings> = {
  vi: {
    connecting: 'Đang kết nối...',
    ringing: 'Đang đổ chuông...',
    reconnecting: 'Đang kết nối lại...',
    you: 'Bạn',
    waitingAnswer: 'Đang chờ trả lời...',
    participantsCount: (n) => `${n} người`,
    micPermissionDenied: 'Cần cấp quyền micro để tham gia cuộc gọi.',
    cameraPermissionFallback: 'Chưa có quyền camera, đang tiếp tục bằng cuộc gọi thoại.',
    connectError: 'Không thể kết nối tới phòng gọi.',
    close: 'Đóng',
    minimize: 'Thu nhỏ cuộc gọi',
    expand: 'Mở rộng cuộc gọi',
    floatOutside: 'Thu nhỏ ra ngoài ứng dụng',
    flipCamera: 'Đổi camera',
    muteMic: 'Tắt micro',
    unmuteMic: 'Bật micro',
    turnOffCam: 'Tắt camera',
    turnOnCam: 'Bật camera',
    speakerOn: 'Loa ngoài',
    earpieceOn: 'Loa trong',
    leaveCall: 'Rời cuộc gọi',
    endForAll: 'Kết thúc cho tất cả',
    screenShareSuffix: 'đang chia sẻ màn hình',
    fitModeLabel: 'Vừa khung',
    fillModeLabel: 'Lấp đầy',
    switchToFill: 'Chuyển sang chế độ lấp đầy khung hình',
    switchToFit: 'Chuyển sang chế độ vừa khung hình',
  },
  en: {
    connecting: 'Connecting...',
    ringing: 'Ringing...',
    reconnecting: 'Reconnecting...',
    you: 'You',
    waitingAnswer: 'Waiting for answer...',
    participantsCount: (n) => `${n} in call`,
    micPermissionDenied: 'Microphone permission is required to join the call.',
    cameraPermissionFallback: 'Camera permission not granted; continuing with audio only.',
    connectError: 'Unable to connect to the call room.',
    close: 'Close',
    minimize: 'Minimize call',
    expand: 'Expand call',
    floatOutside: 'Float outside the app',
    flipCamera: 'Flip camera',
    muteMic: 'Mute microphone',
    unmuteMic: 'Unmute microphone',
    turnOffCam: 'Turn off camera',
    turnOnCam: 'Turn on camera',
    speakerOn: 'Speaker',
    earpieceOn: 'Earpiece',
    leaveCall: 'Leave call',
    endForAll: 'End for all',
    screenShareSuffix: 'sharing screen',
    fitModeLabel: 'Fit',
    fillModeLabel: 'Fill',
    switchToFill: 'Switch video to Fill',
    switchToFit: 'Switch video to Fit',
  },
  ja: {
    connecting: '接続中...',
    ringing: '呼び出し中...',
    reconnecting: '再接続中...',
    you: 'あなた',
    waitingAnswer: '応答を待っています...',
    participantsCount: (n) => `${n}人参加中`,
    micPermissionDenied: '通話に参加するにはマイクの権限が必要です。',
    cameraPermissionFallback: 'カメラ権限がないため、音声通話で続行します。',
    connectError: '通話ルームに接続できませんでした。',
    close: '閉じる',
    minimize: '通話を最小化',
    expand: '通話を拡大',
    floatOutside: 'アプリの外に小さく表示',
    flipCamera: 'カメラ切替',
    muteMic: 'ミュート',
    unmuteMic: 'ミュート解除',
    turnOffCam: 'カメラオフ',
    turnOnCam: 'カメラオン',
    speakerOn: 'スピーカー',
    earpieceOn: '受話口',
    leaveCall: '通話を退出',
    endForAll: '全員の通話を終了',
    screenShareSuffix: '画面共有中',
    fitModeLabel: '全体表示',
    fillModeLabel: '画面いっぱい',
    switchToFill: '映像を画面いっぱいに切替',
    switchToFit: '映像を全体表示に切替',
  },
};

export function getInitials(name: string, fallback = 'CN'): string {
  const cleaned = name.trim();
  if (!cleaned) return fallback;
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase() || fallback;
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function parseParticipantMetadata(
  raw: string | undefined,
): { fullName?: string; username?: string; avatarUrl?: string } {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      ...(typeof parsed.fullName === 'string' && parsed.fullName.trim()
        ? { fullName: parsed.fullName.trim() }
        : {}),
      ...(typeof parsed.username === 'string' && parsed.username.trim()
        ? { username: parsed.username.trim() }
        : {}),
      ...(typeof parsed.avatarUrl === 'string' && parsed.avatarUrl.trim()
        ? { avatarUrl: parsed.avatarUrl.trim() }
        : {}),
    };
  } catch {
    return {};
  }
}

export function resolveCallTitle(session: CallJoinSessionPayload): string {
  const { call } = session;
  return (
    call.conversationTitle.trim() ||
    call.initiator.fullName.trim() ||
    call.initiator.username.trim() ||
    'Code & Cafe'
  );
}

export function resolveCallStatusText(
  phase: 'connecting' | 'connected' | 'reconnecting' | 'error',
  remoteCount: number,
  callStatus: string,
  isGroup: boolean,
  elapsedSec: number,
  totalCount: number,
  strings: CallStrings,
): string {
  if (phase === 'connecting') return strings.connecting;
  if (phase === 'reconnecting') return strings.reconnecting;
  if (phase === 'error') return strings.connectError;
  if (remoteCount === 0 && callStatus === 'ringing') return strings.ringing;
  if (isGroup) {
    return `${formatDuration(elapsedSec)} · ${strings.participantsCount(totalCount)}`;
  }
  return formatDuration(elapsedSec);
}

export function resolveCallGridClass(tileCount: number): string {
  if (tileCount <= 1) return 'lk-grid lk-grid--1';
  if (tileCount === 2) return 'lk-grid lk-grid--2';
  if (tileCount <= 4) return 'lk-grid lk-grid--4';
  if (tileCount <= 6) return 'lk-grid lk-grid--6';
  return 'lk-grid lk-grid--9';
}
