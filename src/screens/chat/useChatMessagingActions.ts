import { useCallback, useRef, useState } from '@lynx-js/react';

import {
  API_ENDPOINTS,
  ApiError,
  downloadFile,
  getEffectiveApiBaseUrl,
  isChatImageAttachment,
  isChatVideoAttachment,
  normalizeChatAttachment,
  normalizeChatConversation,
  normalizeChatMessage,
  openMediaViewer,
  pickAndUploadFile,
  resolveChatAttachmentUrl,
  sendChatMessage,
  toggleChatMessageReaction,
} from '../../api/client';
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
  setInputCaretMode,
  syncInputCaret,
  type CaretSelection,
} from '../../lib/inputCaret';
import type {
  IChatAttachment,
  IChatConversation,
  IChatMessage,
  IChatReactionSummary,
  IChatReplyPreview,
  IChatSticker,
  IUserProfile,
  LanguageCode,
  MediaViewerItem,
} from '../../types/models';
import type { TranslateFn } from '../../utils/time';
import { applyOptimisticReactionToggle } from './chatHelpers';
import { MAX_CHAT_ATTACHMENT_BYTES } from './chatTypes';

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
  const [sendError, setSendError] = useState<string | null>(null);
  const [uploadingByConversation, setUploadingByConversation] = useState<Record<string, boolean>>(
    {},
  );
  const [attachmentError, setAttachmentError] = useState<string | null>(null);

  const sendingRef = useRef<Set<string>>(new Set());
  const uploadingRef = useRef<Set<string>>(new Set());
  const reactionInFlightRef = useRef<Set<string>>(new Set());
  const optimisticStickerSeqRef = useRef<number>(0);
  const optimisticTextSeqRef = useRef<number>(0);

  const sendingMessage = Boolean(
    selectedConversationId && sendingByConversation[selectedConversationId],
  );
  const uploadingAttachment = Boolean(
    selectedConversationId && uploadingByConversation[selectedConversationId],
  );

  const handleSendMessage = useCallback(
    async (overrideText?: string) => {
      'background only';
      const targetConversationId = selectedConversationIdRef.current;
      if (!authToken || !targetConversationId || sendingRef.current.has(targetConversationId)) {
        return;
      }
      const rawDraft =
        typeof overrideText === 'string' ? overrideText : messageDraftRef.current;
      const trimmed = rawDraft.trim();
      if (!trimmed) {
        return;
      }
      const activeQuote = replyingToRef.current;

      sendingRef.current.add(targetConversationId);
      setSendingByConversation((prev) =>
        prev[targetConversationId] ? prev : { ...prev, [targetConversationId]: true },
      );
      setSendError(null);

      const optimisticSeq = ++optimisticTextSeqRef.current;
      const optimisticId = `${OPTIMISTIC_TEXT_ID_PREFIX}${Date.now()}-${optimisticSeq}`;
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
        createdAt: new Date().toISOString(),
      };

      appendChatMessage(targetConversationId, optimisticMessage);
      if (selectedConversationIdRef.current === targetConversationId) {
        if (activeQuote && replyingToRef.current?.id === activeQuote.id) {
          replyingToRef.current = null;
          setReplyingTo(null);
        }
        scrollMessagesToBottom({ force: true, smooth: false });
      }

      try {
        const res = await sendChatMessage(
          targetConversationId,
          {
            content: trimmed,
            ...(activeQuote ? { replyToMessageId: activeQuote.id } : {}),
          },
          authToken,
        );
        if (!res.message.id) {
          throw new Error(t('chat.sendError'));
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
        if (selectedConversationIdRef.current === targetConversationId) {
          if (
            messageDraftRef.current === rawDraft ||
            messageDraftRef.current.trim() === trimmed
          ) {
            messageDraftRef.current = '';
            setMessageDraft('');
            const keepTrayOpen =
              emojiPickerOpenRef.current && !reactionPickerMessageIdRef.current;
            resetComposerSelection(keepTrayOpen);
          }
          scrollMessagesToBottom({ force: true, smooth: false });
        }
      } catch (err: unknown) {
        removeChatMessage(targetConversationId, optimisticId);
        if (selectedConversationIdRef.current === targetConversationId) {
          if (activeQuote && !replyingToRef.current) {
            replyingToRef.current = activeQuote;
            setReplyingTo(activeQuote);
          }
          setSendError(err instanceof Error && err.message ? err.message : t('chat.sendError'));
        }
      } finally {
        sendingRef.current.delete(targetConversationId);
        setSendingByConversation((prev) => {
          if (!prev[targetConversationId]) {
            return prev;
          }
          const next = { ...prev };
          delete next[targetConversationId];
          return next;
        });
      }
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
      replaceOptimisticChatMessage,
      removeChatMessage,
      upsertChatConversation,
      scrollMessagesToBottom,
      resetComposerSelection,
      t,
    ],
  );

  const handlePickAndUploadAttachment = useCallback(
    async (mode: 'media' | 'file' = 'file') => {
      'background only';
      const targetConversationId = selectedConversationIdRef.current;
      if (!authToken || !targetConversationId || uploadingRef.current.has(targetConversationId)) {
        return;
      }

      const rawDraft = messageDraftRef.current;
      const caption = rawDraft.trim();
      const activeQuote = replyingToRef.current;
      const accept = mode === 'media' ? 'image/*,video/*' : '*/*';

      uploadingRef.current.add(targetConversationId);
      setUploadingByConversation((prev) =>
        prev[targetConversationId] ? prev : { ...prev, [targetConversationId]: true },
      );
      setAttachmentError(null);
      setSendError(null);

      try {
        const apiBase = getEffectiveApiBaseUrl();
        const uploadUrl = `${apiBase}${API_ENDPOINTS.CHAT}/conversations/${encodeURIComponent(targetConversationId)}/attachments`;
        const extraFields: Record<string, string> = {};
        if (caption) {
          extraFields.content = caption;
        }
        if (activeQuote?.id) {
          extraFields.replyToMessageId = activeQuote.id;
        }

        const result = await pickAndUploadFile({
          uploadUrl,
          token: authToken,
          fieldName: 'file',
          accept,
          maxSizeBytes: MAX_CHAT_ATTACHMENT_BYTES,
          ...(Object.keys(extraFields).length > 0 ? { extraFields } : {}),
        });

        if (result.cancelled) {
          return;
        }

        if (!result.ok) {
          if (selectedConversationIdRef.current === targetConversationId) {
            const bodyObj =
              result.body && typeof result.body === 'object'
                ? (result.body as Record<string, unknown>)
                : null;
            const serverErr =
              (typeof bodyObj?.message === 'string' && bodyObj.message.trim()) ||
              (typeof bodyObj?.error === 'string' && bodyObj.error.trim()) ||
              '';
            const mappedError =
              result.error === 'file_too_large'
                ? t('chat.attachmentTooLarge')
                : result.error === 'total_too_large'
                  ? t('chat.attachmentTotalTooLarge')
                  : result.error === 'empty_file'
                    ? t('chat.attachmentEmptyError')
                    : result.error === 'bridge_unavailable'
                      ? t('chat.attachmentUnsupported')
                      : serverErr || t('chat.attachmentUploadError');
            setAttachmentError(mappedError);
          }
          return;
        }

        const bodyObj =
          result.body && typeof result.body === 'object'
            ? (result.body as Record<string, unknown>)
            : null;
        const rawMessage =
          bodyObj?.message && typeof bodyObj.message === 'object'
            ? (bodyObj.message as Partial<IChatMessage>)
            : null;
        const rawConversation =
          bodyObj?.conversation && typeof bodyObj.conversation === 'object'
            ? (bodyObj.conversation as Partial<IChatConversation>)
            : null;
        const topLevelAttachments = Array.isArray(bodyObj?.attachments)
          ? bodyObj.attachments
              .map((item) => normalizeChatAttachment(item as Partial<IChatAttachment>))
              .filter((item): item is IChatAttachment => item !== null)
          : [];

        if (rawMessage) {
          const normalizedMsg = normalizeChatMessage({
            ...rawMessage,
            ...(topLevelAttachments.length > 0 &&
            (!Array.isArray(rawMessage.attachments) || rawMessage.attachments.length === 0)
              ? { attachments: topLevelAttachments }
              : {}),
          });
          if (normalizedMsg.id) {
            const hydratedMsg: IChatMessage =
              activeQuote && !normalizedMsg.replyTo
                ? {
                    ...normalizedMsg,
                    replyToMessageId: normalizedMsg.replyToMessageId || activeQuote.id,
                    replyTo: activeQuote,
                  }
                : normalizedMsg;
            appendChatMessage(targetConversationId, hydratedMsg);
          }
        }

        if (rawConversation) {
          const normalizedConv = normalizeChatConversation(rawConversation);
          if (normalizedConv.id) {
            upsertChatConversation(normalizedConv);
          }
        }

        if (selectedConversationIdRef.current === targetConversationId) {
          if (
            caption &&
            (messageDraftRef.current === rawDraft || messageDraftRef.current.trim() === caption)
          ) {
            messageDraftRef.current = '';
            setMessageDraft('');
            resetComposerSelection(false);
          }
          if (activeQuote && replyingToRef.current?.id === activeQuote.id) {
            replyingToRef.current = null;
            setReplyingTo(null);
          }
          scrollMessagesToBottom({ force: true, smooth: false });
        }
      } catch (err: unknown) {
        if (selectedConversationIdRef.current === targetConversationId) {
          setAttachmentError(
            err instanceof Error && err.message ? err.message : t('chat.attachmentUploadError'),
          );
        }
      } finally {
        uploadingRef.current.delete(targetConversationId);
        setUploadingByConversation((prev) => {
          if (!prev[targetConversationId]) {
            return prev;
          }
          const next = { ...prev };
          delete next[targetConversationId];
          return next;
        });
      }
    },
    [
      authToken,
      selectedConversationIdRef,
      messageDraftRef,
      setMessageDraft,
      replyingToRef,
      setReplyingTo,
      appendChatMessage,
      upsertChatConversation,
      scrollMessagesToBottom,
      resetComposerSelection,
      t,
    ],
  );

  const handleDownloadAttachment = useCallback(
    async (att: IChatAttachment) => {
      'background only';
      if (!att.downloadUrl) {
        return;
      }
      setAttachmentError(null);
      const resolvedUrl = resolveChatAttachmentUrl(att.downloadUrl, null);
      if (!resolvedUrl) {
        setAttachmentError(t('chat.attachmentDownloadError'));
        return;
      }
      const res = await downloadFile({
        url: resolvedUrl,
        filename: att.fileName,
        mimeType: att.mimeType,
        token: authToken ?? undefined,
      });
      if (!res.ok) {
        setAttachmentError(t('chat.attachmentDownloadError'));
      }
    },
    [authToken, t],
  );

  const handleOpenMediaViewer = useCallback(
    async (gallery: IChatAttachment[], activeId: string) => {
      'background only';
      setAttachmentError(null);
      const items: MediaViewerItem[] = [];
      let initialIndex = 0;

      for (const att of gallery) {
        const isVideo = isChatVideoAttachment(att);
        const isImage = !isVideo && isChatImageAttachment(att);
        if (!isVideo && !isImage) {
          continue;
        }
        const inlineUrl = resolveChatAttachmentUrl(att.downloadUrl, authToken, { inline: true });
        const downloadUrl = resolveChatAttachmentUrl(att.downloadUrl, null);
        if (!inlineUrl || !downloadUrl) {
          continue;
        }
        if (att.id === activeId) {
          initialIndex = items.length;
        }
        items.push({
          id: att.id,
          kind: isVideo ? 'video' : 'image',
          inlineUrl,
          downloadUrl,
          fileName: att.fileName,
          mimeType: att.mimeType,
          sizeBytes: att.sizeBytes,
          ...(authToken ? { token: authToken } : {}),
        });
      }

      if (items.length === 0) {
        setAttachmentError(t('chat.mediaViewerError'));
        return;
      }

      const res = await openMediaViewer({
        items,
        initialIndex,
        locale,
      });
      if (!res.ok) {
        setAttachmentError(t('chat.mediaViewerError'));
      }
    },
    [authToken, locale, t],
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

      const currentList = chatMessagesByConversation[targetConversationId] ?? [];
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
      chatMessagesByConversation,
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
      setInputCaretMode({
        selector: '#chat-message-input',
        inputMode: 'text',
        keepFocus: false,
      });
      setComposerFocused(false);
      if (messageDraftRef.current.trim().length === 0) {
        setComposerActionsCollapsed(false);
      }
      setSendError(null);
      setStickerFeedback(null);
      if (activeQuote && replyingToRef.current?.id === activeQuote.id) {
        replyingToRef.current = null;
        setReplyingTo(null);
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
    uploadingAttachment,
    sendError,
    setSendError,
    attachmentError,
    setAttachmentError,
    handleSendMessage,
    handlePickAndUploadAttachment,
    handleDownloadAttachment,
    handleOpenMediaViewer,
    handleToggleReaction,
    handleSendSticker,
    handleSelectEmoji,
  };
}
