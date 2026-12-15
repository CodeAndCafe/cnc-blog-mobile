import { useCallback, useEffect, useRef, useState } from '@lynx-js/react';

import { getLynxRuntime } from '../api/client';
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
  onConfirm?: (value: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  error?: string;
  helperText?: string;
  id?: string;
}

let inputSequence = 0;

interface SelectorQueryRuntime {
  createSelectorQuery?: () => {
    select: (selector: string) => {
      invoke: (args: { method: string; params: Record<string, unknown> }) => {
        exec: () => void;
      };
    };
  };
}

function syncNativeInputValue(elementId: string, nextValue: string): void {
  try {
    const runtime = getLynxRuntime() as SelectorQueryRuntime | undefined;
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
    // Ignore in environments where SelectorQuery is unavailable (e.g. unit tests)
  }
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
  const composingRef = useRef<boolean>(false);
  const elementId = id || generatedIdRef.current;
  const effectiveMaxLength = maxLength ?? (multiline ? 20000 : 500);
  const textareaHeight = Math.max(64, rows * 22 + 16);
  const placeholderColor = getPresetPaletteColors(themePreset, theme).placeholderInk;
  const actionIconColor = focused ? 'var(--color-01)' : 'var(--ink-muted)';
  const isGlassPill = !multiline && variant === 'glass-pill';
  const hasLeadingIcon = !multiline && Boolean(leadingIcon);
  const leadingIconColor = focused ? 'var(--color-01)' : 'var(--ink-muted)';

  const canClear = !multiline && clearable && !disabled && !readonly && value.length > 0;
  const canTogglePassword = !multiline && showPasswordToggle && type === 'password' && !disabled;
  const hasTrailingAction = canClear || canTogglePassword;

  useEffect(() => {
    if (composingRef.current) {
      return;
    }
    if (value !== lastReportedRef.current) {
      lastReportedRef.current = value;
      syncNativeInputValue(elementId, value);
    }
  }, [elementId, value]);

  const fieldClassName = isGlassPill
    ? 'lynx-input-field lynx-input-field--glass-pill'
    : 'lynx-input-field';

  const boxClassName = [
    'lynx-input-box',
    isGlassPill ? 'lynx-input-box--glass-pill' : '',
    multiline ? 'lynx-input-box--multiline' : '',
    hasLeadingIcon ? 'lynx-input-box--with-leading' : '',
    hasTrailingAction ? 'lynx-input-box--with-action' : '',
    focused ? 'lynx-input-box--focused' : '',
    error ? 'lynx-input-box--error' : '',
    disabled ? 'lynx-input-box--disabled' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const handleInput = (e: { detail?: { value?: string; isComposing?: boolean } }) => {
    const isComposing = Boolean(e.detail?.isComposing);
    composingRef.current = isComposing;
    const next = e.detail?.value ?? '';
    lastReportedRef.current = next;
    onChange(next);
  };

  const handleConfirm = (e: { detail?: { value?: string } }) => {
    composingRef.current = false;
    const next = e.detail?.value ?? value;
    lastReportedRef.current = next;
    onChange(next);
    onConfirm?.(next);
  };

  const handleFocus = () => {
    setFocused(true);
    onFocus?.();
  };

  const handleBlur = () => {
    composingRef.current = false;
    setFocused(false);
    onBlur?.();
  };

  const handleClear = useCallback(() => {
    composingRef.current = false;
    lastReportedRef.current = '';
    syncNativeInputValue(elementId, '');
    onChange('');
  }, [elementId, onChange]);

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
