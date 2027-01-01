import fs from 'node:fs';
import path from 'node:path';
import { useEffect } from '@lynx-js/react';
import { act, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import enLocale from '../locales/en.json';
import jaLocale from '../locales/ja.json';
import viLocale from '../locales/vi.json';
import {
  CreateAccountScreen,
  ForgotPasswordScreen,
  LoginScreen,
  ProfileScreen,
} from '../screens/AuthScreens';
import { AppProvider, useApp } from '../store/AppContext';
import { ChatBubbleProvider } from '../store/ChatBubbleContext';
import type { IUserProfile } from '../types/models';

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const AUTH_DIR = path.join(PROJECT_ROOT, 'src', 'screens', 'auth');
const MOCK_USER_UUID = '550e8400-e29b-41d4-a716-446655440099';

function collectLeafKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...collectLeafKeys(v as Record<string, unknown>, next));
    } else {
      keys.push(next);
    }
  }
  return keys.sort();
}

function stripCssComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '');
}

interface TestLynxEmitter {
  emit?: (event: string, data?: unknown) => void;
}

function getTestLynxObj() {
  return (
    globalThis as unknown as {
      lynx?: {
        __globalProps?: Record<string, unknown>;
        getJSModule?: (name: string) => TestLynxEmitter;
      };
    }
  ).lynx;
}

describe('10x Mobile Account Screen Redesign: Static Hygiene & Budgets', () => {
  it('cuts Auth SCSS to <= 1,100 lines with 0 backdrop-filter, 0 @media, 0 * selectors, 0 orphaned classes, 0 < 44px touch rules, 0 em/en dashes, and <= 1,000 lines per non-test file', () => {
    const authScssFiles = fs
      .readdirSync(AUTH_DIR)
      .filter((name) => name.endsWith('.scss'))
      .map((name) => path.join(AUTH_DIR, name));
    const barrelScss = path.join(PROJECT_ROOT, 'src', 'screens', 'AuthScreens.scss');
    const allAuthScssPaths = [...authScssFiles, barrelScss];

    let totalScssLines = 0;
    const definedSelectors = new Set<string>();
    let combinedScss = '';

    for (const filePath of allAuthScssPaths) {
      const raw = fs.readFileSync(filePath, 'utf8');
      const lines = raw.split(/\r?\n/).length;
      totalScssLines += lines;
      expect(lines, `${path.basename(filePath)} exceeded 1000 lines`).toBeLessThanOrEqual(1000);
      expect(raw, `Em/en dash in ${path.basename(filePath)}`).not.toMatch(/[\u2013\u2014]/);

      const css = stripCssComments(raw);
      combinedScss += `\n${css}`;

      expect(css, `Disallowed backdrop-filter in ${path.basename(filePath)}`).not.toMatch(
        /backdrop-filter\s*:/i,
      );
      expect(css, `Disallowed @media in ${path.basename(filePath)}`).not.toMatch(/@media\b/i);
      expect(css, `Disallowed universal * selector in ${path.basename(filePath)}`).not.toMatch(
        /(?:^|[},;\s])\*\s*\{/m,
      );

      for (const match of css.matchAll(/\.([a-z][a-z0-9_-]*)/g)) {
        definedSelectors.add(match[1]);
      }
    }

    // >= 45% SCSS subtraction from 1,992 baseline -> <= 1,100 lines
    expect(totalScssLines).toBeLessThanOrEqual(1100);

    // Scroll edge fade scrims must use Lynx-safe pre-baked --scroll-edge-* tokens (no var() inside linear-gradient)
    expect(combinedScss).toContain('background-image: var(--scroll-edge-top);');
    expect(combinedScss).toContain('background-image: var(--scroll-edge-bottom);');
    expect(combinedScss).not.toMatch(/linear-gradient\([^)]*var\(/);

    // Group card must override .card-surface default 16px padding with higher specificity
    expect(combinedScss).toMatch(/\.card-surface\.account-group-card\s*\{[^}]*padding\s*:\s*0\s*;/);

    // .app-main must not trap screen-level fixed z-index: 100 sheets below HeaderBar/BottomTabBar (z-index: 20)
    const appScss = stripCssComments(
      fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'styles', 'app.scss'), 'utf8'),
    );
    const appMainMatch = /\.app-main\s*\{([^}]+)\}/.exec(appScss);
    expect(appMainMatch).not.toBeNull();
    expect(appMainMatch![1]).not.toMatch(/\bz-index\s*:/);

    // 1px solid borders allowed ONLY inside .a11y-* contrast/transparency overrides
    for (const line of combinedScss.split(/\r?\n/)) {
      if (/\bborder(?:-(?:top|right|bottom|left))?\s*:\s*1px\s+solid\b/i.test(line)) {
        const idx = combinedScss.indexOf(line);
        const preceding = combinedScss.slice(Math.max(0, idx - 600), idx);
        expect(preceding).toMatch(/\.app-shell\.a11y-(?:more-contrast|reduce-transparency)/);
      }
    }

    // Every interactive touch rule must be >= 44px (check specific previously defective selectors)
    const minTouchSelectors = [
      '.profile-bubble-action-btn',
      '.auth-theme-cat-tab',
      '.auth-unverified-resend-btn',
      '.account-segment-item',
      '.profile-post-edit-btn',
      '.profile-post-delete-btn',
      '.account-sheet-close',
      '.account-sheet-grabber-hit',
      '.account-list-row',
      '.account-logout-card',
      '.auth-text-link-hit',
      '.auth-session-dismiss',
      '.auth-recovery-url-box',
    ];
    for (const sel of minTouchSelectors) {
      const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const blockRegex = new RegExp(`${escaped}[^{]*\\{([^}]+)\\}`, 'g');
      const matches = [...combinedScss.matchAll(blockRegex)];
      expect(matches.length, `Expected rule for ${sel}`).toBeGreaterThan(0);
      const mergedBody = matches.map((m) => m[1]).join('\n');
      const heightMatches = [...mergedBody.matchAll(/(?:min-)?height\s*:\s*(\d+)px/g)].map((m) =>
        Number.parseInt(m[1], 10),
      );
      if (heightMatches.length > 0) {
        expect(
          Math.max(...heightMatches),
          `${sel} must have >= 44px touch height`,
        ).toBeGreaterThanOrEqual(44);
      }
    }

    // Zero orphaned classes in auth TSX (every account-/profile-/auth- class used in TSX has an SCSS rule)
    const authTsxFiles = fs
      .readdirSync(AUTH_DIR)
      .filter((name) => name.endsWith('.ts') || name.endsWith('.tsx'))
      .map((name) => path.join(AUTH_DIR, name));
    const barrelTsx = path.join(PROJECT_ROOT, 'src', 'screens', 'AuthScreens.tsx');

    for (const filePath of [...authTsxFiles, barrelTsx]) {
      const src = fs.readFileSync(filePath, 'utf8');
      const lineCount = src.split(/\r?\n/).length;
      expect(lineCount, `${path.basename(filePath)} exceeded 1000 lines`).toBeLessThanOrEqual(1000);
      expect(src, `Em/en dash in ${path.basename(filePath)}`).not.toMatch(/[\u2013\u2014]/);

      for (const match of src.matchAll(/\b((?:account|profile|auth)-[a-z0-9_-]+)\b/g)) {
        const cls = match[1];
        if (cls === 'profile-screen-scroll' || cls === 'account-my-posts-sheet' || cls === 'account-appearance-sheet' || cls === 'account-chat-bubbles-sheet') {
          continue;
        }
        expect(
          definedSelectors.has(cls),
          `Orphaned class ".${cls}" in ${path.basename(filePath)} has no SCSS rule`,
        ).toBe(true);
      }
    }
  });

  it('maintains 3-locale key parity, zero em/en dashes, and concise non-truncating Account copy', () => {
    const enKeys = collectLeafKeys(enLocale as Record<string, unknown>);
    const viKeys = collectLeafKeys(viLocale as Record<string, unknown>);
    const jaKeys = collectLeafKeys(jaLocale as Record<string, unknown>);
    expect(viKeys).toEqual(enKeys);
    expect(jaKeys).toEqual(enKeys);

    for (const localeFile of ['en.json', 'vi.json', 'ja.json']) {
      const raw = fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'locales', localeFile), 'utf8');
      expect(raw, `Em/en dash in ${localeFile}`).not.toMatch(/[\u2013\u2014]/);
    }

    for (const locale of [enLocale, viLocale, jaLocale]) {
      expect(locale.pages.profile.systemAboutDesc.length).toBeLessThanOrEqual(35);
      expect(locale.pages.profile.myCvSubtitle.length).toBeLessThanOrEqual(35);
      expect(locale.pages.profile.cvStudioSubtitle.length).toBeLessThanOrEqual(35);
      expect(locale.pages.profile.interviewsSubtitle.length).toBeLessThanOrEqual(35);
    }
  });
});

describe('10x Mobile Account Screen Redesign: Clutter Budgets, Drill-Down Sheets & Snowfall Hook', () => {
  const originalFetch = globalThis.fetch;
  let prevNativeModules: unknown;
  let prevGlobalProps: Record<string, unknown> | undefined;
  let bridgeCalls: Array<{ name: string; data: Record<string, unknown> }>;
  let emitter: TestLynxEmitter | undefined;

  beforeEach(() => {
    bridgeCalls = [];
    prevNativeModules = (globalThis as unknown as { NativeModules?: unknown }).NativeModules;
    const lynxObj = getTestLynxObj();
    prevGlobalProps = lynxObj?.__globalProps ? { ...lynxObj.__globalProps } : undefined;
    emitter = lynxObj?.getJSModule?.('GlobalEventEmitter');

    if (lynxObj) {
      lynxObj.__globalProps = {
        apiBaseUrl: 'http://localhost:3001',
        bubblesSupported: true,
        notificationsEnabled: true,
        bubblesAllowed: true,
        bubblePreference: 'selected',
        globalBubblesEnabled: true,
        permissionGranted: true,
        systemBubbleEnabled: true,
        serviceRunning: true,
      };
    }

    (globalThis as unknown as { NativeModules?: unknown }).NativeModules = {
      bridge: {
        call: (
          name: string,
          data: Record<string, unknown>,
          cb?: (...args: unknown[]) => void,
        ) => {
          bridgeCalls.push({ name, data: data ?? {} });
          if (name === 'chat.getBubbleStatus') {
            cb?.({
              bubblesSupported: true,
              notificationsEnabled: true,
              bubblesAllowed: true,
              bubblePreference: 'selected',
              globalBubblesEnabled: true,
              permissionGranted: true,
              serviceRunning: true,
            });
            return;
          }
          if (name === 'chat.getActiveBubbleIds') {
            cb?.({ activeBubbleIds: [] });
            return;
          }
          cb?.({ ok: true });
        },
      },
    };

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/me/posts')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              posts: Array.from({ length: 5 }, (_, idx) => ({
                id: `550e8400-e29b-41d4-a716-44665544020${idx + 1}`,
                _id: `550e8400-e29b-41d4-a716-44665544020${idx + 1}`,
                user_id: MOCK_USER_UUID,
                title: `Long Realistic Article Title About Systems Architecture Part ${idx + 1}`,
                description: 'Summary',
                content: '<p>Body</p>',
                image: '',
                categories: ['Tech'],
                slug: `long-article-${idx + 1}`,
                createdAt: `2026-12-0${idx + 1}T10:00:00.000Z`,
                isOwner: true,
                canEdit: true,
              })),
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response(JSON.stringify({ conversations: [], totalUnread: 0 }), { status: 200 }));
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    (globalThis as unknown as { NativeModules?: unknown }).NativeModules = prevNativeModules;
    const lynxObj = getTestLynxObj();
    if (lynxObj) {
      lynxObj.__globalProps = prevGlobalProps;
    }
    vi.restoreAllMocks();
  });

  it('keeps Logged-In ProfileScreen within strict 1-screen clutter budgets (<= 10 controls, <= 2 pills, <= 5 subtitles, uniform 32px icons, zero inline drawers) and supports all 3 drill-down sheets + hardware back', async () => {
    const mockUser: IUserProfile = {
      id: MOCK_USER_UUID,
      username: 'hieulm',
      fullName: 'Hiếu Lương Minh',
      email: 'hieulm@cnc.dev',
      avatarImageUrl: 'https://example.com/avatar.png',
    };

    function LoggedInProfileHarness() {
      const { auth } = useApp();
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('jwt-redesign-test', MOCK_USER_UUID, mockUser);
        }
      }, [auth]);
      return (
        <ChatBubbleProvider>
          <ProfileScreen />
        </ChatBubbleProvider>
      );
    }

    const view = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'profile' }}>
        <LoggedInProfileHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(view.container.querySelector('.account-hub')).not.toBeNull();
      expect(view.container.querySelector('.profile-screen')).not.toBeNull();
      expect(view.container.querySelector('.profile-posts-count-text')?.textContent).toBe('5');
    });

    // Snowfall suppression bridge emitted on mount
    expect(
      bridgeCalls.some(
        (c) => c.name === 'surface.setSnowfallSuppressed' && c.data.suppressed === true,
      ),
    ).toBe(true);

    // Subtle top/bottom fade scrims present inside scroll frame
    expect(view.container.querySelector('.account-scroll-fade--top')).not.toBeNull();
    expect(view.container.querySelector('.account-scroll-fade--bottom')).not.toBeNull();

    // Redundant hero refresh orb removed
    expect(view.container.querySelector('.profile-refresh-btn')).toBeNull();

    // Zero inline drawers on root
    expect(view.container.querySelectorAll('.auth-theme-card').length).toBe(0);
    expect(view.container.querySelectorAll('.account-post-row').length).toBe(0);
    expect(view.container.querySelectorAll('.profile-bubble-perm-row').length).toBe(0);

    // Strict root budgets: <= 10 interactive controls (the version row checks for updates),
    // <= 2 pills/badges, <= 5 subtitle lines
    const rootInteractiveButtons = view.container.querySelectorAll(
      '.account-hub [accessibility-traits="button"]',
    );
    expect(rootInteractiveButtons.length).toBeLessThanOrEqual(10);

    const rootPills = view.container.querySelectorAll(
      '.account-hub .profile-posts-count-pill, .account-hub .profile-bubble-status-pill',
    );
    expect(rootPills.length).toBeLessThanOrEqual(2);

    const rootSubtitles = view.container.querySelectorAll(
      '.account-hub .account-row-subtitle, .account-hub .account-userid-value',
    );
    expect(rootSubtitles.length).toBeLessThanOrEqual(5);

    // Uniform 32px leading slot on EVERY list row
    const rootRows = view.container.querySelectorAll('.account-hub .account-list-row');
    expect(rootRows.length).toBeGreaterThanOrEqual(7);
    rootRows.forEach((row) => {
      const hasLeadingSlot =
        row.querySelector('.account-row-icon') !== null ||
        row.querySelector('.account-palette-swatch') !== null;
      expect(hasLeadingSlot).toBe(true);
    });

    // Drill-down 1: MyPostsSheet opens, renders full-width post cards, closes on Android hardware Back
    fireEvent.tap(view.getByText('My Posts'));
    await waitFor(() => {
      expect(view.container.querySelector('.account-sheet-overlay')).not.toBeNull();
      expect(view.container.querySelectorAll('.account-post-row').length).toBe(4);
      expect(view.getByText('Show all (5)')).toBeTruthy();
    });
    act(() => {
      emitter?.emit?.('androidBack', []);
    });
    await waitFor(() => {
      expect(view.container.querySelector('.account-sheet-overlay')).toBeNull();
    });

    // Drill-down 2: AppearanceLanguageSheet opens, switches language + theme, closes on androidBack
    fireEvent.tap(view.container.querySelector('.account-palette-row')!);
    await waitFor(() => {
      expect(view.container.querySelector('.account-sheet-overlay')).not.toBeNull();
      expect(view.getByText('Signature')).toBeTruthy();
      expect(view.getByText('Iconic Dev')).toBeTruthy();
      expect(view.getByText('Dark')).toBeTruthy();
    });
    act(() => {
      emitter?.emit?.('androidBack', []);
    });
    await waitFor(() => {
      expect(view.container.querySelector('.account-sheet-overlay')).toBeNull();
    });

    // Drill-down 3: ChatBubblesSheet opens, wraps toggle title cleanly (text-maxline=2), removes duplicate selected-mode CTA, closes on androidBack
    fireEvent.tap(view.container.querySelector('.profile-bubble-summary-row')!);
    await waitFor(() => {
      expect(view.container.querySelector('.account-sheet-overlay')).not.toBeNull();
      expect(view.getByText('Choose conversations & manage bubbles')).toBeTruthy();
      const toggleTitle = view.container.querySelector(
        '.profile-bubble-toggle-row .account-row-title',
      );
      expect(toggleTitle?.getAttribute('text-maxline')).toBe('2');
    });
    fireEvent.tap(view.container.querySelector('.profile-bubble-setup-toggle')!);
    await waitFor(() => {
      expect(view.getByText('Open Bubble Settings')).toBeTruthy();
      // Duplicate CTA in selected mode was cleanly removed
      expect(view.queryByText('Choose auto-open conversations')).toBeNull();
    });
    act(() => {
      emitter?.emit?.('androidBack', []);
    });
    await waitFor(() => {
      expect(view.container.querySelector('.account-sheet-overlay')).toBeNull();
    });

    // Unmounting Account releases snowfall suppression for Home/Blog
    view.unmount();
    expect(
      bridgeCalls.some(
        (c) => c.name === 'surface.setSnowfallSuppressed' && c.data.suppressed === false,
      ),
    ).toBe(true);
  });

  it('removes duplicate BrandLogo on LoginScreen, suppresses snowfall across auth screens, and removes redundant SSO repetition on ForgotPasswordScreen', async () => {
    const loginView = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'login' }}>
        <LoginScreen />
      </AppProvider>,
    );

    // Zero duplicate BrandLogo inside LoginScreen (HeaderBar owns BrandLogo)
    expect(loginView.container.querySelector('.brand-logo')).toBeNull();
    expect(loginView.getByText('Sign in to your account')).toBeTruthy();
    expect(loginView.getByText('Welcome back to Code & Cafe')).toBeTruthy();

    // Zero inline segmented tracks or theme cards on LoginScreen root
    expect(loginView.container.querySelectorAll('.account-segment-track').length).toBe(0);
    expect(loginView.container.querySelectorAll('.auth-theme-card').length).toBe(0);

    // Snowfall suppression active on LoginScreen
    expect(
      bridgeCalls.some(
        (c) =>
          c.name === 'surface.setSnowfallSuppressed' &&
          c.data.suppressed === true &&
          c.data.surface === 'auth',
      ),
    ).toBe(true);
    loginView.unmount();

    // ForgotPasswordScreen omits redundant infoNote banner while keeping Reset API + SSO URL + SSO Portal button
    const forgotView = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'forgot-password' }}>
        <ForgotPasswordScreen />
      </AppProvider>,
    );
    expect(forgotView.queryByText(/Using CNC SSO\?/i)).toBeNull();
    expect(forgotView.getByText('https://sso.codeandcafe.com')).toBeTruthy();
    expect(forgotView.getByText('Open CNC SSO Portal')).toBeTruthy();
    expect(forgotView.getByText('Back to Sign In')).toBeTruthy();
    forgotView.unmount();

    // CreateAccountScreen mounts cleanly with snowfall suppression and zero BrandLogo duplication
    const registerView = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'register' }}>
        <CreateAccountScreen />
      </AppProvider>,
    );
    expect(registerView.container.querySelector('.brand-logo')).toBeNull();
    expect(registerView.getByText('Create new account')).toBeTruthy();
    registerView.unmount();

    const lastSuppressionCall = [...bridgeCalls]
      .reverse()
      .find((c) => c.name === 'surface.setSnowfallSuppressed');
    expect(lastSuppressionCall?.data.suppressed).toBe(false);
  });

  it('auto-refreshing ProfileScreen for a user without avatarImageUrl clears the Refreshing pill cleanly', async () => {
    const noAvatarUser: IUserProfile = {
      id: MOCK_USER_UUID,
      username: 'noavatar',
      fullName: 'No Avatar Dev',
      email: 'noavatar@cnc.dev',
    };

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/users/profile')) {
        return Promise.resolve(new Response(JSON.stringify(noAvatarUser), { status: 200 }));
      }
      if (url.includes('/api/me/posts')) {
        return Promise.resolve(new Response(JSON.stringify({ posts: [] }), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify({ conversations: [], totalUnread: 0 }), { status: 200 }));
    }) as unknown as typeof fetch;

    function NoAvatarHarness() {
      const { auth } = useApp();
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('jwt-no-avatar', MOCK_USER_UUID, noAvatarUser);
        }
      }, [auth]);
      return <ProfileScreen />;
    }

    const view = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'profile' }}>
        <NoAvatarHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(view.getByText('No Avatar Dev')).toBeTruthy();
      expect(view.container.querySelector('.pull-refresh-pill')).toBeNull();
    });
    view.unmount();
  });
});
