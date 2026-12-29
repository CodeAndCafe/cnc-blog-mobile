import { useCallback, useEffect, useMemo, useRef, useState } from '@lynx-js/react';

import {
  ApiError,
  canEditPost,
  deletePost,
  getCachedPostDetail,
  getCachedRecentPosts,
  getPostDetail,
  getPosts,
  hydratePostDetailCache,
  prefetchPostDetail,
} from '../api/client';
import { DeletePostSheet } from '../components/DeletePostSheet';
import { NavIcon } from '../components/NavIcons';
import {
  readScreenScrollOffset,
  restoreScrollViewOffset,
  saveScreenScrollOffset,
} from '../lib/homeFeedState';
import { usePullToRefresh } from '../lib/usePullToRefresh';
import { useApp } from '../store/AppContext';
import type { IPostItem } from '../types/models';
import { resolveLocalizedPost } from '../utils/postLocalization';
import {
  mergePostWithSeed,
  parseCommentMentionSegments,
  type DetailErrorKind,
} from './postDetail/commentHelpers';
import { CommentsSection } from './postDetail/CommentsSection';
import {
  PostArticleBody,
  PostDetailErrorCard,
  PostDetailSkeleton,
} from './postDetail/PostArticleBody';
import { PostRecentSection } from './postDetail/PostRecentSection';
import { usePostComments } from './postDetail/usePostComments';
import './PostDetailScreen.scss';

export interface PostDetailScreenProps {
  slugOrTitle: string;
  initialPost?: IPostItem;
  highlightCommentId?: string;
}

export { parseCommentMentionSegments };

export function PostDetailScreen({
  slugOrTitle,
  initialPost,
  highlightCommentId,
}: PostDetailScreenProps) {
  if (__MAIN_THREAD__) return null;
  const {
    t,
    locale,
    auth,
    openPost,
    openEditPost,
    goBack,
    syncPostRouteSlug,
    finishDeletePost,
    postsVersion,
    openExternalShare,
    dmPostAuthor,
  } = useApp();

  const initialCachedDetailRef = useRef(getCachedPostDetail(slugOrTitle, auth.token));
  const initialCachedRecentRef = useRef(getCachedRecentPosts(3, auth.token));

  const [dmSubmitting, setDmSubmitting] = useState<boolean>(false);
  const [deleteSheetOpen, setDeleteSheetOpen] = useState<boolean>(false);
  const [deletingPost, setDeletingPost] = useState<boolean>(false);
  const [deletePostError, setDeletePostError] = useState<string | null>(null);
  const [post, setPost] = useState<IPostItem | null>(
    () => initialCachedDetailRef.current?.data ?? initialPost ?? null,
  );
  const [fallbackAvatars, setFallbackAvatars] = useState<Record<string, boolean>>({});
  const [failedAvatars, setFailedAvatars] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState<boolean>(
    () =>
      !(
        initialCachedDetailRef.current &&
        initialCachedDetailRef.current.data.content.trim().length > 0
      ),
  );
  const [errorKind, setErrorKind] = useState<DetailErrorKind>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState<number>(0);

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
  const prevDetailForceRef = useRef({ reloadTick: 0, postsVersion });
  const prevRecentForceRef = useRef({ recentReloadTick: 0, postsVersion });

  // Use resolved canonical post.slug so comments, SSE stream, share, and edit adopt canonical
  // slug when opened via a historical slug while keeping canonical loads free of double-fetch.
  const activePostRef = useMemo(
    () => (post?.slug || initialPost?.slug || slugOrTitle).trim(),
    [post?.slug, initialPost?.slug, slugOrTitle],
  );

  const commentsController = usePostComments({ activePostRef, highlightCommentId });

  useEffect(() => {
    setDeleteSheetOpen(false);
    setDeletePostError(null);
  }, [slugOrTitle]);

  useEffect(() => {
    if (initialPost) {
      setPost((current) => {
        if (
          current &&
          current.content.trim().length > 0 &&
          !initialPost.content.trim() &&
          (!current.id || !initialPost.id || current.id === initialPost.id)
        ) {
          return current;
        }
        return initialPost;
      });
    }
  }, [initialPost]);

  useEffect(() => {
    let cancelled = false;
    let networkResolved = false;
    const seedPost = initialPostRef.current;

    const prevForce = prevDetailForceRef.current;
    const isExplicitForce =
      reloadTick !== prevForce.reloadTick || postsVersion !== prevForce.postsVersion;
    prevDetailForceRef.current = { reloadTick, postsVersion };

    const adoptCanonicalPost = (resolved: IPostItem) => {
      const merged = mergePostWithSeed(resolved, seedPost, slugOrTitle);
      setPost(merged);
      const canonicalSlug = (merged.slug || '').trim();
      if (canonicalSlug && canonicalSlug !== slugOrTitle.trim()) {
        syncPostRouteSlug(slugOrTitle, merged);
      }
    };

    const cached = isExplicitForce ? null : getCachedPostDetail(slugOrTitle, auth.token);

    if (cached) {
      adoptCanonicalPost(cached.data);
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
            adoptCanonicalPost(hydrated.data);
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
        adoptCanonicalPost(fresh);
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
  }, [slugOrTitle, reloadTick, auth.token, postsVersion, syncPostRouteSlug]);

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

  const localizedPost = useMemo(() => resolveLocalizedPost(post, locale), [post, locale]);
  const isPostOwner = useMemo(() => canEditPost(post, auth), [post, auth]);
  const errorHeading =
    errorKind === 'not_found' ? t('pages.detail.not_found') : t('pages.detail.load_error');
  const showRecentSection = recentLoading || recentError || displayedRecentPosts.length > 0;

  const handleRetryDetail = useCallback(() => {
    'background only';
    setReloadTick((prev) => prev + 1);
  }, []);

  const handlePullRefreshDetail = useCallback(() => {
    'background only';
    if (loading) {
      return;
    }
    setReloadTick((prev) => prev + 1);
    setRecentReloadTick((prev) => prev + 1);
  }, [loading]);

  const detailScrollKey = `post-detail:${activePostRef}`;
  const detailPullToRefresh = usePullToRefresh({
    onRefresh: handlePullRefreshDetail,
    disabled: loading,
    onScrollTopChange: (scrollTop) => {
      'background only';
      saveScreenScrollOffset(detailScrollKey, scrollTop, goBack);
    },
  });

  useEffect(() => {
    'background only';
    const saved = readScreenScrollOffset(detailScrollKey, goBack);
    if (saved > 0 && post && !loading) {
      restoreScrollViewOffset('post-detail-scroll', saved);
    }
  }, [detailScrollKey, goBack, post, loading]);

  const handleRetryRecent = useCallback(() => {
    'background only';
    setRecentReloadTick((prev) => prev + 1);
  }, []);

  const handleOpenRecentPost = useCallback(
    (item: IPostItem) => {
      'background only';
      openPost(item.slug || item.id || item._id, item);
    },
    [openPost],
  );

  const handlePrefetchRecentPost = useCallback(
    (item: IPostItem) => {
      'background only';
      prefetchPostDetail(item.slug || item.id || item._id, auth.token ?? undefined);
    },
    [auth.token],
  );

  const handleAvatarError = useCallback((avatarKey: string, isOptimized = false) => {
    'background only';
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

  const handleEditPost = useCallback(() => {
    'background only';
    if (!post || !isPostOwner) {
      return;
    }
    openEditPost(post);
  }, [post, isPostOwner, openEditPost]);

  const handleOpenDeleteSheet = useCallback(() => {
    'background only';
    if (!post || !isPostOwner || deletingPost) {
      return;
    }
    setDeletePostError(null);
    setDeleteSheetOpen(true);
  }, [post, isPostOwner, deletingPost]);

  const handleCloseDeleteSheet = useCallback(() => {
    'background only';
    if (deletingPost) {
      return;
    }
    setDeleteSheetOpen(false);
    setDeletePostError(null);
  }, [deletingPost]);

  const handleConfirmDeletePost = useCallback(async () => {
    'background only';
    if (!post || !isPostOwner || deletingPost) {
      return;
    }
    const postRef = post.slug || post.id || post._id || slugOrTitle;
    if (!postRef) {
      return;
    }
    const allRefs = [post.slug, post.id, post._id, slugOrTitle];
    setDeletingPost(true);
    setDeletePostError(null);
    try {
      const deletedRes = await deletePost(postRef, auth.token, { previousRefs: allRefs });
      setDeleteSheetOpen(false);
      finishDeletePost([deletedRes.slug, deletedRes.postId, ...allRefs]);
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
    'background only';
    if (!post) {
      return;
    }
    openExternalShare(post);
  }, [post, openExternalShare]);

  const handleDmAuthor = useCallback(async () => {
    'background only';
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
        bindscroll={detailPullToRefresh.handleScroll}
        bindtouchstart={detailPullToRefresh.handleTouchStart}
        bindtouchmove={detailPullToRefresh.handleTouchMove}
        bindtouchend={detailPullToRefresh.handleTouchEnd}
        bindtouchcancel={detailPullToRefresh.handleTouchCancel}
      >
        <view className="screen-container post-detail-screen">
          {detailPullToRefresh.pullDistancePx > 12 && (
            <view className="pull-refresh-pill">
              <NavIcon name="refresh" size={14} color="var(--color-01)" />
              <text className="pull-refresh-pill-text">
                {detailPullToRefresh.pullReady
                  ? t('common.releaseToRefresh')
                  : t('common.pullToRefresh')}
              </text>
            </view>
          )}
          {!post && loading && <PostDetailSkeleton />}

          {!post && !loading && errorKind && (
            <PostDetailErrorCard
              errorKind={errorKind}
              errorHeading={errorHeading}
              errorDetail={errorDetail}
              onRetry={handleRetryDetail}
            />
          )}

          {post && (
            <PostArticleBody
              post={post}
              slugOrTitle={slugOrTitle}
              localizedPost={localizedPost}
              loading={loading}
              errorKind={errorKind}
              errorHeading={errorHeading}
              isPostOwner={isPostOwner}
              dmSubmitting={dmSubmitting}
              fallbackAvatars={fallbackAvatars}
              failedAvatars={failedAvatars}
              onAvatarError={handleAvatarError}
              onRetryDetail={handleRetryDetail}
              onEditPost={handleEditPost}
              onOpenDeleteSheet={handleOpenDeleteSheet}
              onExternalShare={handleExternalShare}
              onDmAuthor={() => {
                'background only';
                void handleDmAuthor();
              }}
            />
          )}

          {post && (
            <CommentsSection
              post={post}
              controller={commentsController}
              fallbackAvatars={fallbackAvatars}
              failedAvatars={failedAvatars}
              onAvatarError={handleAvatarError}
            />
          )}

          {showRecentSection && (
            <PostRecentSection
              recentLoading={recentLoading}
              displayedRecentPosts={displayedRecentPosts}
              onOpenRecentPost={handleOpenRecentPost}
              onPrefetchRecentPost={handlePrefetchRecentPost}
              onRetryRecent={handleRetryRecent}
            />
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
          'background only';
          void handleConfirmDeletePost();
        }}
      />
    </>
  );
}
