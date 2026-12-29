import { CategoryTag } from '../../components/CategoryTag';
import { LynxInput } from '../../components/LynxInput';
import type { TranslateFn } from '../../utils/time';
import { MAX_CATEGORIES } from './draftHelpers';

export interface ComposerCategorySectionProps {
  t: TranslateFn;
  categories: string[];
  categoryInput: string;
  categorySuggestions: string[];
  loadingSuggestions: boolean;
  isCategoryLimitReached: boolean;
  submitting: boolean;
  categoriesError?: string;
  onChangeCategoryInput: (val: string) => void;
  onAddCategory: (rawTag: string) => void;
  onRemoveCategory: (target: string) => void;
}

export function ComposerCategorySection({
  t,
  categories,
  categoryInput,
  categorySuggestions,
  loadingSuggestions,
  isCategoryLimitReached,
  submitting,
  categoriesError,
  onChangeCategoryInput,
  onAddCategory,
  onRemoveCategory,
}: ComposerCategorySectionProps) {
  if (__MAIN_THREAD__) return null;

  return (
    <view className="card-surface compose-section">
      <view className="compose-section-header">
        <text className="compose-section-label">{t('pages.newPost.categories')}</text>
        <text className="compose-section-meta">
          {categories.length}/{MAX_CATEGORIES} · {t('pages.newPost.categoryLimit')}
        </text>
      </view>

      <view className="category-input-row">
        <view className="category-input-wrap">
          <LynxInput
            placeholder={t('pages.newPost.categoryPlaceholder')}
            value={categoryInput}
            onChange={onChangeCategoryInput}
            onConfirm={onAddCategory}
            confirmType="done"
            clearable
            disabled={submitting || isCategoryLimitReached}
          />
        </view>
        <view
          className={
            submitting || isCategoryLimitReached || !categoryInput.trim()
              ? 'btn-outline category-add-btn category-add-btn--disabled'
              : 'btn-outline category-add-btn'
          }
          accessibility-element
          accessibility-label={t('pages.newPost.addCategory')}
          bindtap={() => {
            'background only';
            if (!submitting && !isCategoryLimitReached) {
              onAddCategory(categoryInput);
            }
          }}
        >
          <text className="btn-outline-text">{t('pages.newPost.addCategory')}</text>
        </view>
      </view>

      {!!categoriesError && <text className="compose-field-error">{categoriesError}</text>}

      {loadingSuggestions && <text className="compose-helper-note">{t('common.loading')}</text>}

      {categorySuggestions.length > 0 && (
        <view className="category-suggestions-box">
          <text className="compose-helper-note">{t('pages.newPost.suggestions')}</text>
          <view className="category-chips-wrap">
            {categorySuggestions.map((suggestion) => (
              <CategoryTag
                key={`sug-${suggestion}`}
                name={suggestion}
                onTap={() => {
                  'background only';
                  onAddCategory(suggestion);
                }}
              />
            ))}
          </view>
        </view>
      )}

      {categories.length > 0 && (
        <view className="category-chips-wrap">
          {categories.map((cat) => (
            <CategoryTag
              key={`sel-${cat}`}
              name={cat}
              active
              removable
              onRemove={() => {
                'background only';
                onRemoveCategory(cat);
              }}
            />
          ))}
        </view>
      )}
    </view>
  );
}
