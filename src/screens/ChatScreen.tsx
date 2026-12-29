import { useCallback, useMemo, useRef, useState } from '@lynx-js/react';

import {
  isChatImageAttachment,
  isChatVideoAttachment,
} from '../api/client';
import { useApp } from '../store/AppContext';
import { useOptionalCall } from '../store/CallContext';
import { useOptionalChatBubble } from '../store/ChatBubbleContext';
import type {
  IChatAttachment,
  IChatConversation,
  IChatMessage,
  IChatUserDirectory,
  ISharedPostPreview,
} from '../types/models';
import { ChatConversationList } from './chat/ChatConversationList';
import { ChatThreadView } from './chat/ChatThreadView';
import {
  CHAT_BOTTOM_THRESHOLD_PX,
  MAX_GROUP_MEMBERS,
  type ChatScreenProps,
  type ConversationFilter,
} from './chat/chatTypes';
import { useChatComposerAndPicker } from './chat/useChatComposerAndPicker';
import { useChatGestures } from './chat/useChatGestures';
import { useChatGroupAndBubbleActions } from './chat/useChatGroupAndBubbleActions';
import { useChatMessagingActions } from './chat/useChatMessagingActions';
import { useChatScrollAndKeyboard } from './chat/useChatScrollAndKeyboard';
import { useChatThreadLifecycle } from './chat/useChatThreadLifecycle';
import './ChatScreen.scss';

export { CHAT_BOTTOM_THRESHOLD_PX, MAX_GROUP_MEMBERS };
export type { ChatScreenProps };

export function ChatScreen({ initialConversationId }: ChatScreenProps) {
  if (__MAIN_THREAD__) {
    return <view className="chat-screen" />;
  }

  const {
    t,
    locale,
    theme,
    auth,
    navigateAuth,
    openPost,
    openExternalUrl,
    registerBackHandler,
    safeAreaTop,
    setChatThreadActive,
    isBubbleMode,
    chatNavigationNonce,
    clearChatRouteConversation,
    setActiveChatConversationId,
    chatConversations,
    chatConnected,
    chatLoading,
    chatListError,
    chatMessagesByConversation,
    presenceByUserId,
    refreshChatConversations,
    upsertChatConversation,
    appendChatMessage,
    replaceOptimisticChatMessage,
    removeChatMessage,
    updateChatMessageReactions,
    setConversationMessages,
    markChatRead,
    uploadGroupAvatar,
    removeGroupAvatar,
    updateGroupMemberNickname,
  } = useApp();
  const chatBubble = useOptionalChatBubble();
  const callCtx = useOptionalCall();

  const primaryIconColor = 'var(--color-01)';
  const mutedIconColor = 'var(--ink-muted)';
  const selectedPillIconColor = theme === 'dark' ? '#111318' : '#ffffff';

  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(
    initialConversationId ?? null,
  );
  const [filter, setFilter] = useState<ConversationFilter>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchUsers, setSearchUsers] = useState<IChatUserDirectory[]>([]);
  const [searchingUsers, setSearchingUsers] = useState<boolean>(false);
  const [listError, setListError] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [messagesLoading, setMessagesLoading] = useState<boolean>(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [messagesReloadTick, setMessagesReloadTick] = useState<number>(0);
  const [moreMenuOpen, setMoreMenuOpen] = useState<boolean>(false);

  const selectedConversationIdRef = useRef<string | null>(selectedConversationId);
  selectedConversationIdRef.current = selectedConversationId;
  const activeMessagesRef = useRef<IChatMessage[]>([]);
  const activeConversationRef = useRef<IChatConversation | null>(null);
  const clearSendErrorRef = useRef<() => void>(() => {
    'background only';
  });

  const isThreadOpen = auth.isLoggedIn && Boolean(selectedConversationId);

  const activeConversation = useMemo(() => {
    if (!selectedConversationId) {
      return null;
    }
    return chatConversations.find((c) => c.id === selectedConversationId) ?? null;
  }, [chatConversations, selectedConversationId]);
  activeConversationRef.current = activeConversation;

  const activeMessages = useMemo(() => {
    if (!selectedConversationId) {
      return [];
    }
    return chatMessagesByConversation[selectedConversationId] ?? [];
  }, [chatMessagesByConversation, selectedConversationId]);
  activeMessagesRef.current = activeMessages;

  const activeThreadMessagesEntry = selectedConversationId
    ? chatMessagesByConversation[selectedConversationId]
    : undefined;
  const latestMessage = activeMessages.length > 0 ? activeMessages[activeMessages.length - 1] : null;
  const latestMessageId = latestMessage?.id ?? null;
  const latestMessageSenderId = latestMessage?.sender?.id ?? null;

  const handleClearSendErrorBridge = useCallback(() => {
    'background only';
    clearSendErrorRef.current();
  }, []);

  const gestures = useChatGestures({
    safeAreaTop,
    activeMessagesRef,
    activeConversationRef,
    onClearSendError: handleClearSendErrorBridge,
  });

  const scroll = useChatScrollAndKeyboard({
    isThreadOpen,
    selectedConversationId,
    latestMessageId,
    latestMessageSenderId,
    currentUserId: auth.userId,
    onUserScrollStart: gestures.handleContainerScrollCancelGestures,
  });

  const handleDismissThreadOverlays = useCallback(() => {
    'background only';
    setMoreMenuOpen(false);
    gestures.setQuickReactMessageId(null);
  }, [gestures.setQuickReactMessageId]);

  const composer = useChatComposerAndPicker({
    isThreadOpen,
    selectedConversationId,
    isAtBottomRef: scroll.isAtBottomRef,
    scheduleKeyboardPinToBottom: scroll.scheduleKeyboardPinToBottom,
    onDismissThreadOverlays: handleDismissThreadOverlays,
  });

  const messaging = useChatMessagingActions({
    authToken: auth.token,
    authUserId: auth.userId,
    authUser: auth.user,
    locale,
    t,
    selectedConversationId,
    selectedConversationIdRef,
    activeConversationRef,
    chatMessagesByConversation,
    appendChatMessage,
    replaceOptimisticChatMessage,
    removeChatMessage,
    updateChatMessageReactions,
    upsertChatConversation,
    scrollMessagesToBottom: scroll.scrollMessagesToBottom,
    replyingToRef: gestures.replyingToRef,
    setReplyingTo: gestures.setReplyingTo,
    setQuickReactMessageId: gestures.setQuickReactMessageId,
    messageDraftRef: composer.messageDraftRef,
    setMessageDraft: composer.setMessageDraft,
    handleDraftChange: composer.handleDraftChange,
    emojiPickerOpenRef: composer.emojiPickerOpenRef,
    setEmojiPickerOpen: composer.setEmojiPickerOpen,
    reactionPickerMessageIdRef: composer.reactionPickerMessageIdRef,
    setReactionPickerMessageId: composer.setReactionPickerMessageId,
    setComposerFocused: composer.setComposerFocused,
    setComposerActionsCollapsed: composer.setComposerActionsCollapsed,
    composerSelectionRef: composer.composerSelectionRef,
    composerSelectionKnownRef: composer.composerSelectionKnownRef,
    setComposerSelection: composer.setComposerSelection,
    setComposerSelectionVersion: composer.setComposerSelectionVersion,
    getEffectiveComposerSelection: composer.getEffectiveComposerSelection,
    resetComposerSelection: composer.resetComposerSelection,
    setRecentEmojis: composer.setRecentEmojis,
    setRecentStickerKeys: composer.setRecentStickerKeys,
    stickerCooldownUntilRef: composer.stickerCooldownUntilRef,
    setStickerFeedback: composer.setStickerFeedback,
    showStickerFeedback: composer.showStickerFeedback,
    startStickerCooldown: composer.startStickerCooldown,
  });
  clearSendErrorRef.current = () => {
    'background only';
    messaging.setSendError(null);
  };

  const groupActions = useChatGroupAndBubbleActions({
    authToken: auth.token,
    authUserId: auth.userId,
    isBubbleMode,
    t,
    selectedConversationId,
    selectedConversationIdRef,
    activeConversation,
    chatBubble,
    upsertChatConversation,
    uploadGroupAvatar,
    removeGroupAvatar,
    updateGroupMemberNickname,
    openExternalUrl,
    setSelectedConversationId,
    setListError,
    setSearchQuery,
    setSearchUsers,
    setMoreMenuOpen,
  });

  useChatThreadLifecycle({
    t,
    authIsLoggedIn: auth.isLoggedIn,
    authToken: auth.token,
    initialConversationId,
    chatNavigationNonce,
    isBubbleMode,
    isThreadOpen,
    selectedConversationId,
    selectedConversationIdRef,
    setSelectedConversationId,
    activeConversation,
    activeThreadMessagesEntry,
    messagesReloadTick,
    setMessagesLoading,
    setMessagesError,
    setListError,
    searchQuery,
    setSearchUsers,
    setSearchingUsers,
    moreMenuOpen,
    setMoreMenuOpen,
    newGroupOpen: groupActions.newGroupOpen,
    closeNewGroupSheet: groupActions.closeNewGroupSheet,
    chatInfoOpen: groupActions.chatInfoOpen,
    closeChatInfoSheet: groupActions.closeChatInfoSheet,
    addMembersOpen: groupActions.addMembersOpen,
    setAddMembersOpen: groupActions.setAddMembersOpen,
    setAddMemberSearch: groupActions.setAddMemberSearch,
    setAddMembersError: groupActions.setAddMembersError,
    editingNicknameMemberId: groupActions.editingNicknameMemberId,
    setEditingNicknameMemberId: groupActions.setEditingNicknameMemberId,
    setNicknameDraft: groupActions.setNicknameDraft,
    setNicknameError: groupActions.setNicknameError,
    emojiPickerOpen: composer.emojiPickerOpen,
    reactionPickerMessageId: composer.reactionPickerMessageId,
    closeEmojiPicker: composer.closeEmojiPicker,
    quickReactMessageId: gestures.quickReactMessageId,
    setQuickReactMessageId: gestures.setQuickReactMessageId,
    resetAllOnLogout: groupActions.resetAllOnLogout,
    resetComposerAndPicker: composer.resetComposerAndPicker,
    resetGestureState: gestures.resetGestureState,
    resetThreadInfoOnSwitch: groupActions.resetThreadInfoOnSwitch,
    resetScrollState: scroll.resetScrollState,
    setSendError: messaging.setSendError,
    setAttachmentError: messaging.setAttachmentError,
    chatBubble,
    setChatThreadActive,
    clearChatRouteConversation,
    setActiveChatConversationId,
    registerBackHandler,
    refreshChatConversations,
    upsertChatConversation,
    setConversationMessages,
    markChatRead,
  });

  const sharedPostsInThread = useMemo<ISharedPostPreview[]>(() => {
    const seen = new Set<string>();
    const posts: ISharedPostPreview[] = [];
    for (let i = activeMessages.length - 1; i >= 0; i -= 1) {
      const sp = activeMessages[i]?.sharedPost;
      if (!sp) {
        continue;
      }
      const key = sp.id || sp.slug;
      if (!key || seen.has(key)) {
        continue;
      }
      seen.add(key);
      posts.push(sp);
    }
    return posts;
  }, [activeMessages]);

  const sharedAttachmentsInThread = useMemo<IChatAttachment[]>(() => {
    const seen = new Set<string>();
    const files: IChatAttachment[] = [];
    for (let i = activeMessages.length - 1; i >= 0; i -= 1) {
      const list = activeMessages[i]?.attachments;
      if (!list || list.length === 0) {
        continue;
      }
      for (let j = list.length - 1; j >= 0; j -= 1) {
        const att = list[j];
        if (!att || !att.id || seen.has(att.id)) {
          continue;
        }
        seen.add(att.id);
        files.push(att);
      }
    }
    return files;
  }, [activeMessages]);

  const threadMediaAttachments = useMemo<IChatAttachment[]>(() => {
    const seen = new Set<string>();
    const media: IChatAttachment[] = [];
    for (let i = 0; i < activeMessages.length; i += 1) {
      const list = activeMessages[i]?.attachments;
      if (!list || list.length === 0) {
        continue;
      }
      for (let j = 0; j < list.length; j += 1) {
        const att = list[j];
        if (!att || !att.id || seen.has(att.id)) {
          continue;
        }
        if (isChatImageAttachment(att) || isChatVideoAttachment(att)) {
          seen.add(att.id);
          media.push(att);
        }
      }
    }
    return media;
  }, [activeMessages]);

  const sharedMediaInThread = useMemo<IChatAttachment[]>(
    () =>
      sharedAttachmentsInThread.filter(
        (att) => isChatImageAttachment(att) || isChatVideoAttachment(att),
      ),
    [sharedAttachmentsInThread],
  );

  const sharedFilesInThread = useMemo<IChatAttachment[]>(
    () =>
      sharedAttachmentsInThread.filter(
        (att) => !isChatImageAttachment(att) && !isChatVideoAttachment(att),
      ),
    [sharedAttachmentsInThread],
  );

  const memberNameMap = useMemo(() => {
    const map = new Map<string, string>();
    const isGroupConv = activeConversation?.kind === 'group';
    for (const member of activeConversation?.members ?? []) {
      if (member.id) {
        const nick =
          isGroupConv && typeof member.nickname === 'string' ? member.nickname.trim() : '';
        map.set(member.id, nick || member.fullName || member.username);
      }
    }
    if (activeConversation?.peerUser?.id) {
      map.set(
        activeConversation.peerUser.id,
        activeConversation.peerUser.fullName || activeConversation.peerUser.username,
      );
    }
    if (auth.userId && auth.user && !map.has(auth.userId)) {
      map.set(auth.userId, auth.user.fullName || auth.user.username);
    }
    return map;
  }, [
    activeConversation?.kind,
    activeConversation?.members,
    activeConversation?.peerUser,
    auth.user,
    auth.userId,
  ]);

  const filteredConversations = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return chatConversations.filter((conv) => {
      if (filter === 'groups' && conv.kind !== 'group') {
        return false;
      }
      if (filter === 'unread' && conv.unreadCount <= 0) {
        return false;
      }
      if (!query) {
        return true;
      }
      const haystack = [
        conv.title,
        conv.peerUser?.fullName ?? '',
        conv.peerUser?.username ?? '',
        ...conv.members.map((m) => `${m.nickname ?? ''} ${m.fullName} ${m.username}`),
        conv.lastMessagePreview,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [chatConversations, filter, searchQuery]);

  const groupCount = useMemo(
    () => chatConversations.filter((c) => c.kind === 'group').length,
    [chatConversations],
  );

  const unreadConvCount = useMemo(
    () => chatConversations.filter((c) => c.unreadCount > 0).length,
    [chatConversations],
  );

  const handleImageError = useCallback((key: string) => {
    'background only';
    setFailedImages((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  }, []);

  const handleRefreshMessages = useCallback(() => {
    'background only';
    if (messagesLoading) {
      return;
    }
    setMessagesReloadTick((prev) => prev + 1);
  }, [messagesLoading]);

  const handleRefreshConversations = useCallback(() => {
    'background only';
    if (chatLoading) {
      return;
    }
    setListError(null);
    void refreshChatConversations();
  }, [chatLoading, refreshChatConversations]);

  const handleOpenSharedPost = useCallback(
    (sharedPost: ISharedPostPreview) => {
      'background only';
      const target = sharedPost.slug || sharedPost.id;
      if (target) {
        groupActions.closeChatInfoSheet();
        openPost(target);
      }
    },
    [groupActions.closeChatInfoSheet, openPost],
  );

  const handleBackToList = useCallback(() => {
    'background only';
    setSelectedConversationId(null);
    clearChatRouteConversation();
    groupActions.closeChatInfoSheet();
  }, [clearChatRouteConversation, groupActions.closeChatInfoSheet]);

  const handleOpenNewGroup = useCallback(() => {
    'background only';
    groupActions.setNewGroupOpen(true);
    groupActions.setNewGroupError(null);
  }, [groupActions.setNewGroupOpen, groupActions.setNewGroupError]);

  const handleSelectConversation = useCallback((conversationId: string) => {
    'background only';
    setListError(null);
    setSelectedConversationId(conversationId);
  }, []);

  // Auth gate when logged out
  if (!auth.isLoggedIn) {
    return (
      <scroll-view className="screen-scroll" scroll-orientation="vertical">
        <view className="screen-container chat-auth-gate">
          <view className="card-surface chat-auth-card">
            <text className="section-heading">{t('chat.title')}</text>
            <text className="muted-text">{t('chat.loginRequired')}</text>
            <view
              className="btn-primary chat-auth-btn"
              accessibility-element
              accessibility-label={t('chat.signInAction')}
              bindtap={() => {
                'background only';
                navigateAuth('login');
              }}
            >
              <text className="btn-primary-text">{t('chat.signInAction')}</text>
            </view>
          </view>
        </view>
      </scroll-view>
    );
  }

  // Active Thread View
  if (selectedConversationId) {
    return (
      <ChatThreadView
        t={t}
        locale={locale}
        authToken={auth.token}
        authUserId={auth.userId}
        primaryIconColor={primaryIconColor}
        mutedIconColor={mutedIconColor}
        selectedPillIconColor={selectedPillIconColor}
        isBubbleMode={isBubbleMode}
        selectedConversationId={selectedConversationId}
        activeConversation={activeConversation}
        activeMessages={activeMessages}
        chatConnected={chatConnected}
        messagesLoading={messagesLoading}
        messagesError={messagesError}
        presenceByUserId={presenceByUserId}
        chatBubble={chatBubble}
        callCtx={callCtx}
        threadMediaAttachments={threadMediaAttachments}
        sharedMediaInThread={sharedMediaInThread}
        sharedFilesInThread={sharedFilesInThread}
        sharedPostsInThread={sharedPostsInThread}
        memberNameMap={memberNameMap}
        failedImages={failedImages}
        onImageError={handleImageError}
        onRefreshMessages={handleRefreshMessages}
        onBackToList={handleBackToList}
        onOpenSharedPost={handleOpenSharedPost}
        moreMenuOpen={moreMenuOpen}
        setMoreMenuOpen={setMoreMenuOpen}
        measuredKeyboardHeightDp={scroll.measuredKeyboardHeightDp}
        threadViewportHeightPx={scroll.threadViewportHeightPx}
        maxThreadViewportHeightRef={scroll.maxThreadViewportHeightRef}
        handleThreadLayoutChange={scroll.handleThreadLayoutChange}
        handleMessagesScroll={scroll.handleMessagesScroll}
        quickReactMessageId={gestures.quickReactMessageId}
        setQuickReactMessageId={gestures.setQuickReactMessageId}
        quickReactPlacement={gestures.quickReactPlacement}
        replyingTo={gestures.replyingTo}
        activeSwipe={gestures.activeSwipe}
        highlightedMessageId={gestures.highlightedMessageId}
        clearLongPressTimer={gestures.clearLongPressTimer}
        handleStartQuoteMessage={gestures.handleStartQuoteMessage}
        handleCancelQuote={gestures.handleCancelQuote}
        startMessageSwipe={gestures.startMessageSwipe}
        moveActiveSwipe={gestures.moveActiveSwipe}
        endActiveSwipe={gestures.endActiveSwipe}
        handleJumpToQuotedMessage={gestures.handleJumpToQuotedMessage}
        startMessageLongPress={gestures.startMessageLongPress}
        moveAnyActiveLongPress={gestures.moveAnyActiveLongPress}
        handleNativeLongPress={gestures.handleNativeLongPress}
        shouldSuppressMessageTap={gestures.shouldSuppressMessageTap}
        messageDraft={composer.messageDraft}
        emojiPickerOpen={composer.emojiPickerOpen}
        pickerTab={composer.pickerTab}
        emojiCategory={composer.emojiCategory}
        setEmojiCategory={composer.setEmojiCategory}
        recentEmojis={composer.recentEmojis}
        stickerPacks={composer.stickerPacks}
        activeStickerPackId={composer.activeStickerPackId}
        setActiveStickerPackId={composer.setActiveStickerPackId}
        recentStickerKeys={composer.recentStickerKeys}
        stickerCooldownRemainingMs={composer.stickerCooldownRemainingMs}
        stickerFeedback={composer.stickerFeedback}
        reactionPickerMessageId={composer.reactionPickerMessageId}
        composerFocused={composer.composerFocused}
        composerActionsCollapsed={composer.composerActionsCollapsed}
        composerSelection={composer.composerSelection}
        composerSelectionVersion={composer.composerSelectionVersion}
        handleComposerSelectionChange={composer.handleComposerSelectionChange}
        handleComposerInputChange={composer.handleComposerInputChange}
        handleExpandComposerActions={composer.handleExpandComposerActions}
        handleComposerInputWrapTap={composer.handleComposerInputWrapTap}
        handleComposerFocus={composer.handleComposerFocus}
        handleComposerBlur={composer.handleComposerBlur}
        closeEmojiPicker={composer.closeEmojiPicker}
        handleToggleComposerEmojiPicker={composer.handleToggleComposerEmojiPicker}
        handleSelectPickerTab={composer.handleSelectPickerTab}
        handleOpenReactionEmojiPicker={composer.handleOpenReactionEmojiPicker}
        sendingMessage={messaging.sendingMessage}
        uploadingAttachment={messaging.uploadingAttachment}
        sendError={messaging.sendError}
        setSendError={messaging.setSendError}
        attachmentError={messaging.attachmentError}
        setAttachmentError={messaging.setAttachmentError}
        handleSendMessage={messaging.handleSendMessage}
        handlePickAndUploadAttachment={messaging.handlePickAndUploadAttachment}
        handleDownloadAttachment={messaging.handleDownloadAttachment}
        handleOpenMediaViewer={messaging.handleOpenMediaViewer}
        handleToggleReaction={messaging.handleToggleReaction}
        handleSendSticker={messaging.handleSendSticker}
        handleSelectEmoji={messaging.handleSelectEmoji}
        chatInfoOpen={groupActions.chatInfoOpen}
        handleOpenChatInfo={groupActions.handleOpenChatInfo}
        closeChatInfoSheet={groupActions.closeChatInfoSheet}
        bubbleFeedback={groupActions.bubbleFeedback}
        groupAvatarUploading={groupActions.groupAvatarUploading}
        groupAvatarRemoving={groupActions.groupAvatarRemoving}
        groupAvatarError={groupActions.groupAvatarError}
        effectiveGroupMemberCount={groupActions.effectiveGroupMemberCount}
        remainingGroupSlots={groupActions.remainingGroupSlots}
        addMembersOpen={groupActions.addMembersOpen}
        setAddMembersOpen={groupActions.setAddMembersOpen}
        addMemberSearch={groupActions.addMemberSearch}
        setAddMemberSearch={groupActions.setAddMemberSearch}
        selectedAddUsers={groupActions.selectedAddUsers}
        setSelectedAddUsers={groupActions.setSelectedAddUsers}
        selectedAddIdSet={groupActions.selectedAddIdSet}
        addableGroupUsers={groupActions.addableGroupUsers}
        directoryLoading={groupActions.directoryLoading}
        addingMembers={groupActions.addingMembers}
        addMembersError={groupActions.addMembersError}
        setAddMembersError={groupActions.setAddMembersError}
        memberFeedback={groupActions.memberFeedback}
        setMemberFeedback={groupActions.setMemberFeedback}
        editingNicknameMemberId={groupActions.editingNicknameMemberId}
        setEditingNicknameMemberId={groupActions.setEditingNicknameMemberId}
        nicknameDraft={groupActions.nicknameDraft}
        setNicknameDraft={groupActions.setNicknameDraft}
        nicknameSaving={groupActions.nicknameSaving}
        nicknameError={groupActions.nicknameError}
        setNicknameError={groupActions.setNicknameError}
        handleUploadGroupAvatar={groupActions.handleUploadGroupAvatar}
        handleRemoveGroupAvatar={groupActions.handleRemoveGroupAvatar}
        handleOpenMemberCv={groupActions.handleOpenMemberCv}
        handleOpenNativeBubble={groupActions.handleOpenNativeBubble}
        handleCloseNativeBubble={groupActions.handleCloseNativeBubble}
        handleToggleAddMember={groupActions.handleToggleAddMember}
        handleRemoveSelectedAddMember={groupActions.handleRemoveSelectedAddMember}
        handleSubmitAddMembers={groupActions.handleSubmitAddMembers}
        handleStartEditNickname={groupActions.handleStartEditNickname}
        handleSaveMemberNickname={groupActions.handleSaveMemberNickname}
        handleStartDirectChat={groupActions.handleStartDirectChat}
      />
    );
  }

  // Conversation List View (no duplicate top bar repeating HeaderBar)
  return (
    <ChatConversationList
      t={t}
      locale={locale}
      primaryIconColor={primaryIconColor}
      isBubbleMode={isBubbleMode}
      chatBubble={chatBubble}
      chatConnected={chatConnected}
      chatLoading={chatLoading}
      chatListError={chatListError}
      listError={listError}
      bubbleFeedback={groupActions.bubbleFeedback}
      chatConversations={chatConversations}
      filteredConversations={filteredConversations}
      groupCount={groupCount}
      unreadConvCount={unreadConvCount}
      filter={filter}
      onFilterChange={setFilter}
      searchQuery={searchQuery}
      onSearchQueryChange={setSearchQuery}
      searchUsers={searchUsers}
      searchingUsers={searchingUsers}
      presenceByUserId={presenceByUserId}
      stickerPacks={composer.stickerPacks}
      failedImages={failedImages}
      onImageError={handleImageError}
      onRefreshConversations={handleRefreshConversations}
      onOpenNewGroup={handleOpenNewGroup}
      onStartDirectChat={(user) => {
        'background only';
        void groupActions.handleStartDirectChat(user);
      }}
      onSelectConversation={handleSelectConversation}
      newGroupOpen={groupActions.newGroupOpen}
      newGroupTitle={groupActions.newGroupTitle}
      onNewGroupTitleChange={groupActions.setNewGroupTitle}
      newGroupMemberSearch={groupActions.newGroupMemberSearch}
      onNewGroupMemberSearchChange={groupActions.setNewGroupMemberSearch}
      newGroupSelectedUsers={groupActions.newGroupSelectedUsers}
      newGroupCandidates={groupActions.newGroupCandidates}
      newGroupSelectedIdSet={groupActions.newGroupSelectedIdSet}
      directoryLoading={groupActions.directoryLoading}
      newGroupError={groupActions.newGroupError}
      newGroupSubmitting={groupActions.newGroupSubmitting}
      onToggleNewGroupMember={groupActions.handleToggleNewGroupMember}
      onRemoveNewGroupMember={groupActions.handleRemoveNewGroupMember}
      onCreateGroup={() => {
        'background only';
        void groupActions.handleCreateGroup();
      }}
      onCloseNewGroup={groupActions.closeNewGroupSheet}
    />
  );
}
