import { memo } from '@lynx-js/react';

import { NavIcon } from '../../components/NavIcons';
import type { CallContextValue } from '../../store/CallContext';
import type { ChatBubbleContextValue } from '../../store/ChatBubbleContext';
import type { IChatCall } from '../../types/models';
import type { TranslateFn } from '../../utils/time';

export interface ChatThreadHeaderProps {
  t: TranslateFn;
  primaryIconColor: string;
  selectedPillIconColor: string;
  isBubbleMode: boolean;
  targetConvId: string;
  convTitle: string;
  convInitials: string;
  resolvedHeaderAvatar: string;
  headerAvatarKey: string;
  isGroup: boolean;
  isPeerOnline: boolean;
  headerSubtitle: string;
  showHeaderOnlineDot: boolean;
  chatConnected: boolean;
  chatInfoOpen: boolean;
  bubbleFeedback: string | null;
  moreMenuOpen: boolean;
  onToggleMoreMenu: () => void;
  onCloseMoreMenu: () => void;
  onBack: () => void;
  onOpenChatInfo: () => void;
  failedImages: Record<string, boolean>;
  onImageError: (key: string) => void;
  chatBubble: ChatBubbleContextValue | null;
  callCtx: CallContextValue | null;
  conversationActiveCall: IChatCall | null;
  isConversationCallLive: boolean;
  isJoinedThisCall: boolean;
  callErrorMessage: string | null;
}

export const ChatThreadHeaderContent = memo(function ChatThreadHeaderContent({
  t,
  primaryIconColor,
  selectedPillIconColor,
  isBubbleMode,
  targetConvId,
  convTitle,
  convInitials,
  resolvedHeaderAvatar,
  headerAvatarKey,
  isGroup,
  isPeerOnline,
  headerSubtitle,
  showHeaderOnlineDot,
  chatConnected,
  chatInfoOpen,
  bubbleFeedback,
  moreMenuOpen,
  onToggleMoreMenu,
  onCloseMoreMenu,
  onBack,
  onOpenChatInfo,
  failedImages,
  onImageError,
  chatBubble,
  callCtx,
  conversationActiveCall,
  isConversationCallLive,
  isJoinedThisCall,
  callErrorMessage,
}: ChatThreadHeaderProps) {
  return (
    <>
      <view className="chat-scroll-fade-top" />
      <view className="chat-thread-header-row">
        {isBubbleMode ? (
          <view
            className="chat-header-orb chat-bubble-open-app-btn"
            accessibility-element={true}
            accessibility-label={t('chatBubble.openInMainApp')}
            accessibility-traits="button"
            bindtap={() => {
              'background only';
              if (targetConvId) {
                void chatBubble?.openConversationInMainApp(targetConvId);
              }
            }}
          >
            <NavIcon name="expand" size={19} color={primaryIconColor} />
          </view>
        ) : (
          <view
            className="chat-header-orb chat-back-btn chat-thread-back"
            accessibility-element={true}
            accessibility-label={t('chat.backToList')}
            accessibility-traits="button"
            bindtap={onBack}
          >
            <NavIcon name="back" size={20} color={primaryIconColor} />
          </view>
        )}

        <view
          className="chat-header-pill chat-header-pill--call-layout chat-thread-identity"
          accessibility-element={true}
          accessibility-label={convTitle}
          accessibility-traits="button"
          bindtap={onOpenChatInfo}
        >
          <view className="chat-avatar-wrap">
            {resolvedHeaderAvatar && !failedImages[headerAvatarKey] ? (
              <image
                className="chat-avatar chat-avatar--header"
                src={resolvedHeaderAvatar}
                mode="aspectFill"
                binderror={() => {
                  'background only';
                  onImageError(headerAvatarKey);
                }}
              />
            ) : (
              <view
                className={
                  isGroup
                    ? 'chat-avatar chat-avatar--header chat-avatar--group'
                    : 'chat-avatar chat-avatar--header chat-avatar--fallback'
                }
              >
                <text className="chat-avatar-text chat-avatar-text--header">
                  {convInitials}
                </text>
              </view>
            )}
            {!isGroup && isPeerOnline && (
              <view
                className="chat-online-dot chat-online-dot--header"
                accessibility-label={t('chat.onlineA11y')}
              />
            )}
          </view>

          <view className="chat-thread-title-wrap">
            <text className="chat-thread-title" text-maxline="1">
              {convTitle}
            </text>
            {!!headerSubtitle && (
              <view className="chat-thread-subtitle-row">
                {showHeaderOnlineDot && <view className="chat-presence-inline-dot" />}
                <text
                  className={
                    !isGroup && isPeerOnline
                      ? 'chat-thread-subtitle chat-thread-subtitle--online'
                      : 'chat-thread-subtitle'
                  }
                  text-maxline="1"
                >
                  {headerSubtitle}
                </text>
              </view>
            )}
          </view>
        </view>

        <view className="chat-thread-header-actions">
          <view className="chat-header-call-capsule">
            <view
              className={
                callCtx?.callBusy
                  ? 'chat-header-call-btn chat-thread-call-audio-btn chat-header-call-btn--disabled'
                  : 'chat-header-call-btn chat-thread-call-audio-btn'
              }
              accessibility-element={true}
              accessibility-label={t('call.audioCall')}
              accessibility-traits="button"
              bindtap={() => {
                'background only';
                if (targetConvId) {
                  onCloseMoreMenu();
                  void callCtx?.startCall(targetConvId, 'audio');
                }
              }}
            >
              <NavIcon name="phone" size={17} color={primaryIconColor} />
            </view>

            <view className="chat-header-call-divider" />

            <view
              className={
                callCtx?.callBusy
                  ? 'chat-header-call-btn chat-thread-call-video-btn chat-header-call-btn--disabled'
                  : 'chat-header-call-btn chat-thread-call-video-btn'
              }
              accessibility-element={true}
              accessibility-label={t('call.videoCall')}
              accessibility-traits="button"
              bindtap={() => {
                'background only';
                if (targetConvId) {
                  onCloseMoreMenu();
                  void callCtx?.startCall(targetConvId, 'video');
                }
              }}
            >
              <NavIcon name="video" size={17} color={primaryIconColor} />
            </view>
          </view>

          {isBubbleMode ? (
            <view
              className="chat-header-orb chat-header-icon-btn chat-bubble-close-btn"
              accessibility-element={true}
              accessibility-label={t('chatBubble.closeWindow')}
              accessibility-traits="button"
              bindtap={() => {
                'background only';
                void chatBubble?.closeSystemBubbleWindow();
              }}
            >
              <NavIcon name="close" size={18} color={primaryIconColor} />
            </view>
          ) : (
            <view
              className={
                moreMenuOpen
                  ? 'chat-header-orb chat-header-icon-btn chat-thread-more-btn chat-header-icon-btn--active'
                  : 'chat-header-orb chat-header-icon-btn chat-thread-more-btn'
              }
              accessibility-element={true}
              accessibility-label={t('chat.moreOptions')}
              accessibility-traits="button"
              bindtap={onToggleMoreMenu}
            >
              <NavIcon
                name="more-horizontal"
                size={18}
                color={moreMenuOpen ? selectedPillIconColor : primaryIconColor}
              />
            </view>
          )}
        </view>
      </view>

      {isConversationCallLive && conversationActiveCall && (
        <view className="chat-active-call-banner">
          <view className="chat-active-call-banner-lead">
            <view className="chat-active-call-dot" />
            <NavIcon
              name={conversationActiveCall.callType === 'video' ? 'video' : 'phone'}
              size={15}
              color="var(--success-ink)"
            />
            <view className="chat-active-call-meta">
              <text className="chat-active-call-title" text-maxline="1">
                {t(
                  conversationActiveCall.callType === 'video'
                    ? 'call.ongoingVideo'
                    : 'call.ongoingAudio',
                )}
              </text>
              {conversationActiveCall.activeParticipantCount > 0 && (
                <text className="chat-active-call-count" text-maxline="1">
                  {t('call.ongoingParticipants', {
                    count: conversationActiveCall.activeParticipantCount,
                  })}
                </text>
              )}
            </view>
          </view>

          {isJoinedThisCall ? (
            <view className="chat-active-call-incall-pill">
              <text className="chat-active-call-incall-text" text-maxline="1">
                {t('call.inCall')}
              </text>
            </view>
          ) : (
            <view
              className={
                callCtx?.callBusy
                  ? 'chat-active-call-join-btn chat-active-call-join-btn--disabled'
                  : 'chat-active-call-join-btn'
              }
              accessibility-element={true}
              accessibility-label={t('call.joinCall')}
              accessibility-traits="button"
              bindtap={() => {
                'background only';
                if (!callCtx?.callBusy) {
                  void callCtx?.joinCall(conversationActiveCall);
                }
              }}
            >
              <text className="chat-active-call-join-text" text-maxline="1">
                {t('call.joinCall')}
              </text>
            </view>
          )}
        </view>
      )}

      {!!callErrorMessage && (
        <view
          className="chat-call-error-pill"
          accessibility-element={true}
          accessibility-label={callErrorMessage}
          accessibility-traits="button"
          bindtap={() => {
            'background only';
            callCtx?.clearCallError();
          }}
        >
          <text className="chat-call-error-text" text-maxline="2">
            {callErrorMessage}
          </text>
        </view>
      )}

      {!chatConnected && (
        <view className="chat-header-offline-pill">
          <view className="chat-offline-dot" />
          <text className="chat-offline-text" text-maxline="1">
            {t('chat.offlineStatus')}
          </text>
        </view>
      )}

      {!chatInfoOpen && !!bubbleFeedback && (
        <view className="chat-header-feedback-pill">
          <text className="chat-header-feedback-text" text-maxline="2">
            {bubbleFeedback}
          </text>
        </view>
      )}
    </>
  );
});

export interface ChatMoreMenuPopoverProps {
  t: TranslateFn;
  primaryIconColor: string;
  isGroup: boolean;
  showBubbleOrb: boolean;
  targetConvId: string;
  isCurrentConvBubbleActive: boolean;
  onClose: () => void;
  onOpenChatInfo: () => void;
  onOpenNativeBubble: (conversationId: string) => void;
  onCloseNativeBubble: (conversationId: string) => void;
}

export function ChatMoreMenuPopover({
  t,
  primaryIconColor,
  isGroup,
  showBubbleOrb,
  targetConvId,
  isCurrentConvBubbleActive,
  onClose,
  onOpenChatInfo,
  onOpenNativeBubble,
  onCloseNativeBubble,
}: ChatMoreMenuPopoverProps) {
  if (__MAIN_THREAD__) return null;

  return (
    <view className="chat-more-menu-overlay">
      <view className="chat-more-menu-backdrop" bindtap={onClose} />
      <view
        className="chat-header-more-popover"
        catchtap={() => {
          'background only';
        }}
      >
        <view
          className="chat-header-more-item chat-thread-info-btn"
          accessibility-element={true}
          accessibility-label={
            isGroup ? t('chat.moreMenuGroupInfo') : t('chat.moreMenuInfo')
          }
          accessibility-traits="button"
          bindtap={() => {
            'background only';
            onClose();
            onOpenChatInfo();
          }}
        >
          <NavIcon
            name={isGroup ? 'users' : 'info'}
            size={18}
            color={primaryIconColor}
          />
          <text className="chat-header-more-item-text" text-maxline="1">
            {isGroup ? t('chat.moreMenuGroupInfo') : t('chat.moreMenuInfo')}
          </text>
        </view>

        {showBubbleOrb && (
          <view
            className="chat-header-more-item chat-thread-bubble-btn"
            accessibility-element={true}
            accessibility-label={
              isCurrentConvBubbleActive
                ? t('chatBubble.closeBubbleAction')
                : t('chatBubble.openBubbleAction')
            }
            accessibility-traits="button"
            bindtap={() => {
              'background only';
              onClose();
              if (targetConvId) {
                if (isCurrentConvBubbleActive) {
                  onCloseNativeBubble(targetConvId);
                } else {
                  onOpenNativeBubble(targetConvId);
                }
              }
            }}
          >
            <NavIcon
              name="bubble"
              size={18}
              color={isCurrentConvBubbleActive ? 'var(--danger-ink)' : 'var(--accent-ink)'}
              filled={isCurrentConvBubbleActive}
            />
            <text className="chat-header-more-item-text" text-maxline="1">
              {isCurrentConvBubbleActive
                ? t('chatBubble.closeBubbleAction')
                : t('chatBubble.openBubbleAction')}
            </text>
          </view>
        )}
      </view>
    </view>
  );
}
