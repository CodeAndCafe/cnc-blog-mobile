import { useEffect, useRef, useState } from 'react';
import { detectDocumentSnowfallSuppressedSurface } from './snowfallSurface';
import { isWinterSnowSeason, msUntilNextLocalMidnight } from './winterSeason';
import './WinterSnowfallOverlay.css';

export type SnowfallThemeMode = 'dark' | 'light';

export interface WinterSnowfallOverlayProps {
  enabled: boolean;
  theme: SnowfallThemeMode;
  containerMode?: 'viewport' | 'contained';
  suppressed?: boolean;
}

type FlakeLayer = 'far' | 'mid' | 'near';

interface Snowflake {
  x: number;
  y: number;
  radius: number;
  speedY: number;
  windDrift: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  alpha: number;
  layer: FlakeLayer;
  spriteIndex: number;
  rotation: number;
  spinSpeed: number;
}

const MAX_DPR = 1.5;
const MIN_FLAKES = 26;
const MAX_FLAKES = 34;
const MAX_DT_SECONDS = 0.05;
const TARGET_FPS = 30;
const MIN_FRAME_INTERVAL_MS = 28;
const TOUCH_MOMENTUM_RESUME_MS = 240;
const SCROLL_MOMENTUM_RESUME_MS = 160;
const KEYBOARD_TRANSITION_RESUME_MS = 320;
const SPRITE_SIZE = 64;
const DRAW_SCALE = 2.25;
const CONTENT_ZONE_ALPHA_FACTOR = 0.78;

function detectReducedMotion(): boolean {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
  } catch {
    // Ignore when matchMedia is unavailable.
  }
  return false;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) {
    return x >= edge1 ? 1 : 0;
  }
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function computeFlakeCount(width: number, height: number): number {
  const area = Math.max(1, width * height);
  const scaled = Math.round(area / 11000);
  return Math.max(MIN_FLAKES, Math.min(MAX_FLAKES, scaled));
}

function computeContentProtectionFactor(
  x: number,
  y: number,
  width: number,
  height: number,
): number {
  if (width <= 0 || height <= 0) {
    return 1;
  }

  const hMargin = width * 0.14;
  const hFeather = width * 0.12;
  const leftMask = smoothstep(hMargin, hMargin + hFeather, x);
  const rightMask = smoothstep(hMargin, hMargin + hFeather, width - x);
  const hInside = leftMask * rightMask;

  const topSafe = Math.max(66, height * 0.085);
  const bottomSafe = Math.max(78, height * 0.1);
  const vFeather = Math.max(36, height * 0.05);
  const topMask = smoothstep(topSafe, topSafe + vFeather, y);
  const bottomMask = smoothstep(bottomSafe, bottomSafe + vFeather, height - y);
  const vInside = topMask * bottomMask;

  const inContentBand = hInside * vInside;
  return 1 - inContentBand * (1 - CONTENT_ZONE_ALPHA_FACTOR);
}

function pickEdgeFavoredX(width: number): number {
  const edgeRoll = Math.random();
  if (edgeRoll < 0.18) {
    return Math.random() * width * 0.24;
  }
  if (edgeRoll < 0.36) {
    return width * (0.76 + Math.random() * 0.24);
  }
  return Math.random() * width;
}

function drawSixPointCrystalPaths(ctx: CanvasRenderingContext2D, center: number): void {
  const armLen = 25;
  const branchInner = 11.5;
  const branchOuter = 18.5;
  const innerTwig = 6.2;
  const outerTwig = 4.5;
  const twigAngle = Math.PI / 3.4;

  ctx.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const angle = (i * Math.PI) / 3;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);

    ctx.moveTo(center, center);
    ctx.lineTo(center + cos * armLen, center + sin * armLen);

    const bx1 = center + cos * branchInner;
    const by1 = center + sin * branchInner;
    ctx.moveTo(bx1, by1);
    ctx.lineTo(
      bx1 + Math.cos(angle + twigAngle) * innerTwig,
      by1 + Math.sin(angle + twigAngle) * innerTwig,
    );
    ctx.moveTo(bx1, by1);
    ctx.lineTo(
      bx1 + Math.cos(angle - twigAngle) * innerTwig,
      by1 + Math.sin(angle - twigAngle) * innerTwig,
    );

    const bx2 = center + cos * branchOuter;
    const by2 = center + sin * branchOuter;
    ctx.moveTo(bx2, by2);
    ctx.lineTo(
      bx2 + Math.cos(angle + twigAngle) * outerTwig,
      by2 + Math.sin(angle + twigAngle) * outerTwig,
    );
    ctx.moveTo(bx2, by2);
    ctx.lineTo(
      bx2 + Math.cos(angle - twigAngle) * outerTwig,
      by2 + Math.sin(angle - twigAngle) * outerTwig,
    );
  }
}

function createFlakeSprite(theme: SnowfallThemeMode, variant: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = SPRITE_SIZE;
  canvas.height = SPRITE_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  const center = SPRITE_SIZE / 2;

  if (variant === 0) {
    // Far powder dust: tight micro pearl speck
    if (theme === 'dark') {
      const grad = ctx.createRadialGradient(center, center, 0, center, center, 28);
      grad.addColorStop(0, '#FFFFFF');
      grad.addColorStop(0.42, 'rgba(255, 255, 255, 0.94)');
      grad.addColorStop(0.74, 'rgba(224, 240, 255, 0.42)');
      grad.addColorStop(1, 'rgba(224, 240, 255, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(center, center, 28, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Light mode: crisp frosted sky-ice core + clean icy outline so flakes stay legible on bright themes
      const shadowGrad = ctx.createRadialGradient(center, center + 1.5, 14, center, center + 1.5, 30);
      shadowGrad.addColorStop(0, 'rgba(42, 82, 136, 0.24)');
      shadowGrad.addColorStop(1, 'rgba(42, 82, 136, 0)');
      ctx.fillStyle = shadowGrad;
      ctx.beginPath();
      ctx.arc(center, center + 1.5, 30, 0, Math.PI * 2);
      ctx.fill();

      const coreGrad = ctx.createRadialGradient(center - 2, center - 2, 1, center, center, 21);
      coreGrad.addColorStop(0, '#FFFFFF');
      coreGrad.addColorStop(0.38, 'rgba(228, 242, 255, 0.98)');
      coreGrad.addColorStop(0.75, 'rgba(150, 196, 240, 0.96)');
      coreGrad.addColorStop(1, 'rgba(102, 158, 218, 0.94)');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(center, center, 21, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(66, 120, 188, 0.9)';
      ctx.lineWidth = 6.2;
      ctx.beginPath();
      ctx.arc(center, center, 21, 0, Math.PI * 2);
      ctx.stroke();
    }
    return canvas;
  }

  if (variant === 1) {
    // Mid soft flake: airy luminous snow puff with crisp center glint
    if (theme === 'dark') {
      const grad = ctx.createRadialGradient(center, center, 0, center, center, 29);
      grad.addColorStop(0, '#FFFFFF');
      grad.addColorStop(0.36, 'rgba(255, 255, 255, 0.92)');
      grad.addColorStop(0.68, 'rgba(224, 240, 255, 0.52)');
      grad.addColorStop(0.92, 'rgba(224, 240, 255, 0.12)');
      grad.addColorStop(1, 'rgba(224, 240, 255, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(center, center, 29, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.beginPath();
      ctx.arc(center, center, 9.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const haloGrad = ctx.createRadialGradient(center, center + 1.5, 16, center, center + 1.5, 30);
      haloGrad.addColorStop(0, 'rgba(42, 82, 136, 0.24)');
      haloGrad.addColorStop(1, 'rgba(42, 82, 136, 0)');
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(center, center + 1.5, 30, 0, Math.PI * 2);
      ctx.fill();

      const bodyGrad = ctx.createRadialGradient(center - 2.5, center - 2.5, 2, center, center, 22);
      bodyGrad.addColorStop(0, '#FFFFFF');
      bodyGrad.addColorStop(0.36, 'rgba(232, 244, 255, 0.98)');
      bodyGrad.addColorStop(0.74, 'rgba(152, 198, 240, 0.96)');
      bodyGrad.addColorStop(1, 'rgba(104, 160, 220, 0.94)');
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.arc(center, center, 22, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(68, 122, 190, 0.9)';
      ctx.lineWidth = 5.6;
      ctx.beginPath();
      ctx.arc(center, center, 22, 0, Math.PI * 2);
      ctx.stroke();
    }
    return canvas;
  }

  // Variant 2: Near fine 6-point crystal with delicate dendrite arms
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (theme === 'dark') {
    // Faint silver-ice glint underlay
    drawSixPointCrystalPaths(ctx, center);
    ctx.strokeStyle = 'rgba(224, 240, 255, 0.38)';
    ctx.lineWidth = 4.8;
    ctx.stroke();

    // Crisp pure snow white crystal arms
    drawSixPointCrystalPaths(ctx, center);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.7;
    ctx.stroke();

    // Fine crystalline center hub
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(center, center, 3.4, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Crisp soft icy shadow underneath so lacy crystal stands out cleanly on bright surfaces
    ctx.save();
    ctx.translate(0, 1.5);
    drawSixPointCrystalPaths(ctx, center);
    ctx.strokeStyle = 'rgba(42, 82, 136, 0.24)';
    ctx.lineWidth = 7.4;
    ctx.stroke();
    ctx.restore();

    // Crisp winter-blue frost outline + icy sky body + bright snow inner core
    drawSixPointCrystalPaths(ctx, center);
    ctx.strokeStyle = 'rgba(62, 116, 184, 0.92)';
    ctx.lineWidth = 6.8;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(98, 156, 220, 0.96)';
    ctx.lineWidth = 4.6;
    ctx.stroke();

    drawSixPointCrystalPaths(ctx, center);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.9;
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(center, center, 2.9, 0, Math.PI * 2);
    ctx.fill();
  }

  return canvas;
}

function buildSprites(theme: SnowfallThemeMode): HTMLCanvasElement[] {
  const sprites: HTMLCanvasElement[] = [];
  for (let i = 0; i < 3; i += 1) {
    const sprite = createFlakeSprite(theme, i);
    if (sprite) {
      sprites.push(sprite);
    }
  }
  return sprites;
}

function rollLayer(stratifiedIndex?: number, totalCount?: number): FlakeLayer {
  if (
    typeof stratifiedIndex === 'number' &&
    typeof totalCount === 'number' &&
    totalCount > 0
  ) {
    const ratio = (stratifiedIndex + 0.5) / totalCount;
    if (ratio < 0.36) {
      return 'far';
    }
    if (ratio < 0.68) {
      return 'mid';
    }
    return 'near';
  }
  const roll = Math.random();
  if (roll < 0.36) {
    return 'far';
  }
  if (roll < 0.68) {
    return 'mid';
  }
  return 'near';
}

function sampleLayerAlpha(layer: FlakeLayer, theme: SnowfallThemeMode): number {
  if (layer === 'far') {
    return theme === 'dark' ? 0.38 + Math.random() * 0.14 : 0.56 + Math.random() * 0.14;
  }
  if (layer === 'mid') {
    return theme === 'dark' ? 0.52 + Math.random() * 0.16 : 0.68 + Math.random() * 0.14;
  }
  return theme === 'dark' ? 0.66 + Math.random() * 0.16 : 0.8 + Math.random() * 0.12;
}

function createSnowflake(
  width: number,
  height: number,
  randomY: boolean,
  theme: SnowfallThemeMode,
  stratifiedIndex?: number,
  totalCount?: number,
): Snowflake {
  const layer = rollLayer(stratifiedIndex, totalCount);
  let radius: number;
  let speedY: number;
  let swayAmp: number;
  let swayFreq: number;
  let windDrift: number;
  let spriteIndex: number;
  let spinSpeed: number;

  if (layer === 'far') {
    // Far powder dust (~36%): crisp delicate specks
    radius = 1.4 + Math.random() * 0.6;
    speedY = 14 + Math.random() * 8;
    swayAmp = 5 + Math.random() * 6;
    swayFreq = 0.3 + Math.random() * 0.36;
    windDrift = 2.0 + Math.random() * 4.0;
    spriteIndex = 0;
    spinSpeed = 0;
  } else if (layer === 'mid') {
    // Mid soft flakes (~32%): serene drifting flakes
    radius = 2.1 + Math.random() * 0.8;
    speedY = 20 + Math.random() * 10;
    swayAmp = 7 + Math.random() * 7;
    swayFreq = 0.34 + Math.random() * 0.4;
    windDrift = 2.6 + Math.random() * 4.8;
    spriteIndex = 1;
    spinSpeed = 0;
  } else {
    // Near fine 6-point crystal (~32%): slow-spinning delicate ice star
    radius = 3.4 + Math.random() * 1.4;
    speedY = 26 + Math.random() * 12;
    swayAmp = 9 + Math.random() * 8;
    swayFreq = 0.36 + Math.random() * 0.42;
    windDrift = 3.2 + Math.random() * 5.2;
    spriteIndex = 2;
    spinSpeed = (Math.random() < 0.5 ? -1 : 1) * (0.22 + Math.random() * 0.36);
  }

  return {
    x: pickEdgeFavoredX(width),
    y: randomY ? Math.random() * height : -radius * DRAW_SCALE - Math.random() * 20,
    radius,
    speedY,
    windDrift,
    swayAmp,
    swayFreq,
    phase: Math.random() * Math.PI * 2,
    alpha: sampleLayerAlpha(layer, theme),
    layer,
    spriteIndex,
    rotation: Math.random() * Math.PI * 2,
    spinSpeed,
  };
}

export function WinterSnowfallOverlay({
  enabled,
  theme,
  containerMode = 'viewport',
  suppressed = false,
}: WinterSnowfallOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const themeRef = useRef<SnowfallThemeMode>(theme);
  const spritesRef = useRef<HTMLCanvasElement[]>([]);
  const flakesRef = useRef<Snowflake[]>([]);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => detectReducedMotion());
  const [inWinterSeason, setInWinterSeason] = useState<boolean>(() => isWinterSnowSeason());
  // Single-shot initial DOM guard (zero permanent Shadow DOM / document.body MutationObservers).
  // Ongoing suppression is driven cleanly by the `suppressed` prop from `useLynxHostBridge`.
  const [domSurfaceSuppressed, setDomSurfaceSuppressed] = useState<boolean>(() =>
    suppressed ? true : detectDocumentSnowfallSuppressedSurface(),
  );

  useEffect(() => {
    if (suppressed) {
      setDomSurfaceSuppressed(false);
    } else {
      const next = detectDocumentSnowfallSuppressedSurface();
      setDomSurfaceSuppressed((prev) => (prev === next ? prev : next));
    }
  }, [suppressed]);

  useEffect(() => {
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const syncSeason = () => {
      const next = isWinterSnowSeason();
      setInWinterSeason((prev) => (prev === next ? prev : next));
    };

    const scheduleMidnightSync = () => {
      if (timerId !== null) {
        clearTimeout(timerId);
      }
      timerId = setTimeout(() => {
        syncSeason();
        scheduleMidnightSync();
      }, msUntilNextLocalMidnight());
    };

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        syncSeason();
        scheduleMidnightSync();
      }
    };

    syncSeason();
    scheduleMidnightSync();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      if (timerId !== null) {
        clearTimeout(timerId);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, []);

  const effectiveSuppressed = suppressed || domSurfaceSuppressed;

  useEffect(() => {
    try {
      if (typeof document !== 'undefined' && document.documentElement) {
        document.documentElement.dataset.snowfall = enabled && inWinterSeason ? 'on' : 'off';
        document.documentElement.dataset.snowfallLayer = effectiveSuppressed ? 'behind' : 'ambient';
      }
    } catch {
      // Ignore DOM dataset errors.
    }
  }, [enabled, inWinterSeason, effectiveSuppressed]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = (evt?: MediaQueryListEvent) => {
      setReducedMotion(Boolean(evt ? evt.matches : mq.matches));
    };
    sync();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }
    if (typeof mq.addListener === 'function') {
      mq.addListener(sync);
      return () => mq.removeListener(sync);
    }
    return undefined;
  }, []);

  useEffect(() => {
    themeRef.current = theme;
    spritesRef.current = buildSprites(theme);
    for (const flake of flakesRef.current) {
      if (flake.layer === 'near') {
        flake.alpha = sampleLayerAlpha('near', theme);
      }
    }
  }, [theme]);

  const shouldRender = enabled && inWinterSeason && !reducedMotion && !effectiveSuppressed;

  useEffect(() => {
    if (!shouldRender) {
      flakesRef.current = [];
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    if (spritesRef.current.length === 0) {
      spritesRef.current = buildSprites(themeRef.current);
    }

    let width = 0;
    let height = 0;
    let dpr = 1;
    let flakes: Snowflake[] = [];
    let rafId: number | null = null;
    let lastDrawTimestamp = 0;
    let elapsedSeconds = 0;
    let disposed = false;
    let touchActive = false;
    let interactionPaused = false;
    let keyboardOpen = Boolean(
      typeof window !== 'undefined' &&
        typeof (window as unknown as { __CNC_IME_LIVE_HEIGHT_DP__?: unknown })
          .__CNC_IME_LIVE_HEIGHT_DP__ === 'number' &&
        ((window as unknown as { __CNC_IME_LIVE_HEIGHT_DP__?: number }).__CNC_IME_LIVE_HEIGHT_DP__ ??
          0) > 0,
    );
    let resumeTimerId: ReturnType<typeof setTimeout> | null = null;

    const measureTargetSize = (): { nextW: number; nextH: number } => {
      if (containerMode === 'contained' && canvas.parentElement) {
        const rect = canvas.parentElement.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          return { nextW: Math.round(rect.width), nextH: Math.round(rect.height) };
        }
      }
      const winW = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 390;
      const winH = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 844;
      return { nextW: Math.round(winW), nextH: Math.round(winH) };
    };

    const resizeCanvas = () => {
      const { nextW, nextH } = measureTargetSize();
      if (nextW <= 0 || nextH <= 0) {
        return;
      }
      const prevW = width;
      const prevH = height;
      const nextDpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);

      if (nextW === prevW && nextH === prevH && nextDpr === dpr && flakes.length > 0) {
        return;
      }

      // Skip GPU canvas backing-store reallocation when height shrinks solely because the
      // Android soft keyboard opened (same width); parent overflow:hidden clips cleanly.
      if (
        flakes.length > 0 &&
        prevW > 0 &&
        nextW === prevW &&
        nextDpr === dpr &&
        (keyboardOpen || nextH < prevH)
      ) {
        return;
      }

      width = nextW;
      height = nextH;
      dpr = nextDpr;

      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const targetCount = computeFlakeCount(width, height);
      if (flakes.length === 0) {
        flakes = Array.from({ length: targetCount }, (_, idx) =>
          createSnowflake(width, height, true, themeRef.current, idx, targetCount),
        );
      } else {
        if (prevW > 0 && prevH > 0) {
          const scaleX = width / prevW;
          const scaleY = height / prevH;
          for (const flake of flakes) {
            flake.x *= scaleX;
            flake.y *= scaleY;
          }
        }
        while (flakes.length < targetCount) {
          flakes.push(createSnowflake(width, height, true, themeRef.current));
        }
        if (flakes.length > targetCount) {
          flakes.length = targetCount;
        }
      }
      flakesRef.current = flakes;
    };

    const stopLoop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      lastDrawTimestamp = 0;
    };

    const clearResumeTimer = () => {
      if (resumeTimerId !== null) {
        clearTimeout(resumeTimerId);
        resumeTimerId = null;
      }
    };

    const renderFrame = (timestamp: number) => {
      if (disposed || document.hidden || interactionPaused || touchActive || keyboardOpen) {
        stopLoop();
        return;
      }
      // Throttle mobile canvas draws to TARGET_FPS (30fps) by skipping alternate 60Hz rAF ticks.
      if (lastDrawTimestamp !== 0 && timestamp - lastDrawTimestamp < MIN_FRAME_INTERVAL_MS) {
        rafId = requestAnimationFrame(renderFrame);
        return;
      }
      const rawDt = lastDrawTimestamp === 0 ? 1 / TARGET_FPS : (timestamp - lastDrawTimestamp) / 1000;
      const dt = Math.max(0, Math.min(MAX_DT_SECONDS, rawDt));
      lastDrawTimestamp = timestamp;
      elapsedSeconds += dt;

      ctx.clearRect(0, 0, width, height);

      const sprites = spritesRef.current;
      const globalBreeze = Math.sin(elapsedSeconds * 0.24) * 3.5;
      const isDark = themeRef.current === 'dark';

      for (let i = 0; i < flakes.length; i += 1) {
        const flake = flakes[i];
        flake.y += flake.speedY * dt;
        const swayOffset =
          Math.sin(elapsedSeconds * flake.swayFreq + flake.phase) * flake.swayAmp;
        flake.x += (flake.windDrift + globalBreeze) * dt;
        if (flake.spinSpeed !== 0) {
          flake.rotation += flake.spinSpeed * dt;
        }

        const drawX = flake.x + swayOffset;
        const drawSize = flake.radius * DRAW_SCALE;
        if (flake.y - drawSize > height) {
          flakes[i] = createSnowflake(width, height, false, themeRef.current);
          continue;
        }
        if (flake.x > width + flake.swayAmp + 16) {
          flake.x = -flake.swayAmp - 8;
        } else if (flake.x < -flake.swayAmp - 16) {
          flake.x = width + flake.swayAmp + 8;
        }

        const protectionFactor = computeContentProtectionFactor(drawX, flake.y, width, height);
        const effectiveAlpha = flake.alpha * protectionFactor;

        const sprite = sprites[flake.spriteIndex % sprites.length];
        ctx.globalAlpha = effectiveAlpha;
        if (sprite) {
          if (flake.spinSpeed !== 0) {
            ctx.save();
            ctx.translate(drawX, flake.y);
            ctx.rotate(flake.rotation);
            ctx.drawImage(sprite, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
            ctx.restore();
          } else {
            ctx.drawImage(sprite, drawX - drawSize / 2, flake.y - drawSize / 2, drawSize, drawSize);
          }
        } else {
          ctx.fillStyle = isDark ? '#FFFFFF' : 'rgba(255, 255, 255, 0.96)';
          ctx.beginPath();
          ctx.arc(drawX, flake.y, flake.radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      rafId = requestAnimationFrame(renderFrame);
    };

    const startLoop = () => {
      if (
        disposed ||
        document.hidden ||
        interactionPaused ||
        touchActive ||
        keyboardOpen ||
        rafId !== null
      ) {
        return;
      }
      lastDrawTimestamp = 0;
      rafId = requestAnimationFrame(renderFrame);
    };

    const scheduleInteractionResume = (delayMs: number) => {
      clearResumeTimer();
      resumeTimerId = setTimeout(() => {
        resumeTimerId = null;
        if (disposed || touchActive || keyboardOpen) return;
        interactionPaused = false;
        startLoop();
      }, delayMs);
    };

    const handleKeyboardMetrics = (evt: Event) => {
      const detail = (evt as CustomEvent<{ visible?: unknown; animating?: unknown }>).detail;
      const nextOpen = Boolean(detail?.visible) || Boolean(detail?.animating);
      keyboardOpen = nextOpen;
      if (nextOpen) {
        interactionPaused = true;
        clearResumeTimer();
        stopLoop();
      } else {
        scheduleInteractionResume(KEYBOARD_TRANSITION_RESUME_MS);
      }
    };

    const handleTouchStart = () => {
      touchActive = true;
      interactionPaused = true;
      clearResumeTimer();
      stopLoop();
    };

    const handleTouchEnd = () => {
      touchActive = false;
      scheduleInteractionResume(TOUCH_MOMENTUM_RESUME_MS);
    };

    const handleScrollOrWheel = () => {
      interactionPaused = true;
      stopLoop();
      if (!touchActive) {
        scheduleInteractionResume(SCROLL_MOMENTUM_RESUME_MS);
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        clearResumeTimer();
        stopLoop();
      } else {
        touchActive = false;
        interactionPaused = false;
        resizeCanvas();
        startLoop();
      }
    };

    resizeCanvas();
    startLoop();

    window.addEventListener('resize', resizeCanvas);
    window.addEventListener('cnc-keyboard-metrics', handleKeyboardMetrics);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('touchstart', handleTouchStart, { capture: true, passive: true });
    window.addEventListener('touchend', handleTouchEnd, { capture: true, passive: true });
    window.addEventListener('touchcancel', handleTouchEnd, { capture: true, passive: true });
    window.addEventListener('scroll', handleScrollOrWheel, { capture: true, passive: true });
    window.addEventListener('wheel', handleScrollOrWheel, { capture: true, passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function' && canvas.parentElement) {
      try {
        resizeObserver = new ResizeObserver(() => {
          resizeCanvas();
        });
        resizeObserver.observe(canvas.parentElement);
      } catch {
        resizeObserver = null;
      }
    }

    return () => {
      disposed = true;
      clearResumeTimer();
      stopLoop();
      flakesRef.current = [];
      window.removeEventListener('resize', resizeCanvas);
      window.removeEventListener('cnc-keyboard-metrics', handleKeyboardMetrics);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('touchstart', handleTouchStart, true);
      window.removeEventListener('touchend', handleTouchEnd, true);
      window.removeEventListener('touchcancel', handleTouchEnd, true);
      window.removeEventListener('scroll', handleScrollOrWheel, true);
      window.removeEventListener('wheel', handleScrollOrWheel, true);
      resizeObserver?.disconnect();
      ctx.clearRect(0, 0, width, height);
    };
  }, [shouldRender, containerMode]);

  if (!shouldRender) {
    return null;
  }

  const canvasClassName = [
    'winter-snowfall-canvas',
    containerMode === 'contained' ? 'winter-snowfall-canvas--contained' : '',
    effectiveSuppressed ? 'winter-snowfall-canvas--behind' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-snowfall-theme={theme}
      data-snowfall-layer={effectiveSuppressed ? 'behind' : 'ambient'}
      className={canvasClassName}
    />
  );
}

export default WinterSnowfallOverlay;
