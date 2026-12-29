import { useCallback, useEffect, useState, type MutableRefObject } from '@lynx-js/react';

import {
  KITTENS_DEFAULT_NOPE_WINDOW_MS,
  createKittensRoom,
  getDefaultKittensThemeForMode,
  getKittensHistory,
  getKittensLeaderboard,
  openKittensOverlay,
  readLocalKittensStats,
  recordLocalKittensResult,
  startKittensRoom,
  type KittensAiDifficulty,
  type KittensAvatarId,
  type KittensGameMode,
  type KittensLeaderboardEntry,
  type KittensLeaderboardModeFilter,
  type KittensMatchHistoryItem,
  type KittensPlayerCount,
  type KittensRoomSummary,
  type KittensTableThemeId,
  type KittensTurnTimeoutSec,
  type LocalKittensStats,
} from '../../api/kittensMinigame';
import {
  ensureGuestSession,
  type MiniGameGuestProfile,
  type MinigameScoreUpdatedEvent,
} from '../../api/minigames';
import type { LanguageCode, ThemeMode, ThemePresetId } from '../../types/models';
import type { TranslateFn } from '../../utils/time';
import type { KittensLobbySheetMode } from './KittensLobbySheet';

export interface UseKittensHubStateParams {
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

export function useKittensHubState(params: UseKittensHubStateParams) {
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

  const [mode, setModeState] = useState<KittensGameMode>('classic');
  const [maxPlayers, setMaxPlayers] = useState<KittensPlayerCount>(4);
  const [turnTimeoutSec, setTurnTimeoutSec] = useState<KittensTurnTimeoutSec>(20);
  const [aiDifficulty, setAiDifficulty] = useState<KittensAiDifficulty>('medium');
  const [avatarId, setAvatarId] = useState<KittensAvatarId>('bomber');
  const [tableTheme, setTableTheme] = useState<KittensTableThemeId>('cat_cafe');
  const [launching, setLaunching] = useState(false);

  const [lbMode, setLbMode] = useState<KittensLeaderboardModeFilter>('all');
  const [lbEntries, setLbEntries] = useState<KittensLeaderboardEntry[]>([]);
  const [lbMyEntry, setLbMyEntry] = useState<KittensLeaderboardEntry | null>(null);
  const [lbLoading, setLbLoading] = useState(false);
  const [lbError, setLbError] = useState<string | null>(null);
  const [history, setHistory] = useState<KittensMatchHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [localStats, setLocalStats] = useState<LocalKittensStats>(() => readLocalKittensStats());

  const [lobbyOpen, setLobbyOpen] = useState(false);
  const [lobbyMode, setLobbyMode] = useState<KittensLobbySheetMode>('create');

  const setMode = useCallback((nextMode: KittensGameMode) => {
    setModeState(nextMode);
    setTableTheme(getDefaultKittensThemeForMode(nextMode));
  }, []);

  const fetchLeaderboardAndHistory = useCallback(async () => {
    'background only';
    setLbLoading(true);
    setHistoryLoading(true);
    setLbError(null);
    try {
      const [lbRes, histRes] = await Promise.all([
        getKittensLeaderboard({
          mode: lbMode,
          limit: 20,
          authToken,
          guestToken: effectiveGuestToken,
        }),
        getKittensHistory({
          limit: 8,
          authToken,
          guestToken: effectiveGuestToken,
        }).catch(() => [] as KittensMatchHistoryItem[]),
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
    setLocalStats(readLocalKittensStats());
    void fetchLeaderboardAndHistory();
  }, [fetchLeaderboardAndHistory]);

  const handleScoreEvent = useCallback(
    (evt: MinigameScoreUpdatedEvent) => {
      const kittensMode: KittensGameMode =
        evt.mode === 'imploding' || evt.mode === 'chaos' ? evt.mode : 'classic';
      const updated = recordLocalKittensResult({
        game: 'kittens',
        mode: kittensMode,
        won: evt.won,
        survived: evt.survived,
        myRank: evt.myRank,
        eloDelta: evt.eloDelta ?? evt.myEloDelta,
        defusesUsed: evt.defusesUsed,
        nopesPlayed: evt.nopesPlayed,
        combosPlayed: evt.combosPlayed,
        cardsDrawn: evt.cardsDrawn,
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
      let startedRoom: KittensRoomSummary | null = null;
      try {
        const created = await createKittensRoom(
          {
            mode,
            maxPlayers,
            tableTheme,
            avatarId,
            isSoloAi: true,
            aiCount: Math.max(1, maxPlayers - 1),
            aiDifficulty,
            turnTimeoutSec,
          },
          authToken,
          activeGuestToken,
        );
        startedRoom =
          created.status === 'playing' && created.gameState
            ? created
            : await startKittensRoom(created.id, authToken, activeGuestToken, true);
      } catch {
        startedRoom = null;
      }

      const launchRes = await openKittensOverlay({
        mode,
        maxPlayers,
        turnTimeoutSec,
        nopeWindowMs: startedRoom?.nopeWindowMs ?? KITTENS_DEFAULT_NOPE_WINDOW_MS,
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
        setStatusNote({ text: t('minigame.kittens.offlineNote') });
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
    maxPlayers,
    tableTheme,
    avatarId,
    aiDifficulty,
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
    async (room: KittensRoomSummary) => {
      'background only';
      setLobbyOpen(false);
      const launchRes = await openKittensOverlay({
        mode: room.mode,
        maxPlayers: room.maxPlayers,
        turnTimeoutSec: room.turnTimeoutSec,
        nopeWindowMs: room.nopeWindowMs,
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
    maxPlayers,
    setMaxPlayers,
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
