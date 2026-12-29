import en from '../locales/en.json';
import ja from '../locales/ja.json';
import vi from '../locales/vi.json';
import type { LanguageCode } from '../types/models';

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

export function lookupTranslation(locale: LanguageCode, key: string): string | undefined {
  return resolvePath(TRANSLATIONS[locale], key) ?? resolvePath(TRANSLATIONS.en, key);
}
