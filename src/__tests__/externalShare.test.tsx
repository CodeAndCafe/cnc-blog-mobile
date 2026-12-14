import '@testing-library/jest-dom/vitest';
import { fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setApiBaseUrl, setAuthToken } from '../api/client';
import { ExternalShareSheet } from '../components/ExternalShareSheet';
import { PostCard } from '../components/PostCard';
import { AppProvider } from '../store/AppContext';
import type { IPostItem } from '../types/models';
import {
  buildCanonicalPostUrl,
  buildMobileSharePlatforms,
  buildNativeSharePayload,
  buildPlatformIconDataUri,
} from '../utils/socialShare';

const SAMPLE_POST: IPostItem = {
  id: '550e8400-e29b-41d4-a716-446655440099',
  _id: '550e8400-e29b-41d4-a716-446655440099',
  title: 'Rust Ownership & Lifetimes Deep Dive',
  description: 'How Rust prevents memory leaks without a garbage collector.',
  content: '<p>Rust memory model explained.</p>',
  image: 'https://codeandcafe.com/images/rust-cover.jpg',
  categories: ['Rust', 'Systems'],
  slug: 'rust-ownership-lifetimes-deep-dive',
  createdAt: '2026-12-13T08:00:00.000Z',
};

describe('Mobile External Platform Sharing', () => {
  const originalGlobalProps = (
    globalThis as unknown as { lynx?: { __globalProps?: unknown } }
  ).lynx?.__globalProps;
  const originalNativeModules = (globalThis as unknown as { NativeModules?: unknown })
    .NativeModules;

  beforeEach(() => {
    setApiBaseUrl('http://localhost:3001');
    setAuthToken(null);
    const lynxObj = (globalThis as unknown as { lynx?: Record<string, unknown> }).lynx;
    if (lynxObj) {
      lynxObj.__globalProps = {
        apiBaseUrl: 'http://localhost:3001',
        locale: 'en',
        theme: 'dark',
      };
    }
  });

  afterEach(() => {
    setApiBaseUrl(null);
    setAuthToken(null);
    const lynxObj = (globalThis as unknown as { lynx?: Record<string, unknown> }).lynx;
    if (lynxObj) {
      lynxObj.__globalProps = originalGlobalProps;
    }
    (globalThis as unknown as { NativeModules?: unknown }).NativeModules = originalNativeModules;
    vi.restoreAllMocks();
  });

  it('builds canonical https URLs, 7 external platform targets, and SVG data URI icons', () => {
    const canonical = buildCanonicalPostUrl(SAMPLE_POST);
    expect(canonical).toBe('https://codeandcafe.com/blogs/rust-ownership-lifetimes-deep-dive');

    const nativePayload = buildNativeSharePayload(SAMPLE_POST);
    expect(nativePayload.title).toBe(SAMPLE_POST.title);
    expect(nativePayload.url).toBe(canonical);
    expect(nativePayload.text).toContain(SAMPLE_POST.description);

    const platforms = buildMobileSharePlatforms(SAMPLE_POST);
    expect(platforms.map((p) => p.id)).toEqual([
      'facebook',
      'x',
      'linkedin',
      'telegram',
      'threads',
      'reddit',
      'whatsapp',
    ]);

    for (const option of platforms) {
      expect(option.url.startsWith('https://')).toBe(true);
      expect(option.url).toContain(encodeURIComponent(canonical));
      expect(buildPlatformIconDataUri(option.id).startsWith('data:image/svg+xml,')).toBe(true);
    }
  });

  it('opens ExternalShareSheet for guests from PostCard and invokes native share, copy, and external platform bridge calls', async () => {
    const bridgeCalls: Array<{ name: string; data: Record<string, unknown> }> = [];
    (globalThis as unknown as { NativeModules?: unknown }).NativeModules = {
      bridge: {
        call: (
          name: string,
          data: Record<string, unknown>,
          cb?: (res: Record<string, unknown>) => void,
        ) => {
          bridgeCalls.push({ name, data });
          if (name === 'share.native') {
            cb?.({ shared: true });
          } else if (name === 'clipboard.write') {
            cb?.({ copied: true });
          } else if (name === 'browser.openUrl') {
            cb?.({ opened: true });
          } else {
            cb?.({ ok: true });
          }
        },
      },
    };

    const { getByText, queryByText } = render(
      <AppProvider>
        <PostCard post={SAMPLE_POST} variant="featured" />
        <ExternalShareSheet />
      </AppProvider>,
    );

    expect(queryByText('Share article')).not.toBeInTheDocument();
    expect(queryByText('Forward Group')).not.toBeInTheDocument();

    fireEvent.tap(getByText('Share'));

    await waitFor(() => {
      expect(getByText('Share article')).toBeInTheDocument();
      expect(getByText('Forward in CNC Messenger')).toBeInTheDocument();
    });

    // Native OS share sheet trigger
    fireEvent.tap(getByText('Share via other apps'));
    await waitFor(() => {
      expect(
        bridgeCalls.some(
          (c) =>
            c.name === 'share.native' &&
            c.data.url === 'https://codeandcafe.com/blogs/rust-ownership-lifetimes-deep-dive',
        ),
      ).toBe(true);
    });

    // Copy link trigger updates state to Copied
    fireEvent.tap(getByText('Copy link'));
    await waitFor(() => {
      expect(getByText('Copied')).toBeInTheDocument();
    });
    expect(
      bridgeCalls.some(
        (c) =>
          c.name === 'clipboard.write' &&
          c.data.text === 'https://codeandcafe.com/blogs/rust-ownership-lifetimes-deep-dive',
      ),
    ).toBe(true);

    // Selecting a social platform invokes browser.openUrl with https:// target
    fireEvent.tap(getByText('Telegram'));
    expect(
      bridgeCalls.some(
        (c) =>
          c.name === 'browser.openUrl' &&
          typeof c.data.url === 'string' &&
          c.data.url.startsWith('https://t.me/share/url?'),
      ),
    ).toBe(true);
  });
});
