import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '@testing-library/jest-dom/vitest';
import { useEffect } from '@lynx-js/react';
import { act, createEvent, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  isPhotoAndVideoAccept,
  shouldAllowMultipleBrowserFiles,
} from '../../android-web-shell/src/file/fileBridgeHelper';
import { resolveAuthenticatedInlineUrl } from '../../android-web-shell/src/media/mediaBridgeTypes';
import {
  isChatVideoAttachment,
  normalizeChatMessage,
  normalizeChatReplyPreview,
  setApiBaseUrl,
  setAuthToken,
} from '../api/client';
import { NavIcon } from '../components/NavIcons';
import { resetChatDraftStoreForTest } from '../lib/chatDraftStore';
import { resetChatStickerStateForTest } from '../lib/chatStickers';
import { resetRecentEmojisForTest } from '../lib/emojiCatalog';
import { ChatScreen } from '../screens/ChatScreen';
import { AppProvider, useApp } from '../store/AppContext';
import type { IChatConversation, IChatMessage, IUserProfile } from '../types/models';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

const SELF_USER_ID = '550e8400-e29b-41d4-a716-446655440007';
const PEER_USER_ID = '550e8400-e29b-41d4-a716-446655440209';
const CONV_A_ID = 'c0c0b001-0001-4000-8000-000000000101';
const CONV_B_ID = 'c0c0b001-0002-4000-8000-000000000102';

const MOCK_SELF_PROFILE: IUserProfile = {
  id: SELF_USER_ID,
  username: 'hieulm',
  fullName: 'Hieu Luong Minh',
  email: 'hieulm@codeandcafe.com',
};

const CONV_A: IChatConversation = {
  id: CONV_A_ID,
  kind: 'direct',
  title: 'Duc Anh Le',
  peerUser: {
    id: PEER_USER_ID,
    username: 'ducanh',
    fullName: 'Duc Anh Le',
    avatarUrl: '',
  },
  members: [
    {
      id: SELF_USER_ID,
      username: 'hieulm',
      fullName: 'Hieu Luong Minh',
      avatarUrl: '',
      role: 'member',
    },
    {
      id: PEER_USER_ID,
      username: 'ducanh',
      fullName: 'Duc Anh Le',
      avatarUrl: '',
      role: 'member',
    },
  ],
  memberCount: 2,
  unreadCount: 0,
  lastMessagePreview: 'Anh moi tu ha noi ve',
  lastMessageAt: '2026-12-28T10:00:00.000Z',
  createdAt: '2026-12-28T09:00:00.000Z',
  updatedAt: '2026-12-28T10:00:00.000Z',
};

const CONV_B: IChatConversation = {
  id: CONV_B_ID,
  kind: 'direct',
  title: 'Lan Tran',
  peerUser: {
    id: '550e8400-e29b-41d4-a716-446655440310',
    username: 'lantran',
    fullName: 'Lan Tran',
    avatarUrl: '',
  },
  members: [
    {
      id: SELF_USER_ID,
      username: 'hieulm',
      fullName: 'Hieu Luong Minh',
      avatarUrl: '',
      role: 'member',
    },
    {
      id: '550e8400-e29b-41d4-a716-446655440310',
      username: 'lantran',
      fullName: 'Lan Tran',
      avatarUrl: '',
      role: 'member',
    },
  ],
  memberCount: 2,
  unreadCount: 0,
  lastMessagePreview: 'Second thread',
  lastMessageAt: '2026-12-28T09:30:00.000Z',
  createdAt: '2026-12-28T09:00:00.000Z',
  updatedAt: '2026-12-28T09:30:00.000Z',
};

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

function SignedInChatHarness({ initialConversationId }: { initialConversationId: string }) {
  const { auth } = useApp();
  useEffect(() => {
    if (!auth.isLoggedIn) {
      auth.setSession('jwt-teams-quote', SELF_USER_ID, MOCK_SELF_PROFILE);
    }
  }, [auth]);
  return <ChatScreen initialConversationId={initialConversationId} />;
}

describe('Teams-Style Quote, Compact Collapsible Composer, and Dedicated Photo & Video Upload', () => {
  const originalFetch = globalThis.fetch;
  const originalEventSource = (globalThis as unknown as { EventSource?: unknown }).EventSource;

  const getNativeModulesHolder = () =>
    globalThis as unknown as {
      NativeModules?: {
        bridge?: {
          call?: (
            name: string,
            data: Record<string, unknown>,
            callback?: (...args: unknown[]) => void,
          ) => void;
        };
      };
    };

  let prevNativeModules: unknown;

  beforeEach(() => {
    prevNativeModules = getNativeModulesHolder().NativeModules;
    setApiBaseUrl('https://api.codeandcafe.com');
    setAuthToken('jwt-teams-quote');
    resetRecentEmojisForTest();
    resetChatStickerStateForTest();
    resetChatDraftStoreForTest();
    class StubEventSource {
      addEventListener() {}
      removeEventListener() {}
      close() {}
    }
    (globalThis as unknown as { EventSource: unknown }).EventSource = StubEventSource;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalEventSource === undefined) {
      delete (globalThis as unknown as { EventSource?: unknown }).EventSource;
    } else {
      (globalThis as unknown as { EventSource?: unknown }).EventSource = originalEventSource;
    }
    getNativeModulesHolder().NativeModules = prevNativeModules as ReturnType<
      typeof getNativeModulesHolder
    >['NativeModules'];
    setApiBaseUrl(null);
    setAuthToken(null);
    resetRecentEmojisForTest();
    resetChatStickerStateForTest();
    resetChatDraftStoreForTest();
    vi.restoreAllMocks();
  });

  it('normalizes replyTo previews, new video MIME types, NavIcon quote/photo-video glyphs, and shell media helpers', () => {
    const reply = normalizeChatReplyPreview({
      id: 'msg-orig-1',
      sender: {
        id: PEER_USER_ID,
        username: 'ducanh',
        fullName: 'Duc Anh Le',
        avatarUrl: '',
        nickname: 'Duc A.',
      },
      content: 'Anh moi tu ha noi ve',
      createdAt: '2026-12-28T10:00:00.000Z',
      attachmentCount: 2,
      firstAttachment: {
        id: 'att-vid-9',
        fileName: 'clip.mkv',
        mimeType: 'video/x-matroska',
        kind: 'file',
        downloadUrl: '/api/chat/attachments/att-vid-9/download',
      },
    });
    expect(reply).not.toBeNull();
    expect(reply?.sender.nickname).toBe('Duc A.');
    expect(reply?.attachmentCount).toBe(2);
    expect(reply?.firstAttachment?.kind).toBe('video');

    const normalizedMsg = normalizeChatMessage({
      id: 'msg-reply-2',
      conversationId: CONV_A_ID,
      sender: {
        id: SELF_USER_ID,
        username: 'hieulm',
        fullName: 'Hieu Luong Minh',
        avatarUrl: '',
      },
      content: 'Cam on anh',
      replyToMessageId: 'msg-orig-1',
      replyTo: reply,
      createdAt: '2026-12-28T10:05:00.000Z',
    });
    expect(normalizedMsg.replyToMessageId).toBe('msg-orig-1');
    expect(normalizedMsg.replyTo?.id).toBe('msg-orig-1');
    expect(normalizedMsg.replyTo?.content).toBe('Anh moi tu ha noi ve');

    expect(isChatVideoAttachment({ kind: 'file', mimeType: 'video/3gpp' })).toBe(true);
    expect(isChatVideoAttachment({ kind: 'file', mimeType: 'video/x-matroska' })).toBe(true);

    // Web shell media helpers
    expect(isPhotoAndVideoAccept('image/*,video/*')).toBe(true);
    expect(isPhotoAndVideoAccept('*/*')).toBe(false);
    expect(isPhotoAndVideoAccept('image/*')).toBe(false);
    expect(
      shouldAllowMultipleBrowserFiles({
        accept: 'image/*,video/*',
        uploadUrl: 'https://api.codeandcafe.com/api/chat/conversations/c1/attachments',
      }),
    ).toBe(true);
    expect(
      shouldAllowMultipleBrowserFiles({
        accept: 'image/*',
        uploadUrl: 'https://api.codeandcafe.com/api/upload/images',
      }),
    ).toBe(false);

    // Authenticated inline URL helper appends inline=1 and token when missing
    expect(
      resolveAuthenticatedInlineUrl({
        id: 'v1',
        kind: 'video',
        inlineUrl: 'https://api.codeandcafe.com/api/chat/attachments/v1/download',
        downloadUrl: 'https://api.codeandcafe.com/api/chat/attachments/v1/download',
        fileName: 'clip.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 2048,
        token: 'jwt-video-1',
      }),
    ).toBe('https://api.codeandcafe.com/api/chat/attachments/v1/download?inline=1&token=jwt-video-1');

    // NavIcon renders quote and photo-video SVG URIs with resolved hex colors
    for (const iconName of ['quote', 'photo-video'] as const) {
      const view = render(
        <AppProvider initialTheme="dark" initialLocale="en">
          <NavIcon name={iconName} size={18} color="var(--color-01)" />
        </AppProvider>,
      );
      const src = view.container.querySelector('image')?.getAttribute('src') ?? '';
      expect(src.startsWith('data:image/svg+xml,')).toBe(true);
      const svg = decodeURIComponent(src.slice('data:image/svg+xml,'.length));
      expect(svg).toContain('#f5f5f7');
      expect(svg).not.toContain('var(--');
      view.unmount();
    }
  });

  it('supports Teams swipe-right-to-quote (with vertical scroll guard & circular quote badge), long-press quote action, optimistic reply send, tap-to-jump highlight, and Escape/conversation-switch clear', async () => {
    const sentRequests: Array<{ content?: string; replyToMessageId?: string }> = [];
    let resolveDeferredReply: ((res: Response) => void) | null = null;

    const initialMessages: IChatMessage[] = [
      {
        id: 'msg-orig-1',
        conversationId: CONV_A_ID,
        sender: {
          id: PEER_USER_ID,
          username: 'ducanh',
          fullName: 'Duc Anh Le',
          avatarUrl: '',
        },
        content: 'Anh moi tu ha noi ve',
        sharedPost: null,
        createdAt: '2026-12-28T10:00:00.000Z',
      },
      {
        id: 'msg-orig-2',
        conversationId: CONV_A_ID,
        sender: {
          id: PEER_USER_ID,
          username: 'ducanh',
          fullName: 'Duc Anh Le',
          avatarUrl: '',
        },
        content: 'Second message in thread',
        sharedPost: null,
        createdAt: '2026-12-28T10:02:00.000Z',
      },
    ];

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(JSON.stringify({ totalUnread: 0, conversations: [CONV_A, CONV_B] }), {
            status: 200,
          }),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_A_ID}/messages`) && init?.method === 'POST') {
        const body = JSON.parse(String(init.body ?? '{}')) as {
          content?: string;
          replyToMessageId?: string;
        };
        sentRequests.push(body);
        return new Promise<Response>((resolve) => {
          resolveDeferredReply = resolve;
        });
      }
      if (url.includes(`/api/chat/conversations/${CONV_A_ID}/messages`)) {
        return Promise.resolve(
          new Response(JSON.stringify({ conversation: CONV_A, messages: initialMessages }), {
            status: 200,
          }),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_B_ID}/messages`)) {
        return Promise.resolve(
          new Response(JSON.stringify({ conversation: CONV_B, messages: [] }), { status: 200 }),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ unreadCount: 0, notifications: [] }), { status: 200 }),
      );
    }) as unknown as typeof fetch;

    const { container, getByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'chat', conversationId: CONV_A_ID }}>
        <SignedInChatHarness initialConversationId={CONV_A_ID} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Anh moi tu ha noi ve')).toBeTruthy();
    });

    const bubbles = container.querySelectorAll('.chat-bubble');
    const firstBubble = bubbles[0]!;
    const secondBubble = bubbles[1]!;

    // 1. Vertical touch drag must NOT trigger swipe-right quote badge
    triggerLynxBindEvent(firstBubble, 'touchstart', { touches: [{ x: 80, y: 200 }] });
    triggerLynxBindEvent(firstBubble, 'touchmove', { touches: [{ x: 105, y: 260 }] });
    expect(container.querySelector('.chat-swipe-quote-badge')).toBeNull();
    triggerLynxBindEvent(firstBubble, 'touchend', { changedTouches: [{ x: 105, y: 260 }] });
    expect(container.querySelector('.chat-composer-quote')).toBeNull();

    // 2. Smooth horizontal swipe-right reveals circular Teams quote badge and selects replyingTo past 52px
    triggerLynxBindEvent(firstBubble, 'touchstart', { touches: [{ x: 40, y: 200 }] });
    triggerLynxBindEvent(firstBubble, 'touchmove', { touches: [{ x: 75, y: 204 }] });
    const midBadge = container.querySelector('.chat-swipe-quote-badge');
    expect(midBadge).not.toBeNull();
    expect(midBadge?.classList.contains('chat-swipe-quote-badge--ready')).toBe(false);

    triggerLynxBindEvent(firstBubble, 'touchmove', { touches: [{ x: 102, y: 206 }] });
    const readyBadge = container.querySelector('.chat-swipe-quote-badge--ready');
    expect(readyBadge).not.toBeNull();

    triggerLynxBindEvent(firstBubble, 'touchend', { changedTouches: [{ x: 102, y: 206 }] });
    await waitFor(() => {
      expect(container.querySelector('.chat-swipe-quote-badge')).toBeNull();
      const quoteCard = container.querySelector('.chat-composer-quote');
      expect(quoteCard).not.toBeNull();
      expect(container.querySelector('.chat-composer-card--quoting')).not.toBeNull();
      expect(quoteCard?.textContent).toContain('Duc Anh Le');
      expect(quoteCard?.textContent).toContain('Anh moi tu ha noi ve');
    });

    // 3. Tapping X clears the quote preview cleanly
    fireEvent.tap(container.querySelector('.chat-composer-quote-close')!);
    expect(container.querySelector('.chat-composer-quote')).toBeNull();

    // 4. Long-press opens action bar with Quote button next to reactions
    triggerLynxBindEvent(secondBubble, 'longpress', { detail: { x: 100, y: 300 } });
    await waitFor(() => {
      expect(container.querySelector('.chat-quick-react-quote-btn')).not.toBeNull();
    });
    fireEvent.tap(container.querySelector('.chat-quick-react-quote-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.chat-quick-react-bar')).toBeNull();
      expect(container.querySelector('.chat-composer-quote')?.textContent).toContain(
        'Second message in thread',
      );
    });

    // 5. Sending a text reply renders optimistically with quoted header AND sends replyToMessageId
    const inputEl = container.querySelector('#chat-message-input')!;
    triggerLynxBindEvent(inputEl, 'input', { detail: { value: 'Cam on anh!' } });
    fireEvent.tap(container.querySelector('.chat-send-btn')!);

    // Immediate optimistic render (before HTTP response resolves!)
    await waitFor(() => {
      expect(container.querySelector('.chat-composer-quote')).toBeNull();
      expect(getByText('Cam on anh!')).toBeTruthy();
      expect(container.querySelector('.chat-bubble-quote')).not.toBeNull();
      expect(container.querySelector('.chat-bubble-quote')?.textContent).toContain(
        'Second message in thread',
      );
    });
    expect(sentRequests).toEqual([
      { content: 'Cam on anh!', replyToMessageId: 'msg-orig-2' },
    ]);

    // Settle server response and confirm quote block remains hydrated
    await act(async () => {
      resolveDeferredReply?.(
        new Response(
          JSON.stringify({
            message: {
              id: 'msg-reply-server-3',
              conversationId: CONV_A_ID,
              sender: {
                id: SELF_USER_ID,
                username: 'hieulm',
                fullName: 'Hieu Luong Minh',
                avatarUrl: '',
              },
              content: 'Cam on anh!',
              replyToMessageId: 'msg-orig-2',
              replyTo: {
                id: 'msg-orig-2',
                sender: {
                  id: PEER_USER_ID,
                  username: 'ducanh',
                  fullName: 'Duc Anh Le',
                  avatarUrl: '',
                },
                content: 'Second message in thread',
                createdAt: '2026-12-28T10:02:00.000Z',
              },
              createdAt: '2026-12-28T10:06:00.000Z',
            },
            conversation: { ...CONV_A, lastMessagePreview: 'Cam on anh!' },
          }),
          { status: 201 },
        ),
      );
      await Promise.resolve();
    });

    // 6. Tapping quoted block inside bubble scrolls to original message and highlights it
    const targetRow = container.querySelector('#chat-msg-msg-orig-2')!;
    const scrollIntoViewSpy = vi.fn();
    (targetRow as HTMLElement).scrollIntoView = scrollIntoViewSpy;

    fireEvent.tap(container.querySelector('.chat-bubble-quote')!);
    await waitFor(() => {
      expect(scrollIntoViewSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
      expect(targetRow.classList.contains('chat-msg-row--highlighted')).toBe(true);
    });

    // 7. Escape clears active quote, and switching conversations clears active quote cleanly
    triggerLynxBindEvent(firstBubble, 'longpress', { detail: { x: 100, y: 200 } });
    await waitFor(() => {
      expect(container.querySelector('.chat-quick-react-quote-btn')).not.toBeNull();
    });
    fireEvent.tap(container.querySelector('.chat-quick-react-quote-btn')!);
    expect(container.querySelector('.chat-composer-quote')).not.toBeNull();

    act(() => {
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }));
    });
    await waitFor(() => {
      expect(container.querySelector('.chat-composer-quote')).toBeNull();
    });

    triggerLynxBindEvent(firstBubble, 'longpress', { detail: { x: 100, y: 200 } });
    await waitFor(() => {
      expect(container.querySelector('.chat-quick-react-quote-btn')).not.toBeNull();
    });
    fireEvent.tap(container.querySelector('.chat-quick-react-quote-btn')!);
    expect(container.querySelector('.chat-composer-quote')).not.toBeNull();

    fireEvent.tap(container.querySelector('.chat-back-btn')!);
    await waitFor(() => {
      expect(getByText('Lan Tran')).toBeTruthy();
    });
    fireEvent.tap(getByText('Lan Tran'));
    await waitFor(() => {
      expect(container.querySelector('#chat-message-input')).not.toBeNull();
    });
    expect(container.querySelector('.chat-composer-quote')).toBeNull();
  });

  it('collapses Photo & Video + File buttons into > arrow on input focus/typing, re-expands on > tap preserving draft & quote, and uploads Photo & Video with accept image/*,video/* and replyToMessageId', async () => {
    const bridgeCalls: Array<{ name: string; data: Record<string, unknown> }> = [];
    getNativeModulesHolder().NativeModules = {
      bridge: {
        call: vi.fn((name, data, cb) => {
          bridgeCalls.push({ name, data });
          if (name === 'file.pickAndUpload') {
            cb?.({
              requestId: data.requestId,
              cancelled: false,
              ok: true,
              status: 201,
              fileName: 'sunset.mp4',
              mimeType: 'video/mp4',
              sizeBytes: 3_145_728,
              body: {
                message: {
                  id: 'msg-media-reply-1',
                  conversationId: CONV_A_ID,
                  sender: {
                    id: SELF_USER_ID,
                    username: 'hieulm',
                    fullName: 'Hieu Luong Minh',
                    avatarUrl: '',
                  },
                  content: 'Here is the clip',
                  replyToMessageId: 'msg-orig-1',
                  replyTo: {
                    id: 'msg-orig-1',
                    sender: {
                      id: PEER_USER_ID,
                      username: 'ducanh',
                      fullName: 'Duc Anh Le',
                      avatarUrl: '',
                    },
                    content: 'Anh moi tu ha noi ve',
                    createdAt: '2026-12-28T10:00:00.000Z',
                  },
                  attachments: [
                    {
                      id: 'att-vid-10',
                      fileName: 'sunset.mp4',
                      mimeType: 'video/mp4',
                      sizeBytes: 3_145_728,
                      kind: 'video',
                      downloadUrl: '/api/chat/attachments/att-vid-10/download',
                    },
                  ],
                  createdAt: '2026-12-28T10:10:00.000Z',
                },
                conversation: { ...CONV_A, lastMessagePreview: 'Here is the clip' },
                attachments: [],
              },
            });
            return;
          }
          cb?.({ ok: true });
        }),
      },
    };

    const initialMessages: IChatMessage[] = [
      {
        id: 'msg-orig-1',
        conversationId: CONV_A_ID,
        sender: {
          id: PEER_USER_ID,
          username: 'ducanh',
          fullName: 'Duc Anh Le',
          avatarUrl: '',
        },
        content: 'Anh moi tu ha noi ve',
        sharedPost: null,
        createdAt: '2026-12-28T10:00:00.000Z',
      },
    ];

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(JSON.stringify({ totalUnread: 0, conversations: [CONV_A] }), { status: 200 }),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_A_ID}/messages`)) {
        return Promise.resolve(
          new Response(JSON.stringify({ conversation: CONV_A, messages: initialMessages }), {
            status: 200,
          }),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ unreadCount: 0, notifications: [] }), { status: 200 }),
      );
    }) as unknown as typeof fetch;

    const { container, getByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'chat', conversationId: CONV_A_ID }}>
        <SignedInChatHarness initialConversationId={CONV_A_ID} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Anh moi tu ha noi ve')).toBeTruthy();
    });

    // 1. Default expanded state shows Photo & Video + Attach File buttons (and NO > arrow)
    expect(container.querySelector('.chat-composer-media-btn')).not.toBeNull();
    expect(container.querySelector('.chat-composer-attach-btn')).not.toBeNull();
    expect(container.querySelector('.chat-composer-expand-btn')).toBeNull();

    // Emoji button is tucked INSIDE .chat-composer-card
    const composerCard = container.querySelector('.chat-composer-card')!;
    const emojiBtn = container.querySelector('.chat-composer-emoji-btn')!;
    expect(composerCard.contains(emojiBtn)).toBe(true);

    // Quote the first message via swipe-right
    const firstBubble = container.querySelector('.chat-bubble')!;
    triggerLynxBindEvent(firstBubble, 'touchstart', { touches: [{ x: 20, y: 200 }] });
    triggerLynxBindEvent(firstBubble, 'touchmove', { touches: [{ x: 90, y: 200 }] });
    triggerLynxBindEvent(firstBubble, 'touchend', { changedTouches: [{ x: 90, y: 200 }] });
    expect(container.querySelector('.chat-composer-quote')).not.toBeNull();

    // 2. Focusing input collapses left buttons into single > arrow
    const inputEl = container.querySelector('#chat-message-input')!;
    triggerLynxBindEvent(inputEl, 'focus', {});
    expect(container.querySelector('.chat-composer-expand-btn')).not.toBeNull();
    expect(container.querySelector('.chat-composer-media-btn')).toBeNull();
    expect(container.querySelector('.chat-composer-attach-btn')).toBeNull();

    // Type caption while collapsed
    triggerLynxBindEvent(inputEl, 'input', { detail: { value: 'Here is the clip' } });
    expect(inputEl.getAttribute('value')).toBe('Here is the clip');

    // 3. Tapping > arrow re-expands Photo & Video + Attach File WITHOUT clearing draft or quote!
    fireEvent.tap(container.querySelector('.chat-composer-expand-btn')!);
    expect(container.querySelector('.chat-composer-media-btn')).not.toBeNull();
    expect(container.querySelector('.chat-composer-attach-btn')).not.toBeNull();
    expect(container.querySelector('.chat-composer-expand-btn')).toBeNull();
    expect(inputEl.getAttribute('value')).toBe('Here is the clip');
    expect(container.querySelector('.chat-composer-quote')).not.toBeNull();

    // 4. Tapping Photo & Video sends accept: 'image/*,video/*' + extraFields { content, replyToMessageId }
    fireEvent.tap(container.querySelector('.chat-composer-media-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.chat-att-video-card')).not.toBeNull();
      expect(container.querySelector('.chat-composer-quote')).toBeNull();
      expect(inputEl.getAttribute('value')).toBe('');
    });

    const uploadCall = bridgeCalls.find((c) => c.name === 'file.pickAndUpload');
    expect(uploadCall).toBeDefined();
    expect(uploadCall?.data.accept).toBe('image/*,video/*');
    expect(uploadCall?.data.fieldName).toBe('file');
    expect(uploadCall?.data.maxSizeBytes).toBe(52_428_800);
    expect(uploadCall?.data.extraFields).toEqual({
      content: 'Here is the clip',
      replyToMessageId: 'msg-orig-1',
    });
  });

  it('enforces zero em-dashes and zero en-dashes across modified mobile source and locale files', () => {
    const filesToCheck = [
      ['src', 'types', 'models.ts'],
      ['src', 'api', 'client.ts'],
      ['src', 'components', 'NavIcons.tsx'],
      ['src', 'screens', 'ChatScreen.tsx'],
      ['src', 'screens', 'ChatScreen.scss'],
      ['src', 'locales', 'vi.json'],
      ['src', 'locales', 'en.json'],
      ['src', 'locales', 'ja.json'],
      ['android-web-shell', 'src', 'file', 'fileBridgeHelper.ts'],
      ['android-web-shell', 'src', 'media', 'MediaViewerOverlay.tsx'],
    ];
    for (const segments of filesToCheck) {
      const content = fs.readFileSync(path.join(PROJECT_ROOT, ...segments), 'utf8');
      expect(content, `Unexpected em/en dash in ${segments.join('/')}`).not.toMatch(/[\u2013\u2014]/);
    }
  });
});
