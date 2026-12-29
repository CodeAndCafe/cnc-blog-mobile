import { memo, useCallback, useRef } from '@lynx-js/react';

import type {
  IChatAttachment,
  IChatMessage,
  IChatParticipant,
  ISharedPostPreview,
  LanguageCode,
} from '../../types/models';
import type { TranslateFn } from '../../utils/time';
import { ChatMessageItem } from './ChatMessageItem';
import type {
  ActiveSwipeState,
  MessagePressEventLike,
} from './chatTypes';
import type { FailedTextMessageEntry } from './useChatMessagingActions';

export const INITIAL_VISIBLE_CHAT_MESSAGES = 24;
export const PROGRESSIVE_CHAT_SLICE_STEP = 26;

export interface ChatMessageListProps {
  t: TranslateFn;
  locale: LanguageCode;
  authToken: string | null;
  authUserId: string | null;
  primaryIconColor: string;
  mutedIconColor: string;
  selectedConversationId: string;
  isGroup: boolean;
  membersById: ReadonlyMap<string, IChatParticipant>;
  activeMessages: IChatMessage[];
  visibleMessageLimit?: number;
  messagesLoading: boolean;
  messagesError: string | null;
  messagesListClass: string;
  hasMoreOlder: boolean;
  loadingOlderMessages: boolean;
  onLoadOlderMessages: () => void;
  onRefreshMessages: () => void;
  quickReactMessageId: string | null;
  setQuickReactMessageId: (id: string | null) => void;
  quickReactPlacement: 'top' | 'bottom';
  highlightedMessageId: string | null;
  activeSwipe: ActiveSwipeState | null;
  threadMediaAttachments: IChatAttachment[];
  memberNameMap: Map<string, string>;
  failedImages: Record<string, boolean>;
  onImageError: (key: string) => void;
  onNativeLongPress: (msgId: string, evt: MessagePressEventLike, index: number) => void;
  onStartLongPress: (
    msgId: string,
    source: 'touch' | 'mouse',
    evt: MessagePressEventLike,
    index: number,
  ) => void;
  onMoveLongPress: (evt: MessagePressEventLike, msgId: string) => void;
  onClearLongPress: (markCancelled: boolean) => void;
  onStartSwipe: (msgId: string, evt: MessagePressEventLike) => void;
  onMoveSwipe: (evt: MessagePressEventLike, msgId: string) => void;
  onEndSwipe: (cancelled: boolean, msgId: string) => void;
  shouldSuppressMessageTap: (msgId: string) => boolean;
  onJumpToQuotedMessage: (targetMessageId: string) => void;
  onToggleReaction: (messageId: string, emoji: string) => Promise<void>;
  onOpenReactionEmojiPicker: (messageId: string) => void;
  onStartQuoteMessage: (msg: IChatMessage) => void;
  onOpenMediaViewer: (gallery: IChatAttachment[], activeId: string) => Promise<void>;
  onDownloadAttachment: (att: IChatAttachment) => Promise<void>;
  onOpenSharedPost: (sharedPost: ISharedPostPreview) => void;
  sendingMessageIds: Record<string, boolean>;
  failedMessagesById: Record<string, FailedTextMessageEntry>;
  onRetryFailed: (messageId: string) => void;
  onDismissFailed: (messageId: string) => void;
}

export const ChatMessageList = memo(function ChatMessageList({
  t,
  locale,
  authToken,
  authUserId,
  primaryIconColor,
  mutedIconColor,
  isGroup,
  membersById,
  activeMessages,
  visibleMessageLimit = INITIAL_VISIBLE_CHAT_MESSAGES,
  messagesLoading,
  messagesError,
  messagesListClass,
  hasMoreOlder,
  loadingOlderMessages,
  onLoadOlderMessages,
  onRefreshMessages,
  quickReactMessageId,
  setQuickReactMessageId,
  quickReactPlacement,
  highlightedMessageId,
  activeSwipe,
  threadMediaAttachments,
  memberNameMap,
  failedImages,
  onImageError,
  onNativeLongPress,
  onStartLongPress,
  onMoveLongPress,
  onClearLongPress,
  onStartSwipe,
  onMoveSwipe,
  onEndSwipe,
  shouldSuppressMessageTap,
  onJumpToQuotedMessage,
  onToggleReaction,
  onOpenReactionEmojiPicker,
  onStartQuoteMessage,
  onOpenMediaViewer,
  onDownloadAttachment,
  onOpenSharedPost,
  sendingMessageIds,
  failedMessagesById,
  onRetryFailed,
  onDismissFailed,
}: ChatMessageListProps) {
  const onToggleReactionRef = useRef(onToggleReaction);
  onToggleReactionRef.current = onToggleReaction;
  const onOpenMediaViewerRef = useRef(onOpenMediaViewer);
  onOpenMediaViewerRef.current = onOpenMediaViewer;
  const onDownloadAttachmentRef = useRef(onDownloadAttachment);
  onDownloadAttachmentRef.current = onDownloadAttachment;

  const handleToggleReactionStable = useCallback((messageId: string, emoji: string) => {
    'background only';
    void onToggleReactionRef.current(messageId, emoji);
  }, []);

  const handleOpenMediaViewerStable = useCallback(
    (gallery: IChatAttachment[], activeId: string) => {
      'background only';
      void onOpenMediaViewerRef.current(gallery, activeId);
    },
    [],
  );

  const handleDownloadAttachmentStable = useCallback((att: IChatAttachment) => {
    'background only';
    void onDownloadAttachmentRef.current(att);
  }, []);

  const handleDismissReactionScrim = useCallback(() => {
    'background only';
    setQuickReactMessageId(null);
  }, [setQuickReactMessageId]);

  // Keep long threads lazily windowed to the latest 24 messages until the user
  // scrolls near the top, taps Load Older, or jumps to a quoted older message.
  let startIndex = Math.max(0, activeMessages.length - visibleMessageLimit);
  if (highlightedMessageId && startIndex > 0) {
    const highlightedIdx = activeMessages.findIndex((m) => m.id === highlightedMessageId);
    if (highlightedIdx >= 0 && highlightedIdx < startIndex) {
      startIndex = highlightedIdx;
    }
  }
  const visibleMessages =
    startIndex > 0 ? activeMessages.slice(startIndex) : activeMessages;
  const showLoadOlderRow = (hasMoreOlder || startIndex > 0) && activeMessages.length > 0;

  return (
    <view className={messagesListClass}>
        {Boolean(quickReactMessageId) && (
          <view
            className="chat-reaction-scrim"
            accessibility-element={true}
            accessibility-label={t('header.close')}
            accessibility-traits="button"
            bindtap={handleDismissReactionScrim}
          />
        )}

        {showLoadOlderRow && (
          <view className="chat-load-older-row">
            <view
              className={
                loadingOlderMessages
                  ? 'chat-load-older-btn chat-load-older-btn--loading'
                  : 'chat-load-older-btn'
              }
              accessibility-element={true}
              accessibility-label={t('chat.loadOlderMessages')}
              accessibility-traits="button"
              bindtap={onLoadOlderMessages}
            >
              <text className="chat-load-older-text">
                {loadingOlderMessages ? t('common.loading') : t('chat.loadOlderMessages')}
              </text>
            </view>
          </view>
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
          visibleMessages.map((msg, localIdx) => {
            const globalIndex = startIndex + localIdx;
            const isQuickReactOpen = quickReactMessageId === msg.id;
            const isHighlighted = highlightedMessageId === msg.id;
            const isSwipingThis =
              activeSwipe !== null && activeSwipe.msgId === msg.id && activeSwipe.offsetX > 0;
            const swipeOffsetPx = isSwipingThis ? activeSwipe.offsetX : 0;
            const swipeReady = isSwipingThis ? activeSwipe.ready : false;

            return (
              <ChatMessageItem
                key={msg.id}
                t={t}
                locale={locale}
                authToken={authToken}
                authUserId={authUserId}
                primaryIconColor={primaryIconColor}
                mutedIconColor={mutedIconColor}
                isGroup={isGroup}
                membersById={membersById}
                msg={msg}
                prevMsg={globalIndex > 0 ? activeMessages[globalIndex - 1] : undefined}
                nextMsg={
                  globalIndex < activeMessages.length - 1
                    ? activeMessages[globalIndex + 1]
                    : undefined
                }
                index={globalIndex}
                isQuickReactOpen={isQuickReactOpen}
                quickReactPlacement={isQuickReactOpen ? quickReactPlacement : 'top'}
                isHighlighted={isHighlighted}
                swipeOffsetPx={swipeOffsetPx}
                swipeReady={swipeReady}
                threadMediaAttachments={threadMediaAttachments}
                memberNameMap={memberNameMap}
                failedImages={failedImages}
                onImageError={onImageError}
                onNativeLongPress={onNativeLongPress}
                onStartLongPress={onStartLongPress}
                onMoveLongPress={onMoveLongPress}
                onClearLongPress={onClearLongPress}
                onStartSwipe={onStartSwipe}
                onMoveSwipe={onMoveSwipe}
                onEndSwipe={onEndSwipe}
                shouldSuppressMessageTap={shouldSuppressMessageTap}
                onJumpToQuotedMessage={onJumpToQuotedMessage}
                onToggleReaction={handleToggleReactionStable}
                onOpenReactionEmojiPicker={onOpenReactionEmojiPicker}
                onStartQuoteMessage={onStartQuoteMessage}
                onOpenMediaViewer={handleOpenMediaViewerStable}
                onDownloadAttachment={handleDownloadAttachmentStable}
                onOpenSharedPost={onOpenSharedPost}
                isSending={Boolean(sendingMessageIds[msg.id])}
                failedError={failedMessagesById[msg.id]?.error ?? null}
                onRetryFailed={onRetryFailed}
                onDismissFailed={onDismissFailed}
              />
            );
          })
        )}
    </view>
  );
});
