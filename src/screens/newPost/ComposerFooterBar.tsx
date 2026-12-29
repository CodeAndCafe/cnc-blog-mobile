import type { TranslateFn } from '../../utils/time';

export interface ComposerFooterBarProps {
  t: TranslateFn;
  isEditMode: boolean;
  submitError: string | null;
  submitting: boolean;
  uploadingCover: boolean;
  deletingPost: boolean;
  isDirty: boolean;
  confirmReset: boolean;
  onCancelEdit: () => void;
  onPublish: () => void;
  onRequestReset: () => void;
  onConfirmReset: () => void;
  onCancelReset: () => void;
}

export function ComposerFooterBar({
  t,
  isEditMode,
  submitError,
  submitting,
  uploadingCover,
  deletingPost,
  isDirty,
  confirmReset,
  onCancelEdit,
  onPublish,
  onRequestReset,
  onConfirmReset,
  onCancelReset,
}: ComposerFooterBarProps) {
  if (__MAIN_THREAD__) return null;

  return (
    <view
      className={
        isEditMode ? 'compose-docked-footer compose-docked-footer--edit' : 'compose-docked-footer'
      }
    >
      {!!submitError && (
        <text className="compose-docked-error" text-maxline="2">
          {submitError}
        </text>
      )}

      <view className="compose-actions-row">
        {isEditMode ? (
          <>
            <view
              className={
                submitting || uploadingCover || deletingPost
                  ? 'btn-outline compose-reset-btn btn-primary--disabled'
                  : 'btn-outline compose-reset-btn'
              }
              accessibility-element
              accessibility-label={t('common.cancel')}
              bindtap={() => {
                'background only';
                if (!submitting && !uploadingCover && !deletingPost) {
                  onCancelEdit();
                }
              }}
            >
              <text className="btn-outline-text">{t('common.cancel')}</text>
            </view>

            <view
              className={
                submitting || uploadingCover || deletingPost
                  ? 'btn-primary compose-publish-btn btn-primary--disabled'
                  : 'btn-primary compose-publish-btn'
              }
              accessibility-element
              accessibility-label={t('pages.editPost.saveBtn')}
              bindtap={() => {
                'background only';
                onPublish();
              }}
            >
              <text className="btn-primary-text">
                {submitting ? t('pages.editPost.saving') : t('pages.editPost.saveBtn')}
              </text>
            </view>
          </>
        ) : confirmReset ? (
          <>
            <view
              className="btn-danger compose-confirm-reset-btn"
              accessibility-element
              accessibility-label={t('pages.newPost.confirmClearBtn')}
              bindtap={() => {
                'background only';
                if (!submitting) {
                  onConfirmReset();
                }
              }}
            >
              <text className="btn-danger-text">{t('pages.newPost.confirmClearBtn')}</text>
            </view>
            <view
              className="btn-outline compose-cancel-reset-btn"
              accessibility-element
              accessibility-label={t('pages.newPost.cancelClearBtn')}
              bindtap={() => {
                'background only';
                onCancelReset();
              }}
            >
              <text className="btn-outline-text">{t('pages.newPost.cancelClearBtn')}</text>
            </view>
          </>
        ) : (
          <>
            <view
              className={
                submitting || uploadingCover || !isDirty
                  ? 'btn-outline compose-reset-btn btn-primary--disabled'
                  : 'btn-outline compose-reset-btn'
              }
              accessibility-element
              accessibility-label={t('pages.newPost.clearBtn')}
              bindtap={() => {
                'background only';
                if (!submitting && !uploadingCover && isDirty) {
                  onRequestReset();
                }
              }}
            >
              <text className="btn-outline-text">{t('pages.newPost.clearBtn')}</text>
            </view>

            <view
              className={
                submitting || uploadingCover
                  ? 'btn-primary compose-publish-btn btn-primary--disabled'
                  : 'btn-primary compose-publish-btn'
              }
              accessibility-element
              accessibility-label={t('pages.newPost.publishBtn')}
              bindtap={() => {
                'background only';
                onPublish();
              }}
            >
              <text className="btn-primary-text">
                {submitting ? t('pages.newPost.publishing') : t('pages.newPost.publishBtn')}
              </text>
            </view>
          </>
        )}
      </view>
    </view>
  );
}
