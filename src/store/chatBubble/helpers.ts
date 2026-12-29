import { getLynxRuntime, getNativeModulesRuntime, resolveMediaUrl } from '../../api/client';
import {
  DEFAULT_CHAT_BUBBLE_PREFERENCES,
  DEFAULT_NATIVE_CHAT_BUBBLE_STATUS,
  MAX_ACTIVE_BUBBLES,
  type BubblePreferenceMode,
  type ChatBubbleContextValue,
  type ChatBubblePreferences,
  type IChatConversation,
  type IChatMessage,
  type NativeChatBubbleStatus,
} from '../../types/models';

const BRIDGE_CALL_TIMEOUT_MS = 500;
const STORAGE_KEY = 'chatBubblePrefs';
const FALLBACK_STORAGE_KEY = 'codeandcafe_mobile_chatBubblePrefs';

export interface NativeBridgeLike {
  call?: (
    name: string,
    data: Record<string, unknown>,
    callback?: (...args: unknown[]) => void,
  ) => void;
}

export interface GlobalEventEmitterLike {
  addListener?: (eventName: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (eventName: string, listener: (...args: unknown[]) => void) => void;
}

export function getNativeBridge(): NativeBridgeLike | null {
  'background only';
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

export function getGlobalEventEmitter(): GlobalEventEmitterLike | null {
  'background only';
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

export function normalizeConversationIdList(raw: unknown): string[] {
  'background only';
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        result.push(trimmed);
      }
    }
  }
  return result;
}

export function sortConversationsForBubblePicker(
  conversations: IChatConversation[],
  activeBubbleIds: string[],
  selectedConversationIds: string[],
): IChatConversation[] {
  'background only';
  const activeRank = new Map<string, number>();
  activeBubbleIds.forEach((id, idx) => {
    activeRank.set(id, idx);
  });
  const selectedSet = new Set(selectedConversationIds);

  const getTimestampMs = (conv: IChatConversation): number => {
    const raw = conv.lastMessageAt || conv.updatedAt || conv.createdAt || '';
    const parsed = raw ? Date.parse(raw) : 0;
    return Number.isFinite(parsed) ? parsed : 0;
  };

  return [...conversations].sort((a, b) => {
    const aActive = activeRank.has(a.id);
    const bActive = activeRank.has(b.id);
    if (aActive !== bActive) {
      return aActive ? -1 : 1;
    }
    if (aActive && bActive) {
      return (activeRank.get(b.id) ?? 0) - (activeRank.get(a.id) ?? 0);
    }

    const aSelected = selectedSet.has(a.id);
    const bSelected = selectedSet.has(b.id);
    if (aSelected !== bSelected) {
      return aSelected ? -1 : 1;
    }

    const aUnread = a.unreadCount > 0;
    const bUnread = b.unreadCount > 0;
    if (aUnread !== bUnread) {
      return aUnread ? -1 : 1;
    }
    if (aUnread && bUnread && a.unreadCount !== b.unreadCount) {
      return b.unreadCount - a.unreadCount;
    }

    const timeDiff = getTimestampMs(b) - getTimestampMs(a);
    if (timeDiff !== 0) {
      return timeDiff;
    }
    return a.id.localeCompare(b.id);
  });
}

function parsePersistedPreferencesJson(rawJson: string): ChatBubblePreferences | null {
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }
    if (typeof parsed.systemBubbleEnabled === 'boolean') {
      return {
        systemBubbleEnabled: parsed.systemBubbleEnabled,
        selectedConversationIds: normalizeConversationIdList(parsed.selectedConversationIds),
      };
    }
    const nested = parsed.preferences as Record<string, unknown> | undefined;
    if (nested && typeof nested === 'object' && typeof nested.systemBubbleEnabled === 'boolean') {
      return {
        systemBubbleEnabled: nested.systemBubbleEnabled,
        selectedConversationIds: normalizeConversationIdList(
          nested.selectedConversationIds ?? parsed.selectedConversationIds,
        ),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function readInitialActiveBubbleIds(): string[] {
  try {
    const raw = getLynxRuntime()?.__globalProps as Record<string, unknown> | undefined;
    if (!raw || typeof raw !== 'object') {
      return [];
    }
    return parseActiveBubbleIdsPayload(raw.activeBubbleIds) ?? [];
  } catch {
    return [];
  }
}

export function parseActiveBubbleIdsPayload(raw: unknown): string[] | null {
  let candidate: unknown = raw;
  if (Array.isArray(raw)) {
    if (raw.length === 1) {
      const single = raw[0];
      const isWrappedObject = single !== null && typeof single === 'object';
      const isWrappedJsonString =
        typeof single === 'string' &&
        (single.trim().startsWith('[') || single.trim().startsWith('{'));
      if (isWrappedObject || isWrappedJsonString) {
        candidate = single;
      } else {
        return normalizeConversationIdList(raw).slice(-MAX_ACTIVE_BUBBLES);
      }
    } else {
      return normalizeConversationIdList(raw).slice(-MAX_ACTIVE_BUBBLES);
    }
  }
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
  if (Array.isArray(candidate)) {
    return normalizeConversationIdList(candidate).slice(-MAX_ACTIVE_BUBBLES);
  }
  if (candidate && typeof candidate === 'object') {
    const rec = candidate as Record<string, unknown>;
    if (Array.isArray(rec.activeBubbleIds)) {
      return normalizeConversationIdList(rec.activeBubbleIds).slice(-MAX_ACTIVE_BUBBLES);
    }
    if (Array.isArray(rec.ids)) {
      return normalizeConversationIdList(rec.ids).slice(-MAX_ACTIVE_BUBBLES);
    }
    if (typeof rec.activeBubbleIds === 'string') {
      return parseActiveBubbleIdsPayload(rec.activeBubbleIds);
    }
  }
  return null;
}

export function readPersistedPreferences(): ChatBubblePreferences {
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
    return {
      systemBubbleEnabled: rawGlobalProps.systemBubbleEnabled,
      selectedConversationIds: [],
    };
  }

  return {
    systemBubbleEnabled: DEFAULT_CHAT_BUBBLE_PREFERENCES.systemBubbleEnabled,
    selectedConversationIds: [...DEFAULT_CHAT_BUBBLE_PREFERENCES.selectedConversationIds],
  };
}

export function persistPreferences(preferences: ChatBubblePreferences): void {
  'background only';
  let serialized = '';
  try {
    serialized = JSON.stringify({
      systemBubbleEnabled: preferences.systemBubbleEnabled,
      selectedConversationIds: normalizeConversationIdList(preferences.selectedConversationIds),
    });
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

export function readInitialNativeBubbleStatus(): NativeChatBubbleStatus {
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

export function parseNativeBubbleStatus(
  raw: unknown,
  fallback: NativeChatBubbleStatus,
): NativeChatBubbleStatus | null {
  'background only';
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

export function extractBridgeBoolean(raw: unknown, fallback: boolean): boolean {
  'background only';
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

export function callBridgeAsync<T>(
  name: string,
  data: Record<string, unknown>,
  parseResult: (raw: unknown) => T,
  fallback: T,
): Promise<T> {
  'background only';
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

export function resolveConversationMeta(
  conv: IChatConversation | null | undefined,
  fallbackTitle: string,
): {
  title: string;
  avatarUrl: string;
  previewText: string;
  isGroup: boolean;
  unreadCount: number;
} {
  'background only';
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
  const avatarUrl = isGroup
    ? resolveMediaUrl(conv.avatarUrl || '')
    : resolveMediaUrl(conv.peerUser?.avatarUrl || '');
  const previewText = conv.lastMessagePreview || '';
  const unreadCount =
    typeof conv.unreadCount === 'number' && Number.isFinite(conv.unreadCount) && conv.unreadCount > 0
      ? conv.unreadCount
      : 0;
  return { title, avatarUrl, previewText, isGroup, unreadCount };
}

export function resolveSenderName(
  conv: IChatConversation | null | undefined,
  message: IChatMessage | null | undefined,
  fallbackTitle: string,
): string {
  'background only';
  const isGroup = conv?.kind === 'group';
  if (isGroup && message?.sender?.id && conv) {
    const matchedMember = conv.members.find((m) => m.id === message.sender.id);
    const memberNick = matchedMember?.nickname?.trim();
    if (memberNick) {
      return memberNick;
    }
  }
  const msgNick = isGroup ? message?.sender?.nickname?.trim() : '';
  const fromMsg = msgNick || message?.sender?.fullName?.trim() || message?.sender?.username?.trim();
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
          senderMember.nickname?.trim() ||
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

const NOOP = () => {};
const RESOLVE_FALSE = async () => false;

export function createMainThreadChatBubbleContext(): ChatBubbleContextValue {
  const nativeBubbleStatus = DEFAULT_NATIVE_CHAT_BUBBLE_STATUS;
  const activeBubbleIds: string[] = [];
  return {
    preferences: DEFAULT_CHAT_BUBBLE_PREFERENCES,
    setSystemBubbleEnabled: RESOLVE_FALSE,
    toggleSelectedBubbleConversation: NOOP,
    maxActiveBubbles: MAX_ACTIVE_BUBBLES,
    activeBubbleIds,
    refreshActiveBubbleIds: async () => activeBubbleIds,
    bubbleManagerOpen: false,
    openBubbleManager: NOOP,
    closeBubbleManager: NOOP,
    nativeBubbleStatus,
    refreshNativeBubbleStatus: async () => nativeBubbleStatus,
    requestNativeNotificationPermission: RESOLVE_FALSE,
    openNativeBubbleSettings: RESOLVE_FALSE,
    openNativeBubble: async () => 'unsupported',
    dismissSystemBubble: RESOLVE_FALSE,
    dismissAllSystemBubbles: RESOLVE_FALSE,
    openConversationInMainApp: RESOLVE_FALSE,
    closeSystemBubbleWindow: RESOLVE_FALSE,
  };
}
