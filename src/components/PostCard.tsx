import { useEffect, useState } from '@lynx-js/react';

import { resolveMediaUrl, canEditPost } from '../api/client';
import { useOptionalApp } from '../store/AppContext';
import type { IPostItem } from '../types/models';
import { getMobileAvatarImageSources, getMobileCoverImageSources } from '../utils/imageOpt';
import { resolveLocalizedPost } from '../utils/postLocalization';
import { formatPostDate, getAuthorInitials } from '../utils/time';
import { BrandLogo } from './BrandLogo';
import { CategoryTag } from './CategoryTag';
import { NavIcon } from './NavIcons';
import './PostCard.scss';

export { formatPostDate };

export interface PostCardProps {
  post: IPostItem;
  variant?: 'featured' | 'compact';
  showActions?: boolean;
  onTap?: (post: IPostItem) => void;
  onPrefetch?: (post: IPostItem) => void;
  onSharePost?: (post: IPostItem) => void;
  onDmAuthor?: (post: IPostItem) => void;
  onEditPost?: (post: IPostItem) => void;
}

export function PostCard({
  post,
  variant = 'featured',
  showActions,
  onTap,
  onPrefetch,
  onSharePost,
  onDmAuthor,
  onEditPost,
}: PostCardProps) {
  const app = useOptionalApp();
  const activeLocale = app?.locale || 'vi';
  const localized = resolveLocalizedPost(post, activeLocale);
  const isCompact = variant === 'compact';
  const formattedDate = formatPostDate(post.createdAt, app?.locale, isCompact);
  const shouldShowActions = showActions ?? variant === 'featured';
  const authorLabel =
    post.authorProfile?.fullName?.trim() ||
    post.authorProfile?.username?.trim() ||
    post.author?.trim() ||
    '';
  const authorAvatarUrl = resolveMediaUrl(post.authorProfile?.avatarUrl);
  const authorInitials = getAuthorInitials(
    post.authorProfile?.fullName || authorLabel,
    post.authorProfile?.username,
  );
  const resolvedCoverUrl = resolveMediaUrl(post.image);
  const coverSources = getMobileCoverImageSources(
    resolvedCoverUrl,
    isCompact ? 'compact' : 'featured',
  );
  const avatarSources = getMobileAvatarImageSources(authorAvatarUrl, 24);
  const [useFallbackCover, setUseFallbackCover] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [useFallbackAvatar, setUseFallbackAvatar] = useState(false);
  const [authorAvatarError, setAuthorAvatarError] = useState(false);

  useEffect(() => {
    setUseFallbackCover(false);
    setImageError(false);
  }, [resolvedCoverUrl]);

  useEffect(() => {
    setUseFallbackAvatar(false);
    setAuthorAvatarError(false);
  }, [authorAvatarUrl]);

  const effectiveCoverSrc = useFallbackCover ? coverSources.fallbackSrc : coverSources.src;
  const effectiveAvatarSrc = useFallbackAvatar ? avatarSources.fallbackSrc : avatarSources.src;

  const shareLabel = app ? app.t('share.button') : 'Share';
  const dmLabel = app ? app.t('chat.dmAuthor') : 'DM Author';
  const editLabel = app ? app.t('pages.detail.editPost') : 'Edit Post';
  const isPostOwner = app ? canEditPost(post, app.auth) : false;
  const maxVisibleCategories = isCompact ? 2 : 4;
  const visibleCategories = post.categories.slice(0, maxVisibleCategories);
  const extraCategoriesCount = Math.max(0, post.categories.length - maxVisibleCategories);
  const moreTagsLabel =
    extraCategoriesCount > 0
      ? app
        ? app.t('pages.posts.moreTags', { count: extraCategoriesCount })
        : `+${extraCategoriesCount}`
      : '';

  const primaryIconColor = 'var(--color-01)';

  const handleShare = () => {
    if (onSharePost) {
      onSharePost(post);
      return;
    }
    app?.openExternalShare(post);
  };

  const handleDmAuthor = () => {
    if (onDmAuthor) {
      onDmAuthor(post);
      return;
    }
    void app?.dmPostAuthor(post);
  };

  const handleEditPost = () => {
    if (onEditPost) {
      onEditPost(post);
      return;
    }
    app?.openEditPost(post);
  };

  return (
    <view className={isCompact ? 'post-card post-card--compact' : 'post-card post-card--featured'}>
      <view
        className={isCompact ? 'post-card-main post-card-main--compact' : 'post-card-main'}
        bindtouchstart={onPrefetch ? () => onPrefetch(post) : undefined}
        bindtap={() => onTap?.(post)}
      >
        {effectiveCoverSrc && !imageError ? (
          <image
            className={isCompact ? 'post-card-image post-card-image--compact' : 'post-card-image'}
            src={effectiveCoverSrc}
            mode="aspectFill"
            binderror={() => {
              if (coverSources.isOptimized && !useFallbackCover) {
                setUseFallbackCover(true);
              } else {
                setImageError(true);
              }
            }}
          />
        ) : (
          <view
            className={
              isCompact
                ? 'post-card-image-fallback post-card-image-fallback--compact'
                : 'post-card-image-fallback'
            }
          >
            <BrandLogo variant="badge" compact={isCompact} />
          </view>
        )}

        <view className="post-card-body">
          {(!!authorLabel || !!formattedDate) && (
            <view className="post-card-meta-row">
              {!!authorLabel && (
                <view className="post-card-author-wrap">
                  {effectiveAvatarSrc && !authorAvatarError ? (
                    <image
                      className="post-card-author-avatar"
                      src={effectiveAvatarSrc}
                      mode="aspectFill"
                      binderror={() => {
                        if (avatarSources.isOptimized && !useFallbackAvatar) {
                          setUseFallbackAvatar(true);
                        } else {
                          setAuthorAvatarError(true);
                        }
                      }}
                    />
                  ) : (
                    <view className="post-card-author-avatar post-card-author-avatar--fallback">
                      <text className="post-card-author-avatar-text">{authorInitials}</text>
                    </view>
                  )}
                  <text className="post-card-author" text-maxline="1">
                    {authorLabel}
                  </text>
                </view>
              )}
              {!!authorLabel && !!formattedDate && (
                <text className="post-card-meta-dot">•</text>
              )}
              {!!formattedDate && (
                <text className="post-card-date" text-maxline="1">
                  {formattedDate}
                </text>
              )}
            </view>
          )}

          <view className="post-card-title-row">
            <text
              className={isCompact ? 'post-card-title post-card-title--compact' : 'post-card-title'}
              text-maxline="2"
            >
              {localized.title}
            </text>
            <text className="post-card-arrow">↗</text>
          </view>

          {!!localized.description && (
            <text
              className={
                isCompact
                  ? 'post-card-description post-card-description--compact'
                  : 'post-card-description'
              }
              text-maxline={isCompact ? '1' : '2'}
            >
              {localized.description}
            </text>
          )}

          {visibleCategories.length > 0 && (
            <view className="post-card-tags">
              {visibleCategories.map((category, idx) => (
                <CategoryTag key={`${category}-${idx}`} name={category} />
              ))}
              {extraCategoriesCount > 0 && (
                <view className="post-card-more-tag">
                  <text className="post-card-more-tag-text">{moreTagsLabel}</text>
                </view>
              )}
            </view>
          )}
        </view>
      </view>

      {shouldShowActions && (
        <view className="post-card-actions" catchtap={() => {}}>
          {isPostOwner && (
            <view
              className="post-card-action-pill post-card-action-pill--edit"
              bindtap={handleEditPost}
            >
              <NavIcon name="edit" size={14} color="#ffffff" />
              <text className="post-card-action-text post-card-action-text--edit">
                {editLabel}
              </text>
            </view>
          )}

          <view
            className="post-card-action-pill post-card-action-pill--primary"
            bindtap={handleShare}
          >
            <NavIcon name="share" size={14} color={primaryIconColor} />
            <text className="post-card-action-text post-card-action-text--primary">
              {shareLabel}
            </text>
          </view>

          {!isPostOwner && (
            <view className="post-card-action-pill" bindtap={handleDmAuthor}>
              <NavIcon name="chat" size={14} color={primaryIconColor} />
              <text className="post-card-action-text">{dmLabel}</text>
            </view>
          )}
        </view>
      )}
    </view>
  );
}
