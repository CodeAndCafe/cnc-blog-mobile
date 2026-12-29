import { useState } from '@lynx-js/react';

import { NavIcon } from '../../components/NavIcons';
import { useApp } from '../../store/AppContext';
import { useOptionalChatBubble } from '../../store/ChatBubbleContext';

interface SupportedChatBubbleCardProps {
  systemBubbleEnabled: boolean;
  setSystemBubbleEnabled: (enabled: boolean) => Promise<boolean>;
  notifGranted: boolean;
  bubblesAllowed: boolean;
  isReady: boolean;
  isActive: boolean;
  bubblePreferenceDetail: string;
  isSelectedMode: boolean;
  activeBubbleCount: number;
  maxActiveBubbles: number;
  selectedConversationCount: number;
  openBubbleManager: () => void;
  requestNativeNotificationPermission: () => Promise<boolean>;
  openNativeBubbleSettings: () => Promise<boolean>;
}

function SupportedChatBubbleCard({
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
  openBubbleManager,
  requestNativeNotificationPermission,
  openNativeBubbleSettings,
}: SupportedChatBubbleCardProps) {
  if (__MAIN_THREAD__) return null;
  const { t } = useApp();
  const [bubbleDetailsOpen, setBubbleDetailsOpen] = useState<boolean>(() => !isReady);
  const mutedIconColor = 'var(--ink-muted)';

  const statusPillClass =
    isActive || isReady
      ? 'profile-bubble-status-pill profile-bubble-status-pill--ready'
      : 'profile-bubble-status-pill profile-bubble-status-pill--warn';
  const statusDotClass =
    isActive || isReady
      ? 'profile-bubble-status-dot profile-bubble-status-dot--ready'
      : 'profile-bubble-status-dot profile-bubble-status-dot--warn';
  const statusTextClass =
    isActive || isReady
      ? 'profile-bubble-status-text profile-bubble-status-text--ready'
      : 'profile-bubble-status-text profile-bubble-status-text--warn';
  const statusLabel = isActive
    ? t('chatBubble.systemStatusActive')
    : isReady
      ? t('chatBubble.systemStatusReady')
      : t('chatBubble.systemStatusNeedsSetup');

  return (
    <view className="account-section">
      <text className="account-section-label">{t('pages.profile.sectionMessaging')}</text>
      <view className="card-surface account-group-card profile-bubble-card">
        <view
          className="account-list-row profile-bubble-toggle-row"
          accessibility-element={true}
          accessibility-label={t('chatBubble.settingsToggleSystem')}
          accessibility-traits={systemBubbleEnabled ? 'selected' : 'button'}
          bindtap={() => {
            'background only';
            void setSystemBubbleEnabled(!systemBubbleEnabled);
          }}
        >
          <view className="account-row-icon account-row-icon--accent">
            <NavIcon name="bubble" size={17} color="var(--accent-ink)" />
          </view>

          <view className="account-row-content profile-bubble-toggle-content">
            <text className="account-row-title account-row-title--single" text-maxline="1">
              {t('chatBubble.settingsTitle')}
            </text>
            <text className="profile-bubble-toggle-label">
              {t('chatBubble.settingsToggleSystem')}
            </text>
            <view className="profile-bubble-status-row">
              <view className={statusPillClass}>
                <view className={statusDotClass} />
                <text className={statusTextClass} text-maxline="1">
                  {statusLabel}
                </text>
              </view>
            </view>
          </view>

          <view
            className={
              systemBubbleEnabled
                ? 'profile-bubble-switch profile-bubble-switch--on'
                : 'profile-bubble-switch'
            }
          >
            <view
              className={
                systemBubbleEnabled
                  ? 'profile-bubble-switch-thumb profile-bubble-switch-thumb--on'
                  : 'profile-bubble-switch-thumb'
              }
            />
          </view>
        </view>

        <view className="account-row-divider account-row-divider--inset" />

        <view
          className="account-list-row profile-bubble-manager-row"
          accessibility-element={true}
          accessibility-label={t('chatBubble.settingsManageChatsTitle')}
          accessibility-traits="button"
          bindtap={() => {
            'background only';
            openBubbleManager();
          }}
        >
          <view className="account-row-content">
            <text className="account-row-title account-row-title--single" text-maxline="1">
              {t('chatBubble.settingsManageChatsTitle')}
            </text>
            <text className="account-row-subtitle account-row-subtitle--single" text-maxline="1">
              {isSelectedMode
                ? t('chatBubble.settingsManageChatsSelectedSub', {
                    active: activeBubbleCount,
                    max: maxActiveBubbles,
                    selected: selectedConversationCount,
                  })
                : t('chatBubble.settingsManageChatsSub', {
                    active: activeBubbleCount,
                    max: maxActiveBubbles,
                  })}
            </text>
          </view>
          <NavIcon name="chevron-right" size={16} color={mutedIconColor} />
        </view>

        <view className="account-row-divider account-row-divider--inset" />

        <view
          className="account-list-row profile-bubble-setup-toggle"
          accessibility-element={true}
          accessibility-label={t('pages.profile.bubbleSystemSetup')}
          accessibility-traits={bubbleDetailsOpen ? 'selected' : 'button'}
          bindtap={() => {
            'background only';
            setBubbleDetailsOpen((prev) => !prev);
          }}
        >
          <view className="account-row-content">
            <text className="account-row-title account-row-title--single" text-maxline="1">
              {t('pages.profile.bubbleSystemSetup')}
            </text>
            {!bubbleDetailsOpen && (
              <text className="account-row-subtitle account-row-subtitle--single" text-maxline="1">
                {bubblePreferenceDetail}
              </text>
            )}
          </view>
          <NavIcon
            name={bubbleDetailsOpen ? 'chevron-up' : 'chevron-down'}
            size={16}
            color={mutedIconColor}
          />
        </view>

        {bubbleDetailsOpen && (
          <view className="profile-bubble-system-section">
            <view className="account-row-divider account-row-divider--full" />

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
                    {notifGranted
                      ? t('chatBubble.statusGranted')
                      : t('chatBubble.statusNeeded')}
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

            <view className="account-row-divider account-row-divider--inset" />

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

              {isSelectedMode && (
                <view
                  className="btn-outline profile-bubble-action-btn"
                  accessibility-element={true}
                  accessibility-label={t('chatBubble.settingsPickSelectedBtn')}
                  accessibility-traits="button"
                  bindtap={() => {
                    'background only';
                    openBubbleManager();
                  }}
                >
                  <text className="btn-outline-text" text-maxline="1">
                    {t('chatBubble.settingsPickSelectedBtn')}
                  </text>
                </view>
              )}
            </view>
          </view>
        )}
      </view>
    </view>
  );
}

export function ChatBubbleSettingsCard() {
  if (__MAIN_THREAD__) return null;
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

  if (!isSupported) {
    return (
      <view className="account-section">
        <text className="account-section-label">{t('pages.profile.sectionMessaging')}</text>
        <view className="card-surface account-group-card profile-bubble-card">
          <view className="account-list-row account-list-row--static profile-bubble-unsupported-row">
            <view className="account-row-icon account-row-icon--accent">
              <NavIcon name="bubble" size={17} color="var(--accent-ink)" />
            </view>
            <view className="account-row-content">
              <text className="account-row-title account-row-title--single" text-maxline="1">
                {t('chatBubble.settingsTitle')}
              </text>
              <view className="profile-bubble-notice-pill">
                <text className="profile-bubble-notice-text">
                  {t('chatBubble.androidOnlyNotice')}
                </text>
              </view>
            </view>
          </view>
        </view>
      </view>
    );
  }

  const notifGranted =
    nativeBubbleStatus.permissionGranted && nativeBubbleStatus.notificationsEnabled;
  const bubblesAllowed = nativeBubbleStatus.bubblesAllowed;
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

  return (
    <SupportedChatBubbleCard
      systemBubbleEnabled={preferences.systemBubbleEnabled}
      setSystemBubbleEnabled={setSystemBubbleEnabled}
      notifGranted={notifGranted}
      bubblesAllowed={bubblesAllowed}
      isReady={isReady}
      isActive={isActive}
      bubblePreferenceDetail={bubblePreferenceDetail}
      isSelectedMode={nativeBubbleStatus.bubblePreference === 'selected'}
      activeBubbleCount={activeBubbleIds.length}
      maxActiveBubbles={maxActiveBubbles}
      selectedConversationCount={preferences.selectedConversationIds.length}
      openBubbleManager={openBubbleManager}
      requestNativeNotificationPermission={requestNativeNotificationPermission}
      openNativeBubbleSettings={openNativeBubbleSettings}
    />
  );
}
