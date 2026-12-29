import { isWinterSnowSeason } from '../winter/winterSeason';
import type {
  A11yFlags,
  LocaleCode,
  ThemeMode,
  ThemePreference,
  ThemePresetId,
} from './shellTypes';

export const PRESET_CANVAS: Record<
  ThemePresetId,
  { light: string; dark: string; fgLight: string; fgDark: string }
> = {
  'apple-glass': { light: '#f2f2f7', dark: '#07080c', fgLight: '#1c1c1e', fgDark: '#f5f5f7' },
  'espresso-roast': { light: '#f6f1ea', dark: '#110d0b', fgLight: '#261b14', fgDark: '#f5ede4' },
  'cyber-indigo': { light: '#f4f5fb', dark: '#090d1f', fgLight: '#111322', fgDark: '#f4f6ff' },
  'matcha-zen': { light: '#f2f5f0', dark: '#0b120e', fgLight: '#19241b', fgDark: '#ecf4ee' },
  'nordic-aurora': { light: '#eef3f8', dark: '#0c131d', fgLight: '#14202e', fgDark: '#edf4fb' },
  'rose-noir': { light: '#faf2f4', dark: '#141019', fgLight: '#281820', fgDark: '#f7eef3' },
  catppuccin: { light: '#eff1f5', dark: '#181825', fgLight: '#353852', fgDark: '#cdd6f4' },
  'tokyo-night': { light: '#eceef5', dark: '#1a1b26', fgLight: '#1f2c52', fgDark: '#c0caf5' },
  dracula: { light: '#f5f0dc', dark: '#21222c', fgLight: '#1f1f1f', fgDark: '#f8f8f2' },
  gruvbox: { light: '#f5edcc', dark: '#1d2021', fgLight: '#282828', fgDark: '#ebdbb2' },
  solarized: { light: '#fdf6e3', dark: '#002b36', fgLight: '#173c47', fgDark: '#e4ecea' },
  kanagawa: { light: '#f2ecbc', dark: '#1f1f28', fgLight: '#2d2d3d', fgDark: '#dcd7ba' },
  'monokai-pro': { light: '#f5efec', dark: '#2d2a2e', fgLight: '#29242a', fgDark: '#fcfcfa' },
  'geist-mono': { light: '#fafafa', dark: '#000000', fgLight: '#171717', fgDark: '#ededed' },
};

export function normalizeThemePreset(raw: unknown): ThemePresetId {
  if (typeof raw === 'string' && raw in PRESET_CANVAS) {
    return raw as ThemePresetId;
  }
  return 'apple-glass';
}

export function detectSystemTheme(): ThemeMode {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
  } catch {
    // Fall back to dark when matchMedia is unavailable.
  }
  return 'dark';
}

export function detectA11yFlags(): A11yFlags {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return {
        reduceTransparency: window.matchMedia('(prefers-reduced-transparency: reduce)').matches,
        reduceMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        moreContrast: window.matchMedia('(prefers-contrast: more)').matches,
      };
    }
  } catch {
    // Fall back to false when matchMedia is unavailable.
  }
  return {
    reduceTransparency: false,
    reduceMotion: false,
    moreContrast: false,
  };
}

export function normalizeThemeMode(raw: unknown): ThemeMode {
  return raw === 'light' ? 'light' : 'dark';
}

export function normalizeThemePreference(raw: unknown): ThemePreference {
  if (raw === 'light' || raw === 'dark' || raw === 'system') {
    return raw;
  }
  return 'system';
}

export function resolveTheme(preference: ThemePreference, systemTheme: ThemeMode): ThemeMode {
  return preference === 'system' ? systemTheme : preference;
}

export function normalizeLocale(raw: unknown): LocaleCode {
  if (raw === 'en' || raw === 'ja') return raw;
  return 'vi';
}

export function isSafeHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function fallbackCopyToClipboard(text: string): boolean {
  if (!text) return false;
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === 'function'
    ) {
      void navigator.clipboard.writeText(text).catch(() => {});
      return true;
    }
  } catch {
    // Fall through to execCommand fallback.
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function applyDocumentTheme(theme: ThemeMode, preset: ThemePresetId = 'apple-glass'): void {
  const colors = PRESET_CANVAS[preset] ?? PRESET_CANVAS['apple-glass'];
  const bg = theme === 'light' ? colors.light : colors.dark;
  const fg = theme === 'light' ? colors.fgLight : colors.fgDark;
  document.documentElement.dataset.bootTheme = theme;
  document.documentElement.dataset.bootPreset = preset;
  document.documentElement.style.colorScheme = theme;
  document.documentElement.style.setProperty('--boot-bg', bg);
  document.documentElement.style.setProperty('--boot-fg', fg);
  document.documentElement.style.backgroundColor = bg;
  document.documentElement.style.color = fg;
  if (document.body) {
    document.body.style.backgroundColor = bg;
    document.body.style.color = fg;
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', bg);
  }
}

export function parseSnowfallEnabled(raw: unknown): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (normalized === 'false' || normalized === '0' || normalized === 'off') {
      return false;
    }
    if (normalized === 'true' || normalized === '1' || normalized === 'on') {
      return true;
    }
  }
  return true;
}

export function applySnowfallDomState(enabled: boolean, suppressed?: boolean): void {
  try {
    document.documentElement.dataset.snowfall =
      enabled && isWinterSnowSeason() ? 'on' : 'off';
    if (typeof suppressed === 'boolean') {
      document.documentElement.dataset.snowfallLayer = suppressed ? 'behind' : 'ambient';
    }
  } catch {
    // Ignore DOM attribute errors.
  }
}
