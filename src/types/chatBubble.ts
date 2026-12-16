export type BubblePreferenceMode = 'all' | 'selected' | 'none';

export const MAX_ACTIVE_BUBBLES = 3;

export interface ChatBubblePreferences {
  systemBubbleEnabled: boolean;
  selectedConversationIds: string[];
}

export interface NativeChatBubbleStatus {
  bubblesSupported: boolean;
  notificationsEnabled: boolean;
  bubblesAllowed: boolean;
  bubblePreference: BubblePreferenceMode;
  globalBubblesEnabled: boolean;
  permissionGranted: boolean;
  serviceRunning: boolean;
}

export type OpenNativeBubbleResult =
  | 'opened'
  | 'needs_notification_permission'
  | 'needs_bubble_setting'
  | 'unsupported';

export interface ChatBubbleContextValue {
  preferences: ChatBubblePreferences;
  setSystemBubbleEnabled: (enabled: boolean) => Promise<boolean>;
  toggleSelectedBubbleConversation: (conversationId: string) => void;
  maxActiveBubbles: number;
  activeBubbleIds: string[];
  refreshActiveBubbleIds: () => Promise<string[]>;
  bubbleManagerOpen: boolean;
  openBubbleManager: () => void;
  closeBubbleManager: () => void;
  nativeBubbleStatus: NativeChatBubbleStatus;
  refreshNativeBubbleStatus: () => Promise<NativeChatBubbleStatus>;
  requestNativeNotificationPermission: () => Promise<boolean>;
  openNativeBubbleSettings: () => Promise<boolean>;
  openNativeBubble: (conversationId: string) => Promise<OpenNativeBubbleResult>;
  dismissSystemBubble: (conversationId: string) => Promise<boolean>;
  dismissAllSystemBubbles: () => Promise<boolean>;
  openConversationInMainApp: (conversationId: string) => Promise<boolean>;
  closeSystemBubbleWindow: () => Promise<boolean>;
}

export const DEFAULT_CHAT_BUBBLE_PREFERENCES: ChatBubblePreferences = {
  systemBubbleEnabled: true,
  selectedConversationIds: [],
};

export const DEFAULT_NATIVE_CHAT_BUBBLE_STATUS: NativeChatBubbleStatus = {
  bubblesSupported: false,
  notificationsEnabled: false,
  bubblesAllowed: false,
  bubblePreference: 'none',
  globalBubblesEnabled: false,
  permissionGranted: false,
  serviceRunning: false,
};
