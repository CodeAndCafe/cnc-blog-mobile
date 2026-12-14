import type { CSSProperties, DetailedHTMLProps, HTMLAttributes, Ref } from 'react';
import type { LynxViewElement } from '@lynx-js/web-core/client';

export interface NativeAndroidBridge {
  getInitialPropsJson(): string;
  setStorage(key: string, value: string): void;
  removeStorage(key: string): void;
  openRauthySso(url: string): void;
  setCanGoBack(canGoBack: boolean): void;
  setTheme(theme: string): void;
  setThemePreference?: (pref: string) => void;
  setThemePreset?: (preset: string) => void;
  openExternalUrl?: (url: string) => boolean;
  shareText?: (title: string, text: string, url: string) => boolean;
  copyToClipboard?: (text: string) => boolean;
  getBubbleStatus?: () => string;
  requestNotificationPermission?: () => boolean;
  openBubbleSettings?: () => boolean;
  setSystemBubbleEnabled?: (enabled: boolean) => boolean;
  showChatBubble?: (payloadJson: string) => boolean;
  dismissChatBubble?: (conversationId: string) => boolean;
  openConversationInMainApp?: (conversationId: string) => boolean;
  closeBubble?: () => boolean;
}

interface LynxViewJSXProps
  extends DetailedHTMLProps<HTMLAttributes<LynxViewElement>, LynxViewElement> {
  url?: string;
  src?: string;
  'init-data'?: string;
  'global-props'?: string;
  'transform-vw'?: string | boolean;
  'transform-vh'?: string | boolean;
  'transform-rem'?: string | boolean;
  'transform-sp'?: string | boolean;
  style?: CSSProperties;
  ref?: Ref<LynxViewElement>;
}

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'lynx-view': LynxViewJSXProps;
    }
  }
}

declare global {
  interface Window {
    AndroidBridge?: NativeAndroidBridge;
    __cncAndroidBack?: () => void;
    __cncSsoSession?: (token: string, userId: string) => void;
    __cncSafeAreaInsets?: (top: number, bottom: number) => void;
    __cncImeInsets?: (imeBottomDp: number, imeVisible: boolean) => void;
    __cncOpenConversation?: (conversationId: string) => void;
    __cncBubbleStatusChanged?: (statusJson: string) => void;
  }
}

export {};
