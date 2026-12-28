import { useCallback, useEffect, useRef, useState } from '@lynx-js/react';

import {
  clampCaretSelection,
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
  disabled?: boolean;
  readonly?: boolean;
  maxLength?: number;
  confirmType?: 'send' | 'search' | 'go' | 'done' | 'next';
  clearable?: boolean;
  showPasswordToggle?: boolean;
  selection?: CaretSelection | null;
  selectionVersion?: number;
  onSelectionChange?: (selection: CaretSelection) => void;
  keepFocusedVisual?: boolean;
  onConfirm?: (value: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  error?: string;
  helperText?: string;
  id?: string;
}

let inputSequence = 0;

function syncNativeInputValue(
  elementId: string,
  nextValue: string,
  nextSelection?: CaretSelection | null,
): void {
  syncLynxInputValueAndSelection(elementId, nextValue, nextSelection);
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
  disabled = false,
  readonly = false,
  maxLength,
  confirmType = 'done',
  clearable = false,
  showPasswordToggle = false,
  selection,
  selectionVersion,
  onSelectionChange,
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
  const generatedIdRef = useRef<string>(id || `lynx-input-${++inputSequence}`);
  const lastReportedRef = useRef<string | null>(null);
  const lastSelectionVersionRef = useRef<number | undefined>(selectionVersion);
  const selectionRef = useRef<CaretSelection>({ start: value.length, end: value.length });
  const composingRef = useRef<boolean>(false);
  const elementId = id || generatedIdRef.current;
  const effectiveMaxLength = maxLength ?? (multiline ? 20000 : 500);
  const textareaHeight = Math.max(64, rows * 22 + 16);
  const placeholderColor = getPresetPaletteColors(themePreset, theme).placeholderInk;
  const effectiveFocused = focused || keepFocusedVisual;
  const actionIconColor = effectiveFocused ? 'var(--color-01)' : 'var(--ink-muted)';
  const isGlassPill = !multiline && variant === 'glass-pill';
  const hasLeadingIcon = !multiline && Boolean(leadingIcon);
  const leadingIconColor = effectiveFocused ? 'var(--color-01)' : 'var(--ink-muted)';

  const canClear = !multiline && clearable && !disabled && !readonly && value.length > 0;
  const canTogglePassword = !multiline && showPasswordToggle && type === 'password' && !disabled;
  const hasTrailingAction = canClear || canTogglePassword;

  useEffect(() => {
    if (composingRef.current) {
      return;
    }
    const valueChanged = value !== lastReportedRef.current;
    const selectionVersionChanged =
      selectionVersion !== undefined && selectionVersion !== lastSelectionVersionRef.current;

    if (valueChanged || selectionVersionChanged) {
      lastReportedRef.current = value;
      if (selectionVersion !== undefined) {
        lastSelectionVersionRef.current = selectionVersion;
      }
      const explicitSelection = selection
        ? clampCaretSelection(selection, value.length)
        : null;
      if (explicitSelection) {
        selectionRef.current = explicitSelection;
      } else if (valueChanged) {
        selectionRef.current = { start: value.length, end: value.length };
      }
      if (valueChanged) {
        syncNativeInputValue(elementId, value, explicitSelection);
      } else if (explicitSelection) {
        syncLynxInputSelection(elementId, explicitSelection.start, explicitSelection.end);
      }
    }
  }, [elementId, value, selection, selectionVersion]);

  const fieldClassName = isGlassPill
    ? 'lynx-input-field lynx-input-field--glass-pill'
    : 'lynx-input-field';

  const boxClassName = [
    'lynx-input-box',
    isGlassPill ? 'lynx-input-box--glass-pill' : '',
    multiline ? 'lynx-input-box--multiline' : '',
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
    const isComposing = Boolean(e.detail?.isComposing);
    composingRef.current = isComposing;
    const next = e.detail?.value ?? '';
    const rawStart =
      typeof e.detail?.selectionStart === 'number'
        ? e.detail.selectionStart
        : typeof e.detail?.cursor === 'number'
          ? e.detail.cursor
          : next.length;
    const rawEnd =
      typeof e.detail?.selectionEnd === 'number' ? e.detail.selectionEnd : rawStart;
    const nextSelection = clampCaretSelection({ start: rawStart, end: rawEnd }, next.length);
    selectionRef.current = nextSelection;
    lastReportedRef.current = next;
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
    const nextSelection = clampCaretSelection(
      {
        start: e.detail?.selectionStart ?? selectionRef.current.start,
        end: e.detail?.selectionEnd ?? e.detail?.selectionStart ?? selectionRef.current.end,
      },
      value.length,
    );
    selectionRef.current = nextSelection;
    onSelectionChange?.(nextSelection);
  };

  const handleConfirm = (e: { detail?: { value?: string } }) => {
    composingRef.current = false;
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
    composingRef.current = false;
    setFocused(false);
    const domSelection = keepFocusedVisual
      ? null
      : readDomInputSelection(elementId, value);
    const nextSelection = clampCaretSelection(domSelection ?? selectionRef.current, value.length);
    selectionRef.current = nextSelection;
    onSelectionChange?.(nextSelection);
    onBlur?.();
  };

  const handleClear = useCallback(() => {
    composingRef.current = false;
    lastReportedRef.current = '';
    const resetSelection = { start: 0, end: 0 };
    selectionRef.current = resetSelection;
    syncNativeInputValue(elementId, '', resetSelection);
    onChange('');
    onSelectionChange?.(resetSelection);
  }, [elementId, onChange, onSelectionChange]);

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
            className="lynx-textarea-control"
            style={{ height: `${textareaHeight}px` }}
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
