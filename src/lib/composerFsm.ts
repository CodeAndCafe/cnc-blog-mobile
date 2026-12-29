import {
  DEFAULT_KEYBOARD_HEIGHT_PX,
  clampKeyboardTrayHeight,
  normalizeMeasuredKeyboardHeight,
} from './keyboardMetrics';

export type ComposerImeTrayState =
  | 'idle'
  | 'keyboard'
  | 'tray_emoji'
  | 'tray_sticker'
  | 'tray_search'
  | 'composing';

export type ComposerPickerTab = 'emoji' | 'sticker';
export type ComposerPendingTransition = 'none' | 'to_tray' | 'to_keyboard';

export interface ComposerFsmSnapshot {
  state: ComposerImeTrayState;
  activeTrayTab: ComposerPickerTab;
  reactionTargetMessageId: string | null;
  imeVisible: boolean;
  liveImeHeightDp: number;
  measuredKeyboardHeightDp: number;
  viewportHeightPx: number;
  trayHeightDp: number;
  bottomSlotHeightDp: number;
  traySpacerHeightDp: number;
  slotHolderHeightDp: number;
  inputMode: 'text' | 'none';
  keepCaretFocus: boolean;
  composerFocused: boolean;
  actionsCollapsed: boolean;
  hasDraftText: boolean;
  pendingTransition: ComposerPendingTransition;
  transitionVersion: number;
}

export type ComposerFsmEvent =
  | { type: 'FOCUS_INPUT' }
  | { type: 'BLUR_INPUT' }
  | { type: 'COMPOSITION_START' }
  | { type: 'COMPOSITION_END' }
  | { type: 'TOGGLE_TRAY' }
  | { type: 'OPEN_REACTION_TRAY'; messageId: string }
  | { type: 'SELECT_TRAY_TAB'; tab: ComposerPickerTab }
  | { type: 'ENTER_TRAY_SEARCH' }
  | { type: 'EXIT_TRAY_SEARCH' }
  | { type: 'TAP_INPUT_DIRECT' }
  | { type: 'CLOSE_TRAY'; keepFocus?: boolean }
  | {
      type: 'IME_METRICS';
      visible: boolean;
      heightDp?: number;
      liveHeightDp?: number;
      animating?: boolean;
      viewportHeightPx?: number;
    }
  | { type: 'DRAFT_CHANGED'; hasText: boolean }
  | { type: 'EXPAND_ACTIONS' }
  | { type: 'SEND_SUBMITTED'; keepTrayOpen?: boolean }
  | { type: 'HYDRATE_TRAY_TAB'; tab: ComposerPickerTab }
  | { type: 'RESET'; keepPersistedTab?: boolean };

export type ComposerFsmEffect =
  | {
      type: 'SET_CARET_MODE';
      inputMode: 'text' | 'none';
      keepFocus: boolean;
      reopenKeyboard: boolean;
      preserveExistingSelection: boolean;
    }
  | {
      type: 'DISMISS_KEYBOARD';
      keepCaretFocus: boolean;
    }
  | {
      type: 'SYNC_SLOT_STATE';
      state: ComposerImeTrayState;
      trayHeightDp: number;
      bottomSlotHeightDp: number;
    }
  | {
      type: 'PIN_BOTTOM_IF_AT_BOTTOM';
    };

export interface ComposerFsmTransitionResult {
  next: ComposerFsmSnapshot;
  effects: ComposerFsmEffect[];
}

export function isTrayState(state: ComposerImeTrayState): boolean {
  return state === 'tray_emoji' || state === 'tray_sticker' || state === 'tray_search';
}

export function isComposerTrayState(snapshot: ComposerFsmSnapshot): boolean {
  return isTrayState(snapshot.state) && snapshot.reactionTargetMessageId === null;
}

export function computeBottomSlotMetrics(params: {
  state: ComposerImeTrayState;
  liveImeHeightDp: number;
  trayHeightDp: number;
  pendingTransition: ComposerPendingTransition;
  viewportHeightPx: number;
}): {
  effectiveTrayHeightDp: number;
  bottomSlotHeightDp: number;
  traySpacerHeightDp: number;
  slotHolderHeightDp: number;
} {
  const safeLiveIme = Math.max(0, Math.round(params.liveImeHeightDp));
  const baseTray = Math.max(0, Math.round(params.trayHeightDp));
  const searchFloor =
    params.state === 'tray_search' && params.viewportHeightPx > 0
      ? Math.min(
          Math.max(baseTray, Math.floor(params.viewportHeightPx * 0.5)),
          Math.max(240, params.viewportHeightPx - 96),
        )
      : baseTray;
  const effectiveTrayHeightDp = Math.max(baseTray, searchFloor);

  const trayOpen = isTrayState(params.state);
  const holdingForKeyboard =
    params.state === 'keyboard' && params.pendingTransition === 'to_keyboard';

  const reservedTrayOrHold = trayOpen || holdingForKeyboard ? effectiveTrayHeightDp : 0;
  const bottomSlotHeightDp = Math.max(safeLiveIme, reservedTrayOrHold);
  const residualSlot = Math.max(0, bottomSlotHeightDp - safeLiveIme);

  const traySpacerHeightDp = trayOpen ? residualSlot : 0;
  const slotHolderHeightDp = !trayOpen && holdingForKeyboard ? residualSlot : 0;

  return {
    effectiveTrayHeightDp,
    bottomSlotHeightDp,
    traySpacerHeightDp,
    slotHolderHeightDp,
  };
}

function finalizeSnapshot(
  draft: Omit<
    ComposerFsmSnapshot,
    'bottomSlotHeightDp' | 'traySpacerHeightDp' | 'slotHolderHeightDp' | 'trayHeightDp'
  > & { trayHeightDp?: number },
): ComposerFsmSnapshot {
  const rawKeyboard =
    draft.measuredKeyboardHeightDp > 0
      ? draft.measuredKeyboardHeightDp
      : DEFAULT_KEYBOARD_HEIGHT_PX;
  const clampedTray = clampKeyboardTrayHeight(
    rawKeyboard,
    draft.viewportHeightPx > 0 ? draft.viewportHeightPx : null,
  );
  const metrics = computeBottomSlotMetrics({
    state: draft.state,
    liveImeHeightDp: draft.liveImeHeightDp,
    trayHeightDp: clampedTray,
    pendingTransition: draft.pendingTransition,
    viewportHeightPx: draft.viewportHeightPx,
  });
  return {
    ...draft,
    trayHeightDp: metrics.effectiveTrayHeightDp,
    bottomSlotHeightDp: metrics.bottomSlotHeightDp,
    traySpacerHeightDp: metrics.traySpacerHeightDp,
    slotHolderHeightDp: metrics.slotHolderHeightDp,
  };
}

export function createInitialComposerFsmSnapshot(options?: {
  measuredKeyboardHeightDp?: number;
  viewportHeightPx?: number;
  activeTrayTab?: ComposerPickerTab;
  imeVisible?: boolean;
}): ComposerFsmSnapshot {
  const measured =
    normalizeMeasuredKeyboardHeight(options?.measuredKeyboardHeightDp ?? 0) ?? 0;
  const viewportHeightPx =
    typeof options?.viewportHeightPx === 'number' &&
    Number.isFinite(options.viewportHeightPx) &&
    options.viewportHeightPx > 0
      ? Math.round(options.viewportHeightPx)
      : 0;
  const imeVisible = Boolean(options?.imeVisible);
  const liveImeHeightDp = imeVisible ? measured : 0;
  return finalizeSnapshot({
    state: imeVisible ? 'keyboard' : 'idle',
    activeTrayTab: options?.activeTrayTab === 'sticker' ? 'sticker' : 'emoji',
    reactionTargetMessageId: null,
    imeVisible,
    liveImeHeightDp,
    measuredKeyboardHeightDp: measured,
    viewportHeightPx,
    inputMode: 'text',
    keepCaretFocus: false,
    composerFocused: imeVisible,
    actionsCollapsed: imeVisible,
    hasDraftText: false,
    pendingTransition: 'none',
    transitionVersion: 0,
  });
}

function tabToTrayState(tab: ComposerPickerTab): 'tray_emoji' | 'tray_sticker' {
  return tab === 'sticker' ? 'tray_sticker' : 'tray_emoji';
}

export function reduceComposerFsm(
  prev: ComposerFsmSnapshot,
  event: ComposerFsmEvent,
): ComposerFsmTransitionResult {
  const effects: ComposerFsmEffect[] = [];

  const withSync = (next: ComposerFsmSnapshot): ComposerFsmTransitionResult => {
    if (
      next.state !== prev.state ||
      next.bottomSlotHeightDp !== prev.bottomSlotHeightDp ||
      next.trayHeightDp !== prev.trayHeightDp
    ) {
      effects.push({
        type: 'SYNC_SLOT_STATE',
        state: next.state,
        trayHeightDp: next.trayHeightDp,
        bottomSlotHeightDp: next.bottomSlotHeightDp,
      });
    }
    return { next, effects };
  };

  switch (event.type) {
    case 'HYDRATE_TRAY_TAB': {
      if (event.tab === prev.activeTrayTab) {
        return { next: prev, effects };
      }
      return {
        next: {
          ...prev,
          activeTrayTab: event.tab,
        },
        effects,
      };
    }

    case 'DRAFT_CHANGED': {
      const nextCollapsed = event.hasText ? true : prev.actionsCollapsed;
      if (prev.hasDraftText === event.hasText && prev.actionsCollapsed === nextCollapsed) {
        return { next: prev, effects };
      }
      return {
        next: {
          ...prev,
          hasDraftText: event.hasText,
          actionsCollapsed: nextCollapsed,
        },
        effects,
      };
    }

    case 'EXPAND_ACTIONS': {
      if (!prev.actionsCollapsed) {
        return { next: prev, effects };
      }
      return {
        next: {
          ...prev,
          actionsCollapsed: false,
        },
        effects,
      };
    }

    case 'COMPOSITION_START': {
      if (isComposerTrayState(prev)) {
        return { next: prev, effects };
      }
      const next = finalizeSnapshot({
        ...prev,
        state: 'composing',
        reactionTargetMessageId: null,
        composerFocused: true,
        actionsCollapsed: true,
        inputMode: 'text',
        keepCaretFocus: false,
        pendingTransition: 'none',
        transitionVersion: prev.transitionVersion + 1,
      });
      return withSync(next);
    }

    case 'COMPOSITION_END': {
      if (prev.state !== 'composing') {
        return { next: prev, effects };
      }
      const next = finalizeSnapshot({
        ...prev,
        state: prev.composerFocused || prev.imeVisible ? 'keyboard' : 'idle',
        transitionVersion: prev.transitionVersion + 1,
      });
      return withSync(next);
    }

    case 'FOCUS_INPUT': {
      // While composer Emoji/Sticker tray is open (inputMode="none"), spurious focus events
      // must NEVER close the tray (historical bug class #2: sticker tab closing tray).
      if (isComposerTrayState(prev)) {
        const next = finalizeSnapshot({
          ...prev,
          composerFocused: true,
          actionsCollapsed: true,
        });
        return withSync(next);
      }
      // If a reaction tray was open and user focuses the composer input, dismiss reaction tray.
      const next = finalizeSnapshot({
        ...prev,
        state: prev.state === 'composing' ? 'composing' : 'keyboard',
        reactionTargetMessageId: null,
        inputMode: 'text',
        keepCaretFocus: false,
        composerFocused: true,
        actionsCollapsed: true,
        pendingTransition: 'none',
        transitionVersion: prev.transitionVersion + 1,
      });
      effects.push({ type: 'PIN_BOTTOM_IF_AT_BOTTOM' });
      return withSync(next);
    }

    case 'BLUR_INPUT': {
      // While composer tray is open, keep visual focus active on the composer card.
      if (isComposerTrayState(prev)) {
        return {
          next: {
            ...prev,
            composerFocused: true,
            actionsCollapsed: true,
          },
          effects,
        };
      }
      const nextState: ComposerImeTrayState = isTrayState(prev.state) ? prev.state : 'idle';
      const next = finalizeSnapshot({
        ...prev,
        state: nextState,
        inputMode: isTrayState(nextState) ? prev.inputMode : 'text',
        keepCaretFocus: isTrayState(nextState) ? prev.keepCaretFocus : false,
        composerFocused: false,
        actionsCollapsed: prev.hasDraftText,
        pendingTransition: 'none',
        transitionVersion: prev.transitionVersion + 1,
      });
      return withSync(next);
    }

    case 'TOGGLE_TRAY': {
      const wasComposerTrayOpen = isComposerTrayState(prev);
      if (wasComposerTrayOpen) {
        // Tray -> Keyboard handoff: hold slot height until IME opens to prevent blank jump.
        const next = finalizeSnapshot({
          ...prev,
          state: 'keyboard',
          reactionTargetMessageId: null,
          inputMode: 'text',
          keepCaretFocus: false,
          composerFocused: true,
          actionsCollapsed: true,
          pendingTransition: 'to_keyboard',
          transitionVersion: prev.transitionVersion + 1,
        });
        effects.push({
          type: 'SET_CARET_MODE',
          inputMode: 'text',
          keepFocus: true,
          reopenKeyboard: true,
          preserveExistingSelection: false,
        });
        effects.push({ type: 'PIN_BOTTOM_IF_AT_BOTTOM' });
        return withSync(next);
      }

      // Idle/Keyboard/Reaction -> Composer Tray: preserve activeTrayTab and reserve single slot.
      const targetState = tabToTrayState(prev.activeTrayTab);
      const next = finalizeSnapshot({
        ...prev,
        state: targetState,
        reactionTargetMessageId: null,
        inputMode: 'none',
        keepCaretFocus: true,
        composerFocused: true,
        actionsCollapsed: true,
        pendingTransition: prev.imeVisible || prev.liveImeHeightDp > 0 ? 'to_tray' : 'none',
        transitionVersion: prev.transitionVersion + 1,
      });
      effects.push({
        type: 'DISMISS_KEYBOARD',
        keepCaretFocus: true,
      });
      effects.push({ type: 'PIN_BOTTOM_IF_AT_BOTTOM' });
      return withSync(next);
    }

    case 'OPEN_REACTION_TRAY': {
      const cleanId = event.messageId.trim();
      if (!cleanId) {
        return { next: prev, effects };
      }
      const next = finalizeSnapshot({
        ...prev,
        state: 'tray_emoji',
        reactionTargetMessageId: cleanId,
        inputMode: 'text',
        keepCaretFocus: false,
        composerFocused: false,
        actionsCollapsed: prev.hasDraftText,
        pendingTransition: prev.imeVisible || prev.liveImeHeightDp > 0 ? 'to_tray' : 'none',
        transitionVersion: prev.transitionVersion + 1,
      });
      effects.push({
        type: 'SET_CARET_MODE',
        inputMode: 'text',
        keepFocus: false,
        reopenKeyboard: false,
        preserveExistingSelection: false,
      });
      effects.push({
        type: 'DISMISS_KEYBOARD',
        keepCaretFocus: false,
      });
      return withSync(next);
    }

    case 'SELECT_TRAY_TAB': {
      const nextTab: ComposerPickerTab = event.tab === 'sticker' ? 'sticker' : 'emoji';
      const inComposerTray = isComposerTrayState(prev);
      const nextState: ComposerImeTrayState = inComposerTray
        ? tabToTrayState(nextTab)
        : prev.state;
      const next = finalizeSnapshot({
        ...prev,
        state: nextState,
        activeTrayTab: nextTab,
        inputMode: inComposerTray ? 'none' : prev.inputMode,
        keepCaretFocus: inComposerTray ? true : prev.keepCaretFocus,
        composerFocused: inComposerTray ? true : prev.composerFocused,
        actionsCollapsed: inComposerTray ? true : prev.actionsCollapsed,
        transitionVersion: prev.transitionVersion + 1,
      });
      if (inComposerTray) {
        effects.push({
          type: 'SET_CARET_MODE',
          inputMode: 'none',
          keepFocus: true,
          reopenKeyboard: false,
          preserveExistingSelection: true,
        });
      }
      return withSync(next);
    }

    case 'ENTER_TRAY_SEARCH': {
      if (!isTrayState(prev.state)) {
        return { next: prev, effects };
      }
      const next = finalizeSnapshot({
        ...prev,
        state: 'tray_search',
        inputMode: 'text',
        keepCaretFocus: false,
        pendingTransition: 'none',
        transitionVersion: prev.transitionVersion + 1,
      });
      return withSync(next);
    }

    case 'EXIT_TRAY_SEARCH': {
      if (prev.state !== 'tray_search') {
        return { next: prev, effects };
      }
      const isReaction = prev.reactionTargetMessageId !== null;
      const nextState = isReaction ? 'tray_emoji' : tabToTrayState(prev.activeTrayTab);
      const next = finalizeSnapshot({
        ...prev,
        state: nextState,
        inputMode: isReaction ? 'text' : 'none',
        keepCaretFocus: !isReaction,
        composerFocused: !isReaction,
        pendingTransition: prev.imeVisible || prev.liveImeHeightDp > 0 ? 'to_tray' : 'none',
        transitionVersion: prev.transitionVersion + 1,
      });
      if (!isReaction) {
        effects.push({
          type: 'DISMISS_KEYBOARD',
          keepCaretFocus: true,
        });
      }
      return withSync(next);
    }

    case 'TAP_INPUT_DIRECT': {
      if (!isTrayState(prev.state)) {
        return { next: prev, effects };
      }
      const wasComposerTray = prev.reactionTargetMessageId === null;
      const next = finalizeSnapshot({
        ...prev,
        state: 'keyboard',
        reactionTargetMessageId: null,
        inputMode: 'text',
        keepCaretFocus: false,
        composerFocused: true,
        actionsCollapsed: true,
        pendingTransition: 'to_keyboard',
        transitionVersion: prev.transitionVersion + 1,
      });
      if (wasComposerTray) {
        effects.push({
          type: 'SET_CARET_MODE',
          inputMode: 'text',
          keepFocus: true,
          reopenKeyboard: true,
          preserveExistingSelection: true,
        });
      }
      effects.push({ type: 'PIN_BOTTOM_IF_AT_BOTTOM' });
      return withSync(next);
    }

    case 'CLOSE_TRAY': {
      if (!isTrayState(prev.state) && prev.pendingTransition !== 'to_keyboard') {
        return { next: prev, effects };
      }
      const wasComposerTray = isComposerTrayState(prev);
      const keepFocus = Boolean(event.keepFocus);
      const next = finalizeSnapshot({
        ...prev,
        state: keepFocus ? 'keyboard' : 'idle',
        reactionTargetMessageId: null,
        inputMode: 'text',
        keepCaretFocus: false,
        composerFocused: keepFocus,
        actionsCollapsed: keepFocus || prev.hasDraftText,
        pendingTransition: 'none',
        transitionVersion: prev.transitionVersion + 1,
      });
      if (wasComposerTray) {
        effects.push({
          type: 'SET_CARET_MODE',
          inputMode: 'text',
          keepFocus,
          reopenKeyboard: keepFocus,
          preserveExistingSelection: true,
        });
      }
      return withSync(next);
    }

    case 'IME_METRICS': {
      const normalizedFull =
        event.heightDp !== undefined
          ? normalizeMeasuredKeyboardHeight(event.heightDp)
          : null;
      const nextMeasured =
        normalizedFull !== null ? normalizedFull : prev.measuredKeyboardHeightDp;
      const nextViewport =
        typeof event.viewportHeightPx === 'number' &&
        Number.isFinite(event.viewportHeightPx) &&
        event.viewportHeightPx > 0
          ? Math.round(event.viewportHeightPx)
          : prev.viewportHeightPx;

      let nextLive = 0;
      if (
        typeof event.liveHeightDp === 'number' &&
        Number.isFinite(event.liveHeightDp) &&
        event.liveHeightDp >= 0
      ) {
        nextLive = Math.round(event.liveHeightDp);
      } else if (event.visible) {
        nextLive = nextMeasured > 0 ? nextMeasured : prev.trayHeightDp;
      } else {
        nextLive = 0;
      }

      let nextPending = prev.pendingTransition;
      if (prev.pendingTransition === 'to_tray' && (!event.visible || nextLive === 0)) {
        nextPending = 'none';
      } else if (
        prev.pendingTransition === 'to_keyboard' &&
        event.visible &&
        nextLive > 0 &&
        !event.animating
      ) {
        nextPending = 'none';
      }

      let nextState = prev.state;
      if (
        !event.visible &&
        nextLive === 0 &&
        !event.animating &&
        prev.state === 'keyboard' &&
        nextPending === 'none' &&
        !prev.composerFocused
      ) {
        nextState = 'idle';
      }

      const next = finalizeSnapshot({
        ...prev,
        state: nextState,
        imeVisible: event.visible,
        liveImeHeightDp: nextLive,
        measuredKeyboardHeightDp: nextMeasured,
        viewportHeightPx: nextViewport,
        pendingTransition: nextPending,
        transitionVersion: prev.transitionVersion + 1,
      });
      if (event.visible && !prev.imeVisible) {
        effects.push({ type: 'PIN_BOTTOM_IF_AT_BOTTOM' });
      }
      return withSync(next);
    }

    case 'SEND_SUBMITTED': {
      const keepTrayOpen = Boolean(event.keepTrayOpen) && isComposerTrayState(prev);
      const nextState: ComposerImeTrayState = keepTrayOpen
        ? prev.state
        : prev.composerFocused || prev.imeVisible
          ? 'keyboard'
          : 'idle';
      const next = finalizeSnapshot({
        ...prev,
        state: nextState,
        reactionTargetMessageId: keepTrayOpen ? prev.reactionTargetMessageId : null,
        inputMode: keepTrayOpen ? prev.inputMode : 'text',
        keepCaretFocus: keepTrayOpen ? prev.keepCaretFocus : false,
        hasDraftText: false,
        actionsCollapsed: keepTrayOpen || prev.composerFocused,
        pendingTransition: keepTrayOpen ? prev.pendingTransition : 'none',
        transitionVersion: prev.transitionVersion + 1,
      });
      if (!keepTrayOpen && prev.inputMode === 'none') {
        effects.push({
          type: 'SET_CARET_MODE',
          inputMode: 'text',
          keepFocus: nextState === 'keyboard',
          reopenKeyboard: false,
          preserveExistingSelection: false,
        });
      }
      return withSync(next);
    }

    case 'RESET': {
      const next = finalizeSnapshot({
        ...prev,
        state: 'idle',
        activeTrayTab: event.keepPersistedTab === false ? 'emoji' : prev.activeTrayTab,
        reactionTargetMessageId: null,
        inputMode: 'text',
        keepCaretFocus: false,
        composerFocused: false,
        actionsCollapsed: false,
        hasDraftText: false,
        pendingTransition: 'none',
        transitionVersion: prev.transitionVersion + 1,
      });
      effects.push({
        type: 'SET_CARET_MODE',
        inputMode: 'text',
        keepFocus: false,
        reopenKeyboard: false,
        preserveExistingSelection: false,
      });
      return withSync(next);
    }
  }
}
