import { useApp } from '../store/AppContext';
import type { TabKey } from '../types/models';
import './BottomTabBar.scss';

interface TabItemConfig {
  key: TabKey;
  icon: string;
  labelKey: string;
}

const TAB_ITEMS: readonly TabItemConfig[] = [
  { key: 'home', icon: '⌂', labelKey: 'tabs.home' },
  { key: 'chat', icon: '💬', labelKey: 'tabs.chat' },
  { key: 'write', icon: '✎', labelKey: 'tabs.write' },
  { key: 'account', icon: '◉', labelKey: 'tabs.account' },
];

export function BottomTabBar() {
  const { activeTab, navigateTab, t, auth, totalUnreadChat } = useApp();
  const showChatBadge = auth.isLoggedIn && totalUnreadChat > 0;
  const unreadChatLabel = totalUnreadChat > 99 ? '99+' : String(totalUnreadChat);

  return (
    <view className="bottom-tab-bar">
      {TAB_ITEMS.map((item) => {
        const isActive = activeTab === item.key;
        const hasUnreadBadge = item.key === 'chat' && showChatBadge;
        return (
          <view
            key={item.key}
            className={isActive ? 'bottom-tab-item bottom-tab-item--active' : 'bottom-tab-item'}
            bindtap={() => navigateTab(item.key)}
          >
            <view
              className={
                isActive
                  ? 'bottom-tab-indicator bottom-tab-indicator--active'
                  : 'bottom-tab-indicator'
              }
            />
            <view className="bottom-tab-icon-wrap">
              <text
                className={isActive ? 'bottom-tab-icon bottom-tab-icon--active' : 'bottom-tab-icon'}
              >
                {item.icon}
              </text>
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
              {t(item.labelKey)}
            </text>
          </view>
        );
      })}
    </view>
  );
}
