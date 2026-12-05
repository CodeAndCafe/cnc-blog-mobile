/// <reference types="@lynx-js/rspeedy/client" />
/// <reference types="@lynx-js/types" />

import '@lynx-js/types';

declare module '@lynx-js/types' {
  interface InputProps {
    /**
     * Controlled value attribute observed by `@lynx-js/web-elements` (`<x-input>`).
     * Combined with `default-value` and native `setValue` UI method for cross-platform sync.
     */
    value?: string;
    /**
     * Placeholder text color attribute supported by `<input>` / `<x-input>`.
     */
    'placeholder-color'?: string;
  }

  interface TextAreaProps {
    /**
     * Controlled value attribute observed by `@lynx-js/web-elements` (`<x-textarea>`).
     * Combined with `default-value` and native `setValue` UI method for cross-platform sync.
     */
    value?: string;
    /**
     * Placeholder text color attribute supported by `<textarea>` / `<x-textarea>`.
     */
    'placeholder-color'?: string;
  }
}

declare global {
  interface ImportMetaEnv {
    readonly PUBLIC_API_URL?: string;
  }
}

declare module '*.scss' {
  const styles: Record<string, string>;
  export default styles;
}

declare module '*.css' {
  const styles: Record<string, string>;
  export default styles;
}

export {};
