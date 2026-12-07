import { useEffect, useState } from '@lynx-js/react';
import dayjs from 'dayjs';

import { resolveMediaUrl } from '../api/client';
import { useOptionalApp } from '../store/AppContext';
import type { IPostItem } from '../types/models';
import { BrandLogo } from './BrandLogo';
import { CategoryTag } from './CategoryTag';
import './PostCard.scss';

export interface PostCardProps {
  post: IPostItem;
  variant?: 'featured' | 'compact';
  showActions?: boolean;
  onTap?: (post: IPostItem) => void;
  onForwardGroup?: (post: IPostItem) => void;
  onDmAuthor?: (post: IPostItem) => void;
}

export function formatPostDate(dateStr?: string): string {
  if (!dateStr) {
    return '';
  }
  const parsed = dayjs(dateStr);
  if (!parsed.isValid()) {
    return dateStr;
  }
  return parsed.format('dddd, D MMM YYYY');
}

export function PostCard({
  post,
  variant = 'featured',
  showActions,
  onTap,
  onForwardGroup,
  onDmAuthor,
}: PostCardProps) {
  const app = useOptionalApp();
  const formattedDate = formatPostDate(post.createdAt);
  const isCompact = variant === 'compact';
  const shouldShowActions = showActions ?? variant === 'featured';
  const authorLabel =
    post.authorProfile?.fullName || post.authorProfile?.username || post.author || '';
  const resolvedCoverUrl = resolveMediaUrl(post.image);
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    setImageError(false);
  }, [resolvedCoverUrl]);

  const forwardLabel = app ? app.t('chat.forwardGroup') : 'Forward Group';
  const dmLabel = app ? app.t('chat.dmAuthor') : 'DM Author';

  const handleForward = () => {
    if (onForwardGroup) {
      onForwardGroup(post);
      return;
    }
    app?.openForwardPost(post);
  };

  const handleDmAuthor = () => {
    if (onDmAuthor) {
      onDmAuthor(post);
      return;
    }
    void app?.dmPostAuthor(post);
  };

  return (
    <view className={isCompact ? 'post-card post-card--compact' : 'post-card post-card--featured'}>
      <view
        className={isCompact ? 'post-card-main post-card-main--compact' : 'post-card-main'}
        bindtap={() => onTap?.(post)}
      >
        {resolvedCoverUrl && !imageError ? (
          <image
            className={isCompact ? 'post-card-image post-card-image--compact' : 'post-card-image'}
            src={resolvedCoverUrl}
            mode="aspectFill"
            binderror={() => setImageError(true)}
          />
        ) : (
          <view
            className={
              isCompact
                ? 'post-card-image-fallback post-card-image-fallback--compact'
                : 'post-card-image-fallback'
            }
          >
            <BrandLogo variant="badge" />
          </view>
        )}

        <view className="post-card-body">
          {(!!formattedDate || !!authorLabel) && (
            <view className="post-card-meta-row">
              {!!formattedDate && <text className="post-card-date">{formattedDate}</text>}
              {!!authorLabel && (
                <text className="post-card-author" text-maxline="1">
                  {`• ${authorLabel}`}
                </text>
              )}
            </view>
          )}

          <view className="post-card-title-row">
            <text
              className={isCompact ? 'post-card-title post-card-title--compact' : 'post-card-title'}
              text-maxline="2"
            >
              {post.title}
            </text>
            <text className="post-card-arrow">↗</text>
          </view>

          {!!post.description && (
            <text className="post-card-description" text-maxline="2">
              {post.description}
            </text>
          )}

          {post.categories.length > 0 && (
            <view className="post-card-tags">
              {post.categories.slice(0, isCompact ? 2 : 4).map((category, idx) => (
                <CategoryTag key={`${category}-${idx}`} name={category} />
              ))}
            </view>
          )}
        </view>
      </view>

      {shouldShowActions && (
        <view className="post-card-actions" catchtap={() => {}}>
          <view
            className="post-card-action-pill post-card-action-pill--primary"
            bindtap={handleForward}
          >
            <text className="post-card-action-text post-card-action-text--primary">
              {forwardLabel}
            </text>
          </view>

          <view className="post-card-action-pill" bindtap={handleDmAuthor}>
            <text className="post-card-action-text">{dmLabel}</text>
          </view>
        </view>
      )}
    </view>
  );
}
