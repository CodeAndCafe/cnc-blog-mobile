import { useEffect, useRef, useState } from 'react';
import './WinterSnowfallOverlay.css';

export type SnowfallThemeMode = 'dark' | 'light';

export interface WinterSnowfallOverlayProps {
  enabled: boolean;
  theme: SnowfallThemeMode;
  containerMode?: 'viewport' | 'contained';
}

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
  spriteIndex: number;
}

const MAX_DPR = 1.5;
const MIN_FLAKES = 40;
const MAX_FLAKES = 55;
const MAX_DT_SECONDS = 0.05;
const SPRITE_SIZE = 32;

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

function computeFlakeCount(width: number, height: number): number {
  const area = Math.max(1, width * height);
  const scaled = Math.round(area / 7200);
  return Math.max(MIN_FLAKES, Math.min(MAX_FLAKES, scaled));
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
  const outerRadius = center - 1;
  const gradient = ctx.createRadialGradient(center, center, 0, center, center, outerRadius);

  if (theme === 'dark') {
    if (variant === 0) {
      gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
      gradient.addColorStop(0.45, 'rgba(235, 246, 255, 0.82)');
      gradient.addColorStop(0.8, 'rgba(186, 224, 255, 0.24)');
      gradient.addColorStop(1, 'rgba(186, 224, 255, 0)');
    } else if (variant === 1) {
      gradient.addColorStop(0, 'rgba(244, 250, 255, 1)');
      gradient.addColorStop(0.5, 'rgba(196, 230, 255, 0.78)');
      gradient.addColorStop(0.85, 'rgba(148, 206, 255, 0.2)');
      gradient.addColorStop(1, 'rgba(148, 206, 255, 0)');
    } else {
      gradient.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
      gradient.addColorStop(0.55, 'rgba(220, 240, 255, 0.65)');
      gradient.addColorStop(1, 'rgba(200, 232, 255, 0)');
    }
  } else {
    // Light mode: cool frosted icy blue-slate with crisp frosty center for clear contrast on bright canvases
    if (variant === 0) {
      gradient.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
      gradient.addColorStop(0.35, 'rgba(104, 162, 218, 0.82)');
      gradient.addColorStop(0.75, 'rgba(64, 122, 184, 0.44)');
      gradient.addColorStop(1, 'rgba(64, 122, 184, 0)');
    } else if (variant === 1) {
      gradient.addColorStop(0, 'rgba(232, 244, 255, 0.92)');
      gradient.addColorStop(0.42, 'rgba(84, 142, 204, 0.78)');
      gradient.addColorStop(0.8, 'rgba(56, 110, 172, 0.36)');
      gradient.addColorStop(1, 'rgba(56, 110, 172, 0)');
    } else {
      gradient.addColorStop(0, 'rgba(240, 248, 255, 0.9)');
      gradient.addColorStop(0.45, 'rgba(116, 168, 220, 0.74)');
      gradient.addColorStop(0.85, 'rgba(72, 126, 186, 0.3)');
      gradient.addColorStop(1, 'rgba(72, 126, 186, 0)');
    }
  }

  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(center, center, outerRadius, 0, Math.PI * 2);
  ctx.fill();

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

function createSnowflake(
  width: number,
  height: number,
  randomY: boolean,
  theme: SnowfallThemeMode,
): Snowflake {
  const depthRoll = Math.random();
  let radius: number;
  let speedY: number;
  let swayAmp: number;
  let alpha: number;

  if (depthRoll < 0.42) {
    // Far depth layer
    radius = 1.6 + Math.random() * 1.1;
    speedY = 16 + Math.random() * 12;
    swayAmp = 8 + Math.random() * 8;
    alpha = theme === 'dark' ? 0.38 + Math.random() * 0.2 : 0.36 + Math.random() * 0.16;
  } else if (depthRoll < 0.8) {
    // Mid depth layer
    radius = 2.6 + Math.random() * 1.4;
    speedY = 28 + Math.random() * 16;
    swayAmp = 14 + Math.random() * 10;
    alpha = theme === 'dark' ? 0.58 + Math.random() * 0.2 : 0.52 + Math.random() * 0.18;
  } else {
    // Foreground depth layer
    radius = 3.8 + Math.random() * 1.6;
    speedY = 42 + Math.random() * 18;
    swayAmp = 18 + Math.random() * 14;
    alpha = theme === 'dark' ? 0.78 + Math.random() * 0.18 : 0.66 + Math.random() * 0.2;
  }

  return {
    x: Math.random() * width,
    y: randomY ? Math.random() * height : -radius * 2 - Math.random() * 24,
    radius,
    speedY,
    windDrift: 4 + Math.random() * 10,
    swayAmp,
    swayFreq: 0.45 + Math.random() * 0.65,
    phase: Math.random() * Math.PI * 2,
    alpha,
    spriteIndex: Math.floor(Math.random() * 3),
  };
}

export function WinterSnowfallOverlay({
  enabled,
  theme,
  containerMode = 'viewport',
}: WinterSnowfallOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const themeRef = useRef<SnowfallThemeMode>(theme);
  const spritesRef = useRef<HTMLCanvasElement[]>([]);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => detectReducedMotion());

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
  }, [theme]);

  const shouldRender = enabled && !reducedMotion;

  useEffect(() => {
    if (!shouldRender) {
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
    let lastTimestamp = 0;
    let elapsedSeconds = 0;
    let disposed = false;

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

      width = nextW;
      height = nextH;
      dpr = nextDpr;

      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const targetCount = computeFlakeCount(width, height);
      if (flakes.length === 0) {
        flakes = Array.from({ length: targetCount }, () =>
          createSnowflake(width, height, true, themeRef.current),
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
    };

    const stopLoop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      lastTimestamp = 0;
    };

    const renderFrame = (timestamp: number) => {
      if (disposed || document.hidden) {
        stopLoop();
        return;
      }
      if (lastTimestamp === 0) {
        lastTimestamp = timestamp;
      }
      const rawDt = (timestamp - lastTimestamp) / 1000;
      const dt = Math.max(0, Math.min(MAX_DT_SECONDS, rawDt));
      lastTimestamp = timestamp;
      elapsedSeconds += dt;

      ctx.clearRect(0, 0, width, height);

      const sprites = spritesRef.current;
      const globalBreeze = Math.sin(elapsedSeconds * 0.32) * 8;
      const isDark = themeRef.current === 'dark';

      for (let i = 0; i < flakes.length; i += 1) {
        const flake = flakes[i];
        flake.y += flake.speedY * dt;
        const swayOffset =
          Math.sin(elapsedSeconds * flake.swayFreq + flake.phase) * flake.swayAmp;
        flake.x += (flake.windDrift + globalBreeze) * dt;

        const drawX = flake.x + swayOffset;
        if (flake.y - flake.radius * 2 > height) {
          flakes[i] = createSnowflake(width, height, false, themeRef.current);
          continue;
        }
        if (flake.x > width + flake.swayAmp + 20) {
          flake.x = -flake.swayAmp - 10;
        } else if (flake.x < -flake.swayAmp - 20) {
          flake.x = width + flake.swayAmp + 10;
        }

        const sprite = sprites[flake.spriteIndex % sprites.length];
        ctx.globalAlpha = flake.alpha;
        if (sprite) {
          const drawSize = flake.radius * 3.1;
          ctx.drawImage(sprite, drawX - drawSize / 2, flake.y - drawSize / 2, drawSize, drawSize);
        } else {
          ctx.fillStyle = isDark ? '#ffffff' : '#5292d4';
          ctx.beginPath();
          ctx.arc(drawX, flake.y, flake.radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      rafId = requestAnimationFrame(renderFrame);
    };

    const startLoop = () => {
      if (disposed || document.hidden || rafId !== null) {
        return;
      }
      lastTimestamp = 0;
      rafId = requestAnimationFrame(renderFrame);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        resizeCanvas();
        startLoop();
      }
    };

    resizeCanvas();
    startLoop();

    window.addEventListener('resize', resizeCanvas);
    document.addEventListener('visibilitychange', handleVisibilityChange);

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
      stopLoop();
      window.removeEventListener('resize', resizeCanvas);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      resizeObserver?.disconnect();
      ctx.clearRect(0, 0, width, height);
    };
  }, [shouldRender, containerMode]);

  if (!shouldRender) {
    return null;
  }

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-snowfall-theme={theme}
      className={
        containerMode === 'contained'
          ? 'winter-snowfall-canvas winter-snowfall-canvas--contained'
          : 'winter-snowfall-canvas'
      }
    />
  );
}

export default WinterSnowfallOverlay;
