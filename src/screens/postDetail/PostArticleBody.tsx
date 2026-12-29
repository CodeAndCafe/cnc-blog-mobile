import { useEffect, useState } from '@lynx-js/react';

import { resolveMediaUrl } from '../../api/client';
import { HtmlRichContent } from '../../components/HtmlRichContent';
import { useApp } from '../../store/AppContext';
import type { IPostItem } from '../../types/models';
import { getMobileCoverImageSources } from '../../utils/imageOpt';
import type { LocalizedPostContent } from '../../utils/postLocalization';
import type { DetailErrorKind } from './commentHelpers';
import { PostHeader } from './PostHeader';

export function PostDetailSkeleton() {
  if (__MAIN_THREAD__) return null;
  const { t } = useApp();

  return (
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
      <text className="muted-text post-detail-loading-label">{t('pages.detail.loading')}</text>
    </view>
  );
}

export interface PostDetailErrorCardProps {
  errorKind: DetailErrorKind;
  errorHeading: string;
  errorDetail: string | null;
  onRetry: () => void;
}

export function PostDetailErrorCard({
  errorKind,
  errorHeading,
  errorDetail,
  onRetry,
}: PostDetailErrorCardProps) {
  if (__MAIN_THREAD__) return null;
  const { t } = useApp();

  return (
    <view className="status-banner status-banner--error post-detail-error-card">
      <text className="post-detail-error-title">{errorHeading}</text>
      {!!errorDetail && errorKind !== 'not_found' && (
        <text className="status-banner-text status-banner-text--error">{errorDetail}</text>
      )}
      <view className="post-detail-error-actions">
        <view className="btn-primary post-detail-retry-btn" bindtap={onRetry}>
          <text className="btn-primary-text">{t('common.retry')}</text>
        </view>
      </view>
    </view>
  );
}

export interface PostArticleBodyProps {
  post: IPostItem;
  slugOrTitle: string;
  localizedPost: LocalizedPostContent;
  loading: boolean;
  errorKind: DetailErrorKind;
  errorHeading: string;
  isPostOwner: boolean;
  dmSubmitting: boolean;
  fallbackAvatars: Record<string, boolean>;
  failedAvatars: Record<string, boolean>;
  onAvatarError: (avatarKey: string, isOptimized?: boolean) => void;
  onRetryDetail: () => void;
  onEditPost: () => void;
  onOpenDeleteSheet: () => void;
  onExternalShare: () => void;
  onDmAuthor: () => void;
}

export function PostArticleBody({
  post,
  slugOrTitle,
  localizedPost,
  loading,
  errorKind,
  errorHeading,
  isPostOwner,
  dmSubmitting,
  fallbackAvatars,
  failedAvatars,
  onAvatarError,
  onRetryDetail,
  onEditPost,
  onOpenDeleteSheet,
  onExternalShare,
  onDmAuthor,
}: PostArticleBodyProps) {
  if (__MAIN_THREAD__) return null;
  const { t } = useApp();

  const [useFallbackCover, setUseFallbackCover] = useState<boolean>(false);
  const [coverImageError, setCoverImageError] = useState<boolean>(false);

  useEffect(() => {
    setUseFallbackCover(false);
    setCoverImageError(false);
  }, [post.image]);

  const resolvedCoverImage = resolveMediaUrl(post.image);
  const coverImageSources = getMobileCoverImageSources(resolvedCoverImage, 'detail');
  const effectiveCoverImage = useFallbackCover
    ? coverImageSources.fallbackSrc
    : coverImageSources.src;
  const showCoverImage = Boolean(effectiveCoverImage) && !coverImageError;

  return (
    <view className="post-detail-article">
      {!loading && errorKind && (
        <view className="status-banner status-banner--error post-detail-inline-error">
          <view className="post-detail-inline-error-body">
            <text className="status-banner-text status-banner-text--error">{errorHeading}</text>
          </view>
          <view className="post-detail-inline-retry" bindtap={onRetryDetail}>
            <text className="post-detail-inline-retry-text">{t('common.retry')}</text>
          </view>
        </view>
      )}

      <PostHeader
        post={post}
        slugOrTitle={slugOrTitle}
        localizedPost={localizedPost}
        isPostOwner={isPostOwner}
        dmSubmitting={dmSubmitting}
        fallbackAvatars={fallbackAvatars}
        failedAvatars={failedAvatars}
        onAvatarError={onAvatarError}
        onEditPost={onEditPost}
        onOpenDeleteSheet={onOpenDeleteSheet}
        onExternalShare={onExternalShare}
        onDmAuthor={onDmAuthor}
      />

      {showCoverImage && (
        <view className="post-detail-cover-wrap">
          <image
            className="post-detail-cover"
            src={effectiveCoverImage}
            mode="aspectFill"
            binderror={() => {
              'background only';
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
  );
}
