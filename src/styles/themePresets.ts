import type { ThemeMode, ThemePresetId } from '../types/models';

export type MobileThemePresetCategory = 'signature' | 'iconic';

export interface MobileThemePresetColors {
  canvasBg: string;
  cardBg: string;
  inkPrimary: string;
  inkSecondary: string;
  inkMuted: string;
  placeholderInk: string;
  accentFill: string;
  accentFg: string;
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
  category: MobileThemePresetCategory;
  labelKey: string;
  descKey: string;
  light: MobileThemePresetColors;
  dark: MobileThemePresetColors;
}

export const DEFAULT_THEME_PRESET: ThemePresetId = 'apple-glass';

type PresetRow = readonly [ThemePresetId, string, 0 | 1, string, string, string];

function unpackPalette(packed: string): MobileThemePresetColors {
  const c = packed.split('|');
  return {
    canvasBg: c[0],
    cardBg: c[1],
    inkPrimary: c[2],
    inkSecondary: c[3],
    inkMuted: c[4],
    placeholderInk: c[5],
    accentFill: c[6],
    accentFg: c[7],
    accentInk: c[8],
    brandAmp: c[9],
    pillSelectedBg: c[10],
    pillSelectedFg: c[11],
    successInk: c[12],
    dangerInk: c[13],
    infoInk: c[14],
    warningInk: c[15],
  };
}

const PRESET_ROWS: readonly PresetRow[] = [
  ["apple-glass", "Liquid Glass", 0, "presetAppleGlass", "#f2f2f7|#ffffff|#1c1c1e|#636366|#6e6e73|#667085|#0071e3|#ffffff|#0066cc|#a85218|#1c1c1e|#ffffff|#166534|#c92a2a|#0066cc|#9a4408", "#07080c|#15161c|#f5f5f7|#a1a1a6|#8e8e93|#c0c5d0|#0a84ff|#ffffff|#409cff|#d9823b|#f5f5f7|#111318|#4ade80|#ff6961|#64d2ff|#ffb340"],
  ["espresso-roast", "Espresso Craft", 0, "presetEspresso", "#f6f1ea|#fffdf9|#261b14|#6f5b4e|#7c675a|#7c675a|#b45318|#ffffff|#9a4310|#a85218|#261b14|#fffdf9|#166534|#c92a2a|#9a4310|#9a4408", "#110d0b|#1c1613|#f5ede4|#b8a696|#9e8c7d|#b8a696|#c4621d|#ffffff|#f0a35e|#d9823b|#f5ede4|#140f0c|#4ade80|#ff6961|#f0a35e|#ffb340"],
  ["cyber-indigo", "Linear Indigo", 0, "presetIndigo", "#f4f5fb|#ffffff|#111322|#5b627a|#667085|#667085|#6344e6|#ffffff|#5538cf|#a85218|#111322|#ffffff|#166534|#c92a2a|#5538cf|#9a4408", "#090d1f|#12172f|#f4f6ff|#a8b1cc|#8b95b5|#b7c0db|#7c5cff|#ffffff|#a78bfa|#d9823b|#f4f6ff|#090d1f|#4ade80|#ff6961|#a78bfa|#ffb340"],
  ["matcha-zen", "Matcha Studio", 0, "presetMatcha", "#f2f5f0|#fbfdf9|#19241b|#536456|#5d7061|#5d7061|#2e7d5b|#ffffff|#1f6647|#a85218|#19241b|#fbfdf9|#1f6647|#c92a2a|#1f6647|#9a4408", "#0b120e|#131e18|#ecf4ee|#9bb0a1|#829b8a|#a4b9aa|#1f8a5f|#ffffff|#4ade80|#d9823b|#ecf4ee|#0b120e|#4ade80|#ff6961|#5eead4|#ffb340"],
  ["nordic-aurora", "Nordic Frost", 0, "presetNordic", "#eef3f8|#ffffff|#14202e|#526478|#5d7187|#5d7187|#0277b5|#ffffff|#0369a1|#a85218|#14202e|#ffffff|#166534|#c92a2a|#0369a1|#9a4408", "#0c131d|#15202e|#edf4fb|#9ab0c7|#7f98b3|#a5bbd1|#0284c7|#ffffff|#7dd3fc|#d9823b|#edf4fb|#0c131d|#4ade80|#ff6961|#7dd3fc|#ffb340"],
  ["rose-noir", "Sakura Velvet", 0, "presetRose", "#faf2f4|#fffcfd|#281820|#755764|#826270|#826270|#be2b60|#ffffff|#a82455|#a85218|#281820|#fffcfd|#166534|#c92a2a|#a82455|#9a4408", "#141019|#1f1927|#f7eef3|#baa7b8|#9c889b|#c2b0c0|#db3d78|#ffffff|#f9a8d4|#d9823b|#f7eef3|#141019|#4ade80|#ff6961|#f9a8d4|#ffb340"],
  ["catppuccin", "Catppuccin", 1, "presetCatppuccin", "#eff1f5|#fafbfe|#353852|#50536e|#5b5e78|#5b5e78|#8839ef|#ffffff|#7227d6|#a85218|#353852|#fafbfe|#26732a|#c4123b|#1e5cd9|#ab4807", "#181825|#1e1e2e|#cdd6f4|#bac2de|#98a0bc|#a6adc8|#8f44f5|#ffffff|#cba6f7|#d9823b|#cdd6f4|#181825|#a6e3a1|#f38ba8|#89b4fa|#fab387"],
  ["tokyo-night", "Tokyo Night", 1, "presetTokyoNight", "#eceef5|#f8f9fc|#1f2c52|#3d4c75|#4a5880|#4a5880|#2260c4|#ffffff|#1e55b3|#a85218|#1f2c52|#f8f9fc|#1f6e49|#c21d4f|#1e55b3|#944d00", "#1a1b26|#24283b|#c0caf5|#a9b1d6|#929cc4|#9aa5ce|#396ce0|#ffffff|#7aa2f7|#d9823b|#c0caf5|#1a1b26|#9ece6a|#f7768e|#7dcfff|#e0af68"],
  ["dracula", "Dracula", 1, "presetDracula", "#f5f0dc|#fffbeb|#1f1f1f|#4d4838|#5d5742|#5d5742|#644ac9|#ffffff|#583ebd|#a85218|#1f1f1f|#fffbeb|#14710a|#b82d1f|#036a96|#9c4710", "#21222c|#282a36|#f8f8f2|#c8cce0|#9aa6d1|#a9b4db|#8558e6|#ffffff|#bd93f9|#d9823b|#f8f8f2|#21222c|#50fa7b|#ff6e6e|#8be9fd|#ffb86c"],
  ["gruvbox", "Gruvbox", 1, "presetGruvbox", "#f5edcc|#fbf5d9|#282828|#504945|#5e5650|#5e5650|#af3a03|#ffffff|#a33603|#a85218|#282828|#fbf5d9|#356849|#9d0006|#076678|#8a5208", "#1d2021|#282828|#ebdbb2|#d5c4a1|#bdae93|#bdae93|#c74e0e|#ffffff|#fe8019|#d9823b|#ebdbb2|#1d2021|#b8bb26|#ff6b57|#83a598|#fabd2f"],
  ["solarized", "Solarized", 1, "presetSolarized", "#fdf6e3|#f4eedb|#173c47|#3d545c|#4b626a|#4b626a|#1a6fa8|#ffffff|#156296|#a85218|#173c47|#fdf6e3|#546300|#b52422|#156296|#9e3a0f", "#002b36|#05313d|#e4ecea|#a8baba|#91a6a8|#9cb0b2|#1b7cb8|#ffffff|#49b4f2|#d9823b|#e4ecea|#002b36|#a8bf1f|#ff7a78|#3bc4b8|#e8a825"],
  ["kanagawa", "Kanagawa", 1, "presetKanagawa", "#f2ecbc|#faf6dc|#2d2d3d|#4b4b5e|#59596d|#59596d|#445f91|#ffffff|#385282|#a85218|#2d2d3d|#faf6dc|#47662e|#b02e40|#385282|#964f00", "#1f1f28|#2a2a37|#dcd7ba|#c8c093|#a09d91|#aba799|#5073b5|#ffffff|#7e9cd8|#d9823b|#dcd7ba|#1f1f28|#98bb6c|#eb7583|#7fb4ca|#e6c384"],
  ["monokai-pro", "Monokai Pro", 1, "presetMonokaiPro", "#f5efec|#ffffff|#29242a|#59525b|#68606a|#68606a|#c72857|#ffffff|#bd2351|#a85218|#29242a|#ffffff|#1b7a50|#bd2346|#136f8a|#995700", "#2d2a2e|#221f22|#fcfcfa|#c4c2c5|#a8a6a9|#b2b0b3|#d63363|#ffffff|#ff6188|#d9823b|#fcfcfa|#221f22|#a9dc76|#ff6188|#78dce8|#ffd866"],
  ["geist-mono", "Geist Mono", 1, "presetGeistMono", "#fafafa|#ffffff|#171717|#525252|#666666|#666666|#171717|#ffffff|#171717|#a85218|#171717|#ffffff|#166534|#c41e1a|#0064cc|#9a4b00", "#000000|#0a0a0a|#ededed|#a1a1a1|#8c8c8c|#9a9a9a|#f5f5f5|#0a0a0a|#f5f5f5|#d9823b|#f5f5f5|#0a0a0a|#46d369|#ff6166|#52a8ff|#ffb224"],
];

export const MOBILE_THEME_PRESETS: readonly MobileThemePresetMeta[] = PRESET_ROWS.map(
  ([id, name, cat, key, light, dark]) => ({
    id,
    name,
    category: cat === 0 ? 'signature' : 'iconic',
    labelKey: `pages.profile.${key}`,
    descKey: `pages.profile.${key}Desc`,
    light: unpackPalette(light),
    dark: unpackPalette(dark),
  }),
);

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
