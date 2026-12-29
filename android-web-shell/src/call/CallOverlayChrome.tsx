import type { ComponentType, CSSProperties, ReactNode } from 'react';
import {
  CamIcon,
  CamOffIcon,
  ExpandArrowsIcon,
  HangupIcon,
  MicIcon,
  MicOffIcon,
  PhonePipIcon,
  SpeakerOffIcon,
  SpeakerOnIcon,
} from './CallIcons';
import {
  ParticipantTile,
  type ParticipantViewModel,
  type VideoDimensionsSnapshot,
  type VideoElementProps,
  type VideoFitMode,
} from './CallParticipantViews';
import type { CallStrings } from './callStrings';

export function CallPipBar({
  audioSink,
  containerMode,
  safeAreaStyle,
  theme,
  title,
  statusText,
  micEnabled,
  primaryRemote,
  strings,
  onExpand,
  onToggleMic,
  onLeave,
  VideoComponent,
}: {
  audioSink: ReactNode;
  containerMode: 'viewport' | 'contained';
  safeAreaStyle: CSSProperties;
  theme: 'dark' | 'light';
  title: string;
  statusText: string;
  micEnabled: boolean;
  primaryRemote: ParticipantViewModel | null;
  strings: CallStrings;
  onExpand: () => void;
  onToggleMic: () => void;
  onLeave: () => void;
  VideoComponent: ComponentType<VideoElementProps>;
}) {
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
            onClick={onExpand}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') onExpand();
            }}
          >
            {primaryRemote?.cameraTrack ? (
              <VideoComponent
                track={primaryRemote.cameraTrack}
                muted
                className="lk-pip-video"
              />
            ) : (
              <PhonePipIcon />
            )}
          </div>

          <div
            className="lk-pip-info"
            role="button"
            tabIndex={0}
            onClick={onExpand}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') onExpand();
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
              onClick={onToggleMic}
            >
              {micEnabled ? <MicIcon size={16} /> : <MicOffIcon size={16} />}
            </button>

            <button
              type="button"
              className="lk-pip-btn"
              aria-label={strings.expand}
              onClick={onExpand}
            >
              <ExpandArrowsIcon size={16} />
            </button>

            <button
              type="button"
              className="lk-pip-btn lk-pip-btn--danger"
              aria-label={strings.leaveCall}
              onClick={onLeave}
            >
              <HangupIcon size={18} />
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

export function CallStage({
  screenShareModel,
  isGroup,
  allModels,
  gridTiles,
  gridClass,
  primaryRemote,
  waitingPeerModel,
  localModel,
  localPipLandscape,
  facingMode,
  videoFitMode,
  strings,
  onPrimaryVideoDimensions,
  onLocalPipDimensions,
  VideoComponent,
}: {
  screenShareModel: ParticipantViewModel | null;
  isGroup: boolean;
  allModels: ParticipantViewModel[];
  gridTiles: ParticipantViewModel[];
  gridClass: string;
  primaryRemote: ParticipantViewModel | null;
  waitingPeerModel: ParticipantViewModel;
  localModel: ParticipantViewModel | null;
  localPipLandscape: boolean;
  facingMode: 'user' | 'environment';
  videoFitMode: VideoFitMode;
  strings: CallStrings;
  onPrimaryVideoDimensions: (dims: VideoDimensionsSnapshot) => void;
  onLocalPipDimensions: (dims: VideoDimensionsSnapshot) => void;
  VideoComponent: ComponentType<VideoElementProps>;
}) {
  return (
    <div className="lk-stage">
      {screenShareModel && screenShareModel.screenTrack ? (
        <div className="lk-screenshare-layout">
          <div className="lk-screenshare-main">
            <div className="lk-tile">
              <VideoComponent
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
                VideoComponent={VideoComponent}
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
            onVideoDimensionsChange={onPrimaryVideoDimensions}
            VideoComponent={VideoComponent}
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
                onVideoDimensionsChange={onLocalPipDimensions}
                VideoComponent={VideoComponent}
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
              onVideoDimensionsChange={idx === 0 ? onPrimaryVideoDimensions : undefined}
              VideoComponent={VideoComponent}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function CallControlsBar({
  micEnabled,
  camEnabled,
  speakerOn,
  canEndForAll,
  strings,
  onToggleMic,
  onToggleCam,
  onToggleSpeaker,
  onLeave,
  onEndAll,
}: {
  micEnabled: boolean;
  camEnabled: boolean;
  speakerOn: boolean;
  canEndForAll: boolean;
  strings: CallStrings;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onToggleSpeaker: () => void;
  onLeave: () => void;
  onEndAll: () => void;
}) {
  return (
    <div className="lk-controls-wrap">
      <div className="lk-controls-bar">
        <button
          type="button"
          className={micEnabled ? 'lk-ctrl-btn' : 'lk-ctrl-btn lk-ctrl-btn--muted'}
          aria-label={micEnabled ? strings.muteMic : strings.unmuteMic}
          onClick={onToggleMic}
        >
          {micEnabled ? <MicIcon size={22} /> : <MicOffIcon size={22} />}
        </button>

        <button
          type="button"
          className={camEnabled ? 'lk-ctrl-btn lk-ctrl-btn--active' : 'lk-ctrl-btn'}
          aria-label={camEnabled ? strings.turnOffCam : strings.turnOnCam}
          onClick={onToggleCam}
        >
          {camEnabled ? <CamIcon /> : <CamOffIcon />}
        </button>

        <button
          type="button"
          className={speakerOn ? 'lk-ctrl-btn lk-ctrl-btn--active' : 'lk-ctrl-btn'}
          aria-label={speakerOn ? strings.speakerOn : strings.earpieceOn}
          onClick={onToggleSpeaker}
        >
          {speakerOn ? <SpeakerOnIcon /> : <SpeakerOffIcon />}
        </button>

        <button
          type="button"
          className="lk-ctrl-btn lk-ctrl-btn--danger"
          aria-label={strings.leaveCall}
          onClick={onLeave}
        >
          <HangupIcon size={26} />
        </button>
      </div>

      {canEndForAll && (
        <button type="button" className="lk-end-all-btn" onClick={onEndAll}>
          {strings.endForAll}
        </button>
      )}
    </div>
  );
}
