import { resolveMediaUrl } from '../../api/client';
import type { EmojiCategoryId } from '../../lib/emojiCatalog';
import type { CaretSelection } from '../../lib/inputCaret';
import { clampKeyboardTrayHeight } from '../../lib/keyboardMetrics';
import type { CallContextValue } from '../../store/CallContext';
import type { ChatBubbleContextValue } from '../../store/ChatBubbleContext';
import type {
  IChatAttachment,
  IChatConversation,
  IChatMessage,
  IChatParticipant,
  IChatReplyPreview,
  IChatSticker,
  IChatStickerPack,
  IChatUserDirectory,
  IChatUserPresence,
  ISharedPostPreview,
  LanguageCode,
} from '../../types/models';
import { formatLastSeenLabel, type TranslateFn } from '../../utils/time';
import { ChatComposerContent } from './ChatComposer';
import { ChatInfoSheet } from './ChatInfoSheet';
import { ChatInlineEmojiTrayContent } from './ChatInlineEmojiTray';
import { ChatMessageItem } from './ChatMessageItem';
import { ChatMoreMenuPopover, ChatThreadHeaderContent } from './ChatThreadHeader';
import { resolveConversationDisplay, resolveUserPresence } from './chatHelpers';
import type {
  ActiveSwipeState,
  ChatScrollEventLike,
  MessagePressEventLike,
} from './chatTypes';

export interface ChatThreadViewProps {
  t: TranslateFn;
  locale: LanguageCode;
  authToken: string | null;
  authUserId: string | null;
  primaryIconColor: string;
  mutedIconColor: string;
  selectedPillIconColor: string;
  isBubbleMode: boolean;
  selectedConversationId: string;
  activeConversation: IChatConversation | null;
  activeMessages: IChatMessage[];
  chatConnected: boolean;
  messagesLoading: boolean;
  messagesError: string | null;
  presenceByUserId: Record<string, IChatUserPresence>;
  chatBubble: ChatBubbleContextValue | null;
  callCtx: CallContextValue | null;
  threadMediaAttachments: IChatAttachment[];
  sharedMediaInThread: IChatAttachment[];
  sharedFilesInThread: IChatAttachment[];
  sharedPostsInThread: ISharedPostPreview[];
  memberNameMap: Map<string, string>;
  failedImages: Record<string, boolean>;
  onImageError: (key: string) => void;
  onRefreshMessages: () => void;
  onBackToList: () => void;
  onOpenSharedPost: (post: ISharedPostPreview) => void;
  moreMenuOpen: boolean;
  setMoreMenuOpen: (updater: boolean | ((prev: boolean) => boolean)) => void;
  // Scroll & keyboard
  measuredKeyboardHeightDp: number;
  threadViewportHeightPx: number;
  maxThreadViewportHeightRef: { current: number };
  handleThreadLayoutChange: (event: { detail?: { height?: number; width?: number } }) => void;
  handleMessagesScroll: (event?: ChatScrollEventLike) => void;
  // Gestures
  quickReactMessageId: string | null;
  setQuickReactMessageId: (id: string | null) => void;
  quickReactPlacement: 'top' | 'bottom';
  replyingTo: IChatReplyPreview | null;
  activeSwipe: ActiveSwipeState | null;
  highlightedMessageId: string | null;
  clearLongPressTimer: (markCancelled?: boolean) => void;
  handleStartQuoteMessage: (msg: IChatMessage) => void;
  handleCancelQuote: () => void;
  startMessageSwipe: (msgId: string, event?: MessagePressEventLike) => void;
  moveActiveSwipe: (event?: MessagePressEventLike, expectedMsgId?: string) => void;
  endActiveSwipe: (cancelled: boolean, expectedMsgId?: string) => void;
  handleJumpToQuotedMessage: (targetMessageId: string) => void;
  startMessageLongPress: (
    msgId: string,
    source: 'touch' | 'mouse',
    event?: MessagePressEventLike,
    msgIndex?: number,
  ) => void;
  moveAnyActiveLongPress: (event?: MessagePressEventLike, expectedMsgId?: string) => void;
  handleNativeLongPress: (msgId: string, event: MessagePressEventLike, msgIndex: number) => void;
  shouldSuppressMessageTap: (msgId: string) => boolean;
  // Composer & picker
  messageDraft: string;
  emojiPickerOpen: boolean;
  pickerTab: 'emoji' | 'sticker';
  emojiCategory: EmojiCategoryId;
  setEmojiCategory: (cat: EmojiCategoryId) => void;
  recentEmojis: string[];
  stickerPacks: IChatStickerPack[];
  activeStickerPackId: string;
  setActiveStickerPackId: (packId: string) => void;
  recentStickerKeys: string[];
  stickerCooldownRemainingMs: number;
  stickerFeedback: string | null;
  reactionPickerMessageId: string | null;
  composerFocused: boolean;
  composerActionsCollapsed: boolean;
  composerSelection: CaretSelection | null;
  composerSelectionVersion: number;
  handleComposerSelectionChange: (sel: CaretSelection) => void;
  handleComposerInputChange: (next: string) => void;
  handleExpandComposerActions: () => void;
  handleComposerInputWrapTap: () => void;
  handleComposerFocus: () => void;
  handleComposerBlur: () => void;
  closeEmojiPicker: () => void;
  handleToggleComposerEmojiPicker: () => void;
  handleSelectPickerTab: (tab: 'emoji' | 'sticker') => void;
  handleOpenReactionEmojiPicker: (messageId: string) => void;
  // Messaging
  sendingMessage: boolean;
  uploadingAttachment: boolean;
  sendError: string | null;
  setSendError: (err: string | null) => void;
  attachmentError: string | null;
  setAttachmentError: (err: string | null) => void;
  handleSendMessage: (overrideText?: string) => Promise<void>;
  handlePickAndUploadAttachment: (mode: 'media' | 'file') => Promise<void>;
  handleDownloadAttachment: (att: IChatAttachment) => Promise<void>;
  handleOpenMediaViewer: (gallery: IChatAttachment[], activeId: string) => Promise<void>;
  handleToggleReaction: (messageId: string, emoji: string) => Promise<void>;
  handleSendSticker: (sticker: IChatSticker) => Promise<void>;
  handleSelectEmoji: (emoji: string) => void;
  // Group & info sheet
  chatInfoOpen: boolean;
  handleOpenChatInfo: () => void;
  closeChatInfoSheet: () => void;
  bubbleFeedback: string | null;
  groupAvatarUploading: boolean;
  groupAvatarRemoving: boolean;
  groupAvatarError: string | null;
  effectiveGroupMemberCount: number;
  remainingGroupSlots: number;
  addMembersOpen: boolean;
  setAddMembersOpen: (updater: boolean | ((prev: boolean) => boolean)) => void;
  addMemberSearch: string;
  setAddMemberSearch: (val: string) => void;
  selectedAddUsers: IChatUserDirectory[];
  setSelectedAddUsers: (users: IChatUserDirectory[]) => void;
  selectedAddIdSet: Set<string>;
  addableGroupUsers: IChatUserDirectory[];
  directoryLoading: boolean;
  addingMembers: boolean;
  addMembersError: string | null;
  setAddMembersError: (err: string | null) => void;
  memberFeedback: string | null;
  setMemberFeedback: (msg: string | null) => void;
  editingNicknameMemberId: string | null;
  setEditingNicknameMemberId: (id: string | null) => void;
  nicknameDraft: string;
  setNicknameDraft: (val: string) => void;
  nicknameSaving: boolean;
  nicknameError: string | null;
  setNicknameError: (err: string | null) => void;
  handleUploadGroupAvatar: () => Promise<void>;
  handleRemoveGroupAvatar: () => Promise<void>;
  handleOpenMemberCv: (username: string) => void;
  handleOpenNativeBubble: (conversationId: string) => Promise<void>;
  handleCloseNativeBubble: (conversationId: string) => Promise<void>;
  handleToggleAddMember: (user: IChatUserDirectory) => void;
  handleRemoveSelectedAddMember: (userId: string) => void;
  handleSubmitAddMembers: () => Promise<void>;
  handleStartEditNickname: (member: IChatParticipant) => void;
  handleSaveMemberNickname: (memberId: string, clear?: boolean) => Promise<void>;
  handleStartDirectChat: (member: IChatParticipant) => Promise<void>;
}

export function ChatThreadView(props: ChatThreadViewProps) {
  const {
    t,
    locale,
    authToken,
    authUserId,
    primaryIconColor,
    mutedIconColor,
    selectedPillIconColor,
    isBubbleMode,
    selectedConversationId,
    activeConversation,
    activeMessages,
    chatConnected,
    messagesLoading,
    messagesError,
    presenceByUserId,
    chatBubble,
    callCtx,
    threadMediaAttachments,
    sharedMediaInThread,
    sharedFilesInThread,
    sharedPostsInThread,
    memberNameMap,
    failedImages,
    onImageError,
    onRefreshMessages,
    onBackToList,
    onOpenSharedPost,
    moreMenuOpen,
    setMoreMenuOpen,
  } = props;

  const targetConvId = activeConversation?.id ?? selectedConversationId;
  const supportsNativeBubble = Boolean(
    chatBubble && chatBubble.nativeBubbleStatus.bubblesSupported,
  );
  const showBubbleOrb = !isBubbleMode && supportsNativeBubble;
  const convDisplay = activeConversation
    ? resolveConversationDisplay(activeConversation, t)
    : { title: t('chat.title'), avatarUrl: '', initials: 'CH', subtitle: '' };
  const isGroup = activeConversation?.kind === 'group';
  const peerUser = activeConversation?.peerUser ?? null;
  const membersList = activeConversation?.members ?? [];
  const peerPresence = !isGroup && peerUser ? resolveUserPresence(peerUser, presenceByUserId) : null;
  const isPeerOnline = Boolean(peerPresence?.isOnline);
  const onlineGroupMemberCount = isGroup
    ? membersList.filter((m) => resolveUserPresence(m, presenceByUserId).isOnline).length
    : 0;
  const directPresenceSubtitle = peerPresence
    ? peerPresence.isOnline
      ? t('chat.onlineNow')
      : peerPresence.lastSeenAt
        ? formatLastSeenLabel(peerPresence.lastSeenAt, t, locale) || convDisplay.subtitle
        : convDisplay.subtitle
    : convDisplay.subtitle;
  const headerSubtitle = isGroup
    ? onlineGroupMemberCount > 0
      ? t('chat.membersOnlineCount', {
          total: props.effectiveGroupMemberCount,
          online: onlineGroupMemberCount,
        })
      : t('chat.membersCount', { count: props.effectiveGroupMemberCount })
    : directPresenceSubtitle;
  const showHeaderOnlineDot = isGroup ? onlineGroupMemberCount > 0 : isPeerOnline;
  const resolvedHeaderAvatar = resolveMediaUrl(convDisplay.avatarUrl);
  const headerAvatarKey = `thread-header-${selectedConversationId}-${resolvedHeaderAvatar}`;
  const isCurrentConvBubbleActive = Boolean(
    targetConvId && chatBubble?.activeBubbleIds.includes(targetConvId),
  );
  const conversationActiveCall = targetConvId
    ? (callCtx?.activeCallsByConversation[targetConvId] ?? null)
    : null;
  const isConversationCallLive = Boolean(
    conversationActiveCall &&
      (conversationActiveCall.status === 'ringing' ||
        conversationActiveCall.status === 'active'),
  );
  const isJoinedThisCall = Boolean(
    conversationActiveCall && callCtx?.activeCall?.id === conversationActiveCall.id,
  );
  const callErrorMessage = !props.chatInfoOpen ? (callCtx?.callError ?? null) : null;
  const hasDraft = props.messageDraft.trim().length > 0;
  const isSendActive = hasDraft && !props.sendingMessage;
  const isReactionMode = Boolean(props.reactionPickerMessageId);
  const effectiveTab: 'emoji' | 'sticker' = isReactionMode ? 'emoji' : props.pickerTab;
  const inlineTrayHeightPx = clampKeyboardTrayHeight(
    props.measuredKeyboardHeightDp > 0 ? props.measuredKeyboardHeightDp : null,
    props.maxThreadViewportHeightRef.current || props.threadViewportHeightPx || null,
  );
  const threadShellStyle = `--cnc-keyboard-height:${inlineTrayHeightPx}px;`;
  const inlineTrayStyle = props.emojiPickerOpen
    ? `height:calc(${inlineTrayHeightPx}px + max(var(--safe-bottom, 0px), env(safe-area-inset-bottom, 0px)));--cnc-keyboard-height:${inlineTrayHeightPx}px;`
    : 'height:0px;';
  const messagesListClass = [
    'chat-messages-list',
    !chatConnected ? 'chat-messages-list--offline' : '',
    isConversationCallLive ? 'chat-messages-list--has-call-banner' : '',
    messagesError ? 'chat-messages-list--has-error' : '',
    props.sendError ? 'chat-messages-list--has-send-error' : '',
    props.uploadingAttachment || props.attachmentError
      ? 'chat-messages-list--has-attachment'
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <view
      className="chat-thread-shell"
      style={threadShellStyle}
      bindlayoutchange={props.handleThreadLayoutChange}
      bindmousemove={(evt: MessagePressEventLike) => {
        'background only';
        props.moveAnyActiveLongPress(evt);
      }}
      bindtouchmove={(evt: MessagePressEventLike) => {
        'background only';
        props.moveAnyActiveLongPress(evt);
        props.moveActiveSwipe(evt);
      }}
      bindmouseup={() => {
        'background only';
        props.clearLongPressTimer(false);
      }}
      bindtouchend={() => {
        'background only';
        props.clearLongPressTimer(false);
        props.endActiveSwipe(false);
      }}
      bindtouchcancel={() => {
        'background only';
        props.clearLongPressTimer(true);
        props.endActiveSwipe(true);
      }}
    >
      <view className="chat-thread-header">
        <ChatThreadHeaderContent
          t={t}
          primaryIconColor={primaryIconColor}
          selectedPillIconColor={selectedPillIconColor}
          isBubbleMode={isBubbleMode}
          targetConvId={targetConvId}
          convTitle={convDisplay.title}
          convInitials={convDisplay.initials}
          resolvedHeaderAvatar={resolvedHeaderAvatar}
          headerAvatarKey={headerAvatarKey}
          isGroup={isGroup}
          isPeerOnline={isPeerOnline}
          headerSubtitle={headerSubtitle}
          showHeaderOnlineDot={showHeaderOnlineDot}
          chatConnected={chatConnected}
          chatInfoOpen={props.chatInfoOpen}
          bubbleFeedback={props.bubbleFeedback}
          moreMenuOpen={moreMenuOpen}
          onToggleMoreMenu={() => {
            'background only';
            setMoreMenuOpen((prev) => !prev);
          }}
          onCloseMoreMenu={() => {
            'background only';
            setMoreMenuOpen(false);
          }}
          onBack={onBackToList}
          onOpenChatInfo={props.handleOpenChatInfo}
          failedImages={failedImages}
          onImageError={onImageError}
          chatBubble={chatBubble}
          callCtx={callCtx}
          conversationActiveCall={conversationActiveCall}
          isConversationCallLive={isConversationCallLive}
          isJoinedThisCall={isJoinedThisCall}
          callErrorMessage={callErrorMessage}
        />
      </view>

      <scroll-view
        id="chat-messages-scroll"
        className={
          props.quickReactMessageId
            ? 'chat-messages-scroll chat-messages-scroll--reacting'
            : 'chat-messages-scroll'
        }
        scroll-orientation="vertical"
        bindscroll={props.handleMessagesScroll}
        bindscrollend={props.handleMessagesScroll}
      >
        <view className={messagesListClass}>
          {Boolean(props.quickReactMessageId) && (
            <view
              className="chat-reaction-scrim"
              accessibility-element={true}
              accessibility-label={t('header.close')}
              accessibility-traits="button"
              bindtap={() => {
                'background only';
                props.setQuickReactMessageId(null);
              }}
            />
          )}
          {!!messagesError && (
            <view className="status-banner status-banner--error chat-thread-error-banner">
              <text className="status-banner-text status-banner-text--error">
                {messagesError}
              </text>
              <view
                className="chat-secondary-btn chat-error-retry-btn"
                accessibility-element={true}
                accessibility-label={t('chat.refresh')}
                bindtap={onRefreshMessages}
              >
                <text className="chat-secondary-btn-text">{t('chat.refresh')}</text>
              </view>
            </view>
          )}

          {messagesLoading && activeMessages.length === 0 ? (
            <view className="chat-empty-box">
              <text className="muted-text">{t('chat.loadingMessages')}</text>
            </view>
          ) : activeMessages.length === 0 && !messagesError ? (
            <view className="chat-empty-box">
              <text className="muted-text">{t('chat.emptyMessages')}</text>
            </view>
          ) : activeMessages.length === 0 ? null : (
            activeMessages.map((msg, index) => (
              <ChatMessageItem
                key={msg.id}
                t={t}
                locale={locale}
                authToken={authToken}
                authUserId={authUserId}
                primaryIconColor={primaryIconColor}
                mutedIconColor={mutedIconColor}
                isGroup={isGroup}
                activeConversation={activeConversation}
                msg={msg}
                prevMsg={index > 0 ? activeMessages[index - 1] : undefined}
                nextMsg={
                  index < activeMessages.length - 1 ? activeMessages[index + 1] : undefined
                }
                index={index}
                quickReactMessageId={props.quickReactMessageId}
                quickReactPlacement={props.quickReactPlacement}
                highlightedMessageId={props.highlightedMessageId}
                activeSwipe={props.activeSwipe}
                threadMediaAttachments={threadMediaAttachments}
                memberNameMap={memberNameMap}
                failedImages={failedImages}
                onImageError={onImageError}
                onNativeLongPress={props.handleNativeLongPress}
                onStartLongPress={props.startMessageLongPress}
                onMoveLongPress={props.moveAnyActiveLongPress}
                onClearLongPress={props.clearLongPressTimer}
                onStartSwipe={props.startMessageSwipe}
                onMoveSwipe={props.moveActiveSwipe}
                onEndSwipe={props.endActiveSwipe}
                shouldSuppressMessageTap={props.shouldSuppressMessageTap}
                onJumpToQuotedMessage={props.handleJumpToQuotedMessage}
                onToggleReaction={(messageId, emoji) => {
                  'background only';
                  void props.handleToggleReaction(messageId, emoji);
                }}
                onOpenReactionEmojiPicker={props.handleOpenReactionEmojiPicker}
                onStartQuoteMessage={props.handleStartQuoteMessage}
                onOpenMediaViewer={(gallery, activeId) => {
                  'background only';
                  void props.handleOpenMediaViewer(gallery, activeId);
                }}
                onDownloadAttachment={(att) => {
                  'background only';
                  void props.handleDownloadAttachment(att);
                }}
                onOpenSharedPost={onOpenSharedPost}
              />
            ))
          )}
        </view>
      </scroll-view>

      <view
        className={
          props.emojiPickerOpen ? 'chat-composer chat-composer--tray-open' : 'chat-composer'
        }
      >
        <ChatComposerContent
          t={t}
          locale={locale}
          authToken={authToken}
          primaryIconColor={primaryIconColor}
          mutedIconColor={mutedIconColor}
          selectedPillIconColor={selectedPillIconColor}
          activeConversation={activeConversation}
          emojiPickerOpen={props.emojiPickerOpen}
          reactionPickerMessageId={props.reactionPickerMessageId}
          uploadingAttachment={props.uploadingAttachment}
          attachmentError={props.attachmentError}
          onDismissAttachmentError={() => {
            'background only';
            props.setAttachmentError(null);
          }}
          sendError={props.sendError}
          onDismissSendError={() => {
            'background only';
            props.setSendError(null);
          }}
          composerActionsCollapsed={props.composerActionsCollapsed}
          onExpandComposerActions={props.handleExpandComposerActions}
          onPickAndUploadAttachment={(mode) => {
            'background only';
            void props.handlePickAndUploadAttachment(mode);
          }}
          replyingTo={props.replyingTo}
          onCancelQuote={props.handleCancelQuote}
          composerFocused={props.composerFocused}
          messageDraft={props.messageDraft}
          onComposerInputChange={props.handleComposerInputChange}
          composerSelection={props.composerSelection}
          composerSelectionVersion={props.composerSelectionVersion}
          onComposerSelectionChange={props.handleComposerSelectionChange}
          onComposerInputWrapTap={props.handleComposerInputWrapTap}
          onComposerFocus={props.handleComposerFocus}
          onComposerBlur={props.handleComposerBlur}
          onToggleComposerEmojiPicker={props.handleToggleComposerEmojiPicker}
          onSendMessage={(overrideText) => {
            'background only';
            void props.handleSendMessage(overrideText);
          }}
          sendingMessage={props.sendingMessage}
          isSendActive={isSendActive}
          failedImages={failedImages}
          onImageError={onImageError}
        />
      </view>

      <view
        id="chat-inline-emoji-tray"
        className={
          props.emojiPickerOpen
            ? 'chat-inline-tray chat-inline-tray--open'
            : 'chat-inline-tray chat-inline-tray--closed'
        }
        style={inlineTrayStyle}
        catchtap={() => {
          'background only';
        }}
      >
        {props.emojiPickerOpen && (
          <ChatInlineEmojiTrayContent
            t={t}
            locale={locale}
            primaryIconColor={primaryIconColor}
            selectedPillIconColor={selectedPillIconColor}
            isReactionMode={isReactionMode}
            effectiveTab={effectiveTab}
            emojiCategory={props.emojiCategory}
            recentEmojis={props.recentEmojis}
            stickerPacks={props.stickerPacks}
            activeStickerPackId={props.activeStickerPackId}
            recentStickerKeys={props.recentStickerKeys}
            stickerCooldownRemainingMs={props.stickerCooldownRemainingMs}
            stickerFeedback={props.stickerFeedback}
            onSelectPickerTab={props.handleSelectPickerTab}
            onSelectEmojiCategory={props.setEmojiCategory}
            onSelectEmoji={props.handleSelectEmoji}
            onSelectStickerPack={props.setActiveStickerPackId}
            onSendSticker={(sticker) => {
              'background only';
              void props.handleSendSticker(sticker);
            }}
            onClose={props.closeEmojiPicker}
          />
        )}
      </view>

      {moreMenuOpen && !isBubbleMode && (
        <ChatMoreMenuPopover
          t={t}
          primaryIconColor={primaryIconColor}
          isGroup={isGroup}
          showBubbleOrb={showBubbleOrb}
          targetConvId={targetConvId}
          isCurrentConvBubbleActive={isCurrentConvBubbleActive}
          onClose={() => {
            'background only';
            setMoreMenuOpen(false);
          }}
          onOpenChatInfo={props.handleOpenChatInfo}
          onOpenNativeBubble={(id) => {
            'background only';
            void props.handleOpenNativeBubble(id);
          }}
          onCloseNativeBubble={(id) => {
            'background only';
            void props.handleCloseNativeBubble(id);
          }}
        />
      )}

      {props.chatInfoOpen && (
        <ChatInfoSheet
          t={t}
          authToken={authToken}
          authUserId={authUserId}
          selectedConversationId={selectedConversationId}
          targetConvId={targetConvId}
          primaryIconColor={primaryIconColor}
          mutedIconColor={mutedIconColor}
          selectedPillIconColor={selectedPillIconColor}
          isGroup={isGroup}
          isPeerOnline={isPeerOnline}
          peerUser={peerUser}
          convTitle={convDisplay.title}
          convInitials={convDisplay.initials}
          headerSubtitle={headerSubtitle}
          resolvedHeaderAvatar={resolvedHeaderAvatar}
          headerAvatarKey={headerAvatarKey}
          chatConnected={chatConnected}
          messagesLoading={messagesLoading}
          showBubbleOrb={showBubbleOrb}
          isCurrentConvBubbleActive={isCurrentConvBubbleActive}
          bubbleFeedback={props.bubbleFeedback}
          groupAvatarUploading={props.groupAvatarUploading}
          groupAvatarRemoving={props.groupAvatarRemoving}
          groupAvatarError={props.groupAvatarError}
          onUploadGroupAvatar={() => {
            'background only';
            void props.handleUploadGroupAvatar();
          }}
          onRemoveGroupAvatar={() => {
            'background only';
            void props.handleRemoveGroupAvatar();
          }}
          onRefreshMessages={onRefreshMessages}
          onOpenMemberCv={props.handleOpenMemberCv}
          onOpenNativeBubble={(id) => {
            'background only';
            void props.handleOpenNativeBubble(id);
          }}
          onCloseNativeBubble={(id) => {
            'background only';
            void props.handleCloseNativeBubble(id);
          }}
          onClose={props.closeChatInfoSheet}
          effectiveGroupMemberCount={props.effectiveGroupMemberCount}
          remainingGroupSlots={props.remainingGroupSlots}
          membersList={membersList}
          presenceByUserId={presenceByUserId}
          addMembersOpen={props.addMembersOpen}
          onToggleAddMembersOpen={() => {
            'background only';
            props.setAddMembersOpen((prev) => !prev);
            props.setAddMembersError(null);
          }}
          onCancelAddMembers={() => {
            'background only';
            props.setAddMembersOpen(false);
            props.setSelectedAddUsers([]);
            props.setAddMemberSearch('');
            props.setAddMembersError(null);
          }}
          addMemberSearch={props.addMemberSearch}
          onAddMemberSearchChange={props.setAddMemberSearch}
          selectedAddUsers={props.selectedAddUsers}
          selectedAddIdSet={props.selectedAddIdSet}
          addableGroupUsers={props.addableGroupUsers}
          directoryLoading={props.directoryLoading}
          addingMembers={props.addingMembers}
          addMembersError={props.addMembersError}
          memberFeedback={props.memberFeedback}
          onDismissMemberFeedback={() => {
            'background only';
            props.setMemberFeedback(null);
          }}
          onToggleAddMember={props.handleToggleAddMember}
          onRemoveSelectedAddMember={props.handleRemoveSelectedAddMember}
          onSubmitAddMembers={() => {
            'background only';
            void props.handleSubmitAddMembers();
          }}
          editingNicknameMemberId={props.editingNicknameMemberId}
          nicknameDraft={props.nicknameDraft}
          onNicknameDraftChange={(val) => {
            'background only';
            props.setNicknameDraft(val);
            if (props.nicknameError) {
              props.setNicknameError(null);
            }
          }}
          nicknameSaving={props.nicknameSaving}
          nicknameError={props.nicknameError}
          onStartEditNickname={props.handleStartEditNickname}
          onCancelEditNickname={() => {
            'background only';
            props.setEditingNicknameMemberId(null);
            props.setNicknameDraft('');
            props.setNicknameError(null);
          }}
          onSaveMemberNickname={(memberId, clear) => {
            'background only';
            void props.handleSaveMemberNickname(memberId, clear);
          }}
          onStartDirectChat={(member) => {
            'background only';
            void props.handleStartDirectChat(member);
          }}
          sharedMediaInThread={sharedMediaInThread}
          sharedFilesInThread={sharedFilesInThread}
          sharedPostsInThread={sharedPostsInThread}
          onOpenMediaViewer={(gallery, activeId) => {
            'background only';
            void props.handleOpenMediaViewer(gallery, activeId);
          }}
          onDownloadAttachment={(att) => {
            'background only';
            void props.handleDownloadAttachment(att);
          }}
          onOpenSharedPost={onOpenSharedPost}
          failedImages={failedImages}
          onImageError={onImageError}
        />
      )}
    </view>
  );
}
