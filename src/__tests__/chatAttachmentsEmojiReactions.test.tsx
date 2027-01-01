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
import { parseMediaViewerRequest } from '../../android-web-shell/src/media/mediaBridgeTypes';
import {
  isChatVideoAttachment,
  normalizeChatAttachment,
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

  it('NavIcon renders paperclip, smile, download, file, image, and play icons with resolved hex color (no var(-- or currentColor)', () => {
    const newIcons: NavIconName[] = ['paperclip', 'smile', 'download', 'file', 'image', 'play'];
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

    // Safe video MIME classification (including backward-compat legacy kind: 'file') and XSS-safe SVG handling
    const legacyVideo = normalizeChatAttachment({
      id: 'att-vid-legacy',
      fileName: 'clip.mp4',
      mimeType: 'video/mp4',
      sizeBytes: 4_404_019,
      kind: 'file',
      downloadUrl: '/api/chat/attachments/att-vid-legacy/download',
    });
    expect(legacyVideo?.kind).toBe('video');
    expect(isChatVideoAttachment({ kind: 'file', mimeType: 'video/quicktime' })).toBe(true);
    expect(isChatVideoAttachment({ kind: 'file', mimeType: 'video/webm; codecs=vp9' })).toBe(true);
    expect(isChatVideoAttachment({ kind: 'file', mimeType: 'application/pdf' })).toBe(false);

    const svgAttachment = normalizeChatAttachment({
      id: 'att-svg',
      fileName: 'diagram.svg',
      mimeType: 'image/svg+xml',
      sizeBytes: 2048,
      kind: 'image',
      downloadUrl: '/api/chat/attachments/att-svg/download',
    });
    expect(svgAttachment?.kind).toBe('file');

    // Host media viewer bridge payload parser validation & clamping
    expect(
      parseMediaViewerRequest({
        items: [
          {
            id: 'bad',
            kind: 'image',
            inlineUrl: 'javascript:alert(1)',
            downloadUrl: 'https://api.codeandcafe.com/api/chat/attachments/bad/download',
            fileName: 'x.png',
            mimeType: 'image/png',
            sizeBytes: 10,
          },
        ],
        initialIndex: 0,
      }),
    ).toBeNull();
    const parsedViewer = parseMediaViewerRequest({
      items: [
        {
          id: 'm1',
          kind: 'image',
          inlineUrl: 'https://api.codeandcafe.com/api/chat/attachments/m1/download?inline=1&token=t',
          downloadUrl: 'https://api.codeandcafe.com/api/chat/attachments/m1/download',
          fileName: 'photo.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 1024,
        },
        {
          id: 'm2',
          kind: 'video',
          inlineUrl: 'https://api.codeandcafe.com/api/chat/attachments/m2/download?inline=1&token=t',
          downloadUrl: 'https://api.codeandcafe.com/api/chat/attachments/m2/download',
          fileName: 'demo.mp4',
          mimeType: 'video/mp4',
          sizeBytes: 4096,
        },
      ],
      initialIndex: 99,
      locale: 'vi',
    });
    expect(parsedViewer?.items).toHaveLength(2);
    expect(parsedViewer?.initialIndex).toBe(1);
    expect(parsedViewer?.locale).toBe('vi');

    expect(EMOJI_CATEGORIES.map((c) => c.id)).toEqual([
      'smileys',
      'gestures',
      'hearts',
      'animals',
      'food',
      'activities',
      'tech',
      'flags',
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

    // Verify both host shells wire file.pickAndUpload and file.download (via shared useLynxHostBridge)
    const sharedHostBridge = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell', 'src', 'shell', 'useLynxHostBridge.ts'),
      'utf8',
    );
    const androidShell = `${fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell', 'src', 'App.tsx'),
      'utf8',
    )}\n${sharedHostBridge}`;
    const webPreviewShell = `${fs.readFileSync(
      path.join(PROJECT_ROOT, 'web-preview', 'src', 'App.tsx'),
      'utf8',
    )}\n${sharedHostBridge}`;
    expect(androidShell).toContain("case 'file.pickAndUpload'");
    expect(androidShell).toContain("case 'file.download'");
    expect(androidShell).toContain("case 'media.openViewer'");
    expect(androidShell).toContain('MediaViewerOverlay');
    expect(androidShell).toContain('Boolean(mediaViewerStateRef.current)');
    expect(androidShell).toContain('__cncFileUploadResult');
    expect(webPreviewShell).toContain("case 'file.pickAndUpload'");
    expect(webPreviewShell).toContain("case 'file.download'");
    expect(webPreviewShell).toContain("case 'media.openViewer'");
    expect(webPreviewShell).toContain('MediaViewerOverlay');
    expect(webPreviewShell).toContain('Boolean(mediaViewerStateRef.current)');

    // Verify zero em-dashes or en-dashes in Vietnamese locale strings and MediaViewerOverlay
    const viLocaleText = fs.readFileSync(
      path.join(PROJECT_ROOT, 'src', 'locales', 'vi.json'),
      'utf8',
    );
    const mediaOverlaySource = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell', 'src', 'media', 'MediaViewerOverlay.tsx'),
      'utf8',
    );
    expect(viLocaleText).not.toMatch(/[—–]/);
    expect(mediaOverlaySource).not.toMatch(/[—–]/);
    expect(mediaOverlaySource).toContain('<video');
    expect(mediaOverlaySource).toContain('playsInline');
    // Regression guard: cached images/videos must mark ready via complete/naturalWidth & readyState without post-commit effect clobbering
    expect(mediaOverlaySource).toContain('el.complete && el.naturalWidth > 0');
    expect(mediaOverlaySource).toContain('el.readyState >= 2');
    expect(mediaOverlaySource).toContain('useLayoutEffect');
    expect(mediaOverlaySource).not.toContain('setMediaLoaded(false)');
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

  it('ChatScreen renders clean photo & video cards opening media.openViewer, triggers file.download ONLY for non-media files, and splits Shared Photos & Videos vs Shared Files', async () => {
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
          if (name === 'file.download' || name === 'media.openViewer') {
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
        reactions: [{ emoji: '😂', count: 1, userIds: [PEER_USER_ID], reactedByMe: false }],
        createdAt: '2026-12-15T10:01:00.000Z',
      }),
      makeMessage({
        id: 'msg-vid-1',
        content: '',
        attachments: [
          {
            id: 'att-vid-1',
            fileName: 'demo-reel.mp4',
            mimeType: 'video/mp4',
            sizeBytes: 4_404_019,
            kind: 'video',
            downloadUrl: '/api/chat/attachments/att-vid-1/download',
          },
        ],
        createdAt: '2026-12-15T10:01:05.000Z',
      }),
      makeMessage({
        id: 'msg-text-2',
        content: 'Right after the media',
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

    const { container, getByText, unmount } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'chat', conversationId: CONV_ID }}>
        <SignedInChatHarness initialConversationId={CONV_ID} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(container.querySelector('.chat-attachment-image')).not.toBeNull();
      expect(container.querySelector('.chat-att-video-card')).not.toBeNull();
    });

    // Inline image uses ?inline=1&token=<jwt> and has ZERO footer caption/download strip
    const imgEl = container.querySelector('.chat-attachment-image')!;
    expect(imgEl.getAttribute('src')).toBe(
      'https://api.codeandcafe.com/api/chat/attachments/att-img-1/download?inline=1&token=jwt-s3-chat',
    );
    expect(container.querySelector('.chat-attachment-image-caption')).toBeNull();
    expect(container.querySelector('.chat-att-image-footer')).toBeNull();

    // Video card shows top-left VIDEO · size badge and centered Play orb
    expect(container.querySelector('.chat-att-video-play-orb')).not.toBeNull();
    expect(getByText('VIDEO · 4.2 MB')).toBeTruthy();

    // Burst must break between attachment messages and subsequent message from same sender within 10s
    const msgRows = container.querySelectorAll('.chat-msg-row');
    expect(msgRows).toHaveLength(3);
    expect(msgRows[2].classList.contains('chat-msg-row--group-start')).toBe(true);

    // Tapping photo card opens media.openViewer (index 0) and does NOT call file.download
    fireEvent.tap(container.querySelector('.chat-attachment-image-wrap')!);
    await waitFor(() => {
      const openCalls = bridgeCalls.filter((c) => c.name === 'media.openViewer');
      expect(openCalls).toHaveLength(1);
      expect(openCalls[0].data.initialIndex).toBe(0);
      const items = openCalls[0].data.items as Array<Record<string, unknown>>;
      expect(items).toHaveLength(2);
      expect(items[0].kind).toBe('image');
      expect(items[0].inlineUrl).toBe(
        'https://api.codeandcafe.com/api/chat/attachments/att-img-1/download?inline=1&token=jwt-s3-chat',
      );
      expect(items[0].downloadUrl).toBe(
        'https://api.codeandcafe.com/api/chat/attachments/att-img-1/download',
      );
      expect(items[1].kind).toBe('video');
    });
    expect(bridgeCalls.filter((c) => c.name === 'file.download')).toHaveLength(0);

    // Tapping video card opens media.openViewer (index 1) and does NOT call file.download
    fireEvent.tap(container.querySelector('.chat-att-video-card')!);
    await waitFor(() => {
      const openCalls = bridgeCalls.filter((c) => c.name === 'media.openViewer');
      expect(openCalls).toHaveLength(2);
      expect(openCalls[1].data.initialIndex).toBe(1);
    });
    expect(bridgeCalls.filter((c) => c.name === 'file.download')).toHaveLength(0);

    // Type caption (collapses left buttons to > arrow), tap > to re-expand without clearing caption, then tap attach button -> uploads with 50 MB cap, */* accept, extraFields.content & renders .chat-att-file-card
    const inputEl = container.querySelector('#chat-message-input')!;
    triggerLynxBindEvent(inputEl, 'input', { value: 'See attached spec' });
    expect(container.querySelector('.chat-composer-expand-btn')).not.toBeNull();
    fireEvent.tap(container.querySelector('.chat-composer-expand-btn')!);
    expect(inputEl.getAttribute('value')).toBe('See attached spec');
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
    expect(uploadCall?.data.accept).toBe('*/*');
    expect(uploadCall?.data.maxSizeBytes).toBe(52_428_800);
    expect(uploadCall?.data.extraFields).toEqual({ content: 'See attached spec' });

    // Tap non-media file card -> triggers direct file.download with Authorization token (no ?token= in URL)
    fireEvent.tap(container.querySelector('.chat-att-file-card')!);
    await waitFor(() => {
      const dlCalls = bridgeCalls.filter((c) => c.name === 'file.download');
      expect(dlCalls).toHaveLength(1);
      expect(dlCalls[0].data.url).toBe('https://api.codeandcafe.com/api/chat/attachments/att-pdf-2/download');
      expect(dlCalls[0].data.filename).toBe('architecture.pdf');
      expect(dlCalls[0].data.token).toBe('jwt-s3-chat');
    });

    // Open Chat Info Sheet via More popover -> shows Shared Photos & Videos (2) + Shared Files (1)
    fireEvent.tap(container.querySelector('.chat-thread-more-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.chat-header-more-popover')).not.toBeNull();
      expect(container.querySelector('.chat-thread-info-btn')).not.toBeNull();
    });
    fireEvent.tap(container.querySelector('.chat-thread-info-btn')!);
    await waitFor(() => {
      expect(getByText('Shared Photos & Videos (2)')).toBeTruthy();
      expect(getByText('Shared Files (1)')).toBeTruthy();
    });

    // Tapping video tile in Shared Photos & Videos opens media.openViewer (newest-first index 0 is att-vid-1)
    const videoTile = container.querySelector('.chat-shared-media-tile--video')!;
    expect(videoTile).not.toBeNull();
    fireEvent.tap(videoTile);
    await waitFor(() => {
      const openCalls = bridgeCalls.filter((c) => c.name === 'media.openViewer');
      expect(openCalls).toHaveLength(3);
      expect(openCalls[2].data.initialIndex).toBe(0);
      const items = openCalls[2].data.items as Array<Record<string, unknown>>;
      expect(items[0].id).toBe('att-vid-1');
    });

    // Tapping non-media file row in Shared Files triggers direct file.download
    const sharedFileRow = container.querySelector('.chat-shared-sheet-row')!;
    fireEvent.tap(sharedFileRow);
    await waitFor(() => {
      const dlCalls = bridgeCalls.filter((c) => c.name === 'file.download');
      expect(dlCalls).toHaveLength(2);
      expect(dlCalls[1].data.filename).toBe('architecture.pdf');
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

    const { container, getByText, unmount } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'chat', conversationId: CONV_ID }}>
        <SignedInChatHarness initialConversationId={CONV_ID} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('React to me!')).toBeTruthy();
    });

    // 1. Open Inline Emoji Tray via composer button, switch to Food category, pick ☕ -> appends to draft & stays open
    fireEvent.tap(container.querySelector('.chat-composer-emoji-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.chat-inline-tray--open')).not.toBeNull();
      expect(container.querySelector('.chat-emoji-sheet-overlay')).toBeNull();
      expect(container.querySelector('.chat-sheet-backdrop')).toBeNull();
    });

    fireEvent.tap(getByText('☕ Food'));
    fireEvent.tap(getByText('☕'));

    const inputEl = container.querySelector('#chat-message-input')!;
    expect(inputEl.getAttribute('value')).toBe('☕');
    expect(container.querySelector('.chat-inline-tray--open')).not.toBeNull();

    // Close Inline Emoji Tray via Android Back global event
    const emitter = (
      getLynxObj().getJSModule as (name: string) => {
        emit?: (evt: string, args?: unknown[]) => void;
      }
    )('GlobalEventEmitter');
    act(() => {
      emitter.emit?.('androidBack', []);
    });
    await waitFor(() => {
      expect(container.querySelector('.chat-inline-tray--open')).toBeNull();
    });

    // 2. Permanent inline trigger buttons are hidden; open quick-react bar via bindlongpress -> bar renders OUTSIDE .chat-bubble
    expect(container.querySelector('.chat-react-trigger-btn')).toBeNull();
    const bubble = container.querySelector('.chat-bubble')!;
    triggerLynxBindEvent(bubble, 'longpress');
    await waitFor(() => {
      const quickBar = container.querySelector('.chat-quick-react-bar');
      expect(quickBar).not.toBeNull();
      expect(bubble.contains(quickBar)).toBe(false);
      expect(container.querySelector('.chat-reaction-scrim')).not.toBeNull();
      expect(container.querySelector('.chat-msg-row--selected')).not.toBeNull();
    });

    // Tap 👍 -> optimistic pill appears and reconciles with server
    fireEvent.tap(container.querySelector('.chat-quick-react-btn')!);
    await waitFor(() => {
      expect(reactionRequests).toEqual([{ messageId: 'msg-react-1', emoji: '👍' }]);
      const pill = container.querySelector('.chat-reaction-pill--active');
      expect(pill).not.toBeNull();
      expect(pill?.textContent).toContain('👍');
      expect(pill?.textContent).toContain('1');
      expect(container.querySelector('.chat-quick-react-bar')).toBeNull();
    });

    // 3. Test rollback on error when adding 🔥 via long-press floating bar
    failNextReaction = true;
    triggerLynxBindEvent(container.querySelector('.chat-bubble')!, 'longpress');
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

  it('renders clean 4-piece header, overlapping reactions, Capybara Sticker tab, borderless stickers, instant auto-close + optimistic UI, 400ms cooldown, and 429 rollback handling', async () => {
    const {
      FALLBACK_CAPYBARA_PACK,
      FALLBACK_FAT_DRAGON_PACK,
      FALLBACK_FAT_TIGER_PACK,
      FALLBACK_STICKER_PACKS,
      STICKER_COOLDOWN_MS,
      localizeStickerPreview,
      resetChatStickerStateForTest,
    } = await import('../lib/chatStickers');
    resetChatStickerStateForTest();
    expect(STICKER_COOLDOWN_MS).toBe(400);

    let stickerFetchCount = 0;
    const sentStickers: Array<{ stickerPackId?: string; stickerId?: string }> = [];
    let return429Next = false;
    let deferredFirstPost: ((response: Response) => void) | null = null;

    const stickerCatalogPayload = {
      packs: [
        {
          id: 'capybara',
          name: 'Capybara Chill',
          iconUrl: 'https://s3.codeandcafe.com/cnc-blog/stickers/capybara/hi.webp',
          stickers: [
            {
              id: 'hi',
              packId: 'capybara',
              url: 'https://s3.codeandcafe.com/cnc-blog/stickers/capybara/hi.webp',
              label: { vi: 'Xin chào', en: 'Hi!', ja: 'やあ！' },
              keywords: ['hi', 'hello'],
              width: 512,
              height: 512,
            },
            {
              id: 'coffee',
              packId: 'capybara',
              url: 'https://s3.codeandcafe.com/cnc-blog/stickers/capybara/coffee.webp',
              label: { vi: 'Cà phê code', en: 'Coffee & Code', ja: 'コーヒータイム' },
              keywords: ['coffee', 'cafe', 'code', 'work', 'ca phe'],
              width: 512,
              height: 512,
            },
          ],
        },
      ],
    };

    const existingStickerMsg = makeMessage({
      id: 'msg-sticker-0',
      content: '',
      sticker: {
        packId: 'capybara',
        id: 'coffee',
        url: 'https://s3.codeandcafe.com/cnc-blog/stickers/capybara/coffee.webp',
        label: { vi: 'Cà phê code', en: 'Coffee & Code', ja: 'コーヒータイム' },
        width: 512,
        height: 512,
      },
      reactions: [{ emoji: '😂', count: 1, userIds: [PEER_USER_ID], reactedByMe: false }],
    });

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/chat/stickers')) {
        stickerFetchCount += 1;
        return Promise.resolve(new Response(JSON.stringify(stickerCatalogPayload), { status: 200 }));
      }
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              totalUnread: 0,
              conversations: [{ ...MOCK_CONV, lastMessagePreview: 'Nhãn dán: Xin chào' }],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_ID}/messages`) && init?.method === 'POST') {
        const body = JSON.parse(String(init.body ?? '{}')) as {
          stickerPackId?: string;
          stickerId?: string;
        };
        sentStickers.push(body);
        if (return429Next) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                error: 'STICKER_RATE_LIMITED',
                message: 'Bạn gửi sticker hơi nhanh, chờ một chút nhé',
                retryAfterMs: 1200,
              }),
              { status: 429 },
            ),
          );
        }
        const okResponse = new Response(
          JSON.stringify({
            message: makeMessage({
              id: `msg-stk-${sentStickers.length}`,
              sender: {
                id: SELF_USER_ID,
                username: 'hieulm',
                fullName: 'Hiếu Lương Minh',
                avatarUrl: '',
              },
              content: '',
              sticker: {
                packId: body.stickerPackId || 'capybara',
                id: body.stickerId || 'hi',
                url: `https://s3.codeandcafe.com/cnc-blog/stickers/capybara/${body.stickerId || 'hi'}.webp`,
                label: { vi: 'Xin chào', en: 'Hi!', ja: 'やあ！' },
                width: 512,
                height: 512,
              },
            }),
            conversation: { ...MOCK_CONV, lastMessagePreview: 'Nhãn dán: Xin chào' },
          }),
          { status: 201 },
        );
        if (sentStickers.length === 1) {
          return new Promise<Response>((resolve) => {
            deferredFirstPost = () => resolve(okResponse);
          });
        }
        return Promise.resolve(okResponse);
      }
      if (url.includes(`/api/chat/conversations/${CONV_ID}/messages`)) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ conversation: MOCK_CONV, messages: [existingStickerMsg] }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ unreadCount: 0, notifications: [] }), { status: 200 }),
      );
    }) as unknown as typeof fetch;

    const { container, getByText, unmount } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'chat', conversationId: CONV_ID }}>
        <SignedInChatHarness initialConversationId={CONV_ID} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(container.querySelector('.chat-sticker-wrap')).not.toBeNull();
    });

    // 1. Clean 4-piece header: Back orb + expanded identity pill + unified call capsule + More orb
    const headerRow = container.querySelector('.chat-thread-header-row')!;
    expect(headerRow.querySelector('.chat-thread-back')).not.toBeNull();
    expect(headerRow.querySelector('.chat-thread-identity')).not.toBeNull();
    expect(headerRow.querySelector('.chat-header-call-capsule')).not.toBeNull();
    expect(headerRow.querySelector('.chat-header-call-divider')).not.toBeNull();
    expect(headerRow.querySelector('.chat-thread-more-btn')).not.toBeNull();

    // 2. Borderless sticker rendered directly with overlapping reaction tucked inside .chat-msg-body-wrap
    const stickerImg = container.querySelector('.chat-sticker-image');
    expect(stickerImg?.getAttribute('src')).toBe(
      'https://s3.codeandcafe.com/cnc-blog/stickers/capybara/coffee.webp',
    );
    const bodyWrap = container.querySelector('.chat-msg-body-wrap');
    expect(bodyWrap?.querySelector('.chat-reactions-row')).not.toBeNull();
    expect(container.querySelector('.chat-msg-row--has-reactions')).not.toBeNull();

    // Verify overlapping reaction CSS & subtle trigger CSS invariants in ChatScreen.scss
    const chatScss = fs.readFileSync(
      path.join(PROJECT_ROOT, 'src', 'screens', 'ChatScreen.scss'),
      'utf8',
    );
    expect(chatScss).toContain('margin-top: -11px;');
    expect(chatScss).toContain('border: 2px solid var(--canvas-bg);');
    expect(chatScss).toContain('.theme-dark .chat-reaction-pill--active');
    expect(chatScss).toContain('.chat-sticker-wrap--sending');

    // Verify fallback packs align 1:1 with backend catalog before /api/chat/stickers loads
    expect(FALLBACK_STICKER_PACKS.map((p) => p.id)).toEqual([
      'capybara',
      'cat_meme',
      'husky',
      'fat_tiger',
      'fat_dragon',
    ]);
    expect(
      FALLBACK_STICKER_PACKS.reduce((sum, pack) => sum + pack.stickers.length, 0),
    ).toBe(92);
    expect(FALLBACK_FAT_TIGER_PACK.name).toBe('Hổ Béo Meme');
    expect(FALLBACK_FAT_TIGER_PACK.iconUrl).toBe(
      'https://s3.codeandcafe.com/cnc-blog/stickers/fat_tiger/smug.webp',
    );
    expect(FALLBACK_FAT_TIGER_PACK.stickers).toHaveLength(24);
    expect(FALLBACK_FAT_DRAGON_PACK.name).toBe('Rồng Béo Meme');
    expect(FALLBACK_FAT_DRAGON_PACK.iconUrl).toBe(
      'https://s3.codeandcafe.com/cnc-blog/stickers/fat_dragon/fire.webp',
    );
    expect(FALLBACK_FAT_DRAGON_PACK.stickers).toHaveLength(24);
    expect(
      localizeStickerPreview('Nhãn dán: Cà phê code', 'en', [FALLBACK_CAPYBARA_PACK], (l) => `Sticker: ${l}`),
    ).toBe('Sticker: Coffee & Code');
    expect(
      localizeStickerPreview('Nhãn dán: Quẩy lên', 'ja', [FALLBACK_CAPYBARA_PACK], (l) => `スタンプ: ${l}`),
    ).toBe('スタンプ: やったー！');
    expect(
      localizeStickerPreview('Nhãn dán: Hết nước chấm', 'en', FALLBACK_STICKER_PACKS, (l) => `Sticker: ${l}`),
    ).toBe("Sticker: Chef's Kiss");
    expect(
      localizeStickerPreview('Nhãn dán: Hết nước chấm', 'ja', FALLBACK_STICKER_PACKS, (l) => `スタンプ: ${l}`),
    ).toBe('スタンプ: 最高！');
    expect(
      localizeStickerPreview('Nhãn dán: Khè lửa', 'en', FALLBACK_STICKER_PACKS, (l) => `Sticker: ${l}`),
    ).toBe('Sticker: Fire Breath');
    expect(
      localizeStickerPreview('Nhãn dán: Khè lửa', 'ja', FALLBACK_STICKER_PACKS, (l) => `スタンプ: ${l}`),
    ).toBe('スタンプ: ファイア！');
    expect(
      localizeStickerPreview('Nhãn dán: Mê chữ ê', 'en', FALLBACK_STICKER_PACKS, (l) => `Sticker: ${l}`),
    ).toBe('Sticker: Obsessed');
    expect(
      localizeStickerPreview('Nhãn dán: Mê chữ ê', 'ja', FALLBACK_STICKER_PACKS, (l) => `スタンプ: ${l}`),
    ).toBe('スタンプ: メロメロ');

    // 3. Open Emoji/Sticker sheet -> switch to Sticker tab -> fetches /api/chat/stickers once
    fireEvent.tap(container.querySelector('.chat-composer-emoji-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.chat-sticker-tab-btn')).not.toBeNull();
    });
    fireEvent.tap(container.querySelector('.chat-sticker-tab-btn')!);

    await waitFor(() => {
      expect(stickerFetchCount).toBe(1);
      expect(getByText('Capybara Chill')).toBeTruthy();
      expect(getByText('Hi!')).toBeTruthy();
    });

    // Tap first sticker -> inline tray closes IMMEDIATELY and optimistic sticker appears BEFORE HTTP resolves
    fireEvent.tap(getByText('Hi!'));
    await waitFor(() => {
      expect(container.querySelector('.chat-inline-tray--open')).toBeNull();
      expect(sentStickers).toEqual([{ stickerPackId: 'capybara', stickerId: 'hi' }]);
      expect(container.querySelectorAll('.chat-sticker-wrap')).toHaveLength(2);
      expect(container.querySelectorAll('.chat-sticker-wrap--sending')).toHaveLength(1);
    });

    // Re-opening inline tray immediately during 400ms cooldown blocks double-tap client-side (zero duplicate POST)
    fireEvent.tap(container.querySelector('.chat-composer-emoji-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.chat-sticker-grid--cooldown')).not.toBeNull();
    });
    fireEvent.tap(getByText('Coffee & Code'));
    expect(sentStickers).toHaveLength(1);
    expect(container.querySelector('.chat-inline-tray--open')).not.toBeNull();

    // Resolve first HTTP POST -> optimistic sticker reconciles cleanly in-place (0 sending, 2 total)
    act(() => {
      deferredFirstPost?.(new Response());
    });
    await waitFor(() => {
      expect(container.querySelectorAll('.chat-sticker-wrap')).toHaveLength(2);
      expect(container.querySelectorAll('.chat-sticker-wrap--sending')).toHaveLength(0);
    });

    // After 400ms cooldown expires, a server 429 rolls back the optimistic sticker, shows error in chat thread, and starts retry cooldown
    return429Next = true;
    await new Promise((resolve) => setTimeout(resolve, 460));
    fireEvent.tap(getByText('Coffee & Code'));
    await waitFor(() => {
      expect(container.querySelector('.chat-inline-tray--open')).toBeNull();
      expect(sentStickers).toHaveLength(2);
      expect(getByText('You are sending stickers too fast. Please wait a moment.')).toBeTruthy();
      expect(container.querySelectorAll('.chat-sticker-wrap')).toHaveLength(2);
      expect(container.querySelectorAll('.chat-sticker-wrap--sending')).toHaveLength(0);
    });

    // Re-opening sheet shows server-driven 429 cooldown state
    fireEvent.tap(container.querySelector('.chat-composer-emoji-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.chat-sticker-grid--cooldown')).not.toBeNull();
    });

    // Return to conversation list -> localized sticker preview renders in English ("Sticker: Hi!")
    fireEvent.tap(container.querySelector('.chat-sheet-close-btn')!);
    fireEvent.tap(container.querySelector('.chat-thread-back')!);
    await waitFor(() => {
      expect(getByText('Sticker: Hi!')).toBeTruthy();
    });

    unmount();

    // Verify NavIcon renders more-horizontal & sticker icons with resolved hex color
    for (const iconName of ['more-horizontal', 'sticker'] as const) {
      const iconView = render(
        <AppProvider initialTheme="dark" initialLocale="vi">
          <NavIcon name={iconName} size={18} color="var(--color-01)" />
        </AppProvider>,
      );
      const src = iconView.container.querySelector('image')?.getAttribute('src') ?? '';
      const svg = decodeURIComponent(src.slice('data:image/svg+xml,'.length));
      expect(svg).toContain('#f5f5f7');
      expect(svg).not.toContain('currentColor');
      iconView.unmount();
    }

    resetChatStickerStateForTest();
  });

  it('reconciles SSE message_created arriving before HTTP POST, allows concurrent sticker sends after 400ms, dedupes identical stickers, and rolls back on network failure', async () => {
    const { resetChatStickerStateForTest } = await import('../lib/chatStickers');
    resetChatStickerStateForTest();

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

    const emitChatSse = (payload: Record<string, unknown>) => {
      const serialized = JSON.stringify(payload);
      act(() => {
        for (const fn of listenersByType.chat ?? []) {
          fn({ data: serialized } as unknown as Event);
        }
      });
    };

    const stickerCatalogPayload = {
      packs: [
        {
          id: 'capybara',
          name: 'Capybara Chill',
          iconUrl: 'https://s3.codeandcafe.com/cnc-blog/stickers/capybara/hi.webp',
          stickers: [
            {
              id: 'hi',
              packId: 'capybara',
              url: 'https://s3.codeandcafe.com/cnc-blog/stickers/capybara/hi.webp',
              label: { vi: 'Xin chào', en: 'Hi!', ja: 'やあ！' },
              keywords: ['hi'],
              width: 512,
              height: 512,
            },
            {
              id: 'coffee',
              packId: 'capybara',
              url: 'https://s3.codeandcafe.com/cnc-blog/stickers/capybara/coffee.webp',
              label: { vi: 'Cà phê code', en: 'Coffee & Code', ja: 'コーヒータイム' },
              keywords: ['coffee'],
              width: 512,
              height: 512,
            },
          ],
        },
      ],
    };

    const pendingPosts: Array<{
      body: { stickerPackId?: string; stickerId?: string };
      resolve: (res: Response) => void;
    }> = [];

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/chat/stickers')) {
        return Promise.resolve(new Response(JSON.stringify(stickerCatalogPayload), { status: 200 }));
      }
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(JSON.stringify({ totalUnread: 0, conversations: [MOCK_CONV] }), {
            status: 200,
          }),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_ID}/messages`) && init?.method === 'POST') {
        const body = JSON.parse(String(init.body ?? '{}')) as {
          stickerPackId?: string;
          stickerId?: string;
        };
        return new Promise<Response>((resolve) => {
          pendingPosts.push({ body, resolve });
        });
      }
      if (url.includes(`/api/chat/conversations/${CONV_ID}/messages`)) {
        return Promise.resolve(
          new Response(JSON.stringify({ conversation: MOCK_CONV, messages: [] }), { status: 200 }),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ unreadCount: 0, notifications: [] }), { status: 200 }),
      );
    }) as unknown as typeof fetch;

    const { container, getByText, unmount } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'chat', conversationId: CONV_ID }}>
        <SignedInChatHarness initialConversationId={CONV_ID} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(container.querySelector('.chat-composer-emoji-btn')).not.toBeNull();
    });

    // Open sticker tab and send Sticker #1 ("Hi!")
    fireEvent.tap(container.querySelector('.chat-composer-emoji-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.chat-sticker-tab-btn')).not.toBeNull();
    });
    fireEvent.tap(container.querySelector('.chat-sticker-tab-btn')!);
    await waitFor(() => {
      expect(getByText('Hi!')).toBeTruthy();
    });

    fireEvent.tap(getByText('Hi!'));
    await waitFor(() => {
      expect(container.querySelector('.chat-inline-tray--open')).toBeNull();
      expect(pendingPosts).toHaveLength(1);
      expect(container.querySelectorAll('.chat-sticker-wrap')).toHaveLength(1);
      expect(container.querySelectorAll('.chat-sticker-wrap--sending')).toHaveLength(1);
    });

    // Wait 450ms (past 400ms cooldown) while HTTP #1 is STILL unresolved -> send Sticker #2 ("Coffee & Code")
    await new Promise((resolve) => setTimeout(resolve, 450));
    fireEvent.tap(container.querySelector('.chat-composer-emoji-btn')!);
    await waitFor(() => {
      expect(getByText('Coffee & Code')).toBeTruthy();
    });
    fireEvent.tap(getByText('Coffee & Code'));
    await waitFor(() => {
      expect(container.querySelector('.chat-inline-tray--open')).toBeNull();
      expect(pendingPosts).toHaveLength(2);
      expect(container.querySelectorAll('.chat-sticker-wrap')).toHaveLength(2);
      expect(container.querySelectorAll('.chat-sticker-wrap--sending')).toHaveLength(2);
    });

    // SSE message_created for Sticker #1 arrives BEFORE HTTP #1 resolves -> replaces opt-sticker #1 in place
    const realSticker1 = makeMessage({
      id: 'msg-real-hi-1',
      sender: {
        id: SELF_USER_ID,
        username: 'hieulm',
        fullName: 'Hiếu Lương Minh',
        avatarUrl: '',
      },
      content: '',
      sticker: {
        packId: 'capybara',
        id: 'hi',
        url: 'https://s3.codeandcafe.com/cnc-blog/stickers/capybara/hi.webp',
        label: { vi: 'Xin chào', en: 'Hi!', ja: 'やあ！' },
        width: 512,
        height: 512,
      },
      createdAt: '2026-12-16T04:10:00.000Z',
    });

    emitChatSse({
      kind: 'message_created',
      totalUnread: 0,
      conversation: { ...MOCK_CONV, lastMessagePreview: 'Nhãn dán: Xin chào' },
      message: realSticker1,
    });

    await waitFor(() => {
      expect(container.querySelectorAll('.chat-sticker-wrap')).toHaveLength(2);
      expect(container.querySelectorAll('.chat-sticker-wrap--sending')).toHaveLength(1);
    });

    // HTTP #1 now resolves with the same realSticker1 -> ZERO duplicates!
    act(() => {
      pendingPosts[0]!.resolve(
        new Response(
          JSON.stringify({
            message: realSticker1,
            conversation: { ...MOCK_CONV, lastMessagePreview: 'Nhãn dán: Xin chào' },
          }),
          { status: 201 },
        ),
      );
    });
    await waitFor(() => {
      expect(container.querySelectorAll('.chat-sticker-wrap')).toHaveLength(2);
      expect(container.querySelectorAll('.chat-sticker-wrap--sending')).toHaveLength(1);
    });

    // HTTP #2 fails with 500 -> Coffee & Code optimistic sticker rolls back cleanly & shows chat thread error
    act(() => {
      pendingPosts[1]!.resolve(
        new Response(JSON.stringify({ message: 'Sticker upload failed' }), { status: 500 }),
      );
    });
    await waitFor(() => {
      expect(container.querySelectorAll('.chat-sticker-wrap')).toHaveLength(1);
      expect(container.querySelectorAll('.chat-sticker-wrap--sending')).toHaveLength(0);
      expect(getByText('Sticker upload failed')).toBeTruthy();
    });

    // Edge case: send a second identical "Hi!" while a delayed duplicate SSE for msg-real-hi-1 arrives
    await new Promise((resolve) => setTimeout(resolve, 450));
    fireEvent.tap(container.querySelector('.chat-composer-emoji-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.chat-sticker-cell[accessibility-label="Hi!"]')).not.toBeNull();
    });
    fireEvent.tap(container.querySelector('.chat-sticker-cell[accessibility-label="Hi!"]')!);
    await waitFor(() => {
      expect(pendingPosts).toHaveLength(3);
      expect(pendingPosts[2]!.body).toEqual({ stickerPackId: 'capybara', stickerId: 'hi' });
      expect(container.querySelectorAll('.chat-sticker-wrap')).toHaveLength(2);
      expect(container.querySelectorAll('.chat-sticker-wrap--sending')).toHaveLength(1);
    });

    // Re-emitting SSE for already-present msg-real-hi-1 must NOT consume the new optimistic placeholder!
    emitChatSse({
      kind: 'message_created',
      totalUnread: 0,
      conversation: { ...MOCK_CONV, lastMessagePreview: 'Nhãn dán: Xin chào' },
      message: realSticker1,
    });
    expect(container.querySelectorAll('.chat-sticker-wrap')).toHaveLength(2);
    expect(container.querySelectorAll('.chat-sticker-wrap--sending')).toHaveLength(1);

    // Resolving HTTP #3 with msg-real-hi-2 reconciles cleanly to 2 confirmed stickers
    act(() => {
      pendingPosts[2]!.resolve(
        new Response(
          JSON.stringify({
            message: { ...realSticker1, id: 'msg-real-hi-2', createdAt: '2026-12-16T04:10:02.000Z' },
            conversation: { ...MOCK_CONV, lastMessagePreview: 'Nhãn dán: Xin chào' },
          }),
          { status: 201 },
        ),
      );
    });
    await waitFor(() => {
      expect(container.querySelectorAll('.chat-sticker-wrap')).toHaveLength(2);
      expect(container.querySelectorAll('.chat-sticker-wrap--sending')).toHaveLength(0);
    });

    resetChatStickerStateForTest();
  });
});
