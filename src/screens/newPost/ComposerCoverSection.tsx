import { resolveMediaUrl } from '../../api/client';
import { LynxInput } from '../../components/LynxInput';
import { NavIcon } from '../../components/NavIcons';
import type { TranslateFn } from '../../utils/time';
import { COVER_IMAGE_PRESETS } from './draftHelpers';

export interface ComposerCoverSectionProps {
  t: TranslateFn;
  primaryIconColor: string;
  image: string;
  resolvedCoverPreview: string;
  coverPreviewError: boolean;
  uploadingCover: boolean;
  submitting: boolean;
  failedPresets: Record<string, boolean>;
  imageError?: string;
  onSelectPreset: (url: string) => void;
  onPresetError: (presetId: string) => void;
  onUploadCover: () => void;
  onChangeImage: (val: string) => void;
  onCoverPreviewError: () => void;
}

export function ComposerCoverSection({
  t,
  primaryIconColor,
  image,
  resolvedCoverPreview,
  coverPreviewError,
  uploadingCover,
  submitting,
  failedPresets,
  imageError,
  onSelectPreset,
  onPresetError,
  onUploadCover,
  onChangeImage,
  onCoverPreviewError,
}: ComposerCoverSectionProps) {
  if (__MAIN_THREAD__) return null;

  return (
    <view className="card-surface compose-section">
      <view className="compose-section-header">
        <text className="compose-section-label">{t('pages.newPost.coverImage')}</text>
        <text className="compose-section-meta">16:9</text>
      </view>

      <view className="cover-presets-row">
        {COVER_IMAGE_PRESETS.map((preset) => {
          const isActive = image.trim() === preset.url;
          const presetSrc = resolveMediaUrl(preset.url);
          return (
            <view
              key={preset.id}
              className={
                isActive ? 'cover-preset-btn cover-preset-btn--active' : 'cover-preset-btn'
              }
              accessibility-element
              accessibility-label={preset.label}
              bindtap={() => {
                'background only';
                onSelectPreset(preset.url);
              }}
            >
              {presetSrc && !failedPresets[preset.id] ? (
                <image
                  className="cover-preset-thumb"
                  src={presetSrc}
                  mode="aspectFill"
                  binderror={() => {
                    'background only';
                    onPresetError(preset.id);
                  }}
                />
              ) : (
                <view className="cover-preset-thumb" />
              )}
              <text
                className={
                  isActive
                    ? 'cover-preset-label cover-preset-label--active'
                    : 'cover-preset-label'
                }
                text-maxline="1"
              >
                {preset.label}
              </text>
            </view>
          );
        })}
      </view>

      <view
        className={
          submitting || uploadingCover
            ? 'btn-outline cover-upload-btn btn-primary--disabled'
            : 'btn-outline cover-upload-btn'
        }
        accessibility-element
        accessibility-label={t('pages.newPost.uploadCoverBtn')}
        bindtap={() => {
          'background only';
          onUploadCover();
        }}
      >
        <NavIcon name="plus" size={16} color={primaryIconColor} />
        <text className="cover-upload-btn-text">
          {uploadingCover
            ? t('pages.newPost.uploadingCover')
            : t('pages.newPost.uploadCoverBtn')}
        </text>
      </view>

      <LynxInput
        placeholder={t('pages.newPost.coverImagePlaceholder')}
        value={image}
        onChange={onChangeImage}
        maxLength={1000000}
        clearable
        error={imageError}
        disabled={submitting || uploadingCover}
      />

      {resolvedCoverPreview && !coverPreviewError ? (
        <view className="cover-preview-frame">
          <image
            className="cover-preview-image"
            src={resolvedCoverPreview}
            mode="aspectFill"
            binderror={() => {
              'background only';
              onCoverPreviewError();
            }}
          />
        </view>
      ) : resolvedCoverPreview && coverPreviewError ? (
        <view className="cover-preview-placeholder cover-preview-placeholder--error">
          <text className="cover-preview-error-text">{t('pages.newPost.coverLoadError')}</text>
        </view>
      ) : (
        <view className="cover-preview-placeholder">
          <text className="cover-preview-placeholder-text">
            {t('pages.newPost.coverImagePlaceholder')}
          </text>
        </view>
      )}
    </view>
  );
}
