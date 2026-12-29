import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { LynxViewElement } from '@lynx-js/web-core/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLynxHostBridge, type LynxHostBridgeBaseProps } from '../shell/useLynxHostBridge';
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

describe('useLynxHostBridge UNO overlay bridge plumbing & snowfall suppression', () => {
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

  it('opens and closes UNO overlay via bridge, suppresses snowfall, handles back priority, and emits game=uno GlobalEvents', async () => {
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

    expect(latestHost!.unoConfig).toBeNull();
    expect(latestHost!.snowfallSuppressed).toBe(false);
    expect(lastCanGoBack).toBe(false);

    // Open UNO overlay via NativeModules bridge
    act(() => {
      const res = lynxEl.onNativeModulesCall?.(
        'minigame.openUno',
        {
          mode: 'no_mercy',
          maxPlayers: 4,
          targetScore: 200,
          turnTimeoutSec: 30,
          aiDifficulty: 'hard',
          tableTheme: 'obsidian',
          avatarId: 'oni',
          playerType: 'guest',
          playerId: 'guest-u1',
          playerName: 'Cao Thu UNO',
          isGuest: true,
        },
        'bridge',
      );
      expect(res).toEqual({ ok: true });
    });

    expect(latestHost!.unoConfig).not.toBeNull();
    expect(latestHost!.unoConfig?.mode).toBe('no_mercy');
    expect(latestHost!.unoConfig?.rules.mercyLimit).toBe(25);
    expect(latestHost!.unoConfig?.rules.crossTierStacking).toBe(true);
    expect(latestHost!.unoConfig?.avatarId).toBe('oni');
    expect(latestHost!.unoConfig?.tableTheme).toBe('obsidian');
    expect(latestHost!.snowfallSuppressed).toBe(true);
    expect(lastCanGoBack).toBe(true);

    // Score update carries game: 'uno'
    act(() => {
      latestHost!.handleUnoScoreUpdated({
        mode: 'no_mercy',
        won: true,
        score: 520,
        eloDelta: 31,
        roundsPlayed: 3,
        unoCatches: 2,
        mercyKos: 1,
      });
    });
    const scoreEvt = emitted.find((e) => e.name === 'minigameScoreUpdated');
    expect(scoreEvt).toBeTruthy();
    expect((scoreEvt?.params[0] as Record<string, unknown>)?.game).toBe('uno');
    expect((scoreEvt?.params[0] as Record<string, unknown>)?.mercyKos).toBe(1);

    // Registered unoBackHandlerRef intercepts 1st hardware back press
    let intercepted = false;
    latestHost!.unoBackHandlerRef.current = () => {
      intercepted = true;
      return true;
    };
    act(() => {
      window.__cncAndroidBack?.();
    });
    expect(intercepted).toBe(true);
    expect(latestHost!.unoConfig).not.toBeNull();

    // When unoBackHandlerRef returns false, hardware back closes UNO and emits minigameClosed
    latestHost!.unoBackHandlerRef.current = () => false;
    act(() => {
      window.__cncAndroidBack?.();
    });
    expect(latestHost!.unoConfig).toBeNull();
    expect(latestHost!.snowfallSuppressed).toBe(false);
    expect(lastCanGoBack).toBe(false);
    const closeEvt = emitted.find((e) => e.name === 'minigameClosed');
    expect((closeEvt?.params[0] as Record<string, unknown>)?.game).toBe('uno');

    // Explicit minigame.closeUno bridge call works cleanly
    act(() => {
      lynxEl.onNativeModulesCall?.('minigame.openUno', { mode: 'classic' }, 'bridge');
    });
    expect(latestHost!.unoConfig).not.toBeNull();
    act(() => {
      const closeRes = lynxEl.onNativeModulesCall?.('minigame.closeUno', {}, 'bridge');
      expect(closeRes).toEqual({ ok: true });
    });
    expect(latestHost!.unoConfig).toBeNull();

    // Snowfall surface helper detects .uno-overlay
    const hostDiv = document.createElement('div');
    const unoEl = document.createElement('div');
    unoEl.className = 'uno-overlay';
    hostDiv.appendChild(unoEl);
    expect(isMinigameSurfacePresent(hostDiv)).toBe(true);
    expect(isSnowfallSuppressedSurfacePresent(hostDiv)).toBe(true);
  });
});
