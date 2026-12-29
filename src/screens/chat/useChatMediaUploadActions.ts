import { useCallback, useEffect, useRef, useState } from '@lynx-js/react';

import {
  cancelFileUpload,
  createFileUploadRequestId,
  discardStagedMedia,
  parseUploadProgressPayload,
  stageMediaPick,
  uploadStagedMedia,
  type StagedMediaItem,
  type UploadProgressEvent,
} from '../../api/chatMediaBridge';
import {
  API_ENDPOINTS,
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
} from '../../api/client';
import {
  clearConversationDraft,
  setConversationDraftQuote,
} from '../../lib/chatDraftStore';
import type {
  FilePickAndUploadResult,
  IChatAttachment,
  IChatConversation,
  IChatMessage,
  IChatReplyPreview,
  LanguageCode,
  MediaViewerItem,
} from '../../types/models';
import type { TranslateFn } from '../../utils/time';
import { getChatGlobalEventEmitter } from './chatHelpers';
import { MAX_CHAT_ATTACHMENT_BYTES } from './chatTypes';

export interface UseChatMediaUploadActionsOptions {
  authToken: string | null;
  locale: LanguageCode;
  t: TranslateFn;
  selectedConversationId: string | null;
  selectedConversationIdRef: { current: string | null };
  appendChatMessage: (conversationId: string, msg: IChatMessage) => void;
  upsertChatConversation: (conv: IChatConversation) => void;
  scrollMessagesToBottom: (options?: {
    force?: boolean;
    immediate?: boolean;
    smooth?: boolean;
  }) => void;
  replyingToRef: { current: IChatReplyPreview | null };
  setReplyingTo: (val: IChatReplyPreview | null) => void;
  messageDraftRef: { current: string };
  setMessageDraft: (val: string) => void;
  resetComposerSelection: (syncOpenTray?: boolean) => void;
  setSendError: (val: string | null) => void;
}

export function useChatMediaUploadActions({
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
}: UseChatMediaUploadActionsOptions) {
  const [uploadingByConversation, setUploadingByConversation] = useState<Record<string, boolean>>(
    {},
  );
  const [stagedMediaByConversation, setStagedMediaByConversation] = useState<
    Record<string, StagedMediaItem[]>
  >({});
  const [uploadProgressByConversation, setUploadProgressByConversation] = useState<
    Record<string, UploadProgressEvent | null>
  >({});
  const [attachmentError, setAttachmentError] = useState<string | null>(null);

  const uploadingRef = useRef<Set<string>>(new Set());
  const activeUploadRequestIdByConvRef = useRef<Map<string, string>>(new Map());
  const uploadRequestToConvRef = useRef<Map<string, string>>(new Map());
  const stagedMediaByConvRef = useRef<Record<string, StagedMediaItem[]>>(
    stagedMediaByConversation,
  );
  stagedMediaByConvRef.current = stagedMediaByConversation;

  const uploadingAttachment = Boolean(
    selectedConversationId && uploadingByConversation[selectedConversationId],
  );
  const stagedMediaItems = selectedConversationId
    ? (stagedMediaByConversation[selectedConversationId] ?? [])
    : [];
  const activeUploadProgress = selectedConversationId
    ? (uploadProgressByConversation[selectedConversationId] ?? null)
    : null;

  // Subscribe to native/shell uploadProgress events for live % progress bar
  useEffect(() => {
    'background only';
    const emitter = getChatGlobalEventEmitter();
    if (!emitter || typeof emitter.addListener !== 'function') {
      return;
    }
    const onUploadProgress = (...args: unknown[]) => {
      'background only';
      const parsed = parseUploadProgressPayload(args[0]);
      if (!parsed) {
        return;
      }
      const convId = uploadRequestToConvRef.current.get(parsed.requestId);
      if (!convId) {
        return;
      }
      setUploadProgressByConversation((prev) => ({
        ...prev,
        [convId]: parsed,
      }));
    };
    emitter.addListener('uploadProgress', onUploadProgress);
    return () => {
      'background only';
      try {
        emitter.removeListener?.('uploadProgress', onUploadProgress);
      } catch {
        // Ignore cleanup errors
      }
    };
  }, []);

  const applyUploadedAttachmentResult = useCallback(
    (
      targetConversationId: string,
      result: FilePickAndUploadResult,
      caption: string,
      rawDraft: string,
      activeQuote: IChatReplyPreview | null,
    ) => {
      'background only';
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
          clearConversationDraft(targetConversationId);
          resetComposerSelection(false);
        }
        if (activeQuote && replyingToRef.current?.id === activeQuote.id) {
          replyingToRef.current = null;
          setReplyingTo(null);
          setConversationDraftQuote(targetConversationId, null);
        }
        scrollMessagesToBottom({ force: true, smooth: false });
      }
    },
    [
      selectedConversationIdRef,
      appendChatMessage,
      upsertChatConversation,
      messageDraftRef,
      setMessageDraft,
      resetComposerSelection,
      replyingToRef,
      setReplyingTo,
      scrollMessagesToBottom,
      t,
    ],
  );

  const handleSendStagedMedia = useCallback(async () => {
    'background only';
    const targetConversationId = selectedConversationIdRef.current;
    if (!authToken || !targetConversationId || uploadingRef.current.has(targetConversationId)) {
      return;
    }
    const items = stagedMediaByConvRef.current[targetConversationId] ?? [];
    if (items.length === 0) {
      return;
    }

    const rawDraft = messageDraftRef.current;
    const caption = rawDraft.trim();
    const activeQuote = replyingToRef.current;
    const requestId = createFileUploadRequestId('sup');

    uploadingRef.current.add(targetConversationId);
    activeUploadRequestIdByConvRef.current.set(targetConversationId, requestId);
    uploadRequestToConvRef.current.set(requestId, targetConversationId);
    setUploadingByConversation((prev) => ({ ...prev, [targetConversationId]: true }));
    setUploadProgressByConversation((prev) => ({
      ...prev,
      [targetConversationId]: {
        requestId,
        loadedBytes: 0,
        totalBytes: items.reduce((sum, item) => sum + item.sizeBytes, 0),
        percent: 0,
        fileCount: items.length,
      },
    }));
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

      const result = await uploadStagedMedia({
        requestId,
        stageIds: items.map((item) => item.stageId),
        uploadUrl,
        token: authToken,
        fieldName: 'file',
        maxSizeBytes: MAX_CHAT_ATTACHMENT_BYTES,
        ...(Object.keys(extraFields).length > 0 ? { extraFields } : {}),
      });

      if (result.ok) {
        setStagedMediaByConversation((prev) => {
          const next = { ...prev };
          delete next[targetConversationId];
          return next;
        });
      }
      applyUploadedAttachmentResult(targetConversationId, result, caption, rawDraft, activeQuote);
    } catch (err: unknown) {
      if (selectedConversationIdRef.current === targetConversationId) {
        setAttachmentError(
          err instanceof Error && err.message ? err.message : t('chat.attachmentUploadError'),
        );
      }
    } finally {
      uploadingRef.current.delete(targetConversationId);
      activeUploadRequestIdByConvRef.current.delete(targetConversationId);
      uploadRequestToConvRef.current.delete(requestId);
      setUploadingByConversation((prev) => {
        if (!prev[targetConversationId]) {
          return prev;
        }
        const next = { ...prev };
        delete next[targetConversationId];
        return next;
      });
      setUploadProgressByConversation((prev) => {
        if (!prev[targetConversationId]) {
          return prev;
        }
        const next = { ...prev };
        delete next[targetConversationId];
        return next;
      });
    }
  }, [
    authToken,
    selectedConversationIdRef,
    messageDraftRef,
    replyingToRef,
    applyUploadedAttachmentResult,
    setSendError,
    t,
  ]);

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
      setAttachmentError(null);
      setSendError(null);

      // 1. Prefer staged media pick for pre-send preview, optional caption & cancellable upload.
      const staged = await stageMediaPick({
        accept,
        maxFiles: 5,
        maxSizeBytes: MAX_CHAT_ATTACHMENT_BYTES,
      });
      if (staged.cancelled) {
        return;
      }
      if (staged.ok && staged.items.length > 0) {
        setStagedMediaByConversation((prev) => {
          const existing = prev[targetConversationId] ?? [];
          const merged = [...existing, ...staged.items].slice(0, 5);
          return { ...prev, [targetConversationId]: merged };
        });
        return;
      }
      if (
        staged.error &&
        staged.error !== 'unsupported' &&
        staged.error !== 'bridge_unavailable'
      ) {
        if (selectedConversationIdRef.current === targetConversationId) {
          const mappedError =
            staged.error === 'file_too_large'
              ? t('chat.attachmentTooLarge')
              : staged.error === 'total_too_large'
                ? t('chat.attachmentTotalTooLarge')
                : staged.error === 'empty_file'
                  ? t('chat.attachmentEmptyError')
                  : t('chat.attachmentUploadError');
          setAttachmentError(mappedError);
        }
        return;
      }

      // 2. Fallback to legacy direct pickAndUploadFile when host/mock only supports it.
      const requestId = createFileUploadRequestId('fup');
      uploadingRef.current.add(targetConversationId);
      activeUploadRequestIdByConvRef.current.set(targetConversationId, requestId);
      uploadRequestToConvRef.current.set(requestId, targetConversationId);
      setUploadingByConversation((prev) =>
        prev[targetConversationId] ? prev : { ...prev, [targetConversationId]: true },
      );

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
          requestId,
          uploadUrl,
          token: authToken,
          fieldName: 'file',
          accept,
          maxSizeBytes: MAX_CHAT_ATTACHMENT_BYTES,
          ...(Object.keys(extraFields).length > 0 ? { extraFields } : {}),
        });

        applyUploadedAttachmentResult(targetConversationId, result, caption, rawDraft, activeQuote);
      } catch (err: unknown) {
        if (selectedConversationIdRef.current === targetConversationId) {
          setAttachmentError(
            err instanceof Error && err.message ? err.message : t('chat.attachmentUploadError'),
          );
        }
      } finally {
        uploadingRef.current.delete(targetConversationId);
        activeUploadRequestIdByConvRef.current.delete(targetConversationId);
        uploadRequestToConvRef.current.delete(requestId);
        setUploadingByConversation((prev) => {
          if (!prev[targetConversationId]) {
            return prev;
          }
          const next = { ...prev };
          delete next[targetConversationId];
          return next;
        });
        setUploadProgressByConversation((prev) => {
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
      replyingToRef,
      applyUploadedAttachmentResult,
      setSendError,
      t,
    ],
  );

  const handleRemoveStagedMediaItem = useCallback(
    (stageId: string) => {
      'background only';
      const convId = selectedConversationIdRef.current;
      if (!convId || !stageId) {
        return;
      }
      discardStagedMedia([stageId]);
      setStagedMediaByConversation((prev) => {
        const current = prev[convId] ?? [];
        const remaining = current.filter((item) => item.stageId !== stageId);
        if (remaining.length === 0) {
          const next = { ...prev };
          delete next[convId];
          return next;
        }
        return { ...prev, [convId]: remaining };
      });
    },
    [selectedConversationIdRef],
  );

  const handleClearStagedMedia = useCallback(() => {
    'background only';
    const convId = selectedConversationIdRef.current;
    if (!convId) {
      return;
    }
    const items = stagedMediaByConvRef.current[convId] ?? [];
    if (items.length > 0) {
      discardStagedMedia(items.map((item) => item.stageId));
    }
    setStagedMediaByConversation((prev) => {
      if (!prev[convId]) {
        return prev;
      }
      const next = { ...prev };
      delete next[convId];
      return next;
    });
  }, [selectedConversationIdRef]);

  const handleCancelUpload = useCallback(async () => {
    'background only';
    const convId = selectedConversationIdRef.current;
    if (!convId) {
      return;
    }
    const requestId = activeUploadRequestIdByConvRef.current.get(convId);
    if (!requestId) {
      return;
    }
    await cancelFileUpload(requestId);
  }, [selectedConversationIdRef]);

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

  return {
    uploadingAttachment,
    stagedMediaItems,
    stagedMediaByConvRef,
    activeUploadProgress,
    attachmentError,
    setAttachmentError,
    handlePickAndUploadAttachment,
    handleRemoveStagedMediaItem,
    handleClearStagedMedia,
    handleSendStagedMedia,
    handleCancelUpload,
    handleDownloadAttachment,
    handleOpenMediaViewer,
  };
}
