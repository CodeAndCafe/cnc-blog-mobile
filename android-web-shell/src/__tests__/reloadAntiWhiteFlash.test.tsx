import fs from 'node:fs';
import path from 'node:path';
import { act, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { LynxViewElement } from '@lynx-js/web-core/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyDocumentTheme,
  PRESET_CANVAS,
} from '../shell/themeSurface';
import type { KeyboardMetricsSnapshot, ShellState, ThemePresetId } from '../shell/shellTypes';
import {
  useAndroidBootLifecycle,
  type BootPendingQueues,
} from '../shell/useAndroidBootLifecycle';
import { dismissPreviewBootCurtain } from '../../../web-preview/src/preview/previewBoot';
import { PreviewBootCurtain } from '../../../web-preview/src/preview/PreviewBootCurtain';
import { usePreviewBoot } from '../../../web-preview/src/preview/usePreviewBoot';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const MOBILE_ROOT = path.resolve(__dirname, '../../..');
const ANDROID_INDEX_HTML = fs.readFileSync(
  path.join(MOBILE_ROOT, 'android-web-shell/index.html'),
  'utf8',
);
const PREVIEW_INDEX_HTML = fs.readFileSync(
  path.join(MOBILE_ROOT, 'web-preview/index.html'),
  'utf8',
);

function extractInlineBootScript(html: string): string {
  const match = html.match(/<script>([\s\S]*?)<\/script>/);
  if (!match) {
    throw new Error('Inline pre-paint boot script not found');
  }
  return match[1];
}

function mockMatchMedia(prefersDark: boolean, prefersReducedMotion = false): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => ({
      matches: query.includes('prefers-color-scheme: dark')
        ? prefersDark
        : query.includes('prefers-reduced-motion: reduce')
          ? prefersReducedMotion
          : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
    })),
  });
}

function hexToRgbString(hex: string): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgb(${r}, ${g}, ${b})`;
}

function createEmptyQueues(): BootPendingQueues {
  return {
    pendingOpenConversationRef: { current: null },
    pendingCloseChatThreadRef: { current: false },
    pendingCloseChatThreadConvIdRef: { current: null },
    pendingBubbleStatusRef: { current: null },
    pendingActiveBubblesRef: { current: null },
    pendingForegroundStateRef: { current: null },
  };
}

function createEmptyKeyboardMetrics(): KeyboardMetricsSnapshot {
  return {
    heightDp: 0,
    liveHeightDp: 0,
    visible: false,
    animating: false,
    progress: 0,
    measured: false,
  };
}

function populateRenderedLynxShadow(lynxEl: HTMLElement, withChildren = true): ShadowRoot {
  const sr = lynxEl.shadowRoot ?? lynxEl.attachShadow({ mode: 'open' });
  sr.innerHTML = '';
  const style = document.createElement('style');
  style.textContent = `.app-shell { background-color: var(--canvas-bg); ${'/* pad */'.repeat(18)} }`;
  const shell = document.createElement('div');
  shell.className = 'app-shell';
  shell.getBoundingClientRect = () =>
    ({
      width: 390,
      height: 844,
      top: 0,
      left: 0,
      bottom: 844,
      right: 390,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  if (withChildren) {
    const main = document.createElement('div');
    main.className = 'app-main';
    main.textContent = 'Code & Cafe';
    shell.appendChild(main);
  }
  sr.appendChild(style);
  sr.appendChild(shell);
  return sr;
}

describe('Anti-white-flash boot and reload lifecycle (android-web-shell & web-preview)', () => {
  let mountContainer: HTMLDivElement;
  let root: Root | null = null;
  let metaThemeColor: HTMLMetaElement;

  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    delete (window as unknown as Record<string, unknown>).AndroidBridge;
    document.documentElement.removeAttribute('style');
    delete document.documentElement.dataset.bootTheme;
    delete document.documentElement.dataset.bootPreset;
    delete document.documentElement.dataset.nativeSplash;
    document.body.removeAttribute('style');

    metaThemeColor = document.createElement('meta');
    metaThemeColor.setAttribute('name', 'theme-color');
    metaThemeColor.setAttribute('content', '#07080c');
    document.head.appendChild(metaThemeColor);

    mountContainer = document.createElement('div');
    document.body.appendChild(mountContainer);
    root = createRoot(mountContainer);

    mockMatchMedia(true, false);
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
      root = null;
    }
    mountContainer.remove();
    metaThemeColor.remove();
    document.body.innerHTML = '';
    delete (window as unknown as Record<string, unknown>).AndroidBridge;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('paints exact persisted theme canvas before first paint across Light, Dark, and all 14 presets in both index.html files', () => {
    const androidBootScript = extractInlineBootScript(ANDROID_INDEX_HTML);
    const previewBootScript = extractInlineBootScript(PREVIEW_INDEX_HTML);
    const presetIds = Object.keys(PRESET_CANVAS) as ThemePresetId[];
    expect(presetIds).toHaveLength(14);

    for (const [shellName, script] of [
      ['android-web-shell', androidBootScript],
      ['web-preview', previewBootScript],
    ] as const) {
      for (const presetId of presetIds) {
        const expected = PRESET_CANVAS[presetId];
        for (const mode of ['light', 'dark'] as const) {
          document.documentElement.removeAttribute('style');
          delete document.documentElement.dataset.bootTheme;
          delete document.documentElement.dataset.bootPreset;
          window.localStorage.setItem('codeandcafe_mobile_theme', mode);
          window.localStorage.setItem('codeandcafe_mobile_themePreset', presetId);
          mockMatchMedia(mode === 'light');

          // Execute exact synchronous <head> pre-paint script
          new Function(script)();

          const expectedBg = mode === 'light' ? expected.light : expected.dark;
          const expectedFg = mode === 'light' ? expected.fgLight : expected.fgDark;

          expect(document.documentElement.dataset.bootTheme, `${shellName} ${presetId} ${mode}`).toBe(
            mode,
          );
          expect(
            document.documentElement.dataset.bootPreset,
            `${shellName} ${presetId} ${mode}`,
          ).toBe(presetId);
          expect(document.documentElement.style.colorScheme).toBe(mode);
          expect(document.documentElement.style.getPropertyValue('--boot-bg')).toBe(expectedBg);
          expect(document.documentElement.style.getPropertyValue('--boot-fg')).toBe(expectedFg);
          expect(document.documentElement.style.backgroundColor).toBe(hexToRgbString(expectedBg));
          expect(metaThemeColor.getAttribute('content')).toBe(expectedBg);
        }
      }
    }
  });

  it('never hides #cnc-boot-splash on Android reload when AndroidBridge reports native splash is not visible', () => {
    const androidBootScript = extractInlineBootScript(ANDROID_INDEX_HTML);
    let splashCurrentlyVisible = true;
    (window as unknown as Record<string, unknown>).AndroidBridge = {
      getInitialPropsJson: () =>
        JSON.stringify({
          theme: 'dark',
          themePreference: 'dark',
          themePreset: 'dracula',
          systemTheme: 'dark',
          nativeSplash: true,
        }),
      isNativeSplashVisible: () => splashCurrentlyVisible,
    };

    // Case 1: Initial cold boot with active native splash -> suppress duplicate web splash
    new Function(androidBootScript)();
    expect(document.documentElement.dataset.nativeSplash).toBe('1');
    expect(document.documentElement.style.getPropertyValue('--boot-bg')).toBe('#21222c');

    // Case 2: Reload after native splash already dismissed -> keep web splash visible!
    delete document.documentElement.dataset.nativeSplash;
    splashCurrentlyVisible = false;
    new Function(androidBootScript)();
    expect(document.documentElement.dataset.nativeSplash).toBeUndefined();
    expect(document.documentElement.style.getPropertyValue('--boot-bg')).toBe('#21222c');
  });

  it('syncs document theme attributes, colorScheme, body bg, and meta theme-color via applyDocumentTheme', () => {
    applyDocumentTheme('light', 'solarized');
    expect(document.documentElement.dataset.bootTheme).toBe('light');
    expect(document.documentElement.dataset.bootPreset).toBe('solarized');
    expect(document.documentElement.style.colorScheme).toBe('light');
    expect(document.documentElement.style.getPropertyValue('--boot-bg')).toBe('#fdf6e3');
    expect(document.body.style.backgroundColor).toBe(hexToRgbString('#fdf6e3'));
    expect(metaThemeColor.getAttribute('content')).toBe('#fdf6e3');

    applyDocumentTheme('dark', 'tokyo-night');
    expect(document.documentElement.dataset.bootTheme).toBe('dark');
    expect(document.documentElement.dataset.bootPreset).toBe('tokyo-night');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(document.documentElement.style.getPropertyValue('--boot-bg')).toBe('#1a1b26');
    expect(document.body.style.backgroundColor).toBe(hexToRgbString('#1a1b26'));
    expect(metaThemeColor.getAttribute('content')).toBe('#1a1b26');
  });

  it('holds android-web-shell splash across slow bundle (>2.6s) and mounts overlay on reloadKey > 0 even when nativeSplash=true', () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    const lynxEl = document.createElement('lynx-view') as unknown as LynxViewElement;
    // Empty shadowRoot connected immediately (simulates Slow 4G before bundle parses)
    (lynxEl as unknown as HTMLElement).attachShadow({ mode: 'open' });
    (lynxEl as unknown as Record<string, unknown>).sendGlobalEvent = vi.fn();
    document.body.appendChild(lynxEl as unknown as HTMLElement);

    let latestState: ShellState = 'loading';
    let latestOverlayMounted = false;
    let triggerReload: (() => void) | null = null;
    let triggerBtsReady: (() => void) | null = null;
    const notifyNativeReady = vi.fn();

    const checkShadowStyles = (sr: ShadowRoot) => sr.querySelectorAll('style').length > 0;
    const noopSafeArea = () => {};

    function Harness({ nativeSplash }: { nativeSplash: boolean }) {
      const [reloadKey, setReloadKey] = useState(0);
      const [shellState, setShellState] = useState<ShellState>('loading');
      const [overlayMounted, setOverlayMounted] = useState(false);
      const [, setErrorMessage] = useState('');

      const lynxViewRef = useRef<LynxViewElement | null>(lynxEl);
      const lynxReadyRef = useRef(false);
      const btsReadyRef = useRef(false);
      const callReadyRef = useRef(false);
      const checkReadyRef = useRef<(() => void) | null>(null);
      const onSafeAreaUpdatedDuringBootRef = useRef<(() => void) | null>(null);
      const safeAreaRef = useRef({ safeAreaTop: 0, safeAreaBottom: 0 });
      const keyboardMetricsRef = useRef(createEmptyKeyboardMetrics());
      const imeInsetsRef = useRef({ imeBottom: 0, imeVisible: false });
      const maxViewportHeightRef = useRef(844);
      const lastViewportHeightRef = useRef(844);
      const lastViewportWidthRef = useRef(390);
      const queuesRef = useRef(createEmptyQueues());

      latestState = shellState;
      latestOverlayMounted = overlayMounted;
      triggerReload = () => setReloadKey((prev) => prev + 1);
      triggerBtsReady = () => {
        btsReadyRef.current = true;
        checkReadyRef.current?.();
      };

      useAndroidBootLifecycle({
        reloadKey,
        nativeSplash,
        lynxViewRef,
        lynxReadyRef,
        btsReadyRef,
        callReadyRef,
        checkReadyRef,
        onSafeAreaUpdatedDuringBootRef,
        safeAreaRef,
        keyboardMetricsRef,
        imeInsetsRef,
        maxViewportHeightRef,
        lastViewportHeightRef,
        lastViewportWidthRef,
        queues: queuesRef.current,
        setSafeAreaInsets: noopSafeArea,
        setShellState,
        setOverlayMounted,
        setErrorMessage,
        hasShadowCompiledStyles: checkShadowStyles,
        notifyNativeHostReady: notifyNativeReady,
      });

      return null;
    }

    act(() => {
      root!.render(<Harness nativeSplash={true} />);
    });

    // At 3500ms (> old 2600ms premature fallbackTimer) with empty shadowRoot: MUST stay loading!
    act(() => {
      vi.advanceTimersByTime(3500);
    });
    expect(latestState).toBe('loading');
    expect(notifyNativeReady).not.toHaveBeenCalled();

    // Even if an empty .app-shell wrapper mounts before children hydrate, MUST stay loading!
    act(() => {
      populateRenderedLynxShadow(lynxEl as unknown as HTMLElement, false);
      triggerBtsReady?.();
    });
    act(() => {
      while (rafCallbacks.length > 0) {
        const cb = rafCallbacks.shift();
        cb?.(performance.now());
      }
    });
    expect(latestState).toBe('loading');
    expect(notifyNativeReady).not.toHaveBeenCalled();

    // Now bundle finishes: shadow DOM renders compiled styles + .app-shell with children + app.ready fires
    act(() => {
      populateRenderedLynxShadow(lynxEl as unknown as HTMLElement, true);
      triggerBtsReady?.();
    });
    act(() => {
      // Flush double-rAF paint commit
      while (rafCallbacks.length > 0) {
        const cb = rafCallbacks.shift();
        cb?.(performance.now());
      }
    });
    expect(latestState).toBe('ready');
    expect(notifyNativeReady).toHaveBeenCalledTimes(1);

    // Trigger in-app reload (reloadKey = 1) while nativeSplash prop was true:
    // React splash overlay MUST mount because native splash was already dismissed!
    act(() => {
      triggerReload?.();
    });
    expect(latestState).toBe('loading');
    expect(latestOverlayMounted).toBe(true);
  });

  it('keeps web-preview boot curtain visible across HEAD 200 and Reload button until <lynx-view> commits painted frame', async () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(null, {
        status: 200,
        headers: { 'content-length': '204800' },
      }),
    );

    // Simulate static pre-paint curtain in web-preview/index.html
    const staticCurtain = document.createElement('div');
    staticCurtain.id = 'cnc-preview-boot-curtain';
    document.body.appendChild(staticCurtain);
    dismissPreviewBootCurtain();
    expect(document.getElementById('cnc-preview-boot-curtain')).toBeNull();

    const lynxEl = document.createElement('lynx-view') as unknown as LynxViewElement;
    (lynxEl as unknown as HTMLElement).attachShadow({ mode: 'open' });
    (lynxEl as unknown as Record<string, unknown>).sendGlobalEvent = vi.fn();
    document.body.appendChild(lynxEl as unknown as HTMLElement);

    let triggerBtsReady: (() => void) | null = null;
    let triggerReload: (() => void) | null = null;
    let latestStatus = 'loading';
    let latestViewportReady = false;

    function PreviewHarness() {
      const [reloadKey, setReloadKey] = useState(0);
      const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
      const [statusDetail, setStatusDetail] = useState('Loading...');
      const [viewportReady, setViewportReady] = useState(false);
      const [curtainMounted, setCurtainMounted] = useState(true);

      const lynxViewRef = useRef<LynxViewElement | null>(lynxEl);
      const lynxReadyRef = useRef(false);
      const btsReadyRef = useRef(false);
      const callReadyRef = useRef(false);
      const checkReadyRef = useRef<(() => void) | null>(null);
      const keyboardMetricsRef = useRef(createEmptyKeyboardMetrics());
      const maxViewportHeightRef = useRef(844);
      const lastViewportHeightRef = useRef(844);
      const lastViewportWidthRef = useRef(390);
      const queuesRef = useRef(createEmptyQueues());

      latestStatus = status;
      latestViewportReady = viewportReady;
      triggerBtsReady = () => {
        btsReadyRef.current = true;
        checkReadyRef.current?.();
      };
      triggerReload = () => {
        btsReadyRef.current = false;
        setViewportReady(false);
        setCurtainMounted(true);
        setStatus('loading');
        setReloadKey((k) => k + 1);
      };

      usePreviewBoot({
        reloadKey,
        lynxViewRef,
        lynxReadyRef,
        btsReadyRef,
        callReadyRef,
        checkReadyRef,
        keyboardMetricsRef,
        maxViewportHeightRef,
        lastViewportHeightRef,
        lastViewportWidthRef,
        queues: queuesRef.current,
        setStatus,
        setStatusDetail,
        setViewportReady,
        setCurtainMounted,
      });

      return (
        <PreviewBootCurtain
          status={status}
          curtainMounted={curtainMounted}
          viewportReady={viewportReady}
          activeTheme="dark"
          surfaceStyle={{ backgroundColor: '#07080c', color: '#f5f5f7' }}
          statusDetail={statusDetail}
          onReload={() => triggerReload?.()}
        />
      );
    }

    await act(async () => {
      root!.render(<PreviewHarness />);
      await Promise.resolve();
    });

    // Even though fetch HEAD returned 200 immediately, curtain MUST remain visible (not ready yet!)
    expect(latestStatus).toBe('loading');
    expect(latestViewportReady).toBe(false);
    expect(mountContainer.querySelector('.preview-viewport-curtain')).not.toBeNull();
    expect(mountContainer.querySelector('.preview-viewport-curtain--hidden')).toBeNull();

    // Even after 3000ms on slow network with empty shadowRoot, curtain stays visible!
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(latestViewportReady).toBe(false);

    // Paint shadow DOM + fire app.ready + flush double rAF
    act(() => {
      populateRenderedLynxShadow(lynxEl as unknown as HTMLElement);
      triggerBtsReady?.();
    });
    act(() => {
      while (rafCallbacks.length > 0) {
        const cb = rafCallbacks.shift();
        cb?.(performance.now());
      }
    });
    expect(latestStatus).toBe('ready');
    expect(latestViewportReady).toBe(true);
    expect(mountContainer.querySelector('.preview-viewport-curtain--hidden')).not.toBeNull();

    // After fade-out timeout, curtain unmounts cleanly
    act(() => {
      vi.advanceTimersByTime(220);
    });
    expect(mountContainer.querySelector('.preview-viewport-curtain')).toBeNull();

    // Simulate clicking Reload button: curtain mounts immediately in the same commit!
    (lynxEl.shadowRoot as ShadowRoot).innerHTML = '';
    act(() => {
      triggerReload?.();
    });
    expect(latestStatus).toBe('loading');
    expect(latestViewportReady).toBe(false);
    expect(mountContainer.querySelector('.preview-viewport-curtain')).not.toBeNull();
    expect(mountContainer.querySelector('.preview-viewport-curtain--hidden')).toBeNull();
  });
});
