import '@testing-library/jest-dom/vitest';
import { useEffect } from '@lynx-js/react';
import { act, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError, deletePost, setApiBaseUrl, setAuthToken } from '../api/client';
import { ProfileScreen } from '../screens/AuthScreens';
import { NewPostScreen } from '../screens/NewPostAndAboutScreens';
import { PostDetailScreen } from '../screens/PostDetailScreen';
import { AppProvider, useApp } from '../store/AppContext';
import type { IPostItem, IUserProfile, ScreenRoute } from '../types/models';

const OWNER_UUID = '550e8400-e29b-41d4-a716-446655440007';
const OTHER_UUID = '550e8400-e29b-41d4-a716-446655440099';
const POST_UUID = '550e8400-e29b-41d4-a716-446655440501';
const SECOND_POST_UUID = '550e8400-e29b-41d4-a716-446655440502';

const OWNER_USER: IUserProfile = {
  id: OWNER_UUID,
  username: 'hieulm',
  fullName: 'Hiếu Lương Minh',
  email: 'hieulm@codeandcafe.com',
};

const OTHER_USER: IUserProfile = {
  id: OTHER_UUID,
  username: 'nguyen',
  fullName: 'Nguyễn Đắc Khôi Nguyên',
  email: 'nguyen@codeandcafe.com',
};

const OWNED_POST: IPostItem = {
  id: POST_UUID,
  _id: POST_UUID,
  user_id: OWNER_UUID,
  title: 'Rust Axum Ownership Deep Dive',
  description: 'How ownership works in backend services.',
  content: '<p>Rust keeps memory safe without a GC.</p>',
  image: 'https://example.com/rust.png',
  categories: ['Rust', 'Backend'],
  slug: 'rust-axum-ownership-deep-dive',
  createdAt: '2026-12-10T09:00:00.000Z',
  author: 'hieulm',
  authorProfile: {
    id: OWNER_UUID,
    username: 'hieulm',
    fullName: 'Hiếu Lương Minh',
    avatarUrl: '',
  },
  isOwner: true,
  canEdit: true,
};

const SECOND_OWNED_POST: IPostItem = {
  id: SECOND_POST_UUID,
  _id: SECOND_POST_UUID,
  user_id: OWNER_UUID,
  title: 'ReactLynx Liquid Glass Patterns',
  description: 'Borderless cards and tactile controls.',
  content: '<p>Two-layer discipline in mobile UI.</p>',
  image: 'https://example.com/lynx.png',
  categories: ['Lynx', 'Design'],
  slug: 'reactlynx-liquid-glass-patterns',
  createdAt: '2026-12-11T09:00:00.000Z',
  author: 'hieulm',
  authorProfile: {
    id: OWNER_UUID,
    username: 'hieulm',
    fullName: 'Hiếu Lương Minh',
    avatarUrl: '',
  },
  isOwner: true,
  canEdit: true,
};

describe('Owner-only Delete Post (API, PostDetailScreen, EditPost, ProfileScreen)', () => {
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

  it('deletePost sends DELETE /api/posts/:slug with Bearer token and parses response payload', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          message: 'Post deleted successfully',
          deleted: true,
          postId: POST_UUID,
          slug: OWNED_POST.slug,
        }),
        { status: 200 },
      ),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await deletePost(OWNED_POST.slug, 'owner-jwt-token');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(calledUrl).toBe(`http://localhost:3001/api/posts/${OWNED_POST.slug}`);
    expect(init.method).toBe('DELETE');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer owner-jwt-token');
    expect(result).toEqual({
      message: 'Post deleted successfully',
      deleted: true,
      postId: POST_UUID,
      slug: OWNED_POST.slug,
    });

    // Propagates ApiError on forbidden responses
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ message: 'Forbidden: only the post owner can delete' }), {
          status: 403,
        }),
      ) as unknown as typeof fetch;

    await expect(deletePost(OWNED_POST.slug, 'other-jwt-token')).rejects.toThrow(ApiError);
  });

  it('PostDetailScreen shows Delete ONLY for owner, hides for non-owner, cancels cleanly, and deletes + navigates home with clean history on confirm', async () => {
    const deleteCalls: Array<{ url: string; authHeader?: string }> = [];

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE' && url.includes(`/api/posts/${OWNED_POST.slug}`)) {
        deleteCalls.push({
          url,
          authHeader: (init.headers as Record<string, string>)?.Authorization,
        });
        return Promise.resolve(
          new Response(
            JSON.stringify({
              message: 'Post deleted successfully',
              deleted: true,
              postId: POST_UUID,
              slug: OWNED_POST.slug,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/posts/${OWNED_POST.slug}`)) {
        return Promise.resolve(new Response(JSON.stringify(OWNED_POST), { status: 200 }));
      }
      if (url.includes('/api/comments/')) {
        return Promise.resolve(new Response(JSON.stringify({ comments: [] }), { status: 200 }));
      }
      if (url.includes('/api/posts?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ posts: [OWNED_POST], totalPosts: 1, totalPage: 1, currentPage: 1 }),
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

    // 1. Non-owner does NOT see Delete button
    function NonOwnerHarness() {
      const { auth } = useApp();
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('other-jwt-token', OTHER_UUID, OTHER_USER);
        }
      }, [auth]);
      return <PostDetailScreen slugOrTitle={OWNED_POST.slug} initialPost={OWNED_POST} />;
    }

    const nonOwnerView = render(
      <AppProvider
        initialLocale="en"
        initialRoute={{ name: 'post-detail', slugOrTitle: OWNED_POST.slug, initialPost: OWNED_POST }}
      >
        <NonOwnerHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(nonOwnerView.getByText(OWNED_POST.title)).toBeTruthy();
      expect(nonOwnerView.getByText('DM Author')).toBeTruthy();
    });
    expect(nonOwnerView.container.querySelector('.post-detail-share-btn--delete')).toBeNull();
    expect(nonOwnerView.queryByText('Edit Post')).toBeNull();
    nonOwnerView.unmount();

    // 2. Owner sees Delete button -> cancels cleanly -> confirms delete -> navigates home with canGoBack=false
    let observedRoute: ScreenRoute = { name: 'home' };
    let observedCanGoBack = true;
    let observedPostsVersion = 0;
    let triggerGoBack: (() => void) | null = null;
    let openOwnedPost: (() => void) | null = null;

    function OwnerHarness() {
      const { auth, route, canGoBack, postsVersion, openPost, goBack } = useApp();
      observedRoute = route;
      observedCanGoBack = canGoBack;
      observedPostsVersion = postsVersion;
      triggerGoBack = goBack;
      openOwnedPost = () => openPost(OWNED_POST.slug, OWNED_POST);

      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('owner-jwt-token', OWNER_UUID, OWNER_USER);
        }
      }, [auth]);

      return route.name === 'post-detail' ? (
        <PostDetailScreen slugOrTitle={route.slugOrTitle} initialPost={route.initialPost} />
      ) : (
        <text>Home Screen Active</text>
      );
    }

    const ownerView = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'home' }}>
        <OwnerHarness />
      </AppProvider>,
    );

    // Navigate from home -> post-detail so stack has [home, post-detail]
    act(() => {
      openOwnedPost?.();
    });

    await waitFor(() => {
      expect(observedRoute.name).toBe('post-detail');
      expect(observedCanGoBack).toBe(true);
      expect(ownerView.container.querySelector('.post-detail-share-btn--delete')).not.toBeNull();
    });

    const versionBeforeDelete = observedPostsVersion;

    // Tap Delete pill -> opens confirmation sheet
    fireEvent.tap(ownerView.container.querySelector('.post-detail-share-btn--delete')!);
    await waitFor(() => {
      expect(ownerView.getByText('Delete this post?')).toBeTruthy();
      expect(ownerView.getByText('Delete Post')).toBeTruthy();
    });

    // Tap Cancel -> closes sheet without calling DELETE
    fireEvent.tap(ownerView.container.querySelector('.delete-post-sheet-cancel')!);
    await waitFor(() => {
      expect(ownerView.queryByText('Delete this post?')).toBeNull();
    });
    expect(deleteCalls).toHaveLength(0);

    // Re-open and confirm deletion
    fireEvent.tap(ownerView.container.querySelector('.post-detail-share-btn--delete')!);
    await waitFor(() => {
      expect(ownerView.container.querySelector('.delete-post-sheet-confirm')).not.toBeNull();
    });

    fireEvent.tap(ownerView.container.querySelector('.delete-post-sheet-confirm')!);

    await waitFor(() => {
      expect(deleteCalls).toHaveLength(1);
      expect(deleteCalls[0].authHeader).toBe('Bearer owner-jwt-token');
      expect(observedRoute.name).toBe('home');
      expect(observedCanGoBack).toBe(false);
      expect(observedPostsVersion).toBe(versionBeforeDelete + 1);
      expect(ownerView.getByText('Home Screen Active')).toBeTruthy();
    });

    // Pressing Back must never return to the deleted post
    act(() => {
      triggerGoBack?.();
    });
    expect(observedRoute.name).toBe('home');
    expect(observedCanGoBack).toBe(false);
    ownerView.unmount();
  });

  it('NewPostScreen in edit-post mode supports owner Delete Post confirmation and navigates home cleanly', async () => {
    let deleteCount = 0;

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE' && url.includes(`/api/posts/${OWNED_POST.slug}`)) {
        deleteCount += 1;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              message: 'Post deleted successfully',
              deleted: true,
              postId: POST_UUID,
              slug: OWNED_POST.slug,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/posts/${POST_UUID}`) || url.includes(`/api/posts/${OWNED_POST.slug}`)) {
        return Promise.resolve(new Response(JSON.stringify(OWNED_POST), { status: 200 }));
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

    let observedRoute: ScreenRoute = { name: 'edit-post', slugOrId: POST_UUID };
    let observedCanGoBack = true;

    function EditPostHarness() {
      const { auth, route, canGoBack } = useApp();
      observedRoute = route;
      observedCanGoBack = canGoBack;
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('owner-jwt-token', OWNER_UUID, OWNER_USER);
        }
      }, [auth]);
      return route.name === 'edit-post' ? (
        <NewPostScreen editingSlugOrId={route.slugOrId} initialPost={route.initialPost} />
      ) : (
        <text>Returned Home After Delete</text>
      );
    }

    const view = render(
      <AppProvider
        initialLocale="en"
        initialRoute={{ name: 'edit-post', slugOrId: POST_UUID, initialPost: OWNED_POST }}
      >
        <EditPostHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(view.container.querySelector('.compose-delete-btn')).not.toBeNull();
    });

    fireEvent.tap(view.container.querySelector('.compose-delete-btn')!);
    await waitFor(() => {
      expect(view.getByText('Delete this post?')).toBeTruthy();
    });

    fireEvent.tap(view.container.querySelector('.delete-post-sheet-confirm')!);
    await waitFor(() => {
      expect(deleteCount).toBe(1);
      expect(observedRoute.name).toBe('home');
      expect(observedCanGoBack).toBe(false);
      expect(view.getByText('Returned Home After Delete')).toBeTruthy();
    });
    view.unmount();
  });

  it('ProfileScreen My Posts row Delete confirmation removes the deleted post and bumps postsVersion without navigating away', async () => {
    let serverPosts: IPostItem[] = [OWNED_POST, SECOND_OWNED_POST];
    const deleteCalls: Array<{ url: string; authHeader?: string }> = [];

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE' && url.includes('/api/posts/')) {
        deleteCalls.push({
          url,
          authHeader: (init.headers as Record<string, string>)?.Authorization,
        });
        serverPosts = serverPosts.filter((p) => !url.endsWith(`/${p.slug}`) && !url.endsWith(`/${p.id}`));
        return Promise.resolve(
          new Response(
            JSON.stringify({
              message: 'Post deleted successfully',
              deleted: true,
              postId: POST_UUID,
              slug: OWNED_POST.slug,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/me/posts')) {
        return Promise.resolve(new Response(JSON.stringify({ posts: serverPosts }), { status: 200 }));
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

    let observedPostsVersion = 0;
    let observedRoute: ScreenRoute = { name: 'profile' };

    function ProfileHarness() {
      const { auth, postsVersion, route } = useApp();
      observedPostsVersion = postsVersion;
      observedRoute = route;
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('profile-jwt-token', OWNER_UUID, OWNER_USER);
        }
      }, [auth]);
      return <ProfileScreen />;
    }

    const view = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'profile' }}>
        <ProfileHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(view.container.querySelector('.profile-posts-count-text')?.textContent).toBe('2');
    });

    // Expand My Posts
    fireEvent.tap(view.getByText('My Posts'));
    await waitFor(() => {
      expect(view.getByText(OWNED_POST.title)).toBeTruthy();
      expect(view.getByText(SECOND_OWNED_POST.title)).toBeTruthy();
    });

    const deleteButtons = view.container.querySelectorAll('.profile-post-delete-btn');
    expect(deleteButtons.length).toBe(2);

    const versionBefore = observedPostsVersion;

    // Tap Delete pill via catchEvent (must NOT navigate to post-detail)
    fireEvent.tap(deleteButtons[0], { eventType: 'catchEvent' });

    await waitFor(() => {
      expect(view.getByText('Delete this post?')).toBeTruthy();
    });
    expect(observedRoute.name).toBe('profile');

    // Confirm deletion
    fireEvent.tap(view.container.querySelector('.delete-post-sheet-confirm')!);

    await waitFor(() => {
      expect(deleteCalls).toHaveLength(1);
      expect(deleteCalls[0].url).toBe(`http://localhost:3001/api/posts/${OWNED_POST.slug}`);
      expect(deleteCalls[0].authHeader).toBe('Bearer profile-jwt-token');
      expect(view.queryByText(OWNED_POST.title)).toBeNull();
      expect(view.getByText(SECOND_OWNED_POST.title)).toBeTruthy();
      expect(view.container.querySelector('.profile-posts-count-text')?.textContent).toBe('1');
      expect(observedPostsVersion).toBe(versionBefore + 1);
      expect(observedRoute.name).toBe('profile');
    });
    view.unmount();
  });

  it('DeletePostSheet displays inline API error on failure and closes on androidBack event', async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE' && url.includes(`/api/posts/${OWNED_POST.slug}`)) {
        return Promise.resolve(
          new Response(JSON.stringify({ message: 'Forbidden: post belongs to another author' }), {
            status: 403,
          }),
        );
      }
      if (url.includes(`/api/posts/${OWNED_POST.slug}`)) {
        return Promise.resolve(new Response(JSON.stringify(OWNED_POST), { status: 200 }));
      }
      if (url.includes('/api/comments/')) {
        return Promise.resolve(new Response(JSON.stringify({ comments: [] }), { status: 200 }));
      }
      if (url.includes('/api/posts?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ posts: [OWNED_POST], totalPosts: 1, totalPage: 1, currentPage: 1 }),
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

    const lynxObj = (globalThis as unknown as {
      lynx?: {
        getJSModule?: (name: string) => { emit?: (evt: string, data?: unknown) => void };
      };
    }).lynx;
    const emitter = lynxObj?.getJSModule?.('GlobalEventEmitter');

    let observedRoute: ScreenRoute = { name: 'post-detail', slugOrTitle: OWNED_POST.slug };

    function ErrorAndBackHarness() {
      const { auth, route } = useApp();
      observedRoute = route;
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('owner-jwt-token', OWNER_UUID, OWNER_USER);
        }
      }, [auth]);
      return <PostDetailScreen slugOrTitle={OWNED_POST.slug} initialPost={OWNED_POST} />;
    }

    const view = render(
      <AppProvider
        initialLocale="en"
        initialRoute={{ name: 'post-detail', slugOrTitle: OWNED_POST.slug, initialPost: OWNED_POST }}
      >
        <ErrorAndBackHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(view.container.querySelector('.post-detail-share-btn--delete')).not.toBeNull();
    });

    fireEvent.tap(view.container.querySelector('.post-detail-share-btn--delete')!);
    await waitFor(() => {
      expect(view.container.querySelector('.delete-post-sheet-confirm')).not.toBeNull();
    });

    // Confirm -> server 403 -> sheet stays open with inline error message
    fireEvent.tap(view.container.querySelector('.delete-post-sheet-confirm')!);
    await waitFor(() => {
      expect(view.getByText('Forbidden: post belongs to another author')).toBeTruthy();
      expect(view.getByText('Delete this post?')).toBeTruthy();
    });
    expect(observedRoute.name).toBe('post-detail');

    // Hardware Android back dismisses DeletePostSheet without popping route
    if (emitter?.emit) {
      act(() => {
        emitter.emit?.('androidBack');
      });
      await waitFor(() => {
        expect(view.queryByText('Delete this post?')).toBeNull();
      });
      expect(observedRoute.name).toBe('post-detail');
    }

    view.unmount();
  });
});
