import { resolveMediaUrl } from '../../api/client';
import type { IPostItem, LanguageCode } from '../../types/models';
import { POST_LOCALE_ORDER, isSupportedPostLocale } from '../../utils/postLocalization';

export const MAX_CATEGORIES = 5;
export const CATEGORY_DEBOUNCE_MS = 250;

export const COVER_IMAGE_PRESETS = [
  {
    id: 'violet',
    label: 'Violet',
    url: 'https://api.dicebear.com/7.x/shapes/png?seed=codeandcafe-editorial&size=256&backgroundColor=6941c6',
  },
  {
    id: 'indigo',
    label: 'Indigo',
    url: 'https://api.dicebear.com/7.x/shapes/png?seed=codeandcafe-rust-api&size=256&backgroundColor=3538cd',
  },
  {
    id: 'ocean',
    label: 'Ocean',
    url: 'https://api.dicebear.com/7.x/shapes/png?seed=codeandcafe-mobile&size=256&backgroundColor=026aa2',
  },
] as const;

const KNOWN_HTML_TAG_REGEX =
  /<\/?(?:p|div|span|h[1-6]|blockquote|pre|code|ul|ol|li|br|hr|img|a|strong|b|em|i|u|s|del|section|article|header|footer|figure|figcaption|table|thead|tbody|tr|th|td)\b[^>]*>/i;

const DANGEROUS_BLOCK_TAG_NAMES = [
  'script',
  'style',
  'iframe',
  'object',
  'svg',
  'noscript',
  'template',
] as const;

export type ComposerMode = 'edit' | 'preview';

export interface FieldErrors {
  title?: string;
  description?: string;
  image?: string;
  categories?: string;
  content?: string;
}

export interface LocaleDraft {
  title: string;
  description: string;
  content: string;
}

export type LocaleDrafts = Record<LanguageCode, LocaleDraft>;
export type DraftStatus = 'empty' | 'partial' | 'complete';

function escapeHtmlText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function isAllowedCoverImageUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) {
    return false;
  }
  return resolveMediaUrl(trimmed).length > 0;
}

export function sanitizeDraftHtml(html: string): string {
  let cleaned = html;

  for (const tag of DANGEROUS_BLOCK_TAG_NAMES) {
    // Strip paired dangerous blocks including closing tags with trailing whitespace like </script >
    const pairedRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi');
    cleaned = cleaned.replace(pairedRe, '');
    // Strip unclosed dangerous tags to end of input
    const unclosedRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*$`, 'gi');
    cleaned = cleaned.replace(unclosedRe, '');
    // Strip stray closing dangerous tags
    const strayCloseRe = new RegExp(`<\\/${tag}\\s*>`, 'gi');
    cleaned = cleaned.replace(strayCloseRe, '');
  }

  // Strip void dangerous tags (<embed>, <link>, <meta>, <base>)
  cleaned = cleaned.replace(/<(?:embed|link|meta|base)\b[^>]*\/?>/gi, '');

  // Strip inline event handler attributes (on*=)
  cleaned = cleaned.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // Neutralize dangerous URI schemes inside href/src attributes
  cleaned = cleaned.replace(
    /\b(src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (full, attr: string, dq?: string, sq?: string, bare?: string) => {
      const val = (dq ?? sq ?? bare ?? '').replace(/[\u0000-\u0020]+/g, '').toLowerCase();
      if (
        val.startsWith('javascript:') ||
        val.startsWith('vbscript:') ||
        val.startsWith('file:') ||
        val.startsWith('data:text/html') ||
        val.startsWith('data:image/svg+xml')
      ) {
        return `${attr}=""`;
      }
      return full;
    },
  );

  return cleaned.trim();
}

export function formatContentToHtml(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }
  if (KNOWN_HTML_TAG_REGEX.test(trimmed)) {
    return sanitizeDraftHtml(trimmed);
  }
  const paragraphs = trimmed
    .replace(/\r\n/g, '\n')
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  return paragraphs.map((paragraph) => `<p>${escapeHtmlText(paragraph)}</p>`).join('\n');
}

export function createEmptyDrafts(): LocaleDrafts {
  return {
    vi: { title: '', description: '', content: '' },
    en: { title: '', description: '', content: '' },
    ja: { title: '', description: '', content: '' },
  };
}

export function getDraftStatus(draft: LocaleDraft): DraftStatus {
  const hasTitle = draft.title.trim().length > 0;
  const hasDesc = draft.description.trim().length > 0;
  const hasContent = draft.content.trim().length > 0;
  if (!hasTitle && !hasDesc && !hasContent) {
    return 'empty';
  }
  if (hasTitle && hasDesc && hasContent) {
    return 'complete';
  }
  return 'partial';
}

export function hasPostBodyContent(post: IPostItem | null | undefined): boolean {
  if (!post) {
    return false;
  }
  if (post.content?.trim()) {
    return true;
  }
  if (post.translations && typeof post.translations === 'object') {
    return POST_LOCALE_ORDER.some((loc) => Boolean(post.translations?.[loc]?.content?.trim()));
  }
  return false;
}

export function seedDraftsFromPost(
  post: IPostItem | null | undefined,
  appLocale: LanguageCode,
): {
  drafts: LocaleDrafts;
  defaultLocale: LanguageCode;
  activeLocale: LanguageCode;
} {
  const safeAppLocale: LanguageCode = isSupportedPostLocale(appLocale) ? appLocale : 'vi';
  if (!post) {
    return {
      drafts: createEmptyDrafts(),
      defaultLocale: safeAppLocale,
      activeLocale: safeAppLocale,
    };
  }

  const resolvedDefault: LanguageCode = isSupportedPostLocale(post.defaultLocale)
    ? post.defaultLocale
    : 'vi';
  const drafts = createEmptyDrafts();

  if (post.translations && typeof post.translations === 'object') {
    for (const loc of POST_LOCALE_ORDER) {
      const entry = post.translations[loc];
      if (entry) {
        drafts[loc] = {
          title: typeof entry.title === 'string' ? entry.title : '',
          description: typeof entry.description === 'string' ? entry.description : '',
          content: typeof entry.content === 'string' ? entry.content : '',
        };
      }
    }
  }

  if (
    getDraftStatus(drafts[resolvedDefault]) === 'empty' &&
    (post.title?.trim() || post.description?.trim() || post.content?.trim())
  ) {
    drafts[resolvedDefault] = {
      title: post.title || '',
      description: post.description || '',
      content: post.content || '',
    };
  } else if (!drafts[resolvedDefault].content.trim() && post.content?.trim()) {
    drafts[resolvedDefault] = {
      ...drafts[resolvedDefault],
      content: post.content,
    };
  }

  const activeLocale: LanguageCode =
    getDraftStatus(drafts[safeAppLocale]) !== 'empty' ? safeAppLocale : resolvedDefault;

  return {
    drafts,
    defaultLocale: resolvedDefault,
    activeLocale,
  };
}
