import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  CoreRoom,
  createRoom,
  DisconnectReason,
  Participant,
  RoomEvent,
  video,
  VideoPresets,
  type ExtensionApis,
  type RoomConnectOptions,
  type VideoCaptureOptions,
} from 'livekit-client/core';

type CallRoom = CoreRoom & ExtensionApis<typeof video>;

import type {
  AndroidCallBridgeLike,
  CallActionRequestedPayload,
  CallJoinSessionPayload,
  CallLocaleCode,
  CallSessionStatePayload,
} from './callBridgeTypes';
import { requestNativeCallPermissions } from './callBridgeTypes';
import { CallFloatingView, resolveFloatingModel } from './CallFloatingView';
import {
  FillModeIcon,
  FitModeIcon,
  FlipCameraIcon,
  FloatingWindowIcon,
  MinimizeChevronIcon,
} from './CallIcons';
import { CallControlsBar, CallPipBar, CallStage } from './CallOverlayChrome';
import {
  buildCallParticipantModels,
  buildWaitingPeerModel,
  RemoteAudioElement,
  type ResolvedVideoFit,
  type VideoDimensionsSnapshot,
  type VideoElementProps,
  type VideoFitMode,
} from './CallParticipantViews';
import { startOutgoingRingback, stopCallTone } from './callRingtone';
import {
  CALL_STRINGS,
  resolveCallGridClass,
  resolveCallStatusText,
  resolveCallTitle,
} from './callStrings';
import {
  releaseNativeCallHardware,
  useCallDurationTimer,
  useCallMediaControls,
} from './useCallMediaControls';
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
  /** True while Android shows the app in its small floating window. */
  floating?: boolean;
}

type VideoSize = { width: number; height: number };

const NO_VIDEO_SIZE: VideoSize = { width: 0, height: 0 };

type OverlayPhase = 'connecting' | 'connected' | 'reconnecting' | 'error';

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
  const name =
    typeof (err as { name?: unknown }).name === 'string'
      ? (err as { name: string }).name
      : '';
  return name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError';
}

async function enableCameraWithFallback(
  room: CallRoom,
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

function VideoElement({
  track,
  muted,
  mirrored,
  contain,
  fitMode = 'auto',
  className,
  onDimensionsChange,
}: VideoElementProps) {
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
    if (contain || fitMode === 'contain') return 'contain';
    if (fitMode === 'cover') return 'cover';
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
  floating = false,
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
  const [videoSize, setVideoSize] = useState<VideoSize>(NO_VIDEO_SIZE);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [renderTick, setRenderTick] = useState<number>(0);
  const [activeSpeakerIds, setActiveSpeakerIds] = useState<Set<string>>(() => new Set());

  const roomRef = useRef<CallRoom | null>(null);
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

  const bumpRenderTick = useCallback(() => {
    setRenderTick((t) => t + 1);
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
    releaseNativeCallHardware(getAndroidBridgeRef.current?.());
  }, []);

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
    setVideoSize(NO_VIDEO_SIZE);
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

      const nativePerms = await requestNativeCallPermissions(bridge, activeSession.initialVideo);
      if (cancelled) return;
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

      const room = createRoom(
        {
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
            videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
            dtx: true,
            red: true,
            degradationPreference: 'balanced',
          },
        },
        [video],
      );
      roomRef.current = room;
      let hasConnected = false;

      const handleSpeakerChange = (speakers: Participant[]) => {
        if (!cancelled) setActiveSpeakerIds(new Set(speakers.map((s) => s.identity)));
      };

      const handleParticipantChange = () => {
        if (cancelled) return;
        if (room.remoteParticipants.size > 0) stopCallTone();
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
          onSessionStateRef.current({ callId, phase: 'connected', minimized: minimizedRef.current });
          maybeStartOutgoingRingback();
          bumpSnapshot();
        })
        .on(RoomEvent.Reconnecting, () => {
          if (cancelled) return;
          updatePhase('reconnecting');
          onSessionStateRef.current({ callId, phase: 'reconnecting', minimized: minimizedRef.current });
        })
        .on(RoomEvent.Reconnected, () => {
          if (cancelled) return;
          updatePhase('connected');
          onSessionStateRef.current({ callId, phase: 'connected', minimized: minimizedRef.current });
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
            onActionRequestedRef.current({ action: 'leave', callId });
          }
          onSessionStateRef.current({ callId, phase: 'ended', minimized: false });
          if (!userTerminatedRef.current) onCloseOverlayRef.current();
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
        await room.connect(activeSession.livekitUrl, activeSession.token, LIVEKIT_CONNECT_OPTIONS);
        hasConnected = true;
        if (cancelled) {
          room.removeAllListeners();
          await room.disconnect();
          return;
        }
        void room.startAudio().catch(() => {});

        updatePhase('connected');
        onSessionStateRef.current({ callId, phase: 'connected', minimized: minimizedRef.current });
        maybeStartOutgoingRingback();
        bumpSnapshot();

        const enableMicTask = (async () => {
          try {
            await room.localParticipant.setMicrophoneEnabled(true);
            if (!cancelled) {
              setMicEnabled(room.localParticipant.isMicrophoneEnabled);
              try {
                bridge?.setSpeakerphone?.(speakerOnRef.current);
              } catch {
                // Ignore native audio route errors
              }
            }
          } catch {
            if (!cancelled) setMicEnabled(false);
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
              if (!cancelled) setCamEnabled(false);
            });

        await Promise.allSettled([enableMicTask, enableCamTask]);
        if (!cancelled) bumpSnapshot();
      } catch (err: unknown) {
        if (roomRef.current === room) roomRef.current = null;
        try {
          room.removeAllListeners();
          await room.disconnect();
        } catch {
          // Ignore disconnect cleanup errors after failed connect
        }
        if (cancelled) return;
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

  useEffect(() => {
    if (session?.call.status === 'active') {
      stopCallTone();
    }
  }, [session?.call.status]);

  useCallDurationTimer(session, phase, setElapsedSec);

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
    if (prev.minimized === minimized) return;
    lastSyncedMinimizedRef.current = { callId, minimized };
    onSessionStateRef.current({ callId, phase: phaseRef.current, minimized });
  }, [minimized, session?.call.id]);

  const {
    handleToggleMic,
    handleToggleCam,
    handleFlipCamera,
    handleToggleSpeaker,
    terminateCall,
  } = useCallMediaControls({
    roomRef,
    sessionRef,
    userTerminatedRef,
    getAndroidBridgeRef,
    onActionRequestedRef,
    onSessionStateRef,
    onCloseOverlayRef,
    strings,
    micEnabled,
    setMicEnabled,
    camEnabled,
    setCamEnabled,
    facingMode,
    setFacingMode,
    speakerOn,
    speakerOnRef,
    setSpeakerOn,
    setNoticeText,
    bumpRenderTick,
    releaseNativeHardware,
    enableCamera: enableCameraWithFallback,
    getFallbackChain: getCameraCaptureFallbackChain,
    isPermissionErr: isMediaPermissionError,
  });

  const handleVideoSize = useCallback((dims: VideoDimensionsSnapshot) => {
    if (dims.width <= 0 || dims.height <= 0) return;
    setVideoSize((prev) =>
      prev.width === dims.width && prev.height === dims.height
        ? prev
        : { width: dims.width, height: dims.height },
    );
  }, []);

  const handlePrimaryVideoDimensions = useCallback(
    (dims: VideoDimensionsSnapshot) => {
      setPrimaryResolvedFit((prev) => (prev === dims.resolvedFit ? prev : dims.resolvedFit));
      handleVideoSize(dims);
    },
    [handleVideoSize],
  );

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

  const { localModel, remoteModels, allModels, screenShareModel } = useMemo(() => {
    void renderTick;
    return buildCallParticipantModels(roomRef.current, session, activeSpeakerIds, strings.you);
  }, [activeSpeakerIds, renderTick, session, strings.you]);

  const floatingModel = resolveFloatingModel(screenShareModel, remoteModels, localModel);
  const floatingHasVideo = Boolean(floatingModel?.screenTrack ?? floatingModel?.cameraTrack);
  const isVideoCall =
    floatingHasVideo || camEnabled || Boolean(session && session.call.callType === 'video');
  const surfaceWidth = floatingHasVideo ? videoSize.width : 0;
  const surfaceHeight = floatingHasVideo ? videoSize.height : 0;

  // Android draws the floating window and its mute button, so it needs the current call state.
  useEffect(() => {
    if (!sessionKey || phase === 'error') return;
    try {
      getAndroidBridgeRef.current?.()?.setCallSurfaceState?.(
        isVideoCall,
        micEnabled,
        surfaceWidth,
        surfaceHeight,
      );
    } catch {
      // Ignore when the native bridge is unavailable
    }
  }, [isVideoCall, micEnabled, phase, sessionKey, surfaceHeight, surfaceWidth]);

  const callControlRef = useRef<(control: string) => void>(() => {});
  callControlRef.current = (control) => {
    if (control === 'toggle_mic') void handleToggleMic();
    else if (control === 'leave') terminateCall('leave');
  };
  useEffect(() => {
    if (!sessionKey) return;
    const handler = (control: string) => callControlRef.current(control);
    window.__cncCallControl = handler;
    return () => {
      if (window.__cncCallControl === handler) delete window.__cncCallControl;
    };
  }, [sessionKey]);

  const canFloatOutside = useMemo(() => {
    if (!sessionKey) return false;
    try {
      return Boolean(getAndroidBridgeRef.current?.()?.isCallPictureInPictureSupported?.());
    } catch {
      return false;
    }
  }, [sessionKey]);

  const handleFloatOutside = useCallback(() => {
    try {
      if (getAndroidBridgeRef.current?.()?.enterCallPictureInPicture?.()) return;
    } catch {
      // Fall back to the in-app mini bar below
    }
    onMinimizedChange(true);
  }, [onMinimizedChange]);

  if (!session) return null;

  const call = session.call;
  const isGroup = call.conversationKind === 'group' || remoteModels.length > 1;
  const canEndForAll =
    call.conversationKind === 'group' &&
    Boolean(session.currentUserId && call.initiator.id === session.currentUserId);
  const title = resolveCallTitle(session);
  const totalCount = Math.max(1, remoteModels.length + 1);
  const statusText = resolveCallStatusText(
    phase,
    remoteModels.length,
    call.status,
    isGroup,
    elapsedSec,
    totalCount,
    strings,
  );
  const primaryRemote = remoteModels[0] ?? null;
  const waitingPeerModel = buildWaitingPeerModel(session, title);

  const audioSink = (
    <div className="lk-audio-sink" aria-hidden="true">
      {remoteModels.map((rm) =>
        rm.audioTrack ? <RemoteAudioElement key={`audio-${rm.sid}`} track={rm.audioTrack} /> : null,
      )}
    </div>
  );

  // The audio elements keep the same place in the tree in every layout: switching between the full
  // screen, the mini bar and the floating window must never interrupt the sound.
  const withAudio = (content: ReactNode) => (
    <>
      {audioSink}
      {content}
    </>
  );

  if (floating) {
    return withAudio(
      <CallFloatingView
        model={floatingModel ?? waitingPeerModel}
        title={title}
        statusText={statusText}
        micEnabled={micEnabled}
        mirrorLocal={facingMode === 'user'}
        onVideoDimensions={handleVideoSize}
        VideoComponent={VideoElement}
      />,
    );
  }

  const safeAreaStyle = {
    '--lk-safe-top': `${Math.max(0, safeAreaTop)}px`,
    '--lk-safe-bottom': `${Math.max(0, safeAreaBottom)}px`,
  } as CSSProperties;

  if (minimized) {
    return withAudio(
      <CallPipBar
        containerMode={containerMode}
        safeAreaStyle={safeAreaStyle}
        theme={theme}
        title={title}
        statusText={statusText}
        micEnabled={micEnabled}
        primaryRemote={primaryRemote}
        strings={strings}
        onExpand={() => onMinimizedChange(false)}
        onToggleMic={() => void handleToggleMic()}
        onLeave={() => terminateCall('leave')}
        onVideoDimensions={handleVideoSize}
        VideoComponent={VideoElement}
      />,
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
  const gridClass = resolveCallGridClass(gridTiles.length);
  const hasActiveVideoTrack = Boolean(
    !screenShareModel &&
      (primaryRemote?.cameraTrack || allModels.some((m) => Boolean(m.cameraTrack))),
  );

  return withAudio(
    <div
      className={rootClassName}
      style={safeAreaStyle}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="lk-overlay-topbar">
        <button
          type="button"
          className="lk-icon-orb"
          aria-label={strings.minimize}
          onClick={() => onMinimizedChange(true)}
        >
          <MinimizeChevronIcon />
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
              {effectiveActiveFit === 'contain' ? <FitModeIcon /> : <FillModeIcon />}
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
            <FlipCameraIcon />
          </button>

          {canFloatOutside && (
            <button
              type="button"
              className="lk-icon-orb"
              aria-label={strings.floatOutside}
              onClick={handleFloatOutside}
            >
              <FloatingWindowIcon />
            </button>
          )}
        </div>
      </div>

      {errorText && (
        <div className="lk-banner lk-banner--error" role="alert">
          <span>{errorText}</span>
          <button type="button" className="lk-banner-close" onClick={() => terminateCall('leave')}>
            {strings.close}
          </button>
        </div>
      )}

      {!errorText && noticeText && (
        <div className="lk-banner lk-banner--notice">
          <span>{noticeText}</span>
          <button type="button" className="lk-banner-close" onClick={() => setNoticeText(null)}>
            {strings.close}
          </button>
        </div>
      )}

      <CallStage
        screenShareModel={screenShareModel}
        isGroup={isGroup}
        allModels={allModels}
        gridTiles={gridTiles}
        gridClass={gridClass}
        primaryRemote={primaryRemote}
        waitingPeerModel={waitingPeerModel}
        localModel={localModel}
        localPipLandscape={localPipLandscape}
        facingMode={facingMode}
        videoFitMode={videoFitMode}
        strings={strings}
        onPrimaryVideoDimensions={handlePrimaryVideoDimensions}
        onLocalPipDimensions={handleLocalPipDimensions}
        VideoComponent={VideoElement}
      />

      <CallControlsBar
        micEnabled={micEnabled}
        camEnabled={camEnabled}
        speakerOn={speakerOn}
        canEndForAll={canEndForAll}
        strings={strings}
        onToggleMic={() => void handleToggleMic()}
        onToggleCam={() => void handleToggleCam()}
        onToggleSpeaker={handleToggleSpeaker}
        onLeave={() => terminateCall('leave')}
        onEndAll={() => terminateCall('end')}
      />
    </div>,
  );
}

export default LiveKitCallOverlay;
