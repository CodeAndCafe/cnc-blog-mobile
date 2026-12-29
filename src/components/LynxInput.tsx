import { useCallback, useEffect, useRef, useState } from '@lynx-js/react';

import {
  clampGraphemeSelection,
  readDomInputSelection,
  syncLynxInputSelection,
  syncLynxInputValueAndSelection,
  type CaretSelection,
} from '../lib/inputCaret';
import { useOptionalApp } from '../store/AppContext';
import { DEFAULT_THEME_PRESET, getPresetPaletteColors } from '../styles/themePresets';
import { NavIcon, type NavIconName } from './NavIcons';
import './LynxInput.scss';

export type LynxInputType = 'text' | 'password' | 'email' | 'number' | 'tel' | 'digit';
export type LynxInputVariant = 'default' | 'glass-pill';

export interface LynxInputProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
  type?: LynxInputType;
  variant?: LynxInputVariant;
  leadingIcon?: NavIconName;
  multiline?: boolean;
  rows?: number;
  autoGrow?: boolean;
  minRows?: number;
  maxRows?: number;
  lineHeightPx?: number;
  minHeightPx?: number;
  maxHeightPx?: number;
  charsPerLineEstimate?: number;
  disabled?: boolean;
  readonly?: boolean;
  maxLength?: number;
  confirmType?: 'send' | 'search' | 'go' | 'done' | 'next';
  clearable?: boolean;
  showPasswordToggle?: boolean;
  selection?: CaretSelection | null;
  selectionVersion?: number;
  onSelectionChange?: (selection: CaretSelection) => void;
  onCompositionChange?: (isComposing: boolean) => void;
  keepFocusedVisual?: boolean;
  onConfirm?: (value: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  error?: string;
  helperText?: string;
  id?: string;
}

let inputSequence = 0;

function estimateVisualLines(text: string, charsPerLine: number): number {
  if (!text) {
    return 1;
  }
  const safeChars = Math.max(12, Math.round(charsPerLine));
  const rawLines = text.split('\n');
  let total = 0;
  for (let i = 0; i < rawLines.length; i += 1) {
    const len = rawLines[i].length;
    total += Math.max(1, Math.ceil(len / safeChars));
  }
  return Math.max(1, total);
}

export function computeAutoGrowHeightPx(params: {
  value: string;
  minRows: number;
  maxRows: number;
  lineHeightPx: number;
  verticalPaddingPx: number;
  minHeightPx?: number;
  maxHeightPx?: number;
  charsPerLineEstimate?: number;
  domScrollHeightPx?: number | null;
}): { heightPx: number; overflowsMax: boolean } {
  const safeMinRows = Math.max(1, Math.round(params.minRows));
  const safeMaxRows = Math.max(safeMinRows, Math.round(params.maxRows));
  const lineH = Math.max(18, Math.round(params.lineHeightPx));
  const vPad = Math.max(0, Math.round(params.verticalPaddingPx));
  const minH = params.minHeightPx ?? safeMinRows * lineH + vPad;
  const maxH = params.maxHeightPx ?? safeMaxRows * lineH + vPad;

  const estimatedLines = estimateVisualLines(params.value, params.charsPerLineEstimate ?? 30);
  const clampedLines = Math.max(safeMinRows, Math.min(safeMaxRows, estimatedLines));
  const estimatedHeight = clampedLines * lineH + vPad;

  const domHeight =
    typeof params.domScrollHeightPx === 'number' &&
    Number.isFinite(params.domScrollHeightPx) &&
    params.domScrollHeightPx > 0
      ? Math.ceil(params.domScrollHeightPx)
      : 0;

  const rawHeight =
    params.value.length === 0 ? minH : Math.max(estimatedHeight, domHeight);
  const clampedHeight = Math.max(minH, Math.min(maxH, rawHeight));
  const overflowsMax = rawHeight > maxH || estimatedLines > safeMaxRows;

  return { heightPx: clampedHeight, overflowsMax };
}

function readDomTextareaScrollHeight(
  elementId: string,
  minHeightPx: number,
): number | null {
  'background only';
  try {
    if (typeof document === 'undefined') {
      return null;
    }
    const candidate = document.getElementById(elementId) as
      | (HTMLElement & { shadowRoot?: ShadowRoot | null })
      | null;
    if (!candidate) {
      return null;
    }
    const inner =
      candidate.shadowRoot?.querySelector<HTMLTextAreaElement>('textarea') ??
      (candidate.tagName === 'TEXTAREA' ? (candidate as unknown as HTMLTextAreaElement) : null);
    if (!inner || typeof inner.scrollHeight !== 'number' || inner.scrollHeight <= 0) {
      return null;
    }
    if (inner.rows !== 1) {
      inner.rows = 1;
    }
    inner.style.boxSizing = 'border-box';
    inner.style.height = `${minHeightPx}px`;
    const measured = inner.scrollHeight;
    inner.style.height = '';
    return measured > 0 ? measured : null;
  } catch {
    return null;
  }
}

function resetDomTextareaHeight(elementId: string): void {
  'background only';
  try {
    if (typeof document === 'undefined') {
      return;
    }
    const candidate = document.getElementById(elementId) as
      | (HTMLElement & { shadowRoot?: ShadowRoot | null })
      | null;
    if (!candidate) {
      return;
    }
    const inner =
      candidate.shadowRoot?.querySelector<HTMLTextAreaElement>('textarea') ??
      (candidate.tagName === 'TEXTAREA' ? (candidate as unknown as HTMLTextAreaElement) : null);
    if (!inner) {
      return;
    }
    if (inner.rows !== 1) {
      inner.rows = 1;
    }
    inner.style.boxSizing = 'border-box';
    inner.style.height = '';
    inner.style.overflowY = '';
  } catch {
    // Ignore in non-DOM worker contexts.
  }
}

function syncNativeInputValue(
  elementId: string,
  nextValue: string,
  nextSelection?: CaretSelection | null,
  forceSync = false,
): void {
  syncLynxInputValueAndSelection(elementId, nextValue, nextSelection, { forceSync });
}

export function LynxInput({
  value,
  onChange,
  label,
  placeholder = '',
  type = 'text',
  variant = 'default',
  leadingIcon,
  multiline = false,
  rows = 4,
  autoGrow = false,
  minRows,
  maxRows,
  lineHeightPx = 22,
  minHeightPx,
  maxHeightPx,
  charsPerLineEstimate = 30,
  disabled = false,
  readonly = false,
  maxLength,
  confirmType = 'done',
  clearable = false,
  showPasswordToggle = false,
  selection,
  selectionVersion,
  onSelectionChange,
  onCompositionChange,
  keepFocusedVisual = false,
  onConfirm,
  onFocus,
  onBlur,
  error,
  helperText,
  id,
}: LynxInputProps) {
  const app = useOptionalApp();
  const theme = app?.theme ?? 'dark';
  const themePreset = app?.themePreset ?? DEFAULT_THEME_PRESET;
  const [focused, setFocused] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [domScrollHeightPx, setDomScrollHeightPx] = useState<number | null>(null);
  const generatedIdRef = useRef<string>(id || `lynx-input-${++inputSequence}`);
  const lastReportedRef = useRef<string | null>(null);
  const lastSelectionVersionRef = useRef<number | undefined>(selectionVersion);
  const selectionRef = useRef<CaretSelection>({ start: value.length, end: value.length });
  const composingRef = useRef<boolean>(false);
  const pendingExternalSyncRef = useRef<{
    value: string;
    selection: CaretSelection | null;
  } | null>(null);
  const elementId = id || generatedIdRef.current;
  const effectiveMaxLength = maxLength ?? (multiline ? 20000 : 500);

  const effectiveMinRows = minRows ?? (autoGrow ? 1 : rows);
  const effectiveMaxRows = maxRows ?? (autoGrow ? Math.max(effectiveMinRows, 5) : rows);
  const verticalPaddingPx = minHeightPx !== undefined ? Math.max(0, minHeightPx - lineHeightPx) : 16;
  const autoGrowMetrics =
    multiline && autoGrow
      ? computeAutoGrowHeightPx({
          value,
          minRows: effectiveMinRows,
          maxRows: effectiveMaxRows,
          lineHeightPx,
          verticalPaddingPx,
          minHeightPx,
          maxHeightPx,
          charsPerLineEstimate,
          domScrollHeightPx,
        })
      : null;
  const textareaHeight = autoGrowMetrics
    ? autoGrowMetrics.heightPx
    : Math.max(64, rows * 22 + 16);
  const textareaOverflowsMax = Boolean(autoGrowMetrics?.overflowsMax);

  const placeholderColor = getPresetPaletteColors(themePreset, theme).placeholderInk;
  const effectiveFocused = focused || keepFocusedVisual;
  const actionIconColor = effectiveFocused ? 'var(--color-01)' : 'var(--ink-muted)';
  const isGlassPill = !multiline && variant === 'glass-pill';
  const hasLeadingIcon = !multiline && Boolean(leadingIcon);
  const leadingIconColor = effectiveFocused ? 'var(--color-01)' : 'var(--ink-muted)';

  const canClear = !multiline && clearable && !disabled && !readonly && value.length > 0;
  const canTogglePassword = !multiline && showPasswordToggle && type === 'password' && !disabled;
  const hasTrailingAction = canClear || canTogglePassword;

  // Measure DOM scrollHeight when auto-growing in WebView / browser runtimes
  const effectiveMinHeightPx = minHeightPx ?? effectiveMinRows * lineHeightPx + verticalPaddingPx;
  useEffect(() => {
    if (!multiline || !autoGrow) {
      return;
    }
    if (value.length === 0) {
      resetDomTextareaHeight(elementId);
      setDomScrollHeightPx(null);
      return;
    }
    const measured = readDomTextareaScrollHeight(elementId, effectiveMinHeightPx);
    if (measured !== null && measured !== domScrollHeightPx) {
      setDomScrollHeightPx(measured);
    }
  }, [multiline, autoGrow, elementId, value, domScrollHeightPx, effectiveMinHeightPx]);

  useEffect(() => {
    const valueChanged = value !== lastReportedRef.current;
    const selectionVersionChanged =
      selectionVersion !== undefined && selectionVersion !== lastSelectionVersionRef.current;

    if (!valueChanged && !selectionVersionChanged) {
      return;
    }

    const explicitSelection = selection
      ? clampGraphemeSelection(value, selection)
      : null;

    // Vietnamese Gboard/Telex IME stale-text fix:
    // If parent explicitly clears value to "" (e.g. on Send) while composingRef is still true,
    // NEVER skip syncing "" to the native/DOM input! Force-flush immediately and reset composing.
    const wasComposing = composingRef.current;
    const isParentClear =
      valueChanged &&
      value === '' &&
      lastReportedRef.current !== null &&
      lastReportedRef.current !== '';
    if (wasComposing && !isParentClear) {
      if (valueChanged) {
        pendingExternalSyncRef.current = {
          value,
          selection: explicitSelection,
        };
      }
      return;
    }

    if (isParentClear && wasComposing) {
      composingRef.current = false;
      onCompositionChange?.(false);
    }
    pendingExternalSyncRef.current = null;

    lastReportedRef.current = value;
    if (selectionVersion !== undefined) {
      lastSelectionVersionRef.current = selectionVersion;
    }
    if (explicitSelection) {
      selectionRef.current = explicitSelection;
    } else if (valueChanged) {
      selectionRef.current = { start: value.length, end: value.length };
    }
    if (valueChanged) {
      const needsForceCompositionClear = isParentClear && wasComposing;
      syncNativeInputValue(
        elementId,
        value,
        explicitSelection ?? (needsForceCompositionClear ? { start: 0, end: 0 } : null),
        needsForceCompositionClear,
      );
    } else if (explicitSelection) {
      syncLynxInputSelection(elementId, explicitSelection.start, explicitSelection.end);
    }
  }, [elementId, value, selection, selectionVersion, onCompositionChange]);

  const flushPendingExternalSync = useCallback(() => {
    'background only';
    const pending = pendingExternalSyncRef.current;
    if (!pending) {
      return;
    }
    pendingExternalSyncRef.current = null;
    lastReportedRef.current = pending.value;
    const targetSelection =
      pending.selection ?? { start: pending.value.length, end: pending.value.length };
    selectionRef.current = targetSelection;
    syncNativeInputValue(elementId, pending.value, targetSelection, true);
  }, [elementId]);

  const fieldClassName = isGlassPill
    ? 'lynx-input-field lynx-input-field--glass-pill'
    : 'lynx-input-field';

  const boxClassName = [
    'lynx-input-box',
    isGlassPill ? 'lynx-input-box--glass-pill' : '',
    multiline ? 'lynx-input-box--multiline' : '',
    multiline && autoGrow ? 'lynx-input-box--autogrow' : '',
    hasLeadingIcon ? 'lynx-input-box--with-leading' : '',
    hasTrailingAction ? 'lynx-input-box--with-action' : '',
    effectiveFocused ? 'lynx-input-box--focused' : '',
    error ? 'lynx-input-box--error' : '',
    disabled ? 'lynx-input-box--disabled' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const handleInput = (e: {
    detail?: {
      value?: string;
      isComposing?: boolean;
      selectionStart?: number;
      selectionEnd?: number;
      cursor?: number;
    };
  }) => {
    const prevComposing = composingRef.current;
    const isComposing = Boolean(e.detail?.isComposing);
    composingRef.current = isComposing;
    if (prevComposing !== isComposing) {
      onCompositionChange?.(isComposing);
    }
    const next = e.detail?.value ?? '';
    const rawStart =
      typeof e.detail?.selectionStart === 'number'
        ? e.detail.selectionStart
        : typeof e.detail?.cursor === 'number'
          ? e.detail.cursor
          : next.length;
    const rawEnd =
      typeof e.detail?.selectionEnd === 'number' ? e.detail.selectionEnd : rawStart;
    const nextSelection = clampGraphemeSelection(next, { start: rawStart, end: rawEnd });
    selectionRef.current = nextSelection;
    lastReportedRef.current = next;
    // Live user input (including committed IME text) supersedes any queued external sync.
    pendingExternalSyncRef.current = null;
    onChange(next);
    onSelectionChange?.(nextSelection);
  };

  const handleSelection = (e: {
    detail?: { selectionStart?: number; selectionEnd?: number };
  }) => {
    if (
      typeof e.detail?.selectionStart !== 'number' &&
      typeof e.detail?.selectionEnd !== 'number'
    ) {
      return;
    }
    const nextSelection = clampGraphemeSelection(value, {
      start: e.detail?.selectionStart ?? selectionRef.current.start,
      end: e.detail?.selectionEnd ?? e.detail?.selectionStart ?? selectionRef.current.end,
    });
    selectionRef.current = nextSelection;
    onSelectionChange?.(nextSelection);
  };

  const handleConfirm = (e: { detail?: { value?: string } }) => {
    if (composingRef.current) {
      composingRef.current = false;
      onCompositionChange?.(false);
    }
    const next = e.detail?.value ?? value;
    lastReportedRef.current = next;
    const endSelection = { start: next.length, end: next.length };
    selectionRef.current = endSelection;
    onChange(next);
    onSelectionChange?.(endSelection);
    onConfirm?.(next);
  };

  const handleFocus = () => {
    setFocused(true);
    onFocus?.();
  };

  const handleBlur = () => {
    if (composingRef.current) {
      composingRef.current = false;
      onCompositionChange?.(false);
    }
    setFocused(false);
    if (pendingExternalSyncRef.current) {
      flushPendingExternalSync();
    }
    const domSelection = keepFocusedVisual
      ? null
      : readDomInputSelection(elementId, value);
    const nextSelection = clampGraphemeSelection(value, domSelection ?? selectionRef.current);
    selectionRef.current = nextSelection;
    onSelectionChange?.(nextSelection);
    onBlur?.();
  };

  const handleClear = useCallback(() => {
    if (composingRef.current) {
      composingRef.current = false;
      onCompositionChange?.(false);
    }
    pendingExternalSyncRef.current = null;
    lastReportedRef.current = '';
    const resetSelection = { start: 0, end: 0 };
    selectionRef.current = resetSelection;
    syncNativeInputValue(elementId, '', resetSelection, true);
    onChange('');
    onSelectionChange?.(resetSelection);
  }, [elementId, onChange, onCompositionChange, onSelectionChange]);

  const handleTogglePassword = useCallback(() => {
    setPasswordVisible((prev) => !prev);
  }, []);

  const textareaType: 'text' | 'number' | 'digit' | 'tel' | 'email' =
    type === 'password' ? 'text' : type;
  const effectiveInputType: LynxInputType =
    type === 'password' && passwordVisible ? 'text' : type;

  const clearLabel = app ? app.t('common.clear') : 'Clear';
  const passwordToggleLabel = passwordVisible
    ? app
      ? app.t('pages.login.hidePassword')
      : 'Hide password'
    : app
      ? app.t('pages.login.showPassword')
      : 'Show password';

  return (
    <view className={fieldClassName}>
      {!!label && <text className="lynx-input-label">{label}</text>}

      <view className={boxClassName}>
        {hasLeadingIcon && leadingIcon && (
          <view className="lynx-input-leading-icon">
            <NavIcon name={leadingIcon} size={17} color={leadingIconColor} />
          </view>
        )}

        {multiline ? (
          <textarea
            id={elementId}
            className={
              textareaOverflowsMax
                ? 'lynx-textarea-control lynx-textarea-control--scroll'
                : 'lynx-textarea-control'
            }
            style={{
              height: `${textareaHeight}px`,
              lineHeight: `${lineHeightPx}px`,
              overflowY: textareaOverflowsMax ? 'auto' : 'hidden',
            }}
            value={value}
            default-value={value}
            placeholder={placeholder}
            placeholder-color={placeholderColor}
            type={textareaType}
            maxlength={effectiveMaxLength}
            confirm-type={confirmType}
            send-composing-input={true}
            disabled={disabled ? true : undefined}
            readonly={readonly ? true : undefined}
            bindinput={handleInput}
            bindselection={handleSelection}
            bindconfirm={handleConfirm}
            bindfocus={handleFocus}
            bindblur={handleBlur}
          />
        ) : (
          <input
            id={elementId}
            className="lynx-input-control"
            value={value}
            default-value={value}
            placeholder={placeholder}
            placeholder-color={placeholderColor}
            type={effectiveInputType}
            maxlength={effectiveMaxLength}
            confirm-type={confirmType}
            send-composing-input={true}
            disabled={disabled ? true : undefined}
            readonly={readonly ? true : undefined}
            bindinput={handleInput}
            bindselection={handleSelection}
            bindconfirm={handleConfirm}
            bindfocus={handleFocus}
            bindblur={handleBlur}
          />
        )}

        {canClear && (
          <view
            className="lynx-input-action-btn"
            accessibility-element={true}
            accessibility-label={clearLabel}
            accessibility-traits="button"
            catchtap={handleClear}
          >
            <NavIcon name="close" size={16} color={actionIconColor} />
          </view>
        )}

        {canTogglePassword && (
          <view
            className="lynx-input-action-btn"
            accessibility-element={true}
            accessibility-label={passwordToggleLabel}
            accessibility-traits="button"
            catchtap={handleTogglePassword}
          >
            <NavIcon name={passwordVisible ? 'eye-off' : 'eye'} size={18} color={actionIconColor} />
          </view>
        )}
      </view>

      {!!error && <text className="lynx-input-error">{error}</text>}
      {!error && !!helperText && <text className="lynx-input-helper">{helperText}</text>}
    </view>
  );
}
