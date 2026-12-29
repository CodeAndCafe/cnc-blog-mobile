import type {
  FileDownloadRequest,
  FileDownloadResult,
  FilePickAndUploadRequest,
  FilePickAndUploadResult,
  ForwardPostPayload,
  ForwardPostResponse,
  IChatConversation,
  IChatConversationResponse,
  IChatConversationsResponse,
  IChatMessagesResponse,
  IChatPresenceHeartbeatResponse,
  IChatPresenceMapResponse,
  IChatReactionToggleResponse,
  IChatReadResponse,
  IChatUserPresence,
  IChatUsersResponse,
  ISendChatMessagePayload,
  ISendChatMessageResponse,
  MediaViewerItem,
  OpenMediaViewerRequest,
  OpenMediaViewerResult,
  PresenceClientKind,
} from '../types/models';
import {
  normalizeChatAttachment,
  normalizeChatConversation,
  normalizeChatMessage,
  normalizeChatReactions,
  normalizeChatUser,
  normalizeChatUserPresence,
  normalizeOnlineClients,
} from './chatNormalizers';
import {
  API_ENDPOINTS,
  ApiError,
  CONTROL_CHAR_REGEX,
  DEFAULT_REQUEST_TIMEOUT_MS,
  apiRequest,
  getApiBaseUrl,
  getAuthToken,
  getEffectiveApiBaseUrl,
  getNativeModulesRuntime,
  isDangerousMediaScheme,
  resolveMediaUrl,
} from './runtime';

export async function getChatUsers(
  query = '',
  limit = 20,
  token?: string,
): Promise<IChatUsersResponse> {
  'background only';
  const q = encodeURIComponent(query.trim());
  const raw = await apiRequest<Partial<IChatUsersResponse>>(
    `${API_ENDPOINTS.CHAT}/users?q=${q}&limit=${encodeURIComponent(String(limit))}`,
    { method: 'GET', token, cache: 'no-store' },
  );
  return {
    users: Array.isArray(raw?.users) ? raw.users.map((u) => normalizeChatUser(u)) : [],
  };
}

export async function getChatConversations(
  limit = 50,
  token?: string,
): Promise<IChatConversationsResponse> {
  'background only';
  const raw = await apiRequest<Partial<IChatConversationsResponse>>(
    `${API_ENDPOINTS.CHAT}/conversations?limit=${encodeURIComponent(String(limit))}`,
    { method: 'GET', token, cache: 'no-store' },
  );
  const conversations = Array.isArray(raw?.conversations)
    ? raw.conversations.map((c) => normalizeChatConversation(c))
    : [];
  const totalUnread =
    typeof raw?.totalUnread === 'number' && Number.isFinite(raw.totalUnread)
      ? Math.max(0, raw.totalUnread)
      : conversations.reduce((sum, item) => sum + item.unreadCount, 0);

  return {
    totalUnread,
    conversations,
  };
}

export async function openDirectChat(
  payload: { recipientUserId?: string; recipientUsername?: string },
  token?: string,
): Promise<IChatConversationResponse> {
  'background only';
  const raw = await apiRequest<Partial<IChatConversationResponse>>(
    `${API_ENDPOINTS.CHAT}/direct`,
    {
      method: 'POST',
      body: payload,
      token,
    },
  );
  return {
    conversation: normalizeChatConversation(raw?.conversation),
  };
}

export const createDirectConversation = openDirectChat;

export async function createGroupChat(
  title: string,
  memberIds: string[],
  token?: string,
): Promise<IChatConversationResponse> {
  'background only';
  const raw = await apiRequest<Partial<IChatConversationResponse>>(
    `${API_ENDPOINTS.CHAT}/groups`,
    {
      method: 'POST',
      body: { title, memberIds },
      token,
    },
  );
  return {
    conversation: normalizeChatConversation(raw?.conversation),
  };
}

export const MAX_GROUP_AVATAR_BYTES = 5 * 1024 * 1024;
export const MAX_MEMBER_NICKNAME_LENGTH = 64;
export const ALLOWED_GROUP_AVATAR_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif';

export interface GroupAvatarUploadResult {
  cancelled: boolean;
  ok: boolean;
  conversation?: IChatConversation;
  status?: number;
  error?: string;
}

export async function pickAndUploadGroupAvatar(
  conversationId: string,
  token?: string,
): Promise<GroupAvatarUploadResult> {
  'background only';
  const cleanId = typeof conversationId === 'string' ? conversationId.trim() : '';
  if (!cleanId) {
    return { cancelled: false, ok: false, error: 'invalid_conversation' };
  }
  const apiBase = getEffectiveApiBaseUrl();
  const uploadUrl = `${apiBase}${API_ENDPOINTS.CHAT}/conversations/${encodeURIComponent(cleanId)}/avatar`;
  const result = await pickAndUploadFile({
    uploadUrl,
    token,
    fieldName: 'file',
    accept: ALLOWED_GROUP_AVATAR_ACCEPT,
    maxSizeBytes: MAX_GROUP_AVATAR_BYTES,
  });

  if (result.cancelled) {
    return { cancelled: true, ok: false };
  }
  if (!result.ok) {
    const bodyObj =
      result.body && typeof result.body === 'object'
        ? (result.body as Record<string, unknown>)
        : null;
    const serverMessage =
      (typeof bodyObj?.message === 'string' && bodyObj.message.trim()) ||
      (typeof bodyObj?.error === 'string' && bodyObj.error.trim()) ||
      '';
    return {
      cancelled: false,
      ok: false,
      status: result.status,
      error: result.error || serverMessage || 'upload_failed',
    };
  }
  const bodyObj =
    result.body && typeof result.body === 'object'
      ? (result.body as Record<string, unknown>)
      : null;
  const rawConv =
    bodyObj?.conversation && typeof bodyObj.conversation === 'object'
      ? (bodyObj.conversation as Partial<IChatConversation>)
      : null;
  if (!rawConv) {
    return {
      cancelled: false,
      ok: false,
      status: result.status,
      error: 'invalid_response',
    };
  }
  return {
    cancelled: false,
    ok: true,
    status: result.status,
    conversation: normalizeChatConversation(rawConv),
  };
}

export async function removeGroupAvatar(
  conversationId: string,
  token?: string,
): Promise<IChatConversationResponse> {
  'background only';
  const raw = await apiRequest<Partial<IChatConversationResponse>>(
    `${API_ENDPOINTS.CHAT}/conversations/${encodeURIComponent(conversationId)}/avatar`,
    {
      method: 'DELETE',
      token,
    },
  );
  return {
    conversation: normalizeChatConversation(raw?.conversation),
  };
}

export async function updateGroupMemberNickname(
  conversationId: string,
  memberId: string,
  nickname: string | null,
  token?: string,
): Promise<IChatConversationResponse> {
  'background only';
  const cleaned =
    typeof nickname === 'string'
      ? nickname.replace(CONTROL_CHAR_REGEX, '').trim().slice(0, MAX_MEMBER_NICKNAME_LENGTH)
      : '';
  const raw = await apiRequest<Partial<IChatConversationResponse>>(
    `${API_ENDPOINTS.CHAT}/conversations/${encodeURIComponent(conversationId)}/members/${encodeURIComponent(memberId)}/nickname`,
    {
      method: 'PATCH',
      body: { nickname: cleaned.length > 0 ? cleaned : null },
      token,
    },
  );
  return {
    conversation: normalizeChatConversation(raw?.conversation),
  };
}

export async function addGroupMembers(
  conversationId: string,
  memberIds: string[],
  token?: string,
): Promise<IChatConversationResponse> {
  'background only';
  const raw = await apiRequest<Partial<IChatConversationResponse>>(
    `${API_ENDPOINTS.CHAT}/conversations/${encodeURIComponent(conversationId)}/members`,
    {
      method: 'POST',
      body: { memberIds },
      token,
    },
  );
  return {
    conversation: normalizeChatConversation(raw?.conversation),
  };
}

export interface GetChatMessagesOptions {
  before?: string;
  after?: string;
  around?: string;
}

export interface ChatMessagesPageResponse extends IChatMessagesResponse {
  hasMore: boolean;
  nextBeforeId: string | null;
  hasNewer: boolean;
  nextAfterId: string | null;
}

export async function getChatMessages(
  conversationId: string,
  limit = 50,
  token?: string,
  options?: GetChatMessagesOptions,
): Promise<ChatMessagesPageResponse> {
  'background only';
  const params: string[] = [`limit=${encodeURIComponent(String(limit))}`];
  const before = typeof options?.before === 'string' ? options.before.trim() : '';
  const after = typeof options?.after === 'string' ? options.after.trim() : '';
  const around = typeof options?.around === 'string' ? options.around.trim() : '';
  if (around) {
    params.push(`around=${encodeURIComponent(around)}`);
  } else if (before) {
    params.push(`before=${encodeURIComponent(before)}`);
  } else if (after) {
    params.push(`after=${encodeURIComponent(after)}`);
  }

  const raw = await apiRequest<
    Partial<IChatMessagesResponse> & {
      hasMore?: unknown;
      has_more?: unknown;
      nextBeforeId?: unknown;
      next_before_id?: unknown;
      hasNewer?: unknown;
      has_newer?: unknown;
      nextAfterId?: unknown;
      next_after_id?: unknown;
    }
  >(
    `${API_ENDPOINTS.CHAT}/conversations/${encodeURIComponent(conversationId)}/messages?${params.join('&')}`,
    { method: 'GET', token, cache: 'no-store' },
  );
  const messages = Array.isArray(raw?.messages)
    ? raw.messages.map((m) => normalizeChatMessage(m))
    : [];
  const rawHasMore = raw?.hasMore ?? raw?.has_more;
  const hasMore = Boolean(rawHasMore);
  const rawNextBefore = raw?.nextBeforeId ?? raw?.next_before_id;
  const nextBeforeId =
    typeof rawNextBefore === 'string' && rawNextBefore.trim().length > 0
      ? rawNextBefore.trim()
      : hasMore && messages.length > 0
        ? messages[0].id
        : null;
  const rawHasNewer = raw?.hasNewer ?? raw?.has_newer;
  const hasNewer = Boolean(rawHasNewer);
  const rawNextAfter = raw?.nextAfterId ?? raw?.next_after_id;
  const nextAfterId =
    typeof rawNextAfter === 'string' && rawNextAfter.trim().length > 0
      ? rawNextAfter.trim()
      : hasNewer && messages.length > 0
        ? messages[messages.length - 1].id
        : null;

  return {
    conversation: normalizeChatConversation(raw?.conversation),
    messages,
    hasMore,
    nextBeforeId,
    hasNewer,
    nextAfterId,
  };
}

export async function sendChatMessage(
  conversationId: string,
  payload: ISendChatMessagePayload,
  token?: string,
): Promise<ISendChatMessageResponse> {
  'background only';
  const body: Record<string, string> = {};
  if (typeof payload.content === 'string' && payload.content.trim().length > 0) {
    body.content = payload.content.trim();
  }
  if (typeof payload.sharedPostRef === 'string' && payload.sharedPostRef.trim().length > 0) {
    body.sharedPostRef = payload.sharedPostRef.trim();
  }
  if (typeof payload.stickerPackId === 'string' && payload.stickerPackId.trim().length > 0) {
    body.stickerPackId = payload.stickerPackId.trim();
  }
  if (typeof payload.stickerId === 'string' && payload.stickerId.trim().length > 0) {
    body.stickerId = payload.stickerId.trim();
  }
  if (typeof payload.replyToMessageId === 'string' && payload.replyToMessageId.trim().length > 0) {
    body.replyToMessageId = payload.replyToMessageId.trim();
  }
  const raw = await apiRequest<Partial<ISendChatMessageResponse>>(
    `${API_ENDPOINTS.CHAT}/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: 'POST',
      body,
      token,
    },
  );
  return {
    message: normalizeChatMessage(raw?.message),
    conversation: normalizeChatConversation(raw?.conversation),
  };
}

export async function forwardPostToChat(
  payload: ForwardPostPayload,
  token?: string,
): Promise<ForwardPostResponse> {
  'background only';
  const raw = await apiRequest<Partial<ForwardPostResponse>>(
    `${API_ENDPOINTS.CHAT}/forward-post`,
    {
      method: 'POST',
      body: payload,
      token,
    },
  );
  const conversations = Array.isArray(raw?.conversations)
    ? raw.conversations.map((c) => normalizeChatConversation(c))
    : [];
  const messages = Array.isArray(raw?.messages)
    ? raw.messages.map((m) => normalizeChatMessage(m))
    : [];

  return {
    forwardedCount:
      typeof raw?.forwardedCount === 'number' && Number.isFinite(raw.forwardedCount)
        ? raw.forwardedCount
        : messages.length,
    conversations,
    messages,
  };
}

export async function markChatConversationRead(
  conversationId: string,
  token?: string,
): Promise<IChatReadResponse> {
  'background only';
  const raw = await apiRequest<Partial<IChatReadResponse>>(
    `${API_ENDPOINTS.CHAT}/conversations/${encodeURIComponent(conversationId)}/read`,
    {
      method: 'POST',
      token,
    },
  );
  return {
    conversationId:
      typeof raw?.conversationId === 'string' ? raw.conversationId : conversationId,
    unreadCount:
      typeof raw?.unreadCount === 'number' && Number.isFinite(raw.unreadCount)
        ? raw.unreadCount
        : 0,
    totalUnread:
      typeof raw?.totalUnread === 'number' && Number.isFinite(raw.totalUnread)
        ? Math.max(0, raw.totalUnread)
        : 0,
  };
}

export async function toggleChatMessageReaction(
  messageId: string,
  emoji: string,
  token?: string,
): Promise<IChatReactionToggleResponse> {
  'background only';
  const cleanEmoji = typeof emoji === 'string' ? emoji.trim() : '';
  const raw = await apiRequest<Partial<IChatReactionToggleResponse>>(
    `${API_ENDPOINTS.CHAT}/messages/${encodeURIComponent(messageId)}/reactions`,
    {
      method: 'POST',
      body: { emoji: cleanEmoji },
      token,
    },
  );
  return {
    conversationId: typeof raw?.conversationId === 'string' ? raw.conversationId : '',
    messageId: typeof raw?.messageId === 'string' ? raw.messageId : messageId,
    emoji: typeof raw?.emoji === 'string' ? raw.emoji : cleanEmoji,
    reacted: Boolean(raw?.reacted),
    reactions: normalizeChatReactions(raw?.reactions),
  };
}

let fileBridgeRequestSeq = 0;
const FILE_BRIDGE_UPLOAD_TIMEOUT_MS = 300_000;
const FILE_BRIDGE_DOWNLOAD_TIMEOUT_MS = 30_000;

function unwrapBridgePayload(raw: unknown): Record<string, unknown> | null {
  let candidate = Array.isArray(raw) ? raw[0] : raw;
  if (typeof candidate === 'string' && candidate.trim().length > 0) {
    try {
      candidate = JSON.parse(candidate);
    } catch {
      return null;
    }
  }
  return candidate && typeof candidate === 'object' ? (candidate as Record<string, unknown>) : null;
}

export function pickAndUploadFile(
  req: Omit<FilePickAndUploadRequest, 'requestId'> & { requestId?: string },
): Promise<FilePickAndUploadResult> {
  'background only';
  const requestId =
    typeof req.requestId === 'string' && req.requestId.trim().length > 0
      ? req.requestId.trim()
      : `fup-${Date.now()}-${++fileBridgeRequestSeq}`;
  const effectiveToken = req.token !== undefined ? req.token : (getAuthToken() ?? undefined);
  const fullRequest: FilePickAndUploadRequest = {
    requestId,
    uploadUrl: req.uploadUrl,
    ...(effectiveToken ? { token: effectiveToken } : {}),
    fieldName: req.fieldName || 'file',
    accept: req.accept || '*/*',
    maxSizeBytes: req.maxSizeBytes,
    ...(req.extraFields ? { extraFields: req.extraFields } : {}),
  };

  const bridge = getNativeModulesRuntime()?.bridge;
  if (bridge && typeof bridge.call === 'function') {
    return new Promise<FilePickAndUploadResult>((resolve) => {
      let settled = false;
      const finish = (result: FilePickAndUploadResult) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(result);
      };

      const timer = setTimeout(() => {
        finish({
          requestId,
          cancelled: false,
          ok: false,
          error: 'timeout',
        });
      }, FILE_BRIDGE_UPLOAD_TIMEOUT_MS);

      try {
        bridge.call?.(
          'file.pickAndUpload',
          fullRequest as unknown as Record<string, unknown>,
          (raw: unknown) => {
            const rec = unwrapBridgePayload(raw);
            if (!rec) {
              finish({
                requestId,
                cancelled: false,
                ok: false,
                error: 'invalid_result',
              });
              return;
            }
            const cancelled = Boolean(rec.cancelled);
            const ok = !cancelled && Boolean(rec.ok);
            finish({
              requestId:
                typeof rec.requestId === 'string' && rec.requestId.trim().length > 0
                  ? rec.requestId.trim()
                  : requestId,
              cancelled,
              ok,
              ...(typeof rec.status === 'number' && Number.isFinite(rec.status)
                ? { status: rec.status }
                : {}),
              ...(typeof rec.error === 'string' && rec.error.trim().length > 0
                ? { error: rec.error.trim() }
                : {}),
              ...(typeof rec.fileName === 'string' && rec.fileName.trim().length > 0
                ? { fileName: rec.fileName.trim() }
                : {}),
              ...(typeof rec.mimeType === 'string' && rec.mimeType.trim().length > 0
                ? { mimeType: rec.mimeType.trim() }
                : {}),
              ...(typeof rec.sizeBytes === 'number' && Number.isFinite(rec.sizeBytes)
                ? { sizeBytes: rec.sizeBytes }
                : {}),
              ...(rec.body !== undefined ? { body: rec.body } : {}),
            });
          },
        );
      } catch {
        finish({
          requestId,
          cancelled: false,
          ok: false,
          error: 'bridge_error',
        });
      }
    });
  }

  return Promise.resolve({
    requestId,
    cancelled: false,
    ok: false,
    error: 'bridge_unavailable',
  });
}

export {
  cancelFileUpload,
  createFileUploadRequestId,
  discardStagedMedia,
  parseUploadProgressPayload,
  stageMediaPick,
  uploadStagedMedia,
  type StageMediaPickRequest,
  type StageMediaPickResult,
  type StagedMediaItem,
  type UploadProgressEvent,
  type UploadStagedMediaRequest,
} from './chatMediaBridge';

export function downloadFile(req: FileDownloadRequest): Promise<FileDownloadResult> {
  'background only';
  const cleanedUrl = typeof req.url === 'string' ? req.url.replace(CONTROL_CHAR_REGEX, '').trim() : '';
  if (!cleanedUrl || isDangerousMediaScheme(cleanedUrl)) {
    return Promise.resolve({ ok: false, error: 'invalid_url' });
  }
  const absoluteUrl = cleanedUrl.startsWith('/')
    ? `${getEffectiveApiBaseUrl()}${cleanedUrl}`
    : cleanedUrl;
  const effectiveToken = req.token !== undefined ? req.token : (getAuthToken() ?? undefined);
  const payload: FileDownloadRequest = {
    url: absoluteUrl,
    filename: req.filename || 'download',
    ...(req.mimeType ? { mimeType: req.mimeType } : {}),
    ...(effectiveToken ? { token: effectiveToken } : {}),
  };

  const bridge = getNativeModulesRuntime()?.bridge;
  if (bridge && typeof bridge.call === 'function') {
    return new Promise<FileDownloadResult>((resolve) => {
      let settled = false;
      const finish = (result: FileDownloadResult) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(result);
      };

      const timer = setTimeout(() => {
        finish({ ok: false, error: 'timeout' });
      }, FILE_BRIDGE_DOWNLOAD_TIMEOUT_MS);

      try {
        bridge.call?.(
          'file.download',
          payload as unknown as Record<string, unknown>,
          (raw: unknown) => {
            const rec = unwrapBridgePayload(raw);
            if (!rec) {
              finish({ ok: false, error: 'invalid_result' });
              return;
            }
            const ok = Boolean(rec.ok);
            const error =
              typeof rec.error === 'string' && rec.error.trim().length > 0
                ? rec.error.trim()
                : undefined;
            finish({ ok, ...(error ? { error } : {}) });
          },
        );
      } catch {
        finish({ ok: false, error: 'bridge_error' });
      }
    });
  }

  return Promise.resolve({ ok: false, error: 'bridge_unavailable' });
}

const MEDIA_VIEWER_BRIDGE_TIMEOUT_MS = 10_000;

export function openMediaViewer(req: OpenMediaViewerRequest): Promise<OpenMediaViewerResult> {
  'background only';
  if (!Array.isArray(req.items) || req.items.length === 0) {
    return Promise.resolve({ ok: false, error: 'empty_items' });
  }

  const effectiveBase = getEffectiveApiBaseUrl();
  const normalizedItems: MediaViewerItem[] = [];
  const rawInitialIndex = Number.isFinite(req.initialIndex) ? Math.floor(req.initialIndex) : 0;
  const clampedRawIndex = Math.max(0, Math.min(rawInitialIndex, req.items.length - 1));
  let mappedInitialIndex: number | null = null;

  for (let i = 0; i < req.items.length; i += 1) {
    const item = req.items[i];
    if (!item || (item.kind !== 'image' && item.kind !== 'video')) {
      continue;
    }
    const cleanInline =
      typeof item.inlineUrl === 'string'
        ? item.inlineUrl.replace(CONTROL_CHAR_REGEX, '').trim()
        : '';
    const cleanDownload =
      typeof item.downloadUrl === 'string'
        ? item.downloadUrl.replace(CONTROL_CHAR_REGEX, '').trim()
        : '';
    if (
      !cleanInline ||
      !cleanDownload ||
      isDangerousMediaScheme(cleanInline) ||
      isDangerousMediaScheme(cleanDownload)
    ) {
      continue;
    }
    const resolvedInline = cleanInline.startsWith('/')
      ? `${effectiveBase}${cleanInline}`
      : cleanInline;
    const resolvedDownload = cleanDownload.startsWith('/')
      ? `${effectiveBase}${cleanDownload}`
      : cleanDownload;
    const effectiveToken =
      item.token !== undefined ? item.token : (getAuthToken() ?? undefined);

    if (i === clampedRawIndex) {
      mappedInitialIndex = normalizedItems.length;
    }

    normalizedItems.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `media-${i}`,
      kind: item.kind,
      inlineUrl: resolvedInline,
      downloadUrl: resolvedDownload,
      fileName:
        typeof item.fileName === 'string' && item.fileName.trim() ? item.fileName.trim() : 'media',
      mimeType:
        typeof item.mimeType === 'string' && item.mimeType.trim()
          ? item.mimeType.trim()
          : item.kind === 'video'
            ? 'video/mp4'
            : 'image/jpeg',
      sizeBytes:
        typeof item.sizeBytes === 'number' && Number.isFinite(item.sizeBytes) && item.sizeBytes >= 0
          ? Math.floor(item.sizeBytes)
          : 0,
      ...(effectiveToken ? { token: effectiveToken } : {}),
    });
  }

  if (normalizedItems.length === 0) {
    return Promise.resolve({ ok: false, error: 'invalid_media' });
  }

  const fallbackIndex = mappedInitialIndex ?? rawInitialIndex;
  const clampedIndex = Math.max(0, Math.min(fallbackIndex, normalizedItems.length - 1));
  const payload: OpenMediaViewerRequest = {
    items: normalizedItems,
    initialIndex: clampedIndex,
    ...(req.locale ? { locale: req.locale } : {}),
  };

  const bridge = getNativeModulesRuntime()?.bridge;
  if (bridge && typeof bridge.call === 'function') {
    return new Promise<OpenMediaViewerResult>((resolve) => {
      let settled = false;
      const finish = (result: OpenMediaViewerResult) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(result);
      };

      const timer = setTimeout(() => {
        finish({ ok: false, error: 'timeout' });
      }, MEDIA_VIEWER_BRIDGE_TIMEOUT_MS);

      try {
        bridge.call?.(
          'media.openViewer',
          payload as unknown as Record<string, unknown>,
          (raw: unknown) => {
            const rec = unwrapBridgePayload(raw);
            if (!rec) {
              finish({ ok: false, error: 'invalid_result' });
              return;
            }
            const ok = Boolean(rec.ok);
            const error =
              typeof rec.error === 'string' && rec.error.trim().length > 0
                ? rec.error.trim()
                : undefined;
            finish({ ok, ...(error ? { error } : {}) });
          },
        );
      } catch {
        finish({ ok: false, error: 'bridge_error' });
      }
    });
  }

  return Promise.resolve({ ok: false, error: 'bridge_unavailable' });
}

export async function sendPresenceHeartbeat(
  sessionId: string,
  active: boolean,
  token?: string,
  options?: { keepalive?: boolean; client?: PresenceClientKind },
): Promise<IChatPresenceHeartbeatResponse> {
  'background only';
  const cleanSessionId = typeof sessionId === 'string' ? sessionId.trim().slice(0, 64) : '';
  const client: PresenceClientKind = options?.client ?? 'mobile';
  const keepalive = options?.keepalive ?? !active;
  const raw = await apiRequest<Partial<IChatPresenceHeartbeatResponse>>(
    `${API_ENDPOINTS.CHAT}/presence/heartbeat`,
    {
      method: 'POST',
      body: {
        sessionId: cleanSessionId,
        client,
        active: Boolean(active),
      },
      token,
      timeoutMs: keepalive ? 5_000 : DEFAULT_REQUEST_TIMEOUT_MS,
      keepalive,
    },
  );
  return {
    ok: raw?.ok !== false,
    userId: typeof raw?.userId === 'string' ? raw.userId : '',
    isOnline: Boolean(raw?.isOnline),
    onlineClients: normalizeOnlineClients(raw?.onlineClients),
    lastSeenAt:
      typeof raw?.lastSeenAt === 'string' && raw.lastSeenAt.trim().length > 0
        ? raw.lastSeenAt.trim()
        : null,
  };
}

export async function fetchChatPresence(
  userIds?: string[],
  token?: string,
): Promise<IChatPresenceMapResponse> {
  'background only';
  const cleanedIds = Array.isArray(userIds)
    ? Array.from(
        new Set(
          userIds
            .map((id) => (typeof id === 'string' ? id.trim() : ''))
            .filter((id) => id.length > 0),
        ),
      ).slice(0, 100)
    : [];
  const query =
    cleanedIds.length > 0 ? `?userIds=${encodeURIComponent(cleanedIds.join(','))}` : '';
  const raw = await apiRequest<Partial<IChatPresenceMapResponse>>(
    `${API_ENDPOINTS.CHAT}/presence${query}`,
    { method: 'GET', token, cache: 'no-store' },
  );
  const presence: Record<string, IChatUserPresence> = {};
  if (raw?.presence && typeof raw.presence === 'object') {
    for (const [key, entry] of Object.entries(raw.presence)) {
      const normalized = normalizeChatUserPresence(entry, key);
      if (normalized && normalized.userId) {
        presence[normalized.userId] = normalized;
      }
    }
  }
  return { presence };
}

export function getChatStreamUrl(
  token: string,
  options?: { presence?: 'active' | 'background'; sessionId?: string },
): string {
  const params = [`token=${encodeURIComponent(token)}`];
  const presence = options?.presence ?? 'active';
  if (presence) {
    params.push(`presence=${encodeURIComponent(presence)}`);
  }
  if (typeof options?.sessionId === 'string' && options.sessionId.trim().length > 0) {
    params.push(`sessionId=${encodeURIComponent(options.sessionId.trim().slice(0, 64))}`);
  }
  return `${getApiBaseUrl()}${API_ENDPOINTS.CHAT}/stream?${params.join('&')}`;
}

