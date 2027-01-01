import { useEffect, useState, type ComponentType } from 'react';
import { MicOffIcon } from './CallIcons';
import type {
  ParticipantViewModel,
  VideoDimensionsSnapshot,
  VideoElementProps,
} from './CallParticipantViews';

/**
 * Picks who fills the floating window: a shared screen, then the person talking, then anyone
 * with a camera on, and your own camera only while nobody else can be shown.
 */
export function resolveFloatingModel(
  screenShareModel: ParticipantViewModel | null,
  remoteModels: ParticipantViewModel[],
  localModel: ParticipantViewModel | null,
): ParticipantViewModel | null {
  if (screenShareModel?.screenTrack) return screenShareModel;
  const withCamera = remoteModels.filter((model) => Boolean(model.cameraTrack));
  return (
    withCamera.find((model) => model.isSpeaking) ??
    withCamera[0] ??
    remoteModels.find((model) => model.isSpeaking) ??
    remoteModels[0] ??
    (localModel?.cameraTrack ? localModel : null)
  );
}

/** Call screen inside the Android picture-in-picture window. Buttons are drawn by Android. */
export function CallFloatingView({
  model,
  title,
  statusText,
  micEnabled,
  mirrorLocal,
  onVideoDimensions,
  VideoComponent,
}: {
  model: ParticipantViewModel;
  title: string;
  statusText: string;
  micEnabled: boolean;
  mirrorLocal: boolean;
  onVideoDimensions: (dims: VideoDimensionsSnapshot) => void;
  VideoComponent: ComponentType<VideoElementProps>;
}) {
  const track = model.screenTrack ?? model.cameraTrack;
  const [avatarFailed, setAvatarFailed] = useState(false);
  useEffect(() => setAvatarFailed(false), [model.avatarUrl]);
  return (
    <div className="lk-floating-root" role="dialog" aria-label={title}>
      {track ? (
        <VideoComponent
          key={track.sid ?? model.sid}
          track={track}
          muted
          contain={Boolean(model.screenTrack)}
          fitMode={model.screenTrack ? 'contain' : 'cover'}
          mirrored={model.isLocal && mirrorLocal && !model.screenTrack}
          className="lk-floating-video"
          onDimensionsChange={onVideoDimensions}
        />
      ) : (
        <div className="lk-floating-person">
          <div className="lk-floating-avatar">
            {model.avatarUrl && !avatarFailed ? (
              <img src={model.avatarUrl} alt="" onError={() => setAvatarFailed(true)} />
            ) : (
              <span>{model.initials}</span>
            )}
          </div>
          <span className="lk-floating-name">{title}</span>
        </div>
      )}
      <div className="lk-floating-status">
        {!micEnabled && <MicOffIcon size={12} strokeWidth={2.4} />}
        <span>{statusText}</span>
      </div>
    </div>
  );
}
