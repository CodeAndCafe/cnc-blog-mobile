import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { LynxViewElement } from '@lynx-js/web-core/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLynxHostBridge, type LynxHostBridgeBaseProps } from '../shell/useLynxHostBridge';
import { parseKittensOverlayConfig } from '../shell/useMinigameOverlayState';
import {
  isMinigameSurfacePresent,
  isSnowfallSuppressedSurfacePresent,
} from '../winter/snowfallSurface';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const DEFAULT_HOST_PROPS: LynxHostBridgeBaseProps = {
  theme: 'dark',
  themePreference: 'dark',
  themePreset: 'apple-glass',
  systemTheme: 'dark',
  locale: 'vi',
  safeAreaTop: 24,
  safeAreaBottom: 16,
  isBubble: false,
  snowfallEnabled: true,
  keyboardHeightDp: 0,
  keyboardVisible: false,
};

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('useLynxHostBridge Exploding Kittens overlay bridge plumbing & snowfall suppression', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    window.localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
      root = null;
    }
    container.remove();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('opens and closes Kittens overlay via bridge, suppresses snowfall, handles back priority, and emits game=kittens GlobalEvents', async () => {
    let latestHost: ReturnType<typeof useLynxHostBridge> | null = null;
    let lastCanGoBack = false;
    const emitted: Array<{ name: string; params: unknown[] }> = [];
    const lynxEl = document.createElement('lynx-view') as unknown as LynxViewElement;
    lynxEl.sendGlobalEvent = vi.fn((name: string, params: unknown[]) => {
      emitted.push({ name, params });
    });
    const sr = (lynxEl as unknown as HTMLElement).attachShadow({ mode: 'open' });
    const home = document.createElement('div');
    home.className = 'home-screen';
    sr.appendChild(home);
    document.body.appendChild(lynxEl as unknown as HTMLElement);

    function Harness() {
      const host = useLynxHostBridge({
        reloadKey: 0,
        initialProps: DEFAULT_HOST_PROPS,
        preferElementWidth: false,
        applyThemeToDocument: false,
        syncGlobalPropsOnSnowfallStorage: false,
        getBridge: () => undefined,
        resolveResource: (src) => src,
        onCanGoBackChange: (v) => {
          lastCanGoBack = v;
        },
        handleBubbleBridgeCall: () => undefined,
        handleOpenCallInMainApp: () => ({ opened: false }),
      });
      host.lynxViewRef.current = lynxEl;
      useEffect(() => {
        latestHost = host;
      });
      return null;
    }

    act(() => {
      root!.render(<Harness />);
    });
    await flushMicrotasks();

    expect(latestHost!.kittensConfig).toBeNull();
    expect(latestHost!.snowfallSuppressed).toBe(false);
    expect(lastCanGoBack).toBe(false);

    // Open Kittens overlay via NativeModules bridge
    act(() => {
      const res = lynxEl.onNativeModulesCall?.(
        'minigame.openKittens',
        {
          mode: 'chaos',
          maxPlayers: 5,
          turnTimeoutSec: 30,
          nopeWindowMs: 4000,
          aiDifficulty: 'hard',
          tableTheme: 'bomb_bunker',
          avatarId: 'wizard',
          playerType: 'guest',
          playerId: 'guest-ek1',
          playerName: 'Meo Tien Tri',
          isGuest: true,
        },
        'bridge',
      );
      expect(res).toEqual({ ok: true });
    });

    expect(latestHost!.kittensConfig).not.toBeNull();
    expect(latestHost!.kittensConfig?.mode).toBe('chaos');
    expect(latestHost!.kittensConfig?.maxPlayers).toBe(5);
    expect(latestHost!.kittensConfig?.turnTimeoutSec).toBe(30);
    expect(latestHost!.kittensConfig?.nopeWindowMs).toBe(4000);
    expect(latestHost!.kittensConfig?.aiDifficulty).toBe('hard');
    expect(latestHost!.kittensConfig?.avatarId).toBe('wizard');
    expect(latestHost!.kittensConfig?.tableTheme).toBe('bomb_bunker');
    expect(latestHost!.snowfallSuppressed).toBe(true);
    expect(lastCanGoBack).toBe(true);

    // Score update carries game: 'kittens' with defusesUsed, nopesPlayed, combosPlayed
    act(() => {
      latestHost!.handleKittensScoreUpdated({
        mode: 'chaos',
        won: true,
        survived: true,
        myRank: 1,
        eloDelta: 32,
        defusesUsed: 2,
        nopesPlayed: 4,
        combosPlayed: 2,
      });
    });
    const scoreEvt = emitted.find((e) => e.name === 'minigameScoreUpdated');
    expect(scoreEvt).toBeTruthy();
    expect((scoreEvt?.params[0] as Record<string, unknown>)?.game).toBe('kittens');
    expect((scoreEvt?.params[0] as Record<string, unknown>)?.defusesUsed).toBe(2);
    expect((scoreEvt?.params[0] as Record<string, unknown>)?.nopesPlayed).toBe(4);
    expect((scoreEvt?.params[0] as Record<string, unknown>)?.combosPlayed).toBe(2);

    // Registered kittensBackHandlerRef intercepts 1st hardware back press
    let intercepted = false;
    latestHost!.kittensBackHandlerRef.current = () => {
      intercepted = true;
      return true;
    };
    act(() => {
      window.__cncAndroidBack?.();
    });
    expect(intercepted).toBe(true);
    expect(latestHost!.kittensConfig).not.toBeNull();

    // When kittensBackHandlerRef returns false, hardware back closes Kittens and emits minigameClosed
    latestHost!.kittensBackHandlerRef.current = () => false;
    act(() => {
      window.__cncAndroidBack?.();
    });
    expect(latestHost!.kittensConfig).toBeNull();
    expect(latestHost!.snowfallSuppressed).toBe(false);
    expect(lastCanGoBack).toBe(false);
    const closeEvt = emitted.find((e) => e.name === 'minigameClosed');
    expect((closeEvt?.params[0] as Record<string, unknown>)?.game).toBe('kittens');

    // Explicit minigame.closeKittens bridge call works cleanly
    act(() => {
      lynxEl.onNativeModulesCall?.('minigame.openKittens', { mode: 'imploding' }, 'bridge');
    });
    expect(latestHost!.kittensConfig?.tableTheme).toBe('neon_lab');
    act(() => {
      const closeRes = lynxEl.onNativeModulesCall?.('minigame.closeKittens', {}, 'bridge');
      expect(closeRes).toEqual({ ok: true });
    });
    expect(latestHost!.kittensConfig).toBeNull();

    // Snowfall surface helper detects .kittens-overlay
    const hostDiv = document.createElement('div');
    const kittensEl = document.createElement('div');
    kittensEl.className = 'kittens-overlay';
    hostDiv.appendChild(kittensEl);
    expect(isMinigameSurfacePresent(hostDiv)).toBe(true);
    expect(isSnowfallSuppressedSurfacePresent(hostDiv)).toBe(true);
  });

  it('normalizes and clamps parseKittensOverlayConfig defaults safely', () => {
    const cfg = parseKittensOverlayConfig(
      { mode: 'imploding', maxPlayers: 9, turnTimeoutSec: 99, nopeWindowMs: 50 },
      { locale: 'en', theme: 'light', themePreset: 'apple-glass', apiBaseUrl: 'https://api.test' },
    );
    expect(cfg.mode).toBe('imploding');
    expect(cfg.maxPlayers).toBe(5);
    expect(cfg.turnTimeoutSec).toBe(20);
    expect(cfg.nopeWindowMs).toBe(1500);
    expect(cfg.tableTheme).toBe('neon_lab');
    expect(cfg.avatarId).toBe('bomber');
    expect(cfg.locale).toBe('en');
    expect(cfg.apiBaseUrl).toBe('https://api.test');
  });
});
