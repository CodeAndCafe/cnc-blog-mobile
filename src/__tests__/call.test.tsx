import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../App';
import {
  ApiError,
  declineChatCall,
  endChatCall,
  getCallConfig,
  getConversationActiveCall,
  joinChatCall,
  leaveChatCall,
  listActiveCalls,
  setApiBaseUrl,
  setAuthToken,
  startConversationCall,
  subscribeChatStream,
} from '../api/client';
import { NavIcon } from '../components/NavIcons';
import { AppProvider } from '../store/AppContext';
import type { ChatStreamPayload, IChatCall, IChatConversation } from '../types/models';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

const SELF_USER_ID = '550e8400-e29b-41d4-a716-446655440111';
const PEER_USER_ID = '550e8400-e29b-41d4-a716-446655440222';
const CONV_DIRECT_ID = 'c0c0ca11-0001-4000-8000-000000000101';
const CONV_GROUP_ID = 'c0c0ca11-0002-4000-8000-000000000202';
const CALL_ID_1 = 'ca110001-0001-4000-8000-000000000001';
const CALL_ID_2 = 'ca110002-0002-4000-8000-000000000002';

function makeDirectConversation(overrides: Partial<IChatConversation> = {}): IChatConversation {
  return {
    id: CONV_DIRECT_ID,
    kind: 'direct',
    title: 'Minh Nguyễn',
    peerUser: {
      id: PEER_USER_ID,
      username: 'minhnguyen',
      fullName: 'Minh Nguyễn',
      avatarUrl: '/images/minh.png',
    },
    members: [
      {
        id: SELF_USER_ID,
        username: 'hieulm',
        fullName: 'Lương Minh Hiếu',
        avatarUrl: '',
        role: 'member',
      },
      {
        id: PEER_USER_ID,
        username: 'minhnguyen',
        fullName: 'Minh Nguyễn',
        avatarUrl: '/images/minh.png',
        role: 'member',
      },
    ],
    memberCount: 2,
    unreadCount: 0,
    lastMessagePreview: 'Sẵn sàng họp chưa?',
    lastMessageSenderId: PEER_USER_ID,
    lastMessageAt: '2026-12-16T08:10:00.000Z',
    createdAt: '2026-12-16T08:00:00.000Z',
    updatedAt: '2026-12-16T08:10:00.000Z',
    ...overrides,
  };
}

function makeGroupConversation(overrides: Partial<IChatConversation> = {}): IChatConversation {
  return {
    id: CONV_GROUP_ID,
    kind: 'group',
    title: 'Code & Cafe Core',
    peerUser: null,
    members: [
      {
        id: SELF_USER_ID,
        username: 'hieulm',
        fullName: 'Lương Minh Hiếu',
        avatarUrl: '',
        role: 'admin',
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
    lastMessagePreview: 'Daily sync',
    lastMessageSenderId: PEER_USER_ID,
    lastMessageAt: '2026-12-16T08:15:00.000Z',
    createdAt: '2026-12-16T08:00:00.000Z',
    updatedAt: '2026-12-16T08:15:00.000Z',
    ...overrides,
  };
}

function makeCall(overrides: Partial<IChatCall> = {}): IChatCall {
  return {
    id: CALL_ID_1,
    conversationId: CONV_DIRECT_ID,
    conversationKind: 'direct',
    conversationTitle: 'Minh Nguyễn',
    roomName: `cnc-call-${CALL_ID_1}`,
    callType: 'video',
    status: 'ringing',
    initiator: {
      id: PEER_USER_ID,
      username: 'minhnguyen',
      fullName: 'Minh Nguyễn',
      avatarUrl: '/images/minh.png',
    },
    participants: [
      {
        userId: PEER_USER_ID,
        username: 'minhnguyen',
        fullName: 'Minh Nguyễn',
        avatarUrl: '/images/minh.png',
        state: 'joined',
        joinedAt: '2026-12-16T08:20:00.000Z',
      },
      {
        userId: SELF_USER_ID,
        username: 'hieulm',
        fullName: 'Lương Minh Hiếu',
        avatarUrl: '',
        state: 'invited',
      },
    ],
    activeParticipantCount: 1,
    startedAt: '2026-12-16T08:20:00.000Z',
    ...overrides,
  };
}

class MockEventSource {
  static instances: MockEventSource[] = [];
  url: string;
  onopen: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  private listeners = new Map<string, Set<(ev: Event) => void>>();
  closed = false;

  constructor(url: string) {
    this.url = url;
    MockEventSource.instances.push(this);
  }

  addEventListener(type: string, cb: (ev: Event) => void): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(cb);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, cb: (ev: Event) => void): void {
    this.listeners.get(type)?.delete(cb);
  }

  emit(type: string, data: unknown): void {
    const set = this.listeners.get(type);
    if (!set) return;
    const evt = { data: typeof data === 'string' ? data : JSON.stringify(data) } as MessageEvent;
    for (const cb of Array.from(set)) {
      cb(evt);
    }
  }

  close(): void {
    this.closed = true;
  }
}

function readProjectFile(...segments: string[]): string {
  return fs.readFileSync(path.join(PROJECT_ROOT, ...segments), 'utf8');
}

describe('LiveKit Calling API, CallContext, Bubble Handoff & Mobile UI', () => {
  const originalFetch = globalThis.fetch;
  const originalEventSource = globalThis.EventSource;
  const getLynxObj = () =>
    ((globalThis as unknown as { lynx?: Record<string, unknown> }).lynx ??
      ((globalThis as unknown as { lynx?: Record<string, unknown> }).lynx = {}));
  let prevGlobalProps: unknown;
  let prevNativeModules: unknown;

  beforeEach(() => {
    MockEventSource.instances = [];
    const lynxObj = getLynxObj();
    prevGlobalProps = lynxObj.__globalProps;
    prevNativeModules = (globalThis as unknown as { NativeModules?: unknown }).NativeModules;
    (globalThis as unknown as { EventSource?: unknown }).EventSource = MockEventSource;
    setApiBaseUrl('http://localhost:3001');
    setAuthToken('jwt-call-test');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    (globalThis as unknown as { EventSource?: unknown }).EventSource = originalEventSource;
    getLynxObj().__globalProps = prevGlobalProps;
    (globalThis as unknown as { NativeModules?: unknown }).NativeModules = prevNativeModules;
    setApiBaseUrl(null);
    setAuthToken(null);
    vi.restoreAllMocks();
  });

  it('calls all 8 LiveKit REST endpoints with exact routes/payloads and normalizes DTOs + ApiError codes', async () => {
    const sampleCall = makeCall();
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/api/chat/calls/config') && method === 'GET') {
        return Promise.resolve(
          new Response(
            JSON.stringify({ configured: true, livekitUrl: 'wss://lk.codeandcafe.com' }),
            { status: 200 },
          ),
        );
      }
      if (url.endsWith('/api/chat/calls/active') && method === 'GET') {
        return Promise.resolve(new Response(JSON.stringify({ calls: [sampleCall] }), { status: 200 }));
      }
      if (url.endsWith(`/api/chat/conversations/${CONV_DIRECT_ID}/call/active`) && method === 'GET') {
        return Promise.resolve(new Response(JSON.stringify({ call: sampleCall }), { status: 200 }));
      }
      if (url.endsWith(`/api/chat/conversations/${CONV_DIRECT_ID}/call/start`) && method === 'POST') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              call: sampleCall,
              livekitUrl: 'wss://lk.codeandcafe.com',
              token: 'lk-jwt-start',
              roomName: sampleCall.roomName,
              identity: SELF_USER_ID,
              joinedExisting: false,
            }),
            { status: 201 },
          ),
        );
      }
      if (url.endsWith(`/api/chat/calls/${CALL_ID_1}/join`) && method === 'POST') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              call: { ...sampleCall, status: 'active', activeParticipantCount: 2 },
              livekitUrl: 'wss://lk.codeandcafe.com',
              token: 'lk-jwt-join',
              roomName: sampleCall.roomName,
              identity: SELF_USER_ID,
              joinedExisting: true,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.endsWith(`/api/chat/calls/${CALL_ID_1}/decline`) && method === 'POST') {
        return Promise.resolve(
          new Response(
            JSON.stringify({ call: { ...sampleCall, status: 'declined', endReason: 'declined' } }),
            { status: 200 },
          ),
        );
      }
      if (url.endsWith(`/api/chat/calls/${CALL_ID_1}/leave`) && method === 'POST') {
        return Promise.resolve(
          new Response(
            JSON.stringify({ call: { ...sampleCall, status: 'ended', endReason: 'completed' } }),
            { status: 200 },
          ),
        );
      }
      if (url.endsWith(`/api/chat/calls/${CALL_ID_1}/end`) && method === 'POST') {
        return Promise.resolve(
          new Response(
            JSON.stringify({ call: { ...sampleCall, status: 'ended', endReason: 'completed' } }),
            { status: 200 },
          ),
        );
      }
      if (url.endsWith(`/api/chat/conversations/${CONV_GROUP_ID}/call/start`) && method === 'POST') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              status: 503,
              code: 'LIVEKIT_NOT_CONFIGURED',
              message: 'Video/audio calling is not configured on this server',
            }),
            { status: 503 },
          ),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const cfg = await getCallConfig();
    expect(cfg).toEqual({ configured: true, livekitUrl: 'wss://lk.codeandcafe.com' });

    const activeList = await listActiveCalls();
    expect(activeList.calls).toHaveLength(1);
    expect(activeList.calls[0].initiator.avatarUrl).toBe('http://localhost:3001/images/minh.png');

    const convActive = await getConversationActiveCall(CONV_DIRECT_ID);
    expect(convActive.call?.id).toBe(CALL_ID_1);

    const started = await startConversationCall(CONV_DIRECT_ID, 'video');
    expect(started.token).toBe('lk-jwt-start');
    expect(started.joinedExisting).toBe(false);
    const startCallArgs = fetchMock.mock.calls.find(([u]) =>
      String(u).includes(`/api/chat/conversations/${CONV_DIRECT_ID}/call/start`),
    );
    expect(JSON.parse(String(startCallArgs?.[1]?.body))).toEqual({ callType: 'video' });

    const joined = await joinChatCall(CALL_ID_1);
    expect(joined.joinedExisting).toBe(true);
    expect(joined.call.status).toBe('active');

    const declined = await declineChatCall(CALL_ID_1);
    expect(declined.call.status).toBe('declined');

    const left = await leaveChatCall(CALL_ID_1);
    expect(left.call.status).toBe('ended');

    const ended = await endChatCall(CALL_ID_1);
    expect(ended.call.endReason).toBe('completed');

    await expect(startConversationCall(CONV_GROUP_ID, 'audio')).rejects.toSatisfy((err: unknown) => {
      return err instanceof ApiError && err.status === 503 && err.code === 'LIVEKIT_NOT_CONFIGURED';
    });
  });

  it('parses call_started, call_updated, and call_ended SSE payloads inside subscribeChatStream', () => {
    const events: ChatStreamPayload[] = [];
    const unsubscribe = subscribeChatStream('jwt-call-test', (ev) => {
      events.push(ev);
    });

    expect(MockEventSource.instances).toHaveLength(1);
    const es = MockEventSource.instances[0];
    const incoming = makeCall();

    es.emit('chat', {
      kind: 'call_started',
      totalUnread: 2,
      conversationId: CONV_DIRECT_ID,
      call: incoming,
    });
    es.emit('chat', {
      kind: 'call_updated',
      totalUnread: 2,
      conversationId: CONV_DIRECT_ID,
      call: { ...incoming, status: 'active', activeParticipantCount: 2 },
    });
    es.emit('chat', {
      kind: 'call_ended',
      totalUnread: 2,
      conversationId: CONV_DIRECT_ID,
      call: { ...incoming, status: 'ended', endReason: 'completed' },
    });

    expect(events).toHaveLength(3);
    expect(events[0].kind).toBe('call_started');
    expect(events[0].call?.id).toBe(CALL_ID_1);
    expect(events[0].call?.initiator.avatarUrl).toBe('http://localhost:3001/images/minh.png');
    expect(events[1].kind).toBe('call_updated');
    expect(events[1].call?.status).toBe('active');
    expect(events[2].kind).toBe('call_ended');
    expect(events[2].call?.endReason).toBe('completed');

    unsubscribe();
  });

  it('handles SSE call_started -> IncomingCallSheet -> Accept Video / call_updated / call_ended and host callActionRequested', async () => {
    const bridgeCalls: Array<{ name: string; data: Record<string, unknown> }> = [];
    (globalThis as unknown as { NativeModules?: unknown }).NativeModules = {
      bridge: {
        call: vi.fn((name: string, data: Record<string, unknown>, cb?: (res: unknown) => void) => {
          bridgeCalls.push({ name, data });
          cb?.({ ok: true });
        }),
      },
    };

    const incomingCall = makeCall();
    const joinedCall: IChatCall = {
      ...incomingCall,
      status: 'active',
      activeParticipantCount: 2,
      participants: incomingCall.participants.map((p) => ({ ...p, state: 'joined' })),
    };

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.includes('/api/users/profile')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ id: SELF_USER_ID, username: 'hieulm', email: 'hieulm@cnc.dev' }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/posts?')) {
        return Promise.resolve(
          new Response(JSON.stringify({ posts: [], totalPosts: 0, totalPage: 1, currentPage: 1 }), {
            status: 200,
          }),
        );
      }
      if (url.includes('/api/categories')) {
        return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }));
      }
      if (url.includes('/api/notifications')) {
        return Promise.resolve(
          new Response(JSON.stringify({ notifications: [], unreadCount: 0 }), { status: 200 }),
        );
      }
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              totalUnread: 0,
              conversations: [makeDirectConversation(), makeGroupConversation()],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/chat/calls/config')) {
        return Promise.resolve(
          new Response(JSON.stringify({ configured: true, livekitUrl: 'wss://lk.codeandcafe.com' }), {
            status: 200,
          }),
        );
      }
      if (url.includes('/api/chat/calls/active')) {
        return Promise.resolve(new Response(JSON.stringify({ calls: [] }), { status: 200 }));
      }
      if (url.includes(`/api/chat/calls/${CALL_ID_1}/join`) && method === 'POST') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              call: joinedCall,
              livekitUrl: 'wss://lk.codeandcafe.com',
              token: 'lk-accept-video-jwt',
              roomName: incomingCall.roomName,
              identity: SELF_USER_ID,
              joinedExisting: true,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/chat/calls/${CALL_ID_1}/leave`) && method === 'POST') {
        return Promise.resolve(
          new Response(
            JSON.stringify({ call: { ...joinedCall, status: 'ended', endReason: 'completed' } }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/messages')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ conversation: makeDirectConversation(), messages: [] }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response('{}', { status: 200 }));
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    getLynxObj().__globalProps = {
      apiBaseUrl: 'http://localhost:3001',
      token: 'jwt-call-test',
      userId: SELF_USER_ID,
      locale: 'vi',
      theme: 'dark',
    };

    const { container, getByText } = render(<App />);

    await waitFor(() => {
      const chatEs = MockEventSource.instances.find((es) => es.url.includes('/api/chat/stream'));
      expect(chatEs).toBeDefined();
    });

    // Single shared chat SSE stream (never opened twice)
    const chatStreams = MockEventSource.instances.filter((es) => es.url.includes('/api/chat/stream'));
    expect(chatStreams).toHaveLength(1);
    const chatEs = chatStreams[0];

    // 1. Incoming video call SSE event -> opens IncomingCallSheet
    act(() => {
      chatEs.emit('chat', {
        kind: 'call_started',
        totalUnread: 0,
        conversationId: CONV_DIRECT_ID,
        call: incomingCall,
      });
    });

    await waitFor(() => {
      expect(container.querySelector('.incoming-call-sheet-card')).not.toBeNull();
      expect(getByText('Minh Nguyễn')).toBeTruthy();
      expect(getByText('Nghe thoại')).toBeTruthy();
      expect(getByText('Nghe video')).toBeTruthy();
      expect(getByText('Từ chối')).toBeTruthy();
    });

    // 2. Tap Accept Video -> calls join API & NativeModules.bridge.call('call.joinSession')
    const acceptVideoBtn = container.querySelector('.incoming-call-action--video');
    expect(acceptVideoBtn).not.toBeNull();
    fireEvent.tap(acceptVideoBtn!);

    await waitFor(() => {
      expect(container.querySelector('.incoming-call-sheet-card')).toBeNull();
      const joinBridgeCall = bridgeCalls.find((c) => c.name === 'call.joinSession');
      expect(joinBridgeCall).toBeDefined();
      expect(joinBridgeCall?.data.token).toBe('lk-accept-video-jwt');
      expect(joinBridgeCall?.data.initialVideo).toBe(true);
      expect(joinBridgeCall?.data.livekitUrl).toBe('wss://lk.codeandcafe.com');
    });

    // 3. SSE call_updated propagates to host via call.updateState
    act(() => {
      chatEs.emit('chat', {
        kind: 'call_updated',
        totalUnread: 0,
        conversationId: CONV_DIRECT_ID,
        call: { ...joinedCall, activeParticipantCount: 3 },
      });
    });

    await waitFor(() => {
      const updateBridgeCall = bridgeCalls.find((c) => c.name === 'call.updateState');
      expect(updateBridgeCall).toBeDefined();
    });

    // 4. Host emits callActionRequested ('leave') -> executes authenticated leaveChatCall
    const emitter = (
      getLynxObj().getJSModule as (name: string) => { emit?: (evt: string, data?: unknown) => void }
    )('GlobalEventEmitter');
    act(() => {
      emitter.emit?.('callActionRequested', [{ action: 'leave', callId: CALL_ID_1 }]);
    });

    await waitFor(() => {
      const leaveFetch = fetchMock.mock.calls.find(([u]) =>
        String(u).includes(`/api/chat/calls/${CALL_ID_1}/leave`),
      );
      expect(leaveFetch).toBeDefined();
      const endBridgeCall = bridgeCalls.find((c) => c.name === 'call.endSession');
      expect(endBridgeCall).toBeDefined();
    });
  });

  it('skips IncomingCallSheet in Bubble mode and routes start/join via call.openInMainApp bridge', async () => {
    const bridgeCalls: Array<{ name: string; data: Record<string, unknown> }> = [];
    (globalThis as unknown as { NativeModules?: unknown }).NativeModules = {
      bridge: {
        call: vi.fn((name: string, data: Record<string, unknown>, cb?: (res: unknown) => void) => {
          bridgeCalls.push({ name, data });
          cb?.({ ok: true, opened: true });
        }),
      },
    };

    const ongoingCall = makeCall({ id: CALL_ID_2, status: 'ringing', callType: 'audio' });
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/users/profile')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ id: SELF_USER_ID, username: 'hieulm', email: 'hieulm@cnc.dev' }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ totalUnread: 0, conversations: [makeDirectConversation()] }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_DIRECT_ID}/messages`)) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ conversation: makeDirectConversation(), messages: [] }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/chat/calls/config')) {
        return Promise.resolve(
          new Response(JSON.stringify({ configured: true }), { status: 200 }),
        );
      }
      if (url.includes('/api/chat/calls/active')) {
        return Promise.resolve(new Response(JSON.stringify({ calls: [] }), { status: 200 }));
      }
      return Promise.resolve(new Response('{}', { status: 200 }));
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    getLynxObj().__globalProps = {
      apiBaseUrl: 'http://localhost:3001',
      token: 'jwt-call-test',
      userId: SELF_USER_ID,
      locale: 'vi',
      isBubble: true,
      initialConversationId: CONV_DIRECT_ID,
    };

    const { container } = render(<App />);

    await waitFor(() => {
      expect(container.querySelector('.chat-thread-call-video-btn')).not.toBeNull();
      expect(MockEventSource.instances.some((es) => es.url.includes('/api/chat/stream'))).toBe(true);
    });

    const chatEs = MockEventSource.instances.find((es) => es.url.includes('/api/chat/stream'))!;

    // 1. Incoming call SSE in Bubble mode MUST NOT render IncomingCallSheet,
    //    but DOES render the ongoing active-call banner in thread header
    act(() => {
      chatEs.emit('chat', {
        kind: 'call_started',
        totalUnread: 0,
        conversationId: CONV_DIRECT_ID,
        call: ongoingCall,
      });
    });

    await waitFor(() => {
      expect(container.querySelector('.incoming-call-sheet-card')).toBeNull();
      expect(container.querySelector('.chat-active-call-banner')).not.toBeNull();
    });

    // 2. Tap Video Call orb -> routes via call.openInMainApp (action: 'start'), NEVER calls REST /start
    fireEvent.tap(container.querySelector('.chat-thread-call-video-btn')!);
    await waitFor(() => {
      const openCall = bridgeCalls.find(
        (c) => c.name === 'call.openInMainApp' && c.data.action === 'start',
      );
      expect(openCall).toBeDefined();
      expect(openCall?.data.conversationId).toBe(CONV_DIRECT_ID);
      expect(openCall?.data.callType).toBe('video');
    });

    // 3. Tap Join pill on ongoing call banner -> routes via call.openInMainApp (action: 'join')
    fireEvent.tap(container.querySelector('.chat-active-call-join-btn')!);
    await waitFor(() => {
      const openJoin = bridgeCalls.find(
        (c) => c.name === 'call.openInMainApp' && c.data.action === 'join',
      );
      expect(openJoin).toBeDefined();
      expect(openJoin?.data.callId).toBe(CALL_ID_2);
      expect(openJoin?.data.conversationId).toBe(CONV_DIRECT_ID);
    });

    expect(
      fetchMock.mock.calls.some(([u]) => String(u).includes('/call/start') || String(u).includes('/join')),
    ).toBe(false);
  });

  it('renders ChatScreen header Audio/Video buttons, ongoing call banner, and graceful 503 error banner', async () => {
    const bridgeCalls: Array<{ name: string; data: Record<string, unknown> }> = [];
    (globalThis as unknown as { NativeModules?: unknown }).NativeModules = {
      bridge: {
        call: vi.fn((name: string, data: Record<string, unknown>, cb?: (res: unknown) => void) => {
          bridgeCalls.push({ name, data });
          cb?.({ ok: true });
        }),
      },
    };

    const groupActiveCall = makeCall({
      id: CALL_ID_2,
      conversationId: CONV_GROUP_ID,
      conversationKind: 'group',
      conversationTitle: 'Code & Cafe Core',
      callType: 'video',
      status: 'active',
      activeParticipantCount: 3,
    });

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.includes('/api/users/profile')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ id: SELF_USER_ID, username: 'hieulm', email: 'hieulm@cnc.dev' }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ totalUnread: 0, conversations: [makeGroupConversation()] }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_GROUP_ID}/messages`)) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ conversation: makeGroupConversation(), messages: [] }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/chat/calls/config')) {
        return Promise.resolve(
          new Response(JSON.stringify({ configured: false }), { status: 200 }),
        );
      }
      if (url.includes('/api/chat/calls/active')) {
        return Promise.resolve(
          new Response(JSON.stringify({ calls: [groupActiveCall] }), { status: 200 }),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_GROUP_ID}/call/start`) && method === 'POST') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              status: 503,
              code: 'LIVEKIT_NOT_CONFIGURED',
              message: 'Video/audio calling is not configured on this server',
            }),
            { status: 503 },
          ),
        );
      }
      return Promise.resolve(new Response('{}', { status: 200 }));
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    getLynxObj().__globalProps = {
      apiBaseUrl: 'http://localhost:3001',
      token: 'jwt-call-test',
      userId: SELF_USER_ID,
      locale: 'en',
      initialConversationId: CONV_GROUP_ID,
    };

    const { container, getByText } = render(<App />);

    await waitFor(() => {
      expect(container.querySelector('.chat-thread-call-audio-btn')).not.toBeNull();
      expect(container.querySelector('.chat-thread-call-video-btn')).not.toBeNull();
      expect(container.querySelector('.chat-active-call-banner')).not.toBeNull();
      expect(getByText('Join call')).toBeTruthy();
      expect(getByText('3 in call')).toBeTruthy();
    });

    // Tap Audio Call button -> backend returns 503 -> displays localized unconfigured error pill
    fireEvent.tap(container.querySelector('.chat-thread-call-audio-btn')!);

    await waitFor(() => {
      expect(container.querySelector('.chat-call-error-pill')).not.toBeNull();
      expect(getByText('Audio and video calling is not configured on this server.')).toBeTruthy();
    });
    expect(bridgeCalls.some((c) => c.name === 'call.joinSession')).toBe(false);
  });

  it('renders phone, video, and phone-off NavIcons and wires host shells + i18n cleanly', () => {
    for (const iconName of ['phone', 'video', 'phone-off'] as const) {
      const view = render(
        <AppProvider initialTheme="dark" initialLocale="vi">
          <NavIcon name={iconName} size={20} color="var(--color-01)" />
        </AppProvider>,
      );
      const img = view.container.querySelector('image');
      expect(img).not.toBeNull();
      expect(img?.getAttribute('src')).toMatch(/^data:image\/svg\+xml,/);
      view.unmount();
    }

    // Verify both Android Web Shell and Web Preview host wire the shared LiveKit overlay & bridge hooks
    const sharedHostBridge = readProjectFile('android-web-shell', 'src', 'shell', 'useLynxHostBridge.ts');
    const androidShell = `${readProjectFile('android-web-shell', 'src', 'App.tsx')}\n${sharedHostBridge}`;
    const webPreview = `${readProjectFile('web-preview', 'src', 'App.tsx')}\n${sharedHostBridge}`;
    for (const hostCode of [androidShell, webPreview]) {
      expect(hostCode).toContain('LiveKitCallOverlay');
      expect(hostCode).toContain("case 'call.ready':");
      expect(hostCode).toContain("case 'call.setIncomingAlert':");
      expect(hostCode).toContain("case 'call.joinSession':");
      expect(hostCode).toContain("case 'call.endSession':");
      expect(hostCode).toContain("case 'call.updateState':");
      expect(hostCode).toContain("case 'call.openInMainApp':");
      expect(hostCode).toContain('callReadyRef');
      expect(hostCode).toContain('__cncCallPermissionsResult');
      expect(hostCode).toContain('__cncCallAction');
      expect(hostCode).toContain('__cncAppResumed');
      expect(hostCode).toContain("sendGlobalEvent('callDeepLink'");
      expect(hostCode).toContain("sendGlobalEvent('callSessionState'");
      expect(hostCode).toContain("sendGlobalEvent('callActionRequested'");
      expect(hostCode).toContain("sendGlobalEvent('appResumed'");
    }

    // Verify Android native call reliability & incoming notification contracts
    const manifestXml = readProjectFile('android', 'app', 'src', 'main', 'AndroidManifest.xml');
    const stringsXml = readProjectFile('android', 'app', 'src', 'main', 'res', 'values', 'strings.xml');
    const callNotifKt = readProjectFile(
      'android',
      'app',
      'src',
      'main',
      'java',
      'com',
      'codeandcafe',
      'blog',
      'CallNotificationManager.kt',
    );
    const callReceiverKt = readProjectFile(
      'android',
      'app',
      'src',
      'main',
      'java',
      'com',
      'codeandcafe',
      'blog',
      'CallNotificationActionReceiver.kt',
    );
    const callAudioKt = readProjectFile(
      'android',
      'app',
      'src',
      'main',
      'java',
      'com',
      'codeandcafe',
      'blog',
      'CallAudioManager.kt',
    );
    const mainActivityKt = readProjectFile(
      'android',
      'app',
      'src',
      'main',
      'java',
      'com',
      'codeandcafe',
      'blog',
      'MainActivity.kt',
    );
    const bridgeKt = readProjectFile(
      'android',
      'app',
      'src',
      'main',
      'java',
      'com',
      'codeandcafe',
      'blog',
      'bridge',
      'AndroidBridge.kt',
    );
    expect(manifestXml).toContain('android.permission.USE_FULL_SCREEN_INTENT');
    expect(manifestXml).toContain('android.permission.VIBRATE');
    expect(manifestXml).toContain('android:name=".CallNotificationActionReceiver"');
    expect(stringsXml).toContain('call_incoming_action_decline');
    expect(stringsXml).not.toMatch(/[—–]/);
    expect(callNotifKt).toContain('Notification.FLAG_INSISTENT');
    expect(callNotifKt).toContain('setFullScreenIntent');
    expect(callNotifKt).toContain('fun showOngoingCall(');
    expect(callNotifKt).toContain('fun cancelOngoingCall()');
    expect(callReceiverKt).toContain('goAsync()');
    expect(callReceiverKt).toContain('/decline');
    expect(callAudioKt).toContain('fun setIncomingCallAlert(');
    expect(callAudioKt).toContain('RINGER_MODE_NORMAL');
    expect(callAudioKt).toContain('RINGER_MODE_VIBRATE');
    expect(callAudioKt).toContain('RINGER_MODE_SILENT');
    expect(mainActivityKt).toContain('isCallSessionActive');
    expect(mainActivityKt).toContain('isRequestingCallPermissions');
    expect(mainActivityKt).toContain('setShowWhenLocked');
    expect(mainActivityKt).toContain('dispatchAppResumed');
    expect(bridgeKt).toContain('fun setIncomingCallAlert(');

    // Verify i18n parity & zero em/en dashes across call keys
    const viJson = JSON.parse(readProjectFile('src', 'locales', 'vi.json')) as {
      call: Record<string, string>;
    };
    const enJson = JSON.parse(readProjectFile('src', 'locales', 'en.json')) as {
      call: Record<string, string>;
    };
    const jaJson = JSON.parse(readProjectFile('src', 'locales', 'ja.json')) as {
      call: Record<string, string>;
    };
    const viKeys = Object.keys(viJson.call).sort();
    expect(viKeys.length).toBeGreaterThanOrEqual(20);
    expect(Object.keys(enJson.call).sort()).toEqual(viKeys);
    expect(Object.keys(jaJson.call).sort()).toEqual(viKeys);
    for (const val of Object.values(viJson.call)) {
      expect(val).not.toMatch(/[—–]/);
    }
  });

  it('handles Decline, callDeepLink join/incoming, and callSessionState permission error recovery', async () => {
    const bridgeCalls: Array<{ name: string; data: Record<string, unknown> }> = [];
    (globalThis as unknown as { NativeModules?: unknown }).NativeModules = {
      bridge: {
        call: vi.fn((name: string, data: Record<string, unknown>, cb?: (res: unknown) => void) => {
          bridgeCalls.push({ name, data });
          cb?.({ ok: true });
        }),
      },
    };

    const incomingCall = makeCall({ id: CALL_ID_1, callType: 'audio', status: 'ringing' });
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.includes('/api/users/profile')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ id: SELF_USER_ID, username: 'hieulm', email: 'hieulm@cnc.dev' }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/posts?')) {
        return Promise.resolve(
          new Response(JSON.stringify({ posts: [], totalPosts: 0, totalPage: 1, currentPage: 1 }), {
            status: 200,
          }),
        );
      }
      if (url.includes('/api/categories') || url.includes('/api/notifications')) {
        return Promise.resolve(
          new Response(JSON.stringify({ notifications: [], unreadCount: 0 }), { status: 200 }),
        );
      }
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ totalUnread: 0, conversations: [makeDirectConversation()] }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_DIRECT_ID}/messages`)) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ conversation: makeDirectConversation(), messages: [] }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/chat/calls/config')) {
        return Promise.resolve(new Response(JSON.stringify({ configured: true }), { status: 200 }));
      }
      if (url.includes('/api/chat/calls/active')) {
        return Promise.resolve(new Response(JSON.stringify({ calls: [] }), { status: 200 }));
      }
      if (url.includes(`/api/chat/calls/${CALL_ID_1}/decline`) && method === 'POST') {
        return Promise.resolve(
          new Response(
            JSON.stringify({ call: { ...incomingCall, status: 'declined', endReason: 'declined' } }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/chat/calls/${CALL_ID_2}/join`) && method === 'POST') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              call: makeCall({ id: CALL_ID_2, status: 'active', activeParticipantCount: 2 }),
              livekitUrl: 'wss://lk.codeandcafe.com',
              token: 'lk-deeplink-jwt',
              roomName: `cnc-call-${CALL_ID_2}`,
              identity: SELF_USER_ID,
              joinedExisting: true,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/chat/calls/${CALL_ID_2}/leave`) && method === 'POST') {
        return Promise.resolve(
          new Response(
            JSON.stringify({ call: makeCall({ id: CALL_ID_2, status: 'ended', endReason: 'completed' }) }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response('{}', { status: 200 }));
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    getLynxObj().__globalProps = {
      apiBaseUrl: 'http://localhost:3001',
      token: 'jwt-call-test',
      userId: SELF_USER_ID,
      locale: 'en',
    };

    const { container, getByText } = render(<App />);

    await waitFor(() => {
      expect(MockEventSource.instances.some((es) => es.url.includes('/api/chat/stream'))).toBe(true);
    });

    const chatEs = MockEventSource.instances.find((es) => es.url.includes('/api/chat/stream'))!;

    // 1. Audio incoming call shows Decline + Accept Audio (no Accept Video button)
    act(() => {
      chatEs.emit('chat', {
        kind: 'call_started',
        totalUnread: 0,
        conversationId: CONV_DIRECT_ID,
        call: incomingCall,
      });
    });

    await waitFor(() => {
      expect(container.querySelector('.incoming-call-action--decline')).not.toBeNull();
      expect(container.querySelector('.incoming-call-action--audio')).not.toBeNull();
      expect(container.querySelector('.incoming-call-action--video')).toBeNull();
    });

    // 2. Tap Decline -> calls POST /decline and hides sheet
    fireEvent.tap(container.querySelector('.incoming-call-action--decline')!);
    await waitFor(() => {
      expect(container.querySelector('.incoming-call-sheet-card')).toBeNull();
      expect(
        fetchMock.mock.calls.some(([u]) => String(u).includes(`/api/chat/calls/${CALL_ID_1}/decline`)),
      ).toBe(true);
    });

    // 3. Emit callDeepLink ('join') -> opens conversation thread and joins via call.joinSession
    const emitter = (
      getLynxObj().getJSModule as (name: string) => { emit?: (evt: string, data?: unknown) => void }
    )('GlobalEventEmitter');
    act(() => {
      emitter.emit?.('callDeepLink', [
        { conversationId: CONV_DIRECT_ID, callId: CALL_ID_2, callType: 'video', action: 'join' },
      ]);
    });

    await waitFor(() => {
      const joinBridge = bridgeCalls.find((c) => c.name === 'call.joinSession');
      expect(joinBridge).toBeDefined();
      expect(joinBridge?.data.token).toBe('lk-deeplink-jwt');
    });

    // 4. Emit callSessionState PERMISSION_DENIED -> surfaces localized error and cleans up via /leave
    act(() => {
      emitter.emit?.('callSessionState', [
        {
          callId: CALL_ID_2,
          phase: 'error',
          minimized: false,
          errorCode: 'PERMISSION_DENIED',
        },
      ]);
    });

    await waitFor(() => {
      expect(getByText('Microphone or camera permission is required for calling.')).toBeTruthy();
      expect(
        fetchMock.mock.calls.some(([u]) => String(u).includes(`/api/chat/calls/${CALL_ID_2}/leave`)),
      ).toBe(true);
    });

    // 5. Regression guard for LiveKitCallOverlay stale-phase ref lifecycle, adaptive quality, and Fit/Fill framing:
    //    Ensure phaseRef is updated synchronously via updatePhase and minimized-sync skips new callId mounts
    const overlaySrc = readProjectFile('android-web-shell', 'src', 'call', 'LiveKitCallOverlay.tsx');
    const overlayCss = readProjectFile('android-web-shell', 'src', 'call', 'LiveKitCallOverlay.css');
    expect(overlaySrc).toContain('phaseRef.current = next;');
    expect(overlaySrc).toContain('lastSyncedMinimizedRef');
    expect(overlaySrc).toContain('if (!prev || prev.callId !== callId)');
    expect(overlaySrc).toContain('if (!hasConnected) return;');
    // setPhase should only be called inside updatePhase (so phaseRef.current always updates synchronously)
    expect(overlaySrc.match(/\bsetPhase\(/g) ?? []).toHaveLength(1);
    // Mobile-safe hardware H.264 adaptive quality, fallback ladder & smart Fit/Fill framing contracts
    expect(overlaySrc).toContain("pixelDensity: 'screen'");
    expect(overlaySrc).toContain('dynacast: true');
    expect(overlaySrc).toContain('VideoPresets.h720');
    expect(overlaySrc).toContain('VideoPresets.h540');
    expect(overlaySrc).toContain("videoCodec: 'h264'");
    expect(overlaySrc).toContain("degradationPreference: 'balanced'");
    expect(overlaySrc).toContain('enableCameraWithFallback');
    expect(overlaySrc).toContain('Promise.allSettled');
    expect(overlaySrc).toContain('DisconnectReason.DUPLICATE_IDENTITY');
    expect(overlaySrc).toContain('isOutgoingCallInitiator');
    expect(overlaySrc).toContain('maxRetries: 4');
    expect(overlaySrc).toContain('peerConnectionTimeout: 20_000');
    expect(overlaySrc).toContain('websocketTimeout: 15_000');
    expect(overlaySrc).toContain('simulcast: true');
    expect(overlaySrc).toContain('dtx: true');
    expect(overlaySrc).toContain('red: true');
    expect(overlaySrc).toContain('backupCodec: true');
    expect(overlaySrc).toContain('onLoadedMetadata');
    expect(overlaySrc).toContain('onResize');
    expect(overlaySrc).toContain('shouldUseContainForAspect');
    expect(overlaySrc).toContain('lk-fit-toggle-btn');
    expect(overlayCss).toContain('aspect-ratio: 3 / 4');
    expect(overlayCss).toContain('object-fit: contain');
    expect(overlayCss).toContain('.lk-overlay-root--light .lk-icon-orb {');
    expect(overlayCss.match(/^\.lk-icon-orb\s*\{/gm) ?? []).toHaveLength(1);
    expect(overlayCss.match(/^\.lk-fit-toggle-btn\s*\{/gm) ?? []).toHaveLength(1);
    // Zero em/en dashes in LiveKitCallOverlay Vietnamese UI copy
    expect(overlaySrc).not.toMatch(/[—–]/);
  });

  it('auto-reconnects subscribeChatStream after fatal CLOSED with backoff, calls onResync during fallback polling, and supports immediate reconnect()', async () => {
    vi.useFakeTimers();
    try {
      class ReconnectMockEventSource extends MockEventSource {
        static created: ReconnectMockEventSource[] = [];
        readyState = 0;
        constructor(url: string) {
          super(url);
          ReconnectMockEventSource.created.push(this);
        }
        triggerClosedError(): void {
          this.readyState = 2;
          this.onerror?.(new Event('error'));
        }
        triggerOpen(): void {
          this.readyState = 1;
          this.onopen?.(new Event('open'));
        }
      }
      ReconnectMockEventSource.created = [];
      (globalThis as unknown as { EventSource?: unknown }).EventSource = ReconnectMockEventSource;

      const onResync = vi.fn();
      const statuses: boolean[] = [];
      globalThis.fetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes('/api/chat/conversations?')) {
          return Promise.resolve(
            new Response(JSON.stringify({ totalUnread: 0, conversations: [] }), { status: 200 }),
          );
        }
        return Promise.resolve(new Response('{}', { status: 200 }));
      }) as unknown as typeof fetch;

      const sub = subscribeChatStream(
        'jwt-reconnect-test',
        () => {},
        (connected) => statuses.push(connected),
        undefined,
        onResync,
      );

      expect(ReconnectMockEventSource.created).toHaveLength(1);
      const first = ReconnectMockEventSource.created[0];
      first.triggerClosedError();

      // Flush immediate fallback poll async microtasks -> triggers onResync for active calls
      await vi.advanceTimersByTimeAsync(0);
      expect(first.closed).toBe(true);
      expect(onResync).toHaveBeenCalledTimes(1);

      // Exponential backoff reconnect #1 at 1500ms
      vi.advanceTimersByTime(1499);
      expect(ReconnectMockEventSource.created).toHaveLength(1);
      vi.advanceTimersByTime(1);
      expect(ReconnectMockEventSource.created).toHaveLength(2);

      // Fail again -> backoff #2 at 3000ms
      const second = ReconnectMockEventSource.created[1];
      second.triggerClosedError();
      vi.advanceTimersByTime(2999);
      expect(ReconnectMockEventSource.created).toHaveLength(2);
      vi.advanceTimersByTime(1);
      expect(ReconnectMockEventSource.created).toHaveLength(3);

      // Immediate reconnect() when closed creates a fresh EventSource right away
      const third = ReconnectMockEventSource.created[2];
      third.triggerClosedError();
      sub.reconnect();
      expect(ReconnectMockEventSource.created).toHaveLength(4);

      // Once open, reconnect() is a no-op
      const fourth = ReconnectMockEventSource.created[3];
      fourth.triggerOpen();
      sub.reconnect();
      expect(ReconnectMockEventSource.created).toHaveLength(4);
      expect(statuses[statuses.length - 1]).toBe(true);

      sub();
    } finally {
      vi.useRealTimers();
    }
  });

  it('emits call.ready, toggles call.setIncomingAlert, auto-dismisses incoming sheet after timeout, clears stale dismissal on callDeepLink, and resyncs on appResumed', async () => {
    const bridgeCalls: Array<{ name: string; data: Record<string, unknown> }> = [];
    (globalThis as unknown as { NativeModules?: unknown }).NativeModules = {
      bridge: {
        call: vi.fn((name: string, data: Record<string, unknown>, cb?: (res: unknown) => void) => {
          bridgeCalls.push({ name, data });
          cb?.({ ok: true });
        }),
      },
    };

    const incomingCall = makeCall({
      id: CALL_ID_1,
      startedAt: new Date(Date.now() - 44_500).toISOString(),
    });
    let activeCallsFetchCount = 0;

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.includes('/api/users/profile')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ id: SELF_USER_ID, username: 'hieulm', email: 'hieulm@cnc.dev' }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/posts?')) {
        return Promise.resolve(
          new Response(JSON.stringify({ posts: [], totalPosts: 0, totalPage: 1, currentPage: 1 }), {
            status: 200,
          }),
        );
      }
      if (url.includes('/api/categories') || url.includes('/api/notifications')) {
        return Promise.resolve(
          new Response(JSON.stringify({ notifications: [], unreadCount: 0 }), { status: 200 }),
        );
      }
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ totalUnread: 0, conversations: [makeDirectConversation()] }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_DIRECT_ID}/messages`)) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ conversation: makeDirectConversation(), messages: [] }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_DIRECT_ID}/call/active`)) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              call: makeCall({ id: CALL_ID_1, startedAt: new Date().toISOString() }),
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/chat/calls/config')) {
        return Promise.resolve(new Response(JSON.stringify({ configured: true }), { status: 200 }));
      }
      if (url.includes('/api/chat/calls/active')) {
        activeCallsFetchCount += 1;
        return Promise.resolve(new Response(JSON.stringify({ calls: [] }), { status: 200 }));
      }
      if (url.includes(`/api/chat/calls/${CALL_ID_1}/decline`) && method === 'POST') {
        return Promise.resolve(
          new Response(
            JSON.stringify({ call: { ...incomingCall, status: 'declined', endReason: 'declined' } }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response('{}', { status: 200 }));
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    getLynxObj().__globalProps = {
      apiBaseUrl: 'http://localhost:3001',
      token: 'jwt-call-test',
      userId: SELF_USER_ID,
      locale: 'vi',
    };

    const { container } = render(<App />);

    await waitFor(() => {
      expect(bridgeCalls.some((c) => c.name === 'call.ready' && c.data.ready === true)).toBe(true);
      expect(MockEventSource.instances.some((es) => es.url.includes('/api/chat/stream'))).toBe(true);
    });

    const chatEs = MockEventSource.instances.find((es) => es.url.includes('/api/chat/stream'))!;

    // 1. Incoming call triggers call.setIncomingAlert({ active: true })
    act(() => {
      chatEs.emit('chat', {
        kind: 'call_started',
        totalUnread: 0,
        conversationId: CONV_DIRECT_ID,
        call: incomingCall,
      });
    });

    await waitFor(() => {
      expect(container.querySelector('.incoming-call-sheet-card')).not.toBeNull();
      expect(
        bridgeCalls.some((c) => c.name === 'call.setIncomingAlert' && c.data.active === true),
      ).toBe(true);
    });

    // 2. Client-side 45s ring timeout auto-dismisses sheet & turns off incoming alert
    await waitFor(
      () => {
        expect(container.querySelector('.incoming-call-sheet-card')).toBeNull();
        expect(
          bridgeCalls.some((c) => c.name === 'call.setIncomingAlert' && c.data.active === false),
        ).toBe(true);
      },
      { timeout: 3000 },
    );

    // 3. Tapping Android notification later (callDeepLink 'incoming') clears stale dismissal and shows sheet
    const emitter = (
      getLynxObj().getJSModule as (name: string) => { emit?: (evt: string, data?: unknown) => void }
    )('GlobalEventEmitter');
    act(() => {
      emitter.emit?.('callDeepLink', [
        { conversationId: CONV_DIRECT_ID, callId: CALL_ID_1, callType: 'video', action: 'incoming' },
      ]);
    });

    await waitFor(() => {
      expect(container.querySelector('.incoming-call-sheet-card')).not.toBeNull();
    });

    // 4. appResumed event triggers immediate active-call resync
    const prevFetchCount = activeCallsFetchCount;
    act(() => {
      emitter.emit?.('appResumed', [{ ts: Date.now() }]);
    });

    await waitFor(() => {
      expect(activeCallsFetchCount).toBeGreaterThan(prevFetchCount);
    });
  });

  it('wires Android safeAreaTop/safeAreaBottom insets into LiveKitCallOverlay and keeps Light Mode end button crimson', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const rootDir = path.resolve(process.cwd());
    const appShellSource = fs.readFileSync(
      path.join(rootDir, 'android-web-shell', 'src', 'App.tsx'),
      'utf8',
    );
    const overlayTsx = fs.readFileSync(
      path.join(rootDir, 'android-web-shell', 'src', 'call', 'LiveKitCallOverlay.tsx'),
      'utf8',
    );
    const overlayCss = fs.readFileSync(
      path.join(rootDir, 'android-web-shell', 'src', 'call', 'LiveKitCallOverlay.css'),
      'utf8',
    );

    // Host shell passes live Android safe-area insets into LiveKitCallOverlay
    expect(appShellSource).toMatch(
      /<LiveKitCallOverlay[\s\S]*safeAreaTop=\{(?:host\.)?safeAreaInsets\.safeAreaTop\}[\s\S]*safeAreaBottom=\{(?:host\.)?safeAreaInsets\.safeAreaBottom\}/,
    );
    // Overlay maps safeAreaTop/safeAreaBottom to --lk-safe-top / --lk-safe-bottom
    expect(overlayTsx).toContain("'--lk-safe-top'");
    expect(overlayTsx).toContain("'--lk-safe-bottom'");
    // Topbar, PiP layer, and bottom controls all honor --lk-safe-top / --lk-safe-bottom
    expect(overlayCss).toContain('max(var(--lk-safe-top, 0px), env(safe-area-inset-top, 0px))');
    expect(overlayCss).toContain(
      'max(var(--lk-safe-bottom, 0px), env(safe-area-inset-bottom, 0px))',
    );
    // Light Mode end-call button specificity beats .lk-overlay-root--light .lk-ctrl-btn
    expect(overlayCss).toContain('.lk-overlay-root--light .lk-ctrl-btn--danger');
    expect(overlayCss).toContain('.lk-pip-pill--light .lk-pip-btn--danger');
  });
});
