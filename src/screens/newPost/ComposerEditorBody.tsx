import { HtmlRichContent } from '../../components/HtmlRichContent';
import { LynxInput } from '../../components/LynxInput';
import { NavIcon } from '../../components/NavIcons';
import { PostCard } from '../../components/PostCard';
import type { IPostItem, LanguageCode } from '../../types/models';
import type { PostSlugPreviewResult } from '../../utils/postSlug';
import type { TranslateFn } from '../../utils/time';
import { ComposerCategorySection } from './ComposerCategorySection';
import { ComposerCoverSection } from './ComposerCoverSection';
import { ComposerLocaleCard } from './ComposerLocaleCard';
import type { ComposerMode, FieldErrors, LocaleDraft, LocaleDrafts } from './draftHelpers';

export interface ComposerEditorBodyProps {
  t: TranslateFn;
  primaryIconColor: string;
  isEditMode: boolean;
  isAuthorizedToEdit: boolean;
  editingPostSlug?: string;
  slugPreview?: PostSlugPreviewResult | null;
  mode: ComposerMode;
  drafts: LocaleDrafts;
  activeLocale: LanguageCode;
  defaultLocale: LanguageCode;
  completedLocalesCount: number;
  title: string;
  description: string;
  content: string;
  formattedContent: string;
  previewPost: IPostItem;
  image: string;
  resolvedCoverPreview: string;
  coverPreviewError: boolean;
  uploadingCover: boolean;
  failedPresets: Record<string, boolean>;
  categories: string[];
  categoryInput: string;
  categorySuggestions: string[];
  loadingSuggestions: boolean;
  isCategoryLimitReached: boolean;
  fieldErrors: FieldErrors;
  submitError: string | null;
  submitting: boolean;
  deletingPost: boolean;
  onOpenDeleteSheet: () => void;
  onChangeMode: (nextMode: ComposerMode) => void;
  onSelectLocaleTab: (nextLocale: LanguageCode) => void;
  onSetDefaultLocale: (nextLocale: LanguageCode) => void;
  onUpdateDraftField: (field: keyof LocaleDraft, value: string) => void;
  onClearFieldError: (field: keyof FieldErrors) => void;
  onSelectPreset: (presetUrl: string) => void;
  onPresetError: (presetId: string) => void;
  onUploadCover: () => void;
  onChangeImage: (val: string) => void;
  onCoverPreviewError: () => void;
  onChangeCategoryInput: (val: string) => void;
  onAddCategory: (rawTag: string) => void;
  onRemoveCategory: (target: string) => void;
}

export function ComposerEditorBody({
  t,
  primaryIconColor,
  isEditMode,
  isAuthorizedToEdit,
  editingPostSlug,
  slugPreview,
  mode,
  drafts,
  activeLocale,
  defaultLocale,
  completedLocalesCount,
  title,
  description,
  content,
  formattedContent,
  previewPost,
  image,
  resolvedCoverPreview,
  coverPreviewError,
  uploadingCover,
  failedPresets,
  categories,
  categoryInput,
  categorySuggestions,
  loadingSuggestions,
  isCategoryLimitReached,
  fieldErrors,
  submitError,
  submitting,
  deletingPost,
  onOpenDeleteSheet,
  onChangeMode,
  onSelectLocaleTab,
  onSetDefaultLocale,
  onUpdateDraftField,
  onClearFieldError,
  onSelectPreset,
  onPresetError,
  onUploadCover,
  onChangeImage,
  onCoverPreviewError,
  onChangeCategoryInput,
  onAddCategory,
  onRemoveCategory,
}: ComposerEditorBodyProps) {
  if (__MAIN_THREAD__) return null;

  return (
    <scroll-view className="screen-scroll" scroll-orientation="vertical">
      <view className="screen-container write-about-screen compose-scroll-container">
        <view className="compose-header-row">
          <view className="compose-header">
            <text className="section-heading">
              {isEditMode ? t('pages.editPost.title') : t('pages.newPost.title')}
            </text>
            <text className="muted-text">
              {isEditMode ? t('pages.editPost.subtitle') : t('pages.newPost.subtitle')}
            </text>
          </view>

          {isEditMode && isAuthorizedToEdit && (
            <view
              className={
                submitting || uploadingCover || deletingPost
                  ? 'btn-danger compose-delete-btn btn-primary--disabled'
                  : 'btn-danger compose-delete-btn'
              }
              accessibility-element
              accessibility-label={t('pages.editPost.deleteBtn')}
              accessibility-traits="button"
              bindtap={onOpenDeleteSheet}
            >
              <NavIcon name="trash" size={15} color="var(--danger-ink)" />
              <text className="btn-danger-text compose-delete-btn-text" text-maxline="1">
                {t('pages.editPost.deleteBtn')}
              </text>
            </view>
          )}
        </view>

        {isEditMode && !!editingPostSlug && (
          <view
            className={
              slugPreview?.willChange
                ? 'compose-slug-note compose-slug-note--changed'
                : 'compose-slug-note'
            }
          >
            <view className="compose-slug-header">
              <text className="compose-slug-label" text-maxline="1">
                {slugPreview?.willChange
                  ? t('pages.editPost.slugNextLabel')
                  : t('pages.editPost.slugCurrentLabel')}
              </text>
              {slugPreview?.willChange && (
                <view className="compose-slug-badge">
                  <text className="compose-slug-badge-text" text-maxline="1">
                    {t('pages.editPost.slugWillUpdateBadge')}
                  </text>
                </view>
              )}
            </view>
            {slugPreview?.willChange ? (
              <view className="compose-slug-paths">
                <text className="compose-slug-path compose-slug-path--previous" text-maxline="1">
                  {`/blogs/${editingPostSlug}`}
                </text>
                <text className="compose-slug-path compose-slug-path--next" text-maxline="1">
                  {`/blogs/${slugPreview.nextSlug}`}
                </text>
              </view>
            ) : (
              <text className="compose-slug-path" text-maxline="1">
                {`/blogs/${editingPostSlug}`}
              </text>
            )}
            <text className="compose-slug-hint">
              {slugPreview?.willChange
                ? t('pages.editPost.slugChangedNote')
                : t('pages.editPost.slugNote')}
            </text>
          </view>
        )}

        <view className="compose-segmented">
          <view
            className={
              mode === 'edit'
                ? 'compose-segment compose-mode-tab compose-segment--active'
                : 'compose-segment compose-mode-tab'
            }
            accessibility-element
            accessibility-label={t('pages.newPost.editorMode')}
            bindtap={() => {
              'background only';
              onChangeMode('edit');
            }}
          >
            <text
              className={
                mode === 'edit'
                  ? 'compose-segment-text compose-segment-text--active'
                  : 'compose-segment-text'
              }
            >
              {t('pages.newPost.editorMode')}
            </text>
          </view>
          <view
            className={
              mode === 'preview'
                ? 'compose-segment compose-mode-tab compose-segment--active'
                : 'compose-segment compose-mode-tab'
            }
            accessibility-element
            accessibility-label={t('pages.newPost.previewMode')}
            bindtap={() => {
              'background only';
              onChangeMode('preview');
            }}
          >
            <text
              className={
                mode === 'preview'
                  ? 'compose-segment-text compose-segment-text--active'
                  : 'compose-segment-text'
              }
            >
              {t('pages.newPost.previewMode')}
            </text>
          </view>
        </view>

        <ComposerLocaleCard
          t={t}
          drafts={drafts}
          activeLocale={activeLocale}
          defaultLocale={defaultLocale}
          completedLocalesCount={completedLocalesCount}
          onSelectLocaleTab={onSelectLocaleTab}
          onSetDefaultLocale={onSetDefaultLocale}
        />

        {!!submitError && (
          <view className="status-banner status-banner--error">
            <text className="status-banner-text status-banner-text--error">{submitError}</text>
          </view>
        )}

        {mode === 'preview' ? (
          <view className="compose-preview-stack">
            <PostCard post={previewPost} variant="featured" showActions={false} />

            <view className="card-surface compose-preview-body">
              <text className="compose-preview-eyebrow">{t('pages.newPost.previewMode')}</text>
              <HtmlRichContent
                html={formattedContent}
                emptyText={t('pages.detail.empty_content')}
              />
            </view>
          </view>
        ) : (
          <view className="compose-form">
            <view className="card-surface compose-section">
              <LynxInput
                label={t('pages.newPost.postTitle')}
                placeholder={t('pages.newPost.postTitlePlaceholder')}
                value={title}
                onChange={(val) => {
                  'background only';
                  onUpdateDraftField('title', val);
                  onClearFieldError('title');
                }}
                maxLength={300}
                confirmType="next"
                clearable
                error={fieldErrors.title}
                disabled={submitting}
              />

              <LynxInput
                label={t('pages.newPost.description')}
                placeholder={t('pages.newPost.descriptionPlaceholder')}
                value={description}
                onChange={(val) => {
                  'background only';
                  onUpdateDraftField('description', val);
                  onClearFieldError('description');
                }}
                multiline
                autoGrow
                rows={3}
                minRows={3}
                maxRows={6}
                maxHeightPx={156}
                maxLength={1000}
                error={fieldErrors.description}
                disabled={submitting}
              />
            </view>

            <ComposerCoverSection
              t={t}
              primaryIconColor={primaryIconColor}
              image={image}
              resolvedCoverPreview={resolvedCoverPreview}
              coverPreviewError={coverPreviewError}
              uploadingCover={uploadingCover}
              submitting={submitting}
              failedPresets={failedPresets}
              imageError={fieldErrors.image}
              onSelectPreset={onSelectPreset}
              onPresetError={onPresetError}
              onUploadCover={onUploadCover}
              onChangeImage={onChangeImage}
              onCoverPreviewError={onCoverPreviewError}
            />

            <ComposerCategorySection
              t={t}
              categories={categories}
              categoryInput={categoryInput}
              categorySuggestions={categorySuggestions}
              loadingSuggestions={loadingSuggestions}
              isCategoryLimitReached={isCategoryLimitReached}
              submitting={submitting}
              categoriesError={fieldErrors.categories}
              onChangeCategoryInput={onChangeCategoryInput}
              onAddCategory={onAddCategory}
              onRemoveCategory={onRemoveCategory}
            />

            <view className="card-surface compose-section">
              <LynxInput
                label={t('pages.newPost.content')}
                placeholder={t('pages.newPost.contentPlaceholder')}
                value={content}
                onChange={(val) => {
                  'background only';
                  onUpdateDraftField('content', val);
                  onClearFieldError('content');
                }}
                multiline
                autoGrow
                rows={isEditMode ? 8 : 5}
                minRows={isEditMode ? 8 : 5}
                maxRows={14}
                maxHeightPx={340}
                maxLength={200000}
                error={fieldErrors.content}
                disabled={submitting}
              />
            </view>
          </view>
        )}
      </view>
    </scroll-view>
  );
}
