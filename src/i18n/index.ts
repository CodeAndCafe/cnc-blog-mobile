import en from '../locales/en.json';
import ja from '../locales/ja.json';
import vi from '../locales/vi.json';
import type { LanguageCode } from '../types/models';

export const SUPPORTED_LOCALES: readonly LanguageCode[] = ['en', 'vi', 'ja'] as const;

export const LOCALE_LABELS: Record<LanguageCode, string> = {
  en: 'EN',
  vi: 'VI',
  ja: 'JA',
};

type NestedRecord = { [key: string]: string | NestedRecord };

const TRANSLATIONS: Record<LanguageCode, NestedRecord> = {
  en: en as unknown as NestedRecord,
  vi: vi as unknown as NestedRecord,
  ja: ja as unknown as NestedRecord,
};

function resolvePath(dict: NestedRecord, key: string): string | undefined {
  const parts = key.split('.');
  let current: string | NestedRecord | undefined = dict;
  for (const part of parts) {
    if (current && typeof current === 'object' && part in current) {
      current = current[part];
    } else {
      return undefined;
    }
  }
  return typeof current === 'string' ? current : undefined;
}

export function translate(
  locale: LanguageCode,
  key: string,
  params?: Record<string, string | number>,
): string {
  const template =
    resolvePath(TRANSLATIONS[locale], key) ??
    resolvePath(TRANSLATIONS.en, key) ??
    key;

  if (!params) {
    return template;
  }

  return template.replace(/\{\{(\w+)\}\}/g, (_, token: string) => {
    const value = params[token];
    return value !== undefined ? String(value) : `{{${token}}}`;
  });
}

export function getNextLocale(current: LanguageCode): LanguageCode {
  const index = SUPPORTED_LOCALES.indexOf(current);
  return SUPPORTED_LOCALES[(index + 1) % SUPPORTED_LOCALES.length];
}
