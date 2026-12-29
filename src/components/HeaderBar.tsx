import { memo, useCallback } from '@lynx-js/react';

import {
  useAuth,
  useNavigation,
  useNotifications,
  useThemeLocale,
} from '../store/AppContext';
import type { ScreenRoute } from '../types/models';
import type { TranslateFn } from '../utils/time';
import { BrandLogo } from './BrandLogo';
import { NavIcon } from './NavIcons';
import './HeaderBar.scss';

function getChildHeaderTitle(routeName: ScreenRoute['name'], t: TranslateFn): string | null {
  switch (routeName) {
    case 'post-detail':
      return t('header.article');
    case 'edit-post':
      return t('header.editPost');
    case 'register':
      return t('pages.register.title');
    case 'forgot-password':
      return t('pages.forgotPassword.title');
    case 'about':
      return t('pages.about.title');
    default:
      return null;
  }
}

function getSectionHeaderTitle(routeName: ScreenRoute['name'], t: TranslateFn): string | null {
  switch (routeName) {
    case 'minigame':
      return t('tabs.minigame');
    case 'chat':
      return t('tabs.chat');
    case 'write':
      return t('tabs.write');
    case 'profile':
      return t('tabs.account');
    default:
      return null;
  }
}

export const HeaderBar = memo(function HeaderBar() {
  const { t } = useThemeLocale();
  const auth = useAuth();
  const { route, canGoBack, goBack, navigateTab, navigateAuth } = useNavigation();
  const {
    unreadNotifications,
    notificationsOpen,
    toggleNotifications,
    closeNotifications,
  } = useNotifications();

  const handleBrandTap = useCallback(() => {
    closeNotifications();
    navigateTab('home');
  }, [closeNotifications, navigateTab]);

  const handleBack = useCallback(() => {
    closeNotifications();
    if (canGoBack) {
      goBack();
      return;
    }
    if (route.name === 'register' || route.name === 'forgot-password') {
      navigateAuth('login');
      return;
    }
    navigateTab('home');
  }, [closeNotifications, canGoBack, goBack, route.name, navigateAuth, navigateTab]);

  const handleOpenLogin = useCallback(() => {
    closeNotifications();
    navigateAuth('login');
  }, [closeNotifications, navigateAuth]);

  const childTitle = getChildHeaderTitle(route.name, t);
  const sectionTitle = childTitle === null ? getSectionHeaderTitle(route.name, t) : null;
  const unreadLabel = unreadNotifications > 99 ? '99+' : String(unreadNotifications);
  const showGuestSignIn =
    !auth.isLoggedIn &&
    route.name !== 'login' &&
    route.name !== 'register' &&
    route.name !== 'forgot-password';

  const primaryIconColor = 'var(--color-01)';
  const bellIconColor = primaryIconColor;

  const notifA11yLabel =
    unreadNotifications > 0
      ? `${t('header.notificationsA11y')} (${unreadLabel})`
      : t('header.notificationsA11y');

  return (
    <view className="header-wrapper">
      <view className="header-scroll-fade" />
      <view className="header-bar">
        {childTitle !== null ? (
          <view className="header-child-left">
            <view
              className="header-back-btn"
              accessibility-element={true}
              accessibility-label={t('header.back')}
              accessibility-traits="button"
              bindtap={handleBack}
            >
              <NavIcon name="back" size={20} color={primaryIconColor} />
            </view>
            <view className="header-child-title-pill header-glass-pill">
              <text className="header-child-title" text-maxline="1">
                {childTitle}
              </text>
            </view>
          </view>
        ) : sectionTitle !== null ? (
          <view className="header-section-left header-glass-pill">
            <text className="header-section-title" text-maxline="1">
              {sectionTitle}
            </text>
          </view>
        ) : (
          <view
            className="header-brand header-glass-pill"
            accessibility-element={true}
            accessibility-label={t('header.brand')}
            accessibility-traits="button"
            bindtap={handleBrandTap}
          >
            <BrandLogo variant="header" />
          </view>
        )}

        {(auth.isLoggedIn || showGuestSignIn) && (
          <view className="header-actions">
            {auth.isLoggedIn ? (
              <view
                className={
                  notificationsOpen
                    ? 'header-notif-btn header-notif-btn--active'
                    : unreadNotifications > 0
                      ? 'header-notif-btn header-notif-btn--unread'
                      : 'header-notif-btn'
                }
                accessibility-element={true}
                accessibility-label={notifA11yLabel}
                accessibility-traits="button"
                bindtap={toggleNotifications}
              >
                <NavIcon
                  name="bell"
                  size={20}
                  filled={notificationsOpen}
                  color={bellIconColor}
                />
                {unreadNotifications > 0 && (
                  <view className="header-notif-badge">
                    <text className="header-notif-badge-text">{unreadLabel}</text>
                  </view>
                )}
              </view>
            ) : (
              <view
                className="header-auth"
                accessibility-element={true}
                accessibility-label={t('pages.login.submitBtn')}
                accessibility-traits="button"
                bindtap={handleOpenLogin}
              >
                <text className="header-auth-text" text-maxline="1">
                  {t('pages.login.submitBtn')}
                </text>
              </view>
            )}
          </view>
        )}
      </view>
    </view>
  );
});
