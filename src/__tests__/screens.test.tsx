import '@testing-library/jest-dom/vitest';
import { useEffect } from '@lynx-js/react';
import { act, createEvent, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setApiBaseUrl, setAuthToken } from '../api/client';
import { App } from '../App';
import { BottomTabBar } from '../components/BottomTabBar';
import { ForwardPostSheet } from '../components/ForwardPostSheet';
import { HeaderBar } from '../components/HeaderBar';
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

  it('HomeScreen makes only one /api/posts call, renders each post once without THE BLOG bloat, filters by category, and navigates on post tap', async () => {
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

    const { getByText, getAllByText, queryByText } = render(
      <AppProvider initialRoute={{ name: 'home' }}>
        <HomeHarness />
      </AppProvider>,
    );

    expect(queryByText('THE BLOG')).toBeNull();

    await waitFor(() => {
      expect(getAllByText('Rust Axum Backend Guide').length).toBe(1);
      expect(getAllByText('Lynx Mobile UI Architecture').length).toBe(1);
    });

    // Only ONE paginated /api/posts call on mount and zero duplicated sections/cards
    expect(postsFetchCount).toBe(1);
    expect(getByText('Latest articles')).toBeTruthy();
    expect(getAllByText('2 posts').length).toBe(1);
    expect(queryByText('Recent blog posts')).toBeNull();
    expect(queryByText('All blog posts')).toBeNull();
    // Pagination bar hidden when totalPage === 1
    expect(queryByText('Page 1 of 1')).toBeNull();
    // Action pills shown ONLY on the featured hero card, not duplicated on compact cards
    expect(getAllByText('Forward Group').length).toBe(1);
    expect(getAllByText('DM Author').length).toBe(1);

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
        initialRoute={{ name: 'post-detail', slugOrTitle: 'rust-axum-backend-guide' }}
      >
        <view>
          <HeaderBar />
          <PostDetailScreen slugOrTitle="rust-axum-backend-guide" />
        </view>
      </AppProvider>,
    );

    // HeaderBar provides native ← Back + Article title without duplicate EN / ☀ / 💬 buttons
    expect(getByText('← Back')).toBeTruthy();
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

    // Only the main article share bar renders Forward Group / DM Author (compact related cards hide them)
    expect(getAllByText('Forward Group').length).toBe(1);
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
      <AppProvider initialRoute={{ name: 'login' }}>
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
    });

    // Redundant nav buttons removed from ProfileScreen
    expect(queryByText('Write a New Post')).toBeNull();
    expect(queryByText('Browse Blog')).toBeNull();
  });

  it('NewPostScreen shows sign-in gate when logged out and publishes with Bearer token when logged in', async () => {
    // 1. Logged out -> auth required gate
    const loggedOutView = render(
      <AppProvider initialRoute={{ name: 'write' }}>
        <NewPostScreen />
      </AppProvider>,
    );

    expect(loggedOutView.getByText('Sign in required')).toBeTruthy();
    expect(loggedOutView.getByText('Go to Sign In')).toBeTruthy();

    // 2. Logged in -> compose and publish via POST /api/posts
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

    const { container, getByText } = render(
      <AppProvider initialRoute={{ name: 'write' }}>
        <SignedInComposerHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Write New Post')).toBeTruthy();
    });

    triggerLynxInput(
      findInputByPlaceholder(container, 'Enter a compelling title...'),
      'Publishing from Lynx',
    );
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
      findInputByPlaceholder(container, '<p>Write your article here...</p>'),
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
        user_id: MOCK_USER_UUID,
        status: 1,
      });
      expect(navigatedRoute.name).toBe('post-detail');
    });
  });

  it('AboutScreen renders live backend status from mocked /health and /api/about', async () => {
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
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const { getByText } = render(
      <AppProvider initialRoute={{ name: 'about' }}>
        <AboutScreen />
      </AppProvider>,
    );

    expect(getByText('Welcome to our Blog!')).toBeTruthy();

    await waitFor(() => {
      expect(getByText('Online')).toBeTruthy();
      expect(getByText('CNC Blog Backend API')).toBeTruthy();
      expect(getByText('1h 1m 5s')).toBeTruthy();
    });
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

  it('HeaderBar displays unread notification badge, opens panel, marks item read on tap, and navigates to post', async () => {
    const NOTIF_1_UUID = '550e8400-e29b-41d4-a716-446655440301';
    const NOTIF_2_UUID = '550e8400-e29b-41d4-a716-446655440302';
    const COMMENT_UUID = '550e8400-e29b-41d4-a716-446655440401';
    const ALICE_UUID = '550e8400-e29b-41d4-a716-446655440201';

    let markedReadId = '';
    let markedAllRead = false;
    let observedRoute: ScreenRoute = { name: 'home' };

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
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const mockUser: IUserProfile = {
      id: MOCK_USER_UUID,
      username: 'hieu',
      fullName: 'Hiếu Lương Minh',
      email: 'hieu@cnc.dev',
    };

    function HeaderHarness() {
      const { auth, route } = useApp();
      observedRoute = route;
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('notif-jwt-token', MOCK_USER_UUID, mockUser);
        }
      }, [auth]);
      return <HeaderBar />;
    }

    const { getByText, queryByText } = render(
      <AppProvider initialRoute={{ name: 'home' }}>
        <HeaderHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('🔔')).toBeTruthy();
      expect(getByText('2')).toBeTruthy();
    });

    // Open notification panel
    fireEvent.tap(getByText('🔔'));

    await waitFor(() => {
      expect(getByText('Notifications')).toBeTruthy();
      expect(getByText('Alice Nguyen replied to your comment')).toBeTruthy();
      expect(getByText('@hieu Thanks for this guide!')).toBeTruthy();
      expect(getByText('Mark all read')).toBeTruthy();
    });

    // Tap first notification -> marks read, closes panel, opens post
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

    // Re-open panel and mark all read
    fireEvent.tap(getByText('🔔'));

    await waitFor(() => {
      expect(getByText('Mark all read')).toBeTruthy();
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
      <AppProvider initialRoute={{ name: 'chat' }}>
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
        <AppProvider initialRoute={{ name: 'chat' }}>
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
        expect(getByText('Emoji & file sharing coming soon')).toBeTruthy();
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

      // Tap back to conversation list, then re-open thread: history merge must keep live SSE message chronologically
      fireEvent.tap(getByText('← Chats'));
      await waitFor(() => {
        expect(getByText('+ New Group')).toBeTruthy();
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
          <ForwardPostSheet />
        </view>
      );
    }

    const { container, getAllByText, getByText } = render(
      <AppProvider initialRoute={{ name: 'home' }}>
        <ForwardHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getAllByText('Forward Group').length).toBeGreaterThan(0);
    });

    // Tap "Forward Group" on PostCard -> opens ForwardPostSheet and stays on 'home' (no bubbling)
    fireEvent.tap(getAllByText('Forward Group')[0]);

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

  it('App shell has clean 4-tab BottomTabBar with Chat unread badge, no right-edge dock tag, Profile->About navigation, and hides chrome inside active chat thread', async () => {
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

    // 1. No obstructing floating right-edge dock tag
    expect(container.querySelector('.chat-right-dock-tag')).toBeNull();

    // 2. BottomTabBar has exactly Home, Chat, Write, Account (no About tab)
    expect(getByText('Home')).toBeTruthy();
    expect(getByText('Chat')).toBeTruthy();
    expect(getByText('Write')).toBeTruthy();
    expect(getByText('Account')).toBeTruthy();
    expect(queryByText('About')).toBeNull();

    // 3. HeaderBar has no duplicate EN / ☀ / 💬 buttons
    const headerBar = container.querySelector('.header-bar');
    expect(headerBar).not.toBeNull();
    expect(headerBar?.textContent).not.toContain('EN');
    expect(headerBar?.textContent).not.toContain('☀');
    expect(headerBar?.textContent).not.toContain('💬');

    // 4. Sign in via Account tab -> LoginScreen includes Dark/Light theme switcher for guests -> lands on ProfileScreen
    fireEvent.tap(getByText('Account'));
    await waitFor(() => {
      expect(getByText('Sign in to your account')).toBeTruthy();
      expect(getByText('☾ Dark mode')).toBeTruthy();
      expect(getByText('☀ Light mode')).toBeTruthy();
    });

    triggerLynxInput(findInputByPlaceholder(container, 'Username'), 'hieulm');
    triggerLynxInput(findInputByPlaceholder(container, 'Password'), 'secret123');
    fireEvent.tap(getAllByText('Sign In')[0]);

    await waitFor(() => {
      expect(getByText('Hiếu Lương Minh')).toBeTruthy();
      expect(getByText('@hieulm')).toBeTruthy();
      expect(getByText('About & System Status')).toBeTruthy();
      const chatBadge = container.querySelector('.bottom-tab-badge');
      expect(chatBadge).not.toBeNull();
      expect(chatBadge?.textContent).toBe('3');
    });

    // 5. ProfileScreen opens AboutScreen via "About & System Status" and About has no duplicate account card
    fireEvent.tap(getByText('About & System Status'));
    await waitFor(() => {
      expect(getByText('Welcome to our Blog!')).toBeTruthy();
      expect(getByText('← Back')).toBeTruthy();
      expect(getByText('Online')).toBeTruthy();
      expect(queryByText('Account Info')).toBeNull();
    });

    // 6. Navigate to Chat tab -> root list shows HeaderBar + BottomTabBar and NO redundant ← Back
    fireEvent.tap(getByText('Chat'));
    await waitFor(() => {
      expect(getByText('Cộng đồng CNC Tech')).toBeTruthy();
      expect(container.querySelector('.header-bar')).not.toBeNull();
      expect(container.querySelector('.bottom-tab-bar')).not.toBeNull();
      expect(queryByText('← Back')).toBeNull();
    });

    // 7. Open active chat thread -> hides BOTH HeaderBar and BottomTabBar cleanly!
    fireEvent.tap(getByText('Cộng đồng CNC Tech'));
    await waitFor(() => {
      expect(getByText('Hello thread!')).toBeTruthy();
      expect(getByText('← Chats')).toBeTruthy();
      expect(container.querySelector('.header-bar')).toBeNull();
      expect(container.querySelector('.bottom-tab-bar')).toBeNull();
    });

    // 8. Return to conversation list -> restores HeaderBar and BottomTabBar
    fireEvent.tap(getByText('← Chats'));
    await waitFor(() => {
      expect(getByText('+ New Group')).toBeTruthy();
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
      <AppProvider initialRoute={{ name: 'home' }}>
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
});
