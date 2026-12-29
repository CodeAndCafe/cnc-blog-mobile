import { useCallback, useEffect, useMemo, useRef, useState } from '@lynx-js/react';

import {
  createPostComment,
  deleteComment,
  getPostComments,
  subscribePostComments,
  toggleCommentLike,
  updateComment,
} from '../../api/client';
import { useApp } from '../../store/AppContext';
import type { CommentStreamPayload, ICommentItem } from '../../types/models';
import {
  countCommentTree,
  hasCommentInTree,
  mergeCommentCreated,
  mergeCommentDeleted,
  mergeCommentLiked,
  mergeCommentUpdated,
  scrollToDomId,
  type CommentSortMode,
  type ReplyTargetState,
} from './commentHelpers';

export interface UsePostCommentsOptions {
  activePostRef: string;
  highlightCommentId?: string;
}

export function usePostComments({ activePostRef, highlightCommentId }: UsePostCommentsOptions) {
  const { t, auth, navigateAuth } = useApp();

  const [comments, setComments] = useState<ICommentItem[]>([]);
  const [sortMode, setSortMode] = useState<CommentSortMode>('newest');
  const [commentsLoading, setCommentsLoading] = useState<boolean>(true);
  const [commentsLoadFailed, setCommentsLoadFailed] = useState<boolean>(false);
  const [commentsError, setCommentsError] = useState<string | null>(null);
  const [commentsReloadTick, setCommentsReloadTick] = useState<number>(0);
  const [commentsLive, setCommentsLive] = useState<boolean>(false);

  // Top-level comment composer state
  const [commentDraft, setCommentDraft] = useState<string>('');
  const [commentSubmitting, setCommentSubmitting] = useState<boolean>(false);
  const [commentSubmitError, setCommentSubmitError] = useState<string | null>(null);

  // Inline thread reply composer state
  const [replyTarget, setReplyTarget] = useState<ReplyTargetState | null>(null);
  const [replyDraft, setReplyDraft] = useState<string>('');
  const [replySubmitting, setReplySubmitting] = useState<boolean>(false);
  const [replySubmitError, setReplySubmitError] = useState<string | null>(null);

  const [commentActionError, setCommentActionError] = useState<string | null>(null);
  const [likingIds, setLikingIds] = useState<Record<string, boolean>>({});
  const [deletingIds, setDeletingIds] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<string>('');
  const [editSubmitting, setEditSubmitting] = useState<boolean>(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [activeHighlightId, setActiveHighlightId] = useState<string | null>(
    highlightCommentId ?? null,
  );

  const authUserIdRef = useRef<string | null>(auth.userId);
  authUserIdRef.current = auth.userId;
  const loadedPostSlugRef = useRef<string>('');

  useEffect(() => {
    setActiveHighlightId(highlightCommentId ?? null);
  }, [highlightCommentId]);

  useEffect(() => {
    if (!activeHighlightId || !hasCommentInTree(comments, activeHighlightId)) {
      return;
    }
    scrollToDomId(`comment-${activeHighlightId}`);
    const timer = setTimeout(() => {
      setActiveHighlightId((current) => (current === activeHighlightId ? null : current));
    }, 5000);
    return () => {
      clearTimeout(timer);
    };
  }, [activeHighlightId, comments]);

  useEffect(() => {
    if (!activePostRef) {
      return;
    }
    let cancelled = false;
    const isSameLoadedCanonicalSlug =
      loadedPostSlugRef.current.length > 0 &&
      loadedPostSlugRef.current.toLowerCase() === activePostRef.trim().toLowerCase();
    if (!isSameLoadedCanonicalSlug) {
      setCommentsLoading(true);
    }
    setCommentsLoadFailed(false);
    setCommentsError(null);

    getPostComments(activePostRef, auth.token ?? undefined)
      .then((res) => {
        if (cancelled) {
          return;
        }
        loadedPostSlugRef.current = (res.postSlug || activePostRef).trim();
        setComments(res.comments);
        setCommentsLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return;
        }
        setCommentsLoadFailed(true);
        setCommentsError(err instanceof Error && err.message ? err.message : null);
        setCommentsLoading(false);
      });

    const handleStreamEvent = (event: CommentStreamPayload) => {
      if (cancelled) {
        return;
      }
      if (event.kind === 'comment_created' && event.comment) {
        setComments((prev) =>
          mergeCommentCreated(prev, event.comment!, authUserIdRef.current, false),
        );
      } else if (event.kind === 'comment_updated' && event.comment) {
        setComments((prev) => mergeCommentUpdated(prev, event.comment!));
      } else if (event.kind === 'comment_deleted') {
        const ids =
          event.deletedIds && event.deletedIds.length > 0
            ? event.deletedIds
            : event.commentId
              ? [event.commentId]
              : [];
        setComments((prev) => mergeCommentDeleted(prev, ids));
        if (ids.length > 0) {
          setReplyTarget((current) =>
            current &&
            (ids.includes(current.replyToCommentId) || ids.includes(current.rootParentId))
              ? null
              : current,
          );
        }
      } else if (
        event.kind === 'comment_liked' &&
        event.commentId &&
        typeof event.likeCount === 'number'
      ) {
        setComments((prev) => mergeCommentLiked(prev, event.commentId, event.likeCount!));
      }
    };

    const unsubscribe = subscribePostComments(
      activePostRef,
      handleStreamEvent,
      (connected) => {
        if (!cancelled) {
          setCommentsLive(connected);
        }
      },
      () => {
        if (cancelled) {
          return;
        }
        getPostComments(activePostRef, auth.token ?? undefined)
          .then((res) => {
            if (!cancelled) {
              setComments(res.comments);
              setCommentsLoadFailed(false);
              setCommentsError(null);
            }
          })
          .catch(() => {
            // Non-fatal if background resync fails
          });
      },
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [activePostRef, auth.token, commentsReloadTick]);

  const sortedComments = useMemo(() => {
    if (comments.length <= 1) {
      return comments;
    }
    return [...comments].sort((a, b) => {
      const timeA = Date.parse(a.createdAt || '') || 0;
      const timeB = Date.parse(b.createdAt || '') || 0;
      return sortMode === 'newest' ? timeB - timeA : timeA - timeB;
    });
  }, [comments, sortMode]);

  const totalComments = useMemo(() => countCommentTree(comments), [comments]);

  const replyRootInList = Boolean(
    replyTarget && sortedComments.some((item) => item.id === replyTarget.rootParentId),
  );

  const handleRetryComments = useCallback(() => {
    'background only';
    setCommentsReloadTick((prev) => prev + 1);
  }, []);

  const handleStartReply = useCallback(
    (targetComment: ICommentItem) => {
      'background only';
      if (!auth.isLoggedIn) {
        navigateAuth('login');
        return;
      }
      setConfirmDeleteId(null);
      setCommentActionError(null);
      const rootParentId = targetComment.parentId || targetComment.id;
      const username = targetComment.author.username;
      setReplyTarget({
        rootParentId,
        replyToCommentId: targetComment.id,
        replyToUser: {
          id: targetComment.author.id,
          username,
          fullName: targetComment.author.fullName || username,
        },
      });
      const mentionPrefix = `@${username} `;
      setReplyDraft((prev) => {
        const stripped = prev.replace(/^@[A-Za-z0-9_.-]+\s*/, '').trimStart();
        return stripped ? `${mentionPrefix}${stripped}` : mentionPrefix;
      });
      setReplySubmitError(null);
      setTimeout(() => {
        scrollToDomId(`comment-reply-wrap-${rootParentId}`);
      }, 60);
    },
    [auth.isLoggedIn, navigateAuth],
  );

  const handleCancelReply = useCallback(() => {
    'background only';
    setReplyTarget(null);
    setReplyDraft('');
    setReplySubmitError(null);
  }, []);

  const handleStartEdit = useCallback((targetComment: ICommentItem) => {
    'background only';
    setConfirmDeleteId(null);
    setCommentActionError(null);
    setEditingCommentId(targetComment.id);
    setEditDraft(targetComment.content);
    setEditError(null);
  }, []);

  const handleCancelEdit = useCallback(() => {
    'background only';
    setEditingCommentId(null);
    setEditDraft('');
    setEditError(null);
  }, []);

  const handleSaveEdit = useCallback(async () => {
    'background only';
    if (!auth.isLoggedIn || !editingCommentId || editSubmitting) {
      return;
    }
    const trimmed = editDraft.trim();
    if (!trimmed) {
      return;
    }
    setEditSubmitting(true);
    setEditError(null);
    try {
      const res = await updateComment(editingCommentId, trimmed, auth.token ?? undefined);
      setComments((prev) => mergeCommentUpdated(prev, res.comment));
      setEditingCommentId(null);
      setEditDraft('');
    } catch (err: unknown) {
      setEditError(err instanceof Error && err.message ? err.message : t('comments.editError'));
    } finally {
      setEditSubmitting(false);
    }
  }, [auth.isLoggedIn, auth.token, editingCommentId, editDraft, editSubmitting, t]);

  const handleSubmitRootComment = useCallback(async () => {
    'background only';
    if (!auth.isLoggedIn) {
      navigateAuth('login');
      return;
    }
    const trimmed = commentDraft.trim();
    if (!trimmed || commentSubmitting || !activePostRef) {
      return;
    }

    setCommentSubmitting(true);
    setCommentSubmitError(null);
    setCommentActionError(null);

    try {
      const res = await createPostComment(
        activePostRef,
        { content: trimmed },
        auth.token ?? undefined,
      );
      setComments((prev) => mergeCommentCreated(prev, res.comment, auth.userId, true));
      setCommentDraft('');
    } catch (err: unknown) {
      setCommentSubmitError(
        err instanceof Error && err.message ? err.message : t('comments.submitError'),
      );
    } finally {
      setCommentSubmitting(false);
    }
  }, [
    auth.isLoggedIn,
    auth.token,
    auth.userId,
    navigateAuth,
    commentDraft,
    commentSubmitting,
    activePostRef,
    t,
  ]);

  const handleSubmitReply = useCallback(async () => {
    'background only';
    if (!auth.isLoggedIn) {
      navigateAuth('login');
      return;
    }
    const trimmed = replyDraft.trim();
    if (!trimmed || replySubmitting || !activePostRef || !replyTarget) {
      return;
    }

    setReplySubmitting(true);
    setReplySubmitError(null);
    setCommentActionError(null);

    try {
      const res = await createPostComment(
        activePostRef,
        {
          content: trimmed,
          parentId: replyTarget.rootParentId,
          replyToCommentId: replyTarget.replyToCommentId,
        },
        auth.token ?? undefined,
      );
      setComments((prev) => mergeCommentCreated(prev, res.comment, auth.userId, true));
      setReplyDraft('');
      setReplyTarget(null);
    } catch (err: unknown) {
      setReplySubmitError(
        err instanceof Error && err.message ? err.message : t('comments.submitError'),
      );
    } finally {
      setReplySubmitting(false);
    }
  }, [
    auth.isLoggedIn,
    auth.token,
    auth.userId,
    navigateAuth,
    replyDraft,
    replySubmitting,
    activePostRef,
    replyTarget,
    t,
  ]);

  const handleToggleLike = useCallback(
    async (targetComment: ICommentItem) => {
      'background only';
      if (!auth.isLoggedIn) {
        navigateAuth('login');
        return;
      }
      if (likingIds[targetComment.id]) {
        return;
      }

      setConfirmDeleteId(null);
      setCommentActionError(null);

      const prevLiked = targetComment.hasLiked;
      const prevCount = targetComment.likeCount;
      const nextLiked = !prevLiked;
      const nextCount = Math.max(0, prevCount + (nextLiked ? 1 : -1));

      setLikingIds((prev) => ({ ...prev, [targetComment.id]: true }));
      setComments((prev) => mergeCommentLiked(prev, targetComment.id, nextCount, nextLiked));

      try {
        const res = await toggleCommentLike(targetComment.id, auth.token ?? undefined);
        setComments((prev) =>
          mergeCommentLiked(prev, res.commentId || targetComment.id, res.likeCount, res.hasLiked),
        );
      } catch (err: unknown) {
        setComments((prev) => mergeCommentLiked(prev, targetComment.id, prevCount, prevLiked));
        setCommentActionError(
          err instanceof Error && err.message ? err.message : t('comments.likeError'),
        );
      } finally {
        setLikingIds((prev) => {
          const copy = { ...prev };
          delete copy[targetComment.id];
          return copy;
        });
      }
    },
    [auth.isLoggedIn, auth.token, likingIds, navigateAuth, t],
  );

  const handleDeleteComment = useCallback(
    async (commentId: string) => {
      'background only';
      if (!auth.isLoggedIn || deletingIds[commentId]) {
        return;
      }
      setDeletingIds((prev) => ({ ...prev, [commentId]: true }));
      setConfirmDeleteId(null);
      setCommentActionError(null);
      try {
        const res = await deleteComment(commentId, auth.token ?? undefined);
        const ids = res.deletedIds.length > 0 ? res.deletedIds : [commentId];
        setComments((prev) => mergeCommentDeleted(prev, ids));
        if (
          replyTarget &&
          (ids.includes(replyTarget.replyToCommentId) || ids.includes(replyTarget.rootParentId))
        ) {
          setReplyTarget(null);
          setReplyDraft('');
        }
        if (editingCommentId && ids.includes(editingCommentId)) {
          setEditingCommentId(null);
          setEditDraft('');
        }
      } catch (err: unknown) {
        setCommentActionError(
          err instanceof Error && err.message ? err.message : t('comments.submitError'),
        );
      } finally {
        setDeletingIds((prev) => {
          const copy = { ...prev };
          delete copy[commentId];
          return copy;
        });
      }
    },
    [auth.isLoggedIn, auth.token, deletingIds, replyTarget, editingCommentId, t],
  );

  return {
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
  };
}

export type PostCommentsController = ReturnType<typeof usePostComments>;
