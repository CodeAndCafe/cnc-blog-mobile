import '@testing-library/jest-dom/vitest';
import { useEffect } from '@lynx-js/react';
import { act, createEvent, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setApiBaseUrl, setAuthToken } from '../api/client';
import { App } from '../App';
import { BottomTabBar } from '../components/BottomTabBar';
import { ExternalShareSheet } from '../components/ExternalShareSheet';
import { ForwardPostSheet } from '../components/ForwardPostSheet';
import { HeaderBar } from '../components/HeaderBar';
import { NotificationsSheet } from '../components/NotificationsSheet';
import { LoginScreen, ProfileScreen } from '../screens/AuthScreens';
import { ChatScreen } from '../screens/ChatScreen';
import { HomeScreen } from '../screens/HomeScreen';
import { AboutScreen, NewPostScreen } from '../screens/NewPostAndAboutScreens';
import { PostDetailScreen, parseCommentMentionSegments } from '../screens/PostDetailScreen';
import { AppProvider, useApp } from '../store/AppContext';
import type { IUserProfile, ScreenRoute } from '../types/models';

const MOCK_USER_UUID = '550e8400-e29b-41d4-a716-446655440007';

const MOCK_POSTS = [
  {
    id: '550e8400-e29b-41d4-a716-446655440001',
    _id: '550e8400-e29b-41d4-a716-446655440001',
    post_id: '550e8400-e29b-41d4-a716-446655440001',
    title: 'Rust Axum Backend Guide',
    description: 'High performance API migration to Rust and Axum.',
    content: '<h2>Why Rust?</h2><p>Zero-cost abstractions and fearless concurrency.</p>',
    image: 'https://example.com/rust-cover.png',
    categories: ['Rust', 'Backend'],
    slug: 'rust-axum-backend-guide',
    createdAt: '2026-12-01T10:00:00.000Z',
  },
  {
    id: '550e8400-e29b-41d4-a716-446655440002',
    _id: '550e8400-e29b-41d4-a716-446655440002',
    post_id: '550e8400-e29b-41d4-a716-446655440002',
    title: 'Lynx Mobile UI Architecture',
    description: 'Cross-platform mobile apps with ReactLynx and Rspeedy.',
    content: '<p>Dual-thread rendering with native speed.</p>',
    image: 'https://example.com/lynx-cover.png',
    categories: ['Lynx', 'Mobile'],
    slug: 'lynx-mobile-ui-architecture',
    createdAt: '2026-11-28T09:00:00.000Z',
  },
];

function findInputByPlaceholder(container: Element, placeholder: string): Element {
  const el = container.querySelector(`[placeholder="${placeholder}"]`);
  if (!el) {
    throw new Error(`Could not find input/textarea with placeholder "${placeholder}"`);
  }
  return el;
}

function triggerLynxInput(el: Element, value: string): void {
  const evt = createEvent('bindEvent:input', el, {});
  Object.assign(evt, { detail: { value } });
  act(() => {
    el.dispatchEvent(evt);
  });
}

describe('CNC Blog Mobile Screens', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    setApiBaseUrl('http://localhost:3001');
    setAuthToken(null);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    setApiBaseUrl(null);
    setAuthToken(null);
    vi.restoreAllMocks();
  });

  it('HomeScreen makes only one /api/posts call, renders THE BLOG masthead when not searching, filters by category, and navigates on post tap', async () => {
    let postsFetchCount = 0;

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/posts?')) {
        postsFetchCount += 1;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              posts: MOCK_POSTS,
              totalPosts: MOCK_POSTS.length,
              totalPage: 1,
              currentPage: 1,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/categories/')) {
        return Promise.resolve(new Response(JSON.stringify(['Rust']), { status: 200 }));
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    let observedRoute: ScreenRoute = { name: 'home' };

    function HomeHarness() {
      const { route } = useApp();
      observedRoute = route;
      return <HomeScreen />;
    }

    const { container, getByText, getAllByText, queryByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'home' }}>
        <HomeHarness />
      </AppProvider>,
    );

    // Web-parity THE BLOG editorial masthead renders when not searching
    expect(getByText('THE BLOG')).toBeTruthy();

    await waitFor(() => {
      expect(getAllByText('Rust Axum Backend Guide').length).toBe(1);
      expect(getAllByText('Lynx Mobile UI Architecture').length).toBe(1);
    });

    // Only ONE paginated /api/posts call on mount and clean section framing without card duplication
    expect(postsFetchCount).toBe(1);
    expect(getByText('Recent blog posts')).toBeTruthy();
    expect(getByText('All blog posts')).toBeTruthy();
    expect(getAllByText('2 posts').length).toBe(1);
    // Pagination bar hidden when totalPage === 1
    expect(queryByText('Page 1 of 1')).toBeNull();
    // Action pills shown ONLY on the featured hero card, not duplicated on compact cards (Forward Group lives inside Share)
    expect(getAllByText('Share').length).toBe(1);
    expect(queryByText('Forward Group')).toBeNull();
    expect(getAllByText('DM Author').length).toBe(1);

    // Typing a search query collapses THE BLOG masthead to maximize search results space
    const searchInput = findInputByPlaceholder(container, 'Search articles...');
    triggerLynxInput(searchInput, 'Rust');
    await waitFor(() => {
      expect(queryByText('THE BLOG')).toBeNull();
    });
    triggerLynxInput(searchInput, '');
    await waitFor(() => {
      expect(getByText('THE BLOG')).toBeTruthy();
    });

    // Filter by tapping the "Rust" category chip in the horizontal category strip
    const rustPills = getAllByText('Rust');
    fireEvent.tap(rustPills[0]);

    await waitFor(() => {
      expect(getByText('Clear')).toBeTruthy();
      expect(queryByText('Lynx Mobile UI Architecture')).toBeNull();
      expect(getAllByText('Rust Axum Backend Guide').length).toBe(1);
    });

    // Tap the displayed post card to trigger openPost navigation
    fireEvent.tap(getAllByText('Rust Axum Backend Guide')[0]);

    await waitFor(() => {
      expect(observedRoute.name).toBe('post-detail');
      if (observedRoute.name === 'post-detail') {
        expect(observedRoute.slugOrTitle).toBe('rust-axum-backend-guide');
      }
    });
  });

  it('PostDetailScreen delegates Back to HeaderBar (no duplicate controls), renders cover image, rich HTML body, and sleek compact recent posts', async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/posts/rust-axum-backend-guide')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ...MOCK_POSTS[0],
              author: 'Hieu',
              content:
                '<h2>Why Rust?</h2><p>Fast and safe backend.</p><ul><li>Axum router</li><li>MongoDB driver</li></ul>',
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/posts?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              posts: MOCK_POSTS,
              totalPosts: MOCK_POSTS.length,
              totalPage: 1,
              currentPage: 1,
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const { container, getAllByText, getByText, queryByText } = render(
      <AppProvider
        initialLocale="en"
        initialRoute={{ name: 'post-detail', slugOrTitle: 'rust-axum-backend-guide' }}
      >
        <view>
          <HeaderBar />
          <PostDetailScreen slugOrTitle="rust-axum-backend-guide" />
        </view>
      </AppProvider>,
    );

    // HeaderBar provides native icon Back button + Article title without duplicate EN / ☀ / 💬 buttons
    const backBtn = container.querySelector('.header-back-btn');
    expect(backBtn).not.toBeNull();
    expect(backBtn?.getAttribute('accessibility-label')).toBe('Back');
    expect(getByText('Article')).toBeTruthy();
    expect(queryByText('Back to all posts')).toBeNull();
    expect(queryByText('EN')).toBeNull();
    expect(queryByText('☀')).toBeNull();
    expect(queryByText('☾')).toBeNull();

    await waitFor(() => {
      expect(getByText('Rust Axum Backend Guide')).toBeTruthy();
      expect(getByText('Why Rust?')).toBeTruthy();
      expect(getByText('Fast and safe backend.')).toBeTruthy();
      expect(getByText('Axum router')).toBeTruthy();
      expect(getByText('Recent blog posts')).toBeTruthy();
      expect(getByText('Lynx Mobile UI Architecture')).toBeTruthy();
    });

    // Only the main article share bar renders Share / DM Author (Forward Group lives inside Share; compact related cards hide them)
    expect(getAllByText('Share').length).toBe(1);
    expect(queryByText('Forward Group')).toBeNull();
    expect(getAllByText('DM Author').length).toBe(1);

    const coverImage = container.querySelector('image[src="https://example.com/rust-cover.png"]');
    expect(coverImage).not.toBeNull();
  });

  it('LoginScreen authenticates via POST /api/users/login + GET /api/users/profile and opens ProfileScreen', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/users/login') && init?.method === 'POST') {
        const parsed = JSON.parse(String(init.body ?? '{}')) as {
          username: string;
          password: string;
        };
        expect(parsed).toEqual({ username: 'hieu', password: 'password123' });
        return Promise.resolve(
          new Response(JSON.stringify({ token: 'jwt-live-token', userId: MOCK_USER_UUID }), {
            status: 200,
          }),
        );
      }
      if (url.includes('/api/users/profile')) {
        expect((init?.headers as Record<string, string>)?.Authorization).toBe(
          'Bearer jwt-live-token',
        );
        return Promise.resolve(
          new Response(
            JSON.stringify({ id: MOCK_USER_UUID, username: 'hieu', email: 'hieu@cnc.dev' }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    let sessionSnapshot: { isLoggedIn: boolean; token: string | null; userId: string | null } = {
      isLoggedIn: false,
      token: null,
      userId: null,
    };

    function AuthHarness() {
      const { route, auth } = useApp();
      sessionSnapshot = {
        isLoggedIn: auth.isLoggedIn,
        token: auth.token,
        userId: auth.userId,
      };
      return route.name === 'profile' ? <ProfileScreen /> : <LoginScreen />;
    }

    const { container, getByText, queryByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'login' }}>
        <AuthHarness />
      </AppProvider>,
    );

    const usernameInput = findInputByPlaceholder(container, 'Username');
    const passwordInput = findInputByPlaceholder(container, 'Password');

    triggerLynxInput(usernameInput, 'hieu');
    triggerLynxInput(passwordInput, 'password123');
    fireEvent.tap(getByText('Sign In'));

    await waitFor(() => {
      expect(sessionSnapshot.isLoggedIn).toBe(true);
      expect(sessionSnapshot.token).toBe('jwt-live-token');
      expect(sessionSnapshot.userId).toBe(MOCK_USER_UUID);
      expect(getByText('hieu@cnc.dev')).toBeTruthy();
      expect(getByText(MOCK_USER_UUID)).toBeTruthy();
      expect(getByText('About & System Status')).toBeTruthy();
      expect(getByText('Code & Cafe Web Ecosystem')).toBeTruthy();
      expect(getByText('My Public CV')).toBeTruthy();
      expect(getByText('CV Studio')).toBeTruthy();
      expect(getByText('Interviews Hub')).toBeTruthy();
    });

    // Redundant nav buttons removed from ProfileScreen
    expect(queryByText('Write a New Post')).toBeNull();
    expect(queryByText('Browse Blog')).toBeNull();
  });

  it('NewPostScreen shows sign-in gate, requires 2-step confirmation to clear non-empty draft, and publishes with Bearer token', async () => {
    // 1. Logged out -> auth required gate
    const loggedOutView = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'write' }}>
        <NewPostScreen />
      </AppProvider>,
    );

    expect(loggedOutView.getByText('Sign in required')).toBeTruthy();
    expect(loggedOutView.getByText('Go to Sign In')).toBeTruthy();

    // 2. Logged in -> verify 2-step draft wipe protection, then compose and publish via POST /api/posts
    let capturedAuthHeader = '';
    let capturedPayload: Record<string, unknown> | null = null;
    let navigatedRoute: ScreenRoute = { name: 'write' };

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/posts') && init?.method === 'POST') {
        capturedAuthHeader = (init.headers as Record<string, string>)?.Authorization ?? '';
        capturedPayload = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              message: 'Post created successfully',
              post: {
                id: '550e8400-e29b-41d4-a716-446655440099',
                _id: '550e8400-e29b-41d4-a716-446655440099',
                post_id: '550e8400-e29b-41d4-a716-446655440099',
                title: 'Publishing from Lynx',
                description: 'End-to-end composer test',
                image: 'https://example.com/cover.png',
                categories: ['Lynx'],
                content: '<p>Hello CNC Blog</p>',
                slug: 'publishing-from-lynx',
                createdAt: '2026-12-03T04:00:00.000Z',
              },
            }),
            { status: 201 },
          ),
        );
      }
      if (url.includes('/api/categories/')) {
        return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }));
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const mockUser: IUserProfile = { id: MOCK_USER_UUID, username: 'hieu', email: 'hieu@cnc.dev' };

    function SignedInComposerHarness() {
      const { auth, route } = useApp();
      navigatedRoute = route;
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('composer-jwt-token', MOCK_USER_UUID, mockUser);
        }
      }, [auth]);
      return <NewPostScreen />;
    }

    const { container, getByText, queryByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'write' }}>
        <SignedInComposerHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Write New Post')).toBeTruthy();
    });

    // Empty draft: tapping Clear Draft does NOT enter confirm state
    fireEvent.tap(getByText('Clear Draft'));
    expect(queryByText('Confirm clear?')).toBeNull();

    // Non-empty draft: first tap asks confirmation without wiping
    const titleInput = findInputByPlaceholder(container, 'Enter a post title...');
    triggerLynxInput(titleInput, 'Unsaved draft title');
    fireEvent.tap(getByText('Clear Draft'));
    expect(getByText('Confirm clear?')).toBeTruthy();
    expect(titleInput.getAttribute('value')).toBe('Unsaved draft title');

    // Cancel keeps draft intact
    fireEvent.tap(getByText('Cancel'));
    expect(queryByText('Confirm clear?')).toBeNull();
    expect(titleInput.getAttribute('value')).toBe('Unsaved draft title');

    // Second confirmation actually clears the draft
    fireEvent.tap(getByText('Clear Draft'));
    fireEvent.tap(getByText('Confirm clear?'));
    await waitFor(() => {
      expect(titleInput.getAttribute('value')).toBe('');
      expect(queryByText('Confirm clear?')).toBeNull();
    });

    triggerLynxInput(titleInput, 'Publishing from Lynx');
    triggerLynxInput(
      findInputByPlaceholder(container, 'Summarize what readers will learn...'),
      'End-to-end composer test',
    );
    triggerLynxInput(
      findInputByPlaceholder(container, 'https://images.unsplash.com/...'),
      'https://example.com/cover.png',
    );
    triggerLynxInput(
      findInputByPlaceholder(container, 'Type a tag (e.g. Rust, Lynx, Web)...'),
      'Lynx',
    );
    fireEvent.tap(getByText('Add'));

    triggerLynxInput(
      findInputByPlaceholder(container, 'Write your article here...'),
      'Hello CNC Blog',
    );

    fireEvent.tap(getByText('Publish Post'));

    await waitFor(() => {
      expect(capturedAuthHeader).toBe('Bearer composer-jwt-token');
      expect(capturedPayload).toEqual({
        title: 'Publishing from Lynx',
        description: 'End-to-end composer test',
        image: 'https://example.com/cover.png',
        categories: ['Lynx'],
        content: '<p>Hello CNC Blog</p>',
        defaultLocale: 'en',
        translations: {
          en: {
            title: 'Publishing from Lynx',
            description: 'End-to-end composer test',
            content: '<p>Hello CNC Blog</p>',
          },
        },
      });
      expect(navigatedRoute.name).toBe('post-detail');
    });
  });

  it('AboutScreen renders all 3 equal engineers, 5-layer architecture, live telemetry, and zero personal CV/employer leaks', async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith('/health')) {
        return Promise.resolve(
          new Response(JSON.stringify({ status: 'ok', uptime: 3665 }), { status: 200 }),
        );
      }
      if (url.endsWith('/api/about')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              status: 'ok',
              name: 'CNC Blog Backend API',
              timestamp: '2026-12-03T04:00:00.000Z',
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/cv/')) {
        return Promise.resolve(new Response('{}', { status: 404 }));
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const { container, getAllByText, getByText } = render(
      <AppProvider initialLocale="vi" initialRoute={{ name: 'about' }}>
        <AboutScreen />
      </AppProvider>,
    );

    // 3 strictly equal engineers with canonical roles
    expect(getByText('Hồ Thanh Phước')).toBeTruthy();
    expect(getByText('UI/UX & Frontend chính')).toBeTruthy();
    expect(getByText('Nguyễn Đắc Khôi Nguyên')).toBeTruthy();
    expect(getByText('Core / Backend & Systems chính')).toBeTruthy();
    expect(getByText('Lương Minh Hiếu')).toBeTruthy();
    expect(getByText('Full-Stack & Tech Lead')).toBeTruthy();

    // 5-layer architecture chips L1..L5 + interactive switch
    expect(getAllByText('L1').length).toBeGreaterThanOrEqual(1);
    expect(getByText('L2')).toBeTruthy();
    expect(getByText('L3')).toBeTruthy();
    expect(getByText('L4')).toBeTruthy();
    expect(getByText('L5')).toBeTruthy();

    fireEvent.tap(getByText('L3'));
    await waitFor(() => {
      expect(getByText('API lõi Go 1.27')).toBeTruthy();
    });

    // Live Go API telemetry normalized from CNC Blog Backend API -> Code & Cafe Go API
    await waitFor(() => {
      expect(getByText('Đang hoạt động')).toBeTruthy();
      expect(getByText('Code & Cafe Go API')).toBeTruthy();
      expect(getByText('1h 1m 5s')).toBeTruthy();
    });

    // Zero personal CV / employer / penguin leakage
    const renderedText = container.textContent ?? '';
    expect(renderedText).not.toMatch(/hypertek|fpt|ugotechs|duy\s*tan|penguin/i);
  });

  it('PostDetailScreen renders comments/replies, auto-inserts @username on Reply, submits with parentId+replyToCommentId, and toggles likes', async () => {
    const ROOT_COMMENT_UUID = '550e8400-e29b-41d4-a716-446655440101';
    const NESTED_REPLY_UUID = '550e8400-e29b-41d4-a716-446655440102';
    const NEW_REPLY_UUID = '550e8400-e29b-41d4-a716-446655440103';
    const ALICE_UUID = '550e8400-e29b-41d4-a716-446655440201';
    const BOB_UUID = '550e8400-e29b-41d4-a716-446655440202';

    let capturedCommentBody: Record<string, unknown> | null = null;
    let capturedAuthHeader = '';
    let likeCalledForId = '';

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/posts/rust-axum-backend-guide/comments') && init?.method === 'POST') {
        capturedAuthHeader = (init.headers as Record<string, string>)?.Authorization ?? '';
        capturedCommentBody = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              message: 'Comment posted successfully',
              comment: {
                id: NEW_REPLY_UUID,
                postId: MOCK_POSTS[0].id,
                postSlug: 'rust-axum-backend-guide',
                parentId: ROOT_COMMENT_UUID,
                replyToCommentId: NESTED_REPLY_UUID,
                replyToUser: { id: BOB_UUID, username: 'bob', fullName: 'Bob Tran' },
                author: {
                  id: MOCK_USER_UUID,
                  username: 'hieu',
                  fullName: 'Hiếu Lương Minh',
                  avatarUrl: '',
                },
                content: String(capturedCommentBody.content ?? ''),
                mentionedUsernames: ['bob'],
                likeCount: 0,
                hasLiked: false,
                isOwner: true,
                createdAt: '2026-12-04T07:20:00.000Z',
                updatedAt: '2026-12-04T07:20:00.000Z',
                replies: [],
              },
            }),
            { status: 201 },
          ),
        );
      }
      if (url.includes('/api/posts/rust-axum-backend-guide/comments')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              postId: MOCK_POSTS[0].id,
              postSlug: 'rust-axum-backend-guide',
              totalCount: 2,
              comments: [
                {
                  id: ROOT_COMMENT_UUID,
                  postId: MOCK_POSTS[0].id,
                  postSlug: 'rust-axum-backend-guide',
                  parentId: null,
                  replyToCommentId: null,
                  replyToUser: null,
                  author: {
                    id: ALICE_UUID,
                    username: 'alice',
                    fullName: 'Alice Nguyen',
                    avatarUrl: '',
                  },
                  content: 'Great Rust article!',
                  mentionedUsernames: [],
                  likeCount: 2,
                  hasLiked: false,
                  isOwner: false,
                  createdAt: '2026-12-04T07:00:00.000Z',
                  updatedAt: '2026-12-04T07:00:00.000Z',
                  replies: [
                    {
                      id: NESTED_REPLY_UUID,
                      postId: MOCK_POSTS[0].id,
                      postSlug: 'rust-axum-backend-guide',
                      parentId: ROOT_COMMENT_UUID,
                      replyToCommentId: ROOT_COMMENT_UUID,
                      replyToUser: { id: ALICE_UUID, username: 'alice', fullName: 'Alice Nguyen' },
                      author: {
                        id: BOB_UUID,
                        username: 'bob',
                        fullName: 'Bob Tran',
                        avatarUrl: '',
                      },
                      content: '@alice Completely agree!',
                      mentionedUsernames: ['alice'],
                      likeCount: 1,
                      hasLiked: false,
                      isOwner: false,
                      createdAt: '2026-12-04T07:05:00.000Z',
                      updatedAt: '2026-12-04T07:05:00.000Z',
                      replies: [],
                    },
                  ],
                },
              ],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/comments/${ROOT_COMMENT_UUID}/like`) && init?.method === 'POST') {
        likeCalledForId = ROOT_COMMENT_UUID;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              commentId: ROOT_COMMENT_UUID,
              likeCount: 3,
              hasLiked: true,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/posts/rust-axum-backend-guide')) {
        return Promise.resolve(
          new Response(JSON.stringify({ ...MOCK_POSTS[0], author: 'Hieu' }), { status: 200 }),
        );
      }
      if (url.includes('/api/posts?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              posts: MOCK_POSTS,
              totalPosts: MOCK_POSTS.length,
              totalPage: 1,
              currentPage: 1,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/notifications')) {
        return Promise.resolve(
          new Response(JSON.stringify({ unreadCount: 0, notifications: [] }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const mockUser: IUserProfile = {
      id: MOCK_USER_UUID,
      username: 'hieu',
      fullName: 'Hiếu Lương Minh',
      email: 'hieu@cnc.dev',
    };

    function SignedInDetailHarness() {
      const { auth } = useApp();
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('comment-jwt-token', MOCK_USER_UUID, mockUser);
        }
      }, [auth]);
      return <PostDetailScreen slugOrTitle="rust-axum-backend-guide" />;
    }

    const { container, getAllByText, getByText } = render(
      <AppProvider
        initialLocale="en"
        initialRoute={{ name: 'post-detail', slugOrTitle: 'rust-axum-backend-guide' }}
      >
        <SignedInDetailHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Comments')).toBeTruthy();
      expect(getByText('Great Rust article!')).toBeTruthy();
      expect(getByText('Bob Tran')).toBeTruthy();
      expect(getAllByText('@alice').length).toBeGreaterThan(0);
    });

    // Tap Like on Alice's root comment (♡ 2 -> ♥ 3)
    fireEvent.tap(getByText('♡ 2'));

    await waitFor(() => {
      expect(likeCalledForId).toBe(ROOT_COMMENT_UUID);
      expect(getByText('♥ 3')).toBeTruthy();
    });

    // Tap Reply on Bob's nested reply (second "Reply" button)
    const replyButtons = getAllByText('Reply');
    expect(replyButtons.length).toBe(2);
    fireEvent.tap(replyButtons[1]);

    await waitFor(() => {
      expect(getByText('Replying to Bob Tran (@bob)')).toBeTruthy();
    });

    const replyInput = findInputByPlaceholder(container, 'Write a reply to @bob...');
    expect(replyInput.getAttribute('value')).toBe('@bob ');

    triggerLynxInput(replyInput, '@bob Thanks for confirming!');
    fireEvent.tap(getByText('Send'));

    await waitFor(() => {
      expect(capturedAuthHeader).toBe('Bearer comment-jwt-token');
      expect(capturedCommentBody).toEqual({
        content: '@bob Thanks for confirming!',
        parentId: ROOT_COMMENT_UUID,
        replyToCommentId: NESTED_REPLY_UUID,
      });
      expect(getByText('Thanks for confirming!')).toBeTruthy();
    });
  });

  it('HeaderBar triggers root-level NotificationsSheet (never inline .header-notif-panel), filters All/Unread, enforces mutual exclusion with ForwardPostSheet, and marks items read', async () => {
    const NOTIF_1_UUID = '550e8400-e29b-41d4-a716-446655440301';
    const NOTIF_2_UUID = '550e8400-e29b-41d4-a716-446655440302';
    const COMMENT_UUID = '550e8400-e29b-41d4-a716-446655440401';
    const ALICE_UUID = '550e8400-e29b-41d4-a716-446655440201';

    let markedReadId = '';
    let markedAllRead = false;
    let observedRoute: ScreenRoute = { name: 'home' };
    let triggerOpenForward: (() => void) | null = null;

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes(`/api/notifications/${NOTIF_1_UUID}/read`) && init?.method === 'PATCH') {
        markedReadId = NOTIF_1_UUID;
        return Promise.resolve(
          new Response(
            JSON.stringify({ id: NOTIF_1_UUID, isRead: true, unreadCount: 1 }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/notifications/read-all') && init?.method === 'POST') {
        markedAllRead = true;
        return Promise.resolve(new Response(JSON.stringify({ unreadCount: 0 }), { status: 200 }));
      }
      if (url.includes('/api/notifications?limit=30')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              unreadCount: markedAllRead ? 0 : markedReadId ? 1 : 2,
              notifications: [
                {
                  id: NOTIF_1_UUID,
                  kind: 'reply',
                  actor: {
                    id: ALICE_UUID,
                    username: 'alice',
                    fullName: 'Alice Nguyen',
                    avatarUrl: '',
                  },
                  postId: MOCK_POSTS[0].id,
                  postSlug: 'rust-axum-backend-guide',
                  postTitle: 'Rust Axum Backend Guide',
                  commentId: COMMENT_UUID,
                  preview: '@hieu Thanks for this guide!',
                  isRead: Boolean(markedReadId || markedAllRead),
                  createdAt: '2026-12-04T07:15:00.000Z',
                },
                {
                  id: NOTIF_2_UUID,
                  kind: 'mention',
                  actor: {
                    id: ALICE_UUID,
                    username: 'alice',
                    fullName: 'Alice Nguyen',
                    avatarUrl: '',
                  },
                  postId: MOCK_POSTS[1].id,
                  postSlug: 'lynx-mobile-ui-architecture',
                  postTitle: 'Lynx Mobile UI Architecture',
                  commentId: COMMENT_UUID,
                  preview: 'Check out @hieu post',
                  isRead: Boolean(markedAllRead),
                  createdAt: '2026-12-04T07:10:00.000Z',
                },
              ],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/chat/users?')) {
        return Promise.resolve(new Response(JSON.stringify({ users: [] }), { status: 200 }));
      }
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(JSON.stringify({ totalUnread: 0, conversations: [] }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const mockUser: IUserProfile = {
      id: MOCK_USER_UUID,
      username: 'hieu',
      fullName: 'Hiếu Lương Minh',
      email: 'hieu@cnc.dev',
    };

    function HeaderHarness() {
      const { auth, route, openForwardPost } = useApp();
      observedRoute = route;
      triggerOpenForward = () => openForwardPost(MOCK_POSTS[0]);
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('notif-jwt-token', MOCK_USER_UUID, mockUser);
        }
      }, [auth]);
      return (
        <view>
          <HeaderBar />
          <NotificationsSheet />
          <ForwardPostSheet />
        </view>
      );
    }

    const { container, getAllByText, getByText, queryByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'home' }}>
        <HeaderHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(container.querySelector('.header-notif-btn')).not.toBeNull();
      expect(getByText('2')).toBeTruthy();
    });

    // HeaderBar never mounts .header-notif-panel inline
    expect(container.querySelector('.header-notif-panel')).toBeNull();

    // Tap bell -> opens root-level NotificationsSheet with backdrop scrim and All/Unread tabs
    fireEvent.tap(container.querySelector('.header-notif-btn')!);

    await waitFor(() => {
      expect(container.querySelector('.header-notif-panel')).toBeNull();
      expect(container.querySelector('.notif-sheet-overlay')).not.toBeNull();
      expect(container.querySelector('.notif-sheet-backdrop')).not.toBeNull();
      expect(getByText('Notifications')).toBeTruthy();
      expect(getByText('All')).toBeTruthy();
      expect(getByText('Unread')).toBeTruthy();
      expect(getByText('Alice Nguyen replied to your comment')).toBeTruthy();
      expect(getByText('@hieu Thanks for this guide!')).toBeTruthy();
      expect(getByText('Mark all read')).toBeTruthy();
    });

    // Switch to Unread tab -> both unread notifications remain visible
    fireEvent.tap(getByText('Unread'));
    expect(getByText('Alice Nguyen replied to your comment')).toBeTruthy();
    expect(getByText('Alice Nguyen mentioned you')).toBeTruthy();
    fireEvent.tap(getByText('All'));

    // Mutual exclusion: opening ForwardPostSheet closes NotificationsSheet, and vice versa
    act(() => {
      triggerOpenForward?.();
    });
    await waitFor(() => {
      expect(container.querySelector('.notif-sheet-overlay')).toBeNull();
      expect(container.querySelector('.forward-sheet-overlay')).not.toBeNull();
    });

    fireEvent.tap(container.querySelector('.header-notif-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.forward-sheet-overlay')).toBeNull();
      expect(container.querySelector('.notif-sheet-overlay')).not.toBeNull();
    });

    // Backdrop tap closes NotificationsSheet cleanly
    fireEvent.tap(container.querySelector('.notif-sheet-backdrop')!);
    await waitFor(() => {
      expect(container.querySelector('.notif-sheet-overlay')).toBeNull();
    });

    // Re-open and tap first notification -> marks read, closes sheet, opens post
    fireEvent.tap(container.querySelector('.header-notif-btn')!);
    await waitFor(() => {
      expect(getByText('Alice Nguyen replied to your comment')).toBeTruthy();
    });
    fireEvent.tap(getByText('Alice Nguyen replied to your comment'));

    await waitFor(() => {
      expect(markedReadId).toBe(NOTIF_1_UUID);
      expect(queryByText('Notifications')).toBeNull();
      expect(observedRoute.name).toBe('post-detail');
      if (observedRoute.name === 'post-detail') {
        expect(observedRoute.slugOrTitle).toBe('rust-axum-backend-guide');
        expect(observedRoute.highlightCommentId).toBe(COMMENT_UUID);
      }
      expect(getByText('1')).toBeTruthy();
    });

    // Re-open sheet, verify Unread tab filters out read item, then mark all read
    fireEvent.tap(container.querySelector('.header-notif-btn')!);
    await waitFor(() => {
      expect(getByText('Mark all read')).toBeTruthy();
      expect(getAllByText('1').length).toBeGreaterThanOrEqual(1);
    });
    fireEvent.tap(getByText('Unread'));
    await waitFor(() => {
      expect(queryByText('Alice Nguyen replied to your comment')).toBeNull();
      expect(getByText('Alice Nguyen mentioned you')).toBeTruthy();
    });

    fireEvent.tap(getByText('Mark all read'));

    await waitFor(() => {
      expect(markedAllRead).toBe(true);
      expect(queryByText('Mark all read')).toBeNull();
    });
  });

  it('PostDetailScreen subscribes to SSE comment stream with UUID deduplication and closes EventSource on unmount', async () => {
    const LIVE_COMMENT_UUID = '550e8400-e29b-41d4-a716-446655440501';
    const ALICE_UUID = '550e8400-e29b-41d4-a716-446655440201';
    const originalEventSource = globalThis.EventSource;

    const listeners: Record<string, Array<(evt: Event) => void>> = {};
    let closed = false;
    let openedUrl = '';

    class MockEventSource {
      onopen: ((evt: Event) => void) | null = null;
      onerror: ((evt: Event) => void) | null = null;

      constructor(url: string) {
        openedUrl = url;
      }

      addEventListener(type: string, cb: (evt: Event) => void) {
        listeners[type] = listeners[type] ?? [];
        listeners[type].push(cb);
      }

      removeEventListener(type: string, cb: (evt: Event) => void) {
        listeners[type] = (listeners[type] ?? []).filter((fn) => fn !== cb);
      }

      close() {
        closed = true;
      }
    }

    (globalThis as unknown as { EventSource: typeof MockEventSource }).EventSource =
      MockEventSource;

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/posts/rust-axum-backend-guide/comments')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              postId: MOCK_POSTS[0].id,
              postSlug: 'rust-axum-backend-guide',
              totalCount: 0,
              comments: [],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/posts/rust-axum-backend-guide')) {
        return Promise.resolve(new Response(JSON.stringify(MOCK_POSTS[0]), { status: 200 }));
      }
      if (url.includes('/api/posts?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              posts: MOCK_POSTS,
              totalPosts: MOCK_POSTS.length,
              totalPage: 1,
              currentPage: 1,
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    try {
      const { getAllByText, getByText, unmount } = render(
        <AppProvider
          initialLocale="en"
          initialRoute={{ name: 'post-detail', slugOrTitle: 'rust-axum-backend-guide' }}
        >
          <PostDetailScreen slugOrTitle="rust-axum-backend-guide" />
        </AppProvider>,
      );

      await waitFor(() => {
        expect(openedUrl).toContain('/api/posts/rust-axum-backend-guide/comments/stream');
        expect(getByText('Comments')).toBeTruthy();
      });

      const payload = JSON.stringify({
        kind: 'comment_created',
        postId: MOCK_POSTS[0].id,
        postSlug: 'rust-axum-backend-guide',
        commentId: LIVE_COMMENT_UUID,
        parentId: null,
        actorUserId: ALICE_UUID,
        comment: {
          id: LIVE_COMMENT_UUID,
          postId: MOCK_POSTS[0].id,
          postSlug: 'rust-axum-backend-guide',
          parentId: null,
          replyToCommentId: null,
          replyToUser: null,
          author: {
            id: ALICE_UUID,
            username: 'alice',
            fullName: 'Alice Nguyen',
            avatarUrl: '',
          },
          content: 'Live SSE comment arrived!',
          mentionedUsernames: [],
          likeCount: 0,
          hasLiked: false,
          isOwner: true,
          createdAt: '2026-12-04T07:25:00.000Z',
          updatedAt: '2026-12-04T07:25:00.000Z',
          replies: [],
        },
      });

      // Emit the same UUID twice -> must render only once (UUID deduplication)
      act(() => {
        for (const fn of listeners.comment ?? []) {
          fn({ data: payload } as unknown as Event);
          fn({ data: payload } as unknown as Event);
        }
      });

      await waitFor(() => {
        expect(getAllByText('Live SSE comment arrived!').length).toBe(1);
      });

      unmount();
      expect(closed).toBe(true);
    } finally {
      (globalThis as unknown as { EventSource: typeof EventSource | undefined }).EventSource =
        originalEventSource;
    }
  });

  it('PostDetailScreen ignores email/bare @. mentions, trims trailing dots, and highlights target highlightCommentId card', async () => {
    expect(
      parseCommentMentionSegments('Email test@example.com, ping @alice., skip @. and (@_dev-1.)'),
    ).toEqual([
      { text: 'Email test@example.com, ping ', isMention: false },
      { text: '@alice', isMention: true },
      { text: '., skip @. and (', isMention: false },
      { text: '@_dev-1', isMention: true },
      { text: '.)', isMention: false },
    ]);

    const ROOT_COMMENT_UUID = '550e8400-e29b-41d4-a716-446655440601';
    const TARGET_REPLY_UUID = '550e8400-e29b-41d4-a716-446655440602';
    const ALICE_UUID = '550e8400-e29b-41d4-a716-446655440201';
    const BOB_UUID = '550e8400-e29b-41d4-a716-446655440202';

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/posts/rust-axum-backend-guide/comments')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              postId: MOCK_POSTS[0].id,
              postSlug: 'rust-axum-backend-guide',
              totalCount: 2,
              comments: [
                {
                  id: ROOT_COMMENT_UUID,
                  postId: MOCK_POSTS[0].id,
                  postSlug: 'rust-axum-backend-guide',
                  parentId: null,
                  replyToCommentId: null,
                  replyToUser: null,
                  author: {
                    id: ALICE_UUID,
                    username: 'alice',
                    fullName: 'Alice Nguyen',
                    avatarUrl: '',
                  },
                  content: 'Contact test@example.com or @. directly.',
                  mentionedUsernames: [],
                  likeCount: 0,
                  hasLiked: false,
                  isOwner: false,
                  createdAt: '2026-12-04T07:00:00.000Z',
                  updatedAt: '2026-12-04T07:00:00.000Z',
                  replies: [
                    {
                      id: TARGET_REPLY_UUID,
                      postId: MOCK_POSTS[0].id,
                      postSlug: 'rust-axum-backend-guide',
                      parentId: ROOT_COMMENT_UUID,
                      replyToCommentId: ROOT_COMMENT_UUID,
                      replyToUser: { id: ALICE_UUID, username: 'alice', fullName: 'Alice Nguyen' },
                      author: {
                        id: BOB_UUID,
                        username: 'bob',
                        fullName: 'Bob Tran',
                        avatarUrl: '',
                      },
                      content: 'Thanks @alice. Also email dev@cnc.io!',
                      mentionedUsernames: ['alice'],
                      likeCount: 0,
                      hasLiked: false,
                      isOwner: false,
                      createdAt: '2026-12-04T07:05:00.000Z',
                      updatedAt: '2026-12-04T07:05:00.000Z',
                      replies: [],
                    },
                  ],
                },
              ],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/posts/rust-axum-backend-guide')) {
        return Promise.resolve(new Response(JSON.stringify(MOCK_POSTS[0]), { status: 200 }));
      }
      if (url.includes('/api/posts?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              posts: MOCK_POSTS,
              totalPosts: MOCK_POSTS.length,
              totalPage: 1,
              currentPage: 1,
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const { container, getByText } = render(
      <AppProvider
        initialLocale="en"
        initialRoute={{
          name: 'post-detail',
          slugOrTitle: 'rust-axum-backend-guide',
          highlightCommentId: TARGET_REPLY_UUID,
        }}
      >
        <PostDetailScreen
          slugOrTitle="rust-axum-backend-guide"
          highlightCommentId={TARGET_REPLY_UUID}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Contact test@example.com or @. directly.')).toBeTruthy();
      expect(getByText('Bob Tran')).toBeTruthy();
    });

    const mentionNodes = Array.from(container.querySelectorAll('.comment-mention-text')).map(
      (el) => el.textContent,
    );
    expect(mentionNodes).toEqual(['@alice']);

    const highlightedCards = container.querySelectorAll('.comment-card--highlighted');
    expect(highlightedCards.length).toBe(1);
    expect(highlightedCards[0].textContent).toContain('Bob Tran');
    expect(highlightedCards[0].textContent).toContain('dev@cnc.io');
  });

  it('ChatScreen renders auth gate when logged out, loads conversations/messages, sends plain text, opens shared post card, and receives live SSE chat events', async () => {
    const GROUP_UUID = 'c0c0a111-0001-4000-8000-000000000201';
    const MINH_UUID = '550e8400-e29b-41d4-a716-446655440209';
    const MSG_1_UUID = '550e8400-e29b-41d4-a716-446655440701';
    const MSG_2_UUID = '550e8400-e29b-41d4-a716-446655440702';
    const LIVE_MSG_UUID = '550e8400-e29b-41d4-a716-446655440703';

    // 1. Logged-out auth gate
    const loggedOut = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'chat' }}>
        <ChatScreen />
      </AppProvider>,
    );
    expect(
      loggedOut.getByText('Sign in to chat with authors, join groups, and forward articles.'),
    ).toBeTruthy();

    // 2. Logged-in Messenger flow with mocked SSE
    const originalEventSource = globalThis.EventSource;
    const listenersByUrl: Record<string, Record<string, Array<(evt: Event) => void>>> = {};
    let chatSseClosed = false;
    let chatSseUrl = '';

    class MockChatEventSource {
      onopen: ((evt: Event) => void) | null = null;
      onerror: ((evt: Event) => void) | null = null;
      private url: string;

      constructor(url: string) {
        this.url = url;
        listenersByUrl[url] = listenersByUrl[url] ?? {};
        if (url.includes('/api/chat/stream')) {
          chatSseUrl = url;
        }
      }

      addEventListener(type: string, cb: (evt: Event) => void) {
        const bucket = listenersByUrl[this.url] ?? {};
        bucket[type] = bucket[type] ?? [];
        bucket[type].push(cb);
        listenersByUrl[this.url] = bucket;
      }

      removeEventListener(type: string, cb: (evt: Event) => void) {
        const bucket = listenersByUrl[this.url];
        if (bucket && bucket[type]) {
          bucket[type] = bucket[type].filter((fn) => fn !== cb);
        }
      }

      close() {
        if (this.url.includes('/api/chat/stream')) {
          chatSseClosed = true;
        }
      }
    }

    (globalThis as unknown as { EventSource: typeof MockChatEventSource }).EventSource =
      MockChatEventSource;

    let readMarkedId = '';
    let sentContent = '';
    let conversationsFetchCount = 0;

    const groupConversation = {
      id: GROUP_UUID,
      kind: 'group',
      title: 'Cộng đồng CNC Tech',
      peerUser: null,
      members: [
        {
          id: MOCK_USER_UUID,
          username: 'hieulm',
          fullName: 'Hiếu Lương Minh',
          avatarUrl: '',
          role: 'admin',
        },
        {
          id: MINH_UUID,
          username: 'minhnguyen',
          fullName: 'Minh Nguyễn',
          avatarUrl: '',
          role: 'member',
        },
      ],
      memberCount: 2,
      unreadCount: 1,
      lastMessagePreview: 'Chào mừng đến nhóm thảo luận Cộng đồng CNC Tech!',
      lastMessageSenderId: MINH_UUID,
      lastMessageAt: '2026-12-04T08:00:00.000Z',
      createdAt: '2026-12-04T07:00:00.000Z',
      updatedAt: '2026-12-04T08:00:00.000Z',
    };

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/chat/conversations?')) {
        conversationsFetchCount += 1;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              totalUnread: readMarkedId ? 0 : 1,
              conversations: [{ ...groupConversation, unreadCount: readMarkedId ? 0 : 1 }],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/chat/conversations/${GROUP_UUID}/read`) && init?.method === 'POST') {
        readMarkedId = GROUP_UUID;
        return Promise.resolve(
          new Response(
            JSON.stringify({ conversationId: GROUP_UUID, unreadCount: 0, totalUnread: 0 }),
            { status: 200 },
          ),
        );
      }
      if (
        url.includes(`/api/chat/conversations/${GROUP_UUID}/messages`) &&
        init?.method === 'POST'
      ) {
        const parsed = JSON.parse(String(init.body ?? '{}')) as { content?: string };
        sentContent = parsed.content ?? '';
        return Promise.resolve(
          new Response(
            JSON.stringify({
              message: {
                id: MSG_2_UUID,
                conversationId: GROUP_UUID,
                sender: {
                  id: MOCK_USER_UUID,
                  username: 'hieulm',
                  fullName: 'Hiếu Lương Minh',
                  avatarUrl: '',
                },
                content: sentContent,
                sharedPost: null,
                createdAt: '2026-12-04T08:05:00.000Z',
              },
              conversation: {
                ...groupConversation,
                unreadCount: 0,
                lastMessagePreview: sentContent,
                lastMessageAt: '2026-12-04T08:05:00.000Z',
              },
            }),
            { status: 201 },
          ),
        );
      }
      if (url.includes(`/api/chat/conversations/${GROUP_UUID}/messages`)) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              conversation: groupConversation,
              messages: [
                {
                  id: MSG_1_UUID,
                  conversationId: GROUP_UUID,
                  sender: {
                    id: MINH_UUID,
                    username: 'minhnguyen',
                    fullName: 'Minh Nguyễn',
                    avatarUrl: '',
                  },
                  content: 'Check out this guide!',
                  sharedPost: {
                    id: MOCK_POSTS[0].id,
                    slug: MOCK_POSTS[0].slug,
                    title: MOCK_POSTS[0].title,
                    description: MOCK_POSTS[0].description,
                    image: MOCK_POSTS[0].image,
                    categories: ['Rust'],
                    authorUsername: 'hieulm',
                    authorFullName: 'Hiếu Lương Minh',
                  },
                  createdAt: '2026-12-04T08:00:00.000Z',
                },
              ],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/notifications')) {
        return Promise.resolve(
          new Response(JSON.stringify({ unreadCount: 0, notifications: [] }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const mockUser: IUserProfile = {
      id: MOCK_USER_UUID,
      username: 'hieulm',
      fullName: 'Hiếu Lương Minh',
      email: 'hieulm@cnc.dev',
    };

    let observedRoute: ScreenRoute = { name: 'chat' };

    function ChatHarness() {
      const { auth, route } = useApp();
      observedRoute = route;
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('chat-jwt-token', MOCK_USER_UUID, mockUser);
        }
      }, [auth]);
      return <ChatScreen />;
    }

    try {
      const { container, getAllByText, getByText, unmount } = render(
        <AppProvider initialLocale="en" initialRoute={{ name: 'chat' }}>
          <ChatHarness />
        </AppProvider>,
      );

      await waitFor(() => {
        expect(chatSseUrl).toContain('/api/chat/stream?token=chat-jwt-token');
        expect(getByText('Cộng đồng CNC Tech')).toBeTruthy();
      });

      // Open group conversation
      fireEvent.tap(getByText('Cộng đồng CNC Tech'));

      await waitFor(() => {
        expect(readMarkedId).toBe(GROUP_UUID);
        expect(getByText('Check out this guide!')).toBeTruthy();
        expect(getByText('Shared Post')).toBeTruthy();
        expect(getByText('Rust Axum Backend Guide')).toBeTruthy();
      });

      // Send a plain-text message
      const msgInput = findInputByPlaceholder(container, 'Write a message...');
      triggerLynxInput(msgInput, 'Hello from Lynx Messenger!');
      fireEvent.tap(getByText('Send'));

      await waitFor(() => {
        expect(sentContent).toBe('Hello from Lynx Messenger!');
        expect(getByText('Hello from Lynx Messenger!')).toBeTruthy();
      });

      // Verify SSE reconnect: first `connected` does not re-fetch, second `connected` resyncs conversations
      const fetchesBeforeConnected = conversationsFetchCount;
      act(() => {
        for (const fn of listenersByUrl[chatSseUrl]?.connected ?? []) {
          fn({ data: JSON.stringify({ totalUnread: 0 }) } as unknown as Event);
        }
      });
      expect(conversationsFetchCount).toBe(fetchesBeforeConnected);

      act(() => {
        for (const fn of listenersByUrl[chatSseUrl]?.connected ?? []) {
          fn({ data: JSON.stringify({ totalUnread: 0 }) } as unknown as Event);
        }
      });
      await waitFor(() => {
        expect(conversationsFetchCount).toBe(fetchesBeforeConnected + 1);
      });

      // Push live SSE message_created twice -> deduplicated by UUID
      const ssePayload = JSON.stringify({
        kind: 'message_created',
        totalUnread: 0,
        conversation: {
          ...groupConversation,
          unreadCount: 0,
          lastMessagePreview: 'Live SSE chat reply!',
          lastMessageAt: '2026-12-04T08:06:00.000Z',
        },
        message: {
          id: LIVE_MSG_UUID,
          conversationId: GROUP_UUID,
          sender: {
            id: MINH_UUID,
            username: 'minhnguyen',
            fullName: 'Minh Nguyễn',
            avatarUrl: '',
          },
          content: 'Live SSE chat reply!',
          sharedPost: null,
          createdAt: '2026-12-04T08:06:00.000Z',
        },
      });

      act(() => {
        for (const fn of listenersByUrl[chatSseUrl]?.chat ?? []) {
          fn({ data: ssePayload } as unknown as Event);
          fn({ data: ssePayload } as unknown as Event);
        }
      });

      await waitFor(() => {
        expect(getAllByText('Live SSE chat reply!').length).toBe(1);
      });

      // Tap Shared Post Card -> navigates to post-detail
      fireEvent.tap(getByText('Read post ↗'));

      await waitFor(() => {
        expect(observedRoute.name).toBe('post-detail');
        if (observedRoute.name === 'post-detail') {
          expect(observedRoute.slugOrTitle).toBe('rust-axum-backend-guide');
        }
      });

      // Tap icon-only Back button to conversation list, verify New Group floating sheet, then re-open thread
      const backToListBtn = container.querySelector('.chat-back-btn');
      expect(backToListBtn).not.toBeNull();
      fireEvent.tap(backToListBtn!);
      await waitFor(() => {
        expect(container.querySelector('.chat-toolbar-primary-btn')).not.toBeNull();
      });

      // Open New Group floating sheet -> verify overlay + backdrop dismiss
      fireEvent.tap(container.querySelector('.chat-toolbar-primary-btn')!);
      await waitFor(() => {
        expect(container.querySelector('.chat-sheet-overlay')).not.toBeNull();
        expect(getAllByText('Create Group').length).toBeGreaterThanOrEqual(1);
      });
      fireEvent.tap(container.querySelector('.chat-sheet-backdrop')!);
      await waitFor(() => {
        expect(container.querySelector('.chat-sheet-overlay')).toBeNull();
      });

      fireEvent.tap(getByText('Cộng đồng CNC Tech'));
      await waitFor(() => {
        expect(getByText('Check out this guide!')).toBeTruthy();
        expect(getByText('Live SSE chat reply!')).toBeTruthy();
      });

      unmount();
      expect(chatSseClosed).toBe(true);
    } finally {
      (globalThis as unknown as { EventSource: typeof EventSource | undefined }).EventSource =
        originalEventSource;
    }
  });

  it('ForwardPostSheet forwards post to selected group without opening post detail from PostCard tap', async () => {
    const GROUP_UUID = 'c0c0a111-0001-4000-8000-000000000201';
    const MINH_UUID = '550e8400-e29b-41d4-a716-446655440209';
    const FWD_MSG_UUID = '550e8400-e29b-41d4-a716-446655440801';

    let capturedForwardBody: Record<string, unknown> | null = null;
    let observedRoute: ScreenRoute = { name: 'home' };

    const groupConversation = {
      id: GROUP_UUID,
      kind: 'group',
      title: 'Cộng đồng CNC Tech',
      peerUser: null,
      members: [],
      memberCount: 2,
      unreadCount: 0,
      lastMessagePreview: 'Welcome!',
      lastMessageAt: '2026-12-04T08:00:00.000Z',
      createdAt: '2026-12-04T07:00:00.000Z',
      updatedAt: '2026-12-04T08:00:00.000Z',
    };

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/posts?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              posts: [
                {
                  ...MOCK_POSTS[0],
                  user_id: MINH_UUID,
                  authorProfile: {
                    id: MINH_UUID,
                    username: 'minhnguyen',
                    fullName: 'Minh Nguyễn',
                    avatarUrl: '',
                  },
                },
              ],
              totalPosts: 1,
              totalPage: 1,
              currentPage: 1,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ totalUnread: 0, conversations: [groupConversation] }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/chat/users?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              users: [
                {
                  id: MINH_UUID,
                  username: 'minhnguyen',
                  fullName: 'Minh Nguyễn',
                  avatarUrl: '',
                },
              ],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/chat/forward-post') && init?.method === 'POST') {
        capturedForwardBody = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              forwardedCount: 1,
              conversations: [
                {
                  ...groupConversation,
                  lastMessagePreview: 'Must read!',
                  lastMessageAt: '2026-12-04T08:10:00.000Z',
                },
              ],
              messages: [
                {
                  id: FWD_MSG_UUID,
                  conversationId: GROUP_UUID,
                  sender: {
                    id: MOCK_USER_UUID,
                    username: 'hieulm',
                    fullName: 'Hiếu Lương Minh',
                    avatarUrl: '',
                  },
                  content: 'Must read!',
                  sharedPost: {
                    id: MOCK_POSTS[0].id,
                    slug: MOCK_POSTS[0].slug,
                    title: MOCK_POSTS[0].title,
                    description: MOCK_POSTS[0].description,
                    image: MOCK_POSTS[0].image,
                    categories: ['Rust'],
                    authorUsername: 'minhnguyen',
                    authorFullName: 'Minh Nguyễn',
                  },
                  createdAt: '2026-12-04T08:10:00.000Z',
                },
              ],
            }),
            { status: 201 },
          ),
        );
      }
      if (url.includes('/api/notifications')) {
        return Promise.resolve(
          new Response(JSON.stringify({ unreadCount: 0, notifications: [] }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const mockUser: IUserProfile = {
      id: MOCK_USER_UUID,
      username: 'hieulm',
      fullName: 'Hiếu Lương Minh',
      email: 'hieulm@cnc.dev',
    };

    function ForwardHarness() {
      const { auth, route } = useApp();
      observedRoute = route;
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('fwd-jwt-token', MOCK_USER_UUID, mockUser);
        }
      }, [auth]);
      return (
        <view>
          <HomeScreen />
          <ExternalShareSheet />
          <ForwardPostSheet />
        </view>
      );
    }

    const { container, getAllByText, getByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'home' }}>
        <ForwardHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getAllByText('Share').length).toBeGreaterThan(0);
    });

    // Tap "Share" on PostCard -> tap "Forward in CNC Messenger" inside ExternalShareSheet -> opens ForwardPostSheet and stays on 'home' (no bubbling)
    fireEvent.tap(getAllByText('Share')[0]);

    await waitFor(() => {
      expect(getByText('Forward in CNC Messenger')).toBeTruthy();
      expect(observedRoute.name).toBe('home');
    });

    fireEvent.tap(getByText('Forward in CNC Messenger'));

    await waitFor(() => {
      expect(getByText('Forward post to chat')).toBeTruthy();
      expect(getByText('Cộng đồng CNC Tech')).toBeTruthy();
      expect(observedRoute.name).toBe('home');
    });

    // Select group checkbox + enter optional caption + submit Forward
    fireEvent.tap(getByText('Cộng đồng CNC Tech'));
    const captionInput = findInputByPlaceholder(container, 'Add a note (optional)...');
    triggerLynxInput(captionInput, 'Must read!');
    fireEvent.tap(getByText('Forward (1)'));

    await waitFor(() => {
      expect(capturedForwardBody).toEqual({
        postRef: MOCK_POSTS[0].id,
        conversationIds: [GROUP_UUID],
        content: 'Must read!',
      });
      expect(observedRoute.name).toBe('chat');
      if (observedRoute.name === 'chat') {
        expect(observedRoute.conversationId).toBe(GROUP_UUID);
      }
    });
  });

  it('DM Author from PostDetailScreen calls POST /api/chat/forward-post with dmAuthor: true and opens DM chat', async () => {
    const AUTHOR_UUID = '550e8400-e29b-41d4-a716-446655440209';
    const DM_CONV_UUID = '550e8400-e29b-41d4-a716-446655440901';
    const DM_MSG_UUID = '550e8400-e29b-41d4-a716-446655440902';

    let capturedDmBody: Record<string, unknown> | null = null;
    let observedRoute: ScreenRoute = {
      name: 'post-detail',
      slugOrTitle: 'rust-axum-backend-guide',
    };

    const dmConversation = {
      id: DM_CONV_UUID,
      kind: 'direct',
      title: 'Minh Nguyễn',
      peerUser: {
        id: AUTHOR_UUID,
        username: 'minhnguyen',
        fullName: 'Minh Nguyễn',
        avatarUrl: '',
      },
      members: [],
      memberCount: 2,
      unreadCount: 0,
      lastMessagePreview: 'Đã chia sẻ bài viết: Rust Axum Backend Guide',
      lastMessageAt: '2026-12-04T08:12:00.000Z',
      createdAt: '2026-12-04T08:12:00.000Z',
      updatedAt: '2026-12-04T08:12:00.000Z',
    };

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/posts/rust-axum-backend-guide/comments')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              postId: MOCK_POSTS[0].id,
              postSlug: 'rust-axum-backend-guide',
              totalCount: 0,
              comments: [],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/posts/rust-axum-backend-guide')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ...MOCK_POSTS[0],
              user_id: AUTHOR_UUID,
              authorProfile: {
                id: AUTHOR_UUID,
                username: 'minhnguyen',
                fullName: 'Minh Nguyễn',
                avatarUrl: '',
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/posts?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              posts: MOCK_POSTS,
              totalPosts: MOCK_POSTS.length,
              totalPage: 1,
              currentPage: 1,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/chat/forward-post') && init?.method === 'POST') {
        capturedDmBody = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              forwardedCount: 1,
              conversations: [dmConversation],
              messages: [
                {
                  id: DM_MSG_UUID,
                  conversationId: DM_CONV_UUID,
                  sender: {
                    id: MOCK_USER_UUID,
                    username: 'hieulm',
                    fullName: 'Hiếu Lương Minh',
                    avatarUrl: '',
                  },
                  content: '',
                  sharedPost: {
                    id: MOCK_POSTS[0].id,
                    slug: MOCK_POSTS[0].slug,
                    title: MOCK_POSTS[0].title,
                    description: MOCK_POSTS[0].description,
                    image: MOCK_POSTS[0].image,
                    categories: ['Rust'],
                    authorUsername: 'minhnguyen',
                    authorFullName: 'Minh Nguyễn',
                  },
                  createdAt: '2026-12-04T08:12:00.000Z',
                },
              ],
            }),
            { status: 201 },
          ),
        );
      }
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(JSON.stringify({ totalUnread: 2, conversations: [] }), { status: 200 }),
        );
      }
      if (url.includes('/api/notifications')) {
        return Promise.resolve(
          new Response(JSON.stringify({ unreadCount: 0, notifications: [] }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const mockUser: IUserProfile = {
      id: MOCK_USER_UUID,
      username: 'hieulm',
      fullName: 'Hiếu Lương Minh',
      email: 'hieulm@cnc.dev',
    };

    function DmAuthorHarness() {
      const { auth, route } = useApp();
      observedRoute = route;
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('dm-jwt-token', MOCK_USER_UUID, mockUser);
        }
      }, [auth]);
      return <PostDetailScreen slugOrTitle="rust-axum-backend-guide" />;
    }

    const { getAllByText, getByText } = render(
      <AppProvider
        initialLocale="en"
        initialRoute={{ name: 'post-detail', slugOrTitle: 'rust-axum-backend-guide' }}
      >
        <DmAuthorHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('@minhnguyen')).toBeTruthy();
      expect(getAllByText('DM Author').length).toBeGreaterThan(0);
    });

    // Tap prominent DM Author button on PostDetailScreen header
    fireEvent.tap(getAllByText('DM Author')[0]);

    await waitFor(() => {
      expect(capturedDmBody).toEqual({
        postRef: MOCK_POSTS[0].id,
        dmAuthor: true,
      });
      expect(observedRoute.name).toBe('chat');
      if (observedRoute.name === 'chat') {
        expect(observedRoute.conversationId).toBe(DM_CONV_UUID);
      }
    });
  });

  it('App shell launches in default vi locale, has clean 4-tab BottomTabBar with Chat unread badge, Profile->About navigation, and hides chrome inside active chat thread', async () => {
    const GROUP_UUID = 'c0c0a111-0001-4000-8000-000000000201';
    const MINH_UUID = '550e8400-e29b-41d4-a716-446655440209';
    const MSG_1_UUID = '550e8400-e29b-41d4-a716-446655440955';

    const groupConversation = {
      id: GROUP_UUID,
      kind: 'group',
      title: 'Cộng đồng CNC Tech',
      peerUser: null,
      members: [
        {
          id: MOCK_USER_UUID,
          username: 'hieulm',
          fullName: 'Hiếu Lương Minh',
          avatarUrl: '',
          role: 'admin',
        },
        {
          id: MINH_UUID,
          username: 'minhnguyen',
          fullName: 'Minh Nguyễn',
          avatarUrl: '',
          role: 'member',
        },
      ],
      memberCount: 2,
      unreadCount: 3,
      lastMessagePreview: 'Chào mừng!',
      lastMessageAt: '2026-12-04T08:00:00.000Z',
      createdAt: '2026-12-04T07:00:00.000Z',
      updatedAt: '2026-12-04T08:00:00.000Z',
    };

    let readMarked = false;

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/posts?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              posts: MOCK_POSTS,
              totalPosts: MOCK_POSTS.length,
              totalPage: 1,
              currentPage: 1,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/users/login') && init?.method === 'POST') {
        return Promise.resolve(
          new Response(JSON.stringify({ token: 'shell-jwt-token', userId: MOCK_USER_UUID }), {
            status: 200,
          }),
        );
      }
      if (url.includes('/api/users/profile')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: MOCK_USER_UUID,
              username: 'hieulm',
              fullName: 'Hiếu Lương Minh',
              email: 'hieulm@cnc.dev',
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              totalUnread: readMarked ? 0 : 3,
              conversations: [{ ...groupConversation, unreadCount: readMarked ? 0 : 3 }],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/chat/conversations/${GROUP_UUID}/read`) && init?.method === 'POST') {
        readMarked = true;
        return Promise.resolve(
          new Response(
            JSON.stringify({ conversationId: GROUP_UUID, unreadCount: 0, totalUnread: 0 }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/chat/conversations/${GROUP_UUID}/messages`)) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              conversation: groupConversation,
              messages: [
                {
                  id: MSG_1_UUID,
                  conversationId: GROUP_UUID,
                  sender: {
                    id: MINH_UUID,
                    username: 'minhnguyen',
                    fullName: 'Minh Nguyễn',
                    avatarUrl: '',
                  },
                  content: 'Hello thread!',
                  sharedPost: null,
                  createdAt: '2026-12-04T08:00:00.000Z',
                },
              ],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/notifications')) {
        return Promise.resolve(
          new Response(JSON.stringify({ unreadCount: 0, notifications: [] }), { status: 200 }),
        );
      }
      if (url.endsWith('/health')) {
        return Promise.resolve(
          new Response(JSON.stringify({ status: 'ok', uptime: 120 }), { status: 200 }),
        );
      }
      if (url.endsWith('/api/about')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              status: 'ok',
              name: 'CNC Blog Backend API',
              timestamp: '2026-12-04T08:00:00.000Z',
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const { container, getAllByText, getByText, queryByText } = render(<App />);

    // 1. No obstructing floating right-edge dock tag and Web-parity THE BLOG masthead renders on Home
    expect(container.querySelector('.chat-right-dock-tag')).toBeNull();
    expect(getByText('THE BLOG')).toBeTruthy();

    // 2. BottomTabBar launches in Vietnamese ('vi') with 4 tabs (no About tab)
    expect(getByText('Trang chủ')).toBeTruthy();
    expect(getByText('Tin nhắn')).toBeTruthy();
    expect(getByText('Viết bài')).toBeTruthy();
    expect(getByText('Tài khoản')).toBeTruthy();
    expect(queryByText('Giới thiệu')).toBeNull();

    // 3. HeaderBar has no duplicate EN / ☀ / 💬 buttons and no inline .header-notif-panel
    const headerBar = container.querySelector('.header-bar');
    expect(headerBar).not.toBeNull();
    expect(container.querySelector('.header-notif-panel')).toBeNull();
    expect(headerBar?.textContent).not.toContain('EN');
    expect(headerBar?.textContent).not.toContain('☀');
    expect(headerBar?.textContent).not.toContain('💬');

    // 4. Sign in via Account tab -> LoginScreen exposes Appearance & Language sheet with System/Light/Dark switcher -> lands on ProfileScreen
    fireEvent.tap(getByText('Tài khoản'));
    await waitFor(() => {
      expect(getByText('Đăng nhập vào tài khoản của bạn')).toBeTruthy();
      expect(getByText('Giao diện & Ngôn ngữ')).toBeTruthy();
    });

    fireEvent.tap(container.querySelector('.account-palette-row')!);
    await waitFor(() => {
      expect(getAllByText('Hệ thống').length).toBeGreaterThanOrEqual(1);
      expect(getByText('Tối')).toBeTruthy();
      expect(getByText('Sáng')).toBeTruthy();
    });
    fireEvent.tap(container.querySelector('.account-sheet-close')!);
    await waitFor(() => {
      expect(container.querySelector('.account-sheet-overlay')).toBeNull();
    });

    triggerLynxInput(findInputByPlaceholder(container, 'Tên đăng nhập'), 'hieulm');
    triggerLynxInput(findInputByPlaceholder(container, 'Mật khẩu'), 'secret123');
    fireEvent.tap(getAllByText('Đăng nhập')[0]);

    await waitFor(() => {
      expect(getByText('Hiếu Lương Minh')).toBeTruthy();
      expect(getByText('@hieulm')).toBeTruthy();
      expect(getByText('Giới thiệu & Trạng thái hệ thống')).toBeTruthy();
      expect(getByText('Tính năng Web Code & Cafe')).toBeTruthy();
      const chatBadge = container.querySelector('.bottom-tab-badge');
      expect(chatBadge).not.toBeNull();
      expect(chatBadge?.textContent).toBe('3');
    });

    // 5. ProfileScreen opens AboutScreen -> hides BottomTabBar on child route, shows 3 engineers + live telemetry
    fireEvent.tap(getByText('Giới thiệu & Trạng thái hệ thống'));
    await waitFor(() => {
      expect(getByText('Hồ Thanh Phước')).toBeTruthy();
      expect(getByText('Nguyễn Đắc Khôi Nguyên')).toBeTruthy();
      expect(getByText('Lương Minh Hiếu')).toBeTruthy();
      expect(getByText('Đang hoạt động')).toBeTruthy();
      expect(container.querySelector('.header-back-btn')).not.toBeNull();
      expect(container.querySelector('.bottom-tab-bar')).toBeNull();
    });

    // Return to ProfileScreen -> restores BottomTabBar, then navigate to Chat tab
    fireEvent.tap(container.querySelector('.header-back-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.bottom-tab-bar')).not.toBeNull();
    });

    // 6. Navigate to Chat tab -> root list shows HeaderBar + BottomTabBar and NO redundant back button
    fireEvent.tap(getByText('Tin nhắn'));
    await waitFor(() => {
      expect(getByText('Cộng đồng CNC Tech')).toBeTruthy();
      expect(container.querySelector('.header-bar')).not.toBeNull();
      expect(container.querySelector('.bottom-tab-bar')).not.toBeNull();
      expect(container.querySelector('.header-back-btn')).toBeNull();
    });

    // 7. Open active chat thread -> hides BOTH HeaderBar and BottomTabBar cleanly!
    fireEvent.tap(getByText('Cộng đồng CNC Tech'));
    await waitFor(() => {
      expect(getByText('Hello thread!')).toBeTruthy();
      expect(container.querySelector('.chat-back-btn')).not.toBeNull();
      expect(container.querySelector('.header-bar')).toBeNull();
      expect(container.querySelector('.bottom-tab-bar')).toBeNull();
    });

    // 8. Return to conversation list -> restores HeaderBar and BottomTabBar
    fireEvent.tap(container.querySelector('.chat-back-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.chat-toolbar-primary-btn')).not.toBeNull();
      expect(container.querySelector('.header-bar')).not.toBeNull();
      expect(container.querySelector('.bottom-tab-bar')).not.toBeNull();
    });
  });

  it('BottomTabBar renders Home, Chat with live unread badge, Write, and Account', async () => {
    const mockUser: IUserProfile = {
      id: MOCK_USER_UUID,
      username: 'hieulm',
      fullName: 'Hiếu Lương Minh',
      email: 'hieulm@cnc.dev',
    };

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(JSON.stringify({ totalUnread: 5, conversations: [] }), { status: 200 }),
        );
      }
      if (url.includes('/api/notifications')) {
        return Promise.resolve(
          new Response(JSON.stringify({ unreadCount: 0, notifications: [] }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    function TabHarness() {
      const { auth } = useApp();
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('tab-jwt-token', MOCK_USER_UUID, mockUser);
        }
      }, [auth]);
      return <BottomTabBar />;
    }

    const { container, getByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'home' }}>
        <TabHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Home')).toBeTruthy();
      expect(getByText('Chat')).toBeTruthy();
      expect(getByText('Write')).toBeTruthy();
      expect(getByText('Account')).toBeTruthy();
      const badge = container.querySelector('.bottom-tab-badge');
      expect(badge).not.toBeNull();
      expect(badge?.textContent).toBe('5');
    });
  });

  it('Owner can edit an old post from PostDetailScreen, pre-fills existing HTML/fields, saves via PUT /api/posts/:id, and returns to updated detail', async () => {
    const OLD_POST_UUID = '550e8400-e29b-41d4-a716-446655440055';
    let currentPost = {
      id: OLD_POST_UUID,
      _id: OLD_POST_UUID,
      post_id: OLD_POST_UUID,
      user_id: MOCK_USER_UUID,
      title: 'Legacy Rust Notes',
      description: 'Old summary before editing',
      content: '<h2>Old Heading</h2><p>Original body paragraph.</p>',
      image: 'https://example.com/legacy-cover.png',
      categories: ['Rust', 'Legacy'],
      slug: 'legacy-rust-notes',
      createdAt: '2025-06-15T10:00:00.000Z',
      updatedAt: '2025-06-15T10:00:00.000Z',
      authorProfile: {
        id: MOCK_USER_UUID,
        username: 'hieulm',
        fullName: 'Hiếu Lương Minh',
        avatarUrl: '',
      },
      isOwner: true,
      canEdit: true,
    };

    let capturedMethod = '';
    let capturedUrl = '';
    let capturedAuthHeader = '';
    let capturedBody: Record<string, unknown> | null = null;
    let observedRoute: ScreenRoute = { name: 'post-detail', slugOrTitle: 'legacy-rust-notes' };

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes(`/api/posts/${OLD_POST_UUID}`) && init?.method === 'PUT') {
        capturedMethod = init.method;
        capturedUrl = url;
        capturedAuthHeader = (init.headers as Record<string, string>)?.Authorization ?? '';
        capturedBody = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
        currentPost = {
          ...currentPost,
          title: String(capturedBody.title ?? currentPost.title),
          description: String(capturedBody.description ?? currentPost.description),
          content: String(capturedBody.content ?? currentPost.content),
          categories: Array.isArray(capturedBody.categories)
            ? (capturedBody.categories as string[])
            : currentPost.categories,
          updatedAt: '2026-12-13T10:00:00.000Z',
        };
        return Promise.resolve(
          new Response(
            JSON.stringify({ message: 'Post updated successfully', post: currentPost }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/posts/legacy-rust-notes/comments')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              postId: OLD_POST_UUID,
              postSlug: 'legacy-rust-notes',
              totalCount: 0,
              comments: [],
            }),
            { status: 200 },
          ),
        );
      }
      if (
        url.includes('/api/posts/legacy-rust-notes') ||
        url.includes(`/api/posts/${OLD_POST_UUID}`)
      ) {
        return Promise.resolve(new Response(JSON.stringify(currentPost), { status: 200 }));
      }
      if (url.includes('/api/posts?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              posts: [currentPost],
              totalPosts: 1,
              totalPage: 1,
              currentPage: 1,
            }),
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

    const mockUser: IUserProfile = {
      id: MOCK_USER_UUID,
      username: 'hieulm',
      fullName: 'Hiếu Lương Minh',
      email: 'hieulm@cnc.dev',
    };

    function EditFlowHarness() {
      const { auth, route } = useApp();
      observedRoute = route;
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('owner-jwt-token', MOCK_USER_UUID, mockUser);
        }
      }, [auth]);
      return (
        <view>
          <HeaderBar />
          {route.name === 'edit-post' ? (
            <NewPostScreen editingSlugOrId={route.slugOrId} initialPost={route.initialPost} />
          ) : (
            <PostDetailScreen
              slugOrTitle={route.name === 'post-detail' ? route.slugOrTitle : 'legacy-rust-notes'}
              initialPost={route.name === 'post-detail' ? route.initialPost : undefined}
            />
          )}
        </view>
      );
    }

    const { container, getAllByText, getByText, queryByText } = render(
      <AppProvider
        initialLocale="en"
        initialRoute={{ name: 'post-detail', slugOrTitle: 'legacy-rust-notes' }}
      >
        <EditFlowHarness />
      </AppProvider>,
    );

    // Owner sees Edit Post button and does NOT see DM Author on own post
    await waitFor(() => {
      expect(getByText('Legacy Rust Notes')).toBeTruthy();
      expect(getByText('Edit Post')).toBeTruthy();
      expect(queryByText('DM Author')).toBeNull();
    });

    // Tap Edit Post -> navigates to edit-post route with pre-filled values
    fireEvent.tap(getByText('Edit Post'));

    await waitFor(() => {
      expect(observedRoute.name).toBe('edit-post');
      expect(getAllByText('Edit Post').length).toBeGreaterThanOrEqual(1);
      expect(getByText('/blogs/legacy-rust-notes')).toBeTruthy();
      expect(getByText('Save Changes')).toBeTruthy();
      const titleInput = findInputByPlaceholder(container, 'Enter a post title...');
      expect(titleInput.getAttribute('value')).toBe('Legacy Rust Notes');
      const bodyInput = findInputByPlaceholder(container, 'Write your article here...');
      expect(bodyInput.getAttribute('value')).toBe(
        '<h2>Old Heading</h2><p>Original body paragraph.</p>',
      );
    });

    // Update title and HTML body, then tap Save Changes
    triggerLynxInput(
      findInputByPlaceholder(container, 'Enter a post title...'),
      'Legacy Rust Notes (Revised)',
    );
    triggerLynxInput(
      findInputByPlaceholder(container, 'Write your article here...'),
      '<h2>Updated Heading</h2><p>Freshly revised content.</p>',
    );
    fireEvent.tap(getByText('Save Changes'));

    await waitFor(() => {
      expect(capturedMethod).toBe('PUT');
      expect(capturedUrl).toContain(`/api/posts/${OLD_POST_UUID}`);
      expect(capturedAuthHeader).toBe('Bearer owner-jwt-token');
      expect(capturedBody).toEqual({
        title: 'Legacy Rust Notes (Revised)',
        description: 'Old summary before editing',
        content: '<h2>Updated Heading</h2><p>Freshly revised content.</p>',
        image: 'https://example.com/legacy-cover.png',
        categories: ['Rust', 'Legacy'],
        defaultLocale: 'vi',
        translations: {
          vi: {
            title: 'Legacy Rust Notes (Revised)',
            description: 'Old summary before editing',
            content: '<h2>Updated Heading</h2><p>Freshly revised content.</p>',
          },
        },
      });
      expect(observedRoute.name).toBe('post-detail');
      expect(getByText('Legacy Rust Notes (Revised)')).toBeTruthy();
      expect(getByText('Freshly revised content.')).toBeTruthy();
    });
  });

  it('ProfileScreen loads My Posts via GET /api/me/posts and lets the author open Edit on an old post', async () => {
    const OLD_POST_UUID = '550e8400-e29b-41d4-a716-446655440066';
    let observedRoute: ScreenRoute = { name: 'profile' };

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/me/posts')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              posts: [
                {
                  id: OLD_POST_UUID,
                  _id: OLD_POST_UUID,
                  user_id: MOCK_USER_UUID,
                  title: 'My 2024 Old Post',
                  description: 'Old archive post',
                  content: '<p>Old content</p>',
                  image: 'https://example.com/old.png',
                  categories: ['Backend'],
                  slug: 'my-2024-old-post',
                  createdAt: '2024-08-01T10:00:00.000Z',
                  isOwner: true,
                  canEdit: true,
                },
              ],
            }),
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

    const mockUser: IUserProfile = {
      id: MOCK_USER_UUID,
      username: 'hieulm',
      fullName: 'Hiếu Lương Minh',
      email: 'hieulm@cnc.dev',
    };

    function ProfilePostsHarness() {
      const { auth, route } = useApp();
      observedRoute = route;
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('profile-jwt-token', MOCK_USER_UUID, mockUser);
        }
      }, [auth]);
      return <ProfileScreen />;
    }

    const { container, getByText, queryByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'profile' }}>
        <ProfilePostsHarness />
      </AppProvider>,
    );

    // My Posts is closed by default with count badge
    await waitFor(() => {
      expect(getByText('My Posts')).toBeTruthy();
      expect(container.querySelector('.profile-posts-count-text')?.textContent).toBe('1');
    });
    expect(queryByText('My 2024 Old Post')).toBeNull();

    // Tap My Posts row -> opens MyPostsSheet
    fireEvent.tap(getByText('My Posts'));
    await waitFor(() => {
      expect(getByText('My 2024 Old Post')).toBeTruthy();
      expect(getByText('Edit')).toBeTruthy();
    });

    // Close and re-open sheet cleanly
    fireEvent.tap(container.querySelector('.account-sheet-close')!);
    await waitFor(() => {
      expect(queryByText('My 2024 Old Post')).toBeNull();
    });
    fireEvent.tap(getByText('My Posts'));
    await waitFor(() => {
      expect(getByText('Edit')).toBeTruthy();
    });

    fireEvent.tap(getByText('Edit'), { eventType: 'catchEvent' });

    await waitFor(() => {
      expect(observedRoute.name).toBe('edit-post');
      if (observedRoute.name === 'edit-post') {
        expect(observedRoute.slugOrId).toBe(OLD_POST_UUID);
      }
    });
  });

  it('Non-owner does not see Edit Post on PostDetailScreen and sees unauthorized gate if opening edit-post directly', async () => {
    const OTHER_AUTHOR_UUID = '550e8400-e29b-41d4-a716-446655440888';
    const OTHER_POST_UUID = '550e8400-e29b-41d4-a716-446655440077';

    const otherPost = {
      id: OTHER_POST_UUID,
      _id: OTHER_POST_UUID,
      user_id: OTHER_AUTHOR_UUID,
      title: 'Another Engineer Post',
      description: 'Authored by someone else',
      content: '<p>Read only</p>',
      image: 'https://example.com/other.png',
      categories: ['Rust'],
      slug: 'another-engineer-post',
      createdAt: '2026-01-01T10:00:00.000Z',
      authorProfile: {
        id: OTHER_AUTHOR_UUID,
        username: 'khoinguyen',
        fullName: 'Khoi Nguyen',
        avatarUrl: '',
      },
      isOwner: false,
      canEdit: false,
    };

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/posts/another-engineer-post/comments')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              postId: OTHER_POST_UUID,
              postSlug: 'another-engineer-post',
              totalCount: 0,
              comments: [],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/posts/another-engineer-post') || url.includes(`/api/posts/${OTHER_POST_UUID}`)) {
        return Promise.resolve(new Response(JSON.stringify(otherPost), { status: 200 }));
      }
      if (url.includes('/api/posts?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ posts: [otherPost], totalPosts: 1, totalPage: 1, currentPage: 1 }),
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

    const mockUser: IUserProfile = {
      id: MOCK_USER_UUID,
      username: 'hieulm',
      fullName: 'Hiếu Lương Minh',
      email: 'hieulm@cnc.dev',
    };

    function NonOwnerDetailHarness() {
      const { auth } = useApp();
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('viewer-jwt-token', MOCK_USER_UUID, mockUser);
        }
      }, [auth]);
      return <PostDetailScreen slugOrTitle="another-engineer-post" />;
    }

    const detailView = render(
      <AppProvider
        initialLocale="en"
        initialRoute={{ name: 'post-detail', slugOrTitle: 'another-engineer-post' }}
      >
        <NonOwnerDetailHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(detailView.getByText('Another Engineer Post')).toBeTruthy();
      expect(detailView.queryByText('Edit Post')).toBeNull();
      expect(detailView.getByText('DM Author')).toBeTruthy();
    });
    detailView.unmount();

    function UnauthorizedEditHarness() {
      const { auth } = useApp();
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('viewer-jwt-token', MOCK_USER_UUID, mockUser);
        }
      }, [auth]);
      return <NewPostScreen editingSlugOrId={OTHER_POST_UUID} />;
    }

    const editGateView = render(
      <AppProvider
        initialLocale="en"
        initialRoute={{ name: 'edit-post', slugOrId: OTHER_POST_UUID }}
      >
        <UnauthorizedEditHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(editGateView.getByText('Cannot edit this post')).toBeTruthy();
      expect(editGateView.queryByText('Save Changes')).toBeNull();
    });
  });

  it('Edit mode preserves legacy filename covers, long base64 data-URI covers, and supports explicitly clearing cover image with image: ""', async () => {
    const LEGACY_POST_UUID = '550e8400-e29b-41d4-a716-446655440088';
    const DATA_URI_POST_UUID = '550e8400-e29b-41d4-a716-446655440089';
    const longBase64Cover = `data:image/png;base64,${'A'.repeat(2600)}`;
    const capturedPuts: Array<{ url: string; body: Record<string, unknown> }> = [];

    const legacyPost = {
      id: LEGACY_POST_UUID,
      _id: LEGACY_POST_UUID,
      user_id: MOCK_USER_UUID,
      title: 'Old Legacy Cover Post',
      description: 'Has legacy filename cover',
      content: '<p>Legacy body</p>',
      image: 'legacy-cover.jpg',
      categories: ['Legacy'],
      slug: 'old-legacy-cover-post',
      createdAt: '2024-03-01T10:00:00.000Z',
      isOwner: true,
      canEdit: true,
    };

    const dataUriPost = {
      id: DATA_URI_POST_UUID,
      _id: DATA_URI_POST_UUID,
      user_id: MOCK_USER_UUID,
      title: 'Base64 Cover Post',
      description: 'Has inline base64 raster cover',
      content: '<p>Data URI body</p>',
      image: longBase64Cover,
      categories: ['Web'],
      slug: 'base64-cover-post',
      createdAt: '2024-04-01T10:00:00.000Z',
      isOwner: true,
      canEdit: true,
    };

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === 'PUT' && url.includes('/api/posts/')) {
        const body = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
        capturedPuts.push({ url, body });
        const basePost = url.includes(DATA_URI_POST_UUID) ? dataUriPost : legacyPost;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              message: 'Post updated successfully',
              post: {
                ...basePost,
                title: String(body.title ?? basePost.title),
                description: String(body.description ?? basePost.description),
                content: String(body.content ?? basePost.content),
                image: typeof body.image === 'string' ? body.image : basePost.image,
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/posts/${LEGACY_POST_UUID}`)) {
        return Promise.resolve(new Response(JSON.stringify(legacyPost), { status: 200 }));
      }
      if (url.includes(`/api/posts/${DATA_URI_POST_UUID}`)) {
        return Promise.resolve(new Response(JSON.stringify(dataUriPost), { status: 200 }));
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

    const mockUser: IUserProfile = {
      id: MOCK_USER_UUID,
      username: 'hieulm',
      fullName: 'Hiếu Lương Minh',
      email: 'hieulm@cnc.dev',
    };

    // 1. Legacy filename cover (`legacy-cover.jpg`) preserved when editing title
    function LegacyEditHarness() {
      const { auth } = useApp();
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('owner-jwt-token', MOCK_USER_UUID, mockUser);
        }
      }, [auth]);
      return <NewPostScreen editingSlugOrId={LEGACY_POST_UUID} />;
    }

    const legacyView = render(
      <AppProvider
        initialLocale="en"
        initialRoute={{ name: 'edit-post', slugOrId: LEGACY_POST_UUID }}
      >
        <LegacyEditHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      const coverInput = findInputByPlaceholder(legacyView.container, 'https://images.unsplash.com/...');
      expect(coverInput.getAttribute('value')).toBe('legacy-cover.jpg');
    });

    triggerLynxInput(
      findInputByPlaceholder(legacyView.container, 'Enter a post title...'),
      'Old Legacy Cover Post (Fixed Typo)',
    );
    fireEvent.tap(legacyView.getByText('Save Changes'));

    await waitFor(() => {
      expect(capturedPuts).toHaveLength(1);
      expect(capturedPuts[0].body.title).toBe('Old Legacy Cover Post (Fixed Typo)');
      expect(capturedPuts[0].body.image).toBe('legacy-cover.jpg');
    });
    legacyView.unmount();

    // 2. Explicitly clearing cover image sends `image: ""`
    const clearCoverView = render(
      <AppProvider
        initialLocale="en"
        initialRoute={{ name: 'edit-post', slugOrId: LEGACY_POST_UUID }}
      >
        <LegacyEditHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      const coverInput = findInputByPlaceholder(
        clearCoverView.container,
        'https://images.unsplash.com/...',
      );
      expect(coverInput.getAttribute('value')).toBe('legacy-cover.jpg');
    });

    triggerLynxInput(
      findInputByPlaceholder(clearCoverView.container, 'https://images.unsplash.com/...'),
      '',
    );
    fireEvent.tap(clearCoverView.getByText('Save Changes'));

    await waitFor(() => {
      expect(capturedPuts).toHaveLength(2);
      expect(capturedPuts[1].body.image).toBe('');
    });
    clearCoverView.unmount();

    // 3. Long (>2000 char) base64 raster data-URI cover preserved without truncation
    function DataUriEditHarness() {
      const { auth } = useApp();
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('owner-jwt-token', MOCK_USER_UUID, mockUser);
        }
      }, [auth]);
      return <NewPostScreen editingSlugOrId={DATA_URI_POST_UUID} />;
    }

    const dataUriView = render(
      <AppProvider
        initialLocale="en"
        initialRoute={{ name: 'edit-post', slugOrId: DATA_URI_POST_UUID }}
      >
        <DataUriEditHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      const coverInput = findInputByPlaceholder(
        dataUriView.container,
        'https://images.unsplash.com/...',
      );
      expect(coverInput.getAttribute('value')).toBe(longBase64Cover);
      expect(Number(coverInput.getAttribute('maxlength'))).toBeGreaterThanOrEqual(100000);
    });

    fireEvent.tap(dataUriView.getByText('Save Changes'));

    await waitFor(() => {
      expect(capturedPuts).toHaveLength(3);
      expect(capturedPuts[2].body.image).toBe(longBase64Cover);
    });
    dataUriView.unmount();
  });

  it('ProfileScreen & LoginScreen use inset-grouped progressive disclosure (My Posts 4+ pagination, Color Theme swatch drawer, tap-to-copy User ID, Login compact preferences)', async () => {
    const sixPosts = Array.from({ length: 6 }, (_, idx) => ({
      id: `550e8400-e29b-41d4-a716-44665544010${idx + 1}`,
      _id: `550e8400-e29b-41d4-a716-44665544010${idx + 1}`,
      user_id: MOCK_USER_UUID,
      title: `Author Post #${idx + 1}`,
      description: `Summary ${idx + 1}`,
      content: '<p>Body</p>',
      image: '',
      categories: ['Tech'],
      slug: `author-post-${idx + 1}`,
      createdAt: `2026-12-0${idx + 1}T10:00:00.000Z`,
      isOwner: true,
      canEdit: true,
    }));

    const nativeModulesContainer = globalThis as unknown as {
      NativeModules?: Record<string, unknown>;
    };
    const prevNativeModules = nativeModulesContainer.NativeModules;
    const clipboardCalls: string[] = [];
    nativeModulesContainer.NativeModules = {
      bridge: {
        call: (
          name: string,
          data: Record<string, unknown>,
          cb?: (...args: unknown[]) => void,
        ) => {
          if (name === 'clipboard.write') {
            clipboardCalls.push(String(data?.text ?? ''));
            cb?.({ copied: true });
            return;
          }
          cb?.({ ok: true });
        },
      },
    };

    try {
      globalThis.fetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes('/api/me/posts')) {
          return Promise.resolve(new Response(JSON.stringify({ posts: sixPosts }), { status: 200 }));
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

      const mockUser: IUserProfile = {
        id: MOCK_USER_UUID,
        username: 'hieulm',
        fullName: 'Hiếu Lương Minh',
        email: 'hieulm@cnc.dev',
      };

      let observedPreset = '';

      function AccountDisclosureHarness() {
        const { auth, themePreset } = useApp();
        observedPreset = themePreset;
        useEffect(() => {
          if (!auth.isLoggedIn) {
            auth.setSession('disclosure-jwt-token', MOCK_USER_UUID, mockUser);
          }
        }, [auth]);
        return <ProfileScreen />;
      }

      const profileView = render(
        <AppProvider initialLocale="en" initialRoute={{ name: 'profile' }}>
          <AccountDisclosureHarness />
        </AppProvider>,
      );

      // 1. Compact hero card (green active dot, NO raw UUID in hero) & My Posts collapsed by default
      await waitFor(() => {
        expect(profileView.container.querySelector('.account-hero-card')).not.toBeNull();
        expect(profileView.container.querySelector('.profile-session-dot')).not.toBeNull();
        expect(profileView.container.querySelector('.profile-posts-count-text')?.textContent).toBe('6');
      });
      expect(profileView.container.querySelector('.account-hero-card')?.textContent).not.toContain(
        MOCK_USER_UUID,
      );
      expect(profileView.container.querySelectorAll('.account-post-row').length).toBe(0);

      // Expand My Posts -> first 4 posts shown + Show all (6) button
      fireEvent.tap(profileView.getByText('My Posts'));
      await waitFor(() => {
        expect(profileView.container.querySelectorAll('.account-post-row').length).toBe(4);
        expect(profileView.getByText('Author Post #1')).toBeTruthy();
        expect(profileView.getByText('Author Post #4')).toBeTruthy();
        expect(profileView.queryByText('Author Post #5')).toBeNull();
        expect(profileView.getByText('Show all (6)')).toBeTruthy();
      });

      // Expand all 6 posts -> Show less button -> collapse back to 4
      fireEvent.tap(profileView.getByText('Show all (6)'));
      await waitFor(() => {
        expect(profileView.container.querySelectorAll('.account-post-row').length).toBe(6);
        expect(profileView.getByText('Author Post #6')).toBeTruthy();
        expect(profileView.getByText('Show less')).toBeTruthy();
      });

      fireEvent.tap(profileView.getByText('Show less'));
      await waitFor(() => {
        expect(profileView.container.querySelectorAll('.account-post-row').length).toBe(4);
        expect(profileView.queryByText('Author Post #6')).toBeNull();
      });

      // Close MyPostsSheet before inspecting Appearance & Language sheet
      fireEvent.tap(profileView.container.querySelector('.account-sheet-close')!);
      await waitFor(() => {
        expect(profileView.container.querySelectorAll('.account-post-row').length).toBe(0);
      });

      // 2. Appearance & Language sheet: summary row with live mini swatch on root, opens categorized Signature (6) & Iconic Dev (8) tabs
      const paletteRow = profileView.container.querySelector('.account-palette-row');
      expect(paletteRow).not.toBeNull();
      expect(profileView.container.querySelector('.account-palette-swatch')).not.toBeNull();
      expect(profileView.container.querySelectorAll('.auth-theme-card').length).toBe(0);
      expect(paletteRow?.textContent).toContain('Liquid Glass');

      fireEvent.tap(paletteRow!);
      await waitFor(() => {
        expect(profileView.getByText('Signature')).toBeTruthy();
        expect(profileView.getByText('Iconic Dev')).toBeTruthy();
        expect(profileView.container.querySelectorAll('.auth-theme-card').length).toBe(6);
        expect(profileView.getByText('Matcha Studio')).toBeTruthy();
      });

      fireEvent.tap(profileView.getByText('Matcha Studio'));
      await waitFor(() => {
        expect(observedPreset).toBe('matcha-zen');
      });

      // Switch to Iconic Dev tab -> 8 famous presets, tap Catppuccin then Geist Mono
      fireEvent.tap(profileView.getByText('Iconic Dev'));
      await waitFor(() => {
        expect(profileView.container.querySelectorAll('.auth-theme-card').length).toBe(8);
        expect(profileView.getByText('Catppuccin')).toBeTruthy();
        expect(profileView.getByText('Tokyo Night')).toBeTruthy();
        expect(profileView.getByText('Geist Mono')).toBeTruthy();
      });

      fireEvent.tap(profileView.getByText('Catppuccin'));
      await waitFor(() => {
        expect(observedPreset).toBe('catppuccin');
      });

      fireEvent.tap(profileView.getByText('Geist Mono'));
      await waitFor(() => {
        expect(observedPreset).toBe('geist-mono');
      });

      // Close and re-open AppearanceLanguageSheet -> auto-focuses Iconic Dev category (8 cards)
      fireEvent.tap(profileView.container.querySelector('.account-sheet-close')!);
      await waitFor(() => {
        expect(profileView.container.querySelectorAll('.auth-theme-card').length).toBe(0);
      });

      fireEvent.tap(profileView.container.querySelector('.account-palette-row')!);
      await waitFor(() => {
        expect(profileView.container.querySelectorAll('.auth-theme-card').length).toBe(8);
        expect(profileView.getByText('Dracula')).toBeTruthy();
      });

      // Close AppearanceLanguageSheet again
      fireEvent.tap(profileView.container.querySelector('.account-sheet-close')!);
      await waitFor(() => {
        expect(profileView.container.querySelectorAll('.auth-theme-card').length).toBe(0);
      });

      // 3. Tap-to-copy User ID inside System section + standalone Sign Out card
      const userIdRow = profileView.container.querySelector('.account-userid-row');
      expect(userIdRow).not.toBeNull();
      expect(userIdRow?.textContent).toContain(MOCK_USER_UUID);
      expect(profileView.container.querySelector('.account-logout-card')).not.toBeNull();

      fireEvent.tap(userIdRow!);
      await waitFor(() => {
        expect(clipboardCalls).toContain(MOCK_USER_UUID);
        expect(profileView.getByText('Copied')).toBeTruthy();
      });
      profileView.unmount();

      // 4. LoginScreen renders compact guest utility card (AppearanceLanguageSheet + About, without User ID / Sign Out)
      const loginView = render(
        <AppProvider initialLocale="en" initialRoute={{ name: 'login' }}>
          <LoginScreen />
        </AppProvider>,
      );

      expect(loginView.getByText('Appearance & Language')).toBeTruthy();
      expect(loginView.container.querySelector('.account-palette-swatch')).not.toBeNull();
      expect(loginView.container.querySelectorAll('.auth-theme-card').length).toBe(0);
      expect(loginView.getByText('About & System Status')).toBeTruthy();
      expect(loginView.container.querySelector('.account-userid-row')).toBeNull();
      expect(loginView.container.querySelector('.account-logout-card')).toBeNull();

      fireEvent.tap(loginView.container.querySelector('.account-palette-row')!);
      await waitFor(() => {
        expect(loginView.getByText('Appearance')).toBeTruthy();
        expect(loginView.getByText('System')).toBeTruthy();
        expect(loginView.getByText('Light')).toBeTruthy();
        expect(loginView.getByText('Dark')).toBeTruthy();
      });
      loginView.unmount();
    } finally {
      nativeModulesContainer.NativeModules = prevNativeModules;
    }
  });
});
