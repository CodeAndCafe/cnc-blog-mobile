import { useCallback, useEffect, useState } from '@lynx-js/react';

import { resolveMediaUrl } from '../api/client';
import { useApp } from '../store/AppContext';
import { useOptionalCall } from '../store/CallContext';
import { getAuthorInitials } from '../utils/time';
import { NavIcon } from './NavIcons';
import './IncomingCallSheet.scss';

export function IncomingCallSheet() {
  if (__MAIN_THREAD__) return null;
  const { t, isBubbleMode, registerBackHandler, chatConversations } = useApp();
  const callCtx = useOptionalCall();
  const incomingCall = callCtx?.incomingCall ?? null;
  const callBusy = Boolean(callCtx?.callBusy);
  const [avatarFailed, setAvatarFailed] = useState<boolean>(false);

  const incomingId = incomingCall?.id ?? '';

  useEffect(() => {
    setAvatarFailed(false);
  }, [incomingId]);

  useEffect(() => {
    if (isBubbleMode || !incomingCall) {
      return;
    }
    return registerBackHandler('incoming-call-sheet', 60, () => {
      if (!callCtx?.callBusy) {
        void callCtx?.declineIncomingCall(incomingCall.id);
      }
      return true;
    });
  }, [callCtx, incomingCall, isBubbleMode, registerBackHandler]);

  const handleDecline = useCallback(() => {
    if (!callCtx || !incomingCall || callBusy) {
      return;
    }
    void callCtx.declineIncomingCall(incomingCall.id);
  }, [callBusy, callCtx, incomingCall]);

  const handleAcceptAudio = useCallback(() => {
    if (!callCtx || !incomingCall || callBusy) {
      return;
    }
    void callCtx.acceptIncomingCall(false);
  }, [callBusy, callCtx, incomingCall]);

  const handleAcceptVideo = useCallback(() => {
    if (!callCtx || !incomingCall || callBusy) {
      return;
    }
    void callCtx.acceptIncomingCall(true);
  }, [callBusy, callCtx, incomingCall]);

  if (isBubbleMode || !incomingCall) {
    return null;
  }

  const isVideo = incomingCall.callType === 'video';
  const isGroup = incomingCall.conversationKind === 'group';
  const matchedConv = chatConversations.find((c) => c.id === incomingCall.conversationId) ?? null;
  const matchedCallerMember = isGroup
    ? matchedConv?.members.find((m) => m.id === incomingCall.initiator.id)
    : null;
  const callerName =
    (matchedCallerMember?.nickname && matchedCallerMember.nickname.trim()) ||
    incomingCall.initiator.fullName.trim() ||
    incomingCall.initiator.username.trim() ||
    t('chat.directChatDefault');
  const displayTitle = isGroup
    ? incomingCall.conversationTitle.trim() ||
      matchedConv?.title?.trim() ||
      t('chat.groupChatDefault')
    : callerName;
  const displaySubtitle = isGroup
    ? t(isVideo ? 'call.incomingGroupVideo' : 'call.incomingGroupAudio', { caller: callerName })
    : t(isVideo ? 'call.incomingVideo' : 'call.incomingAudio');
  const groupCustomAvatar = isGroup ? resolveMediaUrl(matchedConv?.avatarUrl) : '';
  const resolvedAvatar = groupCustomAvatar || resolveMediaUrl(incomingCall.initiator.avatarUrl);
  const initials = getAuthorInitials(
    isGroup ? displayTitle : incomingCall.initiator.fullName || displayTitle,
    incomingCall.initiator.username || 'CN',
  );

  return (
    <view className="incoming-call-sheet-overlay">
      <view className="incoming-call-sheet-backdrop" catchtap={() => {}} />

      <view className="incoming-call-sheet-card" catchtap={() => {}}>
        <view className="incoming-call-sheet-grabber-row">
          <view className="incoming-call-sheet-grabber" />
        </view>

        <view className="incoming-call-sheet-body">
          <view className="incoming-call-badge">
            <NavIcon
              name={isVideo ? 'video' : 'phone'}
              size={14}
              color="var(--accent-ink)"
            />
            <text className="incoming-call-badge-text" text-maxline="1">
              {t(isVideo ? 'call.incomingVideo' : 'call.incomingAudio')}
            </text>
          </view>

          <view className="incoming-call-avatar-ring">
            {resolvedAvatar && !avatarFailed ? (
              <image
                className="incoming-call-avatar"
                src={resolvedAvatar}
                mode="aspectFill"
                binderror={() => setAvatarFailed(true)}
              />
            ) : (
              <view className="incoming-call-avatar incoming-call-avatar--fallback">
                <text className="incoming-call-avatar-initials">{initials}</text>
              </view>
            )}
          </view>

          <text className="incoming-call-title" text-maxline="2">
            {displayTitle}
          </text>
          <text className="incoming-call-subtitle" text-maxline="2">
            {displaySubtitle}
          </text>

          <view className="incoming-call-actions">
            <view
              className={
                callBusy
                  ? 'incoming-call-action incoming-call-action--decline incoming-call-action--disabled'
                  : 'incoming-call-action incoming-call-action--decline'
              }
              accessibility-element={true}
              accessibility-label={t('call.decline')}
              accessibility-traits="button"
              bindtap={handleDecline}
            >
              <NavIcon name="phone-off" size={20} color="#ffffff" />
              <text className="incoming-call-action-text" text-maxline="1">
                {t('call.decline')}
              </text>
            </view>

            <view
              className={
                callBusy
                  ? 'incoming-call-action incoming-call-action--audio incoming-call-action--disabled'
                  : 'incoming-call-action incoming-call-action--audio'
              }
              accessibility-element={true}
              accessibility-label={t('call.acceptAudio')}
              accessibility-traits="button"
              bindtap={handleAcceptAudio}
            >
              <NavIcon name="phone" size={20} color="#ffffff" />
              <text className="incoming-call-action-text" text-maxline="1">
                {t('call.acceptAudio')}
              </text>
            </view>

            {isVideo && (
              <view
                className={
                  callBusy
                    ? 'incoming-call-action incoming-call-action--video incoming-call-action--disabled'
                    : 'incoming-call-action incoming-call-action--video'
                }
                accessibility-element={true}
                accessibility-label={t('call.acceptVideo')}
                accessibility-traits="button"
                bindtap={handleAcceptVideo}
              >
                <NavIcon name="video" size={20} color="var(--prominent-fg)" />
                <text
                  className="incoming-call-action-text incoming-call-action-text--video"
                  text-maxline="1"
                >
                  {t('call.acceptVideo')}
                </text>
              </view>
            )}
          </view>
        </view>
      </view>
    </view>
  );
}
