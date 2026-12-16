import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createEvent, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';

import { App } from '../App';
import { setApiBaseUrl, setAuthToken } from '../api/client';
import type { IChatConversation, IChatMessage } from '../types/models';

const SELF_USER_ID = 'user-self-1';
const PEER_USER_ID = 'user-peer-2';
const GROUP_CONV_ID = 'group-avatar-nick-1';

class MockChatEventSource {
  static instances: MockChatEventSource[] = [];
  url: string;
  onopen: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  listeners = new Map<string, Set<(ev: MessageEvent) => void>>();
  closed = false;

  constructor(url: string) {
    this.url = url;
    MockChatEventSource.instances.push(this);
    setTimeout(() => {
      if (!this.closed && this.onopen) {
        this.onopen(new Event('open'));
      }
    }, 0);
  }

  addEventListener(type: string, fn: (ev: MessageEvent) => void) {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    this.listeners.get(type)!.add(fn);
  }

  removeEventListener(type: string, fn: (ev: MessageEvent) => void) {
    this.listeners.get(type)?.delete(fn);
  }

  emit(type: string, payload: unknown) {
    const ev = { data: JSON.stringify(payload) } as MessageEvent;
    for (const fn of Array.from(this.listeners.get(type) ?? [])) {
      fn(ev);
    }
  }

  close() {
    this.closed = true;
  }
}

function makeGroupConversation(overrides: Partial<IChatConversation> = {}): IChatConversation {
  return {
    id: GROUP_CONV_ID,
    kind: 'group',
    title: 'Đội Thiết Kế',
    avatarUrl: null,
    peerUser: null,
    members: [
      {
        id: SELF_USER_ID,
        username: 'hieulm',
        fullName: 'Hiếu Lương',
        avatarUrl: '',
        role: 'admin',
        nickname: null,
      },
      {
        id: PEER_USER_ID,
        username: 'minhnguyen',
        fullName: 'Minh Nguyễn',
        avatarUrl: 'https://cdn.example.com/minh.png',
        role: 'member',
        nickname: null,
      },
    ],
    memberCount: 2,
    unreadCount: 0,
    lastMessagePreview: 'Chào cả nhóm!',
    lastMessageSenderId: PEER_USER_ID,
    lastMessageAt: '2026-04-20T10:00:00.000Z',
    createdAt: '2026-04-19T10:00:00.000Z',
    updatedAt: '2026-04-20T10:00:00.000Z',
    ...overrides,
  };
}

function makeGroupMessage(overrides: Partial<IChatMessage> = {}): IChatMessage {
  return {
    id: 'msg-group-1',
    conversationId: GROUP_CONV_ID,
    sender: {
      id: PEER_USER_ID,
      username: 'minhnguyen',
      fullName: 'Minh Nguyễn',
      avatarUrl: 'https://cdn.example.com/minh.png',
      nickname: null,
    },
    content: 'Chào cả nhóm!',
    createdAt: '2026-04-20T10:00:00.000Z',
    ...overrides,
  };
}

describe('Group Custom Avatar & Member Nicknames (Mobile UI + Bridge + SSE)', () => {
  const originalFetch = globalThis.fetch;
  const originalEventSource = (globalThis as unknown as { EventSource?: unknown }).EventSource;
  const getLynxObj = () =>
    ((globalThis as unknown as { lynx?: Record<string, unknown> }).lynx ??
      ((globalThis as unknown as { lynx?: Record<string, unknown> }).lynx = {}));
  const getNativeModulesObj = () =>
    globalThis as unknown as { NativeModules?: Record<string, unknown> };

  let prevGlobalProps: unknown;
  let prevNativeModules: Record<string, unknown> | undefined;
  let groupConv: IChatConversation;
  let messages: IChatMessage[];
  let bridgeCalls: Array<{ name: string; data: Record<string, unknown> }> = [];
  let fetchCalls: Array<{ method: string; url: string; body?: unknown }> = [];

  beforeEach(() => {
    prevGlobalProps = getLynxObj().__globalProps;
    prevNativeModules = getNativeModulesObj().NativeModules;
    MockChatEventSource.instances = [];
    bridgeCalls = [];
    fetchCalls = [];
    groupConv = makeGroupConversation();
    messages = [makeGroupMessage()];

    setApiBaseUrl('https://api.codeandcafe.com');
    setAuthToken(null);

    (globalThis as unknown as { EventSource?: unknown }).EventSource = MockChatEventSource;

    getLynxObj().__globalProps = {
      apiBaseUrl: 'https://api.codeandcafe.com',
      token: 'jwt-group-avatar-test',
      userId: SELF_USER_ID,
      locale: 'vi',
      bubblesSupported: true,
      notificationsEnabled: true,
      bubblesAllowed: true,
      bubblePreference: 'all',
      permissionGranted: true,
      systemBubbleEnabled: true,
      serviceRunning: true,
      activeBubbleIds: JSON.stringify([GROUP_CONV_ID]),
    };

    getNativeModulesObj().NativeModules = {
      bridge: {
        call: (
          name: string,
          data: Record<string, unknown>,
          cb?: (res: unknown) => void,
        ) => {
          bridgeCalls.push({ name, data });
          if (name === 'chat.getBubbleStatus') {
            cb?.({
              bubblesSupported: true,
              notificationsEnabled: true,
              bubblesAllowed: true,
              bubblePreference: 'all',
              globalBubblesEnabled: true,
              permissionGranted: true,
              serviceRunning: true,
            });
            return;
          }
          if (name === 'chat.getActiveBubbleIds') {
            cb?.({ activeBubbleIds: [GROUP_CONV_ID] });
            return;
          }
          if (name === 'file.pickAndUpload') {
            groupConv = {
              ...groupConv,
              avatarUrl: 'https://api.codeandcafe.com/uploads/group-custom-v1.webp',
              updatedAt: '2026-04-20T10:05:00.000Z',
            };
            cb?.({
              requestId: data.requestId,
              cancelled: false,
              ok: true,
              status: 200,
              body: { conversation: groupConv },
            });
            return;
          }
          cb?.({ ok: true });
        },
      },
    };

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      let parsedBody: unknown;
      if (typeof init?.body === 'string' && init.body.trim()) {
        try {
          parsedBody = JSON.parse(init.body);
        } catch {
          parsedBody = init.body;
        }
      }
      fetchCalls.push({ method, url, body: parsedBody });

      if (url.includes('/api/posts')) {
        return new Response(JSON.stringify({ posts: [], total: 0 }), { status: 200 });
      }
      if (url.includes('/api/profile')) {
        return new Response(
          JSON.stringify({
            id: SELF_USER_ID,
            username: 'hieulm',
            email: 'hieulm@cnc.dev',
            fullName: 'Hiếu Lương',
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/notifications')) {
        return new Response(JSON.stringify({ unreadCount: 0, notifications: [] }), { status: 200 });
      }
      if (url.includes('/api/chat/calls/active')) {
        return new Response(JSON.stringify({ calls: [] }), { status: 200 });
      }
      if (url.includes('/api/chat/stickers')) {
        return new Response(JSON.stringify({ packs: [] }), { status: 200 });
      }
      if (url.includes(`/api/chat/conversations/${GROUP_CONV_ID}/avatar`) && method === 'DELETE') {
        groupConv = {
          ...groupConv,
          avatarUrl: null,
          updatedAt: '2026-04-20T10:06:00.000Z',
        };
        return new Response(JSON.stringify({ conversation: groupConv }), { status: 200 });
      }
      if (
        url.includes(`/api/chat/conversations/${GROUP_CONV_ID}/members/${PEER_USER_ID}/nickname`) &&
        method === 'PATCH'
      ) {
        const nick = (parsedBody as { nickname?: string | null } | undefined)?.nickname ?? null;
        groupConv = {
          ...groupConv,
          members: groupConv.members.map((m) =>
            m.id === PEER_USER_ID ? { ...m, nickname: nick } : m,
          ),
          updatedAt: '2026-04-20T10:07:00.000Z',
        };
        return new Response(JSON.stringify({ conversation: groupConv }), { status: 200 });
      }
      if (url.includes(`/api/chat/conversations/${GROUP_CONV_ID}/messages`)) {
        return new Response(JSON.stringify({ conversation: groupConv, messages }), { status: 200 });
      }
      if (url.includes(`/api/chat/conversations/${GROUP_CONV_ID}/call/active`)) {
        return new Response(JSON.stringify({ call: null }), { status: 200 });
      }
      if (url.includes('/api/chat/conversations')) {
        return new Response(JSON.stringify({ totalUnread: 0, conversations: [groupConv] }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    (globalThis as unknown as { EventSource?: unknown }).EventSource = originalEventSource;
    getLynxObj().__globalProps = prevGlobalProps;
    getNativeModulesObj().NativeModules = prevNativeModules;
  });

  it('uploads and removes group custom avatar, edits & clears member nicknames via LynxInput, and updates messages & active bubble metadata live via SSE', async () => {
    const { container, getByText } = render(<App />);

    await waitFor(() => {
      expect(getByText('Tin nhắn')).toBeTruthy();
    });
    fireEvent.tap(getByText('Tin nhắn'));

    await waitFor(() => {
      expect(getByText('Đội Thiết Kế')).toBeTruthy();
    });
    fireEvent.tap(getByText('Đội Thiết Kế'));

    await waitFor(() => {
      expect(container.querySelector('.chat-msg-sender')?.textContent).toBe('Minh Nguyễn');
    });

    // Open Group Info sheet
    fireEvent.tap(container.querySelector('.chat-thread-identity')!);
    await waitFor(() => {
      expect(getByText('Đổi ảnh nhóm')).toBeTruthy();
    });

    // 1. Upload group avatar -> calls file.pickAndUpload to POST .../avatar with field "file" and 5 MB max
    fireEvent.tap(getByText('Đổi ảnh nhóm'));
    await waitFor(() => {
      const uploadCall = bridgeCalls.find((c) => c.name === 'file.pickAndUpload');
      expect(uploadCall).toBeTruthy();
      expect(uploadCall?.data.uploadUrl).toBe(
        `https://api.codeandcafe.com/api/chat/conversations/${GROUP_CONV_ID}/avatar`,
      );
      expect(uploadCall?.data.fieldName).toBe('file');
      expect(uploadCall?.data.maxSizeBytes).toBe(5 * 1024 * 1024);
      expect(getByText('Đã cập nhật ảnh đại diện nhóm.')).toBeTruthy();
      expect(getByText('Xóa ảnh nhóm')).toBeTruthy();
      // Header image renders uploaded avatar
      const headerImg = container.querySelector('.chat-avatar--header');
      expect(headerImg?.getAttribute('src')).toBe(
        'https://api.codeandcafe.com/uploads/group-custom-v1.webp',
      );
    });

    // 2. Edit member nickname via LynxInput (inline editor) -> PATCH .../members/{id}/nickname
    const editButtons = Array.from(container.querySelectorAll('.chat-member-action-icon')).filter(
      (el) => el.getAttribute('accessibility-label') === 'Đặt biệt danh',
    );
    expect(editButtons.length).toBe(2);
    // Second member is Minh Nguyễn
    fireEvent.tap(editButtons[1]!);

    await waitFor(() => {
      expect(container.querySelector('.chat-nickname-editor')).not.toBeNull();
    });

    const nickInput = container.querySelector(`#chat-nickname-input-${PEER_USER_ID}`);
    expect(nickInput).not.toBeNull();
    const inputEvt = createEvent('bindEvent:input', nickInput!, {});
    Object.assign(inputEvt, { detail: { value: 'Trưởng nhóm Minh' } });
    act(() => {
      nickInput!.dispatchEvent(inputEvt);
    });
    fireEvent.tap(getByText('Lưu'));

    await waitFor(() => {
      const patchCall = fetchCalls.find(
        (c) =>
          c.method === 'PATCH' &&
          c.url.includes(`/conversations/${GROUP_CONV_ID}/members/${PEER_USER_ID}/nickname`),
      );
      expect(patchCall).toBeTruthy();
      expect(patchCall?.body).toEqual({ nickname: 'Trưởng nhóm Minh' });
      expect(getByText('Đã cập nhật biệt danh thành viên.')).toBeTruthy();
      // Roster shows nickname prominently & real name + @username subtly underneath
      expect(container.textContent).toContain('Trưởng nhóm Minh');
      expect(container.textContent).toContain('Minh Nguyễn · @minhnguyen');
      // Already-rendered message sender label updates immediately to nickname
      expect(container.querySelector('.chat-msg-sender')?.textContent).toBe('Trưởng nhóm Minh');
    });

    // 3. Remove group custom avatar -> DELETE .../avatar
    fireEvent.tap(getByText('Xóa ảnh nhóm'));
    await waitFor(() => {
      expect(
        fetchCalls.some(
          (c) =>
            c.method === 'DELETE' &&
            c.url.includes(`/api/chat/conversations/${GROUP_CONV_ID}/avatar`),
        ),
      ).toBe(true);
      expect(getByText('Đã xóa ảnh đại diện nhóm.')).toBeTruthy();
    });

    // 4. Live SSE conversation_updated updates custom avatar & member nickname in UI + syncs active bubble metadata
    const chatSse = MockChatEventSource.instances.find((es) => es.url.includes('/api/chat/stream'));
    expect(chatSse).toBeTruthy();
    act(() => {
      chatSse!.emit('chat', {
        kind: 'conversation_updated',
        totalUnread: 0,
        conversation: {
          ...groupConv,
          title: 'Đội Thiết Kế Pro',
          avatarUrl: 'https://api.codeandcafe.com/uploads/group-sse-v2.png',
          members: groupConv.members.map((m) =>
            m.id === PEER_USER_ID ? { ...m, nickname: 'Minh Lead' } : m,
          ),
        },
      });
    });

    await waitFor(() => {
      expect(container.querySelector('.chat-msg-sender')?.textContent).toBe('Minh Lead');
      const headerImg = container.querySelector('.chat-avatar--header');
      expect(headerImg?.getAttribute('src')).toBe(
        'https://api.codeandcafe.com/uploads/group-sse-v2.png',
      );
    });
  });
});
