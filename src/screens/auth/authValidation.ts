import { useEffect, useState } from '@lynx-js/react';

import { ApiError, resolveMediaUrl } from '../../api/client';
import type { TranslateFn } from '../../utils/time';

export interface AvatarPreset {
  id: string;
  labelKey: string;
  fallbackLabel: string;
  url: string;
}

export const AVATAR_PRESETS: readonly AvatarPreset[] = [
  {
    id: 'codeandcafe',
    labelKey: 'pages.register.avatarClassic',
    fallbackLabel: 'Classic',
    url: 'https://api.dicebear.com/7.x/avataaars/png?seed=codeandcafe&size=256',
  },
  {
    id: 'builder',
    labelKey: 'pages.register.avatarBuilder',
    fallbackLabel: 'Builder',
    url: 'https://api.dicebear.com/7.x/avataaars/png?seed=codeandcafe-builder&size=256',
  },
  {
    id: 'rust',
    labelKey: 'pages.register.avatarSystems',
    fallbackLabel: 'Systems',
    url: 'https://api.dicebear.com/7.x/bottts/png?seed=codeandcafe-rust&size=256',
  },
  {
    id: 'editorial',
    labelKey: 'pages.register.avatarEditorial',
    fallbackLabel: 'Editorial',
    url: 'https://api.dicebear.com/7.x/lorelei/png?seed=codeandcafe-editorial&size=256',
  },
] as const;

export const USERNAME_PATTERN = /^[a-z0-9](?:[a-z0-9._-]{0,28}[a-z0-9])$/;

export const RESERVED_USERNAMES: ReadonlySet<string> = new Set([
  'login',
  'create-account',
  'forgot-password',
  'verify-email',
  'activate',
  'about',
  'new-post',
  'edit-post',
  'posts',
  'blogs',
  'cv-studio',
  'interviews',
  'messenger',
  'mini-game',
  'profile',
  'settings',
  'api',
  'auth',
  'brand',
  'icons',
  'images',
  'health',
  'me',
  '_next',
  'favicon.ico',
  'robots.txt',
  'sitemap.xml',
  'manifest.webmanifest',
  'manifest.json',
  'icon.png',
  'apple-icon.png',
  'opengraph-image',
  'twitter-image',
  'runtime-env.js',
]);

export const DEFAULT_DOB = '2000-01-01';
export const MIN_PASSWORD_LENGTH = 6;
export const INITIAL_VISIBLE_POSTS = 4;
export const USER_ID_COPIED_DURATION_MS = 2000;
export const RESEND_COOLDOWN_SECONDS = 60;
export const DEFAULT_ACTIVATION_EXPIRY_HOURS = 24;
export const RAUTHY_RECOVERY_URL = 'https://sso.codeandcafe.com';
export const RAUTHY_ACCOUNT_PORTAL_URL = 'https://sso.codeandcafe.com/auth/v1/account?v=info';
export const WEB_SITE_BASE_URL = 'https://codeandcafe.com';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DOB_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidUsername(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return USERNAME_PATTERN.test(normalized);
}

export function isReservedUsername(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  if (!normalized) {
    return true;
  }
  return RESERVED_USERNAMES.has(normalized);
}

export function isValidEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim());
}

export function isValidIsoDate(value: string): boolean {
  const match = DOB_PATTERN.exec(value.trim());
  if (!match) {
    return false;
  }
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function isAllowedAvatarUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) {
    return false;
  }
  const lower = trimmed.toLowerCase();
  if (
    !lower.startsWith('http://') &&
    !lower.startsWith('https://') &&
    !lower.startsWith('/images/')
  ) {
    return false;
  }
  return resolveMediaUrl(trimmed).length > 0;
}

export function getInitials(name?: string | null): string {
  const cleaned = (name ?? '').trim();
  if (!cleaned) {
    return 'CC';
  }
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function isEmailNotVerifiedError(err: unknown, expectedStatus: 403 | 409): err is ApiError {
  return (
    err instanceof ApiError &&
    err.status === expectedStatus &&
    (err.code === 'EMAIL_NOT_VERIFIED' || err.requiresVerification === true)
  );
}

export function useCooldownSeconds() {
  const [secondsLeft, setSecondsLeft] = useState(0);

  useEffect(() => {
    if (secondsLeft <= 0) {
      return;
    }
    const timer = setTimeout(() => {
      setSecondsLeft((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => {
      clearTimeout(timer);
    };
  }, [secondsLeft]);

  return [secondsLeft, setSecondsLeft] as const;
}

export function localizeAuthError(
  err: unknown,
  t: TranslateFn,
  fallbackKey: string,
  context: 'login' | 'register' | 'profile',
): string {
  'background only';
  if (err instanceof ApiError) {
    if (err.status === 0) {
      return t('pages.login.error_network');
    }
    if (err.status === 401 && context === 'login') {
      return t('pages.login.error_invalid_credentials');
    }
    if (err.status === 403 && isEmailNotVerifiedError(err, 403)) {
      return t('pages.login.unverified_title');
    }
    if (err.status === 409) {
      return context === 'register'
        ? t('pages.register.conflict_error')
        : t('pages.login.error_account_conflict');
    }
    if (err.message.trim().length > 0) {
      const lower = err.message.toLowerCase();
      if (
        context === 'login' &&
        (lower.includes('not valid') ||
          lower.includes('invalid credentials') ||
          lower.includes('unauthorized'))
      ) {
        return t('pages.login.error_invalid_credentials');
      }
      if (lower.includes('already exists') || lower.includes('duplicate')) {
        return context === 'register'
          ? t('pages.register.conflict_error')
          : t('pages.login.error_account_conflict');
      }
      return err.message;
    }
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  return t(fallbackKey);
}
