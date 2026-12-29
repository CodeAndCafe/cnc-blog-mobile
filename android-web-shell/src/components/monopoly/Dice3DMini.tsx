import { memo, useEffect, useRef } from 'react';
import type { LocaleCode } from '../../shell/shellTypes';
import { getMonopolyStrings } from './monopolyStrings';

export interface Dice3DMiniProps {
  dice: [number, number] | null;
  rolling: boolean;
  rollNonce?: number;
  rollDurationMs?: number;
  isDoubles?: boolean;
  canRoll?: boolean;
  onTapRoll?: () => void;
  locale?: LocaleCode;
  label?: string;
}

type Vec3 = [number, number, number];

// Target Euler angles [rx, ry] that orient each face (1..6) cleanly toward the camera (+Z)
const FACE_ANGLES: Record<number, [number, number]> = {
  1: [0, 0],
  2: [0, -Math.PI / 2],
  3: [Math.PI / 2, 0],
  4: [-Math.PI / 2, 0],
  5: [0, Math.PI / 2],
  6: [0, Math.PI],
};

// Pip 2D coordinates in [-0.55, 0.55] space on each face
const PIP_LAYOUTS: Record<number, ReadonlyArray<[number, number]>> = {
  1: [[0, 0]],
  2: [
    [-0.44, -0.44],
    [0.44, 0.44],
  ],
  3: [
    [-0.46, -0.46],
    [0, 0],
    [0.46, 0.46],
  ],
  4: [
    [-0.44, -0.44],
    [0.44, -0.44],
    [-0.44, 0.44],
    [0.44, 0.44],
  ],
  5: [
    [-0.46, -0.46],
    [0.46, -0.46],
    [0, 0],
    [-0.46, 0.46],
    [0.46, 0.46],
  ],
  6: [
    [-0.44, -0.5],
    [0.44, -0.5],
    [-0.44, 0],
    [0.44, 0],
    [-0.44, 0.5],
    [0.44, 0.5],
  ],
};

interface FaceDef {
  val: number;
  normal: Vec3;
  u: Vec3;
  v: Vec3;
}

const CUBE_FACES: readonly FaceDef[] = [
  { val: 1, normal: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
  { val: 6, normal: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
  { val: 2, normal: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
  { val: 5, normal: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { val: 3, normal: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
  { val: 4, normal: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
];

const CANVAS_W = 120;
const CANVAS_H = 60;

function rotatePoint(p: Vec3, rx: number, ry: number, rz: number): Vec3 {
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const y1 = p[1] * cx - p[2] * sx;
  const z1 = p[1] * sx + p[2] * cx;
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const x2 = p[0] * cy + z1 * sy;
  const z2 = -p[0] * sy + z1 * cy;
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);
  return [x2 * cz - y1 * sz, x2 * sz + y1 * cz, z2];
}

/** Realistic 3-bounce gravity rebound profile in normalized [0..1] time -> height [0..1]. */
function gravityReboundHeight(t: number): { lift: number; impactPulse: number } {
  if (t < 0.48) {
    const p = t / 0.48;
    return { lift: Math.sin(p * Math.PI) * 1.0, impactPulse: 0 };
  }
  if (t < 0.78) {
    const p = (t - 0.48) / 0.3;
    const pulse = p < 0.25 ? 1 - p / 0.25 : 0;
    return { lift: Math.sin(p * Math.PI) * 0.44, impactPulse: pulse * 0.9 };
  }
  if (t < 0.95) {
    const p = (t - 0.78) / 0.17;
    const pulse = p < 0.35 ? 1 - p / 0.35 : 0;
    return { lift: Math.sin(p * Math.PI) * 0.16, impactPulse: pulse * 0.55 };
  }
  const p = (t - 0.95) / 0.05;
  return { lift: 0, impactPulse: (1 - p) * 0.25 };
}

function drawShockwave(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  progress: number,
  golden: boolean,
): void {
  if (progress <= 0 || progress >= 1) return;
  const r = 10 + progress * 24;
  ctx.save();
  ctx.globalAlpha = (1 - progress) * (golden ? 0.75 : 0.48);
  ctx.beginPath();
  ctx.ellipse(cx, cy, r, r * 0.4, 0, 0, Math.PI * 2);
  ctx.lineWidth = golden ? 2.2 : 1.5;
  ctx.strokeStyle = golden ? '#facc15' : '#fef3c7';
  ctx.stroke();
  ctx.restore();
}

function drawDieCube(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  rx: number,
  ry: number,
  rz: number,
  liftY: number,
  goldenGlow: boolean,
  dimIdle: boolean,
): void {
  const half = size * 0.5;
  const perspective = size * 3.85;

  // Soft ground shadow shrinking & softening with lift
  ctx.save();
  ctx.beginPath();
  const shadowScale = Math.max(0.55, 1 - liftY / 38);
  ctx.ellipse(
    cx + liftY * 0.12,
    cy + half * 1.12,
    half * 0.94 * shadowScale,
    half * 0.32 * shadowScale,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fillStyle = goldenGlow ? 'rgba(202, 138, 4, 0.36)' : 'rgba(0, 0, 0, 0.32)';
  ctx.fill();
  ctx.restore();

  const drawY = cy - liftY;
  const visibleFaces: Array<{ face: FaceDef; nz: number; light: number; spec: number }> = [];
  for (const face of CUBE_FACES) {
    const rn = rotatePoint(face.normal, rx, ry, rz);
    if (rn[2] > 0.02) {
      // Warm directional key light from top-left-front
      const ndotl = Math.max(0, rn[0] * -0.35 + rn[1] * -0.45 + rn[2] * 0.82);
      const light = Math.max(0.58, Math.min(1, 0.62 + ndotl * 0.38));
      const spec = Math.pow(Math.max(0, rn[2] * 0.88 - rn[1] * 0.35 - rn[0] * 0.25), 6);
      visibleFaces.push({ face, nz: rn[2], light, spec });
    }
  }
  visibleFaces.sort((a, b) => a.nz - b.nz);

  const project = (pt: Vec3): [number, number] => {
    const r = rotatePoint(pt, rx, ry, rz);
    const scale = perspective / (perspective - r[2]);
    return [cx + r[0] * scale, drawY + r[1] * scale];
  };

  for (const { face, light, spec } of visibleFaces) {
    const corners: Vec3[] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([su, sv]) => [
      (face.normal[0] + face.u[0] * su + face.v[0] * sv) * half,
      (face.normal[1] + face.u[1] * su + face.v[1] * sv) * half,
      (face.normal[2] + face.u[2] * su + face.v[2] * sv) * half,
    ]);
    const pts = corners.map(project);

    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    ctx.lineTo(pts[1][0], pts[1][1]);
    ctx.lineTo(pts[2][0], pts[2][1]);
    ctx.lineTo(pts[3][0], pts[3][1]);
    ctx.closePath();

    const tone = dimIdle ? 0.92 : 1;
    const baseR = Math.min(255, Math.round((252 * light + spec * 24) * tone));
    const baseG = Math.min(255, Math.round((247 * light + spec * 22) * tone));
    const baseB = Math.min(255, Math.round((232 * light + spec * 16) * tone));
    ctx.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
    ctx.fill();

    // Bevel rim stroke + top-edge specular sheen
    ctx.lineWidth = 1.35;
    ctx.strokeStyle = goldenGlow ? '#dfa844' : 'rgba(148, 125, 86, 0.72)';
    ctx.stroke();

    if (spec > 0.14) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      ctx.lineTo(pts[1][0], pts[1][1]);
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = `rgba(255, 255, 255, ${Math.min(0.65, spec * 0.75).toFixed(2)})`;
      ctx.stroke();
      ctx.restore();
    }

    // Recessed glossy pips
    const pips = PIP_LAYOUTS[face.val] ?? [];
    const pipR = Math.max(2.2, size * 0.088 * (0.72 + 0.28 * light));
    const isRed = face.val === 1 || face.val === 4;
    for (const [pu, pv] of pips) {
      const p3: Vec3 = [
        (face.normal[0] * 1.01 + face.u[0] * pu + face.v[0] * pv) * half,
        (face.normal[1] * 1.01 + face.u[1] * pu + face.v[1] * pv) * half,
        (face.normal[2] * 1.01 + face.u[2] * pu + face.v[2] * pv) * half,
      ];
      const [px, py] = project(p3);
      ctx.beginPath();
      ctx.arc(px, py, pipR, 0, Math.PI * 2);
      ctx.fillStyle = isRed ? '#c92a2a' : '#18181b';
      ctx.fill();

      // Tiny recessed highlight dot
      ctx.beginPath();
      ctx.arc(px - pipR * 0.28, py - pipR * 0.28, pipR * 0.28, 0, Math.PI * 2);
      ctx.fillStyle = isRed ? 'rgba(255, 200, 200, 0.55)' : 'rgba(255, 255, 255, 0.28)';
      ctx.fill();
    }
  }
}

export const Dice3DMini = memo(function Dice3DMini({
  dice,
  rolling,
  rollNonce = 0,
  rollDurationMs = 1080,
  isDoubles = false,
  canRoll = false,
  onTapRoll,
  locale = 'vi',
  label,
}: Dice3DMiniProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animRef = useRef<number | null>(null);
  const backingRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const startMsRef = useRef<number>(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const targetW = Math.round(CANVAS_W * dpr);
    const targetH = Math.round(CANVAS_H * dpr);
    // Only reallocate backing store when dimensions actually change!
    if (backingRef.current.w !== targetW || backingRef.current.h !== targetH) {
      backingRef.current = { w: targetW, h: targetH };
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const displayDice: [number, number] = dice ?? [1, 6];
    const target1 = FACE_ANGLES[Math.max(1, Math.min(6, displayDice[0]))] ?? [0, 0];
    const target2 = FACE_ANGLES[Math.max(1, Math.min(6, displayDice[1]))] ?? [0, 0];

    const paintSettled = (shock = 0) => {
      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
      if (shock > 0) {
        drawShockwave(ctx, 37, 46, shock, isDoubles);
        drawShockwave(ctx, 83, 46, shock, isDoubles);
      }
      const idle = dice === null;
      drawDieCube(
        ctx,
        37,
        32,
        28,
        target1[0] + (idle ? 0.34 : 0.16),
        target1[1] - (idle ? 0.38 : 0.14),
        idle ? -0.1 : 0.04,
        0,
        !idle && isDoubles,
        idle,
      );
      drawDieCube(
        ctx,
        83,
        32,
        28,
        target2[0] + (idle ? 0.3 : 0.14),
        target2[1] + (idle ? 0.42 : 0.16),
        idle ? 0.1 : -0.05,
        0,
        !idle && isDoubles,
        idle,
      );
    };

    if (!rolling || reducedMotion) {
      paintSettled(0);
      return;
    }

    startMsRef.current = performance.now();
    const durationMs = Math.max(400, rollDurationMs);
    const stopAnim = () => {
      if (animRef.current !== null) {
        window.cancelAnimationFrame(animRef.current);
        animRef.current = null;
      }
    };

    const tick = (now: number) => {
      animRef.current = null;
      if (document.hidden) return;
      const elapsed = now - startMsRef.current;
      const t = Math.min(1, elapsed / durationMs);
      const ease = 1 - (1 - t) * (1 - t) * (1 - t);
      const spin = (1 - ease) * Math.PI * 3.8;
      const reb1 = gravityReboundHeight(t);
      const reb2 = gravityReboundHeight(Math.min(1, t * 1.04));

      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
      if (reb1.impactPulse > 0.02) {
        drawShockwave(ctx, 37, 46, 1 - reb1.impactPulse, isDoubles);
      }
      if (reb2.impactPulse > 0.02) {
        drawShockwave(ctx, 83, 46, 1 - reb2.impactPulse, isDoubles);
      }

      const drift = (1 - ease) * 7;
      drawDieCube(
        ctx,
        37 - drift,
        32,
        28,
        target1[0] + 0.16 + spin,
        target1[1] - 0.14 + spin * 1.18,
        (1 - ease) * 0.95,
        reb1.lift * 16,
        t > 0.75 && isDoubles,
        false,
      );
      drawDieCube(
        ctx,
        83 + drift * 0.85,
        32,
        28,
        target2[0] + 0.14 - spin * 1.12,
        target2[1] + 0.16 + spin * 0.92,
        -(1 - ease) * 0.88,
        reb2.lift * 14.5,
        t > 0.75 && isDoubles,
        false,
      );

      if (t < 1) {
        animRef.current = window.requestAnimationFrame(tick);
      } else {
        paintSettled(0);
      }
    };

    const handleVisibility = () => {
      if (document.hidden) {
        stopAnim();
      } else {
        const elapsed = performance.now() - startMsRef.current;
        if (elapsed >= durationMs) {
          paintSettled(0);
        } else if (animRef.current === null) {
          animRef.current = window.requestAnimationFrame(tick);
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    if (!document.hidden) {
      animRef.current = window.requestAnimationFrame(tick);
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      stopAnim();
    };
  }, [dice, rolling, rollNonce, rollDurationMs, isDoubles]);

  const str = getMonopolyStrings(locale);
  const aria =
    label ??
    (dice ? `Dice ${dice[0]} + ${dice[1]}` : str.tapToRoll);

  return (
    <button
      type="button"
      className={
        canRoll
          ? isDoubles
            ? 'mp-dice-tray mp-dice-tray--ready mp-dice-tray--doubles'
            : 'mp-dice-tray mp-dice-tray--ready'
          : 'mp-dice-tray'
      }
      disabled={!canRoll}
      onClick={onTapRoll}
      aria-label={aria}
    >
      <canvas ref={canvasRef} className="mp-dice-canvas" />
      <span className="mp-dice-sum-pill">
        {dice ? `${dice[0]} + ${dice[1]} = ${dice[0] + dice[1]}` : str.tapToRoll}
      </span>
    </button>
  );
});
