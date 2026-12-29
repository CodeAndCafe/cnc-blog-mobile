import type { LynxViewElement } from '@lynx-js/web-core/client';
import {
  KEYBOARD_HEIGHT_STORAGE_KEY,
  MAX_MEASURED_KEYBOARD_DP,
  MIN_MEASURED_KEYBOARD_DP,
  type ExtendedAndroidBridge,
  type KeyboardMetricsSnapshot,
} from './shellTypes';

export function normalizeMeasuredKeyboardDp(raw: unknown): number {
  let num = 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    num = Math.round(raw);
  } else if (typeof raw === 'string') {
    const parsed = Number.parseFloat(raw.trim().replace(/px$/i, ''));
    if (Number.isFinite(parsed)) {
      num = Math.round(parsed);
    }
  }
  if (num < MIN_MEASURED_KEYBOARD_DP) return 0;
  return Math.min(MAX_MEASURED_KEYBOARD_DP, num);
}

export function readStoredKeyboardHeightDp(): number {
  try {
    return normalizeMeasuredKeyboardDp(window.localStorage.getItem(KEYBOARD_HEIGHT_STORAGE_KEY));
  } catch {
    return 0;
  }
}

export function persistStoredKeyboardHeightDp(heightDp: number): number {
  const normalized = normalizeMeasuredKeyboardDp(heightDp);
  if (normalized > 0) {
    try {
      window.localStorage.setItem(KEYBOARD_HEIGHT_STORAGE_KEY, String(normalized));
    } catch {
      // Ignore WebView storage restrictions.
    }
  }
  return normalized;
}

export function readEffectiveKeyboardMetrics(
  bridge?: ExtendedAndroidBridge,
  rawInitial?: Record<string, unknown>,
  skipBridgeWhenRawPresent = false,
): KeyboardMetricsSnapshot {
  const hasRawKeyboardMetrics =
    skipBridgeWhenRawPresent &&
    rawInitial !== undefined &&
    typeof rawInitial.keyboardHeightDp === 'number' &&
    typeof rawInitial.keyboardVisible === 'boolean';

  let fromBridge = 0;
  let liveFromBridge = 0;
  let visible = false;
  if (!hasRawKeyboardMetrics) {
    try {
      if (bridge && typeof bridge.getKeyboardHeightDp === 'function') {
        fromBridge = normalizeMeasuredKeyboardDp(bridge.getKeyboardHeightDp());
      }
      if (bridge && typeof bridge.getLiveKeyboardHeightDp === 'function') {
        const rawLive = bridge.getLiveKeyboardHeightDp();
        if (typeof rawLive === 'number' && Number.isFinite(rawLive) && rawLive > 0) {
          liveFromBridge = Math.min(MAX_MEASURED_KEYBOARD_DP, Math.round(rawLive));
        }
      }
      if (bridge && typeof bridge.isKeyboardVisible === 'function') {
        visible = Boolean(bridge.isKeyboardVisible());
      }
    } catch {
      // Ignore bridge read errors.
    }
  }

  const fromGlobal = normalizeMeasuredKeyboardDp(window.__CNC_KEYBOARD_HEIGHT_DP__);
  let fromCss = 0;
  try {
    fromCss = normalizeMeasuredKeyboardDp(
      document.documentElement.style.getPropertyValue('--cnc-keyboard-height'),
    );
  } catch {
    fromCss = 0;
  }
  const fromProps = normalizeMeasuredKeyboardDp(rawInitial?.keyboardHeightDp);
  const fromStorage = readStoredKeyboardHeightDp();
  const heightDp = fromBridge || fromGlobal || fromCss || fromProps || fromStorage;
  const propsVisible = Boolean(rawInitial?.keyboardVisible);
  const effectiveVisible = visible || propsVisible;
  const liveFromGlobal =
    typeof window.__CNC_IME_LIVE_HEIGHT_DP__ === 'number' &&
    Number.isFinite(window.__CNC_IME_LIVE_HEIGHT_DP__) &&
    window.__CNC_IME_LIVE_HEIGHT_DP__ > 0
      ? Math.min(MAX_MEASURED_KEYBOARD_DP, Math.round(window.__CNC_IME_LIVE_HEIGHT_DP__))
      : 0;
  const liveHeightDp = effectiveVisible ? liveFromBridge || liveFromGlobal || heightDp : 0;

  return {
    heightDp,
    liveHeightDp,
    visible: effectiveVisible,
    animating: false,
    progress: effectiveVisible ? 1 : 0,
    measured: heightDp > 0,
  };
}

export function computeBottomSlotHeightDp(
  liveImeHeightDp: number,
  trayHeightDp: number,
  trayOpen: boolean,
): { slotHeightDp: number; extraTrayHeightDp: number } {
  const safeLive =
    typeof liveImeHeightDp === 'number' && Number.isFinite(liveImeHeightDp) && liveImeHeightDp > 0
      ? Math.round(liveImeHeightDp)
      : 0;
  const safeTray =
    trayOpen && typeof trayHeightDp === 'number' && Number.isFinite(trayHeightDp) && trayHeightDp > 0
      ? Math.round(trayHeightDp)
      : 0;
  const slotHeightDp = Math.max(safeLive, safeTray);
  return {
    slotHeightDp,
    extraTrayHeightDp: Math.max(0, slotHeightDp - safeLive),
  };
}

export function syncKeyboardCssAndGlobal(heightDp: number, liveHeightDp?: number): void {
  const normalized = normalizeMeasuredKeyboardDp(heightDp);
  try {
    window.__CNC_KEYBOARD_HEIGHT_DP__ = normalized;
    if (normalized > 0) {
      document.documentElement.style.setProperty('--cnc-keyboard-height', `${normalized}px`);
    } else {
      document.documentElement.style.removeProperty('--cnc-keyboard-height');
    }
    if (typeof liveHeightDp === 'number' && Number.isFinite(liveHeightDp)) {
      const safeLive = Math.max(0, Math.min(MAX_MEASURED_KEYBOARD_DP, Math.round(liveHeightDp)));
      window.__CNC_IME_LIVE_HEIGHT_DP__ = safeLive;
      document.documentElement.style.setProperty('--cnc-ime-live-height', `${safeLive}px`);
    }
  } catch {
    // Ignore DOM errors.
  }
}

export function isEditableDomNode(node: unknown): boolean {
  if (!node || typeof node !== 'object') return false;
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
    // Ignore attribute errors.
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
    // Ignore attribute errors.
  }
  return false;
}

export function isEditableElementFocused(lynxView: LynxViewElement | null): boolean {
  try {
    if (isEditableDomNode(lynxView?.shadowRoot?.activeElement)) {
      return true;
    }
    if (isEditableDomNode(document.activeElement)) {
      return true;
    }
  } catch {
    // Ignore focus lookup errors.
  }
  return false;
}

export function blurFocusedElements(lynxView: LynxViewElement | null): void {
  try {
    const srActive = lynxView?.shadowRoot?.activeElement as { blur?: () => void } | null | undefined;
    if (srActive && typeof srActive.blur === 'function') {
      srActive.blur();
    }
  } catch {
    // Ignore shadowRoot blur errors.
  }
  try {
    const active = document.activeElement as { blur?: () => void } | null;
    if (active && typeof active.blur === 'function') {
      active.blur();
    }
  } catch {
    // Ignore document blur errors.
  }
}

export function measureHostViewportHeight(el: LynxViewElement): number {
  const elHeight = el.clientHeight > 0 ? el.clientHeight : 0;
  const vvHeight =
    typeof window.visualViewport?.height === 'number' &&
    Number.isFinite(window.visualViewport.height) &&
    window.visualViewport.height > 0
      ? window.visualViewport.height
      : 0;
  const winHeight =
    typeof window.innerHeight === 'number' &&
    Number.isFinite(window.innerHeight) &&
    window.innerHeight > 0
      ? window.innerHeight
      : 0;
  if (elHeight > 0 && vvHeight > 0) {
    return Math.round(Math.min(elHeight, vvHeight));
  }
  return Math.round(elHeight || vvHeight || winHeight);
}

export function measureHostViewportWidth(el: LynxViewElement, preferElement = false): number {
  const elWidth = el.clientWidth > 0 ? el.clientWidth : 0;
  const vvWidth =
    typeof window.visualViewport?.width === 'number' &&
    Number.isFinite(window.visualViewport.width) &&
    window.visualViewport.width > 0
      ? window.visualViewport.width
      : 0;
  const winWidth =
    typeof window.innerWidth === 'number' &&
    Number.isFinite(window.innerWidth) &&
    window.innerWidth > 0
      ? window.innerWidth
      : 0;
  return Math.round(preferElement ? elWidth || vvWidth || winWidth : vvWidth || elWidth || winWidth);
}
