import { useCallback, useEffect, useRef, useState } from '@lynx-js/react';

import {
  ApiError,
  deletePost,
  getMyPosts,
  logoutAuth,
  resolveMediaUrl,
} from '../../api/client';
import { BrandLogo } from '../../components/BrandLogo';
import { DeletePostSheet } from '../../components/DeletePostSheet';
import { NavIcon } from '../../components/NavIcons';
import { useApp } from '../../store/AppContext';
import type { IPostItem } from '../../types/models';
import { resolveLocalizedPost } from '../../utils/postLocalization';
import { ChatBubbleSettingsCard } from './ChatBubbleSettingsCard';
import { PreferencesCard } from './PreferencesCard';
import { ProfileEcosystemSection, ProfileMyPostsSection } from './ProfileSections';
import { SystemSectionCard } from './SystemSectionCard';
import { getInitials, isReservedUsername, localizeAuthError } from './authValidation';

export function ProfileScreen() {
  if (__MAIN_THREAD__) return null;
  const {
    t,
    locale,
    auth,
    navigateAuth,
    navigateReplace,
    openExternalUrl,
    openPost,
    openEditPost,
    postsVersion,
    bumpPostsVersion,
  } = useApp();

  const primaryIconColor = 'var(--color-01)';

  const [refreshing, setRefreshing] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [myPosts, setMyPosts] = useState<IPostItem[]>([]);
  const [myPostsLoading, setMyPostsLoading] = useState(false);
  const [myPostsError, setMyPostsError] = useState(false);
  const [myPostsReloadTick, setMyPostsReloadTick] = useState(0);
  const [myPostsExpanded, setMyPostsExpanded] = useState(false);
  const [showAllPosts, setShowAllPosts] = useState(false);
  const [pendingDeletePost, setPendingDeletePost] = useState<IPostItem | null>(null);
  const [deletingPost, setDeletingPost] = useState(false);
  const [deletePostError, setDeletePostError] = useState<string | null>(null);
  const autoFetchedTokenRef = useRef<string | null>(null);

  const rawAvatarUrl = auth.user?.avatarImageUrl?.trim() || '';
  const profileAvatarUrl = resolveMediaUrl(rawAvatarUrl);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [profileAvatarUrl]);

  useEffect(() => {
    if (!auth.isLoggedIn || !auth.token) {
      autoFetchedTokenRef.current = null;
      return;
    }
    if ((auth.user && auth.user.avatarImageUrl) || autoFetchedTokenRef.current === auth.token) {
      return;
    }
    autoFetchedTokenRef.current = auth.token;
    let active = true;
    setRefreshing(true);
    setLoadError('');
    auth
      .refreshProfile()
      .catch(() => {
        if (active) {
          setLoadError(t('pages.profile.loadError'));
        }
      })
      .finally(() => {
        if (active) {
          setRefreshing(false);
        }
      });

    return () => {
      active = false;
    };
  }, [auth, t]);

  useEffect(() => {
    if (!auth.isLoggedIn || !auth.token) {
      setMyPosts([]);
      setMyPostsLoading(false);
      setMyPostsError(false);
      setMyPostsExpanded(false);
      setShowAllPosts(false);
      setPendingDeletePost(null);
      setDeletePostError(null);
      return;
    }
    let cancelled = false;
    setMyPostsLoading(true);
    setMyPostsError(false);

    getMyPosts(auth.token)
      .then((res) => {
        if (cancelled) {
          return;
        }
        setMyPosts(res.posts);
        setMyPostsLoading(false);
      })
      .catch(() => {
        if (cancelled) {
          return;
        }
        setMyPostsError(true);
        setMyPostsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [auth.isLoggedIn, auth.token, postsVersion, myPostsReloadTick]);

  const handleRefreshProfile = useCallback(async () => {
    'background only';
    if (refreshing || !auth.isLoggedIn) {
      return;
    }
    setRefreshing(true);
    setLoadError('');
    setMyPostsReloadTick((prev) => prev + 1);
    try {
      await auth.refreshProfile();
    } catch (err) {
      setLoadError(localizeAuthError(err, t, 'pages.profile.loadError', 'profile'));
    } finally {
      setRefreshing(false);
    }
  }, [refreshing, auth, t]);

  const handleLogout = useCallback(async () => {
    'background only';
    if (loggingOut) {
      return;
    }
    setLoggingOut(true);
    try {
      await logoutAuth().catch(() => {});
    } finally {
      auth.clearSession();
      setLoggingOut(false);
      navigateReplace('login');
    }
  }, [loggingOut, auth, navigateReplace]);

  const handleOpenDeletePost = useCallback(
    (item: IPostItem) => {
      'background only';
      if (deletingPost) {
        return;
      }
      setDeletePostError(null);
      setPendingDeletePost(item);
    },
    [deletingPost],
  );

  const handleCancelDeletePost = useCallback(() => {
    'background only';
    if (deletingPost) {
      return;
    }
    setPendingDeletePost(null);
    setDeletePostError(null);
  }, [deletingPost]);

  const handleConfirmDeletePost = useCallback(async () => {
    'background only';
    if (!pendingDeletePost || deletingPost) {
      return;
    }
    const target = pendingDeletePost;
    const postRef = target.slug || target.id || target._id;
    if (!postRef) {
      return;
    }
    setDeletingPost(true);
    setDeletePostError(null);
    try {
      await deletePost(postRef, auth.token);
      setMyPosts((prev) =>
        prev.filter((entry) => {
          if (target.id && entry.id && entry.id === target.id) {
            return false;
          }
          if (target._id && entry._id && entry._id === target._id) {
            return false;
          }
          if (target.slug && entry.slug && entry.slug === target.slug) {
            return false;
          }
          return true;
        }),
      );
      setPendingDeletePost(null);
      bumpPostsVersion();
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
  }, [pendingDeletePost, deletingPost, auth.token, bumpPostsVersion, t]);

  const cleanUsername = auth.user?.username?.trim() || '';
  const hasPublicCv = Boolean(cleanUsername && !isReservedUsername(cleanUsername));
  const displayName =
    auth.user?.fullName?.trim() ||
    cleanUsername ||
    (auth.userId !== null ? auth.userId : t('common.anonymous'));
  const usernameHandle = cleanUsername ? `@${cleanUsername}` : '';
  const emailValue = auth.user?.email?.trim() || '-';
  const userIdValue = auth.user?.id || auth.userId || '-';

  const pendingDeleteTitle = pendingDeletePost
    ? resolveLocalizedPost(pendingDeletePost, locale).title || pendingDeletePost.title
    : '';

  return (
    <>
      <scroll-view className="screen-scroll" scroll-orientation="vertical">
        <view className="screen-container auth-screen auth-screen--centered account-screen">
          {!auth.isLoggedIn ? (
            <view className="card-surface auth-card">
              <view className="auth-brand-header">
                <BrandLogo variant="auth" />
                <text className="auth-card-title">{t('pages.profile.notSignedIn')}</text>
                <text className="auth-card-subtitle">{t('pages.profile.signInPrompt')}</text>
              </view>

              <view className="auth-action-stack">
                <view
                  className="btn-primary"
                  bindtap={() => {
                    'background only';
                    navigateAuth('login');
                  }}
                >
                  <text className="btn-primary-text">{t('common.signIn')}</text>
                </view>
                <view
                  className="btn-outline"
                  bindtap={() => {
                    'background only';
                    navigateAuth('register');
                  }}
                >
                  <text className="btn-outline-text">{t('pages.register.submitBtn')}</text>
                </view>
              </view>
            </view>
          ) : (
            <view className="card-surface account-hero-card">
              <view className="profile-hero">
                <view className="auth-avatar-preview-ring account-hero-avatar">
                  {profileAvatarUrl && !avatarLoadError ? (
                    <image
                      className="auth-avatar-preview-img account-hero-avatar-img"
                      src={profileAvatarUrl}
                      mode="aspectFill"
                      binderror={() => {
                        'background only';
                        setAvatarLoadError(true);
                      }}
                    />
                  ) : (
                    <view className="auth-avatar-fallback account-hero-avatar-fallback">
                      <text className="auth-avatar-fallback-text account-hero-avatar-fallback-text">
                        {getInitials(displayName)}
                      </text>
                    </view>
                  )}
                </view>

                <view className="profile-hero-info">
                  <view className="profile-name-row">
                    <text className="profile-name" text-maxline="1">
                      {displayName}
                    </text>
                    <view
                      className="profile-session-dot"
                      accessibility-element={true}
                      accessibility-label={t('pages.profile.sessionActiveShort')}
                    />
                  </view>
                  {!!usernameHandle && (
                    <text className="profile-handle" text-maxline="1">
                      {usernameHandle}
                    </text>
                  )}
                  <text className="profile-email" text-maxline="1">
                    {emailValue}
                  </text>
                </view>

                <view
                  className={
                    refreshing
                      ? 'profile-refresh-btn profile-refresh-btn--loading'
                      : 'profile-refresh-btn'
                  }
                  accessibility-element={true}
                  accessibility-label={t('pages.posts.refresh')}
                  accessibility-traits="button"
                  bindtap={() => {
                    'background only';
                    void handleRefreshProfile();
                  }}
                >
                  <NavIcon name="refresh" size={18} color={primaryIconColor} />
                </view>
              </view>

              {!!loadError && (
                <view className="status-banner status-banner--error">
                  <text className="status-banner-text status-banner-text--error">{loadError}</text>
                </view>
              )}
            </view>
          )}

          {auth.isLoggedIn && (
            <ProfileMyPostsSection
              myPosts={myPosts}
              myPostsLoading={myPostsLoading}
              myPostsError={myPostsError}
              myPostsExpanded={myPostsExpanded}
              showAllPosts={showAllPosts}
              onToggleExpanded={() => setMyPostsExpanded((prev) => !prev)}
              onToggleShowAll={() => setShowAllPosts((prev) => !prev)}
              onRetry={() => setMyPostsReloadTick((prev) => prev + 1)}
              onOpenPost={openPost}
              onEditPost={openEditPost}
              onDeletePost={handleOpenDeletePost}
            />
          )}

          <PreferencesCard />

          {auth.isLoggedIn && <ChatBubbleSettingsCard />}

          {auth.isLoggedIn && (
            <ProfileEcosystemSection
              cleanUsername={cleanUsername}
              hasPublicCv={hasPublicCv}
              onOpenExternalUrl={openExternalUrl}
            />
          )}

          <SystemSectionCard userId={auth.isLoggedIn ? String(userIdValue) : undefined} />

          {auth.isLoggedIn && (
            <view
              className={
                loggingOut
                  ? 'card-surface account-logout-card account-logout-card--disabled'
                  : 'card-surface account-logout-card'
              }
              accessibility-element={true}
              accessibility-label={
                loggingOut ? t('pages.profile.loggingOut') : t('pages.profile.logout')
              }
              accessibility-traits="button"
              bindtap={() => {
                'background only';
                void handleLogout();
              }}
            >
              <text className="account-logout-text" text-maxline="1">
                {loggingOut ? t('pages.profile.loggingOut') : t('pages.profile.logout')}
              </text>
            </view>
          )}
        </view>
      </scroll-view>

      <DeletePostSheet
        open={Boolean(pendingDeletePost)}
        postTitle={pendingDeleteTitle}
        deleting={deletingPost}
        error={deletePostError}
        onCancel={handleCancelDeletePost}
        onConfirm={() => {
          'background only';
          void handleConfirmDeletePost();
        }}
      />
    </>
  );
}
