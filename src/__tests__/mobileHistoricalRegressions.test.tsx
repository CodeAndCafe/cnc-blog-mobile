import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '@testing-library/jest-dom/vitest';
import { useEffect } from '@lynx-js/react';
import { act, createEvent, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setApiBaseUrl, setAuthToken } from '../api/client';
import {
  CHAT_DRAFTS_STORAGE_KEY,
  clearConversationDraft,
  getConversationDraft,
  getPersistedPickerState,
  hydrateChatDraftStore,
  resetChatDraftStoreForTest,
  savePersistedPickerState,
  setConversationDraftQuote,
  setConversationDraftText,
} from '../lib/chatDraftStore';
import {
  FALLBACK_STICKER_PACKS,
  hydrateRecentStickers,
  resetChatStickerStateForTest,
  searchStickers,
} from '../lib/chatStickers';
import {
  EMOJI_CATEGORIES,
  hydrateRecentEmojis,
  resetRecentEmojisForTest,
  searchEmojis,
} from '../lib/emojiCatalog';
import {
  readHomeFeedState,
  resetHomeFeedStateForTest,
  saveHomeFeedState,
} from '../lib/homeFeedState';
import {
  KEYBOARD_HEIGHT_STORAGE_KEY,
  hydratePersistedKeyboardHeight,
} from '../lib/keyboardMetrics';
import { resetNativeStorageForTest } from '../lib/nativeStorage';
import { normalizeSearchText } from '../lib/searchNormalize';
import { ChatScreen } from '../screens/ChatScreen';
import { HomeScreen } from '../screens/HomeScreen';
import { AppProvider, useApp } from '../store/AppContext';
import type { IChatConversation, IChatMessage, IUserProfile } from '../types/models';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

const SELF_ID = '550e8400-e29b-41d4-a716-446655440001';
const PEER_A_ID = '550e8400-e29b-41d4-a716-446655440002';
const PEER_B_ID = '550e8400-e29b-41d4-a716-446655440003';
const CONV_A_ID = 'c0a00001-0001-4000-8000-000000000001';
const CONV_B_ID = 'c0a00002-0002-4000-8000-000000000002';

const SELF_PROFILE: IUserProfile = {
  id: SELF_ID,
  username: 'hieulm',
  fullName: 'Hieu Luong Minh',
  email: 'hieulm@codeandcafe.com',
};

const CONV_A: IChatConversation = {
  id: CONV_A_ID,
  kind: 'direct',
  title: 'Minh Nguyen',
  peerUser: {
    id: PEER_A_ID,
    username: 'minhnguyen',
    fullName: 'Minh Nguyen',
    avatarUrl: '',
  },
  members: [
    { id: SELF_ID, username: 'hieulm', fullName: 'Hieu Luong Minh', avatarUrl: '', role: 'member' },
    { id: PEER_A_ID, username: 'minhnguyen', fullName: 'Minh Nguyen', avatarUrl: '', role: 'member' },
  ],
  memberCount: 2,
  unreadCount: 0,
  lastMessagePreview: 'Latest in A',
  lastMessageAt: '2026-12-29T10:00:00.000Z',
  createdAt: '2026-12-29T09:00:00.000Z',
  updatedAt: '2026-12-29T10:00:00.000Z',
};

const CONV_B: IChatConversation = {
  id: CONV_B_ID,
  kind: 'direct',
  title: 'Linh Tran',
  peerUser: {
    id: PEER_B_ID,
    username: 'linhtran',
    fullName: 'Linh Tran',
    avatarUrl: '',
  },
  members: [
    { id: SELF_ID, username: 'hieulm', fullName: 'Hieu Luong Minh', avatarUrl: '', role: 'member' },
    { id: PEER_B_ID, username: 'linhtran', fullName: 'Linh Tran', avatarUrl: '', role: 'member' },
  ],
  memberCount: 2,
  unreadCount: 0,
  lastMessagePreview: 'Hello B',
  lastMessageAt: '2026-12-29T09:30:00.000Z',
  createdAt: '2026-12-29T09:00:00.000Z',
  updatedAt: '2026-12-29T09:30:00.000Z',
};

function SignedInChatHarness({ initialConversationId }: { initialConversationId?: string }) {
  const { auth } = useApp();
  useEffect(() => {
    if (!auth.isLoggedIn) {
      auth.setSession('jwt-regression', SELF_ID, SELF_PROFILE);
    }
  }, [auth]);
  return <ChatScreen initialConversationId={initialConversationId} />;
}

function getLynxObj(): Record<string, unknown> {
  const g = globalThis as unknown as { lynx?: Record<string, unknown> };
  if (!g.lynx) {
    g.lynx = {};
  }
  return g.lynx;
}

function getNativeModulesHolder() {
  return globalThis as unknown as {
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
}

function listAllSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') {
        continue;
      }
      out.push(...listAllSourceFiles(full));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

describe('Mobile Historical Git Bug Class Regressions (All 14 Classes + 10x Mobile UX Upgrades)', () => {
  const originalFetch = globalThis.fetch;
  let prevNativeModules: unknown;
  let prevGlobalProps: unknown;

  beforeEach(() => {
    prevNativeModules = getNativeModulesHolder().NativeModules;
    prevGlobalProps = getLynxObj().__globalProps;
    getLynxObj().__globalProps = {};
    window.localStorage.clear();
    resetNativeStorageForTest();
    resetChatDraftStoreForTest();
    resetRecentEmojisForTest();
    resetChatStickerStateForTest();
    resetHomeFeedStateForTest();
    setApiBaseUrl('https://api.codeandcafe.com');
    setAuthToken('jwt-regression');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    getNativeModulesHolder().NativeModules = prevNativeModules as typeof getNativeModulesHolder extends () => {
      NativeModules?: infer T;
    }
      ? T
      : never;
    getLynxObj().__globalProps = prevGlobalProps;
    resetNativeStorageForTest();
    resetChatDraftStoreForTest();
    resetRecentEmojisForTest();
    resetChatStickerStateForTest();
    resetHomeFeedStateForTest();
    vi.restoreAllMocks();
  });

  // Classes #1 (41699be), #6 (7cd026c/c06e616/2ec22fd), #10 (bda4e6b), #14 (80d2daf)
  it('enforces <= 1,000-line ceiling on all non-test src/ files, 0 ad-hoc focus/repin setTimeouts, >= 44px touch targets, snowfall behind chat, 0 em/en-dashes, and 3-locale key parity', () => {
    // 1. Every non-test file in src/ must be <= 1,000 lines (bug class 41699be)
    const srcFiles = listAllSourceFiles(path.join(PROJECT_ROOT, 'src'));
    for (const filePath of srcFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      const lineCount = content.split(/\r?\n/).length;
      expect(lineCount, `${path.relative(PROJECT_ROOT, filePath)} exceeded 1000 lines`).toBeLessThanOrEqual(
        1000,
      );
    }

    // 2. Zero ad-hoc setTimeout repin loops in useChatScrollAndKeyboard.ts (bug class 80d2daf)
    const scrollHookSrc = fs.readFileSync(
      path.join(PROJECT_ROOT, 'src/screens/chat/useChatScrollAndKeyboard.ts'),
      'utf8',
    );
    expect(scrollHookSrc).not.toMatch(/\bsetTimeout\s*\(/);
    const composerHookSrc = fs.readFileSync(
      path.join(PROJECT_ROOT, 'src/screens/chat/useChatComposerAndPicker.ts'),
      'utf8',
    );
    expect(composerHookSrc).not.toMatch(/\bsetInterval\s*\(/);

    // 3. Winter snowfall sits behind chat chrome (bug class 7cd026c / c06e616 / 2ec22fd)
    const snowfallCss = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell/src/winter/WinterSnowfallOverlay.css'),
      'utf8',
    );
    expect(snowfallCss).toContain('.winter-snowfall-canvas--behind');
    expect(snowfallCss).not.toContain('z-index: 12;');

    // 4. Touch targets >= 44px in chat composer, inline tray, header, reactions, and chrome (bug class bda4e6b)
    const composerScss = fs.readFileSync(
      path.join(PROJECT_ROOT, 'src/screens/chat/_composer-and-picker.scss'),
      'utf8',
    );
    const chatScss = fs.readFileSync(path.join(PROJECT_ROOT, 'src/screens/ChatScreen.scss'), 'utf8');
    const threadHeaderScss = fs.readFileSync(
      path.join(PROJECT_ROOT, 'src/screens/chat/_thread-header.scss'),
      'utf8',
    );
    const reactScss = fs.readFileSync(
      path.join(PROJECT_ROOT, 'src/screens/chat/_attachments-and-reactions.scss'),
      'utf8',
    );
    expect(composerScss).toMatch(/\.chat-composer-quote-close\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;/s);
    expect(composerScss).toMatch(
      /\.chat-tray-backspace-btn,\s*\.chat-inline-tray-close-btn\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;/s,
    );
    expect(composerScss).toMatch(/\.chat-picker-tab\s*\{[^}]*min-height:\s*44px;/s);
    expect(composerScss).toMatch(/\.chat-sticker-pack-pill\s*\{[^}]*min-height:\s*44px;[^}]*min-width:\s*44px;/s);
    expect(composerScss).toMatch(/\.chat-sticker-cell\s*\{[^}]*width:\s*calc\(25%\s*-\s*6px\);/s);
    expect(chatScss).toMatch(/\.chat-send-btn,\s*\.chat-composer-send\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;/s);
    expect(chatScss).toMatch(/\.chat-composer-icon-btn\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;/s);
    expect(chatScss).toMatch(/\.chat-composer-expand-btn\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;/s);
    expect(chatScss).toMatch(/\.chat-header-orb\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;/s);
    expect(threadHeaderScss).toMatch(/\.chat-header-call-btn\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;/s);
    expect(reactScss).toMatch(/\.chat-quick-react-btn\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;/s);

    // 5. Zero em-dash (U+2014) or en-dash (U+2013) in all new/upgraded chat & UX modules and locales
    const ownedPaths = [
      'src/lib/composerFsm.ts',
      'src/lib/nativeStorage.ts',
      'src/lib/searchNormalize.ts',
      'src/lib/chatDraftStore.ts',
      'src/lib/homeFeedState.ts',
      'src/lib/usePullToRefresh.ts',
      'src/lib/inputCaret.ts',
      'src/lib/keyboardMetrics.ts',
      'src/lib/emojiCatalog.ts',
      'src/lib/chatStickers.ts',
      'src/api/chatMediaBridge.ts',
      'src/components/LynxInput.tsx',
      'src/screens/chat/ChatComposer.tsx',
      'src/screens/chat/ChatInlineEmojiTray.tsx',
      'src/screens/chat/ChatThreadView.tsx',
      'src/screens/chat/ChatMessageItem.tsx',
      'src/screens/chat/useChatComposerAndPicker.ts',
      'src/screens/chat/useChatMediaUploadActions.ts',
      'src/screens/chat/useChatMessagingActions.ts',
      'src/screens/chat/useChatScrollAndKeyboard.ts',
      'src/screens/chat/useChatThreadLifecycle.ts',
      'src/locales/vi.json',
      'src/locales/en.json',
      'src/locales/ja.json',
    ];
    for (const rel of ownedPaths) {
      const content = fs.readFileSync(path.join(PROJECT_ROOT, rel), 'utf8');
      expect(content.includes('\u2014'), `em-dash found in ${rel}`).toBe(false);
      expect(content.includes('\u2013'), `en-dash found in ${rel}`).toBe(false);
    }

    // 6. 100% 3-locale key parity across vi.json, en.json, ja.json (and slug keys preserved)
    const vi = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'src/locales/vi.json'), 'utf8')) as Record<string, Record<string, string>>;
    const en = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'src/locales/en.json'), 'utf8')) as Record<string, Record<string, string>>;
    const ja = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'src/locales/ja.json'), 'utf8')) as Record<string, Record<string, string>>;
    for (const section of Object.keys(en)) {
      expect(Object.keys(vi[section] ?? {}).sort()).toEqual(Object.keys(en[section] ?? {}).sort());
      expect(Object.keys(ja[section] ?? {}).sort()).toEqual(Object.keys(en[section] ?? {}).sort());
    }
    expect(en.chat.jumpToLatest).toBeTruthy();
    expect(en.chat.sendFailedShort).toBeTruthy();
    expect(en.chat.pickerUnifiedSearchPlaceholder).toBeTruthy();
    expect(en.common.pullToRefresh).toBeTruthy();
  });

  // Classes #11 (c4349ae) & #4/#5: 8 emoji categories + 5 packs / 92 stickers + unified VI/EN/JA diacritic-insensitive search
  it('provides 8 emoji categories + 5 sticker packs (92 stickers) and unified VI/EN/JA diacritic-insensitive search', () => {
    expect(EMOJI_CATEGORIES.length).toBeGreaterThanOrEqual(8);
    const totalEmojis = EMOJI_CATEGORIES.reduce((sum, c) => sum + c.emojis.length, 0);
    expect(totalEmojis).toBeGreaterThanOrEqual(180);

    expect(FALLBACK_STICKER_PACKS).toHaveLength(5);
    const totalStickers = FALLBACK_STICKER_PACKS.reduce((sum, p) => sum + p.stickers.length, 0);
    expect(totalStickers).toBe(92);

    // Diacritic folding: Vietnamese NFD + đ -> d + Japanese katakana -> hiragana
    expect(normalizeSearchText('Cà Phê Đá')).toBe('ca phe da');
    expect(normalizeSearchText('Đói bụng quá')).toBe('doi bung qua');
    expect(normalizeSearchText('カフェ')).toBe('かふぇ');

    // Unified emoji search (VI without diacritics, VI with diacritics, EN, JA)
    expect(searchEmojis('ca phe').map((item) => item.emoji)).toContain('☕');
    expect(searchEmojis('cà phê').map((item) => item.emoji)).toContain('☕');
    expect(searchEmojis('coffee').map((item) => item.emoji)).toContain('☕');
    expect(searchEmojis('笑顔').length).toBeGreaterThan(0);

    // Unified sticker search across all 5 packs (Capybara, Hổ béo, Rồng nhỏ, etc.)
    expect(searchStickers(FALLBACK_STICKER_PACKS, 'ca phe').length).toBeGreaterThan(0);
    expect(searchStickers(FALLBACK_STICKER_PACKS, 'doi').length).toBeGreaterThan(0);
    expect(searchStickers(FALLBACK_STICKER_PACKS, 'đói').length).toBeGreaterThan(0);
    expect(searchStickers(FALLBACK_STICKER_PACKS, 'rong').length).toBeGreaterThan(0);
    expect(searchStickers(FALLBACK_STICKER_PACKS, 'rồng').length).toBeGreaterThan(0);
    expect(searchStickers(FALLBACK_STICKER_PACKS, 'ho beo').length).toBeGreaterThan(0);
  });

  // Classes #3/#7/#9 (8bc5fd4): BTS persistence via NativeModules.bridge (storage.get/set) when window.localStorage is absent/cleared
  it('persists recents, keyboard height, picker tab/scroll, and per-conversation drafts/quotes through NativeModules.bridge storage', async () => {
    const hostKv = new Map<string, string>();
    getNativeModulesHolder().NativeModules = {
      bridge: {
        call: vi.fn((name: string, data: Record<string, unknown>, cb?: (res: unknown) => void) => {
          if (name === 'storage.set' && typeof data.key === 'string') {
            hostKv.set(data.key, String(data.value ?? ''));
            cb?.({ ok: true });
            return;
          }
          if (name === 'storage.get' && typeof data.key === 'string') {
            const val = hostKv.get(data.key) ?? null;
            cb?.({ ok: true, value: val });
            return;
          }
          if (name === 'storage.remove' && typeof data.key === 'string') {
            hostKv.delete(data.key);
            cb?.({ ok: true });
            return;
          }
          cb?.({ ok: true });
        }),
      },
    };

    setConversationDraftText(CONV_A_ID, 'Draft for Minh');
    setConversationDraftQuote(CONV_A_ID, {
      id: 'msg-q-1',
      sender: { id: PEER_A_ID, username: 'minhnguyen', fullName: 'Minh Nguyen', avatarUrl: '' },
      content: 'Quoted message',
      createdAt: '2026-12-29T10:00:00.000Z',
    });
    savePersistedPickerState({
      tab: 'sticker',
      emojiCategory: 'food',
      stickerPackId: 'dragon',
      emojiScrollTop: 140,
      stickerScrollTop: 220,
    });
    hostKv.set(KEYBOARD_HEIGHT_STORAGE_KEY, '336');

    expect(hostKv.has(CHAT_DRAFTS_STORAGE_KEY)).toBe(true);

    // Simulate cold BTS restart (clear in-memory cache + localStorage, keep only NativeModules hostKv)
    window.localStorage.clear();
    resetNativeStorageForTest();
    resetChatDraftStoreForTest();

    const [hydratedKb, hydratedStore] = await Promise.all([
      hydratePersistedKeyboardHeight(),
      hydrateChatDraftStore(),
      hydrateRecentEmojis(),
      hydrateRecentStickers(),
    ]);

    expect(hydratedKb).toBe(336);
    expect(hydratedStore.drafts[CONV_A_ID]?.text).toBe('Draft for Minh');
    expect(hydratedStore.drafts[CONV_A_ID]?.replyingTo?.id).toBe('msg-q-1');
    expect(hydratedStore.pickerState.tab).toBe('sticker');
    expect(hydratedStore.pickerState.stickerPackId).toBe('dragon');
    expect(hydratedStore.pickerState.stickerScrollTop).toBe(220);

    // Verify per-conversation draft isolation & clear
    expect(getConversationDraft(CONV_B_ID).text).toBe('');
    clearConversationDraft(CONV_A_ID);
    expect(getConversationDraft(CONV_A_ID).text).toBe('');
    expect(getPersistedPickerState().emojiScrollTop).toBe(140);
  });

  // Classes #13 (fc4e493), #3 (038de8d), #8 (4e286ae), #9 (8bc5fd4), #11 (c4349ae), #12 (cabb4a7), #14 (80d2daf)
  it('supports FIFO burst-send with failed/retry, grapheme backspace button in tray, sticker pack thumbnails + long-press preview + binderror, staged media preview + progress + cancel, cursor pagination (?before/?around), Jump-to-latest pill, and Android Back priority including quote & staged media', async () => {
    const fetchUrls: string[] = [];
    const sentTexts: string[] = [];
    let failSecondSendOnce = true;

    const olderMsg: IChatMessage = {
      id: 'msg-old-1',
      conversationId: CONV_A_ID,
      sender: { id: PEER_A_ID, username: 'minhnguyen', fullName: 'Minh Nguyen', avatarUrl: '' },
      content: 'Very old archived message',
      sharedPost: null,
      createdAt: '2026-12-28T08:00:00.000Z',
    };
    const initialMsg: IChatMessage = {
      id: 'msg-cur-1',
      conversationId: CONV_A_ID,
      sender: { id: PEER_A_ID, username: 'minhnguyen', fullName: 'Minh Nguyen', avatarUrl: '' },
      content: 'Latest in A',
      sharedPost: null,
      replyToMessageId: 'msg-old-1',
      replyTo: {
        id: 'msg-old-1',
        sender: { id: PEER_A_ID, username: 'minhnguyen', fullName: 'Minh Nguyen', avatarUrl: '' },
        content: 'Very old archived message',
        createdAt: '2026-12-28T08:00:00.000Z',
      },
      createdAt: '2026-12-29T10:00:00.000Z',
    };

    const bridgeCalls: Array<{ name: string; data: Record<string, unknown> }> = [];
    let resolveStagedUpload: ((res: unknown) => void) | null = null;
    let activeUploadReqId = '';

    getNativeModulesHolder().NativeModules = {
      bridge: {
        call: vi.fn((name: string, data: Record<string, unknown>, cb?: (res: unknown) => void) => {
          bridgeCalls.push({ name, data });
          if (name === 'file.stageMediaPick') {
            cb?.({
              ok: true,
              items: [
                {
                  stageId: 'stg-1',
                  fileName: 'coffee.jpg',
                  name: 'coffee.jpg',
                  mimeType: 'image/jpeg',
                  sizeBytes: 120000,
                  kind: 'image',
                  previewUrl: 'data:image/png;base64,iVBORw0KGgo=',
                },
              ],
            });
            return;
          }
          if (name === 'file.uploadStagedMedia') {
            activeUploadReqId = String(data.requestId ?? '');
            resolveStagedUpload = cb ?? null;
            return;
          }
          if (name === 'file.cancelUpload') {
            cb?.({ ok: true, cancelled: true });
            resolveStagedUpload?.({ ok: false, cancelled: true });
            resolveStagedUpload = null;
            return;
          }
          cb?.({ ok: true });
        }),
      },
    };

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      fetchUrls.push(url);
      if (url.includes('/api/chat/stickers')) {
        return Promise.resolve(
          new Response(JSON.stringify({ packs: FALLBACK_STICKER_PACKS }), { status: 200 }),
        );
      }
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(JSON.stringify({ totalUnread: 0, conversations: [CONV_A, CONV_B] }), {
            status: 200,
          }),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_A_ID}/messages`) && init?.method === 'POST') {
        const body = JSON.parse(String(init.body ?? '{}')) as { content?: string };
        const text = String(body.content ?? '');
        sentTexts.push(text);
        if (text === 'Burst 2' && failSecondSendOnce) {
          failSecondSendOnce = false;
          return Promise.resolve(new Response(JSON.stringify({ error: 'Network down' }), { status: 500 }));
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              message: {
                id: `msg-sent-${sentTexts.length}`,
                conversationId: CONV_A_ID,
                sender: { id: SELF_ID, username: 'hieulm', fullName: 'Hieu Luong Minh', avatarUrl: '' },
                content: text,
                sharedPost: null,
                createdAt: '2026-12-29T10:01:00.000Z',
              },
              conversation: CONV_A,
            }),
            { status: 201 },
          ),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_A_ID}/messages`) && url.includes('around=msg-old-1')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              conversation: CONV_A,
              messages: [olderMsg, initialMsg],
              hasMore: false,
              nextBeforeId: null,
              hasNewer: false,
              nextAfterId: null,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_A_ID}/messages`) && url.includes('before=msg-cur-1')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              conversation: CONV_A,
              messages: [olderMsg],
              hasMore: false,
              nextBeforeId: null,
              hasNewer: false,
              nextAfterId: null,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_A_ID}/messages`)) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              conversation: CONV_A,
              messages: [initialMsg],
              hasMore: true,
              nextBeforeId: 'msg-cur-1',
              hasNewer: false,
              nextAfterId: null,
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ unreadCount: 0, notifications: [] }), { status: 200 }),
      );
    }) as unknown as typeof fetch;

    const { container, getByText, queryByText, unmount } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'chat', conversationId: CONV_A_ID }}>
        <SignedInChatHarness initialConversationId={CONV_A_ID} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Latest in A')).toBeTruthy();
    });

    // 1. Burst-send FIFO queue + instant draft clear + failed status + 1-tap Retry (class fc4e493)
    const inputEl = container.querySelector('#chat-message-input')!;
    const sendBtn = container.querySelector('.chat-send-btn')!;

    const typeIntoComposer = (val: string) => {
      const evt = createEvent('bindEvent:input', inputEl, {});
      Object.assign(evt, { detail: { value: val, isComposing: false } });
      act(() => {
        inputEl.dispatchEvent(evt);
      });
    };

    typeIntoComposer('Burst 1');
    fireEvent.tap(sendBtn);
    // Draft clears immediately without waiting for HTTP RTT!
    expect(inputEl.getAttribute('value')).toBe('');
    typeIntoComposer('Burst 2');
    fireEvent.tap(sendBtn);

    await waitFor(() => {
      expect(getByText('Burst 1')).toBeTruthy();
      expect(getByText('Retry')).toBeTruthy();
    });
    expect(sentTexts).toEqual(['Burst 1', 'Burst 2']);

    // 1-tap Retry resends Burst 2 cleanly
    fireEvent.tap(getByText('Retry'));
    await waitFor(() => {
      expect(queryByText('Retry')).toBeNull();
    });
    expect(sentTexts).toEqual(['Burst 1', 'Burst 2', 'Burst 2']);

    // 2. Open inline tray -> Backspace button deletes complex ZWJ grapheme cluster cleanly (class 038de8d)
    typeIntoComposer('Hi 👨‍👩‍👧‍👦');
    fireEvent.tap(container.querySelector('.chat-composer-emoji-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.chat-inline-tray--open')).not.toBeNull();
    });
    const backspaceBtn = container.querySelector('.chat-tray-backspace-btn')!;
    expect(backspaceBtn).not.toBeNull();
    fireEvent.tap(backspaceBtn);
    expect(inputEl.getAttribute('value')).toBe('Hi ');

    // 3. Switch to Sticker tab -> pack thumbnails with pack.iconUrl, long-press preview, binderror fallback (classes a926415, c4349ae, 4e286ae)
    fireEvent.tap(container.querySelector('.chat-sticker-tab-btn')!);
    await waitFor(() => {
      expect(container.querySelectorAll('.chat-sticker-pack-icon').length).toBeGreaterThanOrEqual(5);
    });
    const firstStickerCell = container.querySelector('.chat-sticker-cell')!;
    const longPressEvt = createEvent('bindEvent:longpress', firstStickerCell, {});
    act(() => {
      firstStickerCell.dispatchEvent(longPressEvt);
    });
    await waitFor(() => {
      expect(container.querySelector('.chat-sticker-preview-card')).not.toBeNull();
    });
    fireEvent.tap(getByText('Close'));
    await waitFor(() => {
      expect(container.querySelector('.chat-sticker-preview-card')).toBeNull();
    });

    // Trigger binderror on first sticker image -> graceful fallback box renders
    const firstStickerImg = container.querySelector('.chat-sticker-thumb')!;
    const imgErrEvt = createEvent('bindEvent:error', firstStickerImg, {});
    act(() => {
      firstStickerImg.dispatchEvent(imgErrEvt);
    });
    await waitFor(() => {
      expect(container.querySelector('.chat-sticker-error-box')).not.toBeNull();
    });

    // 4. Android Back closes tray first (leaving thread open)
    const emitter = (
      getLynxObj().getJSModule as (name: string) => {
        emit?: (evt: string, args?: unknown[]) => void;
      }
    )('GlobalEventEmitter');
    act(() => {
      emitter.emit?.('androidBack', []);
    });
    await waitFor(() => {
      expect(container.querySelector('.chat-inline-tray--closed')).not.toBeNull();
      expect(container.querySelector('.chat-thread-shell')).not.toBeNull();
    });

    // 5. Cursor pagination: tapping quote outside loaded 50-message window loads via ?around= (class 80d2daf)
    const quoteCard = container.querySelector('.chat-bubble-quote')!;
    expect(quoteCard).not.toBeNull();
    fireEvent.tap(quoteCard);
    await waitFor(() => {
      expect(fetchUrls.some((u) => u.includes('around=msg-old-1'))).toBe(true);
      expect(getByText('Very old archived message')).toBeTruthy();
    });

    // 6. Staged media pre-send preview strip -> uploadProgress % -> real Cancel (class cabb4a7)
    const expandBtn = container.querySelector('.chat-composer-expand-btn');
    if (expandBtn) {
      fireEvent.tap(expandBtn);
    }
    const mediaBtn = container.querySelector('.chat-composer-media-btn')!;
    fireEvent.tap(mediaBtn);
    await waitFor(() => {
      expect(container.querySelector('.chat-staged-media-strip')).not.toBeNull();
      expect(getByText('coffee.jpg')).toBeTruthy();
    });

    // Start upload by tapping Send -> emits uploadProgress 55% -> tap Cancel -> calls file.cancelUpload
    fireEvent.tap(sendBtn);
    await waitFor(() => {
      expect(activeUploadReqId.length).toBeGreaterThan(0);
    });
    act(() => {
      emitter.emit?.('uploadProgress', [
        { requestId: activeUploadReqId, loadedBytes: 66000, totalBytes: 120000, percent: 55 },
      ]);
    });
    await waitFor(() => {
      expect(getByText(/55%/)).toBeTruthy();
    });
    const cancelUploadBtn = container.querySelector('.chat-upload-cancel-btn')!;
    fireEvent.tap(cancelUploadBtn);
    await waitFor(() => {
      expect(bridgeCalls.some((c) => c.name === 'file.cancelUpload')).toBe(true);
    });

    // Android Back cancels remaining staged media before exiting thread (class 8bc5fd4)
    act(() => {
      emitter.emit?.('androidBack', []);
    });
    await waitFor(() => {
      expect(container.querySelector('.chat-staged-media-strip')).toBeNull();
      expect(container.querySelector('.chat-thread-shell')).not.toBeNull();
    });

    // 7. Scroll up -> opening tray preserves scrolled-up position + Jump-to-latest pill appears (class 80d2daf)
    const scrollEl = container.querySelector('#chat-messages-scroll')!;
    const scrollUpEvt = createEvent('bindEvent:scroll', scrollEl, {});
    Object.assign(scrollUpEvt, {
      detail: { scrollTop: 120, scrollHeight: 1600, clientHeight: 500 },
    });
    act(() => {
      scrollEl.dispatchEvent(scrollUpEvt);
    });
    await waitFor(() => {
      expect(container.querySelector('.chat-jump-latest-pill')).not.toBeNull();
    });
    fireEvent.tap(container.querySelector('.chat-composer-emoji-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.chat-inline-tray--open')).not.toBeNull();
      expect(container.querySelector('.chat-jump-latest-pill')).not.toBeNull();
    });

    // Verify bridge emitted keyboard.setSlotState and chat.setSurfaceState (classes 70ec72c, 71f7ab7, 7cd026c)
    expect(bridgeCalls.some((c) => c.name === 'keyboard.setSlotState')).toBe(true);
    expect(
      bridgeCalls.some(
        (c) => c.name === 'chat.setSurfaceState' && c.data.inChatThread === true,
      ),
    ).toBe(true);

    unmount();
  });

  // Class #5 (97a8697): Home feed session preservation + debounced multi-page diacritic-insensitive search
  it('preserves Home feed filter/search/scroll state across navigation and searches across multi-page server posts', async () => {
    const anchor = {};
    saveHomeFeedState(
      { page: 2, selectedCategory: 'Tech', searchQuery: 'ca phe', scrollTop: 360 },
      anchor,
    );
    expect(readHomeFeedState(anchor)).toEqual({
      page: 2,
      selectedCategory: 'Tech',
      searchQuery: 'ca phe',
      scrollTop: 360,
    });

    // Verify HomeScreen searches across multi-page corpus when totalPage > 1
    const postP1 = {
      id: 'post-p1',
      slug: 'lynx-mobile-perf',
      title: 'Lynx Mobile Performance',
      description: 'Fast rendering',
      content: '<p>Fast</p>',
      categories: ['Tech'],
      author: { id: SELF_ID, username: 'hieulm', fullName: 'Hieu' },
      createdAt: '2026-12-29T10:00:00.000Z',
      likesCount: 3,
      commentsCount: 0,
    };
    const postP2 = {
      id: 'post-p2',
      slug: 'ca-phe-da-nang',
      title: 'Cà phê Đà Nẵng cực ngon',
      description: 'Review quán cà phê muối',
      content: '<p>Cà phê</p>',
      categories: ['Coffee'],
      author: { id: SELF_ID, username: 'hieulm', fullName: 'Hieu' },
      createdAt: '2026-12-28T10:00:00.000Z',
      likesCount: 5,
      commentsCount: 1,
    };

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/posts/categories') || url.includes('/api/categories')) {
        return Promise.resolve(
          new Response(JSON.stringify({ categories: ['Tech', 'Coffee'] }), { status: 200 }),
        );
      }
      if (url.includes('/api/posts')) {
        const parsed = new URL(url);
        const pageSize = Number(
          parsed.searchParams.get('pageSize') ?? parsed.searchParams.get('limit') ?? '6',
        );
        const page = Number(
          parsed.searchParams.get('pageNumber') ?? parsed.searchParams.get('page') ?? '1',
        );
        if (pageSize > 6) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                posts: [postP1, postP2],
                totalPosts: 7,
                totalPage: 1,
                currentPage: 1,
              }),
              { status: 200 },
            ),
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              posts: page === 2 ? [postP2] : [postP1],
              totalPosts: 7,
              totalPage: 2,
              currentPage: page,
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
    }) as unknown as typeof fetch;

    const { container, getByText, unmount } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'home' }}>
        <HomeScreen />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Lynx Mobile Performance')).toBeTruthy();
    });

    const searchInput = container.querySelector('#home-category-search')!;
    const searchEvt = createEvent('bindEvent:input', searchInput, {});
    Object.assign(searchEvt, { detail: { value: 'ca phe da nang', isComposing: false } });
    act(() => {
      searchInput.dispatchEvent(searchEvt);
    });

    await waitFor(
      () => {
        expect(getByText('Cà phê Đà Nẵng cực ngon')).toBeTruthy();
      },
      { timeout: 2500 },
    );

    const webElementsCss = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell/src/shims/webElementsUsed.css'),
      'utf8',
    );
    expect(webElementsCss).toMatch(/x-textarea::part\(textarea\)\s*\{[^}]*box-sizing:\s*border-box;/s);
    expect(webElementsCss).toMatch(/x-textarea::part\(textarea\)\s*\{[^}]*min-height:\s*inherit;/s);
    expect(webElementsCss).toMatch(/x-textarea::part\(textarea\)\s*\{[^}]*overflow-y:\s*inherit;/s);

    unmount();
  });
});
