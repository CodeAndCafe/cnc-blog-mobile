import { useEffect } from '@lynx-js/react';

import { getNativeModulesRuntime } from '../api/client';

export type SnowfallSuppressedSurface = 'account' | 'auth' | 'minigame';

let activeSnowfallSuppressionCount = 0;

export function emitSnowfallSuppressed(
  suppressed: boolean,
  surface: SnowfallSuppressedSurface,
): void {
  'background only';
  try {
    const bridge = getNativeModulesRuntime()?.bridge;
    if (bridge && typeof bridge.call === 'function') {
      bridge.call('surface.setSnowfallSuppressed', { suppressed, surface }, () => {});
    }
  } catch {
    // Non-fatal when host bridge is unavailable.
  }
}

export function useSuppressSnowfallOnSurface(surface: SnowfallSuppressedSurface): void {
  useEffect(() => {
    activeSnowfallSuppressionCount += 1;
    emitSnowfallSuppressed(true, surface);
    return () => {
      activeSnowfallSuppressionCount = Math.max(0, activeSnowfallSuppressionCount - 1);
      if (activeSnowfallSuppressionCount === 0) {
        emitSnowfallSuppressed(false, surface);
      }
    };
  }, [surface]);
}

export function resetSnowfallSuppressionCountForTest(): void {
  activeSnowfallSuppressionCount = 0;
}
