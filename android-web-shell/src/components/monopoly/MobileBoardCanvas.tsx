import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { LocaleCode } from '../../shell/shellTypes';
import {
  BOARD_TILES,
  COLOR_GROUP_PALETTES,
  PLAYER_COLORS,
  TOKEN_BY_ID,
  formatVndK,
  getTileName,
  getTileShortName,
  resolveMonopolyAssetUrl,
} from './boardData';
import { Dice3DMini } from './Dice3DMini';
import { MobileFxCanvas } from './MobileFxCanvas';
import {
  computeCompletedMonopolies,
  computeTileStepPath,
  getTileCenterNorm,
  getTileGridPos,
  getTokenSlotNorm,
} from './monopolyBoardMath';
import { getMonopolyStrings } from './monopolyStrings';
import { getPacingTimings } from './monopolyPacing';
import type {
  BoardTileSpec,
  CardDeckType,
  CardSentiment,
  GameSpeed,
  MonopolyGameState,
  PlayerState,
  PropertyState,
} from './monopolyTypes';

export interface CardSpotlightEffect {
  tileIndex: number;
  deck: CardDeckType;
  nonce: number;
}

export interface CardMoodBurstEffect {
  tileIndex: number;
  sentiment: CardSentiment;
  nonce: number;
}

export interface MobileBoardCanvasProps {
  state: MonopolyGameState;
  locale: LocaleCode;
  selectedTileIndex: number | null;
  onSelectTile: (tileIndex: number) => void;
  isRollingDice: boolean;
  diceRollNonce?: number;
  gameSpeed?: GameSpeed;
  cardSpotlight?: CardSpotlightEffect | null;
  cardMoodBurst?: CardMoodBurstEffect | null;
  canQuickRoll: boolean;
  onQuickRoll: () => void;
  perspective25d: boolean;
  zoomed: boolean;
  onZoomedChange?: (nextZoomed: boolean) => void;
}

const DRAG_THRESHOLD_PX = 8;
const MAX_SCALE = 2.15;
const MIN_SCALE = 1;
const ZOOM_TOGGLE_SCALE = 1.68;

const BuildingSprites = memo(function BuildingSprites({ prop }: { prop: PropertyState }) {
  if (prop.hotel) {
    return (
      <span className="mp-bldg-row" aria-label="Hotel">
        <span className="mp-hotel-sprite mp-bldg-pop" />
      </span>
    );
  }
  if (prop.houses <= 0) return null;
  return (
    <span className="mp-bldg-row" aria-label={`${prop.houses} houses`}>
      {Array.from({ length: prop.houses }, (_, idx) => (
        <span key={idx} className="mp-house-sprite mp-bldg-pop" />
      ))}
    </span>
  );
});

interface MobileTileCellProps {
  tile: BoardTileSpec;
  locale: LocaleCode;
  prop: PropertyState | undefined;
  ownerColor: string | undefined;
  isSelected: boolean;
  isCurrentPos: boolean;
  isMonopoly: boolean;
  spotlightDeck: CardDeckType | null;
  imgFailed: boolean;
  mortgagedLabel: string;
  jailCellLabel: string;
  jailVisitLabel: string;
  onMarkImgFailed: (key: string) => void;
  onTapTile: (tileIndex: number) => void;
}

const MobileTileCell = memo(function MobileTileCell({
  tile,
  locale,
  prop,
  ownerColor,
  isSelected,
  isCurrentPos,
  isMonopoly,
  spotlightDeck,
  imgFailed,
  mortgagedLabel,
  jailCellLabel,
  jailVisitLabel,
  onMarkImgFailed,
  onTapTile,
}: MobileTileCellProps) {
  const { row, col, side } = getTileGridPos(tile.index);
  const palette = tile.colorGroup ? COLOR_GROUP_PALETTES[tile.colorGroup] : undefined;
  const artUrl = tile.artworkFile ? resolveMonopolyAssetUrl(tile.artworkFile) : null;
  const shortLabel = getTileShortName(tile, locale);
  const isJailTile = tile.index === 10;

  return (
    <button
      type="button"
      className={[
        'mp-tile',
        `mp-tile--${side}`,
        `mp-tile--${tile.type}`,
        isSelected ? 'mp-tile--selected' : '',
        isCurrentPos ? 'mp-tile--active' : '',
        isMonopoly && ownerColor ? 'mp-tile--monopoly' : '',
        spotlightDeck === 'chance' ? 'mp-tile--spotlight-chance' : '',
        spotlightDeck === 'community_chest' ? 'mp-tile--spotlight-chest' : '',
        prop?.mortgaged ? 'mp-tile--mortgaged' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={{
        gridRow: row,
        gridColumn: col,
        ...(ownerColor ? { boxShadow: `inset 0 0 0 2px ${ownerColor}` } : {}),
      }}
      onClick={() => onTapTile(tile.index)}
      aria-label={getTileName(tile, locale)}
    >
      {palette && (
        <span
          className={`mp-tile-band mp-tile-band--${side}`}
          style={{ backgroundColor: palette.hex }}
        >
          {prop && <BuildingSprites prop={prop} />}
        </span>
      )}

      {isJailTile ? (
        <span className="mp-jail-split">
          <span className="mp-jail-cell">
            <span className="mp-jail-bars-mini" aria-hidden="true" />
            <span className="mp-jail-cell-txt">{jailCellLabel}</span>
          </span>
          <span className="mp-jail-visit-txt">{jailVisitLabel}</span>
        </span>
      ) : (
        <span className="mp-tile-inner">
          {artUrl && !imgFailed && (
            <img
              src={artUrl}
              alt=""
              className="mp-tile-art"
              decoding="async"
              onError={() => onMarkImgFailed(`tile-${tile.index}`)}
            />
          )}
          <span className="mp-tile-name">{shortLabel}</span>
          {tile.price ? (
            <span className="mp-tile-price">{formatVndK(tile.price)}</span>
          ) : tile.taxAmount ? (
            <span className="mp-tile-price mp-tile-price--tax">
              -{formatVndK(tile.taxAmount)}
            </span>
          ) : null}
        </span>
      )}

      {prop?.mortgaged && <span className="mp-mortgage-seal">{mortgagedLabel}</span>}

      {ownerColor && (
        <span className="mp-owner-dot" style={{ backgroundColor: ownerColor }} />
      )}
    </button>
  );
});

interface TokenAnimTrack {
  curX: number;
  curY: number;
  queue: Array<{ x: number; y: number }>;
  segStartX: number;
  segStartY: number;
  segTargetX: number;
  segTargetY: number;
  segProgress: number;
  segDurMs: number;
  waitMs: number;
  active: boolean;
  lastTile: number;
  lastInJail: boolean;
}

export const MobileBoardCanvas = memo(function MobileBoardCanvas({
  state,
  locale,
  selectedTileIndex,
  onSelectTile,
  isRollingDice,
  diceRollNonce = 0,
  gameSpeed = 'normal',
  cardSpotlight = null,
  cardMoodBurst = null,
  canQuickRoll,
  onQuickRoll,
  perspective25d,
  zoomed,
  onZoomedChange,
}: MobileBoardCanvasProps) {
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const timings = getPacingTimings(gameSpeed);
  const timingsRef = useRef(timings);
  timingsRef.current = timings;
  const isRollingDiceRef = useRef(isRollingDice);
  isRollingDiceRef.current = isRollingDice;

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const tokenElRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const tokenAnimMapRef = useRef<Map<string, TokenAnimTrack>>(new Map());
  const tokenRafRef = useRef<number | null>(null);
  const tokenLastTsRef = useRef<number>(0);

  // Camera transform refs (ZERO React re-renders during touch pan/pinch!)
  const camRef = useRef<{ x: number; y: number; scale: number; dragging: boolean }>({
    x: 0,
    y: 0,
    scale: 1,
    dragging: false,
  });
  const camRafRef = useRef<number | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragOriginRef = useRef<{
    startX: number;
    startY: number;
    camX: number;
    camY: number;
    pinchDist: number;
    pinchScale: number;
    maxMoved: number;
  } | null>(null);
  const suppressClickUntilRef = useRef<number>(0);
  const lastTapRef = useRef<{ time: number; x: number; y: number }>({ time: 0, x: 0, y: 0 });
  const perspectiveRef = useRef<boolean>(perspective25d);
  perspectiveRef.current = perspective25d;

  const str = getMonopolyStrings(locale);

  const playerColorById = useMemo(() => {
    const map = new Map<string, string>();
    state.players.forEach((p, idx) => {
      map.set(p.id, PLAYER_COLORS[idx % PLAYER_COLORS.length]);
    });
    return map;
  }, [state.players]);

  const completedMonopolies = useMemo(() => computeCompletedMonopolies(state), [state]);

  const activePlayer = state.players[state.currentPlayerIndex];

  // Build deterministic slot coordinates per active player
  const tokenTargets = useMemo(() => {
    const groups = new Map<string, PlayerState[]>();
    for (const p of state.players) {
      if (p.bankrupt) continue;
      const key = `${p.position}-${p.inJail ? 'j' : 'v'}`;
      const list = groups.get(key) ?? [];
      list.push(p);
      groups.set(key, list);
    }
    const result: Array<{ player: PlayerState; nx: number; ny: number; color: string }> = [];
    for (const list of groups.values()) {
      list.forEach((p, idx) => {
        const slot = getTokenSlotNorm(p.position, p.inJail, idx, list.length);
        result.push({
          player: p,
          nx: slot.x,
          ny: slot.y,
          color: playerColorById.get(p.id) ?? '#0071e3',
        });
      });
    }
    return result;
  }, [state.players, playerColorById]);

  const applyCameraTransformNow = useCallback(() => {
    const el = frameRef.current;
    if (!el) return;
    const { x, y, scale, dragging } = camRef.current;
    el.classList.toggle('mp-board-frame--dragging', dragging);
    const tilt = perspectiveRef.current ? 'perspective(1050px) rotateX(20deg)' : '';
    if (scale > 1.005 || Math.abs(x) > 0.5 || Math.abs(y) > 0.5) {
      el.style.transform = `${tilt ? `${tilt} ` : ''}translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
    } else if (tilt) {
      el.style.transform = tilt;
    } else {
      el.style.transform = 'none';
    }
  }, []);

  const scheduleCameraTransform = useCallback(() => {
    if (camRafRef.current !== null) return;
    camRafRef.current = window.requestAnimationFrame(() => {
      camRafRef.current = null;
      applyCameraTransformNow();
    });
  }, [applyCameraTransformNow]);

  useEffect(() => {
    if (!zoomed) {
      camRef.current = { x: 0, y: 0, scale: 1, dragging: false };
    } else {
      const targetScale = Math.max(camRef.current.scale, ZOOM_TOGGLE_SCALE);
      if (activePlayer) {
        const c = getTileCenterNorm(activePlayer.position, activePlayer.inJail);
        camRef.current = {
          x: Math.max(-150, Math.min(150, (0.5 - c.x) * 210)),
          y: Math.max(-150, Math.min(150, (0.5 - c.y) * 210)),
          scale: targetScale,
          dragging: false,
        };
      } else {
        camRef.current = { x: 0, y: 0, scale: targetScale, dragging: false };
      }
    }
    applyCameraTransformNow();
  }, [zoomed, perspective25d, applyCameraTransformNow]);

  useEffect(() => {
    return () => {
      if (camRafRef.current !== null) window.cancelAnimationFrame(camRafRef.current);
      if (tokenRafRef.current !== null) window.cancelAnimationFrame(tokenRafRef.current);
    };
  }, []);

  // GPU-only translate3d tile-by-tile token animation (ZERO left/top layout thrashing!)
  const paintTokensDom = useCallback((nowMs: number) => {
    const grid = gridRef.current;
    const gridW = grid?.clientWidth || 360;
    const gridH = grid?.clientHeight || 360;
    const dtMs = tokenLastTsRef.current > 0 ? Math.min(50, nowMs - tokenLastTsRef.current) : 16;
    tokenLastTsRef.current = nowMs;

    let anyActive = false;
    for (const [id, track] of tokenAnimMapRef.current.entries()) {
      let liftPx = 0;
      let sx = 1;
      let sy = 1;

      if (track.active) {
        if (track.waitMs > 0) {
          track.waitMs = Math.max(0, track.waitMs - dtMs);
          anyActive = true;
        } else {
          track.segProgress += dtMs / track.segDurMs;
          if (track.segProgress >= 1) {
            track.curX = track.segTargetX;
            track.curY = track.segTargetY;
            const nextStep = track.queue.shift();
            if (nextStep) {
              track.segStartX = track.curX;
              track.segStartY = track.curY;
              track.segTargetX = nextStep.x;
              track.segTargetY = nextStep.y;
              track.segProgress = 0;
              anyActive = true;
            } else {
              track.active = false;
              track.segProgress = 1;
            }
          } else {
            anyActive = true;
          }

          if (track.active) {
            const t = Math.max(0, Math.min(1, track.segProgress));
            const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
            track.curX = track.segStartX + (track.segTargetX - track.segStartX) * ease;
            track.curY = track.segStartY + (track.segTargetY - track.segStartY) * ease;
            // Parabolic vertical hop + subtle squash-and-stretch on takeoff & landing
            const arc = Math.sin(t * Math.PI);
            liftPx = arc * 15;
            if (t < 0.16) {
              const sq = Math.sin((t / 0.16) * Math.PI);
              sx = 1 + sq * 0.14;
              sy = 1 - sq * 0.14;
            } else if (t > 0.84) {
              const sq = Math.sin(((t - 0.84) / 0.16) * Math.PI);
              sx = 1 + sq * 0.16;
              sy = 1 - sq * 0.16;
            } else {
              sx = 1 - arc * 0.06;
              sy = 1 + arc * 0.1;
            }
          }
        }
      }

      const el = tokenElRefs.current.get(id);
      if (el) {
        const px = track.curX * gridW;
        const py = track.curY * gridH - liftPx;
        el.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -50%) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
      }
    }

    if (anyActive && !document.hidden) {
      tokenRafRef.current = window.requestAnimationFrame(paintTokensDom);
    } else {
      tokenRafRef.current = null;
      tokenLastTsRef.current = 0;
    }
  }, []);

  useEffect(() => {
    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const map = tokenAnimMapRef.current;
    const activeIds = new Set<string>();
    let needsAnim = false;

    for (const { player, nx, ny } of tokenTargets) {
      activeIds.add(player.id);
      const prev = map.get(player.id);
      if (!prev) {
        map.set(player.id, {
          curX: nx,
          curY: ny,
          queue: [],
          segStartX: nx,
          segStartY: ny,
          segTargetX: nx,
          segTargetY: ny,
          segProgress: 1,
          segDurMs: timingsRef.current.tokenStepMs,
          waitMs: 0,
          active: false,
          lastTile: player.position,
          lastInJail: player.inJail,
        });
        continue;
      }

      if (prev.lastTile !== player.position || prev.lastInJail !== player.inJail) {
        const directJail = player.position === 10 && player.inJail && !prev.lastInJail;
        const stepTiles = computeTileStepPath(prev.lastTile, player.position, { directJail });
        prev.lastTile = player.position;
        prev.lastInJail = player.inJail;

        if (reducedMotion || stepTiles.length === 0) {
          prev.curX = nx;
          prev.curY = ny;
          prev.queue = [];
          prev.waitMs = 0;
          prev.active = false;
        } else {
          const waypoints: Array<{ x: number; y: number }> = [];
          for (let i = 0; i < stepTiles.length - 1; i += 1) {
            waypoints.push(getTileCenterNorm(stepTiles[i], false));
          }
          waypoints.push({ x: nx, y: ny });
          const first = waypoints.shift()!;
          const curTimings = timingsRef.current;
          const stepMs =
            stepTiles.length > 12 ? curTimings.tokenLongStepMs : curTimings.tokenStepMs;
          prev.segStartX = prev.curX;
          prev.segStartY = prev.curY;
          prev.segTargetX = first.x;
          prev.segTargetY = first.y;
          prev.segProgress = 0;
          prev.segDurMs = directJail ? curTimings.tokenDirectJailMs : stepMs;
          prev.waitMs = isRollingDiceRef.current ? Math.round(curTimings.diceRollMs * 0.72) : 0;
          prev.queue = waypoints;
          prev.active = true;
          needsAnim = true;
        }
      } else if (!prev.active && (Math.abs(prev.curX - nx) > 0.001 || Math.abs(prev.curY - ny) > 0.001)) {
        // Slot re-centering when another player arrives/leaves same tile
        prev.curX = nx;
        prev.curY = ny;
      }
    }

    for (const id of map.keys()) {
      if (!activeIds.has(id)) map.delete(id);
    }

    // Always paint immediately so initial positions or settled snaps update transform right away
    paintTokensDom(performance.now());
    if (needsAnim && tokenRafRef.current === null && !document.hidden) {
      tokenLastTsRef.current = 0;
      tokenRafRef.current = window.requestAnimationFrame(paintTokensDom);
    }
  }, [tokenTargets, paintTokensDom]);

  // Reposition pixel-based translate3d tokens on resize
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      paintTokensDom(performance.now());
    });
    ro.observe(grid);
    return () => ro.disconnect();
  }, [paintTokensDom]);

  const markImgFailed = useCallback((key: string) => {
    setFailedImages((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  }, []);

  const handleTapTile = useCallback(
    (tileIndex: number) => {
      if (performance.now() < suppressClickUntilRef.current) return;
      onSelectTile(tileIndex);
    },
    [onSelectTile],
  );

  // Gesture handling: 1-finger pan (when zoomed) + 2-finger pinch-zoom + double-tap reset
  const handlePointerDown = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const vp = viewportRef.current;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 1) {
      // Detect double-tap to reset camera cleanly
      const now = performance.now();
      const prevTap = lastTapRef.current;
      const dist = Math.hypot(e.clientX - prevTap.x, e.clientY - prevTap.y);
      if (now - prevTap.time < 300 && dist < 24 && camRef.current.scale > 1.05) {
        camRef.current = { x: 0, y: 0, scale: 1, dragging: false };
        applyCameraTransformNow();
        onZoomedChange?.(false);
        suppressClickUntilRef.current = now + 260;
        lastTapRef.current = { time: 0, x: 0, y: 0 };
        return;
      }
      lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };

      dragOriginRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        camX: camRef.current.x,
        camY: camRef.current.y,
        pinchDist: 0,
        pinchScale: camRef.current.scale,
        maxMoved: 0,
      };
    } else if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      const midX = (pts[0].x + pts[1].x) * 0.5;
      const midY = (pts[0].y + pts[1].y) * 0.5;
      dragOriginRef.current = {
        startX: midX,
        startY: midY,
        camX: camRef.current.x,
        camY: camRef.current.y,
        pinchDist: dist,
        pinchScale: camRef.current.scale,
        maxMoved: DRAG_THRESHOLD_PX + 1,
      };
      camRef.current.dragging = true;
      try {
        vp?.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic test events may lack active pointer capture
      }
    }
  }, [applyCameraTransformNow, onZoomedChange]);

  const handlePointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!pointersRef.current.has(e.pointerId)) return;
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const orig = dragOriginRef.current;
      if (!orig) return;

      if (pointersRef.current.size >= 2) {
        const pts = Array.from(pointersRef.current.values());
        const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        const midX = (pts[0].x + pts[1].x) * 0.5;
        const midY = (pts[0].y + pts[1].y) * 0.5;
        const nextScale = Math.max(
          MIN_SCALE,
          Math.min(MAX_SCALE, orig.pinchScale * (dist / Math.max(10, orig.pinchDist))),
        );
        const maxPan = (nextScale - 1) * 195;
        camRef.current.scale = nextScale;
        camRef.current.x = Math.max(-maxPan, Math.min(maxPan, orig.camX + (midX - orig.startX)));
        camRef.current.y = Math.max(-maxPan, Math.min(maxPan, orig.camY + (midY - orig.startY)));
        camRef.current.dragging = true;
        orig.maxMoved = Math.max(orig.maxMoved, DRAG_THRESHOLD_PX + 1);
        scheduleCameraTransform();
        return;
      }

      const dx = e.clientX - orig.startX;
      const dy = e.clientY - orig.startY;
      const moved = Math.hypot(dx, dy);
      if (moved > orig.maxMoved) orig.maxMoved = moved;

      if (camRef.current.scale <= 1.02) return;
      if (moved > DRAG_THRESHOLD_PX) {
        if (!camRef.current.dragging) {
          camRef.current.dragging = true;
          try {
            viewportRef.current?.setPointerCapture(e.pointerId);
          } catch {
            // Ignore synthetic events
          }
        }
        const maxPan = (camRef.current.scale - 1) * 205;
        camRef.current.x = Math.max(-maxPan, Math.min(maxPan, orig.camX + dx));
        camRef.current.y = Math.max(-maxPan, Math.min(maxPan, orig.camY + dy));
        scheduleCameraTransform();
      }
    },
    [scheduleCameraTransform],
  );

  const handlePointerEnd = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      pointersRef.current.delete(e.pointerId);
      try {
        if (viewportRef.current?.hasPointerCapture?.(e.pointerId)) {
          viewportRef.current.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
      if (pointersRef.current.size === 0) {
        const wasDragged = (dragOriginRef.current?.maxMoved ?? 0) > DRAG_THRESHOLD_PX;
        if (wasDragged) {
          suppressClickUntilRef.current = performance.now() + 260;
        }
        if (camRef.current.scale <= 1.05) {
          camRef.current.x = 0;
          camRef.current.y = 0;
          camRef.current.scale = 1;
          if (zoomed) onZoomedChange?.(false);
        } else if (!zoomed) {
          onZoomedChange?.(true);
        }
        camRef.current.dragging = false;
        dragOriginRef.current = null;
        applyCameraTransformNow();
      }
    },
    [applyCameraTransformNow, onZoomedChange, zoomed],
  );

  return (
    <div
      ref={viewportRef}
      className={
        perspective25d
          ? 'mp-board-viewport mp-board-viewport--25d'
          : 'mp-board-viewport mp-board-viewport--2d'
      }
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
    >
      <div
        ref={frameRef}
        className={perspective25d ? 'mp-board-frame mp-board-frame--25d' : 'mp-board-frame'}
      >
        <div ref={gridRef} className="mp-board-grid">
          {BOARD_TILES.map((tile) => {
            const prop = state.properties[tile.index];
            const ownerColor = prop?.ownerId ? playerColorById.get(prop.ownerId) : undefined;
            const isSelected = selectedTileIndex === tile.index;
            const isCurrentPos = Boolean(
              activePlayer && !activePlayer.bankrupt && activePlayer.position === tile.index,
            );
            const isMonopoly = Boolean(tile.colorGroup && completedMonopolies.has(tile.colorGroup));

            return (
              <MobileTileCell
                key={tile.index}
                tile={tile}
                locale={locale}
                prop={prop}
                ownerColor={ownerColor}
                isSelected={isSelected}
                isCurrentPos={isCurrentPos}
                isMonopoly={isMonopoly}
                spotlightDeck={
                  cardSpotlight && cardSpotlight.tileIndex === tile.index
                    ? cardSpotlight.deck
                    : null
                }
                imgFailed={Boolean(failedImages[`tile-${tile.index}`])}
                mortgagedLabel={str.mortgagedStamp}
                jailCellLabel={str.jailCellLabel}
                jailVisitLabel={str.jailVisitLabel}
                onMarkImgFailed={markImgFailed}
                onTapTile={handleTapTile}
              />
            );
          })}

          {/* Center Luxury Vietnamese Medallion Arena */}
          <div className="mp-board-center">
            {!failedImages['center'] && (
              <img
                src={resolveMonopolyAssetUrl('board-center.webp')}
                alt=""
                className="mp-center-bg"
                decoding="async"
                onError={() => markImgFailed('center')}
              />
            )}
            <div className="mp-center-scrim" />

            <div className="mp-center-content">
              <div className="mp-center-supply-bar">
                <span className="mp-supply-pill">
                  {str.supplyHouses}: {state.bankHousesRemaining}/32
                </span>
                <span className="mp-supply-pill">
                  {str.supplyHotels}: {state.bankHotelsRemaining}/12
                </span>
                {state.rules.freeParkingPot && (
                  <span className="mp-supply-pill mp-supply-pill--pot">
                    {str.supplyPot}: {formatVndK(state.freeParkingPot)}
                  </span>
                )}
              </div>

              <div className="mp-center-decks">
                <div
                  className={
                    cardSpotlight?.deck === 'chance'
                      ? 'mp-deck-card mp-deck-card--chance mp-deck-card--glow-chance'
                      : 'mp-deck-card mp-deck-card--chance'
                  }
                >
                  {!failedImages['deck-ch'] ? (
                    <img
                      src={resolveMonopolyAssetUrl('deck-chance.webp')}
                      alt={str.deckChance}
                      className="mp-deck-img"
                      decoding="async"
                      onError={() => markImgFailed('deck-ch')}
                    />
                  ) : (
                    <span>{str.deckChance}</span>
                  )}
                </div>

                <div className="mp-center-title-crest">
                  <span className="mp-crest-eyebrow">{str.boardEyebrow}</span>
                  <span className="mp-crest-title">{str.gameTitle.toUpperCase()}</span>
                </div>

                <div
                  className={
                    cardSpotlight?.deck === 'community_chest'
                      ? 'mp-deck-card mp-deck-card--chest mp-deck-card--glow-chest'
                      : 'mp-deck-card mp-deck-card--chest'
                  }
                >
                  {!failedImages['deck-cc'] ? (
                    <img
                      src={resolveMonopolyAssetUrl('deck-chest.webp')}
                      alt={str.deckChest}
                      className="mp-deck-img"
                      decoding="async"
                      onError={() => markImgFailed('deck-cc')}
                    />
                  ) : (
                    <span>{str.deckChest}</span>
                  )}
                </div>
              </div>

              <Dice3DMini
                dice={state.lastDice}
                rolling={isRollingDice}
                rollNonce={diceRollNonce}
                rollDurationMs={timings.diceRollMs}
                isDoubles={state.lastDiceWasDoubles}
                canRoll={canQuickRoll}
                onTapRoll={onQuickRoll}
                locale={locale}
              />

              <div className="mp-center-monuments">
                {(
                  ['monument-north.webp', 'monument-central.webp', 'monument-south.webp'] as const
                ).map((file) =>
                  !failedImages[file] ? (
                    <img
                      key={file}
                      src={resolveMonopolyAssetUrl(file)}
                      alt=""
                      className="mp-monument-thumb"
                      decoding="async"
                      onError={() => markImgFailed(file)}
                    />
                  ) : null,
                )}
              </div>
            </div>
          </div>

          {/* GPU-Accelerated Counter-Tilted Pedestal Player Tokens Layer */}
          <div className="mp-tokens-layer" aria-hidden="true">
            {tokenTargets.map(({ player, color }) => {
              const spec = TOKEN_BY_ID[player.tokenId];
              const isTurn = activePlayer?.id === player.id;
              const imgFailed = Boolean(failedImages[`tok-${spec.id}`]);
              return (
                <div
                  key={player.id}
                  ref={(el) => {
                    if (el) tokenElRefs.current.set(player.id, el);
                    else tokenElRefs.current.delete(player.id);
                  }}
                  data-tile-index={player.position}
                  className={[
                    'mp-token-pin',
                    isTurn ? 'mp-token-pin--turn' : '',
                    perspective25d ? 'mp-token-pin--upright' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={{ borderColor: color }}
                >
                  {isTurn && <span className="mp-token-turn-ring" />}
                  <span className="mp-token-pedestal" style={{ borderColor: color }}>
                    {!imgFailed ? (
                      <img
                        src={resolveMonopolyAssetUrl(spec.artworkFile)}
                        alt={spec.nameVi}
                        className="mp-token-pin-img"
                        decoding="async"
                        onError={() => markImgFailed(`tok-${spec.id}`)}
                      />
                    ) : (
                      <span
                        className="mp-token-pin-fallback"
                        style={{ backgroundColor: color }}
                      >
                        {spec.symbol}
                      </span>
                    )}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Unified Single-Canvas Particle & Event VFX Overlay */}
          <MobileFxCanvas
            state={state}
            locale={locale}
            cardSpotlight={cardSpotlight}
            cardMoodBurst={cardMoodBurst}
          />
        </div>
      </div>
    </div>
  );
});
