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
import { MOBILE_THEME_PRESETS } from '../styles/themePresets';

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

function extractAllCssBlocksContaining(css: string, selectorToken: string): string {
  const normalized = css.replace(/\r\n/g, '\n');
  const chunks: string[] = [];
  let cursor = 0;
  while (cursor < normalized.length) {
    const openBrace = normalized.indexOf('{', cursor);
    if (openBrace === -1) break;
    const prevClose = normalized.lastIndexOf('}', openBrace);
    const prelude = normalized.slice(prevClose + 1, openBrace);
    let depth = 0;
    let closeBrace = -1;
    for (let i = openBrace; i < normalized.length; i += 1) {
      if (normalized[i] === '{') depth += 1;
      else if (normalized[i] === '}') {
        depth -= 1;
        if (depth === 0) {
          closeBrace = i;
          break;
        }
      }
    }
    if (closeBrace === -1) break;
    if (prelude.includes(selectorToken)) {
      chunks.push(normalized.slice(openBrace + 1, closeBrace));
    }
    cursor = closeBrace + 1;
  }
  return chunks.join('\n');
}

function extractTopLevelCssRules(css: string): Array<{ selectors: string[]; body: string }> {
  const normalized = stripCssComments(css).replace(/\r\n/g, '\n');
  const rules: Array<{ selectors: string[]; body: string }> = [];
  let cursor = 0;

  while (cursor < normalized.length) {
    const openBrace = normalized.indexOf('{', cursor);
    if (openBrace === -1) break;

    const prevDelimiter = Math.max(
      normalized.lastIndexOf('}', openBrace),
      normalized.lastIndexOf(';', openBrace),
    );
    const prelude = normalized.slice(prevDelimiter + 1, openBrace).trim();

    let depth = 0;
    let closeBrace = -1;
    for (let i = openBrace; i < normalized.length; i += 1) {
      if (normalized[i] === '{') depth += 1;
      else if (normalized[i] === '}') {
        depth -= 1;
        if (depth === 0) {
          closeBrace = i;
          break;
        }
      }
    }
    if (closeBrace === -1) break;

    const selectors = prelude
      .split(',')
      .map((s) => s.trim().replace(/\s+/g, ' '))
      .filter(Boolean);
    const body = normalized.slice(openBrace + 1, closeBrace);
    rules.push({ selectors, body });
    cursor = closeBrace + 1;
  }

  return rules;
}

function selectorMatchesClass(selector: string, className: string): boolean {
  const escaped = className.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[\\s>+~.])${escaped}(?=$|[\\s>+~.:\\[])`).test(selector);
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

    // Light mode pure Apple neutral canvas, borderless Liquid Glass & WCAG AA tokens
    expect(lightBlock).toContain('--color-11: #f2f2f7;');
    expect(lightBlock).toContain('--canvas-bg: #f2f2f7;');
    expect(lightBlock).toContain('--canvas-ambient: none;');
    expect(lightBlock).toContain('--surface-card: #ffffff;');
    expect(lightBlock).toContain('--surface-elevated: #ffffff;');
    expect(lightBlock).toContain('--brand-amp: #a85218;');
    expect(lightBlock).toContain('--accent-ink: #0066cc;');
    expect(lightBlock).toContain('--color-01: #1c1c1e;');
    expect(lightBlock).toContain('--prominent-fill: #0071e3;');
    expect(lightBlock).toContain('--pill-selected-bg: #1c1c1e;');
    expect(lightBlock).toContain('--pill-selected-fg: #ffffff;');
    expect(lightBlock).toContain('--surface-glass-regular:');
    expect(lightBlock).toContain('--surface-glass-sheet:');
    expect(lightBlock).toContain('--surface-glass-toast:');
    expect(lightBlock).toContain('--surface-glass-pill:');
    expect(lightBlock).toContain('--glass-gradient:');
    expect(lightBlock).toContain('--glass-sheet-gradient:');
    expect(lightBlock).toContain('--surface-control-tonal:');
    expect(lightBlock).toContain('--surface-tab-active:');
    expect(lightBlock).toContain('--surface-tab-lens:');
    expect(lightBlock).toContain('--tab-lens-shadow:');
    expect(lightBlock).toContain('--glass-specular-inset:');
    expect(lightBlock).toContain('--glass-active-glow:');
    expect(lightBlock).toContain('--tonal-specular-inset:');
    expect(lightBlock).toContain('--tonal-active-glow:');
    expect(lightBlock).toContain('--shadow-glass:');
    expect(lightBlock).toContain('--glass-text-shadow:');
    expect(lightBlock).not.toContain('--glass-specular-border:');
    expect(lightBlock).not.toContain('--tab-lens-border:');

    // Dark mode pure OLED neutral obsidian canvas, borderless Liquid Glass & WCAG AA tokens
    expect(darkBlock).toContain('--color-11: #07080c;');
    expect(darkBlock).toContain('--canvas-bg: #07080c;');
    expect(darkBlock).toContain('--canvas-ambient: none;');
    expect(darkBlock).toContain('--surface-card: #15161c;');
    expect(darkBlock).toContain('--brand-amp: #d9823b;');
    expect(darkBlock).toContain('--accent-ink: #409cff;');
    expect(darkBlock).toContain('--color-01: #f5f5f7;');
    expect(darkBlock).toContain('--prominent-fill: #0a84ff;');
    expect(darkBlock).toContain('--pill-selected-bg: #f5f5f7;');
    expect(darkBlock).toContain('--pill-selected-fg: #111318;');
    expect(darkBlock).toContain('--surface-glass-regular:');
    expect(darkBlock).toContain('--surface-glass-sheet:');
    expect(darkBlock).toContain('--surface-glass-toast:');
    expect(darkBlock).toContain('--surface-glass-pill:');
    expect(darkBlock).toContain('--glass-gradient:');
    expect(darkBlock).toContain('--glass-sheet-gradient:');
    expect(darkBlock).toContain('--surface-control-tonal:');
    expect(darkBlock).toContain('--surface-tab-active:');
    expect(darkBlock).toContain('--surface-tab-lens:');
    expect(darkBlock).toContain('--tab-lens-shadow:');
    expect(darkBlock).toContain('--glass-specular-inset:');
    expect(darkBlock).toContain('--glass-active-glow:');
    expect(darkBlock).toContain('--tonal-specular-inset:');
    expect(darkBlock).toContain('--tonal-active-glow:');
    expect(darkBlock).toContain('--shadow-glass:');
    expect(darkBlock).toContain('--glass-text-shadow:');
    expect(darkBlock).not.toContain('--glass-specular-border:');
    expect(darkBlock).not.toContain('--tab-lens-border:');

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
      expect(block).toContain("--font-editorial: 'Noto Serif', 'New York', 'Iowan Old Style', 'Times New Roman', serif;");
      expect(block).not.toContain('--font-editorial: Georgia');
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
  it('applies backdrop-filter ONLY on functional-layer glass surfaces and NEVER on primary reading/content-layer SCSS files', () => {
    const allowedFunctionalFiles = new Set([
      'HeaderBar.scss',
      'BottomTabBar.scss',
      'NotificationToast.scss',
      'NotificationsSheet.scss',
      'ForwardPostSheet.scss',
      'ExternalShareSheet.scss',
      'DeletePostSheet.scss',
      'IncomingCallSheet.scss',
      'ChatScreen.scss',
      'LynxInput.scss',
      'HomeScreen.scss',
      'app.scss',
    ]);

    const contentLayerFiles = [
      'src/components/PostCard.scss',
      'src/screens/PostDetailScreen.scss',
      'src/screens/AuthScreens.scss',
      'src/screens/NewPostAndAboutScreens.scss',
      'src/components/HtmlRichContent.scss',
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

      // ZERO brightness() bleaching in any backdrop-filter across the entire app
      expect(rawCss, `Disallowed brightness() bleaching in ${baseName}`).not.toMatch(
        /backdrop-filter\s*:[^;]*brightness\(/i,
      );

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

    // Verify HeaderBar.scss keeps .header-bar transparent (no glass bar) and puts single-layer borderless glass ONLY on detached pills/orbs
    const headerScss = stripCssComments(readProjectFile('src', 'components', 'HeaderBar.scss'));
    const headerBarBlock = extractCssBlock(headerScss, '.header-bar');
    expect(headerBarBlock).toMatch(/backdrop-filter\s*:\s*none;/i);
    for (const selector of [
      '.header-glass-pill',
      '.header-back-btn',
      '.header-notif-btn',
      '.header-auth',
    ]) {
      const block = extractCssBlock(headerScss, selector);
      expect(block, `Expected single-layer transparent bg on ${selector}`).toContain(
        'background-color: transparent;',
      );
      expect(block, `Expected --glass-gradient on ${selector}`).toContain(
        'background-image: var(--glass-gradient);',
      );
      expect(block, `Missing -webkit-backdrop-filter blur(16px) saturate(180%) on ${selector}`).toMatch(
        /-webkit-backdrop-filter\s*:\s*blur\(16px\)\s+saturate\(180%\);/i,
      );
      expect(block, `Missing backdrop-filter blur(16px) saturate(180%) on ${selector}`).toMatch(
        /(?<!-webkit-)backdrop-filter\s*:\s*blur\(16px\)\s+saturate\(180%\);/i,
      );
    }
    const notifActiveBlock = extractCssBlock(headerScss, '.header-notif-btn--active');
    expect(notifActiveBlock).toContain('background-color: transparent;');
    expect(notifActiveBlock).toContain('background-image: var(--surface-tab-lens);');

    // Verify BottomTabBar.scss applies blur(16px) saturate(180%) on floating glass dock
    const bottomTabScss = stripCssComments(readProjectFile('src', 'components', 'BottomTabBar.scss'));
    const bottomTabBarBlock = extractCssBlock(bottomTabScss, '.bottom-tab-bar');
    expect(bottomTabBarBlock).toMatch(
      /-webkit-backdrop-filter\s*:\s*blur\(16px\)\s+saturate\(180%\);/i,
    );
    expect(bottomTabBarBlock).toMatch(
      /(?<!-webkit-)backdrop-filter\s*:\s*blur\(16px\)\s+saturate\(180%\);/i,
    );

    // Verify single-layer frosted sheets & toast (blur(22px) saturate(180%), no double-stacked alpha)
    const notifSheetScss = stripCssComments(
      readProjectFile('src', 'components', 'NotificationsSheet.scss'),
    );
    const notifSheetCardBlock = extractCssBlock(notifSheetScss, '.notif-sheet-card');
    expect(notifSheetCardBlock).toContain('background-color: transparent;');
    expect(notifSheetCardBlock).toContain('background-image: var(--glass-sheet-gradient);');
    expect(notifSheetCardBlock).toMatch(
      /-webkit-backdrop-filter\s*:\s*blur\(22px\)\s+saturate\(180%\);/i,
    );
    expect(notifSheetCardBlock).toMatch(
      /(?<!-webkit-)backdrop-filter\s*:\s*blur\(22px\)\s+saturate\(180%\);/i,
    );
    const notifSheetTabActiveBlock = extractCssBlock(notifSheetScss, '.notif-sheet-tab--active');
    expect(notifSheetTabActiveBlock).toContain('background-color: transparent;');
    expect(notifSheetTabActiveBlock).toContain('background-image: var(--surface-tab-lens);');

    const notifToastScss = stripCssComments(
      readProjectFile('src', 'components', 'NotificationToast.scss'),
    );
    const notifToastCardBlock = extractCssBlock(notifToastScss, '.notif-toast-card');
    expect(notifToastCardBlock).toContain('background-color: transparent;');
    expect(notifToastCardBlock).toContain('background-image: var(--glass-sheet-gradient);');
    expect(notifToastCardBlock).toMatch(
      /-webkit-backdrop-filter\s*:\s*blur\(22px\)\s+saturate\(180%\);/i,
    );
    expect(notifToastCardBlock).toMatch(
      /(?<!-webkit-)backdrop-filter\s*:\s*blur\(22px\)\s+saturate\(180%\);/i,
    );

    const forwardSheetScss = stripCssComments(
      readProjectFile('src', 'components', 'ForwardPostSheet.scss'),
    );
    const forwardSheetCardBlock = extractCssBlock(forwardSheetScss, '.forward-sheet-card');
    expect(forwardSheetCardBlock).toContain('background-color: transparent;');
    expect(forwardSheetCardBlock).toContain('background-image: var(--glass-sheet-gradient);');
    expect(forwardSheetCardBlock).toMatch(
      /-webkit-backdrop-filter\s*:\s*blur\(22px\)\s+saturate\(180%\);/i,
    );
    expect(forwardSheetCardBlock).toMatch(
      /(?<!-webkit-)backdrop-filter\s*:\s*blur\(22px\)\s+saturate\(180%\);/i,
    );
    const forwardTabActiveBlock = extractCssBlock(forwardSheetScss, '.forward-tab-pill--active');
    expect(forwardTabActiveBlock).toContain('background-color: transparent;');
    expect(forwardTabActiveBlock).toContain('background-image: var(--surface-tab-lens);');

    // Verify LynxInput.scss applies single-layer glass ONLY on .lynx-input-box--glass-pill (not default .lynx-input-box)
    const lynxInputScss = stripCssComments(readProjectFile('src', 'components', 'LynxInput.scss'));
    const defaultInputBlock = extractCssBlock(lynxInputScss, '.lynx-input-box');
    expect(defaultInputBlock).not.toMatch(/backdrop-filter\s*:/i);
    const glassPillInputBlock = extractCssBlock(lynxInputScss, '.lynx-input-box--glass-pill');
    expect(glassPillInputBlock).toContain('background-color: transparent;');
    expect(glassPillInputBlock).toContain('background-image: var(--glass-gradient);');
    expect(glassPillInputBlock).toMatch(
      /-webkit-backdrop-filter\s*:\s*blur\(16px\)\s+saturate\(180%\);/i,
    );
    expect(glassPillInputBlock).toMatch(
      /(?<!-webkit-)backdrop-filter\s*:\s*blur\(16px\)\s+saturate\(180%\);/i,
    );
    const lynxInputBlurCount = (lynxInputScss.match(/^\s*backdrop-filter\s*:\s*blur\(/gim) ?? [])
      .length;
    expect(lynxInputBlurCount).toBe(1);

    // Verify HomeScreen.scss applies single-layer glass ONLY on detached circular refresh orb (.home-icon-btn / .home-refresh-btn)
    const homeScss = stripCssComments(readProjectFile('src', 'screens', 'HomeScreen.scss'));
    const refreshOrbBlock = extractCssBlock(homeScss, '.home-refresh-btn');
    expect(refreshOrbBlock).toContain('background-color: transparent;');
    expect(refreshOrbBlock).toContain('background-image: var(--glass-gradient);');
    expect(refreshOrbBlock).toMatch(
      /-webkit-backdrop-filter\s*:\s*blur\(16px\)\s+saturate\(180%\);/i,
    );
    expect(refreshOrbBlock).toMatch(
      /(?<!-webkit-)backdrop-filter\s*:\s*blur\(16px\)\s+saturate\(180%\);/i,
    );
    const homeBlurCount = (homeScss.match(/^\s*backdrop-filter\s*:\s*blur\(/gim) ?? []).length;
    expect(homeBlurCount).toBe(1);

    // Verify ChatScreen.scss keeps .chat-thread-header & .chat-composer transparent (backdrop-filter: none)
    // and applies single-layer glass ONLY on detached orbs, pills, toolbar controls (16px) & sheet card (22px)
    const chatScss = stripCssComments(readProjectFile('src', 'screens', 'ChatScreen.scss'));
    for (const transparentWrapper of ['.chat-thread-header', '.chat-composer']) {
      const wrapperBlock = extractCssBlock(chatScss, transparentWrapper);
      expect(wrapperBlock, `${transparentWrapper} must remain transparent`).toContain(
        'background-color: transparent;',
      );
      expect(wrapperBlock, `${transparentWrapper} must not apply backdrop blur`).toMatch(
        /backdrop-filter\s*:\s*none;/i,
      );
    }

    const detachedChatGlassBlocks: Array<{
      selector: string;
      expectedImage: string | null;
      blurPx: number;
    }> = [
      { selector: '.chat-toolbar-primary-btn', expectedImage: 'var(--glass-gradient)', blurPx: 16 },
      { selector: '.chat-header-orb', expectedImage: 'var(--glass-gradient)', blurPx: 16 },
      { selector: '.chat-header-pill', expectedImage: 'var(--glass-gradient)', blurPx: 16 },
      { selector: '.chat-header-offline-pill', expectedImage: null, blurPx: 16 },
      { selector: '.chat-send-btn--idle', expectedImage: 'var(--glass-gradient)', blurPx: 16 },
      { selector: '.chat-sheet-card', expectedImage: 'var(--glass-sheet-gradient)', blurPx: 22 },
    ];
    const totalChatBlurCount = (chatScss.match(/^\s*backdrop-filter\s*:\s*blur\(/gim) ?? []).length;
    expect(totalChatBlurCount).toBe(detachedChatGlassBlocks.length);
    expect(chatScss).toContain('.chat-toolbar-icon-btn,');

    for (const { selector, expectedImage, blurPx } of detachedChatGlassBlocks) {
      const block = extractCssBlock(chatScss, selector);
      const webkitPattern = new RegExp(
        `-webkit-backdrop-filter\\s*:\\s*blur\\(${blurPx}px\\)\\s+saturate\\(180%\\);`,
        'i',
      );
      const stdPattern = new RegExp(
        `(?<!-webkit-)backdrop-filter\\s*:\\s*blur\\(${blurPx}px\\)\\s+saturate\\(180%\\);`,
        'i',
      );
      expect(
        block,
        `Missing -webkit-backdrop-filter blur(${blurPx}px) saturate(180%) on ${selector}`,
      ).toMatch(webkitPattern);
      expect(
        block,
        `Missing backdrop-filter blur(${blurPx}px) saturate(180%) on ${selector}`,
      ).toMatch(stdPattern);
      if (expectedImage) {
        expect(block, `Expected single-layer transparent bg on ${selector}`).toContain(
          'background-color: transparent;',
        );
        expect(block, `Expected ${expectedImage} on ${selector}`).toContain(
          `background-image: ${expectedImage};`,
        );
      } else {
        expect(block, `Expected single-layer translucent fill without double gradient on ${selector}`).not.toContain(
          'background-image:',
        );
      }
    }

    // Verify ChatScreen.scss .a11y-reduce-transparency fallbacks keep wrappers transparent and detached controls solid
    expect(chatScss).toContain('.app-shell.a11y-reduce-transparency .chat-thread-shell .chat-thread-header');
    expect(chatScss).toContain('.app-shell.a11y-reduce-transparency .chat-thread-shell .chat-composer');
    for (const chatReducedSelector of [
      '.chat-header-orb',
      '.chat-header-pill',
      '.chat-send-btn--idle',
      '.chat-toolbar-icon-btn',
      '.chat-toolbar-primary-btn',
      '.chat-header-offline-pill',
      '.chat-sheet-card',
    ]) {
      expect(chatScss).toContain(`.app-shell.a11y-reduce-transparency ${chatReducedSelector}`);
    }
    const chatReducedGlassBlock = extractCssBlock(
      chatScss,
      '.app-shell.a11y-reduce-transparency .chat-header-orb',
    );
    expect(chatReducedGlassBlock).toContain('backdrop-filter: none;');
    expect(chatReducedGlassBlock).toContain('background-image: none;');
    expect(chatReducedGlassBlock).toContain('background-color: var(--surface-glass-regular);');
    const chatReducedSheetBlock = extractCssBlock(
      chatScss,
      '.app-shell.a11y-reduce-transparency .chat-sheet-card',
    );
    expect(chatReducedSheetBlock).toContain('backdrop-filter: none;');
    expect(chatReducedSheetBlock).toContain('background-image: none;');
    expect(chatReducedSheetBlock).toContain('background-color: var(--surface-glass-sheet);');

    // Verify app.scss only uses backdrop-filter: none under .app-shell.a11y-reduce-transparency and restores solid fallbacks
    const appScss = stripCssComments(readProjectFile('src', 'styles', 'app.scss'));
    expect(appScss.match(/^\s*backdrop-filter\s*:.*$/gim) ?? []).toEqual([
      '  backdrop-filter: none;',
    ]);
    for (const reducedSelector of [
      '.header-glass-pill',
      '.header-child-title-pill',
      '.header-back-btn',
      '.header-notif-btn',
      '.header-auth',
      '.bottom-tab-bar',
      '.notif-sheet-card',
      '.notif-toast-card',
      '.forward-sheet-card',
      '.chat-sheet-card',
      '.lynx-input-box--glass-pill',
      '.home-refresh-btn',
      '.bottom-tab-item--active',
    ]) {
      expect(appScss).toContain(`.app-shell.a11y-reduce-transparency ${reducedSelector}`);
    }
    const appReducedGlassPill = extractAllCssBlocksContaining(
      appScss,
      '.app-shell.a11y-reduce-transparency .header-glass-pill',
    );
    expect(appReducedGlassPill).toContain('backdrop-filter: none;');
    expect(appReducedGlassPill).toContain('background-color: var(--surface-glass-regular);');
    expect(appReducedGlassPill).toContain('background-image: none;');

    const appReducedBottomBar = extractAllCssBlocksContaining(
      appScss,
      '.app-shell.a11y-reduce-transparency .bottom-tab-bar',
    );
    expect(appReducedBottomBar).toContain('backdrop-filter: none;');
    expect(appReducedBottomBar).toContain('background-color: var(--surface-glass-regular);');
    expect(appReducedBottomBar).toContain('background-image: none;');

    const appReducedSolidSheet = extractAllCssBlocksContaining(
      appScss,
      '.app-shell.a11y-reduce-transparency .notif-sheet-card',
    );
    expect(appReducedSolidSheet).toContain('backdrop-filter: none;');
    expect(appReducedSolidSheet).toContain('background-color: var(--surface-glass-sheet);');
    expect(appReducedSolidSheet).toContain('background-image: none;');

    const appReducedSolidToast = extractAllCssBlocksContaining(
      appScss,
      '.app-shell.a11y-reduce-transparency .notif-toast-card',
    );
    expect(appReducedSolidToast).toContain('backdrop-filter: none;');
    expect(appReducedSolidToast).toContain('background-color: var(--surface-glass-toast);');
    expect(appReducedSolidToast).toContain('background-image: none;');

    const appReducedSolidTab = extractAllCssBlocksContaining(
      appScss,
      '.app-shell.a11y-reduce-transparency .bottom-tab-item--active',
    );
    expect(appReducedSolidTab).toContain('background-color: var(--surface-tab-active);');
    expect(appReducedSolidTab).toContain('background-image: none;');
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

  it('enforces Borderless Liquid Glass Invariant: border: none (or 0) and ZERO 1px solid borders on default glass/control states outside .a11y-* overrides', () => {
    const borderlessTargets: Array<{ selector: string; ownerPath: string[] }> = [
      { selector: '.header-glass-pill', ownerPath: ['src', 'components', 'HeaderBar.scss'] },
      { selector: '.header-back-btn', ownerPath: ['src', 'components', 'HeaderBar.scss'] },
      { selector: '.header-notif-btn', ownerPath: ['src', 'components', 'HeaderBar.scss'] },
      { selector: '.header-auth', ownerPath: ['src', 'components', 'HeaderBar.scss'] },
      { selector: '.bottom-tab-bar', ownerPath: ['src', 'components', 'BottomTabBar.scss'] },
      {
        selector: '.bottom-tab-item--active',
        ownerPath: ['src', 'components', 'BottomTabBar.scss'],
      },
      {
        selector: '.lynx-input-box--glass-pill',
        ownerPath: ['src', 'components', 'LynxInput.scss'],
      },
      { selector: '.home-refresh-btn', ownerPath: ['src', 'screens', 'HomeScreen.scss'] },
      { selector: '.home-all-pill', ownerPath: ['src', 'screens', 'HomeScreen.scss'] },
      { selector: '.post-card-action-pill', ownerPath: ['src', 'components', 'PostCard.scss'] },
      { selector: '.chat-header-orb', ownerPath: ['src', 'screens', 'ChatScreen.scss'] },
      { selector: '.chat-header-pill', ownerPath: ['src', 'screens', 'ChatScreen.scss'] },
      { selector: '.chat-send-btn', ownerPath: ['src', 'screens', 'ChatScreen.scss'] },
      { selector: '.btn-primary', ownerPath: ['src', 'styles', 'app.scss'] },
      { selector: '.btn-outline', ownerPath: ['src', 'styles', 'app.scss'] },
      { selector: '.post-card', ownerPath: ['src', 'components', 'PostCard.scss'] },
      { selector: '.card-surface', ownerPath: ['src', 'styles', 'app.scss'] },
      { selector: '.notif-sheet-card', ownerPath: ['src', 'components', 'NotificationsSheet.scss'] },
      { selector: '.forward-sheet-card', ownerPath: ['src', 'components', 'ForwardPostSheet.scss'] },
      {
        selector: '.external-share-sheet-card',
        ownerPath: ['src', 'components', 'ExternalShareSheet.scss'],
      },
      {
        selector: '.delete-post-sheet-card',
        ownerPath: ['src', 'components', 'DeletePostSheet.scss'],
      },
      {
        selector: '.incoming-call-sheet-card',
        ownerPath: ['src', 'components', 'IncomingCallSheet.scss'],
      },
      { selector: '.chat-sheet-card', ownerPath: ['src', 'screens', 'ChatScreen.scss'] },
    ];

    const allScssFiles = collectFilesRecursive(SRC_DIR, (p) => p.endsWith('.scss'));
    const parsedByFile = new Map<string, Array<{ selectors: string[]; body: string }>>();
    for (const filePath of allScssFiles) {
      parsedByFile.set(filePath, extractTopLevelCssRules(fs.readFileSync(filePath, 'utf8')));
    }

    for (const { selector, ownerPath } of borderlessTargets) {
      const ownerFullPath = path.join(PROJECT_ROOT, ...ownerPath);
      const ownerRules = parsedByFile.get(ownerFullPath) ?? [];

      // 1. Default rule in owning SCSS must explicitly set border: none; (or border: 0;)
      const defaultRule = ownerRules.find((rule) =>
        rule.selectors.some(
          (s) =>
            s === selector &&
            !s.includes('.a11y-reduce-transparency') &&
            !s.includes('.a11y-more-contrast'),
        ),
      );
      expect(
        defaultRule,
        `Missing default rule for ${selector} in ${ownerPath.join('/')}`,
      ).toBeDefined();
      expect(
        defaultRule!.body,
        `${selector} default state must declare border: none or border: 0`,
      ).toMatch(/\bborder\s*:\s*(none|0)\s*;/i);
      expect(
        defaultRule!.body,
        `${selector} default state must not declare a 1px solid border`,
      ).not.toMatch(/\bborder(?:-(?:top|right|bottom|left))?\s*:\s*1px\s+solid\b/i);

      // 2. Across ALL SCSS files in src/, 1px solid border on this selector is allowed ONLY under .a11y-reduce-transparency or .a11y-more-contrast
      for (const [filePath, rules] of parsedByFile.entries()) {
        for (const rule of rules) {
          const matchingSelectors = rule.selectors.filter((s) =>
            selectorMatchesClass(s, selector),
          );
          if (matchingSelectors.length === 0) continue;

          if (/\bborder(?:-(?:top|right|bottom|left))?\s*:\s*1px\s+solid\b/i.test(rule.body)) {
            for (const matchedSel of matchingSelectors) {
              const isA11yScoped =
                matchedSel.includes('.a11y-reduce-transparency') ||
                matchedSel.includes('.a11y-more-contrast');
              expect(
                isA11yScoped,
                `Disallowed default 1px solid border on "${matchedSel}" in ${path.relative(PROJECT_ROOT, filePath)}`,
              ).toBe(true);
            }
            expect(
              rule.body,
              `Expected a11y border override on ${selector} to use 1px solid var(--border-strong)`,
            ).toMatch(/\bborder(?:-(?:top|right|bottom|left))?\s*:\s*1px\s+solid\s+var\(--border-strong\)\s*;/i);
          }
        }
      }
    }
  });

  it('defines Lynx-safe .app-shell.a11y-* StyleRule selectors, host shell @media a11y rules, and android-web-shell theme-color #07080c', () => {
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
    expect(androidHtml).toMatch(/<meta\s+name="theme-color"\s+content="#07080c"\s*\/?>/i);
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
      '--chrome-top:calc(64px + max(var(--safe-top, 0px), env(safe-area-inset-top, 0px)));',
    );
    expect(homeStyle).toContain(
      '--chrome-bottom:calc(80px + max(var(--safe-bottom, 0px), env(safe-area-inset-bottom, 0px)));',
    );

    // 2. Child route (post-detail): hides BottomTabBar and resets --chrome-bottom to 0px
    fireEvent.tap(getByText(MOCK_POST.title));
    await waitFor(() => {
      expect(container.querySelector('.bottom-tab-bar')).toBeNull();
      expect(container.querySelector('.header-bar')).not.toBeNull();
      const detailStyle = container.querySelector('.app-shell')?.getAttribute('style') ?? '';
      expect(detailStyle).toContain(
        '--chrome-top:calc(64px + max(var(--safe-top, 0px), env(safe-area-inset-top, 0px)));',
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

  it('HeaderBar renders detached Liquid Glass pills/orbs, explicit top breathing padding, 44x44 hit targets, and copper BrandLogo', () => {
    const headerScss = readProjectFile('src', 'components', 'HeaderBar.scss');
    const wrapperBlock = extractCssBlock(headerScss, '.header-wrapper');
    const backBlock = extractCssBlock(headerScss, '.header-back-btn');
    const notifBlock = extractCssBlock(headerScss, '.header-notif-btn');
    const authBlock = extractCssBlock(headerScss, '.header-auth');

    expect(wrapperBlock).toContain(
      'padding: calc(10px + max(var(--safe-top, 0px), env(safe-area-inset-top, 0px)))',
    );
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
    expect(wrapper?.querySelector('.header-brand.header-glass-pill')).not.toBeNull();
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
    expect(
      childHeader.container.querySelector('.header-child-title-pill.header-glass-pill'),
    ).not.toBeNull();
    childHeader.unmount();
  });

  it('BottomTabBar renders .bottom-tab-wrapper + .bottom-tab-scroll-fade + borderless .bottom-tab-bar + optical .bottom-tab-item--active lens', () => {
    const tabScss = readProjectFile('src', 'components', 'BottomTabBar.scss');
    const barBlock = extractCssBlock(tabScss, '.bottom-tab-bar');
    const activeBlock = extractCssBlock(tabScss, '.bottom-tab-item--active');
    expect(barBlock).not.toContain('--safe-bottom');
    expect(barBlock).toContain('border: none;');
    expect(barBlock).toContain('border-radius: var(--radius-capsule, 999px);');
    expect(barBlock).toContain('background-color: transparent;');
    expect(barBlock).toContain('background-image: var(--glass-gradient);');
    expect(activeBlock).toContain('border: none;');
    expect(activeBlock).not.toMatch(/border\s*:\s*1px\s+solid/i);
    expect(activeBlock).toContain('background-color: transparent;');
    expect(activeBlock).toContain('background-image: var(--surface-tab-lens);');
    expect(activeBlock).toContain('box-shadow: var(--tab-lens-shadow);');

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
    expect(bar?.querySelectorAll('.bottom-tab-item').length).toBe(4);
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
      { theme: 'light', token: 'var(--accent-ink)', expectedHex: '#0066cc' },
      { theme: 'light', token: 'var(--color-01)', expectedHex: '#1c1c1e' },
      { theme: 'dark', token: 'var(--brand-amp)', expectedHex: '#d9823b' },
      { theme: 'dark', token: 'var(--accent-ink)', expectedHex: '#409cff' },
      { theme: 'dark', token: 'var(--color-01)', expectedHex: '#f5f5f7' },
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

  it('updates --safe-top and --safe-bottom reactively on GlobalEventEmitter safeAreaInsetsChanged and cleans up listener on unmount', async () => {
    const headerScss = readProjectFile('src', 'components', 'HeaderBar.scss');
    const wrapperBlock = extractCssBlock(headerScss, '.header-wrapper');
    expect(wrapperBlock).toContain(
      'padding: calc(10px + max(var(--safe-top, 0px), env(safe-area-inset-top, 0px)))',
    );

    const lynxObj = getLynxObj();
    lynxObj.__globalProps = {
      apiBaseUrl: 'http://localhost:3001',
      safeAreaTop: 0,
      safeAreaBottom: 0,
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
      const style = container.querySelector('.app-shell')?.getAttribute('style') ?? '';
      expect(style).toContain('--safe-top:0px;');
      expect(style).toContain('--safe-bottom:0px;');
      const safeCall = addSpy.mock.calls.find(([evt]) => evt === 'safeAreaInsetsChanged');
      expect(safeCall).toBeDefined();
      registeredHandler = safeCall?.[1];
    });

    act(() => {
      realEmitter!.emit?.('safeAreaInsetsChanged', [{ safeAreaTop: 44, safeAreaBottom: 24 }]);
    });

    await waitFor(() => {
      const style = container.querySelector('.app-shell')?.getAttribute('style') ?? '';
      expect(style).toContain('--safe-top:44px;');
      expect(style).toContain('--safe-bottom:24px;');
      expect(style).toContain(
        '--chrome-top:calc(64px + max(var(--safe-top, 0px), env(safe-area-inset-top, 0px)));',
      );
      expect(style).toContain(
        '--chrome-bottom:calc(80px + max(var(--safe-bottom, 0px), env(safe-area-inset-bottom, 0px)));',
      );
    });

    unmount();
    expect(removeSpy).toHaveBeenCalledWith('safeAreaInsetsChanged', registeredHandler);
  });

  it('bridges detectA11yFlags, __cncSafeAreaInsets, and GlobalEventEmitter events in web-preview and android-web-shell hosts', () => {
    const sharedHostBridge = readProjectFile('android-web-shell', 'src', 'shell', 'useLynxHostBridge.ts');
    const webPreviewApp = `${readProjectFile('web-preview', 'src', 'App.tsx')}\n${sharedHostBridge}`;
    const androidWebShellApp = `${readProjectFile('android-web-shell', 'src', 'App.tsx')}\n${sharedHostBridge}`;

    for (const hostTsx of [webPreviewApp, androidWebShellApp]) {
      expect(hostTsx).toContain('detectA11yFlags');
      expect(hostTsx).toContain("sendGlobalEvent('a11yChanged'");
      expect(hostTsx).toContain('__cncSafeAreaInsets');
      expect(hostTsx).toContain("sendGlobalEvent('safeAreaInsetsChanged'");
      expect(hostTsx).toContain('themePreset');
    }
  });

  it('supports all 14 synchronized theme presets on .app-shell and resolves NavIcon tokens including var(--prominent-fg)', async () => {
    const tokensScss = readProjectFile('src', 'styles', '_tokens.scss');
    expect(MOBILE_THEME_PRESETS.length).toBe(14);
    expect(MOBILE_THEME_PRESETS.filter((p) => p.category === 'signature').length).toBe(6);
    expect(MOBILE_THEME_PRESETS.filter((p) => p.category === 'iconic').length).toBe(8);

    for (const presetId of [
      'espresso-roast',
      'cyber-indigo',
      'matcha-zen',
      'nordic-aurora',
      'rose-noir',
      'catppuccin',
      'tokyo-night',
      'dracula',
      'gruvbox',
      'solarized',
      'kanagawa',
      'monokai-pro',
      'geist-mono',
    ]) {
      expect(tokensScss).toContain(`.app-shell.theme-light.preset-${presetId}`);
      expect(tokensScss).toContain(`.app-shell.theme-dark.preset-${presetId}`);
    }

    // geist-mono Dark sets dark foreground on platinum #f5f5f5 prominent fill
    const geistDarkBlock = extractCssBlock(tokensScss, '.app-shell.theme-dark.preset-geist-mono');
    expect(geistDarkBlock).toContain('--prominent-fg: #0a0a0a;');

    const espressoView = render(
      <AppProvider initialTheme="dark" initialThemePreset="espresso-roast" initialLocale="vi">
        <NavIcon name="home" size={21} color="var(--accent-ink)" filled />
      </AppProvider>,
    );
    const espressoSvg = decodeSvgDataUri(
      espressoView.container.querySelector('image')?.getAttribute('src') ?? null,
    );
    expect(espressoSvg).toContain('#f0a35e');
    espressoView.unmount();

    const geistDarkIconView = render(
      <AppProvider initialTheme="dark" initialThemePreset="geist-mono" initialLocale="en">
        <NavIcon name="check" size={14} color="var(--prominent-fg)" />
      </AppProvider>,
    );
    const geistDarkSvg = decodeSvgDataUri(
      geistDarkIconView.container.querySelector('image')?.getAttribute('src') ?? null,
    );
    expect(geistDarkSvg).toContain('#0a0a0a');
    geistDarkIconView.unmount();

    const catppuccinDarkIconView = render(
      <AppProvider initialTheme="dark" initialThemePreset="catppuccin" initialLocale="en">
        <NavIcon name="check" size={14} color="var(--prominent-fg)" />
      </AppProvider>,
    );
    const catppuccinDarkSvg = decodeSvgDataUri(
      catppuccinDarkIconView.container.querySelector('image')?.getAttribute('src') ?? null,
    );
    expect(catppuccinDarkSvg).toContain('#ffffff');
    catppuccinDarkIconView.unmount();

    getLynxObj().__globalProps = {
      apiBaseUrl: 'http://localhost:3001',
      theme: 'dark',
      themePreference: 'dark',
      themePreset: 'catppuccin',
      locale: 'vi',
    };
    const appView = render(<App />);
    await waitFor(() => {
      const shell = appView.container.querySelector('.app-shell');
      expect(shell?.classList.contains('preset-catppuccin')).toBe(true);
    });
    appView.unmount();
  });

  it('enforces WCAG 2.1 contrast ratios across all 14 presets in both Light and Dark modes', () => {
    const relativeLuminance = (hex: string): number => {
      const clean = hex.replace('#', '');
      const [r, g, b] = [0, 2, 4].map((offset) => {
        const srgb = Number.parseInt(clean.slice(offset, offset + 2), 16) / 255;
        return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };

    const contrastRatio = (fg: string, bg: string): number => {
      const l1 = relativeLuminance(fg);
      const l2 = relativeLuminance(bg);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    const bannedAmber = new RegExp(`#f5${'9e0b'}`, 'i');

    for (const preset of MOBILE_THEME_PRESETS) {
      for (const mode of ['light', 'dark'] as const) {
        const colors = preset[mode];
        for (const [tokenName, hexValue] of Object.entries(colors)) {
          expect(
            hexValue,
            `Unexpected banned amber in ${preset.id}.${mode}.${tokenName}`,
          ).not.toMatch(bannedAmber);
        }

        expect(
          contrastRatio(colors.inkPrimary, colors.canvasBg),
          `${preset.id} ${mode} inkPrimary vs canvasBg`,
        ).toBeGreaterThanOrEqual(7.0);
        expect(
          contrastRatio(colors.inkPrimary, colors.cardBg),
          `${preset.id} ${mode} inkPrimary vs cardBg`,
        ).toBeGreaterThanOrEqual(7.0);
        expect(
          contrastRatio(colors.inkSecondary, colors.cardBg),
          `${preset.id} ${mode} inkSecondary vs cardBg`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(colors.inkMuted, colors.cardBg),
          `${preset.id} ${mode} inkMuted vs cardBg`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(colors.placeholderInk, colors.cardBg),
          `${preset.id} ${mode} placeholderInk vs cardBg`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(colors.accentInk, colors.cardBg),
          `${preset.id} ${mode} accentInk vs cardBg`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(colors.pillSelectedFg, colors.pillSelectedBg),
          `${preset.id} ${mode} pillSelectedFg vs pillSelectedBg`,
        ).toBeGreaterThanOrEqual(7.0);

        for (const statusKey of ['successInk', 'dangerInk', 'infoInk', 'warningInk'] as const) {
          expect(
            contrastRatio(colors[statusKey], colors.cardBg),
            `${preset.id} ${mode} ${statusKey} vs cardBg`,
          ).toBeGreaterThanOrEqual(4.5);
        }

        const minAccentBtnContrast =
          preset.category === 'iconic' || mode === 'light' ? 4.5 : 3.5;
        expect(
          contrastRatio(colors.accentFg, colors.accentFill),
          `${preset.id} ${mode} accentFg vs accentFill`,
        ).toBeGreaterThanOrEqual(minAccentBtnContrast);
      }
    }

    const geistMono = MOBILE_THEME_PRESETS.find((p) => p.id === 'geist-mono');
    expect(geistMono?.dark.accentFg).toBe('#0a0a0a');
    expect(
      contrastRatio(geistMono!.dark.accentFg, geistMono!.dark.accentFill),
    ).toBeGreaterThanOrEqual(15.0);
  });
});
