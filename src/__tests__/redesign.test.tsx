import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../App';
import { setApiBaseUrl, setAuthToken } from '../api/client';
import { BottomTabBar } from '../components/BottomTabBar';
import { HeaderBar } from '../components/HeaderBar';
import { NavIcon } from '../components/NavIcons';
import { HomeScreen } from '../screens/HomeScreen';
import { AboutScreen } from '../screens/NewPostAndAboutScreens';
import { AppProvider, useApp } from '../store/AppContext';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const SRC_DIR = path.join(PROJECT_ROOT, 'src');
const WEB_PREVIEW_SRC_DIR = path.join(PROJECT_ROOT, 'web-preview', 'src');
const ANDROID_WEB_SHELL_DIR = path.join(PROJECT_ROOT, 'android-web-shell');
const ANDROID_WEB_SHELL_SRC_DIR = path.join(ANDROID_WEB_SHELL_DIR, 'src');

function readProjectFile(...segments: string[]): string {
  return fs.readFileSync(path.join(PROJECT_ROOT, ...segments), 'utf8');
}

function collectFilesRecursive(dir: string, predicate?: (filePath: string) => boolean): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(fullPath, predicate));
    } else if (!predicate || predicate(fullPath)) {
      results.push(fullPath);
    }
  }
  return results;
}

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function extractCssBlock(css: string, selectorStart: string): string {
  const idx = css.indexOf(selectorStart);
  if (idx === -1) {
    throw new Error(`Selector "${selectorStart}" not found`);
  }
  const openBrace = css.indexOf('{', idx);
  if (openBrace === -1) {
    throw new Error(`Opening brace for "${selectorStart}" not found`);
  }
  let depth = 0;
  for (let i = openBrace; i < css.length; i += 1) {
    if (css[i] === '{') {
      depth += 1;
    } else if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        return css.slice(openBrace + 1, i);
      }
    }
  }
  throw new Error(`Unclosed brace for "${selectorStart}"`);
}

function decodeSvgDataUri(src: string | null): string {
  if (!src) {
    return '';
  }
  const prefix = 'data:image/svg+xml,';
  expect(src.startsWith(prefix)).toBe(true);
  return decodeURIComponent(src.slice(prefix.length));
}

const MOCK_USER_UUID = '550e8400-e29b-41d4-a716-446655440007';
const MOCK_GROUP_UUID = 'c0c0a111-0001-4000-8000-000000000201';
const MOCK_POST_UUID = '550e8400-e29b-41d4-a716-446655440001';

const MOCK_POST = {
  id: MOCK_POST_UUID,
  _id: MOCK_POST_UUID,
  post_id: MOCK_POST_UUID,
  title: 'Liquid Glass Architecture in ReactLynx',
  description: 'Two-layer discipline and contrast verification.',
  content: '<p>Editorial body copy.</p>',
  image: 'https://example.com/glass.png',
  categories: ['Lynx', 'Design'],
  slug: 'liquid-glass-architecture',
  createdAt: '2026-12-09T09:00:00.000Z',
};

const MOCK_CONVERSATION = {
  id: MOCK_GROUP_UUID,
  kind: 'group',
  title: 'Code & Cafe Core',
  peerUser: null,
  members: [
    {
      id: MOCK_USER_UUID,
      username: 'hieu',
      fullName: 'Lương Minh Hiếu',
      avatarUrl: '',
      role: 'admin',
    },
  ],
  memberCount: 1,
  unreadCount: 0,
  lastMessagePreview: 'Ready for review',
  lastMessageAt: '2026-12-09T10:00:00.000Z',
  createdAt: '2026-12-09T08:00:00.000Z',
  updatedAt: '2026-12-09T10:00:00.000Z',
};

interface MockMediaQueryRecord {
  query: string;
  matches: boolean;
  listeners: Set<(event: { matches: boolean; media: string }) => void>;
}

function createMatchMediaController(initialMatches: Record<string, boolean> = {}) {
  const records = new Map<string, MockMediaQueryRecord>();

  const getRecord = (query: string): MockMediaQueryRecord => {
    let rec = records.get(query);
    if (!rec) {
      rec = {
        query,
        matches: Boolean(initialMatches[query]),
        listeners: new Set(),
      };
      records.set(query, rec);
    }
    return rec;
  };

  const matchMedia = vi.fn((query: string) => {
    const rec = getRecord(query);
    return {
      get matches() {
        return rec.matches;
      },
      media: query,
      addEventListener: (_type: string, listener: (event: { matches: boolean; media: string }) => void) => {
        rec.listeners.add(listener);
      },
      removeEventListener: (
        _type: string,
        listener: (event: { matches: boolean; media: string }) => void,
      ) => {
        rec.listeners.delete(listener);
      },
      addListener: (listener: (event: { matches: boolean; media: string }) => void) => {
        rec.listeners.add(listener);
      },
      removeListener: (listener: (event: { matches: boolean; media: string }) => void) => {
        rec.listeners.delete(listener);
      },
    };
  });

  const setMatches = (query: string, nextMatches: boolean) => {
    const rec = getRecord(query);
    rec.matches = nextMatches;
    for (const listener of Array.from(rec.listeners)) {
      listener({ matches: nextMatches, media: query });
    }
  };

  return { matchMedia, setMatches };
}

describe('1. Token, Copper & Contrast Invariants', () => {
  it('defines Light and Dark Liquid Glass, concentric radius, and editorial typography tokens in _tokens.scss', () => {
    const tokensScss = readProjectFile('src', 'styles', '_tokens.scss');
    const lightBlock = extractCssBlock(tokensScss, '.theme-light');
    const darkBlock = extractCssBlock(tokensScss, '.theme-dark');

    // Light mode editorial & WCAG AA tokens
    expect(lightBlock).toContain('--color-11: #faf9f6;');
    expect(lightBlock).toContain('--canvas-bg: #faf9f6;');
    expect(lightBlock).toContain('--surface-card: #ffffff;');
    expect(lightBlock).toContain('--surface-elevated: #ffffff;');
    expect(lightBlock).toContain('--brand-amp: #a85218;');
    expect(lightBlock).toContain('--accent-ink: #5b34b5;');
    expect(lightBlock).toContain('--color-01: #11131a;');
    expect(lightBlock).toContain('--surface-glass-regular:');
    expect(lightBlock).toContain('--surface-glass-sheet:');
    expect(lightBlock).toContain('--surface-glass-toast:');
    expect(lightBlock).toContain('--surface-glass-pill:');
    expect(lightBlock).toContain('--surface-control-tonal:');
    expect(lightBlock).toContain('--surface-tab-active:');
    expect(lightBlock).toContain('--glass-specular-border:');
    expect(lightBlock).toContain('--glass-specular-inset:');
    expect(lightBlock).toContain('--shadow-glass:');

    // Dark mode editorial & WCAG AA tokens
    expect(darkBlock).toContain('--color-11: #070a17;');
    expect(darkBlock).toContain('--canvas-bg: #070a17;');
    expect(darkBlock).toContain('--surface-card: #10152b;');
    expect(darkBlock).toContain('--brand-amp: #d9823b;');
    expect(darkBlock).toContain('--accent-ink: #b692f6;');
    expect(darkBlock).toContain('--color-01: #f5f7fb;');
    expect(darkBlock).toContain('--surface-glass-regular:');
    expect(darkBlock).toContain('--surface-glass-sheet:');
    expect(darkBlock).toContain('--surface-glass-toast:');
    expect(darkBlock).toContain('--surface-glass-pill:');
    expect(darkBlock).toContain('--surface-control-tonal:');
    expect(darkBlock).toContain('--surface-tab-active:');
    expect(darkBlock).toContain('--glass-specular-border:');
    expect(darkBlock).toContain('--glass-specular-inset:');
    expect(darkBlock).toContain('--shadow-glass:');

    // Concentric radius & editorial typography tokens in both themes
    for (const block of [lightBlock, darkBlock]) {
      expect(block).toContain('--radius-capsule: 999px;');
      expect(block).toContain('--radius-sheet: 28px;');
      expect(block).toContain('--radius-card: 22px;');
      expect(block).toContain('--radius-card-compact: 18px;');
      expect(block).toContain('--radius-media: 12px;');
      expect(block).toContain('--radius-media-compact: 10px;');
      expect(block).toContain('--radius-control: 14px;');
      expect(block).toContain('--radius-control-inner: 10px;');
      expect(block).toContain('--font-editorial:');
      expect(block).toContain('--font-sans:');
      expect(block).toContain('--font-mono:');
    }
  });

  it('contains zero legacy amber hex values across src/, web-preview/src/, and android-web-shell/src/', () => {
    const legacyAmberPattern = new RegExp(`#f5${'9e0b'}`, 'i');
    const filesToScan = [
      ...collectFilesRecursive(SRC_DIR),
      ...collectFilesRecursive(WEB_PREVIEW_SRC_DIR),
      ...collectFilesRecursive(ANDROID_WEB_SHELL_SRC_DIR),
    ];

    expect(filesToScan.length).toBeGreaterThan(20);
    for (const filePath of filesToScan) {
      const content = fs.readFileSync(filePath, 'utf8');
      expect(content, `Unexpected legacy amber in ${filePath}`).not.toMatch(legacyAmberPattern);
    }
  });
});

describe('2. Apple HIG Two-Layer Liquid Glass & ReactLynx CSS Hygiene', () => {
  it('applies backdrop-filter ONLY on functional-layer SCSS files and NEVER on content-layer SCSS files', () => {
    const allowedFunctionalFiles = new Set([
      'HeaderBar.scss',
      'BottomTabBar.scss',
      'NotificationToast.scss',
      'NotificationsSheet.scss',
      'ForwardPostSheet.scss',
      'ChatScreen.scss',
      'app.scss',
    ]);

    const contentLayerFiles = [
      'src/components/PostCard.scss',
      'src/screens/PostDetailScreen.scss',
      'src/screens/HomeScreen.scss',
      'src/screens/AuthScreens.scss',
      'src/screens/NewPostAndAboutScreens.scss',
      'src/components/HtmlRichContent.scss',
      'src/components/LynxInput.scss',
      'src/components/CategoryTag.scss',
      'src/components/BrandLogo.scss',
    ];

    const allScssFiles = collectFilesRecursive(SRC_DIR, (p) => p.endsWith('.scss'));
    expect(allScssFiles.length).toBeGreaterThan(10);

    for (const filePath of allScssFiles) {
      const baseName = path.basename(filePath);
      const rawCss = stripCssComments(fs.readFileSync(filePath, 'utf8'));
      const hasBackdrop = /backdrop-filter\s*:/i.test(rawCss);

      if (hasBackdrop) {
        expect(allowedFunctionalFiles.has(baseName), `Disallowed backdrop-filter in ${baseName}`).toBe(
          true,
        );
      }

      // Every non-none backdrop-filter must be preceded by -webkit-backdrop-filter
      const lines = rawCss.split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/^\s*backdrop-filter\s*:\s*(?!none\b)/i.test(line)) {
          const prevLine = lines[idx - 1] ?? '';
          expect(prevLine, `Missing -webkit-backdrop-filter before ${baseName}:${idx + 1}`).toMatch(
            /-webkit-backdrop-filter\s*:/i,
          );
        }
      });
    }

    for (const relPath of contentLayerFiles) {
      const content = stripCssComments(readProjectFile(...relPath.split('/')));
      expect(content, `Content-layer ${relPath} must not use backdrop-filter`).not.toMatch(
        /backdrop-filter\s*:/i,
      );
    }

    // Verify ChatScreen.scss only applies blur backdrop-filter on its 3 functional surfaces
    const chatScss = stripCssComments(readProjectFile('src', 'screens', 'ChatScreen.scss'));
    const allowedChatBlocks = ['.chat-thread-header', '.chat-composer', '.chat-sheet-card'];
    const totalChatBackdropCount = (chatScss.match(/^\s*backdrop-filter\s*:/gim) ?? []).length;
    expect(totalChatBackdropCount).toBe(3);

    for (const selector of allowedChatBlocks) {
      const block = extractCssBlock(chatScss, selector);
      expect(block).toMatch(/-webkit-backdrop-filter\s*:\s*blur\(/i);
      expect(block).toMatch(/backdrop-filter\s*:\s*blur\(/i);
    }

    // Verify app.scss only uses backdrop-filter: none under .app-shell.a11y-reduce-transparency
    const appScss = stripCssComments(readProjectFile('src', 'styles', 'app.scss'));
    expect(appScss.match(/^\s*backdrop-filter\s*:.*$/gim) ?? []).toEqual([
      '  backdrop-filter: none;',
    ]);
  });

  it('has zero @media rules and zero * selectors across src/styles/, src/components/, and src/screens/', () => {
    const scssFiles = [
      ...collectFilesRecursive(path.join(SRC_DIR, 'styles'), (p) => p.endsWith('.scss')),
      ...collectFilesRecursive(path.join(SRC_DIR, 'components'), (p) => p.endsWith('.scss')),
      ...collectFilesRecursive(path.join(SRC_DIR, 'screens'), (p) => p.endsWith('.scss')),
    ];

    expect(scssFiles.length).toBeGreaterThan(12);
    for (const filePath of scssFiles) {
      const cleaned = stripCssComments(fs.readFileSync(filePath, 'utf8'));
      expect(cleaned, `Disallowed @media in ${filePath}`).not.toMatch(/@media\b/i);
      expect(cleaned, `Disallowed * selector in ${filePath}`).not.toContain('*');
    }
  });

  it('defines Lynx-safe .app-shell.a11y-* StyleRule selectors, host shell @media a11y rules, and android-web-shell theme-color #070a17', () => {
    const tokensScss = readProjectFile('src', 'styles', '_tokens.scss');
    const appScss = readProjectFile('src', 'styles', 'app.scss');

    expect(tokensScss).toContain('.app-shell.theme-light.a11y-reduce-transparency');
    expect(tokensScss).toContain('.app-shell.theme-dark.a11y-reduce-transparency');
    expect(tokensScss).toContain('.app-shell.theme-light.a11y-more-contrast');
    expect(tokensScss).toContain('.app-shell.theme-dark.a11y-more-contrast');
    expect(appScss).toContain('.app-shell.a11y-reduce-transparency');
    expect(appScss).toContain('.app-shell.a11y-reduce-motion');

    const webPreviewCss = readProjectFile('web-preview', 'src', 'App.css');
    const androidWebShellCss = readProjectFile('android-web-shell', 'src', 'App.css');
    for (const hostCss of [webPreviewCss, androidWebShellCss]) {
      expect(hostCss).toContain('@media (prefers-reduced-transparency: reduce)');
      expect(hostCss).toContain('@media (prefers-reduced-motion: reduce)');
      expect(hostCss).toContain('@media (prefers-contrast: more)');
    }

    const androidHtml = readProjectFile('android-web-shell', 'index.html');
    expect(androidHtml).toMatch(/<meta\s+name="theme-color"\s+content="#070a17"\s*\/?>/i);
  });
});

describe('3. Runtime Behavior & Component Contracts', () => {
  const originalFetch = globalThis.fetch;
  const originalMatchMedia = window.matchMedia;
  const getLynxObj = () =>
    ((globalThis as unknown as { lynx?: Record<string, unknown> }).lynx ??
      ((globalThis as unknown as { lynx?: Record<string, unknown> }).lynx = {}));
  let prevGlobalProps: unknown;
  let prevGetJSModule: unknown;
  let prevGlobalEventEmitter: unknown;

  beforeEach(() => {
    const lynxObj = getLynxObj();
    prevGlobalProps = lynxObj.__globalProps;
    prevGetJSModule = lynxObj.getJSModule;
    prevGlobalEventEmitter = lynxObj.GlobalEventEmitter;
    setApiBaseUrl('http://localhost:3001');
    setAuthToken(null);
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/posts?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              posts: [MOCK_POST],
              totalPosts: 1,
              totalPage: 1,
              currentPage: 1,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/posts/${MOCK_POST.slug}`)) {
        return Promise.resolve(new Response(JSON.stringify(MOCK_POST), { status: 200 }));
      }
      if (url.includes('/api/comments/')) {
        return Promise.resolve(new Response(JSON.stringify({ comments: [] }), { status: 200 }));
      }
      if (url.includes('/api/categories/')) {
        return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }));
      }
      if (url.includes('/api/users/profile')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ id: MOCK_USER_UUID, username: 'hieu', email: 'hieu@cnc.dev' }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/notifications')) {
        return Promise.resolve(
          new Response(JSON.stringify({ notifications: [], unreadCount: 0 }), { status: 200 }),
        );
      }
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ totalUnread: 0, conversations: [MOCK_CONVERSATION] }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/chat/conversations/${MOCK_GROUP_UUID}/messages`)) {
        return Promise.resolve(
          new Response(JSON.stringify({ messages: [], hasMore: false }), { status: 200 }),
        );
      }
      if (url.includes(`/api/chat/conversations/${MOCK_GROUP_UUID}/read`)) {
        return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
      }
      if (url.endsWith('/health') || url.endsWith('/api/about')) {
        return Promise.resolve(new Response(JSON.stringify({ status: 'ok' }), { status: 200 }));
      }
      return Promise.resolve(new Response('{}', { status: 200 }));
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    window.matchMedia = originalMatchMedia;
    const lynxObj = getLynxObj();
    lynxObj.__globalProps = prevGlobalProps;
    lynxObj.getJSModule = prevGetJSModule;
    lynxObj.GlobalEventEmitter = prevGlobalEventEmitter;
    setApiBaseUrl(null);
    setAuthToken(null);
    vi.restoreAllMocks();
  });

  it('toggles .a11y-reduce-transparency, .a11y-reduce-motion, and .a11y-more-contrast on .app-shell initially and on matchMedia change events', async () => {
    const mm = createMatchMediaController({
      '(prefers-color-scheme: dark)': true,
      '(prefers-reduced-transparency: reduce)': true,
      '(prefers-reduced-motion: reduce)': false,
      '(prefers-contrast: more)': true,
    });
    window.matchMedia = mm.matchMedia as unknown as typeof window.matchMedia;

    const { container } = render(<App />);

    await waitFor(() => {
      const shell = container.querySelector('.app-shell');
      expect(shell).not.toBeNull();
      expect(shell?.classList.contains('a11y-reduce-transparency')).toBe(true);
      expect(shell?.classList.contains('a11y-reduce-motion')).toBe(false);
      expect(shell?.classList.contains('a11y-more-contrast')).toBe(true);
    });

    // Dynamically toggle preferences via MediaQueryList change events
    act(() => {
      mm.setMatches('(prefers-reduced-motion: reduce)', true);
      mm.setMatches('(prefers-reduced-transparency: reduce)', false);
      mm.setMatches('(prefers-contrast: more)', false);
    });

    await waitFor(() => {
      const shell = container.querySelector('.app-shell');
      expect(shell?.classList.contains('a11y-reduce-transparency')).toBe(false);
      expect(shell?.classList.contains('a11y-reduce-motion')).toBe(true);
      expect(shell?.classList.contains('a11y-more-contrast')).toBe(false);
    });
  });

  it('sets --chrome-top and --chrome-bottom on .app-shell and resets them to 0px on child routes / active chat thread', async () => {
    getLynxObj().__globalProps = {
      apiBaseUrl: 'http://localhost:3001',
      token: 'jwt-chrome-test',
      userId: MOCK_USER_UUID,
      locale: 'vi',
      safeAreaTop: 24,
      safeAreaBottom: 16,
    };

    const { container, getByText } = render(<App />);

    // 1. Root Home route: both HeaderBar and BottomTabBar visible with chrome clearance variables
    await waitFor(() => {
      expect(getByText(MOCK_POST.title)).toBeTruthy();
    });
    const shellHome = container.querySelector('.app-shell');
    const homeStyle = shellHome?.getAttribute('style') ?? '';
    expect(container.querySelector('.header-bar')).not.toBeNull();
    expect(container.querySelector('.bottom-tab-bar')).not.toBeNull();
    expect(homeStyle).toContain('--safe-top:24px;');
    expect(homeStyle).toContain('--safe-bottom:16px;');
    expect(homeStyle).toContain(
      '--chrome-top:calc(68px + max(var(--safe-top, 0px), env(safe-area-inset-top, 0px)));',
    );
    expect(homeStyle).toContain(
      '--chrome-bottom:calc(88px + max(var(--safe-bottom, 0px), env(safe-area-inset-bottom, 0px)));',
    );

    // 2. Child route (post-detail): hides BottomTabBar and resets --chrome-bottom to 0px
    fireEvent.tap(getByText(MOCK_POST.title));
    await waitFor(() => {
      expect(container.querySelector('.bottom-tab-bar')).toBeNull();
      expect(container.querySelector('.header-bar')).not.toBeNull();
      const detailStyle = container.querySelector('.app-shell')?.getAttribute('style') ?? '';
      expect(detailStyle).toContain(
        '--chrome-top:calc(68px + max(var(--safe-top, 0px), env(safe-area-inset-top, 0px)));',
      );
      expect(detailStyle).toContain('--chrome-bottom:0px;');
    });

    // Return back to Home, then open Chat tab -> open active chat thread (hideShellChrome = true)
    const backBtn = container.querySelector('.header-back-btn');
    expect(backBtn).not.toBeNull();
    fireEvent.tap(backBtn!);
    await waitFor(() => {
      expect(container.querySelector('.bottom-tab-bar')).not.toBeNull();
    });

    fireEvent.tap(getByText('Tin nhắn'));
    await waitFor(() => {
      expect(getByText('Code & Cafe Core')).toBeTruthy();
    });

    fireEvent.tap(getByText('Code & Cafe Core'));
    await waitFor(() => {
      expect(container.querySelector('.header-bar')).toBeNull();
      expect(container.querySelector('.bottom-tab-bar')).toBeNull();
      const threadStyle = container.querySelector('.app-shell')?.getAttribute('style') ?? '';
      expect(threadStyle).toContain('--chrome-top:0px;');
      expect(threadStyle).toContain('--chrome-bottom:0px;');
    });
  });

  it('HeaderBar renders .header-wrapper + .header-scroll-fade + .header-bar with 44x44 hit targets and copper BrandLogo', () => {
    const headerScss = readProjectFile('src', 'components', 'HeaderBar.scss');
    const backBlock = extractCssBlock(headerScss, '.header-back-btn');
    const notifBlock = extractCssBlock(headerScss, '.header-notif-btn');
    const authBlock = extractCssBlock(headerScss, '.header-auth');

    expect(backBlock).toContain('width: 44px;');
    expect(backBlock).toContain('height: 44px;');
    expect(backBlock).toContain('min-width: 44px;');
    expect(backBlock).toContain('min-height: 44px;');
    expect(notifBlock).toContain('width: 44px;');
    expect(notifBlock).toContain('height: 44px;');
    expect(notifBlock).toContain('min-width: 44px;');
    expect(notifBlock).toContain('min-height: 44px;');
    expect(authBlock).toContain('min-height: 44px;');

    const homeHeader = render(
      <AppProvider initialLocale="vi" initialRoute={{ name: 'home' }}>
        <HeaderBar />
      </AppProvider>,
    );
    const wrapper = homeHeader.container.querySelector('.header-wrapper');
    expect(wrapper).not.toBeNull();
    expect(wrapper?.querySelector('.header-scroll-fade')).not.toBeNull();
    expect(wrapper?.querySelector('.header-bar')).not.toBeNull();
    const amp = wrapper?.querySelector('.brand-logo-amp');
    expect(amp).not.toBeNull();
    expect(amp?.textContent).toBe('&');
    expect(wrapper?.querySelector('.header-auth')).not.toBeNull();
    homeHeader.unmount();

    const childHeader = render(
      <AppProvider initialLocale="vi" initialRoute={{ name: 'post-detail', slugOrTitle: 'demo' }}>
        <HeaderBar />
      </AppProvider>,
    );
    expect(childHeader.container.querySelector('.header-back-btn')).not.toBeNull();
    childHeader.unmount();
  });

  it('BottomTabBar renders .bottom-tab-wrapper + .bottom-tab-scroll-fade + .bottom-tab-bar + active .bottom-tab-item--active capsule', () => {
    const tabScss = readProjectFile('src', 'components', 'BottomTabBar.scss');
    const barBlock = extractCssBlock(tabScss, '.bottom-tab-bar');
    const activeBlock = extractCssBlock(tabScss, '.bottom-tab-item--active');
    expect(barBlock).not.toContain('--safe-bottom');
    expect(barBlock).toContain('border-radius: var(--radius-capsule, 999px);');
    expect(activeBlock).toContain('background-color: var(--surface-tab-active);');

    const { container } = render(
      <AppProvider initialLocale="vi" initialRoute={{ name: 'home' }}>
        <BottomTabBar />
      </AppProvider>,
    );

    const wrapper = container.querySelector('.bottom-tab-wrapper');
    expect(wrapper).not.toBeNull();
    expect(wrapper?.querySelector('.bottom-tab-scroll-fade')).not.toBeNull();
    const bar = wrapper?.querySelector('.bottom-tab-bar');
    expect(bar).not.toBeNull();
    expect(bar?.getAttribute('accessibility-traits')).toBe('tabbar');
    const activeItems = bar?.querySelectorAll('.bottom-tab-item--active') ?? [];
    expect(activeItems.length).toBe(1);
    expect(activeItems[0].getAttribute('accessibility-traits')).toBe('selected');
  });

  it('NavIcon renders <image mode="aspectFit" /> with SVG data URI resolving --brand-amp, --accent-ink, and --color-01 to updated Light and Dark hexes', () => {
    const cases: Array<{
      theme: 'light' | 'dark';
      token: string;
      expectedHex: string;
    }> = [
      { theme: 'light', token: 'var(--brand-amp)', expectedHex: '#a85218' },
      { theme: 'light', token: 'var(--accent-ink)', expectedHex: '#5b34b5' },
      { theme: 'light', token: 'var(--color-01)', expectedHex: '#11131a' },
      { theme: 'dark', token: 'var(--brand-amp)', expectedHex: '#d9823b' },
      { theme: 'dark', token: 'var(--accent-ink)', expectedHex: '#b692f6' },
      { theme: 'dark', token: 'var(--color-01)', expectedHex: '#f5f7fb' },
    ];

    for (const c of cases) {
      const view = render(
        <AppProvider initialTheme={c.theme} initialLocale="vi">
          <NavIcon name="home" size={21} color={c.token} filled />
        </AppProvider>,
      );
      const img = view.container.querySelector('image');
      expect(img).not.toBeNull();
      expect(img?.getAttribute('mode')).toBe('aspectFit');
      const svg = decodeSvgDataUri(img?.getAttribute('src') ?? null);
      expect(svg).toContain(c.expectedHex);
      expect(svg).not.toContain('var(--');
      expect(svg).not.toContain('currentColor');
      view.unmount();
    }
  });

  it('preserves THE BLOG masthead, canonical 3 engineers, default vi locale, and zero em/en dashes in locales + aboutTeam', async () => {
    // 1. Default locale is 'vi'
    let defaultLocale = '';
    function LocaleProbe() {
      const { locale } = useApp();
      defaultLocale = locale;
      return <text>{locale}</text>;
    }
    const localeView = render(
      <AppProvider>
        <LocaleProbe />
      </AppProvider>,
    );
    expect(defaultLocale).toBe('vi');
    localeView.unmount();

    // 2. HomeScreen renders THE BLOG masthead
    const homeView = render(
      <AppProvider initialLocale="vi" initialRoute={{ name: 'home' }}>
        <HomeScreen />
      </AppProvider>,
    );
    expect(homeView.getByText('THE BLOG')).toBeTruthy();
    await waitFor(() => {
      expect(homeView.getByText(MOCK_POST.title)).toBeTruthy();
    });
    homeView.unmount();

    // 3. AboutScreen renders canonical 3 engineers
    const aboutView = render(
      <AppProvider initialLocale="vi" initialRoute={{ name: 'about' }}>
        <AboutScreen />
      </AppProvider>,
    );
    expect(aboutView.getByText('Hồ Thanh Phước')).toBeTruthy();
    expect(aboutView.getByText('Nguyễn Đắc Khôi Nguyên')).toBeTruthy();
    expect(aboutView.getByText('Lương Minh Hiếu')).toBeTruthy();
    aboutView.unmount();

    // 4. Zero em-dash (—) or en-dash (–) in src/locales/*.json and src/data/aboutTeam.ts
    const localeFiles = collectFilesRecursive(path.join(SRC_DIR, 'locales'), (p) =>
      p.endsWith('.json'),
    );
    expect(localeFiles.length).toBe(3);
    for (const filePath of [...localeFiles, path.join(SRC_DIR, 'data', 'aboutTeam.ts')]) {
      const content = fs.readFileSync(filePath, 'utf8');
      expect(content, `Unexpected em/en dash in ${filePath}`).not.toMatch(/[—–]/);
    }
  });

  it('applies .a11y-reduce-transparency, .a11y-reduce-motion, and .a11y-more-contrast from lynx.__globalProps in Lynx Web Worker runtime when window.matchMedia is disabled or false', async () => {
    const mm = createMatchMediaController({
      '(prefers-color-scheme: dark)': true,
      '(prefers-reduced-transparency: reduce)': false,
      '(prefers-reduced-motion: reduce)': false,
      '(prefers-contrast: more)': false,
    });
    window.matchMedia = mm.matchMedia as unknown as typeof window.matchMedia;
    getLynxObj().__globalProps = {
      apiBaseUrl: 'http://localhost:3001',
      reduceTransparency: true,
      reduceMotion: true,
      moreContrast: true,
    };

    const viewFalseMedia = render(<App />);
    await waitFor(() => {
      const shell = viewFalseMedia.container.querySelector('.app-shell');
      expect(shell).not.toBeNull();
      expect(shell?.classList.contains('a11y-reduce-transparency')).toBe(true);
      expect(shell?.classList.contains('a11y-reduce-motion')).toBe(true);
      expect(shell?.classList.contains('a11y-more-contrast')).toBe(true);
    });
    viewFalseMedia.unmount();

    // Also simulate Web Worker environment where window.matchMedia is completely unavailable
    (window as unknown as { matchMedia?: unknown }).matchMedia = undefined;
    const viewNoMedia = render(<App />);
    await waitFor(() => {
      const shell = viewNoMedia.container.querySelector('.app-shell');
      expect(shell).not.toBeNull();
      expect(shell?.classList.contains('a11y-reduce-transparency')).toBe(true);
      expect(shell?.classList.contains('a11y-reduce-motion')).toBe(true);
      expect(shell?.classList.contains('a11y-more-contrast')).toBe(true);
    });
    viewNoMedia.unmount();
  });

  it('updates .a11y-* classes dynamically on GlobalEventEmitter a11yChanged and cleans up listener on unmount', async () => {
    const mm = createMatchMediaController({
      '(prefers-color-scheme: dark)': true,
      '(prefers-reduced-transparency: reduce)': false,
      '(prefers-reduced-motion: reduce)': false,
      '(prefers-contrast: more)': false,
    });
    window.matchMedia = mm.matchMedia as unknown as typeof window.matchMedia;

    const lynxObj = getLynxObj();
    lynxObj.__globalProps = {
      apiBaseUrl: 'http://localhost:3001',
      reduceTransparency: false,
      reduceMotion: false,
      moreContrast: false,
    };

    const getJsModuleFn = lynxObj.getJSModule as
      | ((name: string) => {
          addListener?: (eventName: string, listener: (...args: unknown[]) => void) => void;
          removeListener?: (eventName: string, listener: (...args: unknown[]) => void) => void;
          emit?: (eventName: string, data?: unknown) => void;
        })
      | undefined;
    const realEmitter = getJsModuleFn?.('GlobalEventEmitter');
    expect(realEmitter).toBeDefined();

    const addSpy = vi.spyOn(realEmitter!, 'addListener');
    const removeSpy = vi.spyOn(realEmitter!, 'removeListener');

    const { container, unmount } = render(<App />);

    let registeredHandler: ((...args: unknown[]) => void) | undefined;
    await waitFor(() => {
      const shell = container.querySelector('.app-shell');
      expect(shell).not.toBeNull();
      expect(shell?.classList.contains('a11y-reduce-transparency')).toBe(false);
      expect(shell?.classList.contains('a11y-reduce-motion')).toBe(false);
      expect(shell?.classList.contains('a11y-more-contrast')).toBe(false);
      const a11yCall = addSpy.mock.calls.find(([evt]) => evt === 'a11yChanged');
      expect(a11yCall).toBeDefined();
      registeredHandler = a11yCall?.[1];
    });

    act(() => {
      realEmitter!.emit?.('a11yChanged', [
        { reduceTransparency: true, reduceMotion: false, moreContrast: true },
      ]);
    });

    await waitFor(() => {
      const shell = container.querySelector('.app-shell');
      expect(shell?.classList.contains('a11y-reduce-transparency')).toBe(true);
      expect(shell?.classList.contains('a11y-reduce-motion')).toBe(false);
      expect(shell?.classList.contains('a11y-more-contrast')).toBe(true);
    });

    unmount();
    expect(removeSpy).toHaveBeenCalledWith('a11yChanged', registeredHandler);
  });

  it('bridges detectA11yFlags and sendGlobalEvent("a11yChanged") in web-preview and android-web-shell hosts', () => {
    const webPreviewApp = readProjectFile('web-preview', 'src', 'App.tsx');
    const androidWebShellApp = readProjectFile('android-web-shell', 'src', 'App.tsx');

    for (const hostTsx of [webPreviewApp, androidWebShellApp]) {
      expect(hostTsx).toContain('detectA11yFlags');
      expect(hostTsx).toContain("sendGlobalEvent('a11yChanged'");
    }
  });
});
