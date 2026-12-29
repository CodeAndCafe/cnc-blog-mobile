import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MutableRefObject,
} from 'react';
import {
  buildBotTurnActions,
  normalizeServerGunnyState,
  postGunnyLeaveRoom,
  postGunnyOnlineAction,
  postGunnyStepAi,
  subscribeGunnyRoomStream,
} from './gunnyAiAndOnline';
import { GUNNY_WEAPONS, getGunnyStrings } from './gunnyCatalog';
import { GunnyCanvas } from './GunnyCanvas';
import {
  applyGunnyAction,
  buildGunnyScoreReport,
  createLocalGunnyGame,
  executeBossTurn,
} from './gunnyEngine';
import { GunnyHud } from './GunnyHud';
import { playGunnySound } from './gunnySoundFx';
import {
  GUNNY_WORLD,
  type GunnyAction,
  type GunnyGameState,
  type GunnyLaunchConfig,
  type GunnyScoreReport,
  type ItemId,
} from './gunnyTypes';
import './gunny.css';

export interface GunnyGameOverlayProps {
  config: GunnyLaunchConfig;
  containerMode?: 'viewport' | 'contained';
  safeAreaTop?: number;
  safeAreaBottom?: number;
  backHandlerRef?: MutableRefObject<(() => boolean) | null>;
  onScoreUpdated?: (report: GunnyScoreReport) => void;
  onClose: () => void;
}

function initOverlayState(config: GunnyLaunchConfig): {
  state: GunnyGameState;
  isOnline: boolean;
} {
  const normalized = normalizeServerGunnyState(config.initialState);
  if (normalized) {
    return { state: normalized, isOnline: Boolean(config.roomId) };
  }
  return { state: createLocalGunnyGame(config), isOnline: false };
}

export function GunnyGameOverlay({
  config,
  containerMode = 'viewport',
  safeAreaTop = 0,
  safeAreaBottom = 0,
  backHandlerRef,
  onScoreUpdated,
  onClose,
}: GunnyGameOverlayProps) {
  const strings = useMemo(() => getGunnyStrings(config.locale), [config.locale]);
  const initial = useMemo(() => initOverlayState(config), [config]);

  const [gameState, setGameState] = useState<GunnyGameState>(initial.state);
  const [isOnline, setIsOnline] = useState<boolean>(initial.isOnline);
  const [muted, setMuted] = useState<boolean>(false);
  const [overviewZoom, setOverviewZoom] = useState<boolean>(false);
  const [recenterSignal, setRecenterSignal] = useState<number>(0);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState<boolean>(false);

  // Aim & charge UI state
  const myActorId = useMemo(() => {
    if (config.myPlayerId && gameState.actors.some((a) => a.id === config.myPlayerId)) {
      return config.myPlayerId;
    }
    const human = gameState.actors.find((a) => a.kind === 'player');
    return human?.id ?? gameState.actors[0]?.id ?? 'player-self';
  }, [config.myPlayerId, gameState.actors]);

  const myActor = useMemo(
    () => gameState.actors.find((a) => a.id === myActorId) ?? null,
    [gameState.actors, myActorId],
  );
  const myWeapon = myActor ? GUNNY_WEAPONS[myActor.weaponId] : GUNNY_WEAPONS[config.weaponId];

  const [aimAngle, setAimAngle] = useState<number>(() =>
    Math.round((myWeapon.minAngle + myWeapon.maxAngle) / 2),
  );
  const [aimFacing, setAimFacing] = useState<-1 | 1>(() => myActor?.facing ?? 1);
  const [chargePower, setChargePower] = useState<number>(0);
  const [lastPower, setLastPower] = useState<number | null>(null);
  const [isCharging, setIsCharging] = useState<boolean>(false);
  const [turnSecondsLeft, setTurnSecondsLeft] = useState<number>(GUNNY_WORLD.TURN_DURATION_SEC);
  const [isReplaying, setIsReplaying] = useState<boolean>(false);

  const chargePowerRef = useRef<number>(0);
  const chargeDirRef = useRef<1 | -1>(1);
  const scoreReportedRef = useRef<boolean>(false);
  const turnStartMsRef = useRef<number>(Date.now());
  const lastReplaySeqRef = useRef<number>(initial.state.lastShotReplay?.seq ?? 0);

  const isMyTurn = gameState.phase === 'playing' && gameState.activeActorId === myActorId;

  // Keep aim facing synced when moving or starting turn
  useEffect(() => {
    if (myActor) {
      setAimFacing(myActor.facing);
    }
  }, [myActor?.facing]);

  // Reset turn countdown whenever active turn changes
  useEffect(() => {
    turnStartMsRef.current = Date.now();
    setTurnSecondsLeft(GUNNY_WORLD.TURN_DURATION_SEC);
  }, [gameState.turnNumber, gameState.activeActorId]);

  // Track replay state whenever a new shot replay arrives
  useEffect(() => {
    const seq = gameState.lastShotReplay?.seq ?? 0;
    if (seq > lastReplaySeqRef.current) {
      lastReplaySeqRef.current = seq;
      setIsReplaying(true);
      if (gameState.lastShotReplay?.isPow) playGunnySound('pow', muted);
      else if (gameState.lastShotReplay?.isFly) playGunnySound('fly', muted);
      else if (gameState.lastShotReplay?.projectiles.length) playGunnySound('fire', muted);
      else if (gameState.lastShotReplay?.bossEvents?.length) playGunnySound('boss_warn', muted);
    }
  }, [gameState.lastShotReplay, muted]);

  // Subscribe to SSE room stream in Online mode
  useEffect(() => {
    if (!isOnline || !config.roomId) return;
    return subscribeGunnyRoomStream(config, (fresh) => {
      setGameState((prev) => (fresh.version >= prev.version ? fresh : prev));
    });
  }, [isOnline, config]);

  // Dispatch player action (Online with graceful local fallback if offline)
  const submitAction = useCallback(
    async (action: GunnyAction) => {
      if (isOnline && config.roomId) {
        try {
          const next = await postGunnyOnlineAction(config, action);
          if (next) {
            setGameState(next);
            return;
          }
        } catch {
          // Graceful fallback to local execution if network drops
          setIsOnline(false);
        }
      }
      setGameState((prev) => {
        const res = applyGunnyAction(prev, myActorId, action);
        return res.ok ? res.state : prev;
      });
    },
    [isOnline, config, myActorId],
  );

  // Power charging loop while user holds FIRE button or Spacebar
  useEffect(() => {
    if (!isCharging) return;
    let rafId = 0;
    let prevTs = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - prevTs) / 1000);
      prevTs = now;
      let next = chargePowerRef.current + chargeDirRef.current * dt * 62;
      if (next >= 100) {
        next = 100;
        chargeDirRef.current = -1;
      } else if (next <= 0) {
        next = 0;
        chargeDirRef.current = 1;
      }
      chargePowerRef.current = next;
      setChargePower(next);
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [isCharging]);

  // Turn countdown timer (auto-skips on timeout during player's turn)
  useEffect(() => {
    if (gameState.phase !== 'playing' || isReplaying) return;
    const id = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - turnStartMsRef.current) / 1000);
      const rem = Math.max(0, GUNNY_WORLD.TURN_DURATION_SEC - elapsed);
      setTurnSecondsLeft(rem);
      if (rem === 0 && isMyTurn && !isCharging) {
        void submitAction({ type: 'skip' });
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [gameState.phase, isReplaying, isMyTurn, isCharging, submitAction]);

  // Autonomous Bot AI & Boss Raid Turn Loop
  useEffect(() => {
    if (gameState.phase !== 'playing' || isReplaying) return;
    const active = gameState.actors.find((a) => a.id === gameState.activeActorId && a.alive);
    if (!active) return;
    if (active.kind !== 'bot' && active.kind !== 'boss') return;

    const timer = window.setTimeout(() => {
      if (isOnline && config.roomId) {
        void postGunnyStepAi(config).then((fresh) => {
          if (fresh) setGameState(fresh);
        });
        return;
      }

      setGameState((prev) => {
        const cur = prev.actors.find((a) => a.id === prev.activeActorId && a.alive);
        if (!cur) return prev;
        if (cur.kind === 'boss') {
          return executeBossTurn(prev, cur.id);
        }
        if (cur.kind === 'bot') {
          const actions = buildBotTurnActions(prev, cur.id);
          let st = prev;
          for (const act of actions) {
            const r = applyGunnyAction(st, cur.id, act);
            if (r.ok) st = r.state;
          }
          return st;
        }
        return prev;
      });
    }, 780);

    return () => window.clearTimeout(timer);
  }, [gameState.phase, gameState.activeActorId, gameState.turnNumber, isReplaying, isOnline, config]);

  // Match finish score emission
  const scoreReport = useMemo<GunnyScoreReport | null>(() => {
    if (gameState.phase !== 'finished') return null;
    return buildGunnyScoreReport(gameState, myActorId);
  }, [gameState, myActorId]);

  useEffect(() => {
    if (!scoreReport || scoreReportedRef.current) return;
    scoreReportedRef.current = true;
    playGunnySound(scoreReport.won ? 'victory' : 'defeat', muted);
    onScoreUpdated?.(scoreReport);
  }, [scoreReport, muted, onScoreUpdated]);

  // Android Hardware Back interception
  useEffect(() => {
    if (!backHandlerRef) return;
    backHandlerRef.current = () => {
      if (gameState.phase === 'finished') {
        onClose();
        return true;
      }
      if (showLeaveConfirm) {
        setShowLeaveConfirm(false);
        return true;
      }
      setShowLeaveConfirm(true);
      return true;
    };
    return () => {
      if (backHandlerRef.current) backHandlerRef.current = null;
    };
  }, [backHandlerRef, gameState.phase, showLeaveConfirm, onClose]);

  const handleMoveStep = useCallback(
    (dir: -1 | 1) => {
      setAimFacing(dir);
      playGunnySound('move_tick', muted);
      void submitAction({ type: 'move', direction: dir, steps: 4 });
    },
    [muted, submitAction],
  );

  const handleAdjustAngle = useCallback(
    (delta: number) => {
      setAimAngle((prev) =>
        Math.max(myWeapon.minAngle, Math.min(myWeapon.maxAngle, prev + delta)),
      );
    },
    [myWeapon.minAngle, myWeapon.maxAngle],
  );

  const handleUseItem = useCallback(
    (itemId: ItemId) => {
      if (itemId === 'heal') playGunnySound('heal', muted);
      else if (itemId === 'vane') playGunnySound('vane', muted);
      else if (itemId === 'frost') playGunnySound('frost', muted);
      else playGunnySound('item', muted);
      void submitAction({ type: 'use_item', itemId });
    },
    [muted, submitAction],
  );

  const handleTogglePow = useCallback(() => {
    playGunnySound('pow', muted);
    void submitAction({ type: 'toggle_pow' });
  }, [muted, submitAction]);

  const handleStartCharge = useCallback(() => {
    chargePowerRef.current = 4;
    chargeDirRef.current = 1;
    setChargePower(4);
    setIsCharging(true);
  }, []);

  const handleReleaseFire = useCallback(() => {
    setIsCharging(false);
    const power = Math.max(8, Math.round(chargePowerRef.current));
    setLastPower(power);
    setChargePower(0);
    chargePowerRef.current = 0;
    const secsUsed = Math.round((Date.now() - turnStartMsRef.current) / 1000);
    void submitAction({
      type: 'fire',
      angle: aimAngle,
      power,
      facing: aimFacing,
      turnSecondsUsed: secsUsed,
    });
  }, [aimAngle, aimFacing, submitAction]);

  // Desktop preview keyboard support (Arrow keys + Spacebar)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isMyTurn || isReplaying || gameState.phase !== 'playing') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleMoveStep(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleMoveStep(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        handleAdjustAngle(1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleAdjustAngle(-1);
      } else if (e.code === 'Space' && !isCharging) {
        e.preventDefault();
        handleStartCharge();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' && isCharging) {
        e.preventDefault();
        handleReleaseFire();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    isMyTurn,
    isReplaying,
    gameState.phase,
    isCharging,
    handleMoveStep,
    handleAdjustAngle,
    handleStartCharge,
    handleReleaseFire,
  ]);

  const handleConfirmLeave = useCallback(() => {
    if (isOnline && config.roomId) {
      void postGunnyLeaveRoom(config);
    }
    onClose();
  }, [isOnline, config, onClose]);

  const handleRematch = useCallback(() => {
    scoreReportedRef.current = false;
    lastReplaySeqRef.current = 0;
    setIsReplaying(false);
    setIsOnline(false);
    setLastPower(null);
    setGameState(createLocalGunnyGame(config));
  }, [config]);

  const rootStyle = {
    '--gn-safe-top': `${safeAreaTop}px`,
    '--gn-safe-bottom': `${safeAreaBottom}px`,
  } as CSSProperties;

  return (
    <div
      className={`gunny-overlay gunny-overlay--${config.theme}${
        containerMode === 'contained' ? ' gunny-overlay--contained' : ''
      }`}
      style={rootStyle}
      data-testid="gunny-game-overlay"
    >
      <div className="gunny-stage-wrap">
        <GunnyCanvas
          state={gameState}
          myActorId={myActorId}
          aimAngle={aimAngle}
          aimFacing={aimFacing}
          chargePower={chargePower}
          isCharging={isCharging}
          overviewZoom={overviewZoom}
          recenterSignal={recenterSignal}
          strings={strings}
          onReplayImpact={(info) => {
            if (info.hasPitKo) playGunnySound('pit_ko', muted);
            else if (info.isCrit) playGunnySound('crit', muted);
            else if (info.isFrost) playGunnySound('frost', muted);
            else playGunnySound('explosion', muted);
          }}
          onReplayComplete={() => setIsReplaying(false)}
        />
      </div>

      <GunnyHud
        state={gameState}
        myActor={myActor}
        isMyTurn={isMyTurn}
        isReplaying={isReplaying}
        turnSecondsLeft={turnSecondsLeft}
        aimAngle={aimAngle}
        aimFacing={aimFacing}
        chargePower={chargePower}
        lastPower={lastPower}
        isCharging={isCharging}
        muted={muted}
        overviewZoom={overviewZoom}
        strings={strings}
        showLeaveConfirm={showLeaveConfirm}
        scoreReport={scoreReport}
        onMoveStep={handleMoveStep}
        onAdjustAngle={handleAdjustAngle}
        onUseItem={handleUseItem}
        onTogglePow={handleTogglePow}
        onStartCharge={handleStartCharge}
        onReleaseFire={handleReleaseFire}
        onSkipTurn={() => {
          void submitAction({ type: 'skip' });
        }}
        onToggleMute={() => setMuted((prev) => !prev)}
        onToggleZoom={() => setOverviewZoom((prev) => !prev)}
        onRecenter={() => setRecenterSignal((s) => s + 1)}
        onRequestLeave={() => setShowLeaveConfirm(true)}
        onCancelLeave={() => setShowLeaveConfirm(false)}
        onConfirmLeave={handleConfirmLeave}
        onRematch={handleRematch}
      />
    </div>
  );
}

export default GunnyGameOverlay;
