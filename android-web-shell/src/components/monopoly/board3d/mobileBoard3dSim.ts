import {
  computeCompletedMonopolies,
  computeTileStepPath,
  getTileCenterNorm,
  getTokenSlotNorm,
} from '../monopolyBoardMath';
import { PLAYER_COLORS } from '../boardData';
import { getPacingTimings, type PacingTimings } from '../monopolyPacing';
import type {
  CardDeckType,
  CardSentiment,
  ColorGroup,
  GameEvent,
  GameSpeed,
  MonopolyGameState,
  TokenId,
} from '../monopolyTypes';

export interface CardSpotlight3D {
  tileIndex: number;
  deck: CardDeckType;
  wx: number;
  wz: number;
  deckWx: number;
  deckWz: number;
  age: number;
  dur: number;
}

export interface Camera3DState {
  yaw: number;
  pitch: number;
  distance: number;
  targetX: number;
  targetZ: number;
  velYaw: number;
  velPitch: number;
  desiredYaw: number | null;
  desiredPitch: number | null;
  desiredDist: number | null;
}

export interface Token3DVisual {
  id: string;
  tokenId: TokenId;
  color: string;
  isTurn: boolean;
  x: number;
  z: number;
  y: number;
  scaleX: number;
  scaleY: number;
  queue: Array<{ x: number; z: number }>;
  segStartX: number;
  segStartZ: number;
  segEndX: number;
  segEndZ: number;
  segProgress: number;
  segDur: number;
  waitSec: number;
  moving: boolean;
  lastTile: number;
  lastInJail: boolean;
}

export interface Dice3DVisual {
  values: [number, number];
  hasRolled: boolean;
  isDoubles: boolean;
  rolling: boolean;
  elapsed: number;
  duration: number;
  x1: number;
  z1: number;
  y1: number;
  rx1: number;
  ry1: number;
  rz1: number;
  x2: number;
  z2: number;
  y2: number;
  rx2: number;
  ry2: number;
  rz2: number;
  shockProgress: number;
}

export interface Fx3DParticle {
  kind: 'coin' | 'bezier_coin' | 'spark' | 'ripple' | 'jail_bar' | 'confetti';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  sx: number;
  sz: number;
  cx: number;
  cz: number;
  ex: number;
  ez: number;
  delay: number;
  age: number;
  life: number;
  scale: number;
  rotY: number;
  spin: number;
  color: [number, number, number, number];
}

export const DEFAULT_CAM_YAW = 0.0;
export const DEFAULT_CAM_PITCH = 0.9;
export const DEFAULT_CAM_DIST = 1.92;
export const MIN_CAM_PITCH = 0.36;
export const MAX_CAM_PITCH = 1.38;
export const MIN_CAM_DIST = 1.05;
export const MAX_CAM_DIST = 3.0;

export const FACE_EULER_TOP: Record<number, [number, number, number]> = {
  1: [0, 0, 0],
  2: [0, 0, Math.PI * 0.5],
  3: [-Math.PI * 0.5, 0, 0],
  4: [Math.PI * 0.5, 0, 0],
  5: [0, 0, -Math.PI * 0.5],
  6: [Math.PI, 0, 0],
};

const CONFETTI_RGBA: ReadonlyArray<[number, number, number, number]> = [
  [0.88, 0.66, 0.27, 1],
  [0.86, 0.15, 0.15, 1],
  [0.09, 0.64, 0.29, 1],
  [0.0, 0.44, 0.89, 1],
  [0.93, 0.28, 0.6, 1],
  [0.92, 0.7, 0.03, 1],
];

/** Converts normalized board (u, v) in [0..1] to 3D world (x, z) in [-0.476..+0.476]. */
export function normToWorldXZ(nx: number, ny: number): { x: number; z: number } {
  const span = 1 - (24 * 2) / 1024;
  return {
    x: (nx - 0.5) * span,
    z: (ny - 0.5) * span,
  };
}

/** Converts 3D world (x, z) on the board plane to normalized tile coordinates (u, v) in [0..1]. */
export function worldXZToNorm(x: number, z: number): { u: number; v: number } {
  const span = 1 - (24 * 2) / 1024;
  return {
    u: x / span + 0.5,
    v: z / span + 0.5,
  };
}

function gravityBounce(t: number): { lift: number; impact: boolean } {
  if (t < 0.48) {
    return { lift: Math.sin((t / 0.48) * Math.PI) * 0.22, impact: false };
  }
  if (t < 0.78) {
    const p = (t - 0.48) / 0.3;
    return { lift: Math.sin(p * Math.PI) * 0.09, impact: p < 0.08 };
  }
  if (t < 0.95) {
    const p = (t - 0.78) / 0.17;
    return { lift: Math.sin(p * Math.PI) * 0.03, impact: p < 0.08 };
  }
  return { lift: 0, impact: false };
}

/**
 * Shared real-time simulation driving BOTH the WebGL2 3D renderer and the Canvas2D 3D fallback.
 * Owns orbit camera, follow-cam damping, tile-by-tile token hopping, elastic building drops,
 * physics-tumbled ivory dice, and 3D VFX particles.
 */
export class Board3DSimulation {
  camera: Camera3DState = {
    yaw: DEFAULT_CAM_YAW,
    pitch: DEFAULT_CAM_PITCH,
    distance: DEFAULT_CAM_DIST,
    targetX: 0,
    targetZ: 0,
    velYaw: 0,
    velPitch: 0,
    desiredYaw: null,
    desiredPitch: null,
    desiredDist: null,
  };

  followCam = true;
  timeSec = 0;
  pacing: PacingTimings = getPacingTimings('normal');
  cardSpotlight: CardSpotlight3D | null = null;
  tokens = new Map<string, Token3DVisual>();
  buildingDropTimers = new Map<number, number>();
  prevBuildingLevels = new Map<number, number>();
  particles: Fx3DParticle[] = [];
  dice: Dice3DVisual = {
    values: [1, 6],
    hasRolled: false,
    isDoubles: false,
    rolling: false,
    elapsed: 0,
    duration: 1.08,
    x1: -0.068,
    z1: 0.11,
    y1: 0.028,
    rx1: 0,
    ry1: 0.35,
    rz1: 0,
    x2: 0.068,
    z2: 0.11,
    y2: 0.028,
    rx2: Math.PI,
    ry2: -0.4,
    rz2: 0,
    shockProgress: 1,
  };

  private lastEventSeq = 0;
  private prevMonopolies = new Set<ColorGroup>();
  private initialized = false;

  resetCamera(): void {
    this.camera.desiredYaw = DEFAULT_CAM_YAW;
    this.camera.desiredPitch = DEFAULT_CAM_PITCH;
    this.camera.desiredDist = DEFAULT_CAM_DIST;
    this.camera.velYaw = 0;
    this.camera.velPitch = 0;
  }

  orbitBy(deltaYaw: number, deltaPitch: number): void {
    this.camera.desiredYaw = null;
    this.camera.desiredPitch = null;
    this.camera.yaw += deltaYaw;
    this.camera.pitch = Math.max(
      MIN_CAM_PITCH,
      Math.min(MAX_CAM_PITCH, this.camera.pitch + deltaPitch),
    );
    this.camera.velYaw = deltaYaw * 0.45;
    this.camera.velPitch = deltaPitch * 0.45;
  }

  zoomBy(scaleFactor: number): void {
    this.camera.desiredDist = null;
    this.camera.distance = Math.max(
      MIN_CAM_DIST,
      Math.min(MAX_CAM_DIST, this.camera.distance / Math.max(0.5, Math.min(2, scaleFactor))),
    );
  }

  setGameSpeed(speed: GameSpeed): void {
    this.pacing = getPacingTimings(speed);
    this.dice.duration = this.pacing.diceRollSec;
  }

  triggerDiceRoll(values: [number, number] | null, isDoubles: boolean): void {
    if (values) {
      this.dice.values = [values[0], values[1]];
      this.dice.hasRolled = true;
    }
    this.dice.duration = this.pacing.diceRollSec;
    this.dice.isDoubles = isDoubles;
    this.dice.rolling = true;
    this.dice.elapsed = 0;
    this.dice.shockProgress = 0;
  }

  triggerCardSpotlight(tileIndex: number, deck: CardDeckType, durSec?: number): void {
    const tc = getTileCenterNorm(tileIndex, false);
    const tileW = normToWorldXZ(tc.x, tc.y);
    // Match center Chance/Chest deck coords in mobileBoardAtlas.ts
    const deckW = deck === 'chance' ? normToWorldXZ(0.28, 0.36) : normToWorldXZ(0.72, 0.36);
    const dur = Math.max(0.35, durSec ?? this.pacing.tileDeckGlowSec + 0.35);
    this.cardSpotlight = {
      tileIndex,
      deck,
      wx: tileW.x,
      wz: tileW.z,
      deckWx: deckW.x,
      deckWz: deckW.z,
      age: 0,
      dur,
    };
    const isChance = deck === 'chance';
    const colA: [number, number, number, number] = isChance
      ? [0.98, 0.75, 0.14, 0.95]
      : [0.22, 0.74, 0.97, 0.95];
    const colB: [number, number, number, number] = isChance
      ? [0.93, 0.27, 0.27, 0.92]
      : [0.08, 0.72, 0.65, 0.92];
    for (const pt of [tileW, deckW]) {
      this.spawnRipple(pt.x, pt.z, colA, 0.22);
      for (let i = 0; i < 10; i += 1) {
        const a = (Math.PI * 2 * i) / 10;
        this.particles.push({
          kind: 'spark',
          x: pt.x,
          y: 0.03,
          z: pt.z,
          vx: Math.cos(a) * 0.09,
          vy: 0.26 + Math.random() * 0.18,
          vz: Math.sin(a) * 0.09,
          sx: 0,
          sz: 0,
          cx: 0,
          cz: 0,
          ex: 0,
          ez: 0,
          delay: i * 0.02,
          age: 0,
          life: 0.75,
          scale: 0.015,
          rotY: a,
          spin: 7,
          color: i % 2 === 0 ? colA : colB,
        });
      }
    }
    if (this.particles.length > 165) {
      this.particles.splice(0, this.particles.length - 165);
    }
  }

  triggerCardMoodBurst(tileIndex: number, sentiment: CardSentiment): void {
    const tc = getTileCenterNorm(tileIndex, false);
    const w = normToWorldXZ(tc.x, tc.y);
    if (sentiment === 'positive') {
      this.spawnCoinFountain(w.x, w.z, 16);
      this.spawnRipple(w.x, w.z, [0.98, 0.82, 0.16, 0.95], 0.3);
      for (let i = 0; i < 12; i += 1) {
        const a = (Math.PI * 2 * i) / 12;
        this.particles.push({
          kind: 'spark',
          x: w.x,
          y: 0.04,
          z: w.z,
          vx: Math.cos(a) * 0.14,
          vy: 0.34 + Math.random() * 0.2,
          vz: Math.sin(a) * 0.14,
          sx: 0,
          sz: 0,
          cx: 0,
          cz: 0,
          ex: 0,
          ez: 0,
          delay: 0,
          age: 0,
          life: 0.8,
          scale: 0.016,
          rotY: a,
          spin: 8,
          color: i % 2 === 0 ? [0.99, 0.88, 0.28, 1] : [0.2, 0.83, 0.6, 1],
        });
      }
    } else if (sentiment === 'negative') {
      this.spawnRipple(w.x, w.z, [0.94, 0.22, 0.26, 0.95], 0.34);
      this.spawnRipple(w.x, w.z, [0.66, 0.33, 0.97, 0.9], 0.26);
      for (let i = 0; i < 14; i += 1) {
        const a = (Math.PI * 2 * i) / 14;
        this.particles.push({
          kind: 'spark',
          x: w.x,
          y: 0.05,
          z: w.z,
          vx: Math.cos(a) * 0.16,
          vy: 0.24 + Math.random() * 0.16,
          vz: Math.sin(a) * 0.16,
          sx: 0,
          sz: 0,
          cx: 0,
          cz: 0,
          ex: 0,
          ez: 0,
          delay: 0,
          age: 0,
          life: 0.72,
          scale: 0.017,
          rotY: a,
          spin: 9,
          color: i % 2 === 0 ? [0.96, 0.25, 0.25, 1] : [0.75, 0.52, 0.99, 1],
        });
      }
    }
    if (this.particles.length > 165) {
      this.particles.splice(0, this.particles.length - 165);
    }
  }

  syncState(state: MonopolyGameState, reducedMotion: boolean): void {
    const activePlayer = state.players[state.currentPlayerIndex];

    // 1. Sync buildings & trigger elastic drop-in whenever houses/hotels increase
    for (let idx = 0; idx < 40; idx += 1) {
      const p = state.properties[idx];
      const lvl = p ? (p.hotel ? 5 : p.houses) : 0;
      const prev = this.prevBuildingLevels.get(idx);
      if (this.initialized && prev !== undefined && lvl > prev && !reducedMotion) {
        this.buildingDropTimers.set(idx, 0);
      }
      this.prevBuildingLevels.set(idx, lvl);
    }

    // 2. Sync tokens with tile-by-tile perimeter stepping around corners
    const groups = new Map<string, number[]>();
    state.players.forEach((p, idx) => {
      if (p.bankrupt) return;
      const key = `${p.position}-${p.inJail ? 'j' : 'v'}`;
      const list = groups.get(key) ?? [];
      list.push(idx);
      groups.set(key, list);
    });

    const aliveIds = new Set<string>();
    for (const idxs of groups.values()) {
      idxs.forEach((pIdx, slotIdx) => {
        const p = state.players[pIdx];
        aliveIds.add(p.id);
        const color = PLAYER_COLORS[pIdx % PLAYER_COLORS.length];
        const norm = getTokenSlotNorm(p.position, p.inJail, slotIdx, idxs.length);
        const world = normToWorldXZ(norm.x, norm.y);
        const isTurn = activePlayer?.id === p.id;
        const existing = this.tokens.get(p.id);

        if (!existing) {
          this.tokens.set(p.id, {
            id: p.id,
            tokenId: p.tokenId,
            color,
            isTurn,
            x: world.x,
            z: world.z,
            y: 0,
            scaleX: 1,
            scaleY: 1,
            queue: [],
            segStartX: world.x,
            segStartZ: world.z,
            segEndX: world.x,
            segEndZ: world.z,
            segProgress: 1,
            segDur: this.pacing.tokenStepSec,
            waitSec: 0,
            moving: false,
            lastTile: p.position,
            lastInJail: p.inJail,
          });
          return;
        }

        existing.color = color;
        existing.tokenId = p.tokenId;
        existing.isTurn = isTurn;

        if (existing.lastTile !== p.position || existing.lastInJail !== p.inJail) {
          const directJail = p.position === 10 && p.inJail && !existing.lastInJail;
          const steps = computeTileStepPath(existing.lastTile, p.position, { directJail });
          existing.lastTile = p.position;
          existing.lastInJail = p.inJail;

          if (reducedMotion || steps.length === 0) {
            existing.x = world.x;
            existing.z = world.z;
            existing.y = 0;
            existing.queue = [];
            existing.waitSec = 0;
            existing.moving = false;
          } else {
            const q: Array<{ x: number; z: number }> = [];
            for (let i = 0; i < steps.length - 1; i += 1) {
              const c = getTileCenterNorm(steps[i], false);
              q.push(normToWorldXZ(c.x, c.y));
            }
            q.push(world);
            const first = q.shift()!;
            existing.segStartX = existing.x;
            existing.segStartZ = existing.z;
            existing.segEndX = first.x;
            existing.segEndZ = first.z;
            existing.segProgress = 0;
            existing.segDur = directJail
              ? this.pacing.tokenDirectJailMs / 1000
              : steps.length > 12
                ? this.pacing.tokenLongStepSec
                : this.pacing.tokenStepSec;
            existing.waitSec = this.dice.rolling ? this.pacing.diceRollSec * 0.72 : 0;
            existing.queue = q;
            existing.moving = true;
          }
        } else if (!existing.moving) {
          existing.x = world.x;
          existing.z = world.z;
        }
      });
    }
    for (const id of this.tokens.keys()) {
      if (!aliveIds.has(id)) this.tokens.delete(id);
    }

    // 3. Sync dice settled face values
    if (state.lastDice) {
      this.dice.values = [state.lastDice[0], state.lastDice[1]];
      this.dice.hasRolled = true;
      this.dice.isDoubles = state.lastDiceWasDoubles;
    }

    // 4. Inspect newly arrived game events for 3D VFX
    if (!this.initialized) {
      this.initialized = true;
      this.lastEventSeq =
        state.events.length > 0 ? state.events[state.events.length - 1].seq : 0;
      this.prevMonopolies = computeCompletedMonopolies(state);
      return;
    }

    const newEvents: GameEvent[] = [];
    for (let i = state.events.length - 1; i >= 0; i -= 1) {
      if (state.events[i].seq <= this.lastEventSeq) break;
      newEvents.push(state.events[i]);
    }
    const curMonos = computeCompletedMonopolies(state);
    let hasNewMono = false;
    for (const g of curMonos) {
      if (!this.prevMonopolies.has(g)) hasNewMono = true;
    }
    this.prevMonopolies = curMonos;

    if (newEvents.length > 0) {
      this.lastEventSeq = newEvents[0].seq;
      if (!reducedMotion) {
        newEvents.reverse();
        for (const ev of newEvents) {
          this.spawnEventFx(ev, state);
        }
      }
    }
    if (hasNewMono && !reducedMotion) {
      this.spawnRipple(0, 0, [0.98, 0.8, 0.12, 0.95], 0.45);
      this.spawnCoinFountain(0, 0, 14);
    }
  }

  private spawnCoinFountain(wx: number, wz: number, count: number): void {
    for (let i = 0; i < count; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const spd = 0.12 + Math.random() * 0.24;
      this.particles.push({
        kind: 'coin',
        x: wx,
        y: 0.03,
        z: wz,
        vx: Math.cos(a) * spd,
        vy: 0.52 + Math.random() * 0.32,
        vz: Math.sin(a) * spd,
        sx: wx,
        sz: wz,
        cx: wx,
        cz: wz,
        ex: wx,
        ez: wz,
        delay: 0,
        age: 0,
        life: 1.05 + Math.random() * 0.35,
        scale: 0.018 + Math.random() * 0.006,
        rotY: Math.random() * Math.PI * 2,
        spin: 8 + Math.random() * 8,
        color: [0.96, 0.76, 0.12, 1],
      });
    }
  }

  private spawnRipple(wx: number, wz: number, color: [number, number, number, number], maxScale: number): void {
    for (let i = 0; i < 2; i += 1) {
      this.particles.push({
        kind: 'ripple',
        x: wx,
        y: 0.008,
        z: wz,
        vx: 0,
        vy: 0,
        vz: 0,
        sx: 0,
        sz: 0,
        cx: 0,
        cz: 0,
        ex: 0,
        ez: 0,
        delay: i * 0.12,
        age: 0,
        life: 0.75,
        scale: maxScale,
        rotY: 0,
        spin: 0,
        color,
      });
    }
  }

  private spawnEventFx(ev: GameEvent, state: MonopolyGameState): void {
    if (ev.type === 'passed_go') {
      const w = normToWorldXZ(getTileCenterNorm(0, false).x, getTileCenterNorm(0, false).y);
      this.spawnCoinFountain(w.x, w.z, 18);
      this.spawnRipple(w.x, w.z, [0.95, 0.78, 0.15, 0.9], 0.24);
    } else if (ev.type === 'free_parking_won') {
      const w = normToWorldXZ(getTileCenterNorm(20, false).x, getTileCenterNorm(20, false).y);
      this.spawnCoinFountain(w.x, w.z, 22);
      this.spawnRipple(w.x, w.z, [0.95, 0.78, 0.15, 0.9], 0.28);
    } else if (ev.type === 'rent_paid' && ev.amount) {
      const payer = state.players.find((p) => p.id === ev.actorId);
      const owner = state.players.find((p) => p.id === ev.targetId);
      const sNorm =
        ev.tileIndex !== undefined
          ? getTileCenterNorm(ev.tileIndex, false)
          : payer
            ? getTileCenterNorm(payer.position, payer.inJail)
            : { x: 0.5, y: 0.5 };
      const eNorm = owner ? getTileCenterNorm(owner.position, owner.inJail) : { x: 0.5, y: 0.35 };
      const sw = normToWorldXZ(sNorm.x, sNorm.y);
      const ew = normToWorldXZ(eNorm.x, eNorm.y);
      const count = Math.min(14, Math.max(6, Math.round(ev.amount / 250)));
      for (let i = 0; i < count; i += 1) {
        this.particles.push({
          kind: 'bezier_coin',
          x: sw.x,
          y: 0.04,
          z: sw.z,
          vx: 0,
          vy: 0,
          vz: 0,
          sx: sw.x,
          sz: sw.z,
          cx: (sw.x + ew.x) * 0.5 + (Math.random() - 0.5) * 0.06,
          cz: (sw.z + ew.z) * 0.5 + (Math.random() - 0.5) * 0.06,
          ex: ew.x,
          ez: ew.z,
          delay: i * 0.045,
          age: 0,
          life: 0.62,
          scale: 0.019,
          rotY: i * 0.5,
          spin: 10,
          color: [0.98, 0.78, 0.14, 1],
        });
      }
    } else if (ev.type === 'dice_rolled') {
      if (ev.dice) {
        this.triggerDiceRoll(ev.dice, ev.dice[0] === ev.dice[1]);
        if (ev.dice[0] === ev.dice[1]) {
          this.spawnRipple(0, 0.11, [0.98, 0.82, 0.16, 0.95], 0.32);
        }
      }
    } else if ((ev.type === 'property_bought' || ev.type === 'auction_won') && ev.tileIndex !== undefined) {
      const c = getTileCenterNorm(ev.tileIndex, false);
      const w = normToWorldXZ(c.x, c.y);
      this.spawnRipple(w.x, w.z, [0.87, 0.66, 0.27, 0.9], 0.18);
    } else if (ev.type === 'house_built' && ev.tileIndex !== undefined) {
      const c = getTileCenterNorm(ev.tileIndex, false);
      const w = normToWorldXZ(c.x, c.y);
      const prop = state.properties[ev.tileIndex];
      const col: [number, number, number, number] = prop?.hotel
        ? [0.98, 0.82, 0.2, 1]
        : [0.22, 0.85, 0.42, 1];
      this.spawnRipple(w.x, w.z, col, 0.16);
      for (let i = 0; i < 10; i += 1) {
        const a = (Math.PI * 2 * i) / 10;
        this.particles.push({
          kind: 'spark',
          x: w.x,
          y: 0.04,
          z: w.z,
          vx: Math.cos(a) * 0.12,
          vy: 0.28 + Math.random() * 0.18,
          vz: Math.sin(a) * 0.12,
          sx: 0,
          sz: 0,
          cx: 0,
          cz: 0,
          ex: 0,
          ez: 0,
          delay: 0,
          age: 0,
          life: 0.65,
          scale: 0.014,
          rotY: a,
          spin: 6,
          color: col,
        });
      }
    } else if (ev.type === 'sent_to_jail') {
      const jc = getTileCenterNorm(10, true);
      const w = normToWorldXZ(jc.x, jc.y);
      for (let b = 0; b < 4; b += 1) {
        this.particles.push({
          kind: 'jail_bar',
          x: w.x - 0.032 + b * 0.021,
          y: 0.28,
          z: w.z,
          vx: 0,
          vy: 0,
          vz: 0,
          sx: 0,
          sz: 0,
          cx: 0,
          cz: 0,
          ex: 0,
          ez: 0,
          delay: b * 0.02,
          age: 0,
          life: 1.35,
          scale: 0.008,
          rotY: 0,
          spin: 0,
          color: [0.82, 0.86, 0.9, 1],
        });
      }
      this.spawnRipple(w.x, w.z, [0.92, 0.2, 0.2, 0.92], 0.22);
    } else if (ev.type === 'rent_waived' && ev.tileIndex !== undefined) {
      const c = getTileCenterNorm(ev.tileIndex, false);
      const w = normToWorldXZ(c.x, c.y);
      this.spawnRipple(w.x, w.z, [0.08, 0.72, 0.65, 0.9], 0.2);
    } else if (ev.type === 'vietnam_quick_win') {
      this.spawnCoinFountain(0, 0, 24);
      this.spawnRipple(0, 0, [0.98, 0.82, 0.16, 0.95], 0.48);
    } else if (ev.type === 'player_bankrupt') {
      this.spawnRipple(0, 0, [0.9, 0.18, 0.18, 0.9], 0.48);
    } else if (ev.type === 'game_over') {
      for (let i = 0; i < 48; i += 1) {
        this.particles.push({
          kind: 'confetti',
          x: (Math.random() - 0.5) * 0.9,
          y: 0.55 + Math.random() * 0.35,
          z: (Math.random() - 0.5) * 0.9,
          vx: (Math.random() - 0.5) * 0.18,
          vy: -(0.16 + Math.random() * 0.22),
          vz: (Math.random() - 0.5) * 0.18,
          sx: 0,
          sz: 0,
          cx: 0,
          cz: 0,
          ex: 0,
          ez: 0,
          delay: 0,
          age: 0,
          life: 2.5 + Math.random() * 0.9,
          scale: 0.022,
          rotY: Math.random() * Math.PI * 2,
          spin: (Math.random() - 0.5) * 10,
          color: CONFETTI_RGBA[i % CONFETTI_RGBA.length],
        });
      }
    }

    if (this.particles.length > 155) {
      this.particles.splice(0, this.particles.length - 155);
    }
  }

  step(dt: number, state: MonopolyGameState): boolean {
    this.timeSec += dt;
    let activeAnim = false;

    // 1. Camera inertia, reset smoothing, and Smart Auto Follow-Cam
    const cam = this.camera;
    if (cam.desiredYaw !== null) {
      cam.yaw += (cam.desiredYaw - cam.yaw) * Math.min(1, dt * 8);
      if (Math.abs(cam.desiredYaw - cam.yaw) < 0.004) {
        cam.yaw = cam.desiredYaw;
        cam.desiredYaw = null;
      } else activeAnim = true;
    } else if (Math.abs(cam.velYaw) > 0.0005) {
      cam.yaw += cam.velYaw;
      cam.velYaw *= Math.pow(0.06, dt);
      activeAnim = true;
    }

    if (cam.desiredPitch !== null) {
      cam.pitch += (cam.desiredPitch - cam.pitch) * Math.min(1, dt * 8);
      if (Math.abs(cam.desiredPitch - cam.pitch) < 0.004) {
        cam.pitch = cam.desiredPitch;
        cam.desiredPitch = null;
      } else activeAnim = true;
    } else if (Math.abs(cam.velPitch) > 0.0005) {
      cam.pitch = Math.max(MIN_CAM_PITCH, Math.min(MAX_CAM_PITCH, cam.pitch + cam.velPitch));
      cam.velPitch *= Math.pow(0.06, dt);
      activeAnim = true;
    }

    if (cam.desiredDist !== null) {
      cam.distance += (cam.desiredDist - cam.distance) * Math.min(1, dt * 8);
      if (Math.abs(cam.desiredDist - cam.distance) < 0.005) {
        cam.distance = cam.desiredDist;
        cam.desiredDist = null;
      } else activeAnim = true;
    }

    const activePlayer = state.players[state.currentPlayerIndex];
    const activeToken = activePlayer ? this.tokens.get(activePlayer.id) : undefined;
    const goalX = this.followCam && activeToken ? activeToken.x * 0.16 : 0;
    const goalZ = this.followCam && activeToken ? activeToken.z * 0.16 : 0;
    if (Math.abs(goalX - cam.targetX) > 0.002 || Math.abs(goalZ - cam.targetZ) > 0.002) {
      const k = Math.min(1, dt * 4.8);
      cam.targetX += (goalX - cam.targetX) * k;
      cam.targetZ += (goalZ - cam.targetZ) * k;
      activeAnim = true;
    }

    // 2. Token tile-by-tile corner-stepping & parabolic hops
    for (const tok of this.tokens.values()) {
      if (!tok.moving) continue;
      activeAnim = true;
      if (tok.waitSec > 0) {
        tok.waitSec = Math.max(0, tok.waitSec - dt);
        continue;
      }
      tok.segProgress += dt / tok.segDur;
      if (tok.segProgress >= 1) {
        tok.x = tok.segEndX;
        tok.z = tok.segEndZ;
        const next = tok.queue.shift();
        if (next) {
          tok.segStartX = tok.x;
          tok.segStartZ = tok.z;
          tok.segEndX = next.x;
          tok.segEndZ = next.z;
          tok.segProgress = 0;
        } else {
          tok.moving = false;
          tok.y = 0;
          tok.scaleX = 1;
          tok.scaleY = 1;
          continue;
        }
      }
      const t = Math.max(0, Math.min(1, tok.segProgress));
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      tok.x = tok.segStartX + (tok.segEndX - tok.segStartX) * ease;
      tok.z = tok.segStartZ + (tok.segEndZ - tok.segStartZ) * ease;
      const arc = Math.sin(t * Math.PI);
      tok.y = arc * 0.085;
      tok.scaleX = t < 0.16 || t > 0.84 ? 1.12 : 1 - arc * 0.05;
      tok.scaleY = t < 0.16 || t > 0.84 ? 0.88 : 1 + arc * 0.1;
    }

    // 3. Elastic building drop-in timers
    for (const [idx, t] of this.buildingDropTimers.entries()) {
      const next = t + dt;
      if (next >= 0.65) {
        this.buildingDropTimers.delete(idx);
      } else {
        this.buildingDropTimers.set(idx, next);
        activeAnim = true;
      }
    }

    // 4. Physics-tumbled 3D ivory dice
    const d = this.dice;
    const f1 = FACE_EULER_TOP[d.values[0]] ?? [0, 0, 0];
    const f2 = FACE_EULER_TOP[d.values[1]] ?? [0, 0, 0];
    if (d.rolling) {
      activeAnim = true;
      d.elapsed += dt;
      const t = Math.min(1, d.elapsed / d.duration);
      const ease = 1 - Math.pow(1 - t, 3);
      const spin = (1 - ease) * Math.PI * 4.0;
      const b1 = gravityBounce(t);
      const b2 = gravityBounce(Math.min(1, t * 1.05));
      d.y1 = 0.028 + b1.lift;
      d.y2 = 0.028 + b2.lift;
      d.x1 = -0.068 - (1 - ease) * 0.06;
      d.x2 = 0.068 + (1 - ease) * 0.055;
      d.z1 = 0.11 + (1 - ease) * 0.03;
      d.z2 = 0.11 - (1 - ease) * 0.025;
      d.rx1 = f1[0] + spin;
      d.ry1 = 0.25 + spin * 1.1;
      d.rz1 = f1[2] + (1 - ease) * 1.4;
      d.rx2 = f2[0] - spin * 1.15;
      d.ry2 = -0.3 + spin * 0.9;
      d.rz2 = f2[2] - (1 - ease) * 1.2;
      if (b1.impact) d.shockProgress = 0.01;
      if (t >= 1) {
        d.rolling = false;
        d.y1 = 0.028;
        d.y2 = 0.028;
        d.x1 = -0.068;
        d.x2 = 0.068;
        d.z1 = 0.11;
        d.z2 = 0.11;
        d.rx1 = f1[0];
        d.ry1 = 0.25;
        d.rz1 = f1[2];
        d.rx2 = f2[0];
        d.ry2 = -0.3;
        d.rz2 = f2[2];
      }
    } else {
      d.y1 = 0.028;
      d.y2 = 0.028;
      d.rx1 = f1[0];
      d.ry1 = 0.25;
      d.rz1 = f1[2];
      d.rx2 = f2[0];
      d.ry2 = -0.3;
      d.rz2 = f2[2];
    }
    if (d.shockProgress > 0 && d.shockProgress < 1) {
      d.shockProgress = Math.min(1, d.shockProgress + dt * 2.2);
      activeAnim = true;
    }

    // 4b. Card Spotlight Glow timer
    if (this.cardSpotlight) {
      this.cardSpotlight.age += dt;
      if (this.cardSpotlight.age >= this.cardSpotlight.dur) {
        this.cardSpotlight = null;
      } else {
        activeAnim = true;
      }
    }

    // 5. Update 3D VFX particles
    let writeIdx = 0;
    for (let i = 0; i < this.particles.length; i += 1) {
      const p = this.particles[i];
      p.age += dt;
      const localAge = p.age - p.delay;
      if (localAge >= p.life) continue;
      activeAnim = true;
      if (localAge < 0) {
        this.particles[writeIdx++] = p;
        continue;
      }
      if (p.kind === 'coin') {
        p.vy -= 1.65 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.rotY += p.spin * dt;
        if (p.y < 0.014) {
          p.y = 0.014;
          p.vy = Math.abs(p.vy) * 0.45;
          p.vx *= 0.8;
          p.vz *= 0.8;
        }
      } else if (p.kind === 'bezier_coin') {
        const t = Math.min(1, localAge / p.life);
        const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        const u = 1 - ease;
        p.x = u * u * p.sx + 2 * u * ease * p.cx + ease * ease * p.ex;
        p.z = u * u * p.sz + 2 * u * ease * p.cz + ease * ease * p.ez;
        p.y = 0.03 + Math.sin(ease * Math.PI) * 0.24;
        p.rotY += p.spin * dt;
      } else if (p.kind === 'spark') {
        p.vy -= 0.4 * dt;
        p.x += p.vx * dt;
        p.y = Math.max(0.01, p.y + p.vy * dt);
        p.z += p.vz * dt;
        p.rotY += p.spin * dt;
      } else if (p.kind === 'jail_bar') {
        const t = Math.min(1, localAge / 0.24);
        const bounce =
          localAge > 0.24 && localAge < 0.42
            ? Math.sin(((localAge - 0.24) / 0.18) * Math.PI) * 0.02
            : 0;
        p.y = 0.055 + (1 - t * t) * 0.24 + bounce;
      } else if (p.kind === 'confetti') {
        p.x += (p.vx + Math.sin(localAge * 6 + p.rotY) * 0.04) * dt;
        p.y = Math.max(0.01, p.y + p.vy * dt);
        p.z += p.vz * dt;
        p.rotY += p.spin * dt;
      }
      this.particles[writeIdx++] = p;
    }
    this.particles.length = writeIdx;
    return activeAnim;
  }
}
