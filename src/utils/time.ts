import dayjs from 'dayjs';
import 'dayjs/locale/ja';
import 'dayjs/locale/vi';

import { resolveMediaUrl } from '../api/client';
import type { LanguageCode } from '../types/models';

export { resolveMediaUrl };

export type TranslateFn = (key: string, params?: Record<string, string | number>) => string;

export function formatPostDate(
  dateStr?: string,
  locale: LanguageCode = 'vi',
  compact = false,
): string {
  if (!dateStr) {
    return '';
  }
  const parsed = dayjs(dateStr);
  if (!parsed.isValid()) {
    return dateStr;
  }

  const resolvedLocale: LanguageCode =
    locale === 'en' || locale === 'ja' || locale === 'vi' ? locale : 'vi';

  if (resolvedLocale === 'vi') {
    return compact
      ? parsed.locale('vi').format('DD/MM/YYYY')
      : parsed.locale('vi').format('D MMMM, YYYY');
  }
  if (resolvedLocale === 'ja') {
    return compact
      ? parsed.locale('ja').format('YYYY/MM/DD')
      : parsed.locale('ja').format('YYYY年M月D日');
  }
  return compact
    ? parsed.locale('en').format('D MMM YYYY')
    : parsed.locale('en').format('MMM D, YYYY');
}

export function formatRelativeTime(
  dateStr: string | undefined,
  t: TranslateFn,
  locale?: LanguageCode,
): string {
  if (!dateStr) {
    return '';
  }
  const parsed = dayjs(dateStr);
  if (!parsed.isValid()) {
    return dateStr;
  }

  const diffSeconds = Math.max(0, Math.floor((Date.now() - parsed.valueOf()) / 1000));
  if (diffSeconds < 60) {
    return t('comments.justNow');
  }
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) {
    return t('comments.minutesAgo', { count: diffMinutes });
  }
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return t('comments.hoursAgo', { count: diffHours });
  }
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) {
    return t('comments.daysAgo', { count: diffDays });
  }
  if (locale) {
    return formatPostDate(dateStr, locale, true);
  }
  return parsed.format('D MMM YYYY');
}

export function formatLastSeenLabel(
  lastSeenAt: string | null | undefined,
  t: TranslateFn,
  locale?: LanguageCode,
): string {
  if (!lastSeenAt) {
    return '';
  }
  const parsed = dayjs(lastSeenAt);
  if (!parsed.isValid()) {
    return '';
  }
  const diffSeconds = Math.max(0, Math.floor((Date.now() - parsed.valueOf()) / 1000));
  if (diffSeconds < 60) {
    return t('chat.activeJustNow');
  }
  const relative = formatRelativeTime(lastSeenAt, t, locale);
  if (!relative) {
    return '';
  }
  return t('chat.activeAgo', { time: relative });
}

export function getAuthorInitials(fullName?: string, username?: string): string {
  const source = (fullName || username || 'U').trim();
  if (!source) {
    return 'U';
  }
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function isValidAvatarUrl(url?: string | null): boolean {
  return resolveMediaUrl(url).length > 0;
}
