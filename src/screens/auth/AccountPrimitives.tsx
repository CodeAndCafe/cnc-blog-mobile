import { useCallback, useEffect, useRef, useState, type ReactNode } from '@lynx-js/react';

import { getNativeModulesRuntime } from '../../api/client';
import { NavIcon, type NavIconName } from '../../components/NavIcons';
import type { PullToRefreshEventLike } from '../../lib/usePullToRefresh';
import { useApp } from '../../store/AppContext';

const SHEET_DISMISS_SWIPE_THRESHOLD_PX = 72;

let activeSnowfallSuppressionCount = 0;

function emitSnowfallSuppressed(suppressed: boolean, surface: 'account' | 'auth'): void {
  'background only';
  try {
    const bridge = getNativeModulesRuntime()?.bridge;
    if (bridge && typeof bridge.call === 'function') {
      bridge.call('surface.setSnowfallSuppressed', { suppressed, surface }, () => {});
    }
  } catch {
    // Non-fatal when host bridge is unavailable.
  }
}

export function useSuppressSnowfallOnSurface(surface: 'account' | 'auth'): void {
  useEffect(() => {
    activeSnowfallSuppressionCount += 1;
    emitSnowfallSuppressed(true, surface);
    return () => {
      activeSnowfallSuppressionCount = Math.max(0, activeSnowfallSuppressionCount - 1);
      if (activeSnowfallSuppressionCount === 0) {
        emitSnowfallSuppressed(false, surface);
      }
    };
  }, [surface]);
}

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

export interface AccountScrollFrameProps {
  scrollId?: string;
  bindscroll?: (evt?: { detail?: { scrollTop?: number } }) => void;
  bindtouchstart?: (evt?: PullToRefreshEventLike) => void;
  bindtouchmove?: (evt?: PullToRefreshEventLike) => void;
  bindtouchend?: () => void;
  bindtouchcancel?: () => void;
  children: ReactNode;
}

export function AccountScrollFrame({
  scrollId,
  bindscroll,
  bindtouchstart,
  bindtouchmove,
  bindtouchend,
  bindtouchcancel,
  children,
}: AccountScrollFrameProps) {
  if (__MAIN_THREAD__) return null;
  return (
    <view className="account-scroll-frame">
      <scroll-view
        id={scrollId}
        className="screen-scroll"
        scroll-orientation="vertical"
        bindscroll={bindscroll}
        bindtouchstart={bindtouchstart}
        bindtouchmove={bindtouchmove}
        bindtouchend={bindtouchend}
        bindtouchcancel={bindtouchcancel}
      >
        {children}
      </scroll-view>
      <view className="account-scroll-fade account-scroll-fade--top" />
      <view className="account-scroll-fade account-scroll-fade--bottom" />
    </view>
  );
}

export interface AccountSectionProps {
  label?: string;
  children: ReactNode;
}

export function AccountSection({ label, children }: AccountSectionProps) {
  if (__MAIN_THREAD__) return null;
  return (
    <view className="account-section">
      {!!label && <text className="account-section-label">{label}</text>}
      {children}
    </view>
  );
}

export interface AccountGroupCardProps {
  className?: string;
  children: ReactNode;
}

export function AccountGroupCard({ className, children }: AccountGroupCardProps) {
  if (__MAIN_THREAD__) return null;
  const fullClass = className
    ? `card-surface account-group-card ${className}`
    : 'card-surface account-group-card';
  return <view className={fullClass}>{children}</view>;
}

export interface AccountDividerProps {
  variant?: 'inset' | 'full';
}

export function AccountDivider({ variant = 'inset' }: AccountDividerProps) {
  if (__MAIN_THREAD__) return null;
  return (
    <view
      className={
        variant === 'full' ? 'account-row-divider account-row-divider--full' : 'account-row-divider'
      }
    />
  );
}

export interface AccountRowIconProps {
  name?: NavIconName;
  size?: number;
  color?: string;
  accent?: boolean;
  hashGlyph?: boolean;
}

export function AccountRowIcon({
  name,
  size = 16,
  color,
  accent = false,
  hashGlyph = false,
}: AccountRowIconProps) {
  if (__MAIN_THREAD__) return null;
  const resolvedColor = color ?? (accent ? 'var(--accent-ink)' : 'var(--color-01)');
  return (
    <view className={accent ? 'account-row-icon account-row-icon--accent' : 'account-row-icon'}>
      {hashGlyph ? (
        <text className="account-row-icon-hash">#</text>
      ) : name ? (
        <NavIcon name={name} size={size} color={resolvedColor} />
      ) : null}
    </view>
  );
}

export interface AccountSwitchProps {
  checked: boolean;
  className?: string;
}

export function AccountSwitch({ checked, className }: AccountSwitchProps) {
  if (__MAIN_THREAD__) return null;
  const baseClass = checked ? 'account-switch account-switch--on' : 'account-switch';
  const fullClass = className ? `${baseClass} ${className}` : baseClass;
  return (
    <view className={fullClass}>
      <view
        className={
          checked ? 'account-switch-thumb account-switch-thumb--on' : 'account-switch-thumb'
        }
      />
    </view>
  );
}

export interface AccountListRowProps {
  leading: ReactNode;
  title: string;
  titleMaxLines?: 1 | 2;
  subtitle?: string;
  subtitleNode?: ReactNode;
  trailing?: ReactNode;
  staticRow?: boolean;
  className?: string;
  accessibilityLabel?: string;
  accessibilityTraits?: 'button' | 'selected' | 'none' | 'link' | 'text' | 'header' | 'disabled';
  onTap?: () => void;
}

export function AccountListRow({
  leading,
  title,
  titleMaxLines = 1,
  subtitle,
  subtitleNode,
  trailing,
  staticRow = false,
  className,
  accessibilityLabel,
  accessibilityTraits,
  onTap,
}: AccountListRowProps) {
  if (__MAIN_THREAD__) return null;
  const classes = ['account-list-row'];
  if (staticRow || !onTap) {
    classes.push('account-list-row--static');
  }
  if (className) {
    classes.push(className);
  }

  return (
    <view
      className={classes.join(' ')}
      accessibility-element={Boolean(onTap)}
      accessibility-label={onTap ? (accessibilityLabel ?? title) : undefined}
      accessibility-traits={onTap ? (accessibilityTraits ?? 'button') : undefined}
      bindtap={onTap}
    >
      {leading}
      <view className="account-row-content">
        <text
          className={
            titleMaxLines === 1 ? 'account-row-title account-row-title--single' : 'account-row-title'
          }
          text-maxline={String(titleMaxLines)}
        >
          {title}
        </text>
        {subtitleNode ??
          (subtitle ? (
            <text className="account-row-subtitle account-row-subtitle--single" text-maxline="1">
              {subtitle}
            </text>
          ) : null)}
      </view>
      {trailing}
    </view>
  );
}

export interface AccountSheetProps {
  open: boolean;
  title: string;
  subtitle?: string;
  backId: string;
  backPriority?: number;
  headerExtra?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}

export function AccountSheet({
  open,
  title,
  subtitle,
  backId,
  backPriority = 40,
  headerExtra,
  onClose,
  children,
}: AccountSheetProps) {
  if (__MAIN_THREAD__) return null;
  const { t, registerBackHandler } = useApp();

  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragStartYRef = useRef<number | null>(null);
  const dragOffsetRef = useRef(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) {
      setDragOffsetY(0);
      dragStartYRef.current = null;
      dragOffsetRef.current = 0;
      return;
    }
    return registerBackHandler(backId, backPriority, () => {
      onCloseRef.current();
      return true;
    });
  }, [open, backId, backPriority, registerBackHandler]);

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
    const shouldDismiss = dragOffsetRef.current > SHEET_DISMISS_SWIPE_THRESHOLD_PX;
    dragStartYRef.current = null;
    dragOffsetRef.current = 0;
    setDragOffsetY(0);
    if (shouldDismiss) {
      onCloseRef.current();
    }
  }, []);

  if (!open) {
    return null;
  }

  return (
    <view className="account-sheet-overlay">
      <view
        className="account-sheet-backdrop"
        accessibility-element={true}
        accessibility-label={t('common.close')}
        accessibility-traits="button"
        bindtap={() => {
          'background only';
          onClose();
        }}
      />

      <view
        className="account-sheet-card"
        style={
          dragOffsetY > 0
            ? { transform: `translateY(${Math.min(dragOffsetY, 320)}px)` }
            : undefined
        }
        catchtap={() => {}}
      >
        <view
          className="account-sheet-grabber-hit"
          bindtouchstart={handleGrabberTouchStart}
          bindtouchmove={handleGrabberTouchMove}
          bindtouchend={handleGrabberTouchEnd}
          bindtouchcancel={handleGrabberTouchEnd}
        >
          <view className="account-sheet-grabber" />
        </view>

        <view className="account-sheet-header">
          <view className="account-sheet-header-text">
            <text className="account-sheet-title" text-maxline="1">
              {title}
            </text>
            {!!subtitle && (
              <text className="account-sheet-subtitle" text-maxline="1">
                {subtitle}
              </text>
            )}
          </view>

          {headerExtra}

          <view
            className="account-sheet-close"
            accessibility-element={true}
            accessibility-label={t('common.close')}
            accessibility-traits="button"
            bindtap={() => {
              'background only';
              onClose();
            }}
          >
            <NavIcon name="close" size={18} color="var(--color-01)" />
          </view>
        </view>

        <AccountDivider variant="full" />

        <scroll-view className="account-sheet-body" scroll-orientation="vertical">
          <view className="account-sheet-body-inner">{children}</view>
        </scroll-view>
      </view>
    </view>
  );
}
