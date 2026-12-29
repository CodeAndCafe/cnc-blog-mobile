import { useCallback, useRef, useState } from '@lynx-js/react';

import {
  ApiError,
  sendChatMessage,
  toggleChatMessageReaction,
} from '../../api/client';
import {
  clearConversationDraft,
  setConversationDraftQuote,
} from '../../lib/chatDraftStore';
import {
  OPTIMISTIC_STICKER_ID_PREFIX,
  OPTIMISTIC_TEXT_ID_PREFIX,
  STICKER_COOLDOWN_MS,
  isOptimisticChatMessageId,
  recordRecentSticker,
} from '../../lib/chatStickers';
import { recordRecentEmoji } from '../../lib/emojiCatalog';
import {
  insertTextAtCaret,
  syncInputCaret,
  type CaretSelection,
} from '../../lib/inputCaret';
import type {
  IChatConversation,
  IChatMessage,
  IChatReactionSummary,
  IChatReplyPreview,
  IChatSticker,
  IUserProfile,
  LanguageCode,
} from '../../types/models';
import type { TranslateFn } from '../../utils/time';
import { applyOptimisticReactionToggle } from './chatHelpers';
import { useChatMediaUploadActions } from './useChatMediaUploadActions';

export interface FailedTextMessageEntry {
  optimisticId: string;
  conversationId: string;
  content: string;
  replyTo: IChatReplyPreview | null;
  error: string;
}

interface QueuedTextSendJob {
  optimisticId: string;
  conversationId: string;
  content: string;
  replyTo: IChatReplyPreview | null;
}

export interface UseChatMessagingActionsOptions {
  authToken: string | null;
  authUserId: string | null;
  authUser: IUserProfile | null;
  locale: LanguageCode;
  t: TranslateFn;
  selectedConversationId: string | null;
  selectedConversationIdRef: { current: string | null };
  activeConversationRef: { current: IChatConversation | null };
  chatMessagesByConversation: Record<string, IChatMessage[]>;
  appendChatMessage: (conversationId: string, msg: IChatMessage) => void;
  replaceOptimisticChatMessage: (
    conversationId: string,
    optimisticId: string,
    realMsg: IChatMessage,
  ) => void;
  removeChatMessage: (conversationId: string, messageId: string) => void;
  updateChatMessageReactions: (
    conversationId: string,
    messageId: string,
    reactions: IChatReactionSummary[],
  ) => void;
  upsertChatConversation: (conv: IChatConversation) => void;
  scrollMessagesToBottom: (options?: {
    force?: boolean;
    immediate?: boolean;
    smooth?: boolean;
  }) => void;
  replyingToRef: { current: IChatReplyPreview | null };
  setReplyingTo: (val: IChatReplyPreview | null) => void;
  setQuickReactMessageId: (val: string | null) => void;
  messageDraftRef: { current: string };
  setMessageDraft: (val: string) => void;
  handleDraftChange: (next: string) => void;
  emojiPickerOpenRef: { current: boolean };
  setEmojiPickerOpen: (val: boolean) => void;
  reactionPickerMessageIdRef: { current: string | null };
  setReactionPickerMessageId: (val: string | null) => void;
  setComposerFocused: (val: boolean) => void;
  setComposerActionsCollapsed: (val: boolean) => void;
  composerSelectionRef: { current: CaretSelection };
  composerSelectionKnownRef: { current: boolean };
  setComposerSelection: (val: CaretSelection | null) => void;
  setComposerSelectionVersion: (updater: (v: number) => number) => void;
  getEffectiveComposerSelection: (draft: string) => CaretSelection;
  resetComposerSelection: (syncOpenTray?: boolean) => void;
  setRecentEmojis: (val: string[]) => void;
  setRecentStickerKeys: (val: string[]) => void;
  stickerCooldownUntilRef: { current: number };
  setStickerFeedback: (val: string | null) => void;
  showStickerFeedback: (message: string) => void;
  startStickerCooldown: (durationMs: number) => void;
}

const DUPLICATE_CONFIRM_GUARD_MS = 250;

export function useChatMessagingActions({
  authToken,
  authUserId,
  authUser,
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
  scrollMessagesToBottom,
  replyingToRef,
  setReplyingTo,
  setQuickReactMessageId,
  messageDraftRef,
  setMessageDraft,
  handleDraftChange,
  emojiPickerOpenRef,
  setEmojiPickerOpen,
  reactionPickerMessageIdRef,
  setReactionPickerMessageId,
  setComposerFocused,
  setComposerActionsCollapsed,
  composerSelectionRef,
  composerSelectionKnownRef,
  setComposerSelection,
  setComposerSelectionVersion,
  getEffectiveComposerSelection,
  resetComposerSelection,
  setRecentEmojis,
  setRecentStickerKeys,
  stickerCooldownUntilRef,
  setStickerFeedback,
  showStickerFeedback,
  startStickerCooldown,
}: UseChatMessagingActionsOptions) {
  const [sendingByConversation, setSendingByConversation] = useState<Record<string, boolean>>({});
  const [sendingMessageIds, setSendingMessageIds] = useState<Record<string, boolean>>({});
  const [failedMessagesById, setFailedMessagesById] = useState<
    Record<string, FailedTextMessageEntry>
  >({});
  const [sendError, setSendError] = useState<string | null>(null);

  const failedMessagesByIdRef = useRef(failedMessagesById);
  failedMessagesByIdRef.current = failedMessagesById;
  const chatMessagesByConversationRef = useRef(chatMessagesByConversation);
  chatMessagesByConversationRef.current = chatMessagesByConversation;

  const sendQueueByConvRef = useRef<Map<string, QueuedTextSendJob[]>>(new Map());
  const sendQueueActiveRef = useRef<Set<string>>(new Set());
  const lastQueuedSendRef = useRef<{ convId: string; text: string; at: number } | null>(null);
  const reactionInFlightRef = useRef<Set<string>>(new Set());
  const optimisticStickerSeqRef = useRef<number>(0);
  const optimisticTextSeqRef = useRef<number>(0);

  const mediaUpload = useChatMediaUploadActions({
    authToken,
    locale,
    t,
    selectedConversationId,
    selectedConversationIdRef,
    appendChatMessage,
    upsertChatConversation,
    scrollMessagesToBottom,
    replyingToRef,
    setReplyingTo,
    messageDraftRef,
    setMessageDraft,
    resetComposerSelection,
    setSendError,
  });

  const sendingMessage = Boolean(
    selectedConversationId && sendingByConversation[selectedConversationId],
  );

  const drainSendQueue = useCallback(
    async (conversationId: string) => {
      'background only';
      if (sendQueueActiveRef.current.has(conversationId)) {
        return;
      }
      const queue = sendQueueByConvRef.current.get(conversationId);
      if (!queue || queue.length === 0) {
        return;
      }
      sendQueueActiveRef.current.add(conversationId);
      setSendingByConversation((prev) =>
        prev[conversationId] ? prev : { ...prev, [conversationId]: true },
      );

      try {
        while (queue.length > 0) {
          const job = queue.shift()!;
          try {
            const res = await sendChatMessage(
              job.conversationId,
              {
                content: job.content,
                ...(job.replyTo ? { replyToMessageId: job.replyTo.id } : {}),
              },
              authToken ?? undefined,
            );
            if (!res.message.id) {
              throw new Error(t('chat.sendError'));
            }
            const hydratedMessage: IChatMessage =
              job.replyTo && !res.message.replyTo
                ? {
                    ...res.message,
                    replyToMessageId: res.message.replyToMessageId || job.replyTo.id,
                    replyTo: job.replyTo,
                  }
                : res.message;
            replaceOptimisticChatMessage(job.conversationId, job.optimisticId, hydratedMessage);
            if (res.conversation.id) {
              upsertChatConversation(res.conversation);
            }
            setSendingMessageIds((prev) => {
              if (!prev[job.optimisticId]) {
                return prev;
              }
              const next = { ...prev };
              delete next[job.optimisticId];
              return next;
            });
            setFailedMessagesById((prev) => {
              if (!prev[job.optimisticId]) {
                return prev;
              }
              const next = { ...prev };
              delete next[job.optimisticId];
              return next;
            });
          } catch (err: unknown) {
            const errMessage =
              err instanceof Error && err.message ? err.message : t('chat.sendError');
            setSendingMessageIds((prev) => {
              if (!prev[job.optimisticId]) {
                return prev;
              }
              const next = { ...prev };
              delete next[job.optimisticId];
              return next;
            });
            setFailedMessagesById((prev) => ({
              ...prev,
              [job.optimisticId]: {
                optimisticId: job.optimisticId,
                conversationId: job.conversationId,
                content: job.content,
                replyTo: job.replyTo,
                error: errMessage,
              },
            }));
            if (selectedConversationIdRef.current === job.conversationId) {
              setSendError(errMessage);
            }
          }
        }
      } finally {
        sendQueueActiveRef.current.delete(conversationId);
        const remaining = sendQueueByConvRef.current.get(conversationId);
        if (!remaining || remaining.length === 0) {
          sendQueueByConvRef.current.delete(conversationId);
          setSendingByConversation((prev) => {
            if (!prev[conversationId]) {
              return prev;
            }
            const next = { ...prev };
            delete next[conversationId];
            return next;
          });
        } else {
          void drainSendQueue(conversationId);
        }
      }
    },
    [
      authToken,
      replaceOptimisticChatMessage,
      upsertChatConversation,
      selectedConversationIdRef,
      t,
    ],
  );

  const enqueueTextMessage = useCallback(
    (job: QueuedTextSendJob) => {
      'background only';
      let queue = sendQueueByConvRef.current.get(job.conversationId);
      if (!queue) {
        queue = [];
        sendQueueByConvRef.current.set(job.conversationId, queue);
      }
      queue.push(job);
      void drainSendQueue(job.conversationId);
    },
    [drainSendQueue],
  );

  const handleSendMessage = useCallback(
    async (overrideText?: string) => {
      'background only';
      const targetConversationId = selectedConversationIdRef.current;
      if (!authToken || !targetConversationId) {
        return;
      }

      // If user has staged media preview items waiting, Send uploads them with optional caption!
      const stagedItems = mediaUpload.stagedMediaByConvRef.current[targetConversationId] ?? [];
      if (stagedItems.length > 0 && overrideText === undefined) {
        await mediaUpload.handleSendStagedMedia();
        return;
      }

      const rawDraft =
        typeof overrideText === 'string' ? overrideText : messageDraftRef.current;
      const trimmed = rawDraft.trim();
      if (!trimmed) {
        return;
      }

      // Guard against accidental same-tick double confirm (e.g. IME confirm + tap duplicate)
      // while allowing distinct rapid burst messages to enqueue immediately in FIFO order.
      const now = Date.now();
      const last = lastQueuedSendRef.current;
      if (
        typeof overrideText === 'string' &&
        last &&
        last.convId === targetConversationId &&
        last.text === trimmed &&
        now - last.at < DUPLICATE_CONFIRM_GUARD_MS &&
        messageDraftRef.current.trim().length === 0
      ) {
        return;
      }
      lastQueuedSendRef.current = { convId: targetConversationId, text: trimmed, at: now };

      const activeQuote = replyingToRef.current;
      setSendError(null);

      const optimisticSeq = ++optimisticTextSeqRef.current;
      const optimisticId = `${OPTIMISTIC_TEXT_ID_PREFIX}${now}-${optimisticSeq}`;
      const selfUserId = authUserId || authUser?.id || '';
      const selfMember = selfUserId
        ? activeConversationRef.current?.members.find((m) => m.id === selfUserId)
        : undefined;
      const optimisticMessage: IChatMessage = {
        id: optimisticId,
        conversationId: targetConversationId,
        sender: {
          id: selfUserId,
          username: selfMember?.username || authUser?.username || '',
          fullName:
            selfMember?.fullName || authUser?.fullName || authUser?.username || '',
          avatarUrl: selfMember?.avatarUrl || authUser?.avatarImageUrl || '',
          ...(typeof selfMember?.nickname === 'string' && selfMember.nickname.trim()
            ? { nickname: selfMember.nickname.trim() }
            : {}),
        },
        content: trimmed,
        sharedPost: null,
        attachments: [],
        reactions: [],
        ...(activeQuote ? { replyToMessageId: activeQuote.id, replyTo: activeQuote } : {}),
        createdAt: new Date(now).toISOString(),
      };

      // Instant optimistic draft & quote clear (0ms RTT wait) + force-flush Gboard/Telex DOM input
      messageDraftRef.current = '';
      setMessageDraft('');
      clearConversationDraft(targetConversationId);
      const keepTrayOpen =
        emojiPickerOpenRef.current && !reactionPickerMessageIdRef.current;
      resetComposerSelection(keepTrayOpen);
      if (activeQuote && replyingToRef.current?.id === activeQuote.id) {
        replyingToRef.current = null;
        setReplyingTo(null);
      }

      setSendingMessageIds((prev) => ({ ...prev, [optimisticId]: true }));
      appendChatMessage(targetConversationId, optimisticMessage);
      scrollMessagesToBottom({ force: true, smooth: false });

      enqueueTextMessage({
        optimisticId,
        conversationId: targetConversationId,
        content: trimmed,
        replyTo: activeQuote ?? null,
      });
    },
    [
      authToken,
      authUserId,
      authUser,
      selectedConversationIdRef,
      activeConversationRef,
      messageDraftRef,
      setMessageDraft,
      replyingToRef,
      setReplyingTo,
      emojiPickerOpenRef,
      reactionPickerMessageIdRef,
      appendChatMessage,
      scrollMessagesToBottom,
      resetComposerSelection,
      enqueueTextMessage,
      mediaUpload.stagedMediaByConvRef,
      mediaUpload.handleSendStagedMedia,
    ],
  );

  const handleRetryFailedMessage = useCallback(
    (optimisticId: string) => {
      'background only';
      const failed = failedMessagesByIdRef.current[optimisticId];
      if (!failed || !authToken) {
        return;
      }
      setSendError(null);
      setFailedMessagesById((prev) => {
        if (!prev[optimisticId]) {
          return prev;
        }
        const next = { ...prev };
        delete next[optimisticId];
        return next;
      });
      setSendingMessageIds((prev) => ({ ...prev, [optimisticId]: true }));
      enqueueTextMessage({
        optimisticId: failed.optimisticId,
        conversationId: failed.conversationId,
        content: failed.content,
        replyTo: failed.replyTo,
      });
    },
    [authToken, enqueueTextMessage],
  );

  const handleDismissFailedMessage = useCallback(
    (optimisticId: string) => {
      'background only';
      const failed = failedMessagesByIdRef.current[optimisticId];
      if (!failed) {
        return;
      }
      removeChatMessage(failed.conversationId, optimisticId);
      setFailedMessagesById((prev) => {
        if (!prev[optimisticId]) {
          return prev;
        }
        const next = { ...prev };
        delete next[optimisticId];
        return next;
      });
    },
    [removeChatMessage],
  );

  const handleToggleReaction = useCallback(
    async (messageId: string, emoji: string) => {
      'background only';
      const targetConversationId = selectedConversationIdRef.current;
      const cleanEmoji = emoji.trim();
      if (
        !authToken ||
        !targetConversationId ||
        !messageId ||
        !cleanEmoji ||
        isOptimisticChatMessageId(messageId)
      ) {
        return;
      }
      const pendingKey = `${messageId}:${cleanEmoji}`;
      if (reactionInFlightRef.current.has(pendingKey)) {
        return;
      }

      setQuickReactMessageId(null);
      setSendError(null);

      const currentList = chatMessagesByConversationRef.current[targetConversationId] ?? [];
      const targetMsg = currentList.find((m) => m.id === messageId);
      const previousReactions = targetMsg?.reactions ?? [];
      const optimisticReactions = applyOptimisticReactionToggle(
        previousReactions,
        cleanEmoji,
        authUserId,
      );

      updateChatMessageReactions(targetConversationId, messageId, optimisticReactions);
      setRecentEmojis(recordRecentEmoji(cleanEmoji));

      reactionInFlightRef.current.add(pendingKey);
      try {
        const res = await toggleChatMessageReaction(messageId, cleanEmoji, authToken);
        updateChatMessageReactions(
          res.conversationId || targetConversationId,
          res.messageId || messageId,
          res.reactions,
        );
      } catch {
        updateChatMessageReactions(targetConversationId, messageId, previousReactions);
        if (selectedConversationIdRef.current === targetConversationId) {
          setSendError(t('chat.reactionError'));
        }
      } finally {
        reactionInFlightRef.current.delete(pendingKey);
      }
    },
    [
      authToken,
      authUserId,
      selectedConversationIdRef,
      updateChatMessageReactions,
      setQuickReactMessageId,
      setRecentEmojis,
      t,
    ],
  );

  const handleSendSticker = useCallback(
    async (sticker: IChatSticker) => {
      'background only';
      const targetConversationId = selectedConversationIdRef.current;
      if (!authToken || !targetConversationId || !sticker.packId || !sticker.id) {
        return;
      }
      const remaining = stickerCooldownUntilRef.current - Date.now();
      if (remaining > 0) {
        const secs = (Math.ceil(remaining / 100) / 10).toFixed(1);
        showStickerFeedback(t('chat.stickerCooldownNotice', { seconds: secs }));
        return;
      }

      const activeQuote = replyingToRef.current;
      emojiPickerOpenRef.current = false;
      reactionPickerMessageIdRef.current = null;
      setEmojiPickerOpen(false);
      setReactionPickerMessageId(null);
      setComposerFocused(false);
      if (messageDraftRef.current.trim().length === 0) {
        setComposerActionsCollapsed(false);
      }
      setSendError(null);
      setStickerFeedback(null);
      if (activeQuote && replyingToRef.current?.id === activeQuote.id) {
        replyingToRef.current = null;
        setReplyingTo(null);
        setConversationDraftQuote(targetConversationId, null);
      }
      startStickerCooldown(STICKER_COOLDOWN_MS);

      const optimisticSeq = ++optimisticStickerSeqRef.current;
      const optimisticId = `${OPTIMISTIC_STICKER_ID_PREFIX}${Date.now()}-${optimisticSeq}`;
      const selfUserId = authUserId || authUser?.id || '';
      const selfMember = selfUserId
        ? activeConversationRef.current?.members.find((m) => m.id === selfUserId)
        : undefined;
      const optimisticMessage: IChatMessage = {
        id: optimisticId,
        conversationId: targetConversationId,
        sender: {
          id: selfUserId,
          username: selfMember?.username || authUser?.username || '',
          fullName:
            selfMember?.fullName || authUser?.fullName || authUser?.username || '',
          avatarUrl: selfMember?.avatarUrl || authUser?.avatarImageUrl || '',
        },
        content: '',
        sharedPost: null,
        sticker,
        attachments: [],
        reactions: [],
        ...(activeQuote ? { replyToMessageId: activeQuote.id, replyTo: activeQuote } : {}),
        createdAt: new Date().toISOString(),
      };

      appendChatMessage(targetConversationId, optimisticMessage);
      setRecentStickerKeys(recordRecentSticker(sticker.packId, sticker.id));
      scrollMessagesToBottom({ force: true, smooth: false });

      try {
        const res = await sendChatMessage(
          targetConversationId,
          {
            stickerPackId: sticker.packId,
            stickerId: sticker.id,
            ...(activeQuote ? { replyToMessageId: activeQuote.id } : {}),
          },
          authToken,
        );
        if (!res.message.id) {
          throw new Error(t('chat.stickerSendError'));
        }
        const hydratedMessage: IChatMessage =
          activeQuote && !res.message.replyTo
            ? {
                ...res.message,
                replyToMessageId: res.message.replyToMessageId || activeQuote.id,
                replyTo: activeQuote,
              }
            : res.message;
        replaceOptimisticChatMessage(targetConversationId, optimisticId, hydratedMessage);
        if (res.conversation.id) {
          upsertChatConversation(res.conversation);
        }
      } catch (err: unknown) {
        removeChatMessage(targetConversationId, optimisticId);
        if (selectedConversationIdRef.current === targetConversationId) {
          if (activeQuote && !replyingToRef.current) {
            replyingToRef.current = activeQuote;
            setReplyingTo(activeQuote);
          }
          if (
            err instanceof ApiError &&
            (err.status === 429 || err.code === 'STICKER_RATE_LIMITED')
          ) {
            const retryMs = err.retryAfterMs ?? STICKER_COOLDOWN_MS;
            startStickerCooldown(retryMs);
            const rateLimitedMessage = t('chat.stickerRateLimited');
            setSendError(rateLimitedMessage);
            showStickerFeedback(rateLimitedMessage);
          } else {
            const errorMessage =
              err instanceof Error && err.message ? err.message : t('chat.stickerSendError');
            setSendError(errorMessage);
            showStickerFeedback(errorMessage);
          }
        }
      }
    },
    [
      authToken,
      authUserId,
      authUser,
      selectedConversationIdRef,
      activeConversationRef,
      messageDraftRef,
      replyingToRef,
      setReplyingTo,
      emojiPickerOpenRef,
      setEmojiPickerOpen,
      reactionPickerMessageIdRef,
      setReactionPickerMessageId,
      setComposerFocused,
      setComposerActionsCollapsed,
      stickerCooldownUntilRef,
      setStickerFeedback,
      setRecentStickerKeys,
      appendChatMessage,
      replaceOptimisticChatMessage,
      removeChatMessage,
      upsertChatConversation,
      scrollMessagesToBottom,
      showStickerFeedback,
      startStickerCooldown,
      t,
    ],
  );

  const handleSelectEmoji = useCallback(
    (emoji: string) => {
      'background only';
      const updatedRecent = recordRecentEmoji(emoji);
      setRecentEmojis(updatedRecent);
      if (reactionPickerMessageIdRef.current) {
        const targetId = reactionPickerMessageIdRef.current;
        emojiPickerOpenRef.current = false;
        reactionPickerMessageIdRef.current = null;
        setEmojiPickerOpen(false);
        setReactionPickerMessageId(null);
        void handleToggleReaction(targetId, emoji);
        return;
      }
      const currentDraft = messageDraftRef.current;
      const currentSelection = getEffectiveComposerSelection(currentDraft);
      const { nextValue, nextCaret } = insertTextAtCaret(currentDraft, emoji, currentSelection);
      const nextSelection: CaretSelection = { start: nextCaret, end: nextCaret };
      composerSelectionRef.current = nextSelection;
      composerSelectionKnownRef.current = true;
      setComposerSelection(nextSelection);
      setComposerSelectionVersion((v) => v + 1);
      setComposerFocused(true);
      setComposerActionsCollapsed(true);
      handleDraftChange(nextValue);
      const keepTrayFocusMode =
        emojiPickerOpenRef.current && !reactionPickerMessageIdRef.current;
      syncInputCaret({
        selector: '#chat-message-input',
        value: nextValue,
        selectionStart: nextCaret,
        selectionEnd: nextCaret,
        inputMode: keepTrayFocusMode ? 'none' : 'text',
        keepFocus: true,
        scrollToCaret: true,
        forceSync: true,
      });
    },
    [
      setRecentEmojis,
      reactionPickerMessageIdRef,
      emojiPickerOpenRef,
      setEmojiPickerOpen,
      setReactionPickerMessageId,
      handleToggleReaction,
      messageDraftRef,
      getEffectiveComposerSelection,
      composerSelectionRef,
      composerSelectionKnownRef,
      setComposerSelection,
      setComposerSelectionVersion,
      setComposerFocused,
      setComposerActionsCollapsed,
      handleDraftChange,
    ],
  );

  return {
    sendingMessage,
    sendingMessageIds,
    failedMessagesById,
    uploadingAttachment: mediaUpload.uploadingAttachment,
    stagedMediaItems: mediaUpload.stagedMediaItems,
    activeUploadProgress: mediaUpload.activeUploadProgress,
    sendError,
    setSendError,
    attachmentError: mediaUpload.attachmentError,
    setAttachmentError: mediaUpload.setAttachmentError,
    handleSendMessage,
    handleRetryFailedMessage,
    handleDismissFailedMessage,
    handlePickAndUploadAttachment: mediaUpload.handlePickAndUploadAttachment,
    handleRemoveStagedMediaItem: mediaUpload.handleRemoveStagedMediaItem,
    handleClearStagedMedia: mediaUpload.handleClearStagedMedia,
    handleSendStagedMedia: mediaUpload.handleSendStagedMedia,
    handleCancelUpload: mediaUpload.handleCancelUpload,
    handleDownloadAttachment: mediaUpload.handleDownloadAttachment,
    handleOpenMediaViewer: mediaUpload.handleOpenMediaViewer,
    handleToggleReaction,
    handleSendSticker,
    handleSelectEmoji,
  };
}
