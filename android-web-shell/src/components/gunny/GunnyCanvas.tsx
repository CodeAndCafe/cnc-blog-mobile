import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import {
  GUNNY_AVATARS,
  GUNNY_BOSSES,
  GUNNY_MAPS,
  GUNNY_WEAPONS,
  resolveGunnyAssetUrl,
  type GunnyUiStrings,
} from './gunnyCatalog';
import { GunnyTerrain } from './gunnyTerrain';
import {
  GUNNY_WORLD,
  type GunnyActor,
  type GunnyGameState,
  type GunnyShotReplay,
} from './gunnyTypes';

export interface GunnyCanvasProps {
  state: GunnyGameState;
  myActorId: string;
  aimAngle: number;
  aimFacing: -1 | 1;
  chargePower: number;
  isCharging: boolean;
  overviewZoom: boolean;
  recenterSignal: number;
  strings: GunnyUiStrings;
  onReplayImpact?: (info: { isCrit: boolean; hasPitKo: boolean; isFrost: boolean; isPow: boolean }) => void;
  onReplayComplete?: (seq: number) => void;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  gravity: number;
}

interface FloatingPopup {
  x: number;
  y: number;
  text: string;
  color: string;
  scale: number;
  life: number;
  maxLife: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function paintTerrainToOffscreen(
  canvas: HTMLCanvasElement,
  terrain: GunnyTerrain,
  baseTerrain: GunnyTerrain,
): void {
  const mapSpec = GUNNY_MAPS[terrain.mapId];
  const w = terrain.gridW;
  const h = terrain.gridH;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const img = ctx.createImageData(w, h);
  const data = img.data;
  const [crR, crG, crB] = hexToRgb(mapSpec.crustHex);
  const [soR, soG, soB] = hexToRgb(mapSpec.soilHex);
  const [dsR, dsG, dsB] = hexToRgb(mapSpec.deepSoilHex);
  const [brR, brG, brB] = hexToRgb(mapSpec.bedrockHex);
  const rowBytes = w >> 3;

  const isBit = (arr: Uint8Array, gx: number, gy: number): boolean => {
    if (gx < 0 || gx >= w || gy < 0 || gy >= h) return false;
    return (arr[gy * rowBytes + (gx >> 3)] & (1 << (7 - (gx & 7)))) !== 0;
  };
  const wasCarved = (gx: number, gy: number): boolean =>
    isBit(baseTerrain.fore, gx, gy) && !isBit(terrain.fore, gx, gy);

  for (let gy = 0; gy < h; gy += 1) {
    const rowOff = gy * w;
    for (let gx = 0; gx < w; gx += 1) {
      const idx = (rowOff + gx) * 4;
      const bed = isBit(terrain.bedrock, gx, gy);
      const fore = isBit(terrain.fore, gx, gy);
      if (!bed && !fore) {
        data[idx + 3] = 0;
        continue;
      }

      const grain = (((gx * 37 + gy * 91) ^ (gx * gy)) & 15) - 7;
      if (bed) {
        const vein = (gx + gy) % 11 === 0 ? 16 : 0;
        data[idx] = Math.max(0, Math.min(255, brR + grain + vein));
        data[idx + 1] = Math.max(0, Math.min(255, brG + grain + vein));
        data[idx + 2] = Math.max(0, Math.min(255, brB + grain + vein));
        data[idx + 3] = 255;
        continue;
      }

      // Detect blasted crater perimeter (adjacent to cells cleared since baseTerrain)
      const nearBlastOuter =
        wasCarved(gx, gy - 2) ||
        wasCarved(gx, gy + 2) ||
        wasCarved(gx - 2, gy) ||
        wasCarved(gx + 2, gy) ||
        wasCarved(gx - 2, gy - 2) ||
        wasCarved(gx + 2, gy - 2) ||
        wasCarved(gx - 2, gy + 2) ||
        wasCarved(gx + 2, gy + 2);
      const nearBlastRim =
        nearBlastOuter ||
        wasCarved(gx, gy - 4) ||
        wasCarved(gx, gy + 4) ||
        wasCarved(gx - 4, gy) ||
        wasCarved(gx + 4, gy);

      // Original surface crust ONLY on un-carved baseTerrain top edge (never inside blast craters!)
      const baseTopAir =
        !isBit(baseTerrain.fore, gx, gy - 1) && !isBit(baseTerrain.bedrock, gx, gy - 1);
      const nearBaseTop =
        !nearBlastRim &&
        (baseTopAir ||
          !isBit(baseTerrain.fore, gx, gy - 2) ||
          !isBit(baseTerrain.fore, gx, gy - 3) ||
          !isBit(baseTerrain.fore, gx, gy - 5));

      if (nearBaseTop) {
        const shade = baseTopAir ? 18 : 0;
        data[idx] = Math.max(0, Math.min(255, crR + shade + grain));
        data[idx + 1] = Math.max(0, Math.min(255, crG + shade + grain));
        data[idx + 2] = Math.max(0, Math.min(255, crB + shade + grain));
      } else {
        const depthT = Math.min(1, Math.max(0, (gy - 220) / 180));
        const scorch = nearBlastOuter ? -58 : nearBlastRim ? -34 : 0;
        data[idx] = Math.max(
          0,
          Math.min(255, Math.round(soR + (dsR - soR) * depthT) + grain + scorch),
        );
        data[idx + 1] = Math.max(
          0,
          Math.min(255, Math.round(soG + (dsG - soG) * depthT) + grain + scorch),
        );
        data[idx + 2] = Math.max(
          0,
          Math.min(255, Math.round(soB + (dsB - soB) * depthT) + grain + scorch),
        );
      }
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

const IMAGE_CACHE = new Map<string, HTMLImageElement | null>();

function getCachedImage(fileName: string): HTMLImageElement | null {
  const cached = IMAGE_CACHE.get(fileName);
  if (cached !== undefined) return cached;
  if (typeof Image === 'undefined') return null;
  const img = new Image();
  IMAGE_CACHE.set(fileName, null);
  img.onload = () => {
    IMAGE_CACHE.set(fileName, img);
  };
  img.onerror = () => {
    IMAGE_CACHE.set(fileName, null);
  };
  img.src = resolveGunnyAssetUrl(fileName);
  return null;
}

export function GunnyCanvas({
  state,
  myActorId,
  aimAngle,
  aimFacing,
  chargePower,
  isCharging,
  overviewZoom,
  recenterSignal,
  strings,
  onReplayImpact,
  onReplayComplete,
}: GunnyCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const aimRef = useRef({ aimAngle, aimFacing, chargePower, isCharging, overviewZoom, myActorId });
  aimRef.current = { aimAngle, aimFacing, chargePower, isCharging, overviewZoom, myActorId };
  const stringsRef = useRef(strings);
  stringsRef.current = strings;
  const callbacksRef = useRef({ onReplayImpact, onReplayComplete });
  callbacksRef.current = { onReplayImpact, onReplayComplete };

  // Offscreen terrain cache & live visual terrain
  const terrainRef = useRef<{
    mapId: string;
    craterCount: number;
    baseTerrain: GunnyTerrain;
    terrain: GunnyTerrain;
    canvas: HTMLCanvasElement | null;
  } | null>(null);

  // Camera & interactive pan refs
  const camRef = useRef({
    x: 420,
    y: 520,
    targetX: 420,
    targetY: 520,
    zoom: 0.9,
    manualPan: false,
    shake: 0,
    powFlash: 0,
  });
  const dragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  // Replay animation & VFX refs
  const replayRef = useRef<{
    seq: number;
    replay: GunnyShotReplay | null;
    elapsedMs: number;
    impactedIndices: Set<number>;
    bossEventsShown: boolean;
    completed: boolean;
  }>({
    seq: state.lastShotReplay?.seq ?? 0,
    replay: null,
    elapsedMs: 0,
    impactedIndices: new Set<number>(),
    bossEventsShown: true,
    completed: true,
  });
  const particlesRef = useRef<Particle[]>([]);
  const popupsRef = useRef<FloatingPopup[]>([]);

  // Recenter camera when user taps recenter or turn changes
  useEffect(() => {
    camRef.current.manualPan = false;
  }, [recenterSignal, state.activeActorId, state.turnNumber]);

  // Trigger new shot replay when lastShotReplay.seq increments
  useEffect(() => {
    const rep = state.lastShotReplay;
    if (!rep || rep.seq <= replayRef.current.seq) return;
    replayRef.current = {
      seq: rep.seq,
      replay: rep,
      elapsedMs: 0,
      impactedIndices: new Set<number>(),
      bossEventsShown: false,
      completed: false,
    };
    camRef.current.manualPan = false;
    if (rep.isPow) {
      camRef.current.powFlash = 1.0;
      camRef.current.shake = Math.max(camRef.current.shake, 14);
    }
    // Prepare pre-impact terrain snapshot so craters carve visually ON IMPACT!
    const dugCount = rep.projectiles.filter((p) => p.impact.dug).length;
    const preCraters = state.craters.slice(0, Math.max(0, state.craters.length - dugCount));
    const baseTerrain =
      terrainRef.current && terrainRef.current.mapId === state.mapId
        ? terrainRef.current.baseTerrain
        : new GunnyTerrain(state.mapId);
    const t = new GunnyTerrain(state.mapId);
    t.applyCraters(preCraters);
    const offscreen =
      terrainRef.current?.canvas ??
      (typeof document !== 'undefined' ? document.createElement('canvas') : null);
    if (offscreen) paintTerrainToOffscreen(offscreen, t, baseTerrain);
    terrainRef.current = {
      mapId: state.mapId,
      craterCount: preCraters.length,
      baseTerrain,
      terrain: t,
      canvas: offscreen,
    };
  }, [state.lastShotReplay, state.mapId, state.craters]);

  // Keep terrain in sync when not replaying
  useEffect(() => {
    if (!replayRef.current.completed) return;
    const cur = terrainRef.current;
    if (cur && cur.mapId === state.mapId && cur.craterCount === state.craters.length) return;
    const baseTerrain =
      cur && cur.mapId === state.mapId ? cur.baseTerrain : new GunnyTerrain(state.mapId);
    const t = new GunnyTerrain(state.mapId);
    t.applyCraters(state.craters);
    const offscreen =
      cur?.canvas ?? (typeof document !== 'undefined' ? document.createElement('canvas') : null);
    if (offscreen) paintTerrainToOffscreen(offscreen, t, baseTerrain);
    terrainRef.current = {
      mapId: state.mapId,
      craterCount: state.craters.length,
      baseTerrain,
      terrain: t,
      canvas: offscreen,
    };
  }, [state.mapId, state.craters]);

  // Main 60 FPS Canvas2D Animation Loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = typeof performance !== 'undefined' ? performance.now() : Date.now();

    const spawnBurst = (
      x: number,
      y: number,
      style: 'normal' | 'pow' | 'frost' | 'acid' | 'soil',
      count: number,
    ) => {
      const palette =
        style === 'frost'
          ? ['#e0f2fe', '#38bdf8', '#7dd3fc']
          : style === 'pow'
            ? ['#fef08a', '#fb923c', '#ef4444', '#ffffff']
            : style === 'acid'
              ? ['#bef264', '#84cc16', '#4d7c0f']
              : style === 'soil'
                ? ['#92400e', '#78350f', '#451a03']
                : ['#fde047', '#fb923c', '#dc2626', '#f8fafc'];
      for (let i = 0; i < count; i += 1) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 60 + Math.random() * (style === 'pow' ? 320 : 210);
        particlesRef.current.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 65,
          life: 0,
          maxLife: 0.45 + Math.random() * 0.45,
          size: style === 'pow' ? 4 + Math.random() * 6 : 3 + Math.random() * 4,
          color: palette[i % palette.length],
          gravity: style === 'frost' ? 140 : 420,
        });
      }
    };

    const drawActor = (
      ctx: CanvasRenderingContext2D,
      actor: GunnyActor,
      isActive: boolean,
      nowSec: number,
    ) => {
      if (!actor.alive) return;
      const isStealthedEnemy = actor.status.stealthTurns > 0 && actor.id !== aimRef.current.myActorId && actor.team !== 1;
      ctx.save();
      if (actor.status.stealthTurns > 0) {
        ctx.globalAlpha = isStealthedEnemy ? 0.16 : 0.45;
      }

      const bob = Math.sin(nowSec * 3.2 + actor.x * 0.02) * 2.2;
      const spriteW = actor.kind === 'boss' ? actor.hitboxHalfW * 2.3 : actor.kind === 'minion' ? 42 : 58;
      const spriteH = actor.kind === 'boss' ? actor.hitboxHeight * 1.15 : actor.kind === 'minion' ? 42 : 62;

      // Ground contact shadow
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.beginPath();
      ctx.ellipse(actor.x, actor.y + 1, actor.hitboxHalfW * 0.9, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      // Mathias glowing weak-point halo during rage charge
      if (actor.bossId === 'mathias' && actor.rageState === 'charging') {
        const wpX = actor.x + (actor.facing === -1 ? -46 : 12);
        const wpY = actor.y - actor.hitboxHeight - 44;
        const pulse = 1 + Math.sin(nowSec * 12) * 0.18;
        ctx.save();
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(wpX, wpY, 26 * pulse, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(239, 68, 68, 0.45)';
        ctx.fill();
        ctx.restore();
      }

      // Draw Gunny Angle Protractor around active human/ally actor
      if (isActive && actor.kind !== 'boss' && actor.kind !== 'minion' && replayRef.current.completed) {
        const wpn = GUNNY_WEAPONS[actor.weaponId];
        const useAngle = actor.id === aimRef.current.myActorId ? aimRef.current.aimAngle : actor.angle;
        const useFacing = actor.id === aimRef.current.myActorId ? aimRef.current.aimFacing : actor.facing;
        const cx = actor.x;
        const cy = actor.y - 22;
        const radius = 58;

        ctx.save();
        const aMinRad = ((useFacing === 1 ? -wpn.maxAngle : -(180 - wpn.minAngle)) * Math.PI) / 180;
        const aMaxRad = ((useFacing === 1 ? -wpn.minAngle : -(180 - wpn.maxAngle)) * Math.PI) / 180;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, radius, aMinRad, aMaxRad);
        ctx.closePath();
        ctx.fillStyle = 'rgba(34, 197, 94, 0.22)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(134, 239, 172, 0.72)';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Aiming needle
        const aimRad = ((useFacing === 1 ? -useAngle : -(180 - useAngle)) * Math.PI) / 180;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(aimRad) * (radius + 14), cy + Math.sin(aimRad) * (radius + 14));
        ctx.strokeStyle = aimRef.current.isCharging ? '#fde047' : '#ffffff';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
      }

      // Draw Chibi / Boss sprite or crisp fallback
      const spriteFile =
        actor.kind === 'boss' && actor.bossId
          ? GUNNY_BOSSES[actor.bossId].assetFile
          : GUNNY_AVATARS[actor.avatarId]?.assetFile ?? 'gunner-knight.webp';
      const img = getCachedImage(spriteFile);

      ctx.save();
      ctx.translate(actor.x, actor.y + bob);
      // Boss sprites face left by default; gunner sprites face right by default
      const needsFlip = actor.kind === 'boss' ? actor.facing === 1 : actor.facing === -1;
      if (needsFlip) ctx.scale(-1, 1);

      if (img) {
        ctx.drawImage(img, -spriteW / 2, -spriteH + 4, spriteW, spriteH);
      } else {
        const accent =
          actor.kind === 'boss' && actor.bossId
            ? GUNNY_BOSSES[actor.bossId].accentHex
            : GUNNY_AVATARS[actor.avatarId]?.accentHex ?? '#2563eb';
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.roundRect?.(-actor.hitboxHalfW, -actor.hitboxHeight, actor.hitboxHalfW * 2, actor.hitboxHeight, 10);
        if (!ctx.roundRect) {
          ctx.rect(-actor.hitboxHalfW, -actor.hitboxHeight, actor.hitboxHalfW * 2, actor.hitboxHeight);
        }
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(6, -actor.hitboxHeight * 0.65, 5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Held weapon thumbnail for gunners
      if (actor.kind !== 'boss' && actor.kind !== 'minion') {
        const wpnImg = getCachedImage(GUNNY_WEAPONS[actor.weaponId].assetFile);
        if (wpnImg) {
          ctx.drawImage(wpnImg, 4, -36, 30, 30);
        }
      }
      ctx.restore();

      // Status overlays: Frozen ice crystal block, Burn flames, No-Hole shield
      if (actor.status.frozenTurns > 0) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.45)';
        ctx.strokeStyle = '#e0f2fe';
        ctx.lineWidth = 2.5;
        ctx.fillRect(actor.x - actor.hitboxHalfW - 6, actor.y - actor.hitboxHeight - 8, actor.hitboxHalfW * 2 + 12, actor.hitboxHeight + 10);
        ctx.strokeRect(actor.x - actor.hitboxHalfW - 6, actor.y - actor.hitboxHeight - 8, actor.hitboxHalfW * 2 + 12, actor.hitboxHeight + 10);
      }
      if (actor.status.noHoleTurns > 0) {
        ctx.strokeStyle = '#2dd4bf';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(actor.x, actor.y - actor.hitboxHeight * 0.5, actor.hitboxHalfW + 14, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Nameplate & HP bar above head (hidden for stealthed enemies)
      if (!isStealthedEnemy) {
        const barW = actor.kind === 'boss' ? 116 : 62;
        const barH = actor.kind === 'boss' ? 9 : 6;
        const barY = actor.y - actor.hitboxHeight - (actor.kind === 'boss' ? 24 : 20);
        const hpRatio = Math.max(0, Math.min(1, actor.hp / Math.max(1, actor.maxHp)));

        ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
        ctx.fillRect(actor.x - barW / 2 - 1, barY - 1, barW + 2, barH + 2);
        ctx.fillStyle = actor.team === 1 ? '#22c55e' : '#ef4444';
        ctx.fillRect(actor.x - barW / 2, barY, barW * hpRatio, barH);

        ctx.font = '700 12px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#0f172a';
        ctx.fillText(actor.name, actor.x + 1, barY - 5);
        ctx.fillStyle = isActive ? '#fde047' : '#ffffff';
        ctx.fillText(actor.name, actor.x, barY - 6);
      }

      ctx.restore();
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      const st = stateRef.current;
      const cam = camRef.current;

      if (canvas && ctx) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const cw = canvas.clientWidth || 380;
        const ch = canvas.clientHeight || 300;
        if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
          canvas.width = Math.round(cw * dpr);
          canvas.height = Math.round(ch * dpr);
        }

        // Update Replay state & camera target
        const repObj = replayRef.current;
        let focusX = 800;
        let focusY = 480;
        const activeProjPositions: Array<{ x: number; y: number; style: string; angle: number }> = [];

        if (!repObj.completed && repObj.replay) {
          const rep = repObj.replay;
          repObj.elapsedMs += dt * 1000;

          if (!repObj.bossEventsShown && rep.bossEvents && rep.bossEvents.length > 0) {
            repObj.bossEventsShown = true;
            for (const ev of rep.bossEvents) {
              popupsRef.current.push({
                x: ev.x ?? 800,
                y: (ev.y ?? 380) - 40,
                text: ev.label,
                color: '#fde047',
                scale: 1.15,
                life: 0,
                maxLife: 1.8,
              });
              if (ev.kind === 'quake' || ev.kind === 'rage_wipe' || ev.kind === 'shatter') {
                cam.shake = Math.max(cam.shake, 16);
              }
            }
          }

          let allDone = true;
          for (const proj of rep.projectiles) {
            const localMs = repObj.elapsedMs - proj.delayMs;
            if (localMs < 0) {
              allDone = false;
              continue;
            }
            const pts = proj.points;
            const totalFlightMs = Math.max(120, (pts.length - 1) * GUNNY_WORLD.DT * 1000);
            if (localMs < totalFlightMs && pts.length >= 2) {
              allDone = false;
              const fIdx = (localMs / (GUNNY_WORLD.DT * 1000));
              const i0 = Math.min(pts.length - 2, Math.floor(fIdx));
              const frac = Math.max(0, Math.min(1, fIdx - i0));
              const px = pts[i0].x + (pts[i0 + 1].x - pts[i0].x) * frac;
              const py = pts[i0].y + (pts[i0 + 1].y - pts[i0].y) * frac;
              const ang = Math.atan2(pts[i0 + 1].y - pts[i0].y, pts[i0 + 1].x - pts[i0].x);
              activeProjPositions.push({ x: px, y: py, style: proj.ballStyle, angle: ang });
              focusX = px;
              focusY = py;
              // Emit trail sparkles
              if (Math.random() < 0.7) {
                particlesRef.current.push({
                  x: px,
                  y: py,
                  vx: (Math.random() - 0.5) * 30,
                  vy: (Math.random() - 0.5) * 30,
                  life: 0,
                  maxLife: 0.35,
                  size: proj.ballStyle === 'pow' ? 6 : 3.5,
                  color:
                    proj.ballStyle === 'frost'
                      ? '#38bdf8'
                      : proj.ballStyle === 'fly'
                        ? '#f8fafc'
                        : proj.ballStyle === 'pow'
                          ? '#fde047'
                          : GUNNY_WEAPONS[rep.weaponId].trailHex,
                  gravity: 25,
                });
              }
            } else if (!repObj.impactedIndices.has(proj.index)) {
              repObj.impactedIndices.add(proj.index);
              const imp = proj.impact;
              focusX = imp.x;
              focusY = imp.y;

              if (imp.dug && terrainRef.current) {
                terrainRef.current.terrain.digCrater(imp.x, imp.y, imp.craterRadius);
                terrainRef.current.craterCount += 1;
                if (terrainRef.current.canvas) {
                  paintTerrainToOffscreen(
                    terrainRef.current.canvas,
                    terrainRef.current.terrain,
                    terrainRef.current.baseTerrain,
                  );
                }
                spawnBurst(imp.x, imp.y, 'soil', 14);
              }
              if (imp.hitType !== 'out_of_bounds' && proj.ballStyle !== 'fly') {
                cam.shake = Math.max(cam.shake, proj.ballStyle === 'pow' ? 16 : 9);
                spawnBurst(
                  imp.x,
                  imp.y,
                  proj.ballStyle === 'frost' ? 'frost' : proj.ballStyle === 'pow' ? 'pow' : proj.ballStyle === 'acid' ? 'acid' : 'normal',
                  proj.ballStyle === 'pow' ? 32 : 18,
                );
              }

              let anyCrit = false;
              let anyPitKo = false;
              for (const hit of imp.hits) {
                if (hit.isCrit) anyCrit = true;
                if (hit.abyssKo) anyPitKo = true;
                const label = hit.abyssKo
                  ? stringsRef.current.pitKoPopup
                  : hit.thawed
                    ? stringsRef.current.thawedPopup
                    : hit.froze
                      ? stringsRef.current.frozenPopup
                      : hit.isCrit
                        ? `${stringsRef.current.critPopup} -${hit.damage}`
                        : `-${hit.damage}`;
                popupsRef.current.push({
                  x: hit.newX,
                  y: Math.min(GUNNY_WORLD.HEIGHT - 70, hit.newY - 46),
                  text: label,
                  color: hit.abyssKo
                    ? '#f43f5e'
                    : hit.froze || hit.thawed
                      ? '#38bdf8'
                      : hit.isCrit
                        ? '#fde047'
                        : '#ffffff',
                  scale: hit.abyssKo || hit.isCrit ? 1.3 : 1.0,
                  life: 0,
                  maxLife: 1.45,
                });
              }

              callbacksRef.current.onReplayImpact?.({
                isCrit: anyCrit,
                hasPitKo: anyPitKo,
                isFrost: proj.ballStyle === 'frost',
                isPow: proj.ballStyle === 'pow',
              });
            }
          }

          if (allDone && repObj.elapsedMs > 550) {
            repObj.completed = true;
            callbacksRef.current.onReplayComplete?.(rep.seq);
          }
        } else {
          const active = st.actors.find((a) => a.id === st.activeActorId && a.alive) ?? st.actors[0];
          if (active) {
            focusX = active.x + active.facing * 110;
            focusY = active.y - 70;
          }
        }

        // Camera zoom & spring follow
        const fitZoom = Math.min(cw / GUNNY_WORLD.WIDTH, ch / GUNNY_WORLD.HEIGHT);
        const targetZoom = aimRef.current.overviewZoom
          ? fitZoom
          : Math.max(fitZoom * 1.15, Math.min(1.0, cw / 780));
        cam.zoom += (targetZoom - cam.zoom) * Math.min(1, dt * 7);

        if (!cam.manualPan) {
          cam.targetX = aimRef.current.overviewZoom ? GUNNY_WORLD.WIDTH / 2 : focusX;
          cam.targetY = aimRef.current.overviewZoom ? GUNNY_WORLD.HEIGHT / 2 : focusY;
        }
        const halfViewW = cw / (2 * cam.zoom);
        const halfViewH = ch / (2 * cam.zoom);
        const clampedTX =
          halfViewW * 2 >= GUNNY_WORLD.WIDTH
            ? GUNNY_WORLD.WIDTH / 2
            : Math.max(halfViewW, Math.min(GUNNY_WORLD.WIDTH - halfViewW, cam.targetX));
        const clampedTY =
          halfViewH * 2 >= GUNNY_WORLD.HEIGHT
            ? GUNNY_WORLD.HEIGHT / 2
            : Math.max(halfViewH, Math.min(GUNNY_WORLD.HEIGHT - halfViewH, cam.targetY));

        cam.x += (clampedTX - cam.x) * Math.min(1, dt * 8);
        cam.y += (clampedTY - cam.y) * Math.min(1, dt * 8);
        cam.shake = Math.max(0, cam.shake - dt * 28);
        cam.powFlash = Math.max(0, cam.powFlash - dt * 1.8);

        const shakeX = cam.shake > 0 ? (Math.random() - 0.5) * cam.shake : 0;
        const shakeY = cam.shake > 0 ? (Math.random() - 0.5) * cam.shake : 0;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const mapSpec = GUNNY_MAPS[st.mapId];

        // 1. Parallax Skybox Backdrop (.webp + rich sky gradient fallback)
        const skyGrad = ctx.createLinearGradient(0, 0, 0, ch);
        skyGrad.addColorStop(0, mapSpec.skyTopHex);
        skyGrad.addColorStop(1, mapSpec.skyBottomHex);
        ctx.fillStyle = skyGrad;
        ctx.fillRect(0, 0, cw, ch);

        const bgImg = getCachedImage(mapSpec.backdropFile);
        if (bgImg) {
          const parallaxX = ((cam.x - 800) / 800) * -28;
          const scale = Math.max((cw + 70) / bgImg.width, (ch + 30) / bgImg.height);
          const drawW = bgImg.width * scale;
          const drawH = bgImg.height * scale;
          ctx.drawImage(bgImg, (cw - drawW) / 2 + parallaxX, (ch - drawH) / 2, drawW, drawH);
        }

        // 2. World Transform
        ctx.save();
        ctx.translate(cw / 2 + shakeX, ch / 2 + shakeY);
        ctx.scale(cam.zoom, cam.zoom);
        ctx.translate(-cam.x, -cam.y);

        // Seamless Abyss Depth Fog extending smoothly far past bottom of tall portrait viewports
        const abyssFadeStart = GUNNY_WORLD.ABYSS_Y - 70;
        const abyssSolidY = GUNNY_WORLD.ABYSS_Y + 35;
        const abyssGrad = ctx.createLinearGradient(0, abyssFadeStart, 0, abyssSolidY);
        abyssGrad.addColorStop(0, 'rgba(0,0,0,0)');
        abyssGrad.addColorStop(1, mapSpec.abyssHex);
        ctx.fillStyle = abyssGrad;
        ctx.fillRect(-400, abyssFadeStart, GUNNY_WORLD.WIDTH + 800, abyssSolidY - abyssFadeStart + 2);
        ctx.fillStyle = mapSpec.abyssHex;
        ctx.fillRect(-400, abyssSolidY, GUNNY_WORLD.WIDTH + 800, 1600);

        // 3. Cached Destructible Terrain + Bedrock
        if (terrainRef.current?.canvas) {
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(
            terrainRef.current.canvas,
            0,
            0,
            GUNNY_WORLD.WIDTH,
            GUNNY_WORLD.HEIGHT,
          );
          ctx.imageSmoothingEnabled = true;
        }

        // 4. Crystal Ice Walls (Gulu King boss mechanic)
        for (const wall of st.crystalWalls) {
          if (wall.hp <= 0) continue;
          ctx.save();
          ctx.fillStyle = 'rgba(125, 211, 252, 0.72)';
          ctx.strokeStyle = '#e0f2fe';
          ctx.lineWidth = 3;
          ctx.fillRect(wall.x - wall.width / 2, wall.y - wall.height, wall.width, wall.height);
          ctx.strokeRect(wall.x - wall.width / 2, wall.y - wall.height, wall.width, wall.height);
          ctx.restore();
        }

        // 5. All Living Actors
        const nowSec = now / 1000;
        for (const actor of st.actors) {
          drawActor(ctx, actor, actor.id === st.activeActorId, nowSec);
        }

        // 6. Active Flying Projectiles
        for (const p of activeProjPositions) {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.angle);
          if (p.style === 'fly') {
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.moveTo(14, 0);
            ctx.lineTo(-10, -8);
            ctx.lineTo(-6, 0);
            ctx.lineTo(-10, 8);
            ctx.closePath();
            ctx.fill();
          } else {
            const rad = p.style === 'pow' ? 12 : 8;
            ctx.fillStyle =
              p.style === 'frost'
                ? '#38bdf8'
                : p.style === 'pow'
                  ? '#fde047'
                  : p.style === 'acid'
                    ? '#84cc16'
                    : '#fb923c';
            ctx.beginPath();
            ctx.arc(0, 0, rad, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(-2, -2, rad * 0.42, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }

        // 7. Particles (Fire, Ice, Lightning, Dirt)
        const nextParticles: Particle[] = [];
        for (const pt of particlesRef.current) {
          pt.life += dt;
          if (pt.life >= pt.maxLife) continue;
          pt.vy += pt.gravity * dt;
          pt.x += pt.vx * dt;
          pt.y += pt.vy * dt;
          ctx.globalAlpha = Math.max(0, 1 - pt.life / pt.maxLife);
          ctx.fillStyle = pt.color;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
          ctx.fill();
          nextParticles.push(pt);
        }
        ctx.globalAlpha = 1;
        particlesRef.current = nextParticles;

        // 8. Floating Damage / Crit / Pit-KO Popups
        const nextPopups: FloatingPopup[] = [];
        for (const pop of popupsRef.current) {
          pop.life += dt;
          if (pop.life >= pop.maxLife) continue;
          pop.y -= 36 * dt;
          ctx.save();
          ctx.globalAlpha = Math.max(0, 1 - pop.life / pop.maxLife);
          ctx.font = `900 ${Math.round(18 * pop.scale)}px -apple-system, BlinkMacSystemFont, sans-serif`;
          ctx.textAlign = 'center';
          ctx.lineWidth = 4;
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.9)';
          ctx.strokeText(pop.text, pop.x, pop.y);
          ctx.fillStyle = pop.color;
          ctx.fillText(pop.text, pop.x, pop.y);
          ctx.restore();
          nextPopups.push(pop);
        }
        popupsRef.current = nextPopups;

        ctx.restore();

        // 9. POW Dramatic Radial Flash Overlay
        if (cam.powFlash > 0) {
          ctx.fillStyle = `rgba(253, 224, 71, ${(cam.powFlash * 0.32).toFixed(3)})`;
          ctx.fillRect(0, 0, cw, ch);
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;
    camRef.current.manualPan = true;
    camRef.current.targetX -= dx / Math.max(0.35, camRef.current.zoom);
    camRef.current.targetY -= dy / Math.max(0.35, camRef.current.zoom);
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  return (
    <canvas
      ref={canvasRef}
      className="gunny-arena-canvas"
      data-testid="gunny-arena-canvas"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    />
  );
}
