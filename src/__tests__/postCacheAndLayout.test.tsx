import fs from 'node:fs';
import path from 'node:path';
import { act, createEvent, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clearPostCache,
  createPost,
  deletePost,
  getCachedPostDetail,
  getCachedPosts,
  getPostDetail,
  getPosts,
  hydratePostDetailCache,
  prefetchPostDetail,
  setApiBaseUrl,
  setAuthToken,
  updatePost,
} from '../api/client';
import { App } from '../App';
import { PostCard } from '../components/PostCard';
import { HomeScreen } from '../screens/HomeScreen';
import { PostDetailScreen } from '../screens/PostDetailScreen';
import { AppProvider } from '../store/AppContext';
import type { IPostItem } from '../types/models';
import {
  buildOptimizedImageUrl,
  clampImageQuality,
  getMobileArticleImageSources,
  getMobileAvatarImageSources,
  getMobileCoverImageSources,
  snapImageWidth,
} from '../utils/imageOpt';

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

function triggerLynxBindEvent(el: Element, eventName: string): void {
  const evt = createEvent(`bindEvent:${eventName}`, el, {});
  act(() => {
    el.dispatchEvent(evt);
  });
}

const SAMPLE_LIST_POSTS: IPostItem[] = [
  {
    id: 'post-1',
    _id: 'post-1',
    slug: 'go-valkey-cache-guide',
    title: 'Go Valkey Cache Guide',
    description: 'Fast SSR and API caching strategies.',
    content: '',
    image: 'https://api.codeandcafe.com/images/go-cache.png',
    categories: ['Go', 'Cache'],
    createdAt: '2026-12-20T09:00:00.000Z',
    author: 'Nguyen',
    authorProfile: {
      id: 'author-1',
      username: 'nguyen123mitu',
      fullName: 'Khoi Nguyen',
      avatarUrl: 'https://s3.codeandcafe.com/cnc-blog/avatars/nguyen.png',
    },
  },
  {
    id: 'post-2',
    _id: 'post-2',
    slug: 'reactlynx-mobile-perf',
    title: 'ReactLynx Mobile Performance',
    description: 'Zero-FOUC layout and SWR article cache.',
    content: '',
    image: 'https://s3.codeandcafe.com/cnc-blog/blog/images/lynx-cover.jpg',
    categories: ['Mobile', 'Lynx'],
    createdAt: '2026-12-19T09:00:00.000Z',
    author: 'Hieu',
  },
];

describe('Mobile Image Optimizer, SWR Post Cache, and Reload Layout Stability (v1.2.6)', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    setApiBaseUrl('https://api.codeandcafe.com');
    setAuthToken(null);
    clearPostCache(true);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    setApiBaseUrl(null);
    setAuthToken(null);
    vi.restoreAllMocks();
  });

  it('optimizes first-party API and S3 raster images while passing through external, SVG, and unsafe URLs', () => {
    expect(snapImageWidth(300)).toBe(320);
    expect(snapImageWidth(800)).toBe(800);
    expect(snapImageWidth(2000)).toBe(1200);
    expect(clampImageQuality(40)).toBe(60);
    expect(clampImageQuality(98)).toBe(90);
    expect(clampImageQuality(undefined)).toBe(82);

    expect(buildOptimizedImageUrl('/images/cover.png', 750)).toBe(
      'https://api.codeandcafe.com/images/cover.png?w=800&q=82',
    );
    expect(buildOptimizedImageUrl('https://api.codeandcafe.com/images/thumb.jpg', 280)).toBe(
      'https://api.codeandcafe.com/images/thumb.jpg?w=320&q=82',
    );
    expect(
      buildOptimizedImageUrl('https://s3.codeandcafe.com/cnc-blog/blog/images/hero.webp', 800),
    ).toBe(
      'https://api.codeandcafe.com/api/media/image?url=https%3A%2F%2Fs3.codeandcafe.com%2Fcnc-blog%2Fblog%2Fimages%2Fhero.webp&w=800&q=82',
    );

    // Non-eligible URLs stay untouched
    expect(buildOptimizedImageUrl('https://example.com/photo.png', 800)).toBe(
      'https://example.com/photo.png',
    );
    expect(buildOptimizedImageUrl('https://api.codeandcafe.com/images/logo.svg', 320)).toBe(
      'https://api.codeandcafe.com/images/logo.svg',
    );
    expect(buildOptimizedImageUrl('https://api.codeandcafe.com/images/anim.gif', 320)).toBe(
      'https://api.codeandcafe.com/images/anim.gif',
    );
    expect(buildOptimizedImageUrl('/images/../secret.png', 320)).toBe('/images/../secret.png');

    const featured = getMobileCoverImageSources(
      'https://api.codeandcafe.com/images/cover.png',
      'featured',
    );
    expect(featured.isOptimized).toBe(true);
    expect(featured.src).toContain('w=800');
    expect(featured.fallbackSrc).toBe('https://api.codeandcafe.com/images/cover.png');

    const compact = getMobileCoverImageSources(
      'https://api.codeandcafe.com/images/cover.png',
      'compact',
    );
    expect(compact.src).toContain('w=320');

    const avatar = getMobileAvatarImageSources(
      'https://s3.codeandcafe.com/cnc-blog/avatars/user.png',
      24,
    );
    expect(avatar.src).toContain('/api/media/image?');
    expect(avatar.src).toContain('w=96');

    const articleImg = getMobileArticleImageSources(
      'https://api.codeandcafe.com/images/diagram.png',
    );
    expect(articleImg.src).toContain('w=800');
  });

  it('deduplicates concurrent uncached post fetches (singleflight), persists cache, and invalidates on mutations', async () => {
    let detailCalls = 0;
    let listCalls = 0;

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const method = (init?.method || 'GET').toUpperCase();
      if (url.includes('/api/posts?') && method === 'GET') {
        listCalls += 1;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              posts: SAMPLE_LIST_POSTS,
              totalPosts: SAMPLE_LIST_POSTS.length,
              totalPage: 1,
              currentPage: 1,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/posts/go-valkey-cache-guide') && method === 'GET') {
        detailCalls += 1;
        return new Promise<Response>((resolve) => {
          setTimeout(() => {
            resolve(
              new Response(
                JSON.stringify({
                  ...SAMPLE_LIST_POSTS[0],
                  content: '<h2>Cached Body</h2><p>Fast article payload.</p>',
                }),
                { status: 200 },
              ),
            );
          }, 25);
        });
      }
      if (url.endsWith('/api/posts') && method === 'POST') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              message: 'Created',
              post: {
                ...SAMPLE_LIST_POSTS[0],
                id: 'post-3',
                slug: 'brand-new-post',
                title: 'Brand New Post',
                content: '<p>Created body</p>',
              },
            }),
            { status: 201 },
          ),
        );
      }
      if (url.includes('/api/posts/go-valkey-cache-guide') && method === 'PUT') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              message: 'Updated',
              post: {
                ...SAMPLE_LIST_POSTS[0],
                title: 'Updated Title',
                content: '<p>Updated body</p>',
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/posts/go-valkey-cache-guide') && method === 'DELETE') {
        return Promise.resolve(
          new Response(JSON.stringify({ message: 'Deleted', deleted: true }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    // Concurrent singleflight detail calls share 1 network request
    const [a, b] = await Promise.all([
      getPostDetail('go-valkey-cache-guide'),
      getPostDetail('go-valkey-cache-guide'),
    ]);
    expect(detailCalls).toBe(1);
    expect(a.content).toContain('Cached Body');
    expect(b.slug).toBe('go-valkey-cache-guide');

    const cachedDetail = getCachedPostDetail('go-valkey-cache-guide');
    expect(cachedDetail?.isFresh).toBe(true);
    expect(cachedDetail?.data.content).toContain('Fast article payload.');

    // Clearing in-memory cache still hydrates from persistent localStorage L2
    clearPostCache(false);
    const hydrated = await hydratePostDetailCache('go-valkey-cache-guide');
    expect(hydrated?.data.content).toContain('Cached Body');

    // List singleflight + cache population
    const [listA, listB] = await Promise.all([getPosts(1, 6), getPosts(1, 6)]);
    expect(listCalls).toBe(1);
    expect(listA.posts.length).toBe(2);
    expect(listB.totalPosts).toBe(2);
    expect(getCachedPosts(1, 6)?.isFresh).toBe(true);

    // Mutations invalidate list cache and update/evict detail cache
    await createPost(
      {
        title: 'Brand New Post',
        description: 'Desc',
        image: 'https://api.codeandcafe.com/images/new.png',
        categories: ['Go'],
        content: '<p>Created body</p>',
      },
      'tok-1',
    );
    expect(getCachedPosts(1, 6)).toBeNull();
    expect(getCachedPostDetail('brand-new-post', 'tok-1')?.data.title).toBe('Brand New Post');

    await updatePost(
      'go-valkey-cache-guide',
      {
        title: 'Updated Title',
        description: 'Desc',
        content: '<p>Updated body</p>',
      },
      'tok-1',
    );
    expect(getCachedPostDetail('go-valkey-cache-guide', 'tok-1')?.data.title).toBe('Updated Title');

    await deletePost('go-valkey-cache-guide', 'tok-1');
    expect(getCachedPostDetail('go-valkey-cache-guide', 'tok-1')).toBeNull();
  });

  it('HomeScreen renders instantly from cache on remount, preserves feed on Refresh, and prefetches uncached posts', async () => {
    let listCalls = 0;
    let detailPrefetchCalls = 0;

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/posts?')) {
        listCalls += 1;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              posts: SAMPLE_LIST_POSTS,
              totalPosts: SAMPLE_LIST_POSTS.length,
              totalPage: 1,
              currentPage: 1,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/posts/go-valkey-cache-guide')) {
        detailPrefetchCalls += 1;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ...SAMPLE_LIST_POSTS[0],
              content: '<p>Prefetched full body</p>',
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const first = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'home' }}>
        <HomeScreen />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(first.getByText('Go Valkey Cache Guide')).toBeTruthy();
    });
    expect(listCalls).toBe(1);

    // Featured cover image uses optimized width bucket
    const coverImg = first.container.querySelector('.post-card-image');
    expect(coverImg?.getAttribute('src')).toBe(
      'https://api.codeandcafe.com/images/go-cache.png?w=800&q=82',
    );

    // Prefetch helper caches article before navigation
    prefetchPostDetail('go-valkey-cache-guide');
    await waitFor(() => {
      expect(detailPrefetchCalls).toBe(1);
      expect(getCachedPostDetail('go-valkey-cache-guide')?.data.content).toContain(
        'Prefetched full body',
      );
    });

    first.unmount();

    // Remounting HomeScreen (e.g. pressing Back from an article) renders immediately with 0 extra fetches
    const second = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'home' }}>
        <HomeScreen />
      </AppProvider>,
    );
    expect(second.getByText('Go Valkey Cache Guide')).toBeTruthy();
    expect(listCalls).toBe(1);

    // Explicit Refresh triggers network refresh without wiping visible cards
    const refreshBtn = second.container.querySelector('.home-refresh-btn');
    expect(refreshBtn).not.toBeNull();
    fireEvent.tap(refreshBtn!);
    expect(second.getByText('Go Valkey Cache Guide')).toBeTruthy();
    await waitFor(() => {
      expect(listCalls).toBe(2);
    });
  });

  it('PostDetailScreen renders summary immediately while uncached body loads, reuses recent cache, and falls back on image error', async () => {
    let resolveDetail!: (res: Response) => void;
    let recentCalls = 0;

    // Seed HomeScreen page-1 cache so PostDetailScreen reuses recent posts immediately
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/posts?')) {
        recentCalls += 1;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              posts: SAMPLE_LIST_POSTS,
              totalPosts: SAMPLE_LIST_POSTS.length,
              totalPage: 1,
              currentPage: 1,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/posts/go-valkey-cache-guide/comments')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              postId: 'post-1',
              postSlug: 'go-valkey-cache-guide',
              totalCount: 0,
              comments: [],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/posts/go-valkey-cache-guide')) {
        return new Promise<Response>((resolve) => {
          resolveDetail = resolve;
        });
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    await getPosts(1, 6);
    expect(recentCalls).toBe(1);

    const view = render(
      <AppProvider
        initialLocale="en"
        initialRoute={{
          name: 'post-detail',
          slugOrTitle: 'go-valkey-cache-guide',
          initialPost: SAMPLE_LIST_POSTS[0],
        }}
      >
        <PostDetailScreen
          slugOrTitle="go-valkey-cache-guide"
          initialPost={SAMPLE_LIST_POSTS[0]}
        />
      </AppProvider>,
    );

    // Uncached post immediately shows title, description, cover, recent post, and inline body skeleton
    expect(view.getByText('Go Valkey Cache Guide')).toBeTruthy();
    expect(view.getByText('Fast SSR and API caching strategies.')).toBeTruthy();
    expect(view.container.querySelector('.post-detail-body-skeleton')).not.toBeNull();
    expect(view.getByText('ReactLynx Mobile Performance')).toBeTruthy();
    expect(recentCalls).toBe(1);

    // Optimized cover image falls back to raw URL cleanly on error
    const coverImg = view.container.querySelector('.post-detail-cover');
    expect(coverImg?.getAttribute('src')).toBe(
      'https://api.codeandcafe.com/images/go-cache.png?w=800&q=82',
    );
    triggerLynxBindEvent(coverImg!, 'error');
    await waitFor(() => {
      expect(view.container.querySelector('.post-detail-cover')?.getAttribute('src')).toBe(
        'https://api.codeandcafe.com/images/go-cache.png',
      );
    });

    // Resolve slow uncached article body
    resolveDetail(
      new Response(
        JSON.stringify({
          ...SAMPLE_LIST_POSTS[0],
          content: '<p>Full uncached article body arrived.</p><img src="/images/arch-diag.png" alt="Arch" />',
        }),
        { status: 200 },
      ),
    );

    await waitFor(() => {
      expect(view.getByText('Full uncached article body arrived.')).toBeTruthy();
      expect(view.container.querySelector('.post-detail-body-skeleton')).toBeNull();
    });

    // Article inline image uses optimized width bucket
    const richImg = view.container.querySelector('.rich-image');
    expect(richImg?.getAttribute('src')).toBe(
      'https://api.codeandcafe.com/images/arch-diag.png?w=800&q=82',
    );

    // Reopening the now-cached post renders full body synchronously with zero skeleton
    view.unmount();
    const reopened = render(
      <AppProvider
        initialLocale="en"
        initialRoute={{
          name: 'post-detail',
          slugOrTitle: 'go-valkey-cache-guide',
          initialPost: SAMPLE_LIST_POSTS[0],
        }}
      >
        <PostDetailScreen
          slugOrTitle="go-valkey-cache-guide"
          initialPost={SAMPLE_LIST_POSTS[0]}
        />
      </AppProvider>,
    );
    expect(reopened.getByText('Full uncached article body arrived.')).toBeTruthy();
    expect(reopened.container.querySelector('.post-detail-body-skeleton')).toBeNull();
  });

  it('PostCard invokes onPrefetch on touchstart without breaking tap behavior', () => {
    const onTap = vi.fn();
    const onPrefetch = vi.fn();
    const { container } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'home' }}>
        <PostCard
          post={SAMPLE_LIST_POSTS[0]}
          variant="featured"
          onTap={onTap}
          onPrefetch={onPrefetch}
        />
      </AppProvider>,
    );

    const cardMain = container.querySelector('.post-card-main');
    expect(cardMain).not.toBeNull();
    triggerLynxBindEvent(cardMain!, 'touchstart');
    expect(onPrefetch).toHaveBeenCalledTimes(1);
    fireEvent.tap(cardMain!);
    expect(onTap).toHaveBeenCalledTimes(1);
  });

  it('enforces full-width stretch layout, zero-FOUC shell guards, DayNight themes, and zero em/en dashes', () => {
    const appScss = fs.readFileSync(path.join(PROJECT_ROOT, 'src/styles/app.scss'), 'utf8');
    const htmlRichScss = fs.readFileSync(
      path.join(PROJECT_ROOT, 'src/components/HtmlRichContent.scss'),
      'utf8',
    );
    const sharedHostBridge = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell/src/shell/useLynxHostBridge.ts'),
      'utf8',
    );
    const bootLifecycleTs = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell/src/shell/useAndroidBootLifecycle.ts'),
      'utf8',
    );
    const androidShellApp = `${fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell/src/App.tsx'),
      'utf8',
    )}\n${sharedHostBridge}\n${bootLifecycleTs}`;
    const androidIndexHtml = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell/index.html'),
      'utf8',
    );
    const lightThemesXml = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android/app/src/main/res/values/themes.xml'),
      'utf8',
    );
    const darkThemesXml = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android/app/src/main/res/values-night/themes.xml'),
      'utf8',
    );
    const webViewHostKt = fs.readFileSync(
      path.join(
        PROJECT_ROOT,
        'android/app/src/main/java/com/codeandcafe/blog/MobileWebViewHost.kt',
      ),
      'utf8',
    );

    expect(appScss).toContain('align-items: stretch;');
    expect(htmlRichScss).toContain('.rich-image-frame--loading');
    expect(htmlRichScss).not.toMatch(/\.rich-image\s*\{[^}]*\bdisplay\s*:/);
    expect(androidShellApp).toContain("case 'cache.get':");
    expect(androidShellApp).toMatch(/has(?:Shadow)?CompiledStyles/);
    expect(androidShellApp).toContain('activeSurfaceStyle');
    expect(androidIndexHtml).toContain('AndroidBridge.getInitialPropsJson');
    expect(lightThemesXml).toContain('#F2F2F7');
    expect(darkThemesXml).toContain('#07080C');
    expect(webViewHostKt).toContain('activity.window.setBackgroundDrawable(ColorDrawable(bgColor))');

    const modifiedFiles = [
      'src/App.tsx',
      'src/types/models.ts',
      'src/api/postCache.ts',
      'src/api/client.ts',
      'src/utils/imageOpt.ts',
      'src/screens/HomeScreen.tsx',
      'src/screens/HomeScreen.scss',
      'src/screens/PostDetailScreen.tsx',
      'src/components/PostCard.tsx',
      'src/components/HtmlRichContent.tsx',
      'src/data/aboutTeam.ts',
      'android-web-shell/index.html',
      'android-web-shell/src/App.css',
      'android-web-shell/src/App.tsx',
      'android-web-shell/src/lynx-view.d.ts',
      'web-preview/src/App.tsx',
      'android/app/src/main/java/com/codeandcafe/blog/MainActivity.kt',
      'android/app/src/main/java/com/codeandcafe/blog/MobileWebViewHost.kt',
      'android/app/src/main/java/com/codeandcafe/blog/bridge/AndroidBridge.kt',
    ];
    for (const relPath of modifiedFiles) {
      const content = fs.readFileSync(path.join(PROJECT_ROOT, relPath), 'utf8');
      expect(content, `Unexpected em/en dash in ${relPath}`).not.toMatch(/[\u2013\u2014]/);
    }
  });

  it('hydrates preloaded globalProps page-1 cache synchronously in worker-like runtime and reserves fresh skeleton geometry', async () => {
    const g = globalThis as unknown as {
      lynx?: { __globalProps?: Record<string, unknown> };
      NativeModules?: { bridge?: { call?: (...args: unknown[]) => void } };
    };
    const prevLynx = g.lynx;
    const prevNm = g.NativeModules;

    // Seed page-1 cache to inspect the exact persisted key and envelope format
    const baseUrl = 'https://api.codeandcafe.com';
    setApiBaseUrl(baseUrl);
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          posts: SAMPLE_LIST_POSTS,
          totalPosts: SAMPLE_LIST_POSTS.length,
          totalPage: 1,
          currentPage: 1,
        }),
        { status: 200 },
      ),
    ) as unknown as typeof fetch;

    await getPosts(1, 6);
    let storedPersistKey = '';
    let storedRaw = '';
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i) || '';
      if (k.startsWith('cnc_post_cache_v1_list_')) {
        storedPersistKey = k.slice('cnc_post_cache_v1_'.length);
        storedRaw = window.localStorage.getItem(k) || '';
      }
    }
    expect(storedPersistKey).toContain('list_');
    expect(storedRaw.length).toBeGreaterThan(20);
    const parsedEnvelope = JSON.parse(storedRaw) as {
      savedAt: number;
      data: { posts: IPostItem[]; totalPosts: number; totalPage: number; currentPage: number };
    };

    // Simulate Lynx Background Thread (BTS Web Worker): empty in-memory cache + empty localStorage,
    // relying ONLY on host-preloaded lynx.__globalProps.initialPostListCache
    clearPostCache(false);
    window.localStorage.clear();
    g.lynx = {
      ...(prevLynx ?? {}),
      __globalProps: {
        apiBaseUrl: baseUrl,
        initialPostListCache: {
          persistKey: storedPersistKey,
          savedAt: parsedEnvelope.savedAt,
          data: parsedEnvelope.data,
        },
      },
    };

    try {
      const preloadedHit = getCachedPosts(1, 6);
      expect(preloadedHit).not.toBeNull();
      expect(preloadedHit?.data.posts.length).toBe(2);
      expect(preloadedHit?.data.posts[0].title).toBe('Go Valkey Cache Guide');

      // Clearing persistent cache invalidates preloaded token so stale data is never resurrected
      clearPostCache(true);
      expect(getCachedPosts(1, 6)).toBeNull();

      // Fresh install (no cache): HomeScreen loading state reserves category strip, section headers, and action pills
      let resolvePendingPosts!: (res: Response) => void;
      globalThis.fetch = vi.fn().mockImplementation(
        () =>
          new Promise<Response>((resolve) => {
            resolvePendingPosts = resolve;
          }),
      ) as unknown as typeof fetch;

      const bridgeCalls: Array<{ name: string; data: unknown }> = [];
      g.NativeModules = {
        bridge: {
          call: (name: unknown, data: unknown) => {
            bridgeCalls.push({ name: String(name), data });
          },
        },
      };

      const freshView = render(<App />);
      expect(freshView.container.querySelector('.home-cat-scroll')).not.toBeNull();
      expect(freshView.container.querySelector('.home-skeleton-cat-pill')).not.toBeNull();
      expect(freshView.container.querySelector('.home-skeleton-section-title')).not.toBeNull();
      expect(freshView.container.querySelector('.home-skeleton-actions')).not.toBeNull();

      await waitFor(() => {
        expect(bridgeCalls.some((c) => c.name === 'app.ready')).toBe(true);
      });

      resolvePendingPosts(
        new Response(
          JSON.stringify({
            posts: SAMPLE_LIST_POSTS,
            totalPosts: SAMPLE_LIST_POSTS.length,
            totalPage: 1,
            currentPage: 1,
          }),
          { status: 200 },
        ),
      );
      await waitFor(() => {
        expect(freshView.getByText('Go Valkey Cache Guide')).toBeTruthy();
      });
      freshView.unmount();
    } finally {
      g.lynx = prevLynx;
      g.NativeModules = prevNm;
    }
  });

  it('enforces synchronized native splash, pre-paint CSS boot variables, and BTS ready gate invariants', () => {
    const androidIndexHtml = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell/index.html'),
      'utf8',
    );
    const androidAppCss = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell/src/App.css'),
      'utf8',
    );
    const sharedHostBridge = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell/src/shell/useLynxHostBridge.ts'),
      'utf8',
    );
    const bootLifecycleTs = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell/src/shell/useAndroidBootLifecycle.ts'),
      'utf8',
    );
    const androidShellApp = `${fs.readFileSync(
      path.join(PROJECT_ROOT, 'android-web-shell/src/App.tsx'),
      'utf8',
    )}\n${sharedHostBridge}\n${bootLifecycleTs}`;
    const mainActivityKt = fs.readFileSync(
      path.join(PROJECT_ROOT, 'android/app/src/main/java/com/codeandcafe/blog/MainActivity.kt'),
      'utf8',
    );
    const webViewHostKt = fs.readFileSync(
      path.join(
        PROJECT_ROOT,
        'android/app/src/main/java/com/codeandcafe/blog/MobileWebViewHost.kt',
      ),
      'utf8',
    );
    const bridgeKt = fs.readFileSync(
      path.join(
        PROJECT_ROOT,
        'android/app/src/main/java/com/codeandcafe/blog/bridge/AndroidBridge.kt',
      ),
      'utf8',
    );

    expect(androidIndexHtml).toContain('id="cnc-boot-splash"');
    expect(androidIndexHtml).toContain('--boot-bg');
    expect(androidIndexHtml).toContain('__cncPendingSafeArea');
    expect(androidAppCss).toContain('var(--boot-bg');
    expect(androidAppCss).not.toContain('100dvh');
    expect(androidShellApp).toContain("case 'app.ready':");
    expect(androidShellApp).toContain('initialPostListCache');
    expect(androidShellApp).toContain('notifyWebReady');
    expect(androidShellApp).toContain('snowfallEnabled && shellState === \'ready\'');
    expect(mainActivityKt).toContain('seedInitialSafeAreaInsetsFromWindowMetrics');
    expect(mainActivityKt).toContain('applyInitialEdgeToEdgeBarStyle');
    expect(webViewHostKt).toContain('dismissSplashOverlay');
    expect(webViewHostKt).toContain('SPLASH_FAILSAFE_TIMEOUT_MS');
    expect(bridgeKt).toContain('fun notifyWebReady()');
    expect(bridgeKt).toContain('fun getSafeAreaInsetsJson()');
  });
});
