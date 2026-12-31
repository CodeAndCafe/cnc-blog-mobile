import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ExtendedAndroidBridge, LocaleCode, ThemeMode } from '../shell/shellTypes';
import { NewYearCelebrationView } from './NewYearCelebrationView';
import {
  markNewYearCelebrationSeen,
  resolveNewYearTrigger,
  type YearTransition,
} from './newYearCelebration';
import { getNewYearCopy } from './newYearStrings';
import {
  startNewYearTimeline,
  type NewYearFrame,
  type NewYearTimeline,
} from './newYearTimeline';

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

interface ActiveIntro extends NewYearFrame {
  transition: YearTransition;
  isPreview: boolean;
  reducedMotion: boolean;
}

function detectReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

const BRAND = (
  <>
    <svg viewBox="0 0 64 64" fill="none">
      <path
        d="M17.5 18 5.5 32l12 14m29-28 12 14-12 14"
        stroke="currentColor"
        strokeWidth="5.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M36.7 14.4c-5.8-.7-10.3 6.1-13.2 14.7-3 8.6-3.6 16.7 1.4 19.7-.1-6.3 1.8-12 5.9-17.2 4-5.2 6-10.9 5.9-17.2Z"
        fill="#d98032"
      />
      <path
        d="M39.2 15.2c5 3 4.3 11.1 1.3 19.7-3 8.6-7.4 15.4-13.2 14.7-.1-6.3 1.9-12 5.9-17.2 4.1-5.1 6.1-10.9 6-17.2Z"
        fill="#b3601f"
      />
    </svg>
    <span>
      Code <b>&amp;</b> Cafe
    </span>
  </>
);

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
  const [active, setActive] = useState<ActiveIntro | null>(null);
  const timelineRef = useRef<NewYearTimeline | null>(null);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const getBridgeRef = useRef(getAndroidBridge);
  getBridgeRef.current = getAndroidBridge;

  // Client only, so storage is never touched during render.
  useEffect(() => {
    if (!enabled) return;

    const bridge = getBridgeRef.current?.();
    const { shouldShow, isPreview, transition } = resolveNewYearTrigger({
      now,
      search,
      forcePreviewYear,
      bridge,
    });
    if (!shouldShow || !transition) {
      onDismissRef.current?.();
      return;
    }

    const reducedMotion = detectReducedMotion();
    const timeline = startNewYearTimeline({
      reducedMotion,
      onFrame: (frame) => setActive({ ...frame, transition, isPreview, reducedMotion }),
      onSeen: () => {
        if (!isPreview) {
          markNewYearCelebrationSeen(transition.newYear, bridge);
        }
      },
      onDone: () => {
        setActive(null);
        onDismissRef.current?.();
      },
    });
    timelineRef.current = timeline;

    return () => {
      timeline.stop();
      setActive(null);
    };
  }, [enabled, forcePreviewYear, now, search]);

  const isOpen = active !== null;
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        timelineRef.current?.dismiss();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const handleSkip = useCallback(() => timelineRef.current?.dismiss(), []);

  const transition = active?.transition;
  const copy = useMemo(
    () => (transition ? getNewYearCopy(locale, transition.oldYear, transition.newYear) : null),
    [locale, transition],
  );

  if (!active || !copy) {
    return null;
  }

  return (
    <NewYearCelebrationView
      {...active}
      theme={theme}
      containerMode={containerMode}
      safeAreaTop={safeAreaTop}
      safeAreaBottom={safeAreaBottom}
      copy={copy}
      brand={BRAND}
      onDismiss={handleSkip}
    />
  );
}

export default NewYearCelebrationOverlay;
