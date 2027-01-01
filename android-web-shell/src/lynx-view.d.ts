import type { CSSProperties, DetailedHTMLProps, HTMLAttributes, Ref } from 'react';
import type { LynxViewElement } from '@lynx-js/web-core/client';

export interface NativeAndroidBridge {
  getInitialPropsJson(): string;
  getStorage?: (key: string) => string | null;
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
  getActiveBubbleIds?: () => string;
  requestNotificationPermission?: () => boolean;
  openBubbleSettings?: () => boolean;
  setSystemBubbleEnabled?: (enabled: boolean) => boolean;
  showChatBubble?: (payloadJson: string) => boolean;
  syncBubbleMetadata?: (payloadJson: string) => boolean;
  dismissChatBubble?: (conversationId: string) => boolean;
  openConversationInMainApp?: (conversationId: string) => boolean;
  closeBubble?: () => boolean;
  getCallPermissionsStatus?: () => string;
  requestCallPermissions?: (requireCamera: boolean) => boolean;
  setCallAudioMode?: (active: boolean, speakerOn: boolean) => boolean;
  setSpeakerphone?: (enabled: boolean) => boolean;
  setKeepScreenOn?: (enabled: boolean) => boolean;
  setIncomingCallAlert?: (active: boolean) => boolean;
  openCallInMainApp?: (payloadJson: string) => boolean;
  isCallPictureInPictureSupported?: () => boolean;
  enterCallPictureInPicture?: () => boolean;
  setCallSurfaceState?: (
    isVideo: boolean,
    micEnabled: boolean,
    videoWidth: number,
    videoHeight: number,
  ) => boolean;
  checkAppUpdate?: () => boolean;
  startAppUpdate?: () => boolean;
  snoozeAppUpdate?: () => boolean;
  pickAndUploadFile?: (requestJson: string) => boolean;
  stageMediaPick?: (requestJson: string) => boolean;
  uploadStagedMedia?: (requestJson: string) => boolean;
  cancelUpload?: (requestJson: string) => boolean;
  discardStagedMedia?: (requestJson: string) => boolean;
  downloadFile?: (requestJson: string) => boolean;
  getKeyboardHeightDp?: () => number;
  getLiveKeyboardHeightDp?: () => number;
  setKeyboardSlotState?: (payloadJson: string) => boolean;
  hideKeyboard?: () => boolean | void;
  hideKeyboardKeepingFocus?: () => boolean | void;
  isKeyboardVisible?: () => boolean;
  notifyWebReady?: () => void;
  getSafeAreaInsetsJson?: () => string;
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
    __CNC_KEYBOARD_HEIGHT_DP__?: number;
    __CNC_IME_LIVE_HEIGHT_DP__?: number;
    __cncAndroidBack?: () => void;
    __cncSsoSession?: (token: string, userId: string) => void;
    __cncSafeAreaInsets?: (top: number, bottom: number) => void;
    __cncImeInsets?: (
      imeBottomDp: number,
      imeVisible: boolean,
      liveHeightDp?: number,
      animating?: boolean,
      progress?: number,
    ) => void;
    __cncOpenConversation?: (conversationId: string) => void;
    __cncCloseChatThread?: (conversationId?: string) => void;
    __cncBubbleStatusChanged?: (statusJson: string) => void;
    __cncActiveBubblesChanged?: (idsJson: string) => void;
    __cncCallPermissionsResult?: (statusJson: string) => void;
    __cncCallAction?: (payloadJson: string) => void;
    __cncAppResumed?: () => void;
    __cncPictureInPicture?: (active: boolean) => void;
    __cncCallControl?: (control: string) => void;
    __cncAppUpdate?: (updateJson: string) => void;
    __cncFileUploadResult?: (payloadJson: string) => void;
    __cncStagedMediaResult?: (payloadJson: string) => void;
    __cncUploadProgress?: (payloadJson: string) => void;
    __cncPendingSafeArea?: { safeAreaTop: number; safeAreaBottom: number } | null;
  }
}

export {};
