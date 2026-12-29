import { resolveMediaUrl } from '../../api/client';
import { LynxInput } from '../../components/LynxInput';
import { useApp } from '../../store/AppContext';
import type { ICommentItem } from '../../types/models';
import { getMobileAvatarImageSources } from '../../utils/imageOpt';
import { formatRelativeTime, getAuthorInitials } from '../../utils/time';
import { CommentCharCounter } from './CommentComposer';
import {
  MAX_COMMENT_LENGTH,
  isEditedComment,
  parseCommentMentionSegments,
} from './commentHelpers';

function renderCommentContent(content: string) {
  const segments = parseCommentMentionSegments(content);
  return (
    <text className="comment-bubble-text">
      {segments.map((segment, idx) =>
        segment.isMention ? (
          <text key={`mention-${idx}`} className="comment-mention-text">
            {segment.text}
          </text>
        ) : (
          segment.text
        ),
      )}
    </text>
  );
}

export interface CommentItemProps {
  item: ICommentItem;
  isReply: boolean;
  postOwnerId?: string;
  fallbackAvatars: Record<string, boolean>;
  failedAvatars: Record<string, boolean>;
  isLiking: boolean;
  isDeleting: boolean;
  isConfirmingDelete: boolean;
  isEditing: boolean;
  isHighlighted: boolean;
  editDraft: string;
  editSubmitting: boolean;
  editError: string | null;
  onAvatarError: (avatarKey: string, isOptimized?: boolean) => void;
  onToggleLike: (comment: ICommentItem) => void;
  onStartReply: (comment: ICommentItem) => void;
  onStartEdit: (comment: ICommentItem) => void;
  onCancelEdit: () => void;
  onChangeEditDraft: (next: string) => void;
  onSaveEdit: () => void;
  onRequestDeleteConfirm: (commentId: string) => void;
  onCancelDeleteConfirm: () => void;
  onConfirmDelete: (commentId: string) => void;
}

export function CommentItem({
  item,
  isReply,
  postOwnerId,
  fallbackAvatars,
  failedAvatars,
  isLiking,
  isDeleting,
  isConfirmingDelete,
  isEditing,
  isHighlighted,
  editDraft,
  editSubmitting,
  editError,
  onAvatarError,
  onToggleLike,
  onStartReply,
  onStartEdit,
  onCancelEdit,
  onChangeEditDraft,
  onSaveEdit,
  onRequestDeleteConfirm,
  onCancelDeleteConfirm,
  onConfirmDelete,
}: CommentItemProps) {
  if (__MAIN_THREAD__) return null;
  const { t, locale, auth } = useApp();

  const resolvedAvatar = resolveMediaUrl(item.author.avatarUrl);
  const commentAvatarSources = getMobileAvatarImageSources(resolvedAvatar, isReply ? 28 : 34);
  const avatarFailureKey = `${item.id}-${resolvedAvatar}`;
  const effectiveCommentAvatar = fallbackAvatars[avatarFailureKey]
    ? commentAvatarSources.fallbackSrc
    : commentAvatarSources.src;
  const showAvatar = Boolean(effectiveCommentAvatar) && !failedAvatars[avatarFailureKey];
  const initials = getAuthorInitials(item.author.fullName, item.author.username);
  const authorDisplayName = item.author.fullName?.trim() || item.author.username;
  const showAuthorHandle = Boolean(
    item.author.username &&
      authorDisplayName.trim().toLowerCase() !== item.author.username.trim().toLowerCase(),
  );
  const isPostAuthor = Boolean(postOwnerId && item.author.id === postOwnerId);
  const isCommentOwner = Boolean(
    auth.isLoggedIn && (item.isOwner || (auth.userId && item.author.id === auth.userId)),
  );
  const canDelete = Boolean(
    isCommentOwner ||
      (auth.isLoggedIn && auth.userId && postOwnerId && postOwnerId === auth.userId),
  );
  const relativeTime = formatRelativeTime(item.createdAt, t, locale);
  const wasEdited = isEditedComment(item.createdAt, item.updatedAt);

  return (
    <view
      id={`comment-${item.id}`}
      className={isReply ? 'comment-item comment-item--reply' : 'comment-item'}
    >
      {showAvatar ? (
        <image
          className={isReply ? 'comment-avatar comment-avatar--reply' : 'comment-avatar'}
          src={effectiveCommentAvatar}
          mode="aspectFill"
          binderror={() => {
            'background only';
            onAvatarError(avatarFailureKey, commentAvatarSources.isOptimized);
          }}
        />
      ) : (
        <view
          className={
            isReply
              ? 'comment-avatar comment-avatar--reply comment-avatar--fallback'
              : 'comment-avatar comment-avatar--fallback'
          }
        >
          <text className="comment-avatar-text">{initials}</text>
        </view>
      )}

      <view className="comment-main">
        <view
          className={
            isHighlighted ? 'comment-bubble comment-card--highlighted' : 'comment-bubble'
          }
        >
          <view className="comment-author-row">
            <text className="comment-author-name">{authorDisplayName}</text>
            {showAuthorHandle && (
              <text className="comment-author-handle">{`@${item.author.username}`}</text>
            )}
            {isPostAuthor && (
              <view className="comment-author-badge">
                <text className="comment-author-badge-text">{t('comments.authorBadge')}</text>
              </view>
            )}
            {wasEdited && (
              <text className="comment-edited-tag">{`(${t('comments.edited')})`}</text>
            )}
          </view>

          {isReply && item.replyToUser && (
            <text className="comment-reply-ref">{`↳ @${item.replyToUser.username}`}</text>
          )}

          {isEditing ? (
            <view className="comment-edit-box">
              <LynxInput
                id={`comment-edit-${item.id}`}
                value={editDraft}
                onChange={onChangeEditDraft}
                placeholder={t('comments.placeholder')}
                multiline
                rows={2}
                maxLength={MAX_COMMENT_LENGTH}
                disabled={editSubmitting}
              />
              <CommentCharCounter draftLength={editDraft.length} />
              {!!editError && <text className="comment-edit-error">{editError}</text>}
              <view className="comment-edit-actions">
                <view className="btn-outline comment-edit-cancel-btn" bindtap={onCancelEdit}>
                  <text className="btn-outline-text">{t('common.cancel')}</text>
                </view>
                <view
                  className={
                    !editDraft.trim() || editSubmitting
                      ? 'btn-primary comment-edit-save-btn btn-primary--disabled'
                      : 'btn-primary comment-edit-save-btn'
                  }
                  bindtap={() => {
                    'background only';
                    onSaveEdit();
                  }}
                >
                  <text className="btn-primary-text">
                    {editSubmitting ? t('comments.savingEdit') : t('comments.saveEdit')}
                  </text>
                </view>
              </view>
            </view>
          ) : (
            renderCommentContent(item.content)
          )}
        </view>

        <view className="comment-actions-row">
          {!!relativeTime && <text className="comment-time-text">{relativeTime}</text>}

          <view
            className={
              item.hasLiked
                ? 'comment-action-pill comment-action-pill--liked'
                : 'comment-action-pill'
            }
            bindtap={() => {
              'background only';
              if (!isLiking) {
                onToggleLike(item);
              }
            }}
          >
            <text
              className={
                item.hasLiked
                  ? 'comment-action-text comment-action-text--liked'
                  : 'comment-action-text'
              }
            >
              {`${item.hasLiked ? '♥' : '♡'} ${item.likeCount}`}
            </text>
          </view>

          <view
            className="comment-action-pill"
            bindtap={() => {
              'background only';
              onStartReply(item);
            }}
          >
            <text className="comment-action-text">{t('comments.reply')}</text>
          </view>

          {isCommentOwner && !isEditing && (
            <view
              className="comment-action-pill"
              bindtap={() => {
                'background only';
                onStartEdit(item);
              }}
            >
              <text className="comment-action-text">{t('comments.edit')}</text>
            </view>
          )}

          {canDelete && (
            <view
              className={
                isConfirmingDelete
                  ? 'comment-action-pill comment-action-pill--danger-confirm comment-action-pill--separated'
                  : 'comment-action-pill comment-action-pill--danger comment-action-pill--separated'
              }
              bindtap={() => {
                'background only';
                if (isDeleting) {
                  return;
                }
                if (isConfirmingDelete) {
                  onConfirmDelete(item.id);
                } else {
                  onRequestDeleteConfirm(item.id);
                }
              }}
            >
              <text
                className={
                  isConfirmingDelete
                    ? 'comment-action-text comment-action-text--danger-confirm'
                    : 'comment-action-text comment-action-text--danger'
                }
              >
                {isConfirmingDelete ? t('comments.confirmDelete') : t('comments.delete')}
              </text>
            </view>
          )}

          {isConfirmingDelete && (
            <view
              className="comment-action-pill"
              bindtap={() => {
                'background only';
                onCancelDeleteConfirm();
              }}
            >
              <text className="comment-action-text">{t('common.cancel')}</text>
            </view>
          )}
        </view>
      </view>
    </view>
  );
}
