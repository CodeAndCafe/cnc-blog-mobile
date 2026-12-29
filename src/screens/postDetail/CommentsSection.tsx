import { useApp } from '../../store/AppContext';
import type { ICommentItem, IPostItem } from '../../types/models';
import { InlineReplyComposer, RootCommentComposer } from './CommentComposer';
import { CommentItem } from './CommentItem';
import type { PostCommentsController } from './usePostComments';

export interface CommentsSectionProps {
  post: IPostItem;
  controller: PostCommentsController;
  fallbackAvatars: Record<string, boolean>;
  failedAvatars: Record<string, boolean>;
  onAvatarError: (avatarKey: string, isOptimized?: boolean) => void;
}

export function CommentsSection({
  post,
  controller,
  fallbackAvatars,
  failedAvatars,
  onAvatarError,
}: CommentsSectionProps) {
  if (__MAIN_THREAD__) return null;
  const { t, auth, navigateAuth } = useApp();

  const postOwnerId = post.user_id || post.authorProfile?.id;
  const {
    comments,
    sortedComments,
    totalComments,
    sortMode,
    setSortMode,
    commentsLoading,
    commentsLoadFailed,
    commentsError,
    commentsLive,
    commentDraft,
    setCommentDraft,
    commentSubmitting,
    commentSubmitError,
    replyTarget,
    replyRootInList,
    replyDraft,
    setReplyDraft,
    replySubmitting,
    replySubmitError,
    commentActionError,
    likingIds,
    deletingIds,
    confirmDeleteId,
    setConfirmDeleteId,
    editingCommentId,
    editDraft,
    setEditDraft,
    editSubmitting,
    editError,
    activeHighlightId,
    handleRetryComments,
    handleStartReply,
    handleCancelReply,
    handleStartEdit,
    handleCancelEdit,
    handleSaveEdit,
    handleSubmitRootComment,
    handleSubmitReply,
    handleToggleLike,
    handleDeleteComment,
  } = controller;

  const renderNode = (item: ICommentItem, isReply: boolean) => (
    <CommentItem
      key={item.id}
      item={item}
      isReply={isReply}
      postOwnerId={postOwnerId}
      fallbackAvatars={fallbackAvatars}
      failedAvatars={failedAvatars}
      isLiking={Boolean(likingIds[item.id])}
      isDeleting={Boolean(deletingIds[item.id])}
      isConfirmingDelete={confirmDeleteId === item.id}
      isEditing={editingCommentId === item.id}
      isHighlighted={Boolean(activeHighlightId && item.id === activeHighlightId)}
      editDraft={editDraft}
      editSubmitting={editSubmitting}
      editError={editError}
      onAvatarError={onAvatarError}
      onToggleLike={(target) => {
        'background only';
        void handleToggleLike(target);
      }}
      onStartReply={handleStartReply}
      onStartEdit={handleStartEdit}
      onCancelEdit={handleCancelEdit}
      onChangeEditDraft={setEditDraft}
      onSaveEdit={() => {
        'background only';
        void handleSaveEdit();
      }}
      onRequestDeleteConfirm={(id) => {
        'background only';
        setConfirmDeleteId(id);
      }}
      onCancelDeleteConfirm={() => {
        'background only';
        setConfirmDeleteId(null);
      }}
      onConfirmDelete={(id) => {
        'background only';
        void handleDeleteComment(id);
      }}
    />
  );

  return (
    <view className="post-comments-section">
      <view className="post-comments-header">
        <view className="post-comments-header-top">
          <view className="post-comments-title-group">
            <text className="section-heading">{t('comments.title')}</text>
            <view className="post-comments-count-pill">
              <text className="post-comments-count-text">{String(totalComments)}</text>
            </view>
          </view>

          <view
            className={
              commentsLive
                ? 'post-comments-live-pill post-comments-live-pill--active'
                : 'post-comments-live-pill'
            }
          >
            <view
              className={
                commentsLive
                  ? 'post-comments-live-dot post-comments-live-dot--active'
                  : 'post-comments-live-dot'
              }
            />
            <text
              className={
                commentsLive
                  ? 'post-comments-live-text post-comments-live-text--active'
                  : 'post-comments-live-text'
              }
            >
              {commentsLive ? t('comments.live') : t('comments.offline')}
            </text>
          </view>
        </view>

        {comments.length > 1 && (
          <view className="post-comments-sort-bar">
            <view
              className={
                sortMode === 'newest'
                  ? 'post-comments-sort-btn post-comments-sort-btn--active'
                  : 'post-comments-sort-btn'
              }
              bindtap={() => {
                'background only';
                setSortMode('newest');
              }}
            >
              <text
                className={
                  sortMode === 'newest'
                    ? 'post-comments-sort-text post-comments-sort-text--active'
                    : 'post-comments-sort-text'
                }
              >
                {t('comments.sortNewest')}
              </text>
            </view>
            <view
              className={
                sortMode === 'oldest'
                  ? 'post-comments-sort-btn post-comments-sort-btn--active'
                  : 'post-comments-sort-btn'
              }
              bindtap={() => {
                'background only';
                setSortMode('oldest');
              }}
            >
              <text
                className={
                  sortMode === 'oldest'
                    ? 'post-comments-sort-text post-comments-sort-text--active'
                    : 'post-comments-sort-text'
                }
              >
                {t('comments.sortOldest')}
              </text>
            </view>
          </view>
        )}
      </view>

      {auth.isLoggedIn ? (
        !replyTarget || !replyRootInList ? (
          <view className="post-comments-composer">
            {replyTarget && !replyRootInList ? (
              <InlineReplyComposer
                rootId="fallback"
                replyTarget={replyTarget}
                replyDraft={replyDraft}
                replySubmitting={replySubmitting}
                replySubmitError={replySubmitError}
                onChangeDraft={setReplyDraft}
                onCancel={handleCancelReply}
                onSubmit={() => {
                  'background only';
                  void handleSubmitReply();
                }}
              />
            ) : (
              <RootCommentComposer
                commentDraft={commentDraft}
                commentSubmitting={commentSubmitting}
                commentSubmitError={commentSubmitError}
                onChangeDraft={setCommentDraft}
                onSubmit={() => {
                  'background only';
                  void handleSubmitRootComment();
                }}
              />
            )}
          </view>
        ) : null
      ) : (
        <view className="post-comments-signin-card">
          <text className="muted-text">{t('comments.signInPrompt')}</text>
          <view
            className="btn-primary post-comments-signin-btn"
            bindtap={() => {
              'background only';
              navigateAuth('login');
            }}
          >
            <text className="btn-primary-text">{t('comments.signInAction')}</text>
          </view>
        </view>
      )}

      {!!commentActionError && (
        <view className="status-banner status-banner--error">
          <text className="status-banner-text status-banner-text--error">
            {commentActionError}
          </text>
        </view>
      )}

      {commentsLoading && comments.length === 0 ? (
        <view className="post-comments-empty">
          <text className="muted-text">{t('comments.loading')}</text>
        </view>
      ) : commentsLoadFailed && comments.length === 0 ? (
        <view className="status-banner status-banner--error post-detail-recent-error">
          <text className="status-banner-text status-banner-text--error">
            {commentsError || t('comments.loadError')}
          </text>
          <view className="btn-outline post-detail-recent-retry" bindtap={handleRetryComments}>
            <text className="btn-outline-text">{t('common.retry')}</text>
          </view>
        </view>
      ) : sortedComments.length === 0 ? (
        <view className="post-comments-empty">
          <text className="muted-text">{t('comments.empty')}</text>
        </view>
      ) : (
        <view className="post-comments-list">
          {sortedComments.map((rootComment) => {
            const isReplyingToThisRoot =
              auth.isLoggedIn && replyTarget?.rootParentId === rootComment.id;

            return (
              <view key={rootComment.id} className="comment-thread">
                {renderNode(rootComment, false)}

                {(rootComment.replies.length > 0 || isReplyingToThisRoot) && (
                  <view className="comment-replies-list">
                    {rootComment.replies.map((reply) => renderNode(reply, true))}
                    {isReplyingToThisRoot && replyTarget && (
                      <InlineReplyComposer
                        rootId={rootComment.id}
                        replyTarget={replyTarget}
                        replyDraft={replyDraft}
                        replySubmitting={replySubmitting}
                        replySubmitError={replySubmitError}
                        onChangeDraft={setReplyDraft}
                        onCancel={handleCancelReply}
                        onSubmit={() => {
                          'background only';
                          void handleSubmitReply();
                        }}
                      />
                    )}
                  </view>
                )}
              </view>
            );
          })}
        </view>
      )}
    </view>
  );
}
