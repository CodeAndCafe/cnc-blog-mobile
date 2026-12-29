import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../App';
import { setApiBaseUrl, setAuthToken } from '../api/client';
import { useApp } from '../store/AppContext';
import {
  parseActiveBubbleIdsPayload,
  sortConversationsForBubblePicker,
  useChatBubble,
} from '../store/ChatBubbleContext';
import {
  DEFAULT_CHAT_BUBBLE_PREFERENCES,
  DEFAULT_NATIVE_CHAT_BUBBLE_STATUS,
  type ChatBubbleContextValue,
  type IChatConversation,
  type IChatMessage,
  type IPostItem,
  type IUserProfile,
  type NativeChatBubbleStatus,
  type OpenNativeBubbleResult,
} from '../types/models';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const SRC_DIR = path.join(PROJECT_ROOT, 'src');

const SELF_USER_ID = '550e8400-e29b-41d4-a716-446655440011';
const PEER_USER_ID = '550e8400-e29b-41d4-a716-446655440022';
const CONV_DIRECT_ID = 'c0c0b001-0001-4000-8000-000000000101';
const CONV_SECOND_ID = 'c0c0b002-0002-4000-8000-000000000102';

const MOCK_SELF_PROFILE: IUserProfile = {
  id: SELF_USER_ID,
  username: 'hieulm',
  fullName: 'Hiếu Lương Minh',
  email: 'hieulm@cnc.dev',
};

const MOCK_POST: IPostItem = {
  id: 'post-bubble-1',
  _id: 'post-bubble-1',
  title: 'Kiến trúc Liquid Glass trên Lynx',
  description: 'Trải nghiệm đọc bài viết mượt mà kết hợp bong bóng chat Android 11+.',
  content: '<p>Nội dung kỹ thuật chi tiết cho kiểm thử Android Native Bubbles.</p>',
  image: '',
  categories: ['Architecture'],
  slug: 'kien-truc-liquid-glass-tren-lynx',
  createdAt: '2026-12-13T08:00:00.000Z',
  author: 'Hiếu Lương Minh',
};

function makeDirectConversation(overrides: Partial<IChatConversation> = {}): IChatConversation {
  return {
    id: CONV_DIRECT_ID,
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
    unreadCount: 1,
    lastMessagePreview: 'Chào Hiếu, xem giúp mình PR nhé',
    lastMessageSenderId: PEER_USER_ID,
    lastMessageAt: '2026-12-13T08:10:00.000Z',
    createdAt: '2026-12-13T08:00:00.000Z',
    updatedAt: '2026-12-13T08:10:00.000Z',
    ...overrides,
  };
}

function makeMessage(overrides: Partial<IChatMessage> = {}): IChatMessage {
  return {
    id: 'msg-peer-1',
    conversationId: CONV_DIRECT_ID,
    sender: {
      id: PEER_USER_ID,
      username: 'minhnguyen',
      fullName: 'Minh Nguyễn',
      avatarUrl: '',
    },
    content: 'Chào Hiếu, xem giúp mình PR nhé',
    sharedPost: null,
    createdAt: '2026-12-13T08:10:00.000Z',
    ...overrides,
  };
}

function readProjectFile(...segments: string[]): string {
  return fs.readFileSync(path.join(PROJECT_ROOT, ...segments), 'utf8');
}

function collectFilesRecursive(dir: string, predicate?: (filePath: string) => boolean): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) {
    return results;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'assets') {
        continue;
      }
      results.push(...collectFilesRecursive(fullPath, predicate));
    } else if (!predicate || predicate(fullPath)) {
      results.push(fullPath);
    }
  }
  return results;
}

function flattenLocaleKeys(obj: Record<string, unknown>, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(out, flattenLocaleKeys(v as Record<string, unknown>, full));
    } else {
      out[full] = String(v ?? '');
    }
  }
  return out;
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

interface MockGlobalEmitter {
  addListener: (eventName: string, fn: (...args: unknown[]) => void) => void;
  removeListener: (eventName: string, fn: (...args: unknown[]) => void) => void;
  emit: (eventName: string, ...args: unknown[]) => void;
}

function createMockGlobalEmitter(): MockGlobalEmitter {
  const map = new Map<string, Set<(...args: unknown[]) => void>>();
  return {
    addListener(eventName, fn) {
      const set = map.get(eventName) ?? new Set();
      set.add(fn);
      map.set(eventName, set);
    },
    removeListener(eventName, fn) {
      map.get(eventName)?.delete(fn);
    },
    emit(eventName, ...args) {
      const set = map.get(eventName);
      if (!set) return;
      for (const fn of Array.from(set)) {
        fn(...args);
      }
    },
  };
}

const DEFAULT_STATUS: NativeChatBubbleStatus = {
  bubblesSupported: false,
  notificationsEnabled: false,
  bubblesAllowed: false,
  bubblePreference: 'none',
  globalBubblesEnabled: false,
  permissionGranted: false,
  serviceRunning: false,
};

describe('1. Android 11+ Native Bubbles Static Contracts, Zero Overlay Guardrails & 3-Locale i18n Parity', () => {
  it('defines exact 7-field NativeChatBubbleStatus and default preferences without overlay fields', () => {
    expect(DEFAULT_CHAT_BUBBLE_PREFERENCES).toEqual({
      systemBubbleEnabled: true,
      selectedConversationIds: [],
    });
    expect(DEFAULT_NATIVE_CHAT_BUBBLE_STATUS).toEqual({
      bubblesSupported: false,
      notificationsEnabled: false,
      bubblesAllowed: false,
      bubblePreference: 'none',
      globalBubblesEnabled: false,
      permissionGranted: false,
      serviceRunning: false,
    });
    expect(Object.keys(DEFAULT_NATIVE_CHAT_BUBBLE_STATUS).sort()).toEqual([
      'bubblePreference',
      'bubblesAllowed',
      'bubblesSupported',
      'globalBubblesEnabled',
      'notificationsEnabled',
      'permissionGranted',
      'serviceRunning',
    ]);
  });

  it('completely removes ChatHeadOverlayService, ChatBubbleOverlay, and all SYSTEM_ALERT_WINDOW / overlay symbols', () => {
    expect(fs.existsSync(path.join(SRC_DIR, 'components', 'ChatBubbleOverlay.tsx'))).toBe(false);
    expect(fs.existsSync(path.join(SRC_DIR, 'components', 'ChatBubbleOverlay.scss'))).toBe(false);
    expect(
      fs.existsSync(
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
          'ChatHeadOverlayService.kt',
        ),
      ),
    ).toBe(false);

    const bannedTokens = [
      'SYSTEM_ALERT_WINDOW',
      'ChatHeadOverlayService',
      'ChatBubbleOverlay',
      'canDrawOverlays',
      'TYPE_APPLICATION_OVERLAY',
      'overlaySupported',
      'overlayPermissionGranted',
      'requestOverlayPermission',
      'popOutChatHead',
      'getChatBubbleStatusJson',
      'FloatingBubble',
      'minimizeThreadToBubble',
      'settingsToggleInApp',
      'settingsToggleAutoPop',
      'chat-bubble-overlay',
      'chat-bubble-head',
      'chat-bubble-window',
      'chat-bubble-dismiss-zone',
      'chat-thread-minimize-btn',
    ];

    const scanRoots = [
      SRC_DIR,
      path.join(PROJECT_ROOT, 'android-web-shell', 'src'),
      path.join(PROJECT_ROOT, 'web-preview', 'src'),
      path.join(PROJECT_ROOT, 'android', 'app', 'src', 'main'),
    ];

    const sourceFiles = scanRoots.flatMap((dir) =>
      collectFilesRecursive(
        dir,
        (filePath) =>
          /\.(ts|tsx|scss|json|kt|xml)$/.test(filePath) &&
          !filePath.includes(`${path.sep}__tests__${path.sep}`),
      ),
    );
    expect(sourceFiles.length).toBeGreaterThan(30);

    for (const filePath of sourceFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      for (const token of bannedTokens) {
        expect(
          content,
          `Disallowed legacy/overlay token "${token}" in ${path.relative(PROJECT_ROOT, filePath)}`,
        ).not.toContain(token);
      }
    }
  });

  it('registers chatBubblePrefs in ALL 4 storage allowlists (models.ts, SecurePrefsVault.kt, android-web-shell, web-preview)', () => {
    const modelsTs = readProjectFile('src', 'types', 'models.ts');
    const vaultKt = readProjectFile(
      'android',
      'app',
      'src',
      'main',
      'java',
      'com',
      'codeandcafe',
      'blog',
      'SecurePrefsVault.kt',
    );
    const sharedHostBridge = readProjectFile('android-web-shell', 'src', 'shell', 'useLynxHostBridge.ts');
    const shellTypes = readProjectFile('android-web-shell', 'src', 'shell', 'shellTypes.ts');
    const androidShell = `${readProjectFile('android-web-shell', 'src', 'App.tsx')}\n${sharedHostBridge}\n${shellTypes}`;
    const webPreview = `${readProjectFile('web-preview', 'src', 'App.tsx')}\n${sharedHostBridge}\n${shellTypes}`;

    expect(modelsTs).toContain("'chatBubblePrefs'");
    expect(vaultKt).toContain('KEY_CHAT_BUBBLE_PREFS = "chatBubblePrefs"');
    expect(vaultKt).toContain('KEY_CHAT_BUBBLE_PREFS,');
    expect(androidShell).toContain("'chatBubblePrefs'");
    expect(webPreview).toContain("'chatBubblePrefs'");
  });

  it('maintains 100% 3-locale i18n key parity for chatBubble.* and zero em/en dashes in vi.json', () => {
    const expectedChatBubbleKeys = [
      'title',
      'openBubbleAction',
      'closeBubbleAction',
      'openInMainApp',
      'closeWindow',
      'settingsTitle',
      'settingsSubtitle',
      'settingsToggleSystem',
      'settingsManageChatsTitle',
      'settingsManageChatsSub',
      'settingsManageChatsSelectedSub',
      'settingsPickSelectedBtn',
      'systemStatusActive',
      'systemStatusReady',
      'systemStatusNeedsSetup',
      'stepNotificationsLabel',
      'stepAndroidBubblesLabel',
      'statusGranted',
      'statusNeeded',
      'statusEnabled',
      'statusDisabled',
      'preferenceAll',
      'preferenceSelected',
      'preferenceNone',
      'preferenceGlobalDisabled',
      'grantNotificationPermissionBtn',
      'openBubbleSettingsBtn',
      'androidOnlyNotice',
      'openBubbleSuccess',
      'openBubbleReplacedOldest',
      'closeBubbleSuccess',
      'openBubbleNeedsNotification',
      'openBubbleNeedsSetting',
      'managerTitle',
      'managerOpenAction',
      'managerMaxHint',
      'managerActiveSummary',
      'managerNoActiveHint',
      'managerCloseAll',
      'managerClosedAllFeedback',
      'managerSearchPlaceholder',
      'managerFilterAll',
      'managerFilterDirect',
      'managerFilterGroup',
      'managerSelectedHint',
      'managerEmptyList',
      'managerOpenBtn',
      'managerStatusOpen',
      'managerAutoPopOnAction',
      'managerAutoPopOffAction',
    ];

    const viJson = JSON.parse(readProjectFile('src', 'locales', 'vi.json')) as Record<
      string,
      unknown
    >;
    const enJson = JSON.parse(readProjectFile('src', 'locales', 'en.json')) as Record<
      string,
      unknown
    >;
    const jaJson = JSON.parse(readProjectFile('src', 'locales', 'ja.json')) as Record<
      string,
      unknown
    >;

    const viFlat = flattenLocaleKeys(viJson);
    const enFlat = flattenLocaleKeys(enJson);
    const jaFlat = flattenLocaleKeys(jaJson);

    const viKeys = Object.keys(viFlat).sort();
    const enKeys = Object.keys(enFlat).sort();
    const jaKeys = Object.keys(jaFlat).sort();

    expect(viKeys).toEqual(enKeys);
    expect(viKeys).toEqual(jaKeys);

    const viBubbleKeys = Object.keys((viJson.chatBubble ?? {}) as Record<string, unknown>).sort();
    const enBubbleKeys = Object.keys((enJson.chatBubble ?? {}) as Record<string, unknown>).sort();
    const jaBubbleKeys = Object.keys((jaJson.chatBubble ?? {}) as Record<string, unknown>).sort();

    expect(viBubbleKeys).toEqual([...expectedChatBubbleKeys].sort());
    expect(enBubbleKeys).toEqual(viBubbleKeys);
    expect(jaBubbleKeys).toEqual(viBubbleKeys);

    for (const [key, value] of Object.entries(viFlat)) {
      expect(value.trim().length, `Empty Vietnamese locale string at ${key}`).toBeGreaterThan(0);
      expect(value, `Disallowed em/en dash in vi.json key ${key}`).not.toMatch(/[\u2013\u2014]/);
    }
  });

  it('enforces Android 11+ Native Bubbles Manifest, Service, Manager, Activity, WebViewHost & 8-method Bridge contracts', () => {
    const manifest = readProjectFile('android', 'app', 'src', 'main', 'AndroidManifest.xml');
    const themesXml = readProjectFile(
      'android',
      'app',
      'src',
      'main',
      'res',
      'values',
      'themes.xml',
    );
    const serviceKt = readProjectFile(
      'android',
      'app',
      'src',
      'main',
      'java',
      'com',
      'codeandcafe',
      'blog',
      'ChatBubbleSseService.kt',
    );
    const managerKt = readProjectFile(
      'android',
      'app',
      'src',
      'main',
      'java',
      'com',
      'codeandcafe',
      'blog',
      'ChatBubbleManager.kt',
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
    const bubbleActivityKt = readProjectFile(
      'android',
      'app',
      'src',
      'main',
      'java',
      'com',
      'codeandcafe',
      'blog',
      'BubbleChatActivity.kt',
    );
    const webViewHostKt = readProjectFile(
      'android',
      'app',
      'src',
      'main',
      'java',
      'com',
      'codeandcafe',
      'blog',
      'MobileWebViewHost.kt',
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
    const insetsControllerKt = readProjectFile(
      'android',
      'app',
      'src',
      'main',
      'java',
      'com',
      'codeandcafe',
      'blog',
      'WebViewInsetsController.kt',
    );
    const sharedHostBridge = readProjectFile('android-web-shell', 'src', 'shell', 'useLynxHostBridge.ts');
    const androidShell = `${readProjectFile('android-web-shell', 'src', 'App.tsx')}\n${sharedHostBridge}`;
    const webPreview = `${readProjectFile('web-preview', 'src', 'App.tsx')}\n${sharedHostBridge}`;

    // Manifest permissions & components (ZERO SYSTEM_ALERT_WINDOW)
    expect(manifest).not.toContain('SYSTEM_ALERT_WINDOW');
    expect(manifest).toContain('android.permission.POST_NOTIFICATIONS');
    expect(manifest).toContain('android.permission.FOREGROUND_SERVICE');
    expect(manifest).toContain('android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING');
    expect(manifest).toContain('android:name=".ChatBubbleSseService"');
    expect(manifest).toContain('android:foregroundServiceType="remoteMessaging"');
    expect(manifest).toContain('android:name=".BubbleChatActivity"');
    expect(manifest).toContain('android:allowEmbedded="true"');
    expect(manifest).toContain('android:resizeableActivity="true"');
    expect(manifest).toContain('android:documentLaunchMode="always"');
    expect(manifest).toContain('android:excludeFromRecents="true"');
    expect(manifest).toContain('android:exported="false"');
    expect(manifest).toContain('android:windowSoftInputMode="adjustResize"');
    expect(manifest).toContain('android:theme="@style/Theme.CodeAndCafe"');

    // Theme cleanly uses Theme.CodeAndCafe only
    expect(themesXml).toContain('Theme.CodeAndCafe');
    expect(themesXml).not.toContain('FloatingBubble');

    // Slim background SSE service
    expect(serviceKt).toContain('FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING');
    expect(serviceKt).toContain('NotificationManager.IMPORTANCE_MIN');
    expect(serviceKt).toContain('/api/chat/stream?token=');
    expect(serviceKt).toContain('optNonNullString');
    expect(serviceKt).toContain('shouldPostBackgroundBubble');
    expect(serviceKt).toContain('activeBubbleConversationId');
    expect(serviceKt).toContain('ACTION_STOP_AND_CLEAR');

    // Android 11+ Native Bubbles manager requirements
    expect(managerKt).toContain('NotificationManager.IMPORTANCE_HIGH');
    expect(managerKt).toContain('setAllowBubbles(true)');
    expect(managerKt).toContain('ShortcutManagerCompat.pushDynamicShortcut');
    expect(managerKt).toContain('setLongLived(true)');
    expect(managerKt).toContain('PendingIntent.FLAG_MUTABLE');
    expect(managerKt).toContain('Build.VERSION_CODES.S');
    expect(managerKt).toContain('Build.VERSION_CODES.TIRAMISU');
    expect(managerKt).toContain('Manifest.permission.POST_NOTIFICATIONS');
    expect(managerKt).toContain('NotificationCompat.MessagingStyle');
    expect(managerKt).toContain('shouldAutoExpandBubble');
    expect(managerKt).toContain('clearMessageHistory');
    for (const statusField of [
      'bubblesSupported',
      'notificationsEnabled',
      'bubblesAllowed',
      'bubblePreference',
      'globalBubblesEnabled',
      'permissionGranted',
      'serviceRunning',
    ]) {
      expect(managerKt).toContain(`\\"${statusField}\\"`);
    }

    // Shared WebViewInsetsController + MainActivity keep WindowInsetsAnimationCompat & bidirectional bubble/chat close hooks
    expect(`${mainActivityKt}\n${insetsControllerKt}`).toContain('WindowInsetsAnimationCompat');
    expect(mainActivityKt).toContain('notifyBubbleOpened');
    expect(bubbleActivityKt).toContain('finishAllActive');
    expect(bubbleActivityKt).toContain('MainActivity.notifyBubbleOpened');
    expect(webViewHostKt).not.toContain('moveTaskToBack');
    expect(webViewHostKt).toContain('activity.finish()');
    expect(webViewHostKt).toContain('dispatchCloseChatThread');
    expect(webViewHostKt).toContain('dismissAllBubbles');

    // AndroidBridge bubble methods aligned across AndroidBridge.kt, android-web-shell, and web-preview
    for (const methodName of [
      'getBubbleStatus',
      'getActiveBubbleIds',
      'requestNotificationPermission',
      'openBubbleSettings',
      'setSystemBubbleEnabled',
      'showChatBubble',
      'syncBubbleMetadata',
      'dismissChatBubble',
      'openConversationInMainApp',
      'closeBubble',
    ]) {
      expect(bridgeKt, `Missing AndroidBridge method ${methodName}`).toContain(`fun ${methodName}(`);
      expect(androidShell, `Missing AndroidBridge call ${methodName} in android-web-shell`).toContain(
        methodName,
      );
    }

    for (const lynxBridgeMethod of [
      'chat.getBubbleStatus',
      'chat.getActiveBubbleIds',
      'chat.requestNotificationPermission',
      'chat.openBubbleSettings',
      'chat.setSystemBubbleEnabled',
      'chat.showBubble',
      'chat.syncBubbleMetadata',
      'chat.dismissBubble',
      'chat.openInMainApp',
      'chat.closeBubble',
    ]) {
      expect(androidShell, `Missing ${lynxBridgeMethod} in android-web-shell`).toContain(
        `'${lynxBridgeMethod}'`,
      );
      expect(webPreview, `Missing ${lynxBridgeMethod} in web-preview`).toContain(
        `'${lynxBridgeMethod}'`,
      );
    }

    // Zero WebView.pauseTimers() calls anywhere in Kotlin sources
    for (const kt of [serviceKt, managerKt, mainActivityKt, bubbleActivityKt, webViewHostKt]) {
      const stripped = kt.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      expect(stripped).not.toContain('pauseTimers(');
    }
  });
});

describe('2. Android 11+ Native Bubbles Runtime Flows, Branching & UI Verification', () => {
  const originalFetch = globalThis.fetch;
  const originalEventSource = (globalThis as unknown as { EventSource?: unknown }).EventSource;

  const getLynxObj = () =>
    ((globalThis as unknown as { lynx?: Record<string, unknown> }).lynx ??
      ((globalThis as unknown as { lynx?: Record<string, unknown> }).lynx = {}));
  const getNativeModulesObj = () =>
    globalThis as unknown as { NativeModules?: Record<string, unknown> };

  let prevGlobalProps: unknown;
  let prevGetJSModule: unknown;
  let prevGlobalEventEmitter: unknown;
  let prevNativeModules: Record<string, unknown> | undefined;

  let conversationsState: IChatConversation[] = [];
  let messagesByConv: Record<string, IChatMessage[]> = {};
  let bridgeCalls: Array<{ name: string; data: Record<string, unknown> }> = [];
  let emitter: MockGlobalEmitter;

  function installBridge(
    overrides?: (name: string, data: Record<string, unknown>) => unknown,
  ): void {
    bridgeCalls = [];
    getNativeModulesObj().NativeModules = {
      bridge: {
        call: (
          name: string,
          data: Record<string, unknown>,
          cb?: (...args: unknown[]) => void,
        ) => {
          bridgeCalls.push({ name, data });
          const custom = overrides?.(name, data);
          if (custom !== undefined) {
            cb?.(custom);
            return;
          }
          if (name === 'chat.getBubbleStatus') {
            cb?.({ ...DEFAULT_STATUS });
            return;
          }
          cb?.({ ok: true });
        },
      },
    };
  }

  function installMockFetch(): void {
    globalThis.fetch = vi
      .fn()
      .mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = (init?.method ?? 'GET').toUpperCase();

        if (url.includes('/api/posts?')) {
          return new Response(
            JSON.stringify({
              posts: [MOCK_POST],
              totalPosts: 1,
              totalPage: 1,
              currentPage: 1,
            }),
            { status: 200 },
          );
        }
        if (url.includes(`/api/posts/${MOCK_POST.slug}`)) {
          return new Response(JSON.stringify(MOCK_POST), { status: 200 });
        }
        if (url.includes('/api/comments/')) {
          return new Response(JSON.stringify({ comments: [] }), { status: 200 });
        }
        if (url.includes('/api/categories/')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (url.includes('/api/users/profile')) {
          return new Response(JSON.stringify(MOCK_SELF_PROFILE), { status: 200 });
        }
        if (url.includes('/api/me/cv')) {
          return new Response(JSON.stringify({ user: MOCK_SELF_PROFILE, posts: [] }), {
            status: 200,
          });
        }
        if (url.includes('/api/posts/me')) {
          return new Response(JSON.stringify({ posts: [] }), { status: 200 });
        }
        if (url.includes('/api/notifications')) {
          return new Response(JSON.stringify({ notifications: [], unreadCount: 0 }), {
            status: 200,
          });
        }
        if (url.includes('/api/chat/conversations?')) {
          const totalUnread = conversationsState.reduce((acc, c) => acc + (c.unreadCount || 0), 0);
          return new Response(
            JSON.stringify({ totalUnread, conversations: conversationsState }),
            { status: 200 },
          );
        }

        const readMatch = url.match(/\/api\/chat\/conversations\/([^/?]+)\/read/);
        if (readMatch && method === 'POST') {
          const convId = decodeURIComponent(readMatch[1]);
          conversationsState = conversationsState.map((c) =>
            c.id === convId ? { ...c, unreadCount: 0 } : c,
          );
          const totalUnread = conversationsState.reduce((acc, c) => acc + (c.unreadCount || 0), 0);
          return new Response(
            JSON.stringify({ conversationId: convId, unreadCount: 0, totalUnread }),
            { status: 200 },
          );
        }

        const msgMatch = url.match(/\/api\/chat\/conversations\/([^/?]+)\/messages/);
        if (msgMatch) {
          const convId = decodeURIComponent(msgMatch[1]);
          const conv =
            conversationsState.find((c) => c.id === convId) ??
            makeDirectConversation({ id: convId });
          return new Response(
            JSON.stringify({
              conversation: conv,
              messages: messagesByConv[convId] ?? [],
            }),
            { status: 200 },
          );
        }

        return new Response('{}', { status: 200 });
      }) as unknown as typeof fetch;
  }

  beforeEach(() => {
    const lynxObj = getLynxObj();
    prevGlobalProps = lynxObj.__globalProps;
    prevGetJSModule = lynxObj.getJSModule;
    prevGlobalEventEmitter = lynxObj.GlobalEventEmitter;
    prevNativeModules = getNativeModulesObj().NativeModules;

    MockEventSource.instances = [];
    (globalThis as unknown as { EventSource?: unknown }).EventSource = MockEventSource;

    emitter = createMockGlobalEmitter();
    lynxObj.getJSModule = (name: string) => (name === 'GlobalEventEmitter' ? emitter : undefined);
    lynxObj.GlobalEventEmitter = emitter;

    setApiBaseUrl('http://localhost:3001');
    setAuthToken(null);
    window.localStorage?.clear?.();

    conversationsState = [makeDirectConversation()];
    messagesByConv = {
      [CONV_DIRECT_ID]: [makeMessage()],
    };
    installBridge();
    installMockFetch();

    window.history?.replaceState?.(null, '', '/');
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
    (globalThis as unknown as { EventSource?: unknown }).EventSource = originalEventSource;

    const lynxObj = getLynxObj();
    lynxObj.__globalProps = prevGlobalProps;
    lynxObj.getJSModule = prevGetJSModule;
    lynxObj.GlobalEventEmitter = prevGlobalEventEmitter;
    getNativeModulesObj().NativeModules = prevNativeModules;

    window.localStorage?.clear?.();
    setApiBaseUrl(null);
    setAuthToken(null);
    vi.restoreAllMocks();
  });

  it('mounts ZERO in-app floating bubble overlay on Home, Post Detail, or incoming peer SSE messages', async () => {
    getLynxObj().__globalProps = {
      apiBaseUrl: 'http://localhost:3001',
      token: 'jwt-no-inapp-bubble',
      userId: SELF_USER_ID,
      locale: 'vi',
      bubblesSupported: true,
      notificationsEnabled: true,
      bubblesAllowed: true,
      bubblePreference: 'all',
      permissionGranted: true,
      serviceRunning: true,
    };

    const { container, getAllByText, getByText } = render(<App />);

    await waitFor(() => {
      expect(getByText(MOCK_POST.title)).toBeTruthy();
      expect(MockEventSource.instances.some((es) => es.url.includes('/api/chat/stream'))).toBe(
        true,
      );
    });

    const assertZeroInAppOverlays = () => {
      expect(container.querySelector('.chat-bubble-overlay')).toBeNull();
      expect(container.querySelector('.chat-bubble-head')).toBeNull();
      expect(container.querySelector('.chat-bubble-window')).toBeNull();
      expect(container.querySelector('.chat-bubble-preview-pill')).toBeNull();
      expect(container.querySelector('.chat-bubble-dismiss-zone')).toBeNull();
    };

    assertZeroInAppOverlays();

    const chatStream = MockEventSource.instances.find((es) => es.url.includes('/api/chat/stream'))!;
    const peerMsg = makeMessage({
      id: 'msg-peer-sse-home',
      content: 'Tin nhắn mới không tạo bong bóng trong app',
      createdAt: '2026-12-13T08:16:00.000Z',
    });
    act(() => {
      chatStream.emit('chat', {
        kind: 'message_created',
        totalUnread: 2,
        conversation: makeDirectConversation({
          unreadCount: 2,
          lastMessagePreview: peerMsg.content,
          lastMessageSenderId: PEER_USER_ID,
          lastMessageAt: peerMsg.createdAt,
        }),
        message: peerMsg,
        conversationId: CONV_DIRECT_ID,
      });
    });

    assertZeroInAppOverlays();

    fireEvent.tap(getByText(MOCK_POST.title));
    await waitFor(() => {
      expect(container.querySelector('.header-back-btn')).not.toBeNull();
    });

    act(() => {
      chatStream.emit('chat', {
        kind: 'message_created',
        totalUnread: 3,
        conversation: makeDirectConversation({
          unreadCount: 3,
          lastMessagePreview: 'Đang đọc bài viết nè',
        }),
        message: makeMessage({ id: 'msg-peer-sse-detail', content: 'Đang đọc bài viết nè' }),
        conversationId: CONV_DIRECT_ID,
      });
    });

    assertZeroInAppOverlays();
  });

  it('exercises ChatBubbleContext openNativeBubble branching (unsupported / needs_notification_permission / needs_bubble_setting / opened), bubbleStatusChanged, and all 8 bridge methods', async () => {
    let showBubbleShouldSucceed = true;
    let currentBridgeStatus: NativeChatBubbleStatus = { ...DEFAULT_STATUS };

    installBridge((name, data) => {
      if (name === 'chat.getBubbleStatus') return { ...currentBridgeStatus };
      if (name === 'chat.setSystemBubbleEnabled') {
        return { enabled: Boolean(data.enabled), status: { ...currentBridgeStatus } };
      }
      if (name === 'chat.requestNotificationPermission') return { requested: true };
      if (name === 'chat.openBubbleSettings') return { opened: true };
      if (name === 'chat.showBubble') return { shown: showBubbleShouldSucceed };
      if (name === 'chat.dismissBubble') return { dismissed: true };
      if (name === 'chat.openInMainApp') return { opened: true };
      if (name === 'chat.closeBubble') return { closed: true };
      return { ok: true };
    });

    getLynxObj().__globalProps = {
      apiBaseUrl: 'http://localhost:3001',
      token: 'jwt-context-branching',
      userId: SELF_USER_ID,
      locale: 'vi',
      bubblesSupported: false,
      notificationsEnabled: false,
      bubblesAllowed: false,
      bubblePreference: 'none',
      permissionGranted: false,
      systemBubbleEnabled: true,
      serviceRunning: false,
    };

    let capturedCtx: ChatBubbleContextValue | null = null;
    const { AppProvider } = await import('../store/AppContext');
    const { ChatBubbleProvider } = await import('../store/ChatBubbleContext');

    function Probe() {
      capturedCtx = useChatBubble();
      useApp();
      return <view className="probe-ready" />;
    }

    render(
      <AppProvider>
        <ChatBubbleProvider>
          <Probe />
        </ChatBubbleProvider>
      </AppProvider>,
    );

    await waitFor(() => {
      expect(capturedCtx).not.toBeNull();
      expect(capturedCtx?.nativeBubbleStatus).toEqual(DEFAULT_STATUS);
    });

    // Background service sync MUST NOT run when bubblesSupported is false
    expect(bridgeCalls.some((c) => c.name === 'chat.setSystemBubbleEnabled')).toBe(false);

    // Branch 1: unsupported (bubblesSupported: false) and blank conversationId
    let result: OpenNativeBubbleResult | null = null;
    await act(async () => {
      result = await capturedCtx!.openNativeBubble(CONV_DIRECT_ID);
    });
    expect(result).toBe('unsupported');
    expect(bridgeCalls.some((c) => c.name === 'chat.requestNotificationPermission')).toBe(false);
    expect(bridgeCalls.some((c) => c.name === 'chat.openBubbleSettings')).toBe(false);
    expect(bridgeCalls.some((c) => c.name === 'chat.showBubble')).toBe(false);

    await act(async () => {
      result = await capturedCtx!.openNativeBubble('   ');
    });
    expect(result).toBe('unsupported');

    // Branch 2: Android 11+ supported, missing notification permission -> needs_notification_permission
    currentBridgeStatus = {
      bubblesSupported: true,
      notificationsEnabled: false,
      bubblesAllowed: false,
      bubblePreference: 'none',
      globalBubblesEnabled: true,
      permissionGranted: false,
      serviceRunning: false,
    };
    act(() => {
      emitter.emit('bubbleStatusChanged', { ...currentBridgeStatus });
    });

    await waitFor(() => {
      expect(capturedCtx?.nativeBubbleStatus.bubblesSupported).toBe(true);
      // Login + bubblesSupported=true + systemBubbleEnabled=true syncs background SSE service
      expect(
        bridgeCalls.some(
          (c) => c.name === 'chat.setSystemBubbleEnabled' && c.data.enabled === true,
        ),
      ).toBe(true);
    });

    await act(async () => {
      result = await capturedCtx!.openNativeBubble(CONV_DIRECT_ID);
    });
    expect(result).toBe('needs_notification_permission');
    expect(bridgeCalls.some((c) => c.name === 'chat.requestNotificationPermission')).toBe(true);
    expect(bridgeCalls.some((c) => c.name === 'chat.openBubbleSettings')).toBe(false);
    expect(bridgeCalls.some((c) => c.name === 'chat.showBubble')).toBe(false);

    // Branch 3: Notifications granted, but Android Bubbles turned off -> needs_bubble_setting
    currentBridgeStatus = {
      bubblesSupported: true,
      notificationsEnabled: true,
      bubblesAllowed: false,
      bubblePreference: 'none',
      globalBubblesEnabled: true,
      permissionGranted: true,
      serviceRunning: false,
    };
    act(() => {
      emitter.emit('bubbleStatusChanged', { ...currentBridgeStatus });
    });

    await waitFor(() => {
      expect(capturedCtx?.nativeBubbleStatus.notificationsEnabled).toBe(true);
      expect(capturedCtx?.nativeBubbleStatus.permissionGranted).toBe(true);
      expect(capturedCtx?.nativeBubbleStatus.bubblesAllowed).toBe(false);
    });

    await act(async () => {
      result = await capturedCtx!.openNativeBubble(CONV_DIRECT_ID);
    });
    expect(result).toBe('needs_bubble_setting');
    expect(bridgeCalls.some((c) => c.name === 'chat.openBubbleSettings')).toBe(true);
    expect(bridgeCalls.some((c) => c.name === 'chat.showBubble')).toBe(false);

    // Branch 3b: Live status updated natively to enabled (without emitting event first!) ->
    // openNativeBubble MUST refresh live status from AndroidBridge and open directly instead of bouncing to Settings!
    bridgeCalls = [];
    currentBridgeStatus = {
      bubblesSupported: true,
      notificationsEnabled: true,
      bubblesAllowed: true,
      bubblePreference: 'all',
      globalBubblesEnabled: true,
      permissionGranted: true,
      serviceRunning: true,
    };
    await act(async () => {
      result = await capturedCtx!.openNativeBubble(CONV_DIRECT_ID);
    });
    expect(result).toBe('opened');
    expect(bridgeCalls.some((c) => c.name === 'chat.getBubbleStatus')).toBe(true);
    expect(bridgeCalls.some((c) => c.name === 'chat.openBubbleSettings')).toBe(false);

    // Branch 3c: App preference is 'all' even when OEM globalBubblesEnabled is false ->
    // posts bubble directly instead of trapping user in Settings redirect loop!
    bridgeCalls = [];
    currentBridgeStatus = {
      bubblesSupported: true,
      notificationsEnabled: true,
      bubblesAllowed: false,
      bubblePreference: 'all',
      globalBubblesEnabled: false,
      permissionGranted: true,
      serviceRunning: true,
    };
    await act(async () => {
      result = await capturedCtx!.openNativeBubble(CONV_DIRECT_ID);
    });
    expect(result).toBe('opened');
    expect(bridgeCalls.some((c) => c.name === 'chat.openBubbleSettings')).toBe(false);
    expect(bridgeCalls.some((c) => c.name === 'chat.showBubble')).toBe(true);

    // Branch 4: Fully enabled -> calls chat.showBubble with conversation metadata & autoExpand: true -> opened
    bridgeCalls = [];
    currentBridgeStatus = {
      bubblesSupported: true,
      notificationsEnabled: true,
      bubblesAllowed: true,
      bubblePreference: 'all',
      globalBubblesEnabled: true,
      permissionGranted: true,
      serviceRunning: true,
    };
    act(() => {
      emitter.emit('bubbleStatusChanged', { ...currentBridgeStatus });
    });

    await waitFor(() => {
      expect(capturedCtx?.nativeBubbleStatus.bubblesAllowed).toBe(true);
      expect(capturedCtx?.nativeBubbleStatus.bubblePreference).toBe('all');
      expect(capturedCtx?.nativeBubbleStatus.serviceRunning).toBe(true);
    });

    await act(async () => {
      result = await capturedCtx!.openNativeBubble(CONV_DIRECT_ID);
    });
    expect(result).toBe('opened');

    const showCall = bridgeCalls.find((c) => c.name === 'chat.showBubble');
    expect(showCall).toBeDefined();
    expect(showCall?.data.conversationId).toBe(CONV_DIRECT_ID);
    expect(showCall?.data.title).toBe('Minh Nguyễn');
    expect(showCall?.data.senderName).toBe('Minh Nguyễn');
    expect(showCall?.data.messageText).toBe('Chào Hiếu, xem giúp mình PR nhé');
    expect(showCall?.data.isGroup).toBe(false);
    expect(showCall?.data.autoExpand).toBe(true);
    expect(showCall?.data.unreadCount).toBe(1);
    expect(typeof showCall?.data.timestampMs).toBe('number');

    // Branch 5: Native showBubble returns false -> gracefully returns needs_bubble_setting
    showBubbleShouldSucceed = false;
    await act(async () => {
      result = await capturedCtx!.openNativeBubble(CONV_DIRECT_ID);
    });
    expect(result).toBe('needs_bubble_setting');
    showBubbleShouldSucceed = true;

    // Refresh + remaining bridge actions
    currentBridgeStatus = {
      ...currentBridgeStatus,
      bubblePreference: 'selected',
    };
    await act(async () => {
      const refreshed = await capturedCtx!.refreshNativeBubbleStatus();
      expect(refreshed.bubblePreference).toBe('selected');
      expect(await capturedCtx!.setSystemBubbleEnabled(false)).toBe(true);
      expect(await capturedCtx!.requestNativeNotificationPermission()).toBe(true);
      expect(await capturedCtx!.openNativeBubbleSettings()).toBe(true);
      expect(await capturedCtx!.dismissSystemBubble(CONV_DIRECT_ID)).toBe(true);
      expect(await capturedCtx!.openConversationInMainApp(CONV_DIRECT_ID)).toBe(true);
      expect(await capturedCtx!.closeSystemBubbleWindow()).toBe(true);
    });

    expect(
      bridgeCalls.some(
        (c) => c.name === 'chat.setSystemBubbleEnabled' && c.data.enabled === false,
      ),
    ).toBe(true);
    expect(
      bridgeCalls.some(
        (c) =>
          c.name === 'storage.set' &&
          c.data.key === 'chatBubblePrefs' &&
          c.data.value ===
            JSON.stringify({ systemBubbleEnabled: false, selectedConversationIds: [] }),
      ),
    ).toBe(true);
    expect(
      bridgeCalls.some(
        (c) => c.name === 'chat.dismissBubble' && c.data.conversationId === CONV_DIRECT_ID,
      ),
    ).toBe(true);
    expect(
      bridgeCalls.some(
        (c) => c.name === 'chat.openInMainApp' && c.data.conversationId === CONV_DIRECT_ID,
      ),
    ).toBe(true);
    expect(bridgeCalls.some((c) => c.name === 'chat.closeBubble')).toBe(true);
  });

  it('shows ChatScreen Native Bubble button ONLY on Android 11+ and displays inline notices for each branch', async () => {
    let liveStatus: NativeChatBubbleStatus = {
      bubblesSupported: true,
      notificationsEnabled: false,
      bubblesAllowed: false,
      bubblePreference: 'none',
      globalBubblesEnabled: true,
      permissionGranted: false,
      serviceRunning: false,
    };

    installBridge((name) => {
      if (name === 'chat.getBubbleStatus') return { ...liveStatus };
      if (name === 'chat.requestNotificationPermission') return { requested: true };
      if (name === 'chat.openBubbleSettings') return { opened: true };
      if (name === 'chat.showBubble') return { shown: true };
      return { ok: true };
    });

    getLynxObj().__globalProps = {
      apiBaseUrl: 'http://localhost:3001',
      token: 'jwt-chatscreen-android',
      userId: SELF_USER_ID,
      locale: 'vi',
      ...liveStatus,
      systemBubbleEnabled: true,
    };

    const { container, getAllByText, getByText } = render(<App />);

    await waitFor(() => {
      expect(getByText('Tin nhắn')).toBeTruthy();
    });

    fireEvent.tap(getByText('Tin nhắn'));
    await waitFor(() => {
      expect(getByText('Minh Nguyễn')).toBeTruthy();
    });

    fireEvent.tap(getByText('Minh Nguyễn'));
    await waitFor(() => {
      expect(container.querySelector('.chat-thread-more-btn')).not.toBeNull();
      expect(container.querySelector('.chat-thread-minimize-btn')).toBeNull();
      // Opening a chat thread in main app dismisses ONLY that conversation's bubble (preserving other active bubbles)
      expect(
        bridgeCalls.some(
          (c) => c.name === 'chat.dismissBubble' && c.data.conversationId === CONV_DIRECT_ID,
        ),
      ).toBe(true);
    });

    // Open More popover -> shows Android Native Bubble action on Android 11+
    fireEvent.tap(container.querySelector('.chat-thread-more-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.chat-thread-bubble-btn')).not.toBeNull();
    });

    // 1. Tap before notification permission -> inline notification notice (thread stays open)
    fireEvent.tap(container.querySelector('.chat-thread-bubble-btn')!);
    await waitFor(() => {
      expect(bridgeCalls.some((c) => c.name === 'chat.requestNotificationPermission')).toBe(true);
      expect(container.textContent).toContain('Hãy cho phép thông báo rồi thử lại.');
      expect(container.querySelector('.chat-thread-shell')).not.toBeNull();
    });

    // 2. Grant notifications, bubbles still disabled -> inline Android Settings notice (thread stays open)
    liveStatus = {
      bubblesSupported: true,
      notificationsEnabled: true,
      bubblesAllowed: false,
      bubblePreference: 'none',
      globalBubblesEnabled: true,
      permissionGranted: true,
      serviceRunning: false,
    };
    act(() => {
      emitter.emit('bubbleStatusChanged', { ...liveStatus });
    });

    fireEvent.tap(container.querySelector('.chat-thread-more-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.chat-thread-bubble-btn')).not.toBeNull();
    });
    fireEvent.tap(container.querySelector('.chat-thread-bubble-btn')!);
    await waitFor(() => {
      expect(bridgeCalls.some((c) => c.name === 'chat.openBubbleSettings')).toBe(true);
      expect(container.textContent).toContain(
        'Hãy bật Bong bóng trong Cài đặt Android rồi thử lại.',
      );
      expect(container.querySelector('.chat-thread-shell')).not.toBeNull();
    });

    // 3. Open Chat Info sheet via More popover -> offers Android Native Bubble action
    fireEvent.tap(container.querySelector('.chat-thread-more-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.chat-thread-info-btn')).not.toBeNull();
    });
    fireEvent.tap(container.querySelector('.chat-thread-info-btn')!);
    await waitFor(() => {
      expect(getByText('Mở bong bóng chat')).toBeTruthy();
      expect(container.textContent).not.toContain('Thu nhỏ');
    });
    fireEvent.tap(container.querySelector('.chat-sheet-close-btn')!);

    // 4. Enable Android Bubbles -> dispatches chat.showBubble, closes open chat thread, and does NOT dismiss the newly opened bubble
    liveStatus = {
      bubblesSupported: true,
      notificationsEnabled: true,
      bubblesAllowed: true,
      bubblePreference: 'all',
      globalBubblesEnabled: true,
      permissionGranted: true,
      serviceRunning: true,
    };
    act(() => {
      emitter.emit('bubbleStatusChanged', { ...liveStatus });
    });

    bridgeCalls = [];
    fireEvent.tap(container.querySelector('.chat-thread-more-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.chat-thread-bubble-btn')).not.toBeNull();
    });
    fireEvent.tap(container.querySelector('.chat-thread-bubble-btn')!);
    await waitFor(() => {
      const showCall = bridgeCalls.find((c) => c.name === 'chat.showBubble');
      expect(showCall).toBeDefined();
      expect(showCall?.data.conversationId).toBe(CONV_DIRECT_ID);
      expect(container.querySelector('.chat-thread-shell')).toBeNull();
      expect(container.textContent).toContain('Đã mở bong bóng chat.');
    });
    expect(bridgeCalls.some((c) => c.name === 'chat.dismissBubble')).toBe(false);

    // 5. Re-open chat thread in main app -> dismisses ONLY that conversation's bubble; native closeChatThread closes the thread
    bridgeCalls = [];
    fireEvent.tap(getByText('Minh Nguyễn'));
    await waitFor(() => {
      expect(container.querySelector('.chat-thread-shell')).not.toBeNull();
      expect(
        bridgeCalls.some(
          (c) => c.name === 'chat.dismissBubble' && c.data.conversationId === CONV_DIRECT_ID,
        ),
      ).toBe(true);
    });

    act(() => {
      emitter.emit('closeChatThread');
    });
    await waitFor(() => {
      expect(container.querySelector('.chat-thread-shell')).toBeNull();
    });
  });

  it('Android OS Bubble window mode (?bubble=1&conversationId=...) hides HeaderBar & BottomTabBar and wires openInMainApp + closeBubble', async () => {
    window.history?.replaceState?.(
      null,
      '',
      `/?bubble=1&conversationId=${encodeURIComponent(CONV_DIRECT_ID)}`,
    );
    installBridge((name) => {
      if (name === 'chat.getBubbleStatus') {
        return {
          bubblesSupported: true,
          notificationsEnabled: true,
          bubblesAllowed: true,
          bubblePreference: 'all',
          permissionGranted: true,
          serviceRunning: true,
        };
      }
      if (name === 'chat.openInMainApp') return { opened: true };
      if (name === 'chat.closeBubble') return { closed: true };
      return { ok: true };
    });

    getLynxObj().__globalProps = {
      apiBaseUrl: 'http://localhost:3001',
      token: 'jwt-os-bubble-window',
      userId: SELF_USER_ID,
      locale: 'vi',
      bubblesSupported: true,
      notificationsEnabled: true,
      bubblesAllowed: true,
      bubblePreference: 'all',
      permissionGranted: true,
      serviceRunning: true,
    };

    const { container } = render(<App />);

    await waitFor(() => {
      const shell = container.querySelector('.app-shell');
      expect(shell?.classList.contains('app-shell--bubble')).toBe(true);
      expect(container.querySelector('.header-bar')).toBeNull();
      expect(container.querySelector('.bottom-tab-bar')).toBeNull();
      expect(container.querySelector('.chat-bubble-open-app-btn')).not.toBeNull();
      expect(container.querySelector('.chat-bubble-close-btn')).not.toBeNull();
      expect(container.querySelector('.chat-thread-bubble-btn')).toBeNull();
      expect(container.querySelector('.chat-bubble-overlay')).toBeNull();
    });

    // Bubble mode MUST NOT re-sync background service
    expect(bridgeCalls.some((c) => c.name === 'chat.setSystemBubbleEnabled')).toBe(false);

    // At the root of Bubble mode, nav.canGoBack MUST be false so Android Back collapses the bubble
    // cleanly, and even a dispatched androidBack MUST NEVER navigate to Home/Blog!
    await waitFor(() => {
      const navBackCalls = bridgeCalls.filter((c) => c.name === 'nav.canGoBack');
      expect(navBackCalls.length).toBeGreaterThan(0);
      expect(navBackCalls[navBackCalls.length - 1]?.data.canGoBack).toBe(false);
    });

    act(() => {
      emitter.emit('androidBack');
    });
    await waitFor(() => {
      expect(container.querySelector('.chat-thread-shell')).not.toBeNull();
      expect(container.querySelector('.home-hero')).toBeNull();
    });

    // Opening Chat Info sheet inside Bubble mode enables nav.canGoBack; Back closes ONLY the sheet
    fireEvent.tap(container.querySelector('.chat-thread-identity')!);
    await waitFor(() => {
      expect(container.querySelector('.chat-sheet-close-btn')).not.toBeNull();
      const navBackCalls = bridgeCalls.filter((c) => c.name === 'nav.canGoBack');
      expect(navBackCalls[navBackCalls.length - 1]?.data.canGoBack).toBe(true);
    });

    act(() => {
      emitter.emit('androidBack');
    });
    await waitFor(() => {
      expect(container.querySelector('.chat-sheet-close-btn')).toBeNull();
      expect(container.querySelector('.chat-thread-shell')).not.toBeNull();
      const navBackCalls = bridgeCalls.filter((c) => c.name === 'nav.canGoBack');
      expect(navBackCalls[navBackCalls.length - 1]?.data.canGoBack).toBe(false);
    });

    fireEvent.tap(container.querySelector('.chat-bubble-open-app-btn')!);
    fireEvent.tap(container.querySelector('.chat-bubble-close-btn')!);

    await waitFor(() => {
      expect(
        bridgeCalls.some(
          (c) => c.name === 'chat.openInMainApp' && c.data.conversationId === CONV_DIRECT_ID,
        ),
      ).toBe(true);
      expect(bridgeCalls.some((c) => c.name === 'chat.closeBubble')).toBe(true);
    });
  });

  it('ProfileScreen Android 11+ card renders 2-step Native Bubbles setup (zero overlay buttons) and reacts to bubbleStatusChanged', async () => {
    installBridge((name, data) => {
      if (name === 'chat.getBubbleStatus') {
        return {
          bubblesSupported: true,
          notificationsEnabled: false,
          bubblesAllowed: false,
          bubblePreference: 'none',
          globalBubblesEnabled: true,
          permissionGranted: false,
          serviceRunning: false,
        };
      }
      if (name === 'chat.requestNotificationPermission') return { requested: true };
      if (name === 'chat.openBubbleSettings') return { opened: true };
      if (name === 'chat.setSystemBubbleEnabled') return { enabled: Boolean(data.enabled) };
      return { ok: true };
    });

    getLynxObj().__globalProps = {
      apiBaseUrl: 'http://localhost:3001',
      token: 'jwt-profile-android-bubbles',
      userId: SELF_USER_ID,
      locale: 'vi',
      bubblesSupported: true,
      notificationsEnabled: false,
      bubblesAllowed: false,
      bubblePreference: 'none',
      permissionGranted: false,
      systemBubbleEnabled: true,
      serviceRunning: false,
    };

    const { container, getAllByText, getByText } = render(<App />);

    await waitFor(() => {
      expect(getByText('Tài khoản')).toBeTruthy();
    });
    fireEvent.tap(getByText('Tài khoản'));

    await waitFor(() => {
      expect(container.querySelector('.profile-bubble-card')).not.toBeNull();
      expect(getByText('Bong bóng chat Android')).toBeTruthy();
      expect(getByText('Cần thiết lập')).toBeTruthy();
    });

    // Open ChatBubblesSheet via summary row
    fireEvent.tap(container.querySelector('.profile-bubble-summary-row')!);

    await waitFor(() => {
      expect(getByText('Bật bong bóng tin nhắn khi ở ngoài app')).toBeTruthy();
      expect(getByText('Bước 1: Quyền thông báo')).toBeTruthy();
      expect(getByText('Cần cấp')).toBeTruthy();
      expect(getByText('Cấp quyền thông báo')).toBeTruthy();
      expect(getByText('Bước 2: Bong bóng hệ thống Android')).toBeTruthy();
      expect(getByText('Đang tắt')).toBeTruthy();
      expect(getByText('Chưa bật Bong bóng trong Cài đặt Android')).toBeTruthy();
      expect(getByText('Mở cài đặt Bong bóng')).toBeTruthy();
    });

    // Zero Display-over-other-apps / overlay UI and exactly 1 switch row
    expect(container.querySelectorAll('.profile-bubble-toggle-row').length).toBe(1);
    expect(container.textContent).not.toContain('Hiển thị trên ứng dụng khác');
    expect(container.textContent).not.toContain('Cấp quyền hiển thị nổi');

    // Toggle master switch off -> persists chatBubblePrefs & calls chat.setSystemBubbleEnabled(false)
    fireEvent.tap(getByText('Bật bong bóng tin nhắn khi ở ngoài app'));

    await waitFor(() => {
      expect(
        bridgeCalls.some(
          (c) => c.name === 'chat.setSystemBubbleEnabled' && c.data.enabled === false,
        ),
      ).toBe(true);
      const storageWrites = bridgeCalls.filter(
        (c) => c.name === 'storage.set' && c.data.key === 'chatBubblePrefs',
      );
      expect(storageWrites.length).toBeGreaterThan(0);
      expect(JSON.parse(String(storageWrites[storageWrites.length - 1].data.value))).toEqual({
        systemBubbleEnabled: false,
        selectedConversationIds: [],
      });
    });

    // Toggle back on
    fireEvent.tap(getByText('Bật bong bóng tin nhắn khi ở ngoài app'));

    // Tap Step 1 & Step 2 buttons
    fireEvent.tap(getByText('Cấp quyền thông báo'));
    fireEvent.tap(getByText('Mở cài đặt Bong bóng'));

    await waitFor(() => {
      expect(bridgeCalls.some((c) => c.name === 'chat.requestNotificationPermission')).toBe(true);
      expect(bridgeCalls.some((c) => c.name === 'chat.openBubbleSettings')).toBe(true);
    });

    // Transition to device-wide Bubbles disabled while app preference is 'all'
    act(() => {
      emitter.emit('bubbleStatusChanged', {
        bubblesSupported: true,
        notificationsEnabled: true,
        bubblesAllowed: false,
        bubblePreference: 'all',
        globalBubblesEnabled: false,
        permissionGranted: true,
        serviceRunning: false,
      });
    });

    await waitFor(() => {
      expect(
        getByText(
          'Cài đặt Bong bóng chung của điện thoại đang tắt. Hãy bật Bong bóng trong Cài đặt -> Thông báo của máy.',
        ),
      ).toBeTruthy();
    });

    // Transition via live 'bubbleStatusChanged' to Ready (selected conversations, service not yet active)
    act(() => {
      emitter.emit('bubbleStatusChanged', {
        bubblesSupported: true,
        notificationsEnabled: true,
        bubblesAllowed: true,
        bubblePreference: 'selected',
        globalBubblesEnabled: true,
        permissionGranted: true,
        serviceRunning: false,
      });
    });

    await waitFor(() => {
      expect(getAllByText('Sẵn sàng').length).toBeGreaterThanOrEqual(2);
      expect(
        container.querySelector('.profile-bubble-summary-row .profile-bubble-status-text')
          ?.textContent,
      ).toBe('Sẵn sàng');
      expect(
        container.querySelector('.profile-bubble-sheet-content .profile-bubble-status-text')
          ?.textContent,
      ).toBe('Sẵn sàng');
      expect(getByText('Đã cấp')).toBeTruthy();
      expect(getByText('Đã bật')).toBeTruthy();
      expect(getByText('Đang cho phép các cuộc trò chuyện đã chọn')).toBeTruthy();
      expect(container.textContent).not.toContain('Cấp quyền thông báo');
      // Settings button stays accessible even when enabled
      expect(getByText('Mở cài đặt Bong bóng')).toBeTruthy();
    });

    // Transition to Active (all conversations + service running)
    act(() => {
      emitter.emit('bubbleStatusChanged', {
        bubblesSupported: true,
        notificationsEnabled: true,
        bubblesAllowed: true,
        bubblePreference: 'all',
        globalBubblesEnabled: true,
        permissionGranted: true,
        serviceRunning: true,
      });
    });

    await waitFor(() => {
      const sheetStatusText = container.querySelector(
        '.profile-bubble-sheet-content .profile-bubble-status-row .profile-bubble-status-text',
      );
      expect(sheetStatusText?.textContent).toBe('Đang hoạt động');
      expect(getByText('Đang cho phép tất cả cuộc trò chuyện')).toBeTruthy();
    });
  });

  it('ProfileScreen shows compact Android 11+ notice on non-Android, hides ChatScreen bubble button, and keeps chatBubblePrefs on logout', async () => {
    const conv2 = makeDirectConversation({
      id: CONV_SECOND_ID,
      title: 'Lan Trần',
      peerUser: { id: 'peer-2', username: 'lantran', fullName: 'Lan Trần', avatarUrl: '' },
    });
    conversationsState = [makeDirectConversation(), conv2];

    getLynxObj().__globalProps = {
      apiBaseUrl: 'http://localhost:3001',
      token: 'jwt-web-preview-profile',
      userId: SELF_USER_ID,
      locale: 'vi',
      bubblesSupported: false,
      notificationsEnabled: false,
      bubblesAllowed: false,
      bubblePreference: 'none',
      permissionGranted: false,
      serviceRunning: false,
    };

    const { container, getAllByText, getByText } = render(<App />);

    await waitFor(() => {
      expect(getByText('Tài khoản')).toBeTruthy();
    });
    fireEvent.tap(getByText('Tài khoản'));

    await waitFor(() => {
      expect(container.querySelector('.profile-bubble-card')).not.toBeNull();
      expect(container.querySelector('.profile-bubble-notice-pill')).not.toBeNull();
      expect(
        getByText('Chỉ hỗ trợ trên Android 11 trở lên (Android Native Bubbles).'),
      ).toBeTruthy();
      expect(container.querySelectorAll('.profile-bubble-toggle-row').length).toBe(0);
      expect(container.querySelectorAll('.profile-bubble-perm-row').length).toBe(0);
      expect(container.textContent).not.toContain('Cấp quyền thông báo');
      expect(container.textContent).not.toContain('Mở cài đặt Bong bóng');
    });

    // Native openConversation event jumps straight into target thread (NO bubble button on non-Android)
    act(() => {
      emitter.emit('openConversation', [{ conversationId: CONV_SECOND_ID }]);
    });

    await waitFor(() => {
      expect(container.querySelector('.chat-thread-shell')).not.toBeNull();
      expect(container.querySelector('.chat-thread-title')?.textContent).toBe('Lan Trần');
      expect(container.querySelector('.chat-thread-bubble-btn')).toBeNull();
    });

    // More popover and Chat Info sheet also hide bubble button on non-Android
    fireEvent.tap(container.querySelector('.chat-thread-more-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.chat-thread-info-btn')).not.toBeNull();
      expect(container.querySelector('.chat-thread-bubble-btn')).toBeNull();
    });
    fireEvent.tap(container.querySelector('.chat-thread-info-btn')!);
    await waitFor(() => {
      expect(getByText('Thông tin đoạn chat')).toBeTruthy();
      expect(container.textContent).not.toContain('Mở bong bóng chat');
    });
    fireEvent.tap(container.querySelector('.chat-sheet-close-btn')!);

    // Return to Account -> Sign out removes token & userId without clobbering chatBubblePrefs
    fireEvent.tap(container.querySelector('.chat-thread-back')!);
    await waitFor(() => {
      expect(getByText('Tài khoản')).toBeTruthy();
    });
    fireEvent.tap(getByText('Tài khoản'));
    await waitFor(() => {
      expect(getByText('Đăng xuất')).toBeTruthy();
    });

    bridgeCalls = [];
    fireEvent.tap(getByText('Đăng xuất'));

    await waitFor(() => {
      expect(
        bridgeCalls.some((c) => c.name === 'storage.remove' && c.data.key === 'token'),
      ).toBe(true);
      expect(
        bridgeCalls.some((c) => c.name === 'storage.remove' && c.data.key === 'userId'),
      ).toBe(true);
      expect(
        bridgeCalls.some((c) => c.name === 'storage.remove' && c.data.key === 'chatBubblePrefs'),
      ).toBe(false);
      expect(bridgeCalls.some((c) => c.name === 'chat.setSystemBubbleEnabled')).toBe(false);
    });
  });

  it('ProfileScreen Android 11+ card auto-collapses setup details when mounted ready and expands/collapses on disclosure tap', async () => {
    const readyStatus: NativeChatBubbleStatus = {
      bubblesSupported: true,
      notificationsEnabled: true,
      bubblesAllowed: true,
      bubblePreference: 'all',
      globalBubblesEnabled: true,
      permissionGranted: true,
      serviceRunning: true,
    };

    installBridge((name, data) => {
      if (name === 'chat.getBubbleStatus') return { ...readyStatus };
      if (name === 'chat.setSystemBubbleEnabled') {
        return { enabled: Boolean(data.enabled), status: { ...readyStatus } };
      }
      if (name === 'chat.openBubbleSettings') return { opened: true };
      return { ok: true };
    });

    getLynxObj().__globalProps = {
      apiBaseUrl: 'http://localhost:3001',
      token: 'jwt-profile-android-ready',
      userId: SELF_USER_ID,
      locale: 'vi',
      ...readyStatus,
      systemBubbleEnabled: true,
    };

    const { container, getByText, queryByText } = render(<App />);

    await waitFor(() => {
      expect(getByText('Tài khoản')).toBeTruthy();
    });
    fireEvent.tap(getByText('Tài khoản'));

    // Mounted already ready -> compact summary row on root with 0 inline toggle/perm rows
    await waitFor(() => {
      expect(container.querySelector('.profile-bubble-card')).not.toBeNull();
      expect(container.querySelectorAll('.profile-bubble-toggle-row').length).toBe(0);
      expect(container.querySelectorAll('.profile-bubble-perm-row').length).toBe(0);
      expect(
        container.querySelector('.profile-bubble-card .profile-bubble-status-text')?.textContent,
      ).toContain('Đang hoạt động');
    });

    // Open ChatBubblesSheet -> ready device keeps setup collapsed (0 perm rows)
    fireEvent.tap(container.querySelector('.profile-bubble-summary-row')!);
    await waitFor(() => {
      expect(container.querySelectorAll('.profile-bubble-toggle-row').length).toBe(1);
      expect(container.querySelectorAll('.profile-bubble-perm-row').length).toBe(0);
      expect(getByText('Quyền & Cài đặt Android')).toBeTruthy();
      expect(getByText('Đang cho phép tất cả cuộc trò chuyện')).toBeTruthy();
      expect(
        container.querySelector('.profile-bubble-sheet-content .profile-bubble-status-text')
          ?.textContent,
      ).toBe('Đang hoạt động');
    });
    expect(queryByText('Bước 1: Quyền thông báo')).toBeNull();
    expect(queryByText('Mở cài đặt Bong bóng')).toBeNull();

    // Tap setup disclosure row -> expands Step 1 & Step 2
    fireEvent.tap(container.querySelector('.profile-bubble-setup-toggle')!);
    await waitFor(() => {
      expect(container.querySelectorAll('.profile-bubble-perm-row').length).toBe(2);
      expect(getByText('Bước 1: Quyền thông báo')).toBeTruthy();
      expect(getByText('Đã cấp')).toBeTruthy();
      expect(getByText('Bước 2: Bong bóng hệ thống Android')).toBeTruthy();
      expect(getByText('Đã bật')).toBeTruthy();
      expect(getByText('Mở cài đặt Bong bóng')).toBeTruthy();
    });

    // Tap again -> collapses cleanly back to 1-line summary
    fireEvent.tap(container.querySelector('.profile-bubble-setup-toggle')!);
    await waitFor(() => {
      expect(container.querySelectorAll('.profile-bubble-perm-row').length).toBe(0);
      expect(queryByText('Bước 1: Quyền thông báo')).toBeNull();
    });
  });

  it('sorts Bubble Picker conversations (active -> selected -> unread -> recent), enforces 3-bubble cap + eviction, supports selected-mode star toggle & per-conversation closeChatThread', async () => {
    const convA = makeDirectConversation({
      id: 'conv-a',
      title: 'An Phạm',
      peerUser: { id: 'u-a', username: 'anpham', fullName: 'An Phạm', avatarUrl: 'https://cdn.example.com/a.jpg' },
      unreadCount: 0,
      lastMessageAt: '2026-04-20T10:00:00.000Z',
    });
    const convB = makeDirectConversation({
      id: 'conv-b',
      title: 'Bình Trần',
      peerUser: { id: 'u-b', username: 'binhtran', fullName: 'Bình Trần', avatarUrl: 'https://cdn.example.com/b.jpg' },
      unreadCount: 3,
      lastMessageAt: '2026-04-20T09:00:00.000Z',
    });
    const convC: IChatConversation = {
      id: 'conv-c',
      kind: 'group',
      title: 'Nhóm Frontend',
      avatarUrl: 'https://cdn.example.com/group-fe.png',
      peerUser: null,
      members: [
        { id: SELF_USER_ID, username: 'hieulm', fullName: 'Hiếu', avatarUrl: '', role: 'admin' },
        { id: 'u-a', username: 'anpham', fullName: 'An Phạm', avatarUrl: '', role: 'member', nickname: 'Anh An' },
      ],
      memberCount: 2,
      unreadCount: 0,
      lastMessagePreview: 'Cập nhật UI mới',
      lastMessageSenderId: 'u-a',
      lastMessageAt: '2026-04-20T11:00:00.000Z',
      createdAt: '2026-04-19T10:00:00.000Z',
      updatedAt: '2026-04-20T11:00:00.000Z',
    };
    const convD = makeDirectConversation({
      id: 'conv-d',
      title: 'Dũng Lê',
      peerUser: { id: 'u-d', username: 'dungle', fullName: 'Dũng Lê', avatarUrl: '' },
      unreadCount: 0,
      lastMessageAt: '2026-04-20T12:00:00.000Z',
    });

    // Verify parseActiveBubbleIdsPayload supports direct arrays, empty arrays, JSON strings & wrapped bridge payloads
    expect(parseActiveBubbleIdsPayload([])).toEqual([]);
    expect(parseActiveBubbleIdsPayload(['conv-1'])).toEqual(['conv-1']);
    expect(parseActiveBubbleIdsPayload(['conv-1', 'conv-2'])).toEqual(['conv-1', 'conv-2']);
    expect(parseActiveBubbleIdsPayload(['c1', 'c2', 'c3', 'c4'])).toEqual(['c2', 'c3', 'c4']);
    expect(parseActiveBubbleIdsPayload('["conv-a","conv-b"]')).toEqual(['conv-a', 'conv-b']);
    expect(parseActiveBubbleIdsPayload(['["conv-a"]'])).toEqual(['conv-a']);
    expect(parseActiveBubbleIdsPayload([{ activeBubbleIds: ['conv-a', 'conv-c'] }])).toEqual([
      'conv-a',
      'conv-c',
    ]);

    // Verify deterministic Bubble Picker sort order: active -> selected -> unread -> recent
    const sorted = sortConversationsForBubblePicker(
      [convD, convA, convB, convC],
      ['conv-a'],
      ['conv-c'],
    );
    expect(sorted.map((c) => c.id)).toEqual(['conv-a', 'conv-c', 'conv-b', 'conv-d']);

    conversationsState = [convD, convC, convA, convB];

    const readySelectedStatus: NativeChatBubbleStatus = {
      bubblesSupported: true,
      notificationsEnabled: true,
      bubblesAllowed: true,
      bubblePreference: 'selected',
      globalBubblesEnabled: true,
      permissionGranted: true,
      serviceRunning: true,
    };
    let activeIds: string[] = [];

    installBridge((name, data) => {
      if (name === 'chat.getBubbleStatus') return { ...readySelectedStatus };
      if (name === 'chat.getActiveBubbleIds') return { activeBubbleIds: [...activeIds] };
      if (name === 'chat.showBubble') {
        const cid = String(data.conversationId || '');
        activeIds = [...activeIds.filter((id) => id !== cid), cid].slice(-3);
        return { shown: true };
      }
      if (name === 'chat.dismissBubble') {
        const cid = String(data.conversationId || '');
        activeIds = cid === '*' ? [] : activeIds.filter((id) => id !== cid);
        return { dismissed: true };
      }
      if (name === 'chat.syncBubbleMetadata') return { ok: true };
      if (name === 'chat.setSystemBubbleEnabled') {
        return { enabled: Boolean(data.enabled), status: { ...readySelectedStatus } };
      }
      return { ok: true };
    });

    getLynxObj().__globalProps = {
      apiBaseUrl: 'http://localhost:3001',
      token: 'jwt-bubble-picker',
      userId: SELF_USER_ID,
      locale: 'vi',
      ...readySelectedStatus,
      systemBubbleEnabled: true,
    };

    const { container, getAllByText, getByText } = render(<App />);

    await waitFor(() => {
      expect(getByText('Tin nhắn')).toBeTruthy();
    });
    fireEvent.tap(getByText('Tin nhắn'));

    await waitFor(() => {
      expect(container.querySelector('.chat-toolbar-bubble-btn')).not.toBeNull();
      expect(container.querySelector('.chat-toolbar-bubble-count')?.textContent).toBe('0/3');
    });

    // Open Bubble Manager from Chat list toolbar pill
    fireEvent.tap(container.querySelector('.chat-toolbar-bubble-btn')!);
    await waitFor(() => {
      expect(getByText('Quản lý bong bóng chat')).toBeTruthy();
      expect(getByText('Đang mở 0/3 bong bóng')).toBeTruthy();
    });

    // Toggle star for selected auto-pop mode
    await waitFor(() => {
      expect(container.querySelectorAll('.bubble-manager-star-btn').length).toBe(4);
    });
    const starBtns = container.querySelectorAll('.bubble-manager-star-btn');
    fireEvent.tap(starBtns[0]!);
    await waitFor(() => {
      const writes = bridgeCalls.filter(
        (c) => c.name === 'storage.set' && c.data.key === 'chatBubblePrefs',
      );
      expect(writes.length).toBeGreaterThan(0);
      const parsed = JSON.parse(String(writes[writes.length - 1].data.value));
      expect(parsed.selectedConversationIds.length).toBe(1);
    });

    // Open group bubble -> verify custom group avatarUrl passed in chat.showBubble!
    const openGroupBubbleBtn = Array.from(
      container.querySelectorAll('.bubble-manager-toggle-btn'),
    ).find((el) => el.getAttribute('accessibility-label')?.includes('Nhóm Frontend'));
    expect(openGroupBubbleBtn).toBeTruthy();
    fireEvent.tap(openGroupBubbleBtn!);
    await waitFor(() => {
      expect(
        bridgeCalls.some(
          (c) =>
            c.name === 'chat.showBubble' &&
            c.data.conversationId === 'conv-c' &&
            c.data.avatarUrl === 'https://cdn.example.com/group-fe.png',
        ),
      ).toBe(true);
      expect(getByText('Đang mở 1/3 bong bóng')).toBeTruthy();
    });

    // Open 2 more bubbles sequentially to reach 3/3
    const openAnBtn = Array.from(container.querySelectorAll('.bubble-manager-toggle-btn')).find(
      (el) => el.getAttribute('accessibility-label')?.includes('An Phạm'),
    );
    expect(openAnBtn).toBeTruthy();
    fireEvent.tap(openAnBtn!);
    await waitFor(() => {
      expect(getByText('Đang mở 2/3 bong bóng')).toBeTruthy();
    });

    const openBinhBtn = Array.from(container.querySelectorAll('.bubble-manager-toggle-btn')).find(
      (el) => el.getAttribute('accessibility-label')?.includes('Bình Trần'),
    );
    expect(openBinhBtn).toBeTruthy();
    fireEvent.tap(openBinhBtn!);
    await waitFor(() => {
      expect(getByText('Đang mở 3/3 bong bóng')).toBeTruthy();
      expect(container.querySelectorAll('.bubble-manager-active-chip').length).toBe(3);
    });

    // Open 4th bubble -> evicts oldest and shows replaced-oldest feedback while staying at 3/3
    const fourthBtn = Array.from(container.querySelectorAll('.bubble-manager-toggle-btn')).find(
      (el) => el.getAttribute('accessibility-label')?.includes('Dũng Lê'),
    );
    expect(fourthBtn).toBeTruthy();
    fireEvent.tap(fourthBtn!);
    await waitFor(() => {
      expect(
        getByText('Đã mở bong bóng chat và thay thế bong bóng cũ nhất (tối đa 3).'),
      ).toBeTruthy();
      expect(getByText('Đang mở 3/3 bong bóng')).toBeTruthy();
    });

    // Filter to Groups only inside Bubble Manager sheet
    const groupFilterPill = Array.from(
      container.querySelectorAll('.bubble-manager-filter-pill'),
    ).find((el) => el.textContent?.includes('Nhóm (1)'));
    expect(groupFilterPill).toBeTruthy();
    fireEvent.tap(groupFilterPill!);
    await waitFor(() => {
      expect(container.querySelectorAll('.bubble-manager-row').length).toBe(1);
    });

    // Dismiss one active chip individually -> drops to 2/3
    const firstChipClose = container.querySelector('.bubble-manager-chip-remove');
    expect(firstChipClose).not.toBeNull();
    fireEvent.tap(firstChipClose!);
    await waitFor(() => {
      expect(getByText('Đang mở 2/3 bong bóng')).toBeTruthy();
    });

    // Close Bubble Manager sheet
    fireEvent.tap(container.querySelector('.bubble-manager-card .chat-sheet-close-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.bubble-manager-overlay')).toBeNull();
    });

    // Open conversation An Phạm in MainApp -> per-conversation closeChatThread for OTHER id preserves thread!
    fireEvent.tap(getByText('An Phạm'));
    await waitFor(() => {
      expect(container.querySelector('.chat-thread-shell')).not.toBeNull();
    });

    act(() => {
      emitter.emit('closeChatThread', [{ conversationId: 'conv-d' }]);
    });
    expect(container.querySelector('.chat-thread-shell')).not.toBeNull();

    // closeChatThread for the SAME open conversation closes it cleanly
    act(() => {
      emitter.emit('closeChatThread', [{ conversationId: 'conv-a' }]);
    });
    await waitFor(() => {
      expect(container.querySelector('.chat-thread-shell')).toBeNull();
    });
  });
});
