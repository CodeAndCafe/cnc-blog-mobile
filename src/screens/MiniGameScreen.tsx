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
import { NavIcon } from '../components/NavIcons';
import { useSuppressSnowfallOnSurface } from '../lib/snowfallSurface';
import { useAuth, useNavigation, useThemeLocale } from '../store/AppContext';
import { GunnyHubCard } from './minigame/GunnyHubCard';
import { GunnyLeaderboardSection } from './minigame/GunnyLeaderboardSection';
import { GunnyLobbySheet } from './minigame/GunnyLobbySheet';
import { KittensHubCard } from './minigame/KittensHubCard';
import { KittensLeaderboardSection } from './minigame/KittensLeaderboardSection';
import { KittensLobbySheet } from './minigame/KittensLobbySheet';
import { LeaderboardSection } from './minigame/LeaderboardSection';
import { MiniGameHubCard } from './minigame/MiniGameHubCard';
import { MiniGameIdentityBar } from './minigame/MiniGameIdentityBar';
import { RoomLobbySheet, type RoomLobbyMode } from './minigame/RoomLobbySheet';
import { UnoHubCard } from './minigame/UnoHubCard';
import { UnoLeaderboardSection } from './minigame/UnoLeaderboardSection';
import { UnoLobbySheet } from './minigame/UnoLobbySheet';
import { useGunnyHubState } from './minigame/useGunnyHubState';
import { useKittensHubState } from './minigame/useKittensHubState';
import { useUnoHubState } from './minigame/useUnoHubState';
import './minigame/MiniGameScreen.scss';
import './minigame/GunnyHub.scss';
import './minigame/UnoHub.scss';
import './minigame/KittensHub.scss';

const GAME_SWITCHER_TABS = [
  {
    id: 'monopoly' as const,
    labelKey: 'minigame.switchMonopoly',
    icon: 'dice' as const,
    activeTabCls: 'minigame-game-tab minigame-game-tab--active',
    activeTextCls: 'minigame-game-tab-text minigame-game-tab-text--active',
    activeIconColor: 'var(--color-01)',
    filled: false,
  },
  {
    id: 'gunny' as const,
    labelKey: 'minigame.switchGunny',
    icon: 'star' as const,
    activeTabCls: 'minigame-game-tab minigame-game-tab--gunny',
    activeTextCls: 'minigame-game-tab-text minigame-game-tab-text--gunny',
    activeIconColor: '#fef08a',
    filled: true,
  },
  {
    id: 'uno' as const,
    labelKey: 'minigame.switchUno',
    icon: 'crown' as const,
    activeTabCls: 'minigame-game-tab minigame-game-tab--uno',
    activeTextCls: 'minigame-game-tab-text minigame-game-tab-text--uno',
    activeIconColor: '#fde047',
    filled: true,
  },
  {
    id: 'kittens' as const,
    labelKey: 'minigame.switchKittens',
    icon: 'alert-circle' as const,
    activeTabCls: 'minigame-game-tab minigame-game-tab--kittens',
    activeTextCls: 'minigame-game-tab-text minigame-game-tab-text--kittens',
    activeIconColor: '#fef08a',
    filled: false,
  },
];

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
  const [activeGame, setActiveGame] = useState<'monopoly' | 'gunny' | 'uno' | 'kittens'>('monopoly');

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

  const sharedHubArgs = {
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
  };
  const gunny = useGunnyHubState({ ...sharedHubArgs, active: activeGame === 'gunny' });
  const uno = useUnoHubState({ ...sharedHubArgs, active: activeGame === 'uno' });
  const kittens = useKittensHubState({ ...sharedHubArgs, active: activeGame === 'kittens' });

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

  // Listen for Monopoly, Gunny, UNO & Exploding Kittens overlay close / match completion events
  useEffect(() => {
    'background only';
    return subscribeMinigameHostEvents({
      onClosed: (payload) => {
        if (payload?.game === 'gunny') {
          gunny.handleClosedEvent();
          return;
        }
        if (payload?.game === 'uno') {
          uno.handleClosedEvent();
          return;
        }
        if (payload?.game === 'kittens') {
          kittens.handleClosedEvent();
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
        if (evt.game === 'uno') {
          uno.handleScoreEvent(evt);
          return;
        }
        if (evt.game === 'kittens') {
          kittens.handleScoreEvent(evt);
          return;
        }
        const updated = recordLocalMonopolyResult(evt);
        setLocalStats(updated);
        void fetchLeaderboard();
      },
    });
  }, [
    fetchLeaderboard,
    gunny.handleClosedEvent,
    gunny.handleScoreEvent,
    uno.handleClosedEvent,
    uno.handleScoreEvent,
    kittens.handleClosedEvent,
    kittens.handleScoreEvent,
  ]);

  // Register Android back button when lobby sheet is open
  useEffect(() => {
    if (!lobbyOpen && !gunny.lobbyOpen && !uno.lobbyOpen && !kittens.lobbyOpen) return;
    return registerBackHandler('minigame-lobby-sheet', 45, () => {
      setLobbyOpen(false);
      gunny.setLobbyOpen(false);
      uno.setLobbyOpen(false);
      kittens.setLobbyOpen(false);
      return true;
    });
  }, [
    lobbyOpen,
    gunny.lobbyOpen,
    gunny.setLobbyOpen,
    uno.lobbyOpen,
    uno.setLobbyOpen,
    kittens.lobbyOpen,
    kittens.setLobbyOpen,
    registerBackHandler,
  ]);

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

  const commonLbProps = { t, selfDisplayName, selfIsGuest: !auth.isLoggedIn };
  const commonSheetProps = {
    t,
    locale,
    authToken: auth.token,
    guestToken: effectiveGuestToken,
    selfPlayerId,
    onCopyCode: copyTextToClipboard,
  };

  return (
    <>
      <scroll-view className="screen-scroll" scroll-orientation="vertical">
        <view className="screen-container minigame-screen">
          {/* Player Identity Pill (Registered Member OR Guest with inline rename) */}
          <MiniGameIdentityBar
            t={t}
            isLoggedIn={auth.isLoggedIn}
            avatarImageUrl={auth.user?.avatarImageUrl}
            username={auth.user?.username}
            selfDisplayName={selfDisplayName}
            editingGuestName={editingGuestName}
            guestNameDraft={guestNameDraft}
            savingGuestName={savingGuestName}
            hasClaimableGuest={hasClaimableGuest}
            claimingGuest={claimingGuest}
            onChangeGuestNameDraft={setGuestNameDraft}
            onStartEditGuestName={handleStartEditGuestName}
            onCancelEditGuestName={() => setEditingGuestName(false)}
            onSaveGuestName={() => {
              void handleSaveGuestName();
            }}
            onNavigateLogin={() => navigateAuth('login')}
            onClaimGuestStats={() => {
              void handleClaimGuestStats();
            }}
          />

          {/* 2x2 4-Game Switcher: Ai La Ty Phu | Gunny II | UNO HD | Meo No */}
          <view className="minigame-game-switcher">
            {GAME_SWITCHER_TABS.map((tab) => {
              const isSelected = activeGame === tab.id;
              const label = t(tab.labelKey);
              return (
                <view
                  key={tab.id}
                  className={isSelected ? tab.activeTabCls : 'minigame-game-tab'}
                  accessibility-element={true}
                  accessibility-label={label}
                  accessibility-traits={isSelected ? 'selected' : 'button'}
                  bindtap={() => {
                    setActiveGame(tab.id);
                    setStatusNote(null);
                  }}
                >
                  <NavIcon
                    name={tab.icon}
                    size={15}
                    color={isSelected ? tab.activeIconColor : 'var(--color-05)'}
                    filled={isSelected && tab.filled}
                  />
                  <text
                    className={isSelected ? tab.activeTextCls : 'minigame-game-tab-text'}
                    text-maxline="1"
                  >
                    {label}
                  </text>
                </view>
              );
            })}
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
                onRefresh={() => { void fetchLeaderboard(); }}
              />
            </>
          ) : activeGame === 'gunny' ? (
            <>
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
                onLaunchBattle={() => { void gunny.handleLaunchBattle(); }}
                onOpenCreateRoom={() => { gunny.setLobbyMode('create'); gunny.setLobbyOpen(true); }}
                onOpenJoinRoom={() => { gunny.setLobbyMode('join'); gunny.setLobbyOpen(true); }}
              />

              <GunnyLeaderboardSection
                {...commonLbProps}
                entries={gunny.lbEntries}
                myEntry={gunny.lbMyEntry}
                localStats={gunny.localStats}
                filter={gunny.lbFilter}
                onChangeFilter={gunny.setLbFilter}
                sort={gunny.lbSort}
                onChangeSort={gunny.setLbSort}
                loading={gunny.lbLoading}
                error={gunny.lbError}
                onRefresh={() => { void gunny.fetchLeaderboard(); }}
              />
            </>
          ) : activeGame === 'uno' ? (
            <>
              <UnoHubCard
                t={t}
                locale={locale}
                mode={uno.mode}
                onSelectMode={uno.setMode}
                rules={uno.rules}
                onTogglePartyRule={uno.togglePartyRule}
                maxPlayers={uno.maxPlayers}
                onSelectMaxPlayers={uno.setMaxPlayers}
                targetScore={uno.targetScore}
                onSelectTargetScore={uno.setTargetScore}
                aiDifficulty={uno.aiDifficulty}
                onSelectDifficulty={uno.setAiDifficulty}
                avatarId={uno.avatarId}
                onSelectAvatar={uno.setAvatarId}
                tableTheme={uno.tableTheme}
                onSelectTableTheme={uno.setTableTheme}
                launching={uno.launching}
                onPlaySoloAi={() => { void uno.handlePlaySoloAi(); }}
                onOpenCreateRoom={() => { uno.setLobbyMode('create'); uno.setLobbyOpen(true); }}
                onOpenJoinRoom={() => { uno.setLobbyMode('join'); uno.setLobbyOpen(true); }}
              />

              <UnoLeaderboardSection
                {...commonLbProps}
                entries={uno.lbEntries}
                myEntry={uno.lbMyEntry}
                localStats={uno.localStats}
                history={uno.history}
                historyLoading={uno.historyLoading}
                modeFilter={uno.lbMode}
                onChangeModeFilter={uno.setLbMode}
                loading={uno.lbLoading}
                error={uno.lbError}
                onRefresh={() => { void uno.fetchLeaderboardAndHistory(); }}
              />
            </>
          ) : (
            <>
              <KittensHubCard
                t={t}
                locale={locale}
                mode={kittens.mode}
                onSelectMode={kittens.setMode}
                maxPlayers={kittens.maxPlayers}
                onSelectMaxPlayers={kittens.setMaxPlayers}
                turnTimeoutSec={kittens.turnTimeoutSec}
                onSelectTurnTimeout={kittens.setTurnTimeoutSec}
                aiDifficulty={kittens.aiDifficulty}
                onSelectDifficulty={kittens.setAiDifficulty}
                avatarId={kittens.avatarId}
                onSelectAvatar={kittens.setAvatarId}
                tableTheme={kittens.tableTheme}
                onSelectTableTheme={kittens.setTableTheme}
                launching={kittens.launching}
                onPlaySoloAi={() => { void kittens.handlePlaySoloAi(); }}
                onOpenCreateRoom={() => { kittens.setLobbyMode('create'); kittens.setLobbyOpen(true); }}
                onOpenJoinRoom={() => { kittens.setLobbyMode('join'); kittens.setLobbyOpen(true); }}
              />

              <KittensLeaderboardSection
                {...commonLbProps}
                entries={kittens.lbEntries}
                myEntry={kittens.lbMyEntry}
                localStats={kittens.localStats}
                history={kittens.history}
                historyLoading={kittens.historyLoading}
                modeFilter={kittens.lbMode}
                onChangeModeFilter={kittens.setLbMode}
                loading={kittens.lbLoading}
                error={kittens.lbError}
                onRefresh={() => { void kittens.fetchLeaderboardAndHistory(); }}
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
        onLaunchOnlineRoom={(room) => { void handleLaunchOnlineRoom(room); }}
        onClose={() => setLobbyOpen(false)}
      />

      <GunnyLobbySheet
        {...commonSheetProps}
        open={gunny.lobbyOpen}
        initialMode={gunny.lobbyMode}
        gameMode={gunny.mode}
        mapId={gunny.mapId}
        bossId={gunny.bossId}
        weaponId={gunny.weaponId}
        avatarId={gunny.avatarId}
        teamSize={gunny.teamSize}
        botDifficulty={gunny.botDifficulty}
        onLaunchOnlineRoom={(room) => { void gunny.handleLaunchOnlineRoom(room); }}
        onClose={() => gunny.setLobbyOpen(false)}
      />

      <UnoLobbySheet
        {...commonSheetProps}
        open={uno.lobbyOpen}
        initialMode={uno.lobbyMode}
        mode={uno.mode}
        rules={uno.rules}
        maxPlayers={uno.maxPlayers}
        targetScore={uno.targetScore}
        turnTimeoutSec={uno.turnTimeoutSec}
        aiDifficulty={uno.aiDifficulty}
        tableTheme={uno.tableTheme}
        avatarId={uno.avatarId}
        onLaunchOnlineRoom={(room) => { void uno.handleLaunchOnlineRoom(room); }}
        onClose={() => uno.setLobbyOpen(false)}
      />

      <KittensLobbySheet
        {...commonSheetProps}
        open={kittens.lobbyOpen}
        initialMode={kittens.lobbyMode}
        mode={kittens.mode}
        maxPlayers={kittens.maxPlayers}
        turnTimeoutSec={kittens.turnTimeoutSec}
        aiDifficulty={kittens.aiDifficulty}
        tableTheme={kittens.tableTheme}
        avatarId={kittens.avatarId}
        onLaunchOnlineRoom={(room) => { void kittens.handleLaunchOnlineRoom(room); }}
        onClose={() => kittens.setLobbyOpen(false)}
      />
    </>
  );
}
