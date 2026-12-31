import { memo, useEffect, useState } from '@lynx-js/react';

import { getLynxRuntime } from '../api/client';
import {
  useAuth,
  useChatUnreadCount,
  useNavigation,
  useThemeLocale,
} from '../store/AppContext';
import type { TabKey } from '../types/models';
import { NavIcon } from './NavIcons';
import './BottomTabBar.scss';

interface TabItemConfig {
  key: TabKey;
  labelKey: string;
}

const TAB_ITEMS: readonly TabItemConfig[] = [
  { key: 'home', labelKey: 'tabs.home' },
  { key: 'chat', labelKey: 'tabs.chat' },
  { key: 'write', labelKey: 'tabs.write' },
  { key: 'account', labelKey: 'tabs.account' },
];

function extractImeVisibleFlag(raw: unknown): boolean | null {
  const payload = Array.isArray(raw) ? raw[0] : raw;
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;
  if (typeof obj.imeVisible === 'boolean') return obj.imeVisible;
  if (typeof obj.visible === 'boolean') return obj.visible;
  return null;
}

function useSoftKeyboardOpen(): boolean {
  const [open, setOpen] = useState<boolean>(false);

  useEffect(() => {
    'background only';
    const cleanups: Array<() => void> = [];
    const applyVisible = (next: boolean | null) => {
      if (next === null) return;
      setOpen((prev) => (prev === next ? prev : next));
    };

    try {
      const rt = getLynxRuntime() as
        | {
            getJSModule?: (name: string) => {
              addListener?: (event: string, fn: (...args: unknown[]) => void) => void;
              removeListener?: (event: string, fn: (...args: unknown[]) => void) => void;
            };
          }
        | undefined;
      const emitter = rt?.getJSModule?.('GlobalEventEmitter');
      if (emitter && typeof emitter.addListener === 'function') {
        const onIme = (...args: unknown[]) => applyVisible(extractImeVisibleFlag(args[0]));
        const onMetrics = (...args: unknown[]) => applyVisible(extractImeVisibleFlag(args[0]));
        emitter.addListener('imeInsetsChanged', onIme);
        emitter.addListener('keyboardMetricsChanged', onMetrics);
        cleanups.push(() => {
          emitter.removeListener?.('imeInsetsChanged', onIme);
          emitter.removeListener?.('keyboardMetricsChanged', onMetrics);
        });
      }
    } catch {
      // Ignore when GlobalEventEmitter is unavailable.
    }

    try {
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        const onWindowMetrics = (evt: Event) => {
          applyVisible(extractImeVisibleFlag((evt as CustomEvent<unknown>).detail));
        };
        window.addEventListener('cnc-keyboard-metrics', onWindowMetrics);
        cleanups.push(() => {
          window.removeEventListener('cnc-keyboard-metrics', onWindowMetrics);
        });
      }
    } catch {
      // Ignore in worker-only runtimes.
    }

    return () => {
      for (const cleanup of cleanups) {
        try {
          cleanup();
        } catch {
          // Ignore cleanup errors.
        }
      }
    };
  }, []);

  return open;
}

export const BottomTabBar = memo(function BottomTabBar() {
  const { t } = useThemeLocale();
  const auth = useAuth();
  const { activeTab, navigateTab } = useNavigation();
  const totalUnreadChat = useChatUnreadCount();
  const keyboardOpen = useSoftKeyboardOpen();

  // Hide floating glass tab bar while Android soft keyboard is open so it never
  // jumps into the middle of the screen or triggers blur recomposition during IME slide.
  if (keyboardOpen) {
    return null;
  }

  const showChatBadge = auth.isLoggedIn && totalUnreadChat > 0;
  const unreadChatLabel = totalUnreadChat > 99 ? '99+' : String(totalUnreadChat);

  const activeColor = 'var(--color-01)';
  const inactiveColor = 'var(--ink-muted)';

  return (
    <view className="bottom-tab-wrapper">
      <view className="bottom-tab-scroll-fade" />
      <view className="bottom-tab-bar" accessibility-traits="tabbar">
        {TAB_ITEMS.map((item) => {
          const isActive = activeTab === item.key;
          const hasUnreadBadge = item.key === 'chat' && showChatBadge;
          const label = t(item.labelKey);
          const accessibilityLabel = hasUnreadBadge ? `${label} (${unreadChatLabel})` : label;

          return (
            <view
              key={item.key}
              className={isActive ? 'bottom-tab-item bottom-tab-item--active' : 'bottom-tab-item'}
              accessibility-element={true}
              accessibility-label={accessibilityLabel}
              accessibility-traits={isActive ? 'selected' : 'button'}
              bindtap={() => navigateTab(item.key)}
            >
              <view className="bottom-tab-icon-wrap">
                <NavIcon
                  name={item.key}
                  size={21}
                  filled={isActive}
                  color={isActive ? activeColor : inactiveColor}
                />
                {hasUnreadBadge && (
                  <view className="bottom-tab-badge">
                    <text className="bottom-tab-badge-text">{unreadChatLabel}</text>
                  </view>
                )}
              </view>
              <text
                className={
                  isActive ? 'bottom-tab-label bottom-tab-label--active' : 'bottom-tab-label'
                }
                text-maxline="1"
              >
                {label}
              </text>
            </view>
          );
        })}
      </view>
    </view>
  );
});
