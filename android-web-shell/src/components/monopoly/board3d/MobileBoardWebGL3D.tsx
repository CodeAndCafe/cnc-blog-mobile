import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { LocaleCode, ThemeMode } from '../../../shell/shellTypes';
import { BOARD_TILES, getTileName } from '../boardData';
import { hitTestTileFromNorm, isInCenterDiceZone } from '../monopolyBoardMath';
import { getMonopolyStrings } from '../monopolyStrings';
import type { CardDeckType, CardSentiment, GameSpeed, MonopolyGameState } from '../monopolyTypes';
import { Board3DSimulation, worldXZToNorm } from './mobileBoard3dSim';
import { MobileCanvas3dFallback } from './mobileCanvas3dFallback';
import { MobileWebglScene } from './mobileWebglScene';
import './MobileBoardWebGL3D.css';

export interface MobileBoardWebGL3DProps {
  state: MonopolyGameState;
  locale: LocaleCode;
  theme: ThemeMode;
  selectedTileIndex: number | null;
  onSelectTile: (tileIndex: number) => void;
  isRollingDice: boolean;
  diceRollNonce?: number;
  gameSpeed?: GameSpeed;
  cardSpotlight?: { tileIndex: number; deck: CardDeckType; nonce: number } | null;
  cardMoodBurst?: { tileIndex: number; sentiment: CardSentiment; nonce: number } | null;
  canQuickRoll: boolean;
  onQuickRoll: () => void;
  resetSignal?: number;
}

const DRAG_THRESHOLD_PX = 8;

function get3dDpr(): number {
  if (typeof window === 'undefined') return 1;
  const isMobile =
    (typeof window.innerWidth === 'number' && window.innerWidth <= 768) ||
    (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);
  return Math.min(window.devicePixelRatio || 1, isMobile ? 1.25 : 1.5);
}

const MobileBoardWebGL3D = memo(function MobileBoardWebGL3D({
  state,
  locale,
  theme,
  selectedTileIndex,
  onSelectTile,
  isRollingDice,
  diceRollNonce = 0,
  gameSpeed = 'normal',
  cardSpotlight = null,
  cardMoodBurst = null,
  canQuickRoll,
  onQuickRoll,
  resetSignal = 0,
}: MobileBoardWebGL3DProps) {
  const [engineKind, setEngineKind] = useState<'webgl2' | 'canvas3d'>('webgl2');
  const [followCam, setFollowCam] = useState<boolean>(true);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simRef = useRef<Board3DSimulation | null>(null);
  if (!simRef.current) simRef.current = new Board3DSimulation();

  const webglRef = useRef<MobileWebglScene | null>(null);
  const fallbackRef = useRef<MobileCanvas3dFallback | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number>(0);
  const dirtyRef = useRef<boolean>(true);
  const dimsRef = useRef<{ cssW: number; cssH: number; dpr: number }>({ cssW: 0, cssH: 0, dpr: 1 });

  const stateRef = useRef(state);
  stateRef.current = state;
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const selectedRef = useRef(selectedTileIndex);
  selectedRef.current = selectedTileIndex;
  const canRollRef = useRef(canQuickRoll);
  canRollRef.current = canQuickRoll;

  // Gesture state in refs (ZERO React re-renders during orbit / pinch!)
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureRef = useRef<{
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    pinchDist: number;
    totalMoved: number;
  } | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number }>({ time: 0, x: 0, y: 0 });
  const wakeRef = useRef<(() => void) | null>(null);

  const markDirtyAndWake = useCallback(() => {
    dirtyRef.current = true;
    wakeRef.current?.();
  }, []);

  // Sync game state -> shared 3D simulation
  useEffect(() => {
    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    simRef.current?.syncState(state, reducedMotion);
    markDirtyAndWake();
  }, [state, locale, theme, selectedTileIndex, markDirtyAndWake]);

  useEffect(() => {
    simRef.current?.setGameSpeed(gameSpeed);
  }, [gameSpeed]);

  const lastSpotNonceRef = useRef<number>(0);
  useEffect(() => {
    if (!cardSpotlight || cardSpotlight.nonce === lastSpotNonceRef.current) return;
    lastSpotNonceRef.current = cardSpotlight.nonce;
    simRef.current?.triggerCardSpotlight(cardSpotlight.tileIndex, cardSpotlight.deck);
    markDirtyAndWake();
  }, [cardSpotlight, markDirtyAndWake]);

  const lastMoodNonceRef = useRef<number>(0);
  useEffect(() => {
    if (!cardMoodBurst || cardMoodBurst.nonce === lastMoodNonceRef.current) return;
    lastMoodNonceRef.current = cardMoodBurst.nonce;
    simRef.current?.triggerCardMoodBurst(cardMoodBurst.tileIndex, cardMoodBurst.sentiment);
    markDirtyAndWake();
  }, [cardMoodBurst, markDirtyAndWake]);

  // Trigger 3D dice tumble on local or remote SSE roll triggers
  useEffect(() => {
    if (!isRollingDice && diceRollNonce === 0) return;
    if (isRollingDice) {
      simRef.current?.triggerDiceRoll(stateRef.current.lastDice, stateRef.current.lastDiceWasDoubles);
      markDirtyAndWake();
    }
  }, [isRollingDice, diceRollNonce, markDirtyAndWake]);

  useEffect(() => {
    if (simRef.current) {
      simRef.current.followCam = followCam;
      markDirtyAndWake();
    }
  }, [followCam, markDirtyAndWake]);

  useEffect(() => {
    if (resetSignal > 0) {
      simRef.current?.resetCamera();
      markDirtyAndWake();
    }
  }, [resetSignal, markDirtyAndWake]);

  // Mount WebGL2 renderer (with automatic seamless Canvas2D 3D fallback on null or contextlost)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const sim = simRef.current!;

    const scene = MobileWebglScene.tryCreate(canvas);
    if (scene) {
      webglRef.current = scene;
      fallbackRef.current = null;
      setEngineKind('webgl2');
    } else {
      webglRef.current = null;
      fallbackRef.current = new MobileCanvas3dFallback();
      setEngineKind('canvas3d');
    }

    const syncCanvasSize = (): { cssW: number; cssH: number; dpr: number } => {
      const rect = canvas.getBoundingClientRect();
      const cssW = Math.max(1, Math.round(rect.width || canvas.clientWidth || 320));
      const cssH = Math.max(1, Math.round(rect.height || canvas.clientHeight || 320));
      const dpr = get3dDpr();
      if (
        dimsRef.current.cssW !== cssW ||
        dimsRef.current.cssH !== cssH ||
        dimsRef.current.dpr !== dpr
      ) {
        dimsRef.current = { cssW, cssH, dpr };
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
        dirtyRef.current = true;
      }
      return dimsRef.current;
    };

    const stopLoop = () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };

    const tick = (now: number) => {
      rafRef.current = null;
      if (document.hidden) return;
      const dt = lastTsRef.current > 0 ? Math.min(0.05, (now - lastTsRef.current) / 1000) : 0.016;
      lastTsRef.current = now;

      const { cssW, cssH, dpr } = syncCanvasSize();
      const animating = sim.step(dt, stateRef.current);

      const shouldDraw = animating || dirtyRef.current;
      if (shouldDraw) {
        dirtyRef.current = false;
        if (webglRef.current) {
          webglRef.current.render(
            sim,
            stateRef.current,
            localeRef.current,
            themeRef.current,
            selectedRef.current,
            Math.round(cssW * dpr),
            Math.round(cssH * dpr),
            markDirtyAndWake,
          );
        } else if (fallbackRef.current) {
          fallbackRef.current.render(
            canvas,
            sim,
            stateRef.current,
            localeRef.current,
            themeRef.current,
            selectedRef.current,
            cssW,
            cssH,
            dpr,
            markDirtyAndWake,
          );
        }
      }

      if (animating) {
        rafRef.current = window.requestAnimationFrame(tick);
      } else {
        lastTsRef.current = 0;
      }
    };

    const wake = () => {
      if (rafRef.current !== null || document.hidden) return;
      lastTsRef.current = 0;
      rafRef.current = window.requestAnimationFrame(tick);
    };
    wakeRef.current = wake;

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      if (webglRef.current) {
        try {
          webglRef.current.dispose();
        } catch {
          // Ignore disposal errors on lost context
        }
        webglRef.current = null;
      }
      fallbackRef.current = new MobileCanvas3dFallback();
      setEngineKind('canvas3d');
      dirtyRef.current = true;
      wake();
    };

    const handleVisibility = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        dirtyRef.current = true;
        wake();
      }
    };

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        dirtyRef.current = true;
        wake();
      });
      ro.observe(canvas);
    }

    canvas.addEventListener('webglcontextlost', handleContextLost);
    document.addEventListener('visibilitychange', handleVisibility);
    dirtyRef.current = true;
    wake();

    return () => {
      wakeRef.current = null;
      stopLoop();
      ro?.disconnect();
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (webglRef.current) {
        webglRef.current.dispose();
        webglRef.current = null;
      }
      fallbackRef.current = null;
    };
  }, [markDirtyAndWake]);

  const handlePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try {
        canvas?.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic events in tests may not support capture
      }

      if (pointersRef.current.size === 1) {
        gestureRef.current = {
          startX: e.clientX,
          startY: e.clientY,
          lastX: e.clientX,
          lastY: e.clientY,
          pinchDist: 0,
          totalMoved: 0,
        };
      } else if (pointersRef.current.size === 2) {
        const pts = Array.from(pointersRef.current.values());
        const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        gestureRef.current = {
          startX: (pts[0].x + pts[1].x) * 0.5,
          startY: (pts[0].y + pts[1].y) * 0.5,
          lastX: (pts[0].x + pts[1].x) * 0.5,
          lastY: (pts[0].y + pts[1].y) * 0.5,
          pinchDist: dist,
          totalMoved: DRAG_THRESHOLD_PX + 1,
        };
      }
    },
    [],
  );

  const handlePointerMove = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      if (!pointersRef.current.has(e.pointerId)) return;
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const g = gestureRef.current;
      const sim = simRef.current;
      if (!g || !sim) return;

      if (pointersRef.current.size >= 2) {
        const pts = Array.from(pointersRef.current.values());
        const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        if (g.pinchDist > 0) {
          sim.zoomBy(dist / g.pinchDist);
        }
        g.pinchDist = dist;
        g.totalMoved = DRAG_THRESHOLD_PX + 1;
        markDirtyAndWake();
        return;
      }

      const dx = e.clientX - g.lastX;
      const dy = e.clientY - g.lastY;
      g.lastX = e.clientX;
      g.lastY = e.clientY;
      g.totalMoved += Math.hypot(dx, dy);

      if (g.totalMoved > DRAG_THRESHOLD_PX * 0.5) {
        sim.orbitBy(-dx * 0.0085, dy * 0.0065);
        markDirtyAndWake();
      }
    },
    [markDirtyAndWake],
  );

  const handlePointerUp = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      pointersRef.current.delete(e.pointerId);
      try {
        if (canvas?.hasPointerCapture?.(e.pointerId)) {
          canvas.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }

      const g = gestureRef.current;
      if (pointersRef.current.size > 0) return;
      gestureRef.current = null;
      if (!g || g.totalMoved > DRAG_THRESHOLD_PX) return;

      // Check Double-Tap Reset (< 300ms & < 24px)
      const now = performance.now();
      const prevTap = lastTapRef.current;
      if (now - prevTap.time < 300 && Math.hypot(e.clientX - prevTap.x, e.clientY - prevTap.y) < 24) {
        lastTapRef.current = { time: 0, x: 0, y: 0 };
        simRef.current?.resetCamera();
        markDirtyAndWake();
        return;
      }
      lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };

      // Exact 3D Ray-Pick Tile Tap!
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = 1 - ((e.clientY - rect.top) / rect.height) * 2;
      const hitWorld =
        webglRef.current?.rayPickBoardWorld(ndcX, ndcY) ??
        fallbackRef.current?.rayPickBoardWorld(ndcX, ndcY) ??
        null;
      if (!hitWorld) return;
      const { u, v } = worldXZToNorm(hitWorld.x, hitWorld.z);
      const tileIdx = hitTestTileFromNorm(u, v);
      if (tileIdx >= 0) {
        onSelectTile(tileIdx);
      } else if (canRollRef.current && isInCenterDiceZone(u, v)) {
        onQuickRoll();
      }
    },
    [markDirtyAndWake, onSelectTile, onQuickRoll],
  );

  const str = getMonopolyStrings(locale);

  return (
    <div
      className="mp-board-viewport mp-board-viewport--3d"
      data-board-engine={engineKind}
    >
      <canvas
        ref={canvasRef}
        className="mp-3d-canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={(e) => {
          simRef.current?.zoomBy(e.deltaY > 0 ? 0.92 : 1.08);
          markDirtyAndWake();
        }}
      />

      {/* Subtle 3D Engine Badge & Follow-Cam Toggle (>= 44px touch target) */}
      <div className="mp-3d-hud">
        <span className="mp-3d-engine-badge" data-testid="mp-3d-engine-badge">
          {engineKind === 'webgl2' ? str.webglBadge : str.canvas3dBadge}
        </span>
        <button
          type="button"
          className={followCam ? 'mp-3d-chip mp-3d-chip--on' : 'mp-3d-chip'}
          onClick={() => setFollowCam((prev) => !prev)}
          aria-pressed={followCam}
        >
          {followCam ? str.followOn : str.followOff}
        </button>
      </div>

      {/* Lightweight Screen-Reader & Test Accessible 40-Tile Hit-List */}
      <div className="mp-sr-tile-list" role="region" aria-label={str.boardEyebrow}>
        {BOARD_TILES.map((tile) => (
          <button
            key={tile.index}
            type="button"
            className="mp-sr-tile-btn"
            onClick={() => onSelectTile(tile.index)}
            aria-label={getTileName(tile, locale)}
          >
            {getTileName(tile, locale)}
          </button>
        ))}
        {canQuickRoll && (
          <button type="button" className="mp-sr-tile-btn" onClick={onQuickRoll}>
            {str.rollDiceBtn}
          </button>
        )}
      </div>
    </div>
  );
});

export default MobileBoardWebGL3D;
