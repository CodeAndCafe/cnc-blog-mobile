import { useEffect, useRef, useState } from '@lynx-js/react';

import './LynxInput.scss';

export type LynxInputType = 'text' | 'password' | 'email' | 'number' | 'tel' | 'digit';

export interface LynxInputProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
  type?: LynxInputType;
  multiline?: boolean;
  rows?: number;
  disabled?: boolean;
  readonly?: boolean;
  maxLength?: number;
  confirmType?: 'send' | 'search' | 'go' | 'done' | 'next';
  onConfirm?: (value: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  error?: string;
  helperText?: string;
  id?: string;
}

let inputSequence = 0;

function syncNativeInputValue(elementId: string, nextValue: string): void {
  try {
    const g = globalThis as unknown as {
      lynx?: {
        createSelectorQuery?: () => {
          select: (selector: string) => {
            invoke: (args: { method: string; params: Record<string, unknown> }) => {
              exec: () => void;
            };
          };
        };
      };
    };
    if (typeof g.lynx?.createSelectorQuery === 'function') {
      g.lynx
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
  multiline = false,
  rows = 4,
  disabled = false,
  readonly = false,
  maxLength,
  confirmType = 'done',
  onConfirm,
  onFocus,
  onBlur,
  error,
  helperText,
  id,
}: LynxInputProps) {
  const [focused, setFocused] = useState(false);
  const generatedIdRef = useRef<string>(id || `lynx-input-${++inputSequence}`);
  const lastReportedRef = useRef<string | null>(null);
  const composingRef = useRef<boolean>(false);
  const elementId = id || generatedIdRef.current;
  const effectiveMaxLength = maxLength ?? (multiline ? 20000 : 500);
  const textareaHeight = Math.max(96, rows * 24 + 24);

  useEffect(() => {
    if (composingRef.current) {
      return;
    }
    if (value !== lastReportedRef.current) {
      lastReportedRef.current = value;
      syncNativeInputValue(elementId, value);
    }
  }, [elementId, value]);

  const boxClassName = [
    'lynx-input-box',
    multiline ? 'lynx-input-box--multiline' : '',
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

  const textareaType: 'text' | 'number' | 'digit' | 'tel' | 'email' =
    type === 'password' ? 'text' : type;

  return (
    <view className="lynx-input-field">
      {!!label && <text className="lynx-input-label">{label}</text>}

      <view className={boxClassName}>
        {multiline ? (
          <textarea
            id={elementId}
            className="lynx-textarea-control"
            style={{ height: `${textareaHeight}px` }}
            value={value}
            default-value={value}
            placeholder={placeholder}
            placeholder-color="var(--color-05)"
            type={textareaType}
            maxlength={effectiveMaxLength}
            confirm-type={confirmType}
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
            placeholder-color="var(--color-05)"
            type={type}
            maxlength={effectiveMaxLength}
            confirm-type={confirmType}
            disabled={disabled ? true : undefined}
            readonly={readonly ? true : undefined}
            bindinput={handleInput}
            bindconfirm={handleConfirm}
            bindfocus={handleFocus}
            bindblur={handleBlur}
          />
        )}
      </view>

      {!!error && <text className="lynx-input-error">{error}</text>}
      {!error && !!helperText && <text className="lynx-input-helper">{helperText}</text>}
    </view>
  );
}
