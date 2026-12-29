import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '@testing-library/jest-dom/vitest';
import { useEffect } from '@lynx-js/react';
import { act, createEvent, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setApiBaseUrl, setAuthToken } from '../api/client';
import { BrandLogo } from '../components/BrandLogo';
import { NavIcon } from '../components/NavIcons';
import {
  DEFAULT_KEYBOARD_HEIGHT_PX,
  KEYBOARD_HEIGHT_STORAGE_KEY,
  KEYBOARD_METRICS_EVENT,
  clampKeyboardTrayHeight,
} from '../lib/keyboardMetrics';
import { resetChatStickerStateForTest } from '../lib/chatStickers';
import { resetRecentEmojisForTest } from '../lib/emojiCatalog';
import {
  WINTER_SNOW_END_DAY,
  WINTER_SNOW_END_MONTH,
  WINTER_SNOW_START_DAY,
  WINTER_SNOW_START_MONTH,
  isWinterSnowSeason,
  msUntilNextLocalMidnight,
} from '../lib/winterSeason';
import {
  isWinterSnowSeason as isShellWinterSnowSeason,
  msUntilNextLocalMidnight as shellMsUntilNextLocalMidnight,
} from '../../android-web-shell/src/winter/winterSeason';
import { LoginScreen } from '../screens/AuthScreens';
import { ChatScreen } from '../screens/ChatScreen';
import { AppProvider, useApp } from '../store/AppContext';
import type { IChatConversation, IChatMessage, IUserProfile } from '../types/models';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

const SELF_USER_ID = '550e8400-e29b-41d4-a716-446655440007';
const PEER_USER_ID = '550e8400-e29b-41d4-a716-446655440209';
const CONV_ID = 'c0c0a777-0001-4000-8000-000000000701';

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
  lastMessagePreview: 'Winter check',
  lastMessageAt: '2026-12-25T10:00:00.000Z',
  createdAt: '2026-12-25T09:00:00.000Z',
  updatedAt: '2026-12-25T10:00:00.000Z',
};

const MOCK_MESSAGES: IChatMessage[] = [
  {
    id: 'msg-w-1',
    conversationId: CONV_ID,
    sender: {
      id: PEER_USER_ID,
      username: 'minhnguyen',
      fullName: 'Minh Nguyen',
      avatarUrl: '',
    },
    content: 'Happy winter release!',
    sharedPost: null,
    createdAt: '2026-12-25T10:00:00.000Z',
  },
];

function triggerLynxFocus(el: Element): void {
  const evt = createEvent('bindEvent:focus', el, {});
  act(() => {
    el.dispatchEvent(evt);
  });
}

function SignedInChatHarness({ initialConversationId }: { initialConversationId: string }) {
  const { auth } = useApp();
  useEffect(() => {
    if (!auth.isLoggedIn) {
      auth.setSession('jwt-winter-chat', SELF_USER_ID, MOCK_SELF_PROFILE);
    }
  }, [auth]);
  return <ChatScreen initialConversationId={initialConversationId} />;
}

describe('Mobile Winter Snowfall & Inline Keyboard-Matched Emoji/Sticker Tray', () => {
  const originalFetch = globalThis.fetch;
  const originalVisualViewportDescriptor = Object.getOwnPropertyDescriptor(
    window,
    'visualViewport',
  );
  const originalInnerHeightDescriptor = Object.getOwnPropertyDescriptor(window, 'innerHeight');
  const originalInnerWidthDescriptor = Object.getOwnPropertyDescriptor(window, 'innerWidth');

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
      if (url.includes('/api/chat/stickers')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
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
                      label: { vi: 'Xin chao', en: 'Hi!', ja: 'やあ!' },
                      keywords: ['hi'],
                      width: 512,
                      height: 512,
                    },
                  ],
                },
              ],
            }),
            { status: 200 },
          ),
        );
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
          content?: string;
          stickerPackId?: string;
          stickerId?: string;
        };
        return Promise.resolve(
          new Response(
            JSON.stringify({
              message: {
                id: 'msg-w-sent',
                conversationId: CONV_ID,
                sender: {
                  id: SELF_USER_ID,
                  username: 'hieulm',
                  fullName: 'Hieu Luong Minh',
                  avatarUrl: '',
                },
                content: body.content ?? '',
                sharedPost: null,
                sticker: body.stickerId
                  ? {
                      packId: body.stickerPackId || 'capybara',
                      id: body.stickerId,
                      url: `https://s3.codeandcafe.com/cnc-blog/stickers/capybara/${body.stickerId}.webp`,
                      label: { vi: 'Xin chao', en: 'Hi!', ja: 'やあ!' },
                      width: 512,
                      height: 512,
                    }
                  : null,
                createdAt: '2026-12-25T10:01:00.000Z',
              },
              conversation: MOCK_CONV,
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
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 26, 12, 0, 0));
    const lynxObj = getLynxObj();
    prevGlobalProps = lynxObj.__globalProps;
    prevCreateSelectorQuery = lynxObj.createSelectorQuery;
    prevNativeModules = getNativeModulesHolder().NativeModules;
    lynxObj.__globalProps = {};
    window.localStorage.clear();
    document.documentElement.style.removeProperty('--cnc-keyboard-height');
    delete document.documentElement.dataset.snowfall;
    delete (window as unknown as { AndroidBridge?: unknown }).AndroidBridge;
    delete (window as unknown as { __CNC_KEYBOARD_HEIGHT_DP__?: unknown }).__CNC_KEYBOARD_HEIGHT_DP__;
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    setApiBaseUrl('https://api.codeandcafe.com');
    setAuthToken('jwt-winter-chat');
    resetRecentEmojisForTest();
    resetChatStickerStateForTest();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    const lynxObj = getLynxObj();
    lynxObj.__globalProps = prevGlobalProps;
    lynxObj.createSelectorQuery = prevCreateSelectorQuery;
    getNativeModulesHolder().NativeModules = prevNativeModules as ReturnType<
      typeof getNativeModulesHolder
    >['NativeModules'];
    if (originalVisualViewportDescriptor) {
      Object.defineProperty(window, 'visualViewport', originalVisualViewportDescriptor);
    } else {
      delete (window as unknown as { visualViewport?: unknown }).visualViewport;
    }
    if (originalInnerHeightDescriptor) {
      Object.defineProperty(window, 'innerHeight', originalInnerHeightDescriptor);
    }
    if (originalInnerWidthDescriptor) {
      Object.defineProperty(window, 'innerWidth', originalInnerWidthDescriptor);
    }
    window.localStorage.clear();
    document.documentElement.style.removeProperty('--cnc-keyboard-height');
    delete document.documentElement.dataset.snowfall;
    delete (window as unknown as { AndroidBridge?: unknown }).AndroidBridge;
    delete (window as unknown as { __CNC_KEYBOARD_HEIGHT_DP__?: unknown }).__CNC_KEYBOARD_HEIGHT_DP__;
    setApiBaseUrl(null);
    setAuthToken(null);
    resetRecentEmojisForTest();
    resetChatStickerStateForTest();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('defaults snowfallEnabled to true, persists toggle changes in localStorage + NativeModules + DOM, and renders localized toggle in PreferencesCard', async () => {
    const bridgeCalls: Array<{ name: string; data: Record<string, unknown> }> = [];
    getNativeModulesHolder().NativeModules = {
      bridge: {
        call: vi.fn((name, data, cb) => {
          bridgeCalls.push({ name, data });
          cb?.({ ok: true });
        }),
      },
    };

    const snowfallEvents: boolean[] = [];
    const onSnowfallChanged = (evt: Event) => {
      snowfallEvents.push(Boolean((evt as CustomEvent<{ enabled?: boolean }>).detail?.enabled));
    };
    window.addEventListener('cnc-snowfall-changed', onSnowfallChanged);

    let observedEnabled = false;
    function SnowfallProbe() {
      const { snowfallEnabled } = useApp();
      observedEnabled = snowfallEnabled;
      return <LoginScreen />;
    }

    const firstRender = render(
      <AppProvider initialLocale="en">
        <SnowfallProbe />
      </AppProvider>,
    );

    expect(observedEnabled).toBe(true);
    expect(document.documentElement.dataset.snowfall).toBe('on');

    // Open AppearanceLanguageSheet from LoginScreen utility card
    fireEvent.tap(firstRender.container.querySelector('.account-palette-row')!);
    await waitFor(() => {
      expect(firstRender.getByText('Winter Snowfall')).toBeTruthy();
    });

    const snowfallRow = firstRender.container.querySelector('.account-snowfall-row')!;
    expect(snowfallRow).not.toBeNull();
    expect(snowfallRow.getAttribute('accessibility-traits')).toBe('selected');

    // Toggle snowfall OFF
    fireEvent.tap(snowfallRow);
    await waitFor(() => {
      expect(observedEnabled).toBe(false);
      expect(window.localStorage.getItem('codeandcafe_mobile_snowfallEnabled')).toBe('false');
      expect(document.documentElement.dataset.snowfall).toBe('off');
      expect(snowfallRow.getAttribute('accessibility-traits')).toBe('button');
    });
    expect(snowfallEvents).toEqual([false]);
    expect(
      bridgeCalls.some((call) => call.name === 'snowfall.set' && call.data.enabled === false),
    ).toBe(true);
    expect(
      bridgeCalls.some(
        (call) =>
          call.name === 'storage.set' &&
          call.data.key === 'snowfallEnabled' &&
          call.data.value === 'false',
      ),
    ).toBe(true);

    firstRender.unmount();

    // Remount AppProvider -> restores persisted OFF state from localStorage
    const secondRender = render(
      <AppProvider initialLocale="vi">
        <SnowfallProbe />
      </AppProvider>,
    );
    expect(observedEnabled).toBe(false);
    fireEvent.tap(secondRender.container.querySelector('.account-palette-row')!);
    await waitFor(() => {
      expect(secondRender.getByText('Tuyết rơi mùa đông')).toBeTruthy();
    });

    // Toggle back ON -> persists true
    fireEvent.tap(secondRender.container.querySelector('.account-snowfall-row')!);
    await waitFor(() => {
      expect(observedEnabled).toBe(true);
      expect(window.localStorage.getItem('codeandcafe_mobile_snowfallEnabled')).toBe('true');
      expect(document.documentElement.dataset.snowfall).toBe('on');
    });
    secondRender.unmount();

    // Japanese locale + snowflake NavIcon resolved hex color check
    const jaView = render(
      <AppProvider initialLocale="ja">
        <LoginScreen />
      </AppProvider>,
    );
    fireEvent.tap(jaView.container.querySelector('.account-palette-row')!);
    await waitFor(() => {
      expect(jaView.getByText('冬の降雪エフェクト')).toBeTruthy();
    });
    jaView.unmount();

    const iconView = render(
      <AppProvider initialTheme="light" initialLocale="en">
        <NavIcon name="snowflake" size={16} color="var(--accent-ink)" />
      </AppProvider>,
    );
    const svgUri = iconView.container.querySelector('image')?.getAttribute('src') ?? '';
    expect(svgUri.startsWith('data:image/svg+xml,')).toBe(true);
    const decodedSvg = decodeURIComponent(svgUri.slice('data:image/svg+xml,'.length));
    expect(decodedSvg).toContain('#0066cc');
    expect(decodedSvg).not.toContain('var(--');
    iconView.unmount();

    window.removeEventListener('cnc-snowfall-changed', onSnowfallChanged);
  });

  it('clamps keyboard tray height safely across phone, compact BubbleChat, and extreme values', () => {
    expect(clampKeyboardTrayHeight(null, 844)).toBe(DEFAULT_KEYBOARD_HEIGHT_PX);
    expect(clampKeyboardTrayHeight(318, 844)).toBe(318);
    expect(clampKeyboardTrayHeight(180, 844)).toBe(240);
    expect(clampKeyboardTrayHeight(520, 844)).toBe(420);
    // 50% viewport cap on compact BubbleChat window (560px -> 280px max)
    expect(clampKeyboardTrayHeight(340, 560)).toBe(280);
  });

  it('renders Emoji & Sticker tray INLINE below composer (not overlay), matches device keyboard height from AndroidBridge/CustomEvent/visualViewport, swaps smoothly with input focus, keeps tray open on emoji pick, and closes on sticker send', async () => {
    installMockChatFetch();

    const hideKeyboardSpy = vi.fn(() => true);
    const bridgeCalls: Array<{ name: string; data: Record<string, unknown> }> = [];
    getNativeModulesHolder().NativeModules = {
      bridge: {
        call: vi.fn((name, data, cb) => {
          bridgeCalls.push({ name, data });
          cb?.({ ok: true });
        }),
      },
    };
    (window as unknown as { AndroidBridge?: Record<string, unknown> }).AndroidBridge = {
      getKeyboardHeightDp: () => 332,
      hideKeyboard: hideKeyboardSpy,
      isKeyboardVisible: () => true,
    };

    const scrollToCalls: Array<{ selector: string; params?: Record<string, unknown> }> = [];
    const blurCalls: string[] = [];
    getLynxObj().createSelectorQuery = () => ({
      select: (selector: string) => ({
        invoke: (args: { method: string; params?: Record<string, unknown> }) => ({
          exec: () => {
            if (args.method === 'scrollTo') {
              scrollToCalls.push({ selector, params: args.params });
            } else if (args.method === 'blur') {
              blurCalls.push(selector);
            }
          },
        }),
      }),
    });

    const { container, getByText, unmount } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'chat', conversationId: CONV_ID }}>
        <SignedInChatHarness initialConversationId={CONV_ID} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Happy winter release!')).toBeTruthy();
    });

    const threadShell = container.querySelector('.chat-thread-shell')!;
    const headerEl = container.querySelector('.chat-thread-header')!;
    const scrollEl = container.querySelector('#chat-messages-scroll')!;
    const composerEl = container.querySelector('.chat-composer')!;
    const trayEl = container.querySelector('#chat-inline-emoji-tray')!;

    // Verify exact 4-child flex column order: Header -> Messages -> Composer -> Inline Tray
    const directChildren = Array.from(threadShell.children);
    expect(directChildren.indexOf(headerEl)).toBe(0);
    expect(directChildren.indexOf(scrollEl)).toBe(1);
    expect(directChildren.indexOf(composerEl)).toBe(2);
    expect(directChildren.indexOf(trayEl)).toBe(3);

    // Closed by default with height 0
    expect(trayEl.classList.contains('chat-inline-tray--closed')).toBe(true);
    expect(trayEl.getAttribute('style')).toContain('height:0px;');

    // Open Emoji tray -> hides soft keyboard, blurs input, opens inline at exact 332px, auto-scrolls to bottom
    scrollToCalls.length = 0;
    fireEvent.tap(container.querySelector('.chat-composer-emoji-btn')!);

    await waitFor(() => {
      expect(trayEl.classList.contains('chat-inline-tray--open')).toBe(true);
      expect(composerEl.classList.contains('chat-composer--tray-open')).toBe(true);
    });
    expect(container.querySelector('.chat-emoji-sheet-overlay')).toBeNull();
    expect(container.querySelector('.chat-sheet-backdrop')).toBeNull();
    expect(trayEl.getAttribute('style')).toContain('--cnc-keyboard-height:332px;');
    expect(trayEl.getAttribute('style')).toContain('calc(332px + max(var(--safe-bottom, 0px)');
    expect(hideKeyboardSpy).toHaveBeenCalledTimes(1);
    expect(
      bridgeCalls.some((c) => c.name === 'keyboard.hide' && c.data.keepCaretFocus === true),
    ).toBe(true);
    expect(blurCalls).not.toContain('#chat-message-input');
    expect(scrollToCalls.some((c) => c.selector === '#chat-messages-scroll')).toBe(true);

    // Live Kotlin CustomEvent 'cnc-keyboard-metrics' updates inline tray height and persists to localStorage
    act(() => {
      window.dispatchEvent(
        new window.CustomEvent(KEYBOARD_METRICS_EVENT, {
          detail: { heightDp: 348, visible: false, measured: true },
        }),
      );
    });
    await waitFor(() => {
      expect(trayEl.getAttribute('style')).toContain('--cnc-keyboard-height:348px;');
      expect(trayEl.getAttribute('style')).toContain('calc(348px + max(var(--safe-bottom, 0px)');
      expect(window.localStorage.getItem(KEYBOARD_HEIGHT_STORAGE_KEY)).toBe('348');
    });

    // Selecting an emoji inserts into input box AND keeps inline tray OPEN
    fireEvent.tap(getByText('😀'));
    const inputEl = container.querySelector('#chat-message-input')!;
    expect(inputEl.getAttribute('value')).toBe('😀');
    expect(trayEl.classList.contains('chat-inline-tray--open')).toBe(true);

    // Spurious focus events while composer tray is open must NOT close the tray
    triggerLynxFocus(inputEl);
    expect(trayEl.classList.contains('chat-inline-tray--open')).toBe(true);

    // Direct tap on composer input wrap closes inline tray smoothly (no double-stacking with soft keyboard)
    fireEvent.tap(container.querySelector('.chat-composer-input-wrap')!);
    await waitFor(() => {
      expect(trayEl.classList.contains('chat-inline-tray--closed')).toBe(true);
      expect(composerEl.classList.contains('chat-composer--tray-open')).toBe(false);
    });

    // Re-open, switch to Sticker tab, tap sticker -> sends immediately and closes inline tray
    fireEvent.tap(container.querySelector('.chat-composer-emoji-btn')!);
    await waitFor(() => {
      expect(trayEl.classList.contains('chat-inline-tray--open')).toBe(true);
    });
    fireEvent.tap(container.querySelector('.chat-sticker-tab-btn')!);
    await waitFor(() => {
      expect(getByText('Hi!')).toBeTruthy();
    });
    fireEvent.tap(getByText('Hi!'));
    await waitFor(() => {
      expect(trayEl.classList.contains('chat-inline-tray--closed')).toBe(true);
      expect(container.querySelectorAll('.chat-sticker-wrap')).toHaveLength(1);
    });
  });

  it('supports visualViewport delta fallback and BubbleChat mode when AndroidBridge is unavailable', async () => {
    installMockChatFetch();
    getLynxObj().__globalProps = {
      isBubble: true,
      initialConversationId: CONV_ID,
    };

    let vvHeight = 844;
    const vvListeners = new Set<() => void>();
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      writable: true,
      value: {
        get height() {
          return vvHeight;
        },
        addEventListener: (evt: string, fn: () => void) => {
          if (evt === 'resize') vvListeners.add(fn);
        },
        removeEventListener: (evt: string, fn: () => void) => {
          if (evt === 'resize') vvListeners.delete(fn);
        },
      },
    });

    const { container, getByText, unmount } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'chat', conversationId: CONV_ID }}>
        <SignedInChatHarness initialConversationId={CONV_ID} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Happy winter release!')).toBeTruthy();
    });

    const threadShell = container.querySelector('.chat-thread-shell')!;
    const trayEl = container.querySelector('#chat-inline-emoji-tray')!;
    // Unmeasured default is 300px
    expect(threadShell.getAttribute('style')).toContain(
      `--cnc-keyboard-height:${DEFAULT_KEYBOARD_HEIGHT_PX}px;`,
    );

    // Simulate soft keyboard opening via visualViewport shrink (844 -> 532 => 312px keyboard)
    vvHeight = 532;
    act(() => {
      for (const fn of Array.from(vvListeners)) {
        fn();
      }
    });

    await waitFor(() => {
      expect(threadShell.getAttribute('style')).toContain('--cnc-keyboard-height:312px;');
      expect(window.localStorage.getItem(KEYBOARD_HEIGHT_STORAGE_KEY)).toBe('312');
    });

    // Open tray in BubbleChat mode -> opens inline at measured 312px and closes via Android Back
    fireEvent.tap(container.querySelector('.chat-composer-emoji-btn')!);
    await waitFor(() => {
      expect(trayEl.classList.contains('chat-inline-tray--open')).toBe(true);
      expect(trayEl.getAttribute('style')).toContain('--cnc-keyboard-height:312px;');
    });

    const emitter = (
      getLynxObj().getJSModule as (name: string) => {
        emit?: (evt: string, args?: unknown[]) => void;
      }
    )('GlobalEventEmitter');
    act(() => {
      emitter.emit?.('androidBack', []);
    });
    await waitFor(() => {
      expect(trayEl.classList.contains('chat-inline-tray--closed')).toBe(true);
    });
  });

  it('verifies WinterSnowfallOverlay canvas invariants, host shell wiring, and zero em/en dashes across modified files', () => {
    const snowfallTsx = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell', 'src', 'winter', 'WinterSnowfallOverlay.tsx'),
      'utf8',
    );
    const snowfallCss = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell', 'src', 'winter', 'WinterSnowfallOverlay.css'),
      'utf8',
    );
    const sharedHostBridge = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell', 'src', 'shell', 'useLynxHostBridge.ts'),
      'utf8',
    );
    const shellTypesTs = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell', 'src', 'shell', 'shellTypes.ts'),
      'utf8',
    );
    const androidShellApp = `${fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell', 'src', 'App.tsx'),
      'utf8',
    )}\n${sharedHostBridge}\n${shellTypesTs}`;
    const webPreviewApp = `${fs.readFileSync(
      path.join(PROJECT_ROOT, 'web-preview', 'src', 'App.tsx'),
      'utf8',
    )}\n${sharedHostBridge}\n${shellTypesTs}`;
    const keyboardMetricsTs = fs.readFileSync(
      path.join(PROJECT_ROOT, 'src', 'lib', 'keyboardMetrics.ts'),
      'utf8',
    );
    const brandLogoTsx = fs.readFileSync(
      path.join(PROJECT_ROOT, 'src', 'components', 'BrandLogo.tsx'),
      'utf8',
    );
    const brandLogoScss = fs.readFileSync(
      path.join(PROJECT_ROOT, 'src', 'components', 'BrandLogo.scss'),
      'utf8',
    );
    const headerBarScss = fs.readFileSync(
      path.join(PROJECT_ROOT, 'src', 'components', 'HeaderBar.scss'),
      'utf8',
    );
    const authScreensScss = fs.readFileSync(
      path.join(PROJECT_ROOT, 'src', 'screens', 'AuthScreens.scss'),
      'utf8',
    );

    const winterSeasonTs = fs.readFileSync(
      path.join(PROJECT_ROOT, 'src', 'lib', 'winterSeason.ts'),
      'utf8',
    );
    const shellWinterSeasonTs = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell', 'src', 'winter', 'winterSeason.ts'),
      'utf8',
    );

    expect(snowfallCss).toContain('position: fixed;');
    expect(snowfallCss).toContain('z-index: 2;');
    expect(snowfallCss).toContain('.winter-snowfall-canvas--behind');
    expect(snowfallCss).toContain('pointer-events: none;');
    expect(snowfallTsx).toContain('MAX_DPR = 1.5');
    expect(snowfallTsx).toContain('MIN_FLAKES = 26');
    expect(snowfallTsx).toContain('MAX_FLAKES = 34');
    expect(snowfallTsx).toContain('SPRITE_SIZE = 64');
    expect(snowfallTsx).toContain('DRAW_SCALE = 2.25');
    expect(snowfallTsx).not.toContain('radius * 3.1');
    expect(snowfallTsx).toContain('CONTENT_ZONE_ALPHA_FACTOR = 0.78');
    expect(snowfallTsx).toContain('drawSixPointCrystalPaths');
    expect(snowfallTsx).toContain('document.hidden');
    expect(snowfallTsx).toContain('prefers-reduced-motion: reduce');
    expect(snowfallTsx).toContain('isWinterSnowSeason');
    expect(snowfallTsx).toContain("theme === 'dark'");
    expect(brandLogoScss).toContain('overflow: visible;');
    expect(headerBarScss).toContain('overflow: visible;');

    expect(androidShellApp).toContain('WinterSnowfallOverlay');
    expect(androidShellApp).toContain("case 'snowfall.set'");
    expect(androidShellApp).toContain("case 'keyboard.hide'");
    expect(androidShellApp).toContain("case 'keyboard.getMetrics'");
    expect(androidShellApp).toContain('cnc-keyboard-metrics');
    expect(androidShellApp).toContain('getKeyboardHeightDp');
    expect(androidShellApp).toContain('hideKeyboard');
    expect(androidShellApp).toContain('lastViewportWidthRef');
    expect(androidShellApp).toContain('isEditableElementFocused');

    expect(webPreviewApp).toContain('WinterSnowfallOverlay');
    expect(webPreviewApp).toContain("case 'snowfall.set'");
    expect(webPreviewApp).toContain("case 'keyboard.hide'");
    expect(webPreviewApp).toContain('lastViewportWidthRef');
    expect(webPreviewApp).toContain('isEditableElementFocused');

    // Zero em-dashes (\u2014) and zero en-dashes (\u2013) in all added/modified sources
    for (const [label, content] of [
      ['WinterSnowfallOverlay.tsx', snowfallTsx],
      ['WinterSnowfallOverlay.css', snowfallCss],
      ['keyboardMetrics.ts', keyboardMetricsTs],
      ['android-web-shell/src/App.tsx', androidShellApp],
      ['web-preview/src/App.tsx', webPreviewApp],
      ['BrandLogo.tsx', brandLogoTsx],
      ['BrandLogo.scss', brandLogoScss],
      ['HeaderBar.scss', headerBarScss],
      ['AuthScreens.scss', authScreensScss],
      ['winterSeason.ts', winterSeasonTs],
      ['android-web-shell/winterSeason.ts', shellWinterSeasonTs],
    ] as const) {
      expect(content, `Unexpected em/en dash in ${label}`).not.toMatch(/[\u2013\u2014]/);
    }
  });

  it('renders snow cap overlays on BrandLogo when snowfallEnabled is true and hides them when snowfallEnabled is false across header and auth variants', async () => {
    function BrandLogoToggleHarness() {
      const { toggleSnowfall } = useApp();
      return (
        <view>
          <view className="test-toggle-snow-btn" bindtap={toggleSnowfall} />
          <BrandLogo variant="header" />
          <BrandLogo variant="auth" showTagline />
          <BrandLogo variant="badge" />
        </view>
      );
    }

    const darkView = render(
      <AppProvider initialTheme="dark" initialLocale="en">
        <BrandLogoToggleHarness />
      </AppProvider>,
    );

    // Default snowfallEnabled === true -> snow caps visible on header, auth, and badge
    const headerCap = darkView.container.querySelector('.brand-logo-snow-cap--header');
    const authCap = darkView.container.querySelector('.brand-logo-snow-cap--auth');
    const badgeCap = darkView.container.querySelector('.brand-logo-snow-cap--badge');
    const headerWordmarkSnow = darkView.container.querySelector('.brand-logo-wordmark-snow--header');
    const authWordmarkSnow = darkView.container.querySelector('.brand-logo-wordmark-snow--auth');

    expect(headerCap).not.toBeNull();
    expect(authCap).not.toBeNull();
    expect(badgeCap).not.toBeNull();
    expect(headerWordmarkSnow).not.toBeNull();
    expect(authWordmarkSnow).not.toBeNull();

    expect(headerCap?.tagName.toLowerCase()).toBe('image');
    expect(headerCap?.getAttribute('src')?.startsWith('data:image/svg+xml;utf8,')).toBe(true);
    expect(headerWordmarkSnow?.tagName.toLowerCase()).toBe('image');
    expect(headerWordmarkSnow?.getAttribute('src')?.startsWith('data:image/svg+xml;utf8,')).toBe(true);

    // Toggle snowfallEnabled OFF -> hides all BrandLogo snow caps cleanly
    fireEvent.tap(darkView.container.querySelector('.test-toggle-snow-btn')!);
    await waitFor(() => {
      expect(darkView.container.querySelector('.brand-logo-snow-cap')).toBeNull();
      expect(darkView.container.querySelector('.brand-logo-wordmark-snow')).toBeNull();
    });

    // Toggle snowfallEnabled back ON -> restores snow caps
    fireEvent.tap(darkView.container.querySelector('.test-toggle-snow-btn')!);
    await waitFor(() => {
      expect(darkView.container.querySelector('.brand-logo-snow-cap--header')).not.toBeNull();
      expect(darkView.container.querySelector('.brand-logo-snow-cap--auth')).not.toBeNull();
      expect(darkView.container.querySelector('.brand-logo-wordmark-snow--header')).not.toBeNull();
      expect(darkView.container.querySelector('.brand-logo-wordmark-snow--auth')).not.toBeNull();
    });
    darkView.unmount();

    // Light theme uses crisp light frost outline and respects explicit winterSnow prop override
    const lightView = render(
      <AppProvider initialTheme="light" initialLocale="en">
        <BrandLogo variant="header" />
      </AppProvider>,
    );
    const lightCapSrc =
      lightView.container.querySelector('.brand-logo-snow-cap--header')?.getAttribute('src') ?? '';
    expect(lightCapSrc.startsWith('data:image/svg+xml;utf8,')).toBe(true);
    const decodedLightSvg = decodeURIComponent(lightCapSrc.slice('data:image/svg+xml;utf8,'.length));
    expect(decodedLightSvg).toContain('#88B0D8');
    lightView.unmount();

    const overrideOffView = render(
      <AppProvider initialTheme="dark" initialLocale="en">
        <BrandLogo variant="header" winterSnow={false} />
        <BrandLogo variant="auth" winterSnow={false} />
      </AppProvider>,
    );
    expect(overrideOffView.container.querySelector('.brand-logo-snow-cap')).toBeNull();
    expect(overrideOffView.container.querySelector('.brand-logo-wordmark-snow')).toBeNull();
    overrideOffView.unmount();
  });

  it('survives IME shrink-before-metrics race without clobbering tray height, and resets baseline on orientation change without persisting bogus keyboard height', async () => {
    installMockChatFetch();

    (window as unknown as { AndroidBridge?: Record<string, unknown> }).AndroidBridge = {
      getKeyboardHeightDp: () => 310,
      hideKeyboard: vi.fn(() => true),
      isKeyboardVisible: () => false,
    };

    const { container, getByText, unmount } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'chat', conversationId: CONV_ID }}>
        <SignedInChatHarness initialConversationId={CONV_ID} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Happy winter release!')).toBeTruthy();
    });

    const threadShell = container.querySelector('.chat-thread-shell')!;
    const trayEl = container.querySelector('#chat-inline-emoji-tray')!;

    // 1. Initial resting portrait layout (390x844)
    const restingLayoutEvt = createEvent('bindEvent:layoutchange', threadShell, {});
    Object.assign(restingLayoutEvt, { detail: { width: 390, height: 844 } });
    act(() => {
      threadShell.dispatchEvent(restingLayoutEvt);
    });

    // 2. IME opens on Android and fires layoutchange (390x496) BEFORE keyboardMetricsChanged arrives!
    const imeShrinkEvt = createEvent('bindEvent:layoutchange', threadShell, {});
    Object.assign(imeShrinkEvt, { detail: { width: 390, height: 496 } });
    act(() => {
      threadShell.dispatchEvent(imeShrinkEvt);
    });

    // Opening inline tray right now MUST keep full 310px height (NOT shrink to 496*0.5 = 248px!)
    fireEvent.tap(container.querySelector('.chat-composer-emoji-btn')!);
    await waitFor(() => {
      expect(trayEl.classList.contains('chat-inline-tray--open')).toBe(true);
      expect(trayEl.getAttribute('style')).toContain('--cnc-keyboard-height:310px;');
      expect(trayEl.getAttribute('style')).toContain('calc(310px + max(var(--safe-bottom, 0px)');
    });

    // 3. Also verify imeInsetsChanged preserves full height baseline and syncs imeVisible
    const emitter = (
      getLynxObj().getJSModule as (name: string) => {
        emit?: (evt: string, args?: unknown[]) => void;
      }
    )('GlobalEventEmitter');
    act(() => {
      emitter.emit?.('imeInsetsChanged', [
        {
          imeBottom: 310,
          imeVisible: true,
          viewportHeight: 496,
          previousViewportHeight: 844,
          shrunk: true,
        },
      ]);
    });
    expect(trayEl.getAttribute('style')).toContain('--cnc-keyboard-height:310px;');

    unmount();

    // 4. Now test orientation change & unfocused desktop resize in fallback (non-AndroidBridge) mode
    delete (window as unknown as { AndroidBridge?: unknown }).AndroidBridge;
    window.localStorage.clear();

    let vvHeight = 844;
    let vvWidth = 390;
    const vvListeners = new Set<() => void>();
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      writable: true,
      value: {
        get height() {
          return vvHeight;
        },
        get width() {
          return vvWidth;
        },
        addEventListener: (evt: string, fn: () => void) => {
          if (evt === 'resize') vvListeners.add(fn);
        },
        removeEventListener: (evt: string, fn: () => void) => {
          if (evt === 'resize') vvListeners.delete(fn);
        },
      },
    });

    const fallbackRender = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'chat', conversationId: CONV_ID }}>
        <SignedInChatHarness initialConversationId={CONV_ID} />
      </AppProvider>,
    );
    await waitFor(() => {
      expect(fallbackRender.container.querySelector('#chat-inline-emoji-tray')).not.toBeNull();
    });

    const fbShell = fallbackRender.container.querySelector('.chat-thread-shell')!;
    const fbTray = fallbackRender.container.querySelector('#chat-inline-emoji-tray')!;

    // Plain desktop vertical window resize (innerHeight & vvHeight both drop 844 -> 540, no focused input)
    // MUST NOT poison localStorage with a bogus 304px keyboard height!
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 540 });
    vvHeight = 540;
    act(() => {
      for (const fn of Array.from(vvListeners)) {
        fn();
      }
      window.dispatchEvent(new window.Event('resize'));
    });
    expect(window.localStorage.getItem(KEYBOARD_HEIGHT_STORAGE_KEY)).toBeNull();

    // Restore portrait 390x844, then rotate portrait (390x844) -> landscape (844x390)
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    vvHeight = 844;
    vvWidth = 390;
    act(() => {
      for (const fn of Array.from(vvListeners)) {
        fn();
      }
    });

    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 390 });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 844 });
    vvHeight = 390;
    vvWidth = 844;
    act(() => {
      for (const fn of Array.from(vvListeners)) {
        fn();
      }
      window.dispatchEvent(new window.Event('resize'));
    });

    // Rotation must NOT persist a bogus 454px keyboard height into localStorage
    expect(window.localStorage.getItem(KEYBOARD_HEIGHT_STORAGE_KEY)).toBeNull();
    // And resting viewport height is updated to 390px -> 50% clamp caps tray safely at 195px in landscape!
    expect(fbShell.getAttribute('style')).toContain('--cnc-keyboard-height:195px;');

    fireEvent.tap(fallbackRender.container.querySelector('.chat-composer-emoji-btn')!);
    await waitFor(() => {
      expect(fbTray.classList.contains('chat-inline-tray--open')).toBe(true);
      expect(fbTray.getAttribute('style')).toContain('--cnc-keyboard-height:195px;');
    });

    fallbackRender.unmount();
  });

  it('activates annual winter snowfall strictly from Dec 10 through Jan 6 every year and hides snow + toggle outside season without overwriting user preference', () => {
    expect(WINTER_SNOW_START_MONTH).toBe(12);
    expect(WINTER_SNOW_START_DAY).toBe(10);
    expect(WINTER_SNOW_END_MONTH).toBe(1);
    expect(WINTER_SNOW_END_DAY).toBe(6);

    const cases: Array<[Date, boolean]> = [
      [new Date(2026, 11, 9, 23, 59, 59), false],
      [new Date(2026, 11, 10, 0, 0, 0), true],
      [new Date(2026, 11, 26, 12, 0, 0), true],
      [new Date(2026, 11, 31, 23, 59, 59), true],
      [new Date(2027, 0, 1, 0, 0, 0), true],
      [new Date(2027, 0, 6, 23, 59, 59), true],
      [new Date(2027, 0, 7, 0, 0, 0), false],
      [new Date(2027, 6, 15, 12, 0, 0), false],
      [new Date(2027, 11, 10, 0, 0, 0), true],
      [new Date(2028, 0, 6, 23, 59, 59), true],
      [new Date(2028, 0, 7, 0, 0, 0), false],
    ];

    for (const [date, expected] of cases) {
      expect(isWinterSnowSeason(date), date.toISOString()).toBe(expected);
      expect(isShellWinterSnowSeason(date), date.toISOString()).toBe(expected);
    }

    expect(isWinterSnowSeason(new Date('invalid'))).toBe(false);
    expect(isShellWinterSnowSeason(new Date('invalid'))).toBe(false);

    const midnightDelay = msUntilNextLocalMidnight(new Date(2026, 11, 9, 23, 59, 50));
    expect(midnightDelay).toBe(11_000);
    expect(shellMsUntilNextLocalMidnight(new Date(2026, 11, 9, 23, 59, 50))).toBe(11_000);

    // Move system date outside the annual window (Jan 7, 2027) with persisted preference = true
    window.localStorage.setItem('codeandcafe_mobile_snowfallEnabled', 'true');
    vi.setSystemTime(new Date(2027, 0, 7, 8, 30, 0));

    let observedInSeason = true;
    let observedPref = false;
    function OffSeasonProbe() {
      const { isWinterSeason, snowfallEnabled } = useApp();
      observedInSeason = isWinterSeason;
      observedPref = snowfallEnabled;
      return (
        <view>
          <BrandLogo variant="header" />
          <LoginScreen />
        </view>
      );
    }

    const offSeasonView = render(
      <AppProvider initialLocale="en">
        <OffSeasonProbe />
      </AppProvider>,
    );

    expect(observedInSeason).toBe(false);
    expect(observedPref).toBe(true);
    expect(document.documentElement.dataset.snowfall).toBe('off');
    fireEvent.tap(offSeasonView.container.querySelector('.account-palette-row')!);
    expect(offSeasonView.container.querySelector('.account-sheet-overlay')).not.toBeNull();
    expect(offSeasonView.container.querySelector('.account-snowfall-row')).toBeNull();
    expect(offSeasonView.container.querySelector('.brand-logo-snow-cap')).toBeNull();
    expect(offSeasonView.container.querySelector('.brand-logo-wordmark-snow')).toBeNull();
    // User preference stays preserved for next December 10!
    expect(window.localStorage.getItem('codeandcafe_mobile_snowfallEnabled')).toBe('true');
    offSeasonView.unmount();

    // Move system date into next year's Dec 10 window -> snow + logo caps + toggle automatically return!
    vi.setSystemTime(new Date(2027, 11, 10, 0, 5, 0));
    const nextSeasonView = render(
      <AppProvider initialLocale="en">
        <OffSeasonProbe />
      </AppProvider>,
    );

    expect(observedInSeason).toBe(true);
    expect(observedPref).toBe(true);
    expect(document.documentElement.dataset.snowfall).toBe('on');
    fireEvent.tap(nextSeasonView.container.querySelector('.account-palette-row')!);
    expect(nextSeasonView.container.querySelector('.account-snowfall-row')).not.toBeNull();
    expect(nextSeasonView.container.querySelector('.brand-logo-snow-cap--header')).not.toBeNull();
    expect(nextSeasonView.container.querySelector('.brand-logo-wordmark-snow--header')).not.toBeNull();
    nextSeasonView.unmount();
  });
});
