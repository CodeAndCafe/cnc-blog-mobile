import { useEffect, useRef, useState, type ComponentType } from 'react';
import {
  CoreRoom,
  Participant,
  RemoteParticipant,
  Track,
  type AudioTrack,
  type VideoTrack,
} from 'livekit-client/core';
import type { CallJoinSessionPayload, ChatCallDto } from './callBridgeTypes';
import { MicOffIcon } from './CallIcons';
import { getInitials, parseParticipantMetadata } from './callStrings';

export type VideoFitMode = 'auto' | 'contain' | 'cover';
export type ResolvedVideoFit = 'contain' | 'cover';

export interface VideoDimensionsSnapshot {
  width: number;
  height: number;
  resolvedFit: ResolvedVideoFit;
}

export interface VideoElementProps {
  track: VideoTrack;
  muted: boolean;
  mirrored?: boolean;
  contain?: boolean;
  fitMode?: VideoFitMode;
  className?: string;
  onDimensionsChange?: (dims: VideoDimensionsSnapshot) => void;
}

export interface ParticipantViewModel {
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

export function extractParticipantModel(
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

export function buildCallParticipantModels(
  room: CoreRoom | null,
  session: CallJoinSessionPayload | null,
  activeSpeakerIds: Set<string>,
  youLabel: string,
): {
  localModel: ParticipantViewModel | null;
  remoteModels: ParticipantViewModel[];
  allModels: ParticipantViewModel[];
  screenShareModel: ParticipantViewModel | null;
} {
  if (!session || !room) {
    return {
      localModel: null,
      remoteModels: [],
      allModels: [],
      screenShareModel: null,
    };
  }
  const local = extractParticipantModel(
    room.localParticipant,
    true,
    activeSpeakerIds,
    session.call,
    youLabel,
  );
  const remotes: ParticipantViewModel[] = [];
  room.remoteParticipants.forEach((rp: RemoteParticipant) => {
    remotes.push(extractParticipantModel(rp, false, activeSpeakerIds, session.call, youLabel));
  });
  const combined = [...remotes, local];
  const screenSharer = combined.find((p) => p.screenTrack !== null) ?? null;
  return {
    localModel: local,
    remoteModels: remotes,
    allModels: combined,
    screenShareModel: screenSharer,
  };
}

export function buildWaitingPeerModel(
  session: CallJoinSessionPayload,
  title: string,
): ParticipantViewModel {
  const { call } = session;
  const waitingPeer =
    call.participants.find((p) => p.userId !== session.currentUserId) ?? null;
  return {
    sid: 'waiting-peer',
    identity: waitingPeer?.userId || call.initiator.id || 'peer',
    name: waitingPeer?.fullName?.trim() || waitingPeer?.username?.trim() || title,
    avatarUrl: waitingPeer?.avatarUrl || '',
    initials: getInitials(waitingPeer?.fullName || waitingPeer?.username || title),
    isLocal: false,
    isSpeaking: false,
    isMicMuted: false,
    cameraTrack: null,
    screenTrack: null,
    audioTrack: null,
  };
}

export function RemoteAudioElement({ track }: { track: AudioTrack }) {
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

export function ParticipantTile({
  model,
  mirrored,
  compact,
  waitingSub,
  fitMode = 'auto',
  onVideoDimensionsChange,
  VideoComponent,
}: {
  model: ParticipantViewModel;
  mirrored?: boolean;
  compact?: boolean;
  waitingSub?: string;
  fitMode?: VideoFitMode;
  onVideoDimensionsChange?: (dims: VideoDimensionsSnapshot) => void;
  VideoComponent: ComponentType<VideoElementProps>;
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
        <VideoComponent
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
            <MicOffIcon size={12} strokeWidth={2.2} />
          </span>
        )}
      </div>
    </div>
  );
}
