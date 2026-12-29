import { LynxInput } from '../../components/LynxInput';
import { useApp } from '../../store/AppContext';
import {
  CHAR_COUNTER_THRESHOLD,
  MAX_COMMENT_LENGTH,
  type ReplyTargetState,
} from './commentHelpers';

export interface CommentCharCounterProps {
  draftLength: number;
}

export function CommentCharCounter({ draftLength }: CommentCharCounterProps) {
  if (__MAIN_THREAD__) return null;
  const { t } = useApp();

  if (draftLength <= CHAR_COUNTER_THRESHOLD) {
    return null;
  }
  const counterClass =
    draftLength >= MAX_COMMENT_LENGTH
      ? 'comment-char-counter comment-char-counter--limit'
      : draftLength > 1850
        ? 'comment-char-counter comment-char-counter--warn'
        : 'comment-char-counter';

  return (
    <text className={counterClass}>
      {t('comments.charCount', {
        count: draftLength,
        max: MAX_COMMENT_LENGTH,
      })}
    </text>
  );
}

export interface InlineReplyComposerProps {
  rootId: string;
  replyTarget: ReplyTargetState;
  replyDraft: string;
  replySubmitting: boolean;
  replySubmitError: string | null;
  onChangeDraft: (next: string) => void;
  onCancel: () => void;
  onSubmit: () => void;
}

export function InlineReplyComposer({
  rootId,
  replyTarget,
  replyDraft,
  replySubmitting,
  replySubmitError,
  onChangeDraft,
  onCancel,
  onSubmit,
}: InlineReplyComposerProps) {
  if (__MAIN_THREAD__) return null;
  const { t } = useApp();

  return (
    <view id={`comment-reply-wrap-${rootId}`} className="comment-inline-reply-box">
      <view className="post-comments-reply-banner">
        <text className="post-comments-reply-banner-text" text-maxline="1">
          {t('comments.replyingTo', {
            name: replyTarget.replyToUser.fullName || replyTarget.replyToUser.username,
            username: replyTarget.replyToUser.username,
          })}
        </text>
        <view className="post-comments-reply-cancel" bindtap={onCancel}>
          <text className="post-comments-reply-cancel-text">{t('comments.cancelReply')}</text>
        </view>
      </view>

      <LynxInput
        id={`comment-reply-input-${rootId}`}
        value={replyDraft}
        onChange={onChangeDraft}
        placeholder={t('comments.replyPlaceholder', {
          username: replyTarget.replyToUser.username,
        })}
        multiline
        autoGrow
        rows={2}
        minRows={2}
        maxRows={6}
        maxHeightPx={156}
        maxLength={MAX_COMMENT_LENGTH}
        confirmType="send"
        disabled={replySubmitting}
        onConfirm={() => {
          'background only';
          onSubmit();
        }}
      />

      {!!replySubmitError && (
        <view className="status-banner status-banner--error">
          <text className="status-banner-text status-banner-text--error">
            {replySubmitError}
          </text>
        </view>
      )}

      <view className="post-comments-composer-actions">
        <CommentCharCounter draftLength={replyDraft.length} />
        <view className="post-comments-composer-btns">
          <view className="btn-outline post-comments-inline-cancel-btn" bindtap={onCancel}>
            <text className="btn-outline-text">{t('common.cancel')}</text>
          </view>
          <view
            className={
              !replyDraft.trim() || replySubmitting
                ? 'btn-primary post-comments-send-btn btn-primary--disabled'
                : 'btn-primary post-comments-send-btn'
            }
            bindtap={() => {
              'background only';
              onSubmit();
            }}
          >
            <text className="btn-primary-text">
              {replySubmitting ? t('comments.sending') : t('comments.send')}
            </text>
          </view>
        </view>
      </view>
    </view>
  );
}

export interface RootCommentComposerProps {
  commentDraft: string;
  commentSubmitting: boolean;
  commentSubmitError: string | null;
  onChangeDraft: (next: string) => void;
  onSubmit: () => void;
}

export function RootCommentComposer({
  commentDraft,
  commentSubmitting,
  commentSubmitError,
  onChangeDraft,
  onSubmit,
}: RootCommentComposerProps) {
  if (__MAIN_THREAD__) return null;
  const { t } = useApp();

  return (
    <>
      <LynxInput
        id="post-comment-root-input"
        value={commentDraft}
        onChange={onChangeDraft}
        placeholder={t('comments.placeholder')}
        multiline
        autoGrow
        rows={2}
        minRows={2}
        maxRows={6}
        maxHeightPx={156}
        maxLength={MAX_COMMENT_LENGTH}
        confirmType="send"
        disabled={commentSubmitting}
        onConfirm={() => {
          'background only';
          onSubmit();
        }}
      />

      {!!commentSubmitError && (
        <view className="status-banner status-banner--error">
          <text className="status-banner-text status-banner-text--error">
            {commentSubmitError}
          </text>
        </view>
      )}

      <view className="post-comments-composer-actions">
        <CommentCharCounter draftLength={commentDraft.length} />
        <view
          className={
            !commentDraft.trim() || commentSubmitting
              ? 'btn-primary post-comments-send-btn btn-primary--disabled'
              : 'btn-primary post-comments-send-btn'
          }
          bindtap={() => {
            'background only';
            onSubmit();
          }}
        >
          <text className="btn-primary-text">
            {commentSubmitting ? t('comments.sending') : t('comments.send')}
          </text>
        </view>
      </view>
    </>
  );
}
