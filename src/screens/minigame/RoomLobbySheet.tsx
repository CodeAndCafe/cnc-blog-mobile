import { memo, useCallback, useEffect, useState } from '@lynx-js/react';

import {
  MONOPOLY_RULE_PRESETS,
  createMonopolyRoom,
  getMonopolyRoom,
  joinMonopolyRoom,
  leaveMonopolyRoom,
  listMonopolyRooms,
  startMonopolyRoom,
  type MonopolyBotDifficulty,
  type MonopolyRoomSummary,
  type MonopolyRuleMode,
  type MonopolyRulePresetId,
  type MonopolyRulesConfig,
  type MonopolyTokenId,
} from '../../api/minigames';
import { LynxInput } from '../../components/LynxInput';
import { NavIcon } from '../../components/NavIcons';
import type { TranslateFn } from '../../utils/time';

export type RoomLobbyMode = 'create' | 'join';

const LOBBY_PRESETS: ReadonlyArray<{ id: MonopolyRulePresetId; labelKey: string }> = [
  { id: 'official', labelKey: 'minigame.presetOfficial' },
  { id: 'classic_vn', labelKey: 'minigame.presetClassicVn' },
  { id: 'zingplay_quick', labelKey: 'minigame.presetZingplay' },
];

function isLobbyPresetActive(
  ruleMode: MonopolyRuleMode,
  rules: MonopolyRulesConfig,
  presetId: MonopolyRulePresetId,
): boolean {
  if (presetId === 'official') return ruleMode === 'official';
  if (ruleMode !== 'house') return false;
  const p = MONOPOLY_RULE_PRESETS[presetId];
  return (
    Boolean(rules.freeParkingPot) === Boolean(p.freeParkingPot) &&
    Boolean(rules.doubleGoSalary) === Boolean(p.doubleGoSalary) &&
    Boolean(rules.incomeTaxChoice) === Boolean(p.incomeTaxChoice) &&
    Boolean(rules.noRentInJail) === Boolean(p.noRentInJail) &&
    Boolean(rules.skipAuctionOnDecline) === Boolean(p.skipAuctionOnDecline) &&
    Boolean(rules.vietnamQuickWin) === Boolean(p.vietnamQuickWin) &&
    rules.turnLimit === p.turnLimit
  );
}

export interface RoomLobbySheetProps {
  open: boolean;
  initialMode: RoomLobbyMode;
  t: TranslateFn;
  authToken: string | null;
  guestToken: string | null;
  selfPlayerId: string;
  selectedToken: MonopolyTokenId;
  maxPlayers: number;
  botDifficulty: MonopolyBotDifficulty;
  ruleMode?: MonopolyRuleMode;
  rules: MonopolyRulesConfig;
  onApplyPreset?: (preset: MonopolyRulePresetId) => void;
  onCopyCode: (code: string) => Promise<boolean>;
  onLaunchOnlineRoom: (room: MonopolyRoomSummary) => void;
  onClose: () => void;
}

export const RoomLobbySheet = memo(function RoomLobbySheet({
  open,
  initialMode,
  t,
  authToken,
  guestToken,
  selfPlayerId,
  selectedToken,
  maxPlayers,
  botDifficulty,
  ruleMode = 'official',
  rules,
  onApplyPreset,
  onCopyCode,
  onLaunchOnlineRoom,
  onClose,
}: RoomLobbySheetProps) {
  if (__MAIN_THREAD__) return null;

  const [mode, setMode] = useState<RoomLobbyMode>(initialMode);
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [openRooms, setOpenRooms] = useState<MonopolyRoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [activeRoom, setActiveRoom] = useState<MonopolyRoomSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [codeCopied, setCodeCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setErrorMsg('');
      setCodeCopied(false);
    } else {
      setActiveRoom(null);
      setRoomCodeInput('');
      setErrorMsg('');
    }
  }, [open, initialMode]);

  const loadOpenRooms = useCallback(async () => {
    'background only';
    setLoadingRooms(true);
    try {
      const list = await listMonopolyRooms(authToken, guestToken);
      setOpenRooms(list.filter((r) => r.status === 'waiting'));
    } catch {
      setOpenRooms([]);
    } finally {
      setLoadingRooms(false);
    }
  }, [authToken, guestToken]);

  useEffect(() => {
    if (!open || mode !== 'join' || activeRoom) return;
    void loadOpenRooms();
  }, [open, mode, activeRoom, loadOpenRooms]);

  // Poll waiting room every 3s while in lobby so joining players appear live
  useEffect(() => {
    if (!open || !activeRoom || activeRoom.status !== 'waiting') return;
    let cancelled = false;
    const timer = setInterval(() => {
      void getMonopolyRoom(activeRoom.id, authToken, guestToken)
        .then((fresh) => {
          if (cancelled) return;
          setActiveRoom(fresh);
          if (fresh.status === 'playing') {
            onLaunchOnlineRoom(fresh);
          }
        })
        .catch(() => {});
    }, 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [open, activeRoom, authToken, guestToken, onLaunchOnlineRoom]);

  const handleCreateRoom = useCallback(async () => {
    'background only';
    if (busy) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const created = await createMonopolyRoom(
        {
          mode: 'online_mixed',
          maxPlayers,
          botDifficulty,
          tokenId: selectedToken,
          rules,
        },
        authToken,
        guestToken,
      );
      setActiveRoom(created);
    } catch {
      setErrorMsg(t('minigame.roomErrorGeneric'));
    } finally {
      setBusy(false);
    }
  }, [busy, maxPlayers, botDifficulty, selectedToken, rules, authToken, guestToken, t]);

  const handleJoinByCode = useCallback(
    async (explicitCode?: string) => {
      'background only';
      if (busy) return;
      const target = (explicitCode ?? roomCodeInput).trim().toUpperCase();
      if (!target) {
        setErrorMsg(t('minigame.roomCodeRequired'));
        return;
      }
      setBusy(true);
      setErrorMsg('');
      try {
        const joined = await joinMonopolyRoom(target, selectedToken, authToken, guestToken);
        setActiveRoom(joined);
        if (joined.status === 'playing') {
          onLaunchOnlineRoom(joined);
        }
      } catch {
        setErrorMsg(t('minigame.roomErrorGeneric'));
      } finally {
        setBusy(false);
      }
    },
    [busy, roomCodeInput, selectedToken, authToken, guestToken, onLaunchOnlineRoom, t],
  );

  const handleStartRoom = useCallback(async () => {
    'background only';
    if (!activeRoom || busy) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const started = await startMonopolyRoom(
        activeRoom.id,
        authToken,
        guestToken,
        activeRoom.players.length < activeRoom.maxPlayers,
      );
      setActiveRoom(started);
      onLaunchOnlineRoom(started);
    } catch {
      setErrorMsg(t('minigame.roomErrorGeneric'));
    } finally {
      setBusy(false);
    }
  }, [activeRoom, busy, authToken, guestToken, onLaunchOnlineRoom, t]);

  const handleLeaveRoom = useCallback(async () => {
    'background only';
    if (activeRoom) {
      await leaveMonopolyRoom(activeRoom.id, authToken, guestToken).catch(() => {});
    }
    setActiveRoom(null);
    onClose();
  }, [activeRoom, authToken, guestToken, onClose]);

  const handleCopy = useCallback(async () => {
    'background only';
    if (!activeRoom) return;
    const ok = await onCopyCode(activeRoom.code);
    if (ok) {
      setCodeCopied(true);
      setTimeout(() => setCodeCopied(false), 1800);
    }
  }, [activeRoom, onCopyCode]);

  if (!open) return null;

  const isHost = Boolean(
    activeRoom &&
      (activeRoom.hostPlayerId === selfPlayerId ||
        activeRoom.players.some(
          (p) => p.isHost && (p.playerId === selfPlayerId || p.id === selfPlayerId),
        )),
  );

  return (
    <view className="minigame-lobby-overlay">
      <view
        className="minigame-lobby-backdrop"
        accessibility-element={true}
        accessibility-label={t('header.close')}
        accessibility-traits="button"
        bindtap={onClose}
      />

      <view className="minigame-lobby-sheet" catchtap={() => {}}>
        <view className="minigame-lobby-header">
          <text className="minigame-lobby-title" text-maxline="1">
            {activeRoom
              ? t('minigame.lobbyRoomTitle', { code: activeRoom.code })
              : mode === 'create'
                ? t('minigame.lobbyCreateTitle')
                : t('minigame.lobbyJoinTitle')}
          </text>
          <view
            className="minigame-icon-btn"
            accessibility-element={true}
            accessibility-label={t('header.close')}
            accessibility-traits="button"
            bindtap={onClose}
          >
            <NavIcon name="close" size={18} color="var(--color-01)" />
          </view>
        </view>

        {!!errorMsg && (
          <view className="status-banner status-banner--error">
            <text className="status-banner-text status-banner-text--error">{errorMsg}</text>
          </view>
        )}

        {activeRoom ? (
          <view className="minigame-lobby-body">
            <view className="minigame-code-banner">
              <view className="minigame-code-meta">
                <text className="minigame-config-label">{t('minigame.roomCodeLabel')}</text>
                <text className="minigame-code-value">{activeRoom.code}</text>
              </view>
              <view
                className="btn-outline minigame-copy-code-btn"
                accessibility-element={true}
                accessibility-label={t('minigame.copyCode')}
                accessibility-traits="button"
                bindtap={() => {
                  void handleCopy();
                }}
              >
                <NavIcon name="copy" size={15} color="var(--color-01)" />
                <text className="btn-outline-text">
                  {codeCopied ? t('minigame.codeCopied') : t('minigame.copyCode')}
                </text>
              </view>
            </view>

            <text className="minigame-config-label">
              {t('minigame.waitingPlayers', {
                current: activeRoom.players.length,
                max: activeRoom.maxPlayers,
              })}
            </text>

            <view className="minigame-room-players">
              {activeRoom.players.map((p) => (
                <view key={p.id || p.displayName} className="minigame-room-player-row">
                  <text className="minigame-room-player-name" text-maxline="1">
                    {p.displayName}
                  </text>
                  <view className="minigame-room-badges">
                    {p.isHost && (
                      <view className="minigame-role-pill minigame-role-pill--member">
                        <text className="minigame-role-pill-text minigame-role-pill-text--member">
                          {t('minigame.hostBadge')}
                        </text>
                      </view>
                    )}
                    {p.playerType === 'bot' && (
                      <view className="minigame-role-pill minigame-role-pill--guest">
                        <text className="minigame-role-pill-text minigame-role-pill-text--guest">
                          {t('minigame.botBadge')}
                        </text>
                      </view>
                    )}
                  </view>
                </view>
              ))}
            </view>

            <text className="muted-text minigame-lobby-hint">
              {t('minigame.fillWithBotsHint')}
            </text>

            <view className="minigame-lobby-actions">
              {activeRoom.status === 'playing' ? (
                <view
                  className="btn-primary"
                  bindtap={() => onLaunchOnlineRoom(activeRoom)}
                >
                  <text className="btn-primary-text">{t('minigame.openBoardBtn')}</text>
                </view>
              ) : isHost ? (
                <view
                  className={busy ? 'btn-primary btn-primary--disabled' : 'btn-primary'}
                  bindtap={() => {
                    void handleStartRoom();
                  }}
                >
                  <text className="btn-primary-text">{t('minigame.startMatchBtn')}</text>
                </view>
              ) : null}

              <view
                className="btn-danger"
                bindtap={() => {
                  void handleLeaveRoom();
                }}
              >
                <text className="btn-danger-text">{t('minigame.leaveRoomBtn')}</text>
              </view>
            </view>
          </view>
        ) : (
          <view className="minigame-lobby-body">
            <view className="minigame-seg-row">
              <view
                className={
                  mode === 'create'
                    ? 'minigame-seg-btn minigame-seg-btn--active'
                    : 'minigame-seg-btn'
                }
                bindtap={() => setMode('create')}
              >
                <text
                  className={
                    mode === 'create'
                      ? 'minigame-seg-text minigame-seg-text--active'
                      : 'minigame-seg-text'
                  }
                >
                  {t('minigame.createRoomBtn')}
                </text>
              </view>
              <view
                className={
                  mode === 'join'
                    ? 'minigame-seg-btn minigame-seg-btn--active'
                    : 'minigame-seg-btn'
                }
                bindtap={() => setMode('join')}
              >
                <text
                  className={
                    mode === 'join'
                      ? 'minigame-seg-text minigame-seg-text--active'
                      : 'minigame-seg-text'
                  }
                >
                  {t('minigame.joinRoomBtn')}
                </text>
              </view>
            </view>

            {mode === 'create' ? (
              <view className="minigame-lobby-create-pane">
                {onApplyPreset && (
                  <view className="minigame-config-block">
                    <text className="minigame-config-label">{t('minigame.presetLabel')}</text>
                    <view className="minigame-identity-actions">
                      {LOBBY_PRESETS.map((preset) => {
                        const active = isLobbyPresetActive(ruleMode, rules, preset.id);
                        const label = t(preset.labelKey);
                        return (
                          <view
                            key={preset.id}
                            className={
                              active
                                ? 'minigame-toggle-pill minigame-toggle-pill--on'
                                : 'minigame-toggle-pill'
                            }
                            accessibility-element={true}
                            accessibility-label={label}
                            accessibility-traits={active ? 'selected' : 'button'}
                            bindtap={() => onApplyPreset(preset.id)}
                          >
                            <text
                              className={
                                active
                                  ? 'minigame-toggle-text minigame-toggle-text--on'
                                  : 'minigame-toggle-text'
                              }
                            >
                              {label}
                            </text>
                          </view>
                        );
                      })}
                    </view>
                  </view>
                )}
                <text className="muted-text minigame-lobby-hint">
                  {t('minigame.playersCountValue', { count: maxPlayers })} ·{' '}
                  {t('minigame.fillWithBotsHint')}
                </text>
                <view
                  className={busy ? 'btn-primary btn-primary--disabled' : 'btn-primary'}
                  bindtap={() => {
                    void handleCreateRoom();
                  }}
                >
                  <text className="btn-primary-text">
                    {busy ? t('minigame.creatingRoom') : t('minigame.createAction')}
                  </text>
                </view>
              </view>
            ) : (
              <view className="minigame-lobby-join-pane">
                <LynxInput
                  label={t('minigame.roomCodeLabel')}
                  placeholder={t('minigame.roomCodePlaceholder')}
                  value={roomCodeInput}
                  onChange={setRoomCodeInput}
                  confirmType="done"
                  onConfirm={() => {
                    void handleJoinByCode();
                  }}
                />
                <view
                  className={busy ? 'btn-primary btn-primary--disabled' : 'btn-primary'}
                  bindtap={() => {
                    void handleJoinByCode();
                  }}
                >
                  <text className="btn-primary-text">
                    {busy ? t('minigame.joiningRoom') : t('minigame.joinAction')}
                  </text>
                </view>

                <text className="minigame-config-label">{t('minigame.openRoomsHeading')}</text>
                {loadingRooms ? (
                  <text className="muted-text">{t('common.loading')}</text>
                ) : openRooms.length === 0 ? (
                  <text className="muted-text">{t('minigame.noOpenRooms')}</text>
                ) : (
                  <scroll-view className="minigame-open-rooms-scroll" scroll-orientation="vertical">
                    <view className="minigame-open-rooms-list">
                      {openRooms.map((room) => (
                        <view key={room.id} className="minigame-open-room-row">
                          <view className="minigame-open-room-info">
                            <text className="minigame-open-room-code" text-maxline="1">
                              #{room.code}
                            </text>
                            <text className="minigame-open-room-meta" text-maxline="1">
                              {room.players.length}/{room.maxPlayers}
                            </text>
                          </view>
                          <view
                            className="btn-outline minigame-join-small-btn"
                            bindtap={() => {
                              void handleJoinByCode(room.code);
                            }}
                          >
                            <text className="btn-outline-text">{t('minigame.joinAction')}</text>
                          </view>
                        </view>
                      ))}
                    </view>
                  </scroll-view>
                )}
              </view>
            )}
          </view>
        )}
      </view>
    </view>
  );
});
