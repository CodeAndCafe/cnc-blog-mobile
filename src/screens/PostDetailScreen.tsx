import { useCallback, useEffect, useMemo, useRef, useState } from '@lynx-js/react';

import {
  ApiError,
  canEditPost,
  createPostComment,
  deleteComment,
  deletePost,
  getCachedPostDetail,
  getCachedRecentPosts,
  getLynxRuntime,
  getPostComments,
  getPostDetail,
  getPosts,
  hydratePostDetailCache,
  prefetchPostDetail,
  resolveMediaUrl,
  subscribePostComments,
  toggleCommentLike,
  updateComment,
} from '../api/client';
import { CategoryTag } from '../components/CategoryTag';
import { DeletePostSheet } from '../components/DeletePostSheet';
import { HtmlRichContent } from '../components/HtmlRichContent';
import { LynxInput } from '../components/LynxInput';
import { NavIcon } from '../components/NavIcons';
import { PostCard } from '../components/PostCard';
import { useApp } from '../store/AppContext';
import type {
  CommentStreamPayload,
  ICommentItem,
  IPostItem,
  IReplyToUser,
} from '../types/models';
import { getMobileAvatarImageSources, getMobileCoverImageSources } from '../utils/imageOpt';
import { POST_LOCALE_SHORT_LABELS, resolveLocalizedPost } from '../utils/postLocalization';
import { formatPostDate, formatRelativeTime, getAuthorInitials } from '../utils/time';
import './PostDetailScreen.scss';

export interface PostDetailScreenProps {
  slugOrTitle: string;
  initialPost?: IPostItem;
  highlightCommentId?: string;
}

type DetailErrorKind = 'not_found' | 'load_error' | null;
type CommentSortMode = 'newest' | 'oldest';

const MAX_COMMENT_LENGTH = 2000;
const CHAR_COUNTER_THRESHOLD = 1500;
const EDITED_THRESHOLD_MS = 2000;

interface ReplyTargetState {
  rootParentId: string;
  replyToCommentId: string;
  replyToUser: IReplyToUser;
}

function countCommentTree(comments: ICommentItem[]): number {
  return comments.reduce((sum, item) => sum + 1 + (item.replies?.length ?? 0), 0);
}

function isEditedComment(createdAt?: string, updatedAt?: string): boolean {
  if (!createdAt || !updatedAt || createdAt === updatedAt) {
    return false;
  }
  const createdMs = Date.parse(createdAt);
  const updatedMs = Date.parse(updatedAt);
  if (!Number.isFinite(createdMs) || !Number.isFinite(updatedMs)) {
    return false;
  }
  return updatedMs - createdMs > EDITED_THRESHOLD_MS;
}

function mergeCommentCreated(
  list: ICommentItem[],
  incoming: ICommentItem,
  viewerUserId: string | null,
  fromSelfHttp: boolean,
): ICommentItem[] {
  if (!incoming.id) {
    return list;
  }
  const resolvedIsOwner = fromSelfHttp
    ? true
    : Boolean(viewerUserId && incoming.author.id === viewerUserId);
  const resolvedHasLiked = fromSelfHttp ? incoming.hasLiked : false;

  if (!incoming.parentId) {
    const existingIndex = list.findIndex((c) => c.id === incoming.id);
    if (existingIndex >= 0) {
      return list.map((c) =>
        c.id === incoming.id
          ? {
              ...incoming,
              hasLiked: c.hasLiked,
              isOwner: c.isOwner || resolvedIsOwner,
              replies: c.replies,
            }
          : c,
      );
    }
    return [
      ...list,
      {
        ...incoming,
        hasLiked: resolvedHasLiked,
        isOwner: resolvedIsOwner,
        replies: incoming.replies ?? [],
      },
    ];
  }

  return list.map((parent) => {
    if (parent.id !== incoming.parentId) {
      return parent;
    }
    const existingReplies = parent.replies ?? [];
    const exists = existingReplies.some((r) => r.id === incoming.id);
    if (exists) {
      return {
        ...parent,
        replies: existingReplies.map((r) =>
          r.id === incoming.id
            ? {
                ...incoming,
                hasLiked: r.hasLiked,
                isOwner: r.isOwner || resolvedIsOwner,
                replies: [],
              }
            : r,
        ),
      };
    }
    return {
      ...parent,
      replies: [
        ...existingReplies,
        {
          ...incoming,
          hasLiked: resolvedHasLiked,
          isOwner: resolvedIsOwner,
          replies: [],
        },
      ],
    };
  });
}

function mergeCommentUpdated(list: ICommentItem[], incoming: ICommentItem): ICommentItem[] {
  if (!incoming.id) {
    return list;
  }
  return list.map((item) => {
    if (item.id === incoming.id) {
      return {
        ...item,
        content: incoming.content,
        mentionedUsernames: incoming.mentionedUsernames,
        updatedAt: incoming.updatedAt || item.updatedAt,
      };
    }
    if (item.replies.length > 0) {
      return {
        ...item,
        replies: item.replies.map((reply) =>
          reply.id === incoming.id
            ? {
                ...reply,
                content: incoming.content,
                mentionedUsernames: incoming.mentionedUsernames,
                updatedAt: incoming.updatedAt || reply.updatedAt,
              }
            : reply,
        ),
      };
    }
    return item;
  });
}

function mergeCommentDeleted(list: ICommentItem[], deletedIds: string[]): ICommentItem[] {
  if (deletedIds.length === 0) {
    return list;
  }
  const idSet = new Set(deletedIds);
  return list
    .filter((item) => !idSet.has(item.id))
    .map((item) => ({
      ...item,
      replies: item.replies.filter((reply) => !idSet.has(reply.id)),
    }));
}

function mergeCommentLiked(
  list: ICommentItem[],
  commentId: string,
  likeCount: number,
  hasLikedOverride?: boolean,
): ICommentItem[] {
  return list.map((item) => {
    if (item.id === commentId) {
      return {
        ...item,
        likeCount,
        hasLiked: hasLikedOverride !== undefined ? hasLikedOverride : item.hasLiked,
      };
    }
    if (item.replies.length > 0) {
      return {
        ...item,
        replies: item.replies.map((reply) =>
          reply.id === commentId
            ? {
                ...reply,
                likeCount,
                hasLiked: hasLikedOverride !== undefined ? hasLikedOverride : reply.hasLiked,
              }
            : reply,
        ),
      };
    }
    return item;
  });
}

interface CommentTextSegment {
  text: string;
  isMention: boolean;
}

export function parseCommentMentionSegments(content: string): CommentTextSegment[] {
  const segments: CommentTextSegment[] = [];
  const pushPlain = (text: string) => {
    if (!text) {
      return;
    }
    const prev = segments[segments.length - 1];
    if (prev && !prev.isMention) {
      prev.text += text;
    } else {
      segments.push({ text, isMention: false });
    }
  };

  const mentionRegex = /(^|[^\w])@([A-Za-z0-9_.-]{1,40})/g;
  let cursor = 0;
  let match: RegExpExecArray | null = mentionRegex.exec(content);

  while (match !== null) {
    const prefix = match[1] ?? '';
    const rawHandle = match[2] ?? '';
    const trimmedHandle = rawHandle.replace(/\.+$/, '');
    const matchStart = match.index;
    const matchEnd = matchStart + match[0].length;

    if (!trimmedHandle) {
      pushPlain(content.slice(cursor, matchEnd));
      cursor = matchEnd;
    } else {
      const trailingDotCount = rawHandle.length - trimmedHandle.length;
      const mentionEnd = matchEnd - trailingDotCount;

      pushPlain(content.slice(cursor, matchStart) + prefix);
      segments.push({ text: `@${trimmedHandle}`, isMention: true });
      cursor = mentionEnd;
      if (trailingDotCount > 0) {
        mentionRegex.lastIndex = mentionEnd;
      }
    }

    match = mentionRegex.exec(content);
  }

  if (cursor < content.length) {
    pushPlain(content.slice(cursor));
  }

  return segments;
}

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

function hasCommentInTree(comments: ICommentItem[], targetId: string): boolean {
  for (const item of comments) {
    if (item.id === targetId) {
      return true;
    }
    if (item.replies.some((reply) => reply.id === targetId)) {
      return true;
    }
  }
  return false;
}

function scrollToDomId(domId: string): void {
  try {
    const lynxRuntime = getLynxRuntime() as {
      createSelectorQuery?: () => {
        select: (selector: string) => {
          invoke: (args: { method: string; params: Record<string, unknown> }) => {
            exec: () => void;
          };
        };
      };
    } | null;
    if (typeof lynxRuntime?.createSelectorQuery === 'function') {
      lynxRuntime
        .createSelectorQuery()
        .select(`#${domId}`)
        .invoke({
          method: 'scrollIntoView',
          params: { scrollIntoViewOptions: { behavior: 'smooth', block: 'center' } },
        })
        .exec();
    }
  } catch {
    // Ignore when SelectorQuery is unavailable
  }
  try {
    if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
      document.getElementById(domId)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    }
  } catch {
    // Ignore when DOM scrollIntoView is unavailable
  }
}

export function PostDetailScreen({
  slugOrTitle,
  initialPost,
  highlightCommentId,
}: PostDetailScreenProps) {
  const {
    t,
    locale,
    setLocale,
    auth,
    openPost,
    openEditPost,
    finishDeletePost,
    navigateAuth,
    postsVersion,
    openExternalShare,
    dmPostAuthor,
  } = useApp();

  const primaryIconColor = 'var(--color-01)';

  const initialCachedDetailRef = useRef(getCachedPostDetail(slugOrTitle, auth.token));
  const initialCachedRecentRef = useRef(getCachedRecentPosts(3, auth.token));

  const [dmSubmitting, setDmSubmitting] = useState<boolean>(false);
  const [deleteSheetOpen, setDeleteSheetOpen] = useState<boolean>(false);
  const [deletingPost, setDeletingPost] = useState<boolean>(false);
  const [deletePostError, setDeletePostError] = useState<string | null>(null);
  const [post, setPost] = useState<IPostItem | null>(
    () => initialCachedDetailRef.current?.data ?? initialPost ?? null,
  );
  const [useFallbackCover, setUseFallbackCover] = useState<boolean>(false);
  const [coverImageError, setCoverImageError] = useState<boolean>(false);
  const [fallbackAvatars, setFallbackAvatars] = useState<Record<string, boolean>>({});
  const [failedAvatars, setFailedAvatars] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState<boolean>(
    () => !(initialCachedDetailRef.current && initialCachedDetailRef.current.data.content.trim().length > 0),
  );
  const [errorKind, setErrorKind] = useState<DetailErrorKind>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState<number>(0);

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

  const [recentPosts, setRecentPosts] = useState<IPostItem[]>(
    () => initialCachedRecentRef.current?.posts ?? [],
  );
  const [recentLoading, setRecentLoading] = useState<boolean>(
    () => !(initialCachedRecentRef.current && initialCachedRecentRef.current.posts.length > 0),
  );
  const [recentError, setRecentError] = useState<boolean>(false);
  const [recentReloadTick, setRecentReloadTick] = useState<number>(0);

  const initialPostRef = useRef<IPostItem | undefined>(initialPost);
  initialPostRef.current = initialPost;
  const authUserIdRef = useRef<string | null>(auth.userId);
  authUserIdRef.current = auth.userId;
  const prevDetailForceRef = useRef({ reloadTick: 0, postsVersion });
  const prevRecentForceRef = useRef({ recentReloadTick: 0, postsVersion });

  // Stabilize activePostRef so comments & SSE do not double-fetch when getPostDetail resolves
  const activePostRef = useMemo(
    () => initialPost?.slug || slugOrTitle,
    [initialPost?.slug, slugOrTitle],
  );

  useEffect(() => {
    setActiveHighlightId(highlightCommentId ?? null);
  }, [highlightCommentId]);

  useEffect(() => {
    setDeleteSheetOpen(false);
    setDeletePostError(null);
  }, [slugOrTitle]);

  useEffect(() => {
    if (initialPost) {
      setPost((current) => {
        if (current && current.content.trim().length > 0 && !initialPost.content.trim()) {
          return current;
        }
        return initialPost;
      });
    }
  }, [initialPost]);

  useEffect(() => {
    setUseFallbackCover(false);
    setCoverImageError(false);
  }, [post?.image]);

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
    let cancelled = false;
    let networkResolved = false;
    const seedPost = initialPostRef.current;

    const prevForce = prevDetailForceRef.current;
    const isExplicitForce =
      reloadTick !== prevForce.reloadTick || postsVersion !== prevForce.postsVersion;
    prevDetailForceRef.current = { reloadTick, postsVersion };

    const mergeWithSeed = (fresh: IPostItem): IPostItem => ({
      ...fresh,
      title: fresh.title || seedPost?.title || slugOrTitle,
      description: fresh.description || seedPost?.description || '',
      content: fresh.content || seedPost?.content || '',
      image: fresh.image || seedPost?.image || '',
      ...(fresh.rawImage || (!fresh.image && seedPost?.rawImage)
        ? { rawImage: fresh.rawImage ?? seedPost?.rawImage }
        : {}),
      ...(fresh.defaultLocale ?? seedPost?.defaultLocale
        ? { defaultLocale: fresh.defaultLocale ?? seedPost?.defaultLocale }
        : {}),
      ...(fresh.availableLocales ?? seedPost?.availableLocales
        ? { availableLocales: fresh.availableLocales ?? seedPost?.availableLocales }
        : {}),
      ...(fresh.translations ?? seedPost?.translations
        ? { translations: fresh.translations ?? seedPost?.translations }
        : {}),
      categories:
        fresh.categories.length > 0 ? fresh.categories : (seedPost?.categories ?? []),
      createdAt: fresh.createdAt || seedPost?.createdAt || '',
      updatedAt: fresh.updatedAt || seedPost?.updatedAt,
      user_id: fresh.user_id || seedPost?.user_id,
      author: fresh.author || seedPost?.author,
      authorProfile: fresh.authorProfile ?? seedPost?.authorProfile,
    });

    const cached = isExplicitForce
      ? null
      : getCachedPostDetail(slugOrTitle, auth.token);

    if (cached) {
      setPost(mergeWithSeed(cached.data));
      setErrorKind(null);
      setErrorDetail(null);
      setLoading(false);
      if (cached.isFresh) {
        return () => {
          cancelled = true;
        };
      }
    } else {
      setLoading(true);
      setErrorKind(null);
      setErrorDetail(null);

      // Hydrate persistent L2 post detail in parallel so previously read articles appear immediately
      if (!isExplicitForce) {
        void hydratePostDetailCache(slugOrTitle, auth.token)
          .then((hydrated) => {
            if (cancelled || networkResolved || !hydrated) {
              return;
            }
            setPost(mergeWithSeed(hydrated.data));
            setLoading(false);
          })
          .catch(() => {
            // Non-fatal if persistent cache is unavailable
          });
      }
    }

    getPostDetail(slugOrTitle, auth.token ?? undefined, {
      forceRefresh: isExplicitForce,
    })
      .then((fresh) => {
        if (cancelled) {
          return;
        }
        networkResolved = true;
        setPost(mergeWithSeed(fresh));
        setErrorKind(null);
        setErrorDetail(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return;
        }
        networkResolved = true;
        if (err instanceof ApiError && err.status === 404) {
          setErrorKind('not_found');
          setErrorDetail(null);
        } else {
          setErrorKind('load_error');
          setErrorDetail(err instanceof Error && err.message ? err.message : null);
        }
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [slugOrTitle, reloadTick, auth.token, postsVersion]);

  useEffect(() => {
    if (!activePostRef) {
      return;
    }
    let cancelled = false;
    setCommentsLoading(true);
    setCommentsLoadFailed(false);
    setCommentsError(null);

    getPostComments(activePostRef, auth.token ?? undefined)
      .then((res) => {
        if (cancelled) {
          return;
        }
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

  useEffect(() => {
    let cancelled = false;

    const prevForce = prevRecentForceRef.current;
    const isExplicitForce =
      recentReloadTick !== prevForce.recentReloadTick ||
      postsVersion !== prevForce.postsVersion;
    prevRecentForceRef.current = { recentReloadTick, postsVersion };

    const cachedRecent = isExplicitForce ? null : getCachedRecentPosts(3, auth.token);
    if (cachedRecent && cachedRecent.posts.length > 0) {
      setRecentPosts(cachedRecent.posts);
      setRecentError(false);
      setRecentLoading(false);
      if (cachedRecent.isFresh) {
        return () => {
          cancelled = true;
        };
      }
    } else {
      setRecentLoading(true);
      setRecentError(false);
    }

    getPosts(1, 3, auth.token ?? undefined, { forceRefresh: isExplicitForce })
      .then((res) => {
        if (cancelled) {
          return;
        }
        setRecentPosts(res.posts);
        setRecentError(false);
        setRecentLoading(false);
      })
      .catch(() => {
        if (cancelled) {
          return;
        }
        if (!cachedRecent || cachedRecent.posts.length === 0) {
          setRecentError(true);
        }
        setRecentLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [postsVersion, recentReloadTick, auth.token]);

  const displayedRecentPosts = useMemo(() => {
    if (recentPosts.length === 0) {
      return [];
    }
    return recentPosts.filter((item) => {
      if (post) {
        if (post.id && item.id && post.id === item.id) {
          return false;
        }
        if (post._id && item._id && post._id === item._id) {
          return false;
        }
        if (post.slug && item.slug && post.slug === item.slug) {
          return false;
        }
        if (post.title && item.title && post.title === item.title) {
          return false;
        }
      }
      if (item.slug && item.slug === slugOrTitle) {
        return false;
      }
      if (item.title && item.title === slugOrTitle) {
        return false;
      }
      return true;
    });
  }, [recentPosts, post, slugOrTitle]);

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

  const handleRetryDetail = useCallback(() => {
    setReloadTick((prev) => prev + 1);
  }, []);

  const handleRetryComments = useCallback(() => {
    setCommentsReloadTick((prev) => prev + 1);
  }, []);

  const handleRetryRecent = useCallback(() => {
    setRecentReloadTick((prev) => prev + 1);
  }, []);

  const handleOpenRecentPost = useCallback(
    (item: IPostItem) => {
      openPost(item.slug || item.id || item._id, item);
    },
    [openPost],
  );

  const handlePrefetchRecentPost = useCallback(
    (item: IPostItem) => {
      prefetchPostDetail(item.slug || item.id || item._id, auth.token ?? undefined);
    },
    [auth.token],
  );

  const handleAvatarError = useCallback((avatarKey: string, isOptimized = false) => {
    if (isOptimized) {
      setFallbackAvatars((prev) => {
        if (prev[avatarKey]) {
          setFailedAvatars((failedPrev) =>
            failedPrev[avatarKey] ? failedPrev : { ...failedPrev, [avatarKey]: true },
          );
          return prev;
        }
        return { ...prev, [avatarKey]: true };
      });
      return;
    }
    setFailedAvatars((prev) => (prev[avatarKey] ? prev : { ...prev, [avatarKey]: true }));
  }, []);

  const handleStartReply = useCallback(
    (targetComment: ICommentItem) => {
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
    setReplyTarget(null);
    setReplyDraft('');
    setReplySubmitError(null);
  }, []);

  const handleStartEdit = useCallback((targetComment: ICommentItem) => {
    setConfirmDeleteId(null);
    setCommentActionError(null);
    setEditingCommentId(targetComment.id);
    setEditDraft(targetComment.content);
    setEditError(null);
  }, []);

  const handleCancelEdit = useCallback(() => {
    setEditingCommentId(null);
    setEditDraft('');
    setEditError(null);
  }, []);

  const handleSaveEdit = useCallback(async () => {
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

  const renderCharCounter = (draftLength: number) => {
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
  };

  const renderInlineReplyComposer = (rootId: string) => {
    if (!auth.isLoggedIn || !replyTarget) {
      return null;
    }
    return (
      <view id={`comment-reply-wrap-${rootId}`} className="comment-inline-reply-box">
        <view className="post-comments-reply-banner">
          <text className="post-comments-reply-banner-text" text-maxline="1">
            {t('comments.replyingTo', {
              name: replyTarget.replyToUser.fullName || replyTarget.replyToUser.username,
              username: replyTarget.replyToUser.username,
            })}
          </text>
          <view className="post-comments-reply-cancel" bindtap={handleCancelReply}>
            <text className="post-comments-reply-cancel-text">{t('comments.cancelReply')}</text>
          </view>
        </view>

        <LynxInput
          id={`comment-reply-input-${rootId}`}
          value={replyDraft}
          onChange={setReplyDraft}
          placeholder={t('comments.replyPlaceholder', {
            username: replyTarget.replyToUser.username,
          })}
          multiline
          rows={2}
          maxLength={MAX_COMMENT_LENGTH}
          confirmType="send"
          disabled={replySubmitting}
          onConfirm={() => {
            void handleSubmitReply();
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
          {renderCharCounter(replyDraft.length)}
          <view className="post-comments-composer-btns">
            <view className="btn-outline post-comments-inline-cancel-btn" bindtap={handleCancelReply}>
              <text className="btn-outline-text">{t('common.cancel')}</text>
            </view>
            <view
              className={
                !replyDraft.trim() || replySubmitting
                  ? 'btn-primary post-comments-send-btn btn-primary--disabled'
                  : 'btn-primary post-comments-send-btn'
              }
              bindtap={() => {
                void handleSubmitReply();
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
  };

  const renderCommentNode = (item: ICommentItem, isReply: boolean) => {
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
    const postOwnerId = post?.user_id || post?.authorProfile?.id;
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
    const isLiking = Boolean(likingIds[item.id]);
    const isDeleting = Boolean(deletingIds[item.id]);
    const isConfirmingDelete = confirmDeleteId === item.id;
    const isEditing = editingCommentId === item.id;
    const isHighlighted = Boolean(activeHighlightId && item.id === activeHighlightId);

    return (
      <view
        key={item.id}
        id={`comment-${item.id}`}
        className={isReply ? 'comment-item comment-item--reply' : 'comment-item'}
      >
        {showAvatar ? (
          <image
            className={isReply ? 'comment-avatar comment-avatar--reply' : 'comment-avatar'}
            src={effectiveCommentAvatar}
            mode="aspectFill"
            binderror={() => handleAvatarError(avatarFailureKey, commentAvatarSources.isOptimized)}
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
                  onChange={setEditDraft}
                  placeholder={t('comments.placeholder')}
                  multiline
                  rows={2}
                  maxLength={MAX_COMMENT_LENGTH}
                  disabled={editSubmitting}
                />
                {renderCharCounter(editDraft.length)}
                {!!editError && <text className="comment-edit-error">{editError}</text>}
                <view className="comment-edit-actions">
                  <view className="btn-outline comment-edit-cancel-btn" bindtap={handleCancelEdit}>
                    <text className="btn-outline-text">{t('common.cancel')}</text>
                  </view>
                  <view
                    className={
                      !editDraft.trim() || editSubmitting
                        ? 'btn-primary comment-edit-save-btn btn-primary--disabled'
                        : 'btn-primary comment-edit-save-btn'
                    }
                    bindtap={() => {
                      void handleSaveEdit();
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
                if (!isLiking) {
                  void handleToggleLike(item);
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

            <view className="comment-action-pill" bindtap={() => handleStartReply(item)}>
              <text className="comment-action-text">{t('comments.reply')}</text>
            </view>

            {isCommentOwner && !isEditing && (
              <view className="comment-action-pill" bindtap={() => handleStartEdit(item)}>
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
                  if (isDeleting) {
                    return;
                  }
                  if (isConfirmingDelete) {
                    void handleDeleteComment(item.id);
                  } else {
                    setConfirmDeleteId(item.id);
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
              <view className="comment-action-pill" bindtap={() => setConfirmDeleteId(null)}>
                <text className="comment-action-text">{t('common.cancel')}</text>
              </view>
            )}
          </view>
        </view>
      </view>
    );
  };

  const localizedPost = useMemo(() => resolveLocalizedPost(post, locale), [post, locale]);
  const showLocaleSwitcher = localizedPost.availableLocales.length > 1;
  const formattedDate = post ? formatPostDate(post.createdAt, locale, false) : '';
  const wasPostUpdated = useMemo(() => {
    if (!post?.createdAt || !post?.updatedAt || post.createdAt === post.updatedAt) {
      return false;
    }
    const createdMs = Date.parse(post.createdAt);
    const updatedMs = Date.parse(post.updatedAt);
    return Number.isFinite(createdMs) && Number.isFinite(updatedMs) && updatedMs - createdMs > 60_000;
  }, [post?.createdAt, post?.updatedAt]);
  const formattedUpdatedDate =
    wasPostUpdated && post?.updatedAt ? formatPostDate(post.updatedAt, locale, false) : '';
  const isPostOwner = useMemo(() => canEditPost(post, auth), [post, auth]);
  const postAuthorDisplay =
    post?.authorProfile?.fullName?.trim() ||
    post?.authorProfile?.username?.trim() ||
    post?.author?.trim() ||
    '';
  const postAuthorAvatar = resolveMediaUrl(post?.authorProfile?.avatarUrl);
  const postAuthorAvatarSources = getMobileAvatarImageSources(postAuthorAvatar, 24);
  const postAuthorInitials = getAuthorInitials(
    post?.authorProfile?.fullName || postAuthorDisplay,
    post?.authorProfile?.username,
  );
  const postAuthorAvatarKey = `post-author-${post?.id || 'current'}-${postAuthorAvatar}`;
  const effectivePostAuthorAvatar = fallbackAvatars[postAuthorAvatarKey]
    ? postAuthorAvatarSources.fallbackSrc
    : postAuthorAvatarSources.src;
  const showPostAuthorAvatar =
    Boolean(effectivePostAuthorAvatar) && !failedAvatars[postAuthorAvatarKey];
  const postAuthorHandle = post?.authorProfile?.username ? `@${post.authorProfile.username}` : '';
  const resolvedCoverImage = resolveMediaUrl(post?.image);
  const coverImageSources = getMobileCoverImageSources(resolvedCoverImage, 'detail');
  const effectiveCoverImage = useFallbackCover
    ? coverImageSources.fallbackSrc
    : coverImageSources.src;
  const showCoverImage = Boolean(effectiveCoverImage) && !coverImageError;
  const errorHeading =
    errorKind === 'not_found' ? t('pages.detail.not_found') : t('pages.detail.load_error');
  const showRecentSection = recentLoading || recentError || displayedRecentPosts.length > 0;
  const replyRootInList = Boolean(
    replyTarget && sortedComments.some((item) => item.id === replyTarget.rootParentId),
  );

  const handleEditPost = useCallback(() => {
    if (!post || !isPostOwner) {
      return;
    }
    openEditPost(post);
  }, [post, isPostOwner, openEditPost]);

  const handleOpenDeleteSheet = useCallback(() => {
    if (!post || !isPostOwner || deletingPost) {
      return;
    }
    setDeletePostError(null);
    setDeleteSheetOpen(true);
  }, [post, isPostOwner, deletingPost]);

  const handleCloseDeleteSheet = useCallback(() => {
    if (deletingPost) {
      return;
    }
    setDeleteSheetOpen(false);
    setDeletePostError(null);
  }, [deletingPost]);

  const handleConfirmDeletePost = useCallback(async () => {
    if (!post || !isPostOwner || deletingPost) {
      return;
    }
    const postRef = post.slug || post.id || post._id || slugOrTitle;
    if (!postRef) {
      return;
    }
    setDeletingPost(true);
    setDeletePostError(null);
    try {
      await deletePost(postRef, auth.token);
      setDeleteSheetOpen(false);
      finishDeletePost(postRef);
    } catch (err: unknown) {
      const errMessage =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : t('pages.deletePost.deleteFailed');
      setDeletePostError(errMessage || t('pages.deletePost.deleteFailed'));
    } finally {
      setDeletingPost(false);
    }
  }, [post, isPostOwner, deletingPost, slugOrTitle, auth.token, finishDeletePost, t]);

  const handleExternalShare = useCallback(() => {
    if (!post) {
      return;
    }
    openExternalShare(post);
  }, [post, openExternalShare]);

  const handleDmAuthor = useCallback(async () => {
    if (!post || dmSubmitting) {
      return;
    }
    setDmSubmitting(true);
    try {
      await dmPostAuthor(post);
    } finally {
      setDmSubmitting(false);
    }
  }, [post, dmSubmitting, dmPostAuthor]);

  return (
    <>
      <scroll-view
        id="post-detail-scroll"
        className="screen-scroll"
        scroll-orientation="vertical"
      >
      <view className="screen-container post-detail-screen">
        {!post && loading && (
          <view className="post-detail-skeleton">
            <view className="skeleton-block post-detail-skel post-detail-skeleton-date" />
            <view className="skeleton-block post-detail-skel post-detail-skeleton-title" />
            <view className="skeleton-block post-detail-skel post-detail-skeleton-title-short" />
            <view className="skeleton-block post-detail-skel post-detail-skeleton-desc" />
            <view className="skeleton-block post-detail-skel post-detail-skeleton-desc-short" />
            <view className="post-detail-skeleton-tags">
              <view className="skeleton-block post-detail-skel post-detail-skeleton-pill" />
              <view className="skeleton-block post-detail-skel post-detail-skeleton-pill" />
              <view className="skeleton-block post-detail-skel post-detail-skeleton-pill-sm" />
            </view>
            <view className="skeleton-block post-detail-skel post-detail-skeleton-cover" />
            <view className="card-surface post-detail-skeleton-body">
              <view className="skeleton-block post-detail-skel post-detail-skeleton-line" />
              <view className="skeleton-block post-detail-skel post-detail-skeleton-line" />
              <view className="skeleton-block post-detail-skel post-detail-skeleton-line-md" />
              <view className="skeleton-block post-detail-skel post-detail-skeleton-line" />
              <view className="skeleton-block post-detail-skel post-detail-skeleton-line-sm" />
            </view>
            <text className="muted-text post-detail-loading-label">
              {t('pages.detail.loading')}
            </text>
          </view>
        )}

        {!post && !loading && errorKind && (
          <view className="status-banner status-banner--error post-detail-error-card">
            <text className="post-detail-error-title">{errorHeading}</text>
            {!!errorDetail && errorKind !== 'not_found' && (
              <text className="status-banner-text status-banner-text--error">{errorDetail}</text>
            )}
            <view className="post-detail-error-actions">
              <view className="btn-primary post-detail-retry-btn" bindtap={handleRetryDetail}>
                <text className="btn-primary-text">{t('common.retry')}</text>
              </view>
            </view>
          </view>
        )}

        {post && (
          <view className="post-detail-article">
            {!loading && errorKind && (
              <view className="status-banner status-banner--error post-detail-inline-error">
                <view className="post-detail-inline-error-body">
                  <text className="status-banner-text status-banner-text--error">
                    {errorHeading}
                  </text>
                </view>
                <view className="post-detail-inline-retry" bindtap={handleRetryDetail}>
                  <text className="post-detail-inline-retry-text">{t('common.retry')}</text>
                </view>
              </view>
            )}

            <view className="post-detail-header">
              {(!!formattedDate ||
                !!formattedUpdatedDate ||
                !!postAuthorDisplay ||
                showLocaleSwitcher) && (
                <view className="post-detail-meta">
                  {!!formattedDate && <text className="post-detail-date">{formattedDate}</text>}
                  {!!formattedUpdatedDate && (
                    <text className="post-detail-date">
                      {`${t('pages.detail.updated_on')} ${formattedUpdatedDate}`}
                    </text>
                  )}
                  {!!postAuthorDisplay && (
                    <view className="post-detail-author-chip">
                      {showPostAuthorAvatar ? (
                        <image
                          className="post-detail-author-avatar"
                          src={effectivePostAuthorAvatar}
                          mode="aspectFill"
                          binderror={() =>
                            handleAvatarError(
                              postAuthorAvatarKey,
                              postAuthorAvatarSources.isOptimized,
                            )
                          }
                        />
                      ) : (
                        <view className="post-detail-author-avatar post-detail-author-avatar--fallback">
                          <text className="post-detail-author-avatar-text">
                            {postAuthorInitials}
                          </text>
                        </view>
                      )}
                      <text className="post-detail-author">
                        {`${t('pages.detail.author_label')} ${postAuthorDisplay}`}
                      </text>
                    </view>
                  )}
                  {showLocaleSwitcher && (
                    <view
                      className="post-detail-locale-switcher"
                      accessibility-element={false}
                      accessibility-label={t('pages.detail.availableLanguages')}
                    >
                      {localizedPost.availableLocales.map((loc) => {
                        const active = localizedPost.resolvedLocale === loc;
                        return (
                          <view
                            key={loc}
                            className={
                              active
                                ? 'post-detail-locale-pill post-detail-locale-pill--active'
                                : 'post-detail-locale-pill'
                            }
                            accessibility-element={true}
                            accessibility-label={t(`common.language.${loc}`)}
                            accessibility-traits={active ? 'selected' : 'button'}
                            bindtap={() => setLocale(loc)}
                          >
                            <text
                              className={
                                active
                                  ? 'post-detail-locale-pill-text post-detail-locale-pill-text--active'
                                  : 'post-detail-locale-pill-text'
                              }
                            >
                              {POST_LOCALE_SHORT_LABELS[loc]}
                            </text>
                          </view>
                        );
                      })}
                    </view>
                  )}
                </view>
              )}

              {localizedPost.isFallback && (
                <view className="post-detail-fallback-note">
                  <NavIcon name="globe" size={14} color="var(--ink-muted)" />
                  <text className="post-detail-fallback-text">
                    {t('pages.detail.fallbackNotice', {
                      language: t(`common.language.${localizedPost.resolvedLocale}`),
                    })}
                  </text>
                </view>
              )}

              <text className="post-detail-title">{localizedPost.title || slugOrTitle}</text>

              {!!localizedPost.description && (
                <text className="post-detail-description">{localizedPost.description}</text>
              )}

              {post.categories.length > 0 && (
                <view className="post-detail-tags">
                  {post.categories.map((category, idx) => (
                    <CategoryTag key={`${category}-${idx}`} name={category} />
                  ))}
                </view>
              )}

              <view className="post-detail-share-bar">
                {isPostOwner && (
                  <view
                    className="post-detail-share-btn post-detail-share-btn--edit"
                    accessibility-element
                    accessibility-label={t('pages.detail.editPost')}
                    bindtap={handleEditPost}
                  >
                    <NavIcon name="edit" size={16} color="#ffffff" />
                    <text className="post-detail-share-text post-detail-share-text--edit">
                      {t('pages.detail.editPost')}
                    </text>
                  </view>
                )}

                {isPostOwner && (
                  <view
                    className="post-detail-share-btn post-detail-share-btn--delete"
                    accessibility-element
                    accessibility-label={t('pages.detail.deletePost')}
                    accessibility-traits="button"
                    bindtap={handleOpenDeleteSheet}
                  >
                    <NavIcon name="trash" size={16} color="var(--danger-ink)" />
                    <text className="post-detail-share-text post-detail-share-text--delete">
                      {t('pages.detail.deletePost')}
                    </text>
                  </view>
                )}

                <view
                  className="post-detail-share-btn post-detail-share-btn--primary"
                  accessibility-element
                  accessibility-label={t('share.button')}
                  bindtap={handleExternalShare}
                >
                  <NavIcon name="share" size={16} color={primaryIconColor} />
                  <text className="post-detail-share-text post-detail-share-text--primary">
                    {t('share.button')}
                  </text>
                </view>

                {!isPostOwner && (
                  <view
                    className={
                      dmSubmitting
                        ? 'post-detail-share-btn post-detail-share-btn--disabled'
                        : 'post-detail-share-btn'
                    }
                    bindtap={() => {
                      void handleDmAuthor();
                    }}
                  >
                    <NavIcon name="chat" size={16} color={primaryIconColor} />
                    <text className="post-detail-share-text">{t('chat.dmAuthor')}</text>
                    {!!postAuthorHandle && (
                      <text className="post-detail-share-handle" text-maxline="1">
                        {postAuthorHandle}
                      </text>
                    )}
                  </view>
                )}
              </view>
            </view>

            {showCoverImage && (
              <view className="post-detail-cover-wrap">
                <image
                  className="post-detail-cover"
                  src={effectiveCoverImage}
                  mode="aspectFill"
                  binderror={() => {
                    if (coverImageSources.isOptimized && !useFallbackCover) {
                      setUseFallbackCover(true);
                    } else {
                      setCoverImageError(true);
                    }
                  }}
                />
              </view>
            )}

            <view className="post-detail-body-card">
              {loading && !localizedPost.content.trim() ? (
                <view className="post-detail-body-skeleton">
                  <view className="skeleton-block post-detail-skel post-detail-skeleton-line" />
                  <view className="skeleton-block post-detail-skel post-detail-skeleton-line" />
                  <view className="skeleton-block post-detail-skel post-detail-skeleton-line-md" />
                  <view className="skeleton-block post-detail-skel post-detail-skeleton-line" />
                  <view className="skeleton-block post-detail-skel post-detail-skeleton-line-sm" />
                </view>
              ) : (
                <HtmlRichContent
                  html={localizedPost.content}
                  emptyText={t('pages.detail.empty_content')}
                  optimizeImages
                />
              )}
            </view>
          </view>
        )}

        {post && (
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
                    bindtap={() => setSortMode('newest')}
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
                    bindtap={() => setSortMode('oldest')}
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
                    renderInlineReplyComposer('fallback')
                  ) : (
                    <>
                      <LynxInput
                        id="post-comment-root-input"
                        value={commentDraft}
                        onChange={setCommentDraft}
                        placeholder={t('comments.placeholder')}
                        multiline
                        rows={2}
                        maxLength={MAX_COMMENT_LENGTH}
                        confirmType="send"
                        disabled={commentSubmitting}
                        onConfirm={() => {
                          void handleSubmitRootComment();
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
                        {renderCharCounter(commentDraft.length)}
                        <view
                          className={
                            !commentDraft.trim() || commentSubmitting
                              ? 'btn-primary post-comments-send-btn btn-primary--disabled'
                              : 'btn-primary post-comments-send-btn'
                          }
                          bindtap={() => {
                            void handleSubmitRootComment();
                          }}
                        >
                          <text className="btn-primary-text">
                            {commentSubmitting ? t('comments.sending') : t('comments.send')}
                          </text>
                        </view>
                      </view>
                    </>
                  )}
                </view>
              ) : null
            ) : (
              <view className="post-comments-signin-card">
                <text className="muted-text">{t('comments.signInPrompt')}</text>
                <view
                  className="btn-primary post-comments-signin-btn"
                  bindtap={() => navigateAuth('login')}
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
                <view
                  className="btn-outline post-detail-recent-retry"
                  bindtap={handleRetryComments}
                >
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
                      {renderCommentNode(rootComment, false)}

                      {(rootComment.replies.length > 0 || isReplyingToThisRoot) && (
                        <view className="comment-replies-list">
                          {rootComment.replies.map((reply) => renderCommentNode(reply, true))}
                          {isReplyingToThisRoot && renderInlineReplyComposer(rootComment.id)}
                        </view>
                      )}
                    </view>
                  );
                })}
              </view>
            )}
          </view>
        )}

        {showRecentSection && (
          <view className="post-detail-recent">
            <view className="post-detail-recent-header">
              <text className="section-heading">{t('pages.detail.recent_posts')}</text>
            </view>

            {recentLoading && displayedRecentPosts.length === 0 ? (
              <view className="post-detail-recent-list">
                <view className="post-detail-recent-skeleton-card">
                  <view className="skeleton-block post-detail-skel post-detail-recent-skeleton-thumb" />
                  <view className="post-detail-recent-skeleton-lines">
                    <view className="skeleton-block post-detail-skel post-detail-skeleton-date" />
                    <view className="skeleton-block post-detail-skel post-detail-skeleton-line" />
                    <view className="skeleton-block post-detail-skel post-detail-skeleton-line-md" />
                  </view>
                </view>
                <view className="post-detail-recent-skeleton-card">
                  <view className="skeleton-block post-detail-skel post-detail-recent-skeleton-thumb" />
                  <view className="post-detail-recent-skeleton-lines">
                    <view className="skeleton-block post-detail-skel post-detail-skeleton-date" />
                    <view className="skeleton-block post-detail-skel post-detail-skeleton-line" />
                    <view className="skeleton-block post-detail-skel post-detail-skeleton-line-md" />
                  </view>
                </view>
              </view>
            ) : displayedRecentPosts.length > 0 ? (
              <view className="post-detail-recent-list">
                {displayedRecentPosts.map((item) => (
                  <PostCard
                    key={item._id || `${item.id}-${item.slug || item.title}`}
                    post={item}
                    variant="compact"
                    onTap={handleOpenRecentPost}
                    onPrefetch={handlePrefetchRecentPost}
                  />
                ))}
              </view>
            ) : (
              <view className="status-banner status-banner--error post-detail-recent-error">
                <text className="status-banner-text status-banner-text--error">
                  {t('pages.posts.load_error')}
                </text>
                <view className="btn-outline post-detail-recent-retry" bindtap={handleRetryRecent}>
                  <text className="btn-outline-text">{t('common.retry')}</text>
                </view>
              </view>
            )}
          </view>
        )}
      </view>
      </scroll-view>

      <DeletePostSheet
        open={deleteSheetOpen}
        postTitle={localizedPost.title || post?.title || slugOrTitle}
        deleting={deletingPost}
        error={deletePostError}
        onCancel={handleCloseDeleteSheet}
        onConfirm={() => {
          void handleConfirmDeletePost();
        }}
      />
    </>
  );
}
