import { useEffect, useState } from '@lynx-js/react';

import { NavIcon } from '../../components/NavIcons';
import { useApp } from '../../store/AppContext';
import { useOptionalChatBubble } from '../../store/ChatBubbleContext';
import {
  AccountDivider,
  AccountListRow,
  AccountRowIcon,
  AccountSheet,
  AccountSwitch,
} from './AccountPrimitives';

export function useChatBubbleState() {
  const { t } = useApp();
  const chatBubble = useOptionalChatBubble();

  if (!chatBubble) {
    return null;
  }

  const {
    preferences,
    setSystemBubbleEnabled,
    activeBubbleIds,
    maxActiveBubbles,
    openBubbleManager,
    nativeBubbleStatus,
    requestNativeNotificationPermission,
    openNativeBubbleSettings,
  } = chatBubble;

  const isSupported = nativeBubbleStatus.bubblesSupported;
  const notifGranted =
    nativeBubbleStatus.permissionGranted && nativeBubbleStatus.notificationsEnabled;
  const bubblesAllowed = nativeBubbleStatus.bubblesAllowed;
  // Both flags are false in the browser preview, where there is no Android permission to ask for.
  const notificationsBlocked =
    !notifGranted && (nativeBubbleStatus.bubblesSupported || nativeBubbleStatus.serviceRunning);
  const isReady = notifGranted && bubblesAllowed;
  const isActive =
    isReady && preferences.systemBubbleEnabled && nativeBubbleStatus.serviceRunning;

  const bubblePreferenceDetail =
    !bubblesAllowed &&
    nativeBubbleStatus.bubblePreference !== 'none' &&
    !nativeBubbleStatus.globalBubblesEnabled
      ? t('chatBubble.preferenceGlobalDisabled')
      : nativeBubbleStatus.bubblePreference === 'all'
        ? t('chatBubble.preferenceAll')
        : nativeBubbleStatus.bubblePreference === 'selected'
          ? t('chatBubble.preferenceSelected')
          : t('chatBubble.preferenceNone');

  const statusLabel = isActive
    ? t('chatBubble.systemStatusActive')
    : isReady
      ? t('chatBubble.systemStatusReady')
      : t('chatBubble.systemStatusNeedsSetup');

  const summaryPillLabel = isActive
    ? `${statusLabel} · ${activeBubbleIds.length}/${maxActiveBubbles}`
    : statusLabel;

  return {
    isSupported,
    systemBubbleEnabled: preferences.systemBubbleEnabled,
    setSystemBubbleEnabled,
    notifGranted,
    notificationsBlocked,
    bubblesAllowed,
    isReady,
    isActive,
    bubblePreferenceDetail,
    isSelectedMode: nativeBubbleStatus.bubblePreference === 'selected',
    activeBubbleCount: activeBubbleIds.length,
    maxActiveBubbles,
    selectedConversationCount: preferences.selectedConversationIds.length,
    statusLabel,
    summaryPillLabel,
    openBubbleManager,
    requestNativeNotificationPermission,
    openNativeBubbleSettings,
  };
}

export interface ChatBubblesSheetProps {
  open: boolean;
  onClose: () => void;
}

export function ChatBubblesSheet({ open, onClose }: ChatBubblesSheetProps) {
  if (__MAIN_THREAD__) return null;
  const { t } = useApp();
  const state = useChatBubbleState();
  const [bubbleDetailsOpen, setBubbleDetailsOpen] = useState<boolean>(
    () => !(state?.isReady ?? false),
  );

  useEffect(() => {
    if (open && state) {
      setBubbleDetailsOpen(!state.isReady);
    }
  }, [open]);

  if (!state || !state.isSupported) {
    return null;
  }

  const {
    systemBubbleEnabled,
    setSystemBubbleEnabled,
    notifGranted,
    bubblesAllowed,
    isReady,
    isActive,
    bubblePreferenceDetail,
    isSelectedMode,
    activeBubbleCount,
    maxActiveBubbles,
    selectedConversationCount,
    statusLabel,
    openBubbleManager,
    requestNativeNotificationPermission,
    openNativeBubbleSettings,
  } = state;

  const pillReady = isActive || isReady;

  return (
    <AccountSheet
      open={open}
      title={t('chatBubble.settingsTitle')}
      backId="account-chat-bubbles-sheet"
      backPriority={40}
      onClose={onClose}
    >
      <view className="profile-bubble-sheet-content">
        <AccountListRow
          className="profile-bubble-toggle-row"
          leading={<AccountRowIcon name="bubble" size={17} accent />}
          title={t('chatBubble.settingsToggleSystem')}
          titleMaxLines={2}
          subtitleNode={
            <view className="profile-bubble-status-row">
              <view
                className={
                  pillReady
                    ? 'profile-bubble-status-pill profile-bubble-status-pill--ready'
                    : 'profile-bubble-status-pill profile-bubble-status-pill--warn'
                }
              >
                <view
                  className={
                    pillReady
                      ? 'profile-bubble-status-dot profile-bubble-status-dot--ready'
                      : 'profile-bubble-status-dot profile-bubble-status-dot--warn'
                  }
                />
                <text
                  className={
                    pillReady
                      ? 'profile-bubble-status-text profile-bubble-status-text--ready'
                      : 'profile-bubble-status-text profile-bubble-status-text--warn'
                  }
                  text-maxline="1"
                >
                  {statusLabel}
                </text>
              </view>
            </view>
          }
          trailing={<AccountSwitch checked={systemBubbleEnabled} />}
          accessibilityLabel={t('chatBubble.settingsToggleSystem')}
          accessibilityTraits={systemBubbleEnabled ? 'selected' : 'button'}
          onTap={() => {
            'background only';
            void setSystemBubbleEnabled(!systemBubbleEnabled);
          }}
        />

        <AccountDivider />

        <AccountListRow
          className="profile-bubble-manager-row"
          leading={<AccountRowIcon name="chat" />}
          title={t('chatBubble.settingsManageChatsTitle')}
          subtitle={
            isSelectedMode
              ? t('chatBubble.settingsManageChatsSelectedSub', {
                  active: activeBubbleCount,
                  max: maxActiveBubbles,
                  selected: selectedConversationCount,
                })
              : t('chatBubble.settingsManageChatsSub', {
                  active: activeBubbleCount,
                  max: maxActiveBubbles,
                })
          }
          trailing={<NavIcon name="chevron-right" size={16} color="var(--ink-muted)" />}
          onTap={() => {
            'background only';
            onClose();
            openBubbleManager();
          }}
        />

        <AccountDivider />

        <AccountListRow
          className="profile-bubble-setup-toggle"
          leading={<AccountRowIcon name="info" />}
          title={t('pages.profile.bubbleSystemSetup')}
          subtitle={bubbleDetailsOpen ? undefined : bubblePreferenceDetail}
          trailing={
            <NavIcon
              name={bubbleDetailsOpen ? 'chevron-up' : 'chevron-down'}
              size={16}
              color="var(--ink-muted)"
            />
          }
          accessibilityLabel={t('pages.profile.bubbleSystemSetup')}
          accessibilityTraits={bubbleDetailsOpen ? 'selected' : 'button'}
          onTap={() => {
            'background only';
            setBubbleDetailsOpen((prev) => !prev);
          }}
        />

        {bubbleDetailsOpen && (
          <view className="profile-bubble-system-section">
            <AccountDivider variant="full" />

            <view className="profile-bubble-perm-row">
              <view className="profile-bubble-perm-top">
                <text className="profile-bubble-perm-label">
                  {t('chatBubble.stepNotificationsLabel')}
                </text>
                <view
                  className={
                    notifGranted
                      ? 'profile-bubble-status-pill profile-bubble-status-pill--ready'
                      : 'profile-bubble-status-pill profile-bubble-status-pill--warn'
                  }
                >
                  <view
                    className={
                      notifGranted
                        ? 'profile-bubble-status-dot profile-bubble-status-dot--ready'
                        : 'profile-bubble-status-dot profile-bubble-status-dot--warn'
                    }
                  />
                  <text
                    className={
                      notifGranted
                        ? 'profile-bubble-status-text profile-bubble-status-text--ready'
                        : 'profile-bubble-status-text profile-bubble-status-text--warn'
                    }
                    text-maxline="1"
                  >
                    {notifGranted ? t('chatBubble.statusGranted') : t('chatBubble.statusNeeded')}
                  </text>
                </view>
              </view>

              {!notifGranted && (
                <view
                  className="btn-primary profile-bubble-action-btn"
                  accessibility-element={true}
                  accessibility-label={t('chatBubble.grantNotificationPermissionBtn')}
                  accessibility-traits="button"
                  bindtap={() => {
                    'background only';
                    void requestNativeNotificationPermission();
                  }}
                >
                  <text className="btn-primary-text" text-maxline="1">
                    {t('chatBubble.grantNotificationPermissionBtn')}
                  </text>
                </view>
              )}
            </view>

            <AccountDivider variant="full" />

            <view className="profile-bubble-perm-row">
              <view className="profile-bubble-perm-top">
                <text className="profile-bubble-perm-label">
                  {t('chatBubble.stepAndroidBubblesLabel')}
                </text>
                <view
                  className={
                    bubblesAllowed
                      ? 'profile-bubble-status-pill profile-bubble-status-pill--ready'
                      : 'profile-bubble-status-pill profile-bubble-status-pill--warn'
                  }
                >
                  <view
                    className={
                      bubblesAllowed
                        ? 'profile-bubble-status-dot profile-bubble-status-dot--ready'
                        : 'profile-bubble-status-dot profile-bubble-status-dot--warn'
                    }
                  />
                  <text
                    className={
                      bubblesAllowed
                        ? 'profile-bubble-status-text profile-bubble-status-text--ready'
                        : 'profile-bubble-status-text profile-bubble-status-text--warn'
                    }
                    text-maxline="1"
                  >
                    {bubblesAllowed
                      ? t('chatBubble.statusEnabled')
                      : t('chatBubble.statusDisabled')}
                  </text>
                </view>
              </view>

              <text className="profile-bubble-perm-detail">{bubblePreferenceDetail}</text>

              <view
                className={
                  bubblesAllowed
                    ? 'btn-outline profile-bubble-action-btn'
                    : 'btn-primary profile-bubble-action-btn'
                }
                accessibility-element={true}
                accessibility-label={t('chatBubble.openBubbleSettingsBtn')}
                accessibility-traits="button"
                bindtap={() => {
                  'background only';
                  void openNativeBubbleSettings();
                }}
              >
                <text
                  className={bubblesAllowed ? 'btn-outline-text' : 'btn-primary-text'}
                  text-maxline="1"
                >
                  {t('chatBubble.openBubbleSettingsBtn')}
                </text>
              </view>
            </view>
          </view>
        )}
      </view>
    </AccountSheet>
  );
}
