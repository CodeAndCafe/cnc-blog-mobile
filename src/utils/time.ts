import dayjs from 'dayjs';

export type TranslateFn = (key: string, params?: Record<string, string | number>) => string;

export function formatRelativeTime(dateStr: string | undefined, t: TranslateFn): string {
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
  return parsed.format('D MMM YYYY');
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

export function isValidAvatarUrl(url?: string): boolean {
  if (!url) {
    return false;
  }
  const trimmed = url.trim();
  if (!trimmed) {
    return false;
  }
  return (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    (trimmed.startsWith('/') && !trimmed.startsWith('//'))
  );
}
