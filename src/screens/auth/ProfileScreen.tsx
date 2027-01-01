import { useCallback, useEffect, useRef, useState } from '@lynx-js/react';

import {
  ApiError,
  deletePost,
  getMyPosts,
  logoutAuth,
  resolveMediaUrl,
} from '../../api/client';
import { DeletePostSheet } from '../../components/DeletePostSheet';
import { NavIcon } from '../../components/NavIcons';
import { APP_DISPLAY_NAME, APP_VERSION_LABEL } from '../../lib/appVersion';
import { checkAppUpdate } from '../../lib/appUpdate';
import {
  readScreenScrollOffset,
  restoreScrollViewOffset,
  saveScreenScrollOffset,
} from '../../lib/homeFeedState';
import { usePullToRefresh } from '../../lib/usePullToRefresh';
import { useApp } from '../../store/AppContext';
import type { IPostItem } from '../../types/models';
import { resolveLocalizedPost } from '../../utils/postLocalization';
import {
  AccountDivider,
  AccountGroupCard,
  AccountListRow,
  AccountRowIcon,
  AccountScrollFrame,
  AccountSection,
  useSuppressSnowfallOnSurface,
} from './AccountPrimitives';
import {
  AccountPaletteSwatch,
  AppearanceLanguageSheet,
  useAppearanceSummary,
} from './AppearanceLanguageSheet';
import { ChatBubblesSheet, useChatBubbleState } from './ChatBubblesSheet';
import { MyPostsSheet } from './MyPostsSheet';
import {
  USER_ID_COPIED_DURATION_MS,
  WEB_SITE_BASE_URL,
  getInitials,
  isReservedUsername,
  localizeAuthError,
} from './authValidation';

export function ProfileScreen() {
  if (__MAIN_THREAD__) return null;
  useSuppressSnowfallOnSurface('account');

  const {
    t,
    locale,
    auth,
    navigateAuth,
    navigateReplace,
    openExternalUrl,
    openPost,
    openEditPost,
    openAbout,
    copyTextToClipboard,
    goBack,
    finishDeletePost,
    postsVersion,
  } = useApp();

  const appearanceSummary = useAppearanceSummary();
  const chatBubbleState = useChatBubbleState();

  const [refreshing, setRefreshing] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [avatarLoadError, setAvatarLoadError] = useState(false);

  const [myPosts, setMyPosts] = useState<IPostItem[]>([]);
  const [myPostsLoading, setMyPostsLoading] = useState(false);
  const [myPostsError, setMyPostsError] = useState(false);
  const [myPostsReloadTick, setMyPostsReloadTick] = useState(0);
  const [showAllPosts, setShowAllPosts] = useState(false);

  const [myPostsSheetOpen, setMyPostsSheetOpen] = useState(false);
  const [appearanceSheetOpen, setAppearanceSheetOpen] = useState(false);
  const [bubblesSheetOpen, setBubblesSheetOpen] = useState(false);

  const [pendingDeletePost, setPendingDeletePost] = useState<IPostItem | null>(null);
  const [deletingPost, setDeletingPost] = useState(false);
  const [deletePostError, setDeletePostError] = useState<string | null>(null);

  const [userIdCopied, setUserIdCopied] = useState(false);
  const copyResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);
  const autoFetchedTokenRef = useRef<string | null>(null);

  const rawAvatarUrl = auth.user?.avatarImageUrl?.trim() || '';
  const profileAvatarUrl = resolveMediaUrl(rawAvatarUrl);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (copyResetTimerRef.current !== null) {
        clearTimeout(copyResetTimerRef.current);
        copyResetTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [profileAvatarUrl]);

  const hasUserAvatar = Boolean(auth.user?.avatarImageUrl);
  const { refreshProfile } = auth;

  useEffect(() => {
    if (!auth.isLoggedIn || !auth.token) {
      autoFetchedTokenRef.current = null;
      return;
    }
    if (hasUserAvatar || autoFetchedTokenRef.current === auth.token) {
      return;
    }
    autoFetchedTokenRef.current = auth.token;
    setRefreshing(true);
    setLoadError('');
    refreshProfile()
      .catch(() => {
        if (isMountedRef.current) {
          setLoadError(t('pages.profile.loadError'));
        }
      })
      .finally(() => {
        if (isMountedRef.current) {
          setRefreshing(false);
        }
      });
  }, [auth.isLoggedIn, auth.token, hasUserAvatar, refreshProfile, t]);

  useEffect(() => {
    if (!auth.isLoggedIn || !auth.token) {
      setMyPosts([]);
      setMyPostsLoading(false);
      setMyPostsError(false);
      setMyPostsSheetOpen(false);
      setBubblesSheetOpen(false);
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

  const userIdValue = auth.user?.id || auth.userId || '-';

  useEffect(() => {
    setUserIdCopied(false);
    if (copyResetTimerRef.current !== null) {
      clearTimeout(copyResetTimerRef.current);
      copyResetTimerRef.current = null;
    }
  }, [userIdValue]);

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

  const profilePullToRefresh = usePullToRefresh({
    onRefresh: () => {
      'background only';
      void handleRefreshProfile();
    },
    disabled: refreshing || !auth.isLoggedIn,
    onScrollTopChange: (scrollTop) => {
      'background only';
      saveScreenScrollOffset('profile', scrollTop, goBack);
    },
  });

  useEffect(() => {
    'background only';
    const saved = readScreenScrollOffset('profile', goBack);
    if (saved > 0) {
      restoreScrollViewOffset('profile-screen-scroll', saved);
    }
  }, [goBack]);

  const handleCopyUserId = useCallback(async () => {
    'background only';
    const rawId = String(userIdValue ?? '').trim();
    if (!rawId || rawId === '-') {
      return;
    }
    try {
      await copyTextToClipboard(rawId);
    } catch {
      // Non-fatal in restricted clipboard environments.
    }
    if (!isMountedRef.current) {
      return;
    }
    setUserIdCopied(true);
    if (copyResetTimerRef.current !== null) {
      clearTimeout(copyResetTimerRef.current);
    }
    copyResetTimerRef.current = setTimeout(() => {
      if (isMountedRef.current) {
        setUserIdCopied(false);
      }
      copyResetTimerRef.current = null;
    }, USER_ID_COPIED_DURATION_MS);
  }, [copyTextToClipboard, userIdValue]);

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
    const allRefs = [target.slug, target.id, target._id];
    setDeletingPost(true);
    setDeletePostError(null);
    try {
      const deletedRes = await deletePost(postRef, auth.token, { previousRefs: allRefs });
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
      finishDeletePost([deletedRes.slug, deletedRes.postId, ...allRefs], {
        navigateHome: false,
      });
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
  }, [pendingDeletePost, deletingPost, auth.token, finishDeletePost, t]);

  const cleanUsername = auth.user?.username?.trim() || '';
  const hasPublicCv = Boolean(cleanUsername && !isReservedUsername(cleanUsername));
  const displayName =
    auth.user?.fullName?.trim() ||
    cleanUsername ||
    (auth.userId !== null ? auth.userId : t('common.anonymous'));
  const usernameHandle = cleanUsername ? `@${cleanUsername}` : '';
  const emailValue = auth.user?.email?.trim() || '-';
  const formattedUserId = String(userIdValue);
  const myPostsCountLabel =
    myPostsLoading && myPosts.length === 0 ? '...' : String(myPosts.length);

  const pendingDeleteTitle = pendingDeletePost
    ? resolveLocalizedPost(pendingDeletePost, locale).title || pendingDeletePost.title
    : '';

  const mutedIconColor = 'var(--ink-muted)';

  return (
    <>
      <AccountScrollFrame
        scrollId="profile-screen-scroll"
        bindscroll={profilePullToRefresh.handleScroll}
        bindtouchstart={profilePullToRefresh.handleTouchStart}
        bindtouchmove={profilePullToRefresh.handleTouchMove}
        bindtouchend={profilePullToRefresh.handleTouchEnd}
        bindtouchcancel={profilePullToRefresh.handleTouchCancel}
      >
        <view className="screen-container auth-screen auth-screen--centered account-screen account-hub profile-screen">
          {(profilePullToRefresh.pullDistancePx > 12 || refreshing) && auth.isLoggedIn && (
            <view className="pull-refresh-pill">
              <NavIcon name="refresh" size={14} color="var(--color-01)" />
              <text className="pull-refresh-pill-text">
                {refreshing
                  ? t('common.refreshing')
                  : profilePullToRefresh.pullReady
                    ? t('common.releaseToRefresh')
                    : t('common.pullToRefresh')}
              </text>
            </view>
          )}

          {!auth.isLoggedIn ? (
            <>
              <view className="card-surface auth-card">
                <view className="auth-brand-header">
                  <text className="auth-card-title">{t('pages.profile.notSignedIn')}</text>
                  <text className="auth-card-subtitle">{t('pages.profile.signInPrompt')}</text>
                </view>

                <view className="auth-action-stack">
                  <view
                    className="btn-primary"
                    accessibility-element={true}
                    accessibility-label={t('common.signIn')}
                    accessibility-traits="button"
                    bindtap={() => {
                      'background only';
                      navigateAuth('login');
                    }}
                  >
                    <text className="btn-primary-text">{t('common.signIn')}</text>
                  </view>
                  <view
                    className="btn-outline"
                    accessibility-element={true}
                    accessibility-label={t('pages.register.submitBtn')}
                    accessibility-traits="button"
                    bindtap={() => {
                      'background only';
                      navigateAuth('register');
                    }}
                  >
                    <text className="btn-outline-text">{t('pages.register.submitBtn')}</text>
                  </view>
                </view>
              </view>

              <AccountGroupCard className="auth-guest-utility-card">
                <AccountListRow
                  className="account-palette-row"
                  leading={<AccountPaletteSwatch />}
                  title={t('pages.profile.sectionPreferences')}
                  subtitle={appearanceSummary.compactSummaryText}
                  trailing={<NavIcon name="chevron-right" size={16} color={mutedIconColor} />}
                  onTap={() => {
                    'background only';
                    setAppearanceSheetOpen(true);
                  }}
                />
                <AccountDivider />
                <AccountListRow
                  leading={<AccountRowIcon name="info" />}
                  title={t('pages.profile.systemAbout')}
                  trailing={<NavIcon name="chevron-right" size={16} color={mutedIconColor} />}
                  onTap={() => {
                    'background only';
                    openAbout();
                  }}
                />
                <AccountDivider />
                <AccountListRow
                  leading={<AccountRowIcon name="monitor" />}
                  title={t('pages.profile.appVersion')}
                  subtitle={`${APP_DISPLAY_NAME} ${APP_VERSION_LABEL}`}
                  trailing={
                    <text className="account-row-action-text">{t('pages.profile.checkUpdate')}</text>
                  }
                  onTap={() => {
                    'background only';
                    checkAppUpdate();
                  }}
                />
              </AccountGroupCard>
            </>
          ) : (
            <>
              {/* Layer 1: Compact Identity Hero */}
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
                </view>

                {!!loadError && (
                  <view className="status-banner status-banner--error">
                    <text className="status-banner-text status-banner-text--error">
                      {loadError}
                    </text>
                  </view>
                )}
              </view>

              {/* Layer 2: Workspace & Ecosystem */}
              <AccountSection label={t('pages.profile.webEcosystemTitle')}>
                <AccountGroupCard>
                  <AccountListRow
                    leading={<AccountRowIcon name="write" accent />}
                    title={t('pages.profile.myPostsTitle')}
                    trailing={
                      <view className="account-row-trailing">
                        <view className="profile-posts-count-pill">
                          <text className="profile-posts-count-text" text-maxline="1">
                            {myPostsCountLabel}
                          </text>
                        </view>
                        <NavIcon name="chevron-right" size={16} color={mutedIconColor} />
                      </view>
                    }
                    accessibilityLabel={`${t('pages.profile.myPostsTitle')} (${t('pages.profile.postsCount', { count: myPosts.length })})`}
                    onTap={() => {
                      'background only';
                      setMyPostsSheetOpen(true);
                    }}
                  />

                  {hasPublicCv && (
                    <>
                      <AccountDivider />
                      <AccountListRow
                        leading={<AccountRowIcon name="account" />}
                        title={t('pages.profile.openMyCv')}
                        trailing={<NavIcon name="external-link" size={15} color={mutedIconColor} />}
                        onTap={() => {
                          'background only';
                          openExternalUrl(
                            `${WEB_SITE_BASE_URL}/${encodeURIComponent(cleanUsername)}`,
                          );
                        }}
                      />
                    </>
                  )}

                  <AccountDivider />
                  <AccountListRow
                    leading={<AccountRowIcon name="edit" />}
                    title={t('pages.profile.openCvStudio')}
                    trailing={<NavIcon name="external-link" size={15} color={mutedIconColor} />}
                    onTap={() => {
                      'background only';
                      openExternalUrl(`${WEB_SITE_BASE_URL}/cv-studio`);
                    }}
                  />

                  <AccountDivider />
                  <AccountListRow
                    leading={<AccountRowIcon name="globe" />}
                    title={t('pages.profile.openInterviews')}
                    trailing={<NavIcon name="external-link" size={15} color={mutedIconColor} />}
                    onTap={() => {
                      'background only';
                      openExternalUrl(`${WEB_SITE_BASE_URL}/interviews`);
                    }}
                  />
                </AccountGroupCard>
              </AccountSection>

              {/* Layer 3: Settings & System */}
              <AccountSection label={t('pages.profile.sectionSystem')}>
                <AccountGroupCard>
                  <AccountListRow
                    className="account-palette-row"
                    leading={<AccountPaletteSwatch />}
                    title={t('pages.profile.sectionPreferences')}
                    subtitle={appearanceSummary.summaryText}
                    trailing={<NavIcon name="chevron-right" size={16} color={mutedIconColor} />}
                    accessibilityLabel={`${t('pages.profile.sectionPreferences')}: ${appearanceSummary.summaryText}`}
                    onTap={() => {
                      'background only';
                      setAppearanceSheetOpen(true);
                    }}
                  />

                  {chatBubbleState && (
                    <>
                      {/* Only while something is wrong: without this permission Android hides
                          every message and call, with or without bubbles. */}
                      {chatBubbleState.notificationsBlocked && (
                        <>
                          <AccountDivider />
                          <AccountListRow
                            leading={<AccountRowIcon name="bell" size={17} accent />}
                            title={t('pages.profile.notificationsTitle')}
                            subtitle={t('pages.profile.notificationsOff')}
                            trailing={
                              <text className="account-row-action-text">
                                {t('pages.profile.notificationsEnable')}
                              </text>
                            }
                            onTap={() => {
                              'background only';
                              void chatBubbleState.requestNativeNotificationPermission();
                            }}
                          />
                        </>
                      )}
                      <AccountDivider />
                      {chatBubbleState.isSupported ? (
                        <AccountListRow
                          className="profile-bubble-card profile-bubble-summary-row"
                          leading={<AccountRowIcon name="bubble" size={17} accent />}
                          title={t('chatBubble.settingsTitle')}
                          subtitleNode={
                            <view className="profile-bubble-status-row">
                              <view
                                className={
                                  chatBubbleState.isActive || chatBubbleState.isReady
                                    ? 'profile-bubble-status-pill profile-bubble-status-pill--ready'
                                    : 'profile-bubble-status-pill profile-bubble-status-pill--warn'
                                }
                              >
                                <view
                                  className={
                                    chatBubbleState.isActive || chatBubbleState.isReady
                                      ? 'profile-bubble-status-dot profile-bubble-status-dot--ready'
                                      : 'profile-bubble-status-dot profile-bubble-status-dot--warn'
                                  }
                                />
                                <text
                                  className={
                                    chatBubbleState.isActive || chatBubbleState.isReady
                                      ? 'profile-bubble-status-text profile-bubble-status-text--ready'
                                      : 'profile-bubble-status-text profile-bubble-status-text--warn'
                                  }
                                  text-maxline="1"
                                >
                                  {chatBubbleState.summaryPillLabel}
                                </text>
                              </view>
                            </view>
                          }
                          trailing={<NavIcon name="chevron-right" size={16} color={mutedIconColor} />}
                          onTap={() => {
                            'background only';
                            setBubblesSheetOpen(true);
                          }}
                        />
                      ) : (
                        <AccountListRow
                          className="profile-bubble-card profile-bubble-summary-row"
                          leading={<AccountRowIcon name="bubble" size={17} />}
                          title={t('chatBubble.settingsTitle')}
                          subtitleNode={
                            <view className="profile-bubble-notice-pill">
                              <text className="profile-bubble-notice-text" text-maxline="1">
                                {t('chatBubble.androidOnlyNotice')}
                              </text>
                            </view>
                          }
                          staticRow
                        />
                      )}
                    </>
                  )}

                  <AccountDivider />
                  <AccountListRow
                    leading={<AccountRowIcon name="info" />}
                    title={t('pages.profile.systemAbout')}
                    subtitle={t('pages.profile.systemAboutDesc')}
                    trailing={<NavIcon name="chevron-right" size={16} color={mutedIconColor} />}
                    onTap={() => {
                      'background only';
                      openAbout();
                    }}
                  />

                  <AccountDivider />
                  <AccountListRow
                    className="account-userid-row"
                    leading={<AccountRowIcon hashGlyph />}
                    title={t('pages.profile.userId')}
                    subtitleNode={
                      <text
                        className={
                          userIdCopied
                            ? 'account-userid-value account-userid-value--copied'
                            : 'account-userid-value'
                        }
                        text-maxline="1"
                      >
                        {userIdCopied ? t('pages.profile.userIdCopied') : formattedUserId}
                      </text>
                    }
                    trailing={
                      <NavIcon
                        name={userIdCopied ? 'check' : 'copy'}
                        size={15}
                        color={userIdCopied ? 'var(--success-ink)' : mutedIconColor}
                      />
                    }
                    accessibilityLabel={`${t('pages.profile.userId')}: ${formattedUserId}`}
                    onTap={() => {
                      'background only';
                      void handleCopyUserId();
                    }}
                  />

                  <AccountDivider />
                  <AccountListRow
                    leading={<AccountRowIcon name="monitor" />}
                    title={t('pages.profile.appVersion')}
                    subtitle={`${APP_DISPLAY_NAME} ${APP_VERSION_LABEL}`}
                    trailing={
                      <text className="account-row-action-text">{t('pages.profile.checkUpdate')}</text>
                    }
                    onTap={() => {
                      'background only';
                      checkAppUpdate();
                    }}
                  />
                </AccountGroupCard>
              </AccountSection>

              {/* Layer 4: Compact Sign Out */}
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
            </>
          )}
        </view>
      </AccountScrollFrame>

      {auth.isLoggedIn && (
        <MyPostsSheet
          open={myPostsSheetOpen}
          onClose={() => setMyPostsSheetOpen(false)}
          myPosts={myPosts}
          myPostsLoading={myPostsLoading}
          myPostsError={myPostsError}
          showAllPosts={showAllPosts}
          onToggleShowAll={() => setShowAllPosts((prev) => !prev)}
          onRetry={() => setMyPostsReloadTick((prev) => prev + 1)}
          onOpenPost={openPost}
          onEditPost={openEditPost}
          onDeletePost={handleOpenDeletePost}
        />
      )}

      <AppearanceLanguageSheet
        open={appearanceSheetOpen}
        onClose={() => setAppearanceSheetOpen(false)}
      />

      {auth.isLoggedIn && (
        <ChatBubblesSheet
          open={bubblesSheetOpen}
          onClose={() => setBubblesSheetOpen(false)}
        />
      )}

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
