import { NavIcon } from '../../components/NavIcons';
import type {
  IChatAttachment,
  IChatParticipant,
  IChatUserDirectory,
  IChatUserPresence,
  ISharedPostPreview,
} from '../../types/models';
import type { TranslateFn } from '../../utils/time';
import { ChatInfoMembersSection } from './ChatInfoMembersSection';
import { ChatInfoSharedSection } from './ChatInfoSharedSection';
import { useSheetSwipeDismiss } from './chatHelpers';

export interface ChatInfoSheetProps {
  t: TranslateFn;
  authToken: string | null;
  authUserId: string | null;
  selectedConversationId: string;
  targetConvId: string;
  primaryIconColor: string;
  mutedIconColor: string;
  selectedPillIconColor: string;
  isGroup: boolean;
  isPeerOnline: boolean;
  peerUser: IChatUserDirectory | null;
  convTitle: string;
  convInitials: string;
  headerSubtitle: string;
  resolvedHeaderAvatar: string;
  headerAvatarKey: string;
  chatConnected: boolean;
  messagesLoading: boolean;
  showBubbleOrb: boolean;
  isCurrentConvBubbleActive: boolean;
  bubbleFeedback: string | null;
  groupAvatarUploading: boolean;
  groupAvatarRemoving: boolean;
  groupAvatarError: string | null;
  onUploadGroupAvatar: () => void;
  onRemoveGroupAvatar: () => void;
  onRefreshMessages: () => void;
  onOpenMemberCv: (username: string) => void;
  onOpenNativeBubble: (conversationId: string) => void;
  onCloseNativeBubble: (conversationId: string) => void;
  onClose: () => void;
  // Members section props
  effectiveGroupMemberCount: number;
  remainingGroupSlots: number;
  membersList: IChatParticipant[];
  presenceByUserId: Record<string, IChatUserPresence>;
  addMembersOpen: boolean;
  onToggleAddMembersOpen: () => void;
  onCancelAddMembers: () => void;
  addMemberSearch: string;
  onAddMemberSearchChange: (val: string) => void;
  selectedAddUsers: IChatUserDirectory[];
  selectedAddIdSet: Set<string>;
  addableGroupUsers: IChatUserDirectory[];
  directoryLoading: boolean;
  addingMembers: boolean;
  addMembersError: string | null;
  memberFeedback: string | null;
  onDismissMemberFeedback: () => void;
  onToggleAddMember: (user: IChatUserDirectory) => void;
  onRemoveSelectedAddMember: (userId: string) => void;
  onSubmitAddMembers: () => void;
  editingNicknameMemberId: string | null;
  nicknameDraft: string;
  onNicknameDraftChange: (val: string) => void;
  nicknameSaving: boolean;
  nicknameError: string | null;
  onStartEditNickname: (member: IChatParticipant) => void;
  onCancelEditNickname: () => void;
  onSaveMemberNickname: (memberId: string, clear?: boolean) => void;
  onStartDirectChat: (member: IChatParticipant) => void;
  // Shared content props
  sharedMediaInThread: IChatAttachment[];
  sharedFilesInThread: IChatAttachment[];
  sharedPostsInThread: ISharedPostPreview[];
  onOpenMediaViewer: (gallery: IChatAttachment[], activeId: string) => void;
  onDownloadAttachment: (att: IChatAttachment) => void;
  onOpenSharedPost: (post: ISharedPostPreview) => void;
  failedImages: Record<string, boolean>;
  onImageError: (key: string) => void;
}

export function ChatInfoSheet({
  t,
  authToken,
  authUserId,
  selectedConversationId,
  targetConvId,
  primaryIconColor,
  mutedIconColor,
  selectedPillIconColor,
  isGroup,
  isPeerOnline,
  peerUser,
  convTitle,
  convInitials,
  headerSubtitle,
  resolvedHeaderAvatar,
  headerAvatarKey,
  chatConnected,
  messagesLoading,
  showBubbleOrb,
  isCurrentConvBubbleActive,
  bubbleFeedback,
  groupAvatarUploading,
  groupAvatarRemoving,
  groupAvatarError,
  onUploadGroupAvatar,
  onRemoveGroupAvatar,
  onRefreshMessages,
  onOpenMemberCv,
  onOpenNativeBubble,
  onCloseNativeBubble,
  onClose,
  effectiveGroupMemberCount,
  remainingGroupSlots,
  membersList,
  presenceByUserId,
  addMembersOpen,
  onToggleAddMembersOpen,
  onCancelAddMembers,
  addMemberSearch,
  onAddMemberSearchChange,
  selectedAddUsers,
  selectedAddIdSet,
  addableGroupUsers,
  directoryLoading,
  addingMembers,
  addMembersError,
  memberFeedback,
  onDismissMemberFeedback,
  onToggleAddMember,
  onRemoveSelectedAddMember,
  onSubmitAddMembers,
  editingNicknameMemberId,
  nicknameDraft,
  onNicknameDraftChange,
  nicknameSaving,
  nicknameError,
  onStartEditNickname,
  onCancelEditNickname,
  onSaveMemberNickname,
  onStartDirectChat,
  sharedMediaInThread,
  sharedFilesInThread,
  sharedPostsInThread,
  onOpenMediaViewer,
  onDownloadAttachment,
  onOpenSharedPost,
  failedImages,
  onImageError,
}: ChatInfoSheetProps) {
  if (__MAIN_THREAD__) return null;

  const chatInfoSwipe = useSheetSwipeDismiss(onClose);

  return (
    <view className="chat-sheet-overlay">
      <view className="chat-sheet-backdrop" bindtap={onClose} />
      <view
        className="chat-sheet-card"
        catchtap={() => {
          'background only';
        }}
      >
        <view
          className="chat-sheet-grabber-area"
          bindtouchstart={chatInfoSwipe.onTouchStart}
          bindtouchmove={chatInfoSwipe.onTouchMove}
          bindtouchend={chatInfoSwipe.onTouchEnd}
        >
          <view className="chat-sheet-grabber" />
        </view>

        <view className="chat-sheet-header">
          <text className="chat-sheet-title" text-maxline="1">
            {t('chat.infoTitle')}
          </text>
          <view
            className="chat-sheet-close-btn"
            accessibility-element
            accessibility-label={t('header.close')}
            bindtap={onClose}
          >
            <NavIcon name="close" size={18} color={primaryIconColor} />
          </view>
        </view>

        <scroll-view className="chat-sheet-scroll" scroll-orientation="vertical">
          <view className="chat-sheet-body">
            {/* Conversation Summary */}
            <view className="chat-info-summary">
              <view className="chat-avatar-wrap">
                {resolvedHeaderAvatar && !failedImages[headerAvatarKey] ? (
                  <image
                    className="chat-avatar chat-avatar--lg"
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
                        ? 'chat-avatar chat-avatar--lg chat-avatar--group'
                        : 'chat-avatar chat-avatar--lg chat-avatar--fallback'
                    }
                  >
                    <text className="chat-avatar-text chat-avatar-text--lg">
                      {convInitials}
                    </text>
                  </view>
                )}
                {!isGroup && isPeerOnline && (
                  <view
                    className="chat-online-dot chat-online-dot--lg"
                    accessibility-label={t('chat.onlineA11y')}
                  />
                )}
              </view>

              {isGroup && (
                <view className="chat-group-avatar-actions">
                  <view
                    className={
                      groupAvatarUploading || groupAvatarRemoving
                        ? 'chat-group-avatar-btn chat-group-avatar-btn--disabled'
                        : 'chat-group-avatar-btn'
                    }
                    accessibility-element={true}
                    accessibility-label={t('chat.changeGroupAvatar')}
                    accessibility-traits="button"
                    bindtap={onUploadGroupAvatar}
                  >
                    <NavIcon name="camera" size={15} color="var(--accent-ink)" />
                    <text className="chat-group-avatar-btn-text" text-maxline="1">
                      {groupAvatarUploading
                        ? t('chat.uploadingGroupAvatar')
                        : t('chat.changeGroupAvatar')}
                    </text>
                  </view>

                  {Boolean(resolvedHeaderAvatar) && (
                    <view
                      className={
                        groupAvatarUploading || groupAvatarRemoving
                          ? 'chat-group-avatar-btn chat-group-avatar-btn--danger chat-group-avatar-btn--disabled'
                          : 'chat-group-avatar-btn chat-group-avatar-btn--danger'
                      }
                      accessibility-element={true}
                      accessibility-label={t('chat.removeGroupAvatar')}
                      accessibility-traits="button"
                      bindtap={onRemoveGroupAvatar}
                    >
                      <NavIcon name="trash" size={15} color="var(--danger-ink)" />
                      <text
                        className="chat-group-avatar-btn-text chat-group-avatar-btn-text--danger"
                        text-maxline="1"
                      >
                        {groupAvatarRemoving
                          ? t('chat.removingGroupAvatar')
                          : t('chat.removeGroupAvatar')}
                      </text>
                    </view>
                  )}
                </view>
              )}

              {isGroup && !!groupAvatarError && (
                <view className="status-banner status-banner--error chat-bubble-feedback-banner">
                  <text className="status-banner-text status-banner-text--error">
                    {groupAvatarError}
                  </text>
                </view>
              )}

              <text className="chat-info-title" text-maxline="2">
                {convTitle}
              </text>

              {!!headerSubtitle && (
                <text className="chat-info-subtitle" text-maxline="1">
                  {headerSubtitle}
                </text>
              )}

              <view
                className={
                  chatConnected
                    ? 'chat-status-pill chat-status-pill--live'
                    : 'chat-status-pill chat-status-pill--offline'
                }
              >
                <view
                  className={
                    chatConnected
                      ? 'chat-status-dot chat-status-dot--live'
                      : 'chat-status-dot chat-status-dot--offline'
                  }
                />
                <text
                  className={
                    chatConnected
                      ? 'chat-status-text chat-status-text--live'
                      : 'chat-status-text chat-status-text--offline'
                  }
                >
                  {chatConnected ? t('chat.live') : t('chat.offlineStatus')}
                </text>
              </view>

              <view className="chat-info-quick-actions">
                <view
                  className={
                    messagesLoading
                      ? 'chat-info-action-btn chat-info-action-btn--disabled'
                      : 'chat-info-action-btn'
                  }
                  accessibility-element
                  accessibility-label={t('chat.refresh')}
                  bindtap={onRefreshMessages}
                >
                  <NavIcon name="refresh" size={16} color={primaryIconColor} />
                  <text className="chat-info-action-text">{t('chat.refresh')}</text>
                </view>

                {!isGroup && !!peerUser?.username && (
                  <view
                    className="chat-info-action-btn chat-info-action-btn--accent"
                    accessibility-element
                    accessibility-label={`${t('chat.viewCv')} @${peerUser.username}`}
                    bindtap={() => {
                      'background only';
                      onOpenMemberCv(peerUser.username);
                    }}
                  >
                    <NavIcon name="external-link" size={16} color={primaryIconColor} />
                    <text className="chat-info-action-text" text-maxline="1">
                      {`${t('chat.viewCv')} (@${peerUser.username})`}
                    </text>
                  </view>
                )}

                {showBubbleOrb && (
                  <view
                    className="chat-info-action-btn chat-info-action-btn--accent"
                    accessibility-element={true}
                    accessibility-label={
                      isCurrentConvBubbleActive
                        ? t('chatBubble.closeBubbleAction')
                        : t('chatBubble.openBubbleAction')
                    }
                    accessibility-traits="button"
                    bindtap={() => {
                      'background only';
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
                      size={16}
                      color={
                        isCurrentConvBubbleActive ? 'var(--danger-ink)' : 'var(--accent-ink)'
                      }
                      filled={isCurrentConvBubbleActive}
                    />
                    <text className="chat-info-action-text" text-maxline="1">
                      {isCurrentConvBubbleActive
                        ? t('chatBubble.closeBubbleAction')
                        : t('chatBubble.openBubbleAction')}
                    </text>
                  </view>
                )}
              </view>

              {!!bubbleFeedback && (
                <view className="status-banner chat-bubble-feedback-banner">
                  <text className="status-banner-text">{bubbleFeedback}</text>
                </view>
              )}
            </view>

            {isGroup && (
              <ChatInfoMembersSection
                t={t}
                authUserId={authUserId}
                selectedConversationId={selectedConversationId}
                primaryIconColor={primaryIconColor}
                mutedIconColor={mutedIconColor}
                selectedPillIconColor={selectedPillIconColor}
                effectiveGroupMemberCount={effectiveGroupMemberCount}
                remainingGroupSlots={remainingGroupSlots}
                membersList={membersList}
                presenceByUserId={presenceByUserId}
                addMembersOpen={addMembersOpen}
                onToggleAddMembersOpen={onToggleAddMembersOpen}
                onCancelAddMembers={onCancelAddMembers}
                addMemberSearch={addMemberSearch}
                onAddMemberSearchChange={onAddMemberSearchChange}
                selectedAddUsers={selectedAddUsers}
                selectedAddIdSet={selectedAddIdSet}
                addableGroupUsers={addableGroupUsers}
                directoryLoading={directoryLoading}
                addingMembers={addingMembers}
                addMembersError={addMembersError}
                memberFeedback={memberFeedback}
                onDismissMemberFeedback={onDismissMemberFeedback}
                onToggleAddMember={onToggleAddMember}
                onRemoveSelectedAddMember={onRemoveSelectedAddMember}
                onSubmitAddMembers={onSubmitAddMembers}
                editingNicknameMemberId={editingNicknameMemberId}
                nicknameDraft={nicknameDraft}
                onNicknameDraftChange={onNicknameDraftChange}
                nicknameSaving={nicknameSaving}
                nicknameError={nicknameError}
                onStartEditNickname={onStartEditNickname}
                onCancelEditNickname={onCancelEditNickname}
                onSaveMemberNickname={onSaveMemberNickname}
                onStartDirectChat={onStartDirectChat}
                onOpenMemberCv={onOpenMemberCv}
                failedImages={failedImages}
                onImageError={onImageError}
              />
            )}

            <ChatInfoSharedSection
              t={t}
              authToken={authToken}
              primaryIconColor={primaryIconColor}
              mutedIconColor={mutedIconColor}
              sharedMediaInThread={sharedMediaInThread}
              sharedFilesInThread={sharedFilesInThread}
              sharedPostsInThread={sharedPostsInThread}
              failedImages={failedImages}
              onImageError={onImageError}
              onOpenMediaViewer={onOpenMediaViewer}
              onDownloadAttachment={onDownloadAttachment}
              onOpenSharedPost={onOpenSharedPost}
            />
          </view>
        </scroll-view>

        <view className="chat-sheet-footer">
          <view
            className="chat-secondary-btn chat-sheet-done-btn"
            accessibility-element
            accessibility-label={t('header.close')}
            bindtap={onClose}
          >
            <text className="chat-secondary-btn-text">{t('header.close')}</text>
          </view>
        </view>
      </view>
    </view>
  );
}
