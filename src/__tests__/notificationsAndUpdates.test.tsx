import fs from 'node:fs';
import path from 'node:path';
import { useEffect } from '@lynx-js/react';
import { fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProfileScreen } from '../screens/auth/ProfileScreen';
import { AppProvider, useApp } from '../store/AppContext';
import { ChatBubbleProvider } from '../store/ChatBubbleContext';
import { APP_VERSION_LABEL } from '../lib/appVersion';

const USER_ID = '550e8400-e29b-41d4-a716-446655440000';

type Status = Record<string, unknown>;

function statusWith(overrides: Status): Status {
  return {
    bubblesSupported: true,
    notificationsEnabled: true,
    bubblesAllowed: true,
    bubblePreference: 'all',
    globalBubblesEnabled: true,
    permissionGranted: true,
    serviceRunning: true,
    ...overrides,
  };
}

describe('Account screen: blocked notifications and the version check', () => {
  const originalFetch = globalThis.fetch;
  const previousModules = (globalThis as unknown as { NativeModules?: unknown }).NativeModules;
  let calls: string[] = [];

  beforeEach(() => {
    calls = [];
    globalThis.fetch = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify({ posts: [], conversations: [] }), { status: 200 })),
    ) as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    (globalThis as unknown as { NativeModules?: unknown }).NativeModules = previousModules;
  });

  function renderAccount(status: Status, signedIn: boolean) {
    (globalThis as unknown as { NativeModules?: unknown }).NativeModules = {
      bridge: {
        call: (name: string, _data: unknown, done?: (value: unknown) => void) => {
          calls.push(name);
          done?.(name === 'chat.getBubbleStatus' ? status : { ok: true });
        },
      },
    };
    function Harness() {
      const { auth } = useApp();
      useEffect(() => {
        if (signedIn && !auth.isLoggedIn) {
          auth.setSession('test-session', USER_ID, {
            id: USER_ID,
            username: 'guest',
            fullName: 'Test Person',
            email: 'person@example.com',
            avatarImageUrl: 'https://example.com/a.png',
          });
        }
      }, [auth]);
      return (
        <ChatBubbleProvider>
          <ProfileScreen />
        </ChatBubbleProvider>
      );
    }
    return render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'profile' }}>
        <Harness />
      </AppProvider>,
    );
  }

  it('offers to turn notifications on, even on phones without bubbles', async () => {
    const view = renderAccount(
      statusWith({ bubblesSupported: false, notificationsEnabled: false, permissionGranted: false }),
      true,
    );
    await waitFor(() => expect(view.queryByText('Turn on')).not.toBeNull());
    fireEvent.tap(view.getByText('Notifications').parentNode!.parentNode as Element);
    await waitFor(() => expect(calls).toContain('chat.requestNotificationPermission'));
  });

  it('stays quiet when notifications already work', async () => {
    const view = renderAccount(statusWith({}), true);
    await waitFor(() => expect(view.container.querySelector('.profile-screen')).not.toBeNull());
    await waitFor(() => expect(calls).toContain('chat.getBubbleStatus'));
    expect(view.queryByText('Turn on')).toBeNull();
  });

  it.each([true, false])('checks for a new version from the version row (signed in: %s)', async (signedIn) => {
    const view = renderAccount(statusWith({}), signedIn);
    await waitFor(() => expect(view.queryByText(`Code & Cafe ${APP_VERSION_LABEL}`)).not.toBeNull());
    fireEvent.tap(
      view.getByText(`Code & Cafe ${APP_VERSION_LABEL}`).parentNode!.parentNode as Element,
    );
    expect(calls).toContain('app.checkUpdate');
  });

  it('clears the plain notification of a chat when it is opened, without needing bubbles', () => {
    const source = fs.readFileSync(
      path.resolve(__dirname, '../screens/chat/useChatThreadLifecycle.ts'),
      'utf8',
    );
    expect(source).toContain('dismissSystemBubble(selectedConversationId)');
    expect(source).not.toContain('bubblesSupported');
  });
});
