import { useOptionalApp } from '../store/AppContext';
import { DEFAULT_THEME_PRESET, getPresetPaletteColors } from '../styles/themePresets';
import type { ThemeMode, ThemePresetId } from '../types/models';

export type NavIconName =
  | 'home'
  | 'chat'
  | 'write'
  | 'account'
  | 'bell'
  | 'back'
  | 'close'
  | 'info'
  | 'users'
  | 'user-plus'
  | 'refresh'
  | 'search'
  | 'eye'
  | 'eye-off'
  | 'share'
  | 'external-link'
  | 'copy'
  | 'link'
  | 'plus'
  | 'check'
  | 'heart'
  | 'heart-filled'
  | 'reply'
  | 'mention'
  | 'comment'
  | 'trash'
  | 'edit'
  | 'chevron-right'
  | 'chevron-down'
  | 'chevron-up'
  | 'palette'
  | 'sun'
  | 'moon'
  | 'monitor'
  | 'globe'
  | 'send'
  | 'bubble'
  | 'minimize'
  | 'expand'
  | 'phone'
  | 'video'
  | 'phone-off'
  | 'paperclip'
  | 'smile'
  | 'download'
  | 'file'
  | 'image'
  | 'play'
  | 'more-horizontal'
  | 'sticker'
  | 'camera'
  | 'star'
  | 'snowflake'
  | 'quote'
  | 'photo-video'
  | 'mail'
  | 'alert-circle';

export interface NavIconProps {
  name: NavIconName;
  size?: number;
  color?: string;
  filled?: boolean;
  className?: string;
}

const SVG_URI_CACHE = new Map<string, string>();

function resolveIconColor(
  color: string | undefined,
  theme: ThemeMode,
  themePreset: ThemePresetId,
): string {
  const palette = getPresetPaletteColors(themePreset, theme);
  const fallback = palette.inkPrimary;
  if (!color) {
    return fallback;
  }
  const trimmed = color.trim();
  if (!trimmed || trimmed === 'currentColor') {
    return fallback;
  }
  switch (trimmed) {
    case 'var(--color-01)':
      return palette.inkPrimary;
    case 'var(--color-05)':
      return palette.inkSecondary;
    case 'var(--ink-muted)':
      return palette.inkMuted;
    case 'var(--accent-ink)':
    case 'var(--brand-accent-ink)':
      return palette.accentInk;
    case 'var(--accent)':
    case 'var(--prominent-fill)':
    case 'var(--color-02)':
      return palette.accentFill;
    case 'var(--prominent-fg)':
      return palette.accentFg;
    case 'var(--brand-amp)':
      return palette.brandAmp;
    case 'var(--success-ink)':
    case 'var(--color-08)':
      return palette.successInk;
    case 'var(--danger-ink)':
    case 'var(--color-09)':
      return palette.dangerInk;
    case 'var(--info-ink)':
      return palette.infoInk;
    case 'var(--warning-ink)':
      return palette.warningInk;
    case 'var(--pill-selected-fg)':
      return palette.pillSelectedFg;
    default:
      return trimmed;
  }
}

function getSvgInnerMarkup(name: NavIconName, color: string, filled: boolean): string {
  const strokeAttrs = `fill="none" stroke="${color}" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"`;
  const filledAttrs = `fill="${color}" stroke="${color}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"`;

  switch (name) {
    case 'home':
      if (filled) {
        return `<path d="M3 10.75L12 3l9 7.75V19.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-8.75ZM9.5 21.5V15a1.25 1.25 0 0 1 1.25-1.25h2.5A1.25 1.25 0 0 1 14.5 15v6.5Z" fill="${color}" fill-rule="evenodd" clip-rule="evenodd" stroke="${color}" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>`;
      }
      return `<path d="M3 10.5L12 3l9 7.5V19.5a1.5 1.5 0 0 1-1.5 1.5H15v-6a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v6H4.5A1.5 1.5 0 0 1 3 19.5v-9Z" ${strokeAttrs}/>`;

    case 'chat':
      if (filled) {
        return `<path d="M12 3.5c5.1 0 9 3.6 9 8.1s-3.9 8.1-9 8.1a9.8 9.8 0 0 1-3.9-.8L3.5 20.5l1.45-4.15A7.6 7.6 0 0 1 3 11.6C3 7.1 6.9 3.5 12 3.5Z" ${filledAttrs}/>`;
      }
      return `<path d="M12 3.5c5.1 0 9 3.6 9 8.1s-3.9 8.1-9 8.1a9.8 9.8 0 0 1-3.9-.8L3.5 20.5l1.45-4.15A7.6 7.6 0 0 1 3 11.6C3 7.1 6.9 3.5 12 3.5Z" ${strokeAttrs}/>`;

    case 'write':
      if (filled) {
        return `<path d="M4 20.25h16" ${strokeAttrs}/><path d="M16.2 3.8a2.12 2.12 0 0 1 3 3L9.4 16.6l-4.15 1.05 1.05-4.15 9.9-9.7Z" ${filledAttrs}/>`;
      }
      return `<path d="M12 20h8.5" ${strokeAttrs}/><path d="M16.25 3.75a2.12 2.12 0 1 1 3 3L7.25 18.75l-4 1 1-4 12-12Z" ${strokeAttrs}/>`;

    case 'account':
      if (filled) {
        return `<circle cx="12" cy="7.75" r="4" ${filledAttrs}/><path d="M4.25 20.25a7.75 7.75 0 0 1 15.5 0Z" ${filledAttrs}/>`;
      }
      return `<circle cx="12" cy="8" r="3.85" ${strokeAttrs}/><path d="M4.75 20.25a7.25 7.25 0 0 1 14.5 0" ${strokeAttrs}/>`;

    case 'bell':
      if (filled) {
        return `<path d="M18 9a6 6 0 0 0-12 0c0 5.5-2.6 7.5-2.6 7.5h17.2S18 14.5 18 9Z" ${filledAttrs}/><path d="M9.8 19.25a2.4 2.4 0 0 0 4.4 0" ${strokeAttrs}/>`;
      }
      return `<path d="M18 9a6 6 0 0 0-12 0c0 5.5-2.6 7.5-2.6 7.5h17.2S18 14.5 18 9Z" ${strokeAttrs}/><path d="M9.8 19.25a2.4 2.4 0 0 0 4.4 0" ${strokeAttrs}/>`;

    case 'back':
      return `<path d="M15.25 18.25L9 12l6.25-6.25" fill="none" stroke="${color}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>`;

    case 'close':
      return `<path d="M18 6L6 18M6 6l12 12" ${strokeAttrs}/>`;

    case 'info':
      return `<circle cx="12" cy="12" r="9.25" ${strokeAttrs}/><path d="M12 16v-4.25" ${strokeAttrs}/><circle cx="12" cy="8.15" r="0.95" fill="${color}"/>`;

    case 'users':
      return `<path d="M15.5 20.5v-1.75a3.75 3.75 0 0 0-3.75-3.75H6.25A3.75 3.75 0 0 0 2.5 18.75v1.75" ${strokeAttrs}/><circle cx="9" cy="7.25" r="3.5" ${strokeAttrs}/><path d="M21.5 20.5v-1.75a3.75 3.75 0 0 0-2.75-3.6" ${strokeAttrs}/><path d="M15.75 3.85a3.5 3.5 0 0 1 0 6.8" ${strokeAttrs}/>`;

    case 'user-plus':
      return `<path d="M15.5 20.5v-1.75a3.75 3.75 0 0 0-3.75-3.75H5.75A3.75 3.75 0 0 0 2 18.75v1.75" ${strokeAttrs}/><circle cx="8.75" cy="7.25" r="3.5" ${strokeAttrs}/><path d="M19.5 8v6M16.5 11h6" ${strokeAttrs}/>`;

    case 'refresh':
      return `<path d="M20.75 12a8.75 8.75 0 1 1-2.56-6.19L20.75 8.25" ${strokeAttrs}/><path d="M20.75 3.5v4.75H16" ${strokeAttrs}/>`;

    case 'search':
      return `<circle cx="11" cy="11" r="6.75" ${strokeAttrs}/><path d="M20 20l-3.95-3.95" ${strokeAttrs}/>`;

    case 'eye':
      return `<path d="M2.25 12s3.65-6.75 9.75-6.75S21.75 12 21.75 12 18.1 18.75 12 18.75 2.25 12 2.25 12Z" ${strokeAttrs}/><circle cx="12" cy="12" r="2.85" ${strokeAttrs}/>`;

    case 'eye-off':
      return `<path d="M9.9 4.55A10.6 10.6 0 0 1 12 4.25c6.1 0 9.75 7.75 9.75 7.75a16.8 16.8 0 0 1-3.1 4.25" ${strokeAttrs}/><path d="M14.05 14.05a2.9 2.9 0 0 1-4.1-4.1" ${strokeAttrs}/><path d="M6.65 6.65A17.1 17.1 0 0 0 2.25 12s3.65 7.75 9.75 7.75a10.6 10.6 0 0 0 5.35-1.55" ${strokeAttrs}/><path d="M2.5 2.5l19 19" ${strokeAttrs}/>`;

    case 'share':
      return `<circle cx="17.75" cy="5.25" r="2.75" ${strokeAttrs}/><circle cx="6.25" cy="12" r="2.75" ${strokeAttrs}/><circle cx="17.75" cy="18.75" r="2.75" ${strokeAttrs}/><path d="M8.65 13.4l6.7 3.95M15.35 6.65l-6.7 3.95" ${strokeAttrs}/>`;

    case 'external-link':
      return `<path d="M15 3.5h5.5V9" ${strokeAttrs}/><path d="M10.25 13.75L20.5 3.5" ${strokeAttrs}/><path d="M18 13v5.5a2 2 0 0 1-2 2H5.5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2H11" ${strokeAttrs}/>`;

    case 'copy':
      return `<rect x="9" y="9" width="11" height="11" rx="2" ${strokeAttrs}/><path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5" ${strokeAttrs}/>`;

    case 'link':
      return `<path d="M10 13a5 5 0 0 0 7.07 0l2.12-2.12a5 5 0 0 0-7.07-7.07L10.5 5.43" ${strokeAttrs}/><path d="M14 11a5 5 0 0 0-7.07 0L4.81 13.12a5 5 0 0 0 7.07 7.07L13.5 18.57" ${strokeAttrs}/>`;

    case 'plus':
      return `<path d="M12 5v14M5 12h14" ${strokeAttrs}/>`;

    case 'check':
      return `<path d="M20 6.5L9.5 17 4.5 12" fill="none" stroke="${color}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>`;

    case 'heart':
      if (filled) {
        return `<path d="M12 20.25s-7.35-4.7-9.15-8.95C1.45 7.95 3.45 4.5 6.9 4.5c1.95 0 3.65 1.1 5.1 2.75 1.45-1.65 3.15-2.75 5.1-2.75 3.45 0 5.45 3.45 4.05 6.8-1.8 4.25-9.15 8.95-9.15 8.95Z" ${filledAttrs}/>`;
      }
      return `<path d="M12 20.25s-7.35-4.7-9.15-8.95C1.45 7.95 3.45 4.5 6.9 4.5c1.95 0 3.65 1.1 5.1 2.75 1.45-1.65 3.15-2.75 5.1-2.75 3.45 0 5.45 3.45 4.05 6.8-1.8 4.25-9.15 8.95-9.15 8.95Z" ${strokeAttrs}/>`;

    case 'heart-filled':
      return `<path d="M12 20.25s-7.35-4.7-9.15-8.95C1.45 7.95 3.45 4.5 6.9 4.5c1.95 0 3.65 1.1 5.1 2.75 1.45-1.65 3.15-2.75 5.1-2.75 3.45 0 5.45 3.45 4.05 6.8-1.8 4.25-9.15 8.95-9.15 8.95Z" ${filledAttrs}/>`;

    case 'reply':
      return `<path d="M9 14L4 9l5-5" ${strokeAttrs}/><path d="M20 20v-7a4 4 0 0 0-4-4H4" ${strokeAttrs}/>`;

    case 'mention':
      return `<circle cx="12" cy="12" r="3.85" ${strokeAttrs}/><path d="M15.85 8.15v4.85a2.9 2.9 0 0 0 5.8 0v-1a9.65 9.65 0 1 0-3.85 7.75" ${strokeAttrs}/>`;

    case 'comment':
      return `<path d="M20.75 14.75a2 2 0 0 1-2 2H7.25l-4 3.75V5.25a2 2 0 0 1 2-2h13.5a2 2 0 0 1 2 2v9.5Z" ${strokeAttrs}/>`;

    case 'trash':
      return `<path d="M3.5 6h17" ${strokeAttrs}/><path d="M8.5 6V4.25a1.25 1.25 0 0 1 1.25-1.25h4.5a1.25 1.25 0 0 1 1.25 1.25V6" ${strokeAttrs}/><path d="M18.5 6l-.9 13a2 2 0 0 1-2 1.85H8.4a2 2 0 0 1-2-1.85L5.5 6" ${strokeAttrs}/><path d="M10.25 10.75v5.5M13.75 10.75v5.5" ${strokeAttrs}/>`;

    case 'edit':
      return `<path d="M11 4.25H5.25a2 2 0 0 0-2 2v12.5a2 2 0 0 0 2 2h12.5a2 2 0 0 0 2-2V13" ${strokeAttrs}/><path d="M18.25 3.25a2.12 2.12 0 1 1 3 3L12 15.5l-3.75.95.95-3.75 9.05-9.45Z" ${strokeAttrs}/>`;

    case 'chevron-right':
      return `<path d="M9.25 18l6-6-6-6" ${strokeAttrs}/>`;

    case 'chevron-down':
      return `<path d="M6 9.25l6 6 6-6" ${strokeAttrs}/>`;

    case 'chevron-up':
      return `<path d="M18 14.75l-6-6-6 6" ${strokeAttrs}/>`;

    case 'palette':
      return `<path d="M12 2.75A9.25 9.25 0 0 0 12 21.25c.9 0 1.6-.7 1.6-1.6 0-.45-.18-.85-.45-1.15-.27-.28-.4-.65-.4-1.05a1.65 1.65 0 0 1 1.65-1.65h1.85a5 5 0 0 0 5-5A9.25 8.05 0 0 0 12 2.75Z" ${strokeAttrs}/><circle cx="7.5" cy="12.25" r="1.1" fill="${color}"/><circle cx="9.75" cy="7.75" r="1.1" fill="${color}"/><circle cx="14.5" cy="7.5" r="1.1" fill="${color}"/><circle cx="17.25" cy="11.25" r="1.1" fill="${color}"/>`;

    case 'sun':
      return `<circle cx="12" cy="12" r="4" ${strokeAttrs}/><path d="M12 2.5v2M12 19.5v2M5.28 5.28l1.42 1.42M17.3 17.3l1.42 1.42M2.5 12h2M19.5 12h2M5.28 18.72l1.42-1.42M17.3 6.7l1.42-1.42" ${strokeAttrs}/>`;

    case 'moon':
      return `<path d="M20.65 13.15A8.75 8.75 0 1 1 10.85 3.35a6.85 6.85 0 0 0 9.8 9.8Z" ${filled ? filledAttrs : strokeAttrs}/>`;

    case 'monitor':
      return `<rect x="2.5" y="3.5" width="19" height="13.25" rx="2" ${strokeAttrs}/><path d="M8.25 20.75h7.5M12 16.75v4" ${strokeAttrs}/>`;

    case 'globe':
      return `<circle cx="12" cy="12" r="9.25" ${strokeAttrs}/><path d="M2.75 12h18.5" ${strokeAttrs}/><path d="M12 2.75a14.8 14.8 0 0 1 3.85 9.25A14.8 14.8 0 0 1 12 21.25 14.8 14.8 0 0 1 8.15 12 14.8 14.8 0 0 1 12 2.75Z" ${strokeAttrs}/>`;

    case 'send':
      return `<path d="M12 19V5" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 12l7-7 7 7" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`;

    case 'bubble':
      if (filled) {
        return `<path d="M11.5 4.25c4.55 0 8.25 3.35 8.25 7.5s-3.7 7.5-8.25 7.5a8.8 8.8 0 0 1-3.3-.64L4.25 20l1.2-3.45A7.05 7.05 0 0 1 3.25 11.75c0-4.15 3.7-7.5 8.25-7.5Z" ${filledAttrs}/><circle cx="19" cy="5.5" r="2.75" ${filledAttrs}/>`;
      }
      return `<path d="M11.5 4.5c4.4 0 7.75 3.15 7.75 7.15s-3.35 7.15-7.75 7.15a8.4 8.4 0 0 1-3.2-.63L4.25 19.75l1.2-3.35A6.75 6.75 0 0 1 3.75 11.65c0-4 3.35-7.15 7.75-7.15Z" ${strokeAttrs}/><circle cx="19" cy="5.5" r="2.5" fill="${color}"/>`;

    case 'minimize':
      return `<path d="M19.75 10.5V6.75a2.25 2.25 0 0 0-2.25-2.25H6.5a2.25 2.25 0 0 0-2.25 2.25v10.5a2.25 2.25 0 0 0 2.25 2.25h4" ${strokeAttrs}/><rect x="13" y="13.25" width="7.5" height="6.25" rx="2" ${strokeAttrs}/><path d="M7.75 8l3.5 3.5M11.25 8.5v3h-3" ${strokeAttrs}/>`;

    case 'expand':
      return `<path d="M14.5 4.25h5.25V9.5" ${strokeAttrs}/><path d="M9.5 19.75H4.25V14.5" ${strokeAttrs}/><path d="M19.75 4.25L13.5 10.5" ${strokeAttrs}/><path d="M4.25 19.75l6.25-6.25" ${strokeAttrs}/>`;

    case 'phone':
      if (filled) {
        return `<path d="M21 16.5v2.75a2 2 0 0 1-2.18 2 18.7 18.7 0 0 1-8.15-2.9 18.3 18.3 0 0 1-5.62-5.62A18.7 18.7 0 0 1 2.15 4.58 2 2 0 0 1 4.14 2.4h2.75a2 2 0 0 1 2 1.72c.12.92.34 1.82.66 2.68a2 2 0 0 1-.45 2.11L7.92 10.1a15.2 15.2 0 0 0 5.98 5.98l1.19-1.18a2 2 0 0 1 2.11-.45c.86.32 1.76.54 2.68.66A2 2 0 0 1 21 16.5Z" ${filledAttrs}/>`;
      }
      return `<path d="M21 16.5v2.75a2 2 0 0 1-2.18 2 18.7 18.7 0 0 1-8.15-2.9 18.3 18.3 0 0 1-5.62-5.62A18.7 18.7 0 0 1 2.15 4.58 2 2 0 0 1 4.14 2.4h2.75a2 2 0 0 1 2 1.72c.12.92.34 1.82.66 2.68a2 2 0 0 1-.45 2.11L7.92 10.1a15.2 15.2 0 0 0 5.98 5.98l1.19-1.18a2 2 0 0 1 2.11-.45c.86.32 1.76.54 2.68.66A2 2 0 0 1 21 16.5Z" ${strokeAttrs}/>`;

    case 'video':
      if (filled) {
        return `<rect x="2.5" y="6" width="13.5" height="12" rx="2.5" ${filledAttrs}/><path d="M16 10.1l5.25-3.1a.75.75 0 0 1 1.15.64v8.72a.75.75 0 0 1-1.15.64L16 13.9v-3.8Z" ${filledAttrs}/>`;
      }
      return `<rect x="2.5" y="6" width="13.5" height="12" rx="2.5" ${strokeAttrs}/><path d="M16 10.1l5.25-3.1a.75.75 0 0 1 1.15.64v8.72a.75.75 0 0 1-1.15.64L16 13.9" ${strokeAttrs}/>`;

    case 'phone-off':
      return `<path d="M23.71 14.37c-1.71-1.56-3.78-2.66-6.01-3.22-1.82-.46-3.74-.7-5.7-.7s-3.88.24-5.7.7c-2.23.56-4.3 1.66-6.01 3.22a1.25 1.25 0 0 0-.08 1.77l1.82 1.82c.46.46 1.2.49 1.7.06 1.04-.9 2.25-1.58 3.55-2.01.5-.17.84-.64.84-1.17v-1.7c1.25-.27 2.55-.42 3.88-.42s2.63.15 3.88.42v1.7c0 .53.34 1 .84 1.17 1.3.43 2.51 1.11 3.55 2.01.5.43 1.24.4 1.7-.06l1.82-1.82a1.25 1.25 0 0 0-.08-1.77Z" fill="${color}" stroke="none"/>`;

    case 'paperclip':
      return `<path d="M21.44 11.05l-8.49 8.49a5.5 5.5 0 0 1-7.78-7.78l8.49-8.49a3.5 3.5 0 0 1 4.95 4.95l-8.49 8.49a1.5 1.5 0 0 1-2.12-2.12l7.78-7.78" ${strokeAttrs}/>`;

    case 'smile':
      return `<circle cx="12" cy="12" r="9.25" ${strokeAttrs}/><path d="M8.5 14.25s1.35 2 3.5 2 3.5-2 3.5-2" ${strokeAttrs}/><circle cx="9.25" cy="9.75" r="1" fill="${color}"/><circle cx="14.75" cy="9.75" r="1" fill="${color}"/>`;

    case 'download':
      return `<path d="M12 3.75v11.5" ${strokeAttrs}/><path d="M7.5 11.25L12 15.75l4.5-4.5" ${strokeAttrs}/><path d="M4.25 16.75v2a1.75 1.75 0 0 0 1.75 1.75h12a1.75 1.75 0 0 0 1.75-1.75v-2" ${strokeAttrs}/>`;

    case 'file':
      return `<path d="M14 2.75H6.5a1.75 1.75 0 0 0-1.75 1.75v15a1.75 1.75 0 0 0 1.75 1.75h11a1.75 1.75 0 0 0 1.75-1.75V8.5L14 2.75Z" ${strokeAttrs}/><path d="M14 2.75V8.5h5.25" ${strokeAttrs}/><path d="M8.5 13h7M8.5 16.5h4.5" ${strokeAttrs}/>`;

    case 'image':
      return `<rect x="3.25" y="4.25" width="17.5" height="15.5" rx="2.25" ${strokeAttrs}/><circle cx="8.75" cy="9.5" r="1.4" fill="${color}"/><path d="M20.75 15.25l-4.5-4.5-6.5 6.5" ${strokeAttrs}/><path d="M12.5 16l-2.75-2.75L4 19" ${strokeAttrs}/>`;

    case 'play':
      return `<path d="M7.5 5.25L19 12L7.5 18.75V5.25Z" fill="${color}" stroke="${color}" stroke-width="1.6" stroke-linejoin="round"/>`;

    case 'more-horizontal':
      return `<circle cx="5.5" cy="12" r="1.7" fill="${color}"/><circle cx="12" cy="12" r="1.7" fill="${color}"/><circle cx="18.5" cy="12" r="1.7" fill="${color}"/>`;

    case 'sticker':
      return `<path d="M15.5 3.5H7.25A3.75 3.75 0 0 0 3.5 7.25v9.5a3.75 3.75 0 0 0 3.75 3.75h5.25L20.5 12.5V7.25A3.75 3.75 0 0 0 16.75 3.5Z" ${strokeAttrs}/><path d="M12.5 20.5v-5.25a2.75 2.75 0 0 1 2.75-2.75H20.5" ${strokeAttrs}/><circle cx="9.25" cy="9.75" r="1" fill="${color}"/><circle cx="14.25" cy="9.75" r="1" fill="${color}"/><path d="M9.25 13.75c.75.75 1.85 1 2.75.85" ${strokeAttrs}/>`;

    case 'camera':
      return `<path d="M4.25 7.75h2.5l1.4-2h7.7l1.4 2h2.5a1.75 1.75 0 0 1 1.75 1.75v8.75A1.75 1.75 0 0 1 19.75 20H4.25A1.75 1.75 0 0 1 2.5 18.25V9.5A1.75 1.75 0 0 1 4.25 7.75Z" ${strokeAttrs}/><circle cx="12" cy="13.5" r="3.25" ${strokeAttrs}/>`;

    case 'star':
      if (filled) {
        return `<path d="M12 3.25l2.65 5.35 5.9.86-4.27 4.16 1.01 5.88L12 16.72 6.71 19.5l1.01-5.88-4.27-4.16 5.9-.86L12 3.25Z" ${filledAttrs}/>`;
      }
      return `<path d="M12 3.25l2.65 5.35 5.9.86-4.27 4.16 1.01 5.88L12 16.72 6.71 19.5l1.01-5.88-4.27-4.16 5.9-.86L12 3.25Z" ${strokeAttrs}/>`;

    case 'snowflake':
      return `<path d="M12 2.75v18.5M3.99 7.38l16.02 9.24M20.01 7.38L3.99 16.62" ${strokeAttrs}/><path d="M9.5 5.25L12 7.5l2.5-2.25M9.5 18.75L12 16.5l2.5 2.25M5.25 10.6l2.8-.75-.75-2.8M18.75 13.4l-2.8.75.75 2.8M18.75 10.6l-2.8-.75.75-2.8M5.25 13.4l2.8.75-.75 2.8" ${strokeAttrs}/>`;

    case 'quote':
      return `<circle cx="8.15" cy="9.6" r="2.45" fill="${color}"/><path d="M9.65 10.1c-.1 2.75-1.15 4.75-3.2 5.95" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"/><circle cx="15.85" cy="9.6" r="2.45" fill="${color}"/><path d="M17.35 10.1c-.1 2.75-1.15 4.75-3.2 5.95" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"/>`;

    case 'photo-video':
      return `<rect x="2.75" y="6.25" width="14.5" height="13.5" rx="2.25" ${strokeAttrs}/><circle cx="7.5" cy="10.75" r="1.25" fill="${color}"/><path d="M17.25 15.75l-3.6-3.6-5.4 5.4" ${strokeAttrs}/><path d="M6.75 6.25V5a2 2 0 0 1 2-2h10.5a2 2 0 0 1 2 2v9.5a2 2 0 0 1-2 2h-2" ${strokeAttrs}/>`;

    case 'mail':
      return `<rect x="2.75" y="4.75" width="18.5" height="14.5" rx="2.5" ${strokeAttrs}/><path d="M3.75 6.5L12 12.75l8.25-6.25" ${strokeAttrs}/>`;

    case 'alert-circle':
      return `<circle cx="12" cy="12" r="9.25" ${strokeAttrs}/><path d="M12 8v4.5" ${strokeAttrs}/><circle cx="12" cy="16.25" r="0.95" fill="${color}"/>`;
  }
}

export function buildNavIconDataUri(name: NavIconName, color: string, filled = false): string {
  const cacheKey = `${name}|${color}|${filled ? '1' : '0'}`;
  const cached = SVG_URI_CACHE.get(cacheKey);
  if (cached) {
    return cached;
  }
  const inner = getSvgInnerMarkup(name, color, filled);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${inner}</svg>`;
  const uri = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  SVG_URI_CACHE.set(cacheKey, uri);
  return uri;
}

export function NavIcon({
  name,
  size = 20,
  color,
  filled = false,
  className,
}: NavIconProps) {
  const app = useOptionalApp();
  const theme: ThemeMode = app?.theme ?? 'dark';
  const themePreset: ThemePresetId = app?.themePreset ?? DEFAULT_THEME_PRESET;
  const resolvedColor = resolveIconColor(color, theme, themePreset);
  const src = buildNavIconDataUri(name, resolvedColor, filled);

  return (
    <image
      className={className}
      src={src}
      mode="aspectFit"
      style={{
        width: `${size}px`,
        height: `${size}px`,
        flexShrink: 0,
      }}
    />
  );
}
