import { useCallback, useEffect, useRef, useState } from '@lynx-js/react';

import {
  getCachedStickerPacks,
  getRecentStickerKeys,
  loadChatStickerPacks,
} from '../../lib/chatStickers';
import { getRecentEmojis, type EmojiCategoryId } from '../../lib/emojiCatalog';
import {
  clampCaretSelection,
  setInputCaretMode,
  syncInputCaret,
  type CaretSelection,
} from '../../lib/inputCaret';
import { dismissSoftKeyboard } from '../../lib/keyboardMetrics';
import type { IChatStickerPack } from '../../types/models';
import { getChatGlobalEventEmitter } from './chatHelpers';
import { MEMBER_FEEDBACK_DURATION_MS } from './chatTypes';

export interface UseChatComposerAndPickerOptions {
  isThreadOpen: boolean;
  selectedConversationId: string | null;
  isAtBottomRef: { current: boolean };
  scheduleKeyboardPinToBottom: () => void;
  onDismissThreadOverlays: () => void;
}

export function useChatComposerAndPicker({
  isThreadOpen,
  selectedConversationId,
  isAtBottomRef,
  scheduleKeyboardPinToBottom,
  onDismissThreadOverlays,
}: UseChatComposerAndPickerOptions) {
  const [messageDraft, setMessageDraft] = useState<string>('');
  const [emojiPickerOpen, setEmojiPickerOpen] = useState<boolean>(false);
  const [pickerTab, setPickerTab] = useState<'emoji' | 'sticker'>('emoji');
  const [emojiCategory, setEmojiCategory] = useState<EmojiCategoryId>('smileys');
  const [recentEmojis, setRecentEmojis] = useState<string[]>(() => getRecentEmojis());
  const [stickerPacks, setStickerPacks] = useState<IChatStickerPack[]>(() =>
    getCachedStickerPacks(),
  );
  const [activeStickerPackId, setActiveStickerPackId] = useState<string>('capybara');
  const [recentStickerKeys, setRecentStickerKeys] = useState<string[]>(() =>
    getRecentStickerKeys(),
  );
  const [stickerCooldownRemainingMs, setStickerCooldownRemainingMs] = useState<number>(0);
  const [stickerFeedback, setStickerFeedback] = useState<string | null>(null);
  const [reactionPickerMessageId, setReactionPickerMessageId] = useState<string | null>(null);
  const [composerFocused, setComposerFocused] = useState<boolean>(false);
  const [composerActionsCollapsed, setComposerActionsCollapsed] = useState<boolean>(false);
  const [composerSelection, setComposerSelection] = useState<CaretSelection | null>(null);
  const [composerSelectionVersion, setComposerSelectionVersion] = useState<number>(0);

  const emojiPickerOpenRef = useRef<boolean>(emojiPickerOpen);
  emojiPickerOpenRef.current = emojiPickerOpen;
  const reactionPickerMessageIdRef = useRef<string | null>(reactionPickerMessageId);
  reactionPickerMessageIdRef.current = reactionPickerMessageId;
  const messageDraftRef = useRef<string>(messageDraft);
  messageDraftRef.current = messageDraft;
  const composerSelectionRef = useRef<CaretSelection>({ start: 0, end: 0 });
  const composerSelectionKnownRef = useRef<boolean>(false);
  const stickerCooldownUntilRef = useRef<number>(0);
  const stickerCooldownIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stickerFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const getEffectiveComposerSelection = useCallback((draft: string): CaretSelection => {
    'background only';
    if (!composerSelectionKnownRef.current) {
      return { start: draft.length, end: draft.length };
    }
    return clampCaretSelection(composerSelectionRef.current, draft.length);
  }, []);

  const handleComposerSelectionChange = useCallback((nextSelection: CaretSelection) => {
    'background only';
    const clamped = clampCaretSelection(nextSelection, messageDraftRef.current.length);
    composerSelectionRef.current = clamped;
    composerSelectionKnownRef.current = true;
  }, []);

  const resetComposerSelection = useCallback((syncOpenTray = false) => {
    'background only';
    const zero: CaretSelection = { start: 0, end: 0 };
    composerSelectionRef.current = zero;
    composerSelectionKnownRef.current = false;
    setComposerSelection(syncOpenTray ? zero : null);
    if (syncOpenTray) {
      setComposerSelectionVersion((v) => v + 1);
      syncInputCaret({
        selector: '#chat-message-input',
        value: '',
        selectionStart: 0,
        selectionEnd: 0,
        inputMode: 'none',
        keepFocus: true,
        scrollToCaret: true,
      });
    }
  }, []);

  const handleDraftChange = useCallback((next: string) => {
    'background only';
    messageDraftRef.current = next;
    setMessageDraft(next);
  }, []);

  const handleComposerInputChange = useCallback(
    (next: string) => {
      'background only';
      handleDraftChange(next);
      if (next.length > 0) {
        setComposerActionsCollapsed(true);
      }
    },
    [handleDraftChange],
  );

  const handleExpandComposerActions = useCallback(() => {
    'background only';
    setComposerActionsCollapsed(false);
  }, []);

  const handleComposerInputWrapTap = useCallback(() => {
    'background only';
    if (!emojiPickerOpenRef.current) {
      return;
    }
    const wasComposerTray = !reactionPickerMessageIdRef.current;
    const currentDraft = messageDraftRef.current;
    const caret = getEffectiveComposerSelection(currentDraft);
    emojiPickerOpenRef.current = false;
    reactionPickerMessageIdRef.current = null;
    setEmojiPickerOpen(false);
    setReactionPickerMessageId(null);
    setComposerFocused(true);
    setComposerActionsCollapsed(true);
    if (wasComposerTray) {
      setComposerSelection(caret);
      setComposerSelectionVersion((v) => v + 1);
      setInputCaretMode({
        selector: '#chat-message-input',
        inputMode: 'text',
        keepFocus: true,
        reopenKeyboard: true,
        preserveExistingSelection: true,
        value: currentDraft,
        selectionStart: caret.start,
        selectionEnd: caret.end,
      });
    }
    if (isAtBottomRef.current) {
      scheduleKeyboardPinToBottom();
    }
  }, [getEffectiveComposerSelection, isAtBottomRef, scheduleKeyboardPinToBottom]);

  const handleComposerFocus = useCallback(() => {
    'background only';
    setComposerFocused(true);
    setComposerActionsCollapsed(true);
    if (emojiPickerOpenRef.current) {
      // While the composer Emoji/Sticker tray is open, #chat-message-input intentionally stays
      // focused in inputMode="none" to keep the blinking caret alive. Spurious focus events
      // must NEVER close the composer tray; genuine input taps dismiss it via
      // handleComposerInputWrapTap / composerInputRestoreKeyboard.
      if (!reactionPickerMessageIdRef.current) {
        return;
      }
      emojiPickerOpenRef.current = false;
      reactionPickerMessageIdRef.current = null;
      setEmojiPickerOpen(false);
      setReactionPickerMessageId(null);
    }
    if (isAtBottomRef.current) {
      scheduleKeyboardPinToBottom();
    }
  }, [isAtBottomRef, scheduleKeyboardPinToBottom]);

  const handleComposerBlur = useCallback(() => {
    'background only';
    if (emojiPickerOpenRef.current && !reactionPickerMessageIdRef.current) {
      setComposerFocused(true);
      setComposerActionsCollapsed(true);
      return;
    }
    setComposerFocused(false);
    if (messageDraftRef.current.trim().length === 0) {
      setComposerActionsCollapsed(false);
    }
  }, []);

  const showStickerFeedback = useCallback((message: string) => {
    'background only';
    if (stickerFeedbackTimerRef.current !== null) {
      clearTimeout(stickerFeedbackTimerRef.current);
    }
    setStickerFeedback(message);
    stickerFeedbackTimerRef.current = setTimeout(() => {
      'background only';
      setStickerFeedback(null);
      stickerFeedbackTimerRef.current = null;
    }, MEMBER_FEEDBACK_DURATION_MS);
  }, []);

  const startStickerCooldown = useCallback((durationMs: number) => {
    'background only';
    const safeMs = Math.max(200, Math.round(durationMs));
    const until = Date.now() + safeMs;
    stickerCooldownUntilRef.current = Math.max(stickerCooldownUntilRef.current, until);
    setStickerCooldownRemainingMs(Math.max(0, stickerCooldownUntilRef.current - Date.now()));
    if (stickerCooldownIntervalRef.current !== null) {
      clearInterval(stickerCooldownIntervalRef.current);
    }
    stickerCooldownIntervalRef.current = setInterval(() => {
      'background only';
      const remaining = Math.max(0, stickerCooldownUntilRef.current - Date.now());
      setStickerCooldownRemainingMs(remaining);
      if (remaining <= 0 && stickerCooldownIntervalRef.current !== null) {
        clearInterval(stickerCooldownIntervalRef.current);
        stickerCooldownIntervalRef.current = null;
      }
    }, 100);
  }, []);

  const closeEmojiPicker = useCallback(() => {
    'background only';
    const wasComposerTray =
      emojiPickerOpenRef.current && !reactionPickerMessageIdRef.current;
    emojiPickerOpenRef.current = false;
    reactionPickerMessageIdRef.current = null;
    setEmojiPickerOpen(false);
    setReactionPickerMessageId(null);
    if (wasComposerTray) {
      setInputCaretMode({
        selector: '#chat-message-input',
        inputMode: 'text',
        keepFocus: false,
      });
      setComposerFocused(false);
      if (messageDraftRef.current.trim().length === 0) {
        setComposerActionsCollapsed(false);
      }
    }
  }, []);

  const handleToggleComposerEmojiPicker = useCallback(() => {
    'background only';
    onDismissThreadOverlays();
    const wasComposerTrayOpen =
      emojiPickerOpenRef.current && !reactionPickerMessageIdRef.current;
    reactionPickerMessageIdRef.current = null;
    setReactionPickerMessageId(null);
    const currentDraft = messageDraftRef.current;
    const caret = getEffectiveComposerSelection(currentDraft);
    if (wasComposerTrayOpen) {
      emojiPickerOpenRef.current = false;
      setEmojiPickerOpen(false);
      setComposerFocused(true);
      setComposerActionsCollapsed(true);
      setComposerSelection(caret);
      setComposerSelectionVersion((v) => v + 1);
      setInputCaretMode({
        selector: '#chat-message-input',
        inputMode: 'text',
        keepFocus: true,
        reopenKeyboard: true,
        preserveExistingSelection: false,
        value: currentDraft,
        selectionStart: caret.start,
        selectionEnd: caret.end,
      });
      return;
    }
    const recents = getRecentEmojis();
    setRecentEmojis(recents);
    setRecentStickerKeys(getRecentStickerKeys());
    setEmojiCategory(recents.length > 0 ? 'recent' : 'smileys');
    emojiPickerOpenRef.current = true;
    setComposerFocused(true);
    setComposerActionsCollapsed(true);
    setComposerSelection(caret);
    setComposerSelectionVersion((v) => v + 1);
    dismissSoftKeyboard('#chat-message-input', {
      keepCaretFocus: true,
      value: currentDraft,
      selectionStart: caret.start,
      selectionEnd: caret.end,
    });
    setEmojiPickerOpen(true);
    isAtBottomRef.current = true;
    scheduleKeyboardPinToBottom();
  }, [
    getEffectiveComposerSelection,
    isAtBottomRef,
    onDismissThreadOverlays,
    scheduleKeyboardPinToBottom,
  ]);

  const handleSelectPickerTab = useCallback(
    (nextTab: 'emoji' | 'sticker') => {
      'background only';
      setPickerTab(nextTab);
      if (emojiPickerOpenRef.current && !reactionPickerMessageIdRef.current) {
        const currentDraft = messageDraftRef.current;
        const caret = getEffectiveComposerSelection(currentDraft);
        setComposerFocused(true);
        setComposerActionsCollapsed(true);
        setInputCaretMode({
          selector: '#chat-message-input',
          inputMode: 'none',
          keepFocus: true,
          dismissSoftKeyboard: false,
          value: currentDraft,
          selectionStart: caret.start,
          selectionEnd: caret.end,
        });
      }
    },
    [getEffectiveComposerSelection],
  );

  const handleOpenReactionEmojiPicker = useCallback(
    (messageId: string) => {
      'background only';
      const recents = getRecentEmojis();
      setRecentEmojis(recents);
      setEmojiCategory(recents.length > 0 ? 'recent' : 'smileys');
      setPickerTab('emoji');
      onDismissThreadOverlays();
      reactionPickerMessageIdRef.current = messageId;
      emojiPickerOpenRef.current = true;
      setInputCaretMode({
        selector: '#chat-message-input',
        inputMode: 'text',
        keepFocus: false,
      });
      dismissSoftKeyboard('#chat-message-input');
      setReactionPickerMessageId(messageId);
      setEmojiPickerOpen(true);
    },
    [onDismissThreadOverlays],
  );

  const resetComposerAndPicker = useCallback(
    (clearDraft: boolean) => {
      'background only';
      if (clearDraft) {
        messageDraftRef.current = '';
        setMessageDraft('');
      }
      resetComposerSelection(false);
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
      setComposerActionsCollapsed(false);
      setStickerFeedback(null);
    },
    [resetComposerSelection],
  );

  useEffect(() => {
    'background only';
    return () => {
      'background only';
      if (stickerCooldownIntervalRef.current !== null) {
        clearInterval(stickerCooldownIntervalRef.current);
        stickerCooldownIntervalRef.current = null;
      }
      if (stickerFeedbackTimerRef.current !== null) {
        clearTimeout(stickerFeedbackTimerRef.current);
        stickerFeedbackTimerRef.current = null;
      }
    };
  }, []);

  // Listen for live DOM caret selection updates and keyboard-restore taps from host shell
  useEffect(() => {
    'background only';
    if (!isThreadOpen || !selectedConversationId) {
      return;
    }
    const emitter = getChatGlobalEventEmitter();
    if (!emitter || typeof emitter.addListener !== 'function') {
      return;
    }
    const onInputSelectionChanged = (...args: unknown[]) => {
      'background only';
      const first = Array.isArray(args[0]) ? args[0][0] : args[0];
      if (!first || typeof first !== 'object') {
        return;
      }
      const rec = first as {
        selector?: unknown;
        selectionStart?: unknown;
        selectionEnd?: unknown;
      };
      if (
        typeof rec.selector === 'string' &&
        rec.selector.trim() &&
        rec.selector.trim() !== '#chat-message-input'
      ) {
        return;
      }
      if (typeof rec.selectionStart === 'number' && Number.isFinite(rec.selectionStart)) {
        const end =
          typeof rec.selectionEnd === 'number' && Number.isFinite(rec.selectionEnd)
            ? rec.selectionEnd
            : rec.selectionStart;
        handleComposerSelectionChange({ start: rec.selectionStart, end });
      }
    };
    const onComposerInputRestoreKeyboard = (...args: unknown[]) => {
      'background only';
      const first = Array.isArray(args[0]) ? args[0][0] : args[0];
      if (first && typeof first === 'object') {
        const rec = first as { selectionStart?: unknown; selectionEnd?: unknown };
        if (typeof rec.selectionStart === 'number' && Number.isFinite(rec.selectionStart)) {
          const end =
            typeof rec.selectionEnd === 'number' && Number.isFinite(rec.selectionEnd)
              ? rec.selectionEnd
              : rec.selectionStart;
          handleComposerSelectionChange({ start: rec.selectionStart, end });
        }
      }
      handleComposerInputWrapTap();
    };
    emitter.addListener('inputSelectionChanged', onInputSelectionChanged);
    emitter.addListener('composerInputRestoreKeyboard', onComposerInputRestoreKeyboard);
    return () => {
      'background only';
      try {
        emitter.removeListener?.('inputSelectionChanged', onInputSelectionChanged);
        emitter.removeListener?.('composerInputRestoreKeyboard', onComposerInputRestoreKeyboard);
      } catch {
        // Ignore emitter cleanup failures
      }
    };
  }, [
    isThreadOpen,
    selectedConversationId,
    handleComposerSelectionChange,
    handleComposerInputWrapTap,
  ]);

  // Lazy-load shared sticker catalog once when opening the Sticker tab
  useEffect(() => {
    'background only';
    if (!emojiPickerOpen || pickerTab !== 'sticker') {
      return;
    }
    let cancelled = false;
    void loadChatStickerPacks().then((packs) => {
      'background only';
      if (cancelled || packs.length === 0) {
        return;
      }
      setStickerPacks(packs);
      setActiveStickerPackId((prev) =>
        packs.some((pack) => pack.id === prev) ? prev : packs[0].id,
      );
    });
    return () => {
      'background only';
      cancelled = true;
    };
  }, [emojiPickerOpen, pickerTab]);

  return {
    messageDraft,
    setMessageDraft,
    messageDraftRef,
    emojiPickerOpen,
    setEmojiPickerOpen,
    emojiPickerOpenRef,
    pickerTab,
    emojiCategory,
    setEmojiCategory,
    recentEmojis,
    setRecentEmojis,
    stickerPacks,
    activeStickerPackId,
    setActiveStickerPackId,
    recentStickerKeys,
    setRecentStickerKeys,
    stickerCooldownRemainingMs,
    stickerCooldownUntilRef,
    stickerFeedback,
    setStickerFeedback,
    reactionPickerMessageId,
    setReactionPickerMessageId,
    reactionPickerMessageIdRef,
    composerFocused,
    setComposerFocused,
    composerActionsCollapsed,
    setComposerActionsCollapsed,
    composerSelection,
    setComposerSelection,
    composerSelectionVersion,
    setComposerSelectionVersion,
    composerSelectionRef,
    composerSelectionKnownRef,
    getEffectiveComposerSelection,
    handleComposerSelectionChange,
    resetComposerSelection,
    handleDraftChange,
    handleComposerInputChange,
    handleExpandComposerActions,
    handleComposerInputWrapTap,
    handleComposerFocus,
    handleComposerBlur,
    showStickerFeedback,
    startStickerCooldown,
    closeEmojiPicker,
    handleToggleComposerEmojiPicker,
    handleSelectPickerTab,
    handleOpenReactionEmojiPicker,
    resetComposerAndPicker,
  };
}
