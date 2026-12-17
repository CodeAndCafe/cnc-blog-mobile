import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  DisconnectReason,
  LocalVideoTrack,
  Participant,
  RemoteParticipant,
  Room,
  RoomEvent,
  Track,
  VideoPresets,
  type AudioTrack,
  type RoomConnectOptions,
  type VideoCaptureOptions,
  type VideoTrack,
} from 'livekit-client';

import type {
  AndroidCallBridgeLike,
  CallActionRequestedPayload,
  CallJoinSessionPayload,
  CallLocaleCode,
  CallSessionStatePayload,
  ChatCallDto,
} from './callBridgeTypes';
import { requestNativeCallPermissions } from './callBridgeTypes';
import { startOutgoingRingback, stopCallTone } from './callRingtone';
import './LiveKitCallOverlay.css';

export interface LiveKitCallOverlayProps {
  session: CallJoinSessionPayload | null;
  minimized: boolean;
  onMinimizedChange: (minimized: boolean) => void;
  onSessionState: (state: CallSessionStatePayload) => void;
  onActionRequested: (action: CallActionRequestedPayload) => void;
  onCloseOverlay: () => void;
  getAndroidBridge?: () => AndroidCallBridgeLike | undefined;
  containerMode?: 'viewport' | 'contained';
  safeAreaTop?: number;
  safeAreaBottom?: number;
}

type OverlayPhase = 'connecting' | 'connected' | 'reconnecting' | 'error';
type VideoFitMode = 'auto' | 'contain' | 'cover';
type ResolvedVideoFit = 'contain' | 'cover';

interface VideoDimensionsSnapshot {
  width: number;
  height: number;
  resolvedFit: ResolvedVideoFit;
}

const MAX_VIDEO_BITRATE_BPS = 1_800_000;
const TARGET_VIDEO_FPS = 30;
const ORIENTATION_LANDSCAPE_RATIO = 1.08;
const ORIENTATION_PORTRAIT_RATIO = 0.92;
const MAX_COMFORTABLE_CROP_FACTOR = 1.45;

const LIVEKIT_CONNECT_OPTIONS: RoomConnectOptions = {
  autoSubscribe: true,
  maxRetries: 4,
  peerConnectionTimeout: 20_000,
  websocketTimeout: 15_000,
};

function getOptimalCameraCaptureOptions(
  facingMode: 'user' | 'environment',
): VideoCaptureOptions {
  return {
    facingMode,
    resolution: {
      width: VideoPresets.h720.width,
      height: VideoPresets.h720.height,
      frameRate: TARGET_VIDEO_FPS,
    },
  };
}

function getCameraCaptureFallbackChain(
  facingMode: 'user' | 'environment',
): VideoCaptureOptions[] {
  return [
    getOptimalCameraCaptureOptions(facingMode),
    {
      facingMode,
      resolution: {
        width: VideoPresets.h540.width,
        height: VideoPresets.h540.height,
        frameRate: TARGET_VIDEO_FPS,
      },
    },
    { facingMode },
  ];
}

function isMediaPermissionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }
  const name = typeof (err as { name?: unknown }).name === 'string' ? (err as { name: string }).name : '';
  return name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError';
}

async function enableCameraWithFallback(
  room: Room,
  facingMode: 'user' | 'environment',
): Promise<{ ok: boolean; permissionDenied: boolean }> {
  const attempts = getCameraCaptureFallbackChain(facingMode);
  for (const options of attempts) {
    try {
      await room.localParticipant.setCameraEnabled(true, options);
      if (room.localParticipant.isCameraEnabled) {
        return { ok: true, permissionDenied: false };
      }
    } catch (err: unknown) {
      if (isMediaPermissionError(err)) {
        return { ok: false, permissionDenied: true };
      }
    }
  }
  return { ok: false, permissionDenied: false };
}

function isOutgoingCallInitiator(session: CallJoinSessionPayload | null): boolean {
  return Boolean(session?.currentUserId && session.call.initiator.id === session.currentUserId);
}

function shouldUseContainForAspect(
  videoWidth: number,
  videoHeight: number,
  containerWidth: number,
  containerHeight: number,
): boolean {
  if (videoWidth <= 0 || videoHeight <= 0 || containerWidth <= 0 || containerHeight <= 0) {
    return true;
  }
  const videoRatio = videoWidth / videoHeight;
  const containerRatio = containerWidth / containerHeight;
  const videoIsLandscape = videoRatio > ORIENTATION_LANDSCAPE_RATIO;
  const videoIsPortrait = videoRatio < ORIENTATION_PORTRAIT_RATIO;
  const containerIsLandscape = containerRatio > ORIENTATION_LANDSCAPE_RATIO;
  const containerIsPortrait = containerRatio < ORIENTATION_PORTRAIT_RATIO;

  if ((videoIsLandscape && containerIsPortrait) || (videoIsPortrait && containerIsLandscape)) {
    return true;
  }
  const cropFactor = Math.max(videoRatio / containerRatio, containerRatio / videoRatio);
  return cropFactor > MAX_COMFORTABLE_CROP_FACTOR;
}

interface ParticipantViewModel {
  sid: string;
  identity: string;
  name: string;
  avatarUrl: string;
  initials: string;
  isLocal: boolean;
  isSpeaking: boolean;
  isMicMuted: boolean;
  cameraTrack: VideoTrack | null;
  screenTrack: VideoTrack | null;
  audioTrack: AudioTrack | null;
}

interface CallStrings {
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

const CALL_STRINGS: Record<CallLocaleCode, CallStrings> = {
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

function getInitials(name: string, fallback = 'CN'): string {
  const cleaned = name.trim();
  if (!cleaned) return fallback;
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase() || fallback;
}

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

function parseParticipantMetadata(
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

function extractParticipantModel(
  participant: Participant,
  isLocal: boolean,
  activeSpeakerIds: Set<string>,
  callDto: ChatCallDto,
  youLabel: string,
): ParticipantViewModel {
  const meta = parseParticipantMetadata(participant.metadata);
  const dtoMatch = callDto.participants.find((p) => p.userId === participant.identity);
  const baseName =
    meta.fullName ||
    participant.name?.trim() ||
    dtoMatch?.fullName?.trim() ||
    meta.username ||
    dtoMatch?.username?.trim() ||
    participant.identity ||
    youLabel;
  const displayName = isLocal ? `${baseName} (${youLabel})` : baseName;
  const avatarUrl = dtoMatch?.avatarUrl || meta.avatarUrl || '';

  const camPub = participant.getTrackPublication(Track.Source.Camera);
  const cameraTrack =
    camPub && !camPub.isMuted && camPub.track && camPub.track.kind === Track.Kind.Video
      ? (camPub.track as VideoTrack)
      : null;

  const screenPub = participant.getTrackPublication(Track.Source.ScreenShare);
  const screenTrack =
    screenPub && !screenPub.isMuted && screenPub.track && screenPub.track.kind === Track.Kind.Video
      ? (screenPub.track as VideoTrack)
      : null;

  const micPub = participant.getTrackPublication(Track.Source.Microphone);
  const audioTrack =
    !isLocal && micPub && !micPub.isMuted && micPub.track && micPub.track.kind === Track.Kind.Audio
      ? (micPub.track as AudioTrack)
      : null;
  const isMicMuted = !micPub || micPub.isMuted || !participant.isMicrophoneEnabled;

  return {
    sid: participant.sid || participant.identity || (isLocal ? 'local' : 'remote'),
    identity: participant.identity,
    name: displayName,
    avatarUrl,
    initials: getInitials(baseName),
    isLocal,
    isSpeaking: activeSpeakerIds.has(participant.identity) || participant.isSpeaking,
    isMicMuted,
    cameraTrack,
    screenTrack,
    audioTrack,
  };
}

function VideoElement({
  track,
  muted,
  mirrored,
  contain,
  fitMode = 'auto',
  className,
  onDimensionsChange,
}: {
  track: VideoTrack;
  muted: boolean;
  mirrored?: boolean;
  contain?: boolean;
  fitMode?: VideoFitMode;
  className?: string;
  onDimensionsChange?: (dims: VideoDimensionsSnapshot) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoDims, setVideoDims] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [tileDims, setTileDims] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 390,
    height: typeof window !== 'undefined' ? window.innerHeight : 844,
  }));

  const syncVideoMetrics = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    const vw = el.videoWidth || 0;
    const vh = el.videoHeight || 0;
    if (vw > 0 && vh > 0) {
      setVideoDims((prev) =>
        prev.width === vw && prev.height === vh ? prev : { width: vw, height: vh },
      );
    }
    const cw = el.clientWidth || el.parentElement?.clientWidth || 0;
    const ch = el.clientHeight || el.parentElement?.clientHeight || 0;
    if (cw > 0 && ch > 0) {
      setTileDims((prev) =>
        prev.width === cw && prev.height === ch ? prev : { width: cw, height: ch },
      );
    }
  }, []);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    track.attach(el);
    syncVideoMetrics();

    let observer: ResizeObserver | null = null;
    const observeTarget = el.parentElement ?? el;
    if (typeof ResizeObserver === 'function') {
      try {
        observer = new ResizeObserver((entries) => {
          const rect = entries[0]?.contentRect;
          if (rect && rect.width > 0 && rect.height > 0) {
            const cw = Math.round(rect.width);
            const ch = Math.round(rect.height);
            setTileDims((prev) =>
              prev.width === cw && prev.height === ch ? prev : { width: cw, height: ch },
            );
          }
        });
        observer.observe(observeTarget);
      } catch {
        observer = null;
      }
    }

    return () => {
      observer?.disconnect();
      try {
        track.detach(el);
      } catch {
        // Ignore detach errors after track stop
      }
    };
  }, [track, syncVideoMetrics]);

  const resolvedFit: ResolvedVideoFit = useMemo(() => {
    if (contain || fitMode === 'contain') {
      return 'contain';
    }
    if (fitMode === 'cover') {
      return 'cover';
    }
    return shouldUseContainForAspect(
      videoDims.width,
      videoDims.height,
      tileDims.width,
      tileDims.height,
    )
      ? 'contain'
      : 'cover';
  }, [contain, fitMode, videoDims.width, videoDims.height, tileDims.width, tileDims.height]);

  useEffect(() => {
    onDimensionsChange?.({
      width: videoDims.width,
      height: videoDims.height,
      resolvedFit,
    });
  }, [onDimensionsChange, videoDims.width, videoDims.height, resolvedFit]);

  const cls = [
    className || 'lk-tile-video',
    mirrored ? 'lk-tile-video--mirrored' : '',
    resolvedFit === 'contain' ? 'lk-tile-video--contain' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <video
      ref={videoRef}
      className={cls}
      autoPlay
      playsInline
      muted={muted}
      onLoadedMetadata={syncVideoMetrics}
      onLoadedData={syncVideoMetrics}
      onResize={syncVideoMetrics}
    />
  );
}

function RemoteAudioElement({ track }: { track: AudioTrack }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    track.attach(el);
    void el.play().catch(() => {});
    return () => {
      try {
        track.detach(el);
      } catch {
        // Ignore detach errors
      }
    };
  }, [track]);

  return <audio ref={audioRef} autoPlay playsInline />;
}

function ParticipantTile({
  model,
  mirrored,
  compact,
  waitingSub,
  fitMode = 'auto',
  onVideoDimensionsChange,
}: {
  model: ParticipantViewModel;
  mirrored?: boolean;
  compact?: boolean;
  waitingSub?: string;
  fitMode?: VideoFitMode;
  onVideoDimensionsChange?: (dims: VideoDimensionsSnapshot) => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [model.avatarUrl]);

  const tileClassName = [
    'lk-tile',
    model.isSpeaking ? 'lk-tile--speaking' : '',
    model.cameraTrack ? 'lk-tile--video' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={tileClassName}>
      {model.cameraTrack ? (
        <VideoElement
          track={model.cameraTrack}
          muted={model.isLocal}
          mirrored={mirrored}
          fitMode={fitMode}
          onDimensionsChange={onVideoDimensionsChange}
        />
      ) : (
        <div className="lk-tile-placeholder">
          {model.avatarUrl && !imgFailed ? (
            <img
              className={compact ? 'lk-tile-avatar lk-tile-avatar--sm' : 'lk-tile-avatar'}
              src={model.avatarUrl}
              alt={model.name}
              onError={() => setImgFailed(true)}
            />
          ) : (
            <div
              className={
                compact
                  ? 'lk-tile-avatar-fallback lk-tile-avatar-fallback--sm'
                  : 'lk-tile-avatar-fallback'
              }
            >
              {model.initials}
            </div>
          )}
          {!compact && <div className="lk-tile-waiting-name">{model.name}</div>}
          {!compact && waitingSub && <div className="lk-tile-waiting-sub">{waitingSub}</div>}
        </div>
      )}

      <div className="lk-tile-footer">
        <span className="lk-tile-label">{model.name}</span>
        {model.isMicMuted && (
          <span className="lk-tile-muted-badge" aria-label="Muted">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="2" y1="2" x2="22" y2="22" />
              <path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2" />
              <path d="M5 10v2a7 7 0 0 0 12 5" />
              <path d="M15 9.34V5a3 3 0 0 0-5.68-1.33" />
              <path d="M9 9v3a3 3 0 0 0 5.12 2.12" />
              <line x1="12" y1="19" x2="12" y2="22" />
            </svg>
          </span>
        )}
      </div>
    </div>
  );
}

export function LiveKitCallOverlay({
  session,
  minimized,
  onMinimizedChange,
  onSessionState,
  onActionRequested,
  onCloseOverlay,
  getAndroidBridge,
  containerMode = 'viewport',
  safeAreaTop = 0,
  safeAreaBottom = 0,
}: LiveKitCallOverlayProps) {
  const [phase, setPhase] = useState<OverlayPhase>('connecting');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [noticeText, setNoticeText] = useState<string | null>(null);
  const [micEnabled, setMicEnabled] = useState<boolean>(true);
  const [camEnabled, setCamEnabled] = useState<boolean>(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [speakerOn, setSpeakerOn] = useState<boolean>(false);
  const speakerOnRef = useRef<boolean>(speakerOn);
  speakerOnRef.current = speakerOn;
  const [videoFitMode, setVideoFitMode] = useState<VideoFitMode>('auto');
  const [primaryResolvedFit, setPrimaryResolvedFit] = useState<ResolvedVideoFit>('contain');
  const [localPipLandscape, setLocalPipLandscape] = useState<boolean>(false);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [renderTick, setRenderTick] = useState<number>(0);
  const [activeSpeakerIds, setActiveSpeakerIds] = useState<Set<string>>(() => new Set());

  const roomRef = useRef<Room | null>(null);
  const phaseRef = useRef<OverlayPhase>(phase);
  const minimizedRef = useRef<boolean>(minimized);
  minimizedRef.current = minimized;
  const sessionRef = useRef<CallJoinSessionPayload | null>(session);
  sessionRef.current = session;
  const userTerminatedRef = useRef<boolean>(false);
  const lastSyncedMinimizedRef = useRef<{ callId: string; minimized: boolean } | null>(null);

  const updatePhase = useCallback((next: OverlayPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const onSessionStateRef = useRef(onSessionState);
  onSessionStateRef.current = onSessionState;
  const onActionRequestedRef = useRef(onActionRequested);
  onActionRequestedRef.current = onActionRequested;
  const onCloseOverlayRef = useRef(onCloseOverlay);
  onCloseOverlayRef.current = onCloseOverlay;
  const getAndroidBridgeRef = useRef(getAndroidBridge);
  getAndroidBridgeRef.current = getAndroidBridge;

  const locale: CallLocaleCode = session?.locale ?? 'vi';
  const strings = CALL_STRINGS[locale] ?? CALL_STRINGS.vi;
  const theme = session?.theme ?? 'dark';

  const sessionKey = session
    ? `${session.call.id}|${session.livekitUrl}|${session.token}`
    : '';

  const releaseNativeHardware = useCallback(() => {
    stopCallTone();
    const bridge = getAndroidBridgeRef.current?.();
    try {
      bridge?.setIncomingCallAlert?.(false);
    } catch {
      // Ignore native incoming alert cleanup errors
    }
    try {
      bridge?.setCallAudioMode?.(false, false);
    } catch {
      // Ignore native audio reset errors
    }
    try {
      bridge?.setKeepScreenOn?.(false);
    } catch {
      // Ignore wake lock reset errors
    }
  }, []);

  // Main LiveKit Room connection lifecycle (runs per unique sessionKey)
  useEffect(() => {
    const activeSession = sessionRef.current;
    if (!sessionKey || !activeSession) {
      updatePhase('connecting');
      setErrorText(null);
      setNoticeText(null);
      setElapsedSec(0);
      setActiveSpeakerIds(new Set());
      lastSyncedMinimizedRef.current = null;
      return;
    }

    let cancelled = false;
    userTerminatedRef.current = false;
    const callId = activeSession.call.id;
    const defaultSpeaker = Boolean(activeSession.initialVideo);
    const stringsForSession = CALL_STRINGS[activeSession.locale ?? 'vi'] ?? CALL_STRINGS.vi;

    updatePhase('connecting');
    setErrorText(null);
    setNoticeText(null);
    setMicEnabled(true);
    setCamEnabled(activeSession.initialVideo);
    setFacingMode('user');
    speakerOnRef.current = defaultSpeaker;
    setSpeakerOn(defaultSpeaker);
    setVideoFitMode('auto');
    setPrimaryResolvedFit('contain');
    setLocalPipLandscape(false);
    setElapsedSec(0);
    setActiveSpeakerIds(new Set());
    lastSyncedMinimizedRef.current = { callId, minimized: minimizedRef.current };

    onSessionStateRef.current({
      callId,
      phase: 'connecting',
      minimized: minimizedRef.current,
    });

    const bumpSnapshot = () => {
      if (!cancelled) {
        setRenderTick((t) => t + 1);
      }
    };

    const connectRoom = async () => {
      const bridge = getAndroidBridgeRef.current?.();
      let allowVideo = activeSession.initialVideo;

      // 1. Request native Android runtime permissions BEFORE room.connect()
      const nativePerms = await requestNativeCallPermissions(bridge, activeSession.initialVideo);
      if (cancelled) {
        return;
      }
      if (nativePerms !== null) {
        if (!nativePerms.microphone) {
          updatePhase('error');
          setErrorText(stringsForSession.micPermissionDenied);
          onSessionStateRef.current({
            callId,
            phase: 'error',
            minimized: false,
            errorCode: 'PERMISSION_DENIED',
            errorMessage: stringsForSession.micPermissionDenied,
          });
          return;
        }
        if (activeSession.initialVideo && !nativePerms.camera) {
          allowVideo = false;
          setCamEnabled(false);
          setNoticeText(stringsForSession.cameraPermissionFallback);
        }
      }

      // 2. Configure native Android call audio mode & wake lock
      try {
        bridge?.setCallAudioMode?.(true, defaultSpeaker);
      } catch {
        // Ignore if native audio bridge unavailable
      }
      try {
        bridge?.setKeepScreenOn?.(true);
      } catch {
        // Ignore if native wake-lock bridge unavailable
      }

      // 3. Instantiate and wire LiveKit Room with hardware H.264, mobile-safe bitrate & simulcast
      const room = new Room({
        adaptiveStream: {
          pixelDensity: 'screen',
        },
        dynacast: true,
        audioCaptureDefaults: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        videoCaptureDefaults: getOptimalCameraCaptureOptions('user'),
        publishDefaults: {
          videoCodec: 'h264',
          backupCodec: true,
          simulcast: true,
          videoEncoding: {
            maxBitrate: MAX_VIDEO_BITRATE_BPS,
            maxFramerate: TARGET_VIDEO_FPS,
          },
          videoSimulcastLayers: [
            VideoPresets.h180,
            VideoPresets.h360,
          ],
          dtx: true,
          red: true,
          degradationPreference: 'balanced',
        },
      });
      roomRef.current = room;
      let hasConnected = false;

      const handleSpeakerChange = (speakers: Participant[]) => {
        if (cancelled) return;
        setActiveSpeakerIds(new Set(speakers.map((s) => s.identity)));
      };

      const handleParticipantChange = () => {
        if (cancelled) return;
        if (room.remoteParticipants.size > 0) {
          stopCallTone();
        }
        bumpSnapshot();
      };

      const maybeStartOutgoingRingback = () => {
        if (
          room.remoteParticipants.size === 0 &&
          sessionRef.current?.call.status === 'ringing' &&
          isOutgoingCallInitiator(sessionRef.current)
        ) {
          startOutgoingRingback();
        } else {
          stopCallTone();
        }
      };

      room
        .on(RoomEvent.Connected, () => {
          if (cancelled) return;
          updatePhase('connected');
          onSessionStateRef.current({
            callId,
            phase: 'connected',
            minimized: minimizedRef.current,
          });
          maybeStartOutgoingRingback();
          bumpSnapshot();
        })
        .on(RoomEvent.Reconnecting, () => {
          if (cancelled) return;
          updatePhase('reconnecting');
          onSessionStateRef.current({
            callId,
            phase: 'reconnecting',
            minimized: minimizedRef.current,
          });
        })
        .on(RoomEvent.Reconnected, () => {
          if (cancelled) return;
          updatePhase('connected');
          onSessionStateRef.current({
            callId,
            phase: 'connected',
            minimized: minimizedRef.current,
          });
          bumpSnapshot();
        })
        .on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
          if (!hasConnected) return;
          stopCallTone();
          if (cancelled) return;
          releaseNativeHardware();
          const isDuplicateIdentity = reason === DisconnectReason.DUPLICATE_IDENTITY;
          const isServerEnded =
            reason === DisconnectReason.ROOM_DELETED ||
            reason === DisconnectReason.PARTICIPANT_REMOVED ||
            reason === DisconnectReason.ROOM_CLOSED;
          if (!userTerminatedRef.current && !isDuplicateIdentity && !isServerEnded) {
            onActionRequestedRef.current({
              action: 'leave',
              callId,
            });
          }
          onSessionStateRef.current({
            callId,
            phase: 'ended',
            minimized: false,
          });
          if (!userTerminatedRef.current) {
            onCloseOverlayRef.current();
          }
        })
        .on(RoomEvent.ParticipantConnected, handleParticipantChange)
        .on(RoomEvent.ParticipantDisconnected, handleParticipantChange)
        .on(RoomEvent.TrackSubscribed, bumpSnapshot)
        .on(RoomEvent.TrackUnsubscribed, bumpSnapshot)
        .on(RoomEvent.TrackMuted, bumpSnapshot)
        .on(RoomEvent.TrackUnmuted, bumpSnapshot)
        .on(RoomEvent.LocalTrackPublished, bumpSnapshot)
        .on(RoomEvent.LocalTrackUnpublished, bumpSnapshot)
        .on(RoomEvent.ActiveSpeakersChanged, handleSpeakerChange)
        .on(RoomEvent.ConnectionQualityChanged, bumpSnapshot);

      try {
        await room.connect(
          activeSession.livekitUrl,
          activeSession.token,
          LIVEKIT_CONNECT_OPTIONS,
        );
        hasConnected = true;
        if (cancelled) {
          room.removeAllListeners();
          await room.disconnect();
          return;
        }
        void room.startAudio().catch(() => {});

        // Transition immediately to connected so remote audio/video plays without waiting for local capture
        updatePhase('connected');
        onSessionStateRef.current({
          callId,
          phase: 'connected',
          minimized: minimizedRef.current,
        });
        maybeStartOutgoingRingback();
        bumpSnapshot();

        const enableMicTask = (async () => {
          try {
            await room.localParticipant.setMicrophoneEnabled(true);
            if (!cancelled) {
              setMicEnabled(room.localParticipant.isMicrophoneEnabled);
              // Re-apply speaker/earpiece route right after WebView getUserMedia
              // so Chromium audio capture cannot clobber Android AudioManager routing.
              try {
                bridge?.setSpeakerphone?.(speakerOnRef.current);
              } catch {
                // Ignore native audio route errors
              }
            }
          } catch {
            if (!cancelled) {
              setMicEnabled(false);
            }
          }
        })();

        const enableCamTask = allowVideo
          ? (async () => {
              const result = await enableCameraWithFallback(room, 'user');
              if (!cancelled) {
                if (result.ok) {
                  setCamEnabled(room.localParticipant.isCameraEnabled);
                } else {
                  setCamEnabled(false);
                  setNoticeText(stringsForSession.cameraPermissionFallback);
                }
              }
            })()
          : Promise.resolve().then(() => {
              if (!cancelled) {
                setCamEnabled(false);
              }
            });

        await Promise.allSettled([enableMicTask, enableCamTask]);
        if (!cancelled) {
          bumpSnapshot();
        }
      } catch (err: unknown) {
        if (roomRef.current === room) {
          roomRef.current = null;
        }
        try {
          room.removeAllListeners();
          await room.disconnect();
        } catch {
          // Ignore disconnect cleanup errors after failed connect
        }
        if (cancelled) {
          return;
        }
        stopCallTone();
        releaseNativeHardware();
        const errMsg =
          err instanceof Error && err.message.trim().length > 0
            ? err.message.trim()
            : stringsForSession.connectError;
        updatePhase('error');
        setErrorText(errMsg);
        onSessionStateRef.current({
          callId,
          phase: 'error',
          minimized: false,
          errorCode: 'CONNECT_FAILED',
          errorMessage: errMsg,
        });
      }
    };

    void connectRoom();

    return () => {
      cancelled = true;
      const room = roomRef.current;
      roomRef.current = null;
      if (room) {
        try {
          room.removeAllListeners();
          void room.disconnect();
        } catch {
          // Ignore disconnect errors during teardown
        }
      }
      releaseNativeHardware();
    };
  }, [sessionKey, releaseNativeHardware, updatePhase]);

  // Stop outgoing ringback if SSE updates call status to 'active'
  useEffect(() => {
    if (session?.call.status === 'active') {
      stopCallTone();
    }
  }, [session?.call.status]);

  // Live duration timer once connected
  useEffect(() => {
    if (!session || phase !== 'connected') {
      return;
    }
    const baseMs = session.call.answeredAt
      ? Date.parse(session.call.answeredAt) || Date.now()
      : Date.now();
    const updateElapsed = () => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - baseMs) / 1000)));
    };
    updateElapsed();
    const timer = window.setInterval(updateElapsed, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [session?.call.id, session?.call.answeredAt, phase]);

  // Sync minimized flag changes back to Lynx ONLY when minimized changes for the SAME call
  useEffect(() => {
    if (!session) {
      lastSyncedMinimizedRef.current = null;
      return;
    }
    const callId = session.call.id;
    const prev = lastSyncedMinimizedRef.current;
    if (!prev || prev.callId !== callId) {
      lastSyncedMinimizedRef.current = { callId, minimized };
      return;
    }
    if (prev.minimized === minimized) {
      return;
    }
    lastSyncedMinimizedRef.current = { callId, minimized };
    onSessionStateRef.current({
      callId,
      phase: phaseRef.current,
      minimized,
    });
  }, [minimized, session?.call.id]);

  const handleToggleMic = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !micEnabled;
    try {
      await room.localParticipant.setMicrophoneEnabled(next);
      setMicEnabled(room.localParticipant.isMicrophoneEnabled);
      setRenderTick((t) => t + 1);
    } catch {
      // Keep previous mic state
    }
  }, [micEnabled]);

  const handleToggleCam = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !camEnabled;
    if (next) {
      const bridge = getAndroidBridgeRef.current?.();
      const perms = await requestNativeCallPermissions(bridge, true);
      if (perms !== null && !perms.camera) {
        setNoticeText(strings.cameraPermissionFallback);
        return;
      }
      const result = await enableCameraWithFallback(room, facingMode);
      if (result.ok) {
        setCamEnabled(room.localParticipant.isCameraEnabled);
        setNoticeText(null);
        setRenderTick((t) => t + 1);
      } else {
        setCamEnabled(false);
        setNoticeText(strings.cameraPermissionFallback);
      }
      return;
    }
    try {
      await room.localParticipant.setCameraEnabled(false);
      setCamEnabled(room.localParticipant.isCameraEnabled);
      setNoticeText(null);
      setRenderTick((t) => t + 1);
    } catch {
      setNoticeText(strings.cameraPermissionFallback);
    }
  }, [camEnabled, facingMode, strings.cameraPermissionFallback]);

  const handleFlipCamera = useCallback(async () => {
    const room = roomRef.current;
    if (!room || !camEnabled) return;
    const nextFacing: 'user' | 'environment' =
      facingMode === 'user' ? 'environment' : 'user';
    const camPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
    const track = camPub?.track;
    if (track instanceof LocalVideoTrack) {
      for (const options of getCameraCaptureFallbackChain(nextFacing)) {
        try {
          await track.restartTrack(options);
          setFacingMode(nextFacing);
          setRenderTick((t) => t + 1);
          return;
        } catch (err: unknown) {
          if (isMediaPermissionError(err)) {
            return;
          }
        }
      }
      return;
    }
    const result = await enableCameraWithFallback(room, nextFacing);
    if (result.ok) {
      setFacingMode(nextFacing);
      setRenderTick((t) => t + 1);
    }
  }, [camEnabled, facingMode]);

  const handlePrimaryVideoDimensions = useCallback((dims: VideoDimensionsSnapshot) => {
    setPrimaryResolvedFit((prev) => (prev === dims.resolvedFit ? prev : dims.resolvedFit));
  }, []);

  const handleLocalPipDimensions = useCallback((dims: VideoDimensionsSnapshot) => {
    if (dims.width > 0 && dims.height > 0) {
      const isLandscape = dims.width > dims.height * ORIENTATION_LANDSCAPE_RATIO;
      setLocalPipLandscape((prev) => (prev === isLandscape ? prev : isLandscape));
    }
  }, []);

  const effectiveActiveFit: ResolvedVideoFit =
    videoFitMode === 'auto' ? primaryResolvedFit : videoFitMode;

  const handleToggleVideoFit = useCallback(() => {
    setVideoFitMode((prev) => {
      const current = prev === 'auto' ? primaryResolvedFit : prev;
      return current === 'contain' ? 'cover' : 'contain';
    });
  }, [primaryResolvedFit]);

  const handleToggleSpeaker = useCallback(() => {
    const next = !speakerOn;
    speakerOnRef.current = next;
    setSpeakerOn(next);
    const bridge = getAndroidBridgeRef.current?.();
    try {
      bridge?.setSpeakerphone?.(next);
    } catch {
      // Ignore on desktop web-preview
    }
  }, [speakerOn]);

  const terminateCall = useCallback(
    (action: 'leave' | 'end') => {
      const activeSession = sessionRef.current;
      userTerminatedRef.current = true;
      const room = roomRef.current;
      roomRef.current = null;
      if (room) {
        try {
          room.removeAllListeners();
          void room.disconnect();
        } catch {
          // Ignore disconnect errors
        }
      }
      releaseNativeHardware();
      if (activeSession) {
        onActionRequestedRef.current({
          action,
          callId: activeSession.call.id,
        });
        onSessionStateRef.current({
          callId: activeSession.call.id,
          phase: 'ended',
          minimized: false,
        });
      }
      onCloseOverlayRef.current();
    },
    [releaseNativeHardware],
  );

  // Build participant view models whenever tracks or participants change
  const { localModel, remoteModels, allModels, screenShareModel } = useMemo(() => {
    void renderTick;
    const room = roomRef.current;
    if (!session || !room) {
      return {
        localModel: null as ParticipantViewModel | null,
        remoteModels: [] as ParticipantViewModel[],
        allModels: [] as ParticipantViewModel[],
        screenShareModel: null as ParticipantViewModel | null,
      };
    }

    const local = extractParticipantModel(
      room.localParticipant,
      true,
      activeSpeakerIds,
      session.call,
      strings.you,
    );
    const remotes: ParticipantViewModel[] = [];
    room.remoteParticipants.forEach((rp: RemoteParticipant) => {
      remotes.push(
        extractParticipantModel(rp, false, activeSpeakerIds, session.call, strings.you),
      );
    });
    const combined = [...remotes, local];
    const screenSharer = combined.find((p) => p.screenTrack !== null) ?? null;

    return {
      localModel: local,
      remoteModels: remotes,
      allModels: combined,
      screenShareModel: screenSharer,
    };
  }, [activeSpeakerIds, renderTick, session, strings.you]);

  if (!session) {
    return null;
  }

  const call = session.call;
  const isGroup = call.conversationKind === 'group' || remoteModels.length > 1;
  const canEndForAll =
    call.conversationKind === 'group' &&
    Boolean(session.currentUserId && call.initiator.id === session.currentUserId);
  const title =
    call.conversationTitle.trim() ||
    call.initiator.fullName.trim() ||
    call.initiator.username.trim() ||
    'Code & Cafe';
  const totalCount = Math.max(1, remoteModels.length + 1);
  const statusText =
    phase === 'connecting'
      ? strings.connecting
      : phase === 'reconnecting'
        ? strings.reconnecting
        : phase === 'error'
          ? strings.connectError
          : remoteModels.length === 0 && call.status === 'ringing'
            ? strings.ringing
            : isGroup
              ? `${formatDuration(elapsedSec)} · ${strings.participantsCount(totalCount)}`
              : formatDuration(elapsedSec);

  const primaryRemote = remoteModels[0] ?? null;

  // Determine waiting peer placeholder when 1-1 call is still ringing
  const waitingPeer =
    call.participants.find((p) => p.userId !== session.currentUserId) ?? null;
  const waitingPeerModel: ParticipantViewModel = {
    sid: 'waiting-peer',
    identity: waitingPeer?.userId || call.initiator.id || 'peer',
    name:
      waitingPeer?.fullName?.trim() ||
      waitingPeer?.username?.trim() ||
      title,
    avatarUrl: waitingPeer?.avatarUrl || '',
    initials: getInitials(
      waitingPeer?.fullName || waitingPeer?.username || title,
    ),
    isLocal: false,
    isSpeaking: false,
    isMicMuted: false,
    cameraTrack: null,
    screenTrack: null,
    audioTrack: null,
  };

  // Persistent audio renderer (keeps remote audio playing in both fullscreen & PiP)
  const audioSink = (
    <div className="lk-audio-sink" aria-hidden="true">
      {remoteModels.map((rm) =>
        rm.audioTrack ? <RemoteAudioElement key={`audio-${rm.sid}`} track={rm.audioTrack} /> : null,
      )}
    </div>
  );

  const safeAreaStyle = {
    '--lk-safe-top': `${Math.max(0, safeAreaTop)}px`,
    '--lk-safe-bottom': `${Math.max(0, safeAreaBottom)}px`,
  } as CSSProperties;

  if (minimized) {
    return (
      <>
        {audioSink}
        <div
          className={
            containerMode === 'contained'
              ? 'lk-pip-layer lk-pip-layer--contained'
              : 'lk-pip-layer'
          }
          style={safeAreaStyle}
        >
          <div className={theme === 'light' ? 'lk-pip-pill lk-pip-pill--light' : 'lk-pip-pill'}>
            <div
              className="lk-pip-preview"
              role="button"
              tabIndex={0}
              aria-label={strings.expand}
              onClick={() => onMinimizedChange(false)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') onMinimizedChange(false);
              }}
            >
              {primaryRemote?.cameraTrack ? (
                <VideoElement
                  track={primaryRemote.cameraTrack}
                  muted
                  className="lk-pip-video"
                />
              ) : (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 16.5v2.75a2 2 0 0 1-2.18 2 18.7 18.7 0 0 1-8.15-2.9 18.3 18.3 0 0 1-5.62-5.62A18.7 18.7 0 0 1 2.15 4.58 2 2 0 0 1 4.14 2.4h2.75a2 2 0 0 1 2 1.72c.12.92.34 1.82.66 2.68a2 2 0 0 1-.45 2.11L7.92 10.1a15.2 15.2 0 0 0 5.98 5.98l1.19-1.18a2 2 0 0 1 2.11-.45c.86.32 1.76.54 2.68.66A2 2 0 0 1 21 16.5Z" />
                </svg>
              )}
            </div>

            <div
              className="lk-pip-info"
              role="button"
              tabIndex={0}
              onClick={() => onMinimizedChange(false)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') onMinimizedChange(false);
              }}
            >
              <span className="lk-pip-title">{title}</span>
              <span className="lk-pip-timer">{statusText}</span>
            </div>

            <div className="lk-pip-actions">
              <button
                type="button"
                className="lk-pip-btn"
                aria-label={micEnabled ? strings.muteMic : strings.unmuteMic}
                onClick={() => void handleToggleMic()}
              >
                {micEnabled ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                    <line x1="12" y1="19" x2="12" y2="22" />
                  </svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="2" y1="2" x2="22" y2="22" />
                    <path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2" />
                    <path d="M5 10v2a7 7 0 0 0 12 5" />
                    <path d="M15 9.34V5a3 3 0 0 0-5.68-1.33" />
                    <path d="M9 9v3a3 3 0 0 0 5.12 2.12" />
                    <line x1="12" y1="19" x2="12" y2="22" />
                  </svg>
                )}
              </button>

              <button
                type="button"
                className="lk-pip-btn"
                aria-label={strings.expand}
                onClick={() => onMinimizedChange(false)}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M15 3h6v6" />
                  <path d="M9 21H3v-6" />
                  <path d="M21 3l-7 7" />
                  <path d="M3 21l7-7" />
                </svg>
              </button>

              <button
                type="button"
                className="lk-pip-btn lk-pip-btn--danger"
                aria-label={strings.leaveCall}
                onClick={() => terminateCall('leave')}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true">
                  <path d="M23.71 14.37c-1.71-1.56-3.78-2.66-6.01-3.22-1.82-.46-3.74-.7-5.7-.7s-3.88.24-5.7.7c-2.23.56-4.3 1.66-6.01 3.22a1.25 1.25 0 0 0-.08 1.77l1.82 1.82c.46.46 1.2.49 1.7.06 1.04-.9 2.25-1.58 3.55-2.01.5-.17.84-.64.84-1.17v-1.7c1.25-.27 2.55-.42 3.88-.42s2.63.15 3.88.42v1.7c0 .53.34 1 .84 1.17 1.3.43 2.51 1.11 3.55 2.01.5.43 1.24.4 1.7-.06l1.82-1.82a1.25 1.25 0 0 0-.08-1.77Z" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      </>
    );
  }

  const rootClassName = [
    'lk-overlay-root',
    theme === 'light' ? 'lk-overlay-root--light' : 'lk-overlay-root--dark',
    containerMode === 'contained' ? 'lk-overlay-root--contained' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const gridTiles = allModels.slice(0, 9);
  const gridClass =
    gridTiles.length <= 1
      ? 'lk-grid lk-grid--1'
      : gridTiles.length === 2
        ? 'lk-grid lk-grid--2'
        : gridTiles.length <= 4
          ? 'lk-grid lk-grid--4'
          : gridTiles.length <= 6
            ? 'lk-grid lk-grid--6'
            : 'lk-grid lk-grid--9';

  const hasActiveVideoTrack = Boolean(
    !screenShareModel &&
      (primaryRemote?.cameraTrack || allModels.some((m) => Boolean(m.cameraTrack))),
  );

  return (
    <div
      className={rootClassName}
      style={safeAreaStyle}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      {audioSink}

      <div className="lk-overlay-topbar">
        <button
          type="button"
          className="lk-icon-orb"
          aria-label={strings.minimize}
          onClick={() => onMinimizedChange(true)}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>

        <div className="lk-topbar-meta">
          <h2 className="lk-topbar-title">{title}</h2>
          <div className="lk-topbar-status">
            <span
              className={
                phase === 'error'
                  ? 'lk-status-dot lk-status-dot--error'
                  : phase === 'connecting' || phase === 'reconnecting'
                    ? 'lk-status-dot lk-status-dot--connecting'
                    : 'lk-status-dot'
              }
            />
            <span>{statusText}</span>
          </div>
        </div>

        <div className="lk-topbar-actions">
          {hasActiveVideoTrack && (
            <button
              type="button"
              className={
                effectiveActiveFit === 'contain'
                  ? 'lk-fit-toggle-btn lk-fit-toggle-btn--fit'
                  : 'lk-fit-toggle-btn lk-fit-toggle-btn--fill'
              }
              aria-label={
                effectiveActiveFit === 'contain' ? strings.switchToFill : strings.switchToFit
              }
              onClick={handleToggleVideoFit}
            >
              {effectiveActiveFit === 'contain' ? (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M15 3h6v6" />
                  <path d="M9 21H3v-6" />
                  <path d="M21 3l-6 6" />
                  <path d="M3 21l6-6" />
                </svg>
              ) : (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 14h6v6" />
                  <path d="M20 10h-6V4" />
                  <path d="M14 10l7-7" />
                  <path d="M3 21l7-7" />
                </svg>
              )}
              <span>
                {effectiveActiveFit === 'contain' ? strings.fitModeLabel : strings.fillModeLabel}
              </span>
            </button>
          )}

          <button
            type="button"
            className="lk-icon-orb"
            aria-label={strings.flipCamera}
            disabled={!camEnabled}
            style={{ opacity: camEnabled ? 1 : 0.4 }}
            onClick={() => void handleFlipCamera()}
          >
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M11 19H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5" />
              <path d="M13 5h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-5" />
              <circle cx="12" cy="12" r="3" />
              <path d="M18 22l-3-3 3-3" />
              <path d="M6 2l3 3-3 3" />
            </svg>
          </button>
        </div>
      </div>

      {errorText && (
        <div className="lk-banner lk-banner--error" role="alert">
          <span>{errorText}</span>
          <button
            type="button"
            className="lk-banner-close"
            onClick={() => terminateCall('leave')}
          >
            {strings.close}
          </button>
        </div>
      )}

      {!errorText && noticeText && (
        <div className="lk-banner lk-banner--notice">
          <span>{noticeText}</span>
          <button
            type="button"
            className="lk-banner-close"
            onClick={() => setNoticeText(null)}
          >
            {strings.close}
          </button>
        </div>
      )}

      <div className="lk-stage">
        {screenShareModel && screenShareModel.screenTrack ? (
          <div className="lk-screenshare-layout">
            <div className="lk-screenshare-main">
              <div className="lk-tile">
                <VideoElement
                  track={screenShareModel.screenTrack}
                  muted={screenShareModel.isLocal}
                  contain
                />
                <div className="lk-tile-footer">
                  <span className="lk-tile-label">
                    {`${screenShareModel.name} · ${strings.screenShareSuffix}`}
                  </span>
                </div>
              </div>
            </div>
            <div className="lk-screenshare-strip">
              {allModels.map((m) => (
                <ParticipantTile
                  key={m.sid}
                  model={m}
                  compact
                  mirrored={m.isLocal && facingMode === 'user'}
                />
              ))}
            </div>
          </div>
        ) : !isGroup ? (
          <div className="lk-hero-container">
            <ParticipantTile
              model={primaryRemote ?? waitingPeerModel}
              waitingSub={primaryRemote ? undefined : strings.waitingAnswer}
              fitMode={videoFitMode}
              onVideoDimensionsChange={handlePrimaryVideoDimensions}
            />
            {localModel && (
              <div
                className={
                  localPipLandscape ? 'lk-local-pip lk-local-pip--landscape' : 'lk-local-pip'
                }
              >
                <ParticipantTile
                  model={localModel}
                  compact
                  mirrored={facingMode === 'user'}
                  fitMode="contain"
                  onVideoDimensionsChange={handleLocalPipDimensions}
                />
              </div>
            )}
          </div>
        ) : (
          <div className={gridClass}>
            {gridTiles.map((m, idx) => (
              <ParticipantTile
                key={m.sid}
                model={m}
                compact={gridTiles.length > 4}
                mirrored={m.isLocal && facingMode === 'user'}
                fitMode={videoFitMode}
                onVideoDimensionsChange={idx === 0 ? handlePrimaryVideoDimensions : undefined}
              />
            ))}
          </div>
        )}
      </div>

      <div className="lk-controls-wrap">
        <div className="lk-controls-bar">
          <button
            type="button"
            className={micEnabled ? 'lk-ctrl-btn' : 'lk-ctrl-btn lk-ctrl-btn--muted'}
            aria-label={micEnabled ? strings.muteMic : strings.unmuteMic}
            onClick={() => void handleToggleMic()}
          >
            {micEnabled ? (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                <line x1="12" y1="19" x2="12" y2="22" />
              </svg>
            ) : (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="2" y1="2" x2="22" y2="22" />
                <path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2" />
                <path d="M5 10v2a7 7 0 0 0 12 5" />
                <path d="M15 9.34V5a3 3 0 0 0-5.68-1.33" />
                <path d="M9 9v3a3 3 0 0 0 5.12 2.12" />
                <line x1="12" y1="19" x2="12" y2="22" />
              </svg>
            )}
          </button>

          <button
            type="button"
            className={camEnabled ? 'lk-ctrl-btn lk-ctrl-btn--active' : 'lk-ctrl-btn'}
            aria-label={camEnabled ? strings.turnOffCam : strings.turnOnCam}
            onClick={() => void handleToggleCam()}
          >
            {camEnabled ? (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="6" width="14" height="12" rx="2.5" />
                <path d="M16 10l5-3v10l-5-3" />
              </svg>
            ) : (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M16 16v1a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2" />
                <path d="M10.66 5H14a2 2 0 0 1 2 2v3.34l5-3v9.32" />
                <line x1="2" y1="2" x2="22" y2="22" />
              </svg>
            )}
          </button>

          <button
            type="button"
            className={speakerOn ? 'lk-ctrl-btn lk-ctrl-btn--active' : 'lk-ctrl-btn'}
            aria-label={speakerOn ? strings.speakerOn : strings.earpieceOn}
            onClick={handleToggleSpeaker}
          >
            {speakerOn ? (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
              </svg>
            ) : (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
              </svg>
            )}
          </button>

          <button
            type="button"
            className="lk-ctrl-btn lk-ctrl-btn--danger"
            aria-label={strings.leaveCall}
            onClick={() => terminateCall('leave')}
          >
            <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true">
              <path d="M23.71 14.37c-1.71-1.56-3.78-2.66-6.01-3.22-1.82-.46-3.74-.7-5.7-.7s-3.88.24-5.7.7c-2.23.56-4.3 1.66-6.01 3.22a1.25 1.25 0 0 0-.08 1.77l1.82 1.82c.46.46 1.2.49 1.7.06 1.04-.9 2.25-1.58 3.55-2.01.5-.17.84-.64.84-1.17v-1.7c1.25-.27 2.55-.42 3.88-.42s2.63.15 3.88.42v1.7c0 .53.34 1 .84 1.17 1.3.43 2.51 1.11 3.55 2.01.5.43 1.24.4 1.7-.06l1.82-1.82a1.25 1.25 0 0 0-.08-1.77Z" />
            </svg>
          </button>
        </div>

        {canEndForAll && (
          <button
            type="button"
            className="lk-end-all-btn"
            onClick={() => terminateCall('end')}
          >
            {strings.endForAll}
          </button>
        )}
      </div>
    </div>
  );
}
