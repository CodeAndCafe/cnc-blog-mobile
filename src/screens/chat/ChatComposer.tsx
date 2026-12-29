import { memo } from '@lynx-js/react';

import type { StagedMediaItem, UploadProgressEvent } from '../../api/chatMediaBridge';
import { LynxInput } from '../../components/LynxInput';
import { NavIcon } from '../../components/NavIcons';
import type { CaretSelection } from '../../lib/inputCaret';
import type {
  IChatConversation,
  IChatReplyPreview,
  LanguageCode,
} from '../../types/models';
import type { TranslateFn } from '../../utils/time';
import {
  formatFileSize,
  resolveGroupMemberDisplayName,
  resolveReplyPreviewSummary,
} from './chatHelpers';

export interface ChatComposerProps {
  t: TranslateFn;
  locale: LanguageCode;
  authToken: string | null;
  primaryIconColor: string;
  mutedIconColor: string;
  selectedPillIconColor: string;
  activeConversation: IChatConversation | null;
  emojiPickerOpen: boolean;
  reactionPickerMessageId: string | null;
  uploadingAttachment: boolean;
  uploadProgress: UploadProgressEvent | null;
  stagedMediaItems: StagedMediaItem[];
  onRemoveStagedMediaItem: (stageId: string) => void;
  onClearStagedMedia: () => void;
  onCancelUpload: () => void;
  attachmentError: string | null;
  onDismissAttachmentError: () => void;
  sendError: string | null;
  onDismissSendError: () => void;
  composerActionsCollapsed: boolean;
  onExpandComposerActions: () => void;
  onPickAndUploadAttachment: (mode: 'media' | 'file') => void;
  replyingTo: IChatReplyPreview | null;
  onCancelQuote: () => void;
  composerFocused: boolean;
  messageDraft: string;
  onComposerInputChange: (next: string) => void;
  onCompositionChange: (isComposing: boolean) => void;
  composerSelection: CaretSelection | null;
  composerSelectionVersion: number;
  onComposerSelectionChange: (sel: CaretSelection) => void;
  onComposerInputWrapTap: () => void;
  onComposerFocus: () => void;
  onComposerBlur: () => void;
  onToggleComposerEmojiPicker: () => void;
  onSendMessage: (overrideText?: string) => void;
  sendingMessage: boolean;
  isSendActive: boolean;
  failedImages: Record<string, boolean>;
  onImageError: (key: string) => void;
}

export const ChatComposerContent = memo(function ChatComposerContent({
  t,
  locale,
  authToken,
  primaryIconColor,
  mutedIconColor,
  selectedPillIconColor,
  activeConversation,
  emojiPickerOpen,
  reactionPickerMessageId,
  uploadingAttachment,
  uploadProgress,
  stagedMediaItems,
  onRemoveStagedMediaItem,
  onClearStagedMedia,
  onCancelUpload,
  attachmentError,
  onDismissAttachmentError,
  sendError,
  onDismissSendError,
  composerActionsCollapsed,
  onExpandComposerActions,
  onPickAndUploadAttachment,
  replyingTo,
  onCancelQuote,
  composerFocused,
  messageDraft,
  onComposerInputChange,
  onCompositionChange,
  composerSelection,
  composerSelectionVersion,
  onComposerSelectionChange,
  onComposerInputWrapTap,
  onComposerFocus,
  onComposerBlur,
  onToggleComposerEmojiPicker,
  onSendMessage,
  sendingMessage,
  isSendActive,
  failedImages,
  onImageError,
}: ChatComposerProps) {
  const uploadPercent = uploadProgress ? Math.max(0, Math.min(100, uploadProgress.percent)) : 0;
  const hasStagedMedia = stagedMediaItems.length > 0;

  return (
    <>
      <view className="chat-scroll-fade-bottom" />

      {hasStagedMedia && (
        <view className="chat-staged-media-strip">
          <view className="chat-staged-media-header">
            <text className="chat-staged-media-title" text-maxline="1">
              {t('chat.stagedMediaCount', { count: stagedMediaItems.length })}
            </text>
            <view
              className="chat-staged-media-clear-btn"
              accessibility-element={true}
              accessibility-label={t('common.clear')}
              accessibility-traits="button"
              bindtap={onClearStagedMedia}
            >
              <text className="chat-staged-media-clear-text">{t('common.clear')}</text>
            </view>
          </view>
          <scroll-view className="chat-staged-media-scroll" scroll-orientation="horizontal">
            <view className="chat-staged-media-row">
              {stagedMediaItems.map((item) => {
                const thumbKey = `staged-media-${item.stageId}`;
                const hasPreview = Boolean(item.previewUrl) && !failedImages[thumbKey];
                return (
                  <view key={item.stageId} className="chat-staged-media-card">
                    {item.kind === 'image' && hasPreview ? (
                      <image
                        className="chat-staged-media-thumb"
                        src={item.previewUrl!}
                        mode="aspectFill"
                        binderror={() => {
                          'background only';
                          onImageError(thumbKey);
                        }}
                      />
                    ) : item.kind === 'video' ? (
                      <view className="chat-staged-media-thumb chat-staged-media-thumb--video">
                        {hasPreview && (
                          <image
                            className="chat-staged-media-thumb-bg"
                            src={item.previewUrl!}
                            mode="aspectFill"
                            binderror={() => {
                              'background only';
                              onImageError(thumbKey);
                            }}
                          />
                        )}
                        <NavIcon name="play" size={20} color="#ffffff" />
                      </view>
                    ) : (
                      <view className="chat-staged-media-thumb chat-staged-media-thumb--file">
                        <NavIcon name="file" size={22} color="var(--accent-ink)" />
                      </view>
                    )}

                    <view className="chat-staged-media-meta">
                      <text className="chat-staged-media-name" text-maxline="1">
                        {item.fileName}
                      </text>
                      <text className="chat-staged-media-size" text-maxline="1">
                        {formatFileSize(item.sizeBytes)}
                      </text>
                    </view>

                    <view
                      className="chat-staged-media-remove-btn"
                      accessibility-element={true}
                      accessibility-label={`${t('common.remove')} ${item.fileName}`}
                      accessibility-traits="button"
                      bindtap={() => {
                        'background only';
                        onRemoveStagedMediaItem(item.stageId);
                      }}
                    >
                      <NavIcon name="close" size={14} color="#ffffff" />
                    </view>
                  </view>
                );
              })}
            </view>
          </scroll-view>
        </view>
      )}

      {uploadingAttachment && (
        <view className="chat-upload-strip">
          <view className="chat-upload-strip-body">
            <view className="chat-upload-strip-top">
              <NavIcon name="file" size={16} color="var(--accent-ink)" />
              <text className="chat-upload-strip-text" text-maxline="1">
                {uploadProgress
                  ? t('chat.uploadingProgress', { percent: uploadPercent })
                  : t('chat.uploadingAttachment')}
              </text>
            </view>
            <view className="chat-upload-progress-track">
              <view
                className="chat-upload-progress-fill"
                style={{ width: `${uploadPercent}%` }}
              />
            </view>
          </view>
          <view
            className="chat-upload-cancel-btn"
            accessibility-element={true}
            accessibility-label={t('chat.cancelUpload')}
            accessibility-traits="button"
            bindtap={onCancelUpload}
          >
            <NavIcon name="close" size={15} color="var(--danger-ink)" />
            <text className="chat-upload-cancel-text">{t('common.cancel')}</text>
          </view>
        </view>
      )}

      {!!attachmentError && (
        <view
          className="status-banner status-banner--error chat-composer-error"
          bindtap={onDismissAttachmentError}
        >
          <text className="status-banner-text status-banner-text--error">
            {attachmentError}
          </text>
        </view>
      )}
      {!!sendError && (
        <view
          className="status-banner status-banner--error chat-composer-error"
          bindtap={onDismissSendError}
        >
          <text className="status-banner-text status-banner-text--error">{sendError}</text>
        </view>
      )}

      <view className="chat-composer-row">
        <view
          className={
            composerActionsCollapsed
              ? 'chat-composer-left-actions chat-composer-left-actions--collapsed'
              : 'chat-composer-left-actions'
          }
        >
          {composerActionsCollapsed ? (
            <view
              className="chat-header-orb chat-composer-icon-btn chat-composer-expand-btn"
              accessibility-element={true}
              accessibility-label={t('chat.expandComposerActions')}
              accessibility-traits="button"
              bindtap={onExpandComposerActions}
            >
              <NavIcon name="chevron-right" size={19} color={primaryIconColor} />
            </view>
          ) : (
            <>
              <view
                className={
                  uploadingAttachment
                    ? 'chat-header-orb chat-composer-icon-btn chat-composer-media-btn chat-header-orb--disabled'
                    : 'chat-header-orb chat-composer-icon-btn chat-composer-media-btn'
                }
                accessibility-element={true}
                accessibility-label={t('chat.attachMedia')}
                accessibility-traits="button"
                bindtap={() => {
                  'background only';
                  onPickAndUploadAttachment('media');
                }}
              >
                <NavIcon name="photo-video" size={19} color={primaryIconColor} />
              </view>

              <view
                className={
                  uploadingAttachment
                    ? 'chat-header-orb chat-composer-icon-btn chat-composer-attach-btn chat-header-orb--disabled'
                    : 'chat-header-orb chat-composer-icon-btn chat-composer-attach-btn'
                }
                accessibility-element={true}
                accessibility-label={t('chat.attachFile')}
                accessibility-traits="button"
                bindtap={() => {
                  'background only';
                  onPickAndUploadAttachment('file');
                }}
              >
                <NavIcon name="paperclip" size={19} color={primaryIconColor} />
              </view>
            </>
          )}
        </view>

        <view
          className={[
            'chat-composer-card',
            replyingTo ? 'chat-composer-card--quoting' : '',
            composerFocused ? 'chat-composer-card--focused' : '',
          ]
            .filter(Boolean)
            .join(' ')}
        >
          {replyingTo &&
            (() => {
              const composerQuoteSender = resolveGroupMemberDisplayName(
                activeConversation,
                replyingTo.sender,
              );
              const composerQuoteSummary = resolveReplyPreviewSummary(
                replyingTo,
                t,
                locale,
                authToken,
              );
              const composerQuoteThumbKey = `composer-quote-thumb-${replyingTo.id}`;
              return (
                <view className="chat-composer-quote">
                  <view className="chat-composer-quote-bar" />
                  <view className="chat-composer-quote-body">
                    <text className="chat-composer-quote-sender" text-maxline="1">
                      {composerQuoteSender}
                    </text>
                    <view className="chat-composer-quote-snippet-row">
                      {composerQuoteSummary.iconName && (
                        <NavIcon
                          name={composerQuoteSummary.iconName}
                          size={13}
                          color={mutedIconColor}
                        />
                      )}
                      <text className="chat-composer-quote-snippet" text-maxline="1">
                        {composerQuoteSummary.snippet}
                      </text>
                    </view>
                  </view>
                  {composerQuoteSummary.thumbUrl && !failedImages[composerQuoteThumbKey] && (
                    <image
                      className="chat-composer-quote-thumb"
                      src={composerQuoteSummary.thumbUrl}
                      mode="aspectFill"
                      binderror={() => {
                        'background only';
                        onImageError(composerQuoteThumbKey);
                      }}
                    />
                  )}
                  <view
                    className="chat-composer-quote-close"
                    accessibility-element={true}
                    accessibility-label={t('chat.cancelQuote')}
                    accessibility-traits="button"
                    bindtap={onCancelQuote}
                  >
                    <NavIcon name="close" size={16} color="var(--accent-ink)" />
                  </view>
                </view>
              );
            })()}

          <view className="chat-composer-input-row">
            <view className="chat-composer-input-wrap" bindtap={onComposerInputWrapTap}>
              <LynxInput
                id="chat-message-input"
                value={messageDraft}
                onChange={onComposerInputChange}
                onCompositionChange={onCompositionChange}
                selection={composerSelection}
                selectionVersion={composerSelectionVersion}
                onSelectionChange={onComposerSelectionChange}
                keepFocusedVisual={emojiPickerOpen && !reactionPickerMessageId}
                placeholder={
                  hasStagedMedia
                    ? t('chat.mediaCaptionPlaceholder')
                    : t('chat.messagePlaceholder')
                }
                multiline
                autoGrow
                minRows={1}
                maxRows={5}
                lineHeightPx={20}
                minHeightPx={44}
                maxHeightPx={128}
                charsPerLineEstimate={28}
                maxLength={4000}
                confirmType="send"
                onFocus={onComposerFocus}
                onBlur={onComposerBlur}
                onConfirm={(next) => {
                  'background only';
                  onSendMessage(next);
                }}
              />
            </view>

            <view
              className={
                emojiPickerOpen && !reactionPickerMessageId
                  ? 'chat-composer-inline-emoji-btn chat-composer-emoji-btn chat-composer-inline-emoji-btn--active'
                  : 'chat-composer-inline-emoji-btn chat-composer-emoji-btn'
              }
              accessibility-element={true}
              accessibility-label={t('chat.emojiPicker')}
              accessibility-traits="button"
              bindtap={onToggleComposerEmojiPicker}
            >
              <NavIcon
                name="smile"
                size={20}
                color={
                  emojiPickerOpen && !reactionPickerMessageId
                    ? selectedPillIconColor
                    : mutedIconColor
                }
              />
            </view>
          </view>
        </view>

        <view
          className={
            isSendActive
              ? 'chat-send-btn chat-composer-send chat-send-btn--active'
              : sendingMessage
                ? 'chat-send-btn chat-composer-send chat-send-btn--sending'
                : 'chat-send-btn chat-composer-send chat-send-btn--idle'
          }
          accessibility-element={true}
          accessibility-label={t('chat.send')}
          accessibility-traits="button"
          bindtap={() => {
            'background only';
            onSendMessage();
          }}
        >
          <NavIcon
            name="send"
            size={20}
            color={isSendActive || sendingMessage ? '#ffffff' : 'var(--ink-muted)'}
          />
          <text className="chat-sr-only">
            {sendingMessage ? t('chat.sending') : t('chat.send')}
          </text>
        </view>
      </view>
    </>
  );
});
