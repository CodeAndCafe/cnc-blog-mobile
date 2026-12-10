import { useOptionalApp } from '../store/AppContext';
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
  '#5925DC',
  '#2D31A6',
  '#9E165F',
  '#02598B',
  '#A12606',
  '#05603A',
  '#A11043',
  '#363F72',
] as const;

export const CATEGORY_TAG_DARK_INK_PALETTE = [
  '#C4B5FD',
  '#A5B4FC',
  '#F9A8D4',
  '#7DD3FC',
  '#FDBA74',
  '#6EE7B7',
  '#FDA4AF',
  '#CBD5E1',
] as const;

const CATEGORY_TAG_DARK_TINT_RGB = [
  '139, 92, 246',
  '129, 140, 248',
  '236, 72, 153',
  '56, 189, 248',
  '251, 146, 60',
  '52, 211, 153',
  '244, 63, 94',
  '148, 163, 184',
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
  const index = getCategoryPaletteIndex(name);
  const solidFill = CATEGORY_TAG_PALETTE[index];
  const lightInk = CATEGORY_TAG_LIGHT_INK_PALETTE[index];
  const darkInk = CATEGORY_TAG_DARK_INK_PALETTE[index];
  const darkRgb = CATEGORY_TAG_DARK_TINT_RGB[index];

  const backgroundColor = active
    ? solidFill
    : theme === 'dark'
      ? `rgba(${darkRgb}, 0.18)`
      : `${lightInk}18`;

  const borderColor = active
    ? solidFill
    : theme === 'dark'
      ? `rgba(${darkRgb}, 0.42)`
      : `${lightInk}44`;

  const textColor = active ? '#FFFFFF' : theme === 'dark' ? darkInk : lightInk;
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
        borderColor,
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
