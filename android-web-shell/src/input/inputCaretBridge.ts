export const INPUT_CARET_MODE_EVENT = 'cnc:input-caret-mode';
export const SYNC_INPUT_CARET_EVENT = 'cnc:sync-input-caret';
export const DEFAULT_CHAT_INPUT_SELECTOR = '#chat-message-input';

export type CaretInputMode = 'none' | 'text';

export interface InputCaretModeOptions {
  selector?: string;
  inputMode: CaretInputMode;
  keepFocus?: boolean;
  dismissSoftKeyboard?: boolean;
  reopenKeyboard?: boolean;
  preserveExistingSelection?: boolean;
  value?: string;
  selectionStart?: number;
  selectionEnd?: number;
  hideNativeKeyboard?: () => void;
}

export interface SyncInputCaretOptions {
  selector?: string;
  value?: string;
  selectionStart: number;
  selectionEnd?: number;
  inputMode?: CaretInputMode;
  keepFocus?: boolean;
  scrollToCaret?: boolean;
}

export interface InputCaretResult {
  ok: boolean;
  inputMode?: CaretInputMode;
  selectionStart?: number;
  selectionEnd?: number;
}

export type InputSelectionEventPayload = {
  selector: string;
  selectionStart: number;
  selectionEnd: number;
};

export interface InputCaretControllerConfig {
  getRoot: () => ParentNode | ShadowRoot | Document | HTMLElement | null | undefined;
  getShadowHost?: () => HTMLElement | null | undefined;
  selector?: string;
  onSelectionChanged?: (payload: InputSelectionEventPayload) => void;
  onUserRequestKeyboard?: (payload: InputSelectionEventPayload) => void;
}

export interface InputCaretController {
  attach: () => void;
  detach: () => void;
  setCaretMode: (options: InputCaretModeOptions) => InputCaretResult;
  syncCaret: (options: SyncInputCaretOptions) => InputCaretResult;
  getMode: (selector?: string) => CaretInputMode;
  getSelection: (selector?: string) => { start: number; end: number } | null;
}

type EditableTextControl = HTMLInputElement | HTMLTextAreaElement;

const NO_FOCUS_THEFT_SELECTORS = [
  '.chat-composer-emoji-btn',
  '.chat-composer-inline-emoji-btn',
  '.chat-emoji-cell',
  '.chat-picker-tabs',
  '.chat-picker-tab',
  '.chat-sticker-tab-btn',
  '.chat-sticker-cell',
  '.chat-filter-pill',
  '.chat-inline-tray-header',
  '.chat-inline-tray-close-btn',
  '.chat-inline-tray-scroll',
  '.chat-sticker-sheet-body',
  '.chat-composer-expand-btn',
  '.chat-inline-tray',
];

const FOLLOWUP_REFOCUS_DELAYS_MS = [60, 160] as const;
const DIRECT_INPUT_TAP_WINDOW_MS = 260;

function isTextControl(node: unknown): node is EditableTextControl {
  if (!node || typeof node !== 'object') {
    return false;
  }
  const tag = (node as { tagName?: unknown }).tagName;
  if (typeof tag !== 'string') {
    return false;
  }
  const upper = tag.toUpperCase();
  return upper === 'INPUT' || upper === 'TEXTAREA';
}

function unwrapShadowTextControl(node: Element | null): EditableTextControl | null {
  if (!node) {
    return null;
  }
  if (isTextControl(node)) {
    return node;
  }
  const sr = (node as HTMLElement & { shadowRoot?: ShadowRoot | null }).shadowRoot;
  if (sr) {
    const directById = sr.querySelector('#input');
    if (isTextControl(directById)) {
      return directById;
    }
    const directInput = sr.querySelector('input, textarea');
    if (isTextControl(directInput)) {
      return directInput;
    }
    const nested = sr.querySelectorAll('*');
    for (let i = 0; i < nested.length; i += 1) {
      const child = nested[i];
      if ((child as HTMLElement & { shadowRoot?: ShadowRoot | null }).shadowRoot) {
        const found = unwrapShadowTextControl(child);
        if (found) {
          return found;
        }
      }
    }
  }
  const descendant = node.querySelector('input, textarea');
  if (isTextControl(descendant)) {
    return descendant;
  }
  return null;
}

function searchShadowTreeForInput(
  root: ParentNode,
  selector: string,
  visited: Set<Node>,
): EditableTextControl | null {
  if (visited.has(root)) {
    return null;
  }
  visited.add(root);

  if (typeof root.querySelector === 'function') {
    try {
      const matched = root.querySelector(selector);
      const unwrapped = unwrapShadowTextControl(matched);
      if (unwrapped) {
        return unwrapped;
      }
    } catch {
      // Ignore invalid CSS selector errors.
    }
  }

  if (typeof root.querySelectorAll === 'function') {
    const all = root.querySelectorAll('*');
    for (let i = 0; i < all.length; i += 1) {
      const el = all[i] as HTMLElement & { shadowRoot?: ShadowRoot | null };
      if (el.shadowRoot) {
        const found = searchShadowTreeForInput(el.shadowRoot, selector, visited);
        if (found) {
          return found;
        }
      }
    }
  }

  return null;
}

export function findNativeTextInput(
  root: ParentNode | ShadowRoot | Document | HTMLElement | null | undefined,
  selector = DEFAULT_CHAT_INPUT_SELECTOR,
): EditableTextControl | null {
  const cleanSelector = selector.trim() || DEFAULT_CHAT_INPUT_SELECTOR;
  const visited = new Set<Node>();

  if (root) {
    const hostShadow = (root as HTMLElement & { shadowRoot?: ShadowRoot | null }).shadowRoot;
    if (hostShadow) {
      const fromShadow = searchShadowTreeForInput(hostShadow, cleanSelector, visited);
      if (fromShadow) {
        return fromShadow;
      }
    }
    const fromRoot = searchShadowTreeForInput(root, cleanSelector, visited);
    if (fromRoot) {
      return fromRoot;
    }
  }

  if (typeof document !== 'undefined' && root !== document) {
    return searchShadowTreeForInput(document, cleanSelector, visited);
  }
  return null;
}

function clampCaretOffset(raw: number | null | undefined, length: number): number {
  const safeLen = Math.max(0, length);
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return safeLen;
  }
  return Math.max(0, Math.min(safeLen, Math.round(raw)));
}

export function isInputElementFocused(input: EditableTextControl | null): boolean {
  if (!input || typeof document === 'undefined') {
    return false;
  }
  let active: Element | null = document.activeElement;
  let guard = 0;
  while (active && guard < 12) {
    if (active === input) {
      return true;
    }
    const sr = (active as HTMLElement & { shadowRoot?: ShadowRoot | null }).shadowRoot;
    if (!sr || !sr.activeElement || sr.activeElement === active) {
      break;
    }
    active = sr.activeElement;
    guard += 1;
  }
  return false;
}

export function scrollInputCaretIntoView(
  input: EditableTextControl,
  caretEnd: number,
): void {
  const len = input.value.length;
  const clampedEnd = clampCaretOffset(caretEnd, len);

  if (input.tagName.toUpperCase() === 'TEXTAREA') {
    if (clampedEnd >= len) {
      try {
        input.scrollTop = input.scrollHeight;
      } catch {
        // Ignore readonly layout errors in tests.
      }
    }
    return;
  }

  try {
    const scrollWidth = typeof input.scrollWidth === 'number' ? input.scrollWidth : 0;
    const clientWidth = typeof input.clientWidth === 'number' ? input.clientWidth : 0;
    if (clampedEnd >= len) {
      input.scrollLeft = scrollWidth;
      return;
    }
    if (scrollWidth > clientWidth && len > 0) {
      const ratio = clampedEnd / len;
      const approxCaretX = Math.round(ratio * scrollWidth);
      const currentLeft = typeof input.scrollLeft === 'number' ? input.scrollLeft : 0;
      const edgePad = Math.min(28, Math.round(clientWidth * 0.2));
      if (approxCaretX < currentLeft + edgePad || approxCaretX > currentLeft + clientWidth - edgePad) {
        input.scrollLeft = Math.max(
          0,
          Math.min(scrollWidth, Math.round(approxCaretX - clientWidth * 0.65)),
        );
      }
    }
  } catch {
    // Ignore layout scroll errors in non-browser runtimes.
  }
}

function safeFocusInput(input: EditableTextControl): void {
  try {
    input.focus({ preventScroll: true });
  } catch {
    try {
      input.focus();
    } catch {
      // Ignore focus errors on detached elements.
    }
  }
}

function safeSetSelectionRange(
  input: EditableTextControl,
  start: number,
  end: number,
): void {
  try {
    if (typeof input.setSelectionRange === 'function') {
      input.setSelectionRange(start, end);
    }
  } catch {
    // Some non-text input types disallow setSelectionRange; ignore safely.
  }
}

function applyInputModeAttribute(
  input: EditableTextControl,
  inputMode: CaretInputMode,
): void {
  try {
    input.setAttribute('inputmode', inputMode);
    if ('inputMode' in input) {
      input.inputMode = inputMode;
    }
  } catch {
    // Ignore attribute errors.
  }
}

function matchesAnySelector(node: unknown, selectors: readonly string[]): boolean {
  if (!node || typeof node !== 'object') {
    return false;
  }
  const el = node as Element;
  if (typeof el.matches !== 'function') {
    return false;
  }
  for (let i = 0; i < selectors.length; i += 1) {
    try {
      if (el.matches(selectors[i])) {
        return true;
      }
    } catch {
      // Ignore selector errors.
    }
  }
  return false;
}

function pathContainsSelector(path: EventTarget[], selectors: readonly string[]): boolean {
  for (let i = 0; i < path.length; i += 1) {
    if (matchesAnySelector(path[i], selectors)) {
      return true;
    }
  }
  return false;
}

export function createInputCaretController(
  config: InputCaretControllerConfig,
): InputCaretController {
  const defaultSelector = config.selector?.trim() || DEFAULT_CHAT_INPUT_SELECTOR;
  const modeBySelector = new Map<string, CaretInputMode>();
  const selectionBySelector = new Map<string, { start: number; end: number }>();
  const timersBySelector = new Map<string, ReturnType<typeof setTimeout>[]>();
  const rafsBySelector = new Map<string, number[]>();
  const directInputTapAtBySelector = new Map<string, number>();
  const noneModeFocusGuards = new Map<string, () => void>();

  let attached = false;
  let programmaticGuardDepth = 0;

  const detachNoneModeFocusGuard = (selector: string) => {
    const cleanup = noneModeFocusGuards.get(selector);
    if (cleanup) {
      cleanup();
      noneModeFocusGuards.delete(selector);
    }
  };

  const attachNoneModeFocusGuard = (selector: string, input: EditableTextControl) => {
    detachNoneModeFocusGuard(selector);
    const rootNode =
      typeof input.getRootNode === 'function' ? input.getRootNode() : null;
    const hostEl =
      rootNode && 'host' in rootNode
        ? ((rootNode as ShadowRoot).host as HTMLElement | null)
        : null;
    const outerRoot =
      hostEl && typeof hostEl.getRootNode === 'function' ? hostEl.getRootNode() : null;

    const suppressSpuriousFocus = (evt: Event) => {
      if (modeBySelector.get(selector) !== 'none') {
        return;
      }
      if (evt.target === input || (hostEl !== null && evt.target === hostEl)) {
        evt.stopImmediatePropagation();
        evt.stopPropagation();
      }
    };

    const targets: EventTarget[] = [];
    if (rootNode && typeof rootNode.addEventListener === 'function') {
      targets.push(rootNode);
    }
    if (hostEl && typeof hostEl.addEventListener === 'function') {
      targets.push(hostEl);
    }
    if (
      outerRoot &&
      outerRoot !== rootNode &&
      typeof outerRoot.addEventListener === 'function'
    ) {
      targets.push(outerRoot);
    }

    for (const target of targets) {
      target.addEventListener('focus', suppressSpuriousFocus, true);
      target.addEventListener('focusin', suppressSpuriousFocus, true);
    }

    noneModeFocusGuards.set(selector, () => {
      for (const target of targets) {
        target.removeEventListener('focus', suppressSpuriousFocus, true);
        target.removeEventListener('focusin', suppressSpuriousFocus, true);
      }
    });
  };

  const cancelPending = (selector: string) => {
    const timers = timersBySelector.get(selector);
    if (timers) {
      for (const timer of timers) {
        clearTimeout(timer);
      }
      timersBySelector.delete(selector);
    }
    const rafs = rafsBySelector.get(selector);
    if (rafs && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
      for (const id of rafs) {
        window.cancelAnimationFrame(id);
      }
      rafsBySelector.delete(selector);
    }
  };

  const resolveInput = (selector: string): EditableTextControl | null => {
    const root = config.getRoot();
    const fromRoot = findNativeTextInput(root, selector);
    if (fromRoot) {
      return fromRoot;
    }
    const host = config.getShadowHost?.();
    if (host && host !== root) {
      return findNativeTextInput(host, selector);
    }
    return null;
  };

  const withProgrammaticFocusGuard = (input: EditableTextControl, fn: () => void) => {
    const rootNode =
      typeof input.getRootNode === 'function' ? input.getRootNode() : null;
    const hostEl =
      rootNode && 'host' in rootNode
        ? ((rootNode as ShadowRoot).host as HTMLElement | null)
        : null;
    const outerRoot =
      hostEl && typeof hostEl.getRootNode === 'function' ? hostEl.getRootNode() : null;

    const stopProgrammaticFocusEvent = (evt: Event) => {
      if (
        programmaticGuardDepth > 0 &&
        (evt.target === input || (hostEl !== null && evt.target === hostEl))
      ) {
        evt.stopImmediatePropagation();
        evt.stopPropagation();
      }
    };

    const targets: EventTarget[] = [];
    if (rootNode && typeof rootNode.addEventListener === 'function') {
      targets.push(rootNode);
    }
    if (hostEl && typeof hostEl.addEventListener === 'function') {
      targets.push(hostEl);
    }
    if (
      outerRoot &&
      outerRoot !== rootNode &&
      typeof outerRoot.addEventListener === 'function'
    ) {
      targets.push(outerRoot);
    }

    programmaticGuardDepth += 1;
    for (const target of targets) {
      target.addEventListener('focus', stopProgrammaticFocusEvent, true);
      target.addEventListener('blur', stopProgrammaticFocusEvent, true);
      target.addEventListener('focusin', stopProgrammaticFocusEvent, true);
      target.addEventListener('focusout', stopProgrammaticFocusEvent, true);
    }
    try {
      fn();
    } finally {
      for (const target of targets) {
        target.removeEventListener('focus', stopProgrammaticFocusEvent, true);
        target.removeEventListener('blur', stopProgrammaticFocusEvent, true);
        target.removeEventListener('focusin', stopProgrammaticFocusEvent, true);
        target.removeEventListener('focusout', stopProgrammaticFocusEvent, true);
      }
      programmaticGuardDepth = Math.max(0, programmaticGuardDepth - 1);
    }
  };

  const reportSelectionIfChanged = (selector: string, input: EditableTextControl) => {
    if (programmaticGuardDepth > 0) {
      return;
    }
    const len = input.value.length;
    const start = clampCaretOffset(input.selectionStart, len);
    const end = Math.max(start, clampCaretOffset(input.selectionEnd, len));
    const prev = selectionBySelector.get(selector);
    if (prev && prev.start === start && prev.end === end) {
      return;
    }
    selectionBySelector.set(selector, { start, end });
    config.onSelectionChanged?.({
      selector,
      selectionStart: start,
      selectionEnd: end,
    });
  };

  const setCaretMode = (options: InputCaretModeOptions): InputCaretResult => {
    const selector = options.selector?.trim() || defaultSelector;
    const nextMode: CaretInputMode = options.inputMode === 'none' ? 'none' : 'text';
    cancelPending(selector);
    modeBySelector.set(selector, nextMode);

    const input = resolveInput(selector);
    if (!input) {
      if (nextMode === 'none' && options.dismissSoftKeyboard) {
        options.hideNativeKeyboard?.();
      }
      return { ok: false, inputMode: nextMode };
    }

    if (typeof options.value === 'string' && input.value !== options.value) {
      input.value = options.value;
    }

    const len = input.value.length;
    const recorded = selectionBySelector.get(selector);
    const fallbackStart =
      typeof input.selectionStart === 'number'
        ? input.selectionStart
        : recorded?.start ?? len;
    const fallbackEnd =
      typeof input.selectionEnd === 'number'
        ? input.selectionEnd
        : recorded?.end ?? fallbackStart;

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
      attachNoneModeFocusGuard(selector, input);

      if (options.dismissSoftKeyboard) {
        if (isInputElementFocused(input)) {
          withProgrammaticFocusGuard(input, () => {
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
        const applyCaretFocus = () => {
          if (modeBySelector.get(selector) !== 'none') {
            return;
          }
          const liveInput = resolveInput(selector) ?? input;
          applyInputModeAttribute(liveInput, 'none');
          const latest = selectionBySelector.get(selector) ?? { start, end };
          const liveLen = liveInput.value.length;
          const liveStart = clampCaretOffset(latest.start, liveLen);
          const liveEnd = Math.max(liveStart, clampCaretOffset(latest.end, liveLen));
          withProgrammaticFocusGuard(liveInput, () => {
            safeFocusInput(liveInput);
          });
          safeSetSelectionRange(liveInput, liveStart, liveEnd);
          scrollInputCaretIntoView(liveInput, liveEnd);
        };

        applyCaretFocus();

        if (options.dismissSoftKeyboard) {
          const scheduledTimers: ReturnType<typeof setTimeout>[] = [];
          for (const delay of FOLLOWUP_REFOCUS_DELAYS_MS) {
            scheduledTimers.push(
              setTimeout(() => {
                applyCaretFocus();
              }, delay),
            );
          }
          timersBySelector.set(selector, scheduledTimers);

          if (
            typeof window !== 'undefined' &&
            typeof window.requestAnimationFrame === 'function'
          ) {
            const rafId = window.requestAnimationFrame(() => {
              applyCaretFocus();
            });
            rafsBySelector.set(selector, [rafId]);
          }
        }
      }

      return {
        ok: true,
        inputMode: 'none',
        selectionStart: start,
        selectionEnd: end,
      };
    }

    // Restoring normal soft keyboard mode ('text')
    detachNoneModeFocusGuard(selector);
    applyInputModeAttribute(input, 'text');
    const lastDirectTapAt = directInputTapAtBySelector.get(selector) ?? 0;
    const hadRecentDirectInputTap =
      lastDirectTapAt > 0 && Date.now() - lastDirectTapAt <= DIRECT_INPUT_TAP_WINDOW_MS;

    if (options.keepFocus === false) {
      if (isInputElementFocused(input)) {
        withProgrammaticFocusGuard(input, () => {
          try {
            input.blur();
          } catch {
            // Ignore blur errors.
          }
        });
      }
      return {
        ok: true,
        inputMode: 'text',
        selectionStart: start,
        selectionEnd: end,
      };
    }

    const shouldPreserveTapSelection =
      Boolean(options.preserveExistingSelection) && hadRecentDirectInputTap;

    if (options.reopenKeyboard && isInputElementFocused(input) && !hadRecentDirectInputTap) {
      // Cycling blur -> focus with inputmode="text" prompts Android WebView IME to show
      // when transitioning directly from inputmode="none" while already focused.
      withProgrammaticFocusGuard(input, () => {
        try {
          input.blur();
        } catch {
          // Ignore blur errors.
        }
        safeFocusInput(input);
      });
    } else if (!isInputElementFocused(input)) {
      withProgrammaticFocusGuard(input, () => {
        safeFocusInput(input);
      });
    }

    if (!shouldPreserveTapSelection) {
      safeSetSelectionRange(input, start, end);
      scrollInputCaretIntoView(input, end);
    }

    return {
      ok: true,
      inputMode: 'text',
      selectionStart: shouldPreserveTapSelection
        ? clampCaretOffset(input.selectionStart, input.value.length)
        : start,
      selectionEnd: shouldPreserveTapSelection
        ? clampCaretOffset(input.selectionEnd, input.value.length)
        : end,
    };
  };

  const syncCaret = (options: SyncInputCaretOptions): InputCaretResult => {
    const selector = options.selector?.trim() || defaultSelector;
    const input = resolveInput(selector);
    if (!input) {
      return { ok: false };
    }

    const effectiveMode = options.inputMode ?? modeBySelector.get(selector);
    if (effectiveMode === 'none' || effectiveMode === 'text') {
      modeBySelector.set(selector, effectiveMode);
      applyInputModeAttribute(input, effectiveMode);
      if (effectiveMode === 'none') {
        attachNoneModeFocusGuard(selector, input);
      } else {
        detachNoneModeFocusGuard(selector);
      }
    }

    if (typeof options.value === 'string' && input.value !== options.value) {
      input.value = options.value;
    }

    const len = input.value.length;
    const start = clampCaretOffset(options.selectionStart, len);
    const end = Math.max(
      start,
      clampCaretOffset(
        options.selectionEnd !== undefined ? options.selectionEnd : start,
        len,
      ),
    );
    selectionBySelector.set(selector, { start, end });

    const applySync = () => {
      const liveInput = resolveInput(selector) ?? input;
      if (effectiveMode === 'none' && modeBySelector.get(selector) !== 'none') {
        return;
      }
      if (effectiveMode === 'none' || effectiveMode === 'text') {
        applyInputModeAttribute(liveInput, effectiveMode);
      }
      if (typeof options.value === 'string' && liveInput.value !== options.value) {
        liveInput.value = options.value;
      }
      if (options.keepFocus !== false) {
        withProgrammaticFocusGuard(liveInput, () => {
          safeFocusInput(liveInput);
        });
      }
      safeSetSelectionRange(liveInput, start, end);
      if (options.scrollToCaret !== false) {
        scrollInputCaretIntoView(liveInput, end);
      }
    };

    applySync();

    // Re-verify on the next animation frame in case Lynx's async attribute flush
    // touched the underlying <input> after this bridge call.
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      const expectedValue = input.value;
      const rafId = window.requestAnimationFrame(() => {
        const liveInput = resolveInput(selector);
        if (!liveInput || liveInput.value !== expectedValue) {
          return;
        }
        const latestSel = selectionBySelector.get(selector);
        if (!latestSel || latestSel.start !== start || latestSel.end !== end) {
          return;
        }
        if (effectiveMode === 'none' && modeBySelector.get(selector) !== 'none') {
          return;
        }
        if (options.keepFocus !== false && !isInputElementFocused(liveInput)) {
          withProgrammaticFocusGuard(liveInput, () => {
            safeFocusInput(liveInput);
          });
        }
        safeSetSelectionRange(liveInput, start, end);
        if (options.scrollToCaret !== false) {
          scrollInputCaretIntoView(liveInput, end);
        }
      });
      const existingRafs = rafsBySelector.get(selector) ?? [];
      existingRafs.push(rafId);
      rafsBySelector.set(selector, existingRafs);
    }

    return {
      ok: true,
      inputMode: effectiveMode ?? modeBySelector.get(selector) ?? 'text',
      selectionStart: start,
      selectionEnd: end,
    };
  };

  const handleCaretModeWindowEvent = (evt: Event) => {
    const detail = (evt as CustomEvent<Partial<InputCaretModeOptions> | undefined>).detail;
    if (!detail || typeof detail !== 'object') {
      return;
    }
    setCaretMode({
      selector: typeof detail.selector === 'string' ? detail.selector : defaultSelector,
      inputMode: detail.inputMode === 'none' ? 'none' : 'text',
      keepFocus: typeof detail.keepFocus === 'boolean' ? detail.keepFocus : true,
      dismissSoftKeyboard: Boolean(detail.dismissSoftKeyboard),
      reopenKeyboard: Boolean(detail.reopenKeyboard),
      preserveExistingSelection: Boolean(detail.preserveExistingSelection),
      value: typeof detail.value === 'string' ? detail.value : undefined,
      selectionStart:
        typeof detail.selectionStart === 'number' ? detail.selectionStart : undefined,
      selectionEnd:
        typeof detail.selectionEnd === 'number' ? detail.selectionEnd : undefined,
    });
  };

  const handleSyncCaretWindowEvent = (evt: Event) => {
    const detail = (evt as CustomEvent<Partial<SyncInputCaretOptions> | undefined>).detail;
    if (!detail || typeof detail !== 'object') {
      return;
    }
    syncCaret({
      selector: typeof detail.selector === 'string' ? detail.selector : defaultSelector,
      value: typeof detail.value === 'string' ? detail.value : undefined,
      selectionStart:
        typeof detail.selectionStart === 'number' ? detail.selectionStart : 0,
      selectionEnd:
        typeof detail.selectionEnd === 'number' ? detail.selectionEnd : undefined,
      inputMode:
        detail.inputMode === 'none' || detail.inputMode === 'text'
          ? detail.inputMode
          : undefined,
      keepFocus: typeof detail.keepFocus === 'boolean' ? detail.keepFocus : true,
      scrollToCaret: typeof detail.scrollToCaret === 'boolean' ? detail.scrollToCaret : true,
    });
  };

  const handleDocumentMouseDown = (evt: MouseEvent) => {
    const path = typeof evt.composedPath === 'function' ? evt.composedPath() : [];
    const targetInput = resolveInput(defaultSelector);
    const hitsInput =
      (targetInput !== null && path.includes(targetInput)) ||
      pathContainsSelector(path, [defaultSelector, '.chat-composer-input-wrap']);

    if (hitsInput) {
      if (modeBySelector.get(defaultSelector) === 'none') {
        directInputTapAtBySelector.set(defaultSelector, Date.now());
        cancelPending(defaultSelector);
        detachNoneModeFocusGuard(defaultSelector);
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
      }
      return;
    }

    if (pathContainsSelector(path, NO_FOCUS_THEFT_SELECTORS)) {
      evt.preventDefault();
    }
  };

  const handleDocumentTouchOrPointerDown = (evt: Event) => {
    if (modeBySelector.get(defaultSelector) !== 'none') {
      return;
    }
    const path = typeof evt.composedPath === 'function' ? evt.composedPath() : [];
    const targetInput = resolveInput(defaultSelector);
    const hitsInput =
      (targetInput !== null && path.includes(targetInput)) ||
      pathContainsSelector(path, [defaultSelector, '.chat-composer-input-wrap']);
    if (!hitsInput) {
      return;
    }
    directInputTapAtBySelector.set(defaultSelector, Date.now());
    cancelPending(defaultSelector);
    detachNoneModeFocusGuard(defaultSelector);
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

  const handleSelectionSignal = () => {
    const input = resolveInput(defaultSelector);
    if (!input || !isInputElementFocused(input)) {
      return;
    }
    reportSelectionIfChanged(defaultSelector, input);
  };

  const attach = () => {
    if (attached || typeof document === 'undefined' || typeof window === 'undefined') {
      return;
    }
    attached = true;
    window.addEventListener(INPUT_CARET_MODE_EVENT, handleCaretModeWindowEvent);
    window.addEventListener(SYNC_INPUT_CARET_EVENT, handleSyncCaretWindowEvent);
    document.addEventListener('mousedown', handleDocumentMouseDown, true);
    document.addEventListener('pointerdown', handleDocumentTouchOrPointerDown, {
      capture: true,
      passive: true,
    });
    document.addEventListener('touchstart', handleDocumentTouchOrPointerDown, {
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

  const detach = () => {
    if (!attached) {
      return;
    }
    attached = false;
    for (const selector of Array.from(timersBySelector.keys())) {
      cancelPending(selector);
    }
    for (const selector of Array.from(rafsBySelector.keys())) {
      cancelPending(selector);
    }
    for (const selector of Array.from(noneModeFocusGuards.keys())) {
      detachNoneModeFocusGuard(selector);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener(INPUT_CARET_MODE_EVENT, handleCaretModeWindowEvent);
      window.removeEventListener(SYNC_INPUT_CARET_EVENT, handleSyncCaretWindowEvent);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('mousedown', handleDocumentMouseDown, true);
      document.removeEventListener('pointerdown', handleDocumentTouchOrPointerDown, true);
      document.removeEventListener('touchstart', handleDocumentTouchOrPointerDown, true);
      document.removeEventListener('selectionchange', handleSelectionSignal);
      document.removeEventListener('keyup', handleSelectionSignal, true);
      document.removeEventListener('mouseup', handleSelectionSignal, true);
      document.removeEventListener('touchend', handleSelectionSignal, true);
    }
  };

  return {
    attach,
    detach,
    setCaretMode,
    syncCaret,
    getMode: (selector = defaultSelector) => modeBySelector.get(selector) ?? 'text',
    getSelection: (selector = defaultSelector) => selectionBySelector.get(selector) ?? null,
  };
}
