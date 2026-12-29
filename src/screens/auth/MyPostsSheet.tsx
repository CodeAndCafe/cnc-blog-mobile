import { NavIcon } from '../../components/NavIcons';
import { useApp } from '../../store/AppContext';
import type { IPostItem } from '../../types/models';
import { formatPostLocalesIndicator, resolveLocalizedPost } from '../../utils/postLocalization';
import { formatPostDate } from '../../utils/time';
import { AccountDivider, AccountSheet } from './AccountPrimitives';
import { INITIAL_VISIBLE_POSTS } from './authValidation';

export interface MyPostsSheetProps {
  open: boolean;
  onClose: () => void;
  myPosts: IPostItem[];
  myPostsLoading: boolean;
  myPostsError: boolean;
  showAllPosts: boolean;
  onToggleShowAll: () => void;
  onRetry: () => void;
  onOpenPost: (postRef: string, item: IPostItem) => void;
  onEditPost: (item: IPostItem) => void;
  onDeletePost: (item: IPostItem) => void;
}

export function MyPostsSheet({
  open,
  onClose,
  myPosts,
  myPostsLoading,
  myPostsError,
  showAllPosts,
  onToggleShowAll,
  onRetry,
  onOpenPost,
  onEditPost,
  onDeletePost,
}: MyPostsSheetProps) {
  if (__MAIN_THREAD__) return null;
  const { t, locale } = useApp();

  const visiblePosts = showAllPosts ? myPosts : myPosts.slice(0, INITIAL_VISIBLE_POSTS);
  const countBadgeText = myPostsLoading && myPosts.length === 0 ? '...' : String(myPosts.length);

  return (
    <AccountSheet
      open={open}
      title={t('pages.profile.myPostsTitle')}
      backId="account-my-posts-sheet"
      backPriority={40}
      headerExtra={
        <view className="profile-posts-count-pill">
          <text className="profile-posts-count-text" text-maxline="1">
            {countBadgeText}
          </text>
        </view>
      }
      onClose={onClose}
    >
      {myPostsLoading && myPosts.length === 0 ? (
        <view className="account-posts-state">
          <text className="muted-text">{t('common.loading')}</text>
        </view>
      ) : myPostsError && myPosts.length === 0 ? (
        <view className="account-posts-state profile-posts-error-row">
          <text className="profile-posts-error-text">{t('pages.profile.myPostsLoadError')}</text>
          <view
            className="profile-post-edit-btn"
            accessibility-element={true}
            accessibility-label={t('common.retry')}
            accessibility-traits="button"
            bindtap={() => {
              'background only';
              onRetry();
            }}
          >
            <text className="profile-post-edit-text">{t('common.retry')}</text>
          </view>
        </view>
      ) : myPosts.length === 0 ? (
        <view className="account-posts-state">
          <text className="muted-text">{t('pages.profile.myPostsEmpty')}</text>
        </view>
      ) : (
        <view className="profile-posts-list">
          {visiblePosts.map((item, idx) => {
            const localized = resolveLocalizedPost(item, locale);
            const postDate = formatPostDate(item.createdAt, locale, true);
            const localesIndicator = formatPostLocalesIndicator(localized.availableLocales);
            const postRef = item.slug || item.id || item._id;

            return (
              <view key={item.id || item._id || item.slug} className="account-post-item">
                {idx > 0 && <AccountDivider variant="full" />}
                <view
                  className="account-post-row profile-post-row"
                  bindtap={() => {
                    'background only';
                    onClose();
                    onOpenPost(postRef, item);
                  }}
                >
                  <view className="profile-post-meta">
                    <text className="profile-post-title" text-maxline="2">
                      {localized.title}
                    </text>
                    {(!!postDate || !!localesIndicator) && (
                      <view className="profile-post-subrow">
                        {!!postDate && (
                          <text className="profile-post-date" text-maxline="1">
                            {postDate}
                          </text>
                        )}
                        {!!postDate && !!localesIndicator && (
                          <text className="profile-post-sep">·</text>
                        )}
                        {!!localesIndicator && (
                          <text className="profile-post-locales" text-maxline="1">
                            {localesIndicator}
                          </text>
                        )}
                      </view>
                    )}
                  </view>

                  <view className="profile-post-actions">
                    <view
                      className="profile-post-edit-btn"
                      accessibility-element={true}
                      accessibility-label={`${t('pages.detail.editPost')} ${localized.title}`}
                      accessibility-traits="button"
                      catchtap={() => {
                        'background only';
                        onClose();
                        onEditPost(item);
                      }}
                    >
                      <NavIcon name="edit" size={14} color="var(--color-01)" />
                      <text className="profile-post-edit-text">
                        {t('pages.profile.myPostsEditBtn')}
                      </text>
                    </view>

                    <view
                      className="profile-post-delete-btn"
                      accessibility-element={true}
                      accessibility-label={`${t('pages.profile.myPostsDeleteBtn')} ${localized.title}`}
                      accessibility-traits="button"
                      catchtap={() => {
                        'background only';
                        onDeletePost(item);
                      }}
                    >
                      <NavIcon name="trash" size={14} color="var(--danger-ink)" />
                      <text className="profile-post-delete-text">
                        {t('pages.profile.myPostsDeleteBtn')}
                      </text>
                    </view>
                  </view>
                </view>
              </view>
            );
          })}

          {myPosts.length > INITIAL_VISIBLE_POSTS && (
            <view className="account-post-item">
              <AccountDivider variant="full" />
              <view
                className="account-list-row account-posts-more-row"
                accessibility-element={true}
                accessibility-label={
                  showAllPosts
                    ? t('pages.profile.showLessPosts')
                    : t('pages.profile.showAllPosts', { count: myPosts.length })
                }
                accessibility-traits="button"
                bindtap={() => {
                  'background only';
                  onToggleShowAll();
                }}
              >
                <text className="account-posts-more-text" text-maxline="1">
                  {showAllPosts
                    ? t('pages.profile.showLessPosts')
                    : t('pages.profile.showAllPosts', { count: myPosts.length })}
                </text>
                <NavIcon
                  name={showAllPosts ? 'chevron-up' : 'chevron-down'}
                  size={14}
                  color="var(--accent-ink)"
                />
              </view>
            </view>
          )}
        </view>
      )}
    </AccountSheet>
  );
}
