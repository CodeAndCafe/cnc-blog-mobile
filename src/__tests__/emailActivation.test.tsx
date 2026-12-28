import '@testing-library/jest-dom/vitest';
import { act, createEvent, fireEvent, render, waitFor } from '@lynx-js/react/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ApiError,
  registerUser,
  resendVerificationEmail,
  setApiBaseUrl,
  setAuthToken,
  verifyEmailToken,
} from '../api/client';
import {
  CreateAccountScreen,
  LoginScreen,
  RESERVED_USERNAMES,
  isReservedUsername,
} from '../screens/AuthScreens';
import { AppProvider, useApp } from '../store/AppContext';
import type { ScreenRoute } from '../types/models';

function findInputByPlaceholder(container: Element, placeholder: string): Element {
  const el = container.querySelector(`[placeholder="${placeholder}"]`);
  if (!el) {
    throw new Error(`Could not find input with placeholder "${placeholder}"`);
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

async function flushAsyncState(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

describe('Email activation API client & ApiError parsing', () => {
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

  it('parses structured code, requiresVerification, and email fields on ApiError', () => {
    const err403 = new ApiError(403, 'Email not verified', {
      status: 403,
      code: 'EMAIL_NOT_VERIFIED',
      requiresVerification: true,
      email: 'h***@codeandcafe.com',
      message: 'Email not verified',
    });
    expect(err403.status).toBe(403);
    expect(err403.code).toBe('EMAIL_NOT_VERIFIED');
    expect(err403.requiresVerification).toBe(true);
    expect(err403.email).toBe('h***@codeandcafe.com');

    const err400 = new ApiError(400, 'Token expired', {
      status: 400,
      code: 'INVALID_OR_EXPIRED_VERIFICATION_TOKEN',
      message: 'Token expired',
    });
    expect(err400.status).toBe(400);
    expect(err400.code).toBe('INVALID_OR_EXPIRED_VERIFICATION_TOKEN');
    expect(err400.requiresVerification).toBeUndefined();
    expect(err400.email).toBeUndefined();
  });

  it('registerUser sends locale and returns structured verification metadata', async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];
    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/api/users') && init?.method === 'POST') {
        capturedBodies.push(JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>);
        return Promise.resolve(
          new Response(
            JSON.stringify({
              message: 'Activation email sent',
              requiresVerification: true,
              email: 'newdev@codeandcafe.com',
              verificationSent: true,
              expiresInHours: 24,
            }),
            { status: 201 },
          ),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const result = await registerUser({
      username: 'newdev',
      fullName: 'New Dev',
      email: 'newdev@codeandcafe.com',
      dateOfBirth: '2000-01-01',
      avatarImageUrl: 'https://api.dicebear.com/7.x/avataaars/png?seed=codeandcafe&size=256',
      password: 'password123',
      confirmPassword: 'password123',
      locale: 'ja',
    });

    expect(capturedBodies[0]?.locale).toBe('ja');
    expect(result).toEqual({
      message: 'Activation email sent',
      requiresVerification: true,
      email: 'newdev@codeandcafe.com',
      verificationSent: true,
      expiresInHours: 24,
    });
  });

  it('verifyEmailToken posts token+locale and propagates INVALID_OR_EXPIRED_VERIFICATION_TOKEN', async () => {
    let capturedBody: Record<string, unknown> | null = null;
    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/api/auth/verify-email') && init?.method === 'POST') {
        capturedBody = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
        if (capturedBody.token === 'valid-token-123') {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                message: 'Verified',
                verified: true,
                username: 'minhdev',
                email: 'minh@codeandcafe.com',
              }),
              { status: 200 },
            ),
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              status: 400,
              code: 'INVALID_OR_EXPIRED_VERIFICATION_TOKEN',
              message: 'Verification token is invalid or expired',
            }),
            { status: 400 },
          ),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const ok = await verifyEmailToken('valid-token-123', 'en');
    expect(capturedBody).toEqual({ token: 'valid-token-123', locale: 'en' });
    expect(ok).toEqual({
      message: 'Verified',
      verified: true,
      username: 'minhdev',
      email: 'minh@codeandcafe.com',
    });

    await expect(verifyEmailToken('expired-token', 'vi')).rejects.toMatchObject({
      name: 'ApiError',
      status: 400,
      code: 'INVALID_OR_EXPIRED_VERIFICATION_TOKEN',
      message: 'Verification token is invalid or expired',
    });
  });

  it('resendVerificationEmail posts email, username, or identifier with locale', async () => {
    const sentBodies: Array<Record<string, unknown>> = [];
    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/api/auth/resend-verification') && init?.method === 'POST') {
        sentBodies.push(JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>);
        return Promise.resolve(
          new Response(JSON.stringify({ message: 'Sent', sent: true }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const r1 = await resendVerificationEmail({ email: 'user@codeandcafe.com', locale: 'vi' });
    const r2 = await resendVerificationEmail({ identifier: 'minhdev', locale: 'en' });

    expect(r1).toEqual({ message: 'Sent', sent: true });
    expect(r2).toEqual({ message: 'Sent', sent: true });
    expect(sentBodies).toEqual([
      { email: 'user@codeandcafe.com', locale: 'vi' },
      { identifier: 'minhdev', locale: 'en' },
    ]);
  });

  it('reserves verify-email and activate usernames', () => {
    expect(RESERVED_USERNAMES.has('verify-email')).toBe(true);
    expect(RESERVED_USERNAMES.has('activate')).toBe(true);
    expect(isReservedUsername('verify-email')).toBe(true);
    expect(isReservedUsername('ACTIVATE')).toBe(true);
  });
});

describe('Mobile Register & Login email activation UX', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    setApiBaseUrl('http://localhost:3001');
    setAuthToken(null);
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
    setApiBaseUrl(null);
    setAuthToken(null);
    vi.restoreAllMocks();
  });

  it('CreateAccountScreen transitions to pending-activation card, resends with 60s cooldown, and prefills LoginScreen', async () => {
    const registerBodies: Array<Record<string, unknown>> = [];
    const resendBodies: Array<Record<string, unknown>> = [];

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/api/users') && init?.method === 'POST') {
        registerBodies.push(JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>);
        return Promise.resolve(
          new Response(
            JSON.stringify({
              message: 'Account created, check email',
              requiresVerification: true,
              email: 'an.nguyen@codeandcafe.com',
              verificationSent: true,
              expiresInHours: 24,
            }),
            { status: 201 },
          ),
        );
      }
      if (url.endsWith('/api/auth/resend-verification') && init?.method === 'POST') {
        resendBodies.push(JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>);
        return Promise.resolve(
          new Response(JSON.stringify({ message: 'Resent', sent: true }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    let observedRoute: ScreenRoute = { name: 'register' };
    let isLoggedIn = false;

    function RegisterToLoginHarness() {
      const { route, auth } = useApp();
      observedRoute = route;
      isLoggedIn = auth.isLoggedIn;
      if (route.name === 'login') {
        return <LoginScreen initialUsername={route.prefillUsername} />;
      }
      return <CreateAccountScreen />;
    }

    vi.useFakeTimers();

    const { container, getByText } = render(
      <AppProvider initialLocale="vi" initialRoute={{ name: 'register' }}>
        <RegisterToLoginHarness />
      </AppProvider>,
    );

    triggerLynxInput(findInputByPlaceholder(container, 'Tên đăng nhập'), 'annguyen');
    triggerLynxInput(findInputByPlaceholder(container, 'Họ và tên'), 'An Nguyen');
    triggerLynxInput(findInputByPlaceholder(container, 'you@example.com'), 'an.nguyen@codeandcafe.com');
    triggerLynxInput(findInputByPlaceholder(container, 'Mật khẩu'), 'secret123');
    triggerLynxInput(findInputByPlaceholder(container, 'Xác nhận mật khẩu'), 'secret123');

    fireEvent.tap(getByText('Tạo tài khoản'));
    await flushAsyncState();

    expect(registerBodies[0]?.locale).toBe('vi');
    expect(isLoggedIn).toBe(false);
    expect(getByText('Kiểm tra email để kích hoạt tài khoản')).toBeTruthy();
    expect(getByText('an.nguyen@codeandcafe.com')).toBeTruthy();
    expect(getByText(/24 giờ/)).toBeTruthy();
    expect(getByText(/Spam/)).toBeTruthy();

    // Trigger resend activation email
    fireEvent.tap(getByText('Gửi lại email kích hoạt'));
    await flushAsyncState();

    expect(resendBodies).toEqual([{ email: 'an.nguyen@codeandcafe.com', locale: 'vi' }]);
    expect(getByText(/Đã gửi lại liên kết kích hoạt mới tới an\.nguyen@codeandcafe\.com/)).toBeTruthy();
    expect(getByText('Gửi lại sau 60s')).toBeTruthy();

    // Tapping again during cooldown is ignored
    fireEvent.tap(getByText('Gửi lại sau 60s'));
    await flushAsyncState();
    expect(resendBodies).toHaveLength(1);

    // Advance cooldown by 1 second and verify countdown updates
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(getByText('Gửi lại sau 59s')).toBeTruthy();

    // Advance remaining 59 seconds to unlock resend button
    for (let i = 0; i < 59; i += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
    }
    expect(getByText('Gửi lại email kích hoạt')).toBeTruthy();

    // Navigate to Login screen and verify username prefill
    fireEvent.tap(getByText('Đã kích hoạt? Đăng nhập ngay'));
    await flushAsyncState();

    expect(observedRoute).toEqual({ name: 'login', prefillUsername: 'annguyen' });
    const loginUsernameInput = findInputByPlaceholder(container, 'Tên đăng nhập');
    expect(loginUsernameInput.getAttribute('value')).toBe('annguyen');
  });

  it('CreateAccountScreen handles 409 EMAIL_NOT_VERIFIED with masked backend email by resending raw submitted email', async () => {
    const resendBodies: Array<Record<string, unknown>> = [];

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/api/users') && init?.method === 'POST') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              status: 409,
              code: 'EMAIL_NOT_VERIFIED',
              requiresVerification: true,
              email: 'p***@codeandcafe.com',
              message: 'Email already registered but not verified',
            }),
            { status: 409 },
          ),
        );
      }
      if (url.endsWith('/api/auth/resend-verification') && init?.method === 'POST') {
        resendBodies.push(JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>);
        return Promise.resolve(
          new Response(JSON.stringify({ message: 'Sent', sent: true }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    const { container, getByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'register' }}>
        <CreateAccountScreen />
      </AppProvider>,
    );

    triggerLynxInput(findInputByPlaceholder(container, 'Username'), 'pendinguser');
    triggerLynxInput(findInputByPlaceholder(container, 'Full Name'), 'Pending User');
    triggerLynxInput(findInputByPlaceholder(container, 'you@example.com'), 'pending@codeandcafe.com');
    triggerLynxInput(findInputByPlaceholder(container, 'Password'), 'secret123');
    triggerLynxInput(findInputByPlaceholder(container, 'Confirm Password'), 'secret123');

    fireEvent.tap(getByText('Create Account'));

    await waitFor(() => {
      expect(getByText('Check your email to activate your account')).toBeTruthy();
      expect(getByText('pending@codeandcafe.com')).toBeTruthy();
      expect(
        getByText(/This email is already registered and awaiting activation/i),
      ).toBeTruthy();
    });

    fireEvent.tap(getByText('Resend activation email'));

    await waitFor(() => {
      expect(resendBodies).toEqual([{ email: 'pending@codeandcafe.com', locale: 'en' }]);
      expect(
        getByText(/A fresh activation link has been sent to pending@codeandcafe\.com/i),
      ).toBeTruthy();
    });
  });

  it('LoginScreen shows amber activation banner on 403 EMAIL_NOT_VERIFIED and resends activation email with cooldown', async () => {
    const resendBodies: Array<Record<string, unknown>> = [];

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/api/users/login') && init?.method === 'POST') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              status: 403,
              code: 'EMAIL_NOT_VERIFIED',
              requiresVerification: true,
              email: 'm***@codeandcafe.com',
              message: 'Please activate your account before signing in',
            }),
            { status: 403 },
          ),
        );
      }
      if (url.endsWith('/api/auth/resend-verification') && init?.method === 'POST') {
        resendBodies.push(JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>);
        return Promise.resolve(
          new Response(JSON.stringify({ message: 'Sent', sent: true }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as unknown as typeof fetch;

    vi.useFakeTimers();

    const { container, getByText, queryByText } = render(
      <AppProvider initialLocale="vi" initialRoute={{ name: 'login' }}>
        <LoginScreen />
      </AppProvider>,
    );

    triggerLynxInput(findInputByPlaceholder(container, 'Tên đăng nhập'), 'minhdev');
    triggerLynxInput(findInputByPlaceholder(container, 'Mật khẩu'), 'secret123');
    fireEvent.tap(getByText('Đăng nhập'));
    await flushAsyncState();

    // Distinct amber activation banner shown, NOT generic wrong-password error banner
    expect(container.querySelector('.auth-unverified-banner')).not.toBeNull();
    expect(container.querySelector('.status-banner--error')).toBeNull();
    expect(getByText('Tài khoản chưa được kích hoạt')).toBeTruthy();
    expect(getByText(/m\*\*\*@codeandcafe\.com/)).toBeTruthy();
    expect(queryByText('Tên đăng nhập hoặc mật khẩu không đúng.')).toBeNull();

    // 1-click resend sends { identifier, locale } and displays green confirmation + 60s cooldown
    fireEvent.tap(getByText('Gửi lại email kích hoạt'));
    await flushAsyncState();

    expect(resendBodies).toEqual([{ identifier: 'minhdev', locale: 'vi' }]);
    expect(container.querySelector('.auth-unverified-feedback--success')).not.toBeNull();
    expect(getByText(/Đã gửi lại email kích hoạt/)).toBeTruthy();
    expect(getByText('Gửi lại sau 60s')).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(getByText('Gửi lại sau 59s')).toBeTruthy();

    // Editing username clears the stale unverified banner
    triggerLynxInput(findInputByPlaceholder(container, 'Tên đăng nhập'), 'otheruser');
    expect(container.querySelector('.auth-unverified-banner')).toBeNull();
  });

  it('CreateAccountScreen keeps form and displays conflict error on standard verified 409', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 409,
          message: 'Username already exists',
        }),
        { status: 409 },
      ),
    ) as unknown as typeof fetch;

    const { container, getByText, queryByText } = render(
      <AppProvider initialLocale="en" initialRoute={{ name: 'register' }}>
        <CreateAccountScreen />
      </AppProvider>,
    );

    triggerLynxInput(findInputByPlaceholder(container, 'Username'), 'takenuser');
    triggerLynxInput(findInputByPlaceholder(container, 'Full Name'), 'Taken User');
    triggerLynxInput(findInputByPlaceholder(container, 'you@example.com'), 'taken@codeandcafe.com');
    triggerLynxInput(findInputByPlaceholder(container, 'Password'), 'secret123');
    triggerLynxInput(findInputByPlaceholder(container, 'Confirm Password'), 'secret123');

    fireEvent.tap(getByText('Create Account'));

    await waitFor(() => {
      expect(getByText('Username or email is already taken.')).toBeTruthy();
      expect(queryByText('Check your email to activate your account')).toBeNull();
    });
  });
});
