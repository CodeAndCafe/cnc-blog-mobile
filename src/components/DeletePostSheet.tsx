import { useCallback, useEffect, useRef, useState } from '@lynx-js/react';

import { useApp } from '../store/AppContext';
import { NavIcon } from './NavIcons';
import './DeletePostSheet.scss';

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

export interface DeletePostSheetProps {
  open: boolean;
  postTitle: string;
  deleting: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DeletePostSheet({
  open,
  postTitle,
  deleting,
  error,
  onCancel,
  onConfirm,
}: DeletePostSheetProps) {
  if (__MAIN_THREAD__) return null;
  const { t, registerBackHandler } = useApp();

  const [dragOffsetY, setDragOffsetY] = useState<number>(0);
  const dragStartYRef = useRef<number | null>(null);
  const dragOffsetRef = useRef<number>(0);
  const deletingRef = useRef<boolean>(deleting);
  deletingRef.current = deleting;
  const onCancelRef = useRef<() => void>(onCancel);
  onCancelRef.current = onCancel;

  useEffect(() => {
    if (!open) {
      setDragOffsetY(0);
      dragStartYRef.current = null;
      dragOffsetRef.current = 0;
      return;
    }
    return registerBackHandler('delete-post-sheet', 45, () => {
      if (!deletingRef.current) {
        onCancelRef.current();
      }
      return true;
    });
  }, [open, registerBackHandler]);

  const handleDismiss = useCallback(() => {
    if (deleting) {
      return;
    }
    onCancel();
  }, [deleting, onCancel]);

  const handleConfirm = useCallback(() => {
    if (deleting) {
      return;
    }
    onConfirm();
  }, [deleting, onConfirm]);

  const handleGrabberTouchStart = useCallback(
    (e: TouchLikeEvent) => {
      if (deleting) {
        return;
      }
      const y = getTouchY(e);
      if (y !== null) {
        dragStartYRef.current = y;
        dragOffsetRef.current = 0;
        setDragOffsetY(0);
      }
    },
    [deleting],
  );

  const handleGrabberTouchMove = useCallback(
    (e: TouchLikeEvent) => {
      if (deleting || dragStartYRef.current === null) {
        return;
      }
      const y = getTouchY(e);
      if (y === null) {
        return;
      }
      const delta = Math.max(0, y - dragStartYRef.current);
      dragOffsetRef.current = delta;
      setDragOffsetY(delta);
    },
    [deleting],
  );

  const handleGrabberTouchEnd = useCallback(() => {
    const shouldDismiss = !deleting && dragOffsetRef.current > DISMISS_SWIPE_THRESHOLD_PX;
    dragStartYRef.current = null;
    dragOffsetRef.current = 0;
    setDragOffsetY(0);
    if (shouldDismiss) {
      onCancel();
    }
  }, [deleting, onCancel]);

  if (!open) {
    return null;
  }

  const trimmedTitle = postTitle.trim();
  const primaryIconColor = 'var(--color-01)';

  return (
    <view className="delete-post-sheet-overlay">
      <view
        className="delete-post-sheet-backdrop"
        accessibility-element={true}
        accessibility-label={t('common.cancel')}
        accessibility-traits="button"
        bindtap={handleDismiss}
      />

      <view
        className="delete-post-sheet-card"
        style={
          dragOffsetY > 0
            ? { transform: `translateY(${Math.min(dragOffsetY, 320)}px)` }
            : undefined
        }
        catchtap={() => {}}
      >
        <view
          className="delete-post-sheet-grabber-hit"
          bindtouchstart={handleGrabberTouchStart}
          bindtouchmove={handleGrabberTouchMove}
          bindtouchend={handleGrabberTouchEnd}
          bindtouchcancel={handleGrabberTouchEnd}
        >
          <view className="delete-post-sheet-grabber" />
        </view>

        <view className="delete-post-sheet-header">
          <view className="delete-post-sheet-header-lead">
            <view className="delete-post-sheet-icon-badge">
              <NavIcon name="trash" size={18} color="var(--danger-ink)" />
            </view>
            <text className="delete-post-sheet-title" text-maxline="1">
              {t('pages.deletePost.title')}
            </text>
          </view>

          <view
            className={
              deleting
                ? 'delete-post-sheet-close delete-post-sheet-btn--disabled'
                : 'delete-post-sheet-close'
            }
            accessibility-element={true}
            accessibility-label={t('header.close')}
            accessibility-traits="button"
            bindtap={handleDismiss}
          >
            <NavIcon name="close" size={18} color={primaryIconColor} />
          </view>
        </view>

        <view className="delete-post-sheet-content">
          <text className="delete-post-sheet-desc">{t('pages.deletePost.description')}</text>

          {!!trimmedTitle && (
            <view className="delete-post-sheet-target">
              <text className="delete-post-sheet-target-title" text-maxline="2">
                {trimmedTitle}
              </text>
            </view>
          )}

          <text className="delete-post-sheet-warning">{t('pages.deletePost.warningNote')}</text>

          {!!error && (
            <view className="status-banner status-banner--error">
              <text className="status-banner-text status-banner-text--error">{error}</text>
            </view>
          )}

          <view className="delete-post-sheet-actions">
            <view
              className={
                deleting
                  ? 'delete-post-sheet-cancel delete-post-sheet-btn--disabled'
                  : 'delete-post-sheet-cancel'
              }
              accessibility-element={true}
              accessibility-label={t('common.cancel')}
              accessibility-traits="button"
              bindtap={handleDismiss}
            >
              <text className="delete-post-sheet-cancel-text" text-maxline="1">
                {t('common.cancel')}
              </text>
            </view>

            <view
              className={
                deleting
                  ? 'delete-post-sheet-confirm delete-post-sheet-btn--disabled'
                  : 'delete-post-sheet-confirm'
              }
              accessibility-element={true}
              accessibility-label={
                deleting ? t('pages.deletePost.deleting') : t('pages.deletePost.confirmBtn')
              }
              accessibility-traits="button"
              bindtap={handleConfirm}
            >
              <NavIcon name="trash" size={15} color="#ffffff" />
              <text className="delete-post-sheet-confirm-text" text-maxline="1">
                {deleting ? t('pages.deletePost.deleting') : t('pages.deletePost.confirmBtn')}
              </text>
            </view>
          </view>
        </view>
      </view>
    </view>
  );
}
