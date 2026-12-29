import { getLynxRuntime, getNativeModulesRuntime } from '../api/client';

export const INPUT_CARET_MODE_EVENT = 'cnc:input-caret-mode';
export const SYNC_INPUT_CARET_EVENT = 'cnc:sync-input-caret';
export const DEFAULT_CHAT_INPUT_SELECTOR = '#chat-message-input';

export type CaretInputMode = 'none' | 'text';

export interface CaretSelection {
  start: number;
  end: number;
}

export interface SetInputCaretModePayload {
  selector?: string;
  inputMode: CaretInputMode;
  keepFocus?: boolean;
  dismissSoftKeyboard?: boolean;
  reopenKeyboard?: boolean;
  preserveExistingSelection?: boolean;
  value?: string;
  selectionStart?: number;
  selectionEnd?: number;
}

export interface SyncInputCaretPayload {
  selector?: string;
  value?: string;
  selectionStart: number;
  selectionEnd?: number;
  inputMode?: CaretInputMode;
  keepFocus?: boolean;
  scrollToCaret?: boolean;
}

interface SelectorQueryRuntimeLike {
  createSelectorQuery?: () => {
    select: (selector: string) => {
      invoke: (args: {
        method: string;
        params?: Record<string, unknown>;
        success?: (res: unknown) => void;
        fail?: (err: unknown) => void;
      }) => {
        exec: () => void;
      };
    };
  };
}

export function clampCaretSelection(
  selection: CaretSelection | null | undefined,
  textLength: number,
): CaretSelection {
  'background only';
  const safeLen = Math.max(0, textLength);
  if (!selection) {
    return { start: safeLen, end: safeLen };
  }
  const rawStart = Number.isFinite(selection.start) ? Math.round(selection.start) : safeLen;
  const rawEnd = Number.isFinite(selection.end) ? Math.round(selection.end) : rawStart;
  const start = Math.max(0, Math.min(safeLen, rawStart));
  const end = Math.max(start, Math.min(safeLen, rawEnd));
  return { start, end };
}

export function insertTextAtCaret(
  currentValue: string,
  insertText: string,
  selection?: CaretSelection | null,
): { nextValue: string; nextCaret: number } {
  'background only';
  const { start, end } = clampCaretSelection(selection, currentValue.length);
  const nextValue = `${currentValue.slice(0, start)}${insertText}${currentValue.slice(end)}`;
  const nextCaret = start + insertText.length;
  return { nextValue, nextCaret };
}

export function syncLynxInputSelection(
  elementId: string,
  selectionStart: number,
  selectionEnd = selectionStart,
): void {
  'background only';
  const safeStart = Math.max(0, Math.round(selectionStart));
  const safeEnd = Math.max(safeStart, Math.round(selectionEnd));
  try {
    const runtime = getLynxRuntime() as SelectorQueryRuntimeLike | undefined;
    if (typeof runtime?.createSelectorQuery === 'function') {
      runtime
        .createSelectorQuery()
        .select(`#${elementId}`)
        .invoke({
          method: 'setSelectionRange',
          params: {
            selectionStart: safeStart,
            selectionEnd: safeEnd,
          },
        })
        .exec();
    }
  } catch {
    // Ignore in environments where SelectorQuery setSelectionRange is unavailable.
  }
}

export function syncLynxInputValueAndSelection(
  elementId: string,
  nextValue: string,
  selection?: CaretSelection | null,
): void {
  'background only';
  const clamped = selection ? clampCaretSelection(selection, nextValue.length) : null;
  try {
    const runtime = getLynxRuntime() as SelectorQueryRuntimeLike | undefined;
    if (typeof runtime?.createSelectorQuery === 'function') {
      runtime
        .createSelectorQuery()
        .select(`#${elementId}`)
        .invoke({
          method: 'setValue',
          params: { value: nextValue },
        })
        .exec();
    }
  } catch {
    // Ignore in environments where SelectorQuery setValue is unavailable.
  }

  if (clamped) {
    syncLynxInputSelection(elementId, clamped.start, clamped.end);
  }
}

export function readDomInputSelection(
  elementId: string,
  expectedValue?: string,
): CaretSelection | null {
  'background only';
  try {
    if (typeof document === 'undefined') {
      return null;
    }
    const candidate = document.getElementById(elementId) as
      | (HTMLElement & {
          selectionStart?: number | null;
          selectionEnd?: number | null;
          value?: string;
          shadowRoot?: ShadowRoot | null;
        })
      | null;
    if (!candidate) {
      return null;
    }
    const inner =
      candidate.shadowRoot?.querySelector<HTMLInputElement | HTMLTextAreaElement>(
        '#input, input, textarea',
      ) ?? candidate;
    if (
      expectedValue !== undefined &&
      (typeof inner.value !== 'string' || inner.value !== expectedValue)
    ) {
      return null;
    }
    if (
      typeof inner.selectionStart === 'number' &&
      Number.isFinite(inner.selectionStart)
    ) {
      const start = Math.max(0, Math.round(inner.selectionStart));
      const end =
        typeof inner.selectionEnd === 'number' && Number.isFinite(inner.selectionEnd)
          ? Math.max(start, Math.round(inner.selectionEnd))
          : start;
      return { start, end };
    }
  } catch {
    // Ignore in non-DOM worker contexts.
  }
  return null;
}

function dispatchHostWindowEvent(eventName: string, detail: Record<string, unknown>): void {
  'background only';
  try {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') {
      return;
    }
    const CustomEventCtor =
      typeof window.CustomEvent === 'function'
        ? window.CustomEvent
        : typeof CustomEvent === 'function'
          ? CustomEvent
          : null;
    if (CustomEventCtor) {
      window.dispatchEvent(new CustomEventCtor(eventName, { detail }));
    }
  } catch {
    // Ignore in worker-only runtimes where window/CustomEvent is unavailable.
  }
}

export function setInputCaretMode(payload: SetInputCaretModePayload): void {
  'background only';
  const normalized: Record<string, unknown> = {
    selector: payload.selector?.trim() || DEFAULT_CHAT_INPUT_SELECTOR,
    inputMode: payload.inputMode === 'none' ? 'none' : 'text',
    keepFocus: payload.keepFocus ?? true,
    dismissSoftKeyboard: Boolean(payload.dismissSoftKeyboard),
    reopenKeyboard: Boolean(payload.reopenKeyboard),
    preserveExistingSelection: Boolean(payload.preserveExistingSelection),
    ...(typeof payload.value === 'string' ? { value: payload.value } : {}),
    ...(typeof payload.selectionStart === 'number'
      ? { selectionStart: Math.max(0, Math.round(payload.selectionStart)) }
      : {}),
    ...(typeof payload.selectionEnd === 'number'
      ? { selectionEnd: Math.max(0, Math.round(payload.selectionEnd)) }
      : {}),
  };

  try {
    const nm = getNativeModulesRuntime();
    if (nm?.bridge && typeof nm.bridge.call === 'function') {
      nm.bridge.call('input.setCaretMode', normalized, () => {});
    }
  } catch {
    // Ignore when NativeModules bridge is unavailable.
  }

  dispatchHostWindowEvent(INPUT_CARET_MODE_EVENT, normalized);
}

export function syncInputCaret(payload: SyncInputCaretPayload): void {
  'background only';
  const start = Math.max(0, Math.round(payload.selectionStart));
  const end =
    typeof payload.selectionEnd === 'number'
      ? Math.max(start, Math.round(payload.selectionEnd))
      : start;
  const normalized: Record<string, unknown> = {
    selector: payload.selector?.trim() || DEFAULT_CHAT_INPUT_SELECTOR,
    ...(typeof payload.value === 'string' ? { value: payload.value } : {}),
    selectionStart: start,
    selectionEnd: end,
    ...(payload.inputMode ? { inputMode: payload.inputMode } : {}),
    keepFocus: payload.keepFocus ?? true,
    scrollToCaret: payload.scrollToCaret ?? true,
  };

  try {
    const nm = getNativeModulesRuntime();
    if (nm?.bridge && typeof nm.bridge.call === 'function') {
      nm.bridge.call('input.syncCaret', normalized, () => {});
    }
  } catch {
    // Ignore when NativeModules bridge is unavailable.
  }

  dispatchHostWindowEvent(SYNC_INPUT_CARET_EVENT, normalized);
}
