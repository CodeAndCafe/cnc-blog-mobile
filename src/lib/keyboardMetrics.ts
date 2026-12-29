import { getLynxRuntime, getNativeModulesRuntime } from '../api/client';
import { setInputCaretMode } from './inputCaret';
import {
  getNativeStorageItem,
  hydrateNativeStorageKey,
  setNativeStorageItem,
} from './nativeStorage';

export const KEYBOARD_HEIGHT_STORAGE_KEY = 'cnc_mobile_keyboard_height_dp';
export const KEYBOARD_METRICS_EVENT = 'cnc-keyboard-metrics';
export const KEYBOARD_HEIGHT_CSS_VAR = '--cnc-keyboard-height';

export const DEFAULT_KEYBOARD_HEIGHT_PX = 300;
export const MIN_TRAY_HEIGHT_PX = 240;
export const MAX_TRAY_HEIGHT_PX = 420;
export const MAX_VIEWPORT_FRACTION = 0.5;
export const MIN_MEASURED_KEYBOARD_HEIGHT_PX = 120;
export const MAX_MEASURED_KEYBOARD_HEIGHT_PX = 520;
export const VIEWPORT_WIDTH_RESET_THRESHOLD_PX = 40;

export interface KeyboardMetricsDetail {
  heightDp: number;
  liveHeightDp?: number;
  visible: boolean;
  animating?: boolean;
  progress?: number;
  measured: boolean;
  viewportHeight?: number;
  viewportWidth?: number;
}

export interface HostKeyboardSlotStatePayload {
  state: 'idle' | 'keyboard' | 'tray_emoji' | 'tray_sticker' | 'tray_search' | 'composing';
  trayHeightDp: number;
  bottomSlotHeightDp: number;
}

export interface HostChatSurfaceStatePayload {
  inChatThread: boolean;
  trayOpen: boolean;
}

interface AndroidKeyboardBridgeLike {
  getKeyboardHeightDp?: () => number;
  hideKeyboard?: () => boolean | void;
  hideKeyboardKeepingFocus?: () => boolean | void;
  isKeyboardVisible?: () => boolean;
}

interface KeyboardWindowLike {
  AndroidBridge?: AndroidKeyboardBridgeLike;
  __CNC_KEYBOARD_HEIGHT_DP__?: number;
  innerHeight?: number;
  localStorage?: Storage;
  getComputedStyle?: (el: Element) => CSSStyleDeclaration;
  visualViewport?: {
    height?: number;
  };
}

function parseNonNegativePx(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return Math.round(raw);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) {
      return null;
    }
    const parsed = Number.parseFloat(trimmed.replace(/px$/i, ''));
    if (Number.isFinite(parsed) && parsed >= 0) {
      return Math.round(parsed);
    }
  }
  return null;
}

function parsePositivePx(raw: unknown): number | null {
  const val = parseNonNegativePx(raw);
  return val !== null && val > 0 ? val : null;
}

export function normalizeMeasuredKeyboardHeight(raw: unknown): number | null {
  const parsed = parsePositivePx(raw);
  if (parsed === null || parsed < MIN_MEASURED_KEYBOARD_HEIGHT_PX) {
    return null;
  }
  return Math.min(MAX_MEASURED_KEYBOARD_HEIGHT_PX, parsed);
}

export function clampKeyboardTrayHeight(
  rawHeightPx: number | null | undefined,
  viewportHeightPx?: number | null,
): number {
  const candidate =
    typeof rawHeightPx === 'number' && Number.isFinite(rawHeightPx) && rawHeightPx > 0
      ? Math.round(rawHeightPx)
      : DEFAULT_KEYBOARD_HEIGHT_PX;

  const hasViewport =
    typeof viewportHeightPx === 'number' &&
    Number.isFinite(viewportHeightPx) &&
    viewportHeightPx > 0;
  const maxByViewport = hasViewport
    ? Math.max(180, Math.floor(viewportHeightPx * MAX_VIEWPORT_FRACTION))
    : MAX_TRAY_HEIGHT_PX;
  const safeMax = Math.min(MAX_TRAY_HEIGHT_PX, maxByViewport);
  const safeMin = Math.min(MIN_TRAY_HEIGHT_PX, safeMax);

  return Math.max(safeMin, Math.min(safeMax, candidate));
}

export function readPersistedKeyboardHeight(): number | null {
  'background only';
  const saved = getNativeStorageItem(KEYBOARD_HEIGHT_STORAGE_KEY);
  return normalizeMeasuredKeyboardHeight(saved);
}

export function persistKeyboardHeight(heightPx: number): number | null {
  'background only';
  const normalized = normalizeMeasuredKeyboardHeight(heightPx);
  if (normalized === null) {
    return null;
  }
  setNativeStorageItem(KEYBOARD_HEIGHT_STORAGE_KEY, String(normalized));
  return normalized;
}

export async function hydratePersistedKeyboardHeight(): Promise<number | null> {
  'background only';
  const raw = await hydrateNativeStorageKey(KEYBOARD_HEIGHT_STORAGE_KEY);
  return normalizeMeasuredKeyboardHeight(raw);
}

export function readCssVarKeyboardHeight(): number | null {
  'background only';
  try {
    if (typeof document === 'undefined' || !document.documentElement) {
      return null;
    }
    const inlineVal = document.documentElement.style?.getPropertyValue(KEYBOARD_HEIGHT_CSS_VAR);
    const fromInline = normalizeMeasuredKeyboardHeight(inlineVal);
    if (fromInline !== null) {
      return fromInline;
    }
    const win =
      typeof window !== 'undefined' ? (window as unknown as KeyboardWindowLike) : undefined;
    if (win && typeof win.getComputedStyle === 'function') {
      const computed = win
        .getComputedStyle(document.documentElement)
        .getPropertyValue(KEYBOARD_HEIGHT_CSS_VAR);
      return normalizeMeasuredKeyboardHeight(computed);
    }
  } catch {
    // Ignore in non-DOM worker contexts.
  }
  return null;
}

export function readInitialKeyboardMetrics(): KeyboardMetricsDetail {
  if (typeof __MAIN_THREAD__ !== 'undefined' && __MAIN_THREAD__) {
    return { heightDp: 0, liveHeightDp: 0, visible: false, measured: false };
  }
  const win =
    typeof window !== 'undefined' ? (window as unknown as KeyboardWindowLike) : undefined;

  let nativeHeight: number | null = null;
  let visible = false;

  try {
    const bridge = win?.AndroidBridge;
    if (bridge && typeof bridge.getKeyboardHeightDp === 'function') {
      nativeHeight = normalizeMeasuredKeyboardHeight(bridge.getKeyboardHeightDp());
    }
    if (bridge && typeof bridge.isKeyboardVisible === 'function') {
      visible = Boolean(bridge.isKeyboardVisible());
    }
  } catch {
    // Ignore bridge lookup errors.
  }

  const fromWindowGlobal = normalizeMeasuredKeyboardHeight(win?.__CNC_KEYBOARD_HEIGHT_DP__);
  const fromCssVar = readCssVarKeyboardHeight();

  let fromGlobalProps: number | null = null;
  let propsVisible = false;
  try {
    const gp = getLynxRuntime()?.__globalProps as
      | { keyboardHeightDp?: unknown; keyboardVisible?: unknown }
      | undefined;
    fromGlobalProps = normalizeMeasuredKeyboardHeight(gp?.keyboardHeightDp);
    propsVisible = Boolean(gp?.keyboardVisible);
  } catch {
    // Ignore runtime lookup errors.
  }

  const fromStorage = readPersistedKeyboardHeight();

  const resolved =
    nativeHeight ?? fromWindowGlobal ?? fromCssVar ?? fromGlobalProps ?? fromStorage ?? 0;
  const effectiveVisible = visible || propsVisible;

  return {
    heightDp: resolved,
    liveHeightDp: effectiveVisible ? resolved : 0,
    visible: effectiveVisible,
    measured: resolved > 0,
  };
}

export function parseKeyboardMetricsPayload(raw: unknown): KeyboardMetricsDetail | null {
  'background only';
  const first = Array.isArray(raw) ? raw[0] : raw;
  if (!first || typeof first !== 'object') {
    return null;
  }
  const rec = first as Record<string, unknown>;
  const rawHeight = rec.heightDp ?? rec.height ?? 0;
  const normalized = normalizeMeasuredKeyboardHeight(rawHeight) ?? 0;
  const visible = Boolean(rec.visible);
  const measured = typeof rec.measured === 'boolean' ? rec.measured : normalized > 0;
  const parsedLive = parseNonNegativePx(rec.liveHeightDp ?? rec.imeBottom ?? rec.imeBottomDp);
  const liveHeightDp =
    parsedLive !== null ? Math.min(MAX_MEASURED_KEYBOARD_HEIGHT_PX, parsedLive) : undefined;
  const animating = typeof rec.animating === 'boolean' ? rec.animating : undefined;
  const progress =
    typeof rec.progress === 'number' && Number.isFinite(rec.progress)
      ? Math.max(0, Math.min(1, rec.progress))
      : undefined;
  const viewportHeight = parsePositivePx(rec.viewportHeight) ?? undefined;
  const viewportWidth = parsePositivePx(rec.viewportWidth) ?? undefined;
  return {
    heightDp: normalized,
    ...(liveHeightDp !== undefined ? { liveHeightDp } : {}),
    visible,
    ...(animating !== undefined ? { animating } : {}),
    ...(progress !== undefined ? { progress } : {}),
    measured,
    ...(viewportHeight ? { viewportHeight } : {}),
    ...(viewportWidth ? { viewportWidth } : {}),
  };
}

function isEditableDomNode(node: unknown): boolean {
  'background only';
  if (!node || typeof node !== 'object') {
    return false;
  }
  const el = node as {
    tagName?: unknown;
    isContentEditable?: unknown;
    getAttribute?: (name: string) => string | null;
    shadowRoot?: { activeElement?: unknown } | null;
  };
  if (el.shadowRoot?.activeElement && isEditableDomNode(el.shadowRoot.activeElement)) {
    return true;
  }
  try {
    const inputMode = el.getAttribute?.('inputmode');
    if (typeof inputMode === 'string' && inputMode.trim().toLowerCase() === 'none') {
      return false;
    }
  } catch {
    // Ignore attribute lookup errors.
  }
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'X-INPUT' || tag === 'X-TEXTAREA') {
    return true;
  }
  if (el.isContentEditable === true) {
    return true;
  }
  try {
    const ce = el.getAttribute?.('contenteditable');
    if (ce !== null && ce !== undefined && ce !== 'false') {
      return true;
    }
  } catch {
    // Ignore attribute lookup errors.
  }
  return false;
}

export function isEditableElementFocused(): boolean {
  'background only';
  try {
    if (typeof document === 'undefined') {
      return false;
    }
    if (isEditableDomNode(document.activeElement)) {
      return true;
    }
    if (typeof document.querySelectorAll === 'function') {
      const lynxViews = document.querySelectorAll('lynx-view');
      for (let i = 0; i < lynxViews.length; i += 1) {
        const sr = (lynxViews[i] as HTMLElement & { shadowRoot?: ShadowRoot | null }).shadowRoot;
        if (sr && isEditableDomNode(sr.activeElement)) {
          return true;
        }
      }
    }
  } catch {
    // Ignore in worker-only runtimes.
  }
  return false;
}

export interface DismissSoftKeyboardOptions {
  keepCaretFocus?: boolean;
  value?: string;
  selectionStart?: number;
  selectionEnd?: number;
}

export function dismissSoftKeyboard(
  inputSelector = '#chat-message-input',
  options?: DismissSoftKeyboardOptions,
): void {
  'background only';
  const keepCaretFocus = Boolean(options?.keepCaretFocus);

  // 0. If keeping live caret focus (e.g. inline composer emoji tray), switch inputmode="none"
  //    BEFORE blurring so Chromium / Android WebView suppresses the soft IME on refocus.
  if (keepCaretFocus) {
    setInputCaretMode({
      selector: inputSelector,
      inputMode: 'none',
      keepFocus: true,
      dismissSoftKeyboard: false,
      ...(typeof options?.value === 'string' ? { value: options.value } : {}),
      ...(typeof options?.selectionStart === 'number'
        ? { selectionStart: options.selectionStart }
        : {}),
      ...(typeof options?.selectionEnd === 'number'
        ? { selectionEnd: options.selectionEnd }
        : {}),
    });
  }

  const nm = getNativeModulesRuntime();
  const hasHostBridge = Boolean(nm?.bridge && typeof nm.bridge.call === 'function');

  // 1. Blur input inside Lynx via SelectorQuery if supported.
  //    When keepCaretFocus is true and host bridge is present, keyboard.hide performs
  //    a guarded blur -> hide IME -> refocus atomically without racing an unguarded blur.
  if (!keepCaretFocus || !hasHostBridge) {
    try {
      const lynxRuntime = getLynxRuntime() as
        | {
            createSelectorQuery?: () => {
              select: (selector: string) => {
                invoke: (args: { method: string; params?: Record<string, unknown> }) => {
                  exec: () => void;
                };
              };
            };
          }
        | undefined;
      if (typeof lynxRuntime?.createSelectorQuery === 'function') {
        lynxRuntime
          .createSelectorQuery()
          .select(inputSelector)
          .invoke({ method: 'blur', params: {} })
          .exec();
      }
    } catch {
      // Ignore when SelectorQuery blur is unsupported.
    }
  }

  // 2. Blur active DOM element when running in DOM / jsdom runtime
  if (!keepCaretFocus) {
    try {
      if (typeof document !== 'undefined') {
        const activeEl = document.activeElement as { blur?: () => void } | null;
        if (activeEl && typeof activeEl.blur === 'function') {
          activeEl.blur();
        }
        const targetEl = document.querySelector(inputSelector) as { blur?: () => void } | null;
        if (targetEl && typeof targetEl.blur === 'function') {
          targetEl.blur();
        }
      }
    } catch {
      // Ignore in non-DOM worker contexts.
    }
  }

  // 3. Call native AndroidBridge directly if available on window
  try {
    const win =
      typeof window !== 'undefined' ? (window as unknown as KeyboardWindowLike) : undefined;
    if (keepCaretFocus && typeof win?.AndroidBridge?.hideKeyboardKeepingFocus === 'function') {
      win.AndroidBridge.hideKeyboardKeepingFocus();
    } else {
      win?.AndroidBridge?.hideKeyboard?.();
    }
  } catch {
    // Ignore bridge errors.
  }

  // 4. Notify host shell (android-web-shell / web-preview) so it calls AndroidBridge
  //    and either blurs or preserves live inputmode="none" caret inside <lynx-view> shadowRoot.
  try {
    if (hasHostBridge && nm?.bridge?.call) {
      nm.bridge.call(
        'keyboard.hide',
        {
          selector: inputSelector,
          ...(keepCaretFocus ? { keepCaretFocus: true } : {}),
          ...(typeof options?.value === 'string' ? { value: options.value } : {}),
          ...(typeof options?.selectionStart === 'number'
            ? { selectionStart: options.selectionStart }
            : {}),
          ...(typeof options?.selectionEnd === 'number'
            ? { selectionEnd: options.selectionEnd }
            : {}),
        },
        () => {},
      );
    }
  } catch {
    // Ignore when NativeModules bridge is unavailable.
  }
}

export function requestHostKeyboardMetrics(
  onResult: (metrics: KeyboardMetricsDetail) => void,
): void {
  'background only';
  try {
    const nm = getNativeModulesRuntime();
    if (nm?.bridge && typeof nm.bridge.call === 'function') {
      nm.bridge.call('keyboard.getMetrics', {}, (res: unknown) => {
        const parsed = parseKeyboardMetricsPayload(res);
        if (parsed) {
          onResult(parsed);
        }
      });
    }
  } catch {
    // Ignore when NativeModules bridge is unavailable.
  }
}

export function notifyHostKeyboardSlotState(payload: HostKeyboardSlotStatePayload): void {
  'background only';
  try {
    const nm = getNativeModulesRuntime();
    if (nm?.bridge && typeof nm.bridge.call === 'function') {
      nm.bridge.call(
        'keyboard.setSlotState',
        {
          state: payload.state,
          trayHeightDp: Math.max(0, Math.round(payload.trayHeightDp)),
          bottomSlotHeightDp: Math.max(0, Math.round(payload.bottomSlotHeightDp)),
        },
        () => {},
      );
    }
  } catch {
    // Ignore when NativeModules bridge is unavailable.
  }
}

export function notifyHostChatSurfaceState(payload: HostChatSurfaceStatePayload): void {
  'background only';
  try {
    const nm = getNativeModulesRuntime();
    if (nm?.bridge && typeof nm.bridge.call === 'function') {
      nm.bridge.call(
        'chat.setSurfaceState',
        {
          inChatThread: Boolean(payload.inChatThread),
          trayOpen: Boolean(payload.trayOpen),
        },
        () => {},
      );
    }
  } catch {
    // Ignore when NativeModules bridge is unavailable.
  }
}
