import type { IPostItem, LanguageCode } from '../types/models';
import { resolveLocalizedPost } from './postLocalization';

export const PUBLIC_SITE_ORIGIN = 'https://codeandcafe.com';

export type MobileSharePlatformId =
  | 'facebook'
  | 'x'
  | 'linkedin'
  | 'telegram'
  | 'threads'
  | 'reddit'
  | 'whatsapp';

export interface MobileShareOption {
  id: MobileSharePlatformId;
  label: string;
  url: string;
  accent: string;
}

export interface NativeSharePayload {
  title: string;
  text: string;
  url: string;
}

const PLATFORM_ICON_CACHE = new Map<MobileSharePlatformId, string>();

export function buildCanonicalPostUrl(
  post: Pick<IPostItem, 'slug' | 'id' | '_id' | 'title'>,
): string {
  'background only';
  const rawRef = (post.slug || post.id || post._id || '').trim().replace(/^\/+|\/+$/g, '');
  if (!rawRef) {
    return PUBLIC_SITE_ORIGIN;
  }
  const encodedPath = rawRef
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `${PUBLIC_SITE_ORIGIN}/blogs/${encodedPath}`;
}

export function buildNativeSharePayload(
  post: IPostItem,
  locale?: LanguageCode,
): NativeSharePayload {
  'background only';
  const localized = resolveLocalizedPost(post, locale ?? post.defaultLocale ?? 'vi');
  const title = localized.title.trim() || 'Code & Cafe';
  const description = localized.description.trim() || '';
  const url = buildCanonicalPostUrl(post);
  const text = description ? `${title}\n${description}` : title;
  return { title, text, url };
}

export function buildMobileSharePlatforms(
  post: IPostItem,
  locale?: LanguageCode,
): MobileShareOption[] {
  'background only';
  const localized = resolveLocalizedPost(post, locale ?? post.defaultLocale ?? 'vi');
  const title = localized.title.trim() || 'Code & Cafe';
  const url = buildCanonicalPostUrl(post);
  const encodedUrl = encodeURIComponent(url);
  const encodedTitle = encodeURIComponent(title);
  const encodedLine = encodeURIComponent(`${title}\n${url}`);
  const encodedInline = encodeURIComponent(`${title} ${url}`);

  return [
    {
      id: 'facebook',
      label: 'Facebook',
      url: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}&quote=${encodedTitle}`,
      accent: '#1877F2',
    },
    {
      id: 'x',
      label: 'X / Twitter',
      url: `https://twitter.com/intent/tweet?url=${encodedUrl}&text=${encodedTitle}`,
      accent: '#1D1D20',
    },
    {
      id: 'linkedin',
      label: 'LinkedIn',
      url: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`,
      accent: '#0A66C2',
    },
    {
      id: 'telegram',
      label: 'Telegram',
      url: `https://t.me/share/url?url=${encodedUrl}&text=${encodedTitle}`,
      accent: '#229ED9',
    },
    {
      id: 'threads',
      label: 'Threads',
      url: `https://www.threads.net/intent/post?text=${encodedLine}`,
      accent: '#18181B',
    },
    {
      id: 'reddit',
      label: 'Reddit',
      url: `https://www.reddit.com/submit?url=${encodedUrl}&title=${encodedTitle}`,
      accent: '#FF4500',
    },
    {
      id: 'whatsapp',
      label: 'WhatsApp',
      url: `https://api.whatsapp.com/send?text=${encodedInline}`,
      accent: '#25D366',
    },
  ];
}

function getPlatformIconInnerSvg(id: MobileSharePlatformId): string {
  'background only';
  switch (id) {
    case 'facebook':
      return '<path fill="#FFFFFF" d="M13.6 21v-7.7h2.6l.4-3h-3V8.4c0-.9.3-1.5 1.5-1.5h1.6V4.2c-.3 0-1.3-.1-2.4-.1-2.4 0-4 1.5-4 4.1v2.1H7.7v3h2.6V21h3.3Z"/>';
    case 'x':
      return '<path fill="#FFFFFF" d="M17.8 4h2.8l-6.1 7 7.2 9h-5.6l-4.4-5.7L6.7 20H3.9l6.5-7.4L3.5 4h5.7l4 5.2L17.8 4Zm-1 14.3h1.5L8.4 5.6H6.8l10 12.7Z"/>';
    case 'linkedin':
      return '<path fill="#FFFFFF" d="M6.8 8.7a1.9 1.9 0 1 1 0-3.8 1.9 1.9 0 0 1 0 3.8ZM5.2 19.5V10h3.2v9.5H5.2Zm5.1 0V10h3.1v1.3h.1c.4-.8 1.5-1.6 3-1.6 3.2 0 3.8 2.1 3.8 4.8v5h-3.2v-4.4c0-1.1 0-2.4-1.5-2.4s-1.7 1.2-1.7 2.3v4.5h-3.6Z"/>';
    case 'telegram':
      return '<path fill="#FFFFFF" d="M20.6 5.2 17.8 18.4c-.2 1-.8 1.2-1.6.7l-4.4-3.3-2.1 2c-.2.2-.4.4-.9.4l.3-4.5 8.2-7.4c.4-.3-.1-.5-.6-.2l-10.1 6.4-4.3-1.3c-.9-.3-.9-.9.2-1.4l16.9-6.5c.8-.3 1.5.2 1.2 1.5Z"/>';
    case 'threads':
      return '<path fill="none" stroke="#FFFFFF" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" d="M16.8 11.4c-.2-3.4-2.1-5.4-5-5.4-2.8 0-4.8 1.7-5 4.2m9.8 1.4c.2 3.3-1.6 5.6-4.9 5.6-2.8 0-4.8-1.6-4.8-4 0-2 1.5-3.4 4-3.5 1.8-.1 3.3.4 4.1 1.4.4.5.6 1.2.6 2 0 1.4-.9 2.3-2.3 2.3-1.2 0-2-.7-2-1.7 0-1 .8-1.7 2-1.7.7 0 1.3.2 1.8.6"/><circle cx="12" cy="12" r="9.2" fill="none" stroke="#FFFFFF" stroke-width="1.6"/>';
    case 'reddit':
      return '<circle cx="12" cy="13.4" r="6" fill="none" stroke="#FFFFFF" stroke-width="1.8"/><circle cx="9.8" cy="13.2" r="1.1" fill="#FFFFFF"/><circle cx="14.2" cy="13.2" r="1.1" fill="#FFFFFF"/><path d="M9.6 16c.8.6 1.6.9 2.4.9s1.6-.3 2.4-.9" fill="none" stroke="#FFFFFF" stroke-width="1.6" stroke-linecap="round"/><path d="M12 7.4 13.6 4l3.1.7" fill="none" stroke="#FFFFFF" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><circle cx="18" cy="5" r="1.3" fill="#FFFFFF"/>';
    case 'whatsapp':
      return '<path fill="none" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M20 11.7a8 8 0 0 1-11.9 7L4 20l1.3-3.9A8 8 0 1 1 20 11.7Z"/><path fill="none" stroke="#FFFFFF" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" d="M9.3 8.8c.2-.4.5-.4.8-.4h.6c.2 0 .4.1.5.4l.7 1.6c.1.2.1.5-.1.7l-.5.6c.5.9 1.2 1.6 2.1 2.1l.6-.5c.2-.2.5-.2.7-.1l1.6.7c.3.1.4.3.4.5v.6c0 .3 0 .6-.4.8-.6.4-1.7.5-3.2-.1-1.6-.7-3.4-2.5-4.1-4.1-.6-1.5-.5-2.6-.1-3.2Z"/>';
  }
}

export function buildPlatformIconDataUri(id: MobileSharePlatformId): string {
  'background only';
  const cached = PLATFORM_ICON_CACHE.get(id);
  if (cached) {
    return cached;
  }
  const inner = getPlatformIconInnerSvg(id);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${inner}</svg>`;
  const uri = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  PLATFORM_ICON_CACHE.set(id, uri);
  return uri;
}
