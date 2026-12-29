export const INPUT_CARET_MODE_EVENT = 'cnc:input-caret-mode';
export const SYNC_INPUT_CARET_EVENT = 'cnc:sync-input-caret';
export const INPUT_DELETE_BACKWARD_EVENT = 'cnc:input-delete-backward';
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
  force?: boolean;
  forceSync?: boolean;
  autoGrow?: boolean;
  minHeightPx?: number;
  maxHeightPx?: number;
}

export interface DeleteBackwardOptions {
  selector?: string;
  inputMode?: CaretInputMode;
  keepFocus?: boolean;
  scrollToCaret?: boolean;
}

export interface InputCaretResult {
  ok: boolean;
  inputMode?: CaretInputMode;
  value?: string;
  selectionStart?: number;
  selectionEnd?: number;
  scrollHeight?: number;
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
  initialActive?: boolean;
  onSelectionChanged?: (payload: InputSelectionEventPayload) => void;
  onUserRequestKeyboard?: (payload: InputSelectionEventPayload) => void;
}

export interface InputCaretController {
  attach: () => void;
  detach: () => void;
  setSurfaceActive: (active: boolean) => void;
  isSurfaceActive: () => boolean;
  setCaretMode: (options: InputCaretModeOptions) => InputCaretResult;
  syncCaret: (options: SyncInputCaretOptions) => InputCaretResult;
  deleteBackward: (options?: DeleteBackwardOptions) => InputCaretResult;
  getMode: (selector?: string) => CaretInputMode;
  getSelection: (selector?: string) => { start: number; end: number } | null;
}

export type EditableTextControl = HTMLInputElement | HTMLTextAreaElement;

export const NO_FOCUS_THEFT_SELECTORS = [
  '.chat-composer-emoji-btn',
  '.chat-composer-inline-emoji-btn',
  '.chat-composer-send-btn',
  '.chat-send-btn',
  '.chat-emoji-cell',
  '.chat-picker-tabs',
  '.chat-picker-tab',
  '.chat-sticker-tab-btn',
  '.chat-sticker-pack-btn',
  '.chat-sticker-cell',
  '.chat-filter-pill',
  '.chat-inline-tray-header',
  '.chat-inline-tray-close-btn',
  '.chat-inline-tray-backspace-btn',
  '.chat-tray-backspace-btn',
  '.chat-tray-clear-recents-btn',
  '.chat-picker-search-clear',
  '.chat-inline-tray-scroll',
  '.chat-sticker-sheet-body',
  '.chat-composer-expand-btn',
  '.chat-inline-tray',
] as const;

const TRAY_SEARCH_INPUT_SELECTORS = [
  '.chat-tray-search-input',
  '.chat-picker-search-input',
] as const;

type GraphemeSegmenterLike = {
  segment(input: string): Iterable<{ segment: string; index: number }>;
};

let cachedGraphemeSegmenter: GraphemeSegmenterLike | null | undefined;
let cachedMeasureCtx: CanvasRenderingContext2D | null | undefined;

function getGraphemeSegmenter(): GraphemeSegmenterLike | null {
  if (cachedGraphemeSegmenter !== undefined) return cachedGraphemeSegmenter;
  try {
    const IntlObj = globalThis.Intl as unknown as {
      Segmenter?: new (
        locales?: string | string[],
        options?: { granularity: 'grapheme' },
      ) => GraphemeSegmenterLike;
    };
    if (typeof IntlObj?.Segmenter === 'function') {
      cachedGraphemeSegmenter = new IntlObj.Segmenter(undefined, { granularity: 'grapheme' });
      return cachedGraphemeSegmenter;
    }
  } catch {
    // Fall back to surrogate-pair / ZWJ boundary logic.
  }
  cachedGraphemeSegmenter = null;
  return null;
}

function listGraphemeBoundaries(text: string): number[] {
  const boundaries: number[] = [0];
  if (!text) return boundaries;

  const segmenter = getGraphemeSegmenter();
  if (segmenter) {
    try {
      for (const seg of segmenter.segment(text)) {
        const end = seg.index + seg.segment.length;
        if (end > boundaries[boundaries.length - 1]) boundaries.push(end);
      }
      if (boundaries[boundaries.length - 1] !== text.length) boundaries.push(text.length);
      return boundaries;
    } catch {
      // Fall through to manual boundary scanner.
    }
  }

  let idx = 0;
  while (idx < text.length) {
    const code = text.charCodeAt(idx);
    let next = idx + (code >= 0xd800 && code <= 0xdbff && idx + 1 < text.length ? 2 : 1);
    while (next < text.length) {
      const nextCode = text.charCodeAt(next);
      if (
        (nextCode >= 0x0300 && nextCode <= 0x036f) ||
        nextCode === 0xfe0e ||
        nextCode === 0xfe0f ||
        nextCode === 0x20e3
      ) {
        next += 1;
        continue;
      }
      if (nextCode === 0x200d && next + 1 < text.length) {
        const afterZwj = text.charCodeAt(next + 1);
        next += 1 + (afterZwj >= 0xd800 && afterZwj <= 0xdbff && next + 2 < text.length ? 2 : 1);
        continue;
      }
      if (
        nextCode === 0xd83c &&
        next + 1 < text.length &&
        text.charCodeAt(next + 1) >= 0xdffb &&
        text.charCodeAt(next + 1) <= 0xdfff
      ) {
        next += 2;
        continue;
      }
      break;
    }
    boundaries.push(next);
    idx = next;
  }
  return boundaries;
}

export function clampGraphemeOffset(
  text: string,
  rawOffset: number | null | undefined,
  bias: 'nearest' | 'start' | 'end' = 'nearest',
): number {
  const safeLen = text.length;
  if (typeof rawOffset !== 'number' || !Number.isFinite(rawOffset)) return safeLen;
  const clamped = Math.max(0, Math.min(safeLen, Math.round(rawOffset)));
  if (clamped === 0 || clamped === safeLen) return clamped;
  const boundaries = listGraphemeBoundaries(text);
  let prev = 0;
  for (let i = 1; i < boundaries.length; i += 1) {
    const boundary = boundaries[i];
    if (boundary === clamped) return clamped;
    if (boundary > clamped) {
      if (bias === 'start') return prev;
      if (bias === 'end') return boundary;
      return clamped - prev <= boundary - clamped ? prev : boundary;
    }
    prev = boundary;
  }
  return safeLen;
}

export function deleteGraphemeBeforeSelection(
  currentValue: string,
  selectionStart: number,
  selectionEnd = selectionStart,
): { nextValue: string; nextCaret: number; deleted: string } {
  const start = clampGraphemeOffset(currentValue, selectionStart, 'start');
  const end = Math.max(start, clampGraphemeOffset(currentValue, selectionEnd, 'end'));
  if (end > start) {
    return {
      nextValue: `${currentValue.slice(0, start)}${currentValue.slice(end)}`,
      nextCaret: start,
      deleted: currentValue.slice(start, end),
    };
  }
  if (start <= 0) return { nextValue: currentValue, nextCaret: 0, deleted: '' };
  const prefix = currentValue.slice(0, start);
  const boundaries = listGraphemeBoundaries(prefix);
  const deleteFrom = boundaries.length >= 2 ? boundaries[boundaries.length - 2] : 0;
  return {
    nextValue: `${currentValue.slice(0, deleteFrom)}${currentValue.slice(start)}`,
    nextCaret: deleteFrom,
    deleted: currentValue.slice(deleteFrom, start),
  };
}

export function isTextControl(node: unknown): node is EditableTextControl {
  if (!node || typeof node !== 'object') return false;
  const tag = (node as { tagName?: unknown }).tagName;
  if (typeof tag !== 'string') return false;
  const upper = tag.toUpperCase();
  return upper === 'INPUT' || upper === 'TEXTAREA';
}

function isAnyEditableNode(node: unknown): boolean {
  if (isTextControl(node)) return true;
  if (!node || typeof node !== 'object') return false;
  const el = node as { tagName?: unknown; isContentEditable?: unknown };
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  return tag === 'X-INPUT' || tag === 'X-TEXTAREA' || el.isContentEditable === true;
}

function unwrapDirectShadowTextControl(node: Element | null): EditableTextControl | null {
  if (!node) return null;
  if (isTextControl(node)) return node;
  const sr = (node as HTMLElement & { shadowRoot?: ShadowRoot | null }).shadowRoot;
  if (sr) {
    const directById = sr.querySelector('#input');
    if (isTextControl(directById)) return directById;
    const directInput = sr.querySelector('input, textarea');
    if (isTextControl(directInput)) return directInput;
  }
  const descendant = node.querySelector('input, textarea');
  return isTextControl(descendant) ? descendant : null;
}

/**
 * Fast O(1) selector lookup that NEVER runs `querySelectorAll('*')`.
 * Safe for hot pointer/touch/selection paths when the chat composer is active.
 */
export function findDirectNativeTextInput(
  root: ParentNode | ShadowRoot | Document | HTMLElement | null | undefined,
  selector = DEFAULT_CHAT_INPUT_SELECTOR,
): EditableTextControl | null {
  const cleanSelector = selector.trim() || DEFAULT_CHAT_INPUT_SELECTOR;
  if (!root) return null;

  const tryDirect = (target: ParentNode | null | undefined): EditableTextControl | null => {
    if (!target || typeof target.querySelector !== 'function') return null;
    try {
      return unwrapDirectShadowTextControl(target.querySelector(cleanSelector));
    } catch {
      return null;
    }
  };

  const hostShadow = (root as HTMLElement & { shadowRoot?: ShadowRoot | null }).shadowRoot;
  if (hostShadow) {
    const fromShadow = tryDirect(hostShadow);
    if (fromShadow) return fromShadow;
  }
  return tryDirect(root);
}

function unwrapShadowTextControl(node: Element | null): EditableTextControl | null {
  const direct = unwrapDirectShadowTextControl(node);
  if (direct) return direct;
  if (!node) return null;
  const sr = (node as HTMLElement & { shadowRoot?: ShadowRoot | null }).shadowRoot;
  if (sr) {
    const nested = sr.querySelectorAll('*');
    for (let i = 0; i < nested.length; i += 1) {
      const child = nested[i];
      if ((child as HTMLElement & { shadowRoot?: ShadowRoot | null }).shadowRoot) {
        const found = unwrapShadowTextControl(child);
        if (found) return found;
      }
    }
  }
  return null;
}

function searchShadowTreeForInput(
  root: ParentNode,
  selector: string,
  visited: Set<Node>,
): EditableTextControl | null {
  if (visited.has(root)) return null;
  visited.add(root);

  if (typeof root.querySelector === 'function') {
    try {
      const matched = root.querySelector(selector);
      const unwrapped = unwrapShadowTextControl(matched);
      if (unwrapped) return unwrapped;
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
        if (found) return found;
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
      if (fromShadow) return fromShadow;
    }
    const fromRoot = searchShadowTreeForInput(root, cleanSelector, visited);
    if (fromRoot) return fromRoot;
  }
  if (typeof document !== 'undefined' && root !== document) {
    return searchShadowTreeForInput(document, cleanSelector, visited);
  }
  return null;
}

export function clampCaretOffset(raw: number | null | undefined, length: number): number {
  const safeLen = Math.max(0, length);
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return safeLen;
  return Math.max(0, Math.min(safeLen, Math.round(raw)));
}

export function isInputElementFocused(input: EditableTextControl | null): boolean {
  if (!input || typeof document === 'undefined') return false;
  let active: Element | null = document.activeElement;
  let guard = 0;
  while (active && guard < 12) {
    if (active === input) return true;
    const sr = (active as HTMLElement & { shadowRoot?: ShadowRoot | null }).shadowRoot;
    if (!sr || !sr.activeElement || sr.activeElement === active) break;
    active = sr.activeElement;
    guard += 1;
  }
  return false;
}

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (cachedMeasureCtx !== undefined) return cachedMeasureCtx;
  try {
    if (typeof document !== 'undefined') {
      cachedMeasureCtx = document.createElement('canvas').getContext('2d');
      return cachedMeasureCtx;
    }
  } catch {
    // Ignore in jsdom/non-canvas runtimes.
  }
  cachedMeasureCtx = null;
  return null;
}

function weightedVisualUnits(text: string): number {
  let units = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      units += 2.0;
      i += 1;
    } else if (
      (code >= 0x1100 && code <= 0x11ff) ||
      (code >= 0x2e80 && code <= 0x9fff) ||
      (code >= 0xac00 && code <= 0xd7af) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe30 && code <= 0xfe6f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0x2600 && code <= 0x27bf)
    ) {
      units += 1.85;
    } else {
      units += 1.0;
    }
  }
  return units;
}

function measureTextWidthPx(input: EditableTextControl, text: string): number | null {
  if (!text) return 0;
  const ctx = getMeasureContext();
  if (!ctx || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return null;
  }
  try {
    const cs = window.getComputedStyle(input);
    const font =
      cs.font && cs.font.trim().length > 0
        ? cs.font
        : `${cs.fontWeight || '400'} ${cs.fontSize || '15px'} ${cs.fontFamily || 'sans-serif'}`;
    ctx.font = font;
    const width = ctx.measureText(text).width;
    return Number.isFinite(width) && width >= 0 ? width : null;
  } catch {
    return null;
  }
}

export function syncTextareaAutoGrow(
  input: EditableTextControl,
  minHeightPx = 44,
  maxHeightPx = 128,
): number | undefined {
  if (input.tagName.toUpperCase() !== 'TEXTAREA') return undefined;
  try {
    const textarea = input as HTMLTextAreaElement;
    if (textarea.rows !== 1) textarea.rows = 1;
    textarea.style.boxSizing = 'border-box';
    if (textarea.value.length === 0) {
      textarea.style.height = `${minHeightPx}px`;
      textarea.style.overflowY = 'hidden';
      return minHeightPx;
    }
    textarea.style.height = `${minHeightPx}px`;
    const rawHeight = textarea.scrollHeight > 0 ? textarea.scrollHeight : minHeightPx;
    const clamped = Math.max(minHeightPx, Math.min(maxHeightPx, Math.ceil(rawHeight)));
    textarea.style.height = `${clamped}px`;
    textarea.style.overflowY = rawHeight > maxHeightPx ? 'auto' : 'hidden';
    return clamped;
  } catch {
    return undefined;
  }
}

export function scrollInputCaretIntoView(input: EditableTextControl, caretEnd: number): void {
  const value = input.value;
  const len = value.length;
  const clampedEnd = clampCaretOffset(caretEnd, len);

  if (input.tagName.toUpperCase() === 'TEXTAREA') {
    try {
      if (clampedEnd >= len) {
        input.scrollTop = input.scrollHeight;
        return;
      }
      if (clampedEnd === 0) {
        input.scrollTop = 0;
        return;
      }
      const clientHeight = typeof input.clientHeight === 'number' ? input.clientHeight : 0;
      const scrollHeight = typeof input.scrollHeight === 'number' ? input.scrollHeight : 0;
      if (clientHeight <= 0 || scrollHeight <= clientHeight) return;

      const cs =
        typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
          ? window.getComputedStyle(input)
          : null;
      const fontSize = cs ? Number.parseFloat(cs.fontSize) || 15 : 15;
      const lineHeight = cs ? Number.parseFloat(cs.lineHeight) || Math.round(fontSize * 1.4) : 21;
      const padLeft = cs ? Number.parseFloat(cs.paddingLeft) || 0 : 0;
      const padRight = cs ? Number.parseFloat(cs.paddingRight) || 0 : 0;
      const contentWidth = Math.max(40, (input.clientWidth || 240) - padLeft - padRight);

      const prefixLines = value.slice(0, clampedEnd).split('\n');
      let visualLineIdx = 0;
      for (let i = 0; i < prefixLines.length; i += 1) {
        const line = prefixLines[i];
        const measuredW = measureTextWidthPx(input, line);
        const lineWidth =
          measuredW !== null ? measuredW : weightedVisualUnits(line) * (fontSize * 0.56);
        const wraps = Math.max(1, Math.ceil(Math.max(1, lineWidth) / contentWidth));
        visualLineIdx += i < prefixLines.length - 1 ? wraps : wraps - 1;
      }

      const caretTop = visualLineIdx * lineHeight;
      const caretBottom = caretTop + lineHeight;
      const currentTop = typeof input.scrollTop === 'number' ? input.scrollTop : 0;
      const edgePad = Math.min(lineHeight, Math.round(clientHeight * 0.25));
      if (caretTop < currentTop + edgePad) {
        input.scrollTop = Math.max(0, Math.round(caretTop - edgePad));
      } else if (caretBottom > currentTop + clientHeight - edgePad) {
        input.scrollTop = Math.max(0, Math.round(caretBottom - clientHeight + edgePad));
      }
    } catch {
      // Ignore readonly layout errors in tests.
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
    if (clampedEnd === 0) {
      input.scrollLeft = 0;
      return;
    }
    if (scrollWidth > clientWidth && len > 0) {
      const prefix = value.slice(0, clampedEnd);
      const measuredPrefix = measureTextWidthPx(input, prefix);
      const caretX =
        measuredPrefix !== null
          ? Math.min(scrollWidth, Math.round(measuredPrefix))
          : Math.round(
              (weightedVisualUnits(prefix) / Math.max(1, weightedVisualUnits(value))) * scrollWidth,
            );
      const currentLeft = typeof input.scrollLeft === 'number' ? input.scrollLeft : 0;
      const edgePad = Math.min(28, Math.round(clientWidth * 0.2));
      if (caretX < currentLeft + edgePad || caretX > currentLeft + clientWidth - edgePad) {
        input.scrollLeft = Math.max(
          0,
          Math.min(scrollWidth, Math.round(caretX - clientWidth * 0.65)),
        );
      }
    }
  } catch {
    // Ignore layout scroll errors in non-browser runtimes.
  }
}

export function safeFocusInput(input: EditableTextControl): void {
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

export function safeSetSelectionRange(input: EditableTextControl, start: number, end: number): void {
  try {
    if (typeof input.setSelectionRange === 'function') {
      input.setSelectionRange(start, end);
    }
  } catch {
    // Ignore unsupported input types.
  }
}

export function applyInputModeAttribute(
  input: EditableTextControl,
  inputMode: CaretInputMode,
): void {
  try {
    input.setAttribute('inputmode', inputMode);
    if ('inputMode' in input) input.inputMode = inputMode;
  } catch {
    // Ignore attribute errors.
  }
}

export function pathContainsSelector(path: EventTarget[], selectors: readonly string[]): boolean {
  for (let i = 0; i < path.length; i += 1) {
    const node = path[i];
    if (!node || typeof node !== 'object') continue;
    const el = node as Element;
    if (typeof el.matches !== 'function') continue;
    for (let j = 0; j < selectors.length; j += 1) {
      try {
        if (el.matches(selectors[j])) return true;
      } catch {
        // Ignore selector errors.
      }
    }
  }
  return false;
}

export function pathHitsOtherEditableControl(
  path: EventTarget[],
  protectedInput: EditableTextControl | null,
): boolean {
  if (pathContainsSelector(path, TRAY_SEARCH_INPUT_SELECTORS)) return true;
  for (let i = 0; i < path.length; i += 1) {
    const node = path[i];
    if (node === protectedInput) return false;
    if (isAnyEditableNode(node)) {
      if (protectedInput && node instanceof Element) {
        if (unwrapShadowTextControl(node) === protectedInput) return false;
      }
      return true;
    }
  }
  return false;
}
