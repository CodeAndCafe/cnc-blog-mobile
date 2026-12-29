import { useCallback, useEffect, useMemo, useRef, useState } from '@lynx-js/react';

import { resolveMediaUrl } from '../api/client';
import { useApp } from '../store/AppContext';
import { resolveLocalizedPost } from '../utils/postLocalization';
import {
  buildCanonicalPostUrl,
  buildMobileSharePlatforms,
  buildNativeSharePayload,
  buildPlatformIconDataUri,
  type MobileShareOption,
} from '../utils/socialShare';
import { BrandLogo } from './BrandLogo';
import { NavIcon } from './NavIcons';
import './ExternalShareSheet.scss';

const DISMISS_SWIPE_THRESHOLD_PX = 72;

interface TouchLikeEvent {
  touches?: Array<{ clientY?: number; pageY?: number }>;
  changedTouches?: Array<{ clientY?: number; pageY?: number }>;
  detail?: { y?: number };
}

function getTouchY(e: TouchLikeEvent): number | null {
  const firstTouch = e.touches?.[0] ?? e.changedTouches?.[0];
  if (typeof firstTouch?.clientY === 'number' && Number.isFinite(firstTouch.clientY)) {
    return firstTouch.clientY;
  }
  if (typeof firstTouch?.pageY === 'number' && Number.isFinite(firstTouch.pageY)) {
    return firstTouch.pageY;
  }
  if (typeof e.detail?.y === 'number' && Number.isFinite(e.detail.y)) {
    return e.detail.y;
  }
  return null;
}

export function ExternalShareSheet() {
  if (__MAIN_THREAD__) return null;
  const {
    t,
    locale,
    externalSharePost,
    closeExternalShare,
    openForwardPost,
    openExternalUrl,
    shareNative,
    copyTextToClipboard,
    registerBackHandler,
  } = useApp();

  const [copied, setCopied] = useState<boolean>(false);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [thumbError, setThumbError] = useState<boolean>(false);
  const [dragOffsetY, setDragOffsetY] = useState<number>(0);

  const dragStartYRef = useRef<number | null>(null);
  const dragOffsetRef = useRef<number>(0);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const post = externalSharePost;

  const clearCopyTimer = useCallback(() => {
    if (copyTimerRef.current !== null) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!post) {
      setDragOffsetY(0);
      dragStartYRef.current = null;
      dragOffsetRef.current = 0;
      setCopied(false);
      setFeedbackMessage(null);
      clearCopyTimer();
      return;
    }
    setThumbError(false);
    setCopied(false);
    setFeedbackMessage(null);
    return registerBackHandler('external-share-sheet', 32, () => {
      closeExternalShare();
      return true;
    });
  }, [post, registerBackHandler, closeExternalShare, clearCopyTimer]);

  useEffect(() => {
    return () => {
      clearCopyTimer();
    };
  }, [clearCopyTimer]);

  const localizedPost = useMemo(
    () => (post ? resolveLocalizedPost(post, locale) : null),
    [post, locale],
  );
  const canonicalUrl = useMemo(() => (post ? buildCanonicalPostUrl(post) : ''), [post]);
  const platforms = useMemo(
    () => (post ? buildMobileSharePlatforms(post, locale) : []),
    [post, locale],
  );

  const markCopiedFeedback = useCallback(
    (banner?: string) => {
      clearCopyTimer();
      setCopied(true);
      if (banner) {
        setFeedbackMessage(banner);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopied(false);
        setFeedbackMessage(null);
        copyTimerRef.current = null;
      }, 2400);
    },
    [clearCopyTimer],
  );

  const handleCopyLink = useCallback(async () => {
    if (!canonicalUrl) {
      return;
    }
    const ok = await copyTextToClipboard(canonicalUrl);
    if (ok) {
      markCopiedFeedback();
    }
  }, [canonicalUrl, copyTextToClipboard, markCopiedFeedback]);

  const handleNativeShare = useCallback(async () => {
    if (!post) {
      return;
    }
    const payload = buildNativeSharePayload(post, locale);
    const shared = await shareNative(payload);
    if (!shared) {
      const copiedOk = await copyTextToClipboard(payload.url);
      if (copiedOk) {
        markCopiedFeedback(t('share.copiedFallback'));
      }
    }
  }, [post, locale, shareNative, copyTextToClipboard, markCopiedFeedback, t]);

  const handleSelectPlatform = useCallback(
    (option: MobileShareOption) => {
      openExternalUrl(option.url);
    },
    [openExternalUrl],
  );

  const handleForwardInApp = useCallback(() => {
    if (!post) {
      return;
    }
    const target = post;
    closeExternalShare();
    openForwardPost(target);
  }, [post, closeExternalShare, openForwardPost]);

  const handleGrabberTouchStart = useCallback((e: TouchLikeEvent) => {
    const y = getTouchY(e);
    if (y !== null) {
      dragStartYRef.current = y;
      dragOffsetRef.current = 0;
      setDragOffsetY(0);
    }
  }, []);

  const handleGrabberTouchMove = useCallback((e: TouchLikeEvent) => {
    if (dragStartYRef.current === null) {
      return;
    }
    const y = getTouchY(e);
    if (y === null) {
      return;
    }
    const delta = Math.max(0, y - dragStartYRef.current);
    dragOffsetRef.current = delta;
    setDragOffsetY(delta);
  }, []);

  const handleGrabberTouchEnd = useCallback(() => {
    const shouldDismiss = dragOffsetRef.current > DISMISS_SWIPE_THRESHOLD_PX;
    dragStartYRef.current = null;
    dragOffsetRef.current = 0;
    setDragOffsetY(0);
    if (shouldDismiss) {
      closeExternalShare();
    }
  }, [closeExternalShare]);

  if (!post) {
    return null;
  }

  const resolvedThumb = resolveMediaUrl(post.image);
  const primaryIconColor = 'var(--color-01)';
  const mutedIconColor = 'var(--ink-muted)';

  return (
    <view className="external-share-sheet-overlay">
      <view
        className="external-share-sheet-backdrop"
        accessibility-element={true}
        accessibility-label={t('header.close')}
        accessibility-traits="button"
        bindtap={closeExternalShare}
      />

      <view
        className="external-share-sheet-card"
        style={
          dragOffsetY > 0
            ? { transform: `translateY(${Math.min(dragOffsetY, 320)}px)` }
            : undefined
        }
        catchtap={() => {}}
      >
        <view
          className="external-share-sheet-grabber-hit"
          bindtouchstart={handleGrabberTouchStart}
          bindtouchmove={handleGrabberTouchMove}
          bindtouchend={handleGrabberTouchEnd}
          bindtouchcancel={handleGrabberTouchEnd}
        >
          <view className="external-share-sheet-grabber" />
        </view>

        <view className="external-share-sheet-header">
          <view className="external-share-sheet-header-copy">
            <text className="external-share-sheet-title" text-maxline="1">
              {t('share.title')}
            </text>
            <text className="external-share-sheet-subtitle" text-maxline="1">
              {t('share.subtitle')}
            </text>
          </view>
          <view
            className="external-share-sheet-close"
            accessibility-element={true}
            accessibility-label={t('header.close')}
            accessibility-traits="button"
            bindtap={closeExternalShare}
          >
            <NavIcon name="close" size={18} color={primaryIconColor} />
          </view>
        </view>

        <scroll-view className="external-share-sheet-body" scroll-orientation="vertical">
          <view className="external-share-sheet-content">
            <view className="external-share-post-preview">
              {resolvedThumb && !thumbError ? (
                <image
                  className="external-share-post-thumb"
                  src={resolvedThumb}
                  mode="aspectFill"
                  binderror={() => setThumbError(true)}
                />
              ) : (
                <view className="external-share-post-thumb external-share-post-thumb--fallback">
                  <BrandLogo variant="badge" compact />
                </view>
              )}
              <view className="external-share-post-meta">
                <text className="external-share-post-title" text-maxline="2">
                  {localizedPost?.title || post.title}
                </text>
                {!!localizedPost?.description && (
                  <text className="external-share-post-desc" text-maxline="1">
                    {localizedPost.description}
                  </text>
                )}
                <text className="external-share-post-url" text-maxline="1">
                  {canonicalUrl}
                </text>
              </view>
            </view>

            <view
              className="external-share-native-cta"
              accessibility-element={true}
              accessibility-label={t('share.nativeShare')}
              accessibility-traits="button"
              bindtap={() => {
                void handleNativeShare();
              }}
            >
              <view className="external-share-native-cta-icon">
                <NavIcon name="share" size={18} color="#ffffff" />
              </view>
              <view className="external-share-native-cta-copy">
                <text className="external-share-native-cta-title" text-maxline="1">
                  {t('share.nativeShare')}
                </text>
                <text className="external-share-native-cta-sub" text-maxline="1">
                  {t('share.nativeShareHint')}
                </text>
              </view>
              <NavIcon name="chevron-right" size={16} color="#ffffff" />
            </view>

            <view className="external-share-link-row">
              <view className="external-share-link-box">
                <NavIcon name="link" size={15} color={mutedIconColor} />
                <text className="external-share-link-text" text-maxline="1">
                  {canonicalUrl}
                </text>
              </view>
              <view
                className={
                  copied
                    ? 'external-share-copy-btn external-share-copy-btn--copied'
                    : 'external-share-copy-btn'
                }
                accessibility-element={true}
                accessibility-label={copied ? t('share.copied') : t('share.copyLink')}
                accessibility-traits="button"
                bindtap={() => {
                  void handleCopyLink();
                }}
              >
                <NavIcon
                  name={copied ? 'check' : 'copy'}
                  size={15}
                  color={copied ? 'var(--success-ink)' : primaryIconColor}
                />
                <text
                  className={
                    copied
                      ? 'external-share-copy-text external-share-copy-text--copied'
                      : 'external-share-copy-text'
                  }
                  text-maxline="1"
                >
                  {copied ? t('share.copied') : t('share.copyLink')}
                </text>
              </view>
            </view>

            {!!feedbackMessage && (
              <view className="status-banner external-share-feedback-banner">
                <text className="status-banner-text">{feedbackMessage}</text>
              </view>
            )}

            <view className="external-share-section">
              <text className="external-share-section-label">{t('share.platformsLabel')}</text>
              <view className="external-share-grid">
                {platforms.map((option) => (
                  <view
                    key={option.id}
                    className="external-share-tile"
                    accessibility-element={true}
                    accessibility-label={option.label}
                    accessibility-traits="button"
                    bindtap={() => handleSelectPlatform(option)}
                  >
                    <view
                      className="external-share-tile-badge"
                      style={{ backgroundColor: option.accent }}
                    >
                      <image
                        className="external-share-tile-icon"
                        src={buildPlatformIconDataUri(option.id)}
                        mode="aspectFit"
                      />
                    </view>
                    <text className="external-share-tile-label" text-maxline="1">
                      {option.label}
                    </text>
                    <NavIcon name="external-link" size={13} color={mutedIconColor} />
                  </view>
                ))}
              </view>
            </view>

            <view
              className="external-share-forward-row"
              accessibility-element={true}
              accessibility-label={t('share.forwardInApp')}
              accessibility-traits="button"
              bindtap={handleForwardInApp}
            >
              <view className="external-share-forward-icon">
                <NavIcon name="send" size={16} color={primaryIconColor} />
              </view>
              <view className="external-share-forward-copy">
                <text className="external-share-forward-title" text-maxline="1">
                  {t('share.forwardInApp')}
                </text>
                <text className="external-share-forward-sub" text-maxline="1">
                  {t('share.forwardInAppHint')}
                </text>
              </view>
              <NavIcon name="chevron-right" size={16} color={mutedIconColor} />
            </view>
          </view>
        </scroll-view>
      </view>
    </view>
  );
}
