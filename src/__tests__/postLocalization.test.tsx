import '@testing-library/jest-dom/vitest';
import { useEffect } from '@lynx-js/react';
import { act, createEvent, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { normalizePost, setApiBaseUrl, setAuthToken } from '../api/client';
import { ExternalShareSheet } from '../components/ExternalShareSheet';
import { ForwardPostSheet } from '../components/ForwardPostSheet';
import { PostCard } from '../components/PostCard';
import { ProfileScreen } from '../screens/AuthScreens';
import { HomeScreen } from '../screens/HomeScreen';
import { NewPostScreen } from '../screens/NewPostAndAboutScreens';
import { PostDetailScreen } from '../screens/PostDetailScreen';
import { AppProvider, useApp } from '../store/AppContext';
import type { IPostItem, IUserProfile, LanguageCode } from '../types/models';
import {
  formatPostLocalesIndicator,
  resolveLocalizedPost,
} from '../utils/postLocalization';
import { buildMobileSharePlatforms, buildNativeSharePayload } from '../utils/socialShare';

const MOCK_USER_UUID = '550e8400-e29b-41d4-a716-446655440007';
const MULTI_POST_UUID = '550e8400-e29b-41d4-a716-446655440777';
const VI_ONLY_POST_UUID = '550e8400-e29b-41d4-a716-446655440778';

const MULTILINGUAL_POST: IPostItem = {
  id: MULTI_POST_UUID,
  _id: MULTI_POST_UUID,
  user_id: MOCK_USER_UUID,
  title: 'Kiến trúc Rust Axum',
  description: 'Xây dựng API tốc độ cao với Rust.',
  content: '<h2>Giới thiệu</h2><p>Nội dung tiếng Việt đầy đủ.</p>',
  defaultLocale: 'vi',
  availableLocales: ['vi', 'en', 'ja'],
  translations: {
    vi: {
      title: 'Kiến trúc Rust Axum',
      description: 'Xây dựng API tốc độ cao với Rust.',
      content: '<h2>Giới thiệu</h2><p>Nội dung tiếng Việt đầy đủ.</p>',
    },
    en: {
      title: 'Rust Axum Architecture',
      description: 'Building high-throughput APIs in Rust.',
      content: '<h2>Overview</h2><p>Full English article body.</p>',
    },
    ja: {
      title: 'Rust Axum アーキテクチャ',
      description: 'Rust で高速 API を構築する設計ガイド。',
      content: '<h2>概要</h2><p>日本語の完全な本文です。</p>',
    },
  },
  image: 'https://example.com/multi-cover.png',
  categories: ['Rust', 'Backend'],
  slug: 'rust-axum-architecture',
  createdAt: '2026-12-10T10:00:00.000Z',
  isOwner: true,
  canEdit: true,
};

const VI_ONLY_POST: IPostItem = {
  id: VI_ONLY_POST_UUID,
  _id: VI_ONLY_POST_UUID,
  user_id: MOCK_USER_UUID,
  title: 'Ghi chú tiếng Việt duy nhất',
  description: 'Bài viết chỉ có bản tiếng Việt.',
  content: '<p>Nội dung gốc bằng tiếng Việt.</p>',
  defaultLocale: 'vi',
  availableLocales: ['vi'],
  translations: {
    vi: {
      title: 'Ghi chú tiếng Việt duy nhất',
      description: 'Bài viết chỉ có bản tiếng Việt.',
      content: '<p>Nội dung gốc bằng tiếng Việt.</p>',
    },
  },
  image: 'https://example.com/vi-only.png',
  categories: ['Notes'],
  slug: 'ghi-chu-tieng-viet',
  createdAt: '2026-12-08T10:00:00.000Z',
};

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

describe('Post localization utilities & normalizePost', () => {
  it('resolves exact locale, falls back by priority (locale -> defaultLocale -> vi -> en -> ja -> top-level), and flags isFallback', () => {
    const vi = resolveLocalizedPost(MULTILINGUAL_POST, 'vi');
    expect(vi.title).toBe('Kiến trúc Rust Axum');
    expect(vi.description).toBe('Xây dựng API tốc độ cao với Rust.');
    expect(vi.content).toContain('Nội dung tiếng Việt');
    expect(vi.resolvedLocale).toBe('vi');
    expect(vi.isFallback).toBe(false);
    expect(vi.availableLocales).toEqual(['vi', 'en', 'ja']);
    expect(formatPostLocalesIndicator(vi.availableLocales)).toBe('VI · EN · JA');

    const en = resolveLocalizedPost(MULTILINGUAL_POST, 'en');
    expect(en.title).toBe('Rust Axum Architecture');
    expect(en.description).toBe('Building high-throughput APIs in Rust.');
    expect(en.content).toContain('Full English article body.');
    expect(en.resolvedLocale).toBe('en');
    expect(en.isFallback).toBe(false);

    const ja = resolveLocalizedPost(MULTILINGUAL_POST, 'ja');
    expect(ja.title).toBe('Rust Axum アーキテクチャ');
    expect(ja.description).toBe('Rust で高速 API を構築する設計ガイド。');
    expect(ja.content).toContain('日本語の完全な本文です。');
    expect(ja.resolvedLocale).toBe('ja');
    expect(ja.isFallback).toBe(false);

    // Fallback to defaultLocale ('en') when requested locale ('ja') is missing
    const enDefaultPost: IPostItem = {
      ...VI_ONLY_POST,
      defaultLocale: 'en',
      availableLocales: ['en'],
      translations: {
        en: {
          title: 'English Default Title',
          description: 'English Default Description',
          content: '<p>English Default Body</p>',
        },
      },
    };
    const jaFallback = resolveLocalizedPost(enDefaultPost, 'ja');
    expect(jaFallback.title).toBe('English Default Title');
    expect(jaFallback.resolvedLocale).toBe('en');
    expect(jaFallback.isFallback).toBe(true);

    // Fallback to vi -> en -> ja when defaultLocale translation is absent
    const jaOnlyTranslationPost: IPostItem = {
      ...VI_ONLY_POST,
      defaultLocale: 'vi',
      availableLocales: ['ja'],
      translations: {
        ja: {
          title: '日本語のみ',
          description: '日本語概要',
          content: '<p>日本語本文</p>',
        },
      },
    };
    const enToJa = resolveLocalizedPost(jaOnlyTranslationPost, 'en');
    expect(enToJa.title).toBe('日本語のみ');
    expect(enToJa.resolvedLocale).toBe('ja');
    expect(enToJa.isFallback).toBe(true);

    // Legacy post with no translations falls back to top-level fields without spurious fallback flag
    const legacyPost: IPostItem = {
      id: 'legacy-1',
      _id: 'legacy-1',
      title: 'Legacy Post Title',
      description: 'Legacy Post Desc',
      content: '<p>Legacy Body</p>',
      image: '',
      categories: ['Legacy'],
      slug: 'legacy-post',
      createdAt: '2025-01-01T00:00:00.000Z',
    };
    const resolvedLegacy = resolveLocalizedPost(legacyPost, 'en');
    expect(resolvedLegacy.title).toBe('Legacy Post Title');
    expect(resolvedLegacy.description).toBe('Legacy Post Desc');
    expect(resolvedLegacy.content).toBe('<p>Legacy Body</p>');
    expect(resolvedLegacy.isFallback).toBe(false);
    expect(resolvedLegacy.availableLocales).toEqual([]);
  });

  it('normalizePost preserves defaultLocale, availableLocales, and translations cleanly', () => {
    const normalized = normalizePost({
      id: MULTI_POST_UUID,
      title: MULTILINGUAL_POST.title,
      description: MULTILINGUAL_POST.description,
      content: MULTILINGUAL_POST.content,
      defaultLocale: 'vi',
      availableLocales: ['vi', 'en', 'ja'],
      translations: {
        vi: { title: 'Tiêu đề VI', description: 'Mô tả VI' },
        en: { title: 'Title EN', description: 'Desc EN', content: '<p>Body EN</p>' },
      },
      categories: ['Rust'],
      slug: 'rust-axum-architecture',
      createdAt: '2026-12-10T10:00:00.000Z',
    });

    expect(normalized.defaultLocale).toBe('vi');
    expect(normalized.availableLocales).toEqual(['vi', 'en', 'ja']);
    expect(normalized.translations).toEqual({
      vi: { title: 'Tiêu đề VI', description: 'Mô tả VI' },
      en: { title: 'Title EN', description: 'Desc EN', content: '<p>Body EN</p>' },
    });
  });

  it('socialShare helpers use localized title and description when locale is passed', () => {
    const enPayload = buildNativeSharePayload(MULTILINGUAL_POST, 'en');
    expect(enPayload.title).toBe('Rust Axum Architecture');
    expect(enPayload.text).toContain('Building high-throughput APIs in Rust.');

    const jaPayload = buildNativeSharePayload(MULTILINGUAL_POST, 'ja');
    expect(jaPayload.title).toBe('Rust Axum アーキテクチャ');
    expect(jaPayload.text).toContain('Rust で高速 API を構築する設計ガイド。');

    const jaPlatforms = buildMobileSharePlatforms(MULTILINGUAL_POST, 'ja');
    expect(jaPlatforms[0].url).toContain(encodeURIComponent('Rust Axum アーキテクチャ'));
  });
});

describe('Multilingual blog post UI rendering & NewPostScreen tabs', () => {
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

  it('PostCard immediately switches displayed title and description when app locale changes vi -> en -> ja', async () => {
    let switchLocale: ((next: LanguageCode) => void) | null = null;

    function LocaleCardHarness() {
      const { setLocale } = useApp();
      switchLocale = setLocale;
      return <PostCard post={MULTILINGUAL_POST} variant="featured" />;
    }

    const { getByText, queryByText } = render(
      <AppProvider initialLocale="vi">
        <LocaleCardHarness />
      </AppProvider>,
    );

    expect(getByText('Kiến trúc Rust Axum')).toBeTruthy();
    expect(getByText('Xây dựng API tốc độ cao với Rust.')).toBeTruthy();

    act(() => {
      switchLocale?.('en');
    });
    await waitFor(() => {
      expect(getByText('Rust Axum Architecture')).toBeTruthy();
      expect(getByText('Building high-throughput APIs in Rust.')).toBeTruthy();
      expect(queryByText('Kiến trúc Rust Axum')).toBeNull();
    });

    act(() => {
      switchLocale?.('ja');
    });
    await waitFor(() => {
      expect(getByText('Rust Axum アーキテクチャ')).toBeTruthy();
      expect(getByText('Rust で高速 API を構築する設計ガイド。')).toBeTruthy();
    });
  });

  it('HomeScreen search matches localized title/description as well as fallback title/description', async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/posts?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              posts: [MULTILINGUAL_POST, VI_ONLY_POST],
              totalPosts: 2,
              totalPage: 1,
              currentPage: 1,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/categories/')) {
        return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }));
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const { container, getByText, queryByText } = render(
      <AppProvider initialLocale="ja" initialRoute={{ name: 'home' }}>
        <HomeScreen />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Rust Axum アーキテクチャ')).toBeTruthy();
      expect(getByText('Ghi chú tiếng Việt duy nhất')).toBeTruthy();
    });

    // Search using Japanese localized description keyword
    const searchInput = findInputByPlaceholder(container, '記事を検索...');
    triggerLynxInput(searchInput, '高速 API');
    await waitFor(() => {
      expect(getByText('Rust Axum アーキテクチャ')).toBeTruthy();
      expect(queryByText('Ghi chú tiếng Việt duy nhất')).toBeNull();
    });

    // Search using fallback Vietnamese top-level title keyword while app locale is 'ja'
    triggerLynxInput(searchInput, 'Kiến trúc Rust');
    await waitFor(() => {
      expect(getByText('Rust Axum アーキテクチャ')).toBeTruthy();
    });
  });

  it('PostDetailScreen renders inline VI | EN | JA pill switcher, switches article body live, and shows fallback notice when locale is unavailable', async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/posts/rust-axum-architecture/comments')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              postId: MULTI_POST_UUID,
              postSlug: 'rust-axum-architecture',
              totalCount: 0,
              comments: [],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/posts/rust-axum-architecture')) {
        return Promise.resolve(new Response(JSON.stringify(MULTILINGUAL_POST), { status: 200 }));
      }
      if (url.includes('/api/posts/ghi-chu-tieng-viet/comments')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              postId: VI_ONLY_POST_UUID,
              postSlug: 'ghi-chu-tieng-viet',
              totalCount: 0,
              comments: [],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/posts/ghi-chu-tieng-viet')) {
        return Promise.resolve(new Response(JSON.stringify(VI_ONLY_POST), { status: 200 }));
      }
      if (url.includes('/api/posts?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ posts: [MULTILINGUAL_POST], totalPosts: 1, totalPage: 1, currentPage: 1 }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const multiView = render(
      <AppProvider
        initialLocale="vi"
        initialRoute={{ name: 'post-detail', slugOrTitle: 'rust-axum-architecture' }}
      >
        <PostDetailScreen slugOrTitle="rust-axum-architecture" />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(multiView.getByText('Kiến trúc Rust Axum')).toBeTruthy();
      expect(multiView.getByText('Nội dung tiếng Việt đầy đủ.')).toBeTruthy();
      expect(multiView.getByText('VI')).toBeTruthy();
      expect(multiView.getByText('EN')).toBeTruthy();
      expect(multiView.getByText('JA')).toBeTruthy();
    });

    // Switch inline to English
    fireEvent.tap(multiView.getByText('EN'));
    await waitFor(() => {
      expect(multiView.getByText('Rust Axum Architecture')).toBeTruthy();
      expect(multiView.getByText('Full English article body.')).toBeTruthy();
    });

    // Switch inline to Japanese
    fireEvent.tap(multiView.getByText('JA'));
    await waitFor(() => {
      expect(multiView.getByText('Rust Axum アーキテクチャ')).toBeTruthy();
      expect(multiView.getByText('日本語の完全な本文です。')).toBeTruthy();
    });
    multiView.unmount();

    // Post with only VI translation viewed in EN shows fallback notice and hides pill switcher
    const fallbackView = render(
      <AppProvider
        initialLocale="en"
        initialRoute={{ name: 'post-detail', slugOrTitle: 'ghi-chu-tieng-viet' }}
      >
        <PostDetailScreen slugOrTitle="ghi-chu-tieng-viet" />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(fallbackView.getByText('Ghi chú tiếng Việt duy nhất')).toBeTruthy();
      expect(fallbackView.getByText('Not available in this language yet. Showing Vietnamese.')).toBeTruthy();
      expect(fallbackView.container.querySelector('.post-detail-locale-switcher')).toBeNull();
    });
    fallbackView.unmount();
  });

  it('ProfileScreen My Posts, ExternalShareSheet, and ForwardPostSheet render localized titles, descriptions, and VI · EN · JA indicators', async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/me/posts')) {
        return Promise.resolve(
          new Response(JSON.stringify({ posts: [MULTILINGUAL_POST] }), { status: 200 }),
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
      if (url.includes('/api/chat/users?')) {
        return Promise.resolve(new Response(JSON.stringify({ users: [] }), { status: 200 }));
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const mockUser: IUserProfile = {
      id: MOCK_USER_UUID,
      username: 'hieulm',
      fullName: 'Hiếu Lương Minh',
      email: 'hieulm@cnc.dev',
    };

    let triggerExternalShare: (() => void) | null = null;
    let triggerForwardSheet: (() => void) | null = null;

    function SheetsAndProfileHarness() {
      const { auth, openExternalShare, openForwardPost } = useApp();
      triggerExternalShare = () => openExternalShare(MULTILINGUAL_POST);
      triggerForwardSheet = () => openForwardPost(MULTILINGUAL_POST);
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('multi-jwt', MOCK_USER_UUID, mockUser);
        }
      }, [auth]);
      return (
        <view>
          <ProfileScreen />
          <ExternalShareSheet />
          <ForwardPostSheet />
        </view>
      );
    }

    const { getByText } = render(
      <AppProvider initialLocale="ja" initialRoute={{ name: 'profile' }}>
        <SheetsAndProfileHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('自分の記事')).toBeTruthy();
    });

    fireEvent.tap(getByText('自分の記事'));
    await waitFor(() => {
      expect(getByText('Rust Axum アーキテクチャ')).toBeTruthy();
      expect(getByText('VI · EN · JA')).toBeTruthy();
    });

    // ExternalShareSheet shows localized title & description
    act(() => {
      triggerExternalShare?.();
    });
    await waitFor(() => {
      expect(getByText('記事を共有')).toBeTruthy();
      expect(getByText('Rust で高速 API を構築する設計ガイド。')).toBeTruthy();
    });

    // ForwardPostSheet shows localized title & description
    act(() => {
      triggerForwardSheet?.();
    });
    await waitFor(() => {
      expect(getByText('記事をチャットへ転送')).toBeTruthy();
      expect(getByText('Rust で高速 API を構築する設計ガイド。')).toBeTruthy();
    });
  });

  it('NewPostScreen composes multilingual posts across VI/EN/JA tabs, rejects partial tabs cleanly, and submits defaultLocale + translations', async () => {
    let capturedPayload: Record<string, unknown> | null = null;

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/posts') && init?.method === 'POST') {
        capturedPayload = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              message: 'Post created successfully',
              post: {
                id: MULTI_POST_UUID,
                _id: MULTI_POST_UUID,
                slug: 'multilingual-post',
                createdAt: '2026-12-14T10:00:00.000Z',
                ...capturedPayload,
              },
            }),
            { status: 201 },
          ),
        );
      }
      if (url.includes('/api/categories/')) {
        return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }));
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
      email: 'hieulm@cnc.dev',
    };

    function ComposerHarness() {
      const { auth } = useApp();
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('multi-composer-jwt', MOCK_USER_UUID, mockUser);
        }
      }, [auth]);
      return <NewPostScreen />;
    }

    const { container, getAllByText, getByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'write' }}>
        <ComposerHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Article Languages')).toBeTruthy();
      expect(getByText('0/3 ready')).toBeTruthy();
      expect(getByText('Editing: English')).toBeTruthy();
    });

    // 1. Fill EN tab completely
    triggerLynxInput(findInputByPlaceholder(container, 'Enter a post title...'), 'Hello World EN');
    triggerLynxInput(
      findInputByPlaceholder(container, 'Summarize what readers will learn...'),
      'Summary EN',
    );
    triggerLynxInput(
      findInputByPlaceholder(container, 'https://images.unsplash.com/...'),
      'https://example.com/multi.png',
    );
    triggerLynxInput(
      findInputByPlaceholder(container, 'Type a tag (e.g. Rust, Lynx, Web)...'),
      'Rust',
    );
    fireEvent.tap(getByText('Add'));
    triggerLynxInput(findInputByPlaceholder(container, 'Write your article here...'), 'Body EN');

    await waitFor(() => {
      expect(getByText('1/3 ready')).toBeTruthy();
    });

    // 2. Switch to VI tab, enter ONLY title (partial tab), and attempt Publish -> rejected with localized error!
    fireEvent.tap(getByText('VI'));
    await waitFor(() => {
      expect(getByText('Editing: Vietnamese')).toBeTruthy();
      expect(getByText('Set as default')).toBeTruthy();
    });

    triggerLynxInput(findInputByPlaceholder(container, 'Enter a post title...'), 'Xin chào VI');
    fireEvent.tap(getByText('Publish Post'));

    await waitFor(() => {
      expect(
        getAllByText('Complete title, description, and content for Vietnamese, or clear that tab.')
          .length,
      ).toBeGreaterThanOrEqual(1);
    });
    expect(capturedPayload).toBeNull();

    // 3. Complete VI tab & set VI as default language
    triggerLynxInput(
      findInputByPlaceholder(container, 'Summarize what readers will learn...'),
      'Mô tả VI',
    );
    triggerLynxInput(findInputByPlaceholder(container, 'Write your article here...'), 'Nội dung VI');
    fireEvent.tap(getByText('Set as default'));

    await waitFor(() => {
      expect(getByText('2/3 ready')).toBeTruthy();
    });

    // 4. Publish -> top-level mirrors VI (defaultLocale), and translations includes vi + en
    fireEvent.tap(getByText('Publish Post'));

    await waitFor(() => {
      expect(capturedPayload).toEqual({
        title: 'Xin chào VI',
        description: 'Mô tả VI',
        content: '<p>Nội dung VI</p>',
        image: 'https://example.com/multi.png',
        categories: ['Rust'],
        defaultLocale: 'vi',
        translations: {
          vi: {
            title: 'Xin chào VI',
            description: 'Mô tả VI',
            content: '<p>Nội dung VI</p>',
          },
          en: {
            title: 'Hello World EN',
            description: 'Summary EN',
            content: '<p>Body EN</p>',
          },
        },
      });
    });
  });

  it('NewPostScreen edit mode pre-fills all existing language tabs and preserves them when editing one locale', async () => {
    let capturedPutBody: Record<string, unknown> | null = null;

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes(`/api/posts/${MULTI_POST_UUID}`) && init?.method === 'PUT') {
        capturedPutBody = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              message: 'Updated',
              post: { ...MULTILINGUAL_POST, ...capturedPutBody },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/posts/${MULTI_POST_UUID}`)) {
        return Promise.resolve(new Response(JSON.stringify(MULTILINGUAL_POST), { status: 200 }));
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
      email: 'hieulm@cnc.dev',
    };

    function EditMultiHarness() {
      const { auth } = useApp();
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('multi-edit-jwt', MOCK_USER_UUID, mockUser);
        }
      }, [auth]);
      return <NewPostScreen editingSlugOrId={MULTI_POST_UUID} initialPost={MULTILINGUAL_POST} />;
    }

    const { container, getByText } = render(
      <AppProvider
        initialLocale="en"
        initialRoute={{ name: 'edit-post', slugOrId: MULTI_POST_UUID, initialPost: MULTILINGUAL_POST }}
      >
        <EditMultiHarness />
      </AppProvider>,
    );

    // Starts on EN tab because appLocale === 'en' and EN translation exists; 3/3 ready
    await waitFor(() => {
      expect(getByText('3/3 ready')).toBeTruthy();
      expect(findInputByPlaceholder(container, 'Enter a post title...').getAttribute('value')).toBe(
        'Rust Axum Architecture',
      );
    });

    // Update EN title only, then save -> VI & JA translations remain intact, defaultLocale stays 'vi'
    triggerLynxInput(
      findInputByPlaceholder(container, 'Enter a post title...'),
      'Rust Axum Architecture v2',
    );
    fireEvent.tap(getByText('Save Changes'));

    await waitFor(() => {
      expect(capturedPutBody).not.toBeNull();
      expect(capturedPutBody?.defaultLocale).toBe('vi');
      expect(capturedPutBody?.title).toBe('Kiến trúc Rust Axum');
      const translations = capturedPutBody?.translations as Record<string, { title: string }>;
      expect(translations.vi.title).toBe('Kiến trúc Rust Axum');
      expect(translations.en.title).toBe('Rust Axum Architecture v2');
      expect(translations.ja.title).toBe('Rust Axum アーキテクチャ');
    });
  });
});
