import {
  DEFAULT_CHAT_INPUT_SELECTOR,
  INPUT_CARET_MODE_EVENT,
  INPUT_DELETE_BACKWARD_EVENT,
  NO_FOCUS_THEFT_SELECTORS,
  SYNC_INPUT_CARET_EVENT,
  applyInputModeAttribute,
  clampCaretOffset,
  clampGraphemeOffset,
  deleteGraphemeBeforeSelection,
  findDirectNativeTextInput,
  findNativeTextInput,
  isInputElementFocused,
  pathContainsSelector,
  pathHitsOtherEditableControl,
  safeFocusInput,
  safeSetSelectionRange,
  scrollInputCaretIntoView,
  syncTextareaAutoGrow,
  type CaretInputMode,
  type DeleteBackwardOptions,
  type EditableTextControl,
  type InputCaretController,
  type InputCaretControllerConfig,
  type InputCaretModeOptions,
  type InputCaretResult,
  type SyncInputCaretOptions,
} from './inputCaretHelpers';

export {
  DEFAULT_CHAT_INPUT_SELECTOR,
  INPUT_CARET_MODE_EVENT,
  INPUT_DELETE_BACKWARD_EVENT,
  SYNC_INPUT_CARET_EVENT,
  clampGraphemeOffset,
  deleteGraphemeBeforeSelection,
  findDirectNativeTextInput,
  findNativeTextInput,
  isInputElementFocused,
  scrollInputCaretIntoView,
  syncTextareaAutoGrow,
  type CaretInputMode,
  type DeleteBackwardOptions,
  type InputCaretController,
  type InputCaretControllerConfig,
  type InputCaretModeOptions,
  type InputCaretResult,
  type InputSelectionEventPayload,
  type SyncInputCaretOptions,
} from './inputCaretHelpers';

/**
 * Single unified FocusGate per active selector.
 * Replaces the previous competing `noneModeFocusGuards`, `programmaticGuardDepth`,
 * `[60, 160]` blind refocus `setTimeout` chains, and `DIRECT_INPUT_TAP_WINDOW_MS` race heuristic.
 */
interface ActiveInputGate {
  input: EditableTextControl;
  composing: boolean;
  suppressProgrammatic: boolean;
  detach: () => void;
}

export function createInputCaretController(
  config: InputCaretControllerConfig,
): InputCaretController {
  const defaultSelector = config.selector?.trim() || DEFAULT_CHAT_INPUT_SELECTOR;
  const modeBySelector = new Map<string, CaretInputMode>();
  const selectionBySelector = new Map<string, { start: number; end: number }>();
  const rafBySelector = new Map<string, number>();
  const gateBySelector = new Map<string, ActiveInputGate>();
  const cachedInputBySelector = new Map<string, WeakRef<EditableTextControl>>();

  let attached = false;
  let surfaceActive = Boolean(config.initialActive);
  let interactionListenersAttached = false;

  const cancelPendingRaf = (selector: string) => {
    const rafId = rafBySelector.get(selector);
    if (rafId !== undefined) {
      rafBySelector.delete(selector);
      if (typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafId);
      }
    }
  };

  const cacheResolvedInput = (
    selector: string,
    input: EditableTextControl | null,
  ): EditableTextControl | null => {
    if (input && typeof WeakRef === 'function') {
      cachedInputBySelector.set(selector, new WeakRef(input));
    }
    return input;
  };

  const resolveInput = (selector: string, allowDeepScan = false): EditableTextControl | null => {
    const cachedRef = cachedInputBySelector.get(selector);
    if (cachedRef) {
      const cached = cachedRef.deref();
      if (cached && cached.isConnected) {
        return cached;
      }
      cachedInputBySelector.delete(selector);
    }

    const root = config.getRoot();
    const directFromRoot = findDirectNativeTextInput(root, selector);
    if (directFromRoot) return cacheResolvedInput(selector, directFromRoot);

    const host = config.getShadowHost?.();
    if (host && host !== root) {
      const directFromHost = findDirectNativeTextInput(host, selector);
      if (directFromHost) return cacheResolvedInput(selector, directFromHost);
    }

    // Never run a full-tree querySelectorAll('*') scan on hot pointer/touch/selection events.
    if (!allowDeepScan) return null;

    const deepFromRoot = findNativeTextInput(root, selector);
    if (deepFromRoot) return cacheResolvedInput(selector, deepFromRoot);
    if (host && host !== root) {
      return cacheResolvedInput(selector, findNativeTextInput(host, selector));
    }
    return null;
  };

  const detachGate = (selector: string) => {
    const existing = gateBySelector.get(selector);
    if (existing) {
      existing.detach();
      gateBySelector.delete(selector);
    }
  };

  const ensureGate = (selector: string, input: EditableTextControl): ActiveInputGate => {
    const existing = gateBySelector.get(selector);
    if (existing && existing.input === input) return existing;
    detachGate(selector);

    const rootNode = typeof input.getRootNode === 'function' ? input.getRootNode() : null;
    const hostEl =
      rootNode && 'host' in rootNode ? ((rootNode as ShadowRoot).host as HTMLElement | null) : null;
    const outerRoot =
      hostEl && typeof hostEl.getRootNode === 'function' ? hostEl.getRootNode() : null;

    const gate: ActiveInputGate = {
      input,
      composing: false,
      suppressProgrammatic: false,
      detach: () => {},
    };

    const onFocusOrBlurCapture = (evt: Event) => {
      const isTarget = evt.target === input || (hostEl !== null && evt.target === hostEl);
      if (!isTarget) return;
      if (gate.suppressProgrammatic) {
        evt.stopImmediatePropagation();
        evt.stopPropagation();
        return;
      }
      if (
        modeBySelector.get(selector) === 'none' &&
        (evt.type === 'focus' || evt.type === 'focusin')
      ) {
        evt.stopImmediatePropagation();
        evt.stopPropagation();
      }
    };

    const onCompositionStart = () => {
      gate.composing = true;
    };
    const onCompositionEnd = () => {
      gate.composing = false;
    };

    const targets: EventTarget[] = [];
    if (rootNode && typeof rootNode.addEventListener === 'function') targets.push(rootNode);
    if (hostEl && typeof hostEl.addEventListener === 'function') targets.push(hostEl);
    if (outerRoot && outerRoot !== rootNode && typeof outerRoot.addEventListener === 'function') {
      targets.push(outerRoot);
    }

    for (const target of targets) {
      target.addEventListener('focus', onFocusOrBlurCapture, true);
      target.addEventListener('blur', onFocusOrBlurCapture, true);
      target.addEventListener('focusin', onFocusOrBlurCapture, true);
      target.addEventListener('focusout', onFocusOrBlurCapture, true);
    }
    input.addEventListener('compositionstart', onCompositionStart);
    input.addEventListener('compositionend', onCompositionEnd);

    gate.detach = () => {
      for (const target of targets) {
        target.removeEventListener('focus', onFocusOrBlurCapture, true);
        target.removeEventListener('blur', onFocusOrBlurCapture, true);
        target.removeEventListener('focusin', onFocusOrBlurCapture, true);
        target.removeEventListener('focusout', onFocusOrBlurCapture, true);
      }
      input.removeEventListener('compositionstart', onCompositionStart);
      input.removeEventListener('compositionend', onCompositionEnd);
    };

    gateBySelector.set(selector, gate);
    return gate;
  };

  const runGuarded = (selector: string, input: EditableTextControl, fn: () => void) => {
    const gate = ensureGate(selector, input);
    const prev = gate.suppressProgrammatic;
    gate.suppressProgrammatic = true;
    try {
      fn();
    } finally {
      gate.suppressProgrammatic = prev;
    }
  };

  const reportSelectionIfChanged = (selector: string, input: EditableTextControl) => {
    if (gateBySelector.get(selector)?.suppressProgrammatic) return;
    const len = input.value.length;
    const start = clampCaretOffset(input.selectionStart, len);
    const end = Math.max(start, clampCaretOffset(input.selectionEnd, len));
    const prev = selectionBySelector.get(selector);
    if (prev && prev.start === start && prev.end === end) return;
    selectionBySelector.set(selector, { start, end });
    config.onSelectionChanged?.({ selector, selectionStart: start, selectionEnd: end });
  };

  const setCaretMode = (options: InputCaretModeOptions): InputCaretResult => {
    const selector = options.selector?.trim() || defaultSelector;
    const nextMode: CaretInputMode = options.inputMode === 'none' ? 'none' : 'text';
    cancelPendingRaf(selector);
    modeBySelector.set(selector, nextMode);
    if (!surfaceActive) setSurfaceActive(true);

    const input = resolveInput(selector, true);
    if (!input) {
      if (nextMode === 'none' && options.dismissSoftKeyboard) options.hideNativeKeyboard?.();
      return { ok: false, inputMode: nextMode };
    }

    ensureGate(selector, input);
    if (typeof options.value === 'string' && input.value !== options.value) {
      input.value = options.value;
    }

    const len = input.value.length;
    const recorded = selectionBySelector.get(selector);
    const fallbackStart =
      typeof input.selectionStart === 'number' ? input.selectionStart : (recorded?.start ?? len);
    const fallbackEnd =
      typeof input.selectionEnd === 'number' ? input.selectionEnd : (recorded?.end ?? fallbackStart);

    const start = clampCaretOffset(
      options.selectionStart !== undefined ? options.selectionStart : fallbackStart,
      len,
    );
    const end = Math.max(
      start,
      clampCaretOffset(
        options.selectionEnd !== undefined
          ? options.selectionEnd
          : options.selectionStart !== undefined
            ? options.selectionStart
            : fallbackEnd,
        len,
      ),
    );
    selectionBySelector.set(selector, { start, end });

    if (nextMode === 'none') {
      applyInputModeAttribute(input, 'none');
      if (options.dismissSoftKeyboard) {
        if (isInputElementFocused(input)) {
          runGuarded(selector, input, () => {
            try {
              input.blur();
            } catch {
              // Ignore blur errors.
            }
          });
        }
        options.hideNativeKeyboard?.();
      }

      if (options.keepFocus !== false) {
        const applyNoneCaret = () => {
          if (modeBySelector.get(selector) !== 'none') return;
          const liveInput = resolveInput(selector) ?? input;
          applyInputModeAttribute(liveInput, 'none');
          const latest = selectionBySelector.get(selector) ?? { start, end };
          const liveLen = liveInput.value.length;
          const liveStart = clampCaretOffset(latest.start, liveLen);
          const liveEnd = Math.max(liveStart, clampCaretOffset(latest.end, liveLen));
          runGuarded(selector, liveInput, () => safeFocusInput(liveInput));
          safeSetSelectionRange(liveInput, liveStart, liveEnd);
          scrollInputCaretIntoView(liveInput, liveEnd);
        };

        applyNoneCaret();
        if (
          options.dismissSoftKeyboard &&
          typeof window !== 'undefined' &&
          typeof window.requestAnimationFrame === 'function'
        ) {
          const rafId = window.requestAnimationFrame(() => {
            rafBySelector.delete(selector);
            applyNoneCaret();
          });
          rafBySelector.set(selector, rafId);
        }
      }
      return { ok: true, inputMode: 'none', selectionStart: start, selectionEnd: end };
    }

    applyInputModeAttribute(input, 'text');
    if (options.keepFocus === false) {
      if (isInputElementFocused(input)) {
        runGuarded(selector, input, () => {
          try {
            input.blur();
          } catch {
            // Ignore blur errors.
          }
        });
      }
      return { ok: true, inputMode: 'text', selectionStart: start, selectionEnd: end };
    }

    if (options.reopenKeyboard && isInputElementFocused(input) && !options.preserveExistingSelection) {
      runGuarded(selector, input, () => {
        try {
          input.blur();
        } catch {
          // Ignore blur errors.
        }
        safeFocusInput(input);
      });
    } else if (!isInputElementFocused(input)) {
      runGuarded(selector, input, () => safeFocusInput(input));
    }

    if (!options.preserveExistingSelection) {
      safeSetSelectionRange(input, start, end);
      scrollInputCaretIntoView(input, end);
    }

    return {
      ok: true,
      inputMode: 'text',
      selectionStart: options.preserveExistingSelection
        ? clampCaretOffset(input.selectionStart, input.value.length)
        : start,
      selectionEnd: options.preserveExistingSelection
        ? clampCaretOffset(input.selectionEnd, input.value.length)
        : end,
    };
  };

  const syncCaret = (options: SyncInputCaretOptions): InputCaretResult => {
    const selector = options.selector?.trim() || defaultSelector;
    if (!surfaceActive) setSurfaceActive(true);
    const input = resolveInput(selector, true);
    if (!input) return { ok: false };

    cancelPendingRaf(selector);
    const gate = ensureGate(selector, input);
    const forceFlush = Boolean(options.force || options.forceSync);

    const effectiveMode = options.inputMode ?? modeBySelector.get(selector);
    if (effectiveMode === 'none' || effectiveMode === 'text') {
      modeBySelector.set(selector, effectiveMode);
      applyInputModeAttribute(input, effectiveMode);
    }

    if (typeof options.value === 'string' && (forceFlush || input.value !== options.value)) {
      const wasFocused = isInputElementFocused(input);
      const shouldBreakImeComposition =
        forceFlush && options.value === '' && (gate.composing || input.value.length > 0);
      if (shouldBreakImeComposition && wasFocused && (effectiveMode ?? 'text') === 'text') {
        runGuarded(selector, input, () => {
          try {
            input.blur();
          } catch {
            // Ignore blur errors.
          }
          input.value = '';
          gate.composing = false;
          if (options.keepFocus !== false) safeFocusInput(input);
        });
      } else {
        input.value = options.value;
        if (forceFlush) gate.composing = false;
      }
    }

    const start = clampGraphemeOffset(input.value, options.selectionStart, 'start');
    const end = Math.max(
      start,
      clampGraphemeOffset(
        input.value,
        options.selectionEnd !== undefined ? options.selectionEnd : start,
        'end',
      ),
    );
    selectionBySelector.set(selector, { start, end });

    if (options.keepFocus !== false && !isInputElementFocused(input)) {
      runGuarded(selector, input, () => safeFocusInput(input));
    }
    safeSetSelectionRange(input, start, end);

    const scrollHeight = options.autoGrow
      ? syncTextareaAutoGrow(input, options.minHeightPx, options.maxHeightPx)
      : undefined;
    if (!options.autoGrow && input.tagName.toUpperCase() === 'TEXTAREA' && input.value.length === 0) {
      try {
        const textarea = input as HTMLTextAreaElement;
        if (textarea.rows !== 1) textarea.rows = 1;
        textarea.style.height = '';
        textarea.style.overflowY = '';
      } catch {
        // Ignore readonly style errors in tests.
      }
    }
    if (options.scrollToCaret !== false) scrollInputCaretIntoView(input, end);

    if (
      (forceFlush || effectiveMode === 'none') &&
      typeof window !== 'undefined' &&
      typeof window.requestAnimationFrame === 'function'
    ) {
      const expectedValue = input.value;
      const rafId = window.requestAnimationFrame(() => {
        rafBySelector.delete(selector);
        const liveInput = resolveInput(selector);
        if (!liveInput) return;
        if (forceFlush && typeof options.value === 'string' && liveInput.value !== options.value) {
          liveInput.value = options.value;
        } else if (liveInput.value !== expectedValue) {
          return;
        }
        const latestSel = selectionBySelector.get(selector);
        if (!latestSel || latestSel.start !== start || latestSel.end !== end) return;
        if (effectiveMode === 'none' && modeBySelector.get(selector) !== 'none') return;
        if (options.keepFocus !== false && !isInputElementFocused(liveInput)) {
          runGuarded(selector, liveInput, () => safeFocusInput(liveInput));
        }
        safeSetSelectionRange(liveInput, start, end);
        if (options.autoGrow) {
          syncTextareaAutoGrow(liveInput, options.minHeightPx, options.maxHeightPx);
        }
        if (options.scrollToCaret !== false) scrollInputCaretIntoView(liveInput, end);
      });
      rafBySelector.set(selector, rafId);
    }

    return {
      ok: true,
      inputMode: effectiveMode ?? modeBySelector.get(selector) ?? 'text',
      value: input.value,
      selectionStart: start,
      selectionEnd: end,
      ...(scrollHeight !== undefined ? { scrollHeight } : {}),
    };
  };

  const deleteBackward = (options?: DeleteBackwardOptions): InputCaretResult => {
    const selector = options?.selector?.trim() || defaultSelector;
    if (!surfaceActive) setSurfaceActive(true);
    const input = resolveInput(selector, true);
    if (!input) return { ok: false };

    const recorded = selectionBySelector.get(selector);
    const len = input.value.length;
    const selStart =
      typeof input.selectionStart === 'number' ? input.selectionStart : (recorded?.start ?? len);
    const selEnd =
      typeof input.selectionEnd === 'number' ? input.selectionEnd : (recorded?.end ?? selStart);

    const { nextValue, nextCaret } = deleteGraphemeBeforeSelection(input.value, selStart, selEnd);
    return syncCaret({
      selector,
      value: nextValue,
      selectionStart: nextCaret,
      selectionEnd: nextCaret,
      inputMode: options?.inputMode ?? modeBySelector.get(selector),
      keepFocus: options?.keepFocus ?? true,
      scrollToCaret: options?.scrollToCaret ?? true,
      forceSync: true,
    });
  };

  const handleCaretModeWindowEvent = (evt: Event) => {
    const detail = (evt as CustomEvent<Partial<InputCaretModeOptions> | undefined>).detail;
    if (!detail || typeof detail !== 'object') return;
    setCaretMode({
      selector: typeof detail.selector === 'string' ? detail.selector : defaultSelector,
      inputMode: detail.inputMode === 'none' ? 'none' : 'text',
      keepFocus: typeof detail.keepFocus === 'boolean' ? detail.keepFocus : true,
      dismissSoftKeyboard: Boolean(detail.dismissSoftKeyboard),
      reopenKeyboard: Boolean(detail.reopenKeyboard),
      preserveExistingSelection: Boolean(detail.preserveExistingSelection),
      value: typeof detail.value === 'string' ? detail.value : undefined,
      selectionStart: typeof detail.selectionStart === 'number' ? detail.selectionStart : undefined,
      selectionEnd: typeof detail.selectionEnd === 'number' ? detail.selectionEnd : undefined,
    });
  };

  const handleSyncCaretWindowEvent = (evt: Event) => {
    const detail = (evt as CustomEvent<Partial<SyncInputCaretOptions> | undefined>).detail;
    if (!detail || typeof detail !== 'object') return;
    syncCaret({
      selector: typeof detail.selector === 'string' ? detail.selector : defaultSelector,
      value: typeof detail.value === 'string' ? detail.value : undefined,
      selectionStart: typeof detail.selectionStart === 'number' ? detail.selectionStart : 0,
      selectionEnd: typeof detail.selectionEnd === 'number' ? detail.selectionEnd : undefined,
      inputMode:
        detail.inputMode === 'none' || detail.inputMode === 'text' ? detail.inputMode : undefined,
      keepFocus: typeof detail.keepFocus === 'boolean' ? detail.keepFocus : true,
      scrollToCaret: typeof detail.scrollToCaret === 'boolean' ? detail.scrollToCaret : true,
      force: Boolean(detail.force),
      forceSync: Boolean(detail.forceSync),
      autoGrow: Boolean(detail.autoGrow),
      minHeightPx: typeof detail.minHeightPx === 'number' ? detail.minHeightPx : undefined,
      maxHeightPx: typeof detail.maxHeightPx === 'number' ? detail.maxHeightPx : undefined,
    });
  };

  const handleDeleteBackwardWindowEvent = (evt: Event) => {
    const detail = (evt as CustomEvent<Partial<DeleteBackwardOptions> | undefined>).detail;
    deleteBackward({
      selector: typeof detail?.selector === 'string' ? detail.selector : defaultSelector,
      inputMode:
        detail?.inputMode === 'none' || detail?.inputMode === 'text' ? detail.inputMode : undefined,
      keepFocus: typeof detail?.keepFocus === 'boolean' ? detail.keepFocus : true,
      scrollToCaret: typeof detail?.scrollToCaret === 'boolean' ? detail.scrollToCaret : true,
    });
  };

  const restoreKeyboardOnDirectInputTap = (targetInput: EditableTextControl | null) => {
    if (modeBySelector.get(defaultSelector) !== 'none') return;
    cancelPendingRaf(defaultSelector);
    modeBySelector.set(defaultSelector, 'text');
    if (targetInput) {
      applyInputModeAttribute(targetInput, 'text');
      const len = targetInput.value.length;
      const start = clampCaretOffset(targetInput.selectionStart, len);
      const end = Math.max(start, clampCaretOffset(targetInput.selectionEnd, len));
      config.onUserRequestKeyboard?.({
        selector: defaultSelector,
        selectionStart: start,
        selectionEnd: end,
      });
    }
  };

  const handlePrimaryPointerOrMouseDown = (evt: Event) => {
    if (!surfaceActive) return;
    const path = typeof evt.composedPath === 'function' ? evt.composedPath() : [];
    const targetInput = resolveInput(defaultSelector, false);
    const hitsInput =
      (targetInput !== null && path.includes(targetInput)) ||
      pathContainsSelector(path, [defaultSelector, '.chat-composer-input-wrap']);
    if (hitsInput) {
      restoreKeyboardOnDirectInputTap(targetInput);
      return;
    }
    if (pathHitsOtherEditableControl(path, targetInput)) return;
    if (pathContainsSelector(path, NO_FOCUS_THEFT_SELECTORS) && evt.cancelable) {
      evt.preventDefault();
    }
  };

  const handlePassiveTouchStart = (evt: Event) => {
    if (!surfaceActive || modeBySelector.get(defaultSelector) !== 'none') return;
    const path = typeof evt.composedPath === 'function' ? evt.composedPath() : [];
    const targetInput = resolveInput(defaultSelector, false);
    const hitsInput =
      (targetInput !== null && path.includes(targetInput)) ||
      pathContainsSelector(path, [defaultSelector, '.chat-composer-input-wrap']);
    if (hitsInput) restoreKeyboardOnDirectInputTap(targetInput);
  };

  const handleSelectionSignal = () => {
    if (!surfaceActive) return;
    const input = resolveInput(defaultSelector, false);
    if (!input || !isInputElementFocused(input)) return;
    reportSelectionIfChanged(defaultSelector, input);
  };

  const attachInteractionListeners = () => {
    if (interactionListenersAttached || typeof document === 'undefined') return;
    interactionListenersAttached = true;
    document.addEventListener('mousedown', handlePrimaryPointerOrMouseDown, true);
    document.addEventListener('pointerdown', handlePrimaryPointerOrMouseDown, {
      capture: true,
      passive: false,
    });
    document.addEventListener('touchstart', handlePassiveTouchStart, {
      capture: true,
      passive: true,
    });
    document.addEventListener('selectionchange', handleSelectionSignal);
    document.addEventListener('keyup', handleSelectionSignal, true);
    document.addEventListener('mouseup', handleSelectionSignal, true);
    document.addEventListener('touchend', handleSelectionSignal, {
      capture: true,
      passive: true,
    });
  };

  const detachInteractionListeners = () => {
    if (!interactionListenersAttached) return;
    interactionListenersAttached = false;
    if (typeof document !== 'undefined') {
      document.removeEventListener('mousedown', handlePrimaryPointerOrMouseDown, true);
      document.removeEventListener('pointerdown', handlePrimaryPointerOrMouseDown, true);
      document.removeEventListener('touchstart', handlePassiveTouchStart, true);
      document.removeEventListener('selectionchange', handleSelectionSignal);
      document.removeEventListener('keyup', handleSelectionSignal, true);
      document.removeEventListener('mouseup', handleSelectionSignal, true);
      document.removeEventListener('touchend', handleSelectionSignal, true);
    }
  };

  const setSurfaceActive = (active: boolean) => {
    const next = Boolean(active);
    if (surfaceActive === next) {
      if (attached && next && !interactionListenersAttached) {
        attachInteractionListeners();
      }
      return;
    }
    surfaceActive = next;
    if (!next) {
      detachInteractionListeners();
      cachedInputBySelector.clear();
      for (const selector of Array.from(rafBySelector.keys())) cancelPendingRaf(selector);
      for (const selector of Array.from(gateBySelector.keys())) detachGate(selector);
      modeBySelector.delete(defaultSelector);
    } else if (attached) {
      attachInteractionListeners();
    }
  };

  const attach = () => {
    if (attached || typeof document === 'undefined' || typeof window === 'undefined') return;
    attached = true;
    window.addEventListener(INPUT_CARET_MODE_EVENT, handleCaretModeWindowEvent);
    window.addEventListener(SYNC_INPUT_CARET_EVENT, handleSyncCaretWindowEvent);
    window.addEventListener(INPUT_DELETE_BACKWARD_EVENT, handleDeleteBackwardWindowEvent);
    if (surfaceActive) {
      attachInteractionListeners();
    }
  };

  const detach = () => {
    if (!attached) return;
    attached = false;
    for (const selector of Array.from(rafBySelector.keys())) cancelPendingRaf(selector);
    for (const selector of Array.from(gateBySelector.keys())) detachGate(selector);
    cachedInputBySelector.clear();
    if (typeof window !== 'undefined') {
      window.removeEventListener(INPUT_CARET_MODE_EVENT, handleCaretModeWindowEvent);
      window.removeEventListener(SYNC_INPUT_CARET_EVENT, handleSyncCaretWindowEvent);
      window.removeEventListener(INPUT_DELETE_BACKWARD_EVENT, handleDeleteBackwardWindowEvent);
    }
    detachInteractionListeners();
  };

  return {
    attach,
    detach,
    setSurfaceActive,
    isSurfaceActive: () => surfaceActive,
    setCaretMode,
    syncCaret,
    deleteBackward,
    getMode: (selector = defaultSelector) => modeBySelector.get(selector) ?? 'text',
    getSelection: (selector = defaultSelector) => selectionBySelector.get(selector) ?? null,
  };
}
