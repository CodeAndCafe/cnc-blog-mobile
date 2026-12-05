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

export function getCategoryColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return CATEGORY_TAG_PALETTE[hash % CATEGORY_TAG_PALETTE.length];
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
  const color = getCategoryColor(name);
  const backgroundColor = active ? color : `${color}2A`;
  const textColor = active ? '#FFFFFF' : color;

  return (
    <view
      className={active ? 'category-tag category-tag--active' : 'category-tag'}
      style={{
        backgroundColor,
        borderColor: active ? color : `${color}55`,
      }}
      bindtap={onTap}
    >
      <text className="category-tag-text" style={{ color: textColor }}>
        {name}
      </text>
      {removable && (
        <view
          className="category-tag-remove"
          bindtap={(e) => {
            e?.stopPropagation?.();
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
