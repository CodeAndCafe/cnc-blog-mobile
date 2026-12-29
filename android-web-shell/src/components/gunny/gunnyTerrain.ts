import { GUNNY_WORLD, type CraterRecord, type MapId } from './gunnyTypes';

const { WIDTH, HEIGHT, CELL_SIZE, GRID_W, GRID_H, STEP_X, MAX_CLIMB_Y, MAX_DROP_STEP_Y } =
  GUNNY_WORLD;
const ROW_BYTES = GRID_W >> 3;
const TOTAL_BYTES = ROW_BYTES * GRID_H; // 45,000 bytes

function clampInt(val: number, min: number, max: number): number {
  const n = Math.floor(val);
  if (n < min) return min;
  if (n > max) return max;
  return n;
}

/** Bit-exact crater noise shared verbatim across Go server, Web, and Mobile. */
export function hashCraterNoise(cx: number, cy: number, gx: number, gy: number): number {
  let h =
    Math.imul(Math.floor(cx) * 73856093, 1) ^
    Math.imul(Math.floor(cy) * 19349663, 1) ^
    Math.imul(gx * 83492791, 1) ^
    Math.imul(gy * 2971215073, 1);
  h ^= h >>> 13;
  h = Math.imul(h, 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) % 1000) / 1000;
}

export class GunnyTerrain {
  readonly mapId: MapId;
  readonly fore: Uint8Array;
  readonly bedrock: Uint8Array;
  readonly gridW = GRID_W;
  readonly gridH = GRID_H;
  readonly cellSize = CELL_SIZE;

  constructor(mapId: MapId) {
    this.mapId = mapId;
    this.fore = new Uint8Array(TOTAL_BYTES);
    this.bedrock = new Uint8Array(TOTAL_BYTES);
    this.generateBaseMap(mapId);
  }

  private setCell(layer: Uint8Array, gx: number, gy: number, solid: boolean): void {
    if (gx < 0 || gx >= GRID_W || gy < 0 || gy >= GRID_H) return;
    const byteIdx = gy * ROW_BYTES + (gx >> 3);
    const mask = 1 << (7 - (gx & 7));
    if (solid) layer[byteIdx] |= mask;
    else layer[byteIdx] &= ~mask;
  }

  private getCell(layer: Uint8Array, gx: number, gy: number): boolean {
    if (gx < 0 || gx >= GRID_W || gy < 0 || gy >= GRID_H) return false;
    const byteIdx = gy * ROW_BYTES + (gx >> 3);
    return (layer[byteIdx] & (1 << (7 - (gx & 7)))) !== 0;
  }

  private fillRect(x0: number, y0: number, x1: number, y1: number, layer: 'fore' | 'bedrock'): void {
    const target = layer === 'fore' ? this.fore : this.bedrock;
    const gx0 = clampInt(x0 / CELL_SIZE, 0, GRID_W - 1);
    const gx1 = clampInt(x1 / CELL_SIZE, 0, GRID_W - 1);
    const gy0 = clampInt(y0 / CELL_SIZE, 0, GRID_H - 1);
    const gy1 = clampInt(y1 / CELL_SIZE, 0, GRID_H - 1);
    for (let gy = gy0; gy <= gy1; gy += 1) {
      for (let gx = gx0; gx <= gx1; gx += 1) {
        this.setCell(target, gx, gy, true);
      }
    }
  }

  private fillCurveBand(
    xStart: number,
    xEnd: number,
    topFn: (wx: number) => number,
    bottomFn: (wx: number) => number,
    layer: 'fore' | 'bedrock',
  ): void {
    const target = layer === 'fore' ? this.fore : this.bedrock;
    const gx0 = clampInt(xStart / CELL_SIZE, 0, GRID_W - 1);
    const gx1 = clampInt(xEnd / CELL_SIZE, 0, GRID_W - 1);
    for (let gx = gx0; gx <= gx1; gx += 1) {
      const wx = gx * CELL_SIZE;
      const gy0 = clampInt(topFn(wx) / CELL_SIZE, 0, GRID_H - 1);
      const gy1 = clampInt(bottomFn(wx) / CELL_SIZE, 0, GRID_H - 1);
      for (let gy = gy0; gy <= gy1; gy += 1) {
        this.setCell(target, gx, gy, true);
      }
    }
  }

  private carveEllipse(cx: number, cy: number, rx: number, ry: number): void {
    const gx0 = clampInt((cx - rx) / CELL_SIZE, 0, GRID_W - 1);
    const gx1 = clampInt((cx + rx) / CELL_SIZE, 0, GRID_W - 1);
    const gy0 = clampInt((cy - ry) / CELL_SIZE, 0, GRID_H - 1);
    const gy1 = clampInt((cy + ry) / CELL_SIZE, 0, GRID_H - 1);
    for (let gy = gy0; gy <= gy1; gy += 1) {
      const dy = (gy * CELL_SIZE - cy) / ry;
      for (let gx = gx0; gx <= gx1; gx += 1) {
        const dx = (gx * CELL_SIZE - cx) / rx;
        if (dx * dx + dy * dy <= 1) {
          this.setCell(this.fore, gx, gy, false);
        }
      }
    }
  }

  private generateBaseMap(mapId: MapId): void {
    this.fore.fill(0);
    this.bedrock.fill(0);
    if (mapId === 'bridge') {
      this.fillCurveBand(
        40,
        410,
        (x) => 475 + Math.sin(x * 0.015) * 14 + (x > 330 ? (x - 330) * 0.45 : 0),
        (x) => 700 - Math.max(0, (x - 240) * 0.72),
        'fore',
      );
      this.fillRect(40, 620, 210, 720, 'bedrock');
      this.fillCurveBand(
        1190,
        1560,
        (x) => 475 + Math.sin((1600 - x) * 0.015) * 14 + (x < 1270 ? (1270 - x) * 0.45 : 0),
        (x) => 700 - Math.max(0, (1360 - x) * 0.72),
        'fore',
      );
      this.fillRect(1390, 620, 1560, 720, 'bedrock');
      this.fillCurveBand(
        365,
        1235,
        (x) => {
          const norm = (x - 800) / 435;
          return 546 - (1 - norm * norm) * 28 + Math.sin(x * 0.03) * 3;
        },
        (x) => {
          const norm = (x - 800) / 435;
          return 618 - (1 - norm * norm) * 28;
        },
        'fore',
      );
      this.fillCurveBand(715, 885, (x) => 480 + Math.abs(x - 800) * 0.42, () => 552, 'fore');
      return;
    }

    if (mapId === 'gulu') {
      this.fillCurveBand(
        50,
        545,
        (x) => 538 + Math.sin(x * 0.014) * 12,
        (x) => 790 - Math.max(0, (x - 420) * 1.1),
        'fore',
      );
      this.fillRect(60, 690, 390, 790, 'bedrock');
      this.fillCurveBand(525, 725, (x) => 552 + Math.sin(x * 0.02) * 4, () => 622, 'fore');
      this.fillCurveBand(
        705,
        1060,
        (x) => 486 + Math.cos((x - 880) * 0.015) * 14,
        () => 730,
        'fore',
      );
      this.carveEllipse(882, 710, 118, 96);
      this.fillCurveBand(1040, 1550, (x) => 488 + Math.sin(x * 0.012) * 10, () => 810, 'fore');
      this.fillRect(1080, 640, 1540, 810, 'bedrock');
      return;
    }

    if (mapId === 'antcave') {
      this.fillCurveBand(
        45,
        565,
        (x) => 555 + Math.sin(x * 0.018) * 14,
        (x) => 780 - Math.max(0, (x - 460) * 1.2),
        'fore',
      );
      this.fillRect(55, 690, 340, 780, 'bedrock');
      this.fillCurveBand(310, 625, (x) => 448 + Math.sin(x * 0.025) * 8, () => 508, 'fore');
      this.fillCurveBand(545, 910, (x) => 586 + Math.sin(x * 0.02) * 10, () => 668, 'fore');
      this.fillCurveBand(685, 965, (x) => 430 + Math.abs(x - 825) * 0.14, () => 488, 'fore');
      this.fillCurveBand(
        890,
        1555,
        (x) => (x < 1120 ? 568 - (x - 890) * 0.35 : 488 + Math.sin(x * 0.014) * 10),
        () => 805,
        'fore',
      );
      this.fillRect(1110, 615, 1550, 805, 'bedrock');
      return;
    }

    if (mapId === 'icepeak') {
      this.fillCurveBand(
        45,
        510,
        (x) => 502 + Math.sin(x * 0.018) * 16 - (x > 370 ? (x - 370) * 0.28 : 0),
        (x) => 720 - Math.max(0, (x - 310) * 0.95),
        'fore',
      );
      this.fillRect(55, 635, 250, 725, 'bedrock');
      this.fillCurveBand(
        1090,
        1555,
        (x) =>
          502 +
          Math.sin((1600 - x) * 0.018) * 16 -
          (x < 1230 ? (1230 - x) * 0.28 : 0),
        (x) => 720 - Math.max(0, (1290 - x) * 0.95),
        'fore',
      );
      this.fillRect(1350, 635, 1545, 725, 'bedrock');
      this.fillCurveBand(
        585,
        1015,
        (x) => 456 + Math.cos((x - 800) * 0.015) * 14,
        (x) => 552 - Math.abs(x - 800) * 0.12,
        'fore',
      );
      this.fillCurveBand(475, 610, () => 520, () => 578, 'fore');
      this.fillCurveBand(990, 1125, () => 520, () => 578, 'fore');
      return;
    }

    // volcano
    this.fillCurveBand(
      45,
      515,
      (x) => 522 + Math.sin(x * 0.016) * 14,
      (x) => 770 - Math.max(0, (x - 360) * 1.05),
      'fore',
    );
    this.fillRect(55, 650, 315, 770, 'bedrock');
    this.fillCurveBand(495, 745, (x) => 544 + Math.sin(x * 0.025) * 6, () => 618, 'fore');
    this.fillCurveBand(725, 895, (x) => 478 + Math.abs(x - 810) * 0.24, () => 680, 'fore');
    this.fillRect(775, 595, 845, 680, 'bedrock');
    this.fillCurveBand(875, 1090, (x) => 538 + Math.sin(x * 0.025) * 6, () => 612, 'fore');
    this.fillCurveBand(1070, 1555, (x) => 498 + Math.sin(x * 0.014) * 12, () => 810, 'fore');
    this.fillRect(1095, 625, 1545, 810, 'bedrock');
  }

  isSolid(wx: number, wy: number): boolean {
    if (wx < 0 || wx >= WIDTH || wy < 0 || wy >= HEIGHT) return false;
    const gx = Math.floor(wx / CELL_SIZE);
    const gy = Math.floor(wy / CELL_SIZE);
    const byteIdx = gy * ROW_BYTES + (gx >> 3);
    const mask = 1 << (7 - (gx & 7));
    return ((this.fore[byteIdx] | this.bedrock[byteIdx]) & mask) !== 0;
  }

  isForeSolid(wx: number, wy: number): boolean {
    if (wx < 0 || wx >= WIDTH || wy < 0 || wy >= HEIGHT) return false;
    return this.getCell(this.fore, Math.floor(wx / CELL_SIZE), Math.floor(wy / CELL_SIZE));
  }

  isBedrock(wx: number, wy: number): boolean {
    if (wx < 0 || wx >= WIDTH || wy < 0 || wy >= HEIGHT) return false;
    return this.getCell(this.bedrock, Math.floor(wx / CELL_SIZE), Math.floor(wy / CELL_SIZE));
  }

  /** Bit-exact crater carve matching Go server & Web engine (clears fore only, never bedrock). */
  digCrater(cx: number, cy: number, radiusPx: number): boolean {
    if (radiusPx <= 0) return false;
    const rCells = Math.ceil((radiusPx + 4) / CELL_SIZE);
    const gcx = Math.floor(cx / CELL_SIZE);
    const gcy = Math.floor(cy / CELL_SIZE);
    const minGx = clampInt(gcx - rCells, 0, GRID_W - 1);
    const maxGx = clampInt(gcx + rCells, 0, GRID_W - 1);
    const minGy = clampInt(gcy - rCells, 0, GRID_H - 1);
    const maxGy = clampInt(gcy + rCells, 0, GRID_H - 1);

    let cleared = 0;
    for (let gy = minGy; gy <= maxGy; gy += 1) {
      const wy = gy * CELL_SIZE + 1;
      const dy = wy - cy;
      const dy2 = dy * dy;
      for (let gx = minGx; gx <= maxGx; gx += 1) {
        if (!this.getCell(this.fore, gx, gy)) continue;
        const wx = gx * CELL_SIZE + 1;
        const dx = wx - cx;
        const dist = Math.sqrt(dx * dx + dy2);
        const jitter = (hashCraterNoise(cx, cy, gx, gy) - 0.5) * Math.min(7, radiusPx * 0.16);
        if (dist <= radiusPx + jitter) {
          this.setCell(this.fore, gx, gy, false);
          cleared += 1;
        }
      }
    }
    return cleared > 0;
  }

  applyCraters(craters: ReadonlyArray<CraterRecord>): void {
    for (const c of craters) {
      this.digCrater(c.x, c.y, c.radius);
    }
  }

  findGroundY(wx: number, startY: number): number | null {
    const x = Math.max(4, Math.min(WIDTH - 5, Math.round(wx)));
    let y0 = Math.max(0, Math.floor(startY));
    if (this.isSolid(x, y0)) {
      let lift = 0;
      while (y0 > 20 && lift < 30 && this.isSolid(x, y0)) {
        y0 -= CELL_SIZE;
        lift += CELL_SIZE;
      }
    }
    for (let y = y0; y < GUNNY_WORLD.ABYSS_Y; y += CELL_SIZE) {
      if (this.isSolid(x, y) || this.isSolid(x - 2, y) || this.isSolid(x + 2, y)) {
        return y;
      }
    }
    return null;
  }

  measureGroundDepth(wx: number, wy: number): { totalDepth: number; hitsBedrock: boolean } {
    let depth = 0;
    let started = false;
    for (let py = Math.floor(wy); py < GUNNY_WORLD.ABYSS_Y; py += CELL_SIZE) {
      if (this.isBedrock(wx, py)) {
        return { totalDepth: depth, hitsBedrock: true };
      }
      if (this.isForeSolid(wx, py)) {
        started = true;
        depth += CELL_SIZE;
      } else if (started) {
        break;
      }
    }
    return { totalDepth: depth, hitsBedrock: false };
  }

  stepWalk(
    wx: number,
    wy: number,
    dir: -1 | 1,
  ): { x: number; y: number; moved: boolean; fellToAbyss: boolean } {
    const nextX = Math.round(wx + dir * STEP_X);
    if (nextX < 28 || nextX > WIDTH - 28) {
      return { x: wx, y: wy, moved: false, fellToAbyss: false };
    }
    const minScanY = Math.max(20, Math.round(wy - MAX_CLIMB_Y));
    const maxScanY = Math.min(GUNNY_WORLD.ABYSS_Y - 1, Math.round(wy + MAX_DROP_STEP_Y));
    for (let sy = minScanY; sy <= maxScanY; sy += 1) {
      const hasFloor =
        this.isSolid(nextX, sy) || this.isSolid(nextX - 1, sy) || this.isSolid(nextX + 1, sy);
      const airAbove = !this.isSolid(nextX, sy - 4) && !this.isSolid(nextX, sy - 14);
      if (hasFloor && airAbove) {
        if (Math.abs(sy - wy) > MAX_CLIMB_Y && sy < wy) {
          return { x: wx, y: wy, moved: false, fellToAbyss: false };
        }
        return { x: nextX, y: sy, moved: true, fellToAbyss: false };
      }
    }
    if (this.isSolid(nextX, wy - MAX_CLIMB_Y)) {
      return { x: wx, y: wy, moved: false, fellToAbyss: false };
    }
    const landed = this.findGroundY(nextX, wy + 2);
    if (landed === null) {
      return { x: nextX, y: GUNNY_WORLD.ABYSS_Y, moved: true, fellToAbyss: true };
    }
    return { x: nextX, y: landed, moved: true, fellToAbyss: false };
  }
}

export function rebuildTerrainFromState(
  mapId: MapId,
  craters: ReadonlyArray<CraterRecord>,
): GunnyTerrain {
  const terrain = new GunnyTerrain(mapId);
  terrain.applyCraters(craters);
  return terrain;
}
