import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '@testing-library/jest-dom/vitest';
import { useEffect } from '@lynx-js/react';
import { act, createEvent, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  deliverFileUploadResult,
  parseFileDownloadRequest,
  parseFilePickAndUploadRequest,
  requestNativeFilePickAndUpload,
} from '../../android-web-shell/src/file/fileBridgeHelper';
import {
  normalizeChatMessage,
  resolveChatAttachmentUrl,
  setApiBaseUrl,
  setAuthToken,
} from '../api/client';
import { NavIcon, type NavIconName } from '../components/NavIcons';
import {
  EMOJI_CATEGORIES,
  QUICK_REACTION_EMOJIS,
  getRecentEmojis,
  recordRecentEmoji,
  resetRecentEmojisForTest,
} from '../lib/emojiCatalog';
import { ChatScreen } from '../screens/ChatScreen';
import { NewPostScreen } from '../screens/NewPostAndAboutScreens';
import { AppProvider, useApp } from '../store/AppContext';
import type { IChatConversation, IChatMessage, IUserProfile } from '../types/models';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

const SELF_USER_ID = '550e8400-e29b-41d4-a716-446655440007';
const PEER_USER_ID = '550e8400-e29b-41d4-a716-446655440209';
const CONV_ID = 'c0c0a999-0001-4000-8000-000000000901';

const MOCK_SELF_PROFILE: IUserProfile = {
  id: SELF_USER_ID,
  username: 'hieulm',
  fullName: 'Hiếu Lương Minh',
  email: 'hieulm@codeandcafe.com',
};

const MOCK_CONV: IChatConversation = {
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
  lastMessagePreview: 'Hello',
  lastMessageAt: '2026-12-15T10:00:00.000Z',
  createdAt: '2026-12-15T09:00:00.000Z',
  updatedAt: '2026-12-15T10:00:00.000Z',
};

function makeMessage(overrides: Partial<IChatMessage> = {}): IChatMessage {
  return {
    id: 'msg-1',
    conversationId: CONV_ID,
    sender: {
      id: PEER_USER_ID,
      username: 'minhnguyen',
      fullName: 'Minh Nguyễn',
      avatarUrl: '',
    },
    content: 'Hello from peer',
    sharedPost: null,
    createdAt: '2026-12-15T10:01:00.000Z',
    ...overrides,
  };
}

function triggerLynxBindEvent(
  el: Element,
  eventName: string,
  detail: Record<string, unknown> = {},
): void {
  const evt = createEvent(`bindEvent:${eventName}`, el, {});
  Object.assign(evt, { detail });
  act(() => {
    el.dispatchEvent(evt);
  });
}

function SignedInChatHarness({ initialConversationId }: { initialConversationId?: string }) {
  const { auth } = useApp();
  useEffect(() => {
    if (!auth.isLoggedIn) {
      auth.setSession('jwt-s3-chat', SELF_USER_ID, MOCK_SELF_PROFILE);
    }
  }, [auth]);
  return <ChatScreen initialConversationId={initialConversationId} />;
}

function SignedInNewPostHarness() {
  const { auth } = useApp();
  useEffect(() => {
    if (!auth.isLoggedIn) {
      auth.setSession('jwt-s3-blog', SELF_USER_ID, MOCK_SELF_PROFILE);
    }
  }, [auth]);
  return <NewPostScreen />;
}

describe('Mobile S3 Attachments, Emoji Picker, Reactions & NewPost Cover Upload', () => {
  const originalFetch = globalThis.fetch;
  const originalEventSource = (globalThis as unknown as { EventSource?: unknown }).EventSource;

  const getLynxObj = () =>
    ((globalThis as unknown as { lynx?: Record<string, unknown> }).lynx ??
      ((globalThis as unknown as { lynx?: Record<string, unknown> }).lynx = {}));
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

  let prevGlobalProps: unknown;
  let prevNativeModules: unknown;

  beforeEach(() => {
    prevGlobalProps = getLynxObj().__globalProps;
    prevNativeModules = getNativeModulesHolder().NativeModules;
    setApiBaseUrl('https://api.codeandcafe.com');
    setAuthToken('jwt-s3-chat');
    resetRecentEmojisForTest();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    (globalThis as unknown as { EventSource?: unknown }).EventSource = originalEventSource;
    getLynxObj().__globalProps = prevGlobalProps;
    getNativeModulesHolder().NativeModules = prevNativeModules as ReturnType<
      typeof getNativeModulesHolder
    >['NativeModules'];
    setApiBaseUrl(null);
    setAuthToken(null);
    resetRecentEmojisForTest();
    vi.restoreAllMocks();
  });

  it('NavIcon renders paperclip, smile, download, file, and image icons with resolved hex color (no var(-- or currentColor)', () => {
    const newIcons: NavIconName[] = ['paperclip', 'smile', 'download', 'file', 'image'];
    for (const iconName of newIcons) {
      const view = render(
        <AppProvider initialTheme="light" initialLocale="en">
          <NavIcon name={iconName} size={20} color="var(--color-01)" />
        </AppProvider>,
      );
      const img = view.container.querySelector('image');
      expect(img).not.toBeNull();
      const src = img?.getAttribute('src') ?? '';
      expect(src.startsWith('data:image/svg+xml,')).toBe(true);
      const svg = decodeURIComponent(src.slice('data:image/svg+xml,'.length));
      expect(svg).toContain('#1c1c1e');
      expect(svg).not.toContain('var(--');
      expect(svg).not.toContain('currentColor');
      view.unmount();
    }
  });

  it('resolveChatAttachmentUrl, normalizeChatMessage, emojiCatalog, and host file bridge helpers work per contract', async () => {
    expect(
      resolveChatAttachmentUrl('/api/chat/attachments/att-1/download', 'tok-123', { inline: true }),
    ).toBe('https://api.codeandcafe.com/api/chat/attachments/att-1/download?inline=1&token=tok-123');
    expect(resolveChatAttachmentUrl('/api/chat/attachments/att-1/download', null)).toBe(
      'https://api.codeandcafe.com/api/chat/attachments/att-1/download',
    );
    expect(resolveChatAttachmentUrl('javascript:alert(1)', 'tok-123')).toBe('');

    const normalized = normalizeChatMessage({
      id: 'm-norm',
      conversationId: CONV_ID,
      sender: { id: SELF_USER_ID, username: 'hieulm', fullName: 'Hieu', avatarUrl: '' },
      content: '',
      attachments: [
        {
          id: 'att-img',
          fileName: 'diagram.png',
          mimeType: 'image/png',
          sizeBytes: 12345,
          kind: 'image',
          downloadUrl: '/api/chat/attachments/att-img/download',
        },
      ],
      reactions: [{ emoji: '🔥', count: 2, userIds: [SELF_USER_ID, PEER_USER_ID], reactedByMe: true }],
      createdAt: '2026-12-15T10:10:00.000Z',
    });
    expect(normalized.attachments).toHaveLength(1);
    expect(normalized.attachments?.[0]?.kind).toBe('image');
    expect(normalized.reactions?.[0]?.emoji).toBe('🔥');

    expect(EMOJI_CATEGORIES.map((c) => c.id)).toEqual([
      'smileys',
      'gestures',
      'hearts',
      'food',
      'tech',
    ]);
    expect(QUICK_REACTION_EMOJIS).toEqual(['👍', '❤️', '😂', '😮', '😢', '🔥']);
    expect(getRecentEmojis()).toEqual([]);
    expect(recordRecentEmoji('🚀')).toEqual(['🚀']);
    expect(recordRecentEmoji('☕')).toEqual(['☕', '🚀']);
    expect(recordRecentEmoji('🚀')).toEqual(['🚀', '☕']);

    // Host shell file bridge validation & requestId matching
    expect(parseFilePickAndUploadRequest({ uploadUrl: 'javascript:alert(1)' })).toBeNull();
    expect(parseFileDownloadRequest({ url: 'file:///etc/passwd', filename: 'x' })).toBeNull();

    let capturedJson = '';
    const mockBridge = {
      pickAndUploadFile: vi.fn((json: string) => {
        capturedJson = json;
        return true;
      }),
    };
    const req = parseFilePickAndUploadRequest({
      requestId: 'req-42',
      uploadUrl: 'https://api.codeandcafe.com/api/upload/images',
      token: 'jwt-1',
      fieldName: 'file',
      accept: 'image/*',
      maxSizeBytes: 20_971_520,
    })!;
    const resultPromise = requestNativeFilePickAndUpload(mockBridge, req);
    expect(mockBridge.pickAndUploadFile).toHaveBeenCalledTimes(1);
    expect(JSON.parse(capturedJson).requestId).toBe('req-42');

    deliverFileUploadResult(
      JSON.stringify({
        requestId: 'req-42',
        cancelled: false,
        ok: true,
        status: 200,
        body: { filePath: 'https://s3.codeandcafe.com/cnc-blog/blog/images/1-cover.png' },
      }),
    );
    const resolved = await resultPromise;
    expect(resolved.ok).toBe(true);
    expect((resolved.body as { filePath: string }).filePath).toContain('s3.codeandcafe.com');

    // Verify both host shells wire file.pickAndUpload and file.download
    const androidShell = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell', 'src', 'App.tsx'),
      'utf8',
    );
    const webPreviewShell = fs.readFileSync(
      path.join(PROJECT_ROOT, 'web-preview', 'src', 'App.tsx'),
      'utf8',
    );
    expect(androidShell).toContain("case 'file.pickAndUpload'");
    expect(androidShell).toContain("case 'file.download'");
    expect(androidShell).toContain('__cncFileUploadResult');
    expect(webPreviewShell).toContain("case 'file.pickAndUpload'");
    expect(webPreviewShell).toContain("case 'file.download'");
  });

  it('NewPostScreen uploads cover image via pickAndUploadFile bridge to /api/upload/images with 20 MB cap and applies S3 filePath', async () => {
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
              status: 200,
              fileName: 'hero.webp',
              mimeType: 'image/webp',
              sizeBytes: 420_000,
              body: {
                message: 'Upload success',
                filePath: 'https://s3.codeandcafe.com/cnc-blog/blog/images/1700000-hero.webp',
              },
            });
            return;
          }
          cb?.({ ok: true });
        }),
      },
    };

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ unreadCount: 0, notifications: [] }), { status: 200 }),
    ) as unknown as typeof fetch;

    const { container, getByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'write' }}>
        <SignedInNewPostHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(container.querySelector('.cover-upload-btn')).not.toBeNull();
    });

    fireEvent.tap(getByText('Upload Cover'));

    await waitFor(() => {
      const uploadCall = bridgeCalls.find((c) => c.name === 'file.pickAndUpload');
      expect(uploadCall).toBeDefined();
      expect(uploadCall?.data.uploadUrl).toBe('https://api.codeandcafe.com/api/upload/images');
      expect(uploadCall?.data.fieldName).toBe('file');
      expect(uploadCall?.data.accept).toBe('image/*');
      expect(uploadCall?.data.maxSizeBytes).toBe(20_971_520);
      expect(uploadCall?.data.token).toBe('jwt-s3-blog');

      const previewImg = container.querySelector('.cover-preview-image');
      expect(previewImg).not.toBeNull();
      expect(previewImg?.getAttribute('src')).toBe(
        'https://s3.codeandcafe.com/cnc-blog/blog/images/1700000-hero.webp',
      );
    });
  });

  it('ChatScreen uploads & renders inline image and file card attachments, breaks bursts, downloads via bridge, and lists Shared Files in info sheet', async () => {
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
              fileName: 'architecture.pdf',
              mimeType: 'application/pdf',
              sizeBytes: 204800,
              body: {
                message: makeMessage({
                  id: 'msg-att-uploaded',
                  sender: {
                    id: SELF_USER_ID,
                    username: 'hieulm',
                    fullName: 'Hiếu Lương Minh',
                    avatarUrl: '',
                  },
                  content: 'See attached spec',
                  attachments: [
                    {
                      id: 'att-pdf-2',
                      fileName: 'architecture.pdf',
                      mimeType: 'application/pdf',
                      sizeBytes: 204800,
                      kind: 'file',
                      downloadUrl: '/api/chat/attachments/att-pdf-2/download',
                    },
                  ],
                  createdAt: '2026-12-15T10:02:00.000Z',
                }),
                conversation: {
                  ...MOCK_CONV,
                  lastMessagePreview: 'See attached spec',
                },
                attachments: [],
              },
            });
            return;
          }
          if (name === 'file.download') {
            cb?.({ ok: true });
            return;
          }
          cb?.({ ok: true });
        }),
      },
    };

    const initialMessages: IChatMessage[] = [
      makeMessage({
        id: 'msg-img-1',
        content: '',
        attachments: [
          {
            id: 'att-img-1',
            fileName: 'coffee-shot.png',
            mimeType: 'image/png',
            sizeBytes: 51200,
            kind: 'image',
            downloadUrl: '/api/chat/attachments/att-img-1/download',
          },
        ],
        createdAt: '2026-12-15T10:01:00.000Z',
      }),
      makeMessage({
        id: 'msg-text-2',
        content: 'Right after the photo',
        createdAt: '2026-12-15T10:01:10.000Z',
      }),
    ];

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(JSON.stringify({ totalUnread: 0, conversations: [MOCK_CONV] }), {
            status: 200,
          }),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_ID}/messages`)) {
        return Promise.resolve(
          new Response(JSON.stringify({ conversation: MOCK_CONV, messages: initialMessages }), {
            status: 200,
          }),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ unreadCount: 0, notifications: [] }), { status: 200 }),
      );
    }) as unknown as typeof fetch;

    const { container, getByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'chat', conversationId: CONV_ID }}>
        <SignedInChatHarness initialConversationId={CONV_ID} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(container.querySelector('.chat-attachment-image')).not.toBeNull();
    });

    // Inline image uses ?inline=1&token=<jwt>
    const imgEl = container.querySelector('.chat-attachment-image')!;
    expect(imgEl.getAttribute('src')).toBe(
      'https://api.codeandcafe.com/api/chat/attachments/att-img-1/download?inline=1&token=jwt-s3-chat',
    );

    // Burst must break between attachment message and subsequent message from same sender within 10s
    const msgRows = container.querySelectorAll('.chat-msg-row');
    expect(msgRows).toHaveLength(2);
    expect(msgRows[1].classList.contains('chat-msg-row--group-start')).toBe(true);

    // Type caption, tap attach button -> uploads with extraFields.content & renders .chat-file-card
    const inputEl = container.querySelector('#chat-message-input')!;
    triggerLynxBindEvent(inputEl, 'input', { value: 'See attached spec' });
    fireEvent.tap(container.querySelector('.chat-composer-attach-btn')!);

    await waitFor(() => {
      expect(getByText('architecture.pdf')).toBeTruthy();
      expect(getByText('PDF · 200.0 KB')).toBeTruthy();
      expect(inputEl.getAttribute('value')).toBe('');
    });

    const uploadCall = bridgeCalls.find((c) => c.name === 'file.pickAndUpload');
    expect(uploadCall?.data.uploadUrl).toBe(
      `https://api.codeandcafe.com/api/chat/conversations/${CONV_ID}/attachments`,
    );
    expect(uploadCall?.data.extraFields).toEqual({ content: 'See attached spec' });

    // Tap download button on file card -> delegates to file.download with Authorization token (no ?token= in URL)
    fireEvent.tap(container.querySelector('.chat-file-download-btn')!);
    await waitFor(() => {
      const dlCall = bridgeCalls.find((c) => c.name === 'file.download');
      expect(dlCall).toBeDefined();
      expect(dlCall?.data.url).toBe('https://api.codeandcafe.com/api/chat/attachments/att-pdf-2/download');
      expect(dlCall?.data.filename).toBe('architecture.pdf');
      expect(dlCall?.data.token).toBe('jwt-s3-chat');
    });

    // Open Chat Info Sheet -> shows Shared Files & Media (2)
    fireEvent.tap(container.querySelector('.chat-thread-info-btn')!);
    await waitFor(() => {
      expect(getByText('Shared Files & Media (2)')).toBeTruthy();
    });
  });

  it('ChatScreen emoji picker inserts into draft, supports Back dismiss in bubble mode, and reactions toggle optimistically + rollback on error + apply SSE in-place', async () => {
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

    let failNextReaction = false;
    const reactionRequests: Array<{ messageId: string; emoji: string }> = [];

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(JSON.stringify({ totalUnread: 0, conversations: [MOCK_CONV] }), {
            status: 200,
          }),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_ID}/messages`)) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              conversation: MOCK_CONV,
              messages: [makeMessage({ id: 'msg-react-1', content: 'React to me!' })],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/chat/messages/msg-react-1/reactions') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body ?? '{}')) as { emoji: string };
        reactionRequests.push({ messageId: 'msg-react-1', emoji: body.emoji });
        if (failNextReaction) {
          return Promise.resolve(new Response(JSON.stringify({ message: 'Failed' }), { status: 500 }));
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              conversationId: CONV_ID,
              messageId: 'msg-react-1',
              emoji: body.emoji,
              reacted: true,
              reactions: [
                { emoji: body.emoji, count: 1, userIds: [SELF_USER_ID], reactedByMe: true },
              ],
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ unreadCount: 0, notifications: [] }), { status: 200 }),
      );
    }) as unknown as typeof fetch;

    const { container, getByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'chat', conversationId: CONV_ID }}>
        <SignedInChatHarness initialConversationId={CONV_ID} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('React to me!')).toBeTruthy();
    });

    // 1. Open Emoji Picker sheet via composer button, switch to Food category, pick ☕ -> appends to draft
    fireEvent.tap(container.querySelector('.chat-composer-emoji-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.chat-emoji-sheet-overlay')).not.toBeNull();
      expect(container.querySelector('.chat-emoji-sheet-card')).not.toBeNull();
    });

    fireEvent.tap(getByText('☕ Food'));
    fireEvent.tap(getByText('☕'));

    const inputEl = container.querySelector('#chat-message-input')!;
    expect(inputEl.getAttribute('value')).toBe('☕');

    // Close Emoji Picker via Android Back global event
    const emitter = (
      getLynxObj().getJSModule as (name: string) => {
        emit?: (evt: string, args?: unknown[]) => void;
      }
    )('GlobalEventEmitter');
    act(() => {
      emitter.emit?.('androidBack', []);
    });
    await waitFor(() => {
      expect(container.querySelector('.chat-emoji-sheet-overlay')).toBeNull();
    });

    // 2. Open quick-react bar via bindlongpress on bubble -> bar renders OUTSIDE .chat-bubble
    const bubble = container.querySelector('.chat-bubble')!;
    triggerLynxBindEvent(bubble, 'longpress');
    await waitFor(() => {
      const quickBar = container.querySelector('.chat-quick-react-bar');
      expect(quickBar).not.toBeNull();
      expect(bubble.contains(quickBar)).toBe(false);
    });

    // Tap 👍 -> optimistic pill appears and reconciles with server
    fireEvent.tap(container.querySelector('.chat-quick-react-btn')!);
    await waitFor(() => {
      expect(reactionRequests).toEqual([{ messageId: 'msg-react-1', emoji: '👍' }]);
      const pill = container.querySelector('.chat-reaction-pill--active');
      expect(pill).not.toBeNull();
      expect(pill?.textContent).toContain('👍');
      expect(pill?.textContent).toContain('1');
    });

    // 3. Test rollback on error when adding 🔥 via accessible quick-react trigger button
    failNextReaction = true;
    fireEvent.tap(container.querySelector('.chat-react-trigger-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.chat-quick-react-bar')).not.toBeNull();
    });
    const quickButtons = container.querySelectorAll('.chat-quick-react-btn');
    fireEvent.tap(quickButtons[5]!); // 🔥

    await waitFor(() => {
      expect(getByText('Could not update reaction.')).toBeTruthy();
      const pills = container.querySelectorAll('.chat-reaction-pill');
      expect(pills).toHaveLength(1);
      expect(pills[0].textContent).toContain('👍');
    });

    // 4. Live SSE message_reaction_updated patches reactions in place without incrementing unread
    const reactionSse = JSON.stringify({
      kind: 'message_reaction_updated',
      conversationId: CONV_ID,
      totalUnread: 9,
      messageId: 'msg-react-1',
      actorUserId: PEER_USER_ID,
      emoji: '❤️',
      reacted: true,
      reactions: [
        { emoji: '👍', count: 1, userIds: [SELF_USER_ID], reactedByMe: true },
        { emoji: '❤️', count: 1, userIds: [PEER_USER_ID], reactedByMe: false },
      ],
    });
    act(() => {
      for (const fn of listenersByType.chat ?? []) {
        fn({ data: reactionSse } as unknown as Event);
      }
    });

    await waitFor(() => {
      const pills = container.querySelectorAll('.chat-reaction-pill');
      expect(pills).toHaveLength(2);
      expect(pills[1].textContent).toContain('❤️');
    });
  });
});
