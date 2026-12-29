import { useCallback, useEffect, useState, type MutableRefObject } from '@lynx-js/react';

import {
  GUNNY_BOSS_OPTIONS,
  createGunnyRoom,
  getGunnyLeaderboard,
  openGunnyOverlay,
  readLocalGunnyStats,
  recordLocalGunnyResult,
  startGunnyRoom,
  type GunnyAvatarId,
  type GunnyBossId,
  type GunnyBotDifficulty,
  type GunnyGameMode,
  type GunnyLeaderboardEntry,
  type GunnyLeaderboardFilter,
  type GunnyLeaderboardSort,
  type GunnyMapId,
  type GunnyRoomSummary,
  type GunnyWeaponId,
  type LocalGunnyStats,
} from '../../api/gunnyMinigame';
import {
  ensureGuestSession,
  type MiniGameGuestProfile,
  type MinigameScoreUpdatedEvent,
} from '../../api/minigames';
import type { LanguageCode, ThemeMode, ThemePresetId } from '../../types/models';
import type { TranslateFn } from '../../utils/time';
import type { GunnyLobbySheetMode } from './GunnyLobbySheet';

export interface UseGunnyHubStateParams {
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

export function useGunnyHubState(params: UseGunnyHubStateParams) {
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

  const [mode, setMode] = useState<GunnyGameMode>('solo_pvp');
  const [weaponId, setWeaponId] = useState<GunnyWeaponId>('lugach');
  const [avatarId, setAvatarId] = useState<GunnyAvatarId>('knight');
  const [mapId, setMapId] = useState<GunnyMapId>('bridge');
  const [bossId, setBossId] = useState<GunnyBossId>('ant_queen');
  const [teamSize, setTeamSize] = useState<1 | 2>(1);
  const [botDifficulty, setBotDifficulty] = useState<GunnyBotDifficulty>('medium');
  const [launching, setLaunching] = useState(false);

  const [lbFilter, setLbFilter] = useState<GunnyLeaderboardFilter>('all');
  const [lbSort, setLbSort] = useState<GunnyLeaderboardSort>('elo');
  const [lbEntries, setLbEntries] = useState<GunnyLeaderboardEntry[]>([]);
  const [lbMyEntry, setLbMyEntry] = useState<GunnyLeaderboardEntry | null>(null);
  const [lbLoading, setLbLoading] = useState(false);
  const [lbError, setLbError] = useState<string | null>(null);
  const [localStats, setLocalStats] = useState<LocalGunnyStats>(() => readLocalGunnyStats());

  const [lobbyOpen, setLobbyOpen] = useState(false);
  const [lobbyMode, setLobbyMode] = useState<GunnyLobbySheetMode>('create');

  const fetchLeaderboard = useCallback(async () => {
    'background only';
    setLbLoading(true);
    setLbError(null);
    try {
      const res = await getGunnyLeaderboard({
        filter: lbFilter,
        sort: lbSort,
        limit: 20,
        authToken,
        guestToken: effectiveGuestToken,
      });
      if (!mountedRef.current) return;
      setLbEntries(res.entries);
      setLbMyEntry(res.myEntry);
    } catch (err) {
      if (!mountedRef.current) return;
      setLbError(err instanceof Error ? err.message : 'leaderboard_error');
    } finally {
      if (mountedRef.current) setLbLoading(false);
    }
  }, [lbFilter, lbSort, authToken, effectiveGuestToken, mountedRef]);

  useEffect(() => {
    if (active) {
      void fetchLeaderboard();
    }
  }, [active, fetchLeaderboard]);

  const handleClosedEvent = useCallback(() => {
    setLocalStats(readLocalGunnyStats());
    void fetchLeaderboard();
  }, [fetchLeaderboard]);

  const handleScoreEvent = useCallback(
    (evt: MinigameScoreUpdatedEvent) => {
      const updated = recordLocalGunnyResult({
        game: 'gunny',
        won: evt.won,
        score: evt.score ?? evt.myScore,
        damageDealt: evt.damageDealt,
        pitKos: evt.pitKos,
        bossCleared: evt.bossCleared,
        eloDelta: evt.eloDelta ?? evt.myEloDelta,
      });
      setLocalStats(updated);
      void fetchLeaderboard();
    },
    [fetchLeaderboard],
  );

  const handleLaunchBattle = useCallback(async () => {
    'background only';
    if (mode === 'online_pvp') {
      setLobbyMode('create');
      setLobbyOpen(true);
      return;
    }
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
      const effectiveMap: GunnyMapId =
        mode === 'boss_raid'
          ? (GUNNY_BOSS_OPTIONS.find((b) => b.id === bossId)?.mapId ?? mapId)
          : mapId;
      let startedRoom: GunnyRoomSummary | null = null;
      try {
        const created = await createGunnyRoom(
          {
            mode,
            mapId: effectiveMap,
            ...(mode === 'boss_raid' ? { bossId } : {}),
            maxPlayers: teamSize === 2 ? 4 : 2,
            botDifficulty,
            weaponId,
            avatarId,
          },
          authToken,
          activeGuestToken,
        );
        startedRoom =
          created.status === 'playing' && created.gameState
            ? created
            : await startGunnyRoom(created.id, authToken, activeGuestToken);
      } catch {
        startedRoom = null;
      }

      const launchRes = await openGunnyOverlay({
        mode,
        mapId: effectiveMap,
        ...(mode === 'boss_raid' ? { bossId } : {}),
        weaponId,
        avatarId,
        teamSize,
        botDifficulty,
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
        setStatusNote({ text: t('minigame.gunny.offlineNote') });
      }
    } finally {
      if (mountedRef.current) setLaunching(false);
    }
  }, [
    mode,
    launching,
    guestProfile,
    isLoggedIn,
    mountedRef,
    setGuestProfile,
    bossId,
    mapId,
    teamSize,
    botDifficulty,
    weaponId,
    avatarId,
    authToken,
    selfDisplayName,
    selfPlayerId,
    locale,
    theme,
    themePreset,
    setStatusNote,
    t,
  ]);

  const handleLaunchOnlineRoom = useCallback(
    async (room: GunnyRoomSummary) => {
      'background only';
      setLobbyOpen(false);
      const launchRes = await openGunnyOverlay({
        mode: room.mode,
        mapId: room.mapId,
        ...(room.bossId ? { bossId: room.bossId } : {}),
        weaponId,
        avatarId,
        teamSize: room.maxPlayers >= 4 ? 2 : 1,
        botDifficulty: room.botDifficulty,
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
      weaponId,
      avatarId,
      selfDisplayName,
      isLoggedIn,
      authToken,
      effectiveGuestToken,
      selfPlayerId,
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
    weaponId,
    setWeaponId,
    avatarId,
    setAvatarId,
    mapId,
    setMapId,
    bossId,
    setBossId,
    teamSize,
    setTeamSize,
    botDifficulty,
    setBotDifficulty,
    launching,
    lbFilter,
    setLbFilter,
    lbSort,
    setLbSort,
    lbEntries,
    lbMyEntry,
    lbLoading,
    lbError,
    localStats,
    lobbyOpen,
    setLobbyOpen,
    lobbyMode,
    setLobbyMode,
    fetchLeaderboard,
    handleClosedEvent,
    handleScoreEvent,
    handleLaunchBattle,
    handleLaunchOnlineRoom,
  };
}
