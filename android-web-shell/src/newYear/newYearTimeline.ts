/**
 * Timeline of the January 1st "Eclipse" intro, free of React and DOM markup.
 *
 * enter:     old year and farewell line settle, light runs around the eclipse
 * sweep:     farewell fades, the old digit slides out of its window
 * roll:      the new digit slides in while the diamond flare bursts
 * celebrate: welcome line, greeting and subtitle
 * CSS animation delays in NewYearCelebrationOverlay.css are tuned to these gaps.
 */
export type NewYearStage = 'enter' | 'sweep' | 'roll' | 'celebrate' | 'exit';
export type NewYearVisualStage = Exclude<NewYearStage, 'exit'>;

export const NEW_YEAR_NORMAL_TIMINGS = {
  sweepAtMs: 1700,
  rollAtMs: 2350,
  celebrateAtMs: 3000,
  exitAtMs: 5800,
  unmountAtMs: 6350,
  manualExitMs: 260,
} as const;

export const NEW_YEAR_REDUCED_TIMINGS = {
  celebrateAtMs: 1000,
  exitAtMs: 3200,
  unmountAtMs: 3550,
  manualExitMs: 120,
} as const;

export interface NewYearFrame {
  stage: NewYearStage;
  /** Stage the picture is frozen at while exiting. */
  visualStage: NewYearVisualStage;
  manualExit: boolean;
}

export interface NewYearTimelineOptions {
  reducedMotion: boolean;
  onFrame: (frame: NewYearFrame) => void;
  /** Called once the intro is really on screen, or when it is skipped. */
  onSeen: () => void;
  onDone: () => void;
}

export interface NewYearTimeline {
  dismiss: () => void;
  stop: () => void;
}

export function startNewYearTimeline({
  reducedMotion,
  onFrame,
  onSeen,
  onDone,
}: NewYearTimelineOptions): NewYearTimeline {
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let rafId = 0;
  let stopped = false;
  let exiting = false;
  let visualStage: NewYearVisualStage = 'enter';

  const clearScheduled = () => {
    for (const id of timers) {
      clearTimeout(id);
    }
    timers.clear();
    cancelAnimationFrame(rafId);
  };

  const schedule = (delayMs: number, fn: () => void) => {
    const id = setTimeout(() => {
      timers.delete(id);
      fn();
    }, delayMs);
    timers.add(id);
  };

  const show = (stage: NewYearStage, manualExit = false) => {
    if (stage === 'exit') {
      exiting = true;
    } else {
      visualStage = stage;
    }
    onFrame({ stage, visualStage, manualExit });
  };

  const stop = () => {
    stopped = true;
    clearScheduled();
  };

  const finish = () => {
    if (stopped) return;
    stop();
    onDone();
  };

  const begin = () => {
    onSeen();
    const timings = reducedMotion ? NEW_YEAR_REDUCED_TIMINGS : NEW_YEAR_NORMAL_TIMINGS;
    if (!reducedMotion) {
      schedule(NEW_YEAR_NORMAL_TIMINGS.sweepAtMs, () => show('sweep'));
      schedule(NEW_YEAR_NORMAL_TIMINGS.rollAtMs, () => show('roll'));
    }
    schedule(timings.celebrateAtMs, () => show('celebrate'));
    schedule(timings.exitAtMs, () => show('exit'));
    schedule(timings.unmountAtMs, finish);
  };

  show('enter');
  // Count from the first painted frame. A slow boot would otherwise let the
  // stage timers run ahead of the CSS animations they are paired with.
  rafId = requestAnimationFrame(() => {
    rafId = requestAnimationFrame(begin);
  });

  return {
    stop,
    dismiss() {
      if (stopped || exiting) return;
      clearScheduled();
      onSeen();
      show('exit', true);
      schedule(
        reducedMotion
          ? NEW_YEAR_REDUCED_TIMINGS.manualExitMs
          : NEW_YEAR_NORMAL_TIMINGS.manualExitMs,
        finish,
      );
    },
  };
}
