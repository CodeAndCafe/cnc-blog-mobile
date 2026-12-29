import type { LanguageCode } from '../types/models';
import { lookupTranslation } from './messages';

export const SUPPORTED_LOCALES: readonly LanguageCode[] = ['en', 'vi', 'ja'] as const;

export const LOCALE_LABELS: Record<LanguageCode, string> = {
  en: 'EN',
  vi: 'VI',
  ja: 'JA',
};

export function translate(
  locale: LanguageCode,
  key: string,
  params?: Record<string, string | number>,
): string {
  const template = lookupTranslation(locale, key) ?? key;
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
