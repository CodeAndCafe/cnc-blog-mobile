import { useMemo } from '@lynx-js/react';

import { resolveMediaUrl } from '../../api/client';
import { CategoryTag } from '../../components/CategoryTag';
import { NavIcon } from '../../components/NavIcons';
import { useApp } from '../../store/AppContext';
import type { IPostItem } from '../../types/models';
import { getMobileAvatarImageSources } from '../../utils/imageOpt';
import {
  POST_LOCALE_SHORT_LABELS,
  type LocalizedPostContent,
} from '../../utils/postLocalization';
import { formatPostDate, getAuthorInitials } from '../../utils/time';

export interface PostHeaderProps {
  post: IPostItem;
  slugOrTitle: string;
  localizedPost: LocalizedPostContent;
  isPostOwner: boolean;
  dmSubmitting: boolean;
  fallbackAvatars: Record<string, boolean>;
  failedAvatars: Record<string, boolean>;
  onAvatarError: (avatarKey: string, isOptimized?: boolean) => void;
  onEditPost: () => void;
  onOpenDeleteSheet: () => void;
  onExternalShare: () => void;
  onDmAuthor: () => void;
}

export function PostHeader({
  post,
  slugOrTitle,
  localizedPost,
  isPostOwner,
  dmSubmitting,
  fallbackAvatars,
  failedAvatars,
  onAvatarError,
  onEditPost,
  onOpenDeleteSheet,
  onExternalShare,
  onDmAuthor,
}: PostHeaderProps) {
  if (__MAIN_THREAD__) return null;
  const { t, locale, setLocale } = useApp();

  const primaryIconColor = 'var(--color-01)';
  const showLocaleSwitcher = localizedPost.availableLocales.length > 1;
  const formattedDate = formatPostDate(post.createdAt, locale, false);
  const wasPostUpdated = useMemo(() => {
    if (!post.createdAt || !post.updatedAt || post.createdAt === post.updatedAt) {
      return false;
    }
    const createdMs = Date.parse(post.createdAt);
    const updatedMs = Date.parse(post.updatedAt);
    return (
      Number.isFinite(createdMs) && Number.isFinite(updatedMs) && updatedMs - createdMs > 60_000
    );
  }, [post.createdAt, post.updatedAt]);
  const formattedUpdatedDate =
    wasPostUpdated && post.updatedAt ? formatPostDate(post.updatedAt, locale, false) : '';

  const postAuthorDisplay =
    post.authorProfile?.fullName?.trim() ||
    post.authorProfile?.username?.trim() ||
    post.author?.trim() ||
    '';
  const postAuthorAvatar = resolveMediaUrl(post.authorProfile?.avatarUrl);
  const postAuthorAvatarSources = getMobileAvatarImageSources(postAuthorAvatar, 24);
  const postAuthorInitials = getAuthorInitials(
    post.authorProfile?.fullName || postAuthorDisplay,
    post.authorProfile?.username,
  );
  const postAuthorAvatarKey = `post-author-${post.id || 'current'}-${postAuthorAvatar}`;
  const effectivePostAuthorAvatar = fallbackAvatars[postAuthorAvatarKey]
    ? postAuthorAvatarSources.fallbackSrc
    : postAuthorAvatarSources.src;
  const showPostAuthorAvatar =
    Boolean(effectivePostAuthorAvatar) && !failedAvatars[postAuthorAvatarKey];
  const postAuthorHandle = post.authorProfile?.username ? `@${post.authorProfile.username}` : '';

  return (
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
                  binderror={() => {
                    'background only';
                    onAvatarError(postAuthorAvatarKey, postAuthorAvatarSources.isOptimized);
                  }}
                />
              ) : (
                <view className="post-detail-author-avatar post-detail-author-avatar--fallback">
                  <text className="post-detail-author-avatar-text">{postAuthorInitials}</text>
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
                    bindtap={() => {
                      'background only';
                      setLocale(loc);
                    }}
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
            bindtap={onEditPost}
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
            bindtap={onOpenDeleteSheet}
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
          bindtap={onExternalShare}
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
              'background only';
              onDmAuthor();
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
  );
}
