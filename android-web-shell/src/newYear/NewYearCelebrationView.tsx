import type { CSSProperties, ReactNode } from 'react';
import type { NewYearFrame, NewYearVisualStage } from './newYearTimeline';
import type { YearDigitTransition, YearTransition } from './newYearCelebration';
import './NewYearCelebrationOverlay.css';

export interface NewYearViewCopy {
  ariaLabel: string;
  farewell: string;
  welcome: string;
  greeting: string;
  subtitle: string;
  skip: string;
}

export interface NewYearCelebrationViewProps extends NewYearFrame {
  transition: YearTransition;
  isPreview: boolean;
  reducedMotion: boolean;
  theme: 'dark' | 'light';
  containerMode: 'viewport' | 'contained';
  safeAreaTop: number;
  safeAreaBottom: number;
  copy: NewYearViewCopy;
  brand: ReactNode;
  onDismiss: () => void;
}

const STAGE_RANK: Record<NewYearVisualStage, number> = {
  enter: 0,
  sweep: 1,
  roll: 2,
  celebrate: 3,
};

/** Gold dust on an outer ellipse, so it never crosses the year or the greeting. */
const DUST = Array.from({ length: 16 }, (_, index) => {
  const angle = (index / 16) * Math.PI * 2 + (index % 3) * 0.13;
  const reach = 40 + (index % 4) * 2.4;
  const size = 1.5 + (index % 3) * 0.5;

  return {
    left: `${(50 + Math.cos(angle) * reach).toFixed(1)}%`,
    top: `${(50 + Math.sin(angle) * reach).toFixed(1)}%`,
    width: size,
    height: size,
    '--ny-drift-x': `${((index * 37) % 25) - 12}px`,
    '--ny-drift-y': `${-18 - ((index * 13) % 22)}px`,
    '--ny-delay': `${(index % 8) * 140}ms`,
    '--ny-dur': `${2600 + (index % 5) * 260}ms`,
  } as CSSProperties;
});

function toInsetPx(value: number): string {
  return `${Math.max(0, Number.isFinite(value) ? Math.round(value) : 0)}px`;
}

/**
 * The zero of the year: a total eclipse that is also an espresso cup seen from
 * above. Drawn at cap height so it still reads as a digit.
 */
function EclipseZero({ index }: { index: number }) {
  return (
    <div
      className="cnc-ny-slot cnc-ny-slot--eclipse"
      data-testid={`new-year-digit-${index}`}
      data-ny-changed="false"
    >
      <span className="cnc-ny-corona" />
      <span className="cnc-ny-cup" />
      <span className="cnc-ny-orbit" />
      <span className="cnc-ny-diamond">
        <span className="cnc-ny-streak" />
        <span className="cnc-ny-glint" />
      </span>
    </div>
  );
}

/**
 * A date window that holds exactly one digit at any time. The old digit has
 * already slid out when the new one is mounted, so they never appear together.
 */
function DigitSlot({
  item,
  changeOrder,
  turned,
}: {
  item: YearDigitTransition;
  changeOrder: number;
  turned: boolean;
}) {
  const digit = turned ? item.newDigit : item.oldDigit;

  return (
    <div
      className="cnc-ny-slot"
      style={
        {
          '--ny-digit-index': String(item.index),
          '--ny-change-order': String(changeOrder),
        } as CSSProperties
      }
      data-testid={`new-year-digit-${item.index}`}
      data-ny-changed={item.changed ? 'true' : 'false'}
    >
      <span
        key={digit}
        className={item.changed && turned ? 'cnc-ny-digit cnc-ny-digit--new' : 'cnc-ny-digit'}
      >
        {digit}
      </span>
    </div>
  );
}

export function NewYearCelebrationView({
  transition,
  stage,
  visualStage,
  manualExit,
  isPreview,
  reducedMotion,
  theme,
  containerMode,
  safeAreaTop,
  safeAreaBottom,
  copy,
  brand,
  onDismiss,
}: NewYearCelebrationViewProps) {
  const rank = STAGE_RANK[visualStage];
  const hasSwept = !reducedMotion && rank >= STAGE_RANK.sweep;
  const hasRolled = !reducedMotion && rank >= STAGE_RANK.roll;
  const hasCelebrated = rank >= STAGE_RANK.celebrate;
  // Reduced motion jumps from `enter` straight to `celebrate`.
  const yearTurned = rank >= STAGE_RANK.roll;

  const eclipseIndex = transition.digits.findIndex(
    (item) => !item.changed && item.newDigit === '0',
  );
  const changedIndices = transition.digits
    .filter((item) => item.changed)
    .map((item) => item.index);

  return (
    <div
      className={`cnc-ny-overlay cnc-ny-overlay--${theme} cnc-ny-overlay--${containerMode}`}
      style={
        {
          '--ny-safe-top': toInsetPx(safeAreaTop),
          '--ny-safe-bottom': toInsetPx(safeAreaBottom),
        } as CSSProperties
      }
      role="dialog"
      aria-modal="true"
      aria-label={copy.ariaLabel}
      data-testid="new-year-celebration-overlay"
      data-stage={stage}
      data-old-year={String(transition.oldYear)}
      data-new-year={String(transition.newYear)}
      data-preview={isPreview ? 'true' : 'false'}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      data-ny-stage={stage}
      data-ny-swept={hasSwept ? '1' : '0'}
      data-ny-rolled={hasRolled ? '1' : '0'}
      data-ny-celebrated={hasCelebrated ? '1' : '0'}
      data-ny-reduced-motion={reducedMotion ? '1' : '0'}
      data-ny-manual-exit={manualExit ? '1' : '0'}
    >
      <div className="cnc-ny-backdrop" aria-hidden="true" />
      <div className="cnc-ny-dawn" aria-hidden="true" />
      <div className="cnc-ny-grain" aria-hidden="true" />

      <div className="cnc-ny-dust" aria-hidden="true">
        {DUST.map((style, index) => (
          <span key={index} className="cnc-ny-mote" style={style} />
        ))}
      </div>

      <div className="cnc-ny-bar">
        <span className="cnc-ny-brand" aria-hidden="true">
          {brand}
        </span>
        <button
          type="button"
          className="cnc-ny-skip-btn"
          data-testid="new-year-skip-button"
          onClick={onDismiss}
        >
          {copy.skip}
        </button>
      </div>

      <div className="cnc-ny-stage">
        {/* One line at a time: farewell leaves the DOM before welcome enters. */}
        <div className="cnc-ny-status" data-testid="new-year-status">
          {!yearTurned && (
            <span key="farewell" className="cnc-ny-line cnc-ny-line--farewell">
              {copy.farewell}
            </span>
          )}
          {hasCelebrated && (
            <span key="welcome" className="cnc-ny-line cnc-ny-line--welcome">
              {copy.welcome}
            </span>
          )}
        </div>

        <div className="cnc-ny-year" aria-hidden="true">
          {transition.digits.map((item) =>
            item.index === eclipseIndex ? (
              <EclipseZero key={item.index} index={item.index} />
            ) : (
              <DigitSlot
                key={item.index}
                item={item}
                changeOrder={Math.max(0, changedIndices.indexOf(item.index))}
                turned={yearTurned}
              />
            ),
          )}
        </div>

        <div
          className="cnc-ny-greeting-block"
          aria-live="polite"
          data-testid="new-year-greeting"
        >
          <h2 className="cnc-ny-title">{copy.greeting}</h2>
          <p className="cnc-ny-subtitle">{copy.subtitle}</p>
        </div>
      </div>
    </div>
  );
}
