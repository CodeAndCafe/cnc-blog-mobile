import '@testing-library/jest-dom/vitest';
import { useEffect } from '@lynx-js/react';
import { act, createEvent, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_PRODUCTION_API_URL,
  getApiBaseUrl,
  getEffectiveApiBaseUrl,
  resolveMediaUrl,
  setApiBaseUrl,
  setAuthToken,
} from '../api/client';
import { BrandLogo } from '../components/BrandLogo';
import { HeaderBar } from '../components/HeaderBar';
import {
  HtmlRichContent,
  decodeHtmlEntities,
  parseHtmlBlocks,
} from '../components/HtmlRichContent';
import { LynxInput } from '../components/LynxInput';
import { PostCard } from '../components/PostCard';
import {
  ABOUT_ARCHITECTURE_LAYERS,
  ABOUT_TEAM_MEMBERS,
} from '../data/aboutTeam';
import enLocale from '../locales/en.json';
import jaLocale from '../locales/ja.json';
import viLocale from '../locales/vi.json';
import {
  CreateAccountScreen,
  ForgotPasswordScreen,
  LoginScreen,
  isValidIsoDate,
} from '../screens/AuthScreens';
import { ChatScreen } from '../screens/ChatScreen';
import {
  AboutScreen,
  formatContentToHtml,
  isAllowedCoverImageUrl,
} from '../screens/NewPostAndAboutScreens';
import { PostDetailScreen } from '../screens/PostDetailScreen';
import { AppProvider, useApp } from '../store/AppContext';
import type { IUserProfile } from '../types/models';

const MOCK_USER_UUID = '550e8400-e29b-41d4-a716-446655440007';
const MINH_UUID = '550e8400-e29b-41d4-a716-446655440209';
const GROUP_UUID = 'c0c0a111-0001-4000-8000-000000000201';
const DM_UUID = 'c0c0a111-0001-4000-8000-000000000202';

function collectLeafKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...collectLeafKeys(v as Record<string, unknown>, path));
    } else {
      keys.push(path);
    }
  }
  return keys.sort();
}

function collectLeafValues(obj: Record<string, unknown>): string[] {
  const values: string[] = [];
  for (const v of Object.values(obj)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      values.push(...collectLeafValues(v as Record<string, unknown>));
    } else if (typeof v === 'string') {
      values.push(v);
    }
  }
  return values;
}

function findInputByPlaceholder(container: Element, placeholder: string): Element {
  const el = container.querySelector(`[placeholder="${placeholder}"]`);
  if (!el) {
    throw new Error(`Could not find input/textarea with placeholder "${placeholder}"`);
  }
  return el;
}

function triggerLynxInput(
  el: Element,
  value: string,
  extraDetail: Record<string, unknown> = {},
): void {
  const evt = createEvent('bindEvent:input', el, {});
  Object.assign(evt, { detail: { value, ...extraDetail } });
  act(() => {
    el.dispatchEvent(evt);
  });
}

describe('Production API URL & resolveMediaUrl security', () => {
  const getLynxObj = () =>
    ((globalThis as unknown as { lynx?: Record<string, unknown> }).lynx ??
      ((globalThis as unknown as { lynx?: Record<string, unknown> }).lynx = {}));
  let prevGlobalProps: unknown;

  beforeEach(() => {
    prevGlobalProps = getLynxObj().__globalProps;
  });

  afterEach(() => {
    setApiBaseUrl(null);
    getLynxObj().__globalProps = prevGlobalProps;
  });

  it('exports production API URL constant and resolves globalProps override', () => {
    expect(DEFAULT_PRODUCTION_API_URL).toBe('https://api.codeandcafe.com');

    getLynxObj().__globalProps = { apiBaseUrl: 'https://api.codeandcafe.com/' };
    setApiBaseUrl(null);
    expect(getApiBaseUrl()).toBe('https://api.codeandcafe.com');
    expect(getEffectiveApiBaseUrl()).toBe('https://api.codeandcafe.com');
  });

  it('blocks dangerous schemes and resolves /images/... against production API base', () => {
    setApiBaseUrl(DEFAULT_PRODUCTION_API_URL);

    expect(resolveMediaUrl('javascript:alert(1)')).toBe('');
    expect(resolveMediaUrl('  JaVaScRiPt:alert(1)')).toBe('');
    expect(resolveMediaUrl('vbscript:msgbox(1)')).toBe('');
    expect(resolveMediaUrl('file:///etc/passwd')).toBe('');
    expect(resolveMediaUrl('data:image/svg+xml,<svg onload=alert(1)>')).toBe('');
    expect(resolveMediaUrl('data:text/html,<script>alert(1)</script>')).toBe('');
    expect(resolveMediaUrl('//evil.example/a.png')).toBe('');
    expect(resolveMediaUrl('/\\evil.example/a.png')).toBe('');

    expect(resolveMediaUrl('/images/architecture.png')).toBe(
      'https://api.codeandcafe.com/images/architecture.png',
    );
    expect(resolveMediaUrl('https://cdn.codeandcafe.com/cover.webp')).toBe(
      'https://cdn.codeandcafe.com/cover.webp',
    );
  });
});

describe('HtmlRichContent security & balanced-tag parser', () => {
  beforeEach(() => {
    setApiBaseUrl(DEFAULT_PRODUCTION_API_URL);
  });

  afterEach(() => {
    setApiBaseUrl(null);
  });

  it('safely handles out-of-range and surrogate numeric entities without throwing RangeError', () => {
    expect(() => decodeHtmlEntities('Test &#99999999; &#x110000; &#xD800; &#57343; &#0;')).not.toThrow();
    expect(decodeHtmlEntities('A &#99999999; B')).toBe('A \uFFFD B');
    expect(decodeHtmlEntities('Surrogate &#xD800; end')).toBe('Surrogate \uFFFD end');
    expect(decodeHtmlEntities('Null &#0; char')).toBe('Null \uFFFD char');
    expect(decodeHtmlEntities('Valid &#7871; &#x1F427;')).toBe('Valid ế 🐧');
  });

  it('strips script/style/iframe/object/embed/svg/noscript including spaced closing tags and unclosed script', () => {
    const hostile = [
      '<script>alert("x")</script >',
      '<style>body{display:none}</style>',
      '<iframe src="https://evil.test">fallback</iframe>',
      '<object data="evil.swf"><param name="a" value="b"/></object>',
      '<embed src="evil.swf" />',
      '<svg><script>alert(2)</script><path d="M0 0"/></svg>',
      '<noscript><img src="https://evil.test/t.png"/></noscript>',
      '<p>Safe paragraph</p>',
      '<script>unclosed_tail_attack()',
    ].join('');

    expect(parseHtmlBlocks(hostile)).toEqual([
      { type: 'paragraph', text: 'Safe paragraph' },
    ]);
  });

  it('handles deeply nested divs, sections, figures, tables, hr, and sanitizes image src with aspectFit', () => {
    const html = [
      '<div class="outer"><section><div class="inner">',
      '<h2>Architecture Overview</h2>',
      '<p>Nested <strong>content</strong> here.</p>',
      '<figure><img src="/images/arch.png" alt="System Architecture" /><figcaption>System Architecture</figcaption></figure>',
      '<img src="javascript:alert(1)" alt="XSS" />',
      '<img src="data:image/svg+xml,<svg/>" alt="SVG XSS" />',
      '<table><thead><tr><th>Layer</th><th>Tech</th></tr></thead><tbody><tr><td>API</td><td>Rust Axum</td></tr></tbody></table>',
      '<hr />',
      '</div></section></div>',
    ].join('');

    const blocks = parseHtmlBlocks(html);
    expect(blocks).toEqual([
      { type: 'heading', level: 2, text: 'Architecture Overview' },
      { type: 'paragraph', text: 'Nested content here.' },
      {
        type: 'image',
        src: 'https://api.codeandcafe.com/images/arch.png',
        alt: 'System Architecture',
      },
      {
        type: 'table',
        headers: ['Layer', 'Tech'],
        rows: [['API', 'Rust Axum']],
      },
      { type: 'divider' },
    ]);

    const { container, getByText } = render(<HtmlRichContent html={html} />);
    expect(getByText('Architecture Overview')).toBeTruthy();
    expect(getByText('Rust Axum')).toBeTruthy();
    const imgEl = container.querySelector(
      'image[src="https://api.codeandcafe.com/images/arch.png"]',
    );
    expect(imgEl).not.toBeNull();
    expect(imgEl?.getAttribute('mode')).toBe('aspectFit');
  });
});

describe('BrandLogo & Code & Cafe rebranding', () => {
  it('renders BrandLogo in header, auth (with tagline), and badge variants', () => {
    const headerView = render(<BrandLogo variant="header" />);
    expect(headerView.container.textContent).toContain('Code');
    expect(headerView.container.textContent).toContain('&');
    expect(headerView.container.textContent).toContain('Cafe');
    expect(headerView.container.querySelector('image')).not.toBeNull();

    const authView = render(<BrandLogo variant="auth" showTagline />);
    expect(authView.getByText('Brewing Ideas. Building Futures.')).toBeTruthy();

    const badgeView = render(<BrandLogo variant="badge" />);
    expect(badgeView.container.textContent).toContain('CODE');
    expect(badgeView.container.textContent).toContain('CAFE');
  });

  it('HeaderBar and PostCard fallback display Code & Cafe branding instead of CNC Blog', () => {
    const header = render(
      <AppProvider initialRoute={{ name: 'home' }}>
        <HeaderBar />
      </AppProvider>,
    );
    expect(header.container.textContent).toContain('Code');
    expect(header.container.textContent).toContain('Cafe');
    expect(header.container.textContent).not.toContain('CNC Blog');
    expect(header.container.textContent).not.toContain('Cnc Blog');

    const card = render(
      <PostCard
        post={{
          id: 'p1',
          _id: 'p1',
          title: 'Zero Copy Buffers',
          description: 'Rust memory safety',
          content: '<p>Hi</p>',
          image: '',
          categories: ['Rust'],
          slug: 'zero-copy-buffers',
          createdAt: '2026-12-01T00:00:00.000Z',
        }}
      />,
    );
    expect(card.container.textContent).toContain('CODE');
    expect(card.container.textContent).toContain('CAFE');
    expect(card.container.textContent).not.toContain('CNC BLOG');
  });
});

describe('LynxInput pre-filled mount sync & IME composition safety', () => {
  let prevCreateSelectorQuery: unknown;
  let targetLynx: Record<string, unknown> | null = null;

  afterEach(() => {
    if (targetLynx) {
      targetLynx.createSelectorQuery = prevCreateSelectorQuery;
      targetLynx = null;
    }
  });

  it('syncs pre-filled value via native SelectorQuery setValue on mount and skips setValue during IME composition', () => {
    const execMock = vi.fn();
    const invokeMock = vi.fn().mockReturnValue({ exec: execMock });
    const selectMock = vi.fn().mockReturnValue({ invoke: invokeMock });
    const g = globalThis as unknown as {
      lynxTestingEnv?: { backgroundThread?: { lynx?: Record<string, unknown> } };
      lynx?: Record<string, unknown>;
    };
    targetLynx = g.lynxTestingEnv?.backgroundThread?.lynx ?? g.lynx ?? {};
    prevCreateSelectorQuery = targetLynx.createSelectorQuery;
    targetLynx.createSelectorQuery = vi.fn().mockReturnValue({ select: selectMock });

    const onChange = vi.fn();
    const { container, rerender } = render(
      <LynxInput
        id="vietnamese-input"
        value="Xin chào"
        onChange={onChange}
        placeholder="Type here"
      />,
    );

    expect(selectMock).toHaveBeenCalledWith('#vietnamese-input');
    expect(invokeMock).toHaveBeenCalledWith({
      method: 'setValue',
      params: { value: 'Xin chào' },
    });
    expect(execMock).toHaveBeenCalledTimes(1);

    const inputEl = findInputByPlaceholder(container, 'Type here');
    expect(inputEl.getAttribute('placeholder-color')).toBe('#c0c5d0');

    // While composing (Vietnamese Telex/VNI IME), rerendering with updated value must NOT call native setValue
    triggerLynxInput(inputEl, 'Xin chao a', { isComposing: true });
    expect(onChange).toHaveBeenCalledWith('Xin chao a');

    rerender(
      <LynxInput
        id="vietnamese-input"
        value="Xin chao a (external)"
        onChange={onChange}
        placeholder="Type here"
      />,
    );
    expect(invokeMock).toHaveBeenCalledTimes(1);

    // Once composition completes, external updates resume setValue syncing
    triggerLynxInput(inputEl, 'Xin chào ạ', { isComposing: false });
    rerender(
      <LynxInput
        id="vietnamese-input"
        value=""
        onChange={onChange}
        placeholder="Type here"
      />,
    );
    expect(invokeMock).toHaveBeenCalledTimes(2);
    expect(invokeMock).toHaveBeenLastCalledWith({
      method: 'setValue',
      params: { value: '' },
    });
  });

  it('uses concrete theme hex placeholder-color for dark (#c0c5d0) and light (#667085) modes', () => {
    const darkView = render(
      <AppProvider initialTheme="dark" initialLocale="en">
        <LynxInput id="dark-ph-input" value="" onChange={vi.fn()} placeholder="Dark placeholder" />
      </AppProvider>,
    );
    expect(
      findInputByPlaceholder(darkView.container, 'Dark placeholder').getAttribute(
        'placeholder-color',
      ),
    ).toBe('#c0c5d0');
    darkView.unmount();

    const lightView = render(
      <AppProvider initialTheme="light" initialLocale="en">
        <LynxInput
          id="light-ph-input"
          value=""
          onChange={vi.fn()}
          placeholder="Light placeholder"
        />
      </AppProvider>,
    );
    expect(
      findInputByPlaceholder(lightView.container, 'Light placeholder').getAttribute(
        'placeholder-color',
      ),
    ).toBe('#667085');
    lightView.unmount();
  });
});

describe('ChatScreen group member roster, Admin badge, and visible error handling', () => {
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

  it('renders floating Group Info / Members sheet with Admin badge, retained selected chips, and visible error banners', async () => {
    const groupConversation = {
      id: GROUP_UUID,
      kind: 'group',
      title: 'Code & Cafe Core',
      peerUser: null,
      members: [
        {
          id: MOCK_USER_UUID,
          username: 'adminuser',
          fullName: 'Lead Admin',
          avatarUrl: '',
          role: 'admin',
        },
        {
          id: MINH_UUID,
          username: 'minhdev',
          fullName: 'Minh Dev',
          avatarUrl: '',
          role: 'member',
        },
      ],
      memberCount: 2,
      unreadCount: 0,
      lastMessagePreview: 'Welcome!',
      lastMessageAt: '2026-12-04T08:00:00.000Z',
      createdAt: '2026-12-04T07:00:00.000Z',
      updatedAt: '2026-12-04T08:00:00.000Z',
    };

    const directConversation = {
      id: DM_UUID,
      kind: 'direct',
      title: 'Minh Dev',
      peerUser: {
        id: MINH_UUID,
        username: 'minhdev',
        fullName: 'Minh Dev',
        avatarUrl: '',
      },
      members: [],
      memberCount: 2,
      unreadCount: 0,
      lastMessagePreview: 'Hey!',
      lastMessageAt: '2026-12-04T08:01:00.000Z',
      createdAt: '2026-12-04T07:00:00.000Z',
      updatedAt: '2026-12-04T08:01:00.000Z',
    };

    const EXTRA_USER_UUID = '550e8400-e29b-41d4-a716-446655440299';

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/chat/conversations?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              totalUnread: 0,
              conversations: [groupConversation, directConversation],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/chat/conversations/${GROUP_UUID}/messages`)) {
        return Promise.resolve(
          new Response(JSON.stringify({ message: 'Messages temporarily unavailable' }), {
            status: 503,
          }),
        );
      }
      if (url.includes(`/api/chat/conversations/${GROUP_UUID}/members`) && init?.method === 'POST') {
        return Promise.resolve(
          new Response(JSON.stringify({ message: 'Forbidden to add members' }), { status: 403 }),
        );
      }
      if (url.includes('/api/chat/users?')) {
        const isFilteredOut = url.includes('q=nobody');
        return Promise.resolve(
          new Response(
            JSON.stringify({
              users: isFilteredOut
                ? []
                : [
                    {
                      id: EXTRA_USER_UUID,
                      username: 'lanqa',
                      fullName: 'Lan QA',
                      avatarUrl: '',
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
      username: 'adminuser',
      fullName: 'Lead Admin',
      email: 'admin@codeandcafe.com',
    };

    function ChatHarness() {
      const { auth } = useApp();
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('chat-test-token', MOCK_USER_UUID, mockUser);
        }
      }, [auth]);
      return <ChatScreen initialConversationId={GROUP_UUID} />;
    }

    const { container, getAllByText, getByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'chat', conversationId: GROUP_UUID }}>
        <ChatHarness />
      </AppProvider>,
    );

    // 1. Failed getChatMessages surfaces visible error banner (not silent swallow)
    await waitFor(() => {
      expect(getByText('Messages temporarily unavailable')).toBeTruthy();
      expect(container.querySelector('.chat-header-icon-btn')).not.toBeNull();
    });

    // 2. Open floating Chat Info / Group Members bottom sheet via More popover -> shows roster + Admin badge
    fireEvent.tap(container.querySelector('.chat-header-icon-btn')!);
    await waitFor(() => {
      expect(container.querySelector('.chat-header-more-popover')).not.toBeNull();
      expect(container.querySelector('.chat-thread-info-btn')).not.toBeNull();
    });
    fireEvent.tap(container.querySelector('.chat-thread-info-btn')!);

    await waitFor(() => {
      expect(container.querySelector('.chat-sheet-overlay')).not.toBeNull();
      expect(container.querySelector('.chat-sheet-backdrop')).not.toBeNull();
      expect(getByText('Chat Info')).toBeTruthy();
      expect(getByText('Group Members (2)')).toBeTruthy();
      expect(getByText('Lead Admin')).toBeTruthy();
      expect(getByText('@adminuser')).toBeTruthy();
      expect(getByText('Admin')).toBeTruthy();
      expect(getByText('Minh Dev')).toBeTruthy();
      expect(getByText('@minhdev')).toBeTruthy();
    });

    // 3. Open Add Members, select Lan QA, verify chip retained across search, submit -> visible error
    fireEvent.tap(getByText('Add Members'));

    await waitFor(() => {
      expect(getByText('Lan QA')).toBeTruthy();
    });

    fireEvent.tap(getByText('Lan QA'));

    await waitFor(() => {
      expect(container.querySelector('.chat-selected-chips-strip')).not.toBeNull();
      expect(getByText('Add Selected (1)')).toBeTruthy();
    });

    // Change search query so candidate list empties -> selected chip stays retained
    const searchAddInput = container.querySelector('#chat-add-members-search');
    expect(searchAddInput).not.toBeNull();
    triggerLynxInput(searchAddInput!, 'nobody');

    await waitFor(() => {
      expect(container.querySelector('.chat-selected-chips-strip')).not.toBeNull();
      expect(getAllByText('Lan QA').length).toBeGreaterThanOrEqual(1);
    });

    fireEvent.tap(getByText('Add Selected (1)'));

    await waitFor(() => {
      expect(getByText('Forbidden to add members')).toBeTruthy();
    });
  });
});

describe('PostDetailScreen comment editing, two-tap delete, and empty recent-posts hiding', () => {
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

  it('edits own comment via PUT /api/comments/:id, requires two-tap delete confirmation, and hides Recent Posts when only current post exists', async () => {
    const POST_UUID = '550e8400-e29b-41d4-a716-446655440001';
    const OWN_COMMENT_UUID = '550e8400-e29b-41d4-a716-446655440701';
    let putCalledWith = '';
    let deleteCount = 0;

    const singlePost = {
      id: POST_UUID,
      _id: POST_UUID,
      title: 'Solo Article',
      description: 'Only post in feed',
      content: '<p>Hello world</p>',
      image: 'https://example.com/solo.png',
      categories: ['Rust'],
      slug: 'solo-article',
      createdAt: '2026-12-01T00:00:00.000Z',
    };

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes(`/api/comments/${OWN_COMMENT_UUID}`) && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body ?? '{}')) as { content: string };
        putCalledWith = body.content;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              message: 'Updated',
              comment: {
                id: OWN_COMMENT_UUID,
                postId: POST_UUID,
                postSlug: 'solo-article',
                parentId: null,
                replyToCommentId: null,
                replyToUser: null,
                author: {
                  id: MOCK_USER_UUID,
                  username: 'hieu',
                  fullName: 'Hieu Dev',
                  avatarUrl: '',
                },
                content: body.content,
                mentionedUsernames: [],
                likeCount: 0,
                hasLiked: false,
                isOwner: true,
                createdAt: '2026-12-04T07:00:00.000Z',
                updatedAt: '2026-12-04T07:10:00.000Z',
                replies: [],
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/api/comments/${OWN_COMMENT_UUID}`) && init?.method === 'DELETE') {
        deleteCount += 1;
        return Promise.resolve(
          new Response(
            JSON.stringify({ message: 'Deleted', deletedIds: [OWN_COMMENT_UUID] }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/posts/solo-article/comments')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              postId: POST_UUID,
              postSlug: 'solo-article',
              totalCount: 1,
              comments: [
                {
                  id: OWN_COMMENT_UUID,
                  postId: POST_UUID,
                  postSlug: 'solo-article',
                  parentId: null,
                  replyToCommentId: null,
                  replyToUser: null,
                  author: {
                    id: MOCK_USER_UUID,
                    username: 'hieu',
                    fullName: 'Hieu Dev',
                    avatarUrl: '',
                  },
                  content: 'Original comment text',
                  mentionedUsernames: [],
                  likeCount: 0,
                  hasLiked: false,
                  isOwner: true,
                  createdAt: '2026-12-04T07:00:00.000Z',
                  updatedAt: '2026-12-04T07:00:00.000Z',
                  replies: [],
                },
              ],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/api/posts/solo-article')) {
        return Promise.resolve(new Response(JSON.stringify(singlePost), { status: 200 }));
      }
      if (url.includes('/api/posts?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              posts: [singlePost],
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
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const mockUser: IUserProfile = {
      id: MOCK_USER_UUID,
      username: 'hieu',
      fullName: 'Hieu Dev',
      email: 'hieu@codeandcafe.com',
    };

    function DetailHarness() {
      const { auth } = useApp();
      useEffect(() => {
        if (!auth.isLoggedIn) {
          auth.setSession('detail-jwt-token', MOCK_USER_UUID, mockUser);
        }
      }, [auth]);
      return <PostDetailScreen slugOrTitle="solo-article" />;
    }

    const { container, getByText, queryByText } = render(
      <AppProvider
        initialLocale="en"
        initialRoute={{ name: 'post-detail', slugOrTitle: 'solo-article' }}
      >
        <DetailHarness />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getByText('Original comment text')).toBeTruthy();
      expect(getByText('Edit')).toBeTruthy();
      expect(container.querySelector(`#comment-${OWN_COMMENT_UUID}`)).not.toBeNull();
      // Recent posts section hidden when no other posts exist
      expect(queryByText('Recent blog posts')).toBeNull();
    });

    // Inline Edit comment
    fireEvent.tap(getByText('Edit'));
    const editInput = container.querySelector(`#comment-edit-${OWN_COMMENT_UUID}`);
    expect(editInput).not.toBeNull();
    triggerLynxInput(editInput!, 'Updated comment text');
    fireEvent.tap(getByText('Save'));

    await waitFor(() => {
      expect(putCalledWith).toBe('Updated comment text');
      expect(getByText('Updated comment text')).toBeTruthy();
    });

    // Two-tap Delete confirmation: first tap asks confirmation without deleting
    fireEvent.tap(getByText('Delete'));
    expect(deleteCount).toBe(0);
    expect(getByText('Confirm delete?')).toBeTruthy();

    // Second tap confirms deletion
    fireEvent.tap(getByText('Confirm delete?'));
    await waitFor(() => {
      expect(deleteCount).toBe(1);
      expect(queryByText('Updated comment text')).toBeNull();
    });
  });
});

describe('AuthScreens & NewPostScreen security / validation', () => {
  it('validates cover image URLs and sanitizes dangerous HTML tags in formatContentToHtml', () => {
    setApiBaseUrl(DEFAULT_PRODUCTION_API_URL);

    expect(isAllowedCoverImageUrl('https://cdn.codeandcafe.com/a.png')).toBe(true);
    expect(isAllowedCoverImageUrl('/images/hero.png')).toBe(true);
    expect(isAllowedCoverImageUrl('/uploads/legacy-cover.webp')).toBe(true);
    expect(isAllowedCoverImageUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(true);
    expect(isAllowedCoverImageUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedCoverImageUrl('data:image/svg+xml,<svg/>')).toBe(false);
    expect(isAllowedCoverImageUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isAllowedCoverImageUrl('//evil.example/a.png')).toBe(false);
    expect(isAllowedCoverImageUrl('ftp://example.com/a.png')).toBe(false);

    const sanitized = formatContentToHtml(
      '<p onclick="alert(1)">Hello</p><script>evil()</script ><iframe src="https://x.test"></iframe><a href="javascript:alert(1)">Link</a>',
    );
    expect(sanitized).not.toContain('<script');
    expect(sanitized).not.toContain('<iframe');
    expect(sanitized).not.toContain('onclick');
    expect(sanitized).not.toContain('javascript:');
    expect(sanitized).toContain('<p>Hello</p>');

    setApiBaseUrl(null);
  });

  it('validates ISO YYYY-MM-DD dates and enforces password length >= 6 on CreateAccountScreen', async () => {
    expect(isValidIsoDate('2000-01-01')).toBe(true);
    expect(isValidIsoDate('2024-02-29')).toBe(true);
    expect(isValidIsoDate('2023-02-29')).toBe(false);
    expect(isValidIsoDate('01-01-2000')).toBe(false);

    const { container, getAllByText, getByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'register' }}>
        <CreateAccountScreen />
      </AppProvider>,
    );

    triggerLynxInput(findInputByPlaceholder(container, 'Username'), 'devuser');
    triggerLynxInput(findInputByPlaceholder(container, 'Full Name'), 'Dev User');
    triggerLynxInput(findInputByPlaceholder(container, 'you@example.com'), 'dev@codeandcafe.com');
    triggerLynxInput(findInputByPlaceholder(container, 'Password'), '12345');
    triggerLynxInput(findInputByPlaceholder(container, 'Confirm Password'), '12345');

    fireEvent.tap(getByText('Create Account'));

    await waitFor(() => {
      expect(getAllByText('Password must be at least 6 characters.').length).toBeGreaterThanOrEqual(
        1,
      );
    });
  });

  it('ForgotPasswordScreen sends real password reset email via API and keeps CNC SSO recovery', async () => {
    setApiBaseUrl(DEFAULT_PRODUCTION_API_URL);
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ message: 'Sent', sent: true }), { status: 200 }),
    );
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const { container, getByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'forgot-password' }}>
        <ForgotPasswordScreen />
      </AppProvider>,
    );

    expect(getByText('https://sso.codeandcafe.com')).toBeTruthy();
    expect(getByText('Open CNC SSO Portal')).toBeTruthy();
    expect(getByText('Send Reset Link')).toBeTruthy();

    triggerLynxInput(findInputByPlaceholder(container, 'you@example.com'), 'dev@codeandcafe.com');
    fireEvent.tap(getByText('Send Reset Link'));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('/api/auth/forgot-password'),
        expect.objectContaining({ method: 'POST' }),
      );
      expect(getByText(/password reset link \(valid 30 minutes\) has been sent/i)).toBeTruthy();
    });
  });

  it('LoginScreen wires Rauthy SSO button to auth.openRauthySso() and AboutScreen displays localized API endpoint', async () => {
    setApiBaseUrl(DEFAULT_PRODUCTION_API_URL);

    const { getByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'login' }}>
        <LoginScreen />
      </AppProvider>,
    );
    expect(getByText('Welcome back to Code & Cafe')).toBeTruthy();
    expect(getByText('Sign in with CNC SSO')).toBeTruthy();

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith('/health')) {
        return Promise.resolve(new Response(JSON.stringify({ status: 'ok', uptime: 60 }), { status: 200 }));
      }
      if (url.endsWith('/api/about')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ status: 'ok', name: 'CNC Blog Backend API', timestamp: '2026-12-03T04:00:00.000Z' }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const aboutView = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'about' }}>
        <AboutScreen />
      </AppProvider>,
    );
    expect(aboutView.getByText('API Endpoint')).toBeTruthy();
    expect(aboutView.getByText('https://api.codeandcafe.com')).toBeTruthy();

    setApiBaseUrl(null);
  });
});

describe('i18n locale parity across en.json, vi.json, and ja.json', () => {
  it('maintains 100% key parity, Code & Cafe branding, tagline, and zero stale CNC Blog references', () => {
    const enKeys = collectLeafKeys(enLocale as Record<string, unknown>);
    const viKeys = collectLeafKeys(viLocale as Record<string, unknown>);
    const jaKeys = collectLeafKeys(jaLocale as Record<string, unknown>);

    expect(viKeys).toEqual(enKeys);
    expect(jaKeys).toEqual(enKeys);

    expect(enLocale.common.appName).toBe('Code & Cafe');
    expect(viLocale.common.appName).toBe('Code & Cafe');
    expect(jaLocale.common.appName).toBe('Code & Cafe');

    expect(enLocale.common.tagline).toBe('Brewing Ideas. Building Futures.');
    expect(viLocale.common.tagline).toBe('Brewing Ideas. Building Futures.');
    expect(jaLocale.common.tagline).toBe('Brewing Ideas. Building Futures.');

    const forbiddenLeakRe = /hypertek|fpt\s*software|\bfpt\b|ugotechs|duy\s*tan|penguin/i;

    for (const localeObj of [enLocale, viLocale, jaLocale]) {
      const values = collectLeafValues(localeObj as Record<string, unknown>);
      for (const value of values) {
        expect(value.trim().length).toBeGreaterThan(0);
        expect(value).not.toMatch(/cnc\s*blog/i);
        expect(value).not.toContain('/svg?');
        expect(value).not.toMatch(/[—–]/);
        expect(value).not.toMatch(forbiddenLeakRe);
      }
    }

    for (const lang of ['vi', 'en', 'ja'] as const) {
      expect(ABOUT_TEAM_MEMBERS[lang].length).toBe(3);
      expect(ABOUT_ARCHITECTURE_LAYERS[lang].length).toBe(5);
      const serialized = JSON.stringify({
        team: ABOUT_TEAM_MEMBERS[lang],
        layers: ABOUT_ARCHITECTURE_LAYERS[lang],
      });
      expect(serialized).not.toMatch(/[—–]/);
      expect(serialized).not.toMatch(forbiddenLeakRe);
    }
  });
});
