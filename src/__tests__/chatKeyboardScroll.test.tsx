import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '@testing-library/jest-dom/vitest';
import { useEffect } from '@lynx-js/react';
import { act, createEvent, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setApiBaseUrl, setAuthToken } from '../api/client';
import { ChatScreen } from '../screens/ChatScreen';
import { AppProvider, useApp } from '../store/AppContext';
import type { IChatConversation, IChatMessage, IUserProfile } from '../types/models';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

const SELF_USER_ID = '550e8400-e29b-41d4-a716-446655440007';
const PEER_USER_ID = '550e8400-e29b-41d4-a716-446655440209';
const CONV_ID = 'c0c0a111-0001-4000-8000-000000000301';

const MOCK_SELF_PROFILE: IUserProfile = {
  id: SELF_USER_ID,
  username: 'hieulm',
  fullName: 'Hiếu Lương Minh',
  email: 'hieulm@cnc.dev',
};

const MOCK_CONVERSATION: IChatConversation = {
  id: CONV_ID,
  kind: 'direct',
  title: 'Minh Nguyễn',
  peerUser: {
    id: PEER_USER_ID,
    username: 'minhnguyen',
    fullName: 'Minh Nguyễn',
    avatarUrl: '',
  },
  members: [
    {
      id: SELF_USER_ID,
      username: 'hieulm',
      fullName: 'Hiếu Lương Minh',
      avatarUrl: '',
      role: 'member',
    },
    {
      id: PEER_USER_ID,
      username: 'minhnguyen',
      fullName: 'Minh Nguyễn',
      avatarUrl: '',
      role: 'member',
    },
  ],
  memberCount: 2,
  unreadCount: 0,
  lastMessagePreview: 'Latest message #25',
  lastMessageAt: '2026-12-13T08:25:00.000Z',
  createdAt: '2026-12-13T08:00:00.000Z',
  updatedAt: '2026-12-13T08:25:00.000Z',
};

function buildMockMessages(count = 25): IChatMessage[] {
  return Array.from({ length: count }, (_, idx) => {
    const n = idx + 1;
    const isSelf = n % 2 === 0;
    const minute = String(n).padStart(2, '0');
    return {
      id: `msg-${String(n).padStart(2, '0')}`,
      conversationId: CONV_ID,
      sender: isSelf
        ? {
            id: SELF_USER_ID,
            username: 'hieulm',
            fullName: 'Hiếu Lương Minh',
            avatarUrl: '',
          }
        : {
            id: PEER_USER_ID,
            username: 'minhnguyen',
            fullName: 'Minh Nguyễn',
            avatarUrl: '',
          },
      content: n === count ? `Latest message #${n}` : `Message line #${n}`,
      sharedPost: null,
      createdAt: `2026-12-13T08:${minute}:00.000Z`,
    };
  });
}

interface MockScrollMetricsController {
  setMetrics: (patch: { scrollTop?: number; scrollHeight?: number; clientHeight?: number }) => void;
  getScrollTop: () => number;
}

function attachScrollMetrics(
  el: Element,
  initial: { scrollTop: number; scrollHeight: number; clientHeight: number },
): MockScrollMetricsController {
  const state = { ...initial };
  Object.defineProperty(el, 'scrollTop', {
    configurable: true,
    get: () => state.scrollTop,
    set: (v: number) => {
      state.scrollTop = Number(v);
    },
  });
  Object.defineProperty(el, 'scrollHeight', {
    configurable: true,
    get: () => state.scrollHeight,
  });
  Object.defineProperty(el, 'clientHeight', {
    configurable: true,
    get: () => state.clientHeight,
  });

  return {
    setMetrics: (patch) => {
      if (patch.scrollTop !== undefined) state.scrollTop = patch.scrollTop;
      if (patch.scrollHeight !== undefined) state.scrollHeight = patch.scrollHeight;
      if (patch.clientHeight !== undefined) state.clientHeight = patch.clientHeight;
    },
    getScrollTop: () => state.scrollTop,
  };
}

interface MockVisualViewportController {
  setHeight: (nextHeight: number) => void;
  dispatchResize: () => void;
}

function installMockVisualViewport(initialHeight: number): MockVisualViewportController {
  let height = initialHeight;
  const listeners = new Set<() => void>();
  const mockVv = {
    get height() {
      return height;
    },
    addEventListener: (event: string, listener: () => void) => {
      if (event === 'resize') {
        listeners.add(listener);
      }
    },
    removeEventListener: (event: string, listener: () => void) => {
      if (event === 'resize') {
        listeners.delete(listener);
      }
    },
  };
  Object.defineProperty(window, 'visualViewport', {
    configurable: true,
    writable: true,
    value: mockVv,
  });
  return {
    setHeight: (nextHeight: number) => {
      height = nextHeight;
    },
    dispatchResize: () => {
      for (const fn of Array.from(listeners)) {
        fn();
      }
    },
  };
}

interface MockResizeObserverController {
  trigger: (height: number) => void;
  observedCount: () => number;
}

function installMockResizeObserver(): MockResizeObserverController {
  const observers: Array<{
    cb: (entries: Array<{ target: Element; contentRect: { height: number } }>) => void;
    targets: Set<Element>;
  }> = [];

  class MockResizeObserver {
    private record: {
      cb: (entries: Array<{ target: Element; contentRect: { height: number } }>) => void;
      targets: Set<Element>;
    };

    constructor(
      cb: (entries: Array<{ target: Element; contentRect: { height: number } }>) => void,
    ) {
      this.record = { cb, targets: new Set() };
      observers.push(this.record);
    }

    observe(target: Element) {
      this.record.targets.add(target);
    }

    unobserve(target: Element) {
      this.record.targets.delete(target);
    }

    disconnect() {
      this.record.targets.clear();
    }
  }

  (globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver = MockResizeObserver;

  return {
    trigger: (height: number) => {
      for (const obs of observers) {
        if (obs.targets.size > 0) {
          const entries = Array.from(obs.targets).map((target) => ({
            target,
            contentRect: { height },
          }));
          obs.cb(entries);
        }
      }
    },
    observedCount: () => observers.reduce((acc, obs) => acc + obs.targets.size, 0),
  };
}

function triggerLynxBindEvent(el: Element, eventName: string, detail: Record<string, unknown>): void {
  const evt = createEvent(`bindEvent:${eventName}`, el, {});
  Object.assign(evt, { detail });
  act(() => {
    el.dispatchEvent(evt);
  });
}

function triggerLynxInput(el: Element, value: string): void {
  triggerLynxBindEvent(el, 'input', { value });
}

function triggerLynxFocus(el: Element): void {
  const evt = createEvent('bindEvent:focus', el, {});
  act(() => {
    el.dispatchEvent(evt);
  });
}

function SignedInChatHarness({ conversationId }: { conversationId: string }) {
  const { auth } = useApp();
  useEffect(() => {
    if (!auth.isLoggedIn) {
      auth.setSession('chat-ime-jwt-token', SELF_USER_ID, MOCK_SELF_PROFILE);
    }
  }, [auth]);
  return <ChatScreen initialConversationId={conversationId} />;
}

describe('Mobile Chat Keyboard Scroll UX', () => {
  const originalFetch = globalThis.fetch;
  const originalResizeObserver = (globalThis as unknown as { ResizeObserver?: unknown })
    .ResizeObserver;
  const originalVisualViewportDescriptor = Object.getOwnPropertyDescriptor(
    window,
    'visualViewport',
  );
  const originalInnerHeightDescriptor = Object.getOwnPropertyDescriptor(window, 'innerHeight');

  const getLynxObj = () =>
    ((globalThis as unknown as { lynx?: Record<string, unknown> }).lynx ??
      ((globalThis as unknown as { lynx?: Record<string, unknown> }).lynx = {}));

  let prevCreateSelectorQuery: unknown;
  let scrollToCalls: Array<{ selector: string; method: string; params?: Record<string, unknown> }>;

  function installSelectorQuerySpy(rectHeight = 600) {
    scrollToCalls = [];
    const lynxObj = getLynxObj();
    lynxObj.createSelectorQuery = () => ({
      select: (selector: string) => ({
        invoke: (args: {
          method: string;
          params?: Record<string, unknown>;
          success?: (res: unknown) => void;
        }) => ({
          exec: () => {
            if (args.method === 'scrollTo') {
              scrollToCalls.push({ selector, method: args.method, params: args.params });
            } else if (args.method === 'boundingClientRect') {
              args.success?.({ height: rectHeight, width: 390, top: 0, bottom: rectHeight });
            }
          },
        }),
      }),
    });
  }

  function installMockChatFetch(initialMessages: IChatMessage[], sentReplyContent?: string) {
    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ totalUnread: 0, conversations: [MOCK_CONVERSATION] }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_ID}/messages`) && init?.method === 'POST') {
        const body = JSON.parse(String(init.body ?? '{}')) as { content?: string };
        const text = body.content || sentReplyContent || 'Sent message';
        const sentMsg: IChatMessage = {
          id: 'msg-sent-26',
          conversationId: CONV_ID,
          sender: {
            id: SELF_USER_ID,
            username: 'hieulm',
            fullName: 'Hiếu Lương Minh',
            avatarUrl: '',
          },
          content: text,
          sharedPost: null,
          createdAt: '2026-12-13T08:26:00.000Z',
        };
        return Promise.resolve(
          new Response(
            JSON.stringify({
              message: sentMsg,
              conversation: {
                ...MOCK_CONVERSATION,
                lastMessagePreview: text,
                lastMessageAt: sentMsg.createdAt,
              },
            }),
            { status: 201 },
          ),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_ID}/messages`)) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              conversation: MOCK_CONVERSATION,
              messages: initialMessages,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_ID}/read`)) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ conversationId: CONV_ID, unreadCount: 0, totalUnread: 0 }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/notifications')) {
        return Promise.resolve(
          new Response(JSON.stringify({ unreadCount: 0, notifications: [] }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 200 }));
    }) as unknown as typeof fetch;
  }

  beforeEach(() => {
    const lynxObj = getLynxObj();
    prevCreateSelectorQuery = lynxObj.createSelectorQuery;
    setApiBaseUrl('http://localhost:3001');
    setAuthToken(null);
    installSelectorQuerySpy(600);
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
    const lynxObj = getLynxObj();
    lynxObj.createSelectorQuery = prevCreateSelectorQuery;
    (globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver = originalResizeObserver;
    if (originalVisualViewportDescriptor) {
      Object.defineProperty(window, 'visualViewport', originalVisualViewportDescriptor);
    } else {
      delete (window as unknown as { visualViewport?: unknown }).visualViewport;
    }
    if (originalInnerHeightDescriptor) {
      Object.defineProperty(window, 'innerHeight', originalInnerHeightDescriptor);
    }
    setApiBaseUrl(null);
    setAuthToken(null);
    vi.restoreAllMocks();
  });

  it('Case A: pins latest message to bottom when user is at bottom and soft keyboard opens / viewport shrinks (including shrink-before-resize race condition)', async () => {
    installMockChatFetch(buildMockMessages(25));
    const vv = installMockVisualViewport(844);
    const ro = installMockResizeObserver();

    const { container, getByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'chat', conversationId: CONV_ID }}>
        <SignedInChatHarness conversationId={CONV_ID} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Latest message #25')).toBeTruthy();
    });

    const scrollEl = container.querySelector('#chat-messages-scroll')!;
    const inputEl = container.querySelector('#chat-message-input')!;
    expect(scrollEl).not.toBeNull();
    expect(inputEl).not.toBeNull();
    expect(ro.observedCount()).toBeGreaterThanOrEqual(1);

    const metrics = attachScrollMetrics(scrollEl, {
      scrollTop: 1400,
      scrollHeight: 2000,
      clientHeight: 600,
    });

    // Record user is at bottom via scroll event
    triggerLynxBindEvent(scrollEl, 'scroll', {
      scrollTop: 1400,
      scrollHeight: 2000,
      clientHeight: 600,
      deltaY: 0,
    });

    await new Promise((r) => setTimeout(r, 80));
    scrollToCalls.length = 0;

    // Simulate classic race condition: clientHeight shrinks 600 -> 300 BEFORE ResizeObserver/resize fires,
    // and a browser scroll event fires while scrollTop is still 1400 (300px above the new 1700 bottom!).
    metrics.setMetrics({ clientHeight: 300, scrollTop: 1400 });
    act(() => {
      scrollEl.dispatchEvent(new Event('scroll'));
    });

    // Must NOT falsely think user scrolled up; must immediately scroll to new bottom (2000 - 300 = 1700)!
    expect(metrics.getScrollTop()).toBe(1700);
    expect(scrollToCalls.length).toBeGreaterThanOrEqual(1);
    expect(scrollToCalls[scrollToCalls.length - 1].params?.smooth).toBe(false);

    // Now simulate Android IME animating even taller (300 -> 260) via visualViewport + ResizeObserver + GlobalEventEmitter
    scrollToCalls.length = 0;
    metrics.setMetrics({ clientHeight: 260, scrollTop: 1700 });
    vv.setHeight(504);

    const emitter = (
      getLynxObj().getJSModule as (name: string) => {
        emit?: (evt: string, args?: unknown[]) => void;
      }
    )('GlobalEventEmitter');

    act(() => {
      ro.trigger(260);
      vv.dispatchResize();
      emitter.emit?.('imeInsetsChanged', [
        {
          imeBottom: 340,
          imeVisible: true,
          viewportHeight: 260,
          previousViewportHeight: 300,
          shrunk: true,
        },
      ]);
    });

    expect(metrics.getScrollTop()).toBe(1740);
    expect(scrollToCalls.length).toBeGreaterThanOrEqual(1);

    // Wait through the 120ms / 280ms re-pin window and verify it remains pinned to bottom
    await new Promise((r) => setTimeout(r, 320));
    expect(metrics.getScrollTop()).toBe(1740);
  });

  it('Case B: does NOT scroll or jump to bottom when user scrolled up to read older messages and opens keyboard / focuses input / shrinks viewport', async () => {
    installMockChatFetch(buildMockMessages(25));
    const vv = installMockVisualViewport(844);
    const ro = installMockResizeObserver();

    const { container, getByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'chat', conversationId: CONV_ID }}>
        <SignedInChatHarness conversationId={CONV_ID} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Latest message #25')).toBeTruthy();
    });

    const scrollEl = container.querySelector('#chat-messages-scroll')!;
    const threadShell = container.querySelector('.chat-thread-shell')!;
    const inputEl = container.querySelector('#chat-message-input')!;

    const metrics = attachScrollMetrics(scrollEl, {
      scrollTop: 1400,
      scrollHeight: 2000,
      clientHeight: 600,
    });

    // Wait for initial load auto-scroll timer to settle
    await new Promise((r) => setTimeout(r, 90));

    // User scrolls UP to read older messages (distance = 2000 - 320 - 600 = 1080px > 72px)
    metrics.setMetrics({ scrollTop: 320 });
    triggerLynxBindEvent(scrollEl, 'scroll', {
      scrollTop: 320,
      scrollHeight: 2000,
      clientHeight: 600,
      deltaY: -1080,
    });
    scrollToCalls.length = 0;

    // Trigger EVERY keyboard-open signal: input focus, clientHeight shrink, ResizeObserver,
    // bindlayoutchange, visualViewport resize, window resize, imeInsetsChanged, and window.__cncImeInsets!
    metrics.setMetrics({ clientHeight: 300 });
    vv.setHeight(544);
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 544 });

    const emitter = (
      getLynxObj().getJSModule as (name: string) => {
        emit?: (evt: string, args?: unknown[]) => void;
      }
    )('GlobalEventEmitter');

    triggerLynxFocus(inputEl);
    triggerLynxBindEvent(threadShell, 'layoutchange', { height: 300, width: 390 });
    act(() => {
      ro.trigger(300);
      vv.dispatchResize();
      window.dispatchEvent(new Event('resize'));
      emitter.emit?.('imeInsetsChanged', [
        {
          imeBottom: 300,
          imeVisible: true,
          viewportHeight: 300,
          previousViewportHeight: 600,
          shrunk: true,
        },
      ]);
      (
        window as unknown as {
          __cncImeInsets?: (imeBottomDp: number, imeVisible: boolean) => void;
        }
      ).__cncImeInsets?.(300, true);
    });

    // Wait past all re-pin delays (120ms / 280ms)
    await new Promise((r) => setTimeout(r, 340));

    // Reading position in older history MUST remain completely untouched!
    expect(metrics.getScrollTop()).toBe(320);
    expect(scrollToCalls).toHaveLength(0);
  });

  it('re-enables keyboard auto-pin after scrolling back down to bottom, and survives keyboard close -> re-open cycle', async () => {
    installMockChatFetch(buildMockMessages(25));
    installMockVisualViewport(844);
    const ro = installMockResizeObserver();

    const { container, getByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'chat', conversationId: CONV_ID }}>
        <SignedInChatHarness conversationId={CONV_ID} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Latest message #25')).toBeTruthy();
    });

    const scrollEl = container.querySelector('#chat-messages-scroll')!;
    const metrics = attachScrollMetrics(scrollEl, {
      scrollTop: 1400,
      scrollHeight: 2000,
      clientHeight: 600,
    });
    await new Promise((r) => setTimeout(r, 90));

    // 1. Scroll up -> isAtBottom becomes false
    metrics.setMetrics({ scrollTop: 400 });
    triggerLynxBindEvent(scrollEl, 'scroll', {
      scrollTop: 400,
      scrollHeight: 2000,
      clientHeight: 600,
      deltaY: -1000,
    });

    // 2. Scroll back down within 72px threshold -> isAtBottom becomes true again
    metrics.setMetrics({ scrollTop: 1360 });
    triggerLynxBindEvent(scrollEl, 'scroll', {
      scrollTop: 1360,
      scrollHeight: 2000,
      clientHeight: 600,
      deltaY: 960,
    });
    scrollToCalls.length = 0;

    // 3. Open keyboard (600 -> 300) -> pins to 1700
    metrics.setMetrics({ clientHeight: 300 });
    act(() => {
      ro.trigger(300);
    });
    expect(metrics.getScrollTop()).toBe(1700);
    expect(scrollToCalls.length).toBeGreaterThanOrEqual(1);

    await new Promise((r) => setTimeout(r, 320));

    // 4. Close keyboard (300 -> 600): browser clamps scrollTop 1700 -> 1400 before layout grows
    metrics.setMetrics({ clientHeight: 600, scrollTop: 1400 });
    act(() => {
      scrollEl.dispatchEvent(new Event('scroll'));
      ro.trigger(600);
    });

    // 5. Re-open keyboard (600 -> 300) -> MUST still pin to 1700!
    scrollToCalls.length = 0;
    metrics.setMetrics({ clientHeight: 300, scrollTop: 1400 });
    act(() => {
      ro.trigger(300);
    });
    expect(metrics.getScrollTop()).toBe(1700);
    expect(scrollToCalls.length).toBeGreaterThanOrEqual(1);
  });

  it('cancels pending keyboard re-pin timers immediately if user starts scrolling up mid-animation', async () => {
    installMockChatFetch(buildMockMessages(25));
    const ro = installMockResizeObserver();

    const { container, getByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'chat', conversationId: CONV_ID }}>
        <SignedInChatHarness conversationId={CONV_ID} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Latest message #25')).toBeTruthy();
    });

    const scrollEl = container.querySelector('#chat-messages-scroll')!;
    const metrics = attachScrollMetrics(scrollEl, {
      scrollTop: 1400,
      scrollHeight: 2000,
      clientHeight: 600,
    });
    await new Promise((r) => setTimeout(r, 90));

    // Open keyboard while at bottom -> pins immediately to 1700 and queues 120ms & 280ms repins
    metrics.setMetrics({ clientHeight: 300 });
    act(() => {
      ro.trigger(300);
    });
    expect(metrics.getScrollTop()).toBe(1700);

    // 30ms later (mid-animation), user intentionally swipes UP to scrollTop = 500
    await new Promise((r) => setTimeout(r, 30));
    scrollToCalls.length = 0;
    metrics.setMetrics({ scrollTop: 500 });
    triggerLynxBindEvent(scrollEl, 'scroll', {
      scrollTop: 500,
      scrollHeight: 2000,
      clientHeight: 300,
      deltaY: -1200,
    });

    // Wait past 120ms & 280ms -> canceled repin timers must NOT pull user back to bottom!
    await new Promise((r) => setTimeout(r, 320));
    expect(metrics.getScrollTop()).toBe(500);
    expect(scrollToCalls).toHaveLength(0);
  });

  it('handles Lynx Web Worker bindscroll (no clientHeight in detail & negative scrollTop quirk at top) paired with bindlayoutchange', async () => {
    installMockChatFetch(buildMockMessages(25));

    const { container, getByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'chat', conversationId: CONV_ID }}>
        <SignedInChatHarness conversationId={CONV_ID} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Latest message #25')).toBeTruthy();
    });

    const scrollEl = container.querySelector('#chat-messages-scroll')!;
    const threadShell = container.querySelector('.chat-thread-shell')!;
    await new Promise((r) => setTimeout(r, 90));

    // Initial layoutchange sets clientHeight = 600 (as in Lynx Web Worker where DOM clientHeight is 0)
    triggerLynxBindEvent(threadShell, 'layoutchange', { height: 600, width: 390 });

    // Simulate scrolling all the way to top where @lynx-js/web-elements sends negative scrollTop (-scrollHeight/2)
    triggerLynxBindEvent(scrollEl, 'scroll', {
      scrollTop: -1000,
      scrollHeight: 2000,
      deltaY: -1400,
    });
    scrollToCalls.length = 0;

    // Keyboard shrinks .chat-thread-shell 600 -> 300 -> must NOT scroll because user is at top
    triggerLynxBindEvent(threadShell, 'layoutchange', { height: 300, width: 390 });
    await new Promise((r) => setTimeout(r, 320));
    expect(scrollToCalls).toHaveLength(0);

    // Now user scrolls back down to bottom (scrollTop = 1700, scrollHeight = 2000, clientHeight = 300)
    triggerLynxBindEvent(scrollEl, 'scroll', {
      scrollTop: 1700,
      scrollHeight: 2000,
      deltaY: 1700,
    });

    // Keyboard grows taller (300 -> 240) -> MUST invoke SelectorQuery scrollTo with smooth: false
    triggerLynxBindEvent(threadShell, 'layoutchange', { height: 240, width: 390 });
    expect(scrollToCalls.length).toBeGreaterThanOrEqual(1);
    expect(scrollToCalls[scrollToCalls.length - 1].selector).toBe('#chat-messages-scroll');
    expect(scrollToCalls[scrollToCalls.length - 1].params?.smooth).toBe(false);
  });

  it('respects isAtBottomRef for incoming peer SSE messages while always scrolling on own newly sent message', async () => {
    const originalEventSource = globalThis.EventSource;
    const listenersByType: Record<string, Array<(e: Event) => void>> = {};

    class MockEventSource {
      constructor(_url: string) {}
      addEventListener(type: string, fn: (e: Event) => void) {
        listenersByType[type] ??= [];
        listenersByType[type].push(fn);
      }
      removeEventListener(type: string, fn: (e: Event) => void) {
        listenersByType[type] = (listenersByType[type] ?? []).filter((item) => item !== fn);
      }
      close() {}
    }

    (globalThis as unknown as { EventSource: unknown }).EventSource = MockEventSource;

    try {
      installMockChatFetch(buildMockMessages(25));

      const { container, getByText } = render(
        <AppProvider initialLocale="en" initialRoute={{ name: 'chat', conversationId: CONV_ID }}>
          <SignedInChatHarness conversationId={CONV_ID} />
        </AppProvider>,
      );

      await waitFor(() => {
        expect(getByText('Latest message #25')).toBeTruthy();
      });

      const scrollEl = container.querySelector('#chat-messages-scroll')!;
      const inputEl = container.querySelector('#chat-message-input')!;
      const metrics = attachScrollMetrics(scrollEl, {
        scrollTop: 1400,
        scrollHeight: 2000,
        clientHeight: 600,
      });

      await new Promise((r) => setTimeout(r, 90));

      // 1. User scrolls UP to read older history
      metrics.setMetrics({ scrollTop: 350 });
      triggerLynxBindEvent(scrollEl, 'scroll', {
        scrollTop: 350,
        scrollHeight: 2000,
        clientHeight: 600,
        deltaY: -1050,
      });
      scrollToCalls.length = 0;

      // 2. Peer sends an incoming real-time SSE message -> must NOT pull user away from scrollTop=350
      const peerSsePayload = JSON.stringify({
        kind: 'message_created',
        totalUnread: 0,
        conversation: {
          ...MOCK_CONVERSATION,
          lastMessagePreview: 'Peer SSE while scrolled up',
          lastMessageAt: '2026-12-13T08:26:00.000Z',
        },
        message: {
          id: 'msg-peer-sse-26',
          conversationId: CONV_ID,
          sender: {
            id: PEER_USER_ID,
            username: 'minhnguyen',
            fullName: 'Minh Nguyễn',
            avatarUrl: '',
          },
          content: 'Peer SSE while scrolled up',
          sharedPost: null,
          createdAt: '2026-12-13T08:26:00.000Z',
        },
      });

      metrics.setMetrics({ scrollHeight: 2080 });
      act(() => {
        for (const fn of listenersByType.chat ?? []) {
          fn({ data: peerSsePayload } as unknown as Event);
        }
      });

      await waitFor(() => {
        expect(getByText('Peer SSE while scrolled up')).toBeTruthy();
      });
      await new Promise((r) => setTimeout(r, 100));
      expect(metrics.getScrollTop()).toBe(350);
      expect(scrollToCalls).toHaveLength(0);

      // 3. User sends their OWN message while scrolled up -> MUST pin to bottom!
      metrics.setMetrics({ scrollHeight: 2160 });
      triggerLynxInput(inputEl, 'My own reply!');
      fireEvent.tap(getByText('Send'));

      await waitFor(() => {
        expect(getByText('My own reply!')).toBeTruthy();
      });
      await new Promise((r) => setTimeout(r, 100));
      expect(metrics.getScrollTop()).toBe(1560);
      expect(scrollToCalls.length).toBeGreaterThanOrEqual(1);

      // 4. Now that user is at bottom again, another peer SSE message SHOULD auto-scroll!
      scrollToCalls.length = 0;
      const peerSseAtBottom = JSON.stringify({
        kind: 'message_created',
        totalUnread: 0,
        conversation: {
          ...MOCK_CONVERSATION,
          lastMessagePreview: 'Peer SSE while at bottom',
          lastMessageAt: '2026-12-13T08:27:00.000Z',
        },
        message: {
          id: 'msg-peer-sse-27',
          conversationId: CONV_ID,
          sender: {
            id: PEER_USER_ID,
            username: 'minhnguyen',
            fullName: 'Minh Nguyễn',
            avatarUrl: '',
          },
          content: 'Peer SSE while at bottom',
          sharedPost: null,
          createdAt: '2026-12-13T08:27:00.000Z',
        },
      });

      metrics.setMetrics({ scrollHeight: 2240 });
      act(() => {
        for (const fn of listenersByType.chat ?? []) {
          fn({ data: peerSseAtBottom } as unknown as Event);
        }
      });

      await waitFor(() => {
        expect(getByText('Peer SSE while at bottom')).toBeTruthy();
      });
      await new Promise((r) => setTimeout(r, 100));
      expect(metrics.getScrollTop()).toBe(1640);
      expect(scrollToCalls.length).toBeGreaterThanOrEqual(1);
    } finally {
      (globalThis as unknown as { EventSource: typeof EventSource | undefined }).EventSource =
        originalEventSource;
    }
  });

  it('wires Android MainActivity.kt IME inset/animation dispatch and host shell imeInsetsChanged forwarding without breaking safe-area handling', () => {
    const mainActivityKt = fs.readFileSync(
      path.join(
        PROJECT_ROOT,
        'android',
        'app',
        'src',
        'main',
        'java',
        'com',
        'codeandcafe',
        'blog',
        'MainActivity.kt',
      ),
      'utf8',
    );
    const insetsControllerKt = fs.readFileSync(
      path.join(
        PROJECT_ROOT,
        'android',
        'app',
        'src',
        'main',
        'java',
        'com',
        'codeandcafe',
        'blog',
        'WebViewInsetsController.kt',
      ),
      'utf8',
    );
    const eventDispatcherKt = fs.readFileSync(
      path.join(
        PROJECT_ROOT,
        'android',
        'app',
        'src',
        'main',
        'java',
        'com',
        'codeandcafe',
        'blog',
        'WebViewEventDispatcher.kt',
      ),
      'utf8',
    );
    const sharedHostBridge = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell', 'src', 'shell', 'useLynxHostBridge.ts'),
      'utf8',
    );
    const hostRuntimeHooks = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell', 'src', 'shell', 'hostRuntimeHooks.ts'),
      'utf8',
    );
    const androidShellApp = `${fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell', 'src', 'App.tsx'),
      'utf8',
    )}\n${sharedHostBridge}\n${hostRuntimeHooks}`;
    const androidShellTypes = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell', 'src', 'lynx-view.d.ts'),
      'utf8',
    );
    const webPreviewApp = `${fs.readFileSync(
      path.join(PROJECT_ROOT, 'web-preview', 'src', 'App.tsx'),
      'utf8',
    )}\n${sharedHostBridge}\n${hostRuntimeHooks}`;

    const kotlinInsetsSource = `${mainActivityKt}\n${insetsControllerKt}\n${eventDispatcherKt}`;
    expect(kotlinInsetsSource).toContain('WindowInsetsAnimationCompat');
    expect(kotlinInsetsSource).toContain('setWindowInsetsAnimationCallback');
    expect(kotlinInsetsSource).toContain('window.__cncImeInsets');
    expect(kotlinInsetsSource).toContain('window.__cncSafeAreaInsets');

    expect(androidShellTypes).toContain('__cncImeInsets');
    for (const hostTsx of [androidShellApp, webPreviewApp]) {
      expect(hostTsx).toContain('__cncImeInsets');
      expect(hostTsx).toContain("sendGlobalEvent('imeInsetsChanged'");
      expect(hostTsx).toContain('visualViewport');
      expect(hostTsx).toContain('ResizeObserver');
    }
  });
});
