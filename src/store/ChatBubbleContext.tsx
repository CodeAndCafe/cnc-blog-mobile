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

import {
  MAX_ACTIVE_BUBBLES,
  type ChatBubbleContextValue,
  type ChatBubblePreferences,
  type IChatConversation,
  type IChatMessage,
  type NativeChatBubbleStatus,
  type OpenNativeBubbleResult,
} from '../types/models';
import { useAuth, useChatStore, useNavigation, useThemeLocale } from './AppContext';
import {
  callBridgeAsync,
  createMainThreadChatBubbleContext,
  extractBridgeBoolean,
  getGlobalEventEmitter,
  getNativeBridge,
  parseActiveBubbleIdsPayload,
  parseNativeBubbleStatus,
  persistPreferences,
  readInitialActiveBubbleIds,
  readInitialNativeBubbleStatus,
  readPersistedPreferences,
  resolveConversationMeta,
  resolveSenderName,
  sortConversationsForBubblePicker,
} from './chatBubble/helpers';

export { parseActiveBubbleIdsPayload, sortConversationsForBubblePicker };
export type { ChatBubbleContextValue };

const ChatBubbleContext = createContext<ChatBubbleContextValue | null>(null);

export interface ChatBubbleProviderProps {
  children: ReactNode;
}

export function ChatBubbleProvider({ children }: ChatBubbleProviderProps) {
  if (__MAIN_THREAD__) {
    return (
      <ChatBubbleContext.Provider value={createMainThreadChatBubbleContext()}>
        {children}
      </ChatBubbleContext.Provider>
    );
  }

  const auth = useAuth();
  const { t } = useThemeLocale();
  const { isBubbleMode } = useNavigation();
  const { chatConversations, chatMessagesByConversation } = useChatStore();

  const [preferences, setPreferencesState] = useState<ChatBubblePreferences>(() =>
    readPersistedPreferences(),
  );
  const [nativeBubbleStatus, setNativeBubbleStatus] = useState<NativeChatBubbleStatus>(() =>
    readInitialNativeBubbleStatus(),
  );
  const [activeBubbleIds, setActiveBubbleIds] = useState<string[]>(() =>
    readInitialActiveBubbleIds(),
  );
  const [bubbleManagerOpen, setBubbleManagerOpen] = useState<boolean>(false);

  const preferencesRef = useRef<ChatBubblePreferences>(preferences);
  preferencesRef.current = preferences;
  const nativeStatusRef = useRef<NativeChatBubbleStatus>(nativeBubbleStatus);
  nativeStatusRef.current = nativeBubbleStatus;
  const activeBubbleIdsRef = useRef<string[]>(activeBubbleIds);
  activeBubbleIdsRef.current = activeBubbleIds;
  const lastSyncedBubbleMetaRef = useRef<Map<string, string>>(new Map());
  const chatConversationsRef = useRef<IChatConversation[]>(chatConversations);
  chatConversationsRef.current = chatConversations;
  const chatMessagesRef = useRef<Record<string, IChatMessage[]>>(chatMessagesByConversation);
  chatMessagesRef.current = chatMessagesByConversation;
  const authRef = useRef(auth);
  authRef.current = auth;
  const lastSyncedSessionKeyRef = useRef<string | null>(null);

  const openBubbleManager = useCallback(() => {
    setBubbleManagerOpen(true);
  }, []);

  const closeBubbleManager = useCallback(() => {
    setBubbleManagerOpen(false);
  }, []);

  const refreshActiveBubbleIds = useCallback(async (): Promise<string[]> => {
    const fallback = activeBubbleIdsRef.current;
    const nextIds = await callBridgeAsync<string[]>(
      'chat.getActiveBubbleIds',
      {},
      (raw) => parseActiveBubbleIdsPayload(raw) ?? fallback,
      fallback,
    );
    activeBubbleIdsRef.current = nextIds;
    setActiveBubbleIds(nextIds);
    return nextIds;
  }, []);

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
    const nextPrefs: ChatBubblePreferences = {
      systemBubbleEnabled: Boolean(enabled),
      selectedConversationIds: [...preferencesRef.current.selectedConversationIds],
    };
    preferencesRef.current = nextPrefs;
    setPreferencesState(nextPrefs);
    persistPreferences(nextPrefs);

    if (nextPrefs.systemBubbleEnabled && authRef.current.isLoggedIn) {
      lastSyncedSessionKeyRef.current = `${authRef.current.userId ?? ''}:${authRef.current.token ?? 'session'}`;
    } else {
      lastSyncedSessionKeyRef.current = null;
      activeBubbleIdsRef.current = [];
      setActiveBubbleIds([]);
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

  const toggleSelectedBubbleConversation = useCallback((conversationId: string) => {
    const cleanId = typeof conversationId === 'string' ? conversationId.trim() : '';
    if (!cleanId) {
      return;
    }
    const current = preferencesRef.current;
    const exists = current.selectedConversationIds.includes(cleanId);
    const nextSelected = exists
      ? current.selectedConversationIds.filter((id) => id !== cleanId)
      : [...current.selectedConversationIds, cleanId];
    const nextPrefs: ChatBubblePreferences = {
      systemBubbleEnabled: current.systemBubbleEnabled,
      selectedConversationIds: nextSelected,
    };
    preferencesRef.current = nextPrefs;
    setPreferencesState(nextPrefs);
    persistPreferences(nextPrefs);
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
    const dismissed = await callBridgeAsync<boolean>(
      'chat.dismissBubble',
      { conversationId: cleanId },
      (raw) => extractBridgeBoolean(raw, false),
      false,
    );
    if (dismissed) {
      const nextIds =
        cleanId === '*'
          ? []
          : activeBubbleIdsRef.current.filter((id) => id !== cleanId);
      activeBubbleIdsRef.current = nextIds;
      setActiveBubbleIds(nextIds);
      if (cleanId === '*') {
        lastSyncedBubbleMetaRef.current.clear();
      } else {
        lastSyncedBubbleMetaRef.current.delete(cleanId);
      }
    }
    return dismissed;
  }, []);

  const dismissAllSystemBubbles = useCallback(async (): Promise<boolean> => {
    return dismissSystemBubble('*');
  }, [dismissSystemBubble]);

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
        const filtered = activeBubbleIdsRef.current.filter((id) => id !== cleanId);
        const nextIds = [...filtered, cleanId].slice(-MAX_ACTIVE_BUBBLES);
        activeBubbleIdsRef.current = nextIds;
        setActiveBubbleIds(nextIds);
        lastSyncedBubbleMetaRef.current.set(
          cleanId,
          `${meta.title}|${meta.avatarUrl}|${meta.isGroup ? '1' : '0'}`,
        );
        return 'opened';
      }
      return status.bubblesSupported ? 'needs_bubble_setting' : 'unsupported';
    },
    [openNativeBubbleSettings, refreshNativeBubbleStatus, requestNativeNotificationPermission, t],
  );

  useEffect(() => {
    if (getNativeBridge()) {
      void refreshNativeBubbleStatus();
      void refreshActiveBubbleIds();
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
    const handleActiveBubblesChanged = (...args: unknown[]) => {
      const parsedIds = parseActiveBubbleIdsPayload(args[0]);
      if (parsedIds) {
        activeBubbleIdsRef.current = parsedIds;
        setActiveBubbleIds(parsedIds);
      }
    };
    emitter.addListener('bubbleStatusChanged', handleBubbleStatusChanged);
    emitter.addListener('activeBubblesChanged', handleActiveBubblesChanged);
    return () => {
      try {
        emitter.removeListener?.('bubbleStatusChanged', handleBubbleStatusChanged);
        emitter.removeListener?.('activeBubblesChanged', handleActiveBubblesChanged);
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [refreshActiveBubbleIds, refreshNativeBubbleStatus]);

  useEffect(() => {
    if (isBubbleMode || !auth.isLoggedIn || activeBubbleIds.length === 0) {
      return;
    }
    const bridge = getNativeBridge();
    if (!bridge || typeof bridge.call !== 'function') {
      return;
    }
    const activeSet = new Set(activeBubbleIds);
    for (const key of Array.from(lastSyncedBubbleMetaRef.current.keys())) {
      if (!activeSet.has(key)) {
        lastSyncedBubbleMetaRef.current.delete(key);
      }
    }

    for (const convId of activeBubbleIds) {
      const conv = chatConversations.find((item) => item.id === convId);
      if (!conv) {
        continue;
      }
      const meta = resolveConversationMeta(conv, t('chat.title'));
      const fingerprint = `${meta.title}|${meta.avatarUrl}|${meta.isGroup ? '1' : '0'}`;
      const prevFingerprint = lastSyncedBubbleMetaRef.current.get(convId);
      if (prevFingerprint === fingerprint) {
        continue;
      }
      lastSyncedBubbleMetaRef.current.set(convId, fingerprint);
      const messages = chatMessagesRef.current[convId] ?? [];
      const latestMessage = messages.length > 0 ? messages[messages.length - 1] : null;
      const senderName = resolveSenderName(conv, latestMessage, meta.title);
      try {
        bridge.call(
          'chat.syncBubbleMetadata',
          {
            conversationId: convId,
            title: meta.title,
            senderName,
            avatarUrl: meta.avatarUrl,
            isGroup: meta.isGroup,
            unreadCount: meta.unreadCount,
          },
          () => {},
        );
      } catch {
        // Non-fatal if metadata sync fails
      }
    }
  }, [activeBubbleIds, auth.isLoggedIn, chatConversations, isBubbleMode, t]);

  useEffect(() => {
    if (!auth.isLoggedIn) {
      setBubbleManagerOpen(false);
      activeBubbleIdsRef.current = [];
      setActiveBubbleIds([]);
      lastSyncedBubbleMetaRef.current.clear();
    }
  }, [auth.isLoggedIn]);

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
      toggleSelectedBubbleConversation,
      maxActiveBubbles: MAX_ACTIVE_BUBBLES,
      activeBubbleIds,
      refreshActiveBubbleIds,
      bubbleManagerOpen,
      openBubbleManager,
      closeBubbleManager,
      nativeBubbleStatus,
      refreshNativeBubbleStatus,
      requestNativeNotificationPermission,
      openNativeBubbleSettings,
      openNativeBubble,
      dismissSystemBubble,
      dismissAllSystemBubbles,
      openConversationInMainApp,
      closeSystemBubbleWindow,
    }),
    [
      preferences,
      setSystemBubbleEnabled,
      toggleSelectedBubbleConversation,
      activeBubbleIds,
      refreshActiveBubbleIds,
      bubbleManagerOpen,
      openBubbleManager,
      closeBubbleManager,
      nativeBubbleStatus,
      refreshNativeBubbleStatus,
      requestNativeNotificationPermission,
      openNativeBubbleSettings,
      openNativeBubble,
      dismissSystemBubble,
      dismissAllSystemBubbles,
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
