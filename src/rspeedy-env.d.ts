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

  /**
   * Startup properties injected synchronously into `lynx.__globalProps`
   * by the Android WebView shell, Web Preview host, or native Lynx runtime.
   */
  interface GlobalProps {
    apiBaseUrl?: string;
    token?: string;
    userId?: string;
    theme?: 'dark' | 'light';
    locale?: 'en' | 'vi' | 'ja';
    platform?: 'android' | 'web-preview' | 'lynx';
    ssoSupported?: boolean;
    safeAreaTop?: number;
    safeAreaBottom?: number;
  }
}

declare global {
  interface ImportMetaEnv {
    readonly PUBLIC_API_URL?: string;
  }

  /**
   * Shared Lynx -> Host bridge contract exposed via `NativeModules.bridge`.
   */
  interface NativeBridgeCallMap {
    'storage.set': { key: 'token' | 'userId' | 'theme' | 'locale'; value: string };
    'storage.remove': { key: 'token' | 'userId' | 'theme' | 'locale' };
    'auth.openSso': { url: string };
    'nav.canGoBack': { canGoBack: boolean };
    'theme.set': { theme: 'dark' | 'light' };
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
