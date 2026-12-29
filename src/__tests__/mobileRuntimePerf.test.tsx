import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '@testing-library/jest-dom/vitest';
import { memo, useEffect } from '@lynx-js/react';
import { act, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../App';
import { invalidatePostCache, setApiBaseUrl, setAuthToken } from '../api/client';
import { NavIcon } from '../components/NavIcons';
import { resetChatStickerStateForTest } from '../lib/chatStickers';
import { resetRecentEmojisForTest } from '../lib/emojiCatalog';
import { ChatMessageItem, type ChatMessageItemProps } from '../screens/chat/ChatMessageItem';
import {
  ChatMessageList,
  INITIAL_VISIBLE_CHAT_MESSAGES,
} from '../screens/chat/ChatMessageList';
import { INITIAL_VISIBLE_EMOJI_COUNT } from '../screens/chat/ChatInlineEmojiTray';
import { ChatScreen } from '../screens/ChatScreen';
import {
  AppProvider,
  useApp,
  useAuth,
  useChatStore,
  useNavigation,
  useOptionalThemeLocale,
  type AuthState,
  type NavigationContextValue,
} from '../store/AppContext';
import type { IChatConversation, IChatMessage, IChatParticipant, IUserProfile } from '../types/models';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

const SELF_USER_ID = '550e8400-e29b-41d4-a716-446655440901';
const PEER_USER_ID = '550e8400-e29b-41d4-a716-446655440902';
const CONV_ID = 'c0c09999-0001-4000-8000-000000000901';

const MOCK_PROFILE: IUserProfile = {
  id: SELF_USER_ID,
  username: 'hieulm',
  fullName: 'Hieu Luong Minh',
  email: 'hieulm@codeandcafe.com',
};

const MOCK_MEMBERS: IChatParticipant[] = [
  {
    id: SELF_USER_ID,
    username: 'hieulm',
    fullName: 'Hieu Luong Minh',
    avatarUrl: '',
    role: 'admin',
  },
  {
    id: PEER_USER_ID,
    username: 'minhnguyen',
    fullName: 'Minh Nguyen',
    avatarUrl: '',
    role: 'member',
    nickname: 'Minh Dev',
  },
];

function makeConversation(id = CONV_ID): IChatConversation {
  return {
    id,
    kind: 'group',
    title: 'Perf Core Team',
    peerUser: null,
    members: MOCK_MEMBERS,
    memberCount: MOCK_MEMBERS.length,
    unreadCount: 0,
    lastMessagePreview: 'Latest perf message',
    lastMessageAt: '2026-12-29T10:00:00.000Z',
    createdAt: '2026-12-29T09:00:00.000Z',
    updatedAt: '2026-12-29T10:00:00.000Z',
  };
}

function makeMessages(count: number, convId = CONV_ID): IChatMessage[] {
  const baseMs = Date.parse('2026-12-29T09:00:00.000Z');
  return Array.from({ length: count }, (_, idx) => ({
    id: `perf-msg-${idx + 1}`,
    conversationId: convId,
    sender: idx % 2 === 0 ? MOCK_MEMBERS[1]! : MOCK_MEMBERS[0]!,
    content: `Performance message #${idx + 1}`,
    sharedPost: null,
    createdAt: new Date(baseMs + idx * 60_000).toISOString(),
  }));
}

class SpyEventSource {
  static instances: SpyEventSource[] = [];
  readonly CLOSED = 2;
  url: string;
  readyState = 1;
  closed = false;
  onopen: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  private listeners = new Map<string, Set<(ev: MessageEvent) => void>>();

  constructor(url: string) {
    this.url = url;
    SpyEventSource.instances.push(this);
  }

  addEventListener(type: string, cb: (ev: MessageEvent) => void): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(cb);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, cb: (ev: MessageEvent) => void): void {
    this.listeners.get(type)?.delete(cb);
  }

  emit(type: string, data: unknown): void {
    const set = this.listeners.get(type);
    if (!set) return;
    const evt = { data: JSON.stringify(data) } as MessageEvent;
    for (const cb of Array.from(set)) {
      cb(evt);
    }
  }

  close(): void {
    this.closed = true;
    this.readyState = 2;
  }
}

describe('Mobile ReactLynx Runtime & Bundle Performance Regressions', () => {
  const originalFetch = globalThis.fetch;
  const originalEventSource = (globalThis as unknown as { EventSource?: unknown }).EventSource;
  let prevGlobalProps: unknown;

  const getLynxObj = () =>
    ((globalThis as unknown as { lynx?: Record<string, unknown> }).lynx ??
      ((globalThis as unknown as { lynx?: Record<string, unknown> }).lynx = {}));

  beforeEach(() => {
    prevGlobalProps = getLynxObj().__globalProps;
    getLynxObj().__globalProps = {};
    SpyEventSource.instances = [];
    (globalThis as unknown as { EventSource?: unknown }).EventSource = SpyEventSource;
    setApiBaseUrl('http://localhost:3001');
    setAuthToken(null);
    invalidatePostCache();
    resetRecentEmojisForTest();
    resetChatStickerStateForTest();
    window.localStorage?.clear?.();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    (globalThis as unknown as { EventSource?: unknown }).EventSource = originalEventSource;
    getLynxObj().__globalProps = prevGlobalProps;
    setAuthToken(null);
    invalidatePostCache();
    vi.restoreAllMocks();
  });

  it('isolates ThemeLocale/NavIcon/Auth/Navigation contexts from volatile chat/presence/notification ticks', async () => {
    const conv = makeConversation();
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(JSON.stringify({ totalUnread: 0, conversations: [conv] }), { status: 200 }),
        );
      }
      if (url.includes('/api/notifications')) {
        return Promise.resolve(
          new Response(JSON.stringify({ unreadCount: 0, notifications: [] }), { status: 200 }),
        );
      }
      if (url.includes('/api/users/profile')) {
        return Promise.resolve(new Response(JSON.stringify(MOCK_PROFILE), { status: 200 }));
      }
      if (url.includes('/api/me/cv')) {
        return Promise.resolve(new Response(JSON.stringify({ user: MOCK_PROFILE, cv: {} }), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    }) as unknown as typeof fetch;

    let themeRenderCount = 0;
    let authRenderCount = 0;
    let navRenderCount = 0;
    const authRefs: AuthState[] = [];
    const navRefs: NavigationContextValue[] = [];
    let toggleThemeFn: (() => void) | null = null;
    let appendMessageFn: ((cid: string, m: IChatMessage) => void) | null = null;

    const ThemeIconProbe = memo(function ThemeIconProbe() {
      const tl = useOptionalThemeLocale();
      themeRenderCount += 1;
      toggleThemeFn = tl?.toggleTheme ?? null;
      return <NavIcon name="home" size={20} color="var(--color-01)" />;
    });

    const AuthProbe = memo(function AuthProbe() {
      const auth = useAuth();
      authRenderCount += 1;
      authRefs.push(auth);
      return <view />;
    });

    const NavProbe = memo(function NavProbe() {
      const nav = useNavigation();
      navRenderCount += 1;
      navRefs.push(nav);
      return <view />;
    });

    const ChatDriver = memo(function ChatDriver() {
      const chat = useChatStore();
      const app = useApp();
      appendMessageFn = chat.appendChatMessage;
      // Backward-compatible facade parity check
      expect(app.chatConversations).toBe(chat.chatConversations);
      return <view />;
    });

    getLynxObj().__globalProps = {
      apiBaseUrl: 'http://localhost:3001',
      token: 'jwt-ctx-split',
      userId: SELF_USER_ID,
      locale: 'en',
      theme: 'dark',
    };

    render(
      <AppProvider initialTheme="dark" initialLocale="en">
        <ThemeIconProbe />
        <AuthProbe />
        <NavProbe />
        <ChatDriver />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(SpyEventSource.instances.some((es) => es.url.includes('/api/chat/stream'))).toBe(true);
      expect(SpyEventSource.instances.some((es) => es.url.includes('/api/notifications/stream'))).toBe(
        true,
      );
    });

    const baseThemeRenders = themeRenderCount;
    const baseAuthRenders = authRenderCount;
    const baseNavRenders = navRenderCount;
    const lastAuthRef = authRefs[authRefs.length - 1];
    const lastNavRef = navRefs[navRefs.length - 1];

    const chatEs = SpyEventSource.instances.find((es) => es.url.includes('/api/chat/stream'))!;
    const notifEs = SpyEventSource.instances.find((es) =>
      es.url.includes('/api/notifications/stream'),
    )!;

    // Emit volatile SSE presence ping, incoming chat message, and incoming notification
    act(() => {
      chatEs.emit('presence_updated', {
        kind: 'presence_updated',
        userId: PEER_USER_ID,
        isOnline: true,
        onlineClients: ['web'],
        lastSeenAt: '2026-12-29T10:01:00.000Z',
      });
      appendMessageFn?.(CONV_ID, makeMessages(1)[0]!);
      notifEs.emit('notification_created', {
        kind: 'notification_created',
        unreadCount: 1,
        notification: {
          id: 'notif-perf-1',
          kind: 'post_comment',
          isRead: false,
          postId: 'post-1',
          postSlug: 'post-1',
          preview: 'Nice optimization!',
          createdAt: '2026-12-29T10:02:00.000Z',
          actor: {
            id: PEER_USER_ID,
            username: 'minhnguyen',
            fullName: 'Minh Nguyen',
            avatarUrl: '',
          },
        },
      });
    });

    // Zero extra re-renders on Theme/NavIcon, Auth, or Navigation contexts
    expect(themeRenderCount).toBe(baseThemeRenders);
    expect(authRenderCount).toBe(baseAuthRenders);
    expect(navRenderCount).toBe(baseNavRenders);
    expect(authRefs[authRefs.length - 1]).toBe(lastAuthRef);
    expect(navRefs[navRefs.length - 1]).toBe(lastNavRef);

    // Toggling theme DOES re-render ThemeLocale/NavIcon cleanly
    act(() => {
      toggleThemeFn?.();
    });
    expect(themeRenderCount).toBe(baseThemeRenders + 1);
  });

  it('defers secondary logged-in cold startup behind GET /api/posts, parallelizes profile+cv, conditionally mounts 6 overlay sheets, and dedupes chat/conversations within 15s', async () => {
    const conv = makeConversation();
    const requestLog: string[] = [];

    let resolvePosts!: (res: Response) => void;
    const postsPromise = new Promise<Response>((resolve) => {
      resolvePosts = resolve;
    });

    let profileInFlight = false;
    let cvObservedProfileInFlight = false;
    let resolveProfile!: (res: Response) => void;
    const profilePromise = new Promise<Response>((resolve) => {
      resolveProfile = resolve;
    });

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      requestLog.push(url);
      if (url.includes('/api/posts?')) {
        return postsPromise;
      }
      if (url.includes('/api/users/profile')) {
        profileInFlight = true;
        return profilePromise;
      }
      if (url.includes('/api/me/cv')) {
        if (profileInFlight) {
          cvObservedProfileInFlight = true;
        }
        return Promise.resolve(
          new Response(JSON.stringify({ user: MOCK_PROFILE, cv: { fullName: 'Hieu CV' } }), {
            status: 200,
          }),
        );
      }
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(JSON.stringify({ totalUnread: 0, conversations: [conv] }), { status: 200 }),
        );
      }
      if (url.includes('/api/notifications')) {
        return Promise.resolve(
          new Response(JSON.stringify({ unreadCount: 0, notifications: [] }), { status: 200 }),
        );
      }
      if (url.includes('/api/chat/calls/config')) {
        return Promise.resolve(new Response(JSON.stringify({ configured: true }), { status: 200 }));
      }
      if (url.includes('/api/chat/calls/active')) {
        return Promise.resolve(new Response(JSON.stringify({ calls: [] }), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    }) as unknown as typeof fetch;

    getLynxObj().__globalProps = {
      apiBaseUrl: 'http://localhost:3001',
      token: 'jwt-startup-storm',
      userId: SELF_USER_ID,
      locale: 'en',
    };

    const { container, getByText } = render(<App />);

    // 1. Immediately on cold boot: ONLY /api/posts fired; 0 secondary requests or SSE streams; 0 overlay sheets mounted
    expect(requestLog.some((u) => u.includes('/api/posts?'))).toBe(true);
    expect(requestLog.some((u) => u.includes('/calls/config'))).toBe(false);
    expect(requestLog.some((u) => u.includes('/calls/active'))).toBe(false);
    expect(requestLog.some((u) => u.includes('/api/notifications'))).toBe(false);
    expect(requestLog.some((u) => u.includes('/api/chat/conversations'))).toBe(false);
    expect(requestLog.some((u) => u.includes('/api/chat/presence/heartbeat'))).toBe(false);
    expect(requestLog.some((u) => u.includes('/api/users/profile'))).toBe(false);
    expect(requestLog.some((u) => u.includes('/api/me/cv'))).toBe(false);
    expect(SpyEventSource.instances).toHaveLength(0);

    // Zero always-mounted overlay sheets
    expect(container.querySelector('.notif-sheet-overlay')).toBeNull();
    expect(container.querySelector('.forward-sheet-overlay')).toBeNull();
    expect(container.querySelector('.external-share-sheet-overlay')).toBeNull();
    expect(container.querySelector('.incoming-call-sheet-overlay')).toBeNull();
    expect(container.querySelector('.bubble-manager-overlay')).toBeNull();
    expect(container.querySelector('.notif-toast-container')).toBeNull();

    // 2. Resolve GET /api/posts -> unlocks secondary startup wave immediately
    await act(async () => {
      resolvePosts(
        new Response(
          JSON.stringify({
            posts: [
              {
                id: 'p1',
                _id: 'p1',
                title: 'Fast Boot Post',
                description: 'Loaded first',
                content: '<p>Hello</p>',
                image: '',
                categories: ['Perf'],
                slug: 'fast-boot-post',
                createdAt: '2026-12-29T08:00:00.000Z',
                author: 'Hieu',
              },
            ],
            totalPage: 1,
            totalPosts: 1,
          }),
          { status: 200 },
        ),
      );
    });

    await waitFor(() => {
      expect(requestLog.some((u) => u.includes('/api/users/profile'))).toBe(true);
      expect(requestLog.some((u) => u.includes('/api/me/cv'))).toBe(true);
      expect(requestLog.some((u) => u.includes('/api/chat/conversations?'))).toBe(true);
      expect(requestLog.some((u) => u.includes('/calls/config'))).toBe(true);
      expect(requestLog.some((u) => u.includes('/calls/active'))).toBe(true);
      expect(requestLog.some((u) => u.includes('/api/notifications'))).toBe(true);
    });

    // getMyCv started WHILE getProfile was still in-flight (true Promise.all parallelism!)
    expect(cvObservedProfileInFlight).toBe(true);

    await act(async () => {
      profileInFlight = false;
      resolveProfile(new Response(JSON.stringify(MOCK_PROFILE), { status: 200 }));
    });

    const convCallsBeforeChatTab = requestLog.filter((u) =>
      u.includes('/api/chat/conversations?'),
    ).length;
    expect(convCallsBeforeChatTab).toBe(1);

    // 3. Switch to Chat tab within 15s -> skips duplicate GET /api/chat/conversations!
    fireEvent.tap(getByText('Chat'));
    await waitFor(() => {
      expect(getByText('Perf Core Team')).toBeTruthy();
    });
    const convCallsAfterChatTab = requestLog.filter((u) =>
      u.includes('/api/chat/conversations?'),
    ).length;
    expect(convCallsAfterChatTab).toBe(1);
  });

  it('lazy-mounts Sticker Pane only after Sticker tab activation, preserves scroll mount afterwards, and progressively slices 30+ messages', async () => {
    const conv = makeConversation();
    const msgs = makeMessages(30);

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(JSON.stringify({ totalUnread: 0, conversations: [conv] }), { status: 200 }),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_ID}/messages`)) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              conversation: conv,
              messages: msgs,
              hasMore: false,
              nextBeforeId: null,
              hasNewer: false,
              nextAfterId: null,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/chat/stickers')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              packs: [
                {
                  id: 'capybara',
                  name: 'Capybara',
                  iconUrl: '',
                  stickers: [
                    {
                      id: 'hi',
                      packId: 'capybara',
                      url: '/stickers/capybara/hi.png',
                      labelEn: 'Hi!',
                      labelVi: 'Chao!',
                      labelJa: 'Hi!',
                      keywords: ['hi'],
                    },
                  ],
                },
              ],
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    }) as unknown as typeof fetch;

    function SignedInChat() {
      const { auth } = useApp();
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('jwt-lazy-tray', SELF_USER_ID, MOCK_PROFILE);
        }
      }, [auth]);
      return <ChatScreen initialConversationId={CONV_ID} />;
    }

    const { container } = render(
      <AppProvider initialLocale="en">
        <SignedInChat />
      </AppProvider>,
    );

    // Initial mount keeps long threads lazily windowed at 24 messages (not eagerly all 30!)
    await waitFor(() => {
      expect(container.querySelectorAll('.chat-msg-row').length).toBe(
        INITIAL_VISIBLE_CHAT_MESSAGES,
      );
    });
    expect(INITIAL_VISIBLE_CHAT_MESSAGES).toBeLessThan(30);
    expect(container.querySelector('.chat-load-older-btn')).not.toBeNull();

    // Tapping Load Older reveals the remaining 6 locally loaded messages with 0 extra network calls
    const fetchCallsBeforeExpand = (globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock
      .calls.length;
    fireEvent.tap(container.querySelector('.chat-load-older-btn')!);
    await waitFor(() => {
      expect(container.querySelectorAll('.chat-msg-row').length).toBe(30);
    });
    expect((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBe(
      fetchCallsBeforeExpand,
    );

    // Open Emoji Tray on Emoji tab -> progressively slices initial emojis, Sticker grid NOT mounted yet!
    fireEvent.tap(container.querySelector('.chat-composer-emoji-btn')!);
    await waitFor(() => {
      expect(container.querySelector('#chat-inline-emoji-tray')?.className).toContain(
        'chat-inline-tray--open',
      );
      expect(container.querySelector('.chat-emoji-grid')).not.toBeNull();
    });
    expect(INITIAL_VISIBLE_EMOJI_COUNT).toBeLessThan(20);
    expect(container.querySelector('.chat-sticker-grid')).toBeNull();
    expect(container.querySelectorAll('.chat-sticker-cell').length).toBe(0);

    // Progressive batching finishes hydrating all 48 smileys across timer ticks
    await waitFor(() => {
      expect(container.querySelectorAll('.chat-emoji-cell').length).toBe(48);
    });

    // Tap Sticker tab -> Sticker Pane mounts immediately
    fireEvent.tap(container.querySelector('.chat-sticker-tab-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.chat-sticker-grid')).not.toBeNull();
      expect(container.querySelectorAll('.chat-sticker-cell').length).toBeGreaterThan(0);
    });

    // Switch back to Emoji tab -> Sticker Pane stays mounted (hidden class) to preserve scroll offset
    const emojiTabBtn = container.querySelector('.chat-picker-tab:not(.chat-sticker-tab-btn)')!;
    fireEvent.tap(emojiTabBtn);
    await waitFor(() => {
      expect(emojiTabBtn.className).toContain('chat-picker-tab--active');
    });
    expect(container.querySelector('.chat-sticker-grid')).not.toBeNull();
    expect(container.querySelectorAll('.chat-tray-pane--hidden').length).toBe(1);
  });

  it('keeps memoized ChatMessageItem and ChatMessageList stable when typing draft or swiping a single row', () => {
    const msgs = makeMessages(5);
    const membersById = new Map(MOCK_MEMBERS.map((m) => [m.id, m]));
    const memberNameMap = new Map(MOCK_MEMBERS.map((m) => [m.id, m.nickname || m.fullName]));
    const emptyArr: [] = [];
    const emptyBoolMap: Record<string, boolean> = {};
    const emptyFailedMap = {};
    const noop = () => {};
    const asyncNoop = async () => {};
    const t = (k: string) => k;

    const baseListProps = {
      t,
      locale: 'en' as const,
      authToken: 'jwt-memo',
      authUserId: SELF_USER_ID,
      primaryIconColor: '#111',
      mutedIconColor: '#777',
      selectedConversationId: CONV_ID,
      isGroup: true,
      membersById,
      activeMessages: msgs,
      messagesLoading: false,
      messagesError: null,
      messagesListClass: 'chat-messages-list',
      hasMoreOlder: false,
      loadingOlderMessages: false,
      onLoadOlderMessages: noop,
      onRefreshMessages: noop,
      quickReactMessageId: null,
      setQuickReactMessageId: noop,
      quickReactPlacement: 'top' as const,
      highlightedMessageId: null,
      activeSwipe: null,
      threadMediaAttachments: emptyArr,
      memberNameMap,
      failedImages: emptyBoolMap,
      onImageError: noop,
      onNativeLongPress: noop,
      onStartLongPress: noop,
      onMoveLongPress: noop,
      onClearLongPress: noop,
      onStartSwipe: noop,
      onMoveSwipe: noop,
      onEndSwipe: noop,
      shouldSuppressMessageTap: () => false,
      onJumpToQuotedMessage: noop,
      onToggleReaction: asyncNoop,
      onOpenReactionEmojiPicker: noop,
      onStartQuoteMessage: noop,
      onOpenMediaViewer: asyncNoop,
      onDownloadAttachment: asyncNoop,
      onOpenSharedPost: noop,
      sendingMessageIds: emptyBoolMap,
      failedMessagesById: emptyFailedMap,
      onRetryFailed: noop,
      onDismissFailed: noop,
    };

    // 1. Direct ChatMessageItem memo stability + O(1) membersById nickname lookup
    const itemProps: ChatMessageItemProps = {
      t,
      locale: 'en',
      authToken: 'jwt-memo',
      authUserId: SELF_USER_ID,
      primaryIconColor: '#111',
      mutedIconColor: '#777',
      isGroup: true,
      membersById,
      msg: msgs[0]!,
      prevMsg: undefined,
      nextMsg: msgs[1],
      index: 0,
      isQuickReactOpen: false,
      quickReactPlacement: 'top',
      isHighlighted: false,
      swipeOffsetPx: 0,
      swipeReady: false,
      threadMediaAttachments: emptyArr,
      memberNameMap,
      failedImages: emptyBoolMap,
      onImageError: noop,
      onNativeLongPress: noop,
      onStartLongPress: noop,
      onMoveLongPress: noop,
      onClearLongPress: noop,
      onStartSwipe: noop,
      onMoveSwipe: noop,
      onEndSwipe: noop,
      shouldSuppressMessageTap: () => false,
      onJumpToQuotedMessage: noop,
      onToggleReaction: noop,
      onOpenReactionEmojiPicker: noop,
      onStartQuoteMessage: noop,
      onOpenMediaViewer: noop,
      onDownloadAttachment: noop,
      onOpenSharedPost: noop,
    };

    const { container, rerender } = render(<ChatMessageItem {...itemProps} />);
    expect(container.textContent).toContain('Minh Dev');
    expect(container.querySelector('.chat-msg-row--highlighted')).toBeNull();

    // Highlight flips cleanly via boolean flag
    rerender(<ChatMessageItem {...itemProps} isHighlighted={true} />);
    expect(container.querySelector('.chat-msg-row--highlighted')).not.toBeNull();

    // 2. ChatMessageList renders all 5 messages & supports swipe on 1 message without affecting others
    const listView = render(<ChatMessageList {...baseListProps} />);
    expect(listView.container.querySelectorAll('.chat-msg-row').length).toBe(5);
    expect(listView.container.querySelector('.chat-swipe-quote-badge')).toBeNull();

    listView.rerender(
      <ChatMessageList
        {...baseListProps}
        activeSwipe={{ msgId: msgs[2]!.id, offsetX: 48, ready: true }}
      />,
    );
    expect(listView.container.querySelectorAll('.chat-swipe-quote-badge').length).toBe(1);

    // Verify ChatMessageList does NOT eagerly re-expand on mount and stays memoized
    const listSrc = fs.readFileSync(
      path.join(PROJECT_ROOT, 'src/screens/chat/ChatMessageList.tsx'),
      'utf8',
    );
    expect(listSrc).toContain('export const ChatMessageList = memo(');
    expect(listSrc).not.toContain('requestAnimationFrame(expand)');

    // Verify ChatMessageItem uses memo() and O(1) membersById.get() without linear members.find() in render
    const itemSrc = fs.readFileSync(
      path.join(PROJECT_ROOT, 'src/screens/chat/ChatMessageItem.tsx'),
      'utf8',
    );
    expect(itemSrc).toContain('export const ChatMessageItem = memo(');
    expect(itemSrc).toContain('membersById.get(');
  });

  it('enforces lynx.config.ts extractStr=false, MTS helper pruner, conditional overlay sheets, 0 em/en-dashes, and <= 1,000-line ceiling on all modified files', () => {
    const lynxConfigSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'lynx.config.ts'), 'utf8');
    expect(lynxConfigSrc).not.toMatch(/extractStr\s*:\s*true/);
    expect(lynxConfigSrc).toContain('pluginMtsPruneHelpers');
    expect(lynxConfigSrc).toContain('pluginCompactLocales');

    const appSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'src/App.tsx'), 'utf8');
    expect(appSrc).toContain('isLoggedIn && notificationsOpen && <NotificationsSheet />');
    expect(appSrc).toContain('isLoggedIn && hasForwardModalPost && <ForwardPostSheet />');
    expect(appSrc).toContain('hasExternalSharePost && <ExternalShareSheet />');
    expect(appSrc).toContain('hasIncomingCall && <IncomingCallSheet />');
    expect(appSrc).toContain('isBubbleManagerOpen && <ChatBubbleManagerSheet />');
    expect(appSrc).toContain(
      'isLoggedIn && hasNotificationToast && !notificationsOpen && <NotificationToast />',
    );

    const ownedFiles = [
      'lynx.config.ts',
      'src/App.tsx',
      'src/components/NavIcons.tsx',
      'src/components/HeaderBar.tsx',
      'src/components/BottomTabBar.tsx',
      'src/components/BrandLogo.tsx',
      'src/store/AppContext.tsx',
      'src/store/CallContext.tsx',
      'src/store/ChatBubbleContext.tsx',
      'src/store/app/types.ts',
      'src/store/app/contexts.ts',
      'src/store/app/nativeBridgeActions.ts',
      'src/store/app/useHostEnvironmentSync.ts',
      'src/store/app/useAppNavigation.ts',
      'src/store/app/useAppNotifications.ts',
      'src/store/app/useAppChatState.ts',
      'src/store/app/useAppChatStream.ts',
      'src/store/app/useAppPresenceAndResume.ts',
      'src/screens/HomeScreen.tsx',
      'src/screens/ChatScreen.tsx',
      'src/screens/chat/ChatMessageItem.tsx',
      'src/screens/chat/ChatMessageList.tsx',
      'src/screens/chat/ChatThreadView.tsx',
      'src/screens/chat/ChatThreadHeader.tsx',
      'src/screens/chat/ChatComposer.tsx',
      'src/screens/chat/ChatInlineEmojiTray.tsx',
      'src/screens/chat/chatHelpers.ts',
      'src/screens/chat/useChatMessagingActions.ts',
      'src/screens/chat/useChatThreadLifecycle.ts',
      'src/screens/chat/_composer-and-picker.scss',
    ];

    for (const rel of ownedFiles) {
      const content = fs.readFileSync(path.join(PROJECT_ROOT, rel), 'utf8');
      const lines = content.split(/\r?\n/).length;
      expect(lines, `${rel} exceeded 1000 lines (${lines})`).toBeLessThanOrEqual(1000);
      expect(content.includes('\u2014'), `em-dash found in ${rel}`).toBe(false);
      expect(content.includes('\u2013'), `en-dash found in ${rel}`).toBe(false);
    }
  });
});
