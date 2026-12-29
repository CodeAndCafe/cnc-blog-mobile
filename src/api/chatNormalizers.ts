import type {
  ChatAttachmentKind,
  IChatAttachment,
  IChatConversation,
  IChatMessage,
  IChatParticipant,
  IChatReactionSummary,
  IChatReplyAttachmentPreview,
  IChatReplyPreview,
  IChatSticker,
  IChatStickerCatalogResponse,
  IChatStickerPack,
  IChatUserDirectory,
  IChatUserPresence,
  ISharedPostPreview,
  LanguageCode,
  PresenceClientKind,
} from '../types/models';
import {
  API_ENDPOINTS,
  CONTROL_CHAR_REGEX,
  SAFE_HTTP_URL_REGEX,
  apiRequest,
  getApiBaseUrl,
  getAuthToken,
  isDangerousMediaScheme,
  resolveMediaUrl,
} from './runtime';

export function normalizeOnlineClients(raw: unknown): PresenceClientKind[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<PresenceClientKind>();
  const clients: PresenceClientKind[] = [];
  for (const item of raw) {
    if ((item === 'web' || item === 'mobile') && !seen.has(item)) {
      seen.add(item);
      clients.push(item);
    }
  }
  return clients;
}

export function normalizeChatUserPresence(
  raw: Partial<IChatUserPresence> | null | undefined,
  fallbackUserId = '',
): IChatUserPresence | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const userId =
    typeof raw.userId === 'string' && raw.userId.trim().length > 0
      ? raw.userId.trim()
      : fallbackUserId.trim();
  if (!userId) {
    return null;
  }
  const lastSeenAt =
    typeof raw.lastSeenAt === 'string' && raw.lastSeenAt.trim().length > 0
      ? raw.lastSeenAt.trim()
      : null;
  return {
    userId,
    isOnline: Boolean(raw.isOnline),
    onlineClients: normalizeOnlineClients(raw.onlineClients),
    lastSeenAt,
  };
}

export function normalizeChatUser(
  raw: Partial<IChatUserDirectory> | null | undefined,
): IChatUserDirectory {
  const nickname = typeof raw?.nickname === 'string' ? raw.nickname.trim() : '';
  const hasIsOnline = typeof raw?.isOnline === 'boolean';
  const hasLastSeenAt = typeof raw?.lastSeenAt === 'string' || raw?.lastSeenAt === null;
  const normalizedLastSeenAt =
    typeof raw?.lastSeenAt === 'string' && raw.lastSeenAt.trim().length > 0
      ? raw.lastSeenAt.trim()
      : null;
  const hasOnlineClients = Array.isArray(raw?.onlineClients);
  return {
    id: typeof raw?.id === 'string' ? raw.id : '',
    username: typeof raw?.username === 'string' ? raw.username : 'unknown',
    fullName: typeof raw?.fullName === 'string' ? raw.fullName : '',
    avatarUrl: resolveMediaUrl(raw?.avatarUrl),
    ...(nickname ? { nickname } : raw?.nickname === null ? { nickname: null } : {}),
    ...(hasIsOnline ? { isOnline: raw?.isOnline } : {}),
    ...(hasLastSeenAt ? { lastSeenAt: normalizedLastSeenAt } : {}),
    ...(hasOnlineClients ? { onlineClients: normalizeOnlineClients(raw?.onlineClients) } : {}),
  };
}

function normalizeChatParticipant(
  raw: Partial<IChatParticipant> | null | undefined,
): IChatParticipant {
  return {
    ...normalizeChatUser(raw),
    role: typeof raw?.role === 'string' && raw.role ? raw.role : 'member',
  };
}

function normalizeSharedPost(
  raw: Partial<ISharedPostPreview> | null | undefined,
): ISharedPostPreview | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const id = typeof raw.id === 'string' ? raw.id : '';
  const slug = typeof raw.slug === 'string' ? raw.slug : '';
  const title = typeof raw.title === 'string' ? raw.title : '';
  if (!id && !slug && !title) {
    return null;
  }
  return {
    id,
    slug,
    title,
    description: typeof raw.description === 'string' ? raw.description : '',
    image: resolveMediaUrl(raw.image),
    categories: Array.isArray(raw.categories)
      ? raw.categories.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
      : [],
    authorUsername: typeof raw.authorUsername === 'string' ? raw.authorUsername : '',
    authorFullName: typeof raw.authorFullName === 'string' ? raw.authorFullName : '',
  };
}

export const SAFE_CHAT_VIDEO_MIMES = new Set<string>([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/ogg',
  'video/x-m4v',
  'video/3gpp',
  'video/x-matroska',
]);

export const SAFE_CHAT_IMAGE_MIMES = new Set<string>([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/heic',
  'image/heif',
]);

function normalizeMimeTypeBase(mimeType?: string | null): string {
  if (typeof mimeType !== 'string') {
    return '';
  }
  return mimeType.split(';')[0].trim().toLowerCase();
}

export function isSafeChatVideoMime(mimeType?: string | null): boolean {
  return SAFE_CHAT_VIDEO_MIMES.has(normalizeMimeTypeBase(mimeType));
}

export function isSafeChatImageMime(mimeType?: string | null): boolean {
  return SAFE_CHAT_IMAGE_MIMES.has(normalizeMimeTypeBase(mimeType));
}

export function isChatVideoAttachment(
  att: Pick<IChatAttachment, 'kind' | 'mimeType'> | null | undefined,
): boolean {
  if (!att) {
    return false;
  }
  return att.kind === 'video' || isSafeChatVideoMime(att.mimeType);
}

export function isChatImageAttachment(
  att: Pick<IChatAttachment, 'kind' | 'mimeType'> | null | undefined,
): boolean {
  if (!att) {
    return false;
  }
  const baseMime = normalizeMimeTypeBase(att.mimeType);
  if (baseMime === 'image/svg+xml') {
    return false;
  }
  return att.kind === 'image';
}

function normalizeChatAttachmentKind(raw: unknown, mimeType = ''): ChatAttachmentKind {
  const baseMime = normalizeMimeTypeBase(mimeType);
  if (baseMime === 'image/svg+xml') {
    return 'file';
  }
  if (raw === 'video' || isSafeChatVideoMime(baseMime)) {
    return 'video';
  }
  if (raw === 'image') {
    return 'image';
  }
  return 'file';
}

export function normalizeChatAttachment(
  raw: Partial<IChatAttachment> | null | undefined,
): IChatAttachment | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const downloadUrl = typeof raw.downloadUrl === 'string' ? raw.downloadUrl.trim() : '';
  if (!id && !downloadUrl) {
    return null;
  }
  const mimeType =
    typeof raw.mimeType === 'string' && raw.mimeType.trim()
      ? raw.mimeType.trim()
      : 'application/octet-stream';
  return {
    id,
    fileName: typeof raw.fileName === 'string' && raw.fileName.trim() ? raw.fileName.trim() : 'file',
    mimeType,
    sizeBytes:
      typeof raw.sizeBytes === 'number' && Number.isFinite(raw.sizeBytes) && raw.sizeBytes >= 0
        ? Math.floor(raw.sizeBytes)
        : 0,
    kind: normalizeChatAttachmentKind(raw.kind, mimeType),
    downloadUrl: downloadUrl || (id ? `${API_ENDPOINTS.CHAT}/attachments/${id}/download` : ''),
  };
}

export function normalizeChatReaction(
  raw: Partial<IChatReactionSummary> | null | undefined,
): IChatReactionSummary | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const emoji = typeof raw.emoji === 'string' ? raw.emoji.trim() : '';
  if (!emoji) {
    return null;
  }
  const userIds = Array.isArray(raw.userIds)
    ? raw.userIds.filter((uid): uid is string => typeof uid === 'string' && uid.trim().length > 0)
    : [];
  const count =
    typeof raw.count === 'number' && Number.isFinite(raw.count) && raw.count >= 0
      ? Math.floor(raw.count)
      : userIds.length;
  if (count <= 0) {
    return null;
  }
  return {
    emoji,
    count,
    userIds,
    reactedByMe: Boolean(raw.reactedByMe),
  };
}

export function normalizeChatReactions(raw: unknown): IChatReactionSummary[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const results: IChatReactionSummary[] = [];
  for (const item of raw) {
    const normalized = normalizeChatReaction(item as Partial<IChatReactionSummary>);
    if (normalized) {
      results.push(normalized);
    }
  }
  return results;
}

export function resolveChatAttachmentUrl(
  downloadUrl?: string | null,
  token?: string | null,
  options?: { inline?: boolean },
): string {
  if (typeof downloadUrl !== 'string') {
    return '';
  }
  const cleaned = downloadUrl.replace(CONTROL_CHAR_REGEX, '').trim();
  if (!cleaned || isDangerousMediaScheme(cleaned)) {
    return '';
  }

  let baseUrl = '';
  if (SAFE_HTTP_URL_REGEX.test(cleaned)) {
    baseUrl = cleaned;
  } else if (cleaned.startsWith('/')) {
    const apiBase = getApiBaseUrl();
    baseUrl = apiBase ? `${apiBase}${cleaned}` : cleaned;
  } else {
    return '';
  }

  const effectiveToken = token !== undefined ? token : getAuthToken();
  const queryParts: string[] = [];
  if (options?.inline) {
    queryParts.push('inline=1');
  }
  if (typeof effectiveToken === 'string' && effectiveToken.trim().length > 0) {
    queryParts.push(`token=${encodeURIComponent(effectiveToken.trim())}`);
  }
  if (queryParts.length === 0) {
    return baseUrl;
  }
  const separator = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${separator}${queryParts.join('&')}`;
}

export function normalizeChatSticker(
  raw: Partial<IChatSticker> | null | undefined,
): IChatSticker | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const packId = typeof raw.packId === 'string' ? raw.packId.trim() : '';
  const url = resolveMediaUrl(raw.url);
  if (!id || !packId || !url) {
    return null;
  }
  const rawLabel =
    raw.label && typeof raw.label === 'object'
      ? (raw.label as Partial<Record<LanguageCode, unknown>>)
      : null;
  const fallbackLabel = id;
  const vi =
    typeof rawLabel?.vi === 'string' && rawLabel.vi.trim().length > 0
      ? rawLabel.vi.trim()
      : fallbackLabel;
  const en =
    typeof rawLabel?.en === 'string' && rawLabel.en.trim().length > 0
      ? rawLabel.en.trim()
      : vi;
  const ja =
    typeof rawLabel?.ja === 'string' && rawLabel.ja.trim().length > 0
      ? rawLabel.ja.trim()
      : en;
  const keywords = Array.isArray(raw.keywords)
    ? raw.keywords.filter((kw): kw is string => typeof kw === 'string' && kw.trim().length > 0)
    : undefined;
  const width =
    typeof raw.width === 'number' && Number.isFinite(raw.width) && raw.width > 0
      ? Math.floor(raw.width)
      : 512;
  const height =
    typeof raw.height === 'number' && Number.isFinite(raw.height) && raw.height > 0
      ? Math.floor(raw.height)
      : 512;

  return {
    packId,
    id,
    url,
    label: { vi, en, ja },
    ...(keywords && keywords.length > 0 ? { keywords } : {}),
    width,
    height,
  };
}

export function normalizeChatStickerPack(
  raw: Partial<IChatStickerPack> | null | undefined,
): IChatStickerPack | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!id) {
    return null;
  }
  const stickers = Array.isArray(raw.stickers)
    ? raw.stickers
        .map((item) => normalizeChatSticker({ ...item, packId: item?.packId || id }))
        .filter((item): item is IChatSticker => item !== null)
    : [];
  if (stickers.length === 0) {
    return null;
  }
  const iconUrl = resolveMediaUrl(raw.iconUrl) || stickers[0].url;
  return {
    id,
    name: name || id,
    iconUrl,
    stickers,
  };
}

export async function getChatStickers(): Promise<IChatStickerCatalogResponse> {
  'background only';
  const raw = await apiRequest<Partial<IChatStickerCatalogResponse>>(
    `${API_ENDPOINTS.CHAT}/stickers`,
    { method: 'GET', token: null },
  );
  const packs = Array.isArray(raw?.packs)
    ? raw.packs
        .map((pack) => normalizeChatStickerPack(pack))
        .filter((pack): pack is IChatStickerPack => pack !== null)
    : [];
  return { packs };
}

export function normalizeChatReplyAttachmentPreview(
  raw: Partial<IChatReplyAttachmentPreview> | null | undefined,
): IChatReplyAttachmentPreview | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const downloadUrl = typeof raw.downloadUrl === 'string' ? raw.downloadUrl.trim() : '';
  if (!id && !downloadUrl) {
    return null;
  }
  const mimeType =
    typeof raw.mimeType === 'string' && raw.mimeType.trim()
      ? raw.mimeType.trim()
      : 'application/octet-stream';
  return {
    id,
    fileName: typeof raw.fileName === 'string' && raw.fileName.trim() ? raw.fileName.trim() : 'file',
    mimeType,
    kind: normalizeChatAttachmentKind(raw.kind, mimeType),
    downloadUrl: downloadUrl || (id ? `${API_ENDPOINTS.CHAT}/attachments/${id}/download` : ''),
  };
}

export function normalizeChatReplyPreview(
  raw: Partial<IChatReplyPreview> | null | undefined,
): IChatReplyPreview | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!id) {
    return null;
  }
  const sticker = normalizeChatSticker(raw.sticker);
  const sharedPostTitle =
    typeof raw.sharedPostTitle === 'string' && raw.sharedPostTitle.trim().length > 0
      ? raw.sharedPostTitle.trim()
      : null;
  const firstAttachment = normalizeChatReplyAttachmentPreview(raw.firstAttachment);
  const rawAttachmentCount =
    typeof raw.attachmentCount === 'number' && Number.isFinite(raw.attachmentCount) && raw.attachmentCount > 0
      ? Math.floor(raw.attachmentCount)
      : firstAttachment
        ? 1
        : 0;

  return {
    id,
    sender: normalizeChatUser(raw.sender),
    content: typeof raw.content === 'string' ? raw.content : '',
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    ...(sticker ? { sticker } : {}),
    ...(sharedPostTitle ? { sharedPostTitle } : {}),
    ...(rawAttachmentCount > 0 ? { attachmentCount: rawAttachmentCount } : {}),
    ...(firstAttachment ? { firstAttachment } : {}),
  };
}

export function normalizeChatMessage(
  raw: Partial<IChatMessage> | null | undefined,
): IChatMessage {
  const attachments = Array.isArray(raw?.attachments)
    ? raw.attachments
        .map((att) => normalizeChatAttachment(att))
        .filter((att): att is IChatAttachment => att !== null)
    : [];
  const reactions = normalizeChatReactions(raw?.reactions);
  const sticker = normalizeChatSticker(raw?.sticker);
  const replyTo = normalizeChatReplyPreview(raw?.replyTo);
  const rawReplyToMessageId =
    typeof raw?.replyToMessageId === 'string' && raw.replyToMessageId.trim().length > 0
      ? raw.replyToMessageId.trim()
      : replyTo?.id ?? '';

  return {
    id: typeof raw?.id === 'string' ? raw.id : '',
    conversationId: typeof raw?.conversationId === 'string' ? raw.conversationId : '',
    sender: normalizeChatUser(raw?.sender),
    content: typeof raw?.content === 'string' ? raw.content : '',
    sharedPost: normalizeSharedPost(raw?.sharedPost),
    ...(attachments.length > 0 ? { attachments } : {}),
    ...(reactions.length > 0 ? { reactions } : {}),
    ...(sticker ? { sticker } : {}),
    ...(rawReplyToMessageId ? { replyToMessageId: rawReplyToMessageId } : {}),
    ...(replyTo ? { replyTo } : {}),
    createdAt: typeof raw?.createdAt === 'string' ? raw.createdAt : '',
  };
}

export function normalizeChatConversation(
  raw: Partial<IChatConversation> | null | undefined,
): IChatConversation {
  const kind = raw?.kind === 'group' ? 'group' : 'direct';
  const members = Array.isArray(raw?.members)
    ? raw.members.map((m) => normalizeChatParticipant(m))
    : [];
  const peerUser = raw?.peerUser ? normalizeChatUser(raw.peerUser) : null;
  const fallbackTitle =
    kind === 'direct' ? peerUser?.fullName || peerUser?.username || '' : '';
  const resolvedAvatarUrl = resolveMediaUrl(raw?.avatarUrl);

  return {
    id: typeof raw?.id === 'string' ? raw.id : '',
    kind,
    title: typeof raw?.title === 'string' && raw.title.trim() ? raw.title : fallbackTitle,
    ...(resolvedAvatarUrl
      ? { avatarUrl: resolvedAvatarUrl }
      : raw?.avatarUrl === null
        ? { avatarUrl: null }
        : {}),
    peerUser,
    members,
    memberCount:
      typeof raw?.memberCount === 'number' && Number.isFinite(raw.memberCount)
        ? raw.memberCount
        : members.length,
    unreadCount:
      typeof raw?.unreadCount === 'number' && Number.isFinite(raw.unreadCount)
        ? Math.max(0, raw.unreadCount)
        : 0,
    lastMessagePreview:
      typeof raw?.lastMessagePreview === 'string' ? raw.lastMessagePreview : '',
    lastMessageSenderId:
      typeof raw?.lastMessageSenderId === 'string' && raw.lastMessageSenderId
        ? raw.lastMessageSenderId
        : null,
    lastMessageAt: typeof raw?.lastMessageAt === 'string' ? raw.lastMessageAt : '',
    createdAt: typeof raw?.createdAt === 'string' ? raw.createdAt : '',
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : '',
  };
}

