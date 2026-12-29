import { useCallback, useEffect, useMemo, useState } from '@lynx-js/react';

import type { StagedMediaItem, UploadProgressEvent } from '../../api/chatMediaBridge';
import { resolveMediaUrl } from '../../api/client';
import { NavIcon } from '../../components/NavIcons';
import type { ComposerFsmSnapshot } from '../../lib/composerFsm';
import type { EmojiCategoryId } from '../../lib/emojiCatalog';
import type { CaretSelection } from '../../lib/inputCaret';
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
import { ChatMessageList } from './ChatMessageList';
import { ChatMoreMenuPopover, ChatThreadHeaderContent } from './ChatThreadHeader';
import { resolveConversationDisplay, resolveUserPresence } from './chatHelpers';
import type {
  ActiveSwipeState,
  ChatScrollEventLike,
  MessagePressEventLike,
} from './chatTypes';
import type { FailedTextMessageEntry } from './useChatMessagingActions';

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
  visibleMessageLimit: number;
  chatConnected: boolean;
  messagesLoading: boolean;
  messagesError: string | null;
  hasMoreOlder: boolean;
  hasNewerMessages: boolean;
  loadingOlderMessages: boolean;
  onLoadOlderMessages: () => void;
  onJumpToLatest: () => void;
  presenceByUserId: Record<string, IChatUserPresence>;
  chatBubble: ChatBubbleContextValue | null;
  callCtx: CallContextValue | null;
  threadMediaAttachments: IChatAttachment[];
  sharedMediaInThread: IChatAttachment[];
  sharedFilesInThread: IChatAttachment[];
  sharedPostsInThread: ISharedPostPreview[];
  membersById: ReadonlyMap<string, IChatParticipant>;
  memberNameMap: Map<string, string>;
  failedImages: Record<string, boolean>;
  onImageError: (key: string) => void;
  onRefreshMessages: () => void;
  onBackToList: () => void;
  onOpenSharedPost: (post: ISharedPostPreview) => void;
  moreMenuOpen: boolean;
  setMoreMenuOpen: (updater: boolean | ((prev: boolean) => boolean)) => void;
  // Scroll, keyboard & FSM slot
  composerFsm: ComposerFsmSnapshot;
  isScrolledUp: boolean;
  unreadWhileScrolledUp: number;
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
  pickerSearchQuery: string;
  setPickerSearchQuery: (q: string) => void;
  handleEnterTraySearch: () => void;
  handleExitTraySearch: () => void;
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
  handleCompositionChange: (isComposing: boolean) => void;
  handleExpandComposerActions: () => void;
  handleComposerInputWrapTap: () => void;
  handleComposerFocus: () => void;
  handleComposerBlur: () => void;
  handleBackspaceGrapheme: () => void;
  handleClearRecentEmojis: () => void;
  handleClearRecentStickers: () => void;
  closeEmojiPicker: () => void;
  handleToggleComposerEmojiPicker: () => void;
  handleSelectPickerTab: (tab: 'emoji' | 'sticker') => void;
  handleOpenReactionEmojiPicker: (messageId: string) => void;
  // Messaging
  sendingMessage: boolean;
  sendingMessageIds: Record<string, boolean>;
  failedMessagesById: Record<string, FailedTextMessageEntry>;
  uploadingAttachment: boolean;
  activeUploadProgress: UploadProgressEvent | null;
  stagedMediaItems: StagedMediaItem[];
  handleRemoveStagedMediaItem: (stageId: string) => void;
  handleClearStagedMedia: () => void;
  handleCancelUpload: () => void;
  sendError: string | null;
  setSendError: (err: string | null) => void;
  attachmentError: string | null;
  setAttachmentError: (err: string | null) => void;
  handleSendMessage: (overrideText?: string) => Promise<void>;
  handleRetryFailedMessage: (optimisticId: string) => void;
  handleDismissFailedMessage: (optimisticId: string) => void;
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

let hasWarmedChatEmojiFont = false;
const EMOJI_CHAR_WARMUP_TEXT = '\uD83D\uDE00 \uD83D\uDE03 \uD83D\uDE04';
const EMOJI_PILL_WARMUP_TEXT =
  '\uD83D\uDE00 \uD83D\uDC4D \u2764\uFE0F \uD83D\uDC31 \u2615 \u26BD \uD83D\uDCBB \uD83C\uDFC1';
const EMOJI_PILL_ACTIVE_WARMUP_TEXT = '\uD83D\uDE00 \u263A\uFE0F';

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
    visibleMessageLimit,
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
    membersById,
    memberNameMap,
    failedImages,
    onImageError,
    onRefreshMessages,
    onBackToList,
    onOpenSharedPost,
    moreMenuOpen,
    setMoreMenuOpen,
    setAttachmentError,
    setSendError,
    handlePickAndUploadAttachment,
    handleSendMessage,
    handleSendSticker,
  } = props;

  // Pre-warm the 24px OS color emoji font face and 13px category icon glyphs once
  // per session in two sub-45ms idle steps so the very first Emoji Tray open stays smooth.
  const [emojiWarmStage, setEmojiWarmStage] = useState<0 | 1 | 2>(0);
  useEffect(() => {
    'background only';
    if (hasWarmedChatEmojiFont || props.emojiPickerOpen) {
      return;
    }
    let stage2Timer: ReturnType<typeof setTimeout> | null = null;
    let cleanupTimer: ReturnType<typeof setTimeout> | null = null;
    const stage1Timer = setTimeout(() => {
      'background only';
      if (hasWarmedChatEmojiFont) {
        return;
      }
      hasWarmedChatEmojiFont = true;
      setEmojiWarmStage(1);
      stage2Timer = setTimeout(() => {
        'background only';
        setEmojiWarmStage(2);
        cleanupTimer = setTimeout(() => {
          'background only';
          setEmojiWarmStage(0);
        }, 120);
      }, 90);
    }, 90);
    return () => {
      'background only';
      clearTimeout(stage1Timer);
      if (stage2Timer !== null) {
        clearTimeout(stage2Timer);
      }
      if (cleanupTimer !== null) {
        clearTimeout(cleanupTimer);
      }
    };
  }, [props.emojiPickerOpen]);

  const handleToggleMoreMenuStable = useCallback(() => {
    'background only';
    setMoreMenuOpen((prev) => !prev);
  }, [setMoreMenuOpen]);

  const handleCloseMoreMenuStable = useCallback(() => {
    'background only';
    setMoreMenuOpen(false);
  }, [setMoreMenuOpen]);

  const handleDismissAttachmentErrorStable = useCallback(() => {
    'background only';
    setAttachmentError(null);
  }, [setAttachmentError]);

  const handleDismissSendErrorStable = useCallback(() => {
    'background only';
    setSendError(null);
  }, [setSendError]);

  const handlePickAndUploadStable = useCallback(
    (mode: 'media' | 'file') => {
      'background only';
      void handlePickAndUploadAttachment(mode);
    },
    [handlePickAndUploadAttachment],
  );

  const handleSendMessageStable = useCallback(
    (overrideText?: string) => {
      'background only';
      void handleSendMessage(overrideText);
    },
    [handleSendMessage],
  );

  const handleSendStickerStable = useCallback(
    (sticker: IChatSticker) => {
      'background only';
      void handleSendSticker(sticker);
    },
    [handleSendSticker],
  );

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
  const hasStagedMedia = props.stagedMediaItems.length > 0;
  const isSendActive = (hasDraft || hasStagedMedia) && !props.uploadingAttachment;
  const isReactionMode = Boolean(props.reactionPickerMessageId);
  const effectiveTab: 'emoji' | 'sticker' = isReactionMode ? 'emoji' : props.pickerTab;

  // Atomic bottom-slot calculation from ComposerFsm:
  // bottomSlotHeight = Math.max(liveImeHeight, trayOpen ? trayHeight : 0) -> 0px double-height crush!
  const inlineTrayHeightPx = props.composerFsm.trayHeightDp;
  const traySpacerHeightPx = props.composerFsm.traySpacerHeightDp;
  const slotHolderHeightPx = props.composerFsm.slotHolderHeightDp;
  const threadShellStyle = `--cnc-keyboard-height:${inlineTrayHeightPx}px;`;
  const inlineTrayStyle = props.emojiPickerOpen
    ? props.composerFsm.liveImeHeightDp > 0
      ? `height:${traySpacerHeightPx}px;--cnc-keyboard-height:${inlineTrayHeightPx}px;`
      : `height:calc(${traySpacerHeightPx}px + max(var(--safe-bottom, 0px), env(safe-area-inset-bottom, 0px)));--cnc-keyboard-height:${inlineTrayHeightPx}px;`
    : 'height:0px;';
  const showJumpToLatest =
    (props.isScrolledUp || props.hasNewerMessages) && activeMessages.length > 0;

  const messagesListClass = useMemo(
    () =>
      [
        'chat-messages-list',
        !chatConnected ? 'chat-messages-list--offline' : '',
        isConversationCallLive ? 'chat-messages-list--has-call-banner' : '',
        messagesError ? 'chat-messages-list--has-error' : '',
        props.sendError ? 'chat-messages-list--has-send-error' : '',
        props.uploadingAttachment || props.attachmentError || hasStagedMedia
          ? 'chat-messages-list--has-attachment'
          : '',
      ]
        .filter(Boolean)
        .join(' '),
    [
      chatConnected,
      isConversationCallLive,
      messagesError,
      props.sendError,
      props.uploadingAttachment,
      props.attachmentError,
      hasStagedMedia,
    ],
  );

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
          onToggleMoreMenu={handleToggleMoreMenuStable}
          onCloseMoreMenu={handleCloseMoreMenuStable}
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
        <ChatMessageList
          t={t}
          locale={locale}
          authToken={authToken}
          authUserId={authUserId}
          primaryIconColor={primaryIconColor}
          mutedIconColor={mutedIconColor}
          selectedConversationId={selectedConversationId}
          isGroup={isGroup}
          membersById={membersById}
          activeMessages={activeMessages}
          visibleMessageLimit={visibleMessageLimit}
          messagesLoading={messagesLoading}
          messagesError={messagesError}
          messagesListClass={messagesListClass}
          hasMoreOlder={props.hasMoreOlder}
          loadingOlderMessages={props.loadingOlderMessages}
          onLoadOlderMessages={props.onLoadOlderMessages}
          onRefreshMessages={onRefreshMessages}
          quickReactMessageId={props.quickReactMessageId}
          setQuickReactMessageId={props.setQuickReactMessageId}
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
          onToggleReaction={props.handleToggleReaction}
          onOpenReactionEmojiPicker={props.handleOpenReactionEmojiPicker}
          onStartQuoteMessage={props.handleStartQuoteMessage}
          onOpenMediaViewer={props.handleOpenMediaViewer}
          onDownloadAttachment={props.handleDownloadAttachment}
          onOpenSharedPost={onOpenSharedPost}
          sendingMessageIds={props.sendingMessageIds}
          failedMessagesById={props.failedMessagesById}
          onRetryFailed={props.handleRetryFailedMessage}
          onDismissFailed={props.handleDismissFailedMessage}
        />
      </scroll-view>

      <view
        className={
          props.emojiPickerOpen
            ? 'chat-composer chat-composer--tray-open'
            : 'chat-composer'
        }
      >
        {showJumpToLatest && (
          <view className="chat-jump-latest-wrap">
            <view
              className="chat-jump-latest-pill"
              accessibility-element={true}
              accessibility-label={
                props.unreadWhileScrolledUp > 0
                  ? t('chat.jumpToLatestUnread', { count: props.unreadWhileScrolledUp })
                  : t('chat.jumpToLatest')
              }
              accessibility-traits="button"
              bindtap={props.onJumpToLatest}
            >
              <NavIcon name="chevron-down" size={16} color={primaryIconColor} />
              <text className="chat-jump-latest-text" text-maxline="1">
                {props.unreadWhileScrolledUp > 0
                  ? t('chat.jumpToLatestUnread', { count: props.unreadWhileScrolledUp })
                  : t('chat.jumpToLatest')}
              </text>
            </view>
          </view>
        )}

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
          uploadProgress={props.activeUploadProgress}
          stagedMediaItems={props.stagedMediaItems}
          onRemoveStagedMediaItem={props.handleRemoveStagedMediaItem}
          onClearStagedMedia={props.handleClearStagedMedia}
          onCancelUpload={props.handleCancelUpload}
          attachmentError={props.attachmentError}
          onDismissAttachmentError={handleDismissAttachmentErrorStable}
          sendError={props.sendError}
          onDismissSendError={handleDismissSendErrorStable}
          composerActionsCollapsed={props.composerActionsCollapsed}
          onExpandComposerActions={props.handleExpandComposerActions}
          onPickAndUploadAttachment={handlePickAndUploadStable}
          replyingTo={props.replyingTo}
          onCancelQuote={props.handleCancelQuote}
          composerFocused={props.composerFocused}
          messageDraft={props.messageDraft}
          onComposerInputChange={props.handleComposerInputChange}
          onCompositionChange={props.handleCompositionChange}
          composerSelection={props.composerSelection}
          composerSelectionVersion={props.composerSelectionVersion}
          onComposerSelectionChange={props.handleComposerSelectionChange}
          onComposerInputWrapTap={props.handleComposerInputWrapTap}
          onComposerFocus={props.handleComposerFocus}
          onComposerBlur={props.handleComposerBlur}
          onToggleComposerEmojiPicker={props.handleToggleComposerEmojiPicker}
          onSendMessage={handleSendMessageStable}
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
        style={
          !props.emojiPickerOpen && slotHolderHeightPx > 0
            ? `height:${slotHolderHeightPx}px;`
            : inlineTrayStyle
        }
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
            searchQuery={props.pickerSearchQuery}
            onSearchQueryChange={props.setPickerSearchQuery}
            onEnterSearch={props.handleEnterTraySearch}
            onExitSearch={props.handleExitTraySearch}
            onSelectPickerTab={props.handleSelectPickerTab}
            onSelectEmojiCategory={props.setEmojiCategory}
            onSelectEmoji={props.handleSelectEmoji}
            onBackspace={props.handleBackspaceGrapheme}
            onClearRecentEmojis={props.handleClearRecentEmojis}
            onClearRecentStickers={props.handleClearRecentStickers}
            onSelectStickerPack={props.setActiveStickerPackId}
            onSendSticker={handleSendStickerStable}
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
      {emojiWarmStage > 0 && !props.emojiPickerOpen && (
        <view className="chat-emoji-font-warmup-box">
          {emojiWarmStage === 1 ? (
            <text className="chat-emoji-font-warmup">{EMOJI_CHAR_WARMUP_TEXT}</text>
          ) : (
            <>
              <text className="chat-emoji-font-warmup chat-emoji-font-warmup--pill">
                {EMOJI_PILL_WARMUP_TEXT}
              </text>
              <text className="chat-emoji-font-warmup chat-emoji-font-warmup--pill-active">
                {EMOJI_PILL_ACTIVE_WARMUP_TEXT}
              </text>
            </>
          )}
        </view>
      )}
    </view>
  );
}
