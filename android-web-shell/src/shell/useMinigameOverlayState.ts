import { useCallback, useRef, useState, type MutableRefObject } from 'react';
import type { LynxViewElement } from '@lynx-js/web-core/client';
import type {
  GunnyLaunchConfig,
  GunnyScoreReport,
} from '../components/gunny/gunnyTypes';
import type {
  MonopolyLaunchConfig,
  MonopolyScoreReport,
} from '../components/monopoly/monopolyTypes';

export interface UseMinigameOverlayStateParams {
  lynxViewRef: MutableRefObject<LynxViewElement | null>;
  syncCanGoBackRef: MutableRefObject<() => void>;
}

export function useMinigameOverlayState({
  lynxViewRef,
  syncCanGoBackRef,
}: UseMinigameOverlayStateParams) {
  const [monopolyConfig, setMonopolyConfig] = useState<MonopolyLaunchConfig | null>(null);
  const [gunnyConfig, setGunnyConfig] = useState<GunnyLaunchConfig | null>(null);

  const monopolyConfigRef = useRef<MonopolyLaunchConfig | null>(monopolyConfig);
  monopolyConfigRef.current = monopolyConfig;
  const monopolyBackHandlerRef = useRef<(() => boolean) | null>(null);

  const gunnyConfigRef = useRef<GunnyLaunchConfig | null>(gunnyConfig);
  gunnyConfigRef.current = gunnyConfig;
  const gunnyBackHandlerRef = useRef<(() => boolean) | null>(null);

  const handleCloseMonopoly = useCallback(() => {
    monopolyConfigRef.current = null;
    setMonopolyConfig(null);
    syncCanGoBackRef.current();
    lynxViewRef.current?.sendGlobalEvent('minigameClosed', [{ game: 'monopoly' }]);
  }, [lynxViewRef, syncCanGoBackRef]);

  const handleMonopolyScoreUpdated = useCallback(
    (report: MonopolyScoreReport) => {
      lynxViewRef.current?.sendGlobalEvent('minigameScoreUpdated', [
        { ...report, game: 'monopoly' },
      ]);
    },
    [lynxViewRef],
  );

  const handleCloseGunny = useCallback(() => {
    gunnyConfigRef.current = null;
    setGunnyConfig(null);
    syncCanGoBackRef.current();
    lynxViewRef.current?.sendGlobalEvent('minigameClosed', [{ game: 'gunny' }]);
  }, [lynxViewRef, syncCanGoBackRef]);

  const handleGunnyScoreUpdated = useCallback(
    (report: GunnyScoreReport) => {
      lynxViewRef.current?.sendGlobalEvent('minigameScoreUpdated', [
        { ...report, game: 'gunny' },
      ]);
    },
    [lynxViewRef],
  );

  const handleMinigameBack = useCallback((): boolean => {
    if (gunnyConfigRef.current) {
      if (!gunnyBackHandlerRef.current?.()) {
        gunnyConfigRef.current = null;
        setGunnyConfig(null);
        syncCanGoBackRef.current();
        lynxViewRef.current?.sendGlobalEvent('minigameClosed', [{ game: 'gunny' }]);
      }
      return true;
    }
    if (monopolyConfigRef.current) {
      if (!monopolyBackHandlerRef.current?.()) {
        monopolyConfigRef.current = null;
        setMonopolyConfig(null);
        syncCanGoBackRef.current();
        lynxViewRef.current?.sendGlobalEvent('minigameClosed', [{ game: 'monopoly' }]);
      }
      return true;
    }
    return false;
  }, [lynxViewRef, syncCanGoBackRef]);

  return {
    monopolyConfig,
    setMonopolyConfig,
    monopolyConfigRef,
    monopolyBackHandlerRef,
    gunnyConfig,
    setGunnyConfig,
    gunnyConfigRef,
    gunnyBackHandlerRef,
    handleCloseMonopoly,
    handleMonopolyScoreUpdated,
    handleCloseGunny,
    handleGunnyScoreUpdated,
    handleMinigameBack,
  };
}
