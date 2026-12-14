import type { IPostItem, IPostTranslation, LanguageCode } from '../types/models';

export const POST_LOCALE_ORDER: readonly LanguageCode[] = ['vi', 'en', 'ja'] as const;

export const POST_LOCALE_SHORT_LABELS: Record<LanguageCode, string> = {
  vi: 'VI',
  en: 'EN',
  ja: 'JA',
};

export interface LocalizedPostContent {
  title: string;
  description: string;
  content: string;
  resolvedLocale: LanguageCode;
  defaultLocale: LanguageCode;
  availableLocales: LanguageCode[];
  isFallback: boolean;
}

export function isSupportedPostLocale(value: unknown): value is LanguageCode {
  return value === 'vi' || value === 'en' || value === 'ja';
}

function hasTranslationText(entry: IPostTranslation | null | undefined): entry is IPostTranslation {
  if (!entry || typeof entry !== 'object') {
    return false;
  }
  return Boolean(
    (typeof entry.title === 'string' && entry.title.trim().length > 0) ||
      (typeof entry.description === 'string' && entry.description.trim().length > 0) ||
      (typeof entry.content === 'string' && entry.content.trim().length > 0),
  );
}

export function getPostAvailableLocales(
  post: Pick<IPostItem, 'defaultLocale' | 'availableLocales' | 'translations'> | null | undefined,
): LanguageCode[] {
  if (!post) {
    return [];
  }

  const found = new Set<LanguageCode>();
  if (Array.isArray(post.availableLocales)) {
    for (const loc of post.availableLocales) {
      if (isSupportedPostLocale(loc)) {
        found.add(loc);
      }
    }
  }
  if (post.translations && typeof post.translations === 'object') {
    for (const loc of POST_LOCALE_ORDER) {
      if (hasTranslationText(post.translations[loc])) {
        found.add(loc);
      }
    }
  }
  if (found.size === 0 && isSupportedPostLocale(post.defaultLocale)) {
    found.add(post.defaultLocale);
  }

  return POST_LOCALE_ORDER.filter((loc) => found.has(loc));
}

export function formatPostLocalesIndicator(locales: readonly LanguageCode[]): string {
  return locales.map((loc) => POST_LOCALE_SHORT_LABELS[loc]).join(' · ');
}

export function resolveLocalizedPost(
  post:
    | Pick<
        IPostItem,
        'title' | 'description' | 'content' | 'defaultLocale' | 'availableLocales' | 'translations'
      >
    | null
    | undefined,
  locale: LanguageCode = 'vi',
): LocalizedPostContent {
  const safeLocale: LanguageCode = isSupportedPostLocale(locale) ? locale : 'vi';
  if (!post) {
    return {
      title: '',
      description: '',
      content: '',
      resolvedLocale: safeLocale,
      defaultLocale: 'vi',
      availableLocales: [],
      isFallback: false,
    };
  }

  const explicitDefault = isSupportedPostLocale(post.defaultLocale) ? post.defaultLocale : undefined;
  const defaultLocale: LanguageCode = explicitDefault ?? 'vi';
  const availableLocales = getPostAvailableLocales(post);
  const translations = post.translations;

  const candidates: LanguageCode[] = [];
  const pushCandidate = (loc: LanguageCode) => {
    if (!candidates.includes(loc)) {
      candidates.push(loc);
    }
  };

  pushCandidate(safeLocale);
  pushCandidate(defaultLocale);
  pushCandidate('vi');
  pushCandidate('en');
  pushCandidate('ja');

  if (translations && typeof translations === 'object') {
    for (const candidate of candidates) {
      const entry = translations[candidate];
      if (hasTranslationText(entry)) {
        const title = entry.title?.trim() ? entry.title : post.title || '';
        const description = entry.description?.trim() ? entry.description : post.description || '';
        const content =
          typeof entry.content === 'string' && entry.content.trim().length > 0
            ? entry.content
            : post.content || '';
        return {
          title,
          description,
          content,
          resolvedLocale: candidate,
          defaultLocale,
          availableLocales,
          isFallback: candidate !== safeLocale,
        };
      }
    }
  }

  const hasExplicitLocaleMeta = Boolean(explicitDefault || availableLocales.length > 0);
  const fallbackLocale = explicitDefault ?? availableLocales[0] ?? safeLocale;

  return {
    title: post.title || '',
    description: post.description || '',
    content: post.content || '',
    resolvedLocale: fallbackLocale,
    defaultLocale,
    availableLocales,
    isFallback: hasExplicitLocaleMeta && fallbackLocale !== safeLocale,
  };
}
