import { useCallback, useEffect, useState, type MutableRefObject } from '@lynx-js/react';

import {
  ensureGuestSession,
  type MiniGameGuestProfile,
  type MinigameScoreUpdatedEvent,
} from '../../api/minigames';
import {
  UNO_DEFAULT_RULES,
  createUnoRoom,
  getDefaultUnoThemeForMode,
  getUnoHistory,
  getUnoLeaderboard,
  openUnoOverlay,
  readLocalUnoStats,
  recordLocalUnoResult,
  startUnoRoom,
  type LocalUnoStats,
  type UnoAiDifficulty,
  type UnoAvatarId,
  type UnoGameMode,
  type UnoLeaderboardEntry,
  type UnoLeaderboardModeFilter,
  type UnoMatchHistoryItem,
  type UnoPartyRuleFlagKey,
  type UnoRoomSummary,
  type UnoRulesConfig,
  type UnoTableThemeId,
  type UnoTargetScore,
  type UnoTurnTimeoutSec,
} from '../../api/unoMinigame';
import type { LanguageCode, ThemeMode, ThemePresetId } from '../../types/models';
import type { TranslateFn } from '../../utils/time';
import type { UnoLobbySheetMode } from './UnoLobbySheet';

export interface UseUnoHubStateParams {
  active: boolean;
  mountedRef: MutableRefObject<boolean>;
  isLoggedIn: boolean;
  authToken: string | null;
  effectiveGuestToken: string | null;
  guestProfile: MiniGameGuestProfile | null;
  setGuestProfile: (profile: MiniGameGuestProfile | null) => void;
  selfDisplayName: string;
  selfPlayerId: string;
  locale: LanguageCode;
  theme: ThemeMode;
  themePreset: ThemePresetId;
  t: TranslateFn;
  setStatusNote: (note: { text: string; isError?: boolean } | null) => void;
}

export function useUnoHubState(params: UseUnoHubStateParams) {
  const {
    active,
    mountedRef,
    isLoggedIn,
    authToken,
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
  } = params;

  const [mode, setModeState] = useState<UnoGameMode>('classic');
  const [partyRules, setPartyRules] = useState<UnoRulesConfig>({ ...UNO_DEFAULT_RULES.party });
  const [maxPlayers, setMaxPlayers] = useState<2 | 3 | 4>(4);
  const [targetScore, setTargetScore] = useState<UnoTargetScore>(0);
  const [turnTimeoutSec, setTurnTimeoutSec] = useState<UnoTurnTimeoutSec>(20);
  const [aiDifficulty, setAiDifficulty] = useState<UnoAiDifficulty>('medium');
  const [avatarId, setAvatarId] = useState<UnoAvatarId>('fox');
  const [tableTheme, setTableTheme] = useState<UnoTableThemeId>('emerald');
  const [launching, setLaunching] = useState(false);

  const [lbMode, setLbMode] = useState<UnoLeaderboardModeFilter>('all');
  const [lbEntries, setLbEntries] = useState<UnoLeaderboardEntry[]>([]);
  const [lbMyEntry, setLbMyEntry] = useState<UnoLeaderboardEntry | null>(null);
  const [lbLoading, setLbLoading] = useState(false);
  const [lbError, setLbError] = useState<string | null>(null);
  const [history, setHistory] = useState<UnoMatchHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [localStats, setLocalStats] = useState<LocalUnoStats>(() => readLocalUnoStats());

  const [lobbyOpen, setLobbyOpen] = useState(false);
  const [lobbyMode, setLobbyMode] = useState<UnoLobbySheetMode>('create');

  const setMode = useCallback((nextMode: UnoGameMode) => {
    setModeState(nextMode);
    setTableTheme(getDefaultUnoThemeForMode(nextMode));
  }, []);

  const togglePartyRule = useCallback((key: UnoPartyRuleFlagKey) => {
    setModeState('party');
    setPartyRules((prev) => ({ ...prev, mode: 'party', [key]: !prev[key] }));
  }, []);

  const activeRules: UnoRulesConfig =
    mode === 'party'
      ? { ...partyRules, mode: 'party', targetScore, turnTimeoutSec }
      : { ...UNO_DEFAULT_RULES[mode], mode, targetScore, turnTimeoutSec };

  const fetchLeaderboardAndHistory = useCallback(async () => {
    'background only';
    setLbLoading(true);
    setHistoryLoading(true);
    setLbError(null);
    try {
      const [lbRes, histRes] = await Promise.all([
        getUnoLeaderboard({
          mode: lbMode,
          limit: 20,
          authToken,
          guestToken: effectiveGuestToken,
        }),
        getUnoHistory({
          limit: 8,
          authToken,
          guestToken: effectiveGuestToken,
        }).catch(() => [] as UnoMatchHistoryItem[]),
      ]);
      if (!mountedRef.current) return;
      setLbEntries(lbRes.entries);
      setLbMyEntry(lbRes.myEntry);
      setHistory(histRes);
    } catch (err) {
      if (!mountedRef.current) return;
      setLbError(err instanceof Error ? err.message : 'leaderboard_error');
    } finally {
      if (mountedRef.current) {
        setLbLoading(false);
        setHistoryLoading(false);
      }
    }
  }, [lbMode, authToken, effectiveGuestToken, mountedRef]);

  useEffect(() => {
    if (active) {
      void fetchLeaderboardAndHistory();
    }
  }, [active, fetchLeaderboardAndHistory]);

  const handleClosedEvent = useCallback(() => {
    setLocalStats(readLocalUnoStats());
    void fetchLeaderboardAndHistory();
  }, [fetchLeaderboardAndHistory]);

  const handleScoreEvent = useCallback(
    (evt: MinigameScoreUpdatedEvent) => {
      const unoMode: UnoGameMode =
        evt.mode === 'party' || evt.mode === 'no_mercy' ? evt.mode : 'classic';
      const updated = recordLocalUnoResult({
        game: 'uno',
        mode: unoMode,
        won: evt.won,
        score: evt.score ?? evt.myScore,
        eloDelta: evt.eloDelta ?? evt.myEloDelta,
        roundsPlayed: evt.roundsPlayed,
        unoCatches: evt.unoCatches,
        mercyKos: evt.mercyKos,
        isOfflineLocal: evt.isOfflineLocal,
      });
      setLocalStats(updated);
      void fetchLeaderboardAndHistory();
    },
    [fetchLeaderboardAndHistory],
  );

  const handlePlaySoloAi = useCallback(async () => {
    'background only';
    if (launching) return;
    setLaunching(true);
    setStatusNote(null);
    try {
      let currentGuest = guestProfile;
      if (!isLoggedIn && !currentGuest) {
        currentGuest = await ensureGuestSession();
        if (mountedRef.current) setGuestProfile(currentGuest);
      }
      const activeGuestToken = isLoggedIn ? null : currentGuest?.guestToken || null;
      let startedRoom: UnoRoomSummary | null = null;
      try {
        const created = await createUnoRoom(
          {
            mode,
            rules: activeRules,
            maxPlayers,
            tableTheme,
            avatarId,
            isSoloAi: true,
            aiCount: Math.max(1, maxPlayers - 1),
            aiDifficulty,
            targetScore,
            turnTimeoutSec,
          },
          authToken,
          activeGuestToken,
        );
        startedRoom =
          created.status === 'playing' && created.gameState
            ? created
            : await startUnoRoom(created.id, authToken, activeGuestToken, true);
      } catch {
        startedRoom = null;
      }

      const launchRes = await openUnoOverlay({
        mode,
        rules: activeRules,
        maxPlayers,
        targetScore,
        turnTimeoutSec,
        aiDifficulty,
        tableTheme,
        avatarId,
        isSoloAi: true,
        playerType: isLoggedIn ? 'user' : 'guest',
        playerId: selfPlayerId,
        playerName: selfDisplayName,
        isGuest: !isLoggedIn,
        accessToken: authToken,
        guestToken: activeGuestToken,
        ...(startedRoom ? { roomId: startedRoom.id, roomCode: startedRoom.code } : {}),
        myPlayerId: selfPlayerId,
        initialState: startedRoom?.gameState ?? null,
        locale,
        theme,
        themePreset,
      });
      if (!mountedRef.current) return;
      if (!launchRes.ok) {
        setStatusNote({ text: t('minigame.overlayUnavailable'), isError: true });
      } else if (!startedRoom) {
        setStatusNote({ text: t('minigame.uno.offlineNote') });
      }
    } finally {
      if (mountedRef.current) setLaunching(false);
    }
  }, [
    launching,
    guestProfile,
    isLoggedIn,
    mountedRef,
    setGuestProfile,
    mode,
    activeRules,
    maxPlayers,
    tableTheme,
    avatarId,
    aiDifficulty,
    targetScore,
    turnTimeoutSec,
    authToken,
    selfPlayerId,
    selfDisplayName,
    locale,
    theme,
    themePreset,
    setStatusNote,
    t,
  ]);

  const handleLaunchOnlineRoom = useCallback(
    async (room: UnoRoomSummary) => {
      'background only';
      setLobbyOpen(false);
      const launchRes = await openUnoOverlay({
        mode: room.mode,
        rules: room.rules,
        maxPlayers: room.maxPlayers,
        targetScore: room.targetScore,
        turnTimeoutSec: room.turnTimeoutSec,
        aiDifficulty: room.aiDifficulty,
        tableTheme: room.tableTheme,
        avatarId,
        isSoloAi: false,
        playerType: isLoggedIn ? 'user' : 'guest',
        playerId: selfPlayerId,
        playerName: selfDisplayName,
        isGuest: !isLoggedIn,
        accessToken: authToken,
        guestToken: effectiveGuestToken,
        roomId: room.id,
        roomCode: room.code,
        myPlayerId: selfPlayerId,
        initialState: room.gameState,
        locale,
        theme,
        themePreset,
      });
      if (!launchRes.ok && mountedRef.current) {
        setStatusNote({ text: t('minigame.overlayUnavailable'), isError: true });
      }
    },
    [
      avatarId,
      isLoggedIn,
      selfPlayerId,
      selfDisplayName,
      authToken,
      effectiveGuestToken,
      locale,
      theme,
      themePreset,
      mountedRef,
      setStatusNote,
      t,
    ],
  );

  return {
    mode,
    setMode,
    rules: activeRules,
    togglePartyRule,
    maxPlayers,
    setMaxPlayers,
    targetScore,
    setTargetScore,
    turnTimeoutSec,
    setTurnTimeoutSec,
    aiDifficulty,
    setAiDifficulty,
    avatarId,
    setAvatarId,
    tableTheme,
    setTableTheme,
    launching,
    lbMode,
    setLbMode,
    lbEntries,
    lbMyEntry,
    lbLoading,
    lbError,
    history,
    historyLoading,
    localStats,
    lobbyOpen,
    setLobbyOpen,
    lobbyMode,
    setLobbyMode,
    fetchLeaderboardAndHistory,
    handleClosedEvent,
    handleScoreEvent,
    handlePlaySoloAi,
    handleLaunchOnlineRoom,
  };
}
