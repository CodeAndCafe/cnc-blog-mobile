import type { ThemeMode, ThemePresetId } from '../types/models';

export interface MobileThemePresetColors {
  canvasBg: string;
  cardBg: string;
  inkPrimary: string;
  inkSecondary: string;
  inkMuted: string;
  placeholderInk: string;
  accentFill: string;
  accentInk: string;
  brandAmp: string;
  pillSelectedBg: string;
  pillSelectedFg: string;
  successInk: string;
  dangerInk: string;
  infoInk: string;
  warningInk: string;
}

export interface MobileThemePresetMeta {
  id: ThemePresetId;
  name: string;
  labelKey: string;
  descKey: string;
  light: MobileThemePresetColors;
  dark: MobileThemePresetColors;
}

export const DEFAULT_THEME_PRESET: ThemePresetId = 'apple-glass';

export const MOBILE_THEME_PRESETS: readonly MobileThemePresetMeta[] = [
  {
    id: 'apple-glass',
    name: 'Liquid Glass',
    labelKey: 'pages.profile.presetAppleGlass',
    descKey: 'pages.profile.presetAppleGlassDesc',
    light: {
      canvasBg: '#f2f2f7',
      cardBg: '#ffffff',
      inkPrimary: '#1c1c1e',
      inkSecondary: '#636366',
      inkMuted: '#6e6e73',
      placeholderInk: '#667085',
      accentFill: '#0071e3',
      accentInk: '#0066cc',
      brandAmp: '#a85218',
      pillSelectedBg: '#1c1c1e',
      pillSelectedFg: '#ffffff',
      successInk: '#166534',
      dangerInk: '#c92a2a',
      infoInk: '#0066cc',
      warningInk: '#9a4408',
    },
    dark: {
      canvasBg: '#07080c',
      cardBg: '#15161c',
      inkPrimary: '#f5f5f7',
      inkSecondary: '#a1a1a6',
      inkMuted: '#8e8e93',
      placeholderInk: '#c0c5d0',
      accentFill: '#0a84ff',
      accentInk: '#409cff',
      brandAmp: '#d9823b',
      pillSelectedBg: '#f5f5f7',
      pillSelectedFg: '#111318',
      successInk: '#4ade80',
      dangerInk: '#ff6961',
      infoInk: '#64d2ff',
      warningInk: '#ffb340',
    },
  },
  {
    id: 'espresso-roast',
    name: 'Espresso Craft',
    labelKey: 'pages.profile.presetEspresso',
    descKey: 'pages.profile.presetEspressoDesc',
    light: {
      canvasBg: '#f6f1ea',
      cardBg: '#fffdf9',
      inkPrimary: '#261b14',
      inkSecondary: '#6f5b4e',
      inkMuted: '#7c675a',
      placeholderInk: '#7c675a',
      accentFill: '#b45318',
      accentInk: '#9a4310',
      brandAmp: '#a85218',
      pillSelectedBg: '#261b14',
      pillSelectedFg: '#fffdf9',
      successInk: '#166534',
      dangerInk: '#c92a2a',
      infoInk: '#9a4310',
      warningInk: '#9a4408',
    },
    dark: {
      canvasBg: '#110d0b',
      cardBg: '#1c1613',
      inkPrimary: '#f5ede4',
      inkSecondary: '#b8a696',
      inkMuted: '#9e8c7d',
      placeholderInk: '#b8a696',
      accentFill: '#c4621d',
      accentInk: '#f0a35e',
      brandAmp: '#d9823b',
      pillSelectedBg: '#f5ede4',
      pillSelectedFg: '#140f0c',
      successInk: '#4ade80',
      dangerInk: '#ff6961',
      infoInk: '#f0a35e',
      warningInk: '#ffb340',
    },
  },
  {
    id: 'cyber-indigo',
    name: 'Linear Indigo',
    labelKey: 'pages.profile.presetIndigo',
    descKey: 'pages.profile.presetIndigoDesc',
    light: {
      canvasBg: '#f4f5fb',
      cardBg: '#ffffff',
      inkPrimary: '#111322',
      inkSecondary: '#5b627a',
      inkMuted: '#667085',
      placeholderInk: '#667085',
      accentFill: '#6344e6',
      accentInk: '#5538cf',
      brandAmp: '#a85218',
      pillSelectedBg: '#111322',
      pillSelectedFg: '#ffffff',
      successInk: '#166534',
      dangerInk: '#c92a2a',
      infoInk: '#5538cf',
      warningInk: '#9a4408',
    },
    dark: {
      canvasBg: '#090d1f',
      cardBg: '#12172f',
      inkPrimary: '#f4f6ff',
      inkSecondary: '#a8b1cc',
      inkMuted: '#8b95b5',
      placeholderInk: '#b7c0db',
      accentFill: '#7c5cff',
      accentInk: '#a78bfa',
      brandAmp: '#d9823b',
      pillSelectedBg: '#f4f6ff',
      pillSelectedFg: '#090d1f',
      successInk: '#4ade80',
      dangerInk: '#ff6961',
      infoInk: '#a78bfa',
      warningInk: '#ffb340',
    },
  },
  {
    id: 'matcha-zen',
    name: 'Matcha Studio',
    labelKey: 'pages.profile.presetMatcha',
    descKey: 'pages.profile.presetMatchaDesc',
    light: {
      canvasBg: '#f2f5f0',
      cardBg: '#fbfdf9',
      inkPrimary: '#19241b',
      inkSecondary: '#536456',
      inkMuted: '#5d7061',
      placeholderInk: '#5d7061',
      accentFill: '#2e7d5b',
      accentInk: '#1f6647',
      brandAmp: '#a85218',
      pillSelectedBg: '#19241b',
      pillSelectedFg: '#fbfdf9',
      successInk: '#1f6647',
      dangerInk: '#c92a2a',
      infoInk: '#1f6647',
      warningInk: '#9a4408',
    },
    dark: {
      canvasBg: '#0b120e',
      cardBg: '#131e18',
      inkPrimary: '#ecf4ee',
      inkSecondary: '#9bb0a1',
      inkMuted: '#829b8a',
      placeholderInk: '#a4b9aa',
      accentFill: '#1f8a5f',
      accentInk: '#4ade80',
      brandAmp: '#d9823b',
      pillSelectedBg: '#ecf4ee',
      pillSelectedFg: '#0b120e',
      successInk: '#4ade80',
      dangerInk: '#ff6961',
      infoInk: '#5eead4',
      warningInk: '#ffb340',
    },
  },
  {
    id: 'nordic-aurora',
    name: 'Nordic Frost',
    labelKey: 'pages.profile.presetNordic',
    descKey: 'pages.profile.presetNordicDesc',
    light: {
      canvasBg: '#eef3f8',
      cardBg: '#ffffff',
      inkPrimary: '#14202e',
      inkSecondary: '#526478',
      inkMuted: '#5d7187',
      placeholderInk: '#5d7187',
      accentFill: '#0277b5',
      accentInk: '#0369a1',
      brandAmp: '#a85218',
      pillSelectedBg: '#14202e',
      pillSelectedFg: '#ffffff',
      successInk: '#166534',
      dangerInk: '#c92a2a',
      infoInk: '#0369a1',
      warningInk: '#9a4408',
    },
    dark: {
      canvasBg: '#0c131d',
      cardBg: '#15202e',
      inkPrimary: '#edf4fb',
      inkSecondary: '#9ab0c7',
      inkMuted: '#7f98b3',
      placeholderInk: '#a5bbd1',
      accentFill: '#0284c7',
      accentInk: '#7dd3fc',
      brandAmp: '#d9823b',
      pillSelectedBg: '#edf4fb',
      pillSelectedFg: '#0c131d',
      successInk: '#4ade80',
      dangerInk: '#ff6961',
      infoInk: '#7dd3fc',
      warningInk: '#ffb340',
    },
  },
  {
    id: 'rose-noir',
    name: 'Sakura Velvet',
    labelKey: 'pages.profile.presetRose',
    descKey: 'pages.profile.presetRoseDesc',
    light: {
      canvasBg: '#faf2f4',
      cardBg: '#fffcfd',
      inkPrimary: '#281820',
      inkSecondary: '#755764',
      inkMuted: '#826270',
      placeholderInk: '#826270',
      accentFill: '#be2b60',
      accentInk: '#a82455',
      brandAmp: '#a85218',
      pillSelectedBg: '#281820',
      pillSelectedFg: '#fffcfd',
      successInk: '#166534',
      dangerInk: '#c92a2a',
      infoInk: '#a82455',
      warningInk: '#9a4408',
    },
    dark: {
      canvasBg: '#141019',
      cardBg: '#1f1927',
      inkPrimary: '#f7eef3',
      inkSecondary: '#baa7b8',
      inkMuted: '#9c889b',
      placeholderInk: '#c2b0c0',
      accentFill: '#db3d78',
      accentInk: '#f9a8d4',
      brandAmp: '#d9823b',
      pillSelectedBg: '#f7eef3',
      pillSelectedFg: '#141019',
      successInk: '#4ade80',
      dangerInk: '#ff6961',
      infoInk: '#f9a8d4',
      warningInk: '#ffb340',
    },
  },
];

const PRESET_SET: ReadonlySet<string> = new Set(MOBILE_THEME_PRESETS.map((p) => p.id));

export function isValidThemePreset(raw: unknown): raw is ThemePresetId {
  return typeof raw === 'string' && PRESET_SET.has(raw);
}

export function normalizeThemePreset(raw: unknown): ThemePresetId {
  return isValidThemePreset(raw) ? raw : DEFAULT_THEME_PRESET;
}

export function getMobileThemePreset(preset: ThemePresetId): MobileThemePresetMeta {
  return MOBILE_THEME_PRESETS.find((item) => item.id === preset) ?? MOBILE_THEME_PRESETS[0];
}

export function getPresetPaletteColors(
  preset: ThemePresetId,
  theme: ThemeMode,
): MobileThemePresetColors {
  const meta = getMobileThemePreset(preset);
  return theme === 'light' ? meta.light : meta.dark;
}
