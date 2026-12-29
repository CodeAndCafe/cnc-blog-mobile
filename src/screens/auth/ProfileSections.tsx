import { NavIcon } from '../../components/NavIcons';
import { useApp } from '../../store/AppContext';
import type { IPostItem } from '../../types/models';
import { formatPostLocalesIndicator, resolveLocalizedPost } from '../../utils/postLocalization';
import { formatPostDate } from '../../utils/time';
import { INITIAL_VISIBLE_POSTS, WEB_SITE_BASE_URL } from './authValidation';

export interface ProfileMyPostsSectionProps {
  myPosts: IPostItem[];
  myPostsLoading: boolean;
  myPostsError: boolean;
  myPostsExpanded: boolean;
  showAllPosts: boolean;
  onToggleExpanded: () => void;
  onToggleShowAll: () => void;
  onRetry: () => void;
  onOpenPost: (postRef: string, item: IPostItem) => void;
  onEditPost: (item: IPostItem) => void;
  onDeletePost: (item: IPostItem) => void;
}

export function ProfileMyPostsSection({
  myPosts,
  myPostsLoading,
  myPostsError,
  myPostsExpanded,
  showAllPosts,
  onToggleExpanded,
  onToggleShowAll,
  onRetry,
  onOpenPost,
  onEditPost,
  onDeletePost,
}: ProfileMyPostsSectionProps) {
  if (__MAIN_THREAD__) return null;
  const { t, locale } = useApp();

  const primaryIconColor = 'var(--color-01)';
  const mutedIconColor = 'var(--ink-muted)';

  const visiblePosts = showAllPosts ? myPosts : myPosts.slice(0, INITIAL_VISIBLE_POSTS);
  const myPostsCountLabel =
    myPostsLoading && myPosts.length === 0 ? '...' : String(myPosts.length);

  return (
    <view className="account-section">
      <text className="account-section-label">{t('pages.profile.sectionContent')}</text>
      <view className="card-surface account-group-card profile-posts-card">
        <view
          className="account-list-row account-disclosure-row"
          accessibility-element={true}
          accessibility-label={`${t('pages.profile.myPostsTitle')} (${t('pages.profile.postsCount', { count: myPosts.length })})`}
          accessibility-traits={myPostsExpanded ? 'selected' : 'button'}
          bindtap={() => {
            'background only';
            onToggleExpanded();
          }}
        >
          <view className="account-row-icon account-row-icon--accent">
            <NavIcon name="write" size={16} color="var(--accent-ink)" />
          </view>
          <view className="account-row-content">
            <text className="account-row-title account-row-title--single" text-maxline="1">
              {t('pages.profile.myPostsTitle')}
            </text>
          </view>
          <view className="account-row-trailing">
            <view className="profile-posts-count-pill">
              <text className="profile-posts-count-text" text-maxline="1">
                {myPostsCountLabel}
              </text>
            </view>
            <NavIcon
              name={myPostsExpanded ? 'chevron-up' : 'chevron-down'}
              size={16}
              color={mutedIconColor}
            />
          </view>
        </view>

        {myPostsExpanded && (
          <view className="account-posts-body">
            <view className="account-row-divider account-row-divider--full" />

            {myPostsLoading && myPosts.length === 0 ? (
              <view className="account-posts-state">
                <text className="muted-text">{t('common.loading')}</text>
              </view>
            ) : myPostsError && myPosts.length === 0 ? (
              <view className="account-posts-state profile-posts-error-row">
                <text className="profile-posts-error-text">
                  {t('pages.profile.myPostsLoadError')}
                </text>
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
                  const localesIndicator = formatPostLocalesIndicator(
                    localized.availableLocales,
                  );
                  const postRef = item.slug || item.id || item._id;
                  return (
                    <view
                      key={item.id || item._id || item.slug}
                      className="account-post-item"
                    >
                      {idx > 0 && (
                        <view className="account-row-divider account-row-divider--full" />
                      )}
                      <view
                        className="account-post-row profile-post-row"
                        bindtap={() => {
                          'background only';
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
                              onEditPost(item);
                            }}
                          >
                            <NavIcon name="edit" size={13} color={primaryIconColor} />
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
                            <NavIcon name="trash" size={13} color="var(--danger-ink)" />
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
                    <view className="account-row-divider account-row-divider--full" />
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
          </view>
        )}
      </view>
    </view>
  );
}

export interface ProfileEcosystemSectionProps {
  cleanUsername: string;
  hasPublicCv: boolean;
  onOpenExternalUrl: (url: string) => void;
}

export function ProfileEcosystemSection({
  cleanUsername,
  hasPublicCv,
  onOpenExternalUrl,
}: ProfileEcosystemSectionProps) {
  if (__MAIN_THREAD__) return null;
  const { t } = useApp();

  const primaryIconColor = 'var(--color-01)';
  const mutedIconColor = 'var(--ink-muted)';

  return (
    <view className="account-section">
      <text className="account-section-label">{t('pages.profile.webEcosystemTitle')}</text>
      <view className="card-surface account-group-card profile-ecosystem-card">
        {hasPublicCv && (
          <view className="account-ecosystem-item">
            <view
              className="account-list-row"
              accessibility-element={true}
              accessibility-label={t('pages.profile.openMyCv')}
              accessibility-traits="button"
              bindtap={() => {
                'background only';
                onOpenExternalUrl(`${WEB_SITE_BASE_URL}/${encodeURIComponent(cleanUsername)}`);
              }}
            >
              <view className="account-row-icon">
                <NavIcon name="account" size={16} color={primaryIconColor} />
              </view>
              <view className="account-row-content">
                <text className="account-row-title account-row-title--single" text-maxline="1">
                  {t('pages.profile.openMyCv')}
                </text>
                <text
                  className="account-row-subtitle account-row-subtitle--single"
                  text-maxline="1"
                >
                  {`codeandcafe.com/${cleanUsername}`}
                </text>
              </view>
              <NavIcon name="external-link" size={15} color={mutedIconColor} />
            </view>
            <view className="account-row-divider" />
          </view>
        )}

        <view
          className="account-list-row"
          accessibility-element={true}
          accessibility-label={t('pages.profile.openCvStudio')}
          accessibility-traits="button"
          bindtap={() => {
            'background only';
            onOpenExternalUrl(`${WEB_SITE_BASE_URL}/cv-studio`);
          }}
        >
          <view className="account-row-icon">
            <NavIcon name="edit" size={16} color={primaryIconColor} />
          </view>
          <view className="account-row-content">
            <text className="account-row-title account-row-title--single" text-maxline="1">
              {t('pages.profile.openCvStudio')}
            </text>
            <text className="account-row-subtitle account-row-subtitle--single" text-maxline="1">
              codeandcafe.com/cv-studio
            </text>
          </view>
          <NavIcon name="external-link" size={15} color={mutedIconColor} />
        </view>

        <view className="account-row-divider" />

        <view
          className="account-list-row"
          accessibility-element={true}
          accessibility-label={t('pages.profile.openInterviews')}
          accessibility-traits="button"
          bindtap={() => {
            'background only';
            onOpenExternalUrl(`${WEB_SITE_BASE_URL}/interviews`);
          }}
        >
          <view className="account-row-icon">
            <NavIcon name="globe" size={16} color={primaryIconColor} />
          </view>
          <view className="account-row-content">
            <text className="account-row-title account-row-title--single" text-maxline="1">
              {t('pages.profile.openInterviews')}
            </text>
            <text className="account-row-subtitle account-row-subtitle--single" text-maxline="1">
              codeandcafe.com/interviews
            </text>
          </view>
          <NavIcon name="external-link" size={15} color={mutedIconColor} />
        </view>
      </view>
    </view>
  );
}
