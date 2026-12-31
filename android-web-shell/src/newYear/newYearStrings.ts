import type { LocaleCode } from '../shell/shellTypes';

export interface NewYearLocaleTemplate {
  farewell: string;
  welcome: string;
  greeting: string;
  subtitle: string;
  skip: string;
  ariaLabel: string;
}

export interface NewYearCopy {
  farewell: string;
  welcome: string;
  greeting: string;
  subtitle: string;
  skip: string;
  ariaLabel: string;
}

/**
 * Mirrors the `newYear` section in `src/locales/{vi,en,ja}.json` so the lazy
 * shell overlay stays lightweight without bundling the full Lynx locale JSONs.
 * Verified 1:1 against `src/locales/*.json` in unit tests.
 */
export const NEW_YEAR_LOCALE_TEMPLATES: Record<LocaleCode, NewYearLocaleTemplate> = {
  vi: {
    farewell: 'Tạm biệt {{oldYear}}',
    welcome: 'Chào {{newYear}}',
    greeting: 'Chúc Mừng Năm Mới {{newYear}}',
    subtitle: 'Khởi đầu rực rỡ cùng Code & Cafe',
    skip: 'Bỏ qua',
    ariaLabel: 'Chào mừng năm mới {{newYear}}',
  },
  en: {
    farewell: 'Farewell {{oldYear}}',
    welcome: 'Welcome {{newYear}}',
    greeting: 'Happy New Year {{newYear}}',
    subtitle: 'Wishing you a brilliant year with Code & Cafe',
    skip: 'Skip',
    ariaLabel: 'New Year {{newYear}} Celebration',
  },
  ja: {
    farewell: 'さようなら {{oldYear}}',
    welcome: 'ようこそ {{newYear}}',
    greeting: 'あけましておめでとう {{newYear}}',
    subtitle: 'Code & Cafe と輝く一年の幕開けを',
    skip: 'スキップ',
    ariaLabel: '新年 {{newYear}} のお祝い',
  },
};

function interpolateYears(template: string, oldYear: number, newYear: number): string {
  return template
    .replace(/\{\{oldYear\}\}/g, String(oldYear))
    .replace(/\{\{newYear\}\}/g, String(newYear));
}

export function getNewYearCopy(
  locale: LocaleCode,
  oldYear: number,
  newYear: number,
): NewYearCopy {
  const tpl = NEW_YEAR_LOCALE_TEMPLATES[locale] ?? NEW_YEAR_LOCALE_TEMPLATES.vi;
  return {
    farewell: interpolateYears(tpl.farewell, oldYear, newYear),
    welcome: interpolateYears(tpl.welcome, oldYear, newYear),
    greeting: interpolateYears(tpl.greeting, oldYear, newYear),
    subtitle: tpl.subtitle,
    skip: tpl.skip,
    ariaLabel: interpolateYears(tpl.ariaLabel, oldYear, newYear),
  };
}
