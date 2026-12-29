import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '@testing-library/jest-dom/vitest';
import { useEffect } from '@lynx-js/react';
import { act, createEvent, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clearPostCache,
  getCachedPostDetail,
  hydratePostDetailCache,
  setApiBaseUrl,
  setAuthToken,
} from '../api/client';
import { ExternalShareSheet } from '../components/ExternalShareSheet';
import { NewPostScreen } from '../screens/NewPostAndAboutScreens';
import { PostDetailScreen } from '../screens/PostDetailScreen';
import { AppProvider, useApp } from '../store/AppContext';
import type { IPostItem, IUserProfile, ScreenRoute, TabKey } from '../types/models';
import {
  buildUniquePostSlug,
  computePostSlugBase,
  generatePostSlug,
  previewUpdatedPostSlug,
  uuidRandomSuffix,
} from '../utils/postSlug';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

const OWNER_UUID = '550e8400-e29b-41d4-a716-446655440007';
const POST_UUID = '550e8400-e29b-41d4-a716-446655440501';
const POST_SHORT_ID = '55440501';

const OWNER_USER: IUserProfile = {
  id: OWNER_UUID,
  username: 'hieulm',
  fullName: 'Hieu Luong Minh',
  email: 'hieulm@codeandcafe.com',
};

function findInputByPlaceholder(container: HTMLElement, placeholder: string): HTMLElement {
  const inputs = Array.from(container.querySelectorAll('input, textarea'));
  const found = inputs.find((el) => el.getAttribute('placeholder') === placeholder);
  if (!found) {
    throw new Error(`Input with placeholder "${placeholder}" not found`);
  }
  return found as HTMLElement;
}

function triggerLynxInput(el: HTMLElement, value: string): void {
  const evt = createEvent('bindEvent:input', el, { detail: { value } });
  Object.defineProperty(evt, 'detail', { value: { value } });
  act(() => {
    el.dispatchEvent(evt);
  });
}

describe('1. Backend-Parity Slug Generation & No-Churn Preview (src/utils/postSlug.ts)', () => {
  it('matches Go slug.GeneratePostSlug exact vectors for Vietnamese, currencies, emojis, and international scripts', () => {
    const vectors: ReadonlyArray<readonly [string, string]> = [
      ['Học Lập Trình Rust Cơ Bản', 'hoc-lap-trinh-rust-co-ban'],
      ['Bài Viết Đọc Ghi MongoDB', 'bai-viet-doc-ghi-mongodb'],
      ['Café & Rust 🚀 ' + '\u2014' + ' 100% Fast!', 'cafe-rust-100-fast'],
      ['hello_world_test', 'hello_world_test'],
      ['Rust & Node.js: 100$ / 500₫', 'rust-node-js-100usd-500vnd'],
      ['Price €50 £20 ¥100 円200 ₹300', 'price-eur50-gbp20-cny100-yen200-inr300'],
      // Exact speakingurl@7.0.0 quirks for ỏ, Ỏ, Ử
      ['Câu hỏi về Ửng hộ', 'cau-h-i-ve-ng-ho'],
      ['Câu HỎI lớn', 'cau-h-i-lon'],
      ['Ä Ö Ü ß', 'ae-oe-ue-ss'],
      // International script vectors from Go slug_test.go
      ['Привет мир', 'privet-mir'],
      ['Polski żółć łódź', 'polski-zolc-lodz'],
      ['Český článek', 'cesky-clanek'],
      ['Slovenský článok ľĺŕ', 'slovensky-clanok-llr'],
      ['Ελληνικά Ωmega βήτα', 'ellinika-wmega-vita'],
      ['Latviešu āēģīķļņū', 'latviesu-aegiklnu'],
      ['Македонски ЌЉЊ ќљњ', 'makedonski-kjljnj-kjljnj'],
      ['Українська ЄІЇҐ єіїґ', 'ukrayinska-yeiyig-yeiyig'],
      ['Српски ђјћџ ЂЈЋЏ', 'srpski-djjcdz-djjcdz'],
      ['مرحبا بالعالم ٢٠٢٦', 'mrhba-balaalm-2026'],
      ['ދިވެހި', 'dhivehi'],
      ['မြန်မာ ၁၂၃', 'myanma-123'],
    ];

    for (const [input, expected] of vectors) {
      expect(generatePostSlug(input), `generatePostSlug(${JSON.stringify(input)})`).toBe(expected);
    }
  });

  it('matches Go SpeakingURL truncation rules at 120 chars including exactV7Quirks', () => {
    const noSep = generatePostSlug('a'.repeat(130));
    expect(noSep.length).toBe(119);
    expect(noSep).toBe('a'.repeat(119));

    const words = 'word '.repeat(30).trim();
    const wordSlug = generatePostSlug(words);
    expect(wordSlug.length).toBe(119);
    expect(wordSlug.endsWith('-')).toBe(false);

    const longTail = `abc-def-ghi-${'z'.repeat(115)}`;
    expect(generatePostSlug(longTail)).toBe('abc-def-ghi');

    // Lucky boundary where char at index 120 is separator '-'
    const luckyBoundary = `${'a'.repeat(120)}-tail`;
    expect(generatePostSlug(luckyBoundary)).toBe('a'.repeat(120));
  });

  it('computes UUID suffix, fallback locales (en -> vi -> ja -> post-<8hex>), and No-Churn preview accurately', () => {
    expect(uuidRandomSuffix(POST_UUID, 8)).toBe(POST_SHORT_ID);

    // Fallback order: en before vi before ja when default title produces empty slug
    expect(
      computePostSlugBase('日本語タイトル', {
        ja: { title: '日本語タイトル', description: '' },
        vi: { title: 'Tiêu đề Tiếng Việt', description: '' },
        en: { title: 'English Fallback Title', description: '' },
      }),
    ).toBe('english-fallback-title');

    expect(
      computePostSlugBase('🚀🔥', {
        vi: { title: 'Bài viết mới', description: '' },
      }),
    ).toBe('bai-viet-moi');

    expect(buildUniquePostSlug(POST_UUID, '🚀🔥', {})).toBe(`post-${POST_SHORT_ID}`);
    expect(buildUniquePostSlug(POST_UUID, 'Học Go 1.26', {})).toBe(`hoc-go-1-26-${POST_SHORT_ID}`);

    // No-Churn: legacy slug without -<8hex> stays unchanged on non-title or punctuation/casing-only edits
    const legacyNoOp = previewUpdatedPostSlug({
      existingId: POST_UUID,
      existingSlug: 'legacy-rust-notes',
      existingTitle: 'Legacy Rust Notes',
      existingDefaultLocale: 'en',
      nextTitle: '  LEGACY rust notes!!! ',
      nextDefaultLocale: 'en',
    });
    expect(legacyNoOp.willChange).toBe(false);
    expect(legacyNoOp.nextSlug).toBe('legacy-rust-notes');

    // Title rename computes canonical <base>-<8hex>
    const renamed = previewUpdatedPostSlug({
      existingId: POST_UUID,
      existingSlug: 'legacy-rust-notes',
      existingTitle: 'Legacy Rust Notes',
      existingDefaultLocale: 'en',
      nextTitle: 'Modern Go 1.26 Guide',
      nextDefaultLocale: 'en',
    });
    expect(renamed.willChange).toBe(true);
    expect(renamed.nextSlug).toBe(`modern-go-1-26-guide-${POST_SHORT_ID}`);

    // Pure emoji rename with no fallback transitions to post-<8hex>
    const emojiRenamed = previewUpdatedPostSlug({
      existingId: POST_UUID,
      existingSlug: 'legacy-rust-notes',
      existingTitle: 'Legacy Rust Notes',
      existingDefaultLocale: 'en',
      nextTitle: '🚀🚀🚀',
      nextDefaultLocale: 'en',
    });
    expect(emojiRenamed.willChange).toBe(true);
    expect(emojiRenamed.nextSlug).toBe(`post-${POST_SHORT_ID}`);
  });
});

describe('2. NewPostScreen Live Slug Preview in Edit Mode', () => {
  const originalFetch = globalThis.fetch;

  const MULTI_POST: IPostItem = {
    id: POST_UUID,
    _id: POST_UUID,
    user_id: OWNER_UUID,
    title: 'Kiến trúc Rust Axum',
    description: 'Tổng quan thiết kế backend.',
    content: '<p>Nội dung chi tiết tiếng Việt.</p>',
    defaultLocale: 'vi',
    availableLocales: ['vi', 'en'],
    translations: {
      vi: {
        title: 'Kiến trúc Rust Axum',
        description: 'Tổng quan thiết kế backend.',
        content: '<p>Nội dung chi tiết tiếng Việt.</p>',
      },
      en: {
        title: 'Rust Axum Architecture',
        description: 'Backend architecture overview.',
        content: '<p>Detailed English article body.</p>',
      },
    },
    image: 'https://example.com/cover.png',
    categories: ['Rust'],
    slug: 'kien-truc-rust-axum',
    createdAt: '2026-12-10T09:00:00.000Z',
    isOwner: true,
    canEdit: true,
  };

  beforeEach(() => {
    setApiBaseUrl('http://localhost:3001');
    setAuthToken(null);
    clearPostCache(true);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    setApiBaseUrl(null);
    setAuthToken(null);
    vi.restoreAllMocks();
  });

  it('keeps legacy slug unchanged on content or non-default locale edits, and previews new canonical slug on default-locale title or defaultLocale change', async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes(`/api/posts/${POST_UUID}`)) {
        return Promise.resolve(new Response(JSON.stringify(MULTI_POST), { status: 200 }));
      }
      if (url.includes('/api/notifications')) {
        return Promise.resolve(
          new Response(JSON.stringify({ unreadCount: 0, notifications: [] }), { status: 200 }),
        );
      }
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(JSON.stringify({ totalUnread: 0, conversations: [] }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    function EditPreviewHarness() {
      const { auth } = useApp();
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('owner-jwt', OWNER_UUID, OWNER_USER);
        }
      }, [auth]);
      return <NewPostScreen editingSlugOrId={POST_UUID} initialPost={MULTI_POST} />;
    }

    const { container, getByText, queryByText } = render(
      <AppProvider
        initialLocale="en"
        initialRoute={{ name: 'edit-post', slugOrId: POST_UUID, initialPost: MULTI_POST }}
      >
        <EditPreviewHarness />
      </AppProvider>,
    );

    // Starts on EN tab (non-default locale; default is VI) with legacy slug unchanged
    await waitFor(() => {
      expect(getByText('/blogs/kien-truc-rust-axum')).toBeTruthy();
      expect(queryByText('Updates on save')).toBeNull();
    });

    // Editing non-default locale (EN) title does NOT change the URL preview
    triggerLynxInput(
      findInputByPlaceholder(container, 'Enter a post title...'),
      'Rust Axum Architecture Revised',
    );
    expect(getByText('/blogs/kien-truc-rust-axum')).toBeTruthy();
    expect(queryByText('Updates on save')).toBeNull();

    // Setting EN as the new default locale updates preview to EN slug + 8hex
    fireEvent.tap(getByText('Set as default'));
    await waitFor(() => {
      expect(getByText('Updates on save')).toBeTruthy();
      expect(getByText(`/blogs/rust-axum-architecture-revised-${POST_SHORT_ID}`)).toBeTruthy();
    });

    // Switch back to VI tab and restore VI as default -> back to unchanged legacy slug
    fireEvent.tap(getByText('VI'));
    await waitFor(() => {
      expect(getByText('Set as default')).toBeTruthy();
    });
    fireEvent.tap(getByText('Set as default'));
    await waitFor(() => {
      expect(queryByText('Updates on save')).toBeNull();
      expect(getByText('/blogs/kien-truc-rust-axum')).toBeTruthy();
    });

    // Editing body content only keeps legacy slug unchanged
    triggerLynxInput(
      findInputByPlaceholder(container, 'Write your article here...'),
      '<p>Nội dung đã cập nhật nhưng giữ tiêu đề.</p>',
    );
    expect(queryByText('Updates on save')).toBeNull();

    // Editing default-locale (VI) title updates live preview immediately
    triggerLynxInput(
      findInputByPlaceholder(container, 'Enter a post title...'),
      'Hướng dẫn Go 1.26 và Valkey',
    );
    await waitFor(() => {
      expect(getByText('Updates on save')).toBeTruthy();
      expect(getByText('/blogs/kien-truc-rust-axum')).toBeTruthy();
      expect(getByText(`/blogs/huong-dan-go-1-26-va-valkey-${POST_SHORT_ID}`)).toBeTruthy();
    });
  });
});

describe('3. finishEditPost Navigation Stack Sync, Cache Eviction & Delete Cleanup', () => {
  const originalFetch = globalThis.fetch;

  const OLD_SLUG = `old-rust-title-${POST_SHORT_ID}`;
  const NEW_SLUG = `new-go-title-${POST_SHORT_ID}`;

  const ORIGINAL_POST: IPostItem = {
    id: POST_UUID,
    _id: POST_UUID,
    user_id: OWNER_UUID,
    title: 'Old Rust Title',
    description: 'Original summary.',
    content: '<p>Original body text.</p>',
    defaultLocale: 'en',
    availableLocales: ['en'],
    translations: {
      en: {
        title: 'Old Rust Title',
        description: 'Original summary.',
        content: '<p>Original body text.</p>',
      },
    },
    image: 'https://example.com/rust.png',
    categories: ['Rust'],
    slug: OLD_SLUG,
    createdAt: '2026-12-10T09:00:00.000Z',
    isOwner: true,
    canEdit: true,
  };

  const UPDATED_POST: IPostItem = {
    ...ORIGINAL_POST,
    title: 'New Go Title',
    slug: NEW_SLUG,
    translations: {
      en: {
        title: 'New Go Title',
        description: 'Original summary.',
        content: '<p>Original body text.</p>',
      },
    },
  };

  beforeEach(() => {
    setApiBaseUrl('http://localhost:3001');
    setAuthToken('owner-jwt');
    clearPostCache(true);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    setApiBaseUrl(null);
    setAuthToken(null);
    vi.restoreAllMocks();
  });

  it('evicts stale oldSlug cache, primes newSlug + id, rewrites back-stack entries across ALL tabs, and avoids duplicate detail screens', async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const method = (init?.method || 'GET').toUpperCase();
      const lowerUrl = url.toLowerCase();
      if (method === 'PUT' && lowerUrl.includes(`/api/posts/${POST_UUID}`)) {
        return Promise.resolve(
          new Response(JSON.stringify({ message: 'Post updated successfully', post: UPDATED_POST }), {
            status: 200,
          }),
        );
      }
      if (
        lowerUrl.includes(`/api/posts/${NEW_SLUG}/comments`) ||
        lowerUrl.includes(`/api/posts/${OLD_SLUG}/comments`)
      ) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ postId: POST_UUID, postSlug: NEW_SLUG, totalCount: 0, comments: [] }),
            { status: 200 },
          ),
        );
      }
      if (lowerUrl.includes(`/api/posts/${NEW_SLUG}`)) {
        return Promise.resolve(new Response(JSON.stringify(UPDATED_POST), { status: 200 }));
      }
      if (lowerUrl.includes(`/api/posts/${POST_UUID}`) || lowerUrl.includes(`/api/posts/${OLD_SLUG}`)) {
        return Promise.resolve(new Response(JSON.stringify(ORIGINAL_POST), { status: 200 }));
      }
      if (url.includes('/api/posts?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ posts: [UPDATED_POST], totalPosts: 1, totalPage: 1, currentPage: 1 }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/notifications')) {
        return Promise.resolve(
          new Response(JSON.stringify({ unreadCount: 0, notifications: [] }), { status: 200 }),
        );
      }
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(JSON.stringify({ totalUnread: 0, conversations: [] }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const routeRef: { current: ScreenRoute } = { current: { name: 'home' } };
    let currentCanGoBack = false;
    let controls!: {
      openPost: (slug: string, post?: IPostItem) => void;
      openEditPost: (post: IPostItem) => void;
      navigateTab: (tab: TabKey) => void;
      goBack: () => void;
      finishDeletePost: (refs: string[]) => void;
    };

    function MultiTabEditHarness() {
      const app = useApp();
      routeRef.current = app.route;
      currentCanGoBack = app.canGoBack;
      controls = {
        openPost: app.openPost,
        openEditPost: app.openEditPost,
        navigateTab: app.navigateTab,
        goBack: app.goBack,
        finishDeletePost: (refs: string[]) => app.finishDeletePost(refs),
      };

      useEffect(() => {
        if (!app.auth.isLoggedIn) {
          app.auth.setSession('owner-jwt', OWNER_UUID, OWNER_USER);
        }
      }, [app.auth]);

      if (app.route.name === 'edit-post') {
        return (
          <NewPostScreen
            editingSlugOrId={app.route.slugOrId}
            initialPost={app.route.initialPost}
          />
        );
      }
      if (app.route.name === 'post-detail') {
        return (
          <PostDetailScreen
            key={app.route.routeKey ?? app.route.slugOrTitle}
            slugOrTitle={app.route.slugOrTitle}
            initialPost={app.route.initialPost}
          />
        );
      }
      return <text>{`Tab:${app.activeTab}:${app.route.name}`}</text>;
    }

    const view = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'home' }}>
        <MultiTabEditHarness />
      </AppProvider>,
    );

    // 1. Open oldSlug on chat tab (simulating pre-rename shared chat card without initialPost)
    act(() => {
      controls.navigateTab('chat');
    });
    act(() => {
      controls.openPost(OLD_SLUG.toUpperCase());
    });
    await waitFor(() => {
      expect(routeRef.current.name).toBe('post-detail');
      expect(getCachedPostDetail(OLD_SLUG, 'owner-jwt')?.data.slug).toBe(OLD_SLUG);
    });

    // 2. Switch to home tab, open oldSlug, then open edit-post
    act(() => {
      controls.navigateTab('home');
    });
    act(() => {
      controls.openPost(OLD_SLUG, ORIGINAL_POST);
    });
    act(() => {
      controls.openEditPost(ORIGINAL_POST);
    });
    await waitFor(() => {
      expect(routeRef.current.name).toBe('edit-post');
    });

    // 3. Rename title and tap Save Changes
    triggerLynxInput(
      findInputByPlaceholder(view.container, 'Enter a post title...'),
      'New Go Title',
    );
    await waitFor(() => {
      expect(view.getByText(`/blogs/${NEW_SLUG}`)).toBeTruthy();
    });
    fireEvent.tap(view.getByText('Save Changes'));

    // 4. Verify active tab closed edit-post cleanly back to canonical newSlug detail
    await waitFor(() => {
      const activeRoute = routeRef.current;
      expect(activeRoute.name).toBe('post-detail');
      if (activeRoute.name === 'post-detail') {
        expect(activeRoute.slugOrTitle).toBe(NEW_SLUG);
        expect(activeRoute.initialPost?.slug).toBe(NEW_SLUG);
      }
    });

    // 5. Verify oldSlug is evicted from L1 + L2 cache, and newSlug + id are primed
    expect(getCachedPostDetail(OLD_SLUG, 'owner-jwt')).toBeNull();
    expect(await hydratePostDetailCache(OLD_SLUG, 'owner-jwt')).toBeNull();
    expect(getCachedPostDetail(NEW_SLUG, 'owner-jwt')?.data.slug).toBe(NEW_SLUG);
    expect(getCachedPostDetail(POST_UUID, 'owner-jwt')?.data.slug).toBe(NEW_SLUG);

    // 6. Verify pressing Back goes straight to home (no duplicate or stale oldSlug underneath)
    act(() => {
      controls.goBack();
    });
    expect(routeRef.current.name).toBe('home');
    expect(currentCanGoBack).toBe(false);

    // 7. Switch back to chat tab -> its background post-detail stack entry was ALSO rewritten to newSlug!
    act(() => {
      controls.navigateTab('chat');
    });
    const chatRoute = routeRef.current;
    expect(chatRoute.name).toBe('post-detail');
    if (chatRoute.name === 'post-detail') {
      expect(chatRoute.slugOrTitle).toBe(NEW_SLUG);
      expect(chatRoute.initialPost?.title).toBe('New Go Title');
    }

    // 8. Deleting post evicts BOTH slug and id from caches and scrubs all tab stacks
    act(() => {
      controls.finishDeletePost([NEW_SLUG, POST_UUID]);
    });
    expect(routeRef.current.name).toBe('home');
    expect(getCachedPostDetail(NEW_SLUG, 'owner-jwt')).toBeNull();
    expect(getCachedPostDetail(POST_UUID, 'owner-jwt')).toBeNull();
    act(() => {
      controls.navigateTab('chat');
    });
    expect(routeRef.current.name).toBe('chat');

    view.unmount();
  });
});

describe('4. PostDetailScreen Historical Slug Resolution & Canonical Adoption', () => {
  const originalFetch = globalThis.fetch;
  const originalEventSource = globalThis.EventSource;

  const HISTORICAL_SLUG = `legacy-old-link-${POST_SHORT_ID}`;
  const CANONICAL_SLUG = `canonical-updated-title-${POST_SHORT_ID}`;

  const CANONICAL_POST: IPostItem = {
    id: POST_UUID,
    _id: POST_UUID,
    user_id: OWNER_UUID,
    title: 'Canonical Updated Title',
    description: 'Resolved from historical slug.',
    content: '<p>Full canonical article body.</p>',
    defaultLocale: 'en',
    availableLocales: ['en'],
    image: 'https://example.com/canonical.png',
    categories: ['Go'],
    slug: CANONICAL_SLUG,
    createdAt: '2026-12-10T09:00:00.000Z',
    isOwner: true,
    canEdit: true,
  };

  beforeEach(() => {
    setApiBaseUrl('http://localhost:3001');
    setAuthToken(null);
    clearPostCache(true);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    globalThis.EventSource = originalEventSource;
    setApiBaseUrl(null);
    setAuthToken(null);
    vi.restoreAllMocks();
  });

  it('adopts canonical post.slug for route stack, SSE stream, comments, share URL, and edit action without remounting', async () => {
    const detailFetchUrls: string[] = [];
    const commentPostUrls: string[] = [];
    const eventSourceUrls: string[] = [];

    class MockEventSource {
      static CLOSED = 2;
      readyState = 1;
      onopen: (() => void) | null = null;
      onerror: (() => void) | null = null;
      url: string;
      private listeners = new Map<string, Set<(evt: Event) => void>>();

      constructor(url: string) {
        this.url = url;
        eventSourceUrls.push(url);
        setTimeout(() => {
          this.onopen?.();
        }, 0);
      }

      addEventListener(type: string, listener: (evt: Event) => void) {
        if (!this.listeners.has(type)) {
          this.listeners.set(type, new Set());
        }
        this.listeners.get(type)!.add(listener);
      }

      removeEventListener(type: string, listener: (evt: Event) => void) {
        this.listeners.get(type)?.delete(listener);
      }

      close() {
        this.readyState = 2;
      }
    }

    globalThis.EventSource = MockEventSource as unknown as typeof EventSource;

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const method = (init?.method || 'GET').toUpperCase();
      if (url.includes('/comments') && method === 'POST') {
        commentPostUrls.push(url);
        return Promise.resolve(
          new Response(
            JSON.stringify({
              message: 'Comment posted successfully',
              comment: {
                id: 'cmt-canonical-1',
                postId: POST_UUID,
                postSlug: CANONICAL_SLUG,
                parentId: null,
                replyToCommentId: null,
                replyToUser: null,
                author: {
                  id: OWNER_UUID,
                  username: 'hieulm',
                  fullName: 'Hieu Luong Minh',
                  avatarUrl: '',
                },
                content: 'Canonical comment test',
                mentionedUsernames: [],
                likeCount: 0,
                hasLiked: false,
                isOwner: true,
                createdAt: '2026-12-12T10:00:00.000Z',
                updatedAt: '2026-12-12T10:00:00.000Z',
                replies: [],
              },
            }),
            { status: 201 },
          ),
        );
      }
      if (url.includes('/comments') && method === 'GET') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              postId: POST_UUID,
              postSlug: CANONICAL_SLUG,
              totalCount: 0,
              comments: [],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/posts/${HISTORICAL_SLUG}`) || url.includes(`/api/posts/${CANONICAL_SLUG}`)) {
        detailFetchUrls.push(url);
        return Promise.resolve(new Response(JSON.stringify(CANONICAL_POST), { status: 200 }));
      }
      if (url.includes('/api/posts?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ posts: [CANONICAL_POST], totalPosts: 1, totalPage: 1, currentPage: 1 }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/notifications')) {
        return Promise.resolve(
          new Response(JSON.stringify({ unreadCount: 0, notifications: [] }), { status: 200 }),
        );
      }
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(JSON.stringify({ totalUnread: 0, conversations: [] }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    let mountCount = 0;
    const observedRouteRef: { current: ScreenRoute } = { current: { name: 'home' } };
    let openHistoricalPost!: () => void;

    function TrackedPostDetail(props: { slugOrTitle: string; initialPost?: IPostItem }) {
      useEffect(() => {
        mountCount += 1;
      }, []);
      return <PostDetailScreen slugOrTitle={props.slugOrTitle} initialPost={props.initialPost} />;
    }

    function HistoricalSlugHarness() {
      const { auth, route, openPost } = useApp();
      observedRouteRef.current = route;
      openHistoricalPost = () => openPost(HISTORICAL_SLUG);
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('owner-jwt', OWNER_UUID, OWNER_USER);
        }
      }, [auth]);

      return (
        <view>
          {route.name === 'post-detail' ? (
            <TrackedPostDetail
              key={route.routeKey ?? route.slugOrTitle}
              slugOrTitle={route.slugOrTitle}
              initialPost={route.initialPost}
            />
          ) : (
            <text>{`Route:${route.name}`}</text>
          )}
          <ExternalShareSheet />
        </view>
      );
    }

    const view = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'home' }}>
        <HistoricalSlugHarness />
      </AppProvider>,
    );

    // Open historical slug after auth session is established (e.g. tapping old notification/chat card)
    act(() => {
      openHistoricalPost();
    });

    // Wait for canonical adoption across UI, route stack, and SSE comments stream
    await waitFor(() => {
      expect(view.getByText('Canonical Updated Title')).toBeTruthy();
      const activeRoute = observedRouteRef.current;
      expect(activeRoute.name).toBe('post-detail');
      if (activeRoute.name === 'post-detail') {
        expect(activeRoute.slugOrTitle).toBe(CANONICAL_SLUG);
        expect(activeRoute.initialPost?.slug).toBe(CANONICAL_SLUG);
      }
      expect(
        eventSourceUrls.some((u) =>
          u.includes(`/api/posts/${CANONICAL_SLUG}/comments/stream`),
        ),
      ).toBe(true);
    });

    // Zero remount and zero duplicate post detail network fetch on canonical slug sync
    expect(mountCount).toBe(1);
    expect(detailFetchUrls).toHaveLength(1);
    expect(detailFetchUrls[0]).toContain(`/api/posts/${HISTORICAL_SLUG}`);

    // Posting a comment targets the canonical slug endpoint
    const commentInput = findInputByPlaceholder(view.container, 'Write a comment...');
    triggerLynxInput(commentInput, 'Canonical comment test');
    fireEvent.tap(view.getByText('Send'));
    await waitFor(() => {
      expect(commentPostUrls).toHaveLength(1);
      expect(commentPostUrls[0]).toContain(`/api/posts/${CANONICAL_SLUG}/comments`);
    });

    // External share sheet displays canonical public URL
    fireEvent.tap(view.getByText('Share'));
    await waitFor(() => {
      expect(
        view.getAllByText(`https://codeandcafe.com/blogs/${CANONICAL_SLUG}`).length,
      ).toBeGreaterThanOrEqual(1);
    });

    // Tapping Edit Post carries canonical post slug into edit-post route
    fireEvent.tap(view.getByText('Edit Post'));
    await waitFor(() => {
      const editRoute = observedRouteRef.current;
      expect(editRoute.name).toBe('edit-post');
      if (editRoute.name === 'edit-post') {
        expect(editRoute.initialPost?.slug).toBe(CANONICAL_SLUG);
      }
    });

    view.unmount();
  });
});

describe('5. Hygiene Gates: Zero Em/En Dashes & <= 1,000 Lines Per Non-Test Source File', () => {
  it('enforces zero em/en dashes and <= 1,000-line ceiling on all slug lifecycle files', () => {
    const sourceFiles = [
      'src/utils/postSlug.ts',
      'src/api/postCache.ts',
      'src/api/posts.ts',
      'src/api/client.ts',
      'src/types/models.ts',
      'src/store/AppContext.tsx',
      'src/store/app/types.ts',
      'src/store/app/bootHelpers.ts',
      'src/store/app/useAppNavigation.ts',
      'src/App.tsx',
      'src/screens/PostDetailScreen.tsx',
      'src/screens/postDetail/usePostComments.ts',
      'src/screens/newPost/NewPostScreen.tsx',
      'src/screens/newPost/ComposerEditorBody.tsx',
      'src/screens/newPost/_composerHeader.scss',
      'src/screens/auth/ProfileScreen.tsx',
      'src/locales/en.json',
      'src/locales/vi.json',
      'src/locales/ja.json',
    ];

    for (const relPath of sourceFiles) {
      const fullPath = path.join(PROJECT_ROOT, relPath);
      const content = fs.readFileSync(fullPath, 'utf8');
      expect(content, `Unexpected em/en dash in ${relPath}`).not.toMatch(/[\u2013\u2014]/);
      const lineCount = content.split(/\r?\n/).length;
      expect(lineCount, `${relPath} exceeded 1000 lines (${lineCount})`).toBeLessThanOrEqual(1000);
    }
  });
});
