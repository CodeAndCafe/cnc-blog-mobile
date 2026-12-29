import { memo } from '@lynx-js/react';

import {
  isChatImageAttachment,
  isChatVideoAttachment,
  resolveChatAttachmentUrl,
  resolveMediaUrl,
} from '../../api/client';
import { CategoryTag } from '../../components/CategoryTag';
import { NavIcon } from '../../components/NavIcons';
import {
  getStickerLocalizedLabel,
  isOptimisticChatMessageId,
  isOptimisticStickerMessageId,
} from '../../lib/chatStickers';
import { QUICK_REACTION_EMOJIS } from '../../lib/emojiCatalog';
import type {
  IChatAttachment,
  IChatConversation,
  IChatMessage,
  IChatParticipant,
  ISharedPostPreview,
  LanguageCode,
} from '../../types/models';
import { formatRelativeTime, getAuthorInitials, type TranslateFn } from '../../utils/time';
import {
  areMessagesInSameBurst,
  formatFileSize,
  getFileExtensionLabel,
  resolveGroupMemberDisplayName,
  resolveGroupMemberDisplayNameFromMap,
  resolveReplyPreviewSummary,
} from './chatHelpers';
import {
  SWIPE_QUOTE_TRIGGER_PX,
  type MessagePressEventLike,
} from './chatTypes';

interface ChatQuickReactBarProps {
  t: TranslateFn;
  primaryIconColor: string;
  msg: IChatMessage;
  isOwn: boolean;
  quickReactPlacement: 'top' | 'bottom';
  reactedEmojiSet: Set<string>;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onOpenReactionEmojiPicker: (messageId: string) => void;
  onStartQuoteMessage: (msg: IChatMessage) => void;
}

function ChatQuickReactBar({
  t,
  primaryIconColor,
  msg,
  isOwn,
  quickReactPlacement,
  reactedEmojiSet,
  onToggleReaction,
  onOpenReactionEmojiPicker,
  onStartQuoteMessage,
}: ChatQuickReactBarProps) {
  if (__MAIN_THREAD__) return null;

  const quickReactBarClass = [
    'chat-quick-react-bar',
    quickReactPlacement === 'bottom'
      ? 'chat-quick-react-bar--bottom'
      : 'chat-quick-react-bar--top',
    isOwn ? 'chat-quick-react-bar--own' : 'chat-quick-react-bar--peer',
  ].join(' ');

  return (
    <view className={quickReactBarClass}>
      {QUICK_REACTION_EMOJIS.map((quickEmoji) => {
        const active = reactedEmojiSet.has(quickEmoji);
        return (
          <view
            key={`${msg.id}-qr-${quickEmoji}`}
            className={
              active
                ? 'chat-quick-react-btn chat-quick-react-btn--active'
                : 'chat-quick-react-btn'
            }
            accessibility-element={true}
            accessibility-label={`${t('chat.reactToMessage')} ${quickEmoji}`}
            accessibility-traits="button"
            bindtap={() => {
              'background only';
              onToggleReaction(msg.id, quickEmoji);
            }}
          >
            <text className="chat-quick-react-emoji">{quickEmoji}</text>
          </view>
        );
      })}
      <view
        className="chat-quick-react-more-btn"
        accessibility-element={true}
        accessibility-label={t('chat.moreReactions')}
        accessibility-traits="button"
        bindtap={() => {
          'background only';
          onOpenReactionEmojiPicker(msg.id);
        }}
      >
        <NavIcon name="plus" size={16} color={primaryIconColor} />
      </view>
      <view className="chat-quick-react-divider" />
      <view
        className="chat-quick-react-quote-btn"
        accessibility-element={true}
        accessibility-label={t('chat.quoteAction')}
        accessibility-traits="button"
        bindtap={() => {
          'background only';
          onStartQuoteMessage(msg);
        }}
      >
        <NavIcon name="quote" size={15} color={primaryIconColor} />
        <text className="chat-quick-react-quote-text" text-maxline="1">
          {t('chat.quoteAction')}
        </text>
      </view>
    </view>
  );
}

export interface ChatMessageItemProps {
  t: TranslateFn;
  locale: LanguageCode;
  authToken: string | null;
  authUserId: string | null;
  primaryIconColor: string;
  mutedIconColor: string;
  isGroup: boolean;
  membersById?: ReadonlyMap<string, IChatParticipant>;
  activeConversation?: IChatConversation | null;
  msg: IChatMessage;
  prevMsg: IChatMessage | undefined;
  nextMsg: IChatMessage | undefined;
  index: number;
  isQuickReactOpen: boolean;
  quickReactPlacement: 'top' | 'bottom';
  isHighlighted: boolean;
  swipeOffsetPx: number;
  swipeReady: boolean;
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
  onToggleReaction: (messageId: string, emoji: string) => void;
  onOpenReactionEmojiPicker: (messageId: string) => void;
  onStartQuoteMessage: (msg: IChatMessage) => void;
  onOpenMediaViewer: (gallery: IChatAttachment[], activeId: string) => void;
  onDownloadAttachment: (att: IChatAttachment) => void;
  onOpenSharedPost: (sharedPost: ISharedPostPreview) => void;
  isSending?: boolean;
  failedError?: string | null;
  onRetryFailed?: (messageId: string) => void;
  onDismissFailed?: (messageId: string) => void;
}

export const ChatMessageItem = memo(function ChatMessageItem({
  t,
  locale,
  authToken,
  authUserId,
  primaryIconColor,
  mutedIconColor,
  isGroup,
  membersById,
  activeConversation,
  msg,
  prevMsg,
  nextMsg,
  index,
  isQuickReactOpen,
  quickReactPlacement,
  isHighlighted,
  swipeOffsetPx,
  swipeReady,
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
  isSending = false,
  failedError = null,
  onRetryFailed,
  onDismissFailed,
}: ChatMessageItemProps) {
  const isOwn = Boolean(authUserId && msg.sender.id === authUserId);
  const isFirstInGroup = !areMessagesInSameBurst(prevMsg, msg);
  const isLastInGroup = !areMessagesInSameBurst(msg, nextMsg);
  const senderName = membersById
    ? resolveGroupMemberDisplayNameFromMap(isGroup, membersById, msg.sender)
    : resolveGroupMemberDisplayName(activeConversation, msg.sender);
  const liveSenderMember = membersById
    ? membersById.get(msg.sender.id)
    : activeConversation?.members.find((m) => m.id === msg.sender.id);
  const senderInitials = getAuthorInitials(
    liveSenderMember?.fullName || msg.sender.fullName,
    liveSenderMember?.username || msg.sender.username,
  );
  const senderAvatar = resolveMediaUrl(liveSenderMember?.avatarUrl || msg.sender.avatarUrl);
  const senderAvatarKey = `msg-avatar-${msg.id}-${senderAvatar}`;
  const timeLabel = formatRelativeTime(msg.createdAt, t);
  const shared = msg.sharedPost;
  const sharedImg = shared ? resolveMediaUrl(shared.image) : '';
  const sharedImgKey = `msg-shared-${msg.id}`;
  const attachments = msg.attachments ?? [];
  const reactions = msg.reactions ?? [];
  const sticker = msg.sticker ?? null;
  const stickerImgKey = `msg-sticker-${msg.id}`;
  const isOptimisticSticker = isOptimisticStickerMessageId(msg.id);
  const isOptimisticAny = isOptimisticChatMessageId(msg.id);
  const showQuickReact = !isOptimisticAny && isQuickReactOpen;
  const isSwipingThis = swipeOffsetPx > 0;
  const swipeProgress = Math.min(1, swipeOffsetPx / SWIPE_QUOTE_TRIGGER_PX);
  const swipeRowStyle = isSwipingThis
    ? `transform:translateX(${swipeOffsetPx}px);transition:none;`
    : undefined;
  const swipeBadgeStyle = isSwipingThis
    ? `opacity:${Math.max(0.15, swipeProgress).toFixed(2)};transform:translateY(-50%) scale(${(0.68 + 0.36 * swipeProgress).toFixed(2)});`
    : undefined;
  const replyTo = msg.replyTo ?? null;
  const replySenderName = replyTo
    ? membersById
      ? resolveGroupMemberDisplayNameFromMap(isGroup, membersById, replyTo.sender)
      : resolveGroupMemberDisplayName(activeConversation, replyTo.sender)
    : '';
  const replySummary = replyTo
    ? resolveReplyPreviewSummary(replyTo, t, locale, authToken)
    : null;
  const replyThumbKey = replyTo ? `msg-reply-thumb-${msg.id}-${replyTo.id}` : '';
  const reactedEmojiSet = new Set(
    reactions.filter((r) => r.reactedByMe).map((r) => r.emoji),
  );

  const messageLongPressProps = isOptimisticAny
    ? {}
    : {
        bindlongpress: (evt: MessagePressEventLike) => {
          'background only';
          onNativeLongPress(msg.id, evt, index);
        },
        bindtouchstart: (evt: MessagePressEventLike) => {
          'background only';
          onStartLongPress(msg.id, 'touch', evt, index);
          onStartSwipe(msg.id, evt);
        },
        bindtouchmove: (evt: MessagePressEventLike) => {
          'background only';
          onMoveLongPress(evt, msg.id);
          onMoveSwipe(evt, msg.id);
        },
        bindtouchend: () => {
          'background only';
          onClearLongPress(false);
          onEndSwipe(false, msg.id);
        },
        bindtouchcancel: () => {
          'background only';
          onClearLongPress(true);
          onEndSwipe(true, msg.id);
        },
        bindmousedown: (evt: MessagePressEventLike) => {
          'background only';
          onStartLongPress(msg.id, 'mouse', evt, index);
        },
        bindmousemove: (evt: MessagePressEventLike) => {
          'background only';
          onMoveLongPress(evt, msg.id);
        },
        bindmouseup: () => {
          'background only';
          onClearLongPress(false);
        },
      };

  const rowClassName = [
    'chat-msg-row',
    isOwn ? 'chat-msg-row--own' : 'chat-msg-row--peer',
    showQuickReact ? 'chat-msg-row--selected' : '',
    isHighlighted ? 'chat-msg-row--highlighted' : '',
    reactions.length > 0 ? 'chat-msg-row--has-reactions' : '',
    index > 0
      ? isFirstInGroup
        ? 'chat-msg-row--group-start'
        : 'chat-msg-row--grouped'
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  const bubbleClassName = [
    'chat-bubble',
    isOwn ? 'chat-bubble--own' : 'chat-bubble--peer',
    isLastInGroup ? 'chat-bubble--tail' : '',
    isSending ? 'chat-bubble--sending' : '',
    failedError ? 'chat-bubble--failed' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const renderQuotedHeader = (standalone: boolean) => {
    if (!replyTo || !replySummary) {
      return null;
    }
    const quoteCardClass = [
      'chat-bubble-quote',
      isOwn ? 'chat-bubble-quote--own' : 'chat-bubble-quote--peer',
      standalone ? 'chat-bubble-quote--standalone' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const quoteIconColor =
      isOwn && !standalone ? 'rgba(255, 255, 255, 0.88)' : mutedIconColor;
    return (
      <view
        className={quoteCardClass}
        accessibility-element={true}
        accessibility-label={`${t('chat.jumpToQuotedMessage')}: ${replySenderName} ${replySummary.snippet}`}
        accessibility-traits="button"
        bindtap={() => {
          'background only';
          if (shouldSuppressMessageTap(msg.id)) {
            return;
          }
          onJumpToQuotedMessage(replyTo.id);
        }}
      >
        <view
          className={
            isOwn && !standalone
              ? 'chat-bubble-quote-bar chat-bubble-quote-bar--own'
              : 'chat-bubble-quote-bar'
          }
        />
        <view className="chat-bubble-quote-body">
          <text
            className={
              isOwn && !standalone
                ? 'chat-bubble-quote-sender chat-bubble-quote-sender--own'
                : 'chat-bubble-quote-sender'
            }
            text-maxline="1"
          >
            {replySenderName}
          </text>
          <view className="chat-bubble-quote-snippet-row">
            {replySummary.iconName && (
              <NavIcon name={replySummary.iconName} size={12} color={quoteIconColor} />
            )}
            <text
              className={
                isOwn && !standalone
                  ? 'chat-bubble-quote-text chat-bubble-quote-text--own'
                  : 'chat-bubble-quote-text'
              }
              text-maxline="2"
            >
              {replySummary.snippet}
            </text>
          </view>
        </view>
        {replySummary.thumbUrl && !failedImages[replyThumbKey] && (
          <image
            className="chat-bubble-quote-thumb"
            src={replySummary.thumbUrl}
            mode="aspectFill"
            binderror={() => {
              'background only';
              onImageError(replyThumbKey);
            }}
          />
        )}
      </view>
    );
  };

  return (
    <view id={`chat-msg-${msg.id}`} className={rowClassName}>
      {isGroup && !isOwn && isFirstInGroup && (
        <text className="chat-msg-sender" text-maxline="1">
          {senderName}
        </text>
      )}

      <view className="chat-msg-swipe-track">
        {isSwipingThis && swipeOffsetPx >= 4 && (
          <view
            className={
              swipeReady
                ? 'chat-swipe-quote-badge chat-swipe-quote-badge--ready'
                : 'chat-swipe-quote-badge'
            }
            style={swipeBadgeStyle}
          >
            <NavIcon
              name="quote"
              size={18}
              color={swipeReady ? '#ffffff' : primaryIconColor}
            />
          </view>
        )}

        <view
          className={
            isOwn
              ? 'chat-msg-bubble-row chat-msg-bubble-row--own'
              : 'chat-msg-bubble-row chat-msg-bubble-row--peer'
          }
          style={swipeRowStyle}
        >
          {!isOwn &&
            (isLastInGroup ? (
              senderAvatar && !failedImages[senderAvatarKey] ? (
                <image
                  className="chat-avatar chat-avatar--xs chat-msg-avatar"
                  src={senderAvatar}
                  mode="aspectFill"
                  binderror={() => {
                    'background only';
                    onImageError(senderAvatarKey);
                  }}
                />
              ) : (
                <view className="chat-avatar chat-avatar--xs chat-avatar--fallback chat-msg-avatar">
                  <text className="chat-avatar-text chat-avatar-text--xs">
                    {senderInitials}
                  </text>
                </view>
              )
            ) : (
              <view className="chat-msg-avatar-spacer" />
            ))}

          <view
            className={
              isOwn ? 'chat-msg-col chat-msg-col--own' : 'chat-msg-col chat-msg-col--peer'
            }
          >
            <view
              className={
                isOwn
                  ? 'chat-msg-body-wrap chat-msg-body-wrap--own chat-msg-pressable'
                  : 'chat-msg-body-wrap chat-msg-body-wrap--peer chat-msg-pressable'
              }
            >
              {showQuickReact && (
                <ChatQuickReactBar
                  t={t}
                  primaryIconColor={primaryIconColor}
                  msg={msg}
                  isOwn={isOwn}
                  quickReactPlacement={quickReactPlacement}
                  reactedEmojiSet={reactedEmojiSet}
                  onToggleReaction={onToggleReaction}
                  onOpenReactionEmojiPicker={onOpenReactionEmojiPicker}
                  onStartQuoteMessage={onStartQuoteMessage}
                />
              )}

              {!msg.content && renderQuotedHeader(true)}

              {!!msg.content && (
                <view className={bubbleClassName} {...messageLongPressProps}>
                  {renderQuotedHeader(false)}
                  <text
                    className={
                      isOwn ? 'chat-bubble-text chat-bubble-text--own' : 'chat-bubble-text'
                    }
                  >
                    {msg.content}
                  </text>
                </view>
              )}

              {sticker &&
                (!failedImages[stickerImgKey] ? (
                  <view
                    className={
                      isOptimisticSticker
                        ? 'chat-sticker-wrap chat-sticker-wrap--sending'
                        : 'chat-sticker-wrap'
                    }
                    accessibility-element={true}
                    accessibility-label={getStickerLocalizedLabel(sticker, locale)}
                    {...messageLongPressProps}
                  >
                    <image
                      className="chat-sticker-image"
                      src={resolveMediaUrl(sticker.url)}
                      mode="aspectFit"
                      binderror={() => {
                        'background only';
                        onImageError(stickerImgKey);
                      }}
                    />
                  </view>
                ) : (
                  <view className={bubbleClassName} {...messageLongPressProps}>
                    <text
                      className={
                        isOwn ? 'chat-bubble-text chat-bubble-text--own' : 'chat-bubble-text'
                      }
                    >
                      {t('chat.stickerPreview', {
                        label: getStickerLocalizedLabel(sticker, locale),
                      })}
                    </text>
                  </view>
                ))}

              {attachments.length > 0 && (
                <view
                  className={
                    msg.content
                      ? 'chat-attachments-stack chat-attachments-stack--spaced'
                      : 'chat-attachments-stack'
                  }
                >
                  {attachments.map((att) => {
                    const attImgKey = `msg-att-${msg.id}-${att.id}`;
                    const isVideo = isChatVideoAttachment(att);
                    const isImage = !isVideo && isChatImageAttachment(att);
                    if (isImage) {
                      const inlineUrl = resolveChatAttachmentUrl(att.downloadUrl, authToken, {
                        inline: true,
                      });
                      if (inlineUrl && !failedImages[attImgKey]) {
                        return (
                          <view
                            key={att.id}
                            className="chat-attachment-image-wrap"
                            accessibility-element={true}
                            accessibility-label={`${t('chat.viewPhoto')} ${att.fileName}`}
                            accessibility-traits="button"
                            bindtap={() => {
                              'background only';
                              if (shouldSuppressMessageTap(msg.id)) {
                                return;
                              }
                              onOpenMediaViewer(threadMediaAttachments, att.id);
                            }}
                            {...messageLongPressProps}
                          >
                            <image
                              className="chat-attachment-image"
                              src={inlineUrl}
                              mode="aspectFill"
                              binderror={() => {
                                'background only';
                                onImageError(attImgKey);
                              }}
                            />
                          </view>
                        );
                      }
                      return (
                        <view
                          key={att.id}
                          className="chat-attachment-image-wrap chat-attachment-image-wrap--fallback"
                          accessibility-element={true}
                          accessibility-label={`${t('chat.viewPhoto')} ${att.fileName}`}
                          accessibility-traits="button"
                          bindtap={() => {
                            'background only';
                            if (shouldSuppressMessageTap(msg.id)) {
                              return;
                            }
                            onOpenMediaViewer(threadMediaAttachments, att.id);
                          }}
                          {...messageLongPressProps}
                        >
                          <NavIcon name="image" size={28} color={mutedIconColor} />
                        </view>
                      );
                    }
                    if (isVideo) {
                      return (
                        <view
                          key={att.id}
                          className="chat-att-video-card"
                          accessibility-element={true}
                          accessibility-label={`${t('chat.playVideo')} ${att.fileName}`}
                          accessibility-traits="button"
                          bindtap={() => {
                            'background only';
                            if (shouldSuppressMessageTap(msg.id)) {
                              return;
                            }
                            onOpenMediaViewer(threadMediaAttachments, att.id);
                          }}
                          {...messageLongPressProps}
                        >
                          <view className="chat-att-video-badge">
                            <text className="chat-att-video-badge-text" text-maxline="1">
                              {`VIDEO · ${formatFileSize(att.sizeBytes)}`}
                            </text>
                          </view>
                          <view className="chat-att-video-play-orb">
                            <NavIcon name="play" size={24} color="#ffffff" />
                          </view>
                        </view>
                      );
                    }
                    return (
                      <view
                        key={att.id}
                        className="chat-file-card chat-att-file-card"
                        accessibility-element={true}
                        accessibility-label={`${t('chat.downloadFile')} ${att.fileName}`}
                        accessibility-traits="button"
                        bindtap={() => {
                          'background only';
                          if (shouldSuppressMessageTap(msg.id)) {
                            return;
                          }
                          onDownloadAttachment(att);
                        }}
                        {...messageLongPressProps}
                      >
                        <view className="chat-file-icon-box">
                          <NavIcon name="file" size={20} color="var(--accent-ink)" />
                        </view>
                        <view className="chat-file-meta">
                          <text className="chat-file-name" text-maxline="1">
                            {att.fileName}
                          </text>
                          <text className="chat-file-info" text-maxline="1">
                            {`${getFileExtensionLabel(att.fileName, att.mimeType)} · ${formatFileSize(att.sizeBytes)}`}
                          </text>
                        </view>
                        <view className="chat-file-download-btn">
                          <NavIcon name="download" size={18} color={primaryIconColor} />
                        </view>
                      </view>
                    );
                  })}
                </view>
              )}

              {shared && (
                <view
                  className={
                    msg.content || attachments.length > 0
                      ? 'chat-shared-post-card chat-shared-post-card--spaced'
                      : 'chat-shared-post-card'
                  }
                  accessibility-element={true}
                  accessibility-label={shared.title}
                  bindtap={() => {
                    'background only';
                    if (shouldSuppressMessageTap(msg.id)) {
                      return;
                    }
                    onOpenSharedPost(shared);
                  }}
                  {...messageLongPressProps}
                >
                  <view className="chat-shared-post-badge">
                    <text className="chat-shared-post-badge-text">
                      {t('chat.sharedPost')}
                    </text>
                  </view>

                  {sharedImg && !failedImages[sharedImgKey] && (
                    <image
                      className="chat-shared-post-image"
                      src={sharedImg}
                      mode="aspectFill"
                      binderror={() => {
                        'background only';
                        onImageError(sharedImgKey);
                      }}
                    />
                  )}

                  <text className="chat-shared-post-title" text-maxline="2">
                    {shared.title}
                  </text>

                  {!!shared.description && (
                    <text className="chat-shared-post-desc" text-maxline="2">
                      {shared.description}
                    </text>
                  )}

                  {(!!shared.authorFullName || !!shared.authorUsername) && (
                    <text className="chat-shared-post-author" text-maxline="1">
                      {shared.authorFullName || `@${shared.authorUsername}`}
                    </text>
                  )}

                  {shared.categories.length > 0 && (
                    <view className="chat-shared-post-tags">
                      {shared.categories.slice(0, 2).map((cat, idx) => (
                        <CategoryTag key={`${shared.id}-${cat}-${idx}`} name={cat} />
                      ))}
                    </view>
                  )}

                  <view className="chat-shared-post-cta">
                    <text className="chat-shared-post-cta-text">{t('chat.openPost')}</text>
                  </view>
                </view>
              )}

              {reactions.length > 0 && (
                <view
                  className={
                    isOwn
                      ? 'chat-reactions-row chat-reactions-row--own'
                      : 'chat-reactions-row chat-reactions-row--peer'
                  }
                >
                  {reactions.map((reaction) => {
                    const reactorNames = reaction.userIds
                      .map((uid) => memberNameMap.get(uid))
                      .filter((name): name is string => Boolean(name))
                      .join(', ');
                    const reactionA11yLabel = reactorNames
                      ? `${reaction.emoji} ${reaction.count} (${reactorNames})`
                      : `${reaction.emoji} ${reaction.count}`;
                    return (
                      <view
                        key={`${msg.id}-react-${reaction.emoji}`}
                        className={
                          reaction.reactedByMe
                            ? 'chat-reaction-pill chat-reaction-pill--active'
                            : 'chat-reaction-pill'
                        }
                        accessibility-element={true}
                        accessibility-label={reactionA11yLabel}
                        accessibility-traits={reaction.reactedByMe ? 'selected' : 'button'}
                        bindtap={() => {
                          'background only';
                          onToggleReaction(msg.id, reaction.emoji);
                        }}
                      >
                        <text className="chat-reaction-emoji">{reaction.emoji}</text>
                        <text
                          className={
                            reaction.reactedByMe
                              ? 'chat-reaction-count chat-reaction-count--active'
                              : 'chat-reaction-count'
                          }
                        >
                          {String(reaction.count)}
                        </text>
                      </view>
                    );
                  })}
                </view>
              )}
            </view>
          </view>
        </view>
      </view>

      {isOwn && isSending && !failedError && (
        <text className="chat-msg-status chat-msg-status--sending">{t('chat.sending')}</text>
      )}

      {isOwn && !!failedError && (
        <view className="chat-msg-failed-bar">
          <text className="chat-msg-status chat-msg-status--failed" text-maxline="1">
            {t('chat.sendFailedShort')}
          </text>
          <view
            className="chat-msg-retry-btn"
            accessibility-element={true}
            accessibility-label={t('common.retry')}
            accessibility-traits="button"
            bindtap={() => {
              'background only';
              onRetryFailed?.(msg.id);
            }}
          >
            <NavIcon name="refresh" size={14} color="var(--danger-ink)" />
            <text className="chat-msg-retry-text">{t('common.retry')}</text>
          </view>
          <view
            className="chat-msg-dismiss-btn"
            accessibility-element={true}
            accessibility-label={t('common.remove')}
            accessibility-traits="button"
            bindtap={() => {
              'background only';
              onDismissFailed?.(msg.id);
            }}
          >
            <NavIcon name="close" size={14} color="var(--ink-muted)" />
          </view>
        </view>
      )}

      {isLastInGroup && !!timeLabel && !isSending && !failedError && (
        <text
          className={
            isOwn ? 'chat-msg-time chat-msg-time--own' : 'chat-msg-time chat-msg-time--peer'
          }
        >
          {timeLabel}
        </text>
      )}
    </view>
  );
});
