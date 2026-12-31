import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ExtendedAndroidBridge, LocaleCode, ThemeMode } from '../shell/shellTypes';
import {
  buildDigitReelSequence,
  markNewYearCelebrationSeen,
  resolveNewYearTrigger,
  type NewYearTriggerResolution,
} from './newYearCelebration';
import { getNewYearCopy } from './newYearStrings';
import './NewYearCelebrationOverlay.css';

export type NewYearStage = 'enter' | 'sweep' | 'roll' | 'celebrate' | 'exit';

export const NEW_YEAR_NORMAL_TIMINGS = {
  sweepAtMs: 850,
  rollAtMs: 1500,
  celebrateAtMs: 2950,
  exitAtMs: 4550,
  unmountAtMs: 5200,
} as const;

export const NEW_YEAR_REDUCED_TIMINGS = {
  celebrateAtMs: 450,
  exitAtMs: 1750,
  unmountAtMs: 2200,
} as const;

export interface NewYearCelebrationOverlayProps {
  locale?: LocaleCode;
  theme?: ThemeMode;
  containerMode?: 'viewport' | 'contained';
  safeAreaTop?: number;
  safeAreaBottom?: number;
  enabled?: boolean;
  now?: Date;
  search?: string;
  forcePreviewYear?: number;
  getAndroidBridge?: () => ExtendedAndroidBridge | undefined;
  onDismiss?: () => void;
}

interface ConfettiSpec {
  id: number;
  tx: string;
  ty: string;
  rot: string;
  delay: string;
  dur: string;
  w: string;
  h: string;
  radius: string;
  color: string;
  spark: boolean;
}

const CONFETTI_SPECS: readonly ConfettiSpec[] = [
  { id: 0, tx: '-132px', ty: '-148px', rot: '-260deg', delay: '0.52s', dur: '1.85s', w: '8px', h: '14px', radius: '3px', color: '#f7d78c', spark: false },
  { id: 1, tx: '-98px', ty: '-176px', rot: '220deg', delay: '0.56s', dur: '1.92s', w: '6px', h: '6px', radius: '50%', color: '#fef3c7', spark: true },
  { id: 2, tx: '-54px', ty: '-192px', rot: '-195deg', delay: '0.54s', dur: '1.78s', w: '7px', h: '13px', radius: '2px', color: '#fb7185', spark: false },
  { id: 3, tx: '12px', ty: '-204px', rot: '275deg', delay: '0.58s', dur: '1.88s', w: '8px', h: '14px', radius: '3px', color: '#e5a93c', spark: false },
  { id: 4, tx: '64px', ty: '-184px', rot: '-230deg', delay: '0.53s', dur: '1.82s', w: '7px', h: '13px', radius: '2px', color: '#34d399', spark: false },
  { id: 5, tx: '112px', ty: '-164px', rot: '290deg', delay: '0.60s', dur: '1.95s', w: '6px', h: '6px', radius: '50%', color: '#f7d78c', spark: true },
  { id: 6, tx: '148px', ty: '-124px', rot: '240deg', delay: '0.55s', dur: '1.86s', w: '8px', h: '14px', radius: '3px', color: '#fb7185', spark: false },
  { id: 7, tx: '-154px', ty: '-72px', rot: '-310deg', delay: '0.61s', dur: '1.90s', w: '7px', h: '12px', radius: '2px', color: '#34d399', spark: false },
  { id: 8, tx: '158px', ty: '-54px', rot: '265deg', delay: '0.63s', dur: '1.84s', w: '7px', h: '12px', radius: '2px', color: '#e5a93c', spark: false },
  { id: 9, tx: '-142px', ty: '28px', rot: '185deg', delay: '0.64s', dur: '1.88s', w: '6px', h: '6px', radius: '50%', color: '#fde68a', spark: true },
  { id: 10, tx: '144px', ty: '34px', rot: '-210deg', delay: '0.62s', dur: '1.80s', w: '8px', h: '13px', radius: '3px', color: '#f7d78c', spark: false },
  { id: 11, tx: '-118px', ty: '112px', rot: '-245deg', delay: '0.66s', dur: '1.94s', w: '7px', h: '12px', radius: '2px', color: '#fb7185', spark: false },
  { id: 12, tx: '-62px', ty: '142px', rot: '235deg', delay: '0.68s', dur: '1.86s', w: '6px', h: '6px', radius: '50%', color: '#f7d78c', spark: true },
  { id: 13, tx: '18px', ty: '156px', rot: '-270deg', delay: '0.65s', dur: '1.90s', w: '8px', h: '14px', radius: '3px', color: '#34d399', spark: false },
  { id: 14, tx: '86px', ty: '136px', rot: '215deg', delay: '0.67s', dur: '1.84s', w: '7px', h: '12px', radius: '2px', color: '#e5a93c', spark: false },
  { id: 15, tx: '134px', ty: '96px', rot: '-295deg', delay: '0.69s', dur: '1.92s', w: '6px', h: '6px', radius: '50%', color: '#fef3c7', spark: true },
  { id: 16, tx: '-84px', ty: '-122px', rot: '190deg', delay: '0.72s', dur: '1.76s', w: '5px', h: '5px', radius: '50%', color: '#f7d78c', spark: true },
  { id: 17, tx: '92px', ty: '-118px', rot: '-180deg', delay: '0.74s', dur: '1.78s', w: '5px', h: '5px', radius: '50%', color: '#fb7185', spark: true },
  { id: 18, tx: '-104px', ty: '68px', rot: '250deg', delay: '0.70s', dur: '1.85s', w: '7px', h: '11px', radius: '2px', color: '#f7d78c', spark: false },
  { id: 19, tx: '108px', ty: '64px', rot: '-240deg', delay: '0.71s', dur: '1.87s', w: '7px', h: '11px', radius: '2px', color: '#34d399', spark: false },
];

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

export function NewYearCelebrationOverlay({
  locale = 'vi',
  theme = 'dark',
  containerMode = 'viewport',
  safeAreaTop = 0,
  safeAreaBottom = 0,
  enabled = true,
  now,
  search,
  forcePreviewYear,
  getAndroidBridge,
  onDismiss,
}: NewYearCelebrationOverlayProps) {
  const [resolution, setResolution] = useState<NewYearTriggerResolution | null>(null);
  const [mounted, setMounted] = useState<boolean>(false);
  const [stage, setStage] = useState<NewYearStage>('enter');
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => detectReducedMotion());

  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const dismissedRef = useRef<boolean>(false);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const getBridgeRef = useRef(getAndroidBridge);
  getBridgeRef.current = getAndroidBridge;

  const clearScheduledTimers = useCallback(() => {
    for (const timer of timersRef.current) {
      clearTimeout(timer);
    }
    timersRef.current = [];
  }, []);

  const dismissOverlay = useCallback(
    (persistSeen: boolean) => {
      if (dismissedRef.current) return;
      dismissedRef.current = true;
      clearScheduledTimers();
      if (persistSeen && resolution && !resolution.isPreview && resolution.transition) {
        markNewYearCelebrationSeen(resolution.transition.newYear, getBridgeRef.current?.());
      }
      setMounted(false);
      onDismissRef.current?.();
    },
    [clearScheduledTimers, resolution],
  );

  // Evaluate trigger strictly on client mount / prop change so storage is only touched client-side.
  useEffect(() => {
    if (!enabled) {
      clearScheduledTimers();
      setMounted(false);
      setResolution(null);
      return;
    }

    dismissedRef.current = false;
    const bridge = getBridgeRef.current?.();
    const resolved = resolveNewYearTrigger({
      now,
      search,
      forcePreviewYear,
      bridge,
    });
    setResolution(resolved);

    if (!resolved.shouldShow || !resolved.transition) {
      setMounted(false);
      onDismissRef.current?.();
      return;
    }

    // Mark seen immediately when triggered (outside preview mode) so reloads on Jan 1 never replay.
    if (!resolved.isPreview) {
      markNewYearCelebrationSeen(resolved.transition.newYear, bridge);
    }

    const prefersReduced = detectReducedMotion();
    setReducedMotion(prefersReduced);
    setStage('enter');
    setMounted(true);

    clearScheduledTimers();
    const schedule = (delayMs: number, fn: () => void) => {
      const id = setTimeout(fn, delayMs);
      timersRef.current.push(id);
    };

    if (prefersReduced) {
      schedule(NEW_YEAR_REDUCED_TIMINGS.celebrateAtMs, () => setStage('celebrate'));
      schedule(NEW_YEAR_REDUCED_TIMINGS.exitAtMs, () => setStage('exit'));
      schedule(NEW_YEAR_REDUCED_TIMINGS.unmountAtMs, () => {
        if (dismissedRef.current) return;
        dismissedRef.current = true;
        clearScheduledTimers();
        setMounted(false);
        onDismissRef.current?.();
      });
    } else {
      schedule(NEW_YEAR_NORMAL_TIMINGS.sweepAtMs, () => setStage('sweep'));
      schedule(NEW_YEAR_NORMAL_TIMINGS.rollAtMs, () => setStage('roll'));
      schedule(NEW_YEAR_NORMAL_TIMINGS.celebrateAtMs, () => setStage('celebrate'));
      schedule(NEW_YEAR_NORMAL_TIMINGS.exitAtMs, () => setStage('exit'));
      schedule(NEW_YEAR_NORMAL_TIMINGS.unmountAtMs, () => {
        if (dismissedRef.current) return;
        dismissedRef.current = true;
        clearScheduledTimers();
        setMounted(false);
        onDismissRef.current?.();
      });
    }

    return () => {
      clearScheduledTimers();
    };
  }, [clearScheduledTimers, enabled, forcePreviewYear, now, search]);

  // Escape key dismissal while visible
  useEffect(() => {
    if (!mounted) return;
    const handleKeyDown = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') {
        evt.preventDefault();
        dismissOverlay(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [dismissOverlay, mounted]);

  const transition = resolution?.transition ?? null;
  const copy = useMemo(() => {
    if (!transition) return null;
    return getNewYearCopy(locale, transition.oldYear, transition.newYear);
  }, [locale, transition]);

  const digitCards = useMemo(() => {
    if (!transition) return [];
    let changeOrder = 0;
    return transition.digits.map((digit) => {
      const order = digit.changed ? changeOrder : -1;
      if (digit.changed) {
        changeOrder += 1;
      }
      return {
        ...digit,
        changeOrder: Math.max(0, order),
        reelSequence: digit.changed ? buildDigitReelSequence(digit.newDigit) : [],
      };
    });
  }, [transition]);

  if (!mounted || !transition || !copy) {
    return null;
  }

  const safeTopPx = Math.max(0, Number.isFinite(safeAreaTop) ? Math.round(safeAreaTop) : 0);
  const safeBottomPx = Math.max(0, Number.isFinite(safeAreaBottom) ? Math.round(safeAreaBottom) : 0);
  const rootStyle = {
    '--nyc-safe-top': `${safeTopPx}px`,
    '--nyc-safe-bottom': `${safeBottomPx}px`,
  } as CSSProperties;

  const rootClassName = [
    'nyc-overlay',
    theme === 'light' ? 'nyc-overlay--light' : 'nyc-overlay--dark',
    containerMode === 'contained' ? 'nyc-overlay--contained' : '',
    `nyc-overlay--${stage}`,
    reducedMotion ? 'nyc-overlay--reduced-motion' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const showingNewYearReduced = reducedMotion && (stage === 'celebrate' || stage === 'exit');

  return (
    <div
      className={rootClassName}
      style={rootStyle}
      role="dialog"
      aria-modal="true"
      aria-label={copy.ariaLabel}
      data-testid="new-year-celebration-overlay"
      data-stage={stage}
      data-old-year={String(transition.oldYear)}
      data-new-year={String(transition.newYear)}
      data-preview={resolution?.isPreview ? 'true' : 'false'}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      data-theme={theme}
      data-locale={locale}
    >
      <button
        type="button"
        className="nyc-skip-btn"
        data-testid="new-year-skip-button"
        aria-label={copy.skip}
        onClick={() => dismissOverlay(true)}
      >
        {copy.skip}
      </button>

      <div className="nyc-ambient-glow" aria-hidden="true" />
      <div className="nyc-shockwave" aria-hidden="true" />

      {!reducedMotion && (
        <div className="nyc-confetti-layer" aria-hidden="true">
          {CONFETTI_SPECS.map((spec) => (
            <span
              key={spec.id}
              className={spec.spark ? 'nyc-particle nyc-particle--spark' : 'nyc-particle'}
              style={
                {
                  '--nyc-tx': spec.tx,
                  '--nyc-ty': spec.ty,
                  '--nyc-rot': spec.rot,
                  '--nyc-pdelay': spec.delay,
                  '--nyc-pdur': spec.dur,
                  '--nyc-pw': spec.w,
                  '--nyc-ph': spec.h,
                  '--nyc-pr': spec.radius,
                  '--nyc-pc': spec.color,
                } as CSSProperties
              }
            />
          ))}
        </div>
      )}

      <div className="nyc-stage">
        <div className="nyc-brand-pill" aria-hidden="true">
          <span className="nyc-brand-dot" />
          <span>{copy.badge}</span>
        </div>

        <div className="nyc-farewell-pill" data-testid="new-year-farewell">
          {copy.farewell}
        </div>

        <div
          className="nyc-year-row"
          aria-label={
            stage === 'enter' || stage === 'sweep'
              ? String(transition.oldYear)
              : String(transition.newYear)
          }
          data-testid="new-year-digits"
        >
          {!reducedMotion && <div className="nyc-swipe-blade" aria-hidden="true" />}

          {digitCards.map((card) => (
            <div
              key={card.index}
              className="nyc-digit-card"
              data-digit-index={String(card.index)}
              data-changed={card.changed ? 'true' : 'false'}
              data-old-digit={card.oldDigit}
              data-new-digit={card.newDigit}
              style={
                {
                  '--nyc-idx': card.index,
                  '--nyc-change-order': card.changeOrder,
                } as CSSProperties
              }
            >
              {!card.changed ? (
                <span className="nyc-digit-glyph">{card.newDigit}</span>
              ) : reducedMotion ? (
                <span className="nyc-digit-glyph nyc-reduced-digit">
                  {showingNewYearReduced ? card.newDigit : card.oldDigit}
                </span>
              ) : (
                <>
                  <span
                    className="nyc-digit-glyph nyc-digit-glyph--old"
                    aria-hidden={stage !== 'enter'}
                  >
                    {card.oldDigit}
                  </span>
                  <div className="nyc-reel-viewport" aria-hidden={stage === 'enter' || stage === 'sweep'}>
                    <div className="nyc-reel-track">
                      {card.reelSequence.map((reelDigit, stepIdx) => (
                        <span
                          key={stepIdx}
                          className="nyc-reel-cell"
                          aria-hidden={stepIdx !== card.reelSequence.length - 1}
                        >
                          <span className="nyc-digit-glyph">{reelDigit}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                </>
              )}
              {!reducedMotion && <div className="nyc-card-sheen" aria-hidden="true" />}
            </div>
          ))}
        </div>

        <div className="nyc-greeting-block" data-testid="new-year-greeting-block">
          <h2 className="nyc-greeting-title" data-testid="new-year-greeting-title">
            {copy.greeting}
          </h2>
          <p className="nyc-greeting-subtitle" data-testid="new-year-greeting-subtitle">
            {copy.subtitle}
          </p>
        </div>
      </div>
    </div>
  );
}

export default NewYearCelebrationOverlay;
