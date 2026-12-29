import { memo } from '@lynx-js/react';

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
  { key: 'minigame', labelKey: 'tabs.minigame' },
  { key: 'chat', labelKey: 'tabs.chat' },
  { key: 'write', labelKey: 'tabs.write' },
  { key: 'account', labelKey: 'tabs.account' },
];

export const BottomTabBar = memo(function BottomTabBar() {
  const { t } = useThemeLocale();
  const auth = useAuth();
  const { activeTab, navigateTab } = useNavigation();
  const totalUnreadChat = useChatUnreadCount();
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
