import { useEffect, useRef } from 'react';

export interface Dice3DMiniProps {
  dice: [number, number];
  rolling: boolean;
  isDoubles?: boolean;
  canRoll?: boolean;
  onTapRoll?: () => void;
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
    [-0.45, -0.45],
    [0.45, 0.45],
  ],
  3: [
    [-0.48, -0.48],
    [0, 0],
    [0.48, 0.48],
  ],
  4: [
    [-0.45, -0.45],
    [0.45, -0.45],
    [-0.45, 0.45],
    [0.45, 0.45],
  ],
  5: [
    [-0.48, -0.48],
    [0.48, -0.48],
    [0, 0],
    [-0.48, 0.48],
    [0.48, 0.48],
  ],
  6: [
    [-0.45, -0.52],
    [0.45, -0.52],
    [-0.45, 0],
    [0.45, 0],
    [-0.45, 0.52],
    [0.45, 0.52],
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
): void {
  const half = size * 0.5;
  const perspective = size * 3.8;

  // Ground shadow
  ctx.save();
  ctx.beginPath();
  const shadowScale = Math.max(0.6, 1 - liftY / 42);
  ctx.ellipse(cx, cy + half * 1.15, half * 0.92 * shadowScale, half * 0.34 * shadowScale, 0, 0, Math.PI * 2);
  ctx.fillStyle = goldenGlow ? 'rgba(202, 138, 4, 0.34)' : 'rgba(0, 0, 0, 0.28)';
  ctx.fill();
  ctx.restore();

  const drawY = cy - liftY;
  const visibleFaces: Array<{ face: FaceDef; nz: number; light: number }> = [];
  for (const face of CUBE_FACES) {
    const rn = rotatePoint(face.normal, rx, ry, rz);
    if (rn[2] > 0.02) {
      const light = Math.max(0.55, Math.min(1, 0.72 + rn[2] * 0.24 - rn[1] * 0.16));
      visibleFaces.push({ face, nz: rn[2], light });
    }
  }
  visibleFaces.sort((a, b) => a.nz - b.nz);

  const project = (pt: Vec3): [number, number] => {
    const r = rotatePoint(pt, rx, ry, rz);
    const scale = perspective / (perspective - r[2]);
    return [cx + r[0] * scale, drawY + r[1] * scale];
  };

  for (const { face, light } of visibleFaces) {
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

    const baseR = Math.round(252 * light);
    const baseG = Math.round(248 * light);
    const baseB = Math.round(236 * light);
    ctx.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = goldenGlow ? '#d9a441' : 'rgba(148, 125, 86, 0.65)';
    ctx.stroke();

    // Draw recessed pips
    const pips = PIP_LAYOUTS[face.val] ?? [];
    const pipR = Math.max(2.4, size * 0.088 * (0.7 + 0.3 * light));
    for (const [pu, pv] of pips) {
      const p3: Vec3 = [
        (face.normal[0] * 1.01 + face.u[0] * pu + face.v[0] * pv) * half,
        (face.normal[1] * 1.01 + face.u[1] * pu + face.v[1] * pv) * half,
        (face.normal[2] * 1.01 + face.u[2] * pu + face.v[2] * pv) * half,
      ];
      const [px, py] = project(p3);
      ctx.beginPath();
      ctx.arc(px, py, pipR, 0, Math.PI * 2);
      ctx.fillStyle = face.val === 1 || face.val === 4 ? '#c92a2a' : '#1c1c1e';
      ctx.fill();
    }
  }
}

export function Dice3DMini({
  dice,
  rolling,
  isDoubles = false,
  canRoll = false,
  onTapRoll,
  label,
}: Dice3DMiniProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animRef = useRef<number | null>(null);
  const anglesRef = useRef<{
    a1: [number, number, number];
    a2: [number, number, number];
    startMs: number;
  }>({
    a1: [0.22, -0.25, 0],
    a2: [-0.2, 0.25, 0],
    startMs: 0,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = 124;
    const height = 64;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const target1 = FACE_ANGLES[Math.max(1, Math.min(6, dice[0]))] ?? [0, 0];
    const target2 = FACE_ANGLES[Math.max(1, Math.min(6, dice[1]))] ?? [0, 0];

    const paintSettled = () => {
      ctx.clearRect(0, 0, width, height);
      drawDieCube(ctx, 38, 34, 30, target1[0] + 0.16, target1[1] - 0.14, 0.04, 0, isDoubles);
      drawDieCube(ctx, 86, 34, 30, target2[0] + 0.14, target2[1] + 0.16, -0.05, 0, isDoubles);
    };

    if (!rolling || reducedMotion) {
      paintSettled();
      return;
    }

    anglesRef.current.startMs = performance.now();
    const durationMs = 540;

    const tick = (now: number) => {
      if (document.hidden) {
        animRef.current = window.requestAnimationFrame(tick);
        return;
      }
      const elapsed = now - anglesRef.current.startMs;
      const t = Math.min(1, elapsed / durationMs);
      const ease = 1 - (1 - t) * (1 - t) * (1 - t);
      const spin = (1 - ease) * Math.PI * 3.5;
      const bounce = Math.abs(Math.sin(t * Math.PI * 2.5)) * (1 - t) * 14;

      ctx.clearRect(0, 0, width, height);
      drawDieCube(
        ctx,
        38,
        34,
        30,
        target1[0] + 0.16 + spin,
        target1[1] - 0.14 + spin * 1.15,
        (1 - ease) * 0.9,
        bounce,
        false,
      );
      drawDieCube(
        ctx,
        86,
        34,
        30,
        target2[0] + 0.14 - spin * 1.1,
        target2[1] + 0.16 + spin * 0.95,
        -(1 - ease) * 0.8,
        bounce * 0.85,
        false,
      );

      if (t < 1) {
        animRef.current = window.requestAnimationFrame(tick);
      } else {
        paintSettled();
      }
    };

    animRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (animRef.current !== null) {
        window.cancelAnimationFrame(animRef.current);
        animRef.current = null;
      }
    };
  }, [dice, rolling, isDoubles]);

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
      aria-label={label ?? `Dice ${dice[0]} + ${dice[1]}`}
    >
      <canvas ref={canvasRef} className="mp-dice-canvas" />
      <span className="mp-dice-sum-pill">
        {dice[0]} + {dice[1]} = {dice[0] + dice[1]}
      </span>
    </button>
  );
}
