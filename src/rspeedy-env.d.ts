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
    /**
     * Emit live `bindinput` events during IME composition (Vietnamese Telex/VNI, Gboard, CJK).
     */
    'send-composing-input'?: boolean;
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
    /**
     * Emit live `bindinput` events during IME composition (Vietnamese Telex/VNI, Gboard, CJK).
     */
    'send-composing-input'?: boolean;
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
    themePreference?: 'system' | 'dark' | 'light';
    themePreset?:
      | 'apple-glass'
      | 'espresso-roast'
      | 'cyber-indigo'
      | 'matcha-zen'
      | 'nordic-aurora'
      | 'rose-noir'
      | 'catppuccin'
      | 'tokyo-night'
      | 'dracula'
      | 'gruvbox'
      | 'solarized'
      | 'kanagawa'
      | 'monokai-pro'
      | 'geist-mono';
    systemTheme?: 'dark' | 'light';
    locale?: 'en' | 'vi' | 'ja';
    platform?: 'android' | 'web-preview' | 'lynx';
    ssoSupported?: boolean;
    safeAreaTop?: number;
    safeAreaBottom?: number;
    imeBottom?: number;
    imeVisible?: boolean;
    chatBubblePrefs?: string;
    isBubble?: boolean;
    initialConversationId?: string | null;
    bubblesSupported?: boolean;
    notificationsEnabled?: boolean;
    bubblesAllowed?: boolean;
    bubblePreference?: 'all' | 'selected' | 'none';
    globalBubblesEnabled?: boolean;
    permissionGranted?: boolean;
    bubblesEnabled?: boolean;
    systemBubbleEnabled?: boolean;
    serviceRunning?: boolean;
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
    'storage.set': {
      key: 'token' | 'userId' | 'theme' | 'themePreset' | 'locale' | 'chatBubblePrefs';
      value: string;
    };
    'storage.remove': {
      key: 'token' | 'userId' | 'theme' | 'themePreset' | 'locale' | 'chatBubblePrefs';
    };
    'auth.openSso': { url: string };
    'browser.openUrl': { url: string };
    'share.native': { title?: string; text?: string; url?: string };
    'clipboard.write': { text: string };
    'nav.canGoBack': { canGoBack: boolean };
    'theme.set': {
      theme?: 'dark' | 'light';
      themePreference?: 'system' | 'dark' | 'light';
      themePreset?: string;
      canvasBg?: string;
    };
    'chat.getBubbleStatus': Record<string, never>;
    'chat.requestNotificationPermission': Record<string, never>;
    'chat.openBubbleSettings': Record<string, never>;
    'chat.setSystemBubbleEnabled': { enabled: boolean };
    'chat.showBubble': {
      conversationId: string;
      title: string;
      senderName: string;
      messageText: string;
      avatarUrl?: string;
      isGroup?: boolean;
      autoExpand?: boolean;
      unreadCount?: number;
      timestampMs?: number;
    };
    'chat.dismissBubble': { conversationId: string };
    'chat.openInMainApp': { conversationId: string };
    'chat.closeBubble': Record<string, never>;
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
