import { useOptionalApp } from '../store/AppContext';
import { DEFAULT_THEME_PRESET, getPresetPaletteColors } from '../styles/themePresets';
import './CategoryTag.scss';

export const CATEGORY_TAG_PALETTE = [
  '#6941C6',
  '#3538CD',
  '#C11574',
  '#026AA2',
  '#C4320A',
  '#027A48',
  '#C01048',
  '#363F72',
] as const;

export const CATEGORY_TAG_LIGHT_INK_PALETTE = [
  '#2C2C2E',
  '#1E3A5F',
  '#4A2545',
  '#164E63',
  '#5C3419',
  '#14532D',
  '#581C2E',
  '#334155',
] as const;

export const CATEGORY_TAG_DARK_INK_PALETTE = [
  '#E5E5EA',
  '#BFDBFE',
  '#E9D5FF',
  '#BAE6FD',
  '#FED7AA',
  '#BBF7D0',
  '#FECDD3',
  '#CBD5E1',
] as const;

function getCategoryPaletteIndex(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return hash % CATEGORY_TAG_PALETTE.length;
}

export function getCategoryColor(name: string): string {
  return CATEGORY_TAG_PALETTE[getCategoryPaletteIndex(name)];
}

export interface CategoryTagProps {
  name: string;
  active?: boolean;
  removable?: boolean;
  onTap?: () => void;
  onRemove?: () => void;
}

export function CategoryTag({
  name,
  active = false,
  removable = false,
  onTap,
  onRemove,
}: CategoryTagProps) {
  const app = useOptionalApp();
  const theme = app?.theme ?? 'dark';
  const themePreset = app?.themePreset ?? DEFAULT_THEME_PRESET;
  const palette = getPresetPaletteColors(themePreset, theme);
  const index = getCategoryPaletteIndex(name);
  const lightInk = CATEGORY_TAG_LIGHT_INK_PALETTE[index];
  const darkInk = CATEGORY_TAG_DARK_INK_PALETTE[index];
  const isDark = theme === 'dark';

  const backgroundColor = active
    ? palette.pillSelectedBg
    : isDark
      ? 'rgba(255, 255, 255, 0.08)'
      : 'rgba(118, 118, 128, 0.09)';

  const boxShadow = active
    ? isDark
      ? 'inset 0 1px 0.5px rgba(255, 255, 255, 0.95), 0 4px 14px rgba(0, 0, 0, 0.36)'
      : 'inset 0 1px 0.5px rgba(255, 255, 255, 0.26), 0 4px 12px rgba(0, 0, 0, 0.12)'
    : isDark
      ? 'inset 0 1px 0.5px rgba(255, 255, 255, 0.12)'
      : 'inset 0 1px 0.5px rgba(255, 255, 255, 0.72)';

  const textColor = active ? palette.pillSelectedFg : isDark ? darkInk : lightInk;
  const isInteractive = Boolean(onTap);

  const className = [
    'category-tag',
    active ? 'category-tag--active' : '',
    isInteractive ? 'category-tag--interactive' : '',
    removable ? 'category-tag--removable' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <view
      className={className}
      style={{
        backgroundColor,
        boxShadow,
      }}
      accessibility-element={isInteractive ? true : undefined}
      accessibility-label={isInteractive ? name : undefined}
      accessibility-traits={isInteractive ? (active ? 'selected' : 'button') : undefined}
      bindtap={onTap}
    >
      <text className="category-tag-text" text-maxline="1" style={{ color: textColor }}>
        {name}
      </text>
      {removable && (
        <view
          className="category-tag-remove"
          accessibility-element={true}
          accessibility-label={`Remove ${name}`}
          accessibility-traits="button"
          catchtap={() => {
            onRemove?.();
          }}
        >
          <text className="category-tag-remove-text" style={{ color: textColor }}>
            ×
          </text>
        </view>
      )}
    </view>
  );
}
