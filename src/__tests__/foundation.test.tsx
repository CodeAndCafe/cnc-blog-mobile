import '@testing-library/jest-dom/vitest';
import { fireEvent, render } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ApiError,
  canEditPost,
  createPost,
  getApiBaseUrl,
  getCategories,
  getMyPosts,
  getPostDetail,
  getPosts,
  getProfile,
  normalizePost,
  setApiBaseUrl,
  setAuthToken,
  updatePost,
} from '../api/client';
import {
  CATEGORY_TAG_DARK_INK_PALETTE,
  CATEGORY_TAG_LIGHT_INK_PALETTE,
  CATEGORY_TAG_PALETTE,
  CategoryTag,
  getCategoryColor,
} from '../components/CategoryTag';
import {
  HtmlRichContent,
  decodeHtmlEntities,
  parseHtmlBlocks,
} from '../components/HtmlRichContent';
import { getNextLocale, translate } from '../i18n';
import { AppProvider, useApp } from '../store/AppContext';

describe('HtmlRichContent parser & renderer', () => {
  it('decodes named, decimal, and hex HTML entities including Vietnamese & emoji', () => {
    const raw =
      'C&amp;C &lt;Blog&gt; &quot;Rust&quot; &#39;Lynx&#39; &mdash; Ti&#7871;ng Vi&#7879;t &#x1F427;';
    expect(decodeHtmlEntities(raw)).toBe('C&C <Blog> "Rust" \'Lynx\' — Tiếng Việt 🐧');
  });

  it('parses headings h1-h6, paragraphs, blockquotes, code blocks, lists, images, and dividers', () => {
    const html = [
      '<h1>Học Lập Trình Rust Cơ Bản</h1>',
      '<h3>Mục lục</h3>',
      '<h6>Ghi chú nhỏ</h6>',
      '<p>Chào mừng bạn đến với <strong>CNC Blog</strong>.<br/>Dòng thứ hai.</p>',
      '<blockquote>&ldquo;Code can&#39;t lie, comments can&rdquo;</blockquote>',
      '<pre><code>fn main() {\n  println!("Xin chào");\n}</code></pre>',
      '<ul><li>Nhanh &amp; an toàn</li><li>Không có GC</li></ul>',
      '<ol><li>Cài đặt</li><li>Biên dịch</li></ol>',
      '<p>Ảnh minh họa:<img src="https://example.com/rust.png" alt="Rust Logo" /></p>',
      '<hr />',
    ].join('');

    const blocks = parseHtmlBlocks(html);
    expect(blocks).toEqual([
      { type: 'heading', level: 1, text: 'Học Lập Trình Rust Cơ Bản' },
      { type: 'heading', level: 3, text: 'Mục lục' },
      { type: 'heading', level: 6, text: 'Ghi chú nhỏ' },
      { type: 'paragraph', text: 'Chào mừng bạn đến với CNC Blog.\nDòng thứ hai.' },
      { type: 'blockquote', text: '“Code can\'t lie, comments can”' },
      { type: 'code', text: 'fn main() {\n  println!("Xin chào");\n}' },
      { type: 'list', ordered: false, items: ['Nhanh & an toàn', 'Không có GC'] },
      { type: 'list', ordered: true, items: ['Cài đặt', 'Biên dịch'] },
      { type: 'paragraph', text: 'Ảnh minh họa:' },
      { type: 'image', src: 'https://example.com/rust.png', alt: 'Rust Logo' },
      { type: 'divider' },
    ]);
  });

  it('splits plain text without HTML tags into paragraph blocks and ignores script/style tags', () => {
    expect(parseHtmlBlocks('First paragraph\n\nSecond paragraph')).toEqual([
      { type: 'paragraph', text: 'First paragraph' },
      { type: 'paragraph', text: 'Second paragraph' },
    ]);

    expect(
      parseHtmlBlocks('<style>.a{color:red}</style><script>alert(1)</script><p>Safe text</p>'),
    ).toEqual([{ type: 'paragraph', text: 'Safe text' }]);
    expect(parseHtmlBlocks('   ')).toEqual([]);
  });

  it('renders native Lynx elements for parsed HTML blocks', () => {
    const { getByText } = render(
      <HtmlRichContent
        html="<h2>Xin chào Lynx</h2><p>Nội dung tiếng Việt</p><ul><li>Mục một</li></ul>"
      />,
    );
    expect(getByText('Xin chào Lynx')).toBeTruthy();
    expect(getByText('Nội dung tiếng Việt')).toBeTruthy();
    expect(getByText('Mục một')).toBeTruthy();
  });
});

describe('CategoryTag determinism & rendering', () => {
  it('maps category names deterministically into the 8-color CNC Blog palette', () => {
    const samples = ['Rust', 'Lynx', 'TypeScript', 'Frontend', 'Backend', 'DevOps', 'Tiếng Việt'];
    for (const label of samples) {
      const first = getCategoryColor(label);
      const second = getCategoryColor(label);
      expect(first).toBe(second);
      expect(CATEGORY_TAG_PALETTE).toContain(first);
    }
  });

  it('renders CategoryTag text and triggers bindtap & remove handlers', () => {
    const onTap = vi.fn();
    const onRemove = vi.fn();
    const { getByText } = render(
      <CategoryTag name="Rust" removable onTap={onTap} onRemove={onRemove} />,
    );

    const tagText = getByText('Rust');
    expect(tagText).toBeTruthy();
    fireEvent.tap(tagText);
    expect(onTap).toHaveBeenCalledTimes(1);

    const removeBtn = getByText('×');
    fireEvent.tap(removeBtn, { eventType: 'catchEvent' });
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onTap).toHaveBeenCalledTimes(1);
  });

  it('uses dedicated WCAG AA dark-ink and pastel-ink palettes for light and dark themes', () => {
    const hexToRgb = (hex: string): string => {
      const clean = hex.replace('#', '');
      const r = Number.parseInt(clean.slice(0, 2), 16);
      const g = Number.parseInt(clean.slice(2, 4), 16);
      const b = Number.parseInt(clean.slice(4, 6), 16);
      return `rgb(${r}, ${g}, ${b})`;
    };

    const lightView = render(
      <AppProvider initialTheme="light" initialLocale="vi">
        <CategoryTag name="Rust" />
      </AppProvider>,
    );
    const lightEl = lightView.container.querySelector('.category-tag-text');
    const lightStyle = (lightEl?.getAttribute('style') ?? '').toLowerCase();
    lightView.unmount();

    const darkView = render(
      <AppProvider initialTheme="dark" initialLocale="vi">
        <CategoryTag name="Rust" />
      </AppProvider>,
    );
    const darkEl = darkView.container.querySelector('.category-tag-text');
    const darkStyle = (darkEl?.getAttribute('style') ?? '').toLowerCase();
    darkView.unmount();

    expect(
      CATEGORY_TAG_LIGHT_INK_PALETTE.some(
        (hex) => lightStyle.includes(hex.toLowerCase()) || lightStyle.includes(hexToRgb(hex)),
      ),
    ).toBe(true);
    expect(
      CATEGORY_TAG_DARK_INK_PALETTE.some(
        (hex) => darkStyle.includes(hex.toLowerCase()) || darkStyle.includes(hexToRgb(hex)),
      ),
    ).toBe(true);
    expect(lightStyle).not.toBe(darkStyle);
  });
});

describe('i18n translations (en / vi / ja)', () => {
  it('defaults first-launch AppProvider locale to Vietnamese (vi)', () => {
    let resolvedLocale = '';
    function LocaleProbe() {
      const { locale } = useApp();
      resolvedLocale = locale;
      return <text>{locale}</text>;
    }
    const { getByText } = render(
      <AppProvider>
        <LocaleProbe />
      </AppProvider>,
    );
    expect(resolvedLocale).toBe('vi');
    expect(getByText('vi')).toBeTruthy();
  });

  it('resolves en, vi, and ja keys matching cnc-blog-frontend and mobile screens', () => {
    expect(translate('en', 'pages.posts.recent_blog_posts')).toBe('Recent blog posts');
    expect(translate('vi', 'pages.posts.recent_blog_posts')).toBe('Bài viết đã đăng gần đây');
    expect(translate('ja', 'pages.posts.recent_blog_posts')).toBe('最近投稿された記事');

    expect(translate('en', 'pages.login.title')).toBe('Sign in to your account');
    expect(translate('vi', 'pages.login.title')).toBe('Đăng nhập vào tài khoản của bạn');
    expect(translate('ja', 'pages.login.title')).toBe('アカウントにサインイン');
  });

  it('supports {{param}} interpolation, unknown key fallback, and locale cycling', () => {
    expect(translate('en', 'pages.posts.page_of', { current: 2, total: 5 })).toBe('Page 2 of 5');
    expect(translate('vi', 'pages.posts.page_of', { current: 2, total: 5 })).toBe('Trang 2 / 5');
    expect(translate('ja', 'pages.posts.page_of', { current: 2, total: 5 })).toBe('2 / 5 ページ');

    expect(translate('ja', 'non.existent.key')).toBe('non.existent.key');
    expect(getNextLocale('en')).toBe('vi');
    expect(getNextLocale('vi')).toBe('ja');
    expect(getNextLocale('ja')).toBe('en');
  });
});

describe('API client (normalizePost, Bearer auth, ApiError)', () => {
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

  it('normalizes UUID id/_id/post_id and filters invalid categories cleanly', () => {
    const postUuid = '550e8400-e29b-41d4-a716-446655440042';
    const userUuid = '550e8400-e29b-41d4-a716-446655440007';
    const normalized = normalizePost({
      _id: postUuid,
      post_id: postUuid,
      user_id: userUuid,
      title: 'Học Rust',
      description: 'Mô tả',
      content: '<p>Nội dung</p>',
      image: 'https://example.com/a.png',
      categories: ['Rust', '', 'Backend'],
      slug: 'hoc-rust',
      createdAt: '2026-12-01T00:00:00.000Z',
    });

    expect(normalized).toEqual({
      id: postUuid,
      _id: postUuid,
      title: 'Học Rust',
      description: 'Mô tả',
      content: '<p>Nội dung</p>',
      image: 'https://example.com/a.png',
      categories: ['Rust', 'Backend'],
      slug: 'hoc-rust',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: undefined,
      user_id: userUuid,
      author: undefined,
    });

    const withAuthor = normalizePost({
      _id: postUuid,
      title: 'Học Rust',
      authorProfile: {
        id: userUuid,
        username: 'hieulm',
        fullName: 'Hiếu Lương Minh',
      },
    });
    expect(withAuthor.authorProfile).toEqual({
      id: userUuid,
      username: 'hieulm',
      fullName: 'Hiếu Lương Minh',
      avatarUrl: '',
    });

    const withOwnershipFlags = normalizePost({
      id: postUuid,
      user_id: userUuid,
      title: 'Owned Post',
      isOwner: true,
      canEdit: true,
    });
    expect(withOwnershipFlags.isOwner).toBe(true);
    expect(withOwnershipFlags.canEdit).toBe(true);

    // Strict ownership rules synced with backend
    expect(
      canEditPost(
        { user_id: userUuid.toUpperCase(), isOwner: false, canEdit: false },
        { isLoggedIn: true, userId: userUuid },
      ),
    ).toBe(true);
    expect(
      canEditPost(
        { authorProfile: { id: userUuid, username: 'hieulm', fullName: 'Hieu', avatarUrl: '' } },
        { isLoggedIn: true, userId: userUuid },
      ),
    ).toBe(true);
    // Rejects non-owner even if stale canEdit flag was true
    expect(
      canEditPost(
        { user_id: '550e8400-e29b-41d4-a716-446655440999', isOwner: true, canEdit: true },
        { isLoggedIn: true, userId: userUuid },
      ),
    ).toBe(false);
    // Rejects logged-out viewer and NULL-owner legacy posts
    expect(
      canEditPost({ user_id: userUuid, canEdit: true }, { isLoggedIn: false, userId: userUuid }),
    ).toBe(false);
    expect(canEditPost({ canEdit: false }, { isLoggedIn: true, userId: userUuid })).toBe(false);
  });

  it('injects Authorization Bearer header for authenticated calls and parses paginated posts', async () => {
    const userUuid = '550e8400-e29b-41d4-a716-446655440007';
    const postUuid = '550e8400-e29b-41d4-a716-446655440009';
    const createdPostUuid = '550e8400-e29b-41d4-a716-446655440010';
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/users/profile')) {
        expect((init?.headers as Record<string, string>)?.Authorization).toBe('Bearer jwt-token-123');
        return Promise.resolve(
          new Response(JSON.stringify({ id: userUuid, username: 'hieu', email: 'hieu@cnc.dev' }), {
            status: 200,
          }),
        );
      }
      if (url.includes('/api/posts?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              posts: [{ id: postUuid, _id: postUuid, post_id: postUuid, title: 'Lynx Post', categories: ['Lynx'] }],
              totalPosts: 1,
              totalPage: 1,
              currentPage: 1,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/posts/lynx-post')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ id: postUuid, _id: postUuid, post_id: postUuid, title: 'Lynx Post', slug: 'lynx-post' }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/posts') && init?.method === 'POST') {
        expect((init?.headers as Record<string, string>)?.Authorization).toBe('Bearer jwt-token-123');
        return Promise.resolve(
          new Response(
            JSON.stringify({
              message: 'Post created successfully',
              post: { id: createdPostUuid, _id: createdPostUuid, post_id: createdPostUuid, title: 'New', slug: 'new' },
            }),
            { status: 201 },
          ),
        );
      }
      if (url.includes(`/api/posts/${postUuid}`) && init?.method === 'PUT') {
        expect((init?.headers as Record<string, string>)?.Authorization).toBe('Bearer jwt-token-123');
        return Promise.resolve(
          new Response(
            JSON.stringify({
              message: 'Post updated successfully',
              post: {
                id: postUuid,
                _id: postUuid,
                post_id: postUuid,
                user_id: userUuid,
                title: 'Updated Lynx Post',
                description: 'Updated desc',
                content: '<p>Updated</p>',
                image: 'https://example.com/i.png',
                categories: ['Rust', 'Lynx'],
                slug: 'lynx-post',
                isOwner: true,
                canEdit: true,
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/me/posts')) {
        expect((init?.headers as Record<string, string>)?.Authorization).toBe('Bearer jwt-token-123');
        return Promise.resolve(
          new Response(
            JSON.stringify({
              posts: [
                {
                  id: postUuid,
                  _id: postUuid,
                  user_id: userUuid,
                  title: 'Updated Lynx Post',
                  slug: 'lynx-post',
                  isOwner: true,
                  canEdit: true,
                },
              ],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/categories/ru')) {
        return Promise.resolve(new Response(JSON.stringify(['Rust', 'Runtime']), { status: 200 }));
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    setAuthToken('jwt-token-123');
    expect(getApiBaseUrl()).toBe('http://localhost:3001');

    const profile = await getProfile();
    expect(profile).toEqual({ id: userUuid, username: 'hieu', email: 'hieu@cnc.dev' });

    const list = await getPosts(1, 6);
    expect(list.posts[0].id).toBe(postUuid);
    expect(list.totalPosts).toBe(1);

    const detail = await getPostDetail('lynx-post');
    expect(detail.id).toBe(postUuid);

    const created = await createPost({
      title: 'New',
      description: 'Desc',
      image: 'https://example.com/i.png',
      categories: ['Rust'],
      content: '<p>Hello</p>',
    });
    expect(created.post.id).toBe(createdPostUuid);

    const updated = await updatePost(postUuid, {
      title: 'Updated Lynx Post',
      description: 'Updated desc',
      image: 'https://example.com/i.png',
      categories: ['Rust', 'Lynx'],
      content: '<p>Updated</p>',
    });
    expect(updated.post.title).toBe('Updated Lynx Post');
    expect(updated.post.slug).toBe('lynx-post');
    expect(updated.post.canEdit).toBe(true);

    const myPosts = await getMyPosts();
    expect(myPosts.posts).toHaveLength(1);
    expect(myPosts.posts[0].canEdit).toBe(true);

    const cats = await getCategories('ru');
    expect(cats).toEqual(['Rust', 'Runtime']);
  });

  it('throws typed ApiError with HTTP status and backend message on failure', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: 401, message: 'Username or password is not valid' }), {
        status: 401,
      }),
    ) as unknown as typeof fetch;

    await expect(getProfile('bad-token')).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      message: 'Username or password is not valid',
    });

    globalThis.fetch = vi
      .fn()
      .mockRejectedValue(new Error('Connection refused')) as unknown as typeof fetch;

    try {
      await getPosts(1, 6);
      expect.unreachable('Expected ApiError to be thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).status).toBe(0);
      expect((err as ApiError).message).toBe('Connection refused');
    }
  });
});
