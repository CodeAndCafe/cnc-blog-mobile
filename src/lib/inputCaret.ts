import { getLynxRuntime, getNativeModulesRuntime } from '../api/client';

export const INPUT_CARET_MODE_EVENT = 'cnc:input-caret-mode';
export const SYNC_INPUT_CARET_EVENT = 'cnc:sync-input-caret';
export const DEFAULT_CHAT_INPUT_SELECTOR = '#chat-message-input';

export type CaretInputMode = 'none' | 'text';

export interface CaretSelection {
  start: number;
  end: number;
}

export interface GraphemeSegment {
  segment: string;
  index: number;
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
  forceSync?: boolean;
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

interface GraphemeSegmenterLike {
  segment: (input: string) => Iterable<{ segment: string; index: number }>;
}

let cachedSegmenter: GraphemeSegmenterLike | null | undefined;

function getGraphemeSegmenter(): GraphemeSegmenterLike | null {
  if (cachedSegmenter !== undefined) {
    return cachedSegmenter;
  }
  try {
    const IntlObj = (globalThis as unknown as {
      Intl?: {
        Segmenter?: new (
          locales?: string | string[],
          options?: { granularity: 'grapheme' },
        ) => GraphemeSegmenterLike;
      };
    }).Intl;
    if (typeof IntlObj?.Segmenter === 'function') {
      cachedSegmenter = new IntlObj.Segmenter(undefined, { granularity: 'grapheme' });
      return cachedSegmenter;
    }
  } catch {
    // Fall back to surrogate/ZWJ cluster scanner below.
  }
  cachedSegmenter = null;
  return null;
}

function isCombiningOrModifierCodePoint(cp: number): boolean {
  return (
    (cp >= 0x0300 && cp <= 0x036f) ||
    (cp >= 0x1ab0 && cp <= 0x1aff) ||
    (cp >= 0x1dc0 && cp <= 0x1dff) ||
    (cp >= 0x20d0 && cp <= 0x20ff) ||
    (cp >= 0xfe00 && cp <= 0xfe0f) ||
    (cp >= 0xfe20 && cp <= 0xfe2f) ||
    (cp >= 0x1f3fb && cp <= 0x1f3ff) ||
    (cp >= 0xe0020 && cp <= 0xe007f)
  );
}

function isRegionalIndicatorCodePoint(cp: number): boolean {
  return cp >= 0x1f1e6 && cp <= 0x1f1ff;
}

function fallbackSegmentGraphemes(text: string): GraphemeSegment[] {
  const segments: GraphemeSegment[] = [];
  let i = 0;
  const len = text.length;
  while (i < len) {
    const start = i;
    const firstCp = text.codePointAt(i) ?? 0;
    const firstStep = firstCp > 0xffff ? 2 : 1;
    i += firstStep;

    // Pair regional indicator flag sequences (e.g. VN flag)
    if (isRegionalIndicatorCodePoint(firstCp) && i < len) {
      const nextCp = text.codePointAt(i) ?? 0;
      if (isRegionalIndicatorCodePoint(nextCp)) {
        i += nextCp > 0xffff ? 2 : 1;
      }
    }

    // Consume combining marks, variation selectors, skin-tone modifiers, and ZWJ chains
    while (i < len) {
      const cp = text.codePointAt(i) ?? 0;
      const step = cp > 0xffff ? 2 : 1;
      if (cp === 0x200d) {
        i += step;
        if (i < len) {
          const joined = text.codePointAt(i) ?? 0;
          i += joined > 0xffff ? 2 : 1;
        }
        continue;
      }
      if (isCombiningOrModifierCodePoint(cp)) {
        i += step;
        continue;
      }
      break;
    }

    segments.push({
      segment: text.slice(start, i),
      index: start,
      end: i,
    });
  }
  return segments;
}

export function segmentGraphemes(text: string): GraphemeSegment[] {
  if (!text) {
    return [];
  }
  const segmenter = getGraphemeSegmenter();
  if (segmenter) {
    const result: GraphemeSegment[] = [];
    for (const part of segmenter.segment(text)) {
      result.push({
        segment: part.segment,
        index: part.index,
        end: part.index + part.segment.length,
      });
    }
    return result;
  }
  return fallbackSegmentGraphemes(text);
}

export function snapCaretToGraphemeBoundary(
  text: string,
  index: number,
  direction: 'nearest' | 'backward' | 'forward' = 'nearest',
): number {
  const safeLen = text.length;
  const clamped = Math.max(0, Math.min(safeLen, Number.isFinite(index) ? Math.round(index) : safeLen));
  if (clamped === 0 || clamped === safeLen) {
    return clamped;
  }
  const segments = segmentGraphemes(text);
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (clamped === seg.index || clamped === seg.end) {
      return clamped;
    }
    if (clamped > seg.index && clamped < seg.end) {
      if (direction === 'backward') {
        return seg.index;
      }
      if (direction === 'forward') {
        return seg.end;
      }
      return clamped - seg.index <= seg.end - clamped ? seg.index : seg.end;
    }
  }
  return clamped;
}

export function clampCaretSelection(
  selection: CaretSelection | null | undefined,
  textLength: number,
): CaretSelection {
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

export function clampGraphemeSelection(
  text: string,
  selection: CaretSelection | null | undefined,
): CaretSelection {
  const basic = clampCaretSelection(selection, text.length);
  if (!text) {
    return { start: 0, end: 0 };
  }
  if (basic.start === basic.end) {
    const snapped = snapCaretToGraphemeBoundary(text, basic.start, 'nearest');
    return { start: snapped, end: snapped };
  }
  const start = snapCaretToGraphemeBoundary(text, basic.start, 'backward');
  const end = snapCaretToGraphemeBoundary(text, basic.end, 'forward');
  return { start, end: Math.max(start, end) };
}

export function insertTextAtCaret(
  currentValue: string,
  insertText: string,
  selection?: CaretSelection | null,
): { nextValue: string; nextCaret: number } {
  const { start, end } = clampGraphemeSelection(currentValue, selection);
  const nextValue = `${currentValue.slice(0, start)}${insertText}${currentValue.slice(end)}`;
  const nextCaret = start + insertText.length;
  return { nextValue, nextCaret };
}

export function deleteGraphemeBeforeCaret(
  currentValue: string,
  selection?: CaretSelection | null,
): { nextValue: string; nextCaret: number; deleted: boolean } {
  if (!currentValue) {
    return { nextValue: '', nextCaret: 0, deleted: false };
  }
  const { start, end } = clampGraphemeSelection(currentValue, selection);
  if (end > start) {
    return {
      nextValue: `${currentValue.slice(0, start)}${currentValue.slice(end)}`,
      nextCaret: start,
      deleted: true,
    };
  }
  if (start <= 0) {
    return { nextValue: currentValue, nextCaret: 0, deleted: false };
  }
  const segments = segmentGraphemes(currentValue);
  let targetStart = 0;
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    if (segments[i].end <= start) {
      targetStart = segments[i].index;
      break;
    }
  }
  return {
    nextValue: `${currentValue.slice(0, targetStart)}${currentValue.slice(start)}`,
    nextCaret: targetStart,
    deleted: true,
  };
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
  options?: { forceSync?: boolean },
): void {
  'background only';
  const clamped = selection ? clampGraphemeSelection(nextValue, selection) : null;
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

  if (options?.forceSync) {
    const caret = clamped ?? { start: nextValue.length, end: nextValue.length };
    syncInputCaret({
      selector: `#${elementId}`,
      value: nextValue,
      selectionStart: caret.start,
      selectionEnd: caret.end,
      keepFocus: false,
      scrollToCaret: false,
      forceSync: true,
    });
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
    ...(payload.forceSync ? { forceSync: true, force: true } : {}),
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

export function deleteBackwardGraphemeHost(selector = DEFAULT_CHAT_INPUT_SELECTOR): void {
  'background only';
  try {
    const nm = getNativeModulesRuntime();
    if (nm?.bridge && typeof nm.bridge.call === 'function') {
      nm.bridge.call('input.deleteBackwardGrapheme', { selector }, () => {});
    }
  } catch {
    // Ignore when bridge method is unavailable.
  }
}
