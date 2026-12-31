import '@testing-library/jest-dom/vitest';
import { useEffect } from '@lynx-js/react';
import { act, createEvent, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../App';
import {
  ApiError,
  getChatConversations,
  getChatMessages,
  getChatUsers,
  sendChatMessage,
  setApiBaseUrl,
  setAuthToken,
  setOnUnauthorized,
  subscribeChatStream,
  subscribeNotifications,
  subscribePostComments,
} from '../api/client';
import { LynxInput } from '../components/LynxInput';
import { ChatScreen } from '../screens/ChatScreen';
import { AppProvider, useApp } from '../store/AppContext';
import { writeChatSnapshot } from '../store/app/chatSnapshotCache';
import type { IChatConversation, IChatMessage, IUserProfile } from '../types/models';

const SELF_USER_ID = '550e8400-e29b-41d4-a716-446655440007';
const PEER_USER_ID = '550e8400-e29b-41d4-a716-446655440209';
const CONV_A_ID = 'c0c0f001-0001-4000-8000-000000000401';
const CONV_B_ID = 'c0c0f002-0002-4000-8000-000000000402';

const MOCK_SELF_PROFILE: IUserProfile = {
  id: SELF_USER_ID,
  username: 'hieulm',
  fullName: 'Hiếu Lương Minh',
  email: 'hieulm@codeandcafe.com',
};

function makeConv(id: string, title: string, preview = 'Xin chào'): IChatConversation {
  return {
    id,
    kind: 'direct',
    title,
    peerUser: {
      id: PEER_USER_ID,
      username: title.toLowerCase().replace(/\s+/g, ''),
      fullName: title,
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
        fullName: title,
        avatarUrl: '',
        role: 'member',
      },
    ],
    memberCount: 2,
    unreadCount: 0,
    lastMessagePreview: preview,
    lastMessageAt: '2026-12-15T10:00:00.000Z',
    createdAt: '2026-12-15T09:00:00.000Z',
    updatedAt: '2026-12-15T10:00:00.000Z',
  };
}

function makeMsg(id: string, conversationId: string, content: string): IChatMessage {
  return {
    id,
    conversationId,
    sender: {
      id: SELF_USER_ID,
      username: 'hieulm',
      fullName: 'Hiếu Lương Minh',
      avatarUrl: '',
    },
    content,
    sharedPost: null,
    createdAt: '2026-12-15T10:05:00.000Z',
  };
}

function triggerLynxBindEvent(
  el: Element,
  eventName: string,
  detail: Record<string, unknown>,
): void {
  const evt = createEvent(`bindEvent:${eventName}`, el, {});
  Object.assign(evt, { detail });
  act(() => {
    el.dispatchEvent(evt);
  });
}

class ControllableMockEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static instances: ControllableMockEventSource[] = [];

  readonly CLOSED = 2;
  url: string;
  readyState = 0;
  closed = false;
  onopen: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  private listeners = new Map<string, Set<(ev: Event) => void>>();

  constructor(url: string) {
    this.url = url;
    ControllableMockEventSource.instances.push(this);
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
    if (!set) {
      return;
    }
    const evt = {
      data: typeof data === 'string' ? data : JSON.stringify(data),
    } as MessageEvent;
    for (const cb of Array.from(set)) {
      cb(evt);
    }
  }

  triggerFatalClose(): void {
    this.readyState = ControllableMockEventSource.CLOSED;
    this.onerror?.(new Event('error'));
  }

  close(): void {
    this.closed = true;
    this.readyState = ControllableMockEventSource.CLOSED;
  }
}

function SignedInChatHarness({ initialConversationId }: { initialConversationId?: string }) {
  const { auth } = useApp();
  useEffect(() => {
    if (!auth.isLoggedIn) {
      auth.setSession('chat-fixes-jwt', SELF_USER_ID, MOCK_SELF_PROFILE);
    }
  }, [auth]);
  return <ChatScreen initialConversationId={initialConversationId} />;
}

describe('Mobile Chat Fixes: IME Composition, Confirm Send, SSE CLOSED Fallback, Timeout & Error Recovery', () => {
  const originalFetch = globalThis.fetch;
  const originalEventSource = (globalThis as unknown as { EventSource?: unknown }).EventSource;

  const getLynxObj = () =>
    ((globalThis as unknown as { lynx?: Record<string, unknown> }).lynx ??
      ((globalThis as unknown as { lynx?: Record<string, unknown> }).lynx = {}));
  let prevGlobalProps: unknown;

  beforeEach(() => {
    prevGlobalProps = getLynxObj().__globalProps;
    ControllableMockEventSource.instances = [];
    setApiBaseUrl('http://localhost:3001');
    setAuthToken(null);
    setOnUnauthorized(null);
    window.history?.replaceState?.(null, '', '/');
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
    (globalThis as unknown as { EventSource?: unknown }).EventSource = originalEventSource;
    getLynxObj().__globalProps = prevGlobalProps;
    setApiBaseUrl(null);
    setAuthToken(null);
    setOnUnauthorized(null);
    window.history?.replaceState?.(null, '', '/');
    vi.restoreAllMocks();
  });

  it('LynxInput sets send-composing-input on <input> and <textarea> and syncs onChange(next) before onConfirm(next)', () => {
    const calls: string[] = [];
    const onChange = vi.fn((val: string) => calls.push(`change:${val}`));
    const onConfirm = vi.fn((val: string) => calls.push(`confirm:${val}`));

    const singleLine = render(
      <LynxInput
        id="ime-single"
        value=""
        onChange={onChange}
        onConfirm={onConfirm}
        placeholder="Vietnamese input"
      />,
    );
    const inputEl = singleLine.container.querySelector('#ime-single')!;
    expect(inputEl).not.toBeNull();
    expect(inputEl.getAttribute('send-composing-input')).not.toBeNull();

    // Simulate keyboard Send/Confirm arriving while React value prop is still empty (IME composing)
    triggerLynxBindEvent(inputEl, 'confirm', { value: 'Tiếng Việt Telex' });
    expect(calls).toEqual(['change:Tiếng Việt Telex', 'confirm:Tiếng Việt Telex']);
    singleLine.unmount();

    const multiLine = render(
      <LynxInput
        id="ime-multi"
        multiline
        value=""
        onChange={vi.fn()}
        placeholder="Vietnamese textarea"
      />,
    );
    const textareaEl = multiLine.container.querySelector('#ime-multi')!;
    expect(textareaEl).not.toBeNull();
    expect(textareaEl.getAttribute('send-composing-input')).not.toBeNull();
    multiLine.unmount();
  });

  it('ChatScreen sends IME text via onConfirm(next), keeps composer focusable (not disabled), blocks duplicate sends via sendingRef, and isolates drafts across threads', async () => {
    const convA = makeConv(CONV_A_ID, 'Minh Nguyễn');
    const convB = makeConv(CONV_B_ID, 'Lan Trần');

    const sentPayloads: Array<{ convId: string; content: string }> = [];
    let resolveDelayedSend: ((res: Response) => void) | null = null;

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ totalUnread: 0, conversations: [convA, convB] }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_A_ID}/messages`) && init?.method === 'POST') {
        const body = JSON.parse(String(init.body ?? '{}')) as { content: string };
        sentPayloads.push({ convId: CONV_A_ID, content: body.content });
        if (sentPayloads.length === 1) {
          const msg = makeMsg('msg-ime-1', CONV_A_ID, body.content);
          return Promise.resolve(
            new Response(
              JSON.stringify({
                message: msg,
                conversation: { ...convA, lastMessagePreview: body.content },
              }),
              { status: 201 },
            ),
          );
        }
        // Second send in Conv A stays pending until we explicitly resolve it
        return new Promise<Response>((resolve) => {
          resolveDelayedSend = resolve;
        });
      }
      if (url.includes(`/api/chat/conversations/${CONV_A_ID}/messages`)) {
        return Promise.resolve(
          new Response(JSON.stringify({ conversation: convA, messages: [] }), { status: 200 }),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_B_ID}/messages`)) {
        return Promise.resolve(
          new Response(JSON.stringify({ conversation: convB, messages: [] }), { status: 200 }),
        );
      }
      if (url.includes('/api/notifications')) {
        return Promise.resolve(
          new Response(JSON.stringify({ unreadCount: 0, notifications: [] }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 200 }));
    }) as unknown as typeof fetch;

    const { container, getByText } = render(
      <AppProvider initialLocale="vi" initialRoute={{ name: 'chat', conversationId: CONV_A_ID }}>
        <SignedInChatHarness initialConversationId={CONV_A_ID} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(container.querySelector('#chat-message-input')).not.toBeNull();
    });

    const inputEl = container.querySelector('#chat-message-input')!;
    expect(inputEl.getAttribute('send-composing-input')).not.toBeNull();

    // 1. Confirm directly with Vietnamese IME text while draft state is still empty
    triggerLynxBindEvent(inputEl, 'confirm', { value: 'Chào buổi sáng Việt Nam!' });

    await waitFor(() => {
      expect(sentPayloads).toEqual([{ convId: CONV_A_ID, content: 'Chào buổi sáng Việt Nam!' }]);
      expect(getByText('Chào buổi sáng Việt Nam!')).toBeTruthy();
      expect(inputEl.getAttribute('value')).toBe('');
    });

    // 2. Start a second slow send -> composer stays focusable (no disabled attr) and rapid duplicate confirm+tap only sends ONCE
    triggerLynxBindEvent(inputEl, 'input', { value: 'Tin nhắn gửi chậm', isComposing: true });
    triggerLynxBindEvent(inputEl, 'confirm', { value: 'Tin nhắn gửi chậm' });
    // Immediate duplicate tap + confirm before first request resolves
    fireEvent.tap(container.querySelector('.chat-send-btn')!);
    triggerLynxBindEvent(inputEl, 'confirm', { value: 'Tin nhắn gửi chậm' });

    await waitFor(() => {
      expect(sentPayloads).toHaveLength(2);
    });
    expect(inputEl.getAttribute('disabled')).toBeNull();

    // 3. Switch to Conv B while Conv A's send is still in flight, type a draft in Conv B
    fireEvent.tap(container.querySelector('.chat-back-btn')!);
    await waitFor(() => {
      expect(getByText('Lan Trần')).toBeTruthy();
    });
    fireEvent.tap(getByText('Lan Trần'));
    await waitFor(() => {
      expect(container.querySelector('#chat-message-input')).not.toBeNull();
    });
    const convBInput = container.querySelector('#chat-message-input')!;
    triggerLynxBindEvent(convBInput, 'input', { value: 'Nháp riêng ở đoạn chat B' });
    expect(convBInput.getAttribute('value')).toBe('Nháp riêng ở đoạn chat B');

    // Now settle Conv A's delayed send -> must NOT wipe Conv B's draft!
    const delayedMsg = makeMsg('msg-delayed-2', CONV_A_ID, 'Tin nhắn gửi chậm');
    await act(async () => {
      resolveDelayedSend?.(
        new Response(
          JSON.stringify({
            message: delayedMsg,
            conversation: { ...convA, lastMessagePreview: delayedMsg.content },
          }),
          { status: 201 },
        ),
      );
      await Promise.resolve();
    });

    expect(convBInput.getAttribute('value')).toBe('Nháp riêng ở đoạn chat B');
  });

  it('EventSource.CLOSED immediately closes socket, runs immediate poll fallback without waiting 6s, triggers 401 handler when unauthorized, and handles resync across all 3 streams', async () => {
    (globalThis as unknown as { EventSource: unknown }).EventSource = ControllableMockEventSource;

    const convA = makeConv(CONV_A_ID, 'Minh Nguyễn', 'Recovered via poll');
    const seenCaches: Array<RequestCache | undefined> = [];
    let chatPollCount = 0;
    let notifPollCount = 0;
    let commentPollCount = 0;

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/chat/conversations?')) {
        seenCaches.push(init?.cache);
        chatPollCount += 1;
        return Promise.resolve(
          new Response(JSON.stringify({ totalUnread: 1, conversations: [convA] }), {
            status: 200,
          }),
        );
      }
      if (url.includes('/api/notifications?')) {
        notifPollCount += 1;
        return Promise.resolve(
          new Response(JSON.stringify({ unreadCount: 2, notifications: [] }), { status: 200 }),
        );
      }
      if (url.includes('/api/posts/rust-guide/comments')) {
        commentPollCount += 1;
        return Promise.resolve(
          new Response(
            JSON.stringify({ postId: 'p1', postSlug: 'rust-guide', totalCount: 0, comments: [] }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response('{}', { status: 200 }));
    }) as unknown as typeof fetch;

    // 1. Chat stream: fatal EventSource.CLOSED -> immediate close + immediate poll (no 6s wait!)
    const chatStatuses: boolean[] = [];
    const chatEvents: string[] = [];
    const unsubChat = subscribeChatStream(
      'jwt-stream-1',
      (payload) => chatEvents.push(payload.kind),
      (connected) => chatStatuses.push(connected),
    );
    const chatEs = ControllableMockEventSource.instances[0]!;
    expect(chatEs.url).toContain('/api/chat/stream');

    chatEs.triggerFatalClose();

    expect(chatEs.closed).toBe(true);
    await waitFor(() => {
      expect(chatPollCount).toBe(1);
      expect(chatStatuses[chatStatuses.length - 1]).toBe(true);
      expect(chatEvents).toContain('conversation_created');
    });
    expect(seenCaches).toContain('no-store');
    unsubChat();

    // 2. Notifications stream: fatal EventSource.CLOSED -> immediate close + immediate poll
    const unsubNotif = subscribeNotifications('jwt-stream-2', vi.fn(), vi.fn());
    const notifEs = ControllableMockEventSource.instances[1]!;
    notifEs.triggerFatalClose();
    expect(notifEs.closed).toBe(true);
    await waitFor(() => {
      expect(notifPollCount).toBe(1);
    });
    unsubNotif();

    // 3. Post comments stream: resync event triggers onResync, and fatal CLOSED triggers immediate poll
    const onCommentResync = vi.fn();
    const unsubComments = subscribePostComments('rust-guide', vi.fn(), vi.fn(), onCommentResync);
    const commentEs = ControllableMockEventSource.instances[2]!;
    commentEs.emit('resync', { resync: true });
    expect(onCommentResync).toHaveBeenCalledTimes(1);

    commentEs.triggerFatalClose();
    expect(commentEs.closed).toBe(true);
    await waitFor(() => {
      expect(commentPollCount).toBe(1);
    });
    unsubComments();

    // 4. Fatal CLOSED on 401 token -> immediate poll gets HTTP 401 -> invokes onUnauthorizedHandler!
    const onUnauthorized = vi.fn();
    setOnUnauthorized(onUnauthorized);
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ message: 'Invalid token' }), { status: 401 }),
    ) as unknown as typeof fetch;

    const unsubExpired = subscribeChatStream('expired-jwt', vi.fn(), vi.fn());
    const expiredEs = ControllableMockEventSource.instances[3]!;
    expiredEs.triggerFatalClose();
    await waitFor(() => {
      expect(onUnauthorized).toHaveBeenCalledTimes(1);
    });
    unsubExpired();
  });

  it('apiRequest keeps timeout alive through stalled response.text() and passes cache: no-store on chat GET endpoints', async () => {
    const recordedCalls: Array<{ url: string; cache?: RequestCache }> = [];
    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      recordedCalls.push({ url, cache: init?.cache });
      return Promise.resolve(
        new Response(JSON.stringify({ conversations: [], messages: [], users: [] }), {
          status: 200,
        }),
      );
    }) as unknown as typeof fetch;

    await getChatConversations(20, 'jwt-cache');
    await getChatMessages(CONV_A_ID, 20, 'jwt-cache');
    await getChatUsers('minh', 10, 'jwt-cache');

    expect(recordedCalls.length).toBe(3);
    for (const call of recordedCalls) {
      expect(call.cache).toBe('no-store');
    }

    // Now test response headers resolving immediately while response.text() stalls indefinitely
    vi.useFakeTimers();
    let aborted = false;
    globalThis.fetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      init?.signal?.addEventListener('abort', () => {
        aborted = true;
      });
      return Promise.resolve({
        ok: true,
        status: 200,
        text: () => new Promise<string>(() => {}),
      } as unknown as Response);
    }) as unknown as typeof fetch;

    const sendPromise = sendChatMessage(CONV_A_ID, { content: 'Stalled body test' }, 'jwt-timeout');
    const caughtPromise = sendPromise.catch((err: unknown) => err);

    await vi.advanceTimersByTimeAsync(15_100);
    const err = await caughtPromise;
    expect(aborted).toBe(true);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(0);
    expect((err as ApiError).message).toBe('Request timed out');
  });

  it('surfaces chatListError with Retry button on initial load failure and recovers conversations + failed open thread on Retry / SSE resync', async () => {
    (globalThis as unknown as { EventSource: unknown }).EventSource = ControllableMockEventSource;

    const convA = makeConv(CONV_A_ID, 'Minh Nguyễn', 'Hello recovered');
    let convFetchAttempt = 0;
    let msgFetchAttempt = 0;

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/chat/conversations?')) {
        convFetchAttempt += 1;
        if (convFetchAttempt === 1) {
          return Promise.resolve(
            new Response(JSON.stringify({ message: 'Backend pool reconnecting' }), { status: 500 }),
          );
        }
        return Promise.resolve(
          new Response(JSON.stringify({ totalUnread: 0, conversations: [convA] }), {
            status: 200,
          }),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_A_ID}/messages`)) {
        // The background prefetch (limit=30) fails silently; only the opened thread reports errors.
        const isPrefetch = url.includes('limit=30');
        if (!isPrefetch) {
          msgFetchAttempt += 1;
        }
        if (isPrefetch || msgFetchAttempt === 1) {
          return Promise.resolve(
            new Response(JSON.stringify({ message: 'Transient thread timeout' }), { status: 503 }),
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              conversation: convA,
              messages: [makeMsg('msg-recovered-1', CONV_A_ID, 'Recovered thread message!')],
            }),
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

    const { getByText, queryByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'chat' }}>
        <SignedInChatHarness />
      </AppProvider>,
    );

    // 1. Initial load fails -> surfaces chatListError + Retry button, hides misleading empty state
    await waitFor(() => {
      expect(getByText('Backend pool reconnecting')).toBeTruthy();
      expect(getByText('Retry')).toBeTruthy();
      expect(
        queryByText('No conversations yet. Search a user or create a group to start chatting.'),
      ).toBeNull();
    });

    // 2. Tap Retry -> loads conversations and clears chatListError
    fireEvent.tap(getByText('Retry'));
    await waitFor(() => {
      expect(getByText('Minh Nguyễn')).toBeTruthy();
      expect(queryByText('Backend pool reconnecting')).toBeNull();
    });

    // 3. Open thread whose initial getChatMessages fails (!cached) -> SSE `resync` recovers thread messages and clears messagesError
    fireEvent.tap(getByText('Minh Nguyễn'));
    await waitFor(() => {
      expect(getByText('Transient thread timeout')).toBeTruthy();
    });

    const chatEs = ControllableMockEventSource.instances.find((es) =>
      es.url.includes('/api/chat/stream'),
    )!;
    expect(chatEs).toBeDefined();

    act(() => {
      chatEs.emit('resync', { resync: true });
    });

    await waitFor(() => {
      expect(getByText('Recovered thread message!')).toBeTruthy();
      expect(queryByText('Transient thread timeout')).toBeNull();
    });
  });

  it('shows the saved chat list and thread while the network is stalled, and deletes them on logout', async () => {
    (globalThis as unknown as { EventSource: unknown }).EventSource = ControllableMockEventSource;
    globalThis.fetch = vi.fn(() => new Promise<Response>(() => {})) as unknown as typeof fetch;

    const token = 'jwt-snapshot';
    const snapshotKeys = () =>
      Object.keys(window.localStorage).filter((key) =>
        key.startsWith('cnc_post_cache_v1_chat_'),
      );
    writeChatSnapshot(token, {
      conversations: [makeConv(CONV_A_ID, 'Minh Nguyễn')],
      totalUnread: 0,
      messages: { [CONV_A_ID]: [makeMsg('msg-saved', CONV_A_ID, 'Saved thread message')] },
    });
    expect(snapshotKeys()).toHaveLength(1);

    let auth: ReturnType<typeof useApp>['auth'] | null = null;
    function Harness() {
      auth = useApp().auth;
      const { setSession } = auth;
      useEffect(() => {
        setSession(token, SELF_USER_ID, MOCK_SELF_PROFILE);
      }, [setSession]);
      return <ChatScreen />;
    }
    const { getByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'chat' }}>
        <Harness />
      </AppProvider>,
    );

    await waitFor(() => expect(getByText('Minh Nguyễn')).toBeTruthy());
    fireEvent.tap(getByText('Minh Nguyễn'));
    await waitFor(() => expect(getByText('Saved thread message')).toBeTruthy());

    act(() => {
      auth!.clearSession();
    });
    await waitFor(() => expect(snapshotKeys()).toHaveLength(0));
  });

  it('does NOT open /api/notifications/stream or fetch /api/notifications when isBubbleMode is true', async () => {
    (globalThis as unknown as { EventSource: unknown }).EventSource = ControllableMockEventSource;

    const fetchedUrls: string[] = [];
    const convA = makeConv(CONV_A_ID, 'Minh Nguyễn');
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      fetchedUrls.push(url);
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(JSON.stringify({ totalUnread: 0, conversations: [convA] }), {
            status: 200,
          }),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_A_ID}/messages`)) {
        return Promise.resolve(
          new Response(JSON.stringify({ conversation: convA, messages: [] }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 200 }));
    }) as unknown as typeof fetch;

    getLynxObj().__globalProps = {
      apiBaseUrl: 'http://localhost:3001',
      token: 'jwt-bubble-only',
      userId: SELF_USER_ID,
      locale: 'vi',
      isBubble: true,
      initialConversationId: CONV_A_ID,
    };

    const { container } = render(<App />);

    await waitFor(() => {
      expect(container.querySelector('.app-shell--bubble')).not.toBeNull();
      expect(
        ControllableMockEventSource.instances.some((es) => es.url.includes('/api/chat/stream')),
      ).toBe(true);
    });

    // Zero notifications EventSource sockets and zero /api/notifications fetches in Bubble mode
    expect(
      ControllableMockEventSource.instances.some((es) =>
        es.url.includes('/api/notifications/stream'),
      ),
    ).toBe(false);
    expect(fetchedUrls.some((url) => url.includes('/api/notifications'))).toBe(false);
  });

  it('clears one-shot deep-linked conversationId so switching Home -> Chat opens the conversation list instead of re-entering a stale thread', async () => {
    const convA = makeConv(CONV_A_ID, 'CNC start', 'Cuộc gọi video nhỡ');
    const convB = makeConv(CONV_B_ID, 'Minh Hiếu', 'Chào bạn');

    globalThis.fetch = vi.fn().mockImplementation((input: string | URL) => {
      const url = String(input);
      if (url.includes('/api/users/profile')) {
        return Promise.resolve(
          new Response(JSON.stringify(MOCK_SELF_PROFILE), { status: 200 }),
        );
      }
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ totalUnread: 0, conversations: [convA, convB] }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_A_ID}/messages`)) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              conversation: convA,
              messages: [makeMsg('msg-stale-1', CONV_A_ID, 'Tin nhắn cũ')],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/chat/conversations/') && url.includes('/read')) {
        return Promise.resolve(
          new Response(JSON.stringify({ conversation: convA, totalUnread: 0 }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 200 }));
    }) as unknown as typeof fetch;

    let navApi: {
      openChat: (id?: string) => void;
      navigateTab: (tab: 'home' | 'chat' | 'write' | 'account') => void;
    } | null = null;

    function TabSwitchHarness() {
      const { auth, route, openChat, navigateTab } = useApp();
      navApi = { openChat, navigateTab };
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('chat-fixes-jwt', SELF_USER_ID, MOCK_SELF_PROFILE);
        }
      }, [auth]);
      if (route.name === 'chat') {
        return <ChatScreen initialConversationId={route.conversationId} />;
      }
      return <text>HOME_SCREEN_MARKER</text>;
    }

    const { container, queryByText } = render(
      <AppProvider initialLocale="vi" initialRoute={{ name: 'home' }}>
        <TabSwitchHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(queryByText('HOME_SCREEN_MARKER')).not.toBeNull();
    });

    // 1. Deep-link into CONV_A via openChat(CONV_A_ID) (simulating call/notification tap)
    act(() => {
      navApi?.openChat(CONV_A_ID);
    });

    await waitFor(() => {
      expect(container.querySelector('.chat-thread-header')).not.toBeNull();
      expect(queryByText('Tin nhắn cũ')).not.toBeNull();
    });

    // 2. Switch to Home tab (unmounting ChatScreen)
    act(() => {
      navApi?.navigateTab('home');
    });

    await waitFor(() => {
      expect(queryByText('HOME_SCREEN_MARKER')).not.toBeNull();
      expect(container.querySelector('.chat-thread-header')).toBeNull();
    });

    // 3. Tap Chat tab -> MUST land on the conversation list, NOT auto-enter CONV_A!
    act(() => {
      navApi?.navigateTab('chat');
    });

    await waitFor(() => {
      expect(container.querySelector('.chat-list-shell')).not.toBeNull();
      expect(container.querySelector('.chat-thread-header')).toBeNull();
    });

    // 4. Explicit deep-link openChat(CONV_A_ID) again still opens CONV_A directly
    act(() => {
      navApi?.openChat(CONV_A_ID);
    });

    await waitFor(() => {
      expect(container.querySelector('.chat-thread-header')).not.toBeNull();
    });
  });
});
