import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '@testing-library/jest-dom/vitest';
import { useEffect } from '@lynx-js/react';
import { act, createEvent, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  INPUT_CARET_MODE_EVENT as SHELL_CARET_MODE_EVENT,
  SYNC_INPUT_CARET_EVENT as SHELL_SYNC_CARET_EVENT,
  createInputCaretController,
  findNativeTextInput,
  isInputElementFocused,
} from '../../android-web-shell/src/input/inputCaretBridge';
import { setApiBaseUrl, setAuthToken } from '../api/client';
import { resetChatDraftStoreForTest } from '../lib/chatDraftStore';
import { resetChatStickerStateForTest } from '../lib/chatStickers';
import { resetRecentEmojisForTest } from '../lib/emojiCatalog';
import {
  INPUT_CARET_MODE_EVENT,
  SYNC_INPUT_CARET_EVENT,
  clampCaretSelection,
  insertTextAtCaret,
} from '../lib/inputCaret';
import { ChatScreen } from '../screens/ChatScreen';
import { AppProvider, useApp } from '../store/AppContext';
import type { IChatConversation, IChatMessage, IUserProfile } from '../types/models';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

const SELF_USER_ID = '550e8400-e29b-41d4-a716-446655440007';
const PEER_USER_ID = '550e8400-e29b-41d4-a716-446655440209';
const CONV_ID = 'c0c0e777-0001-4000-8000-000000000901';

const MOCK_SELF_PROFILE: IUserProfile = {
  id: SELF_USER_ID,
  username: 'hieulm',
  fullName: 'Hieu Luong Minh',
  email: 'hieulm@codeandcafe.com',
};

const MOCK_CONV: IChatConversation = {
  id: CONV_ID,
  kind: 'direct',
  title: 'Minh Nguyen',
  peerUser: {
    id: PEER_USER_ID,
    username: 'minhnguyen',
    fullName: 'Minh Nguyen',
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
      username: 'minhnguyen',
      fullName: 'Minh Nguyen',
      avatarUrl: '',
      role: 'member',
    },
  ],
  memberCount: 2,
  unreadCount: 0,
  lastMessagePreview: 'Caret test message',
  lastMessageAt: '2026-12-28T10:00:00.000Z',
  createdAt: '2026-12-28T09:00:00.000Z',
  updatedAt: '2026-12-28T09:00:00.000Z',
};

const MOCK_MESSAGES: IChatMessage[] = [
  {
    id: 'msg-caret-1',
    conversationId: CONV_ID,
    sender: {
      id: PEER_USER_ID,
      username: 'minhnguyen',
      fullName: 'Minh Nguyen',
      avatarUrl: '',
    },
    content: 'Caret test message',
    sharedPost: null,
    createdAt: '2026-12-28T10:00:00.000Z',
  },
];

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

function SignedInChatHarness({ initialConversationId }: { initialConversationId: string }) {
  const { auth } = useApp();
  useEffect(() => {
    if (!auth.isLoggedIn) {
      auth.setSession('jwt-caret-chat', SELF_USER_ID, MOCK_SELF_PROFILE);
    }
  }, [auth]);
  return <ChatScreen initialConversationId={initialConversationId} />;
}

describe('Mobile Chat Composer Emoji Caret Tracking & Live Focus Preservation', () => {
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
  let prevCreateSelectorQuery: unknown;

  function installMockChatFetch() {
    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(JSON.stringify({ totalUnread: 0, conversations: [MOCK_CONV] }), {
            status: 200,
          }),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_ID}/messages`) && init?.method === 'POST') {
        const body = JSON.parse(String(init.body ?? '{}')) as { content?: string };
        return Promise.resolve(
          new Response(
            JSON.stringify({
              message: {
                id: 'msg-caret-sent',
                conversationId: CONV_ID,
                sender: {
                  id: SELF_USER_ID,
                  username: 'hieulm',
                  fullName: 'Hieu Luong Minh',
                  avatarUrl: '',
                },
                content: body.content ?? '',
                sharedPost: null,
                createdAt: '2026-12-28T10:05:00.000Z',
              },
              conversation: { ...MOCK_CONV, lastMessagePreview: body.content ?? '' },
            }),
            { status: 201 },
          ),
        );
      }
      if (url.includes(`/api/chat/conversations/${CONV_ID}/messages`)) {
        return Promise.resolve(
          new Response(JSON.stringify({ conversation: MOCK_CONV, messages: MOCK_MESSAGES }), {
            status: 200,
          }),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ unreadCount: 0, notifications: [] }), { status: 200 }),
      );
    }) as unknown as typeof fetch;
  }

  beforeEach(() => {
    const lynxObj = getLynxObj();
    prevGlobalProps = lynxObj.__globalProps;
    prevCreateSelectorQuery = lynxObj.createSelectorQuery;
    prevNativeModules = getNativeModulesHolder().NativeModules;
    lynxObj.__globalProps = {};
    setApiBaseUrl('https://api.codeandcafe.com');
    setAuthToken('jwt-caret-chat');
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
    const lynxObj = getLynxObj();
    lynxObj.__globalProps = prevGlobalProps;
    lynxObj.createSelectorQuery = prevCreateSelectorQuery;
    getNativeModulesHolder().NativeModules = prevNativeModules as ReturnType<
      typeof getNativeModulesHolder
    >['NativeModules'];
    delete (window as unknown as { AndroidBridge?: unknown }).AndroidBridge;
    setApiBaseUrl(null);
    setAuthToken(null);
    resetRecentEmojisForTest();
    resetChatStickerStateForTest();
    resetChatDraftStoreForTest();
    vi.restoreAllMocks();
  });

  it('insertTextAtCaret and clampCaretSelection compute exact UTF-16 caret positions for end, mid-string, range replacement, surrogate-pair, and ZWJ emojis', () => {
    expect(clampCaretSelection(null, 5)).toEqual({ start: 5, end: 5 });
    expect(clampCaretSelection({ start: -3, end: 99 }, 5)).toEqual({ start: 0, end: 5 });

    // Append surrogate-pair emoji (UTF-16 length 2)
    const step1 = insertTextAtCaret('Hi ', '😀', null);
    expect(step1).toEqual({ nextValue: 'Hi 😀', nextCaret: 5 });

    // Sequential ZWJ family emoji (UTF-16 length 11)
    const familyEmoji = '👨‍👩‍👧‍👦';
    expect(familyEmoji.length).toBe(11);
    const step2 = insertTextAtCaret(step1.nextValue, familyEmoji, {
      start: step1.nextCaret,
      end: step1.nextCaret,
    });
    expect(step2).toEqual({ nextValue: `Hi 😀${familyEmoji}`, nextCaret: 16 });

    // Mid-string insertion right between "Hello" and " world"
    const mid = insertTextAtCaret('Hello world', '🔥', { start: 5, end: 5 });
    expect(mid).toEqual({ nextValue: 'Hello🔥 world', nextCaret: 7 });

    // Follow-up mid-string insertion right after 🔥
    const mid2 = insertTextAtCaret(mid.nextValue, '☕', {
      start: mid.nextCaret,
      end: mid.nextCaret,
    });
    expect(mid2).toEqual({ nextValue: 'Hello🔥☕ world', nextCaret: 8 });

    // Replacing highlighted selection range
    const replaced = insertTextAtCaret('abcdef', '🚀', { start: 2, end: 5 });
    expect(replaced).toEqual({ nextValue: 'ab🚀f', nextCaret: 4 });
  });

  it('advances caret sequentially across multiple emojis (including mid-string & ZWJ), preserves composer focus/compact > state when switching to emoji tray, and restores keyboard mode on input tap', async () => {
    installMockChatFetch();

    const bridgeCalls: Array<{ name: string; data: Record<string, unknown> }> = [];
    getNativeModulesHolder().NativeModules = {
      bridge: {
        call: vi.fn((name, data, cb) => {
          bridgeCalls.push({ name, data });
          cb?.({ ok: true });
        }),
      },
    };

    const selectorCalls: Array<{
      selector: string;
      method: string;
      params?: Record<string, unknown>;
    }> = [];
    getLynxObj().createSelectorQuery = () => ({
      select: (selector: string) => ({
        invoke: (args: { method: string; params?: Record<string, unknown> }) => ({
          exec: () => {
            selectorCalls.push({ selector, method: args.method, params: args.params });
          },
        }),
      }),
    });

    const caretModeEvents: Array<Record<string, unknown>> = [];
    const syncCaretEvents: Array<Record<string, unknown>> = [];
    const onCaretMode = (evt: Event) => {
      caretModeEvents.push((evt as CustomEvent<Record<string, unknown>>).detail);
    };
    const onSyncCaret = (evt: Event) => {
      syncCaretEvents.push((evt as CustomEvent<Record<string, unknown>>).detail);
    };
    window.addEventListener(INPUT_CARET_MODE_EVENT, onCaretMode);
    window.addEventListener(SYNC_INPUT_CARET_EVENT, onSyncCaret);

    const { container, getByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'chat', conversationId: CONV_ID }}>
        <SignedInChatHarness initialConversationId={CONV_ID} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Caret test message')).toBeTruthy();
    });

    const inputEl = container.querySelector('#chat-message-input')!;
    const composerCard = () => container.querySelector('.chat-composer-card')!;
    const inputBox = () => container.querySelector('.chat-composer-input-wrap .lynx-input-box')!;

    // 1. Focus composer and type "Hello world", then move caret to index 5 ("Hello| world")
    triggerLynxBindEvent(inputEl, 'focus', {});
    triggerLynxBindEvent(inputEl, 'input', {
      value: 'Hello world',
      selectionStart: 11,
      selectionEnd: 11,
    });
    expect(composerCard().classList.contains('chat-composer-card--focused')).toBe(true);
    expect(container.querySelector('.chat-composer-expand-btn')).not.toBeNull();

    triggerLynxBindEvent(inputEl, 'selection', {
      selectionStart: 5,
      selectionEnd: 5,
    });

    // 2. Toggle composer emoji tray -> switches inputMode='none', keeps focus & compact > arrow even if blur fires!
    bridgeCalls.length = 0;
    caretModeEvents.length = 0;
    fireEvent.tap(container.querySelector('.chat-composer-emoji-btn')!);

    // Simulate blur firing while Android IME dismisses
    triggerLynxBindEvent(inputEl, 'blur', { value: 'Hello world' });

    await waitFor(() => {
      expect(container.querySelector('#chat-inline-emoji-tray')?.classList.contains('chat-inline-tray--open')).toBe(true);
    });
    expect(composerCard().classList.contains('chat-composer-card--focused')).toBe(true);
    expect(inputBox().classList.contains('lynx-input-box--focused')).toBe(true);
    expect(container.querySelector('.chat-composer-expand-btn')).not.toBeNull();
    expect(container.querySelector('.chat-composer-media-btn')).toBeNull();
    expect(
      bridgeCalls.some(
        (c) =>
          c.name === 'input.setCaretMode' &&
          c.data.inputMode === 'none' &&
          c.data.keepFocus === true &&
          c.data.selectionStart === 5,
      ),
    ).toBe(true);
    expect(
      bridgeCalls.some(
        (c) => c.name === 'keyboard.hide' && c.data.keepCaretFocus === true,
      ),
    ).toBe(true);
    expect(caretModeEvents.some((d) => d.inputMode === 'none' && d.selectionStart === 5)).toBe(true);

    // 3. Pick first emoji 😀 -> inserts at index 5 -> "Hello😀 world", nextCaret = 7
    selectorCalls.length = 0;
    bridgeCalls.length = 0;
    syncCaretEvents.length = 0;

    fireEvent.tap(getByText('😀'));
    await waitFor(() => {
      expect(inputEl.getAttribute('value')).toBe('Hello😀 world');
    });
    expect(
      bridgeCalls.some(
        (c) =>
          c.name === 'input.syncCaret' &&
          c.data.value === 'Hello😀 world' &&
          c.data.selectionStart === 7 &&
          c.data.selectionEnd === 7 &&
          c.data.inputMode === 'none' &&
          c.data.keepFocus === true,
      ),
    ).toBe(true);
    expect(
      selectorCalls.some(
        (c) =>
          c.selector === '#chat-message-input' &&
          c.method === 'setSelectionRange' &&
          c.params?.selectionStart === 7 &&
          c.params?.selectionEnd === 7,
      ),
    ).toBe(true);
    expect(syncCaretEvents.some((d) => d.selectionStart === 7 && d.selectionEnd === 7)).toBe(true);

    // 4. Switch to Hearts category without losing caret, pick ❤️ (UTF-16 length 2: U+2764 + U+FE0F) -> inserts at 7 -> "Hello😀❤️ world", nextCaret = 9
    fireEvent.tap(getByText('❤️ Hearts'));
    fireEvent.tap(getByText('❤️'));
    await waitFor(() => {
      expect(inputEl.getAttribute('value')).toBe('Hello😀❤️ world');
    });
    expect(
      bridgeCalls.some(
        (c) =>
          c.name === 'input.syncCaret' &&
          c.data.selectionStart === 9 &&
          c.data.selectionEnd === 9 &&
          c.data.inputMode === 'none',
      ),
    ).toBe(true);
    expect(composerCard().classList.contains('chat-composer-card--focused')).toBe(true);
    expect(container.querySelector('.chat-composer-expand-btn')).not.toBeNull();

    // 5. Move selection to end via host GlobalEventEmitter ('inputSelectionChanged') and insert third emoji 🔥 -> nextCaret = 17
    const emitter = (
      getLynxObj().getJSModule as (name: string) => {
        emit?: (evt: string, args?: unknown[]) => void;
      }
    )('GlobalEventEmitter');
    act(() => {
      emitter.emit?.('inputSelectionChanged', [
        { selector: '#chat-message-input', selectionStart: 15, selectionEnd: 15 },
      ]);
    });
    fireEvent.tap(getByText('🔥'));
    await waitFor(() => {
      expect(inputEl.getAttribute('value')).toBe('Hello😀❤️ world🔥');
    });
    expect(
      bridgeCalls.some(
        (c) =>
          c.name === 'input.syncCaret' &&
          c.data.selectionStart === 17 &&
          c.data.selectionEnd === 17,
      ),
    ).toBe(true);

    // 6. Tapping the input wrap while emoji tray is open closes tray, restores inputMode='text', and preserves caret 17
    bridgeCalls.length = 0;
    caretModeEvents.length = 0;
    fireEvent.tap(container.querySelector('.chat-composer-input-wrap')!);
    await waitFor(() => {
      expect(
        container.querySelector('#chat-inline-emoji-tray')?.classList.contains('chat-inline-tray--closed'),
      ).toBe(true);
    });
    expect(composerCard().classList.contains('chat-composer-card--focused')).toBe(true);
    expect(
      bridgeCalls.some(
        (c) =>
          c.name === 'input.setCaretMode' &&
          c.data.inputMode === 'text' &&
          c.data.keepFocus === true &&
          c.data.selectionStart === 17 &&
          c.data.selectionEnd === 17,
      ),
    ).toBe(true);
    expect(caretModeEvents.some((d) => d.inputMode === 'text' && d.selectionStart === 17)).toBe(true);

    // 7. Opening the message REACTION picker (not composer tray!) does NOT keep composer focused when blurred
    const bubble = container.querySelector('.chat-bubble')!;
    triggerLynxBindEvent(bubble, 'longpress', { detail: { x: 80, y: 200 } });
    await waitFor(() => {
      expect(container.querySelector('.chat-quick-react-more-btn')).not.toBeNull();
    });
    fireEvent.tap(container.querySelector('.chat-quick-react-more-btn')!);
    triggerLynxBindEvent(inputEl, 'blur', { value: 'Hello😀❤️ world🔥' });
    await waitFor(() => {
      expect(composerCard().classList.contains('chat-composer-card--focused')).toBe(false);
    });

    window.removeEventListener(INPUT_CARET_MODE_EVENT, onCaretMode);
    window.removeEventListener(SYNC_INPUT_CARET_EVENT, onSyncCaret);
  });

  it('android-web-shell Shadow DOM caret controller pierces nested shadow roots, sets inputmode="none", moves selectionRange, scrolls scrollLeft, prevents mousedown focus theft, and restores inputmode="text" on tap', () => {
    // Build nested shadow DOM matching real @lynx-js/web-core:
    // <div id="lynx-host"> -> shadowRoot -> .chat-composer-input-wrap -> <div id="chat-message-input"> -> shadowRoot -> <input id="input" />
    const lynxHost = document.createElement('div');
    document.body.appendChild(lynxHost);
    const lynxShadow = lynxHost.attachShadow({ mode: 'open' });

    const composerWrap = document.createElement('div');
    composerWrap.className = 'chat-composer-input-wrap';

    const xInputHost = document.createElement('div');
    xInputHost.id = 'chat-message-input';
    const xInputShadow = xInputHost.attachShadow({ mode: 'open' });
    const nativeInput = document.createElement('input');
    nativeInput.id = 'input';
    nativeInput.type = 'text';
    nativeInput.value = 'Hello';
    xInputShadow.appendChild(nativeInput);

    composerWrap.appendChild(xInputHost);
    lynxShadow.appendChild(composerWrap);

    const emojiBtn = document.createElement('div');
    emojiBtn.className = 'chat-composer-emoji-btn';
    lynxShadow.appendChild(emojiBtn);

    const emojiCell = document.createElement('div');
    emojiCell.className = 'chat-emoji-cell';
    lynxShadow.appendChild(emojiCell);

    // Mock horizontal overflow width on nativeInput so we can assert scrollLeft tracking
    let mockScrollLeft = 0;
    Object.defineProperty(nativeInput, 'scrollWidth', { configurable: true, get: () => 480 });
    Object.defineProperty(nativeInput, 'clientWidth', { configurable: true, get: () => 180 });
    Object.defineProperty(nativeInput, 'scrollLeft', {
      configurable: true,
      get: () => mockScrollLeft,
      set: (v: number) => {
        mockScrollLeft = v;
      },
    });

    const teleportFocusSpy = vi.fn();
    const teleportBlurSpy = vi.fn();
    nativeInput.addEventListener('focus', teleportFocusSpy);
    nativeInput.addEventListener('blur', teleportBlurSpy);

    const selectionChanges: Array<{ selectionStart: number; selectionEnd: number }> = [];
    const restoreKeyboardCalls: Array<{ selectionStart: number; selectionEnd: number }> = [];

    const controller = createInputCaretController({
      getRoot: () => lynxHost.shadowRoot,
      getShadowHost: () => lynxHost,
      onSelectionChanged: (payload) => selectionChanges.push(payload),
      onUserRequestKeyboard: (payload) => restoreKeyboardCalls.push(payload),
    });
    controller.attach();

    try {
      // 1. Recursive shadow DOM lookup reaches inner HTML <input>
      expect(findNativeTextInput(lynxHost, '#chat-message-input')).toBe(nativeInput);

      // 2. Focus input normally at end (5, 5), then enter inline emoji tray mode
      nativeInput.focus();
      nativeInput.setSelectionRange(5, 5);
      expect(isInputElementFocused(nativeInput)).toBe(true);
      teleportFocusSpy.mockClear();
      teleportBlurSpy.mockClear();

      const hideNativeKeyboard = vi.fn();
      const modeRes = controller.setCaretMode({
        selector: '#chat-message-input',
        inputMode: 'none',
        keepFocus: true,
        dismissSoftKeyboard: true,
        selectionStart: 5,
        selectionEnd: 5,
        hideNativeKeyboard,
      });

      expect(modeRes).toEqual({
        ok: true,
        inputMode: 'none',
        selectionStart: 5,
        selectionEnd: 5,
      });
      expect(hideNativeKeyboard).toHaveBeenCalledTimes(1);
      expect(nativeInput.getAttribute('inputmode')).toBe('none');
      expect(isInputElementFocused(nativeInput)).toBe(true);
      expect(nativeInput.selectionStart).toBe(5);
      expect(nativeInput.selectionEnd).toBe(5);
      expect(mockScrollLeft).toBe(480);
      // Programmatic blur/refocus MUST NOT trigger spurious <x-input> teleport blur/focus events!
      expect(teleportBlurSpy).not.toHaveBeenCalled();
      expect(teleportFocusSpy).not.toHaveBeenCalled();

      // 3. mousedown on emoji cell & emoji toggle button calls preventDefault() so focus is NOT stolen
      const cellMouseDown = new window.MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      emojiCell.dispatchEvent(cellMouseDown);
      expect(cellMouseDown.defaultPrevented).toBe(true);

      const btnMouseDown = new window.MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      emojiBtn.dispatchEvent(btnMouseDown);
      expect(btnMouseDown.defaultPrevented).toBe(true);

      // 4. Sync caret after inserting emojis via window CustomEvent ('cnc:sync-input-caret')
      mockScrollLeft = 0;
      window.dispatchEvent(
        new window.CustomEvent(SHELL_SYNC_CARET_EVENT, {
          detail: {
            selector: '#chat-message-input',
            value: 'Hello😀🔥',
            selectionStart: 9,
            selectionEnd: 9,
            inputMode: 'none',
            keepFocus: true,
            scrollToCaret: true,
          },
        }),
      );

      expect(nativeInput.value).toBe('Hello😀🔥');
      expect(nativeInput.getAttribute('inputmode')).toBe('none');
      expect(isInputElementFocused(nativeInput)).toBe(true);
      expect(nativeInput.selectionStart).toBe(9);
      expect(nativeInput.selectionEnd).toBe(9);
      expect(mockScrollLeft).toBe(480);

      // 5. User taps input to resume typing -> immediately restores inputmode="text" and fires onUserRequestKeyboard
      const inputMouseDown = new window.MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      nativeInput.dispatchEvent(inputMouseDown);
      expect(inputMouseDown.defaultPrevented).toBe(false);
      expect(nativeInput.getAttribute('inputmode')).toBe('text');
      expect(controller.getMode('#chat-message-input')).toBe('text');
      expect(restoreKeyboardCalls).toHaveLength(1);
      expect(restoreKeyboardCalls[0]).toMatchObject({ selectionStart: 9, selectionEnd: 9 });

      // 6. Window CustomEvent ('cnc:input-caret-mode') toggles back to 'none' cleanly
      window.dispatchEvent(
        new window.CustomEvent(SHELL_CARET_MODE_EVENT, {
          detail: {
            selector: '#chat-message-input',
            inputMode: 'none',
            keepFocus: true,
            selectionStart: 9,
            selectionEnd: 9,
          },
        }),
      );
      expect(nativeInput.getAttribute('inputmode')).toBe('none');
      expect(controller.getMode('#chat-message-input')).toBe('none');
      expect(selectionChanges.length).toBeGreaterThanOrEqual(0);
    } finally {
      controller.detach();
      lynxHost.remove();
    }
  });

  it('keeps tray open and switches immediately to Stickers on first tap even when spurious #chat-message-input onFocus fires, survives repeated Emoji <-> Sticker toggles, and closes cleanly on direct input tap', async () => {
    installMockChatFetch();

    const bridgeCalls: Array<{ name: string; data: Record<string, unknown> }> = [];
    getNativeModulesHolder().NativeModules = {
      bridge: {
        call: vi.fn((name, data, cb) => {
          bridgeCalls.push({ name, data });
          cb?.({ ok: true });
        }),
      },
    };

    const { container, getByText } = render(
      <AppProvider initialLocale="vi" initialRoute={{ name: 'chat', conversationId: CONV_ID }}>
        <SignedInChatHarness initialConversationId={CONV_ID} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Caret test message')).toBeTruthy();
    });

    const inputEl = container.querySelector('#chat-message-input')!;
    const trayEl = container.querySelector('#chat-inline-emoji-tray')!;

    // 1. Tap Emoji button -> tray opens on Emoji tab
    fireEvent.tap(container.querySelector('.chat-composer-emoji-btn')!);
    await waitFor(() => {
      expect(trayEl.classList.contains('chat-inline-tray--open')).toBe(true);
    });
    expect(container.querySelector('.chat-sticker-tab-btn')).not.toBeNull();
    expect(
      container.querySelector('.chat-sticker-tab-btn')?.classList.contains('chat-picker-tab--active'),
    ).toBe(false);

    // 2. Simulate real Android WebView spurious focus event firing right as user taps "Nhan dan"
    triggerLynxBindEvent(inputEl, 'focus', { value: '' });
    fireEvent.tap(container.querySelector('.chat-sticker-tab-btn')!);
    triggerLynxBindEvent(inputEl, 'focus', { value: '' });

    await waitFor(() => {
      expect(trayEl.classList.contains('chat-inline-tray--open')).toBe(true);
      expect(
        container.querySelector('.chat-sticker-tab-btn')?.classList.contains('chat-picker-tab--active'),
      ).toBe(true);
      expect(container.querySelectorAll('.chat-sticker-cell').length).toBeGreaterThan(0);
    });

    // 3. Switch repeatedly between Emoji and Sticker tabs, insert emoji, verify caret advances
    const emojiTabBtn = container.querySelector('.chat-picker-tab:not(.chat-sticker-tab-btn)')!;
    fireEvent.tap(emojiTabBtn);
    await waitFor(() => {
      expect(trayEl.classList.contains('chat-inline-tray--open')).toBe(true);
      expect(emojiTabBtn.classList.contains('chat-picker-tab--active')).toBe(true);
    });

    fireEvent.tap(getByText('😀'));
    await waitFor(() => {
      expect(inputEl.getAttribute('value')).toBe('😀');
      expect(trayEl.classList.contains('chat-inline-tray--open')).toBe(true);
    });

    // Switch back to Sticker tab again with another spurious focus event
    triggerLynxBindEvent(inputEl, 'focus', { value: '😀' });
    fireEvent.tap(container.querySelector('.chat-sticker-tab-btn')!);
    await waitFor(() => {
      expect(trayEl.classList.contains('chat-inline-tray--open')).toBe(true);
      expect(
        container.querySelector('.chat-sticker-tab-btn')?.classList.contains('chat-picker-tab--active'),
      ).toBe(true);
      expect(container.querySelectorAll('.chat-sticker-cell').length).toBeGreaterThan(0);
    });

    // 4. Genuine direct tap on composer input wrap dismisses tray and restores inputMode="text"
    bridgeCalls.length = 0;
    fireEvent.tap(container.querySelector('.chat-composer-input-wrap')!);
    await waitFor(() => {
      expect(trayEl.classList.contains('chat-inline-tray--closed')).toBe(true);
    });
    expect(
      bridgeCalls.some(
        (c) =>
          c.name === 'input.setCaretMode' &&
          c.data.inputMode === 'text' &&
          c.data.keepFocus === true,
      ),
    ).toBe(true);
  });

  it('suppresses spurious WebView focus/focusin while inputMode="none", guards sticker tab and cells against focus theft, and still restores keyboard on direct pointerdown/touchstart', () => {
    const lynxHost = document.createElement('div');
    document.body.appendChild(lynxHost);
    const lynxShadow = lynxHost.attachShadow({ mode: 'open' });

    const composerWrap = document.createElement('div');
    composerWrap.className = 'chat-composer-input-wrap';

    const xInputHost = document.createElement('div');
    xInputHost.id = 'chat-message-input';
    const xInputShadow = xInputHost.attachShadow({ mode: 'open' });
    const nativeInput = document.createElement('input');
    nativeInput.id = 'input';
    nativeInput.type = 'text';
    nativeInput.value = 'Hello';
    xInputShadow.appendChild(nativeInput);

    composerWrap.appendChild(xInputHost);
    lynxShadow.appendChild(composerWrap);

    const stickerTabBtn = document.createElement('div');
    stickerTabBtn.className = 'chat-picker-tab chat-sticker-tab-btn';
    lynxShadow.appendChild(stickerTabBtn);

    const stickerCell = document.createElement('div');
    stickerCell.className = 'chat-sticker-cell';
    lynxShadow.appendChild(stickerCell);

    const nativeFocusSpy = vi.fn();
    const nativeFocusInSpy = vi.fn();
    nativeInput.addEventListener('focus', nativeFocusSpy);
    nativeInput.addEventListener('focusin', nativeFocusInSpy);

    const restoreKeyboardCalls: Array<{ selectionStart: number; selectionEnd: number }> = [];
    const controller = createInputCaretController({
      getRoot: () => lynxHost.shadowRoot,
      getShadowHost: () => lynxHost,
      onUserRequestKeyboard: (payload) => restoreKeyboardCalls.push(payload),
    });
    controller.attach();

    try {
      controller.setCaretMode({
        selector: '#chat-message-input',
        inputMode: 'none',
        keepFocus: true,
        dismissSoftKeyboard: true,
        selectionStart: 5,
        selectionEnd: 5,
      });

      nativeFocusSpy.mockClear();
      nativeFocusInSpy.mockClear();

      // Simulate Android WebView reclaiming View focus while in inputMode="none"
      nativeInput.dispatchEvent(new window.FocusEvent('focus', { bubbles: false }));
      nativeInput.dispatchEvent(new window.FocusEvent('focusin', { bubbles: true, composed: true }));
      expect(nativeFocusSpy).not.toHaveBeenCalled();
      expect(nativeFocusInSpy).not.toHaveBeenCalled();
      expect(restoreKeyboardCalls).toHaveLength(0);

      // mousedown on sticker tab and sticker cell prevents focus theft
      const stickerTabMouseDown = new window.MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      stickerTabBtn.dispatchEvent(stickerTabMouseDown);
      expect(stickerTabMouseDown.defaultPrevented).toBe(true);

      const stickerCellMouseDown = new window.MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      stickerCell.dispatchEvent(stickerCellMouseDown);
      expect(stickerCellMouseDown.defaultPrevented).toBe(true);
      expect(controller.getMode('#chat-message-input')).toBe('none');
      expect(restoreKeyboardCalls).toHaveLength(0);

      // Direct pointerdown on input immediately restores text mode and allows focus through
      nativeInput.dispatchEvent(
        new window.Event('pointerdown', { bubbles: true, cancelable: true, composed: true }),
      );
      expect(controller.getMode('#chat-message-input')).toBe('text');
      expect(nativeInput.getAttribute('inputmode')).toBe('text');
      expect(restoreKeyboardCalls).toHaveLength(1);

      nativeInput.dispatchEvent(new window.FocusEvent('focus', { bubbles: false }));
      expect(nativeFocusSpy).toHaveBeenCalledTimes(1);
    } finally {
      controller.detach();
      lynxHost.remove();
    }
  });

  it('keeps splash screen strings exact and prevents Android OEM bold TextView clipping', () => {
    const stringsXml = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android', 'app', 'src', 'main', 'res', 'values', 'strings.xml'),
      'utf8',
    );
    const mobileWebViewHostKt = fs.readFileSync(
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
        'MobileWebViewHost.kt',
      ),
      'utf8',
    );
    const androidIndexHtml = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell', 'index.html'),
      'utf8',
    );
    const androidAppCss = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell', 'src', 'App.css'),
      'utf8',
    );

    expect(stringsXml).toContain('<string name="app_name">Code &amp; Cafe</string>');
    expect(stringsXml).toContain(
      '<string name="splash_tagline">Brewing Ideas. Building Futures.</string>',
    );
    expect(androidIndexHtml).toContain('Code <span class="shell-wordmark-amp">&amp;</span> Cafe');
    expect(androidIndexHtml).toContain('<p class="shell-tagline">Brewing Ideas. Building Futures.</p>');
    expect(androidIndexHtml).not.toContain('letter-spacing: -0.02em;');
    expect(androidAppCss).not.toContain('letter-spacing: -0.02em;');

    expect(mobileWebViewHostKt).toContain('const val SPLASH_WORDMARK_LETTER_SPACING = 0f');
    expect(mobileWebViewHostKt).toContain('const val SPLASH_TEXT_HORIZONTAL_PADDING_DP = 8');
    expect(mobileWebViewHostKt).not.toContain('letterSpacing = -0.02f');
    expect(mobileWebViewHostKt).toContain('fun hideKeyboard(clearWebViewFocus: Boolean = true)');
  });

  it('enforces zero em-dashes and zero en-dashes across all caret/focus modified sources', () => {
    const filesToCheck = [
      ['src', 'lib', 'inputCaret.ts'],
      ['src', 'lib', 'keyboardMetrics.ts'],
      ['src', 'components', 'LynxInput.tsx'],
      ['src', 'screens', 'ChatScreen.tsx'],
      ['src', 'screens', 'ChatScreen.scss'],
      ['android-web-shell', 'src', 'input', 'inputCaretBridge.ts'],
      ['android-web-shell', 'src', 'App.tsx'],
      ['android-web-shell', 'src', 'App.css'],
      ['android-web-shell', 'index.html'],
      ['web-preview', 'src', 'App.tsx'],
      ['android', 'app', 'src', 'main', 'java', 'com', 'codeandcafe', 'blog', 'MobileWebViewHost.kt'],
      ['android', 'app', 'src', 'main', 'java', 'com', 'codeandcafe', 'blog', 'bridge', 'AndroidBridge.kt'],
      ['android', 'app', 'src', 'test', 'java', 'com', 'codeandcafe', 'blog', 'BootInsetsAndSplashHelpersTest.kt'],
      ['src', '__tests__', 'emojiCaretAndFocus.test.tsx'],
      ['src', '__tests__', 'winterSnowfallAndInlineTray.test.tsx'],
    ];

    for (const segments of filesToCheck) {
      const content = fs.readFileSync(path.join(PROJECT_ROOT, ...segments), 'utf8');
      expect(content, `Unexpected em/en dash in ${segments.join('/')}`).not.toMatch(/[\u2013\u2014]/);
    }
  });
});
