import type { LocaleCode } from '../shell/shellTypes';

export interface NewYearLocaleTemplate {
  badge: string;
  farewell: string;
  greeting: string;
  subtitle: string;
  skip: string;
  ariaLabel: string;
}

export interface NewYearCopy {
  badge: string;
  farewell: string;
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
    badge: 'CODE & CAFE',
    farewell: 'Tạm biệt {{oldYear}}',
    greeting: 'Chúc Mừng Năm Mới {{newYear}}!',
    subtitle: 'Cùng Code & Cafe khởi đầu hành trình mới đầy cảm hứng',
    skip: 'Bỏ qua',
    ariaLabel: 'Chào mừng năm mới {{newYear}}',
  },
  en: {
    badge: 'CODE & CAFE',
    farewell: 'Farewell {{oldYear}}',
    greeting: 'Happy New Year {{newYear}}!',
    subtitle: 'Brewing fresh ideas and stories with Code & Cafe',
    skip: 'Skip',
    ariaLabel: 'New Year {{newYear}} Celebration',
  },
  ja: {
    badge: 'CODE & CAFE',
    farewell: 'さようなら {{oldYear}}',
    greeting: 'あけましておめでとう {{newYear}}！',
    subtitle: 'Code & Cafe と新しい一年をはじめましょう',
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
    badge: tpl.badge,
    farewell: interpolateYears(tpl.farewell, oldYear, newYear),
    greeting: interpolateYears(tpl.greeting, oldYear, newYear),
    subtitle: tpl.subtitle,
    skip: tpl.skip,
    ariaLabel: interpolateYears(tpl.ariaLabel, oldYear, newYear),
  };
}
