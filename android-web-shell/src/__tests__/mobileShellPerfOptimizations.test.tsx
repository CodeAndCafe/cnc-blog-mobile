import fs from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInputCaretController } from '../input/inputCaretBridge';
import { readInitialGlobalProps } from '../shell/bootProps';
import { isFileBridgeModuleLoaded, lazySetUploadProgressListener } from '../shell/bridgeHelpers';
import { postCacheSet, readPreloadedPostListCache } from '../shell/storageAndCache';
import { WinterSnowfallOverlay } from '../winter/WinterSnowfallOverlay';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const MOBILE_ROOT = path.resolve(__dirname, '../../..');
const ANDROID_INDEX_HTML = fs.readFileSync(
  path.join(MOBILE_ROOT, 'android-web-shell/index.html'),
  'utf8',
);

function extractInlineBootScript(html: string): string {
  const match = html.match(/<script>([\s\S]*?)<\/script>/);
  if (!match) throw new Error('Inline pre-paint boot script not found');
  return match[1];
}

function createSpyCanvasContext() {
  const clearRect = vi.fn();
  const gradient = { addColorStop: vi.fn() };
  const ctx = {
    clearRect,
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
  return { ctx, clearRect };
}

describe('Mobile web-shell performance optimizations', () => {
  let mountContainer: HTMLDivElement;
  let root: Root | null = null;
  let origGetContext: typeof HTMLCanvasElement.prototype.getContext;

  beforeEach(() => {
    window.localStorage.clear();
    delete (window as unknown as Record<string, unknown>).AndroidBridge;
    window.__cncBootProps = null;
    window.__cncBootNativeSplashVisible = null;
    window.__cncPendingSafeArea = null;

    mountContainer = document.createElement('div');
    document.body.appendChild(mountContainer);
    root = createRoot(mountContainer);
    origGetContext = HTMLCanvasElement.prototype.getContext;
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
    delete (window as unknown as Record<string, unknown>).AndroidBridge;
    window.__cncBootProps = null;
    window.__cncBootNativeSplashVisible = null;
    window.__cncPendingSafeArea = null;
    HTMLCanvasElement.prototype.getContext = origGetContext;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('runs zero querySelectorAll("*") walks and attaches zero document pointer listeners outside chat composer', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const sr = host.attachShadow({ mode: 'open' });
    const home = document.createElement('div');
    home.className = 'home-screen';
    const card = document.createElement('div');
    card.className = 'post-card';
    home.appendChild(card);
    sr.appendChild(home);

    const shadowQsaSpy = vi.spyOn(sr, 'querySelectorAll');
    const docQsaSpy = vi.spyOn(document, 'querySelectorAll');
    const docAddListenerSpy = vi.spyOn(document, 'addEventListener');

    const controller = createInputCaretController({
      getRoot: () => host.shadowRoot,
      getShadowHost: () => host,
      initialActive: false,
    });
    controller.attach();

    try {
      // Outside chat: zero non-passive pointerdown or touch listeners registered on document
      const pointerAdds = docAddListenerSpy.mock.calls.filter(([type]) => type === 'pointerdown');
      expect(pointerAdds).toHaveLength(0);
      expect(controller.isSurfaceActive()).toBe(false);

      // Simulate 10 taps on Home post cards
      for (let i = 0; i < 10; i += 1) {
        card.dispatchEvent(new window.Event('pointerdown', { bubbles: true, cancelable: true, composed: true }));
        card.dispatchEvent(new window.Event('mousedown', { bubbles: true, cancelable: true, composed: true }));
        card.dispatchEvent(new window.Event('touchstart', { bubbles: true, composed: true }));
        card.dispatchEvent(new window.Event('mouseup', { bubbles: true, composed: true }));
        card.dispatchEvent(new window.Event('touchend', { bubbles: true, composed: true }));
        document.dispatchEvent(new window.Event('selectionchange'));
      }

      expect(shadowQsaSpy).not.toHaveBeenCalled();
      expect(docQsaSpy).not.toHaveBeenCalled();

      // Enter active chat thread with composer mounted -> direct selector + WeakRef cache, still 0 querySelectorAll('*')!
      const wrap = document.createElement('div');
      wrap.className = 'chat-composer-input-wrap';
      const inputHost = document.createElement('div');
      inputHost.id = 'chat-message-input';
      const inputShadow = inputHost.attachShadow({ mode: 'open' });
      const textarea = document.createElement('textarea');
      textarea.id = 'input';
      inputShadow.appendChild(textarea);
      wrap.appendChild(inputHost);
      const sendBtn = document.createElement('div');
      sendBtn.className = 'chat-composer-send-btn';
      sr.appendChild(wrap);
      sr.appendChild(sendBtn);

      controller.setSurfaceActive(true);
      expect(controller.isSurfaceActive()).toBe(true);

      for (let i = 0; i < 10; i += 1) {
        const sendTap = new window.Event('pointerdown', {
          bubbles: true,
          cancelable: true,
          composed: true,
        });
        sendBtn.dispatchEvent(sendTap);
        expect(sendTap.defaultPrevented).toBe(true);
      }
      expect(shadowQsaSpy).not.toHaveBeenCalled();
      expect(docQsaSpy).not.toHaveBeenCalled();

      // Leave chat thread -> document listeners detach immediately
      controller.setSurfaceActive(false);
      expect(controller.isSurfaceActive()).toBe(false);
      const afterLeaveTap = new window.Event('pointerdown', {
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      sendBtn.dispatchEvent(afterLeaveTap);
      expect(afterLeaveTap.defaultPrevented).toBe(false);
    } finally {
      controller.detach();
      host.remove();
    }
  });

  it('caches window.__cncBootProps once in index.html so readInitialGlobalProps makes zero duplicate AndroidBridge calls', () => {
    const getInitialPropsJson = vi.fn(() =>
      JSON.stringify({
        apiBaseUrl: 'https://api.codeandcafe.com',
        token: 'tok-abc',
        userId: 'usr-123',
        theme: 'dark',
        themePreference: 'dark',
        themePreset: 'tokyo-night',
        systemTheme: 'dark',
        locale: 'vi',
        safeAreaTop: 36,
        safeAreaBottom: 24,
        nativeSplash: true,
        keyboardHeightDp: 290,
        keyboardVisible: false,
        isBubble: false,
        bubblesSupported: true,
        notificationsEnabled: true,
        bubblesAllowed: true,
        bubblePreference: 'all',
        globalBubblesEnabled: true,
        permissionGranted: true,
        bubblesEnabled: true,
        systemBubbleEnabled: true,
        serviceRunning: false,
        activeBubbleIds: [],
      }),
    );
    const isNativeSplashVisible = vi.fn(() => true);
    const getSafeAreaInsetsJson = vi.fn(() => '{"safeAreaTop":36,"safeAreaBottom":24}');
    const getBubbleStatus = vi.fn(() => '{}');
    const getActiveBubbleIds = vi.fn(() => '[]');
    const getKeyboardHeightDp = vi.fn(() => 290);
    const getLiveKeyboardHeightDp = vi.fn(() => 0);
    const isKeyboardVisible = vi.fn(() => false);

    (window as unknown as Record<string, unknown>).AndroidBridge = {
      getInitialPropsJson,
      isNativeSplashVisible,
      getSafeAreaInsetsJson,
      getBubbleStatus,
      getActiveBubbleIds,
      getKeyboardHeightDp,
      getLiveKeyboardHeightDp,
      isKeyboardVisible,
    };

    // 1. Run index.html inline boot script -> calls getInitialPropsJson once + populates window.__cncBootProps
    new Function(extractInlineBootScript(ANDROID_INDEX_HTML))();
    expect(getInitialPropsJson).toHaveBeenCalledTimes(1);
    expect(isNativeSplashVisible).toHaveBeenCalledTimes(1);
    expect(window.__cncBootProps).toBeTruthy();

    // 2. React boot reads props -> ZERO duplicate bridge calls!
    const props = readInitialGlobalProps();
    expect(props.token).toBe('tok-abc');
    expect(props.userId).toBe('usr-123');
    expect(props.themePreset).toBe('tokyo-night');
    expect(props.safeAreaTop).toBe(36);
    expect(props.safeAreaBottom).toBe(24);
    expect(props.nativeSplash).toBe(true);
    expect(props.keyboardHeightDp).toBe(290);

    expect(getInitialPropsJson).toHaveBeenCalledTimes(1);
    expect(isNativeSplashVisible).toHaveBeenCalledTimes(1);
    expect(getSafeAreaInsetsJson).toHaveBeenCalledTimes(0);
    expect(getBubbleStatus).toHaveBeenCalledTimes(0);
    expect(getActiveBubbleIds).toHaveBeenCalledTimes(0);
    expect(getKeyboardHeightDp).toHaveBeenCalledTimes(0);
    expect(getLiveKeyboardHeightDp).toHaveBeenCalledTimes(0);
    expect(isKeyboardVisible).toHaveBeenCalledTimes(0);

    // 3. Subsequent reload consumes fresh props because window.__cncBootProps was cleared on first read
    expect(window.__cncBootProps).toBeNull();
    readInitialGlobalProps();
    expect(getInitialPropsJson).toHaveBeenCalledTimes(2);
  });

  it('returns parsed object from readPreloadedPostListCache without redundant JSON.stringify and keeps fileBridgeHelper lazy on listener registration', () => {
    const savedAt = Date.now() - 5_000;
    const apiBase = 'https://api.codeandcafe.com';
    // Match fnv1aHash scope key built inside readPreloadedPostListCache
    const expectedKeyProbe = (() => {
      let h = 0x811c9dc5;
      for (let i = 0; i < apiBase.length; i += 1) {
        h ^= apiBase.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
      }
      return `list_${(h >>> 0).toString(36)}_anon_1_6`;
    })();

    postCacheSet(
      expectedKeyProbe,
      JSON.stringify({
        v: 1,
        savedAt,
        data: { posts: [{ id: 'p1', title: 'Fast Boot' }], totalPosts: 1, totalPage: 1, currentPage: 1 },
      }),
    );

    const preloaded = readPreloadedPostListCache(apiBase, undefined);
    expect(preloaded).toBeDefined();
    expect(typeof preloaded).toBe('object');
    expect(preloaded?.persistKey).toBe(expectedKeyProbe);
    expect(preloaded?.data.posts).toHaveLength(1);

    // Registering upload progress listener at shell mount MUST NOT trigger dynamic import of fileBridgeHelper
    lazySetUploadProgressListener(() => {});
    expect(isFileBridgeModuleLoaded()).toBe(false);
    lazySetUploadProgressListener(null);
    expect(isFileBridgeModuleLoaded()).toBe(false);
  });

  it('throttles WinterSnowfallOverlay canvas to 30fps and pauses during touch/scroll momentum', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 24, 12, 0, 0));

    const { ctx, clearRect } = createSpyCanvasContext();
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ctx) as unknown as typeof HTMLCanvasElement.prototype.getContext;

    const rafQueue: Array<{ id: number; cb: FrameRequestCallback }> = [];
    let nextRafId = 1;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = nextRafId;
      nextRafId += 1;
      rafQueue.push({ id, cb });
      return id;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      const idx = rafQueue.findIndex((item) => item.id === id);
      if (idx >= 0) rafQueue.splice(idx, 1);
    });

    act(() => {
      root!.render(<WinterSnowfallOverlay enabled={true} theme="dark" suppressed={false} />);
    });

    // Simulate 7 sequential 60Hz ticks (0..100ms at 16.67ms intervals)
    const ticks = [0, 16.67, 33.34, 50.01, 66.68, 83.35, 100.02];
    for (const ts of ticks) {
      const next = rafQueue.shift();
      expect(next).toBeDefined();
      next!.cb(ts);
    }
    // 30fps throttle: draws at 0, 33.34, 66.68, 100.02 (4 draws, skipping 16.67, 50.01, 83.35)
    expect(clearRect).toHaveBeenCalledTimes(4);

    // Touch start pauses animation immediately (cancels pending rAF)
    window.dispatchEvent(new window.Event('touchstart'));
    expect(rafQueue).toHaveLength(0);

    // Touch end stays paused through momentum window (< 240ms), then resumes
    window.dispatchEvent(new window.Event('touchend'));
    vi.advanceTimersByTime(150);
    expect(rafQueue).toHaveLength(0);
    vi.advanceTimersByTime(120);
    expect(rafQueue.length).toBeGreaterThan(0);

    // Scroll pauses immediately and resumes after 160ms
    window.dispatchEvent(new window.Event('scroll'));
    expect(rafQueue).toHaveLength(0);
    vi.advanceTimersByTime(180);
    expect(rafQueue.length).toBeGreaterThan(0);

    // Opening soft keyboard pauses snowfall immediately and skips height-shrink canvas reallocations
    const canvas = mountContainer.querySelector('canvas.winter-snowfall-canvas') as HTMLCanvasElement;
    const initialCanvasHeight = canvas.height;
    window.dispatchEvent(
      new CustomEvent('cnc-keyboard-metrics', {
        detail: { heightDp: 300, liveHeightDp: 300, visible: true, animating: false, measured: true },
      }),
    );
    expect(rafQueue).toHaveLength(0);
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 520 });
    window.dispatchEvent(new window.Event('resize'));
    expect(canvas.height).toBe(initialCanvasHeight);

    // Closing soft keyboard resumes snowfall cleanly after the 320ms IME transition cooldown
    window.dispatchEvent(
      new CustomEvent('cnc-keyboard-metrics', {
        detail: { heightDp: 300, liveHeightDp: 0, visible: false, animating: false, measured: true },
      }),
    );
    vi.advanceTimersByTime(200);
    expect(rafQueue).toHaveLength(0);
    vi.advanceTimersByTime(160);
    expect(rafQueue.length).toBeGreaterThan(0);
  });
});
