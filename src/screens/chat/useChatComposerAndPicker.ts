import { useCallback, useEffect, useRef, useState } from '@lynx-js/react';

import {
  clearConversationDraft,
  getConversationDraft,
  getPersistedPickerState,
  hydrateChatDraftStore,
  savePersistedPickerState,
  setConversationDraftText,
} from '../../lib/chatDraftStore';
import {
  clearRecentStickers,
  getCachedStickerPacks,
  getRecentStickerKeys,
  hydrateRecentStickers,
  loadChatStickerPacks,
} from '../../lib/chatStickers';
import {
  createInitialComposerFsmSnapshot,
  isTrayState,
  reduceComposerFsm,
  type ComposerFsmEffect,
  type ComposerFsmEvent,
  type ComposerFsmSnapshot,
} from '../../lib/composerFsm';
import {
  clearRecentEmojis,
  getRecentEmojis,
  hydrateRecentEmojis,
  type EmojiCategoryId,
} from '../../lib/emojiCatalog';
import {
  clampGraphemeSelection,
  deleteGraphemeBeforeCaret,
  setInputCaretMode,
  syncInputCaret,
  type CaretSelection,
} from '../../lib/inputCaret';
import {
  dismissSoftKeyboard,
  notifyHostChatSurfaceState,
  notifyHostKeyboardSlotState,
  type KeyboardMetricsDetail,
} from '../../lib/keyboardMetrics';
import type { IChatStickerPack } from '../../types/models';
import { getChatGlobalEventEmitter } from './chatHelpers';
import { MEMBER_FEEDBACK_DURATION_MS } from './chatTypes';

export interface UseChatComposerAndPickerOptions {
  isThreadOpen: boolean;
  selectedConversationId: string | null;
  measuredKeyboardHeightDp: number;
  liveImeHeightDp: number;
  imeVisible: boolean;
  threadViewportHeightPx: number;
  isAtBottomRef: { current: boolean };
  scheduleKeyboardPinToBottom: () => void;
  onDismissThreadOverlays: () => void;
}

export function useChatComposerAndPicker({
  isThreadOpen,
  selectedConversationId,
  measuredKeyboardHeightDp,
  liveImeHeightDp,
  imeVisible,
  threadViewportHeightPx,
  isAtBottomRef,
  scheduleKeyboardPinToBottom,
  onDismissThreadOverlays,
}: UseChatComposerAndPickerOptions) {
  const initialPicker = getPersistedPickerState();
  const [fsm, setFsm] = useState<ComposerFsmSnapshot>(() =>
    createInitialComposerFsmSnapshot({
      measuredKeyboardHeightDp,
      viewportHeightPx: threadViewportHeightPx,
      activeTrayTab: initialPicker.tab,
      imeVisible,
    }),
  );
  const fsmRef = useRef<ComposerFsmSnapshot>(fsm);
  fsmRef.current = fsm;

  const [messageDraft, setMessageDraft] = useState<string>('');
  const [emojiCategory, setEmojiCategoryState] = useState<EmojiCategoryId>(
    initialPicker.emojiCategory,
  );
  const [recentEmojis, setRecentEmojis] = useState<string[]>(() => getRecentEmojis());
  const [stickerPacks, setStickerPacks] = useState<IChatStickerPack[]>(() =>
    getCachedStickerPacks(),
  );
  const [activeStickerPackId, setActiveStickerPackIdState] = useState<string>(
    initialPicker.stickerPackId,
  );
  const [recentStickerKeys, setRecentStickerKeys] = useState<string[]>(() =>
    getRecentStickerKeys(),
  );
  const [pickerSearchQuery, setPickerSearchQuery] = useState<string>('');
  const [stickerCooldownRemainingMs, setStickerCooldownRemainingMs] = useState<number>(0);
  const [stickerFeedback, setStickerFeedback] = useState<string | null>(null);
  const [composerSelection, setComposerSelection] = useState<CaretSelection | null>(null);
  const [composerSelectionVersion, setComposerSelectionVersion] = useState<number>(0);

  const emojiPickerOpen = isTrayState(fsm.state);
  const pickerTab = fsm.activeTrayTab;
  const reactionPickerMessageId = fsm.reactionTargetMessageId;
  const composerFocused = fsm.composerFocused;
  const composerActionsCollapsed = fsm.actionsCollapsed;
  const isTraySearchActive = fsm.state === 'tray_search';

  const emojiPickerOpenRef = useRef<boolean>(emojiPickerOpen);
  emojiPickerOpenRef.current = emojiPickerOpen;
  const reactionPickerMessageIdRef = useRef<string | null>(reactionPickerMessageId);
  reactionPickerMessageIdRef.current = reactionPickerMessageId;
  const messageDraftRef = useRef<string>(messageDraft);
  messageDraftRef.current = messageDraft;
  const selectedConvIdRef = useRef<string | null>(selectedConversationId);
  selectedConvIdRef.current = selectedConversationId;
  const composerSelectionRef = useRef<CaretSelection>({ start: 0, end: 0 });
  const composerSelectionKnownRef = useRef<boolean>(false);
  const stickerCooldownUntilRef = useRef<number>(0);
  const stickerCooldownTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stickerFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const getEffectiveComposerSelection = useCallback((draft: string): CaretSelection => {
    'background only';
    if (!composerSelectionKnownRef.current) {
      return { start: draft.length, end: draft.length };
    }
    return clampGraphemeSelection(draft, composerSelectionRef.current);
  }, []);

  const executeFsmEffects = useCallback(
    (effects: readonly ComposerFsmEffect[], draftSnapshot: string, caretSnapshot: CaretSelection) => {
      'background only';
      for (let i = 0; i < effects.length; i += 1) {
        const effect = effects[i];
        switch (effect.type) {
          case 'SET_CARET_MODE':
            setInputCaretMode({
              selector: '#chat-message-input',
              inputMode: effect.inputMode,
              keepFocus: effect.keepFocus,
              reopenKeyboard: effect.reopenKeyboard,
              preserveExistingSelection: effect.preserveExistingSelection,
              ...(effect.keepFocus
                ? {
                    value: draftSnapshot,
                    selectionStart: caretSnapshot.start,
                    selectionEnd: caretSnapshot.end,
                  }
                : {}),
            });
            break;
          case 'DISMISS_KEYBOARD':
            dismissSoftKeyboard(
              '#chat-message-input',
              effect.keepCaretFocus
                ? {
                    keepCaretFocus: true,
                    value: draftSnapshot,
                    selectionStart: caretSnapshot.start,
                    selectionEnd: caretSnapshot.end,
                  }
                : undefined,
            );
            break;
          case 'SYNC_SLOT_STATE':
            notifyHostKeyboardSlotState({
              state: effect.state,
              trayHeightDp: effect.trayHeightDp,
              bottomSlotHeightDp: effect.bottomSlotHeightDp,
            });
            break;
          case 'PIN_BOTTOM_IF_AT_BOTTOM':
            if (isAtBottomRef.current) {
              scheduleKeyboardPinToBottom();
            }
            break;
        }
      }
    },
    [isAtBottomRef, scheduleKeyboardPinToBottom],
  );

  const dispatchFsm = useCallback(
    (event: ComposerFsmEvent): ComposerFsmSnapshot => {
      'background only';
      const current = fsmRef.current;
      const { next, effects } = reduceComposerFsm(current, event);
      fsmRef.current = next;
      emojiPickerOpenRef.current = isTrayState(next.state);
      reactionPickerMessageIdRef.current = next.reactionTargetMessageId;
      if (next !== current) {
        setFsm(next);
      }
      if (effects.length > 0) {
        const draftSnapshot = messageDraftRef.current;
        const caretSnapshot = getEffectiveComposerSelection(draftSnapshot);
        executeFsmEffects(effects, draftSnapshot, caretSnapshot);
      }
      return next;
    },
    [executeFsmEffects, getEffectiveComposerSelection],
  );

  // Sync live keyboard metrics & viewport height into FSM for atomic bottom-slot math.
  useEffect(() => {
    'background only';
    dispatchFsm({
      type: 'IME_METRICS',
      visible: imeVisible,
      heightDp: measuredKeyboardHeightDp,
      liveHeightDp: liveImeHeightDp,
      viewportHeightPx: threadViewportHeightPx,
    });
  }, [imeVisible, measuredKeyboardHeightDp, liveImeHeightDp, threadViewportHeightPx, dispatchFsm]);

  const handleKeyboardMetricsForFsm = useCallback(
    (metrics: KeyboardMetricsDetail) => {
      'background only';
      dispatchFsm({
        type: 'IME_METRICS',
        visible: metrics.visible,
        heightDp: metrics.heightDp,
        liveHeightDp: metrics.liveHeightDp,
        animating: metrics.animating,
        viewportHeightPx: metrics.viewportHeight,
      });
    },
    [dispatchFsm],
  );

  // Notify host shell about active chat thread / tray surface state for WinterSnowfall layering.
  useEffect(() => {
    'background only';
    notifyHostChatSurfaceState({
      inChatThread: isThreadOpen,
      trayOpen: emojiPickerOpen,
    });
    return () => {
      'background only';
      if (!isThreadOpen) {
        notifyHostChatSurfaceState({ inChatThread: false, trayOpen: false });
      }
    };
  }, [isThreadOpen, emojiPickerOpen]);

  // Hydrate persistent recents, drafts, and picker state from NativeStorage on BTS start.
  useEffect(() => {
    'background only';
    let cancelled = false;
    void Promise.all([
      hydrateRecentEmojis(),
      hydrateRecentStickers(),
      hydrateChatDraftStore(),
    ]).then(([emojis, stickers, store]) => {
      'background only';
      if (cancelled) {
        return;
      }
      if (emojis.length > 0) {
        setRecentEmojis(emojis);
      }
      if (stickers.length > 0) {
        setRecentStickerKeys(stickers);
      }
      if (store.pickerState) {
        dispatchFsm({ type: 'HYDRATE_TRAY_TAB', tab: store.pickerState.tab });
        setEmojiCategoryState(store.pickerState.emojiCategory);
        setActiveStickerPackIdState(store.pickerState.stickerPackId);
      }
      const convId = selectedConvIdRef.current;
      if (convId && !messageDraftRef.current) {
        const persisted = store.drafts[convId];
        if (persisted?.text) {
          messageDraftRef.current = persisted.text;
          setMessageDraft(persisted.text);
          dispatchFsm({ type: 'DRAFT_CHANGED', hasText: true });
        }
      }
    });
    return () => {
      'background only';
      cancelled = true;
    };
  }, [dispatchFsm]);

  const setEmojiCategory = useCallback((cat: EmojiCategoryId) => {
    'background only';
    setEmojiCategoryState(cat);
    savePersistedPickerState({ emojiCategory: cat });
  }, []);

  const setActiveStickerPackId = useCallback((packId: string) => {
    'background only';
    setActiveStickerPackIdState(packId);
    savePersistedPickerState({ stickerPackId: packId });
  }, []);

  const handleComposerSelectionChange = useCallback((nextSelection: CaretSelection) => {
    'background only';
    const clamped = clampGraphemeSelection(messageDraftRef.current, nextSelection);
    composerSelectionRef.current = clamped;
    composerSelectionKnownRef.current = true;
  }, []);

  const resetComposerSelection = useCallback(
    (syncOpenTray = false, notifySent = true) => {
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
          forceSync: true,
        });
      }
      if (notifySent) {
        dispatchFsm({ type: 'SEND_SUBMITTED', keepTrayOpen: syncOpenTray });
      }
    },
    [dispatchFsm],
  );

  const handleDraftChange = useCallback(
    (next: string) => {
      'background only';
      messageDraftRef.current = next;
      setMessageDraft(next);
      const convId = selectedConvIdRef.current;
      if (convId) {
        setConversationDraftText(convId, next);
      }
      dispatchFsm({ type: 'DRAFT_CHANGED', hasText: next.trim().length > 0 });
    },
    [dispatchFsm],
  );

  const handleComposerInputChange = useCallback(
    (next: string) => {
      'background only';
      handleDraftChange(next);
    },
    [handleDraftChange],
  );

  const handleCompositionChange = useCallback(
    (isComposing: boolean) => {
      'background only';
      dispatchFsm({ type: isComposing ? 'COMPOSITION_START' : 'COMPOSITION_END' });
    },
    [dispatchFsm],
  );

  const handleExpandComposerActions = useCallback(() => {
    'background only';
    dispatchFsm({ type: 'EXPAND_ACTIONS' });
  }, [dispatchFsm]);

  const handleComposerInputWrapTap = useCallback(() => {
    'background only';
    if (!emojiPickerOpenRef.current) {
      return;
    }
    const currentDraft = messageDraftRef.current;
    const caret = getEffectiveComposerSelection(currentDraft);
    setPickerSearchQuery('');
    setComposerSelection(caret);
    setComposerSelectionVersion((v) => v + 1);
    dispatchFsm({ type: 'TAP_INPUT_DIRECT' });
  }, [dispatchFsm, getEffectiveComposerSelection]);

  const handleComposerFocus = useCallback(() => {
    'background only';
    dispatchFsm({ type: 'FOCUS_INPUT' });
  }, [dispatchFsm]);

  const handleComposerBlur = useCallback(() => {
    'background only';
    dispatchFsm({ type: 'BLUR_INPUT' });
  }, [dispatchFsm]);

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
    const remaining = Math.max(0, stickerCooldownUntilRef.current - Date.now());
    setStickerCooldownRemainingMs(remaining);
    if (stickerCooldownTimerRef.current !== null) {
      clearTimeout(stickerCooldownTimerRef.current);
    }
    stickerCooldownTimerRef.current = setTimeout(() => {
      'background only';
      stickerCooldownTimerRef.current = null;
      const left = Math.max(0, stickerCooldownUntilRef.current - Date.now());
      setStickerCooldownRemainingMs(left);
    }, remaining);
  }, []);

  const closeEmojiPicker = useCallback(() => {
    'background only';
    setPickerSearchQuery('');
    dispatchFsm({ type: 'CLOSE_TRAY', keepFocus: false });
  }, [dispatchFsm]);

  const handleToggleComposerEmojiPicker = useCallback(() => {
    'background only';
    onDismissThreadOverlays();
    const wasComposerTrayOpen =
      emojiPickerOpenRef.current && !reactionPickerMessageIdRef.current;
    const currentDraft = messageDraftRef.current;
    const caret = getEffectiveComposerSelection(currentDraft);
    setPickerSearchQuery('');
    if (!wasComposerTrayOpen) {
      const recents = getRecentEmojis();
      setRecentEmojis(recents);
      setRecentStickerKeys(getRecentStickerKeys());
    }
    setComposerSelection(caret);
    setComposerSelectionVersion((v) => v + 1);
    dispatchFsm({ type: 'TOGGLE_TRAY' });
  }, [dispatchFsm, getEffectiveComposerSelection, onDismissThreadOverlays]);

  const handleSelectPickerTab = useCallback(
    (nextTab: 'emoji' | 'sticker') => {
      'background only';
      savePersistedPickerState({ tab: nextTab });
      dispatchFsm({ type: 'SELECT_TRAY_TAB', tab: nextTab });
    },
    [dispatchFsm],
  );

  const handleOpenReactionEmojiPicker = useCallback(
    (messageId: string) => {
      'background only';
      const recents = getRecentEmojis();
      setRecentEmojis(recents);
      setPickerSearchQuery('');
      onDismissThreadOverlays();
      dispatchFsm({ type: 'OPEN_REACTION_TRAY', messageId });
    },
    [dispatchFsm, onDismissThreadOverlays],
  );

  const handleEnterTraySearch = useCallback(() => {
    'background only';
    dispatchFsm({ type: 'ENTER_TRAY_SEARCH' });
  }, [dispatchFsm]);

  const handleExitTraySearch = useCallback(() => {
    'background only';
    setPickerSearchQuery('');
    dispatchFsm({ type: 'EXIT_TRAY_SEARCH' });
  }, [dispatchFsm]);

  const handleBackspaceGrapheme = useCallback(() => {
    'background only';
    const currentDraft = messageDraftRef.current;
    const currentSelection = getEffectiveComposerSelection(currentDraft);
    const { nextValue, nextCaret, deleted } = deleteGraphemeBeforeCaret(
      currentDraft,
      currentSelection,
    );
    if (!deleted) {
      return;
    }
    const nextSelection: CaretSelection = { start: nextCaret, end: nextCaret };
    composerSelectionRef.current = nextSelection;
    composerSelectionKnownRef.current = true;
    setComposerSelection(nextSelection);
    setComposerSelectionVersion((v) => v + 1);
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
  }, [getEffectiveComposerSelection, handleDraftChange]);

  const handleClearRecentEmojis = useCallback(() => {
    'background only';
    setRecentEmojis(clearRecentEmojis());
  }, []);

  const handleClearRecentStickers = useCallback(() => {
    'background only';
    setRecentStickerKeys(clearRecentStickers());
  }, []);

  const restoreConversationDraftText = useCallback(
    (conversationId: string | null) => {
      'background only';
      const nextText = conversationId ? getConversationDraft(conversationId).text : '';
      messageDraftRef.current = nextText;
      setMessageDraft(nextText);
      const endSelection = { start: nextText.length, end: nextText.length };
      composerSelectionRef.current = endSelection;
      composerSelectionKnownRef.current = false;
      setComposerSelection(null);
      setPickerSearchQuery('');
      setStickerFeedback(null);
      dispatchFsm({ type: 'RESET', keepPersistedTab: true });
      if (nextText.trim().length > 0) {
        dispatchFsm({ type: 'DRAFT_CHANGED', hasText: true });
      }
    },
    [dispatchFsm],
  );

  const resetComposerAndPicker = useCallback(
    (clearDraft: boolean) => {
      'background only';
      if (clearDraft) {
        const convId = selectedConvIdRef.current;
        if (convId) {
          clearConversationDraft(convId);
        }
        messageDraftRef.current = '';
        setMessageDraft('');
      }
      resetComposerSelection(false, false);
      setPickerSearchQuery('');
      setStickerFeedback(null);
      dispatchFsm({ type: 'RESET', keepPersistedTab: true });
    },
    [dispatchFsm, resetComposerSelection],
  );

  const setEmojiPickerOpenCompat = useCallback(
    (open: boolean) => {
      'background only';
      if (!open) {
        dispatchFsm({ type: 'CLOSE_TRAY', keepFocus: false });
      } else if (!emojiPickerOpenRef.current) {
        dispatchFsm({ type: 'TOGGLE_TRAY' });
      }
    },
    [dispatchFsm],
  );

  const setReactionPickerMessageIdCompat = useCallback(
    (msgId: string | null) => {
      'background only';
      if (msgId) {
        dispatchFsm({ type: 'OPEN_REACTION_TRAY', messageId: msgId });
      } else if (reactionPickerMessageIdRef.current) {
        dispatchFsm({ type: 'CLOSE_TRAY', keepFocus: false });
      }
    },
    [dispatchFsm],
  );

  const setComposerFocusedCompat = useCallback(
    (focused: boolean) => {
      'background only';
      dispatchFsm({ type: focused ? 'FOCUS_INPUT' : 'BLUR_INPUT' });
    },
    [dispatchFsm],
  );

  const setComposerActionsCollapsedCompat = useCallback(
    (collapsed: boolean) => {
      'background only';
      if (!collapsed) {
        dispatchFsm({ type: 'EXPAND_ACTIONS' });
      } else {
        dispatchFsm({ type: 'DRAFT_CHANGED', hasText: true });
      }
    },
    [dispatchFsm],
  );

  useEffect(() => {
    'background only';
    return () => {
      'background only';
      if (stickerCooldownTimerRef.current !== null) {
        clearTimeout(stickerCooldownTimerRef.current);
        stickerCooldownTimerRef.current = null;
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

  // Lazy-load shared sticker catalog once when opening the Sticker tab or searching
  useEffect(() => {
    'background only';
    if (!emojiPickerOpen || (pickerTab !== 'sticker' && !pickerSearchQuery.trim())) {
      return;
    }
    let cancelled = false;
    void loadChatStickerPacks().then((packs) => {
      'background only';
      if (cancelled || packs.length === 0) {
        return;
      }
      setStickerPacks(packs);
      setActiveStickerPackIdState((prev) =>
        packs.some((pack) => pack.id === prev) ? prev : packs[0].id,
      );
    });
    return () => {
      'background only';
      cancelled = true;
    };
  }, [emojiPickerOpen, pickerTab, pickerSearchQuery]);

  return {
    fsm,
    dispatchFsm,
    handleKeyboardMetricsForFsm,
    messageDraft,
    setMessageDraft,
    messageDraftRef,
    emojiPickerOpen,
    setEmojiPickerOpen: setEmojiPickerOpenCompat,
    emojiPickerOpenRef,
    pickerTab,
    isTraySearchActive,
    pickerSearchQuery,
    setPickerSearchQuery,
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
    setReactionPickerMessageId: setReactionPickerMessageIdCompat,
    reactionPickerMessageIdRef,
    composerFocused,
    setComposerFocused: setComposerFocusedCompat,
    composerActionsCollapsed,
    setComposerActionsCollapsed: setComposerActionsCollapsedCompat,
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
    handleCompositionChange,
    handleExpandComposerActions,
    handleComposerInputWrapTap,
    handleComposerFocus,
    handleComposerBlur,
    handleBackspaceGrapheme,
    handleEnterTraySearch,
    handleExitTraySearch,
    handleClearRecentEmojis,
    handleClearRecentStickers,
    showStickerFeedback,
    startStickerCooldown,
    closeEmojiPicker,
    handleToggleComposerEmojiPicker,
    handleSelectPickerTab,
    handleOpenReactionEmojiPicker,
    restoreConversationDraftText,
    resetComposerAndPicker,
  };
}
