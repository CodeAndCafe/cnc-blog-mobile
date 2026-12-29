import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { LynxViewElement } from '@lynx-js/web-core/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  detectShadowAccountSurfaceActive,
  detectShadowChatSurfaceActive,
  detectShadowSnowfallSuppressedSurface,
} from '../shell/hostRuntimeHooks';
import { useLynxHostBridge, type LynxHostBridgeBaseProps } from '../shell/useLynxHostBridge';
import { detectDocumentSnowfallSuppressedSurface } from '../winter/snowfallSurface';
import { WinterSnowfallOverlay } from '../winter/WinterSnowfallOverlay';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function createMockCanvasContext(): CanvasRenderingContext2D {
  const gradient = { addColorStop: vi.fn() };
  return {
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    drawImage: vi.fn(),
    setTransform: vi.fn(),
    createRadialGradient: vi.fn(() => gradient),
    fillStyle: '#ffffff',
    strokeStyle: '#ffffff',
    lineWidth: 1,
    lineCap: 'round',
    lineJoin: 'round',
    globalAlpha: 1,
  } as unknown as CanvasRenderingContext2D;
}

const DEFAULT_HOST_PROPS: LynxHostBridgeBaseProps = {
  theme: 'dark',
  themePreference: 'dark',
  themePreset: 'apple-glass',
  systemTheme: 'dark',
  locale: 'vi',
  safeAreaTop: 0,
  safeAreaBottom: 0,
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

describe('WinterSnowfallOverlay and useLynxHostBridge Account/Auth snowfall suppression', () => {
  let mountContainer: HTMLDivElement;
  let root: Root | null = null;
  let origGetContext: typeof HTMLCanvasElement.prototype.getContext;

  beforeEach(() => {
    vi.useFakeTimers();
    // Dec 24 is squarely inside the Dec 10 - Jan 6 winter snowfall season
    vi.setSystemTime(new Date(2026, 11, 24, 12, 0, 0));

    mountContainer = document.createElement('div');
    document.body.appendChild(mountContainer);
    root = createRoot(mountContainer);

    origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = vi.fn(() =>
      createMockCanvasContext(),
    ) as unknown as typeof HTMLCanvasElement.prototype.getContext;

    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
      root = null;
    }
    mountContainer.remove();
    document.body.innerHTML = '';
    delete document.documentElement.dataset.snowfall;
    delete document.documentElement.dataset.snowfallLayer;
    HTMLCanvasElement.prototype.getContext = origGetContext;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('detects Account, Profile, Auth, and Account Sheet Shadow DOM classes while leaving Home/Blog unsuppressed', () => {
    const lynxView = document.createElement('lynx-view');
    document.body.appendChild(lynxView);
    const sr = lynxView.attachShadow({ mode: 'open' });

    const home = document.createElement('div');
    home.className = 'home-screen';
    sr.appendChild(home);

    expect(detectShadowAccountSurfaceActive(lynxView as unknown as LynxViewElement)).toBe(false);
    expect(detectShadowChatSurfaceActive(lynxView as unknown as LynxViewElement)).toBe(false);
    expect(detectShadowSnowfallSuppressedSurface(lynxView as unknown as LynxViewElement)).toBe(
      false,
    );
    expect(detectDocumentSnowfallSuppressedSurface(document)).toBe(false);

    const accountClasses = [
      'account-hub',
      'account-screen',
      'profile-screen',
      'auth-screen',
      'account-sheet-overlay',
      'account-sheet-backdrop',
      'account-sheet',
      'account-hero-card',
      'auth-card',
    ];

    for (const cls of accountClasses) {
      const node = document.createElement('div');
      node.className = cls;
      sr.appendChild(node);
      expect(detectShadowAccountSurfaceActive(lynxView as unknown as LynxViewElement)).toBe(true);
      expect(detectShadowSnowfallSuppressedSurface(lynxView as unknown as LynxViewElement)).toBe(
        true,
      );
      expect(detectDocumentSnowfallSuppressedSurface(document)).toBe(true);
      node.remove();
      expect(detectShadowAccountSurfaceActive(lynxView as unknown as LynxViewElement)).toBe(false);
      expect(detectDocumentSnowfallSuppressedSurface(document)).toBe(false);
    }

    // Blog post detail stays unsuppressed
    const postDetail = document.createElement('div');
    postDetail.className = 'post-detail-screen';
    sr.appendChild(postDetail);
    expect(detectShadowSnowfallSuppressedSurface(lynxView as unknown as LynxViewElement)).toBe(
      false,
    );
    postDetail.remove();

    // Chat thread remains suppressed
    const chatThread = document.createElement('div');
    chatThread.className = 'chat-thread-shell';
    sr.appendChild(chatThread);
    expect(detectShadowChatSurfaceActive(lynxView as unknown as LynxViewElement)).toBe(true);
    expect(detectShadowSnowfallSuppressedSurface(lynxView as unknown as LynxViewElement)).toBe(
      true,
    );
  });

  it('suppresses snowfall via surface.setSnowfallSuppressed and chat.setSurfaceState with zero permanent Shadow DOM MutationObservers', async () => {
    const mutationObserverCtorSpy = vi.spyOn(globalThis, 'MutationObserver');
    let latestHost: ReturnType<typeof useLynxHostBridge> | null = null;
    const lynxEl = document.createElement('lynx-view') as unknown as LynxViewElement;
    const sr = (lynxEl as unknown as HTMLElement).attachShadow({ mode: 'open' });
    const homeEl = document.createElement('div');
    homeEl.className = 'home-screen';
    sr.appendChild(homeEl);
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
        onCanGoBackChange: () => {},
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

    expect(latestHost).not.toBeNull();
    // Zero permanent Shadow DOM MutationObservers created by useLynxHostBridge
    expect(mutationObserverCtorSpy).not.toHaveBeenCalled();

    // 1. On Home/Blog: snowfall is active (not suppressed)
    expect(latestHost!.snowfallSuppressed).toBe(false);
    expect(document.documentElement.dataset.snowfall).toBe('on');
    expect(document.documentElement.dataset.snowfallLayer).toBe('ambient');

    const callBridge = (name: string, data: Record<string, unknown>) =>
      lynxEl.onNativeModulesCall?.(name, data, 'bridge');

    // 2. Single-shot app.ready check catches an already-mounted Account surface before bridge call
    const accountHub = document.createElement('div');
    accountHub.className = 'account-hub profile-screen';
    sr.appendChild(accountHub);
    act(() => {
      callBridge('app.ready', {});
    });
    expect(latestHost!.snowfallSuppressed).toBe(true);
    expect(document.documentElement.dataset.snowfallLayer).toBe('behind');
    accountHub.remove();

    // 3. Explicit bridge signal suppresses snowfall on Account/Auth
    act(() => {
      expect(
        callBridge('surface.setSnowfallSuppressed', { suppressed: true, surface: 'account' }),
      ).toEqual({ ok: true, suppressed: true });
    });
    expect(latestHost!.snowfallSuppressed).toBe(true);
    expect(document.documentElement.dataset.snowfallLayer).toBe('behind');

    // 4. Clearing chat surface state on route transition MUST NOT clobber Account suppression
    act(() => {
      callBridge('chat.setSurfaceState', { inChatThread: false, trayOpen: false });
    });
    expect(latestHost!.snowfallSuppressed).toBe(true);

    // 5. Leaving Account/Auth back to Home/Blog restores snowfall
    act(() => {
      expect(
        callBridge('surface.setSnowfallSuppressed', { suppressed: false, surface: 'account' }),
      ).toEqual({ ok: true, suppressed: false });
    });
    expect(latestHost!.snowfallSuppressed).toBe(false);
    expect(document.documentElement.dataset.snowfallLayer).toBe('ambient');

    // 6. Chat thread suppression stays independent of surface.setSnowfallSuppressed(false)
    act(() => {
      callBridge('chat.setSurfaceState', { inChatThread: true, trayOpen: false });
    });
    expect(latestHost!.snowfallSuppressed).toBe(true);
    act(() => {
      callBridge('surface.setSnowfallSuppressed', { suppressed: false, surface: 'account' });
    });
    expect(latestHost!.snowfallSuppressed).toBe(true);
    act(() => {
      callBridge('chat.setSurfaceState', { inChatThread: false, trayOpen: false });
    });
    expect(latestHost!.snowfallSuppressed).toBe(false);

    // 7. chat.setSurfaceState optional accountSurfaceActive flag also toggles suppression
    act(() => {
      callBridge('chat.setSurfaceState', {
        inChatThread: false,
        trayOpen: false,
        accountSurfaceActive: true,
      });
    });
    expect(latestHost!.snowfallSuppressed).toBe(true);
    act(() => {
      callBridge('chat.setSurfaceState', {
        inChatThread: false,
        trayOpen: false,
        accountSurfaceActive: false,
      });
    });
    expect(latestHost!.snowfallSuppressed).toBe(false);
    expect(mutationObserverCtorSpy).not.toHaveBeenCalled();
  });

  it('renders WinterSnowfallOverlay canvas on Home/Blog, honors suppressed prop + single-shot mount guard, and creates zero MutationObservers', async () => {
    const mutationObserverCtorSpy = vi.spyOn(globalThis, 'MutationObserver');
    const lynxEl = document.createElement('lynx-view');
    const sr = lynxEl.attachShadow({ mode: 'open' });
    const homeEl = document.createElement('div');
    homeEl.className = 'home-screen';
    sr.appendChild(homeEl);
    document.body.appendChild(lynxEl);

    // Home/Blog during winter season -> canvas renders cleanly with zero MutationObservers
    act(() => {
      root!.render(<WinterSnowfallOverlay enabled={true} theme="dark" suppressed={false} />);
    });
    await flushMicrotasks();

    let canvas = mountContainer.querySelector('canvas.winter-snowfall-canvas');
    expect(canvas).not.toBeNull();
    expect(canvas?.getAttribute('data-snowfall-layer')).toBe('ambient');
    expect(document.documentElement.dataset.snowfall).toBe('on');
    expect(document.documentElement.dataset.snowfallLayer).toBe('ambient');
    expect(mutationObserverCtorSpy).not.toHaveBeenCalled();

    // Explicit suppressed={true} -> zero canvas painted
    act(() => {
      root!.render(<WinterSnowfallOverlay enabled={true} theme="dark" suppressed={true} />);
    });
    expect(mountContainer.querySelector('canvas')).toBeNull();
    expect(document.documentElement.dataset.snowfallLayer).toBe('behind');

    // Re-enable on Home/Blog -> canvas returns cleanly
    act(() => {
      root!.render(<WinterSnowfallOverlay enabled={true} theme="light" suppressed={false} />);
    });
    canvas = mountContainer.querySelector('canvas.winter-snowfall-canvas');
    expect(canvas).not.toBeNull();
    expect(canvas?.getAttribute('data-snowfall-theme')).toBe('light');
    expect(document.documentElement.dataset.snowfallLayer).toBe('ambient');

    // Single-shot mount guard: if .auth-screen is already present in Shadow DOM when mounted,
    // zero canvas paints even if caller forgot suppressed={true}
    const authEl = document.createElement('div');
    authEl.className = 'auth-screen';
    sr.appendChild(authEl);
    act(() => {
      root!.render(<WinterSnowfallOverlay enabled={true} theme="dark" suppressed={true} />);
    });
    act(() => {
      root!.render(<WinterSnowfallOverlay enabled={true} theme="dark" suppressed={false} />);
    });
    expect(mountContainer.querySelector('canvas')).toBeNull();
    expect(document.documentElement.dataset.snowfallLayer).toBe('behind');
    expect(mutationObserverCtorSpy).not.toHaveBeenCalled();
  });

  it('does not render WinterSnowfallOverlay outside Dec 10 - Jan 6 even on Home/Blog', async () => {
    vi.setSystemTime(new Date(2026, 6, 15, 12, 0, 0));

    act(() => {
      root!.render(<WinterSnowfallOverlay enabled={true} theme="dark" suppressed={false} />);
    });
    await flushMicrotasks();

    expect(mountContainer.querySelector('canvas')).toBeNull();
    expect(document.documentElement.dataset.snowfall).toBe('off');
  });
});
