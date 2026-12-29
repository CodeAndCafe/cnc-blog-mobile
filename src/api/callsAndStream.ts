import type {
  CallParticipantState,
  CallStatus,
  CallType,
  ChatStreamPayload,
  IActiveCallsResponse,
  ICallConfigResponse,
  ICallInitiator,
  ICallMutationResponse,
  ICallParticipant,
  ICallTokenResponse,
  IChatCall,
  IChatUserPresence,
  IConversationActiveCallResponse,
} from '../types/models';
import { getChatConversations, getChatStreamUrl } from './chatActions';
import {
  normalizeChatConversation,
  normalizeChatMessage,
  normalizeChatReactions,
  normalizeChatUserPresence,
} from './chatNormalizers';
import {
  API_ENDPOINTS,
  ApiError,
  CHAT_POLL_INTERVAL_MS,
  CHAT_SSE_RECONNECT_BASE_MS,
  CHAT_SSE_RECONNECT_MAX_MS,
  EVENT_SOURCE_OPEN,
  SSE_ERROR_FALLBACK_THRESHOLD,
  apiRequest,
  getAuthToken,
  isEventSourceClosed,
  resolveEventSource,
  resolveMediaUrl,
} from './runtime';

function normalizeCallStatus(raw: unknown): CallStatus {
  if (
    raw === 'ringing' ||
    raw === 'active' ||
    raw === 'ended' ||
    raw === 'missed' ||
    raw === 'declined'
  ) {
    return raw;
  }
  return 'ended';
}

function normalizeCallType(raw: unknown): CallType {
  return raw === 'video' ? 'video' : 'audio';
}

function normalizeCallParticipantState(raw: unknown): CallParticipantState {
  if (
    raw === 'invited' ||
    raw === 'joined' ||
    raw === 'left' ||
    raw === 'declined' ||
    raw === 'missed'
  ) {
    return raw;
  }
  return 'invited';
}

function normalizeCallInitiator(
  raw: Partial<ICallInitiator> | null | undefined,
): ICallInitiator {
  return {
    id: typeof raw?.id === 'string' ? raw.id : '',
    username: typeof raw?.username === 'string' ? raw.username : 'unknown',
    fullName: typeof raw?.fullName === 'string' ? raw.fullName : '',
    avatarUrl: resolveMediaUrl(raw?.avatarUrl),
  };
}

export function normalizeCallParticipant(
  raw: Partial<ICallParticipant> | null | undefined,
): ICallParticipant {
  const joinedAt =
    typeof raw?.joinedAt === 'string' && raw.joinedAt.trim().length > 0 ? raw.joinedAt : null;
  const leftAt =
    typeof raw?.leftAt === 'string' && raw.leftAt.trim().length > 0 ? raw.leftAt : null;
  return {
    userId: typeof raw?.userId === 'string' ? raw.userId : '',
    username: typeof raw?.username === 'string' ? raw.username : 'unknown',
    fullName: typeof raw?.fullName === 'string' ? raw.fullName : '',
    avatarUrl: resolveMediaUrl(raw?.avatarUrl),
    state: normalizeCallParticipantState(raw?.state),
    ...(joinedAt ? { joinedAt } : {}),
    ...(leftAt ? { leftAt } : {}),
  };
}

export function normalizeChatCall(
  raw: Partial<IChatCall> | null | undefined,
): IChatCall {
  const participants = Array.isArray(raw?.participants)
    ? raw.participants.map((p) => normalizeCallParticipant(p))
    : [];
  const joinedCount = participants.filter((p) => p.state === 'joined').length;
  const activeParticipantCount =
    typeof raw?.activeParticipantCount === 'number' && Number.isFinite(raw.activeParticipantCount)
      ? Math.max(0, raw.activeParticipantCount)
      : joinedCount;
  const answeredAt =
    typeof raw?.answeredAt === 'string' && raw.answeredAt.trim().length > 0
      ? raw.answeredAt
      : null;
  const endedAt =
    typeof raw?.endedAt === 'string' && raw.endedAt.trim().length > 0 ? raw.endedAt : null;
  const endReason =
    typeof raw?.endReason === 'string' && raw.endReason.trim().length > 0 ? raw.endReason : null;

  return {
    id: typeof raw?.id === 'string' ? raw.id : '',
    conversationId: typeof raw?.conversationId === 'string' ? raw.conversationId : '',
    conversationKind: raw?.conversationKind === 'group' ? 'group' : 'direct',
    conversationTitle: typeof raw?.conversationTitle === 'string' ? raw.conversationTitle : '',
    roomName: typeof raw?.roomName === 'string' ? raw.roomName : '',
    callType: normalizeCallType(raw?.callType),
    status: normalizeCallStatus(raw?.status),
    initiator: normalizeCallInitiator(raw?.initiator),
    participants,
    activeParticipantCount,
    startedAt: typeof raw?.startedAt === 'string' ? raw.startedAt : '',
    ...(answeredAt ? { answeredAt } : {}),
    ...(endedAt ? { endedAt } : {}),
    ...(endReason ? { endReason } : {}),
  };
}

function normalizeCallTokenResponse(
  raw: Partial<ICallTokenResponse> | null | undefined,
): ICallTokenResponse {
  const call = normalizeChatCall(raw?.call);
  return {
    call,
    livekitUrl: typeof raw?.livekitUrl === 'string' ? raw.livekitUrl.trim() : '',
    token: typeof raw?.token === 'string' ? raw.token : '',
    roomName: typeof raw?.roomName === 'string' && raw.roomName ? raw.roomName : call.roomName,
    identity: typeof raw?.identity === 'string' ? raw.identity : '',
    joinedExisting: Boolean(raw?.joinedExisting),
  };
}

export async function getCallConfig(token?: string): Promise<ICallConfigResponse> {
  'background only';
  const raw = await apiRequest<Partial<ICallConfigResponse>>(
    `${API_ENDPOINTS.CHAT}/calls/config`,
    { method: 'GET', token, cache: 'no-store' },
  );
  const configured = Boolean(raw?.configured);
  const livekitUrl =
    typeof raw?.livekitUrl === 'string' && raw.livekitUrl.trim().length > 0
      ? raw.livekitUrl.trim()
      : undefined;
  return {
    configured,
    ...(livekitUrl ? { livekitUrl } : {}),
  };
}

export async function listActiveCalls(token?: string): Promise<IActiveCallsResponse> {
  'background only';
  const raw = await apiRequest<Partial<IActiveCallsResponse>>(
    `${API_ENDPOINTS.CHAT}/calls/active`,
    { method: 'GET', token, cache: 'no-store' },
  );
  const calls = Array.isArray(raw?.calls)
    ? raw.calls.map((c) => normalizeChatCall(c)).filter((c) => Boolean(c.id))
    : [];
  return { calls };
}

export async function getConversationActiveCall(
  conversationId: string,
  token?: string,
): Promise<IConversationActiveCallResponse> {
  'background only';
  const raw = await apiRequest<Partial<IConversationActiveCallResponse>>(
    `${API_ENDPOINTS.CHAT}/conversations/${encodeURIComponent(conversationId)}/call/active`,
    { method: 'GET', token, cache: 'no-store' },
  );
  const normalized = raw?.call ? normalizeChatCall(raw.call) : null;
  return {
    call: normalized && normalized.id ? normalized : null,
  };
}

export async function startConversationCall(
  conversationId: string,
  callType: CallType = 'audio',
  token?: string,
): Promise<ICallTokenResponse> {
  'background only';
  const raw = await apiRequest<Partial<ICallTokenResponse>>(
    `${API_ENDPOINTS.CHAT}/conversations/${encodeURIComponent(conversationId)}/call/start`,
    {
      method: 'POST',
      body: { callType },
      token,
    },
  );
  return normalizeCallTokenResponse(raw);
}

export async function joinChatCall(
  callId: string,
  token?: string,
): Promise<ICallTokenResponse> {
  'background only';
  const raw = await apiRequest<Partial<ICallTokenResponse>>(
    `${API_ENDPOINTS.CHAT}/calls/${encodeURIComponent(callId)}/join`,
    {
      method: 'POST',
      token,
    },
  );
  return normalizeCallTokenResponse(raw);
}

export async function declineChatCall(
  callId: string,
  token?: string,
): Promise<ICallMutationResponse> {
  'background only';
  const raw = await apiRequest<Partial<ICallMutationResponse>>(
    `${API_ENDPOINTS.CHAT}/calls/${encodeURIComponent(callId)}/decline`,
    {
      method: 'POST',
      token,
    },
  );
  return {
    call: normalizeChatCall(raw?.call),
  };
}

export async function leaveChatCall(
  callId: string,
  token?: string,
): Promise<ICallMutationResponse> {
  'background only';
  const raw = await apiRequest<Partial<ICallMutationResponse>>(
    `${API_ENDPOINTS.CHAT}/calls/${encodeURIComponent(callId)}/leave`,
    {
      method: 'POST',
      token,
    },
  );
  return {
    call: normalizeChatCall(raw?.call),
  };
}

export async function endChatCall(
  callId: string,
  token?: string,
): Promise<ICallMutationResponse> {
  'background only';
  const raw = await apiRequest<Partial<ICallMutationResponse>>(
    `${API_ENDPOINTS.CHAT}/calls/${encodeURIComponent(callId)}/end`,
    {
      method: 'POST',
      token,
    },
  );
  return {
    call: normalizeChatCall(raw?.call),
  };
}

export type ChatStreamSubscription = (() => void) & {
  reconnect: () => void;
};

export function subscribeChatStream(
  token: string,
  onEvent: (payload: ChatStreamPayload) => void,
  onStatusChange?: (connected: boolean) => void,
  onConnected?: (totalUnread: number) => void,
  onResync?: () => void,
  streamOptions?: { presence?: 'active' | 'background'; sessionId?: string },
): ChatStreamSubscription {
  'background only';
  const trimmedToken = token.trim();
  if (!trimmedToken) {
    onStatusChange?.(false);
    return Object.assign(() => {}, { reconnect: () => {} });
  }

  let disposed = false;
  let es: EventSource | null = null;
  let isStreamOpen = false;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectAttempt = 0;
  let pollInFlight = false;
  let consecutiveErrors = 0;

  const knownConversations = new Map<string, string>();
  let lastTotalUnread = -1;

  const stopPolling = () => {
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const clearReconnectTimer = () => {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const runChatPoll = async () => {
    if (disposed || pollInFlight) {
      return;
    }
    pollInFlight = true;
    try {
      const res = await getChatConversations(50, trimmedToken);
      if (disposed) {
        return;
      }
      onStatusChange?.(true);

      let emittedAny = false;
      for (const conv of res.conversations) {
        if (!conv.id) {
          continue;
        }
        const memberNickFingerprint = conv.members
          .map((m) => `${m.id}:${m.nickname ?? ''}:${m.isOnline ? 1 : 0}:${m.lastSeenAt ?? ''}`)
          .join(',');
        const peerPresenceFingerprint = conv.peerUser
          ? `${conv.peerUser.isOnline ? 1 : 0}:${conv.peerUser.lastSeenAt ?? ''}`
          : '';
        const fingerprint = `${conv.lastMessageAt}|${conv.updatedAt}|${conv.unreadCount}|${conv.lastMessagePreview}|${conv.memberCount}|${conv.title}|${conv.avatarUrl ?? ''}|${peerPresenceFingerprint}|${memberNickFingerprint}`;
        const prev = knownConversations.get(conv.id);
        if (prev !== fingerprint) {
          knownConversations.set(conv.id, fingerprint);
          emittedAny = true;
          onEvent({
            kind: prev === undefined ? 'conversation_created' : 'conversation_updated',
            totalUnread: res.totalUnread,
            conversation: conv,
            message: null,
            call: null,
            conversationId: conv.id,
            readerUserId: null,
            lastReadAt: null,
          });
        }
      }

      if (!emittedAny && lastTotalUnread !== res.totalUnread) {
        onEvent({
          kind: 'conversation_updated',
          totalUnread: res.totalUnread,
          conversation: null,
          message: null,
          call: null,
          conversationId: null,
          readerUserId: null,
          lastReadAt: null,
        });
      }
      lastTotalUnread = res.totalUnread;

      // Also resync active/incoming calls while SSE is degraded in fallback polling mode.
      onResync?.();
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 401) {
        disposed = true;
        stopPolling();
        clearReconnectTimer();
        closeEventSource();
      }
      if (!disposed) {
        onStatusChange?.(false);
      }
    } finally {
      pollInFlight = false;
    }
  };

  const startPolling = (immediate = false) => {
    if (disposed) {
      return;
    }
    if (pollTimer === null) {
      pollTimer = setInterval(() => {
        void runChatPoll();
      }, CHAT_POLL_INTERVAL_MS);
    }
    if (immediate) {
      void runChatPoll();
    }
  };

  const EventSourceCtor = resolveEventSource();

  const handleOpen = () => {
    if (disposed) {
      return;
    }
    isStreamOpen = true;
    consecutiveErrors = 0;
    reconnectAttempt = 0;
    clearReconnectTimer();
    stopPolling();
    onStatusChange?.(true);
  };

  const handleConnected = (event: Event) => {
    if (disposed) {
      return;
    }
    isStreamOpen = true;
    consecutiveErrors = 0;
    reconnectAttempt = 0;
    clearReconnectTimer();
    stopPolling();
    onStatusChange?.(true);
    const msg = event as MessageEvent;
    if (typeof msg.data === 'string' && msg.data) {
      try {
        const parsed = JSON.parse(msg.data) as { totalUnread?: number };
        if (typeof parsed?.totalUnread === 'number' && Number.isFinite(parsed.totalUnread)) {
          onConnected?.(Math.max(0, parsed.totalUnread));
        }
      } catch {
        // ignore malformed connected payload
      }
    }
  };

  const handleResync = () => {
    if (disposed) {
      return;
    }
    if (onResync) {
      onResync();
      return;
    }
    void runChatPoll();
  };

  const handlePresenceUpdated = (event: Event) => {
    if (disposed) {
      return;
    }
    const msg = event as MessageEvent;
    if (typeof msg.data !== 'string' || !msg.data) {
      return;
    }
    try {
      const parsed = JSON.parse(msg.data) as Partial<IChatUserPresence>;
      const normalized = normalizeChatUserPresence(parsed);
      if (!normalized) {
        return;
      }
      onEvent({
        kind: 'presence_updated',
        totalUnread: 0,
        conversation: null,
        message: null,
        call: null,
        conversationId: null,
        readerUserId: null,
        lastReadAt: null,
        userId: normalized.userId,
        isOnline: normalized.isOnline,
        onlineClients: normalized.onlineClients,
        lastSeenAt: normalized.lastSeenAt,
      });
    } catch {
      // ignore malformed presence SSE payloads
    }
  };

  const handleChat = (event: Event) => {
    if (disposed) {
      return;
    }
    const msg = event as MessageEvent;
    if (typeof msg.data !== 'string' || !msg.data) {
      return;
    }
    try {
      const parsed = JSON.parse(msg.data) as Partial<ChatStreamPayload>;
      if (!parsed || typeof parsed.kind !== 'string') {
        return;
      }
      if (parsed.kind === 'presence_updated') {
        const normalizedPresence = normalizeChatUserPresence({
          userId: typeof parsed.userId === 'string' ? parsed.userId : '',
          isOnline: Boolean(parsed.isOnline),
          onlineClients: Array.isArray(parsed.onlineClients) ? parsed.onlineClients : [],
          lastSeenAt: typeof parsed.lastSeenAt === 'string' ? parsed.lastSeenAt : null,
        });
        if (!normalizedPresence) {
          return;
        }
        onEvent({
          kind: 'presence_updated',
          totalUnread: 0,
          conversation: null,
          message: null,
          call: null,
          conversationId: null,
          readerUserId: null,
          lastReadAt: null,
          userId: normalizedPresence.userId,
          isOnline: normalizedPresence.isOnline,
          onlineClients: normalizedPresence.onlineClients,
          lastSeenAt: normalizedPresence.lastSeenAt,
        });
        return;
      }
      const normalizedCall = parsed.call ? normalizeChatCall(parsed.call) : null;
      const normalizedReactions =
        parsed.reactions !== undefined && parsed.reactions !== null
          ? normalizeChatReactions(parsed.reactions)
          : null;
      onEvent({
        kind: parsed.kind,
        totalUnread:
          typeof parsed.totalUnread === 'number' && Number.isFinite(parsed.totalUnread)
            ? Math.max(0, parsed.totalUnread)
            : 0,
        conversation: parsed.conversation
          ? normalizeChatConversation(parsed.conversation)
          : null,
        message: parsed.message ? normalizeChatMessage(parsed.message) : null,
        call: normalizedCall && normalizedCall.id ? normalizedCall : null,
        conversationId:
          typeof parsed.conversationId === 'string'
            ? parsed.conversationId
            : normalizedCall?.conversationId || null,
        readerUserId: typeof parsed.readerUserId === 'string' ? parsed.readerUserId : null,
        lastReadAt: typeof parsed.lastReadAt === 'string' ? parsed.lastReadAt : null,
        ...(typeof parsed.messageId === 'string' ? { messageId: parsed.messageId } : {}),
        ...(typeof parsed.actorUserId === 'string' ? { actorUserId: parsed.actorUserId } : {}),
        ...(typeof parsed.emoji === 'string' ? { emoji: parsed.emoji } : {}),
        ...(typeof parsed.reacted === 'boolean' ? { reacted: parsed.reacted } : {}),
        ...(normalizedReactions !== null ? { reactions: normalizedReactions } : {}),
      });
    } catch {
      // ignore malformed SSE payloads
    }
  };

  const closeEventSource = () => {
    isStreamOpen = false;
    if (!es) {
      return;
    }
    const activeEs = es;
    es = null;
    try {
      activeEs.onopen = null;
      activeEs.onerror = null;
      activeEs.removeEventListener('connected', handleConnected);
      activeEs.removeEventListener('chat', handleChat);
      activeEs.removeEventListener('presence_updated', handlePresenceUpdated);
      activeEs.removeEventListener('resync', handleResync);
      activeEs.close();
    } catch {
      // ignore close errors
    }
  };

  const scheduleReconnect = (immediate = false) => {
    if (disposed || !EventSourceCtor) {
      return;
    }
    if (immediate) {
      clearReconnectTimer();
      reconnectAttempt = 0;
      openEventSource();
      return;
    }
    if (reconnectTimer !== null) {
      return;
    }
    const delayMs = Math.min(
      CHAT_SSE_RECONNECT_BASE_MS * Math.pow(2, Math.min(reconnectAttempt, 4)),
      CHAT_SSE_RECONNECT_MAX_MS,
    );
    reconnectAttempt += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (!disposed) {
        openEventSource();
      }
    }, delayMs);
  };

  const handleError = () => {
    if (disposed) {
      return;
    }
    isStreamOpen = false;
    consecutiveErrors += 1;
    onStatusChange?.(false);
    if (isEventSourceClosed(es) || consecutiveErrors >= SSE_ERROR_FALLBACK_THRESHOLD) {
      closeEventSource();
      startPolling(true);
      scheduleReconnect(false);
    }
  };

  const openEventSource = () => {
    if (disposed || !EventSourceCtor) {
      return;
    }
    closeEventSource();
    try {
      const nextEs = new EventSourceCtor(getChatStreamUrl(trimmedToken, streamOptions));
      nextEs.onopen = handleOpen;
      nextEs.onerror = handleError;
      nextEs.addEventListener('connected', handleConnected);
      nextEs.addEventListener('chat', handleChat);
      nextEs.addEventListener('presence_updated', handlePresenceUpdated);
      nextEs.addEventListener('resync', handleResync);
      es = nextEs;
    } catch {
      onStatusChange?.(false);
      startPolling(true);
      scheduleReconnect(false);
    }
  };

  if (!EventSourceCtor) {
    onStatusChange?.(false);
    startPolling();
    const unsubNoEs = () => {
      disposed = true;
      stopPolling();
      clearReconnectTimer();
      onStatusChange?.(false);
    };
    return Object.assign(unsubNoEs, { reconnect: () => {} });
  }

  openEventSource();

  const unsubscribe = () => {
    disposed = true;
    stopPolling();
    clearReconnectTimer();
    closeEventSource();
    onStatusChange?.(false);
  };

  const reconnect = () => {
    if (disposed || !EventSourceCtor) {
      return;
    }
    const readyState = (es as { readyState?: unknown } | null)?.readyState;
    const isOpen =
      es !== null && (readyState === EVENT_SOURCE_OPEN || (readyState === undefined && isStreamOpen));
    if (isOpen) {
      return;
    }
    scheduleReconnect(true);
  };

  return Object.assign(unsubscribe, { reconnect });
}

export const subscribeChatEvents = subscribeChatStream;
