import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '@testing-library/jest-dom/vitest';
import { useEffect, useRef } from '@lynx-js/react';
import { act, createEvent, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  getChatStreamUrl,
  normalizeChatConversation,
  setApiBaseUrl,
  setAuthToken,
} from '../api/client';
import { ChatBubbleManagerSheet } from '../components/ChatBubbleManagerSheet';
import { ChatScreen } from '../screens/ChatScreen';
import { AppProvider, useApp } from '../store/AppContext';
import { ChatBubbleProvider, useChatBubble } from '../store/ChatBubbleContext';
import type { IChatConversation, IChatMessage, IUserProfile } from '../types/models';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

const SELF_USER_ID = '550e8400-e29b-41d4-a716-446655440007';
const PEER_USER_ID = '550e8400-e29b-41d4-a716-446655440209';
const THIRD_USER_ID = '550e8400-e29b-41d4-a716-446655440311';
const DIRECT_CONV_ID = 'c0c0a999-0001-4000-8000-000000000911';
const GROUP_CONV_ID = 'c0c0a999-0002-4000-8000-000000000912';

const MOCK_SELF_PROFILE: IUserProfile = {
  id: SELF_USER_ID,
  username: 'hieulm',
  fullName: 'Hiếu Lương Minh',
  email: 'hieulm@codeandcafe.com',
};

function makeDirectConv(overrides: Partial<IChatConversation> = {}): IChatConversation {
  return {
    id: DIRECT_CONV_ID,
    kind: 'direct',
    title: 'Minh Nguyễn',
    peerUser: {
      id: PEER_USER_ID,
      username: 'minhnguyen',
      fullName: 'Minh Nguyễn',
      avatarUrl: '',
      isOnline: true,
      onlineClients: ['web'],
      lastSeenAt: null,
    },
    members: [
      {
        id: SELF_USER_ID,
        username: 'hieulm',
        fullName: 'Hiếu Lương Minh',
        avatarUrl: '',
        role: 'member',
        isOnline: true,
        onlineClients: ['mobile'],
        lastSeenAt: null,
      },
      {
        id: PEER_USER_ID,
        username: 'minhnguyen',
        fullName: 'Minh Nguyễn',
        avatarUrl: '',
        role: 'member',
        isOnline: true,
        onlineClients: ['web'],
        lastSeenAt: null,
      },
    ],
    memberCount: 2,
    unreadCount: 0,
    lastMessagePreview: 'Hello there',
    lastMessageAt: '2026-12-16T10:00:00.000Z',
    createdAt: '2026-12-16T09:00:00.000Z',
    updatedAt: '2026-12-16T10:00:00.000Z',
    ...overrides,
  };
}

function makeGroupConv(): IChatConversation {
  return {
    id: GROUP_CONV_ID,
    kind: 'group',
    title: 'C&C Core Team',
    peerUser: null,
    members: [
      {
        id: SELF_USER_ID,
        username: 'hieulm',
        fullName: 'Hiếu Lương Minh',
        avatarUrl: '',
        role: 'owner',
        isOnline: true,
        onlineClients: ['mobile'],
        lastSeenAt: null,
      },
      {
        id: PEER_USER_ID,
        username: 'minhnguyen',
        fullName: 'Minh Nguyễn',
        avatarUrl: '',
        role: 'member',
        isOnline: true,
        onlineClients: ['web'],
        lastSeenAt: null,
      },
      {
        id: THIRD_USER_ID,
        username: 'linhtran',
        fullName: 'Linh Trần',
        avatarUrl: '',
        role: 'member',
        isOnline: false,
        onlineClients: [],
        lastSeenAt: new Date(Date.now() - 5 * 60_000).toISOString(),
      },
    ],
    memberCount: 3,
    unreadCount: 0,
    lastMessagePreview: 'Ready for release',
    lastMessageAt: '2026-12-16T10:05:00.000Z',
    createdAt: '2026-12-16T09:00:00.000Z',
    updatedAt: '2026-12-16T10:05:00.000Z',
  };
}

function triggerLynxBindEvent(
  el: Element,
  eventName: string,
  extra: Record<string, unknown> = {},
): void {
  const evt = createEvent(`bindEvent:${eventName}`, el, {});
  Object.assign(evt, extra);
  act(() => {
    el.dispatchEvent(evt);
  });
}

function SignedInChatHarness({
  initialConversationId,
  showLogoutButton = false,
}: {
  initialConversationId?: string;
  showLogoutButton?: boolean;
}) {
  const { auth, totalUnreadChat, route } = useApp();
  const didSignInRef = useRef(false);
  useEffect(() => {
    if (!didSignInRef.current && !auth.isLoggedIn) {
      didSignInRef.current = true;
      auth.setSession('jwt-presence-test', SELF_USER_ID, MOCK_SELF_PROFILE);
    }
  }, [auth]);

  return (
    <view>
      <text className="test-unread-total">{String(totalUnreadChat)}</text>
      <text className="test-route-name">{route.name}</text>
      {showLogoutButton && (
        <view
          className="test-logout-btn"
          bindtap={() => {
            auth.clearSession();
          }}
        />
      )}
      <ChatScreen initialConversationId={initialConversationId} />
    </view>
  );
}

function getLynxObj(): Record<string, unknown> {
  return (globalThis as unknown as { lynx: Record<string, unknown> }).lynx;
}

describe('Long-press floating reactions, real-time mobile presence, and v1.2.1 release wiring', () => {
  const originalFetch = globalThis.fetch;
  const originalEventSource = (globalThis as unknown as { EventSource?: unknown }).EventSource;

  beforeEach(() => {
    setApiBaseUrl('https://api.codeandcafe.com');
    setAuthToken(null);
    delete (window as unknown as { __cncAppForegroundChanged?: unknown }).__cncAppForegroundChanged;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalEventSource === undefined) {
      delete (globalThis as unknown as { EventSource?: unknown }).EventSource;
    } else {
      (globalThis as unknown as { EventSource?: unknown }).EventSource = originalEventSource;
    }
    delete (window as unknown as { __cncAppForegroundChanged?: unknown }).__cncAppForegroundChanged;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('hides permanent inline reaction buttons, opens floating reaction bar on touch/mouse long-press, cancels on >10px move, suppresses post-hold tap, and dismisses via scrim', async () => {
    const reactionRequests: Array<{ messageId: string; emoji: string }> = [];

    const messages: IChatMessage[] = [
      {
        id: 'msg-top-1',
        conversationId: DIRECT_CONV_ID,
        sender: {
          id: PEER_USER_ID,
          username: 'minhnguyen',
          fullName: 'Minh Nguyễn',
          avatarUrl: '',
        },
        content: 'First message near top',
        sharedPost: null,
        createdAt: '2026-12-16T10:00:00.000Z',
      },
      {
        id: 'msg-post-2',
        conversationId: DIRECT_CONV_ID,
        sender: {
          id: SELF_USER_ID,
          username: 'hieulm',
          fullName: 'Hiếu Lương Minh',
          avatarUrl: '',
        },
        content: 'Check out this post',
        sharedPost: {
          id: 'post-99',
          slug: 'rust-presence-guide',
          title: 'Real-Time Presence in Rust',
          description: 'How foreground heartbeats work',
          image: '',
          authorUsername: 'hieulm',
          authorFullName: 'Hiếu Lương Minh',
          categories: ['Rust'],
        },
        createdAt: '2026-12-16T10:01:00.000Z',
      },
    ];

    class StubEventSource {
      addEventListener() {}
      removeEventListener() {}
      close() {}
    }
    (globalThis as unknown as { EventSource: unknown }).EventSource = StubEventSource;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/chat/presence/heartbeat')) {
        return new Response(
          JSON.stringify({
            ok: true,
            userId: SELF_USER_ID,
            isOnline: true,
            onlineClients: ['mobile'],
            lastSeenAt: null,
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/chat/conversations') && !url.includes('/messages')) {
        return new Response(JSON.stringify({ conversations: [makeDirectConv()] }), { status: 200 });
      }
      if (url.includes('/messages') && !url.includes('/reactions')) {
        return new Response(JSON.stringify({ messages, hasMore: false }), { status: 200 });
      }
      if (url.includes('/reactions') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body ?? '{}')) as { emoji: string };
        const match = /messages\/([^/]+)\/reactions/.exec(url);
        const messageId = match?.[1] ?? '';
        reactionRequests.push({ messageId, emoji: body.emoji });
        return new Response(
          JSON.stringify({
            messageId,
            conversationId: DIRECT_CONV_ID,
            emoji: body.emoji,
            reacted: true,
            reactions: [
              { emoji: body.emoji, count: 1, userIds: [SELF_USER_ID], reactedByMe: true },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/read')) {
        return new Response(JSON.stringify({ ok: true, totalUnread: 0 }), { status: 200 });
      }
      if (url.includes('/api/chat/stickers')) {
        return new Response(JSON.stringify({ packs: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as unknown as typeof fetch;

    const { container } = render(
      <AppProvider initialLocale="en">
        <SignedInChatHarness initialConversationId={DIRECT_CONV_ID} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(container.querySelectorAll('.chat-bubble')).toHaveLength(2);
    });

    // Zero permanent inline reaction trigger buttons anywhere at rest!
    expect(container.querySelectorAll('.chat-react-trigger-btn')).toHaveLength(0);
    expect(container.querySelector('.chat-reaction-scrim')).toBeNull();
    expect(container.querySelector('.chat-quick-react-bar')).toBeNull();

    const bubbles = container.querySelectorAll('.chat-bubble');
    const firstBubble = bubbles[0]!;
    const secondSharedCard = container.querySelector('.chat-shared-post-card')!;

    // 1. Touch hold on first message cancelled when dragging > 10px (scroll gesture)
    vi.useFakeTimers();
    triggerLynxBindEvent(firstBubble, 'touchstart', {
      touches: [{ x: 100, y: 200 }],
    });
    act(() => {
      vi.advanceTimersByTime(150);
    });
    triggerLynxBindEvent(firstBubble, 'touchmove', {
      touches: [{ x: 100, y: 224 }],
    });
    act(() => {
      vi.advanceTimersByTime(350);
    });
    expect(container.querySelector('.chat-quick-react-bar')).toBeNull();

    // 1b. Mouse down on bubble followed by >10px vertical drag outside bubble (on .chat-thread-shell) cancels timer AND blocks bindlongpress
    const threadShell = container.querySelector('.chat-thread-shell')!;
    act(() => {
      vi.advanceTimersByTime(800);
    });
    triggerLynxBindEvent(firstBubble, 'mousedown', {
      button: 0,
      buttons: 1,
      x: 100,
      y: 200,
    });
    act(() => {
      vi.advanceTimersByTime(120);
    });
    triggerLynxBindEvent(threadShell, 'mousemove', {
      buttons: 1,
      x: 100,
      y: 170,
    });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    triggerLynxBindEvent(firstBubble, 'longpress', { detail: { x: 100, y: 170 } });
    expect(container.querySelector('.chat-quick-react-bar')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(700);
    });

    // 2. Touch hold (~380ms) on first message selects it, flips bar below (index 0 near top), and shows scrim
    triggerLynxBindEvent(firstBubble, 'touchstart', {
      touches: [{ x: 100, y: 120 }],
    });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(container.querySelector('.chat-messages-scroll--reacting')).not.toBeNull();
    expect(container.querySelector('.chat-reaction-scrim')).not.toBeNull();
    expect(container.querySelector('.chat-msg-row--selected')).not.toBeNull();
    const topBar = container.querySelector('.chat-quick-react-bar');
    expect(topBar).not.toBeNull();
    expect(topBar?.className).toContain('chat-quick-react-bar--bottom');
    expect(topBar?.className).toContain('chat-quick-react-bar--peer');

    // Tapping outside on scrim dismisses cleanly
    fireEvent.tap(container.querySelector('.chat-reaction-scrim')!);
    expect(container.querySelector('.chat-quick-react-bar')).toBeNull();
    expect(container.querySelector('.chat-reaction-scrim')).toBeNull();
    expect(container.querySelector('.chat-msg-row--selected')).toBeNull();

    // 3. Mouse hold (~380ms) on second message (shared post card) after touch-mouse guard window
    act(() => {
      vi.advanceTimersByTime(800);
    });
    triggerLynxBindEvent(secondSharedCard, 'mousedown', {
      button: 0,
      x: 180,
      y: 360,
    });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    const ownBar = container.querySelector('.chat-quick-react-bar');
    expect(ownBar).not.toBeNull();
    expect(ownBar?.className).toContain('chat-quick-react-bar--top');
    expect(ownBar?.className).toContain('chat-quick-react-bar--own');

    // Immediate synthetic tap on shared post card is suppressed (does NOT navigate away to post!)
    const routeBeforeTap = container.querySelector('.test-route-name')?.textContent;
    fireEvent.tap(secondSharedCard);
    expect(container.querySelector('.test-route-name')?.textContent).toBe(routeBeforeTap);

    vi.useRealTimers();

    // Tapping ❤️ toggles reaction and dismisses floating bar
    const heartBtn = container.querySelectorAll('.chat-quick-react-btn')[1]!;
    fireEvent.tap(heartBtn);
    await waitFor(() => {
      expect(reactionRequests).toEqual([{ messageId: 'msg-post-2', emoji: '❤️' }]);
      expect(container.querySelector('.chat-quick-react-bar')).toBeNull();
      const activePill = container.querySelector('.chat-reaction-pill--active');
      expect(activePill?.textContent).toContain('❤️');
    });
  });

  it('sends foreground presence heartbeats (active true/false on pause/resume/logout), connects foreground SSE with presence=active, and updates live presence UI via SSE without mutating unread', async () => {
    const heartbeats: Array<{
      body: { sessionId: string; client: string; active: boolean };
      keepalive?: boolean;
    }> = [];
    const openedStreamUrls: string[] = [];
    const listenersByType: Record<string, Array<(ev: Event) => void>> = {};

    class MockEventSource {
      url: string;
      constructor(url: string) {
        this.url = url;
        openedStreamUrls.push(url);
      }
      addEventListener(type: string, fn: (ev: Event) => void) {
        if (!listenersByType[type]) {
          listenersByType[type] = [];
        }
        listenersByType[type].push(fn);
      }
      removeEventListener(type: string, fn: (ev: Event) => void) {
        const list = listenersByType[type];
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      }
      close() {}
    }
    (globalThis as unknown as { EventSource: unknown }).EventSource = MockEventSource;

    const directConv = makeDirectConv();
    const groupConv = makeGroupConv();

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/chat/presence/heartbeat')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          sessionId: string;
          client: string;
          active: boolean;
        };
        heartbeats.push({ body, keepalive: init?.keepalive });
        return new Response(
          JSON.stringify({
            ok: true,
            userId: SELF_USER_ID,
            isOnline: body.active,
            onlineClients: body.active ? ['mobile'] : [],
            lastSeenAt: body.active ? null : new Date().toISOString(),
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/chat/conversations') && !url.includes('/messages')) {
        return new Response(JSON.stringify({ conversations: [directConv, groupConv] }), {
          status: 200,
        });
      }
      if (url.includes('/messages')) {
        return new Response(JSON.stringify({ messages: [], hasMore: false }), { status: 200 });
      }
      if (url.includes('/read')) {
        return new Response(JSON.stringify({ ok: true, totalUnread: 0 }), { status: 200 });
      }
      if (url.includes('/api/chat/stickers')) {
        return new Response(JSON.stringify({ packs: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as unknown as typeof fetch;

    const { container, getByText } = render(
      <AppProvider initialLocale="en">
        <SignedInChatHarness showLogoutButton />
      </AppProvider>,
    );

    // 1. Foreground heartbeat active:true fired + foreground SSE connected with presence=active&sessionId=...
    await waitFor(() => {
      expect(heartbeats.length).toBeGreaterThanOrEqual(1);
      expect(heartbeats[0]!.body.client).toBe('mobile');
      expect(heartbeats[0]!.body.active).toBe(true);
      expect(heartbeats[0]!.body.sessionId).toMatch(/^mob-app-/);
      expect(openedStreamUrls.some((u) => u.includes('presence=active') && u.includes('sessionId='))).toBe(true);
      expect(openedStreamUrls.every((u) => !u.includes('presence=background'))).toBe(true);
    });

    // Chat list shows emerald online dot for online direct peer Minh Nguyễn
    await waitFor(() => {
      expect(container.querySelector('.chat-conv-item .chat-online-dot')).not.toBeNull();
    });

    // Open direct conversation -> thread header displays "Active now" + header online dot
    fireEvent.tap(getByText('Minh Nguyễn'));
    await waitFor(() => {
      expect(container.querySelector('.chat-thread-subtitle--online')?.textContent).toBe('Active now');
      expect(container.querySelector('.chat-online-dot--header')).not.toBeNull();
    });

    // 2. Live SSE event: presence_updated flips Minh Nguyễn offline 7 minutes ago without mutating unread
    const sevenMinsAgo = new Date(Date.now() - 7 * 60_000).toISOString();
    const offlineEventData = JSON.stringify({
      kind: 'presence_updated',
      userId: PEER_USER_ID,
      isOnline: false,
      onlineClients: [],
      lastSeenAt: sevenMinsAgo,
    });
    act(() => {
      for (const fn of listenersByType.presence_updated ?? []) {
        fn({ data: offlineEventData } as unknown as Event);
      }
    });

    await waitFor(() => {
      expect(container.querySelector('.chat-thread-subtitle--online')).toBeNull();
      expect(container.querySelector('.chat-online-dot--header')).toBeNull();
      expect(container.querySelector('.chat-thread-subtitle')?.textContent).toContain('Active');
      expect(container.querySelector('.test-unread-total')?.textContent).toBe('0');
    });

    // 3. Go back to chat list and open Group chat -> header shows member online count after SSE brings peer back online
    fireEvent.tap(container.querySelector('.chat-back-btn')!);
    await waitFor(() => {
      expect(getByText('C&C Core Team')).toBeTruthy();
    });

    // Peer comes back online via SSE
    act(() => {
      for (const fn of listenersByType.presence_updated ?? []) {
        fn({
          data: JSON.stringify({
            kind: 'presence_updated',
            userId: PEER_USER_ID,
            isOnline: true,
            onlineClients: ['web'],
            lastSeenAt: null,
          }),
        } as unknown as Event);
      }
    });

    fireEvent.tap(getByText('C&C Core Team'));
    await waitFor(() => {
      expect(container.querySelector('.chat-presence-inline-dot')).not.toBeNull();
      expect(container.querySelector('.chat-thread-subtitle')?.textContent).toBe(
        '3 members · 2 active',
      );
    });

    // 4. App backgrounding via Android native hook sends active:false with keepalive:true; resume sends active:true
    const emitter = (
      getLynxObj().getJSModule as (name: string) => {
        emit?: (evt: string, args?: unknown[]) => void;
      }
    )('GlobalEventEmitter');

    act(() => {
      emitter.emit?.('appForegroundChanged', [{ isForeground: false }]);
    });

    await waitFor(() => {
      const pauseBeat = heartbeats.find((h) => h.body.active === false);
      expect(pauseBeat).toBeDefined();
      expect(pauseBeat?.keepalive).toBe(true);
    });

    const countBeforeResume = heartbeats.length;
    act(() => {
      emitter.emit?.('appForegroundChanged', [{ isForeground: true }]);
    });

    await waitFor(() => {
      expect(heartbeats.length).toBeGreaterThan(countBeforeResume);
      expect(heartbeats[heartbeats.length - 1]!.body.active).toBe(true);
    });

    // 5. Logout sends active:false before clearing session
    const countBeforeLogout = heartbeats.length;
    fireEvent.tap(container.querySelector('.test-logout-btn')!);
    await waitFor(() => {
      expect(heartbeats.length).toBeGreaterThan(countBeforeLogout);
      const lastBeat = heartbeats[heartbeats.length - 1]!;
      expect(lastBeat.body.active).toBe(false);
      expect(lastBeat.keepalive).toBe(true);
    });
  });

  it('renders green online dot and status in ChatBubbleManagerSheet for online direct chats', async () => {
    const directOnline = makeDirectConv();

    class StubEventSource {
      addEventListener() {}
      removeEventListener() {}
      close() {}
    }
    (globalThis as unknown as { EventSource: unknown }).EventSource = StubEventSource;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/chat/presence/heartbeat')) {
        return new Response(
          JSON.stringify({
            ok: true,
            userId: SELF_USER_ID,
            isOnline: true,
            onlineClients: ['mobile'],
            lastSeenAt: null,
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/chat/conversations')) {
        return new Response(JSON.stringify({ conversations: [directOnline] }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as unknown as typeof fetch;

    function BubbleSheetHarness() {
      const { auth } = useApp();
      const { openBubbleManager } = useChatBubble();
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('jwt-bubble-presence', SELF_USER_ID, MOCK_SELF_PROFILE);
        }
        openBubbleManager();
      }, [auth, openBubbleManager]);
      return <ChatBubbleManagerSheet />;
    }

    const { container, getByText } = render(
      <AppProvider initialLocale="en">
        <ChatBubbleProvider>
          <BubbleSheetHarness />
        </ChatBubbleProvider>
      </AppProvider>,
    );

    await waitFor(() => {
      expect(container.querySelectorAll('.bubble-manager-online-dot').length).toBeGreaterThanOrEqual(
        1,
      );
      expect(getByText('Active now')).toBeTruthy();
    });
  });

  it('verifies client normalization, stream URL params, v1.2.1 version bump, Android background SSE guard, and Vietnamese locale rules', () => {
    const normalized = normalizeChatConversation({
      id: DIRECT_CONV_ID,
      kind: 'direct',
      title: 'Minh Nguyễn',
      peerUser: {
        id: PEER_USER_ID,
        username: 'minhnguyen',
        fullName: 'Minh Nguyễn',
        avatarUrl: '',
        isOnline: true,
        onlineClients: ['web', 'mobile', 'invalid' as unknown as 'web'],
        lastSeenAt: '2026-12-16T10:00:00.000Z',
      },
      members: [
        {
          id: PEER_USER_ID,
          username: 'minhnguyen',
          fullName: 'Minh Nguyễn',
          avatarUrl: '',
          role: 'member',
          isOnline: true,
          onlineClients: ['web'],
          lastSeenAt: null,
        },
      ],
    });
    expect(normalized?.peerUser?.isOnline).toBe(true);
    expect(normalized?.peerUser?.onlineClients).toEqual(['web', 'mobile']);
    expect(normalized?.peerUser?.lastSeenAt).toBe('2026-12-16T10:00:00.000Z');
    expect(normalized?.members[0]?.isOnline).toBe(true);
    expect(normalized?.members[0]?.onlineClients).toEqual(['web']);

    const activeStreamUrl = getChatStreamUrl('tok-1', {
      presence: 'active',
      sessionId: 'mob-app-123',
    });
    expect(activeStreamUrl).toContain('presence=active');
    expect(activeStreamUrl).toContain('sessionId=mob-app-123');

    const pkg = JSON.parse(
      fs.readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8'),
    ) as { version: string };
    expect(pkg.version).toBe('1.2.16');

    const gradle = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android/app/build.gradle.kts'),
      'utf8',
    );
    expect(gradle).toContain('versionCode = 22');
    expect(gradle).toContain('versionName = "1.2.16"');

    const verifyScript = fs.readFileSync(
      path.join(PROJECT_ROOT, 'scripts/verify-apk.sh'),
      'utf8',
    );
    expect(verifyScript).toContain('EXPECTED_VERSION_CODE="${EXPECTED_VERSION_CODE:-22}"');
    expect(verifyScript).toContain('EXPECTED_VERSION_NAME="${EXPECTED_VERSION_NAME:-1.2.16}"');

    const sseServiceKt = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android/app/src/main/java/com/codeandcafe/blog/ChatBubbleSseService.kt'),
      'utf8',
    );
    expect(sseServiceKt).toContain('&presence=background');

    const mainActivityKt = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android/app/src/main/java/com/codeandcafe/blog/MainActivity.kt'),
      'utf8',
    );
    expect(mainActivityKt).toContain('dispatchAppForegroundChanged(true)');
    expect(mainActivityKt).toContain('dispatchAppForegroundChanged(false)');

    const bubbleActivityKt = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android/app/src/main/java/com/codeandcafe/blog/BubbleChatActivity.kt'),
      'utf8',
    );
    expect(bubbleActivityKt).toContain('dispatchAppForegroundChanged(true)');
    expect(bubbleActivityKt).toContain('dispatchAppForegroundChanged(false)');

    const viLocale = fs.readFileSync(path.join(PROJECT_ROOT, 'src/locales/vi.json'), 'utf8');
    expect(viLocale).not.toContain('—');
    expect(viLocale).not.toContain('–');

    // Dark-mode selected bubble highlight ring MUST appear AFTER .theme-dark .chat-bubble--peer so cascade never overwrites it
    const chatScss = fs.readFileSync(
      path.join(PROJECT_ROOT, 'src/screens/ChatScreen.scss'),
      'utf8',
    );
    const darkPeerIdx = chatScss.indexOf('.theme-dark .chat-bubble--peer {');
    const selectedDarkPeerIdx = chatScss.indexOf(
      '.theme-dark .chat-messages-list .chat-msg-row--selected .chat-bubble--peer',
    );
    expect(darkPeerIdx).toBeGreaterThan(-1);
    expect(selectedDarkPeerIdx).toBeGreaterThan(darkPeerIdx);
  });
});
