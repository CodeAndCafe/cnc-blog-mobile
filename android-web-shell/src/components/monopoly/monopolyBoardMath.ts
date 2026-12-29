import { COLOR_GROUP_ORDER, getGroupTileIndices } from './boardData';
import type { ColorGroup, MonopolyGameState } from './monopolyTypes';

export type BoardSide = 'bottom' | 'left' | 'top' | 'right' | 'corner';

export interface TileGridPos {
  row: number;
  col: number;
  side: BoardSide;
}

export interface TileRectNorm {
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
  side: BoardSide;
}

const TOTAL_FR = 12;
const CORNER_FR = 1.5;

/** Maps Monopoly tile index 0..39 to 1-indexed CSS grid row/col on an 11x11 board. */
export function getTileGridPos(index: number): TileGridPos {
  const safe = ((index % 40) + 40) % 40;
  if (safe === 0) return { row: 11, col: 11, side: 'corner' };
  if (safe < 10) return { row: 11, col: 11 - safe, side: 'bottom' };
  if (safe === 10) return { row: 11, col: 1, side: 'corner' };
  if (safe < 20) return { row: 11 - (safe - 10), col: 1, side: 'left' };
  if (safe === 20) return { row: 1, col: 1, side: 'corner' };
  if (safe < 30) return { row: 1, col: 1 + (safe - 20), side: 'top' };
  if (safe === 30) return { row: 1, col: 11, side: 'corner' };
  return { row: 1 + (safe - 30), col: 11, side: 'right' };
}

function trackStartNorm(idx1: number): number {
  if (idx1 === 1) return 0;
  if (idx1 === 11) return (TOTAL_FR - CORNER_FR) / TOTAL_FR;
  return (CORNER_FR + (idx1 - 2)) / TOTAL_FR;
}

function trackSizeNorm(idx1: number): number {
  return (idx1 === 1 || idx1 === 11 ? CORNER_FR : 1) / TOTAL_FR;
}

const TILE_RECT_CACHE: TileRectNorm[] = Array.from({ length: 40 }, (_, index) => {
  const { row, col, side } = getTileGridPos(index);
  const x = trackStartNorm(col);
  const y = trackStartNorm(row);
  const w = trackSizeNorm(col);
  const h = trackSizeNorm(row);
  return {
    x,
    y,
    w,
    h,
    cx: x + w * 0.5,
    cy: y + h * 0.5,
    side,
  };
});

/** Exact normalized rectangle (0..1) for any tile 0..39 on the 11x11 (1.5fr corner, 1fr side) board. */
export function getTileRectNorm(index: number): TileRectNorm {
  return TILE_RECT_CACHE[((index % 40) + 40) % 40];
}

/** Normalized center (0..1) for tile or Jail cell vs Just Visiting lane. */
export function getTileCenterNorm(index: number, inJail: boolean): { x: number; y: number } {
  const safe = ((index % 40) + 40) % 40;
  const r = TILE_RECT_CACHE[safe];
  let x = r.cx;
  let y = r.cy;
  if (safe === 10) {
    // Separate Jailed tokens inside the upper-right barred cell vs Just Visiting L-lane
    if (inJail) {
      x += 0.022;
      y -= 0.022;
    } else {
      x -= 0.024;
      y += 0.024;
    }
  }
  return { x, y };
}

/** Multi-token slot position in normalized (0..1) board space so pieces never overlap. */
export function getTokenSlotNorm(
  tileIndex: number,
  inJail: boolean,
  slotIdx: number,
  slotCount: number,
): { x: number; y: number } {
  const base = getTileCenterNorm(tileIndex, inJail);
  if (slotCount <= 1) return base;
  const spread = tileIndex % 10 === 0 ? 0.017 : 0.014;
  if (slotCount === 2) {
    const dir = slotIdx === 0 ? -1 : 1;
    return { x: base.x + dir * spread, y: base.y + dir * spread * 0.35 };
  }
  const ox = slotIdx % 2 === 0 ? -spread : spread;
  const oy = slotIdx < 2 ? -spread : spread;
  return { x: base.x + ox, y: base.y + oy };
}

/**
 * Computes tile-by-tile perimeter step sequence around corners from `fromIndex` to `toIndex`.
 * Prevents ugly diagonal chord teleportation across the center arena!
 */
export function computeTileStepPath(
  fromIndex: number,
  toIndex: number,
  options?: { directJail?: boolean },
): number[] {
  const start = ((fromIndex % 40) + 40) % 40;
  const end = ((toIndex % 40) + 40) % 40;
  if (start === end) return [];
  if (options?.directJail) return [end];

  const fwdDist = (end - start + 40) % 40;
  const bwdDist = (start - end + 40) % 40;

  // Backward card (e.g. CH11 move back 3 spaces) takes short backward path
  if (bwdDist > 0 && bwdDist <= 6 && fwdDist > 12) {
    const steps: number[] = [];
    for (let s = 1; s <= bwdDist; s += 1) {
      steps.push((start - s + 40) % 40);
    }
    return steps;
  }

  // Long teleports (e.g. Advance to GO from tile 2): still step smoothly around perimeter,
  // capped cleanly if somehow > 40 (always <= 39).
  const steps: number[] = [];
  for (let s = 1; s <= fwdDist; s += 1) {
    steps.push((start + s) % 40);
  }
  return steps;
}

/** Maps normalized board coordinates (u, v) in [0, 1] x [0, 1] to exact tile index 0..39, or -1 for center/outside. */
export function hitTestTileFromNorm(u: number, v: number): number {
  if (u < 0 || u > 1 || v < 0 || v > 1) return -1;
  const colFr = u * TOTAL_FR;
  const rowFr = v * TOTAL_FR;

  const col =
    colFr < CORNER_FR
      ? 1
      : colFr >= TOTAL_FR - CORNER_FR
        ? 11
        : Math.min(10, Math.max(2, Math.floor(colFr - CORNER_FR) + 2));
  const row =
    rowFr < CORNER_FR
      ? 1
      : rowFr >= TOTAL_FR - CORNER_FR
        ? 11
        : Math.min(10, Math.max(2, Math.floor(rowFr - CORNER_FR) + 2));

  if (row === 11 && col === 11) return 0;
  if (row === 11 && col === 1) return 10;
  if (row === 1 && col === 1) return 20;
  if (row === 1 && col === 11) return 30;
  if (row === 11) return 11 - col;
  if (col === 1) return 10 + (11 - row);
  if (row === 1) return 20 + (col - 1);
  if (col === 11) return 30 + (row - 1);
  return -1;
}

/** Returns true if normalized (u, v) lies in the center dice roll tray zone. */
export function isInCenterDiceZone(u: number, v: number): boolean {
  return u >= 0.32 && u <= 0.68 && v >= 0.44 && v <= 0.78;
}

/** Computes a Set of all ColorGroups currently monopolized by any player. */
export function computeCompletedMonopolies(state: MonopolyGameState): Set<ColorGroup> {
  const out = new Set<ColorGroup>();
  for (const group of COLOR_GROUP_ORDER) {
    const indices = getGroupTileIndices(group);
    const firstOwner = state.properties[indices[0]]?.ownerId;
    if (!firstOwner) continue;
    let allMatch = true;
    for (let i = 1; i < indices.length; i += 1) {
      if (state.properties[indices[i]]?.ownerId !== firstOwner) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) out.add(group);
  }
  return out;
}

/** Normalized center (0..1) of a tile's inward-facing color band for placing 3D houses/hotels. */
export function getTileBuildingAnchorNorm(
  tileIndex: number,
  slotIdx: number,
  slotCount: number,
): { x: number; y: number; alongX: boolean } {
  const r = getTileRectNorm(tileIndex);
  const spread = slotCount > 1 ? ((slotIdx - (slotCount - 1) * 0.5) / Math.max(4, slotCount)) * 0.72 : 0;
  if (r.side === 'bottom') {
    return { x: r.cx + spread * r.w, y: r.y + r.h * 0.14, alongX: true };
  }
  if (r.side === 'top') {
    return { x: r.cx + spread * r.w, y: r.y + r.h * 0.86, alongX: true };
  }
  if (r.side === 'left') {
    return { x: r.x + r.w * 0.86, y: r.cy + spread * r.h, alongX: false };
  }
  if (r.side === 'right') {
    return { x: r.x + r.w * 0.14, y: r.cy + spread * r.h, alongX: false };
  }
  return { x: r.cx, y: r.cy, alongX: true };
}
