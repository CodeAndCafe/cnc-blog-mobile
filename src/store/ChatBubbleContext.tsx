import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from '@lynx-js/react';

import { getLynxRuntime, getNativeModulesRuntime, resolveMediaUrl } from '../api/client';
import {
  DEFAULT_CHAT_BUBBLE_PREFERENCES,
  DEFAULT_NATIVE_CHAT_BUBBLE_STATUS,
  type BubblePreferenceMode,
  type ChatBubbleContextValue,
  type ChatBubblePreferences,
  type IChatConversation,
  type IChatMessage,
  type NativeChatBubbleStatus,
  type OpenNativeBubbleResult,
} from '../types/models';
import { useApp } from './AppContext';

const ChatBubbleContext = createContext<ChatBubbleContextValue | null>(null);

const BRIDGE_CALL_TIMEOUT_MS = 500;
const STORAGE_KEY = 'chatBubblePrefs';
const FALLBACK_STORAGE_KEY = 'codeandcafe_mobile_chatBubblePrefs';

interface NativeBridgeLike {
  call?: (
    name: string,
    data: Record<string, unknown>,
    callback?: (...args: unknown[]) => void,
  ) => void;
}

interface GlobalEventEmitterLike {
  addListener?: (eventName: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (eventName: string, listener: (...args: unknown[]) => void) => void;
}

function getNativeBridge(): NativeBridgeLike | null {
  try {
    const nm = getNativeModulesRuntime();
    if (nm && nm.bridge && typeof nm.bridge.call === 'function') {
      return nm.bridge;
    }
  } catch {
    // Ignore when NativeModules is unavailable
  }
  return null;
}

function getGlobalEventEmitter(): GlobalEventEmitterLike | null {
  try {
    const lynxRuntime = getLynxRuntime();
    if (!lynxRuntime) {
      return null;
    }
    if (typeof lynxRuntime.getJSModule === 'function') {
      const emitter = lynxRuntime.getJSModule('GlobalEventEmitter') as
        | GlobalEventEmitterLike
        | undefined;
      if (emitter && typeof emitter.addListener === 'function') {
        return emitter;
      }
    }
    const directEmitter = lynxRuntime.GlobalEventEmitter as GlobalEventEmitterLike | undefined;
    if (directEmitter && typeof directEmitter.addListener === 'function') {
      return directEmitter;
    }
  } catch {
    // Ignore when GlobalEventEmitter is unavailable
  }
  return null;
}

function parsePersistedPreferencesJson(rawJson: string): ChatBubblePreferences | null {
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }
    if (typeof parsed.systemBubbleEnabled === 'boolean') {
      return { systemBubbleEnabled: parsed.systemBubbleEnabled };
    }
    const nested = parsed.preferences as Record<string, unknown> | undefined;
    if (nested && typeof nested === 'object' && typeof nested.systemBubbleEnabled === 'boolean') {
      return { systemBubbleEnabled: nested.systemBubbleEnabled };
    }
    return null;
  } catch {
    return null;
  }
}

function readPersistedPreferences(): ChatBubblePreferences {
  let rawGlobalProps: Record<string, unknown> | undefined;
  try {
    rawGlobalProps = getLynxRuntime()?.__globalProps as Record<string, unknown> | undefined;
    if (
      typeof rawGlobalProps?.chatBubblePrefs === 'string' &&
      rawGlobalProps.chatBubblePrefs.trim().length > 0
    ) {
      const parsed = parsePersistedPreferencesJson(rawGlobalProps.chatBubblePrefs.trim());
      if (parsed) {
        return parsed;
      }
    }
  } catch {
    // Ignore globalProps read errors
  }

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = window.localStorage.getItem(FALLBACK_STORAGE_KEY);
      if (typeof stored === 'string' && stored.trim().length > 0) {
        const parsed = parsePersistedPreferencesJson(stored.trim());
        if (parsed) {
          return parsed;
        }
      }
    }
  } catch {
    // Ignore localStorage restrictions
  }

  if (typeof rawGlobalProps?.systemBubbleEnabled === 'boolean') {
    return { systemBubbleEnabled: rawGlobalProps.systemBubbleEnabled };
  }

  return { ...DEFAULT_CHAT_BUBBLE_PREFERENCES };
}

function persistPreferences(preferences: ChatBubblePreferences): void {
  let serialized = '';
  try {
    serialized = JSON.stringify({ systemBubbleEnabled: preferences.systemBubbleEnabled });
  } catch {
    return;
  }

  const bridge = getNativeBridge();
  if (bridge && typeof bridge.call === 'function') {
    try {
      bridge.call('storage.set', { key: STORAGE_KEY, value: serialized }, () => {});
    } catch {
      // Non-fatal if bridge storage write fails
    }
  }

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(FALLBACK_STORAGE_KEY, serialized);
    }
  } catch {
    // Ignore localStorage restrictions
  }
}

function normalizeBubblePreference(raw: unknown): BubblePreferenceMode {
  if (raw === 'all' || raw === 'selected' || raw === 'none') {
    return raw;
  }
  return 'none';
}

function readInitialNativeBubbleStatus(): NativeChatBubbleStatus {
  try {
    const raw = getLynxRuntime()?.__globalProps as Record<string, unknown> | undefined;
    if (!raw || typeof raw !== 'object') {
      return { ...DEFAULT_NATIVE_CHAT_BUBBLE_STATUS };
    }
    const bubblesSupported = Boolean(raw.bubblesSupported);
    const notificationsEnabled = Boolean(raw.notificationsEnabled);
    const bubblesAllowed =
      typeof raw.bubblesAllowed === 'boolean'
        ? raw.bubblesAllowed
        : Boolean(raw.bubblesEnabled);
    const bubblePreference =
      typeof raw.bubblePreference === 'string'
        ? normalizeBubblePreference(raw.bubblePreference)
        : bubblesAllowed
          ? 'all'
          : 'none';
    const globalBubblesEnabled =
      typeof raw.globalBubblesEnabled === 'boolean'
        ? raw.globalBubblesEnabled
        : bubblesSupported;
    const permissionGranted =
      typeof raw.permissionGranted === 'boolean'
        ? raw.permissionGranted
        : notificationsEnabled || bubblesAllowed;
    const serviceRunning = Boolean(raw.serviceRunning);
    return {
      bubblesSupported,
      notificationsEnabled,
      bubblesAllowed,
      bubblePreference,
      globalBubblesEnabled,
      permissionGranted,
      serviceRunning,
    };
  } catch {
    return { ...DEFAULT_NATIVE_CHAT_BUBBLE_STATUS };
  }
}

function parseNativeBubbleStatus(
  raw: unknown,
  fallback: NativeChatBubbleStatus,
): NativeChatBubbleStatus | null {
  let candidate = Array.isArray(raw) ? raw[0] : raw;
  if (typeof candidate === 'string') {
    const trimmed = candidate.trim();
    if (!trimmed) {
      return null;
    }
    try {
      candidate = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!candidate || typeof candidate !== 'object') {
    return null;
  }
  let record = candidate as Record<string, unknown>;
  if (record.status && typeof record.status === 'object') {
    record = record.status as Record<string, unknown>;
  }
  const hasAnyKey =
    'bubblesSupported' in record ||
    'supported' in record ||
    'notificationsEnabled' in record ||
    'bubblesAllowed' in record ||
    'bubblesEnabled' in record ||
    'bubblePreference' in record ||
    'globalBubblesEnabled' in record ||
    'permissionGranted' in record ||
    'serviceRunning' in record;
  if (!hasAnyKey) {
    return null;
  }

  const bubblesSupported =
    typeof record.bubblesSupported === 'boolean'
      ? record.bubblesSupported
      : typeof record.supported === 'boolean'
        ? record.supported
        : fallback.bubblesSupported;
  const notificationsEnabled =
    typeof record.notificationsEnabled === 'boolean'
      ? record.notificationsEnabled
      : fallback.notificationsEnabled;
  const bubblesAllowed =
    typeof record.bubblesAllowed === 'boolean'
      ? record.bubblesAllowed
      : typeof record.bubblesEnabled === 'boolean'
        ? record.bubblesEnabled
        : fallback.bubblesAllowed;
  const bubblePreference =
    typeof record.bubblePreference === 'string'
      ? normalizeBubblePreference(record.bubblePreference)
      : fallback.bubblePreference;
  const globalBubblesEnabled =
    typeof record.globalBubblesEnabled === 'boolean'
      ? record.globalBubblesEnabled
      : bubblesAllowed
        ? true
        : bubblesSupported && !fallback.bubblesSupported
          ? true
          : fallback.globalBubblesEnabled;
  const permissionGranted =
    typeof record.permissionGranted === 'boolean'
      ? record.permissionGranted
      : fallback.permissionGranted;
  const serviceRunning =
    typeof record.serviceRunning === 'boolean'
      ? record.serviceRunning
      : fallback.serviceRunning;

  return {
    bubblesSupported,
    notificationsEnabled,
    bubblesAllowed,
    bubblePreference,
    globalBubblesEnabled,
    permissionGranted,
    serviceRunning,
  };
}

function extractBridgeBoolean(raw: unknown, fallback: boolean): boolean {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value === 'boolean') {
    return value;
  }
  if (value && typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    for (const key of [
      'ok',
      'shown',
      'opened',
      'dismissed',
      'granted',
      'requested',
      'closed',
      'success',
      'launched',
      'enabled',
      'result',
    ]) {
      if (typeof rec[key] === 'boolean') {
        return rec[key] as boolean;
      }
    }
  }
  return fallback;
}

function callBridgeAsync<T>(
  name: string,
  data: Record<string, unknown>,
  parseResult: (raw: unknown) => T,
  fallback: T,
): Promise<T> {
  const bridge = getNativeBridge();
  if (!bridge || typeof bridge.call !== 'function') {
    return Promise.resolve(fallback);
  }
  return new Promise<T>((resolve) => {
    let settled = false;
    const finish = (value: T) => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    };
    const timer = setTimeout(() => {
      finish(fallback);
    }, BRIDGE_CALL_TIMEOUT_MS);

    try {
      bridge.call?.(name, data, (res: unknown) => {
        clearTimeout(timer);
        finish(parseResult(res));
      });
    } catch {
      clearTimeout(timer);
      finish(fallback);
    }
  });
}

function resolveConversationMeta(
  conv: IChatConversation | null | undefined,
  fallbackTitle: string,
): {
  title: string;
  avatarUrl: string;
  previewText: string;
  isGroup: boolean;
  unreadCount: number;
} {
  if (!conv) {
    return {
      title: fallbackTitle,
      avatarUrl: '',
      previewText: '',
      isGroup: false,
      unreadCount: 0,
    };
  }
  const isGroup = conv.kind === 'group';
  const title = isGroup
    ? conv.title || fallbackTitle
    : conv.title || conv.peerUser?.fullName || conv.peerUser?.username || fallbackTitle;
  const avatarUrl = isGroup ? '' : resolveMediaUrl(conv.peerUser?.avatarUrl || '');
  const previewText = conv.lastMessagePreview || '';
  const unreadCount =
    typeof conv.unreadCount === 'number' && Number.isFinite(conv.unreadCount) && conv.unreadCount > 0
      ? conv.unreadCount
      : 0;
  return { title, avatarUrl, previewText, isGroup, unreadCount };
}

function resolveSenderName(
  conv: IChatConversation | null | undefined,
  message: IChatMessage | null | undefined,
  fallbackTitle: string,
): string {
  const fromMsg = message?.sender?.fullName?.trim() || message?.sender?.username?.trim();
  if (fromMsg) {
    return fromMsg;
  }
  if (conv) {
    if (conv.kind === 'direct') {
      return (
        conv.peerUser?.fullName?.trim() ||
        conv.peerUser?.username?.trim() ||
        conv.title ||
        fallbackTitle
      );
    }
    if (conv.lastMessageSenderId) {
      const senderMember = conv.members.find((m) => m.id === conv.lastMessageSenderId);
      if (senderMember) {
        return (
          senderMember.fullName?.trim() ||
          senderMember.username?.trim() ||
          conv.title ||
          fallbackTitle
        );
      }
    }
    if (conv.title?.trim()) {
      return conv.title.trim();
    }
  }
  return fallbackTitle;
}

export interface ChatBubbleProviderProps {
  children: ReactNode;
}

export function ChatBubbleProvider({ children }: ChatBubbleProviderProps) {
  const { auth, isBubbleMode, chatConversations, chatMessagesByConversation, t } = useApp();

  const [preferences, setPreferencesState] = useState<ChatBubblePreferences>(() =>
    readPersistedPreferences(),
  );
  const [nativeBubbleStatus, setNativeBubbleStatus] = useState<NativeChatBubbleStatus>(() =>
    readInitialNativeBubbleStatus(),
  );

  const preferencesRef = useRef<ChatBubblePreferences>(preferences);
  preferencesRef.current = preferences;
  const nativeStatusRef = useRef<NativeChatBubbleStatus>(nativeBubbleStatus);
  nativeStatusRef.current = nativeBubbleStatus;
  const chatConversationsRef = useRef<IChatConversation[]>(chatConversations);
  chatConversationsRef.current = chatConversations;
  const chatMessagesRef = useRef<Record<string, IChatMessage[]>>(chatMessagesByConversation);
  chatMessagesRef.current = chatMessagesByConversation;
  const authRef = useRef(auth);
  authRef.current = auth;
  const lastSyncedSessionKeyRef = useRef<string | null>(null);

  const refreshNativeBubbleStatus = useCallback(async (): Promise<NativeChatBubbleStatus> => {
    const fallback = nativeStatusRef.current;
    const status = await callBridgeAsync<NativeChatBubbleStatus>(
      'chat.getBubbleStatus',
      {},
      (raw) => parseNativeBubbleStatus(raw, fallback) ?? fallback,
      fallback,
    );
    nativeStatusRef.current = status;
    setNativeBubbleStatus(status);
    return status;
  }, []);

  const setSystemBubbleEnabled = useCallback(async (enabled: boolean): Promise<boolean> => {
    const nextPrefs: ChatBubblePreferences = { systemBubbleEnabled: Boolean(enabled) };
    preferencesRef.current = nextPrefs;
    setPreferencesState(nextPrefs);
    persistPreferences(nextPrefs);

    if (nextPrefs.systemBubbleEnabled && authRef.current.isLoggedIn) {
      lastSyncedSessionKeyRef.current = `${authRef.current.userId ?? ''}:${authRef.current.token ?? 'session'}`;
    } else {
      lastSyncedSessionKeyRef.current = null;
    }

    return callBridgeAsync<boolean>(
      'chat.setSystemBubbleEnabled',
      { enabled: nextPrefs.systemBubbleEnabled },
      (raw) => {
        const parsedStatus = parseNativeBubbleStatus(raw, nativeStatusRef.current);
        if (parsedStatus) {
          nativeStatusRef.current = parsedStatus;
          setNativeBubbleStatus(parsedStatus);
        }
        const value = Array.isArray(raw) ? raw[0] : raw;
        if (value && typeof value === 'object') {
          const rec = value as Record<string, unknown>;
          if (typeof rec.ok === 'boolean') {
            return rec.ok;
          }
          if (typeof rec.enabled === 'boolean') {
            return rec.enabled === nextPrefs.systemBubbleEnabled;
          }
        }
        return extractBridgeBoolean(raw, false);
      },
      false,
    );
  }, []);

  const requestNativeNotificationPermission = useCallback(async (): Promise<boolean> => {
    return callBridgeAsync<boolean>(
      'chat.requestNotificationPermission',
      {},
      (raw) => extractBridgeBoolean(raw, false),
      false,
    );
  }, []);

  const openNativeBubbleSettings = useCallback(async (): Promise<boolean> => {
    return callBridgeAsync<boolean>(
      'chat.openBubbleSettings',
      {},
      (raw) => extractBridgeBoolean(raw, false),
      false,
    );
  }, []);

  const dismissSystemBubble = useCallback(async (conversationId: string): Promise<boolean> => {
    const cleanId = typeof conversationId === 'string' ? conversationId.trim() : '';
    if (!cleanId) {
      return false;
    }
    return callBridgeAsync<boolean>(
      'chat.dismissBubble',
      { conversationId: cleanId },
      (raw) => extractBridgeBoolean(raw, false),
      false,
    );
  }, []);

  const openConversationInMainApp = useCallback(async (conversationId: string): Promise<boolean> => {
    const cleanId = typeof conversationId === 'string' ? conversationId.trim() : '';
    if (!cleanId) {
      return false;
    }
    return callBridgeAsync<boolean>(
      'chat.openInMainApp',
      { conversationId: cleanId },
      (raw) => extractBridgeBoolean(raw, false),
      false,
    );
  }, []);

  const closeSystemBubbleWindow = useCallback(async (): Promise<boolean> => {
    return callBridgeAsync<boolean>(
      'chat.closeBubble',
      {},
      (raw) => extractBridgeBoolean(raw, false),
      false,
    );
  }, []);

  const openNativeBubble = useCallback(
    async (conversationId: string): Promise<OpenNativeBubbleResult> => {
      const cleanId = typeof conversationId === 'string' ? conversationId.trim() : '';
      if (!cleanId) {
        return 'unsupported';
      }

      // Always query fresh live Android status so we never bounce the user back to
      // Settings due to a stale cached status after returning from Android Settings.
      const status = getNativeBridge()
        ? await refreshNativeBubbleStatus()
        : nativeStatusRef.current;
      if (!status.bubblesSupported) {
        return 'unsupported';
      }

      if (!status.permissionGranted || !status.notificationsEnabled) {
        await requestNativeNotificationPermission();
        return 'needs_notification_permission';
      }

      if (!status.bubblesAllowed && status.bubblePreference === 'none') {
        await openNativeBubbleSettings();
        return 'needs_bubble_setting';
      }

      const conv = chatConversationsRef.current.find((item) => item.id === cleanId) ?? null;
      const messages = chatMessagesRef.current[cleanId] ?? [];
      const latestMessage = messages.length > 0 ? messages[messages.length - 1] : null;
      const meta = resolveConversationMeta(conv, t('chat.title'));
      const senderName = resolveSenderName(conv, latestMessage, meta.title);
      const messageText =
        latestMessage?.content?.trim() ||
        conv?.lastMessagePreview?.trim() ||
        t('chat.emptyMessages');
      const timestampMs =
        (latestMessage?.createdAt ? Date.parse(latestMessage.createdAt) : 0) ||
        (conv?.lastMessageAt ? Date.parse(conv.lastMessageAt) : 0) ||
        Date.now();

      const shown = await callBridgeAsync<boolean>(
        'chat.showBubble',
        {
          conversationId: cleanId,
          title: meta.title,
          senderName,
          messageText,
          avatarUrl: meta.avatarUrl,
          isGroup: meta.isGroup,
          autoExpand: true,
          unreadCount: meta.unreadCount,
          timestampMs,
        },
        (raw) => extractBridgeBoolean(raw, false),
        false,
      );

      if (shown) {
        return 'opened';
      }
      return status.bubblesSupported ? 'needs_bubble_setting' : 'unsupported';
    },
    [openNativeBubbleSettings, refreshNativeBubbleStatus, requestNativeNotificationPermission, t],
  );

  // Query live native status on mount & listen for GlobalEventEmitter 'bubbleStatusChanged'
  useEffect(() => {
    if (getNativeBridge()) {
      void refreshNativeBubbleStatus();
    }

    const emitter = getGlobalEventEmitter();
    if (!emitter || typeof emitter.addListener !== 'function') {
      return;
    }
    const handleBubbleStatusChanged = (...args: unknown[]) => {
      const parsed = parseNativeBubbleStatus(args[0], nativeStatusRef.current);
      if (parsed) {
        nativeStatusRef.current = parsed;
        setNativeBubbleStatus(parsed);
      }
    };
    emitter.addListener('bubbleStatusChanged', handleBubbleStatusChanged);
    return () => {
      try {
        emitter.removeListener?.('bubbleStatusChanged', handleBubbleStatusChanged);
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [refreshNativeBubbleStatus]);

  // Sync background Android Native Bubbles SSE service when user logs in and bubbles are enabled
  useEffect(() => {
    if (!auth.isLoggedIn) {
      lastSyncedSessionKeyRef.current = null;
      return;
    }
    if (
      isBubbleMode ||
      !preferences.systemBubbleEnabled ||
      !nativeBubbleStatus.bubblesSupported
    ) {
      return;
    }
    const sessionKey = `${auth.userId ?? ''}:${auth.token ?? 'session'}`;
    if (lastSyncedSessionKeyRef.current === sessionKey) {
      return;
    }
    lastSyncedSessionKeyRef.current = sessionKey;

    const bridge = getNativeBridge();
    if (bridge && typeof bridge.call === 'function') {
      try {
        bridge.call('chat.setSystemBubbleEnabled', { enabled: true }, (raw: unknown) => {
          const parsedStatus = parseNativeBubbleStatus(raw, nativeStatusRef.current);
          if (parsedStatus) {
            nativeStatusRef.current = parsedStatus;
            setNativeBubbleStatus(parsedStatus);
          }
        });
      } catch {
        // Non-fatal if background service sync fails
      }
    }
  }, [
    auth.isLoggedIn,
    auth.token,
    auth.userId,
    isBubbleMode,
    preferences.systemBubbleEnabled,
    nativeBubbleStatus.bubblesSupported,
  ]);

  const value = useMemo<ChatBubbleContextValue>(
    () => ({
      preferences,
      setSystemBubbleEnabled,
      nativeBubbleStatus,
      refreshNativeBubbleStatus,
      requestNativeNotificationPermission,
      openNativeBubbleSettings,
      openNativeBubble,
      dismissSystemBubble,
      openConversationInMainApp,
      closeSystemBubbleWindow,
    }),
    [
      preferences,
      setSystemBubbleEnabled,
      nativeBubbleStatus,
      refreshNativeBubbleStatus,
      requestNativeNotificationPermission,
      openNativeBubbleSettings,
      openNativeBubble,
      dismissSystemBubble,
      openConversationInMainApp,
      closeSystemBubbleWindow,
    ],
  );

  return <ChatBubbleContext.Provider value={value}>{children}</ChatBubbleContext.Provider>;
}

export function useOptionalChatBubble(): ChatBubbleContextValue | null {
  return useContext(ChatBubbleContext);
}

export function useChatBubble(): ChatBubbleContextValue {
  const ctx = useContext(ChatBubbleContext);
  if (!ctx) {
    throw new Error('useChatBubble must be used within a ChatBubbleProvider');
  }
  return ctx;
}
