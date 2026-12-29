import { PostCard } from '../../components/PostCard';
import { useApp } from '../../store/AppContext';
import type { IPostItem } from '../../types/models';

export interface PostRecentSectionProps {
  recentLoading: boolean;
  displayedRecentPosts: IPostItem[];
  onOpenRecentPost: (item: IPostItem) => void;
  onPrefetchRecentPost: (item: IPostItem) => void;
  onRetryRecent: () => void;
}

export function PostRecentSection({
  recentLoading,
  displayedRecentPosts,
  onOpenRecentPost,
  onPrefetchRecentPost,
  onRetryRecent,
}: PostRecentSectionProps) {
  if (__MAIN_THREAD__) return null;
  const { t } = useApp();

  return (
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
              onTap={onOpenRecentPost}
              onPrefetch={onPrefetchRecentPost}
            />
          ))}
        </view>
      ) : (
        <view className="status-banner status-banner--error post-detail-recent-error">
          <text className="status-banner-text status-banner-text--error">
            {t('pages.posts.load_error')}
          </text>
          <view className="btn-outline post-detail-recent-retry" bindtap={onRetryRecent}>
            <text className="btn-outline-text">{t('common.retry')}</text>
          </view>
        </view>
      )}
    </view>
  );
}
