import { memo, useCallback, useEffect, useState } from '@lynx-js/react';

import {
  UNO_AVATAR_OPTIONS,
  UNO_MODE_OPTIONS,
  UNO_TABLE_THEME_OPTIONS,
  createUnoRoom,
  getUnoRoom,
  joinUnoRoom,
  leaveUnoRoom,
  listUnoRooms,
  startUnoRoom,
  updateUnoRoomConfig,
  type UnoAiDifficulty,
  type UnoAvatarId,
  type UnoGameMode,
  type UnoRoomSummary,
  type UnoRulesConfig,
  type UnoTableThemeId,
  type UnoTargetScore,
  type UnoTurnTimeoutSec,
} from '../../api/unoMinigame';
import { LynxInput } from '../../components/LynxInput';
import { NavIcon } from '../../components/NavIcons';
import type { LanguageCode } from '../../types/models';
import type { TranslateFn } from '../../utils/time';

export type UnoLobbySheetMode = 'create' | 'join';

export interface UnoLobbySheetProps {
  open: boolean;
  initialMode: UnoLobbySheetMode;
  t: TranslateFn;
  locale: LanguageCode;
  authToken: string | null;
  guestToken: string | null;
  selfPlayerId: string;
  mode: UnoGameMode;
  rules: UnoRulesConfig;
  maxPlayers: 2 | 3 | 4;
  targetScore: UnoTargetScore;
  turnTimeoutSec: UnoTurnTimeoutSec;
  aiDifficulty: UnoAiDifficulty;
  tableTheme: UnoTableThemeId;
  avatarId: UnoAvatarId;
  onCopyCode: (code: string) => Promise<boolean>;
  onLaunchOnlineRoom: (room: UnoRoomSummary) => void;
  onClose: () => void;
}

function getModeName(mode: UnoGameMode, locale: LanguageCode): string {
  const m = UNO_MODE_OPTIONS.find((item) => item.id === mode);
  if (!m) return mode;
  return locale === 'en' ? m.nameEn : locale === 'ja' ? m.nameJa : m.nameVi;
}

function getAvatarName(avatarId: UnoAvatarId, locale: LanguageCode): string {
  const av = UNO_AVATAR_OPTIONS.find((item) => item.id === avatarId);
  if (!av) return avatarId;
  return locale === 'en' ? av.nameEn : locale === 'ja' ? av.nameJa : av.nameVi;
}

function getThemeName(themeId: UnoTableThemeId, locale: LanguageCode): string {
  const th = UNO_TABLE_THEME_OPTIONS.find((item) => item.id === themeId);
  if (!th) return themeId;
  return locale === 'en' ? th.nameEn : locale === 'ja' ? th.nameJa : th.nameVi;
}

function summarizeActiveRules(rules: UnoRulesConfig, t: TranslateFn): string[] {
  const tags: string[] = [];
  if (rules.stackDraw2) tags.push(t('minigame.uno.ruleStackDraw2'));
  if (rules.stackDraw4) tags.push(t('minigame.uno.ruleStackDraw4'));
  if (rules.sevenZeroSwap) tags.push(t('minigame.uno.ruleSevenZero'));
  if (rules.jumpIn) tags.push(t('minigame.uno.ruleJumpIn'));
  if (rules.drawUntilPlayable) tags.push(t('minigame.uno.ruleDrawUntilPlayable'));
  if (rules.wild4Challenge) tags.push(t('minigame.uno.ruleWild4Challenge'));
  if (rules.forcePlay) tags.push(t('minigame.uno.ruleForcePlay'));
  if (rules.mercyLimit > 0) tags.push(`KO ${rules.mercyLimit}`);
  return tags;
}

export const UnoLobbySheet = memo(function UnoLobbySheet({
  open,
  initialMode,
  t,
  locale,
  authToken,
  guestToken,
  selfPlayerId,
  mode: gameMode,
  rules,
  maxPlayers,
  targetScore,
  turnTimeoutSec,
  aiDifficulty,
  tableTheme,
  avatarId,
  onCopyCode,
  onLaunchOnlineRoom,
  onClose,
}: UnoLobbySheetProps) {
  if (__MAIN_THREAD__) return null;

  const [sheetMode, setSheetMode] = useState<UnoLobbySheetMode>(initialMode);
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [openRooms, setOpenRooms] = useState<UnoRoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [activeRoom, setActiveRoom] = useState<UnoRoomSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [codeCopied, setCodeCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setSheetMode(initialMode);
      setErrorMsg('');
      setInfoMsg('');
      setCodeCopied(false);
    } else {
      setActiveRoom(null);
      setRoomCodeInput('');
      setErrorMsg('');
      setInfoMsg('');
    }
  }, [open, initialMode]);

  const loadOpenRooms = useCallback(async () => {
    'background only';
    setLoadingRooms(true);
    try {
      const list = await listUnoRooms(authToken, guestToken);
      setOpenRooms(list.filter((r) => r.status === 'waiting'));
    } catch {
      setOpenRooms([]);
    } finally {
      setLoadingRooms(false);
    }
  }, [authToken, guestToken]);

  useEffect(() => {
    if (!open || sheetMode !== 'join' || activeRoom) return;
    void loadOpenRooms();
  }, [open, sheetMode, activeRoom, loadOpenRooms]);

  useEffect(() => {
    if (!open || !activeRoom || activeRoom.status !== 'waiting') return;
    let cancelled = false;
    const timer = setInterval(() => {
      void getUnoRoom(activeRoom.id, authToken, guestToken)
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
      const created = await createUnoRoom(
        {
          mode: gameMode,
          rules,
          maxPlayers,
          tableTheme,
          avatarId,
          isSoloAi: false,
          aiDifficulty,
          targetScore,
          turnTimeoutSec,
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
  }, [
    busy,
    gameMode,
    rules,
    maxPlayers,
    tableTheme,
    avatarId,
    aiDifficulty,
    targetScore,
    turnTimeoutSec,
    authToken,
    guestToken,
    t,
  ]);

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
        const joined = await joinUnoRoom(target, { avatarId }, authToken, guestToken);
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
    [busy, roomCodeInput, avatarId, authToken, guestToken, onLaunchOnlineRoom, t],
  );

  const handleSyncAvatar = useCallback(async () => {
    'background only';
    if (!activeRoom || busy) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const updated = await updateUnoRoomConfig(
        activeRoom.id,
        { avatarId, tableTheme },
        authToken,
        guestToken,
      );
      setActiveRoom(updated);
      setInfoMsg(t('minigame.uno.avatarUpdated'));
    } catch {
      setErrorMsg(t('minigame.roomErrorGeneric'));
    } finally {
      setBusy(false);
    }
  }, [activeRoom, busy, avatarId, tableTheme, authToken, guestToken, t]);

  const handleStartRoom = useCallback(async () => {
    'background only';
    if (!activeRoom || busy) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const started = await startUnoRoom(activeRoom.id, authToken, guestToken, true);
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
      await leaveUnoRoom(activeRoom.id, authToken, guestToken).catch(() => {});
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
  const roomRulesTags = activeRoom ? summarizeActiveRules(activeRoom.rules, t) : [];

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
              ? t('minigame.uno.lobbyRoomTitle', { code: activeRoom.code })
              : sheetMode === 'create'
                ? t('minigame.uno.lobbyCreateTitle')
                : t('minigame.uno.lobbyJoinTitle')}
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
        {!!infoMsg && (
          <view className="status-banner status-banner--success">
            <text className="status-banner-text status-banner-text--success">{infoMsg}</text>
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

            <view className="uno-lobby-rules-box">
              <text className="minigame-config-label">
                {`${getModeName(activeRoom.mode, locale)} | ${getThemeName(
                  activeRoom.tableTheme,
                  locale,
                )} | ${
                  activeRoom.targetScore === 0
                    ? t('minigame.uno.targetSingleRound')
                    : t('minigame.uno.targetScorePts', { pts: activeRoom.targetScore })
                }`}
              </text>
              {roomRulesTags.length > 0 && (
                <view className="uno-lobby-rules-pills">
                  {roomRulesTags.map((tag) => (
                    <view key={tag} className="uno-lobby-rule-tag">
                      <text className="uno-lobby-rule-tag-text">{tag}</text>
                    </view>
                  ))}
                </view>
              )}
            </view>

            <text className="minigame-config-label">
              {t('minigame.waitingPlayers', {
                current: activeRoom.players.length,
                max: activeRoom.maxPlayers,
              })}
            </text>

            <view className="minigame-room-players">
              {activeRoom.players.map((p, idx) => (
                <view key={p.id || `seat-${idx}`} className="minigame-room-player-row">
                  <view className="uno-lobby-player-meta">
                    <text className="minigame-room-player-name" text-maxline="1">
                      {p.displayName}
                    </text>
                    <text className="uno-lobby-player-sub" text-maxline="1">
                      {`${t('minigame.uno.seatLabel', { seat: p.seatIndex + 1 })} | ${getAvatarName(
                        p.avatarId,
                        locale,
                      )}`}
                    </text>
                  </view>
                  <view className="minigame-room-badges">
                    {p.isHost && (
                      <view className="minigame-role-pill minigame-role-pill--member">
                        <text className="minigame-role-pill-text minigame-role-pill-text--member">
                          {t('minigame.hostBadge')}
                        </text>
                      </view>
                    )}
                    {p.isAi && (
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
              {t('minigame.uno.fillAiHint')}
            </text>

            <view className="minigame-lobby-actions">
              <view
                className="btn-outline"
                bindtap={() => {
                  void handleSyncAvatar();
                }}
              >
                <text className="btn-outline-text">{t('minigame.uno.updateAvatar')}</text>
              </view>

              {activeRoom.status === 'playing' ? (
                <view
                  className="btn-primary uno-play-primary"
                  bindtap={() => onLaunchOnlineRoom(activeRoom)}
                >
                  <text className="btn-primary-text">{t('minigame.uno.enterTableBtn')}</text>
                </view>
              ) : isHost ? (
                <view
                  className={
                    busy
                      ? 'btn-primary uno-play-primary btn-primary--disabled'
                      : 'btn-primary uno-play-primary'
                  }
                  bindtap={() => { void handleStartRoom(); }}
                >
                  <text className="btn-primary-text">{t('minigame.uno.startMatchBtn')}</text>
                </view>
              ) : null}

              <view className="btn-danger" bindtap={() => { void handleLeaveRoom(); }}>
                <text className="btn-danger-text">{t('minigame.leaveRoomBtn')}</text>
              </view>
            </view>
          </view>
        ) : (
          <view className="minigame-lobby-body">
            <view className="minigame-seg-row">
              {(['create', 'join'] as const).map((tab) => (
                <view
                  key={tab}
                  className={
                    sheetMode === tab ? 'minigame-seg-btn uno-seg-btn--active' : 'minigame-seg-btn'
                  }
                  bindtap={() => setSheetMode(tab)}
                >
                  <text
                    className={
                      sheetMode === tab
                        ? 'minigame-seg-text uno-seg-text--active'
                        : 'minigame-seg-text'
                    }
                  >
                    {tab === 'create' ? t('minigame.createRoomBtn') : t('minigame.joinRoomBtn')}
                  </text>
                </view>
              ))}
            </view>

            {sheetMode === 'create' ? (
              <view className="minigame-lobby-create-pane">
                <text className="muted-text minigame-lobby-hint">
                  {`${getModeName(gameMode, locale)} | ${getThemeName(
                    tableTheme,
                    locale,
                  )} | ${t('minigame.uno.playersValue', { count: maxPlayers })}`}
                </text>
                <view
                  className={
                    busy
                      ? 'btn-primary uno-play-primary btn-primary--disabled'
                      : 'btn-primary uno-play-primary'
                  }
                  bindtap={() => { void handleCreateRoom(); }}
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
                  onConfirm={() => { void handleJoinByCode(); }}
                />
                <view
                  className={
                    busy
                      ? 'btn-primary uno-play-primary btn-primary--disabled'
                      : 'btn-primary uno-play-primary'
                  }
                  bindtap={() => { void handleJoinByCode(); }}
                >
                  <text className="btn-primary-text">
                    {busy ? t('minigame.joiningRoom') : t('minigame.joinAction')}
                  </text>
                </view>

                <text className="minigame-config-label">{t('minigame.openRoomsHeading')}</text>
                {loadingRooms ? (
                  <text className="muted-text">{t('common.loading')}</text>
                ) : openRooms.length === 0 ? (
                  <text className="muted-text">{t('minigame.uno.noOpenRooms')}</text>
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
                              {`${getModeName(room.mode, locale)} | ${room.players.length}/${room.maxPlayers}`}
                            </text>
                          </view>
                          <view
                            className="btn-outline minigame-join-small-btn"
                            bindtap={() => { void handleJoinByCode(room.code); }}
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
