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

export function ChatComposerContent({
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
  return (
    <>
      <view className="chat-scroll-fade-bottom" />
      {uploadingAttachment && (
        <view className="chat-upload-strip">
          <NavIcon name="file" size={16} color="var(--accent-ink)" />
          <text className="chat-upload-strip-text" text-maxline="1">
            {t('chat.uploadingAttachment')}
          </text>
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
                selection={composerSelection}
                selectionVersion={composerSelectionVersion}
                onSelectionChange={onComposerSelectionChange}
                keepFocusedVisual={emojiPickerOpen && !reactionPickerMessageId}
                placeholder={t('chat.messagePlaceholder')}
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
          {sendingMessage ? (
            <text className="chat-send-dots">···</text>
          ) : (
            <NavIcon
              name="send"
              size={20}
              color={isSendActive ? '#ffffff' : 'var(--ink-muted)'}
            />
          )}
          <text className="chat-sr-only">
            {sendingMessage ? t('chat.sending') : t('chat.send')}
          </text>
        </view>
      </view>
    </>
  );
}
