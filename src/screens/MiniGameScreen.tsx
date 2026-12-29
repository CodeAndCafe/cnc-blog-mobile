import { useCallback, useEffect, useRef, useState } from '@lynx-js/react';

import {
  MONOPOLY_RULE_PRESETS,
  claimGuestSessionToAccount,
  createFallbackGuestProfile,
  createMonopolyRoom,
  ensureGuestSession,
  getMonopolyLeaderboard,
  hydrateStoredGuestSession,
  openMonopolyOverlay,
  readLocalMonopolyStats,
  readStoredGuestProfile,
  readStoredGuestToken,
  recordLocalMonopolyResult,
  startMonopolyRoom,
  subscribeMinigameHostEvents,
  updateGuestNickname,
  type LocalMonopolyStats,
  type MiniGameGuestProfile,
  type MiniGameLeaderboardEntry,
  type MonopolyBotDifficulty,
  type MonopolyLeaderboardFilter,
  type MonopolyLeaderboardRuleFilter,
  type MonopolyLeaderboardSort,
  type MonopolyRoomSummary,
  type MonopolyRuleMode,
  type MonopolyRulePresetId,
  type MonopolyRulesConfig,
  type MonopolyTokenId,
  type MonopolyTurnLimit,
} from '../api/minigames';
import { LynxInput } from '../components/LynxInput';
import { NavIcon } from '../components/NavIcons';
import { useSuppressSnowfallOnSurface } from '../lib/snowfallSurface';
import { useAuth, useNavigation, useThemeLocale } from '../store/AppContext';
import { GunnyHubCard } from './minigame/GunnyHubCard';
import { GunnyLeaderboardSection } from './minigame/GunnyLeaderboardSection';
import { GunnyLobbySheet } from './minigame/GunnyLobbySheet';
import { LeaderboardSection } from './minigame/LeaderboardSection';
import { MiniGameHubCard } from './minigame/MiniGameHubCard';
import { RoomLobbySheet, type RoomLobbyMode } from './minigame/RoomLobbySheet';
import { useGunnyHubState } from './minigame/useGunnyHubState';
import './minigame/MiniGameScreen.scss';
import './minigame/GunnyHub.scss';

function getAvatarInitials(name: string): string {
  const clean = name.trim();
  if (!clean) return 'TP';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export function MiniGameScreen() {
  if (__MAIN_THREAD__) return null;
  useSuppressSnowfallOnSurface('minigame');

  const { t, locale, theme, themePreset } = useThemeLocale();
  const auth = useAuth();
  const { navigateAuth, registerBackHandler, copyTextToClipboard } = useNavigation();

  const [guestProfile, setGuestProfile] = useState<MiniGameGuestProfile | null>(() =>
    auth.isLoggedIn ? null : readStoredGuestProfile() ?? createFallbackGuestProfile(),
  );
  const [hasClaimableGuest, setHasClaimableGuest] = useState<boolean>(() =>
    Boolean(auth.isLoggedIn && readStoredGuestToken()),
  );
  const [editingGuestName, setEditingGuestName] = useState(false);
  const [guestNameDraft, setGuestNameDraft] = useState('');
  const [savingGuestName, setSavingGuestName] = useState(false);
  const [claimingGuest, setClaimingGuest] = useState(false);
  const [statusNote, setStatusNote] = useState<{ text: string; isError?: boolean } | null>(null);

  const [selectedToken, setSelectedToken] = useState<MonopolyTokenId>('nonla');
  const [playerCount, setPlayerCount] = useState<number>(4);
  const [botDifficulty, setBotDifficulty] = useState<MonopolyBotDifficulty>('medium');
  const [ruleMode, setRuleMode] = useState<MonopolyRuleMode>('official');
  const [houseRules, setHouseRules] = useState<MonopolyRulesConfig>({
    ...MONOPOLY_RULE_PRESETS.classic_vn,
  });
  const [launching, setLaunching] = useState(false);

  const [lbFilter, setLbFilter] = useState<MonopolyLeaderboardFilter>('all');
  const [lbRuleMode, setLbRuleMode] = useState<MonopolyLeaderboardRuleFilter>('official');
  const [lbSort, setLbSort] = useState<MonopolyLeaderboardSort>('elo');
  const [lbEntries, setLbEntries] = useState<MiniGameLeaderboardEntry[]>([]);
  const [lbMyEntry, setLbMyEntry] = useState<MiniGameLeaderboardEntry | null>(null);
  const [lbLoading, setLbLoading] = useState(false);
  const [lbError, setLbError] = useState<string | null>(null);
  const [localStats, setLocalStats] = useState<LocalMonopolyStats>(() => readLocalMonopolyStats());

  const [lobbyOpen, setLobbyOpen] = useState(false);
  const [lobbyMode, setLobbyMode] = useState<RoomLobbyMode>('create');
  const [activeGame, setActiveGame] = useState<'monopoly' | 'gunny'>('monopoly');

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Hydrate & ensure guest session for guests, or detect claimable guest token for members
  useEffect(() => {
    'background only';
    let cancelled = false;
    void (async () => {
      const stored = await hydrateStoredGuestSession();
      if (cancelled) return;
      if (auth.isLoggedIn) {
        setHasClaimableGuest(Boolean(stored.token));
        return;
      }
      setHasClaimableGuest(false);
      if (stored.profile) {
        setGuestProfile(stored.profile);
      }
      const ensured = await ensureGuestSession(stored.profile?.displayName, stored.token);
      if (!cancelled && mountedRef.current) {
        setGuestProfile(ensured);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [auth.isLoggedIn]);

  const effectiveGuestToken = auth.isLoggedIn ? null : guestProfile?.guestToken || readStoredGuestToken();

  const selfDisplayName = auth.isLoggedIn
    ? auth.user?.fullName?.trim() || auth.user?.username?.trim() || t('minigame.memberBadge')
    : guestProfile?.displayName || t('minigame.guestBadge');

  const selfPlayerId = auth.isLoggedIn
    ? auth.userId || auth.user?.id || 'member-self'
    : guestProfile?.id || 'guest-self';

  const gunny = useGunnyHubState({
    active: activeGame === 'gunny',
    mountedRef,
    isLoggedIn: auth.isLoggedIn,
    authToken: auth.token,
    effectiveGuestToken,
    guestProfile,
    setGuestProfile,
    selfDisplayName,
    selfPlayerId,
    locale,
    theme,
    themePreset,
    t,
    setStatusNote,
  });

  const fetchLeaderboard = useCallback(async () => {
    'background only';
    setLbLoading(true);
    setLbError(null);
    try {
      const res = await getMonopolyLeaderboard({
        filter: lbFilter,
        ruleMode: lbRuleMode,
        sort: lbSort,
        limit: 25,
        authToken: auth.token,
        guestToken: effectiveGuestToken,
      });
      if (!mountedRef.current) return;
      setLbEntries(res.entries);
      setLbMyEntry(res.myEntry);
    } catch (err) {
      if (!mountedRef.current) return;
      setLbError(err instanceof Error ? err.message : 'leaderboard_error');
    } finally {
      if (mountedRef.current) {
        setLbLoading(false);
      }
    }
  }, [lbFilter, lbRuleMode, lbSort, auth.token, effectiveGuestToken]);

  useEffect(() => {
    void fetchLeaderboard();
  }, [fetchLeaderboard]);

  // Listen for Monopoly & Gunny overlay close / match completion events from host shell
  useEffect(() => {
    'background only';
    return subscribeMinigameHostEvents({
      onClosed: (payload) => {
        if (payload?.game === 'gunny') {
          gunny.handleClosedEvent();
          return;
        }
        setLocalStats(readLocalMonopolyStats());
        void fetchLeaderboard();
      },
      onScoreUpdated: (evt) => {
        if (evt.game === 'gunny') {
          gunny.handleScoreEvent(evt);
          return;
        }
        const updated = recordLocalMonopolyResult(evt);
        setLocalStats(updated);
        void fetchLeaderboard();
      },
    });
  }, [fetchLeaderboard, gunny.handleClosedEvent, gunny.handleScoreEvent]);

  // Register Android back button when lobby sheet is open
  useEffect(() => {
    if (!lobbyOpen && !gunny.lobbyOpen) return;
    return registerBackHandler('minigame-lobby-sheet', 45, () => {
      setLobbyOpen(false);
      gunny.setLobbyOpen(false);
      return true;
    });
  }, [lobbyOpen, gunny.lobbyOpen, gunny.setLobbyOpen, registerBackHandler]);

  const activeRules: MonopolyRulesConfig =
    ruleMode === 'official'
      ? { ...MONOPOLY_RULE_PRESETS.official }
      : houseRules;

  const handleApplyRulePreset = useCallback((presetId: MonopolyRulePresetId) => {
    if (presetId === 'official') {
      setRuleMode('official');
      return;
    }
    setRuleMode('house');
    setHouseRules({ ...MONOPOLY_RULE_PRESETS[presetId] });
  }, []);

  const handleToggleRuleFlag = useCallback(
    (
      key:
        | 'freeParkingPot'
        | 'doubleGoSalary'
        | 'incomeTaxChoice'
        | 'noRentInJail'
        | 'skipAuctionOnDecline'
        | 'vietnamQuickWin',
    ) => {
      setRuleMode('house');
      setHouseRules((prev) => ({ ...prev, [key]: !prev[key] }));
    },
    [],
  );

  const handleSelectTurnLimit = useCallback((limit: MonopolyTurnLimit) => {
    setRuleMode('house');
    setHouseRules((prev) => ({ ...prev, turnLimit: limit }));
  }, []);

  const handleStartEditGuestName = useCallback(() => {
    setGuestNameDraft(guestProfile?.displayName || '');
    setEditingGuestName(true);
  }, [guestProfile?.displayName]);

  const handleSaveGuestName = useCallback(async () => {
    'background only';
    if (savingGuestName) return;
    const trimmed = guestNameDraft.trim();
    if (!trimmed) {
      setEditingGuestName(false);
      return;
    }
    setSavingGuestName(true);
    try {
      const updated = await updateGuestNickname(trimmed, effectiveGuestToken);
      if (mountedRef.current) {
        setGuestProfile(updated);
        setEditingGuestName(false);
      }
    } finally {
      if (mountedRef.current) {
        setSavingGuestName(false);
      }
    }
  }, [savingGuestName, guestNameDraft, effectiveGuestToken]);

  const handleClaimGuestStats = useCallback(async () => {
    'background only';
    if (claimingGuest || !auth.token) return;
    setClaimingGuest(true);
    setStatusNote(null);
    try {
      const res = await claimGuestSessionToAccount(auth.token, readStoredGuestToken());
      if (mountedRef.current && res.claimed) {
        setHasClaimableGuest(false);
        setStatusNote({ text: t('minigame.claimedSuccess') });
        void fetchLeaderboard();
      }
    } catch {
      if (mountedRef.current) {
        setStatusNote({ text: t('minigame.roomErrorGeneric'), isError: true });
      }
    } finally {
      if (mountedRef.current) {
        setClaimingGuest(false);
      }
    }
  }, [claimingGuest, auth.token, t, fetchLeaderboard]);

  const handlePlaySoloAi = useCallback(async () => {
    'background only';
    if (launching) return;
    setLaunching(true);
    setStatusNote(null);
    try {
      let currentGuest = guestProfile;
      if (!auth.isLoggedIn && !currentGuest) {
        currentGuest = await ensureGuestSession();
        if (mountedRef.current) setGuestProfile(currentGuest);
      }

      const activeGuestToken = auth.isLoggedIn ? null : currentGuest?.guestToken || null;
      let startedRoom: MonopolyRoomSummary | null = null;
      try {
        const created = await createMonopolyRoom(
          {
            mode: 'solo_ai',
            maxPlayers: playerCount,
            botCount: Math.max(1, playerCount - 1),
            botDifficulty,
            tokenId: selectedToken,
            rules: activeRules,
          },
          auth.token,
          activeGuestToken,
        );
        startedRoom =
          created.status === 'playing' && created.gameState
            ? created
            : await startMonopolyRoom(created.id, auth.token, activeGuestToken, true);
      } catch {
        // Offline or server unavailable -> launch seamlessly in 100%-parity local tabletop mode!
        startedRoom = null;
      }

      const launchRes = await openMonopolyOverlay({
        mode: 'solo_ai',
        ...(startedRoom ? { roomId: startedRoom.id, roomCode: startedRoom.code } : {}),
        authToken: auth.token,
        guestToken: activeGuestToken,
        playerType: auth.isLoggedIn ? 'user' : 'guest',
        playerId: selfPlayerId,
        playerName: selfDisplayName,
        avatarUrl: auth.isLoggedIn ? auth.user?.avatarImageUrl ?? null : null,
        avatarSeed: auth.isLoggedIn ? null : currentGuest?.avatarSeed ?? null,
        tokenId: selectedToken,
        maxPlayers: playerCount,
        botDifficulty,
        rules: activeRules,
        locale,
        theme,
        themePreset,
        initialGameState: startedRoom?.gameState ?? null,
      });

      if (!mountedRef.current) return;
      if (!launchRes.ok) {
        setStatusNote({ text: t('minigame.overlayUnavailable'), isError: true });
      } else if (!startedRoom) {
        setStatusNote({ text: t('minigame.offlineFallbackNote') });
      }
    } finally {
      if (mountedRef.current) {
        setLaunching(false);
      }
    }
  }, [
    launching,
    guestProfile,
    auth.isLoggedIn,
    auth.token,
    auth.user?.avatarImageUrl,
    playerCount,
    botDifficulty,
    selectedToken,
    activeRules,
    selfPlayerId,
    selfDisplayName,
    locale,
    theme,
    themePreset,
    t,
  ]);

  const handleLaunchOnlineRoom = useCallback(
    async (room: MonopolyRoomSummary) => {
      'background only';
      setLobbyOpen(false);
      const launchRes = await openMonopolyOverlay({
        mode: room.mode,
        roomId: room.id,
        roomCode: room.code,
        authToken: auth.token,
        guestToken: effectiveGuestToken,
        playerType: auth.isLoggedIn ? 'user' : 'guest',
        playerId: selfPlayerId,
        playerName: selfDisplayName,
        avatarUrl: auth.isLoggedIn ? auth.user?.avatarImageUrl ?? null : null,
        avatarSeed: auth.isLoggedIn ? null : guestProfile?.avatarSeed ?? null,
        tokenId: selectedToken,
        maxPlayers: room.maxPlayers,
        botDifficulty: room.botDifficulty,
        rules: room.rules,
        locale,
        theme,
        themePreset,
        initialGameState: room.gameState,
      });
      if (!launchRes.ok && mountedRef.current) {
        setStatusNote({ text: t('minigame.overlayUnavailable'), isError: true });
      }
    },
    [
      auth.token,
      auth.isLoggedIn,
      auth.user?.avatarImageUrl,
      effectiveGuestToken,
      selfPlayerId,
      selfDisplayName,
      guestProfile?.avatarSeed,
      selectedToken,
      locale,
      theme,
      themePreset,
      t,
    ],
  );

  return (
    <>
      <scroll-view className="screen-scroll" scroll-orientation="vertical">
        <view className="screen-container minigame-screen">
          {/* Player Identity Pill (Registered Member OR Guest with inline rename) */}
          <view className="card-surface minigame-identity-card">
            <view className="minigame-identity-top">
              <view className="minigame-identity-left">
                <view className="minigame-avatar-circle">
                  {auth.isLoggedIn && auth.user?.avatarImageUrl ? (
                    <image
                      className="minigame-avatar-img"
                      src={auth.user.avatarImageUrl}
                      mode="aspectFill"
                    />
                  ) : (
                    <text className="minigame-avatar-initials">
                      {getAvatarInitials(selfDisplayName)}
                    </text>
                  )}
                </view>
                <view className="minigame-identity-meta">
                  <view className="minigame-identity-name-row">
                    <text className="minigame-identity-name" text-maxline="1">
                      {selfDisplayName}
                    </text>
                    <view
                      className={
                        auth.isLoggedIn
                          ? 'minigame-role-pill minigame-role-pill--member'
                          : 'minigame-role-pill minigame-role-pill--guest'
                      }
                    >
                      <text
                        className={
                          auth.isLoggedIn
                            ? 'minigame-role-pill-text minigame-role-pill-text--member'
                            : 'minigame-role-pill-text minigame-role-pill-text--guest'
                        }
                      >
                        {auth.isLoggedIn ? t('minigame.memberBadge') : t('minigame.guestBadge')}
                      </text>
                    </view>
                  </view>
                  <text className="minigame-identity-sub" text-maxline="1">
                    {auth.isLoggedIn
                      ? `@${auth.user?.username || 'member'}`
                      : t('minigame.guestWelcome')}
                  </text>
                </view>
              </view>
            </view>

            {!auth.isLoggedIn && editingGuestName ? (
              <view className="minigame-rename-row">
                <LynxInput
                  label={t('minigame.guestNameLabel')}
                  placeholder={t('minigame.guestNamePlaceholder')}
                  value={guestNameDraft}
                  onChange={setGuestNameDraft}
                  confirmType="done"
                  onConfirm={() => {
                    void handleSaveGuestName();
                  }}
                />
                <view className="minigame-rename-actions">
                  <view
                    className={
                      savingGuestName
                        ? 'btn-primary btn-primary--disabled'
                        : 'btn-primary'
                    }
                    bindtap={() => {
                      void handleSaveGuestName();
                    }}
                  >
                    <text className="btn-primary-text">
                      {savingGuestName ? t('minigame.savingName') : t('minigame.saveName')}
                    </text>
                  </view>
                  <view
                    className="btn-outline"
                    bindtap={() => setEditingGuestName(false)}
                  >
                    <text className="btn-outline-text">{t('common.cancel')}</text>
                  </view>
                </view>
              </view>
            ) : (
              <view className="minigame-identity-actions">
                {!auth.isLoggedIn ? (
                  <>
                    <view
                      className="minigame-mini-btn"
                      accessibility-element={true}
                      accessibility-label={t('minigame.editName')}
                      accessibility-traits="button"
                      bindtap={handleStartEditGuestName}
                    >
                      <NavIcon name="edit" size={14} color="var(--color-01)" />
                      <text className="minigame-mini-btn-text">{t('minigame.editName')}</text>
                    </view>
                    <view
                      className="minigame-mini-btn minigame-mini-btn--accent"
                      accessibility-element={true}
                      accessibility-label={t('minigame.signInToClaim')}
                      accessibility-traits="button"
                      bindtap={() => navigateAuth('login')}
                    >
                      <NavIcon name="account" size={14} color="var(--accent-ink)" />
                      <text className="minigame-mini-btn-text minigame-mini-btn-text--accent">
                        {t('minigame.signInToClaim')}
                      </text>
                    </view>
                  </>
                ) : hasClaimableGuest ? (
                  <view
                    className="minigame-mini-btn minigame-mini-btn--accent"
                    accessibility-element={true}
                    accessibility-label={t('minigame.claimGuestStats')}
                    accessibility-traits="button"
                    bindtap={() => {
                      void handleClaimGuestStats();
                    }}
                  >
                    <NavIcon name="trophy" size={14} color="var(--accent-ink)" />
                    <text className="minigame-mini-btn-text minigame-mini-btn-text--accent">
                      {claimingGuest ? t('minigame.claimingStats') : t('minigame.claimGuestStats')}
                    </text>
                  </view>
                ) : null}
              </view>
            )}
          </view>

          {/* 2-Game Switcher Strip: Ai Là Tỷ Phú? | Gunny II */}
          <view className="minigame-game-switcher">
            <view
              className={
                activeGame === 'monopoly'
                  ? 'minigame-game-tab minigame-game-tab--active'
                  : 'minigame-game-tab'
              }
              accessibility-element={true}
              accessibility-label={t('minigame.switchMonopoly')}
              accessibility-traits={activeGame === 'monopoly' ? 'selected' : 'button'}
              bindtap={() => {
                setActiveGame('monopoly');
                setStatusNote(null);
              }}
            >
              <NavIcon
                name="dice"
                size={16}
                color={activeGame === 'monopoly' ? 'var(--color-01)' : 'var(--color-05)'}
              />
              <text
                className={
                  activeGame === 'monopoly'
                    ? 'minigame-game-tab-text minigame-game-tab-text--active'
                    : 'minigame-game-tab-text'
                }
                text-maxline="1"
              >
                {t('minigame.switchMonopoly')}
              </text>
            </view>

            <view
              className={
                activeGame === 'gunny'
                  ? 'minigame-game-tab minigame-game-tab--gunny'
                  : 'minigame-game-tab'
              }
              accessibility-element={true}
              accessibility-label={t('minigame.switchGunny')}
              accessibility-traits={activeGame === 'gunny' ? 'selected' : 'button'}
              bindtap={() => {
                setActiveGame('gunny');
                setStatusNote(null);
              }}
            >
              <NavIcon
                name="star"
                size={16}
                color={activeGame === 'gunny' ? '#fef08a' : 'var(--color-05)'}
                filled={activeGame === 'gunny'}
              />
              <text
                className={
                  activeGame === 'gunny'
                    ? 'minigame-game-tab-text minigame-game-tab-text--gunny'
                    : 'minigame-game-tab-text'
                }
                text-maxline="1"
              >
                {t('minigame.switchGunny')}
              </text>
            </view>
          </view>

          {statusNote && (
            <view
              className={
                statusNote.isError
                  ? 'status-banner status-banner--error'
                  : 'status-banner status-banner--success'
              }
            >
              <text
                className={
                  statusNote.isError
                    ? 'status-banner-text status-banner-text--error'
                    : 'status-banner-text status-banner-text--success'
                }
              >
                {statusNote.text}
              </text>
            </view>
          )}

          {activeGame === 'monopoly' ? (
            <>
              {/* Featured Collector's Card: Ai Là Tỷ Phú? */}
              <MiniGameHubCard
                t={t}
                locale={locale}
                selectedToken={selectedToken}
                onSelectToken={setSelectedToken}
                playerCount={playerCount}
                onSelectPlayerCount={setPlayerCount}
                botDifficulty={botDifficulty}
                onSelectDifficulty={setBotDifficulty}
                ruleMode={ruleMode}
                onSelectRuleMode={setRuleMode}
                rules={activeRules}
                onApplyPreset={handleApplyRulePreset}
                onToggleRuleFlag={handleToggleRuleFlag}
                onSelectTurnLimit={handleSelectTurnLimit}
                launching={launching}
                onPlaySoloAi={() => {
                  void handlePlaySoloAi();
                }}
                onOpenCreateRoom={() => {
                  setLobbyMode('create');
                  setLobbyOpen(true);
                }}
                onOpenJoinRoom={() => {
                  setLobbyMode('join');
                  setLobbyOpen(true);
                }}
              />

              {/* Bảng Xếp Hạng Tỷ Phú */}
              <LeaderboardSection
                t={t}
                entries={lbEntries}
                myEntry={lbMyEntry}
                localStats={localStats}
                selfDisplayName={selfDisplayName}
                selfIsGuest={!auth.isLoggedIn}
                filter={lbFilter}
                onChangeFilter={setLbFilter}
                ruleMode={lbRuleMode}
                onChangeRuleMode={setLbRuleMode}
                sort={lbSort}
                onChangeSort={setLbSort}
                loading={lbLoading}
                error={lbError}
                onRefresh={() => {
                  void fetchLeaderboard();
                }}
              />
            </>
          ) : (
            <>
              {/* Featured Artillery Card: Gunny II: Huyền Thoại Gà */}
              <GunnyHubCard
                t={t}
                locale={locale}
                mode={gunny.mode}
                onSelectMode={gunny.setMode}
                weaponId={gunny.weaponId}
                onSelectWeapon={gunny.setWeaponId}
                avatarId={gunny.avatarId}
                onSelectAvatar={gunny.setAvatarId}
                mapId={gunny.mapId}
                onSelectMap={gunny.setMapId}
                bossId={gunny.bossId}
                onSelectBoss={gunny.setBossId}
                teamSize={gunny.teamSize}
                onSelectTeamSize={gunny.setTeamSize}
                botDifficulty={gunny.botDifficulty}
                onSelectDifficulty={gunny.setBotDifficulty}
                launching={gunny.launching}
                onLaunchBattle={() => {
                  void gunny.handleLaunchBattle();
                }}
                onOpenCreateRoom={() => {
                  gunny.setLobbyMode('create');
                  gunny.setLobbyOpen(true);
                }}
                onOpenJoinRoom={() => {
                  gunny.setLobbyMode('join');
                  gunny.setLobbyOpen(true);
                }}
              />

              {/* Gunny II Hall of Fame Leaderboard */}
              <GunnyLeaderboardSection
                t={t}
                entries={gunny.lbEntries}
                myEntry={gunny.lbMyEntry}
                localStats={gunny.localStats}
                selfDisplayName={selfDisplayName}
                selfIsGuest={!auth.isLoggedIn}
                filter={gunny.lbFilter}
                onChangeFilter={gunny.setLbFilter}
                sort={gunny.lbSort}
                onChangeSort={gunny.setLbSort}
                loading={gunny.lbLoading}
                error={gunny.lbError}
                onRefresh={() => {
                  void gunny.fetchLeaderboard();
                }}
              />
            </>
          )}
        </view>
      </scroll-view>

      <RoomLobbySheet
        open={lobbyOpen}
        initialMode={lobbyMode}
        t={t}
        authToken={auth.token}
        guestToken={effectiveGuestToken}
        selfPlayerId={selfPlayerId}
        selectedToken={selectedToken}
        maxPlayers={playerCount}
        botDifficulty={botDifficulty}
        ruleMode={ruleMode}
        rules={activeRules}
        onApplyPreset={handleApplyRulePreset}
        onCopyCode={copyTextToClipboard}
        onLaunchOnlineRoom={(room) => {
          void handleLaunchOnlineRoom(room);
        }}
        onClose={() => setLobbyOpen(false)}
      />

      <GunnyLobbySheet
        open={gunny.lobbyOpen}
        initialMode={gunny.lobbyMode}
        t={t}
        locale={locale}
        authToken={auth.token}
        guestToken={effectiveGuestToken}
        selfPlayerId={selfPlayerId}
        gameMode={gunny.mode}
        mapId={gunny.mapId}
        bossId={gunny.bossId}
        weaponId={gunny.weaponId}
        avatarId={gunny.avatarId}
        teamSize={gunny.teamSize}
        botDifficulty={gunny.botDifficulty}
        onCopyCode={copyTextToClipboard}
        onLaunchOnlineRoom={(room) => {
          void gunny.handleLaunchOnlineRoom(room);
        }}
        onClose={() => gunny.setLobbyOpen(false)}
      />
    </>
  );
}
