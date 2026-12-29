import { memo, useEffect, useRef } from 'react';
import type { LocaleCode } from '../../shell/shellTypes';
import { formatVndK, getTileSpec } from './boardData';
import { computeCompletedMonopolies, getTileCenterNorm } from './monopolyBoardMath';
import { getMonopolyStrings } from './monopolyStrings';
import type { CardDeckType, CardSentiment, ColorGroup, GameEvent, MonopolyGameState } from './monopolyTypes';

export interface MobileFxCanvasProps {
  state: MonopolyGameState;
  locale: LocaleCode;
  cardSpotlight?: { tileIndex: number; deck: CardDeckType; nonce: number } | null;
  cardMoodBurst?: { tileIndex: number; sentiment: CardSentiment; nonce: number } | null;
}

interface CoinParticle {
  kind: 'coin';
  x: number;
  y: number;
  vx: number;
  vy: number;
  floorY: number;
  age: number;
  life: number;
  size: number;
  spinPhase: number;
  spinSpeed: number;
}

interface BezierCoin {
  kind: 'bezier_coin';
  sx: number;
  sy: number;
  cx: number;
  cy: number;
  ex: number;
  ey: number;
  delay: number;
  age: number;
  dur: number;
  size: number;
}

interface SparkParticle {
  kind: 'spark';
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  color: string;
}

interface RippleEffect {
  kind: 'ripple';
  x: number;
  y: number;
  age: number;
  dur: number;
  maxR: number;
  color: string;
  lineWidth: number;
}

interface JailBarsEffect {
  kind: 'jail_bars';
  x: number;
  y: number;
  age: number;
  dur: number;
}

interface ConfettiPiece {
  kind: 'confetti';
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  w: number;
  h: number;
  age: number;
  life: number;
  color: string;
}

interface CalloutEffect {
  kind: 'callout';
  x: number;
  y: number;
  text: string;
  bg: string;
  age: number;
  dur: number;
}

type FxEntity =
  | CoinParticle
  | BezierCoin
  | SparkParticle
  | RippleEffect
  | JailBarsEffect
  | ConfettiPiece
  | CalloutEffect;

const CONFETTI_COLORS = ['#dfa844', '#dc2626', '#16a34a', '#0071e3', '#ec4899', '#eab308'] as const;

function getFxDpr(): number {
  if (typeof window === 'undefined') return 1;
  const isMobileViewport =
    (typeof window.innerWidth === 'number' && window.innerWidth <= 768) ||
    (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);
  if (isMobileViewport) return 1;
  return Math.min(window.devicePixelRatio || 1, 1.5);
}

function getPreferredReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function drawFxFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  entities: FxEntity[],
  dt: number,
): number {
  ctx.clearRect(0, 0, w, h);
  let writeIdx = 0;

  for (let i = 0; i < entities.length; i += 1) {
    const e = entities[i];
    e.age += dt;

    if (e.kind === 'coin') {
      if (e.age >= e.life) continue;
      e.vy += 1.45 * dt;
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      if (e.y > e.floorY) {
        e.y = e.floorY;
        e.vy = -Math.abs(e.vy) * 0.48;
        e.vx *= 0.84;
      }
      const alpha = Math.max(0, 1 - Math.max(0, (e.age - e.life * 0.65) / (e.life * 0.35)));
      const px = e.x * w;
      const py = e.y * h;
      const flip = 0.35 + 0.65 * Math.abs(Math.cos(e.spinPhase + e.age * e.spinSpeed));
      const r = e.size * Math.min(w, h);

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(px, py);
      ctx.scale(flip, 1);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = '#eab308';
      ctx.fill();
      ctx.lineWidth = Math.max(1, r * 0.25);
      ctx.strokeStyle = '#fef08a';
      ctx.stroke();
      ctx.restore();
      entities[writeIdx++] = e;
    } else if (e.kind === 'bezier_coin') {
      const localAge = e.age - e.delay;
      if (localAge >= e.dur) continue;
      if (localAge < 0) {
        entities[writeIdx++] = e;
        continue;
      }
      const t = Math.min(1, localAge / e.dur);
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const u = 1 - ease;
      const nx = u * u * e.sx + 2 * u * ease * e.cx + ease * ease * e.ex;
      const ny = u * u * e.sy + 2 * u * ease * e.cy + ease * ease * e.ey;
      const px = nx * w;
      const py = ny * h;
      const r = e.size * Math.min(w, h) * (0.85 + 0.3 * Math.sin(t * Math.PI));

      // Subtle trailing glow
      const tPrev = Math.max(0, ease - 0.08);
      const up = 1 - tPrev;
      const tx = (up * up * e.sx + 2 * up * tPrev * e.cx + tPrev * tPrev * e.ex) * w;
      const ty = (up * up * e.sy + 2 * up * tPrev * e.cy + tPrev * tPrev * e.ey) * h;

      ctx.save();
      ctx.globalAlpha = Math.sin(t * Math.PI);
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(px, py);
      ctx.lineWidth = Math.max(1.5, r * 0.7);
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fillStyle = '#eab308';
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#fffbeb';
      ctx.stroke();
      ctx.restore();
      entities[writeIdx++] = e;
    } else if (e.kind === 'spark') {
      if (e.age >= e.life) continue;
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.vy += 0.3 * dt;
      const t = e.age / e.life;
      const px = e.x * w;
      const py = e.y * h;
      const r = e.size * Math.min(w, h) * (1 - t * 0.6);

      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t);
      ctx.translate(px, py);
      ctx.fillStyle = e.color;
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.4);
      ctx.lineTo(r * 0.45, -r * 0.45);
      ctx.lineTo(r * 1.4, 0);
      ctx.lineTo(r * 0.45, r * 0.45);
      ctx.lineTo(0, r * 1.4);
      ctx.lineTo(-r * 0.45, r * 0.45);
      ctx.lineTo(-r * 1.4, 0);
      ctx.lineTo(-r * 0.45, -r * 0.45);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      entities[writeIdx++] = e;
    } else if (e.kind === 'ripple') {
      if (e.age >= e.dur) continue;
      const t = e.age / e.dur;
      const ease = 1 - (1 - t) * (1 - t);
      const radius = Math.max(2, ease * e.maxR * Math.min(w, h));

      ctx.save();
      ctx.globalAlpha = (1 - t) * 0.9;
      ctx.beginPath();
      ctx.arc(e.x * w, e.y * h, radius, 0, Math.PI * 2);
      ctx.lineWidth = Math.max(1.2, e.lineWidth * (1 - t * 0.5));
      ctx.strokeStyle = e.color;
      ctx.stroke();
      ctx.restore();
      entities[writeIdx++] = e;
    } else if (e.kind === 'jail_bars') {
      if (e.age >= e.dur) continue;
      const t = e.age / e.dur;
      const slamT = Math.min(1, t / 0.24);
      const dropEase = slamT < 1 ? slamT * slamT : 1;
      const bounce =
        slamT >= 1 && t < 0.42 ? Math.sin(((t - 0.24) / 0.18) * Math.PI) * 0.012 : 0;
      const fade = t > 0.72 ? Math.max(0, 1 - (t - 0.72) / 0.28) : 1;
      const cellSize = Math.min(w, h) * 0.115;
      const cx = e.x * w;
      const cy = e.y * h - (1 - dropEase) * cellSize * 1.4 - bounce * h;

      ctx.save();
      ctx.globalAlpha = fade;
      // Dark cell backing
      ctx.fillStyle = 'rgba(15, 23, 42, 0.52)';
      ctx.fillRect(cx - cellSize * 0.5, cy - cellSize * 0.5, cellSize, cellSize);
      // 4 metallic vertical bars + 2 crossbars
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = Math.max(2, cellSize * 0.09);
      for (let b = 0; b < 4; b += 1) {
        const bx = cx - cellSize * 0.36 + (b * cellSize * 0.72) / 3;
        ctx.beginPath();
        ctx.moveTo(bx, cy - cellSize * 0.48);
        ctx.lineTo(bx, cy + cellSize * 0.48);
        ctx.stroke();
      }
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = Math.max(1.5, cellSize * 0.07);
      ctx.strokeRect(cx - cellSize * 0.48, cy - cellSize * 0.48, cellSize * 0.96, cellSize * 0.96);
      ctx.restore();
      entities[writeIdx++] = e;
    } else if (e.kind === 'confetti') {
      if (e.age >= e.life) continue;
      e.vy += 0.38 * dt;
      e.x += (e.vx + Math.sin(e.age * 7 + e.rot) * 0.05) * dt;
      e.y += e.vy * dt;
      e.rot += e.vrot * dt;
      const alpha = Math.max(0, 1 - Math.max(0, (e.age - e.life * 0.7) / (e.life * 0.3)));

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(e.x * w, e.y * h);
      ctx.rotate(e.rot);
      ctx.fillStyle = e.color;
      ctx.fillRect(-e.w * 0.5, -e.h * 0.5, e.w, e.h);
      ctx.restore();
      entities[writeIdx++] = e;
    } else if (e.kind === 'callout') {
      if (e.age >= e.dur) continue;
      const t = e.age / e.dur;
      const alpha = t < 0.14 ? t / 0.14 : t > 0.74 ? Math.max(0, (1 - t) / 0.26) : 1;
      const lift = t * 0.085;
      const px = e.x * w;
      const py = (e.y - lift) * h;
      const fontSize = Math.max(11, Math.min(16, Math.round(Math.min(w, h) * 0.04)));

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      const tw = ctx.measureText(e.text).width;
      const padX = 10;
      const boxH = fontSize + 10;
      const boxW = tw + padX * 2;
      const bx = Math.max(6, Math.min(w - boxW - 6, px - boxW * 0.5));
      const by = Math.max(6, Math.min(h - boxH - 6, py - boxH * 0.5));
      const rad = boxH * 0.5;

      ctx.beginPath();
      ctx.moveTo(bx + rad, by);
      ctx.lineTo(bx + boxW - rad, by);
      ctx.arcTo(bx + boxW, by, bx + boxW, by + rad, rad);
      ctx.arcTo(bx + boxW, by + boxH, bx + boxW - rad, by + boxH, rad);
      ctx.lineTo(bx + rad, by + boxH);
      ctx.arcTo(bx, by + boxH, bx, by + rad, rad);
      ctx.arcTo(bx, by, bx + rad, by, rad);
      ctx.closePath();
      ctx.fillStyle = e.bg;
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(e.text, bx + boxW * 0.5, by + boxH * 0.5 + 0.5);
      ctx.restore();
      entities[writeIdx++] = e;
    }
  }

  entities.length = writeIdx;
  return writeIdx;
}

export const MobileFxCanvas = memo(function MobileFxCanvas({
  state,
  locale,
  cardSpotlight = null,
  cardMoodBurst = null,
}: MobileFxCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const entitiesRef = useRef<FxEntity[]>([]);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number>(0);
  const lastSeqRef = useRef<number>(
    state.events.length > 0 ? state.events[state.events.length - 1].seq : 0,
  );
  const prevMonopoliesRef = useRef<Set<ColorGroup>>(computeCompletedMonopolies(state));
  const dimsRef = useRef<{ cssW: number; cssH: number; dpr: number }>({ cssW: 0, cssH: 0, dpr: 1 });
  const wakeLoopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const syncSize = (): { w: number; h: number } => {
      const rect = canvas.getBoundingClientRect();
      const cssW = Math.max(1, Math.round(rect.width || canvas.clientWidth || 320));
      const cssH = Math.max(1, Math.round(rect.height || canvas.clientHeight || 320));
      const dpr = getFxDpr();
      if (
        dimsRef.current.cssW !== cssW ||
        dimsRef.current.cssH !== cssH ||
        dimsRef.current.dpr !== dpr
      ) {
        dimsRef.current = { cssW, cssH, dpr };
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { w: cssW, h: cssH };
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

      const { w, h } = syncSize();
      const remaining = drawFxFrame(ctx, w, h, entitiesRef.current, dt);
      if (remaining > 0) {
        rafRef.current = window.requestAnimationFrame(tick);
      } else {
        // Sleep at 0% CPU when idle!
        lastTsRef.current = 0;
        ctx.clearRect(0, 0, w, h);
      }
    };

    const wakeLoop = () => {
      if (rafRef.current !== null || document.hidden || entitiesRef.current.length === 0) return;
      lastTsRef.current = 0;
      rafRef.current = window.requestAnimationFrame(tick);
    };

    wakeLoopRef.current = wakeLoop;

    const handleVis = () => {
      if (document.hidden) {
        stopLoop();
      } else if (entitiesRef.current.length > 0) {
        wakeLoop();
      }
    };

    document.addEventListener('visibilitychange', handleVis);
    return () => {
      wakeLoopRef.current = null;
      document.removeEventListener('visibilitychange', handleVis);
      stopLoop();
    };
  }, []);

  // Inspect ALL newly arrived events since lastSeqRef and spawn rich VFX
  useEffect(() => {
    const newEvents: GameEvent[] = [];
    for (let i = state.events.length - 1; i >= 0; i -= 1) {
      const ev = state.events[i];
      if (ev.seq <= lastSeqRef.current) break;
      newEvents.push(ev);
    }

    const currentMonopolies = computeCompletedMonopolies(state);
    const newlyCompleted: ColorGroup[] = [];
    for (const grp of currentMonopolies) {
      if (!prevMonopoliesRef.current.has(grp)) newlyCompleted.push(grp);
    }
    prevMonopoliesRef.current = currentMonopolies;

    if (newEvents.length === 0 && newlyCompleted.length === 0) return;
    if (newEvents.length > 0) {
      lastSeqRef.current = newEvents[0].seq;
    }

    if (getPreferredReducedMotion()) return;

    const str = getMonopolyStrings(locale);
    const list = entitiesRef.current;

    const spawnCoinFountain = (nx: number, ny: number, count: number) => {
      for (let i = 0; i < count; i += 1) {
        const angle = -Math.PI * 0.5 + (Math.random() - 0.5) * 1.15;
        const speed = 0.24 + Math.random() * 0.28;
        list.push({
          kind: 'coin',
          x: nx,
          y: ny,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.14,
          floorY: Math.min(0.95, ny + 0.05 + Math.random() * 0.05),
          age: 0,
          life: 0.95 + Math.random() * 0.35,
          size: 0.014 + Math.random() * 0.005,
          spinPhase: Math.random() * Math.PI * 2,
          spinSpeed: 8 + Math.random() * 8,
        });
      }
    };

    const spawnSparkles = (nx: number, ny: number, color: string, count: number) => {
      for (let i = 0; i < count; i += 1) {
        const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
        const spd = 0.07 + Math.random() * 0.14;
        list.push({
          kind: 'spark',
          x: nx,
          y: ny,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 0.09,
          age: 0,
          life: 0.65 + Math.random() * 0.3,
          size: 0.011 + Math.random() * 0.005,
          color,
        });
      }
    };

    const spawnRipple = (nx: number, ny: number, color: string, maxR: number, count = 2) => {
      for (let i = 0; i < count; i += 1) {
        list.push({
          kind: 'ripple',
          x: nx,
          y: ny,
          age: -i * 0.11,
          dur: 0.72,
          maxR,
          color,
          lineWidth: 3 - i * 0.8,
        });
      }
    };

    const spawnCallout = (nx: number, ny: number, text: string, bg: string) => {
      list.push({
        kind: 'callout',
        x: nx,
        y: ny,
        text,
        bg,
        age: 0,
        dur: 1.35,
      });
    };

    newEvents.reverse();
    for (const ev of newEvents) {
      if (ev.type === 'passed_go' && ev.amount) {
        const goC = getTileCenterNorm(0, false);
        spawnCoinFountain(goC.x, goC.y, 16);
        spawnRipple(goC.x, goC.y, '#eab308', 0.18, 2);
        spawnCallout(goC.x - 0.06, goC.y - 0.06, `+${formatVndK(ev.amount)}`, '#16a34a');
      } else if (ev.type === 'free_parking_won' && ev.amount) {
        const fpC = getTileCenterNorm(20, false);
        spawnCoinFountain(fpC.x, fpC.y, 20);
        spawnRipple(fpC.x, fpC.y, '#eab308', 0.22, 2);
        spawnCallout(fpC.x + 0.06, fpC.y + 0.06, `+${formatVndK(ev.amount)}`, '#ca8a04');
      } else if (ev.type === 'rent_paid' && ev.amount) {
        const payer = state.players.find((p) => p.id === ev.actorId);
        const owner = state.players.find((p) => p.id === ev.targetId);
        const startC =
          ev.tileIndex !== undefined
            ? getTileCenterNorm(ev.tileIndex, false)
            : payer
              ? getTileCenterNorm(payer.position, payer.inJail)
              : { x: 0.5, y: 0.5 };
        const endC = owner
          ? getTileCenterNorm(owner.position, owner.inJail)
          : { x: 0.5, y: 0.35 };
        const midX = (startC.x + endC.x) * 0.5 + (0.5 - (startC.x + endC.x) * 0.5) * 0.35;
        const midY = Math.min(startC.y, endC.y) - 0.16;
        const coins = Math.min(14, Math.max(6, Math.round(ev.amount / 250)));
        for (let i = 0; i < coins; i += 1) {
          list.push({
            kind: 'bezier_coin',
            sx: startC.x,
            sy: startC.y,
            cx: midX + (Math.random() - 0.5) * 0.06,
            cy: midY + (Math.random() - 0.5) * 0.04,
            ex: endC.x,
            ey: endC.y,
            delay: i * 0.045,
            age: 0,
            dur: 0.56,
            size: 0.013,
          });
        }
        spawnCallout(startC.x, startC.y, `-${formatVndK(ev.amount)}`, '#dc2626');
      } else if (ev.type === 'tax_paid' && ev.amount) {
        const tc =
          ev.tileIndex !== undefined ? getTileCenterNorm(ev.tileIndex, false) : { x: 0.5, y: 0.5 };
        spawnRipple(tc.x, tc.y, '#dc2626', 0.14, 1);
        spawnCallout(tc.x, tc.y, `-${formatVndK(ev.amount)}`, '#dc2626');
      } else if (ev.type === 'dice_rolled' && ev.dice && ev.dice[0] === ev.dice[1]) {
        spawnRipple(0.5, 0.56, '#eab308', 0.28, 2);
        spawnCallout(0.5, 0.44, str.fxDoubles, '#b88424');
      } else if (ev.type === 'property_bought' || ev.type === 'auction_won') {
        if (ev.tileIndex !== undefined) {
          const tc = getTileCenterNorm(ev.tileIndex, false);
          spawnRipple(tc.x, tc.y, '#dfa844', 0.16, 2);
          spawnSparkles(tc.x, tc.y, '#fef08a', 10);
        }
      } else if (ev.type === 'house_built' && ev.tileIndex !== undefined) {
        const tc = getTileCenterNorm(ev.tileIndex, false);
        const tile = getTileSpec(ev.tileIndex);
        const prop = state.properties[ev.tileIndex];
        const sparkleColor = prop?.hotel ? '#facc15' : '#4ade80';
        spawnSparkles(tc.x, tc.y, sparkleColor, 14);
        spawnRipple(tc.x, tc.y, prop?.hotel ? '#dc2626' : '#22c55e', 0.14, 1);
        if (tile.houseCost) {
          spawnCallout(tc.x, tc.y, `-${formatVndK(tile.houseCost)}`, '#15803d');
        }
      } else if (ev.type === 'sent_to_jail') {
        const jailC = getTileCenterNorm(10, true);
        list.push({
          kind: 'jail_bars',
          x: jailC.x,
          y: jailC.y,
          age: 0,
          dur: 1.25,
        });
        spawnRipple(jailC.x, jailC.y, '#ef4444', 0.18, 2);
        spawnCallout(jailC.x + 0.06, jailC.y - 0.04, str.fxJail, '#b91c1c');
      } else if (ev.type === 'rent_waived') {
        const tc =
          ev.tileIndex !== undefined ? getTileCenterNorm(ev.tileIndex, false) : { x: 0.5, y: 0.5 };
        spawnRipple(tc.x, tc.y, '#14b8a6', 0.16, 1);
        spawnCallout(tc.x, tc.y, str.fxRentWaived, '#0f766e');
      } else if (ev.type === 'vietnam_quick_win') {
        spawnCoinFountain(0.5, 0.5, 22);
        spawnRipple(0.5, 0.5, '#eab308', 0.42, 2);
        spawnCallout(0.5, 0.34, str.fxQuickWin, '#ca8a04');
      } else if (ev.type === 'player_bankrupt') {
        spawnRipple(0.5, 0.5, '#dc2626', 0.36, 2);
        spawnCallout(0.5, 0.42, str.fxBankrupt, '#991b1b');
      } else if (ev.type === 'game_over') {
        for (let i = 0; i < 42; i += 1) {
          list.push({
            kind: 'confetti',
            x: 0.12 + Math.random() * 0.76,
            y: -0.05 - Math.random() * 0.25,
            vx: (Math.random() - 0.5) * 0.2,
            vy: 0.18 + Math.random() * 0.26,
            rot: Math.random() * Math.PI * 2,
            vrot: (Math.random() - 0.5) * 10,
            w: 5 + Math.random() * 4,
            h: 3 + Math.random() * 3,
            age: 0,
            life: 2.2 + Math.random() * 0.8,
            color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
          });
        }
        spawnCallout(0.5, 0.4, str.fxWin, '#ca8a04');
      }
    }

    if (newlyCompleted.length > 0) {
      spawnRipple(0.5, 0.5, '#eab308', 0.38, 2);
      spawnSparkles(0.5, 0.5, '#fef08a', 16);
      spawnCallout(0.5, 0.36, str.fxMonopoly, '#b88424');
    }

    // Cap particle pool so bursts never bog down low-end mobile GPUs
    if (list.length > 140) {
      list.splice(0, list.length - 140);
    }
    wakeLoopRef.current?.();
  }, [state, locale]);

  // Stage 1: Tile & Center Deck Spotlight Sparkles + Rings when landing on Cơ Hội / Khí Vận
  const lastSpotNonceRef = useRef<number>(0);
  useEffect(() => {
    if (!cardSpotlight || cardSpotlight.nonce === lastSpotNonceRef.current) return;
    lastSpotNonceRef.current = cardSpotlight.nonce;
    if (getPreferredReducedMotion()) return;

    const list = entitiesRef.current;
    const isChance = cardSpotlight.deck === 'chance';
    const primary = isChance ? '#fbbf24' : '#38bdf8';
    const secondary = isChance ? '#ef4444' : '#14b8a6';
    const tc = getTileCenterNorm(cardSpotlight.tileIndex, false);
    const deckC = isChance ? { x: 0.28, y: 0.42 } : { x: 0.72, y: 0.42 };

    for (const pt of [tc, deckC]) {
      for (let i = 0; i < 2; i += 1) {
        list.push({
          kind: 'ripple',
          x: pt.x,
          y: pt.y,
          age: -i * 0.12,
          dur: 0.68,
          maxR: 0.18,
          color: i === 0 ? primary : secondary,
          lineWidth: 3 - i * 0.8,
        });
      }
      for (let s = 0; s < 10; s += 1) {
        const ang = (Math.PI * 2 * s) / 10 + Math.random() * 0.3;
        const spd = 0.05 + Math.random() * 0.12;
        list.push({
          kind: 'spark',
          x: pt.x,
          y: pt.y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 0.12,
          age: 0,
          life: 0.68 + Math.random() * 0.25,
          size: 0.012 + Math.random() * 0.005,
          color: s % 2 === 0 ? primary : secondary,
        });
      }
    }
    if (list.length > 150) list.splice(0, list.length - 150);
    wakeLoopRef.current?.();
  }, [cardSpotlight]);

  // Stage 3: Positive vs Negative Card Mood FX Explosion on the Board
  const lastMoodNonceRef = useRef<number>(0);
  useEffect(() => {
    if (!cardMoodBurst || cardMoodBurst.nonce === lastMoodNonceRef.current) return;
    lastMoodNonceRef.current = cardMoodBurst.nonce;
    if (getPreferredReducedMotion()) return;

    const str = getMonopolyStrings(locale);
    const list = entitiesRef.current;
    const tc = getTileCenterNorm(cardMoodBurst.tileIndex, false);

    if (cardMoodBurst.sentiment === 'positive') {
      for (let i = 0; i < 14; i += 1) {
        const angle = -Math.PI * 0.5 + (Math.random() - 0.5) * 1.25;
        const speed = 0.2 + Math.random() * 0.26;
        list.push({
          kind: 'coin',
          x: tc.x,
          y: tc.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.14,
          floorY: Math.min(0.95, tc.y + 0.06 + Math.random() * 0.05),
          age: 0,
          life: 0.95 + Math.random() * 0.3,
          size: 0.014,
          spinPhase: Math.random() * Math.PI * 2,
          spinSpeed: 10,
        });
      }
      for (let s = 0; s < 14; s += 1) {
        const ang = (Math.PI * 2 * s) / 14;
        list.push({
          kind: 'spark',
          x: tc.x,
          y: tc.y,
          vx: Math.cos(ang) * 0.16,
          vy: Math.sin(ang) * 0.16 - 0.1,
          age: 0,
          life: 0.78,
          size: 0.013,
          color: s % 2 === 0 ? '#fde047' : '#34d399',
        });
      }
      list.push({ kind: 'ripple', x: tc.x, y: tc.y, age: 0, dur: 0.75, maxR: 0.26, color: '#facc15', lineWidth: 3.2 });
      list.push({ kind: 'callout', x: tc.x, y: tc.y - 0.04, text: str.fxPositiveCard, bg: '#15803d', age: 0, dur: 1.4 });
    } else if (cardMoodBurst.sentiment === 'negative') {
      for (let r = 0; r < 2; r += 1) {
        list.push({
          kind: 'ripple',
          x: tc.x,
          y: tc.y,
          age: -r * 0.12,
          dur: 0.78,
          maxR: 0.28,
          color: r === 0 ? '#ef4444' : '#a855f7',
          lineWidth: 3.4 - r * 0.8,
        });
      }
      for (let s = 0; s < 14; s += 1) {
        const ang = (Math.PI * 2 * s) / 14;
        list.push({
          kind: 'spark',
          x: tc.x,
          y: tc.y,
          vx: Math.cos(ang) * 0.18,
          vy: Math.sin(ang) * 0.18 - 0.06,
          age: 0,
          life: 0.72,
          size: 0.013,
          color: s % 2 === 0 ? '#f87171' : '#c084fc',
        });
      }
      list.push({ kind: 'callout', x: tc.x, y: tc.y - 0.04, text: str.fxNegativeCard, bg: '#991b1b', age: 0, dur: 1.4 });
    }

    if (list.length > 155) list.splice(0, list.length - 155);
    wakeLoopRef.current?.();
  }, [cardMoodBurst, locale]);

  return <canvas ref={canvasRef} className="mp-fx-canvas" aria-hidden="true" />;
});
