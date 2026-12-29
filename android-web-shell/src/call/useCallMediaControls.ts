import { useCallback, useEffect, type MutableRefObject } from 'react';
import {
  CoreRoom,
  LocalVideoTrack,
  Track,
  type ExtensionApis,
  type VideoCaptureOptions,
  type video,
} from 'livekit-client/core';

type CallRoom = CoreRoom & ExtensionApis<typeof video>;
import {
  requestNativeCallPermissions,
  type AndroidCallBridgeLike,
  type CallActionRequestedPayload,
  type CallJoinSessionPayload,
  type CallSessionStatePayload,
} from './callBridgeTypes';
import { stopCallTone } from './callRingtone';
import type { CallStrings } from './callStrings';

export function releaseNativeCallHardware(bridge: AndroidCallBridgeLike | undefined): void {
  stopCallTone();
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
}

export function useCallDurationTimer(
  session: CallJoinSessionPayload | null,
  phase: string,
  setElapsedSec: (sec: number) => void,
): void {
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
  }, [session?.call.id, session?.call.answeredAt, phase, setElapsedSec]);
}

export interface UseCallMediaControlsOptions {
  roomRef: MutableRefObject<CallRoom | null>;
  sessionRef: MutableRefObject<CallJoinSessionPayload | null>;
  userTerminatedRef: MutableRefObject<boolean>;
  getAndroidBridgeRef: MutableRefObject<(() => AndroidCallBridgeLike | undefined) | undefined>;
  onActionRequestedRef: MutableRefObject<(action: CallActionRequestedPayload) => void>;
  onSessionStateRef: MutableRefObject<(state: CallSessionStatePayload) => void>;
  onCloseOverlayRef: MutableRefObject<() => void>;
  strings: CallStrings;
  micEnabled: boolean;
  setMicEnabled: (enabled: boolean) => void;
  camEnabled: boolean;
  setCamEnabled: (enabled: boolean) => void;
  facingMode: 'user' | 'environment';
  setFacingMode: (mode: 'user' | 'environment') => void;
  speakerOn: boolean;
  speakerOnRef: MutableRefObject<boolean>;
  setSpeakerOn: (on: boolean) => void;
  setNoticeText: (text: string | null) => void;
  bumpRenderTick: () => void;
  releaseNativeHardware: () => void;
  enableCamera: (
    room: CallRoom,
    facingMode: 'user' | 'environment',
  ) => Promise<{ ok: boolean; permissionDenied: boolean }>;
  getFallbackChain: (facingMode: 'user' | 'environment') => VideoCaptureOptions[];
  isPermissionErr: (err: unknown) => boolean;
}

export function useCallMediaControls({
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
  enableCamera,
  getFallbackChain,
  isPermissionErr,
}: UseCallMediaControlsOptions) {
  const handleToggleMic = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !micEnabled;
    try {
      await room.localParticipant.setMicrophoneEnabled(next);
      setMicEnabled(room.localParticipant.isMicrophoneEnabled);
      bumpRenderTick();
    } catch {
      // Keep previous mic state
    }
  }, [bumpRenderTick, micEnabled, roomRef, setMicEnabled]);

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
      const result = await enableCamera(room, facingMode);
      if (result.ok) {
        setCamEnabled(room.localParticipant.isCameraEnabled);
        setNoticeText(null);
        bumpRenderTick();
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
      bumpRenderTick();
    } catch {
      setNoticeText(strings.cameraPermissionFallback);
    }
  }, [
    bumpRenderTick,
    camEnabled,
    enableCamera,
    facingMode,
    getAndroidBridgeRef,
    roomRef,
    setCamEnabled,
    setNoticeText,
    strings.cameraPermissionFallback,
  ]);

  const handleFlipCamera = useCallback(async () => {
    const room = roomRef.current;
    if (!room || !camEnabled) return;
    const nextFacing: 'user' | 'environment' =
      facingMode === 'user' ? 'environment' : 'user';
    const camPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
    const track = camPub?.track;
    if (track instanceof LocalVideoTrack) {
      for (const options of getFallbackChain(nextFacing)) {
        try {
          await track.restartTrack(options);
          setFacingMode(nextFacing);
          bumpRenderTick();
          return;
        } catch (err: unknown) {
          if (isPermissionErr(err)) {
            return;
          }
        }
      }
      return;
    }
    const result = await enableCamera(room, nextFacing);
    if (result.ok) {
      setFacingMode(nextFacing);
      bumpRenderTick();
    }
  }, [
    bumpRenderTick,
    camEnabled,
    enableCamera,
    facingMode,
    getFallbackChain,
    isPermissionErr,
    roomRef,
    setFacingMode,
  ]);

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
  }, [getAndroidBridgeRef, setSpeakerOn, speakerOn, speakerOnRef]);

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
        onActionRequestedRef.current({ action, callId: activeSession.call.id });
        onSessionStateRef.current({
          callId: activeSession.call.id,
          phase: 'ended',
          minimized: false,
        });
      }
      onCloseOverlayRef.current();
    },
    [
      onActionRequestedRef,
      onCloseOverlayRef,
      onSessionStateRef,
      releaseNativeHardware,
      roomRef,
      sessionRef,
      userTerminatedRef,
    ],
  );

  return {
    handleToggleMic,
    handleToggleCam,
    handleFlipCamera,
    handleToggleSpeaker,
    terminateCall,
  };
}
